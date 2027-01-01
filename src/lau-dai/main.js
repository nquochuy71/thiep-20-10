import {
  ArrowLeft,
  Castle,
  CircleHelp,
  createElement,
  createIcons,
  LogOut,
  PackagePlus,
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
import { createCastleAudio } from './audio.js';
import {
  autoPlaceBricks,
  BRICK_COUNT,
  BRICK_HIT_RADIUS,
  BRICK_MAX_HP,
  BUILD_MS,
  checkBattleWinner,
  clampAndSeparateBrick,
  countAliveBricksBySeat,
  createCastleArena,
  createTruckState,
  findGrabbableBrick,
  GATHER_MS,
  generateCenterPile,
  generateYardObstacles,
  getSlingshotAnchor,
  getZoneEdge,
  isPointInOwnZone,
  isTruckFullyInOwnZone,
  launchPellet,
  lerpAngle,
  MAX_PULL,
  OBSTACLE_HIT_RADIUS,
  PLAYER_THEMES,
  screenInputToWorld,
  SHOT_COOLDOWN_MS,
  stepPellets,
  stepTruck,
  worldToZoneLocal,
  zoneLocalToWorld,
} from './engine.js';
import { createCastleRenderer } from './renderer.js';
import { setupCastleTable } from './setup.js';

createIcons({
  icons: {
    ArrowLeft,
    Castle,
    CircleHelp,
    LogOut,
    PackagePlus,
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
const audio = createCastleAudio();
const renderer = createCastleRenderer($('arenaCanvas'));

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
let lastTruckSendMs = 0;
let lastStageSyncMs = 0;
let lastPelletSyncMs = 0;
let lastTimerStr = '';
let lastScoreSig = '';
let activeRoundKey = '';

// Match simulation state
let stage = 'gather'; // 'gather' | 'build' | 'battle'
let stageDeadlineMs = 0;
let pileBricks = [];
const trucks = new Map(); // seat -> truck
let castleBricks = []; // { id, seat, u, d, hp }
let obstacles = []; // destructible countryside cover props per yard
let pellets = [];
const gatheredBySeat = new Map();
const trayBySeat = new Map();
const brokenBySeat = new Map();
const buildReadySeats = new Set();
let brickSeq = 1;
let pelletSeq = 1;
let grabTargetId = null;
let lastShotAtMs = 0;
let hasFiredOnce = false;
let battleOverLocal = false;
let battleViewMode = 'auto'; // 'auto' (FP while pulling!) | 'top' | 'fp'

// Inputs
const keys = new Set();
let joyActive = false;
let joyPointerId = null;
let joyOrigin = null;
let joyVec = { x: 0, y: 0 };

// Build drag state
let dragPointerId = null;
let dragBrickId = null;
let dragMoved = false;
let dragStartW = null;

// Battle slingshot aim state
let aim = { active: false, pointerId: null, startX: 0, startY: 0, pullX: 0, pullY: 0 };

const MESSAGES = {
  admin_only: 'Chỉ quản trị viên mới được tạo bàn.',
  roster_changed: 'Danh sách người chơi vừa thay đổi. Vui lòng chọn lại.',
  bad_settings: 'Hãy chọn từ 2 đến 4 người chơi.',
  not_ready: 'Còn người chơi chưa bấm Sẵn sàng.',
  need_players: 'Cần tối thiểu 2 người chơi để bắt đầu.',
  host_only: 'Chỉ quản trị viên được bắt đầu trận.',
  stale: 'Bàn vừa cập nhật trạng thái mới.',
  wrong_phase: 'Thao tác không phù hợp ở trạng thái hiện tại.',
  match_not_over: 'Trận đấu chưa kết thúc.',
};

const configure = setupCastleTable(supabase, act, showMessage);

function showMessage(text, retry = false) {
  clearTimeout(messageTimer);
  $('notice').hidden = !text;
  $('notice').textContent = text;
  $('retryBtn').hidden = !retry;
  if (text && !retry) messageTimer = setTimeout(() => showMessage(''), 3600);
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
  stage = 'gather';
  stageDeadlineMs = nowMs + GATHER_MS;
  pileBricks = [];
  trucks.clear();
  castleBricks = [];
  obstacles = [];
  pellets = [];
  gatheredBySeat.clear();
  trayBySeat.clear();
  brokenBySeat.clear();
  buildReadySeats.clear();
  brickSeq = 1;
  pelletSeq = 1;
  grabTargetId = null;
  hasFiredOnce = false;
  battleOverLocal = false;
  lastTimerStr = '';
  lastScoreSig = '';
  dragBrickId = null;
  dragPointerId = null;
  aim.active = false;
  renderer.clearFx();

  if (!room) {
    arena = null;
    return;
  }
  arena = createCastleArena(room.capacity);
  pileBricks = generateCenterPile(arena, room.arenaSeed || 1);
  obstacles = generateYardObstacles(arena, room.arenaSeed || 1);
  for (const p of room.players) {
    trucks.set(p.seat, createTruckState(arena, p.seat));
    gatheredBySeat.set(p.seat, 0);
    trayBySeat.set(p.seat, 0);
    brokenBySeat.set(p.seat, 0);
  }
  syncStageUi();
}

function syncStageUi() {
  if (!room || room.phase !== 'playing') return;
  const isPlayer = room.me !== null && room.me !== undefined;
  const myBricksAlive = isPlayer
    ? (countAliveBricksBySeat(castleBricks, room.capacity).get(room.me) ?? 0)
    : 0;

  $('phaseBadge').textContent =
    stage === 'gather' ? 'Lấy gạch' : stage === 'build' ? 'Xếp gạch' : 'Bắn ná';
  $('gatherDeck').hidden = !(stage === 'gather' && isPlayer);
  $('buildDeck').hidden = !(stage === 'build' && isPlayer);
  $('battleDeck').hidden = stage !== 'battle';
  $('stageTimer').hidden = stage === 'battle';
  $('elimBanner').hidden = !(stage === 'battle' && isPlayer && myBricksAlive === 0);

  if (stage === 'build' && isPlayer) {
    const left = trayBySeat.get(room.me) ?? 0;
    const isDone = buildReadySeats.has(room.me);
    $('trayCount').textContent = String(left);
    $('autoPlaceBtn').disabled = isDone || left <= 0;
    $('doneBuildBtn').disabled = isDone;
    $('doneBuildBtn').textContent = isDone ? 'Đã xong ✓' : 'Sẵn sàng chiến';
  }
  if (stage === 'battle') {
    $('battleHint').textContent = !isPlayer
      ? 'Đang xem trực tiếp trận bắn ná!'
      : myBricksAlive === 0
        ? 'Bạn đã hết gạch — đang theo dõi trận đấu.'
        : 'Kéo ngược trên sân để tự nhắm & thả tay bắn (không đường nhắm).';
    $('viewModeBtn').hidden = !isPlayer;
    $('viewModeBtn').textContent =
      battleViewMode === 'auto' ? 'Góc nhìn: Tự động' : battleViewMode === 'fp' ? 'Góc nhìn: Góc 1' : 'Góc nhìn: Toàn cảnh';
  }
}

function renderScoreboard(force = false) {
  if (!room || room.phase !== 'playing' || !arena) return;
  const aliveCounts = countAliveBricksBySeat(castleBricks, room.capacity);
  const sig = `${stage}|` + room.players.map((p) => {
    const g = gatheredBySeat.get(p.seat) ?? 0;
    const alive = aliveCounts.get(p.seat) ?? 0;
    const brk = brokenBySeat.get(p.seat) ?? 0;
    const done = buildReadySeats.has(p.seat) ? 1 : 0;
    return `${p.seat}:${g}:${alive}:${brk}:${done}`;
  }).join(',');
  if (!force && sig === lastScoreSig) return;
  lastScoreSig = sig;

  const rows = [...room.players].map((p) => {
    const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
    const isSelf = p.seat === room.me;
    const alive = aliveCounts.get(p.seat) ?? 0;
    const gathered = gatheredBySeat.get(p.seat) ?? 0;
    const dead = stage === 'battle' && alive === 0;
    const li = node('li', '', 'score-row' + (isSelf ? ' is-self' : '') + (dead ? ' is-dead' : ''));
    if (isSelf) li.style.borderColor = theme.main;

    const dot = node('span', String(p.seat + 1), 'score-dot');
    dot.style.background = theme.main;

    const valText =
      stage === 'gather'
        ? `${gathered} gạch`
        : stage === 'build'
          ? (buildReadySeats.has(p.seat) ? `${gathered} ✓` : `${gathered} gạch`)
          : (alive > 0 ? `${alive} còn` : 'Hết');
    li.append(dot, node('strong', p.name + (isSelf ? ' (bạn)' : ''), 'score-name'), node('span', valText, 'score-val'));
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
      ? `${theme.colorName} · Lấy ${p.gathered} · Phá ${p.broken} gạch`
      : `${theme.colorName} · Khu ${p.seat + 1}`;
    copy.append(node('strong', p.name + (isSelf ? ' (bạn)' : '')), node('small', meta));
    const status = node(
      'span',
      showResults
        ? `${p.bricksLeft} viên`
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
  const shapeName = createCastleArena(room.capacity).shapeName;
  $('roomTitle').textContent = `Lâu đài · ${shapeName} (${room.capacity} người)`;
  $('leaveLabel').textContent = host ? 'Đóng bàn' : 'Rời bàn';
  $('waitingPanel').hidden = room.phase !== 'waiting';
  $('arenaSection').hidden = !isPlayingPhase;
  $('resultsPanel').hidden = room.phase !== 'finished';

  if (room.phase === 'waiting') {
    stopLoop();
    clearTimeout(finishTimer);
    resetJoystick();
    const notReady = room.players.filter((p) => !p.ready).length;
    $('waitingTitle').textContent = `${room.capacity} người · ${shapeName}`;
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
            ? 'Mọi người đã sẵn sàng! Nhấn Bắt đầu để vào lấy gạch.'
            : 'Bạn đã sẵn sàng. Chờ quản trị viên bắt đầu.';
  } else if (room.phase === 'playing') {
    const roundKey = `${room.id}:${room.round}`;
    if (roundKey !== activeRoundKey) {
      activeRoundKey = roundKey;
      finishSubmittedForRound = null;
      resetMatchState(performance.now());
    }

    const mySeat = room.me;
    const isPlayer = mySeat !== null && mySeat !== undefined;
    const myBadge = $('myBadge');
    const phaseBadge = $('phaseBadge');
    if (isPlayer) {
      const theme = PLAYER_THEMES[mySeat] ?? PLAYER_THEMES[0];
      const dot = node('span', '', 'badge-dot');
      dot.style.background = theme.main;
      myBadge.style.borderColor = theme.main;
      myBadge.replaceChildren(dot, node('span', `Bạn: ${theme.colorName}`));
      phaseBadge.style.boxShadow = `inset 0 0 0 2px ${theme.main}`;
    } else {
      myBadge.style.borderColor = '#78350f';
      myBadge.replaceChildren(node('span', 'Quản trị · Xem trực tiếp'));
      phaseBadge.style.boxShadow = 'none';
    }

    syncConnIndicator();
    renderer.resize();
    syncStageUi();
    renderScoreboard(true);
    startLoop();
  } else if (room.phase === 'finished') {
    stopLoop();
    clearTimeout(finishTimer);
    resetJoystick();
    const ordered = room.places
      .map((seat) => room.players.find((p) => p.seat === seat))
      .filter(Boolean);
    const top = ordered[0];
    if (room.tied) {
      $('resultHeadline').textContent = 'Hòa nhau!';
      $('resultSub').textContent = 'Không còn lâu đài nào đứng vững hoặc bằng số gạch.';
    } else if (top) {
      $('resultHeadline').textContent = top.seat === room.me ? 'Lâu đài của bạn chiến thắng!' : `${top.name} chiến thắng!`;
      $('resultSub').textContent = `Còn lại ${top.bricksLeft} viên gạch (đã phá ${top.broken} gạch đối thủ).`;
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
// REALTIME: ld_signal & BROADCAST
// =========================================================
function subscribeSignal() {
  if (signalChannel) {
    void supabase.removeChannel(signalChannel);
    signalChannel = null;
  }
  signalLive = false;
  if (!room) {
    signalChannel = supabase
      .channel('ld-invitations')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ld_signal' }, refresh)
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
    .channel(`ld-sig-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ld_signal', filter: `id=eq.${id}` }, ({ new: sig }) => {
      if (room?.id === id && sig.revision > room.revision) refresh();
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'ld_signal' }, ({ old }) => {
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

function autoFillUnplacedForSeat(seat) {
  const tray = trayBySeat.get(seat) ?? 0;
  if (tray <= 0 || !arena) return;
  const mine = castleBricks.filter((b) => b.seat === seat);
  const { bricks: filled, nextSeq } = autoPlaceBricks(arena, mine, tray, seat, brickSeq, obstacles);
  brickSeq = nextSeq;
  castleBricks = [...castleBricks.filter((b) => b.seat !== seat), ...filled];
  trayBySeat.set(seat, 0);
}

function enterBuildStage(nowMs) {
  if (stage === 'build') return;
  // Auto-deliver any bricks still carried on trucks when 1m gather ends
  for (const t of trucks.values()) {
    if (t.carrying) {
      t.carrying = null;
      gatheredBySeat.set(t.seat, (gatheredBySeat.get(t.seat) ?? 0) + 1);
      trayBySeat.set(t.seat, (trayBySeat.get(t.seat) ?? 0) + 1);
    }
  }
  stage = 'build';
  stageDeadlineMs = nowMs + BUILD_MS;
  keys.clear();
  resetJoystick();
  syncStageUi();
  renderScoreboard(true);
  showMessage('Hết 1 phút lấy gạch! Bạn có 1 phút để xếp sau vật cản.');
}

function enterBattleStage() {
  if (stage === 'battle') return;
  // Auto-place any remaining unplaced bricks for every seat so nothing is wasted
  for (const p of room.players) {
    autoFillUnplacedForSeat(p.seat);
  }
  stage = 'battle';
  dragBrickId = null;
  dragPointerId = null;
  syncStageUi();
  renderScoreboard(true);
  showMessage('Trận chiến bắt đầu! Kéo ná phá gạch đối thủ!');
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
    .channel(`ld-room-${targetId}`, { config: { broadcast: { self: false, ack: false } } })
    .on('broadcast', { event: 'stage' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      const nowMs = performance.now();
      if (payload?.g && typeof payload.g === 'object') {
        for (const [k, v] of Object.entries(payload.g)) gatheredBySeat.set(Number(k), Number(v) || 0);
      }
      if (payload?.stage === 'build' && stage === 'gather') {
        // Keep local tray synced with gathered total
        for (const p of room.players) {
          const placedCount = castleBricks.filter((b) => b.seat === p.seat).length;
          trayBySeat.set(p.seat, Math.max(0, (gatheredBySeat.get(p.seat) ?? 0) - placedCount));
        }
        enterBuildStage(nowMs);
      } else if (payload?.stage === 'battle' && stage !== 'battle') {
        if (Array.isArray(payload.bricks)) castleBricks = payload.bricks;
        enterBattleStage();
      }
      if (Number.isFinite(payload?.remMs) && payload.stage !== 'battle') {
        stageDeadlineMs = nowMs + Math.max(0, payload.remMs);
      }
      renderScoreboard();
      syncStageUi();
    })
    .on('broadcast', { event: 'truck' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'gather') return;
      const seat = Number(payload?.seat);
      if (!Number.isInteger(seat) || seat === room.me) return;
      const t = trucks.get(seat);
      if (!t) return;
      if (Number.isFinite(payload.x) && Number.isFinite(payload.y)) {
        t.tx = payload.x;
        t.ty = payload.y;
      }
      if (Number.isFinite(payload.a)) t.ta = payload.a;
      t.carrying = payload.c ?? null;
    })
    .on('broadcast', { event: 'grab' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'gather') return;
      const b = pileBricks.find((x) => x.id === payload?.brickId);
      if (b) b.taken = true;
      const t = trucks.get(Number(payload?.seat));
      if (t) t.carrying = payload?.brickId ?? null;
    })
    .on('broadcast', { event: 'drop' }, ({ payload }) => {
      if (!room || room.id !== targetId) return;
      const seat = Number(payload?.seat);
      const t = trucks.get(seat);
      if (t) t.carrying = null;
      const nextCount = Number(payload?.count);
      if (Number.isFinite(nextCount)) {
        gatheredBySeat.set(seat, Math.max(gatheredBySeat.get(seat) ?? 0, nextCount));
        const placedNow = castleBricks.filter((b) => b.seat === seat).length;
        trayBySeat.set(seat, Math.max(0, (gatheredBySeat.get(seat) ?? nextCount) - placedNow));
        renderScoreboard();
      }
    })
    .on('broadcast', { event: 'bricks' }, ({ payload }) => {
      if (!room || room.id !== targetId) return;
      const seat = Number(payload?.seat);
      if (seat === room.me || !Array.isArray(payload?.bricks)) return;
      castleBricks = [...castleBricks.filter((b) => b.seat !== seat), ...payload.bricks];
      trayBySeat.set(seat, Math.max(0, (gatheredBySeat.get(seat) ?? 0) - payload.bricks.length));
      renderScoreboard();
    })
    .on('broadcast', { event: 'build_done' }, ({ payload }) => {
      if (!room || room.id !== targetId) return;
      const seat = Number(payload?.seat);
      if (Array.isArray(payload?.bricks)) {
        castleBricks = [...castleBricks.filter((b) => b.seat !== seat), ...payload.bricks];
      }
      buildReadySeats.add(seat);
      renderScoreboard();
      if (room.isHost && stage === 'build' && buildReadySeats.size >= room.players.length) {
        enterBattleStage();
        broadcastStage('battle');
      }
    })
    .on('broadcast', { event: 'shoot' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || !room.isHost) return;
      const seat = Number(payload?.seat);
      if (!Number.isInteger(seat)) return;
      const myAlive = countAliveBricksBySeat(castleBricks, room.capacity).get(seat) ?? 0;
      if (myAlive <= 0) return;
      const pellet = launchPellet(arena, seat, Number(payload.px), Number(payload.py), ++pelletSeq, performance.now());
      if (pellet) {
        pellets.push(pellet);
        audio.playShoot();
        sendBroadcast('pellet_add', { id: pellet.id, seat: pellet.seat, x: pellet.x, y: pellet.y, vx: pellet.vx, vy: pellet.vy });
      }
    })
    .on('broadcast', { event: 'pellet_add' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      pellets.push({
        id: payload.id,
        seat: payload.seat,
        x: payload.x,
        y: payload.y,
        vx: payload.vx,
        vy: payload.vy,
        expiresAtMs: performance.now() + 2800,
      });
      audio.playShoot();
    })
    .on('broadcast', { event: 'brick_hit' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      const b = castleBricks.find((x) => x.id === payload?.brickId);
      if (b) b.hp = Math.max(0, Number(payload.hpLeft) || 0);
      if (payload.type === 'brick_break') {
        brokenBySeat.set(payload.shooterSeat, (brokenBySeat.get(payload.shooterSeat) ?? 0) + 1);
        renderer.addShardBurst(payload.x, payload.y, PLAYER_THEMES[payload.victimSeat]?.main ?? '#ea580c', 'VỠ!', 16);
        audio.playBreak();
      } else {
        renderer.addShardBurst(payload.x, payload.y, '#94a3b8', '-1', 7);
        audio.playCrack();
      }
      renderScoreboard();
      syncStageUi();
    })
    .on('broadcast', { event: 'obstacle_hit' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      const o = obstacles.find((x) => x.id === payload?.obstacleId);
      if (o) o.hp = Math.max(0, Number(payload.hpLeft) || 0);
      const color = obstacleBurstColor(payload?.obstacleType);
      if (payload.type === 'obstacle_break') {
        renderer.addShardBurst(payload.x, payload.y, color, 'VỠ!', 15);
        audio.playBreak();
      } else {
        renderer.addShardBurst(payload.x, payload.y, color, '-1', 7);
        audio.playCrack();
      }
    })
    .on('broadcast', { event: 'pellets_sync' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      if (Array.isArray(payload?.p)) {
        const now = performance.now();
        pellets = payload.p.map(([id, seat, x, y, vx, vy, rem]) => ({
          id, seat, x, y, vx, vy, expiresAtMs: now + Math.max(0, rem),
        }));
      }
      if (Array.isArray(payload?.b)) {
        const hpMap = new Map(payload.b);
        for (const br of castleBricks) {
          if (hpMap.has(br.id)) br.hp = hpMap.get(br.id);
        }
        renderScoreboard();
        syncStageUi();
      }
      if (Array.isArray(payload?.o)) {
        const ohpMap = new Map(payload.o);
        for (const ob of obstacles) {
          if (ohpMap.has(ob.id)) ob.hp = ohpMap.get(ob.id);
        }
      }
    })
    .subscribe((status) => {
      if (gameChannelRoomId !== targetId) return;
      gameLive = status === 'SUBSCRIBED';
      syncConnIndicator();
    });
}

function obstacleBurstColor(type) {
  if (type === 'tree') return '#16a34a';
  if (type === 'hay') return '#eab308';
  if (type === 'jar') return '#38bdf8';
  if (type === 'cow') return '#92400e';
  if (type === 'buffalo') return '#64748b';
  if (type === 'bike') return '#0d9488';
  return '#a8a29e';
}

function broadcastStage(nextStage) {
  const gObj = {};
  for (const [k, v] of gatheredBySeat.entries()) gObj[k] = v;
  sendBroadcast('stage', {
    stage: nextStage,
    remMs: Math.max(0, Math.round(stageDeadlineMs - performance.now())),
    g: gObj,
    bricks: nextStage === 'battle' ? castleBricks : undefined,
  });
}

function broadcastMyBricks() {
  if (room?.me === null || room?.me === undefined) return;
  const mine = castleBricks.filter((b) => b.seat === room.me);
  sendBroadcast('bricks', { seat: room.me, bricks: mine });
}

// =========================================================
// HÀNH ĐỘNG LẤY GẠCH / XẾP NHANH / XONG
// =========================================================
function tryGrabBrick() {
  if (!room || room.phase !== 'playing' || stage !== 'gather' || room.me === null || room.me === undefined) return;
  const myTruck = trucks.get(room.me);
  if (!myTruck || myTruck.carrying) return;
  const target = findGrabbableBrick(myTruck, pileBricks);
  if (!target) return;
  target.taken = true;
  myTruck.carrying = target.id;
  audio.unlock();
  audio.playGrab();
  try { navigator.vibrate?.(16); } catch { /* Optional */ }
  renderer.addRing(target.x, target.y, '#f59e0b', 42);
  sendBroadcast('grab', { seat: room.me, brickId: target.id });
}

function autoPlaceMine() {
  if (!room || stage !== 'build' || room.me === null || room.me === undefined) return;
  if (buildReadySeats.has(room.me)) return;
  audio.unlock();
  autoFillUnplacedForSeat(room.me);
  audio.playPlace();
  broadcastMyBricks();
  syncStageUi();
}

function markBuildDone() {
  if (!room || stage !== 'build' || room.me === null || room.me === undefined) return;
  audio.unlock();
  autoFillUnplacedForSeat(room.me);
  buildReadySeats.add(room.me);
  const mine = castleBricks.filter((b) => b.seat === room.me);
  sendBroadcast('build_done', { seat: room.me, bricks: mine });
  syncStageUi();
  renderScoreboard(true);
  if (room.isHost && buildReadySeats.size >= room.players.length) {
    enterBattleStage();
    broadcastStage('battle');
  }
}

// =========================================================
// VÒNG LẶP 60 FPS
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
  const counts = countAliveBricksBySeat(castleBricks, room.capacity);
  return room.players.map((p) => ({
    seat: p.seat,
    gathered: Math.max(0, Math.min(50, Math.round(gatheredBySeat.get(p.seat) ?? 0))),
    left: Math.max(0, Math.min(50, Math.round(counts.get(p.seat) ?? 0))),
    broken: Math.max(0, Math.min(100, Math.round(brokenBySeat.get(p.seat) ?? 0))),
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
  }, 550);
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
  const mySeat = room.me;

  // Stage countdown & host transitions
  if (stage !== 'battle') {
    const remMs = Math.max(0, stageDeadlineMs - nowMs);
    const clk = formatClock(remMs);
    if (clk !== lastTimerStr) {
      lastTimerStr = clk;
      $('timerText').textContent = clk;
      $('stageTimer').classList.toggle('is-urgent', remMs <= 8_000);
    }
    if (room.isHost && nowMs >= stageDeadlineMs) {
      if (stage === 'gather') {
        enterBuildStage(nowMs);
        broadcastStage('build');
      } else if (stage === 'build') {
        enterBattleStage();
        broadcastStage('battle');
      }
    }
    if (room.isHost && nowMs - lastStageSyncMs >= 1600) {
      lastStageSyncMs = nowMs;
      broadcastStage(stage);
    }
  }

  // Phase 1: Truck driving (camera-aligned, solid brick/obstacle collision, drop right at truck!)
  if (stage === 'gather') {
    const pileLeft = pileBricks.filter((b) => !b.taken).length;
    const chip = $('pileChip');
    if (chip) {
      const txt = `Giữa sân: ${pileLeft}/${BRICK_COUNT}`;
      if (chip.textContent !== txt) chip.textContent = txt;
    }
    if (mySeat !== null && mySeat !== undefined) {
      const myTruck = trucks.get(mySeat);
      if (myTruck) {
        const vec = getInputVector();
        const camAngle = getZoneEdge(arena, mySeat).cameraAngle;
        const wVec = screenInputToWorld(vec.x, vec.y, camAngle);
        const solidCircles = [];
        for (const b of pileBricks) if (!b.taken) solidCircles.push({ x: b.x, y: b.y, r: 14 });
        for (const o of obstacles) {
          if (o.hp <= 0) continue;
          const ow = zoneLocalToWorld(arena, o.seat, o.u, o.d);
          solidCircles.push({ x: ow.x, y: ow.y, r: OBSTACLE_HIT_RADIUS });
        }
        for (const cb of castleBricks) {
          if (cb.hp <= 0) continue;
          const bw = zoneLocalToWorld(arena, cb.seat, cb.u, cb.d);
          solidCircles.push({ x: bw.x, y: bw.y, r: BRICK_HIT_RADIUS });
        }
        stepTruck(arena, myTruck, wVec.x, wVec.y, dtSec, solidCircles);

        // Auto-unload ONLY when the ENTIRE truck body is cleanly inside own zone!
        if (myTruck.carrying && isTruckFullyInOwnZone(arena, mySeat, myTruck.x, myTruck.y)) {
          myTruck.carrying = null;
          const next = (gatheredBySeat.get(mySeat) ?? 0) + 1;
          gatheredBySeat.set(mySeat, next);
          // Immediately place the REAL colored brick right at the drop location inside own yard!
          const local = worldToZoneLocal(arena, mySeat, myTruck.x, myTruck.y);
          const clean = clampAndSeparateBrick(arena, mySeat, local.u, local.d, castleBricks, null, obstacles);
          const dropped = {
            id: `b-${mySeat}-${brickSeq++}`,
            seat: mySeat,
            u: clean.u,
            d: clean.d,
            hp: BRICK_MAX_HP,
          };
          castleBricks.push(dropped);
          // Push truck gently away from the newly dropped brick so it doesn't stand on top of it
          const bw = zoneLocalToWorld(arena, mySeat, dropped.u, dropped.d);
          const edge = getZoneEdge(arena, mySeat);
          myTruck.x = bw.x + edge.inward.x * 40;
          myTruck.y = bw.y + edge.inward.y * 40;
          renderer.addShardBurst(bw.x, bw.y, PLAYER_THEMES[mySeat].main, '+1 GẠCH!', 9);
          audio.playDrop();
          try { navigator.vibrate?.([14, 24, 14]); } catch { /* Optional */ }
          sendBroadcast('drop', { seat: mySeat, count: next });
          broadcastMyBricks();
          renderScoreboard();
        }

        // Update Grab button & target ring highlight
        const target = findGrabbableBrick(myTruck, pileBricks);
        grabTargetId = target?.id ?? null;
        const grabBtn = $('grabBtn');
        if (myTruck.carrying) {
          grabBtn.disabled = true;
          grabBtn.classList.add('is-carrying');
          const nearHome = isPointInOwnZone(arena, mySeat, myTruck.x, myTruck.y);
          $('grabLabel').textContent = nearHome ? 'Vào sâu thêm!' : 'Về sân thả!';
        } else {
          grabBtn.classList.remove('is-carrying');
          grabBtn.disabled = !target;
          $('grabLabel').textContent = target ? 'Lấy gạch!' : 'Lấy gạch';
        }

        if (nowMs - lastTruckSendMs >= 42) {
          lastTruckSendMs = nowMs;
          sendBroadcast('truck', {
            seat: mySeat,
            x: Math.round(myTruck.x * 10) / 10,
            y: Math.round(myTruck.y * 10) / 10,
            a: Math.round(myTruck.angle * 100) / 100,
            c: myTruck.carrying,
          });
        }
      }
    }

    // Interpolate remote trucks
    for (const t of trucks.values()) {
      if (t.seat === mySeat) continue;
      const alpha = Math.min(1, dtSec * 14);
      t.x += (t.tx - t.x) * alpha;
      t.y += (t.ty - t.y) * alpha;
      t.angle = lerpAngle(t.angle, t.ta, alpha);
    }
  } else {
    grabTargetId = null;
  }

  // Phase 3: Pellets & brick/obstacle damage (host authoritative)
  if (stage === 'battle' && !battleOverLocal) {
    if (room.isHost) {
      const events = stepPellets(arena, pellets, castleBricks, dtSec, nowMs, obstacles);
      for (const ev of events) {
        if (ev.type === 'wall') {
          renderer.addRing(ev.x, ev.y, '#64748b', 28);
          audio.playWall();
        } else if (ev.type === 'obstacle_crack') {
          renderer.addShardBurst(ev.x, ev.y, obstacleBurstColor(ev.obstacleType), '-1', 7);
          audio.playCrack();
          sendBroadcast('obstacle_hit', ev);
        } else if (ev.type === 'obstacle_break') {
          renderer.addShardBurst(ev.x, ev.y, obstacleBurstColor(ev.obstacleType), 'VỠ!', 15);
          audio.playBreak();
          sendBroadcast('obstacle_hit', ev);
        } else if (ev.type === 'brick_crack') {
          renderer.addShardBurst(ev.x, ev.y, '#94a3b8', '-1', 7);
          audio.playCrack();
          sendBroadcast('brick_hit', ev);
        } else if (ev.type === 'brick_break') {
          brokenBySeat.set(ev.shooterSeat, (brokenBySeat.get(ev.shooterSeat) ?? 0) + 1);
          renderer.addShardBurst(ev.x, ev.y, PLAYER_THEMES[ev.victimSeat]?.main ?? '#ea580c', 'VỠ!', 16);
          audio.playBreak();
          sendBroadcast('brick_hit', ev);
          renderScoreboard();
          syncStageUi();
        }
      }

      if (nowMs - lastPelletSyncMs >= 55 && (pellets.length > 0 || events.length > 0)) {
        lastPelletSyncMs = nowMs;
        sendBroadcast('pellets_sync', {
          p: pellets.map((p) => [p.id, p.seat, Math.round(p.x), Math.round(p.y), Math.round(p.vx), Math.round(p.vy), Math.round(p.expiresAtMs - nowMs)]),
          b: castleBricks.map((b) => [b.id, b.hp]),
          o: obstacles.map((o) => [o.id, o.hp]),
        });
      }

      const outcome = checkBattleWinner(castleBricks, room.capacity);
      if (outcome.over) {
        battleOverLocal = true;
        scheduleFinishSubmission();
      }
    } else {
      // Visual smooth pellet movement on guests
      stepPellets(arena, pellets, [], dtSec, nowMs, []);
    }
  }

  const cooldownFrac = Math.min(1, Math.max(0, (nowMs - lastShotAtMs) / SHOT_COOLDOWN_MS));
  renderer.render({
    arena,
    phase: stage,
    mySeat,
    pileBricks,
    trucks,
    castleBricks,
    obstacles,
    pellets,
    grabTargetId,
    dragBrickId,
    aim,
    cooldownFrac,
    showPullHint: stage === 'battle' && !hasFiredOnce && mySeat !== null && mySeat !== undefined,
    viewMode: battleViewMode,
    dtSec,
    nowSec: nowMs / 1000,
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
    const res = await bounded(supabase.rpc('ld_table', args));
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
    const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || /ld_table/.test(error?.message ?? '');
    if (missingRpc) {
      showMessage('Chưa chạy migration trên Supabase (thiếu hàm ld_table). Hãy chạy file supabase/migrations/20270101113500_lau_dai_game.sql trong SQL Editor.', true);
    } else if (MESSAGES[error?.message]) {
      showMessage(MESSAGES[error.message]);
    } else if (error?.message === 'match_not_over') {
      battleOverLocal = false;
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
// ĐIỀU KHIỂN: JOYSTICK (PHASE 1) / DRAG-DROP (PHASE 2) / NÁ (PHASE 3)
// =========================================================
const controlsBox = $('controlsBox');
const joystick = $('joystick');
const joyKnob = $('joyKnob');
const JOY_DEADZONE = 0.12;

function resetJoystick() {
  joyActive = false;
  joyPointerId = null;
  joyOrigin = null;
  joyVec = { x: 0, y: 0 };
  controlsBox?.classList.remove('is-active');
  if (joyKnob) joyKnob.style.transform = 'translate3d(0, 0, 0)';
}

function updateJoy(e) {
  const rect = joystick.getBoundingClientRect();
  const maxTravel = Math.max(28, rect.width * 0.34);
  const cx = joyOrigin ? joyOrigin.x : rect.left + rect.width / 2;
  const cy = joyOrigin ? joyOrigin.y : rect.top + rect.height / 2;
  const dx = e.clientX - cx;
  const dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(maxTravel, dist);
  const ang = Math.atan2(dy, dx);
  joyKnob.style.transform = `translate3d(${(Math.cos(ang) * clamped).toFixed(1)}px, ${(Math.sin(ang) * clamped).toFixed(1)}px, 0)`;
  const raw = clamped / maxTravel;
  joyVec = raw < JOY_DEADZONE ? { x: 0, y: 0 } : {
    x: Math.cos(ang) * ((raw - JOY_DEADZONE) / (1 - JOY_DEADZONE)),
    y: Math.sin(ang) * ((raw - JOY_DEADZONE) / (1 - JOY_DEADZONE)),
  };
}

controlsBox.addEventListener('pointerdown', (e) => {
  if (stage !== 'gather' || room?.phase !== 'playing') return;
  audio.unlock();
  joyActive = true;
  joyPointerId = e.pointerId;
  const rect = joystick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  joyOrigin = Math.hypot(e.clientX - cx, e.clientY - cy) <= rect.width * 0.7 ? { x: cx, y: cy } : { x: e.clientX, y: e.clientY };
  controlsBox.classList.add('is-active');
  controlsBox.setPointerCapture?.(e.pointerId);
  updateJoy(e);
});
controlsBox.addEventListener('pointermove', (e) => { if (joyActive && e.pointerId === joyPointerId) updateJoy(e); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evt) => {
  controlsBox.addEventListener(evt, (e) => {
    if (e.pointerId === joyPointerId || evt === 'lostpointercapture') resetJoystick();
  });
});

// Canvas pointer handling for Phase 2 (Build drag/tap) & Phase 3 (Slingshot pullback)
const canvasEl = $('arenaCanvas');
canvasEl.addEventListener('pointerdown', (e) => {
  if (!room || room.phase !== 'playing' || !arena || room.me === null || room.me === undefined) return;
  audio.unlock();
  const mySeat = room.me;

  if ((stage === 'build' && !buildReadySeats.has(mySeat)) || stage === 'gather') {
    const w = renderer.screenToWorld(e.clientX, e.clientY);
    // Check if touching an existing brick of mine to drag (works right after drop in gather too!)
    let hit = null;
    for (const b of castleBricks) {
      if (b.seat !== mySeat || b.hp <= 0) continue;
      const bw = zoneLocalToWorld(arena, mySeat, b.u, b.d);
      if (Math.hypot(bw.x - w.x, bw.y - w.y) <= BRICK_HIT_RADIUS + 16) {
        hit = b;
        break;
      }
    }
    dragPointerId = e.pointerId;
    dragStartW = w;
    dragMoved = false;
    if (hit) {
      dragBrickId = hit.id;
      canvasEl.setPointerCapture?.(e.pointerId);
    } else if (stage === 'build' && (trayBySeat.get(mySeat) ?? 0) > 0 && isPointInOwnZone(arena, mySeat, w.x, w.y)) {
      const local = worldToZoneLocal(arena, mySeat, w.x, w.y);
      const clean = clampAndSeparateBrick(arena, mySeat, local.u, local.d, castleBricks, null, obstacles);
      const created = {
        id: `b-${mySeat}-${brickSeq++}`,
        seat: mySeat,
        u: clean.u,
        d: clean.d,
        hp: BRICK_MAX_HP,
      };
      castleBricks.push(created);
      trayBySeat.set(mySeat, Math.max(0, (trayBySeat.get(mySeat) ?? 1) - 1));
      dragBrickId = created.id;
      audio.playPlace();
      broadcastMyBricks();
      syncStageUi();
      canvasEl.setPointerCapture?.(e.pointerId);
    }
  } else if (stage === 'battle') {
    const alive = countAliveBricksBySeat(castleBricks, room.capacity).get(mySeat) ?? 0;
    if (alive <= 0) return;
    if (performance.now() - lastShotAtMs < SHOT_COOLDOWN_MS) return;
    aim = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      pullX: 0,
      pullY: 0,
    };
    canvasEl.setPointerCapture?.(e.pointerId);
  }
});

canvasEl.addEventListener('pointermove', (e) => {
  if (!room || room.phase !== 'playing' || !arena) return;
  const mySeat = room.me;

  if ((stage === 'build' || stage === 'gather') && dragPointerId === e.pointerId && dragBrickId) {
    const w = renderer.screenToWorld(e.clientX, e.clientY);
    if (dragStartW && Math.hypot(w.x - dragStartW.x, w.y - dragStartW.y) > 4) dragMoved = true;
    const brick = castleBricks.find((b) => b.id === dragBrickId && b.seat === mySeat);
    if (!brick) return;
    const local = worldToZoneLocal(arena, mySeat, w.x, w.y);
    const clean = clampAndSeparateBrick(arena, mySeat, local.u, local.d, castleBricks, brick.id, obstacles);
    brick.u = clean.u;
    brick.d = clean.d;
  } else if (stage === 'battle' && aim.active && aim.pointerId === e.pointerId) {
    // Effortless screen-pixel pullback (identical feel in Top-Down AND First-Person views!)
    const rect = canvasEl.getBoundingClientRect();
    const maxPullPx = Math.max(85, Math.min(136, rect.width * 0.36));
    const sdx = e.clientX - aim.startX;
    const sdy = Math.max(8, e.clientY - aim.startY); // downward screen pull = shot power forward!
    const clampedPx = Math.min(maxPullPx, Math.hypot(sdx, sdy));
    const ang = Math.atan2(sdy, sdx);
    const normX = (Math.cos(ang) * clampedPx) / maxPullPx;
    const normY = (Math.sin(ang) * clampedPx) / maxPullPx;
    const camAngle = getZoneEdge(arena, mySeat).cameraAngle;
    const wPull = screenInputToWorld(normX * MAX_PULL, normY * MAX_PULL, camAngle);
    aim.pullX = wPull.x;
    aim.pullY = wPull.y;
  }
});

['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evt) => {
  canvasEl.addEventListener(evt, (e) => {
    if ((stage === 'build' || stage === 'gather') && dragPointerId === e.pointerId) {
      if (dragBrickId && dragMoved) {
        audio.playPlace();
        broadcastMyBricks();
      }
      dragBrickId = null;
      dragPointerId = null;
      dragStartW = null;
    }
    if (stage === 'battle' && aim.active && (aim.pointerId === e.pointerId || evt === 'lostpointercapture')) {
      const { pullX, pullY } = aim;
      aim.active = false;
      aim.pointerId = null;
      if (evt === 'pointerup' && room?.me !== null && room?.me !== undefined) {
        const mySeat = room.me;
        const pellet = launchPellet(arena, mySeat, pullX, pullY, pelletSeq + 1, performance.now());
        if (pellet) {
          hasFiredOnce = true;
          lastShotAtMs = performance.now();
          if (room.isHost) {
            pelletSeq += 1;
            pellets.push(pellet);
            audio.playShoot();
            sendBroadcast('pellet_add', { id: pellet.id, seat: pellet.seat, x: pellet.x, y: pellet.y, vx: pellet.vx, vy: pellet.vy });
          } else {
            sendBroadcast('shoot', { seat: mySeat, px: Math.round(pullX * 10) / 10, py: Math.round(pullY * 10) / 10 });
          }
        }
      }
    }
  });
});

// Keyboard support
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog')) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
    if (stage === 'gather' && room?.phase === 'playing') e.preventDefault();
    keys.add(e.code);
    audio.unlock();
  } else if ((e.code === 'Space' || e.code === 'KeyE') && stage === 'gather' && room?.phase === 'playing') {
    e.preventDefault();
    tryGrabBrick();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  resetJoystick();
  aim.active = false;
  dragBrickId = null;
});

// Buttons
$('grabBtn').addEventListener('click', tryGrabBrick);
$('autoPlaceBtn').addEventListener('click', autoPlaceMine);
$('doneBuildBtn').addEventListener('click', markBuildDone);
$('viewModeBtn').addEventListener('click', () => {
  const order = ['auto', 'fp', 'top'];
  battleViewMode = order[(order.indexOf(battleViewMode) + 1) % order.length];
  syncStageUi();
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
    window.addEventListener('resize', () => renderer.resize(), { passive: true });
    window.addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        keys.clear();
        resetJoystick();
        aim.active = false;
        dragBrickId = null;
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
