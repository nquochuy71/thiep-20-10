import {
  ArrowLeft,
  CircleHelp,
  createElement,
  createIcons,
  Gamepad2,
  LogOut,
  RefreshCw,
  Timer,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide';
import { guardProtectedPage } from '../auth/client.js';
import { bounded } from '../tet-games/network.js';
import { supabase } from '../../utils/supabase.ts';
import { celebrate } from '../wheel/art.js';
import { createTankAudio } from './audio.js';
import {
  clampCoord,
  computeStandings,
  createTankState,
  findCrushedBalloons,
  formatMatchClock,
  getSpawnForSeat,
  isValidBalloonPayload,
  lerpAngle,
  PLAYER_THEMES,
  stepLocalTank,
} from './engine.js';
import { createArenaRenderer } from './renderer.js';
import { setupTankTable } from './setup.js';

createIcons({
  icons: {
    ArrowLeft,
    CircleHelp,
    Gamepad2,
    LogOut,
    RefreshCw,
    Timer,
    Trophy,
    Users,
    Volume2,
    VolumeX,
    X,
  },
});

const $ = (id) => document.getElementById(id);
const audio = createTankAudio();
const renderer = createArenaRenderer($('arenaCanvas'));

let userId = null;
let ready = false;
let admin = false;
let room = null;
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
let serverOffsetMs = 0; // serverNow - Date.now()
let lastTickSecond = -1;
let lastBroadcastMs = 0;
let lastSyncReqMs = 0;
let lastTreadAt = 0;
let lastFrameMs = 0;
let rafId = null;
let activeRoundKey = '';
let cachedJoyRect = null;
let lastClockShown = '';
let lastScoreSig = '';
let lastSentTank = { x: NaN, y: NaN, a: NaN };
const othersBuf = [];
const balloonsBuf = [];

// Live arena state (only active during phase === 'playing')
const tanks = new Map(); // seat -> { seat, x, y, angle, tx, ty, ta, speed, distSinceSpawn, treadPhase, nextSeq, spawned, popped }
const balloons = new Map(); // id -> { id, seat, x, y, bornAt }
const poppedIds = new Set();
const poppedBySeat = new Map(); // seat -> count of opponent balloons popped
const spawnedBySeat = new Map(); // seat -> count of balloons spawned

// Input state
const keys = new Set();
let joyActive = false;
let joyPointerId = null;
let joyVec = { x: 0, y: 0 };

const MESSAGES = {
  admin_only: 'Chỉ quản trị viên mới được tạo bàn.',
  roster_changed: 'Danh sách người chơi vừa thay đổi. Vui lòng chọn lại.',
  bad_settings: 'Hãy chọn từ 2 đến 4 người chơi.',
  not_ready: 'Còn người chơi chưa bấm Sẵn sàng.',
  need_players: 'Cần đủ tối thiểu 2 người chơi để bắt đầu.',
  host_only: 'Chỉ quản trị viên được bắt đầu trận.',
  stale: 'Bàn vừa cập nhật trạng thái mới.',
  wrong_phase: 'Thao tác không phù hợp ở trạng thái hiện tại.',
  too_early: 'Chưa hết 2 phút.',
};

const configure = setupTankTable(supabase, act, showMessage);

function showMessage(text, retry = false) {
  clearTimeout(messageTimer);
  $('notice').hidden = !text;
  $('notice').textContent = text;
  $('retryBtn').hidden = !retry;
  if (text && !retry) {
    messageTimer = setTimeout(() => showMessage(''), 3800);
  }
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

function getServerNowMs() {
  return Date.now() + serverOffsetMs;
}

function getRemainingMs() {
  if (!room || room.phase !== 'playing' || !room.endsAtMs) return 0;
  return Math.max(0, room.endsAtMs - getServerNowMs());
}

function resetArenaState() {
  tanks.clear();
  balloons.clear();
  poppedIds.clear();
  poppedBySeat.clear();
  spawnedBySeat.clear();
  renderer.clearFx();
  lastTickSecond = -1;
  lastBroadcastMs = 0;
  lastSyncReqMs = 0;
  lastClockShown = '';
  lastScoreSig = '';
  lastSentTank = { x: NaN, y: NaN, a: NaN };

  if (!room) return;
  for (const p of room.players) {
    const t = createTankState(p.seat, room.capacity);
    t.tx = t.x;
    t.ty = t.y;
    t.ta = t.angle;
    tanks.set(p.seat, t);
    poppedBySeat.set(p.seat, 0);
    spawnedBySeat.set(p.seat, 0);
  }
}

function countBalloonsBySeat() {
  const counts = new Map();
  for (const b of balloons.values()) {
    counts.set(b.seat, (counts.get(b.seat) ?? 0) + 1);
  }
  return counts;
}

function renderScoreboard(force = false) {
  if (!room || room.phase !== 'playing') return;
  const counts = countBalloonsBySeat();
  const sorted = [...room.players].sort(
    (a, b) => (counts.get(b.seat) ?? 0) - (counts.get(a.seat) ?? 0) || a.seat - b.seat
  );
  const sig = sorted
    .map((p) => `${p.seat}:${counts.get(p.seat) ?? 0}:${poppedBySeat.get(p.seat) ?? 0}:${p.left ? 1 : 0}`)
    .join('|');
  if (!force && sig === lastScoreSig) return;
  lastScoreSig = sig;

  const rows = sorted.map((p) => {
      const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
      const isSelf = p.seat === room.me;
      const li = node('li', '', 'score-row' + (isSelf ? ' is-self' : '') + (p.left ? ' is-left' : ''));
      if (isSelf) li.style.borderColor = theme.hull;

      const dot = node('span', String(p.seat + 1), 'score-dot');
      dot.style.background = theme.hull;

      const copy = node('div', '', 'score-copy');
      copy.append(
        node('strong', p.name + (isSelf ? ' (bạn)' : '')),
        node('small', `${theme.colorName} · Cán ${poppedBySeat.get(p.seat) ?? 0}`)
      );

      const val = node('div', '', 'score-val');
      const remEl = node('b', String(counts.get(p.seat) ?? 0));
      remEl.style.color = theme.hullDark;
      val.append(remEl, node('span', 'bóng'));

      li.append(dot, copy, val);
      return li;
    });

  $('scoreboard').replaceChildren(...rows);
}

function renderRoster(listEl, players, showResults = false) {
  const rows = players.map((p, idx) => {
    const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
    const spawn = getSpawnForSeat(p.seat, room.capacity);
    const isSelf = p.seat === room.me;
    const li = node('li', '', isSelf ? 'is-self' : '');
    if (isSelf) {
      li.style.borderColor = theme.hull;
      li.style.background = theme.softBg;
    }

    const swatch = node('span', showResults ? `#${idx + 1}` : String(p.seat + 1), 'swatch');
    swatch.style.background = theme.hull;

    const copy = node('span', '', 'row-copy');
    const nameEl = node('strong', p.name + (isSelf ? ' (bạn)' : ''));
    const meta = showResults
      ? `${theme.colorName} · Cán ${p.popped} · Đã thả ${p.spawned}`
      : `${theme.colorName} · ${spawn.label}`;
    copy.append(nameEl, node('small', meta));

    const status = node(
      'span',
      showResults
        ? `${p.remaining} bóng`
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

function syncConnIndicator() {
  const dot = $('connDot');
  if (!dot) return;
  const connected = signalLive && (room?.phase !== 'playing' || gameLive);
  dot.classList.toggle('is-live', connected);
  dot.setAttribute('aria-label', connected ? 'Đã kết nối trực tiếp' : 'Đang đồng bộ kết nối');
  dot.title = connected ? 'Kết nối trực tiếp ổn định' : 'Đang đồng bộ lại kết nối…';
}

function setActionBusy(op, isBusy) {
  writing = isBusy;
  const readyBtn = $('readyBtn');
  const startBtn = $('startBtn');
  const rematchBtn = $('rematchBtn');
  const createBtn = $('createBtn');
  const notReady = room?.phase === 'waiting' ? room.players.filter((p) => !p.ready).length : 0;
  const hasLeft = room?.players?.some((p) => p.left) ?? false;
  if (readyBtn) readyBtn.disabled = isBusy;
  if (startBtn) startBtn.disabled = isBusy || notReady > 0 || (room?.players?.length ?? 0) < 2;
  if (rematchBtn) rematchBtn.disabled = isBusy || hasLeft;

  if (op === 'ready' && readyBtn) {
    readyBtn.textContent = isBusy ? 'Đang gửi…' : 'Sẵn sàng';
  } else if (op === 'start' && startBtn && rematchBtn) {
    startBtn.textContent = isBusy ? 'Đang bắt đầu…' : 'Bắt đầu trận (2 phút)';
    rematchBtn.textContent = isBusy ? 'Đang mở ván…' : 'Chơi ván mới (2 phút)';
  } else if (op === 'create' && createBtn) {
    createBtn.textContent = isBusy ? 'Đang tạo bàn…' : 'Tạo bàn & mời vào trận';
    const picked = document.querySelectorAll('#peopleList input[type="checkbox"]:checked').length;
    createBtn.disabled = isBusy || picked < 2 || picked > 4;
  }
}

function render(previous) {
  const isPlayingPhase = room?.phase === 'playing';
  document.body.classList.toggle('is-playing', isPlayingPhase);
  $('lobby').hidden = Boolean(room);
  $('room').hidden = !room;

  if (!room) {
    stopLoop();
    clearTimeout(finishTimer);
    resetJoystick();
    $('confirmDialog').close();
    $('invitationPanel').hidden = admin;
    $('setupForm').hidden = !admin;
    if (admin && (!previous || previous.id)) void configure(userId);
    return;
  }

  const host = room.manage;
  $('roomTitle').textContent = `Xe tăng ${room.capacity} người · 2 phút`;
  $('leaveLabel').textContent = host ? 'Đóng bàn' : 'Rời bàn';
  $('waitingPanel').hidden = room.phase !== 'waiting';
  $('arenaSection').hidden = !isPlayingPhase;
  $('resultsPanel').hidden = room.phase !== 'finished';

  if (room.phase === 'waiting') {
    stopLoop();
    clearTimeout(finishTimer);
    resetJoystick();
    const notReady = room.players.filter((p) => !p.ready).length;
    $('waitingTitle').textContent = `Bàn ${room.capacity} người`;
    renderRoster($('waitingRoster'), room.players, false);
    const myRow = room.players.find((p) => p.seat === room.me);
    $('readyBtn').hidden = !myRow || myRow.ready;
    $('readyBtn').disabled = writing;
    $('startBtn').hidden = !host;
    $('startBtn').disabled = writing || notReady > 0 || room.players.length < 2;
    $('waitHint').textContent =
      room.players.length < 2
        ? 'Cần ít nhất 2 người chơi. Hãy đóng bàn và chọn lại.'
        : notReady > 0
          ? `Đang chờ ${notReady} người bấm Sẵn sàng.`
          : host
            ? 'Mọi người đã sẵn sàng! Nhấn Bắt đầu để đếm ngược 2 phút.'
            : 'Bạn đã sẵn sàng. Chờ quản trị viên bắt đầu trận.';
  } else if (room.phase === 'playing') {
    const roundKey = `${room.id}:${room.round}`;
    if (roundKey !== activeRoundKey) {
      activeRoundKey = roundKey;
      finishSubmittedForRound = null;
      resetArenaState();
      requestArenaSnapshot();
    }

    const mySeat = room.me;
    const isPlaying = mySeat !== null && mySeat !== undefined;
    $('controlsBox').hidden = !isPlaying;

    const myBadge = $('myBadge');
    if (isPlaying) {
      const theme = PLAYER_THEMES[mySeat] ?? PLAYER_THEMES[0];
      const spawn = getSpawnForSeat(mySeat, room.capacity);
      const dot = node('span', '', 'badge-dot');
      dot.style.background = theme.hull;
      myBadge.style.borderColor = theme.hull;
      const label = window.innerWidth <= 520 ? `Bạn: ${theme.colorName}` : `Xe của bạn: ${theme.colorName} · ${spawn.label}`;
      myBadge.replaceChildren(dot, node('span', label));
    } else {
      myBadge.style.borderColor = '#0f4c5c';
      myBadge.replaceChildren(node('span', window.innerWidth <= 520 ? 'Đang xem trực tiếp' : 'Chế độ quản trị · Đang theo dõi trận đấu'));
    }

    syncConnIndicator();
    renderer.resize();
    renderScoreboard(true);
    startLoop();
  } else if (room.phase === 'finished') {
    stopLoop();
    clearTimeout(finishTimer);
    resetJoystick();
    const ordered = room.places
      .map((seat) => room.players.find((p) => p.seat === seat))
      .filter(Boolean);
    const topPlayer = ordered[0];
    if (room.tied) {
      const tiedNames = ordered
        .filter((p) => p.remaining === topPlayer.remaining)
        .map((p) => (p.seat === room.me ? 'Bạn' : p.name))
        .join(', ');
      $('resultHeadline').textContent = 'Hòa nhau!';
      $('resultSub').textContent = `${tiedNames} cùng còn ${topPlayer.remaining} bóng.`;
    } else if (topPlayer) {
      const isMeWin = topPlayer.seat === room.me;
      $('resultHeadline').textContent = isMeWin ? 'Bạn chiến thắng!' : `${topPlayer.name} chiến thắng!`;
      $('resultSub').textContent = `Còn nhiều bóng nhất: ${topPlayer.remaining} bóng (đã cán ${topPlayer.popped}).`;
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
// REALTIME: TÍN HIỆU PHÒNG (xt_signal) & BROADCAST 60 FPS
// =========================================================
function subscribeSignal() {
  if (signalChannel) {
    void supabase.removeChannel(signalChannel);
    signalChannel = null;
  }
  signalLive = false;
  if (!room) {
    signalChannel = supabase
      .channel('xt-invitations')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'xt_signal' }, refresh)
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
    .channel(`xt-sig-${id}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'xt_signal', filter: `id=eq.${id}` },
      ({ new: sig }) => {
        if (room?.id === id && sig.revision > room.revision) refresh();
      }
    )
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'xt_signal' }, ({ old }) => {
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
    .channel(`xt-room-${targetId}`, { config: { broadcast: { self: false, ack: false } } })
    .on('broadcast', { event: 'tank' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing') return;
      const seat = Number(payload?.seat);
      if (!Number.isInteger(seat) || seat === room.me) return;
      const tank = tanks.get(seat);
      if (!tank) return;
      const x = Number(payload.x);
      const y = Number(payload.y);
      const a = Number(payload.a);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(a)) return;
      tank.tx = clampCoord(x);
      tank.ty = clampCoord(y);
      tank.ta = a;
      tank.speed = Number.isFinite(payload.s) ? Math.max(0, Math.min(300, payload.s)) : 0;
      if (Number.isInteger(payload.sp) && payload.sp > (spawnedBySeat.get(seat) ?? 0)) {
        spawnedBySeat.set(seat, Math.min(600, payload.sp));
      }
      if (Number.isInteger(payload.pp) && payload.pp > (poppedBySeat.get(seat) ?? 0)) {
        poppedBySeat.set(seat, Math.min(600, payload.pp));
      }
    })
    .on('broadcast', { event: 'b_add' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing') return;
      if (!isValidBalloonPayload(payload, room.capacity)) return;
      if (poppedIds.has(payload.id) || balloons.has(payload.id)) return;
      balloons.set(payload.id, {
        id: payload.id,
        seat: Number(payload.seat),
        x: Number(payload.x),
        y: Number(payload.y),
        bornAt: Date.now(),
      });
      spawnedBySeat.set(Number(payload.seat), Math.max(spawnedBySeat.get(Number(payload.seat)) ?? 0, Number(payload.id.split('-')[1])));
      renderScoreboard();
    })
    .on('broadcast', { event: 'b_pop' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing') return;
      applyPopEvent(payload);
    })
    .on('broadcast', { event: 'sync_req' }, () => {
      if (!room || room.id !== targetId || room.phase !== 'playing') return;
      if (room.me === null || room.me === undefined) return;
      const myTank = tanks.get(room.me);
      if (!myTank) return;
      const myBalloons = [];
      for (const b of balloons.values()) {
        if (b.seat === room.me) myBalloons.push({ id: b.id, seat: b.seat, x: b.x, y: b.y });
      }
      sendBroadcast('sync_res', {
        seat: room.me,
        x: myTank.x,
        y: myTank.y,
        a: myTank.angle,
        sp: myTank.spawned,
        pp: poppedBySeat.get(room.me) ?? 0,
        balloons: myBalloons.slice(-120),
        popped: [...poppedIds].slice(-180),
      });
    })
    .on('broadcast', { event: 'sync_res' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing') return;
      const seat = Number(payload?.seat);
      if (!Number.isInteger(seat) || seat === room.me || !tanks.has(seat)) return;
      const tank = tanks.get(seat);
      if (Number.isFinite(payload.x) && Number.isFinite(payload.y)) {
        tank.tx = clampCoord(payload.x);
        tank.ty = clampCoord(payload.y);
      }
      if (Number.isFinite(payload.a)) tank.ta = payload.a;
      if (Number.isInteger(payload.sp)) spawnedBySeat.set(seat, Math.max(spawnedBySeat.get(seat) ?? 0, payload.sp));
      if (Number.isInteger(payload.pp)) poppedBySeat.set(seat, Math.max(poppedBySeat.get(seat) ?? 0, payload.pp));

      if (Array.isArray(payload.popped)) {
        for (const pid of payload.popped) {
          if (typeof pid === 'string') {
            poppedIds.add(pid);
            balloons.delete(pid);
          }
        }
      }
      if (Array.isArray(payload.balloons)) {
        for (const b of payload.balloons) {
          if (isValidBalloonPayload(b, room.capacity) && !poppedIds.has(b.id) && !balloons.has(b.id)) {
            balloons.set(b.id, { id: b.id, seat: Number(b.seat), x: Number(b.x), y: Number(b.y), bornAt: Date.now() });
          }
        }
      }
      renderScoreboard();
    })
    .subscribe((status) => {
      if (gameChannelRoomId !== targetId) return;
      gameLive = status === 'SUBSCRIBED';
      syncConnIndicator();
      if (gameLive) requestArenaSnapshot();
    });
}

function requestArenaSnapshot() {
  const now = performance.now();
  if (!gameLive || now - lastSyncReqMs < 1500) return;
  lastSyncReqMs = now;
  sendBroadcast('sync_req', { from: room?.me ?? -1 });
}

function applyPopEvent(payload) {
  const id = payload?.id;
  const by = Number(payload?.by);
  if (typeof id !== 'string' || !Number.isInteger(by) || by < 0 || by >= room.capacity) return;
  const owner = Number(id.split('-')[0]);
  if (!Number.isInteger(owner) || owner === by) return;
  if (poppedIds.has(id)) return;
  poppedIds.add(id);

  const balloon = balloons.get(id);
  if (balloon) {
    balloons.delete(id);
    renderer.addBurst(balloon.x, balloon.y, owner, by === room.me ? '+1!' : 'BỤP!');
    audio.playPop(owner === room.me);
  }
  poppedBySeat.set(by, (poppedBySeat.get(by) ?? 0) + 1);
  renderScoreboard();
}

// =========================================================
// VÒNG LẶP MÔ PHỎNG 60 FPS & KẾT THÚC ĐÚNG 2 PHÚT
// =========================================================
function getInputVector() {
  if (joyActive && Math.hypot(joyVec.x, joyVec.y) > 0.08) {
    return joyVec;
  }
  let x = 0;
  let y = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) y -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) y += 1;
  return { x, y };
}

function buildFinalScores() {
  const { rows } = computeStandings(room.players, balloons, poppedBySeat, spawnedBySeat);
  return rows.map((r) => ({
    seat: r.seat,
    remaining: Math.min(150, Math.max(0, Math.round(r.remaining))),
    popped: Math.min(600, Math.max(0, Math.round(r.popped))),
    spawned: Math.min(600, Math.max(0, Math.round(r.spawned))),
  }));
}

function scheduleFinishSubmission() {
  if (!room || room.phase !== 'playing') return;
  const roundKey = `${room.id}:${room.round}`;
  if (finishSubmittedForRound === roundKey) return;
  finishSubmittedForRound = roundKey;

  const delay = room.manage ? 0 : 650 + (room.me ?? 0) * 350;
  clearTimeout(finishTimer);
  finishTimer = setTimeout(() => {
    if (!room || room.phase !== 'playing' || `${room.id}:${room.round}` !== roundKey) return;
    act('finish', { scores: buildFinalScores() });
  }, delay);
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
  if (!room || room.phase !== 'playing') return;

  const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  const remMs = getRemainingMs();
  const clockStr = formatMatchClock(remMs);
  if (clockStr !== lastClockShown) {
    lastClockShown = clockStr;
    $('timerText').textContent = clockStr;
    $('matchTimer').classList.toggle('is-urgent', remMs <= 15_000);
  }

  const secLeft = Math.ceil(remMs / 1000);
  if (secLeft !== lastTickSecond) {
    lastTickSecond = secLeft;
    if (secLeft > 0 && secLeft <= 10) audio.playTick();
  }

  const playing = remMs > 0;
  const mySeat = room.me;

  if (playing && mySeat !== null && mySeat !== undefined) {
    const myTank = tanks.get(mySeat);
    if (myTank) {
      const vec = getInputVector();
      othersBuf.length = 0;
      for (const t of tanks.values()) {
        if (t.seat !== mySeat) othersBuf.push(t);
      }
      balloonsBuf.length = 0;
      for (const b of balloons.values()) balloonsBuf.push(b);
      const { moved, spawnedBalloon } = stepLocalTank(myTank, vec.x, vec.y, dtSec, othersBuf, balloonsBuf);

      if (moved > 0.25 && nowMs - lastTreadAt > 110) {
        lastTreadAt = nowMs;
        renderer.addTreadMark(myTank.x, myTank.y, myTank.angle, mySeat);
      }

      if (spawnedBalloon && !balloons.has(spawnedBalloon.id)) {
        balloons.set(spawnedBalloon.id, spawnedBalloon);
        spawnedBySeat.set(mySeat, myTank.spawned);
        audio.playSpawn();
        sendBroadcast('b_add', {
          id: spawnedBalloon.id,
          seat: spawnedBalloon.seat,
          x: spawnedBalloon.x,
          y: spawnedBalloon.y,
        });
        renderScoreboard();
      }

      // Check crushing OTHER players' balloons only (own balloons are safe!)
      const crushed = findCrushedBalloons(myTank, balloons);
      for (const target of crushed) {
        if (poppedIds.has(target.id)) continue;
        poppedIds.add(target.id);
        balloons.delete(target.id);
        myTank.popped += 1;
        poppedBySeat.set(mySeat, (poppedBySeat.get(mySeat) ?? 0) + 1);
        renderer.addBurst(target.x, target.y, target.seat, '+1!');
        audio.playPop(false);
        try { navigator.vibrate?.(12); } catch { /* Optional haptic */ }
        sendBroadcast('b_pop', { id: target.id, by: mySeat, owner: target.seat });
        renderScoreboard();
      }

      // Delta-gated tank broadcast (~20 Hz while moving, 1.2s heartbeat when idle)
      const tankMoved =
        !Number.isFinite(lastSentTank.x) ||
        Math.abs(myTank.x - lastSentTank.x) > 1.5 ||
        Math.abs(myTank.y - lastSentTank.y) > 1.5 ||
        Math.abs(myTank.angle - lastSentTank.a) > 0.03;
      const sinceTankSend = nowMs - lastBroadcastMs;
      if ((tankMoved && sinceTankSend >= 50) || sinceTankSend >= 1200) {
        lastBroadcastMs = nowMs;
        lastSentTank = { x: myTank.x, y: myTank.y, a: myTank.angle };
        sendBroadcast('tank', {
          seat: mySeat,
          x: Math.round(myTank.x * 10) / 10,
          y: Math.round(myTank.y * 10) / 10,
          a: Math.round(myTank.angle * 100) / 100,
          s: Math.round(myTank.speed),
          sp: myTank.spawned,
          pp: poppedBySeat.get(mySeat) ?? 0,
        });
      }
    }
  }

  // Frame-rate independent smooth interpolation for remote tanks
  const remoteAlpha = 1 - Math.exp(-14 * dtSec);
  for (const t of tanks.values()) {
    if (t.seat === mySeat) continue;
    const prevX = t.x;
    const prevY = t.y;
    t.x += (t.tx - t.x) * remoteAlpha;
    t.y += (t.ty - t.y) * remoteAlpha;
    t.angle = lerpAngle(t.angle, t.ta, remoteAlpha);
    const step = Math.hypot(t.x - prevX, t.y - prevY);
    if (step > 0.15) {
      t.treadPhase = (t.treadPhase + step * 0.14) % 1000;
    }
  }

  renderer.render({
    players: room.players,
    capacity: room.capacity,
    tanks,
    balloons,
    mySeat,
    dtSec,
    nowSec: nowMs / 1000,
  });

  if (!playing) {
    scheduleFinishSubmission();
  }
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
  const sent = performance.now();
  try {
    const res = await bounded(supabase.rpc('xt_table', args));
    if (res.error) throw res.error;
    const recv = performance.now();
    if (!$('retryBtn').hidden || $('notice').querySelector('.connecting')) showMessage('');

    const data = res.data;
    if (Number.isFinite(data?.serverNowMs)) {
      const rttHalf = (recv - sent) / 2;
      serverOffsetMs = data.serverNowMs + rttHalf - Date.now();
    }

    const previous = room;
    const wasAdmin = admin;
    admin = data?.admin === true;
    room = data?.id ? data : null;

    if (!signalChannel || previous?.id !== room?.id) subscribeSignal();
    connectGameChannel();

    const changed =
      previous === undefined ||
      wasAdmin !== admin ||
      previous?.id !== room?.id ||
      previous?.revision !== room?.revision ||
      previous?.phase !== room?.phase;
    if (changed) render(previous);
  } catch (error) {
    if (error?.message === 'forbidden') {
      location.replace('/tro-choi-vui-ve');
      return;
    }
    if (error?.message === 'roster_changed') void configure(userId);
    const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || /xt_table/.test(error?.message ?? '');
    if (missingRpc) {
      showMessage('Chưa chạy migration trên Supabase (thiếu hàm xt_table). Hãy chạy file supabase/migrations/20270101092500_xe_tang_game.sql trong SQL Editor.', true);
    } else if (MESSAGES[error?.message]) {
      showMessage(MESSAGES[error.message]);
    } else if (error?.message !== 'too_early') {
      showMessage('Chưa kết nối được tới bàn. Đang thử lại…', true);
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
// ĐIỀU KHIỂN BÀN PHÍM & CẦN LÁI CẢM ỨNG
// =========================================================
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog')) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
    if (room?.phase === 'playing') e.preventDefault();
    keys.add(e.code);
    audio.unlock();
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  resetJoystick();
});

const controlsBox = $('controlsBox');
const joystick = $('joystick');
const joyKnob = $('joyKnob');
const JOY_DEADZONE = 0.12;
let joyOrigin = null;

function resetJoystick() {
  joyActive = false;
  joyPointerId = null;
  joyOrigin = null;
  joyVec = { x: 0, y: 0 };
  controlsBox?.classList.remove('is-active');
  joyKnob.style.transform = 'translate3d(0, 0, 0)';
}

function updateJoystickFromEvent(e) {
  const rect = cachedJoyRect || joystick.getBoundingClientRect();
  const maxTravel = Math.max(30, rect.width * 0.34);
  const cx = joyOrigin ? joyOrigin.x : rect.left + rect.width / 2;
  const cy = joyOrigin ? joyOrigin.y : rect.top + rect.height / 2;
  const dx = e.clientX - cx;
  const dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(maxTravel, dist);
  const angle = Math.atan2(dy, dx);
  const ox = dist > 0 ? Math.cos(angle) * clamped : 0;
  const oy = dist > 0 ? Math.sin(angle) * clamped : 0;
  joyKnob.style.transform = `translate3d(${ox.toFixed(1)}px, ${oy.toFixed(1)}px, 0)`;
  const rawMag = clamped / maxTravel;
  if (rawMag < JOY_DEADZONE) {
    joyVec = { x: 0, y: 0 };
  } else {
    const scaled = (rawMag - JOY_DEADZONE) / (1 - JOY_DEADZONE);
    joyVec = { x: Math.cos(angle) * scaled, y: Math.sin(angle) * scaled };
  }
}

controlsBox.addEventListener('pointerdown', (e) => {
  if (room?.phase !== 'playing') return;
  audio.unlock();
  joyActive = true;
  joyPointerId = e.pointerId;
  cachedJoyRect = joystick.getBoundingClientRect();
  // Anchor stick to center when tapping near the ring, or to the thumb when tapping outer pad
  const cx = cachedJoyRect.left + cachedJoyRect.width / 2;
  const cy = cachedJoyRect.top + cachedJoyRect.height / 2;
  const nearCenter = Math.hypot(e.clientX - cx, e.clientY - cy) <= cachedJoyRect.width * 0.65;
  joyOrigin = nearCenter ? { x: cx, y: cy } : { x: e.clientX, y: e.clientY };
  controlsBox.classList.add('is-active');
  controlsBox.setPointerCapture?.(e.pointerId);
  updateJoystickFromEvent(e);
});

controlsBox.addEventListener('pointermove', (e) => {
  if (!joyActive || e.pointerId !== joyPointerId) return;
  updateJoystickFromEvent(e);
});

['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evt) => {
  controlsBox.addEventListener(evt, (e) => {
    if (e.pointerId === joyPointerId || evt === 'lostpointercapture') resetJoystick();
  });
});

// UI Buttons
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

$('readyBtn').addEventListener('click', () => {
  audio.unlock();
  act('ready');
});
$('startBtn').addEventListener('click', () => {
  audio.unlock();
  act('start');
});
$('rematchBtn').addEventListener('click', () => {
  audio.unlock();
  act('start');
});

function openConfirmLeave() {
  const close = room.manage;
  $('confirmTitle').textContent = close ? 'Đóng bàn cho tất cả?' : 'Rời bàn hiện tại?';
  $('confirmText').textContent = close
    ? 'Tất cả người chơi sẽ trở về sảnh Trò chơi vui vẻ.'
    : room.phase === 'playing'
      ? 'Nếu rời giữa trận, số bóng còn lại vẫn tính đến hết 2 phút.'
      : 'Bạn sẽ rời khỏi bàn đang chờ.';
  $('confirmLeaveBtn').textContent = close ? 'Đóng bàn' : 'Rời bàn';
  $('confirmDialog').showModal();
  $('confirmLeaveBtn').onclick = () => act('leave');
}

$('leaveBtn').addEventListener('click', openConfirmLeave);
$('hudLeaveBtn').addEventListener('click', openConfirmLeave);
$('closeAfterBtn').addEventListener('click', openConfirmLeave);

// Khởi động
async function boot() {
  try {
    const session = await guardProtectedPage({ needsAccess: true });
    if (!session) return;
    userId = session.userId;
    ready = true;
    window.addEventListener('online', refresh);
    window.addEventListener('resize', () => {
      cachedJoyRect = null;
      renderer.resize();
    }, { passive: true });
    window.addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        keys.clear();
        resetJoystick();
      } else {
        refresh();
        if (room?.phase === 'playing') requestArenaSnapshot();
      }
    });
    refresh();
  } catch {
    showMessage('Chưa vào được trò chơi.', true);
  }
}

void boot();
