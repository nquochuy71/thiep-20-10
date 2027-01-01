import {
  CircleHelp,
  createElement,
  createIcons,
  Gift,
  LogOut,
  Palette,
  RefreshCw,
  Shield,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
  ArrowLeft,
} from 'lucide';
import { guardProtectedPage } from '../auth/client.js';
import { bounded } from '../tet-games/network.js';
import { supabase } from '../../utils/supabase.ts';
import { celebrate } from '../wheel/art.js';
import { createMazeAudio } from './audio.js';
import {
  applyGiftToTank,
  ARENA_SIZE,
  BASE_DAMAGE,
  BUFF_GIFT_INTERVAL_MS,
  BULLET_RADIUS,
  checkMatchWinner,
  createTankState,
  generateMaze,
  getFireIntervalMs,
  getSpawnForSeat,
  GIFT_RADIUS,
  giftMeta,
  HP_GIFT_INTERVAL_MS,
  lerpAngle,
  MAX_HP,
  pickRandomGift,
  PLAYER_THEMES,
  resolveCircleMazeWalls,
  spawnBulletsFromTank,
  stepBullets,
  stepTankInMaze,
  TANK_RADIUS,
  WALL_HALF,
} from './engine.js';
import { createMazeRenderer } from './renderer.js';
import { setupMazeTable } from './setup.js';
import { MAZE_THEMES, mazeThemeById } from './themes.js';

createIcons({
  icons: {
    ArrowLeft,
    CircleHelp,
    Gift,
    LogOut,
    Palette,
    RefreshCw,
    Shield,
    Trophy,
    Users,
    Volume2,
    VolumeX,
    X,
  },
});

const $ = (id) => document.getElementById(id);
const audio = createMazeAudio();
const renderer = createMazeRenderer($('arenaCanvas'));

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
let lastTankBroadcastMs = 0;
let lastStateBroadcastMs = 0;
let lastScoreboardPaintMs = 0;
let lastFrameMs = 0;
let rafId = null;
let activeRoundKey = '';
let maze = null;
let selectedThemeOverride = null; // null = auto-synced from room.mazeSeed across all players
let cachedJoyRect = null;
let lastSentTank = { x: NaN, y: NaN, a: NaN };
let stateSeq = 0;
let lastRecvStateSeq = 0;
let lastScoreSig = '';
let lastBuffSig = '';

// Authoritative / local mirror state during phase === 'playing'
const tanks = new Map(); // seat -> TankState
let bullets = []; // array of active bullets
let gifts = []; // array of { id, type, x, y }
let bulletSeq = 0;
let giftSeq = 0;
let nextBuffGiftAtMs = 0;
let nextHpGiftAtMs = 0;
let lastGiftSecShown = -1;
let matchOverLocal = false;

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
  match_not_over: 'Trận đấu chưa kết thúc.',
};

const configure = setupMazeTable(supabase, act, showMessage);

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

function clampCoord(v) {
  const min = WALL_HALF + TANK_RADIUS;
  return Math.max(min, Math.min(ARENA_SIZE - min, v));
}

function resetArenaState(nowMs = performance.now()) {
  tanks.clear();
  bullets = [];
  gifts = [];
  bulletSeq = 0;
  giftSeq = 0;
  nextBuffGiftAtMs = nowMs + BUFF_GIFT_INTERVAL_MS;
  nextHpGiftAtMs = nowMs + HP_GIFT_INTERVAL_MS;
  lastGiftSecShown = -1;
  matchOverLocal = false;
  lastTankBroadcastMs = 0;
  lastStateBroadcastMs = 0;
  lastScoreboardPaintMs = 0;
  lastSentTank = { x: NaN, y: NaN, a: NaN };
  stateSeq = 0;
  lastRecvStateSeq = 0;
  lastScoreSig = '';
  lastBuffSig = '';
  renderer.clearFx();

  if (!room) {
    maze = null;
    return;
  }
  maze = generateMaze(room.mazeSeed || 1);
  updateMazeTag();
  for (const p of room.players) {
    const t = createTankState(p.seat, room.capacity, nowMs);
    const fixed = resolveCircleMazeWalls(t.x, t.y, TANK_RADIUS, maze.walls);
    t.x = fixed.x;
    t.y = fixed.y;
    t.tx = fixed.x;
    t.ty = fixed.y;
    t.ta = t.angle;
    tanks.set(p.seat, t);
  }
}

