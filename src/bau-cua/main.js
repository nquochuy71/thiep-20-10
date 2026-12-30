import { bounded } from '../tet-games/network.js';
import { createIcons, ArrowLeft, ArrowRight, Flower2, Volume2, VolumeX, CircleHelp, Coins, Undo2, Eraser, Repeat2, Dices, UserRound, UsersRound, Trophy, History } from 'lucide';
import { supabase } from '../../utils/supabase.ts';
import { guardProtectedPage } from '../auth/client.js';
import { celebrate } from '../wheel/art.js';
import { adjustStake, names, empty, sum, hits, gain, practice, shakeSolo, nextSolo } from './game.js';

const $ = id => document.getElementById(id);
const art = ['bau','cua','tom','ca','ga','nai'].map(key=>new URL(`./${key}.svg`,import.meta.url).href);
const signed = n => (n>0 ? '+' : '')+n;
const freshControls = () => ({draft:empty(),undo:[],last:empty(),chip:5,subtract:false});
const controls = {solo:freshControls(),shared:freshControls()};
let solo = practice();
let shared, mode, pending, reading, queued, realtime, offset=0;
let audio, timer, rollingId, feedbackTimer;
let statsKey, lastSync = -Infinity;
const current = () => mode==='solo' ? solo : shared;
const input = () => controls[mode];
const clock = () => performance.now()+(mode==='shared' ? offset : 0);
const changed = () => input().draft.some((n,i)=>n!==current().stake[i]);
const dice = document.querySelector('.dice');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

createIcons({icons:{ArrowLeft,ArrowRight,Flower2,Volume2,VolumeX,CircleHelp,Coins,Undo2,Eraser,Repeat2,Dices,UserRound,UsersRound,Trophy,History}});
$('help').onclick = () => $('guide').showModal();
$('sound').onclick = () => {
  if (!window.AudioContext) return tip('Thiết bị không hỗ trợ âm thanh.');
  audio ??= new AudioContext();
  void audio.resume();
  const on = $('sound').getAttribute('aria-pressed') !== 'true';
  $('sound').setAttribute('aria-pressed',String(on));
  click();
};
// A short, percussive knock for chips and the dice inside the bowl.
function click() {
  if (!audio || $('sound').getAttribute('aria-pressed')!=='true') return;
  const osc = audio.createOscillator();
  const volume = audio.createGain();
  osc.frequency.value = 450+Math.random()*170;
  osc.frequency.exponentialRampToValueAtTime(140,audio.currentTime+.045);
  volume.gain.value=.12;
  volume.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.055);
  osc.connect(volume).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime+.06);
}

function tip(message) {
  clearTimeout(feedbackTimer);
  $('feedback').textContent = message;
  if (message) feedbackTimer=setTimeout(()=>{ $('feedback').textContent=''; },3500);
}
function ask(title,description) {
  const dialog = $('confirm');
  $('ask').textContent=title;
  $('message').textContent=description;
  dialog.returnValue='';
  return new Promise(resolve=>{
    dialog.onclose=()=>resolve(dialog.returnValue==='yes');
    dialog.showModal();
  });
}

function picture(face) {
  const img = document.createElement('img');
  img.src=art[face-1];
  img.alt=names[face-1];
  img.draggable=false;
  return img;
}

