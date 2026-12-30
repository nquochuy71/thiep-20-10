import { ArrowDownUp, ArrowLeft, ArrowRight, Bot, CircleHelp, Copy, Lightbulb, LogOut,
  RefreshCw, Spade, Timer, Trophy, Users, X, createIcons } from 'lucide';
import { guardProtectedPage } from '../auth/client.js';
import { supabase } from '../../utils/supabase.ts';
import { celebrate } from '../wheel/art.js';
import { byRank, bySuit, cardName, combination, ranks, selection, suits } from './game.js';

createIcons({icons:{ArrowDownUp,ArrowLeft,ArrowRight,Bot,CircleHelp,Copy,Lightbulb,
  LogOut,RefreshCw,Spade,Timer,Trophy,Users,X}});
const $ = id => document.getElementById(id);
const selected = new Set();
let room, channel, poll, deadline, messageTimer;
let preferredSize = 5;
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
  $('practiceTitle').textContent = 'Chơi ngay với '+(size-1)+' máy';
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
      if (writing) return;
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
  $('sort').disabled = hand.length<2;
}

function controls() {
  if (room?.phase!=='playing') return;
  const {message:description,valid} = selection([...selected],room);
  $('choice').textContent = description;
  $('clear').hidden = !selected.size;
  $('hint').disabled = writing || !room.hint;
  $('pass').disabled = writing || room.turn!==room.me || !room.pile.length;
  $('play').disabled = writing || !valid;
  for (const card of $('hand').children)
    card.setAttribute('aria-pressed',String(selected.has(Number(card.dataset.card))));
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
  if (place) row.append(node('span',p.count ? 'Còn '+p.count+' lá' : 'Hết bài'));
  else if (p.seat===room.host) row.append(node('span','Chủ bàn'));
  return row;
}

function opponent(offset) {
  const seat = (room.me+offset)%room.capacity;
  const p = player(seat);
  const place = room.places.indexOf(seat);
  const passed = room.passed.includes(seat);
  const slot = node('div','','opponent pos'+offset+(room.turn===seat?' active':'')+(passed?' skipped':''));
  const status = place>=0 ? 'Hạng '+(place+1) : passed ? 'Đã bỏ' : p.count+' lá';
  const label = node('strong',p.name);
  label.title = p.name;
  slot.append(avatar(p),label,node('span',status,'count'));
  return slot;
}

function updateClock() {
  if (room?.phase!=='playing') return;
  const ms = Math.max(0,deadline-performance.now());
  $('seconds').textContent = Math.ceil(ms/1000)+'s';
  $('timer').classList.toggle('urgent',ms<10000 && !player(room.turn).bot);
  $('bar').style.transform = 'scaleX('+Math.min(1,ms/(player(room.turn).bot?1400:40000))+')';
}

function playBoard(previous) {
  const mine = room.turn===room.me;
  $('round').textContent = 'Ván '+room.round;
  $('turn').textContent = mine ? 'Đến lượt bạn' : 'Lượt '+nameOf(room.turn);
  $('turn').classList.toggle('mine',mine);
  $('goatBadge').hidden = room.capacity!==5;
  $('opponents').classList.toggle('five',room.capacity===5);
  $('opponents').replaceChildren(...Array.from({length:room.capacity-1},(_,i)=>opponent(room.capacity-1-i)));
  if (previous?.phase!=='playing' || String(previous.pile)!==String(room.pile)) {
    $('pile').replaceChildren(...room.pile.map(id=>face(id)));
    $('pile').classList.toggle('long',room.pile.length>8);
    $('combo').textContent = room.pile.length ? nameOf(room.leader)+' · '+combination(room.pile,room.capacity).label
      : room.opening ? 'Mở ván bằng 3♠' : 'Vòng mới';
  }
  if (previous?.phase!=='playing' || String(previous.hand)!==String(room.hand)) {
    selected.clear();
    drawHand();
  }
  if (room.passed.includes(room.me)) selected.clear();
  controls();
  updateClock();
}

function render(previous) {
  $('lobby').hidden = Boolean(room);
  $('room').hidden = !room;
  if (!room) {
    $('code').value = '';
    $('confirm').close();
    return;
  }
  const host = room.host===room.me;
  $('roomCode').textContent = room.code;
  $('waiting').hidden = room.phase!=='waiting';
  $('table').hidden = room.phase!=='playing';
  $('results').hidden = room.phase!=='finished';
  if (room.phase==='waiting') {
    const free = room.capacity-room.players.length;
    $('waitingTitle').textContent = (room.capacity===5?'Bàn GOAT':'Bàn cổ điển')+' · '+room.players.length+'/'+room.capacity;
    $('seats').replaceChildren(...Array.from({length:room.capacity},(_,i)=>roster(player(i))));
    $('start').hidden = !host;
    $('start').textContent = free ? 'Thêm '+free+' máy và bắt đầu' : 'Chia bài';
    $('waitMessage').textContent = !host ? 'Chờ chủ bàn chia bài.' : free ? 'Hoặc đợi thêm '+free+' người vào bàn.' : 'Đã đủ '+room.capacity+' người chơi.';
  } else if (room.phase==='finished') {
    $('outcome').textContent = 'Bạn về hạng '+(room.places.indexOf(room.me)+1);
    $('caption').textContent = 'Ván '+room.round+' · '+nameOf(room.places[0])+' mở bài ván tiếp theo';
    $('ranking').replaceChildren(...room.places.map((s,i)=>roster(player(s),i+1)));
    $('again').hidden = $('reopen').hidden = !host;
    $('waitHost').hidden = host;
    if (previous?.phase==='playing') celebrate();
  } else playBoard(previous);
}