// Smooth client-side wall bounce prediction for guests between host state packets
function stepBulletKinematics(dtSec, simNowMs) {
  if (!maze) return;
  const totalDt = Math.min(Math.max(dtSec, 0), 0.05);
  const substeps = Math.max(2, Math.ceil(totalDt / 0.008));
  const dt = totalDt / substeps;
  const minB = WALL_HALF + BULLET_RADIUS;

  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    if (simNowMs >= b.expiresAtMs) {
      bullets.splice(i, 1);
      continue;
    }
    for (let s = 0; s < substeps; s++) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      for (const w of maze.walls) {
        const nearestX = Math.max(w.x1, Math.min(b.x, w.x2));
        const nearestY = Math.max(w.y1, Math.min(b.y, w.y2));
        const dx = b.x - nearestX;
        const dy = b.y - nearestY;
        const distSq = dx * dx + dy * dy;
        if (distSq < BULLET_RADIUS * BULLET_RADIUS) {
          const dist = Math.sqrt(distSq);
          let nx = 0;
          let ny = 0;
          if (dist > 0.0001) {
            nx = dx / dist;
            ny = dy / dist;
            b.x += nx * (BULLET_RADIUS - dist + 0.4);
            b.y += ny * (BULLET_RADIUS - dist + 0.4);
          } else {
            nx = w.axis === 'v' ? (b.vx >= 0 ? -1 : 1) : 0;
            ny = w.axis === 'h' ? (b.vy >= 0 ? -1 : 1) : 0;
          }
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= 2 * vn * nx;
            b.vy -= 2 * vn * ny;
          }
        }
      }
      if (b.x < minB) { b.x = minB; b.vx = Math.abs(b.vx); }
      if (b.x > ARENA_SIZE - minB) { b.x = ARENA_SIZE - minB; b.vx = -Math.abs(b.vx); }
      if (b.y < minB) { b.y = minB; b.vy = Math.abs(b.vy); }
      if (b.y > ARENA_SIZE - minB) { b.y = ARENA_SIZE - minB; b.vy = -Math.abs(b.vy); }
    }
  }
}

function renderBuffChips(simNowMs, force = false) {
  const el = $('myBuffs');
  if (!el || !room || room.phase !== 'playing') return;
  const myTank = room.me !== null && room.me !== undefined ? tanks.get(room.me) : null;
  if (!myTank || !myTank.alive) {
    if (force || lastBuffSig !== '') {
      lastBuffSig = '';
      el.replaceChildren();
    }
    return;
  }
  const sh = myTank.shieldUntilMs > simNowMs ? Math.ceil((myTank.shieldUntilMs - simNowMs) / 1000) : 0;
  const rp = myTank.rapidUntilMs > simNowMs ? Math.ceil((myTank.rapidUntilMs - simNowMs) / 1000) : 0;
  const dm = myTank.dmgUntilMs > simNowMs ? Math.ceil((myTank.dmgUntilMs - simNowMs) / 1000) : 0;
  const db = myTank.doubleUntilMs > simNowMs ? Math.ceil((myTank.doubleUntilMs - simNowMs) / 1000) : 0;
  const sig = `${sh}|${rp}|${dm}|${db}`;
  if (!force && sig === lastBuffSig) return;
  lastBuffSig = sig;

  const chips = [];
  if (sh > 0) chips.push(node('span', `Khiên ${sh}s`, 'buff-chip buff-shield'));
  if (rp > 0) chips.push(node('span', `0.75s ${rp}s`, 'buff-chip buff-rapid'));
  if (dm > 0) chips.push(node('span', `x2 ${dm}s`, 'buff-chip buff-dmg'));
  if (db > 0) chips.push(node('span', `2 đạn ${db}s`, 'buff-chip buff-double'));
  el.replaceChildren(...chips);
}

