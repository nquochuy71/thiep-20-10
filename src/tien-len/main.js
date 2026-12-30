import { bounded } from '../tet-games/network.js';
import { ArrowDownUp, ArrowLeft, ArrowRight, CircleHelp, Lightbulb, LogOut,
  RefreshCw, Spade, Timer, Trophy, Users, X, createIcons } from 'lucide';
import { setupTable } from './setup.js';
import { guardProtectedPage } from '../auth/client.js';
import { supabase } from '../../utils/supabase.ts';
import { celebrate } from '../wheel/art.js';
import { byRank, bySuit, cardName, combination, ranks, selection, suits, turnDeadline } from './game.js';

createIcons({icons:{ArrowDownUp,ArrowLeft,ArrowRight,CircleHelp,Lightbulb,
  LogOut,RefreshCw,Spade,Timer,Trophy,Users,X}});
const $ = id => document.getElementById(id);
const selected = new Set();
let room, channel, poll, deadline, messageTimer, clockTimer, progress;
const locked = () => writing || !!queuedAction;
const expired = () => performance.now() >= deadline;
let preferredSize = 5;
let admin = false, userId, reconfigure = false;
const configure = setupTable(supabase,act,message);
let sortSuit = false;
let live = false;
let ready = false;
let busy = false;
let writing = false;
let pendingRead = false;
let queuedAction = null;
const player = seat => room.players.find(p=>p.seat===seat);
const nameOf = seat => seat===room.me ? 'Bạn' : player(seat).name;

function node(tag, text='', className='') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

function message(text, retry=false) {
  clearTimeout(messageTimer);
  $('notice').hidden = !text;
  $('notice').textContent = text;
  $('retry').hidden = !retry;
  if (text && !retry) messageTimer = setTimeout(()=>message(''),3500);
}

function chooseSize(size) {
  preferredSize = size;
  $('goatMode').setAttribute('aria-pressed',String(size===5));
  $('classicMode').setAttribute('aria-pressed',String(size===4));
  $('deckInfo').textContent = size+' người · '+size*13+' lá bài';
  $('goatSuit').hidden = size!==5;
}

function face(id, interactive=false) {
  const suit = id%room.capacity;
  const goat = suit===4;
  const card = node(interactive?'button':'span','','card'+(goat?' goat':suit>=2?' red':''));
  card.setAttribute('aria-label',cardName(id,room.capacity));
  const corner = node('span',ranks[Math.floor(id/room.capacity)],'corner');
  const symbol = goat ? '' : suits[suit];
  corner.append(node('span',symbol));
  card.append(corner,node('span',symbol,'pip'),corner.cloneNode(true));
  if (interactive) {
    card.dataset.card = id;
    card.onclick = () => {
      if (locked()) return;
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      controls();
    };
  }
  return card;
}

function drawHand() {
  const hand = [...room.hand].sort(sortSuit ? (a,b)=>bySuit(a,b,room.capacity) : byRank);
  $('hand').replaceChildren(...hand.map(id=>face(id,true)));
  $('remaining').textContent = 'Bạn · '+hand.length+' lá';
  $('sort').setAttribute('aria-pressed',String(sortSuit));
  $('sort').setAttribute('aria-label',sortSuit?'Xếp theo số':'Xếp theo chất');
  $('sortLabel').textContent = sortSuit ? 'Xếp số' : 'Xếp chất';
  $('sort').disabled = hand.length<2;
}

function controls() {
  if (room?.phase!=='playing') return;
  const {message:description,valid} = selection([...selected],room);
  const late = expired();
  const blocked = locked() || late;
  const mine = room.me === room.turn;
  $('choice').textContent = late ? 'Hết giờ · Đang cập nhật lượt…' :
    locked() ? 'Đang gửi…' : description;
  $('playLabel').textContent = selected.size ? 'Đánh '+selected.size+' lá' : 'Đánh bài';
  $('clear').hidden = !selected.size;
  $('clear').disabled = locked();
  $('hint').disabled = blocked || !mine || !room.hint?.length;
  $('pass').disabled = blocked || !mine || !room.pile.length;
  $('play').disabled = blocked || !valid;
  for (const card of $('hand').children) {
    const pressed = String(selected.has(Number(card.dataset.card)));
    if (card.getAttribute('aria-pressed')!==pressed) card.setAttribute('aria-pressed',pressed);
    if (card.getAttribute('aria-disabled')!==String(locked())) card.setAttribute('aria-disabled',String(locked()));
  }
}

