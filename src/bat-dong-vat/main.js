import {
  ArrowLeft,
  CircleHelp,
  createElement,
  createIcons,
  Hand,
  LogOut,
  PawPrint,
  RefreshCw,
  Timer,
  Trophy,
  Undo2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide';
import { guardProtectedPage } from '../auth/client.js';
import { bounded } from '../tet-games/network.js';
import { supabase } from '../../utils/supabase.ts';
import { celebrate } from '../wheel/art.js';
import { createSafariAudio } from './audio.js';
import {
  ANIMAL_SPECIES,
  clampAimDirection,
  countRemainingBySpecies,
  createLassoState,
  createSafariArena,
  FIXED_DT,
  generateAnimals,
  getPlayerPost,
  MATCH_MS,
  PLAYER_THEMES,
  pullLasso,
  releaseLasso,
  SPECIES_BY_ID,
  stepAnimals,
  stepLassos,
  throwLasso,
  TOTAL_ANIMALS,
} from './engine.js';
import { createSafariRenderer } from './renderer.js';
import { setupSafariTable } from './setup.js';

createIcons({
  icons: {
    ArrowLeft,
    CircleHelp,
    Hand,
    LogOut,
    PawPrint,
    RefreshCw,
    Timer,
    Trophy,
    Undo2,
    Users,
    Volume2,
    VolumeX,
    X,
  },
});

const $ = (id) => document.getElementById(id);
const audio = createSafariAudio();
const renderer = createSafariRenderer($('arenaCanvas'));

let userId = null;
let ready = false;
let admin = false;
let room = null;
let arena = null;
let busy = false;
let writing = false;
let pendingRead = false;
let signalChannel = null;
let gameChannel = null;
let gameChannelRoomId = null;
let signalLive = false;
let gameLive = false;
let pollTimer = null;
let messageTimer = null;
let finishTimer = null;
let finishSubmittedForRound = null;
let rafId = null;
let lastFrameMs = 0;
let physAccum = 0;
let lastSyncSendMs = 0;
let syncSeq = 0;
let lastRecvSeq = 0;
let lastTimerStr = '';
let lastScoreSig = '';
let lastActionSig = '';
let lastSpeciesSig = '';
let activeRoundKey = '';
let cachedCanvasRect = null;

// Match simulation state
let matchDeadlineMs = 0;
let matchOverLocal = false;
let animals = [];
const lassos = new Map(); // seat -> lasso
const scoresBySeat = new Map();
const caughtBySeat = new Map();

// Aiming state
const aim = { active: false, pointerId: null, dirX: 0, dirY: -1, dist: 240 };

const MESSAGES = {
  admin_only: 'Chỉ quản trị viên mới được tạo bàn.',
  roster_changed: 'Danh sách người chơi vừa thay đổi. Vui lòng chọn lại.',
  bad_settings: 'Hãy chọn từ 2 đến 4 người chơi.',
  not_ready: 'Còn người chơi chưa bấm Sẵn sàng.',
  need_players: 'Cần tối thiểu 2 người chơi để bắt đầu.',
  host_only: 'Chỉ quản trị viên được bắt đầu trận.',
  stale: 'Bàn vừa cập nhật trạng thái mới.',
  wrong_phase: 'Thao tác không phù hợp ở trạng thái hiện tại.',
};

const configure = setupSafariTable(supabase, act, showMessage);

function showMessage(text, retry = false) {
  clearTimeout(messageTimer);
  $('notice').hidden = !text;
  $('notice').textContent = text;
  $('retryBtn').hidden = !retry;
  if (text && !retry) messageTimer = setTimeout(() => showMessage(''), 3400);
}

function setIcon(button, iconDef) {
  const old = button.querySelector('svg');
  const next = createElement(iconDef);
  if (old) old.replaceWith(next);
  else button.prepend(next);
}

function node(tag, text = '', cls = '') {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}

function formatClock(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function syncConnIndicator() {
  const dot = $('connDot');
  if (!dot) return;
  const ok = signalLive && (room?.phase !== 'playing' || gameLive);
  dot.classList.toggle('is-live', ok);
  dot.setAttribute('aria-label', ok ? 'Đã kết nối trực tiếp' : 'Đang đồng bộ kết nối');
  dot.title = ok ? 'Kết nối trực tiếp ổn định' : 'Đang đồng bộ lại kết nối…';
}

function setActionBusy(op, isBusy) {
  writing = isBusy;
  const notReady = room?.phase === 'waiting' ? room.players.filter((p) => !p.ready).length : 0;
  const hasLeft = room?.players?.some((p) => p.left) ?? false;
  if ($('readyBtn')) $('readyBtn').disabled = isBusy;
  if ($('startBtn')) $('startBtn').disabled = isBusy || notReady > 0 || (room?.players?.length ?? 0) < 2;
  if ($('rematchBtn')) $('rematchBtn').disabled = isBusy || hasLeft;

  if (op === 'ready') $('readyBtn').textContent = isBusy ? 'Đang gửi…' : 'Sẵn sàng';
  else if (op === 'start') {
    $('startBtn').textContent = isBusy ? 'Đang bắt đầu…' : 'Bắt đầu trận đấu';
    $('rematchBtn').textContent = isBusy ? 'Đang mở ván…' : 'Chơi ván mới';
  } else if (op === 'create') {
    $('createBtn').textContent = isBusy ? 'Đang tạo bàn…' : 'Tạo bàn & mời vào trận';
    const picked = document.querySelectorAll('#peopleList input[type="checkbox"]:checked').length;
    $('createBtn').disabled = isBusy || picked < 2 || picked > 4;
  }
}

function resetMatchState(nowMs = performance.now()) {
  physAccum = 0;
  syncSeq = 0;
  lastRecvSeq = 0;
  lastTimerStr = '';
  lastScoreSig = '';
  lastActionSig = '';
  lastSpeciesSig = '';
  matchOverLocal = false;
  aim.active = false;
  aim.pointerId = null;
  lassos.clear();
  scoresBySeat.clear();
  caughtBySeat.clear();
  renderer.clearFx();

  if (!room) {
    arena = null;
    animals = [];
    return;
  }

  // Compute remaining time accurately if player joined slightly after start
  const elapsed = room.startedAtMs && room.serverNowMs ? Math.max(0, room.serverNowMs - room.startedAtMs) : 0;
  matchDeadlineMs = nowMs + Math.max(0, MATCH_MS - elapsed);

  arena = createSafariArena(room.capacity);
  animals = generateAnimals(arena, room.arenaSeed || 1);
  for (const p of room.players) {
    lassos.set(p.seat, createLassoState(arena, p.seat));
    scoresBySeat.set(p.seat, 0);
    caughtBySeat.set(p.seat, 0);
  }
  syncActionDeck(true);
  renderScoreboard(true);
  renderSpeciesStrip(true);
}

function syncActionDeck(force = false) {
  if (!room || room.phase !== 'playing') return;
  const isPlayer = room.me !== null && room.me !== undefined;
  const deck = $('actionDeck');
  deck.hidden = !isPlayer;
  if (!isPlayer) return;

  const myLasso = lassos.get(room.me);
  const state = myLasso?.state ?? 'idle';
  const target = myLasso?.animalId !== null && myLasso?.animalId !== undefined
    ? animals.find((a) => a.id === myLasso.animalId)
    : null;
  const done = myLasso?.pullsDone ?? 0;
  const needed = myLasso?.pullsNeeded ?? 0;

  const sig = `${state}|${target?.id ?? ''}|${done}|${needed}`;
  if (!force && sig === lastActionSig) return;
  lastActionSig = sig;

  const pullBtn = $('pullBtn');
  const releaseBtn = $('releaseBtn');
  const fill = $('pullFill');
  const label = $('pullLabel');
  const sub = $('pullSub');
  const status = $('hookStatus');

  if (state === 'hooked' && target) {
    const pct = needed > 0 ? Math.min(100, Math.round((done / needed) * 100)) : 0;
    pullBtn.disabled = false;
    pullBtn.classList.add('is-hooked');
    releaseBtn.disabled = false;
    fill.style.width = `${pct}%`;
    label.textContent = 'KÉO LIÊN TỤC!';
    sub.textContent = `${done} / ${needed} lần (+${target.points}đ)`;
    status.replaceChildren(
      node('span', `Đã móc: ${target.name}`),
      node('strong', `+${target.points} điểm`)
    );
  } else if (state === 'reeling' && target) {
    pullBtn.disabled = true;
    pullBtn.classList.remove('is-hooked');
    releaseBtn.disabled = true;
    fill.style.width = '100%';
    label.textContent = 'Đang kéo về…';
    sub.textContent = `${target.name} (+${target.points}đ)`;
    status.textContent = `Tuyệt vời! Đang kéo ${target.name} vào cọc…`;
  } else if (state === 'throwing' || state === 'retracting') {
    pullBtn.disabled = true;
    pullBtn.classList.remove('is-hooked');
    releaseBtn.disabled = true;
    fill.style.width = '0%';
    label.textContent = state === 'throwing' ? 'Đang quăng dây…' : 'Đang thu dây…';
    sub.textContent = 'Chờ dây về';
    status.textContent = state === 'throwing' ? 'Dây thòng lọng đang bay ra!' : 'Đang thu dây về cọc…';
  } else {
    pullBtn.disabled = true;
    pullBtn.classList.remove('is-hooked');
    releaseBtn.disabled = true;
    fill.style.width = '0%';
    label.textContent = 'Kéo';
    sub.textContent = 'Quăng trúng thú sẽ sáng';
    status.textContent = 'Chạm & kéo trên sân để nhắm, thả tay quăng dây!';
  }
}

function renderSpeciesStrip(force = false) {
  if (!room || room.phase !== 'playing') return;
  const { bySpecies, total } = countRemainingBySpecies(animals);
  const sig = ANIMAL_SPECIES.map((s) => bySpecies.get(s.id) ?? 0).join(',');
  if (!force && sig === lastSpeciesSig) return;
  lastSpeciesSig = sig;

  const chip = $('herdChip');
  if (chip) chip.textContent = `Còn ${total}/${TOTAL_ANIMALS} con`;

  const strip = $('speciesStrip');
  if (!strip) return;
  const pills = ANIMAL_SPECIES.map((sp) => {
    const rem = bySpecies.get(sp.id) ?? 0;
    const cls = 'sp-pill' + (sp.points >= 30 ? ' is-rare' : '') + (rem === 0 ? ' is-empty' : '');
    return node('span', `${sp.name}: ${rem}`, cls);
  });
  strip.replaceChildren(...pills);
}

function renderScoreboard(force = false) {
  if (!room || room.phase !== 'playing') return;
  const sig = room.players.map((p) => `${p.seat}:${scoresBySeat.get(p.seat) ?? 0}:${caughtBySeat.get(p.seat) ?? 0}`).join(',');
  if (!force && sig === lastScoreSig) return;
  lastScoreSig = sig;

  const ordered = [...room.players].sort((a, b) => (scoresBySeat.get(b.seat) ?? 0) - (scoresBySeat.get(a.seat) ?? 0) || a.seat - b.seat);
  const rows = ordered.map((p) => {
    const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
    const isSelf = p.seat === room.me;
    const pts = scoresBySeat.get(p.seat) ?? 0;
    const li = node('li', '', 'score-row' + (isSelf ? ' is-self' : ''));
    if (isSelf) li.style.borderColor = theme.main;
    const dot = node('span', String(p.seat + 1), 'score-dot');
    dot.style.background = theme.main;
    li.append(
      dot,
      node('strong', p.name + (isSelf ? ' (bạn)' : ''), 'score-name'),
      node('span', `${pts} đ`, 'score-val')
    );
    return li;
  });
  $('scoreboard').replaceChildren(...rows);
}

function renderRoster(listEl, players, showResults = false) {
  const rows = players.map((p, idx) => {
    const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
    const isSelf = p.seat === room.me;
    const li = node('li', '', isSelf ? 'is-self' : '');
    if (isSelf) {
      li.style.borderColor = theme.main;
      li.style.background = theme.softBg;
    }
    const swatch = node('span', showResults ? `#${idx + 1}` : String(p.seat + 1), 'swatch');
    swatch.style.background = theme.main;
    const copy = node('span', '', 'row-copy');
    const meta = showResults
      ? `${theme.colorName} · Bắt được ${p.caught} con`
      : `${theme.colorName} · Cọc ${p.seat + 1}`;
    copy.append(node('strong', p.name + (isSelf ? ' (bạn)' : '')), node('small', meta));
    const status = node(
      'span',
      showResults
        ? `${p.score} điểm`
        : p.left
          ? 'Đã rời'
          : p.ready
            ? 'Sẵn sàng'
            : 'Đang chờ',
      'row-status' + (!showResults && p.ready ? ' ok' : '')
    );
    li.append(swatch, copy, status);
    return li;
  });
  listEl.replaceChildren(...rows);
}

function render(previous) {
  const isPlaying = room?.phase === 'playing';
  document.body.classList.toggle('is-playing', isPlaying);
  $('lobby').hidden = Boolean(room);
  $('room').hidden = !room;

  if (!room) {
    stopLoop();
    clearTimeout(finishTimer);
    $('confirmDialog').close();
    $('invitationPanel').hidden = admin;
    $('setupForm').hidden = !admin;
    if (admin && (!previous || previous.id)) void configure(userId);
    return;
  }

  const host = room.manage;
  $('roomTitle').textContent = `Bắt động vật · ${room.capacity} người (2 phút)`;
  $('leaveLabel').textContent = host ? 'Đóng bàn' : 'Rời bàn';
  $('waitingPanel').hidden = room.phase !== 'waiting';
  $('arenaSection').hidden = !isPlaying;
  $('resultsPanel').hidden = room.phase !== 'finished';

  if (room.phase === 'waiting') {
    stopLoop();
    clearTimeout(finishTimer);
    const notReady = room.players.filter((p) => !p.ready).length;
    $('waitingTitle').textContent = `${room.capacity} người · Thảo nguyên 68 con thú`;
    renderRoster($('waitingRoster'), room.players, false);
    const myRow = room.players.find((p) => p.seat === room.me);
    $('readyBtn').hidden = !myRow || myRow.ready;
    $('readyBtn').disabled = writing;
    $('startBtn').hidden = !host;
    $('startBtn').disabled = writing || notReady > 0 || room.players.length < 2;
    $('waitHint').textContent =
      room.players.length < 2
        ? 'Cần ít nhất 2 người chơi.'
        : notReady > 0
          ? `Đang chờ ${notReady} người bấm Sẵn sàng.`
          : host
            ? 'Mọi người đã sẵn sàng! Nhấn Bắt đầu để vào săn thú.'
            : 'Bạn đã sẵn sàng. Chờ quản trị viên bắt đầu.';
  } else if (isPlaying) {
    const roundKey = `${room.id}:${room.round}`;
    if (roundKey !== activeRoundKey) {
      activeRoundKey = roundKey;
      finishSubmittedForRound = null;
      resetMatchState(performance.now());
    }

    const mySeat = room.me;
    const isPlayer = mySeat !== null && mySeat !== undefined;
    const myBadge = $('myBadge');
    if (isPlayer) {
      const theme = PLAYER_THEMES[mySeat] ?? PLAYER_THEMES[0];
      const dot = node('span', '', 'badge-dot');
      dot.style.background = theme.main;
      myBadge.style.borderColor = theme.main;
      myBadge.replaceChildren(dot, node('span', `Bạn: ${theme.colorName}`));
    } else {
      myBadge.style.borderColor = '#14532d';
      myBadge.replaceChildren(node('span', 'Quản trị · Xem trực tiếp'));
    }

    syncConnIndicator();
    renderer.resize();
    syncActionDeck(true);
    renderScoreboard(true);
    renderSpeciesStrip(true);
    startLoop();
  } else if (room.phase === 'finished') {
    stopLoop();
    clearTimeout(finishTimer);
    const ordered = room.places
      .map((seat) => room.players.find((p) => p.seat === seat))
      .filter(Boolean);
    const top = ordered[0];
    if (room.tied) {
      $('resultHeadline').textContent = 'Hòa điểm!';
      $('resultSub').textContent = top ? `Cùng đạt ${top.score} điểm cao nhất.` : 'Trận đấu khép lại với tỷ số hòa.';
    } else if (top) {
      $('resultHeadline').textContent = top.seat === room.me ? 'Bạn là Thợ săn số 1!' : `${top.name} chiến thắng!`;
      $('resultSub').textContent = `Đạt ${top.score} điểm với ${top.caught} con thú bắt được.`;
    }
    renderRoster($('resultRanking'), ordered, true);
    $('rematchBtn').hidden = !host || room.players.some((p) => p.left);
    $('rematchBtn').disabled = writing;
    $('closeAfterBtn').hidden = !host;
    $('waitHostHint').hidden = host;
    if (previous?.phase === 'playing') {
      audio.playFinish();
      celebrate();
    }
  }
}

// =========================================================
// REALTIME: bdv_signal & BROADCAST
// =========================================================
function subscribeSignal() {
  if (signalChannel) {
    void supabase.removeChannel(signalChannel);
    signalChannel = null;
  }
  signalLive = false;
  if (!room) {
    signalChannel = supabase
      .channel('bdv-invitations')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bdv_signal' }, refresh)
      .subscribe((status) => {
        if (room) return;
        signalLive = status === 'SUBSCRIBED';
        syncConnIndicator();
        if (signalLive) refresh();
      });
    return;
  }
  const id = room.id;
  signalChannel = supabase
    .channel(`bdv-sig-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bdv_signal', filter: `id=eq.${id}` }, ({ new: sig }) => {
      if (room?.id === id && sig.revision > room.revision) refresh();
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'bdv_signal' }, ({ old }) => {
      if (room?.id === id && old.id === id) refresh();
    })
    .subscribe((status) => {
      if (room?.id !== id) return;
      signalLive = status === 'SUBSCRIBED';
      syncConnIndicator();
      if (signalLive) refresh();
    });
}

function disconnectGameChannel() {
  if (gameChannel) {
    void supabase.removeChannel(gameChannel);
    gameChannel = null;
  }
  gameChannelRoomId = null;
  gameLive = false;
}

function sendBroadcast(event, payload) {
  if (!gameChannel || !gameLive || !room || room.phase !== 'playing') return;
  void gameChannel.send({ type: 'broadcast', event, payload }).catch(() => {});
}

const STATE_TO_CODE = { free: 0, hooked: 1, reeling: 2, caught: 3 };
const CODE_TO_STATE = ['free', 'hooked', 'reeling', 'caught'];
const LASSO_STATE_TO_CODE = { idle: 0, throwing: 1, retracting: 2, hooked: 3, reeling: 4 };
const CODE_TO_LASSO_STATE = ['idle', 'throwing', 'retracting', 'hooked', 'reeling'];

function connectGameChannel() {
  if (!room || room.phase !== 'playing') {
    disconnectGameChannel();
    return;
  }
  if (gameChannel && gameChannelRoomId === room.id) return;
  disconnectGameChannel();

  const targetId = room.id;
  gameChannelRoomId = targetId;
  gameChannel = supabase
    .channel(`bdv-room-${targetId}`, { config: { broadcast: { self: false, ack: false } } })
    .on('broadcast', { event: 'throw' }, ({ payload }) => {
      if (!room || room.id !== targetId || !room.isHost || matchOverLocal) return;
      const seat = Number(payload?.seat);
      const lasso = lassos.get(seat);
      if (!lasso) return;
      if (throwLasso(arena, lasso, Number(payload.dx), Number(payload.dy))) {
        audio.playThrow();
      }
    })
    .on('broadcast', { event: 'pull' }, ({ payload }) => {
      if (!room || room.id !== targetId || !room.isHost || matchOverLocal) return;
      const seat = Number(payload?.seat);
      const lasso = lassos.get(seat);
      if (!lasso) return;
      const count = Math.max(1, Math.min(4, Number(payload?.n) || 1));
      for (let i = 0; i < count; i++) {
        const res = pullLasso(lasso, animals);
        if (res.completed) {
          audio.playHook();
          break;
        }
      }
    })
    .on('broadcast', { event: 'release' }, ({ payload }) => {
      if (!room || room.id !== targetId || !room.isHost || matchOverLocal) return;
      const seat = Number(payload?.seat);
      const lasso = lassos.get(seat);
      if (lasso && releaseLasso(lasso, animals)) {
        audio.playRelease();
      }
    })
    .on('broadcast', { event: 'event' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.isHost) return;
      if (payload?.type === 'hook') {
        const theme = PLAYER_THEMES[payload.seat] ?? PLAYER_THEMES[0];
        renderer.addRing(payload.x, payload.y, theme.main, 54);
        if (payload.seat === room.me) {
          audio.playHook();
          try { navigator.vibrate?.(20); } catch { /* Optional */ }
        }
      } else if (payload?.type === 'catch') {
        const theme = PLAYER_THEMES[payload.seat] ?? PLAYER_THEMES[0];
        scoresBySeat.set(payload.seat, (scoresBySeat.get(payload.seat) ?? 0) + Number(payload.points || 0));
        caughtBySeat.set(payload.seat, (caughtBySeat.get(payload.seat) ?? 0) + 1);
        const a = animals.find((x) => x.id === payload.animalId);
        if (a) { a.state = 'caught'; a.hookedBy = null; }
        renderer.addBurst(payload.x, payload.y, theme.main, `+${payload.points}đ ${payload.name}!`, 18);
        audio.playCatch(payload.points);
        if (payload.seat === room.me) {
          try { navigator.vibrate?.([18, 28, 22]); } catch { /* Optional */ }
        }
        renderScoreboard();
        renderSpeciesStrip();
        syncActionDeck();
      }
    })
    .on('broadcast', { event: 'snap' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.isHost) return;
      const seq = Number(payload?.seq) || 0;
      if (seq > 0 && seq <= lastRecvSeq) return;
      if (seq > 0) lastRecvSeq = seq;

      if (Number.isFinite(payload?.remMs)) {
        matchDeadlineMs = performance.now() + Math.max(0, payload.remMs);
      }

      if (Array.isArray(payload?.a)) {
        const aliveIds = new Set();
        for (const row of payload.a) {
          const [id, x, y, h, stCode, hBy] = row;
          aliveIds.add(id);
          const a = animals[id];
          if (!a) continue;
          a.tx = x;
          a.ty = y;
          a.tHeading = h;
          a.state = CODE_TO_STATE[stCode] ?? 'free';
          a.hookedBy = hBy >= 0 ? hBy : null;
        }
        for (const a of animals) {
          if (!aliveIds.has(a.id) && a.state !== 'caught') {
            a.state = 'caught';
            a.hookedBy = null;
          }
        }
      }

      if (Array.isArray(payload?.l)) {
        for (const row of payload.l) {
          const [seat, stCode, lx, ly, aId, done, need] = row;
          const lasso = lassos.get(seat);
          if (!lasso) continue;
          const nextState = CODE_TO_LASSO_STATE[stCode] ?? 'idle';
          lasso.state = nextState;
          lasso.x = lx;
          lasso.y = ly;
          lasso.animalId = aId >= 0 ? aId : null;
          // Preserve optimistic local pull count while hooked so rapid taps feel instant
          if (seat === room.me && nextState === 'hooked' && lasso.animalId === aId) {
            lasso.pullsDone = Math.max(lasso.pullsDone, done);
          } else {
            lasso.pullsDone = done;
          }
          lasso.pullsNeeded = need;
        }
      }

      if (Array.isArray(payload?.s)) {
        for (const [seat, sc, ct] of payload.s) {
          scoresBySeat.set(seat, sc);
          caughtBySeat.set(seat, ct);
        }
      }

      renderScoreboard();
      renderSpeciesStrip();
      syncActionDeck();
    })
    .subscribe((status) => {
      if (gameChannelRoomId !== targetId) return;
      gameLive = status === 'SUBSCRIBED';
      syncConnIndicator();
    });
}

// =========================================================
// HÀNH ĐỘNG KÉO / THẢ & VÒNG LẶP 60 FPS
// =========================================================
function handlePullTap() {
  if (!room || room.phase !== 'playing' || matchOverLocal || room.me === null || room.me === undefined) return;
  const mySeat = room.me;
  const myLasso = lassos.get(mySeat);
  if (!myLasso || myLasso.state !== 'hooked') return;
  audio.unlock();
  const res = pullLasso(myLasso, animals);
  if (!res.changed) return;
  const frac = myLasso.pullsNeeded > 0 ? myLasso.pullsDone / myLasso.pullsNeeded : 1;
  audio.playTug(frac);
  try { navigator.vibrate?.(8); } catch { /* Optional */ }
  if (res.completed) {
    audio.playHook();
  }
  syncActionDeck();
  if (!room.isHost) {
    sendBroadcast('pull', { seat: mySeat, n: 1 });
  }
}

function handleReleaseClick() {
  if (!room || room.phase !== 'playing' || matchOverLocal || room.me === null || room.me === undefined) return;
  const mySeat = room.me;
  const myLasso = lassos.get(mySeat);
  if (!myLasso || myLasso.state !== 'hooked') return;
  audio.unlock();
  releaseLasso(myLasso, animals);
  audio.playRelease();
  syncActionDeck();
  if (!room.isHost) {
    sendBroadcast('release', { seat: mySeat });
  }
}

function buildFinishResults() {
  return room.players.map((p) => ({
    seat: p.seat,
    score: Math.max(0, Math.min(2000, Math.round(scoresBySeat.get(p.seat) ?? 0))),
    caught: Math.max(0, Math.min(100, Math.round(caughtBySeat.get(p.seat) ?? 0))),
  }));
}

function scheduleFinishSubmission() {
  if (!room || room.phase !== 'playing' || !room.isHost) return;
  const roundKey = `${room.id}:${room.round}`;
  if (finishSubmittedForRound === roundKey) return;
  finishSubmittedForRound = roundKey;
  clearTimeout(finishTimer);
  finishTimer = setTimeout(() => {
    if (!room || room.phase !== 'playing' || `${room.id}:${room.round}` !== roundKey) return;
    act('finish', { results: buildFinishResults() });
  }, 450);
}

function startLoop() {
  if (rafId !== null) return;
  lastFrameMs = performance.now();
  rafId = requestAnimationFrame(frame);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function frame(nowMs) {
  rafId = null;
  if (!room || room.phase !== 'playing' || !arena) return;
  const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;
  const nowSec = nowMs / 1000;

  // Match countdown clock (2 minutes)
  const remMs = Math.max(0, matchDeadlineMs - nowMs);
  const clk = formatClock(remMs);
  if (clk !== lastTimerStr) {
    lastTimerStr = clk;
    $('timerText').textContent = clk;
    $('stageTimer').classList.toggle('is-urgent', remMs <= 15_000);
  }

  if (!matchOverLocal) {
    if (room.isHost) {
      physAccum = Math.min(0.06, physAccum + dtSec);
      let steps = 0;
      let eventHappened = false;

      while (physAccum >= FIXED_DT && steps < 4) {
        physAccum -= FIXED_DT;
        steps += 1;
        stepAnimals(arena, animals, FIXED_DT);
        const evs = stepLassos(arena, lassos, animals, FIXED_DT, nowSec);
        for (const ev of evs) {
          eventHappened = true;
          if (ev.type === 'hook') {
            const theme = PLAYER_THEMES[ev.seat] ?? PLAYER_THEMES[0];
            renderer.addRing(ev.x, ev.y, theme.main, 54);
            if (ev.seat === room.me) {
              audio.playHook();
              try { navigator.vibrate?.(20); } catch { /* Optional */ }
            }
            sendBroadcast('event', ev);
          } else if (ev.type === 'catch') {
            const theme = PLAYER_THEMES[ev.seat] ?? PLAYER_THEMES[0];
            scoresBySeat.set(ev.seat, (scoresBySeat.get(ev.seat) ?? 0) + ev.points);
            caughtBySeat.set(ev.seat, (caughtBySeat.get(ev.seat) ?? 0) + 1);
            renderer.addBurst(ev.x, ev.y, theme.main, `+${ev.points}đ ${ev.name}!`, 18);
            audio.playCatch(ev.points);
            if (ev.seat === room.me) {
              try { navigator.vibrate?.([18, 28, 22]); } catch { /* Optional */ }
            }
            sendBroadcast('event', ev);
            renderScoreboard();
            renderSpeciesStrip();
          }
        }
      }

      // Broadcast compact snapshot ~14 Hz (every 70ms, or immediately on hook/catch)
      if (nowMs - lastSyncSendMs >= 70 || eventHappened) {
        lastSyncSendMs = nowMs;
        syncSeq += 1;
        const aliveAnimals = [];
        for (const a of animals) {
          if (a.state === 'caught') continue;
          aliveAnimals.push([
            a.id,
            Math.round(a.x),
            Math.round(a.y),
            Math.round(a.heading * 100) / 100,
            STATE_TO_CODE[a.state] ?? 0,
            a.hookedBy ?? -1,
          ]);
        }
        const lassoRows = [];
        for (const l of lassos.values()) {
          lassoRows.push([
            l.seat,
            LASSO_STATE_TO_CODE[l.state] ?? 0,
            Math.round(l.x),
            Math.round(l.y),
            l.animalId ?? -1,
            l.pullsDone,
            l.pullsNeeded,
          ]);
        }
        const scoreRows = room.players.map((p) => [
          p.seat,
          scoresBySeat.get(p.seat) ?? 0,
          caughtBySeat.get(p.seat) ?? 0,
        ]);
        sendBroadcast('snap', { seq: syncSeq, remMs: Math.round(remMs), a: aliveAnimals, l: lassoRows, s: scoreRows });
      }

      // Check end of match: 2 minutes elapsed OR all 68 animals caught
      const remainingTotal = countRemainingBySpecies(animals).total;
      if (remMs <= 0 || remainingTotal === 0) {
        matchOverLocal = true;
        scheduleFinishSubmission();
      }
    } else {
      // Smooth frame-rate-independent interpolation on guests
      const alpha = 1 - Math.exp(-15 * dtSec);
      for (const a of animals) {
        if (a.state === 'caught') continue;
        a.x += (a.tx - a.x) * alpha;
        a.y += (a.ty - a.y) * alpha;
        a.heading = a.tHeading;
        a.bobPhase = (a.bobPhase + dtSec * (5 + a.speed * 0.05)) % (Math.PI * 2);
      }
      for (const l of lassos.values()) {
        if (l.tugFlash > 0) l.tugFlash = Math.max(0, l.tugFlash - dtSec * 5);
      }
    }
  }

  syncActionDeck();

  renderer.render({
    arena,
    mySeat: room.me,
    animals,
    lassos,
    aim,
    dtSec,
    nowSec,
  });

  rafId = requestAnimationFrame(frame);
}

// =========================================================
// ĐỒNG BỘ RPC VỚI SUPABASE
// =========================================================
function schedulePoll() {
  clearTimeout(pollTimer);
  if (document.hidden) return;
  const delay = signalLive ? 10_000 : !room ? 4_000 : 2_500;
  pollTimer = setTimeout(refresh, delay);
}

function refresh() {
  if (!ready || document.hidden) return;
  if (busy) pendingRead = true;
  else void request();
}

async function request(args = { op: 'sync' }) {
  const write = args.op !== 'sync';
  if (busy) {
    if (!write) pendingRead = true;
    return;
  }
  clearTimeout(pollTimer);
  busy = true;
  if (write) setActionBusy(args.op, true);
  try {
    const res = await bounded(supabase.rpc('bdv_table', args));
    if (res.error) throw res.error;
    if (!$('retryBtn').hidden || $('notice').querySelector('.connecting')) showMessage('');

    const previous = room;
    const wasAdmin = admin;
    admin = res.data?.admin === true;
    room = res.data?.id ? res.data : null;

    if (!signalChannel || previous?.id !== room?.id) subscribeSignal();
    connectGameChannel();

    const changed =
      previous === undefined ||
      wasAdmin !== admin ||
      previous?.id !== room?.id ||
      previous?.revision !== room?.revision ||
      previous?.phase !== room?.phase ||
      previous?.isHost !== room?.isHost;
    if (changed) render(previous);
  } catch (error) {
    if (error?.message === 'forbidden') {
      location.replace('/tro-choi-vui-ve');
      return;
    }
    if (error?.message === 'roster_changed') void configure(userId);
    const missingRpc = error?.code === 'PGRST202' || error?.code === '42883';
    if (missingRpc) {
      showMessage('Chưa có hàm bdv_table trên Supabase (hoặc chưa reload schema). Hãy chạy lại file supabase/migrations/20270101124500_bat_dong_vat_game.sql trong SQL Editor.', true);
    } else if (MESSAGES[error?.message]) {
      showMessage(MESSAGES[error.message]);
    } else {
      console.error('bdv_table error:', error);
      showMessage(`Chưa kết nối được tới bàn (${error?.code || error?.message || 'lỗi mạng'}). Đang thử lại…`, true);
    }
    if (write) pendingRead = true;
  } finally {
    busy = false;
    if (write) setActionBusy(args.op, false);
    if (pendingRead) {
      pendingRead = false;
      refresh();
    } else {
      schedulePoll();
    }
  }
}

function act(op, params = {}) {
  void request({ op, table_id: room?.id, expected: room?.revision, ...params });
}

// =========================================================
// ĐIỀU KHIỂN: NHẮM & QUĂNG DÂY THÒNG LỌNG + BẤM KÉO / THẢ
// =========================================================
const canvasEl = $('arenaCanvas');

function updateAimFromPointer(e) {
  const mySeat = room.me;
  const post = getPlayerPost(arena, mySeat);
  const w = renderer.screenToWorld(e.clientX, e.clientY, cachedCanvasRect);
  const dx = w.x - post.x;
  const dy = w.y - post.y;
  const clamped = clampAimDirection(post, dx, dy);
  aim.dirX = clamped.x;
  aim.dirY = clamped.y;
  aim.dist = Math.hypot(dx, dy);
}

canvasEl.addEventListener('pointerdown', (e) => {
  if (!room || room.phase !== 'playing' || matchOverLocal || !arena || room.me === null || room.me === undefined) return;
  const myLasso = lassos.get(room.me);
  if (!myLasso || myLasso.state !== 'idle') return;
  audio.unlock();
  cachedCanvasRect = canvasEl.getBoundingClientRect();
  aim.active = true;
  aim.pointerId = e.pointerId;
  updateAimFromPointer(e);
  canvasEl.setPointerCapture?.(e.pointerId);
});

canvasEl.addEventListener('pointermove', (e) => {
  if (!aim.active || e.pointerId !== aim.pointerId || !room || !arena) return;
  updateAimFromPointer(e);
});

['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evt) => {
  canvasEl.addEventListener(evt, (e) => {
    if (!aim.active || (e.pointerId !== aim.pointerId && evt !== 'lostpointercapture')) return;
    const { dirX, dirY } = aim;
    aim.active = false;
    aim.pointerId = null;
    if (evt !== 'pointerup' || !room || room.phase !== 'playing' || matchOverLocal) return;
    const mySeat = room.me;
    const myLasso = lassos.get(mySeat);
    if (!myLasso || myLasso.state !== 'idle') return;
    if (throwLasso(arena, myLasso, dirX, dirY)) {
      audio.playThrow();
      syncActionDeck();
      if (!room.isHost) {
        sendBroadcast('throw', {
          seat: mySeat,
          dx: Math.round(dirX * 1000) / 1000,
          dy: Math.round(dirY * 1000) / 1000,
        });
      }
    }
  });
});

// Zero-delay mobile rapid tapping on KÉO button!
$('pullBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  handlePullTap();
});
$('releaseBtn').addEventListener('click', handleReleaseClick);

window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog')) return;
  if (room?.phase !== 'playing' || matchOverLocal) return;
  if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
    e.preventDefault();
    handlePullTap();
  } else if ((e.code === 'Escape' || e.code === 'KeyR') && !e.repeat) {
    handleReleaseClick();
  }
});

// Populate species guide table inside help dialog
(function renderSpeciesTable() {
  const tbody = $('speciesGuideBody');
  if (!tbody) return;
  const rows = ANIMAL_SPECIES.map((sp) => {
    const tr = document.createElement('tr');
    tr.append(
      node('td', sp.name),
      node('td', `${sp.count} con`),
      node('td', `${sp.pulls} lần`),
      node('td', `+${sp.points} đ`)
    );
    return tr;
  });
  tbody.replaceChildren(...rows);
})();

$('soundBtn').addEventListener('click', () => {
  const next = audio.setEnabled(!audio.isEnabled());
  $('soundBtn').setAttribute('aria-pressed', String(next));
  $('soundBtn').setAttribute('aria-label', next ? 'Tắt âm thanh' : 'Bật âm thanh');
  setIcon($('soundBtn'), next ? Volume2 : VolumeX);
});

$('helpBtn').addEventListener('click', () => $('guideDialog').showModal());
[$('guideDialog'), $('confirmDialog')].forEach((dlg) => {
  dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const rect = dlg.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
      dlg.close();
    }
  });
});

$('retryBtn').addEventListener('click', () => (ready ? refresh() : location.reload()));
$('refreshDirBtn').addEventListener('click', () => void configure(userId));
$('checkInviteBtn').addEventListener('click', async () => {
  await request();
  if (!room && $('retryBtn').hidden) showMessage('Chưa có lời mời mới.');
});
$('readyBtn').addEventListener('click', () => { audio.unlock(); act('ready'); });
$('startBtn').addEventListener('click', () => { audio.unlock(); act('start'); });
$('rematchBtn').addEventListener('click', () => { audio.unlock(); act('start'); });

function openConfirmLeave() {
  const close = room.manage;
  $('confirmTitle').textContent = close ? 'Đóng bàn cho tất cả?' : 'Rời bàn hiện tại?';
  $('confirmText').textContent = close
    ? 'Tất cả người chơi sẽ trở về sảnh Trò chơi vui vẻ.'
    : 'Bạn sẽ rời khỏi bàn hiện tại.';
  $('confirmLeaveBtn').textContent = close ? 'Đóng bàn' : 'Rời bàn';
  $('confirmDialog').showModal();
  $('confirmLeaveBtn').onclick = () => act('leave');
}
$('leaveBtn').addEventListener('click', openConfirmLeave);
$('hudLeaveBtn').addEventListener('click', openConfirmLeave);
$('closeAfterBtn').addEventListener('click', openConfirmLeave);

async function boot() {
  try {
    const session = await guardProtectedPage({ needsAccess: true });
    if (!session) return;
    userId = session.userId;
    ready = true;
    window.addEventListener('online', refresh);
    window.addEventListener('resize', () => {
      cachedCanvasRect = null;
      renderer.resize();
    }, { passive: true });
    window.addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        aim.active = false;
      } else {
        refresh();
      }
    });
    refresh();
  } catch {
    showMessage('Chưa vào được trò chơi.', true);
  }
}

void boot();