function subscribe() {
  if (channel) void supabase.removeChannel(channel);
  live = false;
  if (!room) { channel = null; return; }
  const id = room.id;
  channel = supabase.channel('tl-'+id)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'tl_signal',filter:'id=eq.'+id},({new:signal})=>{
      if (room?.id===id && signal.revision>room.revision) refresh();
    })
    .subscribe(status=>{
      if (room?.id!==id) return;
      live = status==='SUBSCRIBED';
      if (live) refresh();
    });
}

function schedule() {
  clearTimeout(poll);
  if (document.hidden || (!room && $('retry').hidden)) return;
  let delay = live ? 12000 : 2100;
  if (!$('retry').hidden) delay = 4000;
  else if (room.phase==='playing') delay = Math.min(delay, Math.max(150,deadline-performance.now()+80));
  poll = setTimeout(refresh,delay);
}

function refresh() {
  if (!ready || document.hidden) return;
  if (busy) pendingRead = true;
  else void request();
}

const messages = {
  full:'Bàn đã đủ người chơi.',
  unavailable:'Không tìm thấy bàn chờ. Kiểm tra lại mã hoặc hỏi chủ bàn.',
  stale:'Bàn vừa thay đổi. Hãy kiểm tra lượt mới.',
  already_seated:'Bạn đang ở một bàn khác.',
  invalid_cards:'Bộ bài này không hợp lệ.',
  cannot_pass:'Bạn cần mở vòng bằng một lá hoặc một bộ.',
  wrong_turn:'Chưa đến lượt bạn.',
  host_only:'Chỉ chủ bàn được chia bài.',
  need_four:'Chưa đủ 4 người chơi.',
  need_five:'Chưa đủ 5 người chơi.',
};

// A tap during a background refresh is sent with the original version, never
// reinterpreted against the next turn. Lost write responses only trigger a read.
async function request(args={op:'sync'}) {
  const write = args.op!=='sync';
  if (busy) {
    if (write && !writing && !queuedAction) queuedAction = args;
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
  try {
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),10000);
    let response;
    try { response = await supabase.rpc('tl_play',args).abortSignal(controller.signal); }
    finally { clearTimeout(timeout); }
    if (response.error) throw response.error;
    if (!$('retry').hidden || !ready || $('notice').querySelector('.connecting')) message('');
    const previous = room;
    room = response.data;
    if (room) room.capacity ??= 4;
    deadline = performance.now()+Math.max(0,room?.ms || 0);
    if (previous?.id!==room?.id) subscribe();
    if (previous===undefined || previous?.id!==room?.id || previous?.revision!==room?.revision)
      render(previous);
  } catch (error) {
    if (error.message==='forbidden') return location.replace('/tro-choi-tet');
    if (messages[error.message]) message(messages[error.message]);
    else message('Chưa nhận được phản hồi từ bàn. Đang kết nối lại…',true);
    if (write) pendingRead = true;
  } finally {
    busy = writing = false;
    document.body.classList.remove('busy');
    controls();
    if (queuedAction) {
      const next = queuedAction;
      queuedAction = null;
      void request(next);
    } else if (pendingRead) {
      pendingRead = false;
      refresh();
    } else schedule();
  }
}

function act(op,params={}) {
  void request({op,room_code:room?.code,expected:room?.revision,...params});
}

$('help').onclick = ()=>{
  const size = room?.capacity ?? preferredSize;
  $('deckRule').textContent = (size===5?'Bàn GOAT':'Bàn cổ điển')+' chia '+size*13+' lá cho '+size+' người, mỗi người 13 lá.';
  for (const el of document.querySelectorAll('[data-goat-rule]')) el.hidden = size!==5;
  $('guide').showModal();
};
$('retry').onclick = ()=>ready ? refresh() : location.reload();
$('goatMode').onclick = ()=>chooseSize(5);
$('classicMode').onclick = ()=>chooseSize(4);
$('create').onclick = ()=>act(preferredSize===5?'create_goat':'create');
$('practice').onclick = ()=>act(preferredSize===5?'practice_goat':'practice');
$('join').onsubmit = event=>{
  event.preventDefault();
  act('join',{room_code:$('code').value.trim().toUpperCase()});
};
$('start').onclick = ()=>act(room.players.length===room.capacity?'start':'bots');
$('again').onclick = ()=>act(room.players.some(p=>p.bot)?'bots':'start');
$('reopen').onclick = ()=>act('wait');
$('copy').onclick = async ()=>{
  const code = room.code;
  try {
    await navigator.clipboard.writeText(code);
    message('Đã sao chép mã bàn '+code);
  } catch { message('Mã bàn để gửi cho bạn bè là '+code); }
};
$('leave').onclick = ()=>{
  $('leaveInfo').textContent = room.players.filter(p=>!p.bot).length===1 ? 'Bàn sẽ đóng khi bạn rời đi.'
    : room.phase==='playing' ? 'Máy sẽ chơi thay bạn đến hết ván.' : 'Bạn sẽ rời khỏi bàn hiện tại.';
  $('confirm').showModal();
};
$('exit').onclick = ()=>act('leave');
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
    if (!await guardProtectedPage({needsAccess:true})) return;
    ready = true;
    setInterval(updateClock,250);
    window.addEventListener('online',refresh);
    window.addEventListener('pageshow',event=>{ if (event.persisted) refresh(); });
    document.addEventListener('visibilitychange',refresh);
    refresh();
  } catch { message('Chưa vào được trò chơi.',true); }
}
void boot();