function avatar(p) {
  const letters = p.bot ? 'M'+(p.seat+1) : Array.from(p.name.trim()).slice(0,1).join('').toLocaleUpperCase('vi');
  return node('span',letters,'avatar seat'+p.seat);
}

function roster(p, place) {
  const row = node('li');
  if (!p) {
    row.className = 'empty';
    row.append(node('span','+','avatar'),node('span','Ghế trống'));
    return row;
  }
  if (place) row.append(node('b','#'+place));
  if (p.seat===room.me) row.className = 'self';
  row.append(avatar(p),node('strong',p.name+(p.seat===room.me?' (bạn)':'')));
  if (place) {
    const score = room.places.length-place-p.penalty;
    row.append(node('span',room.penalize ? score+' đ'+(p.penalty?' (−'+p.penalty+' 🐷)':'')
      : p.count ? 'Còn '+p.count+' lá' : 'Hết bài'));
  } else row.append(node('span',p.ready?'Sẵn sàng':'Đang chờ',p.ready?'ok':''));
  return row;
}

function opponent(p) {
  const seat = p.seat;
  const place = room.places.indexOf(seat);
  const passed = room.passed.includes(seat);
  const slot = node('div','','opponent'+(room.turn===seat?' active':'')+(passed?' skipped':''));
  const status = place>=0 ? 'Hạng '+(place+1) : passed ? 'Đã bỏ' : p.count+' lá';
  const label = node('strong',p.name);
  label.title = p.name;
  slot.append(avatar(p),label,node('span',status,'count'));
  return slot;
}

function updateClock() {
  clearTimeout(clockTimer);
  progress?.cancel();
  if (document.hidden || room?.phase!=='playing') return;
  const bot = player(room.turn).bot;
  const duration = bot ? 1400 : room.seconds*1000;
  const remaining = Math.max(0, deadline-performance.now());
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scale = ms => 'scaleX('+Math.min(1,ms/duration)+')';
  if (!reduced) progress = $('bar').animate(
    [{transform:scale(remaining)}, {transform:scale(0)}], {duration:remaining,fill:'forwards'}
  );
  function tick() {
    const ms = Math.max(0, deadline-performance.now());
    const seconds = Math.ceil(ms/1000)+'s';
    if ($('seconds').textContent!==seconds) $('seconds').textContent=seconds;
    $('timer').classList.toggle('urgent',ms<=10000 && !bot);
    if (reduced) $('bar').style.transform = scale(ms);
    if (ms>0) clockTimer = setTimeout(tick, (ms%1000 || 1000)+2);
    else controls();
  }
  tick();
}

function playBoard(previous) {
  const mine = room.turn===room.me;
  $('round').textContent = 'Ván '+room.round;
  $('turn').textContent = mine ? 'Đến lượt bạn' : 'Lượt '+nameOf(room.turn);
  $('turn').classList.toggle('mine',mine);
  $('goatBadge').hidden = room.capacity!==5;
  const others = room.players.filter(p=>p.seat!==room.me);
  const offset = p=>(p.seat-(room.me??0)+room.capacity)%room.capacity;
  others.sort((a,b)=>offset(b)-offset(a));
  $('opponents').style.setProperty('--opponents',others.length);
  $('opponents').replaceChildren(...others.map(opponent));
  $('tray').hidden = room.me==null;
  $('table').classList.toggle('watching',room.me==null);
  const newDeal = previous?.phase!=='playing' || previous.id!==room.id || previous.round!==room.round;
  if (newDeal || String(previous.pile)!==String(room.pile)) {
    $('pile').replaceChildren(...room.pile.map(id=>face(id)));
    $('pile').classList.toggle('long',room.pile.length>8);
    $('combo').textContent = room.pile.length ? nameOf(room.leader)+' · '+combination(room.pile,room.capacity).label
      : room.opening ? 'Mở ván bằng 3♠' : 'Vòng mới';
  }
  if (newDeal || String(previous.hand)!==String(room.hand)) {
    selected.clear();
    drawHand();
  }
  if (room.passed.includes(room.me)) selected.clear();
}

