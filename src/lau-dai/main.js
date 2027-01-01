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
  clampAndSeparateObstacle,
  countAliveBricksBySeat,
  COUNTDOWN_MS,
  createCastleArena,
  createTruckState,
  findGrabbableBrick,
  FIXED_DT,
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
  PELLET_TTL_MS,
  PLAYER_THEMES,
  screenInputToWorld,
  SHOT_COOLDOWN_MS,
  SLING_HEIGHT,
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
let physAccum = 0;
let lastTruckSendMs = 0;
let lastTruckSent = { x: NaN, y: NaN, a: NaN, c: null };
let lastStageSyncMs = 0;
let lastPelletSyncMs = 0;
let pelletSyncSeq = 0;
let lastRecvSyncSeq = 0;
let lastTimerStr = '';
let lastScoreSig = '';
let lastGrabSig = '';
let activeRoundKey = '';
let cachedCanvasRect = null;
let cachedJoyRect = null;

// Match simulation state
let stage = 'gather'; // 'gather' | 'build' | 'countdown' | 'battle'
let stageDeadlineMs = 0;
let lastCountdownShown = '';
let pileBricks = [];
const trucks = new Map(); // seat -> truck
let castleBricks = []; // { id, seat, u, d, hp }
let obstacles = []; // destructible countryside cover props per yard
let pellets = [];
const seenPelletIds = new Set(); // deduplicates predicted/broadcast shots
const lastShotBySeat = new Map(); // host per-seat cooldown guard against burst double-shots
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
let battleViewMode = 'top'; // 'top' (rock-steady overview) | 'fp' (first-person) | 'auto' (FP while pulling)

// Inputs
const keys = new Set();
let joyActive = false;
let joyPointerId = null;
let joyOrigin = null;
let joyVec = { x: 0, y: 0 };

// Build drag state (supports dragging BOTH own bricks AND own obstacles!)
let dragPointerId = null;
let dragBrickId = null;
let dragObstacleId = null;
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
  lastCountdownShown = '';
  physAccum = 0;
  lastTruckSent = { x: NaN, y: NaN, a: NaN, c: null };
  pelletSyncSeq = 0;
  lastRecvSyncSeq = 0;
  lastGrabSig = '';
  pileBricks = [];
  trucks.clear();
  castleBricks = [];
  obstacles = [];
  pellets = [];
  seenPelletIds.clear();
  lastShotBySeat.clear();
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
  dragObstacleId = null;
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
    stage === 'gather'
      ? 'Lấy gạch'
      : stage === 'build'
        ? 'Xếp gạch'
        : stage === 'countdown'
          ? 'Chuẩn bị!'
          : 'Bắn ná';
  $('gatherDeck').hidden = !(stage === 'gather' && isPlayer);
  $('buildDeck').hidden = !(stage === 'build' && isPlayer);
  $('battleDeck').hidden = stage !== 'battle' && stage !== 'countdown';
  $('stageTimer').hidden = stage === 'battle' || stage === 'countdown';
  $('countdownOverlay').hidden = stage !== 'countdown';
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
  showMessage('Hết 1p30s lấy gạch! Bạn có 30s để xếp gạch & vật cản.');
}

function enterCountdownStage(nowMs) {
  if (stage === 'countdown' || stage === 'battle') return;
  for (const p of room.players) {
    autoFillUnplacedForSeat(p.seat);
  }
  stage = 'countdown';
  stageDeadlineMs = nowMs + COUNTDOWN_MS;
  lastCountdownShown = '';
  dragBrickId = null;
  dragObstacleId = null;
  dragPointerId = null;
  syncStageUi();
  renderScoreboard(true);
}