function renderScoreboard(force = false) {
  if (!room || room.phase !== 'playing') return;
  const sorted = [...room.players].sort((a, b) => {
    const ha = tanks.get(a.seat)?.hp ?? a.hp ?? 0;
    const hb = tanks.get(b.seat)?.hp ?? b.hp ?? 0;
    return hb - ha || a.seat - b.seat;
  });

  const myTank = room.me !== null && room.me !== undefined ? tanks.get(room.me) : null;
  const eliminated = Boolean(myTank && !myTank.alive);
  const sig = sorted
    .map((p) => {
      const t = tanks.get(p.seat);
      const hp = t ? Math.round(t.hp) : p.hp ?? MAX_HP;
      const alive = t ? (t.alive ? 1 : 0) : (hp > 0 ? 1 : 0);
      return `${p.seat}:${hp}:${alive}`;
    })
    .join('|') + `#${eliminated ? 1 : 0}`;
  if (!force && sig === lastScoreSig) return;
  lastScoreSig = sig;

  const rows = sorted.map((p) => {
      const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
      const t = tanks.get(p.seat);
      const hp = t ? Math.round(t.hp) : p.hp ?? MAX_HP;
      const alive = t ? t.alive : hp > 0;
      const isSelf = p.seat === room.me;

      const li = node('li', '', 'score-row' + (isSelf ? ' is-self' : '') + (!alive ? ' is-dead' : ''));
      if (isSelf) li.style.borderColor = theme.hull;

      const dot = node('span', String(p.seat + 1), 'score-dot');
      dot.style.background = theme.hull;

      const nameEl = node('strong', p.name + (isSelf ? ' (bạn)' : ''), 'score-name');
      const hpNum = node('span', alive ? `${hp} HP` : 'Loại', 'score-hp-num');
      hpNum.style.color = !alive ? '#64748b' : hp > 50 ? '#15803d' : hp > 25 ? '#b45309' : '#be123c';

      const track = node('div', '', 'hp-track');
      const fill = node('div', '', 'hp-fill');
      fill.style.width = `${Math.max(0, Math.min(100, (hp / MAX_HP) * 100))}%`;
      fill.style.background = hp > 50 ? '#22c55e' : hp > 25 ? '#f59e0b' : '#ef4444';
      track.append(fill);

      li.append(dot, nameEl, hpNum, track);
      return li;
    });

  $('scoreboard').replaceChildren(...rows);

  $('elimBanner').hidden = !eliminated;
  $('controlsBox').hidden = myTank === null || eliminated;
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
      ? `${theme.colorName} · Gây ${p.hits} sát thương · Nhặt ${p.gifts} quà`
      : `${theme.colorName} · ${spawn.label}`;
    copy.append(nameEl, node('small', meta));

    const status = node(
      'span',
      showResults
        ? p.hp > 0 ? `${p.hp} HP` : 'Hết máu'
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
    startBtn.textContent = isBusy ? 'Đang bắt đầu…' : 'Bắt đầu trận đấu';
    rematchBtn.textContent = isBusy ? 'Đang mở ván…' : 'Chơi ván mới (mê cung mới)';
  } else if (op === 'create' && createBtn) {
    createBtn.textContent = isBusy ? 'Đang tạo bàn…' : 'Tạo bàn & mời vào trận';
    const picked = document.querySelectorAll('#peopleList input[type="checkbox"]:checked').length;
    createBtn.disabled = isBusy || picked < 2 || picked > 4;
  }
}