const tiles=names.map((name,i)=>{
  const tile=document.createElement('button');
  const title=document.createElement('b');
  const points=document.createElement('span');
  title.textContent=name;
  const img=picture(i+1);
  img.alt='';
  tile.append(img,title,points);
  tile.onclick=()=>{
    const {draft,chip,subtract}=input();
    if (subtract && !draft[i]) return tip(sum(draft)?'Hãy chọn linh vật đã có điểm để bớt.':'Bấm + Thêm để chọn điểm mới.');
    const next=adjustStake(draft,i,subtract?-chip:chip,current().points);
    if (!next) return tip('Không đủ điểm hoặc vượt mức 100 điểm mỗi lượt.');
    change(next);
    if (!reduced.matches) {
      points.getAnimations().forEach(animation=>animation.cancel());
      points.animate([{transform:'scale(.8)'},{transform:'scale(1.22)'},{transform:'scale(1)'}],{duration:200});
    }
  };
  $('tiles').append(tile);
  return {tile,points};
});
const chips=[1,5,10,20].map(n=>{
  const button=document.createElement('button');
  button.textContent=n;
  button.setAttribute('aria-label',n+' điểm mỗi lần chạm');
  button.onclick=()=>{input().chip=n; click(); render();};
  document.querySelector('.chips').append(button);
  return button;
});
for (const id of ['plus','minus']) {
  $(id).onclick=()=>{
    input().subtract=id==='minus';
    tip('');
    render();
  };
}
function change(values,remember=true) {
  if (pending || current().faces) return;
  if (remember) input().undo.push(input().draft);
  input().draft=[...values];
  tip('');
  click();
  render();
}
$('undo').onclick=()=>change(input().undo.pop(),false);
$('clear').onclick=()=>change(empty());
$('repeat').onclick=()=>change(input().last);
function choose(next) {
  if (pending || next===mode || (next==='shared' && !shared)) return;
  mode=next;
  if (mode==='solo' && !shared) $('connection').hidden=true;
  tip('');
  render();
  if (mode==='shared' && performance.now()-lastSync>1000) refresh();
}
$('solo').onclick=()=>choose('solo');
$('shared').onclick=()=>choose('shared');
$('open').onclick=()=>request('open');
$('submit').onclick=()=>request('bet');
$('shake').onclick=async()=>{
  const table=current();
  if (mode==='solo') {
    tip('');
    solo=shakeSolo(table,input().draft,clock());
    render();
  } else {
    const ready=table.leaders.filter(p=>p.ready).length;
    if (await ask('Xóc bát ngay?',ready+' người đã chốt điểm. Khi xóc, mọi lựa chọn sẽ được khóa.')
      && mode==='shared' && table.token===shared.token) request('shake');
  }
};
$('next').onclick=()=>{
  if (mode==='shared') return request('next');
  tip('');
  input().last=solo.stake;
  solo=nextSolo(solo);
  input().draft=empty();
  input().subtract=false;
  input().undo=[];
  render();
};
$('leave').onclick=async()=>{
  const local=mode==='solo';
  const token=shared?.token;
  if (!await ask(local?'Chơi lại từ đầu?':'Đóng bàn cho tất cả?', 'Điểm và lịch sử của bàn này sẽ được xóa.')) return;
  if (local) { tip(''); solo=practice(); statsKey=null; controls.solo=freshControls(); render(); }
  else if (token===shared.token) request('close');
};

function stats(table,show) {
  const key=mode+'-'+(table.revision ?? table.round)+'-'+show;
  if (statsKey===key) return;
  statsKey=key;
  $('ranking').hidden=mode!=='shared';
  if (mode==='shared') {
    const players=table.leaders;
    $('ready').textContent=players.filter(p=>p.ready).length+' đã chốt';
    $('scores').replaceChildren(...players.map((p,i)=>{
      const li=document.createElement('li');
      const title=document.createElement('span');
      const value=document.createElement('b');
      title.textContent=(i+1)+'. '+p.name+(p.me?' (Bạn)':'');
      value.textContent=p.points+' điểm'+(show?' ('+signed(p.net)+')':p.ready?' ✓':'');
      li.classList.toggle('me',p.me);
      li.append(title,value);
      return li;
    }));
    if (!players.length) $('scores').textContent='Chưa có ai chốt điểm.';
  }
  $('history').replaceChildren(...table.history.map((faces,i)=>{
    const row=document.createElement('div');
    row.append('Lượt '+(table.round-i-(show?0:1)),...faces.map(picture));
    return row;
  }));
  if (!table.history.length) $('history').textContent='Kết quả sẽ hiện sau lượt đầu tiên.';
}

// Only advance the countdown during the shake. Repaint the board once at the deadline.
function countdown(id) {
  if (id!==rollingId || document.hidden) return;
  const left=current().reveal-clock();
  if (left<=0) return render();
  const seconds=Math.ceil(left/1000);
  const label=seconds>3?'Đã khóa điểm':'Đang xóc… '+seconds;
  if ($('result').textContent!==label) $('result').textContent=label;
  const sound=audio && $('sound').getAttribute('aria-pressed')==='true';
  if (sound) click();
  timer=setTimeout(()=>countdown(id),Math.min(sound?215:1000,left-(seconds-1)*1000+2));
}