let tauntTimer;
function taunts(previous) {
  clearTimeout(tauntTimer);
  $('taunt').hidden = true;
  if (!room?.tease || previous?.id!==room.id || previous.round!==room.round) return;
  const queue = room.events.slice(previous.events.length);
  function next() {
    const event = queue.shift();
    if (!event) { $('taunt').hidden = true; return; }
    const {kind,seat,n} = event;
    $('quip').textContent = {cut:'Heo vừa ra đã lên thớt!',last:'Về đích bằng heo à?',stuck:'Heo để dành ăn Tết hả?'}[kind];
    $('victim').textContent = kind==='cut'
      ? nameOf(event.by)+' chặt '+n+' heo của '+(seat===room.me?'bạn':nameOf(seat))
      : nameOf(seat)+(kind==='last'?' về bằng ':' úng ')+n+' heo · −'+n+' điểm';
    $('pig').textContent = kind==='cut'?'🐷':'🐽';
    $('taunt').dataset.kind = kind;
    $('taunt').hidden = false;
    tauntTimer = setTimeout(next,2500);
  }
  next();
}

function render(previous) {
  $('lobby').hidden = Boolean(room);
  $('room').hidden = !room;
  if (!room) {
    $('confirm').close();
    $('invitation').hidden = admin;
    $('modesPanel').hidden = !admin || !$('setup').hidden;
    $('deckInfo').textContent = admin ? preferredSize+' người · '+preferredSize*13+' lá bài' : 'Cổ điển · GOAT';
    if (!admin) $('setup').hidden = true;
    return;
  }
  $('setup').hidden = true;
  const host = room.manage;
  const close = host && room.managed;
  const label = room.capacity===5?'GOAT':'Cổ điển';
  $('roomLabel').textContent = label+' · '+room.seconds+'s'+(room.penalize?' · Phạt heo':'');
  $('leaveLabel').textContent = close?'Đóng bàn':'Rời bàn';
  $('waiting').hidden = room.phase!=='waiting';
  $('table').hidden = room.phase!=='playing';
  $('results').hidden = room.phase!=='finished';
  if (room.phase==='waiting') {
    const bots = room.fill_bots ? room.capacity-room.players.length : 0;
    const missing = room.managed ? room.players.filter(p=>!p.ready).length : 0;
    $('waitingTitle').textContent = 'Bàn '+label+' · '+room.players.length+' người'+(bots?' + '+bots+' máy':'');
    $('waitingRules').textContent = room.seconds+' giây/lượt · '+(room.penalize?'Phạt heo':'Không phạt heo')+
      (room.tease?' · Chọc quê':'');
    $('seats').replaceChildren(...room.players.map(p=>roster(p)));
    $('ready').hidden = !room.managed || room.me==null || player(room.me).ready;
    $('start').hidden = !host;
    $('editWaiting').hidden = !close;
    const tooFew = room.players.length+bots<2;
    $('start').disabled = missing>0 || tooFew;
    $('waitMessage').textContent = tooFew?'Cần thêm người. Hãy đóng bàn và chọn lại.':missing?'Chờ '+missing+' người sẵn sàng.'
      : host?'Mọi người đã sẵn sàng.':'Chờ quản trị viên chia bài.';
  } else if (room.phase==='finished') {
    $('outcome').textContent = room.me==null?'Kết quả ván '+room.round:'Bạn về hạng '+(room.places.indexOf(room.me)+1);
    $('caption').textContent = nameOf(room.places[0])+' về nhất';
    $('ranking').replaceChildren(...room.places.map((s,i)=>roster(player(s),i+1)));
    $('points').hidden = !room.penalize;
    $('points').textContent = 'Mỗi người xếp sau bạn được tính 1 điểm. Mỗi heo bị phạt trừ 1 điểm.';
    $('again').hidden = !host;
    $('reopen').hidden = !close;
    $('waitHost').hidden = host;
    if (previous?.phase==='playing') celebrate();
  } else playBoard(previous);
}