function enterBattleStage() {
  if (stage === 'battle') return;
  for (const p of room.players) {
    autoFillUnplacedForSeat(p.seat);
  }
  stage = 'battle';
  dragBrickId = null;
  dragObstacleId = null;
  dragPointerId = null;
  syncStageUi();
  renderScoreboard(true);
  showMessage('Bắn ná phá gạch đối thủ!');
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
      } else if (payload?.stage === 'countdown' && stage !== 'countdown' && stage !== 'battle') {
        if (Array.isArray(payload.bricks)) castleBricks = payload.bricks;
        if (Array.isArray(payload.obs)) obstacles = payload.obs;
        enterCountdownStage(nowMs);
      } else if (payload?.stage === 'battle' && stage !== 'battle') {
        if (Array.isArray(payload.bricks)) castleBricks = payload.bricks;
        if (Array.isArray(payload.obs)) obstacles = payload.obs;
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
    .on('broadcast', { event: 'obstacles' }, ({ payload }) => {
      if (!room || room.id !== targetId) return;
      const seat = Number(payload?.seat);
      if (seat === room.me || !Array.isArray(payload?.items)) return;
      obstacles = [...obstacles.filter((o) => o.seat !== seat), ...payload.items];
    })
    .on('broadcast', { event: 'build_done' }, ({ payload }) => {
      if (!room || room.id !== targetId) return;
      const seat = Number(payload?.seat);
      if (Array.isArray(payload?.bricks)) {
        castleBricks = [...castleBricks.filter((b) => b.seat !== seat), ...payload.bricks];
      }
      if (Array.isArray(payload?.obs)) {
        obstacles = [...obstacles.filter((o) => o.seat !== seat), ...payload.obs];
      }
      buildReadySeats.add(seat);
      renderScoreboard();
      if (room.isHost && stage === 'build' && buildReadySeats.size >= room.players.length) {
        enterCountdownStage(performance.now());
        broadcastStage('countdown');
      }
    })
    .on('broadcast', { event: 'shoot' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || !room.isHost) return;
      const seat = Number(payload?.seat);
      if (!Number.isInteger(seat)) return;
      const myAlive = countAliveBricksBySeat(castleBricks, room.capacity).get(seat) ?? 0;
      if (myAlive <= 0) return;

      const now = performance.now();
      const pid = typeof payload?.id === 'string' && payload.id.length <= 24
        ? payload.id
        : `s-${seat}-${++pelletSeq}`;

      // Strict per-seat cooldown & ID dedup: completely prevents lag-burst double shots!
      if (seenPelletIds.has(pid)) return;
      const prevShotMs = lastShotBySeat.get(seat) ?? -Infinity;
      if (now - prevShotMs < SHOT_COOLDOWN_MS * 0.82) return;

      const pellet = launchPellet(arena, seat, Number(payload.px), Number(payload.py), pid, now);
      if (pellet) {
        rememberPelletId(pellet.id);
        lastShotBySeat.set(seat, now);
        pellets.push(pellet);
        const power = Math.min(1, Math.hypot(Number(payload.px), Number(payload.py)) / MAX_PULL);
        audio.playShoot(power);
        renderer.triggerSlingRecoil(seat);
        sendBroadcast('pellet_add', {
          id: pellet.id,
          seat: pellet.seat,
          x: Math.round(pellet.x * 10) / 10,
          y: Math.round(pellet.y * 10) / 10,
          z: Math.round(pellet.z * 10) / 10,
          vx: Math.round(pellet.vx * 10) / 10,
          vy: Math.round(pellet.vy * 10) / 10,
          vz: Math.round(pellet.vz * 10) / 10,
          t: Date.now(),
        });
      }
    })
    .on('broadcast', { event: 'pellet_add' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      if (!payload?.id) return;
      const now = performance.now();

      // Deduplicate: if we already predicted this exact shot locally, gently reconcile & NEVER double-spawn!
      const existing = pellets.find((p) => p.id === payload.id);
      if (existing) {
        const dx = (Number(payload.x) || existing.x) - existing.x;
        const dy = (Number(payload.y) || existing.y) - existing.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 14 && dist < 140) {
          existing.errX = (existing.errX || 0) - dx * 0.45;
          existing.errY = (existing.errY || 0) - dy * 0.45;
          existing.x += dx * 0.45;
          existing.y += dy * 0.45;
        }
        return;
      }
      if (seenPelletIds.has(payload.id)) return;
      rememberPelletId(payload.id);

      const x = Number(payload.x) || 0;
      const y = Number(payload.y) || 0;
      const z = Number.isFinite(payload.z) ? Number(payload.z) : SLING_HEIGHT;
      const vx = Number(payload.vx) || 0;
      const vy = Number(payload.vy) || 0;
      const vz = Number.isFinite(payload.vz) ? Number(payload.vz) : 220;
      pellets.push({
        id: payload.id,
        seat: payload.seat,
        x,
        y,
        z,
        vx,
        vy,
        vz,
        rot: Math.atan2(vy, vx),
        spin: (vx >= 0 ? 1 : -1) * 14,
        bounces: 0,
        spawnedAtMs: now,
        expiresAtMs: now + PELLET_TTL_MS,
        errX: 0,
        errY: 0,
        trail: [{ x, y, z }],
      });
      renderer.triggerSlingRecoil(payload.seat);
      audio.playShoot(0.75);
    })
    .on('broadcast', { event: 'brick_hit' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      if (payload?.pelletId) {
        const idx = pellets.findIndex((p) => p.id === payload.pelletId);
        if (idx >= 0) pellets.splice(idx, 1);
      }
      const b = castleBricks.find((x) => x.id === payload?.brickId);
      if (b) b.hp = Math.max(0, Number(payload.hpLeft) || 0);
      const vx = Number(payload.vx) || 0;
      const vy = Number(payload.vy) || 0;
      if (payload.type === 'brick_break') {
        brokenBySeat.set(payload.shooterSeat, (brokenBySeat.get(payload.shooterSeat) ?? 0) + 1);
        renderer.addShardBurst(payload.x, payload.y, PLAYER_THEMES[payload.victimSeat]?.main ?? '#ea580c', 'VỠ!', 16, vx, vy);
        audio.playBreak();
      } else {
        renderer.addImpactWobble(payload.brickId, vx, vy);
        renderer.addShardBurst(payload.x, payload.y, '#94a3b8', '-1', 7, vx, vy);
        audio.playCrack();
      }
      renderScoreboard();
      syncStageUi();
    })
    .on('broadcast', { event: 'obstacle_hit' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      if (payload?.pelletId) {
        const idx = pellets.findIndex((p) => p.id === payload.pelletId);
        if (idx >= 0) pellets.splice(idx, 1);
      }
      const o = obstacles.find((x) => x.id === payload?.obstacleId);
      if (o) o.hp = Math.max(0, Number(payload.hpLeft) || 0);
      const color = obstacleBurstColor(payload?.obstacleType);
      const vx = Number(payload.vx) || 0;
      const vy = Number(payload.vy) || 0;
      if (payload.type === 'obstacle_break') {
        renderer.addShardBurst(payload.x, payload.y, color, 'VỠ!', 15, vx, vy);
        audio.playBreak();
      } else {
        renderer.addImpactWobble(payload.obstacleId, vx, vy);
        renderer.addShardBurst(payload.x, payload.y, color, '-1', 7, vx, vy);
        audio.playCrack();
      }
    })
    .on('broadcast', { event: 'pellets_sync' }, ({ payload }) => {
      if (!room || room.id !== targetId || stage !== 'battle' || room.isHost) return;
      const seq = Number(payload?.seq) || 0;
      if (seq > 0 && seq <= lastRecvSyncSeq) return; // drop out-of-order / stale packets!
      if (seq > 0) lastRecvSyncSeq = seq;

      const now = performance.now();
      // Gentle reconciliation — NEVER wipe & snap flying pellets!
      if (Array.isArray(payload?.p)) {
        const hostIds = new Set();
        for (const row of payload.p) {
          const [id, seat, hx, hy, hz, hvx, hvy, hvz, rem] = row;
          hostIds.add(id);
          const existing = pellets.find((p) => p.id === id);
          if (existing) {
            const dx = hx - existing.x;
            const dy = hy - existing.y;
            const drift = Math.hypot(dx, dy);
            if (drift > 28 && drift < 240) {
              // Absorb drift into smooth visual error offset so trajectory never snaps or speeds up!
              existing.errX = (existing.errX || 0) - dx;
              existing.errY = (existing.errY || 0) - dy;
              existing.x = hx;
              existing.y = hy;
              existing.z = hz;
              existing.vx = hvx;
              existing.vy = hvy;
              existing.vz = hvz;
            }
          } else if (!seenPelletIds.has(id) && rem > 120) {
            // Recover pellet if its initial pellet_add packet was dropped
            rememberPelletId(id);
            pellets.push({
              id,
              seat,
              x: hx,
              y: hy,
              z: hz,
              vx: hvx,
              vy: hvy,
              vz: hvz,
              rot: Math.atan2(hvy, hvx),
              spin: (hvx >= 0 ? 1 : -1) * 14,
              bounces: 0,
              spawnedAtMs: now,
              expiresAtMs: now + Math.max(120, rem),
              errX: 0,
              errY: 0,
              trail: [{ x: hx, y: hy, z: hz }],
            });
          }
        }
        // Only prune stale pellets host already removed (grace window 280ms for freshly predicted local shots)
        for (let i = pellets.length - 1; i >= 0; i--) {
          const p = pellets[i];
          if (!hostIds.has(p.id) && now - (p.spawnedAtMs || 0) > 280) {
            pellets.splice(i, 1);
          }
        }
      }

      let hpChanged = false;
      if (Array.isArray(payload?.b)) {
        const hpMap = new Map(payload.b);
        for (const br of castleBricks) {
          if (hpMap.has(br.id) && br.hp !== hpMap.get(br.id)) {
            br.hp = hpMap.get(br.id);
            hpChanged = true;
          }
        }
      }
      if (Array.isArray(payload?.o)) {
        const ohpMap = new Map(payload.o);
        for (const ob of obstacles) {
          if (ohpMap.has(ob.id) && ob.hp !== ohpMap.get(ob.id)) {
            ob.hp = ohpMap.get(ob.id);
            hpChanged = true;
          }
        }
      }
      if (hpChanged) {
        renderScoreboard();
        syncStageUi();
      }
    })
    .subscribe((status) => {
      if (gameChannelRoomId !== targetId) return;
      gameLive = status === 'SUBSCRIBED';
      syncConnIndicator();
    });
}