function reveal(table,left) {
  const id=mode+'-'+table.reveal;
  const shake=left>0;
  const tray=dice.parentElement;
  if (!table.faces) {
    rollingId=null;
    tray.className='tray';
    if (dice.childElementCount) dice.replaceChildren();
    return;
  }
  if (shake) {
    if (rollingId!==id) {
      rollingId=id;
      tray.className='tray rolling';
      dice.replaceChildren();
      $('arena').scrollIntoView({block:'nearest',behavior:reduced.matches?'instant':'smooth'});
      tray.style.setProperty('--delay',Math.min(0,left-4000)+'ms');
    }
    countdown(id);
    return;
  }
  if (tray.classList.contains('revealed') && rollingId===id) return;
  rollingId=id;
  tray.className='tray revealed';
  dice.replaceChildren(...table.faces.map(face=>{
    const cube=document.createElement('div');
    cube.className='cube';
    cube.append(picture(face),picture(face%6+1),picture((face+1)%6+1));
    return cube;
  }));
  if (left>-1200 && !document.hidden && input().celebrated!==id) {
    input().celebrated=id;
    click();
    if (table.net>0 && !reduced.matches) celebrate();
  }
}

function render() {
  clearTimeout(timer);
  if (!mode) return;
  const table=current();
  const local=mode==='solo';
  const host=local || table.host;
  $('game').hidden=false;
  $('solo').setAttribute('aria-pressed',String(local));
  $('shared').setAttribute('aria-pressed',String(!local));
  $('online').hidden=!shared?.round;
  $('waiting').hidden=!!table.round;
  $('room').hidden=!table.round;
  $('open').hidden=!host;
  $('open').disabled=!!pending;
  $('solo').disabled=!!pending;
  $('shared').disabled=!!pending || !shared;
  for (const [op,id] of [['open','open'],['bet','submit'],['shake','shake'],['next','next'],['close','leave']]) {
    $(id).setAttribute('aria-busy',String(pending===op));
  }
  if (!table.round) {
    $('welcome').textContent=host?'Mở bàn để mọi người cùng chơi.':'Chờ quản trị viên mở bàn hoặc chơi một mình.';
    return;
  }
  const {chip,draft,last,undo,subtract}=input();
  const left=table.reveal-clock();
  const rolling=left>0;
  const show=!!table.faces && !rolling;
  const editable=!table.faces && !pending;
  const amount=table.faces ? table.stake : draft;
  $('round').textContent='Lượt '+table.round;
  $('points').textContent=table.points-(rolling?table.net:0)-(show?0:sum(amount));
  $('sum').textContent='Đã chọn '+sum(amount);
  $('plus').setAttribute('aria-pressed',String(!subtract));
  $('minus').setAttribute('aria-pressed',String(subtract));
  $('minus').disabled=!editable || (!subtract && !sum(amount));
  $('plus').disabled=!editable;
  $('room').classList.toggle('subtract',subtract && editable);
  tiles.forEach(({tile,points},i)=>{
    const count=show?hits(i,table.faces):0;
    tile.classList.toggle('chosen',amount[i]>0);
    tile.classList.toggle('hit',count>0);
    tile.disabled=!editable;
    const badge=show ? (count?'×'+count+' ':'')+(amount[i]?signed(gain(amount[i],count)):'') :
      amount[i] || '';
    if (points.textContent!==String(badge)) points.textContent=badge;
    tile.setAttribute('aria-label',names[i]+', '+amount[i]+' điểm'+(show?', xuất hiện '+count+' lần':''));
  });
  chips.forEach(button=>{
    button.setAttribute('aria-pressed',String(+button.textContent===chip));
    button.disabled=!editable;
  });
  $('tools').hidden=!!table.faces;
  $('undo').disabled=!editable || !undo.length;
  $('clear').disabled=!editable || !sum(draft);
  $('repeat').disabled=!editable || !sum(last) || sum(last)>table.points;
  $('submit').hidden=local || !!table.faces;
  $('submit').disabled=!editable || !changed();
  $('submit').textContent=pending==='bet'?'Đang gửi…':!changed() && sum(draft)?'Đã chốt ✓':
    sum(table.stake)?(sum(draft)?'Cập nhật điểm':'Hủy điểm đã chốt'):'Chốt điểm';
  $('shake').hidden=!host || !!table.faces;
  $('shake').disabled=!editable || (local?!sum(draft):changed() || !table.leaders.some(p=>p.ready));
  $('next').hidden=!host || !show;
  $('next').disabled=!!pending;
  $('leave').hidden=!host || rolling;
  $('leave').disabled=!!pending;
  $('leave').textContent=local?'Chơi lại từ đầu':'Đóng bàn chung';
  $('actions').hidden=rolling || (show && !host);
  $('ranking').parentElement.hidden=rolling;
  reveal(table,left);
  if (rolling) return;
  if (show) {
    const net=sum(table.stake)?signed(table.net)+' điểm':'Bạn đang xem';
    const total=document.createElement('b');
    total.textContent=' '+net;
    $('result').replaceChildren(table.faces.map(f=>names[f-1]).join(' · '),total);
    $('feedback').textContent=input().missed?'Bàn đã khóa trước khi bạn chốt thay đổi. Chỉ điểm đã gửi được tính.':table.points===0?'Lượt sau bạn nhận 20 điểm để chơi tiếp.':host?'':'Chờ chủ bàn mở lượt tiếp theo.';
    clearTimeout(feedbackTimer);
  } else {
    $('result').textContent=subtract ? (sum(draft) ? 'Chạm linh vật để bớt '+chip+' điểm' : 'Bấm + Thêm để chọn điểm mới') : local ? (sum(draft)?'Sẵn sàng xóc bát!':'Chọn điểm rồi chạm vào linh vật') :
      changed()?'Chưa gửi thay đổi':sum(draft)?'Đã chốt điểm · Có thể sửa trước khi xóc':'Chọn linh vật rồi bấm Chốt điểm';
  }
  stats(table,show);
}

