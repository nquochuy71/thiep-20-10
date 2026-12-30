import { bounded } from '../tet-games/network.js';
import { ArrowLeft, Check, CircleHelp, Coins, Flower2, History, RefreshCw, Trophy, createIcons } from 'lucide';
import { supabase } from '../../utils/supabase.ts';
import { guardProtectedPage } from '../auth/client.js';
import { celebrate } from '../wheel/art.js';
import { bonusTime, receiptBalance, nextAction, netLabel, packetNames, prizeTitle } from './game.js';

const $ = id => document.getElementById(id);
const packets = [...$('packets').children];
const time = new Intl.DateTimeFormat('vi-VN', {
  timeZone:'Asia/Ho_Chi_Minh', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit',
});
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const action = $('action');
let wallet, receipt, storageKey, channel, resetTimer;
let choice = 1;
let resetAt, captionTimer;
let busy = false;
let refreshQueued = false;
let pendingId = null;

createIcons({icons:{ArrowLeft,Check,CircleHelp,Coins,Flower2,History,RefreshCw,Trophy}});
$('help').onclick = () => $('guide').showModal();
$('retry').onclick = () => storageKey ? sync() : location.reload();
$('prizeTab').onclick = () => tab(false);
$('logTab').onclick = () => tab(true);
function tab(log) {
  $('prizeTab').setAttribute('aria-pressed', String(!log));
  $('logTab').setAttribute('aria-pressed', String(log));
  $('prizes').hidden = log;
  $('log').hidden = !log;
}

function item(tag, text, className='') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function net(entry) {
  return item('b',netLabel(entry),entry.reward > entry.fee ? 'gain' : entry.reward < entry.fee ? 'loss' : '');
}

function details() {
  $('balance').textContent = wallet.balance.toLocaleString('vi-VN');
  $('draws').textContent = wallet.draws.toLocaleString('vi-VN');
  $('odds').replaceChildren(...wallet.prizes.map(({reward,chance}) => {
    const row = item('li','','columns');
    row.append(item('strong',reward+' xu'),item('span',chance+'%'),net({reward,fee:wallet.fee}));
    return row;
  }));
  $('history').replaceChildren(...wallet.history.map(entry => {
    const row = item('li','');
    const label = entry.packet ? 'Bao '+packetNames[entry.packet-1]+' · '+entry.reward+' xu' : 'Quà tiếp sức';
    const left = item('span',label);
    left.append(item('small',time.format(new Date(entry.created_at))));
    const right = net(entry);
    right.append(item('small','Còn '+entry.balance+' xu'));
    row.append(left,right);
    return row;
  }));
  if (!wallet.history.length) $('history').append(item('li','Bạn chưa mở bao nào.','empty'));
}

function countdown() {
  clearTimeout(captionTimer);
  if (document.hidden || !wallet || nextAction(wallet,receipt)!=='wait') return;
  const remaining = resetAt - performance.now();
  $('caption').textContent = bonusTime(remaining);
  if (remaining > 0) captionTimer = setTimeout(countdown, remaining % 60000 + 100);
}

function paint() {
  if (!wallet) return;
  $('game').hidden = false;
  const mode = nextAction(wallet, receipt);
  const low = wallet.balance < wallet.fee;
  const drawing = mode === 'draw';
  $('title').textContent = receipt ? prizeTitle(receipt) : low ? 'Chưa đủ xu' : 'Chọn bao lì xì';
  $('hint').textContent = receipt ? receipt.packet ? 'Bạn mở bao '+packetNames[receipt.packet-1] : 'Bạn đã nhận quà hôm nay'
    : low ? 'Cần '+wallet.fee+' xu để mở một bao.' : 'Ba bao có cơ hội trúng như nhau.';
  $('packets').hidden = Boolean(receipt);
  $('result').hidden = !receipt;
  packets.forEach((button,i) => {
    button.setAttribute('aria-pressed',String(choice===i));
    button.disabled = busy || !drawing || !$('retry').hidden;
  });
  if (receipt) {
    $('amount').textContent = receipt.reward+' xu';
    $('outcome').textContent = receipt.fee ? 'Phí '+receipt.fee+' xu  ·  '+netLabel(receipt) : 'Không mất phí';
  }
  action.disabled = busy || (drawing && choice===null) || Boolean(pendingId) || mode==='wait' || !$('retry').hidden;
  action.textContent = {
    draw:choice===null ? 'Chạm vào một bao để chọn' : 'Mở bao '+packetNames[choice]+' · '+wallet.fee+' xu',
    again:low ? 'Xem lượt tiếp theo' : 'Chọn bao mới',
    bonus:'Nhận thêm '+wallet.bonus+' xu miễn phí',
    wait:'Đã nhận quà hôm nay',
  }[mode];
  $('caption').textContent = receipt ? receiptBalance(receipt)
    : low ? mode==='bonus' ? 'Quà tiếp sức dành cho bạn, mỗi ngày một lần.' : 'Quay lại sau 0 giờ Việt Nam để nhận thêm xu.'
    : 'Bạn có đủ xu cho '+Math.floor(wallet.balance/wallet.fee)+' lượt';
  countdown();
}