function subscribe() {
  if (channel) void supabase.removeChannel(channel);
  live = false;
  if (!room) {
    channel = supabase.channel('tl-invitations')
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'tl_signal'},refresh)
      .subscribe(status=>{
        if (room) return;
        live = status==='SUBSCRIBED';
        if (live) refresh();
      });
    return;
  }
  const id = room.id;
  channel = supabase.channel('tl-'+id)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'tl_signal',filter:'id=eq.'+id},({new:signal})=>{
      if (room?.id===id && signal.revision>room.revision) refresh();
    })
    .on('postgres_changes',{event:'DELETE',schema:'public',table:'tl_signal'},({old})=>{
      if (room?.id===id && old.id===id) refresh();
    })
    .subscribe(status=>{
      if (room?.id!==id) return;
      live = status==='SUBSCRIBED';
      if (live) refresh();
    });
}

function schedule() {
  clearTimeout(poll);
  if (document.hidden) return;
  let delay = live ? 10000 : !room ? 4000 : 2100;
  if (!$('retry').hidden) delay = 4000;
  else if (room?.phase==='playing') delay = Math.min(delay, Math.max(150,deadline-performance.now()+80));
  poll = setTimeout(refresh,delay);
}

function refresh() {
  if (!ready || document.hidden) return;
  if (busy) pendingRead = true;
  else void request();
}

const messages = {
  admin_only:'Chỉ quản trị viên được cấu hình bàn.',
  roster_changed:'Danh sách vừa thay đổi. Vui lòng chọn lại người chơi.',
  not_ready:'Còn người chưa sẵn sàng.',
  bad_settings:'Kiểm tra số người và thời gian lượt từ 10 đến 300 giây.',
  need_players:'Chưa đủ người chơi.',
  stale:'Bàn vừa thay đổi. Hãy kiểm tra lượt mới.',
  already_seated:'Bạn đang ở một bàn khác.',
  invalid_cards:'Bộ bài này không hợp lệ.',
  cannot_pass:'Bạn cần mở vòng bằng một lá hoặc một bộ.',
  wrong_turn:'Chưa đến lượt bạn.',
  host_only:'Chỉ chủ bàn được chia bài.',
};

// A tap during a background refresh is sent with the original version, never
// reinterpreted against the next turn. Lost write responses only trigger a read.
async function request(args={op:'sync'}) {
  const write = args.op!=='sync';
  if (busy) {
    if (write && !locked()) {
      queuedAction = args;
      document.body.classList.add('busy');
      controls();
    }
    return;
  }
  clearTimeout(poll);
  busy = true;
  writing = write;
  if (write) {
    message('');
    document.body.classList.add('busy');
    controls();
  }
  const sent = performance.now();
  try {
    const response = await bounded(supabase.rpc('tl_table',args));
    if (response.error) throw response.error;
    if (!$('retry').hidden || !ready || $('notice').querySelector('.connecting')) message('');
    const previous = room;
    const wasExpired = previous?.phase==='playing' && expired();
    const wasAdmin = admin;
    admin = response.data?.admin===true;
    room = response.data?.id ? response.data : null;
    deadline = turnDeadline(room,previous,deadline,sent,performance.now());
    if (!channel || previous?.id!==room?.id) subscribe();
    const changed = previous===undefined || wasAdmin!==admin || previous?.id!==room?.id || previous?.revision!==room?.revision;
    if (changed) {
      if (!room || previous?.id!==room.id || previous?.round!==room.round) {
        clearTimeout(tauntTimer);
        $('taunt').hidden = true;
        $('confirm').close();
        window.scrollTo(0,0);
      }
      render(previous);
      if (room && room.events.length>(previous?.events.length??0)) taunts(previous);
      if (!room && admin && reconfigure) {
        reconfigure = false;
        void configure(preferredSize,userId);
      }
    }
    updateClock();
    if ((changed || wasExpired) && !write) controls();
  } catch (error) {
    if (error.message==='forbidden') return location.replace('/tro-choi-tet');
    if (error.message==='roster_changed') void configure(preferredSize,userId);
    if (error.message==='stale') reconfigure = false;
    if (messages[error.message]) message(messages[error.message]);
    else message('Chưa nhận được phản hồi từ bàn. Đang kết nối lại…',true);
    if (write) pendingRead = true;
  } finally {
    busy = writing = false;
    document.body.classList.remove('busy');
    if (write) controls();
    if (queuedAction) {
      const next = queuedAction;
      queuedAction = null;
      if (next.table_id===room?.id && next.expected===room?.revision &&
          (!['play','pass'].includes(next.op) || !expired())) {
        void request(next);
      } else {
        reconfigure = false;
        message(messages.stale);
        controls();
        pendingRead = false;
        refresh();
      }
    } else if (pendingRead) {
      pendingRead = false;
      refresh();
    } else schedule();
  }
}