function rememberPelletId(id) {
  seenPelletIds.add(id);
  if (seenPelletIds.size > 140) {
    const first = seenPelletIds.values().next().value;
    if (first !== undefined) seenPelletIds.delete(first);
  }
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
    bricks: nextStage === 'battle' || nextStage === 'countdown' ? castleBricks : undefined,
    obs: nextStage === 'battle' || nextStage === 'countdown' ? obstacles : undefined,
  });
}

function broadcastMyBricks() {
  if (room?.me === null || room?.me === undefined) return;
  const mine = castleBricks.filter((b) => b.seat === room.me);
  sendBroadcast('bricks', { seat: room.me, bricks: mine });
}

function broadcastMyObstacles() {
  if (room?.me === null || room?.me === undefined) return;
  const mine = obstacles.filter((o) => o.seat === room.me);
  sendBroadcast('obstacles', { seat: room.me, items: mine });
}

// =========================================================
// HÀNH ĐỘNG LẤY GẠCH / THẢ GẠCH TỰ CHỌN VỊ TRÍ / XẾP NHANH / XONG
// =========================================================
function tryGrabOrDropBrick() {
  if (!room || room.phase !== 'playing' || stage !== 'gather' || room.me === null || room.me === undefined) return;
  const mySeat = room.me;
  const myTruck = trucks.get(mySeat);
  if (!myTruck) return;

  // Manual brick drop wherever the player drives inside their own yard!
  if (myTruck.carrying) {
    if (!isTruckFullyInOwnZone(arena, mySeat, myTruck.x, myTruck.y)) {
      showMessage('Hãy lái xe vào hẳn trong sân mình để thả gạch!');
      return;
    }
    myTruck.carrying = null;
    const next = (gatheredBySeat.get(mySeat) ?? 0) + 1;
    gatheredBySeat.set(mySeat, next);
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
    const bw = zoneLocalToWorld(arena, mySeat, dropped.u, dropped.d);
    const edge = getZoneEdge(arena, mySeat);
    myTruck.x = bw.x + edge.inward.x * 40;
    myTruck.y = bw.y + edge.inward.y * 40;
    audio.unlock();
    audio.playDrop();
    try { navigator.vibrate?.([14, 24, 14]); } catch { /* Optional */ }
    renderer.addShardBurst(bw.x, bw.y, PLAYER_THEMES[mySeat].main, '+1 GẠCH!', 9);
    sendBroadcast('drop', { seat: mySeat, count: next });
    broadcastMyBricks();
    renderScoreboard();
    return;
  }

  const target = findGrabbableBrick(myTruck, pileBricks);
  if (!target) return;
  target.taken = true;
  myTruck.carrying = target.id;
  audio.unlock();
  audio.playGrab();
  try { navigator.vibrate?.(16); } catch { /* Optional */ }
  renderer.addRing(target.x, target.y, '#f59e0b', 42);
  sendBroadcast('grab', { seat: mySeat, brickId: target.id });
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
  const myObs = obstacles.filter((o) => o.seat === room.me);
  sendBroadcast('build_done', { seat: room.me, bricks: mine, obs: myObs });
  syncStageUi();
  renderScoreboard(true);
  if (room.isHost && buildReadySeats.size >= room.players.length) {
    enterCountdownStage(performance.now());
    broadcastStage('countdown');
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

  // Stage countdown & host transitions (gather 1m30s -> build 30s -> countdown 3-2-1 -> battle)
  if (stage === 'countdown') {
    const remMs = Math.max(0, stageDeadlineMs - nowMs);
    const label = remMs > 2_200 ? '3' : remMs > 1_200 ? '2' : remMs > 250 ? '1' : 'CHIẾN!';
    if (label !== lastCountdownShown) {
      lastCountdownShown = label;
      const overlay = $('countdownOverlay');
      overlay.textContent = label;
      overlay.classList.toggle('is-go', label === 'CHIẾN!');
      audio.playTick(label === 'CHIẾN!');
    }
    if (nowMs >= stageDeadlineMs) {
      enterBattleStage();
      if (room.isHost) broadcastStage('battle');
    }
  } else if (stage !== 'battle') {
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
        enterCountdownStage(nowMs);
        broadcastStage('countdown');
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

        // Dirty-checked Grab / Manual Drop button (zero DOM thrashing per frame!)
        const target = findGrabbableBrick(myTruck, pileBricks);
        grabTargetId = target?.id ?? null;
        let grabDisabled = false;
        let grabLabelText = 'Lấy gạch';
        const isCarrying = Boolean(myTruck.carrying);
        if (isCarrying) {
          const fullyInside = isTruckFullyInOwnZone(arena, mySeat, myTruck.x, myTruck.y);
          const nearHome = isPointInOwnZone(arena, mySeat, myTruck.x, myTruck.y);
          grabDisabled = !fullyInside;
          grabLabelText = fullyInside ? 'Thả gạch!' : nearHome ? 'Vào sâu thêm!' : 'Về sân thả!';
        } else {
          grabDisabled = !target;
          grabLabelText = target ? 'Lấy gạch!' : 'Lấy gạch';
        }
        const grabSig = `${isCarrying ? 1 : 0}:${grabDisabled ? 1 : 0}:${grabLabelText}`;
        if (grabSig !== lastGrabSig) {
          lastGrabSig = grabSig;
          const grabBtn = $('grabBtn');
          grabBtn.classList.toggle('is-carrying', isCarrying);
          grabBtn.disabled = grabDisabled;
          $('grabLabel').textContent = grabLabelText;
        }

        // Delta-gated truck broadcast (no idle spam, ~24Hz while moving, 1.2s heartbeat)
        const movedSinceSend =
          !Number.isFinite(lastTruckSent.x) ||
          Math.abs(myTruck.x - lastTruckSent.x) > 1.5 ||
          Math.abs(myTruck.y - lastTruckSent.y) > 1.5 ||
          Math.abs(myTruck.angle - lastTruckSent.a) > 0.03 ||
          myTruck.carrying !== lastTruckSent.c;
        const sinceSend = nowMs - lastTruckSendMs;
        if ((movedSinceSend && sinceSend >= 42) || sinceSend >= 1200) {
          lastTruckSendMs = nowMs;
          lastTruckSent = { x: myTruck.x, y: myTruck.y, a: myTruck.angle, c: myTruck.carrying };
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

    // Frame-rate independent smooth interpolation for remote trucks
    const remoteAlpha = 1 - Math.exp(-15 * dtSec);
    for (const t of trucks.values()) {
      if (t.seat === mySeat) continue;
      t.x += (t.tx - t.x) * remoteAlpha;
      t.y += (t.ty - t.y) * remoteAlpha;
      t.angle = lerpAngle(t.angle, t.ta, remoteAlpha);
    }
  } else {
    grabTargetId = null;
  }

  // Phase 3: Deterministic 120 Hz fixed-timestep ballistic physics (smooth on BOTH host & guests!)
  if (stage === 'battle' && !battleOverLocal) {
    physAccum = Math.min(0.055, physAccum + dtSec);
    let steps = 0;
    let hostHitHappened = false;

    while (physAccum >= FIXED_DT && steps < 6) {
      physAccum -= FIXED_DT;
      steps += 1;

      if (room.isHost) {
        const events = stepPellets(arena, pellets, castleBricks, FIXED_DT, nowMs, obstacles, { authoritative: true });
        for (const ev of events) {
          if (ev.type === 'wall') {
            renderer.addRing(ev.x, ev.y, '#64748b', 28);
            audio.playWall();
          } else if (ev.type === 'bounce') {
            renderer.addDustPuff(ev.x, ev.y, ev.intensity);
            audio.playBounce(ev.intensity);
          } else if (ev.type === 'settle') {
            renderer.addDustPuff(ev.x, ev.y, 0.35);
          } else if (ev.type === 'obstacle_crack') {
            hostHitHappened = true;
            renderer.addImpactWobble(ev.obstacleId, ev.vx, ev.vy);
            renderer.addShardBurst(ev.x, ev.y, obstacleBurstColor(ev.obstacleType), '-1', 7, ev.vx, ev.vy);
            audio.playCrack();
            sendBroadcast('obstacle_hit', ev);
          } else if (ev.type === 'obstacle_break') {
            hostHitHappened = true;
            renderer.addShardBurst(ev.x, ev.y, obstacleBurstColor(ev.obstacleType), 'VỠ!', 15, ev.vx, ev.vy);
            audio.playBreak();
            sendBroadcast('obstacle_hit', ev);
          } else if (ev.type === 'brick_crack') {
            hostHitHappened = true;
            renderer.addImpactWobble(ev.brickId, ev.vx, ev.vy);
            renderer.addShardBurst(ev.x, ev.y, '#94a3b8', '-1', 7, ev.vx, ev.vy);
            audio.playCrack();
            sendBroadcast('brick_hit', ev);
          } else if (ev.type === 'brick_break') {
            hostHitHappened = true;
            brokenBySeat.set(ev.shooterSeat, (brokenBySeat.get(ev.shooterSeat) ?? 0) + 1);
            renderer.addShardBurst(ev.x, ev.y, PLAYER_THEMES[ev.victimSeat]?.main ?? '#ea580c', 'VỠ!', 16, ev.vx, ev.vy);
            audio.playBreak();
            sendBroadcast('brick_hit', ev);
            renderScoreboard();
            syncStageUi();
          }
        }
      } else {
        // Guests run identical 120 Hz ballistic flight, wall ricochet & ground skips locally!
        const events = stepPellets(arena, pellets, castleBricks, FIXED_DT, nowMs, obstacles, { authoritative: false });
        for (const ev of events) {
          if (ev.type === 'wall') {
            renderer.addRing(ev.x, ev.y, '#64748b', 28);
            audio.playWall();
          } else if (ev.type === 'bounce') {
            renderer.addDustPuff(ev.x, ev.y, ev.intensity);
            audio.playBounce(ev.intensity);
          } else if (ev.type === 'settle') {
            renderer.addDustPuff(ev.x, ev.y, 0.35);
          }
        }
      }
    }

    // Exponentially decay any visual reconciliation offset on flying pellets
    const errDecay = Math.exp(-14 * dtSec);
    for (const p of pellets) {
      if (p.errX) p.errX = Math.abs(p.errX) < 0.2 ? 0 : p.errX * errDecay;
      if (p.errY) p.errY = Math.abs(p.errY) < 0.2 ? 0 : p.errY * errDecay;
    }

    if (room.isHost) {
      // Gentle low-frequency reconciliation (~320ms, or immediate after damage) — never spams 18Hz!
      if ((pellets.length > 0 && nowMs - lastPelletSyncMs >= 320) || (hostHitHappened && nowMs - lastPelletSyncMs >= 110)) {
        lastPelletSyncMs = nowMs;
        pelletSyncSeq += 1;
        sendBroadcast('pellets_sync', {
          seq: pelletSyncSeq,
          p: pellets.map((p) => [
            p.id,
            p.seat,
            Math.round(p.x * 10) / 10,
            Math.round(p.y * 10) / 10,
            Math.round(p.z * 10) / 10,
            Math.round(p.vx * 10) / 10,
            Math.round(p.vy * 10) / 10,
            Math.round(p.vz * 10) / 10,
            Math.max(0, Math.round(p.expiresAtMs - nowMs)),
          ]),
          b: hostHitHappened ? castleBricks.map((b) => [b.id, b.hp]) : undefined,
          o: hostHitHappened ? obstacles.map((o) => [o.id, o.hp]) : undefined,
        });
      }

      const outcome = checkBattleWinner(castleBricks, room.capacity);
      if (outcome.over) {
        battleOverLocal = true;
        scheduleFinishSubmission();
      }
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
    dragObstacleId,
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
  const rect = cachedJoyRect || joystick.getBoundingClientRect();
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
  cachedJoyRect = joystick.getBoundingClientRect();
  const cx = cachedJoyRect.left + cachedJoyRect.width / 2;
  const cy = cachedJoyRect.top + cachedJoyRect.height / 2;
  joyOrigin = Math.hypot(e.clientX - cx, e.clientY - cy) <= cachedJoyRect.width * 0.7 ? { x: cx, y: cy } : { x: e.clientX, y: e.clientY };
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
    // Check if touching an existing brick OR yard obstacle of mine to drag
    let hitBrick = null;
    for (const b of castleBricks) {
      if (b.seat !== mySeat || b.hp <= 0) continue;
      const bw = zoneLocalToWorld(arena, mySeat, b.u, b.d);
      if (Math.hypot(bw.x - w.x, bw.y - w.y) <= BRICK_HIT_RADIUS + 16) {
        hitBrick = b;
        break;
      }
    }
    let hitObs = null;
    if (!hitBrick) {
      for (const o of obstacles) {
        if (o.seat !== mySeat || o.hp <= 0) continue;
        const ow = zoneLocalToWorld(arena, mySeat, o.u, o.d);
        if (Math.hypot(ow.x - w.x, ow.y - w.y) <= OBSTACLE_HIT_RADIUS + 16) {
          hitObs = o;
          break;
        }
      }
    }
    dragPointerId = e.pointerId;
    dragStartW = w;
    dragMoved = false;
    if (hitBrick) {
      dragBrickId = hitBrick.id;
      dragObstacleId = null;
      canvasEl.setPointerCapture?.(e.pointerId);
    } else if (hitObs) {
      dragObstacleId = hitObs.id;
      dragBrickId = null;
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
      dragObstacleId = null;
      audio.playPlace();
      broadcastMyBricks();
      syncStageUi();
      canvasEl.setPointerCapture?.(e.pointerId);
    }
  } else if (stage === 'battle') {
    const alive = countAliveBricksBySeat(castleBricks, room.capacity).get(mySeat) ?? 0;
    if (alive <= 0) return;
    if (performance.now() - lastShotAtMs < SHOT_COOLDOWN_MS) return;
    cachedCanvasRect = canvasEl.getBoundingClientRect();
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

  if ((stage === 'build' || stage === 'gather') && dragPointerId === e.pointerId && (dragBrickId || dragObstacleId)) {
    const w = renderer.screenToWorld(e.clientX, e.clientY);
    if (dragStartW && Math.hypot(w.x - dragStartW.x, w.y - dragStartW.y) > 4) dragMoved = true;
    const local = worldToZoneLocal(arena, mySeat, w.x, w.y);
    if (dragBrickId) {
      const brick = castleBricks.find((b) => b.id === dragBrickId && b.seat === mySeat);
      if (!brick) return;
      const clean = clampAndSeparateBrick(arena, mySeat, local.u, local.d, castleBricks, brick.id, obstacles);
      brick.u = clean.u;
      brick.d = clean.d;
    } else if (dragObstacleId) {
      const obs = obstacles.find((o) => o.id === dragObstacleId && o.seat === mySeat);
      if (!obs) return;
      const clean = clampAndSeparateObstacle(arena, mySeat, local.u, local.d, obstacles, castleBricks, obs.id);
      obs.u = clean.u;
      obs.d = clean.d;
    }
  } else if (stage === 'battle' && aim.active && aim.pointerId === e.pointerId) {
    // Zero-reflow cached rect + smooth forward firing cone (±68°) so aim NEVER spins or snaps wildly!
    const rect = cachedCanvasRect || canvasEl.getBoundingClientRect();
    const maxPullPx = Math.max(85, Math.min(136, rect.width * 0.36));
    const rawDx = e.clientX - aim.startX;
    const rawDy = e.clientY - aim.startY;
    if (rawDy <= 4) {
      // Finger slid above start point: gently collapse pull instead of snapping 90° sideways
      aim.pullX = 0;
      aim.pullY = 0;
      return;
    }
    // Clamp lateral angle smoothly within ±68° of straight-back pull
    const maxLat = rawDy * 2.45;
    const sdx = Math.max(-maxLat, Math.min(maxLat, rawDx));
    const sdy = rawDy;
    const dist = Math.hypot(sdx, sdy);
    const clampedPx = Math.min(maxPullPx, dist);
    const scale = dist > 0.001 ? clampedPx / dist : 0;
    const normX = (sdx * scale) / maxPullPx;
    const normY = (sdy * scale) / maxPullPx;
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
      } else if (dragObstacleId && dragMoved) {
        audio.playPlace();
        broadcastMyObstacles();
      }
      dragBrickId = null;
      dragObstacleId = null;
      dragPointerId = null;
      dragStartW = null;
    }
    if (stage === 'battle' && aim.active && (aim.pointerId === e.pointerId || evt === 'lostpointercapture')) {
      const { pullX, pullY } = aim;
      aim.active = false;
      aim.pointerId = null;
      if (evt === 'pointerup' && room?.me !== null && room?.me !== undefined) {
        const mySeat = room.me;
        const now = performance.now();
        if (now - lastShotAtMs < SHOT_COOLDOWN_MS) return;
        const pid = `s-${mySeat}-${++pelletSeq}`;
        const pellet = launchPellet(arena, mySeat, pullX, pullY, pid, now);
        if (pellet) {
          hasFiredOnce = true;
          lastShotAtMs = now;
          rememberPelletId(pellet.id);
          // INSTANT local firing on BOTH host and non-host — zero waiting, zero freeze!
          pellets.push(pellet);
          const power = Math.min(1, Math.hypot(pullX, pullY) / MAX_PULL);
          audio.playShoot(power);
          renderer.triggerSlingRecoil(mySeat);
          try { navigator.vibrate?.(12); } catch { /* Optional */ }

          if (room.isHost) {
            lastShotBySeat.set(mySeat, now);
            sendBroadcast('pellet_add', {
              id: pellet.id,
              seat: pellet.seat,
              x: Math.round(pellet.x * 10) / 10,
              y: Math.round(pellet.y * 10) / 10,
              z: Math.round(pellet.z * 10) / 10,
              vx: Math.round(pellet.vx * 10) / 10,
              vy: Math.round(pellet.vy * 10) / 10,
              vz: Math.round(pellet.vz * 10) / 10,
              t: Date.now(),
            });
          } else {
            sendBroadcast('shoot', {
              id: pellet.id,
              seat: mySeat,
              px: Math.round(pullX * 10) / 10,
              py: Math.round(pullY * 10) / 10,
            });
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
    tryGrabOrDropBrick();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  resetJoystick();
  aim.active = false;
  dragBrickId = null;
  dragObstacleId = null;
});

// Buttons
$('grabBtn').addEventListener('click', tryGrabOrDropBrick);
$('autoPlaceBtn').addEventListener('click', autoPlaceMine);
$('doneBuildBtn').addEventListener('click', markBuildDone);
$('viewModeBtn').addEventListener('click', () => {
  const order = ['top', 'fp', 'auto'];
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
    window.addEventListener('resize', () => {
      cachedCanvasRect = null;
      cachedJoyRect = null;
      renderer.resize();
    }, { passive: true });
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