function accept(data) {
  if (shared && data.revision<shared.revision) return;
  const before=shared;
  const missed=before && !before.faces && data.faces && data.round===before.round &&
    controls.shared.draft.some((n,i)=>n!==data.stake[i]);
  shared=data;
  if (!mode) mode=data.round?'shared':'solo';
  if (before && before.revision===data.revision && before.host===data.host) return;
  if (!before || !data.round || !before.round || before.round>data.round) controls.shared=freshControls();
  const c=controls.shared;
  if (!before || before.token!==data.token || before.edit!==data.edit) {
    if (before?.faces && data.round===before.round+1) c.last=before.stake;
    c.missed=missed;
    c.subtract=false;
    c.draft=data.stake;
    c.undo=[];
    if (mode==='shared') tip('');
  }
  if (!before || mode==='shared') {
    if (!pending) render();
  }
  else $('online').hidden=!data.round;
}

async function request(op='read') {
  const write=op!=='read';
  if (write && pending) return;
  if (!write && (reading || pending)) { queued=true; return; }
  const params={op,expected:shared?.token ?? null};
  if (op==='bet') Object.assign(params,{bets:[...controls.shared.draft],edit_no:shared.edit});
  if (write) { pending=op; render(); }
  else reading=true;
  const start=performance.now();
  try {
    const {data,error}=await bounded(supabase.rpc('bau_play',params));
    if (error) throw error;
    $('connection').hidden=true;
    if (shared && data.revision<shared.revision) return;
    const end=performance.now();
    lastSync=end;
    if (!shared || end-start<650) offset=data.now-(start+end)/2;
    accept(data);
  } catch (e) {
    if (e.message==='forbidden') return location.replace('/tro-choi-tet');
    if (write) {
      tip('Chưa thực hiện được. Hãy kiểm tra điểm và lượt hiện tại.');
      queued=true;
    } else {
      $('connection').textContent='Chưa đồng bộ được bàn chung. Đang thử lại…';
      $('connection').hidden=false;
    }
  } finally {
    if (write) { pending=null; render(); }
    else reading=false;
    if (queued && !reading && !pending) { queued=false; refresh(); }
  }
}
function refresh() { if (!document.hidden) void request(); }
async function boot() {
  const session=await guardProtectedPage({needsAccess:true});
  if (!session) return;
  $('game').hidden=false;
  refresh();
  supabase.channel('bau-cua').on('postgres_changes',{event:'UPDATE',schema:'public',table:'bau_signal'},refresh)
    .subscribe(status=>{realtime=status==='SUBSCRIBED';if(realtime && !reading) refresh();});
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) clearTimeout(timer);
    else {
      if (current()?.faces) render();
      refresh();
    }
  });
  window.addEventListener('online',refresh);
  window.addEventListener('pageshow', event=>{if(event.persisted) refresh();});
  setInterval(refreshIfNeeded,1500);
}
function refreshIfNeeded() {
  const interval=!$('connection').hidden ? 4000 : realtime ? 12000 : mode==='solo' ? 6000 : 1200;
  if (!pending && !reading && performance.now()-lastSync>=interval) refresh();
}
boot().catch(()=>{ $('connection').textContent='Không vào được bàn. Vui lòng tải lại trang.'; });