function updateMazeTag() {
  const tag = $('mazeTag');
  if (!tag) return;
  if (!maze || room?.phase !== 'playing') {
    tag.hidden = true;
    return;
  }
  const activeTheme = mazeThemeById(selectedThemeOverride ?? maze.themeId);
  tag.hidden = false;
  tag.textContent = `${activeTheme.name} · ${maze.layoutName}`;
  tag.style.background = activeTheme.softBg;
  tag.style.color = activeTheme.accent;
  tag.style.borderColor = activeTheme.accent;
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
  $('roomTitle').textContent = `Mê cung ${room.capacity} người · 100 HP`;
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
            ? 'Mọi người đã sẵn sàng! Nhấn Bắt đầu để vào mê cung.'
            : 'Bạn đã sẵn sàng. Chờ quản trị viên bắt đầu trận.';
  } else if (room.phase === 'playing') {
    const roundKey = `${room.id}:${room.round}`;
    if (roundKey !== activeRoundKey) {
      activeRoundKey = roundKey;
      finishSubmittedForRound = null;
      resetArenaState(performance.now());
    }

    const mySeat = room.me;
    const isPlaying = mySeat !== null && mySeat !== undefined;
    $('controlsBox').hidden = !isPlaying;

    const myBadge = $('myBadge');
    if (isPlaying) {
      const theme = PLAYER_THEMES[mySeat] ?? PLAYER_THEMES[0];
      const dot = node('span', '', 'badge-dot');
      dot.style.background = theme.hull;
      myBadge.style.borderColor = theme.hull;
      const label = window.innerWidth <= 520 ? `Bạn: ${theme.colorName}` : `Xe bạn: ${theme.colorName}`;
      myBadge.replaceChildren(dot, node('span', label));
    } else {
      myBadge.style.borderColor = '#5b21b6';
      myBadge.replaceChildren(node('span', window.innerWidth <= 520 ? 'Đang xem' : 'Quản trị · Xem trực tiếp'));
    }

    syncConnIndicator();
    renderer.resize();
    renderScoreboard(true);
    renderBuffChips(performance.now(), true);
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
      $('resultHeadline').textContent = 'Hòa nhau!';
      $('resultSub').textContent = 'Các xe cuối cùng đã hết máu cùng lúc.';
    } else if (topPlayer) {
      const isMeWin = topPlayer.seat === room.me;
      $('resultHeadline').textContent = isMeWin ? 'Bạn chiến thắng!' : `${topPlayer.name} chiến thắng!`;
      $('resultSub').textContent = `Sống sót cuối cùng với ${topPlayer.hp} HP (gây ${topPlayer.hits} sát thương).`;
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
// REALTIME: TÍN HIỆU PHÒNG (mc_signal) & BROADCAST 60 FPS
// =========================================================
function subscribeSignal() {
  if (signalChannel) {
    void supabase.removeChannel(signalChannel);
    signalChannel = null;
  }
  signalLive = false;
  if (!room) {
    signalChannel = supabase
      .channel('mc-invitations')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mc_signal' }, refresh)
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
    .channel(`mc-sig-${id}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'mc_signal', filter: `id=eq.${id}` },
      ({ new: sig }) => {
        if (room?.id === id && sig.revision > room.revision) refresh();
      }
    )
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'mc_signal' }, ({ old }) => {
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

function broadcastHostSnapshot(simNowMs) {
  const tankRows = [];
  for (const t of tanks.values()) {
    tankRows.push([
      t.seat,
      Math.round(t.x * 10) / 10,
      Math.round(t.y * 10) / 10,
      Math.round(t.angle * 100) / 100,
      Math.round(t.hp),
      t.alive ? 1 : 0,
      t.hits,
      t.gifts,
      Math.max(0, Math.round(t.shieldUntilMs - simNowMs)),
      Math.max(0, Math.round(t.rapidUntilMs - simNowMs)),
      Math.max(0, Math.round(t.dmgUntilMs - simNowMs)),
      Math.max(0, Math.round(simNowMs - t.lastFireMs)),
      Math.max(0, Math.round(t.doubleUntilMs - simNowMs)),
    ]);
  }
  const bulletRows = bullets.slice(0, 120).map((b) => [
    b.id,
    b.seat,
    Math.round(b.x * 10) / 10,
    Math.round(b.y * 10) / 10,
    Math.round(b.vx * 10) / 10,
    Math.round(b.vy * 10) / 10,
    b.dmg,
    b.doubled ? 1 : 0,
    Math.max(0, Math.round(b.expiresAtMs - simNowMs)),
  ]);
  sendBroadcast('state', {
    r: room.round,
    seq: ++stateSeq,
    t: tankRows,
    b: bulletRows,
    g: gifts,
    ng: Math.max(0, Math.round(nextBuffGiftAtMs - simNowMs)),
    nh: Math.max(0, Math.round(nextHpGiftAtMs - simNowMs)),
  });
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
    .channel(`mc-room-${targetId}`, { config: { broadcast: { self: false, ack: false } } })
    .on('broadcast', { event: 'tank' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing') return;
      const seat = Number(payload?.seat);
      if (!Number.isInteger(seat) || seat === room.me) return;
      const tank = tanks.get(seat);
      if (!tank || !tank.alive) return;
      const x = Number(payload.x);
      const y = Number(payload.y);
      const a = Number(payload.a);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(a)) return;
      tank.tx = clampCoord(x);
      tank.ty = clampCoord(y);
      tank.ta = a;
    })
    .on('broadcast', { event: 'state' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      if (payload?.r !== room.round) return;
      const seq = Number(payload?.seq) || 0;
      if (seq > 0 && seq < lastRecvStateSeq) return;
      if (seq > 0) lastRecvStateSeq = seq;
      const nowMs = performance.now();

      if (Array.isArray(payload.t)) {
        for (const row of payload.t) {
          const [seat, x, y, a, hp, alive, hits, gCount, shRem, rpRem, dmRem, frElapsed, dbRem] = row;
          const tank = tanks.get(seat);
          if (!tank) continue;
          const prevHp = tank.hp;
          tank.hp = Math.max(0, Math.min(MAX_HP, Number(hp) || 0));
          tank.alive = Boolean(alive);
          tank.hits = Number(hits) || 0;
          tank.gifts = Number(gCount) || 0;
          tank.shieldUntilMs = shRem > 0 ? nowMs + shRem : 0;
          tank.rapidUntilMs = rpRem > 0 ? nowMs + rpRem : 0;
          tank.dmgUntilMs = dmRem > 0 ? nowMs + dmRem : 0;
          tank.doubleUntilMs = dbRem > 0 ? nowMs + dbRem : 0;
          tank.lastFireMs = nowMs - Math.max(0, Number(frElapsed) || 0);
          if (tank.hp < prevHp) tank.hitFlash = 1;
          // Never snap local player's own driving position back to host delay
          if (seat !== room.me) {
            tank.tx = clampCoord(Number(x) || tank.tx);
            tank.ty = clampCoord(Number(y) || tank.ty);
            tank.ta = Number(a) || tank.ta;
          }
        }
      }

      if (Array.isArray(payload.b)) {
        bullets = payload.b.map(([id, seat, x, y, vx, vy, dmg, doubled, expiresRemMs]) => ({
          id,
          seat,
          x,
          y,
          vx,
          vy,
          dmg,
          doubled: Boolean(doubled),
          expiresAtMs: nowMs + Math.max(0, expiresRemMs),
        }));
      }

      if (Array.isArray(payload.g)) {
        gifts = payload.g;
      }
      if (Number.isFinite(payload.ng)) {
        nextBuffGiftAtMs = nowMs + Math.max(0, payload.ng);
      }
      if (Number.isFinite(payload.nh)) {
        nextHpGiftAtMs = nowMs + Math.max(0, payload.nh);
      }

      if (nowMs - lastScoreboardPaintMs > 160) {
        lastScoreboardPaintMs = nowMs;
        renderScoreboard();
        renderBuffChips(nowMs);
      }
    })
    .on('broadcast', { event: 'fire' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      const seat = Number(payload?.seat);
      renderer.addRecoil(seat);
      audio.playShot(seat === room.me);
    })
    .on('broadcast', { event: 'hit' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      const isMeVictim = payload.victimSeat === room.me;
      const isCrit = payload.dmg > BASE_DAMAGE;
      const color = isCrit ? '#be123c' : (PLAYER_THEMES[payload.shooterSeat]?.bullet ?? '#e11d48');
      renderer.addSpark(payload.x, payload.y, color, `-${payload.dmg}`, isCrit ? 1.25 : 0.9);
      audio.playHit(isMeVictim);
      if (isMeVictim) {
        try { navigator.vibrate?.(isCrit ? 32 : 16); } catch { /* Optional */ }
      }
      renderScoreboard();
    })
    .on('broadcast', { event: 'blocked' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      renderer.addRing(payload.x, payload.y, '#0284c7', 34);
      renderer.addSpark(payload.x, payload.y, '#38bdf8', 'CHẶN!', 0.7);
      audio.playBlocked();
    })
    .on('broadcast', { event: 'elim' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      renderer.addExplosion(payload.x, payload.y, payload.victimSeat);
      audio.playElim();
      if (payload.victimSeat === room.me) {
        try { navigator.vibrate?.([60, 40, 90]); } catch { /* Optional */ }
      }
      renderScoreboard();
    })
    .on('broadcast', { event: 'gift_add' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      renderer.addRing(payload.x, payload.y, giftMeta(payload.type).color, 52);
    })
    .on('broadcast', { event: 'gift_take' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      renderer.addSpark(payload.x, payload.y, giftMeta(payload.type).color, payload.label, 1.15);
      audio.playGift();
      if (payload.seat === room.me) {
        try { navigator.vibrate?.([18, 24, 18]); } catch { /* Optional */ }
      }
      renderScoreboard();
      renderBuffChips(performance.now());
    })
    .subscribe((status) => {
      if (gameChannelRoomId !== targetId) return;
      gameLive = status === 'SUBSCRIBED';
      syncConnIndicator();
    });
}

// =========================================================
// VÒNG LẶP MÔ PHỎNG 60 FPS & TRỌNG TÀI PHÍA HOST
// =========================================================
function getInputVector() {
  if (joyActive && Math.hypot(joyVec.x, joyVec.y) > 0.08) return joyVec;
  let x = 0;
  let y = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) y -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) y += 1;
  return { x, y };
}

function buildFinishResults() {
  return [...tanks.values()].map((t) => ({
    seat: t.seat,
    hp: Math.max(0, Math.min(MAX_HP, Math.round(t.hp))),
    hits: Math.max(0, Math.min(2000, Math.round(t.hits))),
    gifts: Math.max(0, Math.min(500, Math.round(t.gifts))),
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
  if (!room || room.phase !== 'playing' || !maze) return;

  const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  const mySeat = room.me;

  // 1. Local tank driving (smooth 60 FPS inside braided maze walls)
  if (!matchOverLocal && mySeat !== null && mySeat !== undefined) {
    const myTank = tanks.get(mySeat);
    if (myTank?.alive) {
      const vec = getInputVector();
      stepTankInMaze(myTank, vec.x, vec.y, dtSec, maze.walls);
      const tankMoved =
        !Number.isFinite(lastSentTank.x) ||
        Math.abs(myTank.x - lastSentTank.x) > 1.5 ||
        Math.abs(myTank.y - lastSentTank.y) > 1.5 ||
        Math.abs(myTank.angle - lastSentTank.a) > 0.03;
      const sinceTankSend = nowMs - lastTankBroadcastMs;
      if ((tankMoved && sinceTankSend >= 50) || sinceTankSend >= 1200) {
        lastTankBroadcastMs = nowMs;
        lastSentTank = { x: myTank.x, y: myTank.y, a: myTank.angle };
        sendBroadcast('tank', {
          seat: mySeat,
          x: Math.round(myTank.x * 10) / 10,
          y: Math.round(myTank.y * 10) / 10,
          a: Math.round(myTank.angle * 100) / 100,
        });
      }
    }
  }

  // 2. Smoothly interpolate remote tanks (frame-rate independent)
  const remoteAlpha = 1 - Math.exp(-15 * dtSec);
  for (const t of tanks.values()) {
    if (t.seat === mySeat) continue;
    const prevX = t.x;
    const prevY = t.y;
    t.x += (t.tx - t.x) * remoteAlpha;
    t.y += (t.ty - t.y) * remoteAlpha;
    t.angle = lerpAngle(t.angle, t.ta, remoteAlpha);
    const moved = Math.hypot(t.x - prevX, t.y - prevY);
    if (moved > 0.15) t.treadPhase = (t.treadPhase + moved * 0.16) % 1000;
  }

  // 3. Authoritative simulation (host) or smooth visual prediction (guest)
  if (room.isHost && !matchOverLocal) {
    // Auto-fire every 1.5s (or 0.75s with rapid buff; 2 bullets with x2 đạn buff)
    for (const t of tanks.values()) {
      if (!t.alive) continue;
      if (nowMs - t.lastFireMs >= getFireIntervalMs(t, nowMs) && bullets.length < 120) {
        t.lastFireMs = nowMs;
        const burst = spawnBulletsFromTank(t, bulletSeq, nowMs, maze.walls);
        bulletSeq += burst.length;
        for (const b of burst) bullets.push(b);
        renderer.addRecoil(t.seat);
        audio.playShot(t.seat === mySeat);
        sendBroadcast('fire', { seat: t.seat });
      }
    }

    // Spawn random combat buff every 10s (shield, x2 DMG, x2 đạn, rapid 1s)
    if (nowMs >= nextBuffGiftAtMs) {
      nextBuffGiftAtMs = nowMs + BUFF_GIFT_INTERVAL_MS;
      if (gifts.length < 8) {
        const gift = pickRandomGift(tanks, ++giftSeq, Math.random, 'buff');
        gifts.push(gift);
        renderer.addRing(gift.x, gift.y, giftMeta(gift.type).color, 52);
        sendBroadcast('gift_add', gift);
      }
    }

    // Spawn random HP gift (+5 / +10 HP) less often — every 20s
    if (nowMs >= nextHpGiftAtMs) {
      nextHpGiftAtMs = nowMs + HP_GIFT_INTERVAL_MS;
      if (gifts.length < 8) {
        const gift = pickRandomGift(tanks, ++giftSeq, Math.random, 'hp');
        gifts.push(gift);
        renderer.addRing(gift.x, gift.y, giftMeta(gift.type).color, 52);
        sendBroadcast('gift_add', gift);
      }
    }

    // Gift pickups (tank must physically drive over gift crate)
    const pickupDistSq = (TANK_RADIUS + GIFT_RADIUS) ** 2;
    for (let i = gifts.length - 1; i >= 0; i--) {
      const g = gifts[i];
      for (const t of tanks.values()) {
        if (!t.alive) continue;
        const dx = t.x - g.x;
        const dy = t.y - g.y;
        if (dx * dx + dy * dy <= pickupDistSq) {
          const label = applyGiftToTank(t, g.type, nowMs) || 'Quà!';
          gifts.splice(i, 1);
          renderer.addSpark(g.x, g.y, giftMeta(g.type).color, label, 1.15);
          audio.playGift();
          if (t.seat === mySeat) {
            try { navigator.vibrate?.([18, 24, 18]); } catch { /* Optional */ }
          }
          sendBroadcast('gift_take', { id: g.id, type: g.type, seat: t.seat, x: g.x, y: g.y, label });
          renderScoreboard();
          renderBuffChips(nowMs);
          break;
        }
      }
    }

    // Ricocheting bullets + HP damage + elimination
    const events = stepBullets(bullets, tanks, maze.walls, dtSec, nowMs);
    for (const ev of events) {
      if (ev.type === 'blocked') {
        renderer.addRing(ev.x, ev.y, '#0284c7', 34);
        renderer.addSpark(ev.x, ev.y, '#38bdf8', 'CHẶN!', 0.7);
        audio.playBlocked();
        sendBroadcast('blocked', ev);
      } else if (ev.type === 'hit') {
        const isMeVictim = ev.victimSeat === mySeat;
        const isCrit = ev.dmg > BASE_DAMAGE;
        const color = isCrit ? '#be123c' : (PLAYER_THEMES[ev.shooterSeat]?.bullet ?? '#e11d48');
        renderer.addSpark(ev.x, ev.y, color, `-${ev.dmg}`, isCrit ? 1.25 : 0.9);
        audio.playHit(isMeVictim);
        if (isMeVictim) {
          try { navigator.vibrate?.(isCrit ? 32 : 16); } catch { /* Optional */ }
        }
        sendBroadcast('hit', ev);
        renderScoreboard();
      } else if (ev.type === 'elim') {
        renderer.addExplosion(ev.x, ev.y, ev.victimSeat);
        audio.playElim();
        if (ev.victimSeat === mySeat) {
          try { navigator.vibrate?.([60, 40, 90]); } catch { /* Optional */ }
        }
        sendBroadcast('elim', ev);
        renderScoreboard();
      }
    }

    // Broadcast authoritative snapshot ~14 Hz
    if (nowMs - lastStateBroadcastMs >= 72) {
      lastStateBroadcastMs = nowMs;
      broadcastHostSnapshot(nowMs);
    }

    // Check match end (1 or 0 survivors)
    const outcome = checkMatchWinner(tanks);
    if (outcome.over) {
      matchOverLocal = true;
      broadcastHostSnapshot(nowMs);
      scheduleFinishSubmission();
    }
  } else {
    stepBulletKinematics(dtSec, nowMs);
  }

  // Update gift countdown pill (10s buff cycle) & active buff chips
  const giftSec = Math.max(0, Math.ceil((nextBuffGiftAtMs - nowMs) / 1000));
  if (giftSec !== lastGiftSecShown) {
    lastGiftSecShown = giftSec;
    $('giftTimerText').textContent = `${giftSec}s`;
    renderBuffChips(nowMs);
  }

  renderer.render({
    maze,
    players: room.players,
    capacity: room.capacity,
    tanks,
    bullets,
    gifts,
    mySeat,
    dtSec,
    nowSec: nowMs / 1000,
    simNowMs: nowMs,
    themeId: selectedThemeOverride ?? maze.themeId,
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
    const res = await bounded(supabase.rpc('mc_table', args));
    if (res.error) throw res.error;
    if (!$('retryBtn').hidden || $('notice').querySelector('.connecting')) showMessage('');

    const data = res.data;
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
      previous?.phase !== room?.phase ||
      previous?.isHost !== room?.isHost;
    if (changed) render(previous);
  } catch (error) {
    if (error?.message === 'forbidden') {
      location.replace('/tro-choi-vui-ve');
      return;
    }
    if (error?.message === 'roster_changed') void configure(userId);
    const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || /mc_table/.test(error?.message ?? '');
    if (missingRpc) {
      showMessage('Chưa chạy migration trên Supabase (thiếu hàm mc_table). Hãy chạy file supabase/migrations/20270101103000_me_cung_game.sql trong SQL Editor.', true);
    } else if (MESSAGES[error?.message]) {
      showMessage(MESSAGES[error.message]);
    } else if (error?.message === 'match_not_over') {
      matchOverLocal = false;
      finishSubmittedForRound = null;
    } else {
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
// ĐIỀU KHIỂN BÀN PHÍM & CẦN LÁI CẢM ỨNG MƯỢT TRÊN MOBILE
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
$('themeBtn').addEventListener('click', () => {
  const order = [null, ...MAZE_THEMES.map((t) => t.id)];
  const idx = order.indexOf(selectedThemeOverride);
  selectedThemeOverride = order[(idx + 1) % order.length];
  if (selectedThemeOverride) {
    const t = mazeThemeById(selectedThemeOverride);
    showMessage(`Chủ đề hiển thị: ${t.fullName}`);
  } else {
    showMessage('Chủ đề: Tự động theo ván đấu');
  }
  updateMazeTag();
});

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
      ? 'Nếu rời giữa trận, xe của bạn sẽ đứng yên trong mê cung cho đến khi kết thúc.'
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
        lastSentTank = { x: NaN, y: NaN, a: NaN };
        refresh();
      }
    });
    refresh();
  } catch {
    showMessage('Chưa vào được trò chơi.', true);
  }
}

void boot();
