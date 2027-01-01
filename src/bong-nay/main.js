import {
  ArrowLeft,
  CircleDot,
  CircleHelp,
  createElement,
  createIcons,
  LogOut,
  Play,
  RefreshCw,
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
import { createBounceAudio } from './audio.js';
import {
  applyGoalScore,
  createArena,
  createBallState,
  createPaddleState,
  DEFAULT_TARGET_SCORE,
  launchServe,
  MAX_TARGET_SCORE,
  MIN_TARGET_SCORE,
  PLAYER_THEMES,
  snapBallToServe,
  stepBallPhysics,
  getPaddleWorldPose,
} from './engine.js';
import { createBounceRenderer } from './renderer.js';
import { setupBounceTable } from './setup.js';

createIcons({
  icons: {
    ArrowLeft,
    CircleDot,
    CircleHelp,
    LogOut,
    Play,
    RefreshCw,
    Trophy,
    Users,
    Volume2,
    VolumeX,
    X,
  },
});

const $ = (id) => document.getElementById(id);
const audio = createBounceAudio();
const renderer = createBounceRenderer($('arenaCanvas'));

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
let rafId = null;
let lastFrameMs = 0;
let lastPaddleSendMs = 0;
let lastBallSendMs = 0;
let lastHostBallAtMs = 0;
let hostStallShown = false;
let lastTrailAt = 0;
let activeRoundKey = '';
let goalPauseUntilMs = 0;
let autoServeDeadlineMs = 0;
let finishSubmittedForRound = null;
let ballState = null;
let lastHostBallSeq = 0;
let ballErrX = 0;
let ballErrY = 0;
let physicsAcc = 0;
let lastSentU = null;
let lastSentD = null;
let lastScoreSig = '';
let lastServeBtnHidden = null;
let lastServeLabel = '';
let lastServeHint = '';
let lastThumbKey = '';
let padWidth = 300;
let padHeight = 112;
const FIXED_DT = 1 / 120;

const paddles = new Map(); // seat -> { seat, u, d, tu, td, vx, vy, hitFlash, recoil }
const scoresMap = new Map(); // seat -> { score, scored, conceded }

// Input state
const keys = new Set();
let dragPointerId = null;
let dragEl = null;
let dragRect = null;
let dragStartX = 0;
let dragStartY = 0;
let dragStartU = 0;
let dragStartD = 0;

const MESSAGES = {
  admin_only: 'Chỉ quản trị viên mới được tạo bàn.',
  roster_changed: 'Danh sách người chơi vừa thay đổi. Vui lòng chọn lại.',
  bad_settings: 'Hãy chọn từ 2 đến 4 người và điểm thắng từ 1 đến 30.',
  not_ready: 'Còn người chơi chưa bấm Sẵn sàng.',
  need_players: 'Cần ít nhất 2 người chơi để bắt đầu.',
  host_only: 'Chỉ quản trị viên được bắt đầu trận.',
  stale: 'Bàn vừa cập nhật trạng thái mới.',
  wrong_phase: 'Thao tác không phù hợp ở trạng thái hiện tại.',
};

const configure = setupBounceTable(supabase, act, showMessage);

function showMessage(text, retry = false) {
  clearTimeout(messageTimer);
  $('notice').hidden = !text;
  $('notice').textContent = text;
  $('retryBtn').hidden = !retry;
  if (text && !retry) messageTimer = setTimeout(() => showMessage(''), 3800);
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

function syncConnIndicator() {
  const dot = $('connDot');
  if (!dot) return;
  const connected = signalLive && (room?.phase !== 'playing' || gameLive);
  dot.classList.toggle('is-live', connected);
  dot.setAttribute('aria-label', connected ? 'Đã kết nối trực tiếp' : 'Đang đồng bộ kết nối');
}

function setActionBusy(op, isBusy) {
  writing = isBusy;
  const notReady = room?.phase === 'waiting' ? room.players.filter((p) => !p.ready).length : 0;
  const hasLeft = room?.players?.some((p) => p.left) ?? false;
  if ($('readyBtn')) $('readyBtn').disabled = isBusy;
  if ($('startBtn')) $('startBtn').disabled = isBusy || notReady > 0 || (room?.players?.length ?? 0) < 2;
  if ($('rematchBtn')) $('rematchBtn').disabled = isBusy || hasLeft;

  if (op === 'ready') {
    $('readyBtn').textContent = isBusy ? 'Đang gửi…' : 'Sẵn sàng';
  } else if (op === 'start') {
    $('startBtn').textContent = isBusy ? 'Đang bắt đầu…' : 'Bắt đầu trận';
    $('rematchBtn').textContent = isBusy ? 'Đang mở ván…' : 'Chơi ván mới';
  } else if (op === 'create') {
    $('createBtn').textContent = isBusy ? 'Đang tạo bàn…' : 'Tạo bàn & mời vào trận';
    const picked = document.querySelectorAll('#peopleList input[type="checkbox"]:checked').length;
    $('createBtn').disabled = isBusy || picked < 2 || picked > 4;
  }
}

function resetMatchState() {
  paddles.clear();
  scoresMap.clear();
  renderer.clearFx();
  goalPauseUntilMs = 0;
  autoServeDeadlineMs = 0;
  lastHostBallAtMs = 0;
  hostStallShown = false;
  if (!room) return;
  arena = createArena(room.capacity);
  for (const p of room.players) {
    paddles.set(p.seat, createPaddleState(p.seat));
    scoresMap.set(p.seat, {
      score: p.score ?? 0,
      scored: p.scored ?? 0,
      conceded: p.conceded ?? 0,
    });
  }
  const serveSeat = room.serveSeat ?? 0;
  ballState = createBallState(arena, serveSeat);
  lastHostBallSeq = ballState.seq;
  ballErrX = 0;
  ballErrY = 0;
  physicsAcc = 0;
  lastSentU = null;
  lastSentD = null;
  lastScoreSig = '';
  lastServeBtnHidden = null;
  lastServeLabel = '';
  lastServeHint = '';
  lastThumbKey = '';
  autoServeDeadlineMs = performance.now() + 5000;
}

function renderScoreboard(force = false) {
  if (!room || room.phase !== 'playing') return;
  const sig = room.players
    .map((p) => {
      const s = scoresMap.get(p.seat) ?? { score: 0, scored: 0, conceded: 0 };
      const serving = ballState?.waitingServe && ballState.serveSeat === p.seat ? 1 : 0;
      return `${p.seat}:${s.score}:${s.scored}:${s.conceded}:${serving}:${p.left ? 1 : 0}`;
    })
    .join('|');
  if (!force && sig === lastScoreSig) return;
  lastScoreSig = sig;
  const rows = [...room.players]
    .sort((a, b) => (scoresMap.get(b.seat)?.score ?? 0) - (scoresMap.get(a.seat)?.score ?? 0) || a.seat - b.seat)
    .map((p) => {
      const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
      const isSelf = p.seat === room.me;
      const isServing = ballState?.waitingServe && ballState.serveSeat === p.seat;
      const s = scoresMap.get(p.seat) ?? { score: 0, scored: 0, conceded: 0 };

      const li = node(
        'li',
        '',
        'score-row' + (isSelf ? ' is-self' : '') + (isServing ? ' is-serving' : '') + (p.left ? ' is-left' : '')
      );
      if (isSelf) li.style.borderColor = theme.main;

      const dot = node('span', String(p.seat + 1), 'score-dot');
      dot.style.background = theme.main;

      const copy = node('div', '', 'score-copy');
      copy.append(
        node('strong', p.name + (isSelf ? ' (bạn)' : '')),
        node('small', `${theme.colorName} · Ghi ${s.scored} / Lọt ${s.conceded}`)
      );

      const val = node('div', '', 'score-val');
      const num = node('b', `${s.score}`);
      num.style.color = s.score < 0 ? '#be123c' : theme.dark;
      val.append(num);

      li.append(dot, copy, val);
      return li;
    });
  $('scoreboard').replaceChildren(...rows);
}

function renderServeUi() {
  if (!room || room.phase !== 'playing' || !ballState) return;
  const now = performance.now();
  const waiting = ballState.waitingServe && goalPauseUntilMs <= now;
  const isMyServe = waiting && room.me !== null && room.me !== undefined && ballState.serveSeat === room.me;
  const hideBtn = !isMyServe;
  if (hideBtn !== lastServeBtnHidden) {
    lastServeBtnHidden = hideBtn;
    $('serveBtn').hidden = hideBtn;
  }
  const server = room.players.find((p) => p.seat === ballState.serveSeat);
  let nextHint = '';
  let nextLabel = '';
  if (goalPauseUntilMs > now) {
    nextHint = 'Vào bàn!';
  } else if (isMyServe) {
    const leftSec = Math.max(0, Math.ceil((autoServeDeadlineMs - now) / 1000));
    nextLabel = leftSec > 0 ? `Phát bóng! (${leftSec}s)` : 'Phát bóng!';
    nextHint = 'Bạn phát bóng lượt này.';
  } else if (waiting && server) {
    nextHint = `Chờ ${server.name} phát bóng…`;
  }
  if (nextLabel && nextLabel !== lastServeLabel) {
    lastServeLabel = nextLabel;
    $('serveLabel').textContent = nextLabel;
  }
  if (nextHint !== lastServeHint) {
    lastServeHint = nextHint;
    $('serveHint').textContent = nextHint;
  }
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
      ? `${theme.colorName} · Ghi ${p.scored} / Lọt ${p.conceded}`
      : `${theme.colorName} · Cạnh ${p.seat + 1}`;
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
    endDrag();
    $('confirmDialog').close();
    $('invitationPanel').hidden = admin;
    $('setupForm').hidden = !admin;
    if (admin && (!previous || previous.id)) void configure(userId);
    return;
  }

  const host = room.manage;
  const shapeText = createArena(room.capacity).shapeName;
  $('roomTitle').textContent = `Bóng nảy · ${shapeText} · Tới ${room.targetScore} đ`;
  $('leaveLabel').textContent = host ? 'Đóng bàn' : 'Rời bàn';
  $('waitingPanel').hidden = room.phase !== 'waiting';
  $('arenaSection').hidden = !isPlaying;
  $('resultsPanel').hidden = room.phase !== 'finished';

  if (room.phase === 'waiting') {
    stopLoop();
    endDrag();
    const notReady = room.players.filter((p) => !p.ready).length;
    $('waitingTitle').textContent = `${room.capacity} người · ${shapeText}`;
    $('waitingRules').textContent = `Thắng +1 · Lọt bóng −1 · Người đầu tiên đạt ${room.targetScore} điểm thắng!`;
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
            ? 'Mọi người đã sẵn sàng! Nhấn Bắt đầu để vào sân.'
            : 'Bạn đã sẵn sàng. Chờ quản trị viên bắt đầu trận.';
  } else if (room.phase === 'playing') {
    const roundKey = `${room.id}:${room.round}`;
    if (roundKey !== activeRoundKey) {
      activeRoundKey = roundKey;
      finishSubmittedForRound = null;
      resetMatchState();
    }

    const mySeat = room.me;
    const isPlayer = mySeat !== null && mySeat !== undefined;
    $('arenaSection').dataset.players = String(room.capacity);
    $('touchPad').hidden = !isPlayer;
    $('targetPill').textContent = `Tới ${room.targetScore} đ`;

    const myBadge = $('myBadge');
    const padThumb = $('padThumb');
    if (isPlayer) {
      const theme = PLAYER_THEMES[mySeat] ?? PLAYER_THEMES[0];
      const dot = node('span', '', 'badge-dot');
      dot.style.background = theme.main;
      myBadge.style.borderColor = theme.main;
      if (padThumb) padThumb.style.background = theme.main;
      myBadge.replaceChildren(
        dot,
        node('span', window.innerWidth <= 520 ? `Bạn: ${theme.colorName}` : `Thanh của bạn: ${theme.colorName} (cạnh dưới)`)
      );
    } else {
      myBadge.style.borderColor = '#0f172a';
      myBadge.replaceChildren(node('span', window.innerWidth <= 520 ? 'Đang xem trực tiếp' : 'Quản trị · Điều hành trận đấu'));
    }

    syncConnIndicator();
    const padRect = $('touchPad')?.getBoundingClientRect();
    if (padRect?.width > 0) {
      padWidth = padRect.width;
      padHeight = padRect.height;
    }
    renderer.resize();
    renderScoreboard(true);
    renderServeUi();
    startLoop();
  } else if (room.phase === 'finished') {
    stopLoop();
    endDrag();
    const ordered = room.places
      .map((seat) => room.players.find((p) => p.seat === seat))
      .filter(Boolean);
    const top = ordered[0];
    if (room.tied) {
      $('resultHeadline').textContent = 'Hòa nhau!';
      $('resultSub').textContent = `Cùng đạt ${top?.score ?? 0} điểm.`;
    } else if (top) {
      $('resultHeadline').textContent = top.seat === room.me ? 'Bạn chiến thắng!' : `${top.name} chiến thắng!`;
      $('resultSub').textContent = `Đạt ${top.score} điểm (mốc thắng: ${room.targetScore} điểm).`;
    }
    renderRoster($('resultRanking'), ordered, true);
    $('rematchTargetWrap').hidden = !host;
    $('rematchTargetInput').value = String(room.targetScore);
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
// REALTIME: bn_signal + BROADCAST
// =========================================================
function subscribeSignal() {
  if (signalChannel) {
    void supabase.removeChannel(signalChannel);
    signalChannel = null;
  }
  signalLive = false;
  if (!room) {
    signalChannel = supabase
      .channel('bn-invitations')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bn_signal' }, refresh)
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
    .channel(`bn-sig-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bn_signal', filter: `id=eq.${id}` }, ({ new: sig }) => {
      if (room?.id === id && sig.revision > room.revision) refresh();
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'bn_signal' }, ({ old }) => {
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
    .channel(`bn-room-${targetId}`, { config: { broadcast: { self: false, ack: false } } })
    .on('broadcast', { event: 'paddle' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing') return;
      const seat = Number(payload?.seat);
      if (!Number.isInteger(seat) || seat === room.me) return;
      const p = paddles.get(seat);
      if (!p) return;
      const u = Number(payload.u);
      const d = Number(payload.d);
      if (Number.isFinite(u) && Number.isFinite(d)) {
        p.tu = Math.max(-1, Math.min(1, u));
        p.td = Math.max(0, Math.min(1, d));
      }
    })
    .on('broadcast', { event: 'serve' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || !room.isHost) return;
      const seat = Number(payload?.seat);
      if (ballState?.waitingServe && seat === ballState.serveSeat && goalPauseUntilMs <= performance.now()) {
        doLaunchServe(seat);
      }
    })
    .on('broadcast', { event: 'ball' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost || !ballState) return;
      const incomingSeq = Number(payload?.q);
      // Reject stale out-of-order host packets unless serve/reset forced it
      if (Number.isInteger(incomingSeq) && !payload.w && incomingSeq < lastHostBallSeq) return;
      if (Number.isInteger(incomingSeq)) {
        lastHostBallSeq = incomingSeq;
        ballState.seq = incomingSeq;
      }
      lastHostBallAtMs = performance.now();
      if (hostStallShown) {
        hostStallShown = false;
        showMessage('');
      }
      const hasPos = Number.isFinite(payload.x) && Number.isFinite(payload.y);
      const hasVel = Number.isFinite(payload.vx) && Number.isFinite(payload.vy);
      const wasWaiting = ballState.waitingServe;
      ballState.waitingServe = Boolean(payload.w);
      if (Number.isInteger(payload.sv)) ballState.serveSeat = payload.sv;
      if (Number.isInteger(payload.c)) ballState.colorSeat = payload.c;

      if (hasPos) {
        if (ballState.waitingServe || (wasWaiting && !ballState.waitingServe)) {
          // Clean serve launch / reset
          ballState.x = payload.x;
          ballState.y = payload.y;
          ballErrX = 0;
          ballErrY = 0;
          renderer.clearTrail();
        } else {
          const dx = payload.x - ballState.x;
          const dy = payload.y - ballState.y;
          const dist = Math.hypot(dx, dy);
          const curSp = Math.hypot(ballState.vx, ballState.vy);
          const newSp = hasVel ? Math.hypot(payload.vx, payload.vy) : curSp;
          const aligned =
            hasVel &&
            curSp > 50 &&
            newSp > 50 &&
            (payload.vx * ballState.vx + payload.vy * ballState.vy) / (curSp * newSp) > 0.96;

          if (aligned && curSp > 50) {
            const ux = ballState.vx / curSp;
            const uy = ballState.vy / curSp;
            const along = dx * ux + dy * uy;
            const perp = Math.abs(dx * -uy + dy * ux);
            // Ignore small backward pull along exact same trajectory (pure network transit latency)
            if (along < 0 && along > -64 && perp < 16) {
              // Keep smooth forward visual trajectory; sync exact speed only
              ballState.vx = payload.vx;
              ballState.vy = payload.vy;
              if (payload.sc && typeof payload.sc === 'object') {
                for (const [k, row] of Object.entries(payload.sc)) {
                  const seat = Number(k);
                  if (scoresMap.has(seat) && row && Number.isFinite(row.score)) {
                    scoresMap.set(seat, { score: row.score, scored: row.scored ?? 0, conceded: row.conceded ?? 0 });
                  }
                }
                renderScoreboard();
              }
              return;
            }
          }

          if (dist > 140) {
            ballState.x = payload.x;
            ballState.y = payload.y;
            ballErrX = 0;
            ballErrY = 0;
            renderer.clearTrail();
          } else {
            // Reconcile physics cleanly while absorbing visual delta into exponentially decayed offset
            const oldVisX = ballState.x + ballErrX;
            const oldVisY = ballState.y + ballErrY;
            ballState.x = payload.x;
            ballState.y = payload.y;
            ballErrX = Math.max(-60, Math.min(60, oldVisX - payload.x));
            ballErrY = Math.max(-60, Math.min(60, oldVisY - payload.y));
          }
        }
      }
      if (hasVel) {
        ballState.vx = payload.vx;
        ballState.vy = payload.vy;
      }
      if (payload.sc && typeof payload.sc === 'object') {
        for (const [k, row] of Object.entries(payload.sc)) {
          const seat = Number(k);
          if (scoresMap.has(seat) && row && Number.isFinite(row.score)) {
            scoresMap.set(seat, { score: row.score, scored: row.scored ?? 0, conceded: row.conceded ?? 0 });
          }
        }
        renderScoreboard();
      }
    })
    .on('broadcast', { event: 'hit' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      const seat = Number(payload?.seat);
      const p = paddles.get(seat);
      if (p) {
        p.hitFlash = 1;
      }
      if (Number.isFinite(payload.x) && Number.isFinite(payload.y)) {
        renderer.addHitFx(payload.x, payload.y, seat);
      }
      if (ballState && Number.isInteger(seat)) ballState.colorSeat = seat;
      audio.playHit();
    })
    .on('broadcast', { event: 'wall' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      if (Number.isFinite(payload.x) && Number.isFinite(payload.y)) {
        renderer.addWallFx(payload.x, payload.y);
      }
      audio.playWall();
    })
    .on('broadcast', { event: 'goal' }, ({ payload }) => {
      if (!room || room.id !== targetId || room.phase !== 'playing' || room.isHost) return;
      const concededSeat = Number(payload?.concededSeat);
      const scorerSeat = payload?.scorerSeat === null || payload?.scorerSeat === undefined ? null : Number(payload.scorerSeat);
      if (payload.scores && typeof payload.scores === 'object') {
        for (const [k, row] of Object.entries(payload.scores)) {
          scoresMap.set(Number(k), row);
        }
      }
      renderer.addGoalFireworks(Number(payload.x) || 0, Number(payload.y) || 0, scorerSeat, concededSeat);
      audio.playGoal(scorerSeat === room.me);
      try { navigator.vibrate?.(scorerSeat === room.me ? [20, 40, 20] : 30); } catch { /* Optional */ }
      goalPauseUntilMs = performance.now() + 1350;
      autoServeDeadlineMs = performance.now() + 6350;
      lastHostBallSeq = 0;
      ballErrX = 0;
      ballErrY = 0;
      renderer.clearTrail();
      if (ballState) {
        ballState.waitingServe = true;
        ballState.serveSeat = concededSeat;
        ballState.colorSeat = concededSeat;
      }
      renderScoreboard();
      renderServeUi();
    })
    .subscribe((status) => {
      if (gameChannelRoomId !== targetId) return;
      gameLive = status === 'SUBSCRIBED';
      syncConnIndicator();
    });
}

function serializeScores() {
  const obj = {};
  for (const [seat, row] of scoresMap.entries()) obj[seat] = row;
  return obj;
}

function buildFinalScoresArray() {
  return room.players.map((p) => {
    const s = scoresMap.get(p.seat) ?? { score: 0, scored: 0, conceded: 0 };
    return {
      seat: p.seat,
      score: Math.max(-100, Math.min(100, Math.round(s.score))),
      scored: Math.max(0, Math.min(100, Math.round(s.scored))),
      conceded: Math.max(0, Math.min(100, Math.round(s.conceded))),
    };
  });
}

function doLaunchServe(seat) {
  if (!ballState || !ballState.waitingServe || !arena) return;
  const p = paddles.get(seat);
  if (!p) return;
  launchServe(arena, ballState, p);
  ballErrX = 0;
  ballErrY = 0;
  renderer.clearTrail();
  audio.playServe();
  lastBallSendMs = performance.now();
  sendBroadcast('ball', {
    q: ballState.seq,
    x: Math.round(ballState.x * 10) / 10,
    y: Math.round(ballState.y * 10) / 10,
    vx: Math.round(ballState.vx * 10) / 10,
    vy: Math.round(ballState.vy * 10) / 10,
    c: ballState.colorSeat,
    w: false,
    sv: ballState.serveSeat,
    sc: serializeScores(),
  });
  renderServeUi();
}

function triggerServe() {
  if (!room || room.phase !== 'playing' || !ballState?.waitingServe) return;
  if (goalPauseUntilMs > performance.now()) return;
  if (room.me !== ballState.serveSeat) return;
  audio.unlock();
  if (room.isHost) {
    doLaunchServe(room.me);
  } else {
    sendBroadcast('serve', { seat: room.me });
  }
}

// =========================================================
// VÒNG LẶP 60 FPS & VẬT LÝ CHỦ PHÒNG
// =========================================================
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
  if (!room || room.phase !== 'playing' || !arena || !ballState) return;

  const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;
  const mySeat = room.me;

  // Local keyboard paddle movement
  if (mySeat !== null && mySeat !== undefined) {
    const myPaddle = paddles.get(mySeat);
    if (myPaddle) {
      let du = 0;
      let dd = 0;
      if (keys.has('ArrowLeft') || keys.has('KeyA')) du -= 1;
      if (keys.has('ArrowRight') || keys.has('KeyD')) du += 1;
      if (keys.has('ArrowUp') || keys.has('KeyW')) dd += 1;
      if (keys.has('ArrowDown') || keys.has('KeyS')) dd -= 1;
      if (du !== 0) myPaddle.tu = Math.max(-1, Math.min(1, myPaddle.tu + du * dtSec * 2.4));
      if (dd !== 0) myPaddle.td = Math.max(0, Math.min(1, myPaddle.td + dd * dtSec * 2.4));
    }
  }

  // Smoothly step paddles & save prevU/prevD for swept anti-tunneling collision
  for (const p of paddles.values()) {
    const prevPose = getPaddleWorldPose(arena, p);
    p.prevU = p.u;
    p.prevD = p.d;
    const alpha = p.seat === mySeat ? Math.min(1, dtSec * 42) : Math.min(1, dtSec * 28);
    p.u += (p.tu - p.u) * alpha;
    p.d += (p.td - p.d) * alpha;
    const nextPose = getPaddleWorldPose(arena, p);
    p.vx = (nextPose.x - prevPose.x) / dtSec;
    p.vy = (nextPose.y - prevPose.y) / dtSec;
    p.hitFlash = Math.max(0, p.hitFlash - dtSec * 4.2);
    p.recoil = Math.max(0, p.recoil - dtSec * 5.2);
    if (p.seat === mySeat) {
      const thumb = $('padThumb');
      if (thumb) {
        const arcLift = arena.isCircle ? (p.u * p.u) * 10 : 0;
        const arcRot = arena.isCircle ? -p.u * 24 : 0;
        const tx = Math.round((0.5 + p.u * 0.4) * padWidth * 10) / 10;
        const ty = Math.round(((1 - (0.14 + p.d * 0.6)) * padHeight - arcLift) * 10) / 10;
        const rot = Math.round(arcRot * 10) / 10;
        const key = `${tx},${ty},${rot}`;
        if (key !== lastThumbKey) {
          lastThumbKey = key;
          thumb.style.transform = `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg)`;
        }
      }
    }
  }

  // Delta-gated paddle broadcast (~28 Hz when moving, idle heartbeat 1.5s) to prevent Realtime throttling
  if (mySeat !== null && mySeat !== undefined) {
    const mp = paddles.get(mySeat);
    if (mp) {
      const ru = Math.round(mp.u * 1000) / 1000;
      const rd = Math.round(mp.d * 1000) / 1000;
      const moved = lastSentU === null || Math.abs(ru - lastSentU) > 0.004 || Math.abs(rd - lastSentD) > 0.004;
      const elapsed = nowMs - lastPaddleSendMs;
      if ((moved && elapsed >= 34) || elapsed >= 1500) {
        lastPaddleSendMs = nowMs;
        lastSentU = ru;
        lastSentD = rd;
        sendBroadcast('paddle', { seat: mySeat, u: ru, d: rd });
      }
    }
  }

  // Physics simulation (host authoritative) or smooth extrapolation (non-host)
  if (room.isHost) {
    const roundKey = `${room.id}:${room.round}`;
    if (finishSubmittedForRound === roundKey) {
      // Match already reached targetScore; freeze ball so no extra goals fire while finish RPC completes
      ballState.waitingServe = true;
      ballState.vx = 0;
      ballState.vy = 0;
    } else {
      if (goalPauseUntilMs > 0 && nowMs >= goalPauseUntilMs) {
        goalPauseUntilMs = 0;
        autoServeDeadlineMs = nowMs + 5000;
        const serverP = paddles.get(ballState.serveSeat);
        if (serverP) snapBallToServe(arena, ballState, serverP);
        renderServeUi();
      }

      if (goalPauseUntilMs === 0) {
        if (ballState.waitingServe && nowMs >= autoServeDeadlineMs) {
          doLaunchServe(ballState.serveSeat);
        }

        // Fixed-timestep physics accumulator (120 Hz) for deterministic smooth ball motion
        let forceBallSync = false;
        let hitGoal = false;
        if (!ballState.waitingServe) {
          physicsAcc = Math.min(0.05, physicsAcc + dtSec);
          while (physicsAcc >= FIXED_DT && !hitGoal) {
            physicsAcc -= FIXED_DT;
            const events = stepBallPhysics(arena, ballState, paddles, FIXED_DT);
            for (const ev of events) {
              if (ev.type === 'hit') {
                forceBallSync = true;
                const p = paddles.get(ev.seat);
                if (p) p.hitFlash = 1;
                renderer.addHitFx(ev.x, ev.y, ev.seat);
                audio.playHit();
                if (ev.seat === mySeat) {
                  try { navigator.vibrate?.(10); } catch { /* Optional */ }
                }
                sendBroadcast('hit', { seat: ev.seat, x: Math.round(ev.x), y: Math.round(ev.y) });
              } else if (ev.type === 'wall') {
                forceBallSync = true;
                renderer.addWallFx(ev.x, ev.y);
                audio.playWall();
                sendBroadcast('wall', { x: Math.round(ev.x), y: Math.round(ev.y) });
              } else if (ev.type === 'goal') {
                hitGoal = true;
                physicsAcc = 0;
                renderer.clearTrail();
                const { scores: nextScores, winnerSeat } = applyGoalScore(
                  scoresMap,
                  ev.concededSeat,
                  ev.scorerSeat,
                  room.targetScore
                );
                scoresMap.clear();
                for (const [k, v] of nextScores.entries()) scoresMap.set(k, v);

                renderer.addGoalFireworks(ev.x, ev.y, ev.scorerSeat, ev.concededSeat);
                audio.playGoal(ev.scorerSeat === mySeat);
                try { navigator.vibrate?.(ev.scorerSeat === mySeat ? [20, 40, 20] : 30); } catch { /* Optional */ }
                renderScoreboard();

                sendBroadcast('goal', {
                  concededSeat: ev.concededSeat,
                  scorerSeat: ev.scorerSeat,
                  x: Math.round(ev.x),
                  y: Math.round(ev.y),
                  scores: serializeScores(),
                });

                if (winnerSeat !== null && finishSubmittedForRound !== roundKey) {
                  finishSubmittedForRound = roundKey;
                  ballState.waitingServe = true;
                  ballState.vx = 0;
                  ballState.vy = 0;
                  setTimeout(() => {
                    if (room?.phase === 'playing' && `${room.id}:${room.round}` === roundKey) {
                      act('finish', { scores: buildFinalScoresArray() });
                    }
                  }, 900);
                } else {
                  goalPauseUntilMs = nowMs + 1350;
                  autoServeDeadlineMs = nowMs + 6350;
                  ballState.waitingServe = true;
                  ballState.serveSeat = ev.concededSeat;
                  ballState.colorSeat = ev.concededSeat;
                  ballState.vx = 0;
                  ballState.vy = 0;
                }
                break;
              }
            }
          }
        } else {
          physicsAcc = 0;
          const serverP = paddles.get(ballState.serveSeat);
          if (serverP) snapBallToServe(arena, ballState, serverP);
        }

        // Compact ball sync at ~22 Hz (45ms) + instant on bounce; omit routine scores to save bandwidth
        if (!hitGoal && (forceBallSync || nowMs - lastBallSendMs >= 45)) {
          lastBallSendMs = nowMs;
          sendBroadcast('ball', {
            q: ballState.seq,
            x: Math.round(ballState.x * 10) / 10,
            y: Math.round(ballState.y * 10) / 10,
            vx: Math.round(ballState.vx * 10) / 10,
            vy: Math.round(ballState.vy * 10) / 10,
            c: ballState.colorSeat,
            w: ballState.waitingServe,
            sv: ballState.serveSeat,
          });
        }
      }
    }
  } else if (!ballState.waitingServe) {
    // Fixed-timestep swept prediction on guests so ball matches host cleanly with zero jitter
    physicsAcc = Math.min(0.05, physicsAcc + dtSec);
    while (physicsAcc >= FIXED_DT) {
      physicsAcc -= FIXED_DT;
      const predEvents = stepBallPhysics(arena, ballState, paddles, FIXED_DT, {
        ignoreGoals: true,
        bumpSeq: false,
      });
      for (const ev of predEvents) {
        if (ev.type === 'hit' && ev.seat === mySeat) {
          const p = paddles.get(ev.seat);
          if (p) p.hitFlash = 1;
          renderer.addHitFx(ev.x, ev.y, ev.seat);
          audio.playHit();
          try { navigator.vibrate?.(8); } catch { /* Optional */ }
        }
      }
    }
    if (lastHostBallAtMs > 0 && nowMs - lastHostBallAtMs > 2800 && !hostStallShown) {
      hostStallShown = true;
      showMessage('Đang chờ đồng bộ từ chủ phòng…');
    }
  } else {
    physicsAcc = 0;
    const serverP = paddles.get(ballState.serveSeat);
    if (serverP && goalPauseUntilMs <= nowMs) snapBallToServe(arena, ballState, serverP);
  }

  // Smooth exponential decay of network reconciliation offset
  const decay = Math.exp(-16 * dtSec);
  ballErrX = Math.abs(ballErrX) < 0.15 ? 0 : ballErrX * decay;
  ballErrY = Math.abs(ballErrY) < 0.15 ? 0 : ballErrY * decay;
  const visX = ballState.x + ballErrX;
  const visY = ballState.y + ballErrY;

  // Record soft color trail points at visual ball position
  if (!ballState.waitingServe && nowMs - lastTrailAt >= 16) {
    lastTrailAt = nowMs;
    renderer.addTrailPoint(visX, visY, ballState.colorSeat);
  }

  renderServeUi();
  renderer.render({
    arena,
    paddles,
    ball: ballState,
    mySeat,
    dtSec,
    nowSec: nowMs / 1000,
    visX,
    visY,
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
    const res = await bounded(supabase.rpc('bn_table', args));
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
    const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || /bn_table/.test(error?.message ?? '');
    if (missingRpc) {
      showMessage('Chưa chạy migration Bóng nảy trên Supabase (thiếu hàm bn_table). Hãy chạy file supabase/migrations/20270101101500_bong_nay_game.sql trong SQL Editor.', true);
    } else if (MESSAGES[error?.message]) {
      showMessage(MESSAGES[error.message]);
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
// ĐIỀU KHIỂN KÉO CẢM ỨNG 1:1 & BÀN PHÍM
// =========================================================
function endDrag() {
  if (dragEl) dragEl.classList.remove('is-active');
  dragPointerId = null;
  dragEl = null;
  dragRect = null;
}

function applyAbsoluteTouchPad(el, clientX, clientY, myPaddle) {
  const rect = dragRect || el.getBoundingClientRect();
  const padX = rect.width * 0.12;
  const usableW = Math.max(80, rect.width - padX * 2);
  const padTop = rect.height * 0.14;
  const padBottom = rect.height * 0.16;
  const usableH = Math.max(40, rect.height - padTop - padBottom);
  const normX = (clientX - (rect.left + padX)) / usableW;
  const normY = 1 - (clientY - (rect.top + padTop)) / usableH;
  myPaddle.tu = Math.max(-1, Math.min(1, normX * 2 - 1));
  myPaddle.td = Math.max(0, Math.min(1, normY));
}

function bindDragSurface(el) {
  const isPad = el.id === 'touchPad';

  el.addEventListener('pointerdown', (e) => {
    if (!room || room.phase !== 'playing' || room.me === null || room.me === undefined) return;
    audio.unlock();
    const myPaddle = paddles.get(room.me);
    if (!myPaddle) return;
    dragPointerId = e.pointerId;
    dragEl = el;
    dragRect = el.getBoundingClientRect();
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartU = myPaddle.tu;
    dragStartD = myPaddle.td;
    el.classList.add('is-active');
    el.setPointerCapture?.(e.pointerId);
    // Absolute 1:1 tracking inside touchPad so thumb immediately places paddle accurately
    if (isPad) applyAbsoluteTouchPad(el, e.clientX, e.clientY, myPaddle);
  });

  el.addEventListener('pointermove', (e) => {
    if (dragPointerId !== e.pointerId || !room || room.phase !== 'playing') return;
    const myPaddle = paddles.get(room.me);
    if (!myPaddle) return;
    if (isPad) {
      applyAbsoluteTouchPad(el, e.clientX, e.clientY, myPaddle);
      return;
    }
    const rect = dragRect || el.getBoundingClientRect();
    const spanX = Math.max(74, rect.width * 0.28);
    const spanY = Math.max(40, rect.height * 0.2);
    myPaddle.tu = Math.max(-1, Math.min(1, dragStartU + (e.clientX - dragStartX) / spanX));
    myPaddle.td = Math.max(0, Math.min(1, dragStartD - (e.clientY - dragStartY) / spanY));
  });

  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evt) => {
    el.addEventListener(evt, (e) => {
      if (e.pointerId === dragPointerId || evt === 'lostpointercapture') endDrag();
    });
  });
}

bindDragSurface($('arenaCanvas'));
bindDragSurface($('touchPad'));

window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog')) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
    if (room?.phase === 'playing') e.preventDefault();
    keys.add(e.code);
    audio.unlock();
  } else if (e.code === 'Space' && room?.phase === 'playing') {
    e.preventDefault();
    triggerServe();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  endDrag();
});

// UI Buttons (zero-delay serve tap on mobile + keyboard Enter/Space support)
$('serveBtn').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  e.preventDefault();
  triggerServe();
});
$('serveBtn').addEventListener('click', (e) => {
  if (e.detail === 0) triggerServe();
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
$('rematchBtn').addEventListener('click', () => {
  audio.unlock();
  const raw = Math.round(Number($('rematchTargetInput').value));
  const nextTarget = Number.isFinite(raw) ? Math.max(MIN_TARGET_SCORE, Math.min(MAX_TARGET_SCORE, raw)) : DEFAULT_TARGET_SCORE;
  $('rematchTargetInput').value = String(nextTarget);
  act('start', { settings: { target_score: nextTarget } });
});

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
      dragRect = null;
      renderer.resize();
      const padRect = $('touchPad')?.getBoundingClientRect();
      if (padRect?.width > 0) {
        padWidth = padRect.width;
        padHeight = padRect.height;
      }
      lastThumbKey = '';
    }, { passive: true });
    window.addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        keys.clear();
        endDrag();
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