packets.forEach((button,i) => {
  button.onclick = () => {
    if (busy || receipt) return;
    choice = i;
    paint();
  };
});
action.onclick = () => {
  if (busy || !wallet) return;
  const mode = nextAction(wallet,receipt);
  if (mode==='again') {
    receipt = null;
    choice = null;
    paint();
    if (!packets[0].disabled) packets[0].focus({preventScroll:true});
    return;
  }
  if (mode==='bonus' || (mode==='draw' && choice!==null)) void sync(mode);
};

function remember(id) {
  pendingId = id;
  try {
    if (id) sessionStorage.setItem(storageKey,id);
    else sessionStorage.removeItem(storageKey);
  } catch { /* Browsers may disable storage. The wallet and ledger remain on the server. */ }
}

function reconnect() {
  if (document.hidden) return;
  if (busy) refreshQueued = true;
  else void sync();
}

async function sync(op='read') {
  if (busy) return;
  busy = true;
  const write = op!=='read';
  const start = performance.now();
  const restoreFocus = write && document.activeElement===action;
  $('retry').hidden = true;
  $('notice').hidden = Boolean(wallet);
  if (!write && wallet) {
    action.disabled = true;
    action.setAttribute('aria-busy','true');
    action.textContent = pendingId ? 'Đang kiểm tra lượt vừa gửi…' : 'Đang cập nhật túi xu…';
    packets.forEach(button => button.disabled = true);
  }
  try {
    if (write) {
      // getRandomValues also works when testing via the LAN without HTTPS.
      const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2,'0')).join('');
      remember(id);
      action.disabled = true;
      action.setAttribute('aria-busy','true');
      action.textContent = op==='draw' ? 'Đang mở bao…' : 'Đang nhận xu…';
      packets.forEach(b => b.disabled=true);
      $('scene').classList.toggle('opening',op==='draw');
    }
    const params = {op,request_id:pendingId};
    if (write) params.expected = wallet.revision;
    if (op==='draw') params.packet = choice+1;
    const {data,error} = await bounded(supabase.rpc('lixi_play',params),12000);
    if (error) throw error;
    if (op==='draw' && !reduced.matches) {
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,650-(performance.now()-start))));
    }
    const changed = data.revision !== wallet?.revision;
    const recovered = pendingId && data.receipt;
    if (recovered) {
      receipt = data.receipt;
      choice = null;
      $('announce').textContent = prizeTitle(receipt)+' Nhận '+receipt.reward+' xu. Số dư '+data.balance+' xu.';
    } else if (changed) {
      if (wallet) choice = null;
      receipt = null;
    }
    if (pendingId && !recovered) {
      choice = null;
      $('notice').textContent = 'Đã kiểm tra lại túi xu. Chưa ghi nhận lượt vừa gửi.';
      $('notice').hidden = false;
    } else $('notice').hidden = true;
    remember(null);
    wallet = data;
    if (changed) details();
    if (recovered) {
      channel?.postMessage(data.revision);
      if (!document.hidden && !reduced.matches && receipt.reward>receipt.fee && receipt.fee && receipt.revision===data.revision) celebrate();
    }
    resetAt = performance.now() + wallet.reset_ms;
    clearTimeout(resetTimer);
    if (!wallet.can_bonus && wallet.balance<wallet.fee)
      resetTimer = setTimeout(reconnect,Math.max(1000,wallet.reset_ms+250));
  } catch (error) {
    if (error.message==='forbidden') return location.replace('/tro-choi-tet');
    if (write) {
      // Only check the receipt after an ambiguous timeout. Never re-send a debit.
      refreshQueued = true;
    } else {
      $('notice').textContent = pendingId ? 'Chưa xác nhận được giao dịch. Kiểm tra lại trước khi chơi tiếp.'
        : 'Chưa kết nối được với túi xu.';
      $('notice').hidden = false;
      $('retry').hidden = false;
    }
  } finally {
    busy = false;
    $('scene').classList.remove('opening');
    action.removeAttribute('aria-busy');
    paint();
    if (restoreFocus && !action.disabled) action.focus({preventScroll:true});
    if (refreshQueued) {
      refreshQueued = false;
      reconnect();
    }
  }
}

async function boot() {
  $('retry').hidden = true;
  try {
    const session = await guardProtectedPage({needsAccess:true});
    if (!session) return;
    storageKey = 'lixi:'+session.userId;
    try { pendingId = sessionStorage.getItem(storageKey); } catch { /* Storage is optional. */ }
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(storageKey);
      channel.onmessage = event => { if (!wallet || event.data>wallet.revision) reconnect(); };
    }
    window.addEventListener('online',reconnect);
    window.addEventListener('pageshow',event=>{if(event.persisted) reconnect();});
    document.addEventListener('visibilitychange',reconnect);
    await sync();
  } catch {
    $('notice').textContent = 'Chưa vào được trò chơi.';
    $('retry').hidden = false;
  }
}
void boot();