function act(op,params={}) {
  if (['play','pass'].includes(op) && expired()) return refresh();
  void request({op,table_id:room?.id,expected:room?.revision,...params});
}

$('help').onclick = ()=>{
  const size = room?.capacity ?? preferredSize;
  $('deckRule').textContent = (size===5?'Bàn GOAT · 65 lá':'Bàn cổ điển · 52 lá')+'. Mỗi người nhận 13 lá. Bài dư được để riêng.';
  $('limit').textContent = room?.seconds ?? $('secondsInput').value;
  for (const el of document.querySelectorAll('[data-goat-rule]')) el.hidden = size!==5;
  $('guide').showModal();
};
$('retry').onclick = ()=>ready ? refresh() : location.reload();
$('goatMode').onclick = ()=>chooseSize(5);
$('classicMode').onclick = ()=>chooseSize(4);
$('configure').onclick = ()=>configure(preferredSize,userId);
$('check').onclick = async ()=>{ await request(); if (!room && $('retry').hidden) message('Chưa có lời mời mới.'); };
$('ready').onclick = ()=>act('ready');
$('start').onclick = $('again').onclick = ()=>act('start');
function confirmExit(edit) {
  const close = room.manage && room.managed;
  $('question').textContent = close?'Đóng bàn cho tất cả?':'Rời bàn này?';
  $('exit').textContent = close?'Đóng bàn':'Rời bàn';
  $('leaveInfo').textContent = close?'Tất cả người chơi sẽ trở về sảnh Tiến lên.'
    : room.phase==='playing' ? 'Máy sẽ chơi thay bạn đến hết ván.' : 'Bạn sẽ rời khỏi bàn hiện tại.';
  $('confirm').showModal();
  $('exit').onclick = ()=>{
    reconfigure = edit;
    if (edit) {
      chooseSize(room.capacity);
      $('secondsInput').value = room.seconds;
      $('bots').checked = room.fill_bots;
      $('tease').checked = room.tease;
      $('penalize').checked = room.penalize;
    }
    act('leave');
  };
}
$('editWaiting').onclick = $('reopen').onclick = ()=>confirmExit(true);
$('leave').onclick = ()=>confirmExit(false);
$('sort').onclick = ()=>{ sortSuit = !sortSuit; drawHand(); controls(); };
$('hint').onclick = ()=>{
  selected.clear();
  room.hint.forEach(id=>selected.add(id));
  controls();
};
$('clear').onclick = ()=>{ selected.clear(); controls(); };
$('play').onclick = ()=>act('play',{cards:[...selected]});
$('pass').onclick = ()=>act('pass');

async function boot() {
  try {
    const session = await guardProtectedPage({needsAccess:true});
    if (!session) return;
    userId = session.userId;
    ready = true;
    window.addEventListener('online',refresh);
    window.addEventListener('pageshow',event=>{ if (event.persisted) refresh(); });
    document.addEventListener('visibilitychange',()=>{
      updateClock();
      refresh();
    });
    refresh();
  } catch { message('Chưa vào được trò chơi.',true); }
}
void boot();
