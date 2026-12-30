import { applyMark, beforeReveal, cellClass, matchesMarks, revealDelay } from './marks.js';
import {
  createIcons, ArrowLeft, ArrowRight, ArrowUpRight, Bell, Check, ChevronRight, CircleAlert, CircleCheck,
  Dices, Flower2, Headphones, Info, LayoutDashboard, LockKeyhole, LogOut, Menu, Music2, Pause, Play, Plus, RotateCw,
  Send, SmilePlus, Ticket, TicketCheck, Trophy, UsersRound, Volume2, WifiOff, X,
} from 'lucide';
import * as api from './api.js';
import {
  adminView, audioOptions, canPlayRoundMusic, esc, icon, lobbyView, playerView, reactionPicker,
  markSummary, reactionLimit, reactionsRemaining, ticketOptions, twoDigits,
} from './views.js';
import { celebrateRound, dropReaction } from './live-effects.js';
import { canPlayRoundVoice, setNumberAudio, stopNumberAudio, syncNumberAudio } from './number-audio.js';
import { voiceLines, voiceLineSettings } from './voice-script.js';
import { guardProtectedPage, signOut } from '../auth/client.js';
import './style.css';

const icons = {
  ArrowLeft, ArrowRight, ArrowUpRight, Bell, Check, ChevronRight, CircleAlert, CircleCheck, Dices, Flower2,
  Info, LayoutDashboard, LockKeyhole, LogOut, Menu, Pause, Play, Plus, RotateCw, Send, SmilePlus,
  Headphones, Music2, Ticket, TicketCheck, Trophy, UsersRound, Volume2, WifiOff, X,
};
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toasts = document.querySelector('#toasts');
const drawAnnouncer = document.querySelector('#draw-announcer');
const liveEffects = document.querySelector('#live-effects');
const liveReactions = document.querySelector('#live-reactions');
const backgroundMusicAudio = new Audio('/loto-music/background.mp3');
backgroundMusicAudio.loop = true;
backgroundMusicAudio.preload = 'none';
backgroundMusicAudio.volume = 0.3;
let pendingMusicPlay = null;

const state = {
  ready: false, profile: null, games: [], route: 'lobby', panel: 'round', authError: '',
  busy: false, gameReady: false, gameError: '',
  round: null, permission: null, covers: [], ticket: null, board: [], unselectedCount: 0, waitingHints: [], roster: [], selectedCount: 0,
  roundHistory: [], historyReady: false, historyError: '',
  reactionSending: false, availableOnly: false, ticketQuery: '',
  numberAudio: false, backgroundMusic: false,
  newRoundDraft: {}, timingDraft: {}, messageDraft: '', markUpdates: new Map(),
};

let previousMarkup = '';
let previousAudioMarkup = '';
let revealTimer;
let identityRevision = 0;
let gameRevision = 0;
let gameRequest = null;
let refreshAgain = false;
let refreshTimer;
let markRevision = 0;
let lastRoundSync = -Infinity;
let subscribed = false;
let refreshMenu;
let historyRequest = null;
import { watchWheelLink } from '../wheel/menu.js';
let realtimeChannel = null;
let broadcastChannel = null;
let realtimeKey = '';
let realtimeVersion = 0;
const seenBroadcasts = new Set();
let confirmation = null;

const isAdmin = () => state.profile?.role === 'admin';
const inGame = () => state.profile && state.route !== 'lobby';

function filterCatalog() {
  const message = app.querySelector('[data-no-match]');
  if (!message) return;
  const term = state.ticketQuery.trim();
  let found = false;
  for (const card of app.querySelectorAll('[data-ticket]')) {
    card.hidden = !card.dataset.ticket.includes(term);
    if (!card.hidden) found = true;
  }
  message.hidden = found;
}

function paint() {
  if (!state.ready) return;
  syncBackgroundMusic();
  refreshAudioOptions();
  const view = updateReveal();
  const markup = !state.profile ? `<main class="boot"><div><p role="alert">${esc(state.authError)}</p>
    <a href="/tro-choi-tet">Thử lại</a> · <a href="/">Về trang chủ</a></div></main>` : state.route === 'lobby' ? lobbyView(state)
    : isAdmin() ? adminView(view) : playerView(view);
  if (markup === previousMarkup) return;

  const active = document.activeElement;
  const focusKey = app.contains(active) ? active?.dataset.focus : null;
  const selection = focusKey && typeof active.selectionStart === 'number'
    ? [active.selectionStart, active.selectionEnd] : null;
  const openVoiceDetails = app.querySelector('details[data-voice-details][open]')?.dataset.voiceDetails;
  previousMarkup = markup;
  app.innerHTML = markup;
  if (state.route === 'catalog') filterCatalog();
  if (openVoiceDetails) {
    const details = app.querySelector(`details[data-voice-details="${CSS.escape(openVoiceDetails)}"]`);
    if (details) details.open = true;
  }
  const live = Boolean(app.querySelector('.live-page'));
  document.body.classList.toggle('live-view', live);
  liveEffects.hidden = !live;
  liveReactions.hidden = !live;
  if (!live) clearRoundEffects();
  createIcons({ icons, root: app });
  if (focusKey) {
    const replacement = app.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`);
    replacement?.focus({ preventScroll: true });
    if (replacement && selection && typeof replacement.setSelectionRange === 'function') {
      replacement.setSelectionRange(...selection);
    }
  }
}

let revealed;
function currentView() {
  return revealTimer && state.round ? beforeReveal(state, revealed) : state;
}

function updateReveal() {
  clearTimeout(revealTimer);
  revealTimer = null;
  if (!inGame() || !state.round) {
    revealed = null;
    return state;
  }
  const delay = revealDelay(state.round);
  if (delay && !(revealed?.round.id === state.round.id && revealed.round.total_drawn >= state.round.total_drawn)) {
    revealTimer = setTimeout(paint, delay + 15);
    return beforeReveal(state, revealed);
  }
  if (revealed?.round !== state.round) {
    if (revealed) reactToSnapshot(state, revealed);
    revealed = { round: state.round, ticket: state.ticket, waitingHints: state.waitingHints };
  }
  return state;
}

function syncBackgroundMusic() {
  const configuredVolume = Number(state.musicVolumeDraft ?? state.round?.background_music_volume ?? 30);
  backgroundMusicAudio.volume = Math.min(100, Math.max(0, configuredVolume)) / 100;
  const active = inGame() && canPlayRoundMusic(state.round) && state.backgroundMusic;
  if (!active) {
    pendingMusicPlay = null;
    backgroundMusicAudio.pause();
    if (backgroundMusicAudio.currentTime > 0) backgroundMusicAudio.currentTime = 0;
    return;
  }
  if (pendingMusicPlay || !backgroundMusicAudio.paused) return;
  const attempt = backgroundMusicAudio.play();
  pendingMusicPlay = attempt;
  void attempt.then(() => {
    if (pendingMusicPlay === attempt) pendingMusicPlay = null;
  }, (error) => {
    if (pendingMusicPlay !== attempt) return;
    pendingMusicPlay = null;
    state.backgroundMusic = false;
    toast(error.name === 'NotAllowedError' ? 'Chạm vào Nghe nhạc nền để phát nhạc.' : 'Chưa phát được nhạc nền. Hãy thử lại.', 'error');
    paint();
  });
}

function clearRoundEffects() {
  liveEffects.replaceChildren();
  for (const lane of liveReactions.children) lane.replaceChildren();
}

function toast(message, kind = 'info') {
  if (!message) return;
  const notice = document.createElement('div');
  notice.className = `toast ${kind}`;
  const symbol = { win: 'trophy', wait: 'bell', success: 'circle-check', error: 'circle-alert', info: 'info' }[kind];
  notice.innerHTML = `<span class="toast-icon">${icon(symbol)}</span><span>${esc(message)}</span>
    <button type="button" class="icon-button" aria-label="Đóng thông báo">${icon('x')}</button>`;
  notice.querySelector('button').addEventListener('click', () => notice.remove());
  if (kind === 'win') toasts.prepend(notice);
  else toasts.append(notice);
  while (toasts.children.length > 2) {
    const candidates = [...toasts.children].filter((node) => !node.classList.contains('win'));
    (candidates.length > 1 ? candidates[0] : candidates[0] ?? toasts.lastElementChild).remove();
  }
  createIcons({ icons, root: notice });
  setTimeout(() => notice.remove(), kind === 'win' ? 10500 : 5400);
}

function friendlyError(error, fallback) {
  const message = `${error?.code ?? ''} ${error?.message ?? ''}`.toLowerCase();
  if (message.includes('loto_selection_changed')) return 'Người chơi đã đổi hoặc trả phiếu. Hãy xem lại danh sách.';
  if (message.includes('mark_mode_not_allowed')) return 'Quản trị viên đã khóa quyền đổi chế độ.';
  if (message.includes('voice_cooldown')) return 'Chờ đọc xong số hiện tại rồi gọi số tiếp theo.';
  if (message.includes('voice_settings_locked')) return 'Hãy tạm dừng ván để đổi cài đặt đọc số.';
  if (/already selected|unique|duplicate|ticket limit|23505/.test(message)) return 'Phiếu vừa có người chọn hoặc bạn đã có phiếu. Danh sách đã được cập nhật.';
  if (/selection is locked|access required|42501/.test(message)) return 'Bạn chưa có quyền thực hiện. Hãy kiểm tra lại với quản trị viên.';
  if (/locked once|when play starts|switching is disabled|session is closed/.test(message)) return 'Thao tác này đã khóa theo trạng thái ván.';
  if (/not been drawn|manual marking/.test(message)) return 'Chỉ đánh dấu thủ công những số đã được gọi.';
  if (message.includes('reaction_limit')) return `Bạn đã dùng hết ${reactionLimit} lượt thả cảm xúc trong ván này.`;
  if (message.includes('round_not_playing')) return 'Bạn có thể thả cảm xúc khi ván đang chơi.';
  if (message.includes('reaction_not_allowed')) return 'Bạn chưa có quyền thả cảm xúc trong ván này.';

  if (message.includes('round_already_open')) return 'Đã có ván đang mở. Hãy kết thúc hoặc hủy ván đó trước.';

  if (/invalid login credentials|invalid_credentials/.test(message)) return 'Tên đăng nhập hoặc mật khẩu chưa đúng.';
  if (/failed to fetch|network|fetcherror/.test(message)) return 'Mất kết nối. Hãy kiểm tra mạng và thử lại.';
  return fallback;
}

let audioLoadFailed = false;
function syncRoundAudio() {
  void syncNumberAudio(state.round).catch(() => {
    if (!audioLoadFailed && state.numberAudio) toast('Chưa tải được tiếng gọi số. Hệ thống sẽ thử lại.', 'error');
    audioLoadFailed = true;
  });
}

let changingAudio = false;
async function toggleRoundAudio() {
  if (changingAudio || !canPlayRoundVoice(state.round)) return;
  changingAudio = true;
  try {
    state.numberAudio = await setNumberAudio(!state.numberAudio, state.round.voice_script ? 2 : 1);
    audioLoadFailed = false;
    syncRoundAudio();
    paint();
  } catch {
    toast('Chưa bật được loa trên trình duyệt này.', 'error');
  } finally {
    changingAudio = false;
  }
}

function togglePersonalMusic() {
  if (!canPlayRoundMusic(state.round)) return;
  state.backgroundMusic = !state.backgroundMusic;
  paint();
}

function hideDialog() {
  if (dialog.open) dialog.close();
}

function openDialog(markup) {
  dialog.innerHTML = markup;
  createIcons({ icons, root: dialog });
  if (!dialog.open) dialog.showModal();
}

function refreshAudioOptions() {
  if (!dialog.open || !dialog.querySelector('[data-audio-options]')) return;
  const markup = audioOptions(state);
  if (markup === previousAudioMarkup) return;
  const focusKey = document.activeElement?.dataset.focus ?? 'audio-close';
  previousAudioMarkup = markup;
  openDialog(markup);
  const control = dialog.querySelector(`[data-focus="${CSS.escape(focusKey)}"]:not(:disabled)`);
  (control ?? dialog.querySelector('[data-focus="audio-close"]'))?.focus({ preventScroll: true });
}

function confirmAction(title, description, label, action, danger = false) {
  confirmation = action;
  openDialog(`<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>
    <button type="button" class="icon-button" data-action="close-dialog" aria-label="Đóng">${icon('x')}</button></div>
    <p>${esc(description)}</p><div class="dialog-actions">
    <button class="secondary-button" type="button" data-action="close-dialog">Quay lại</button>
    <button class="primary-button ${danger ? 'destructive' : ''}" type="button" data-action="confirm">${esc(label)}</button></div>`);
}

function stopRealtime() {
  subscribed = false;
  realtimeKey = '';
  if (realtimeChannel) void api.supabase.removeChannel(realtimeChannel);
  if (broadcastChannel) void api.supabase.removeChannel(broadcastChannel);
  realtimeChannel = null;
  broadcastChannel = null;
}

function receiveBroadcast(kind, payload) {
  if (typeof payload?.id !== 'string' || seenBroadcasts.has(payload.id)) return;
  seenBroadcasts.add(payload.id);
  if (seenBroadcasts.size > 150) seenBroadcasts.delete(seenBroadcasts.values().next().value);

  if (kind === 'reaction' && !liveReactions.hidden && Number.isInteger(payload.index)) {
    dropReaction(liveReactions, payload.index);
  } else if (kind === 'announcement' && typeof payload.message === 'string') {
    toast(payload.message.slice(0, 300));
  }
}

function watchRound() {
  if (!inGame()) return;
  const key = `${state.profile.id}:${state.round?.id ?? ''}`;
  if (key === realtimeKey) return;
  stopRealtime();
  realtimeKey = key;

  const refresh = () => { if (realtimeKey === key) queueRefresh(); };
  // Include a unique topic because Supabase removes the previous channel asynchronously.
  let channel = api.supabase.channel(`tet-loto-ui-${++realtimeVersion}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'loto_sessions' }, refresh)
    .on('postgres_changes', {
      event: '*', schema: 'public', table: 'user_game_permissions',
      ...(isAdmin() ? {} : { filter: `user_id=eq.${state.profile.id}` }),
    }, refresh);
  if (state.round) {
    const roundId = state.round.id;
    const filter = `session_id=eq.${roundId}`;
    channel = channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'loto_events', filter }, ({ new: event }) => {
      if (event.event_type === 'ticket_selected' || event.event_type === 'ticket_released') refresh();
    });
    if (!isAdmin()) {
      channel = channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'loto_session_tickets', filter }, ({new: row}) => {
        if (!matchesMarks(state.ticket?.selection, state.markUpdates, row)) refresh();
      });
    }
    const receive = (kind) => ({ payload }) => {
      if (inGame() && realtimeKey === key) receiveBroadcast(kind, payload);
    };
    broadcastChannel = api.supabase.channel(`tet-loto:${roundId}`, { config: { private: true } })
      .on('broadcast', { event: 'reaction' }, receive('reaction'))
      .on('broadcast', { event: 'announcement' }, receive('announcement'));
    const pendingChannel = broadcastChannel;
    void api.supabase.realtime.setAuth().then(() => {
      if (broadcastChannel === pendingChannel) pendingChannel.subscribe();
    }).catch(() => { /* The game still follows its authoritative state. */ });
  }
  realtimeChannel = channel.subscribe((status) => {
    if (realtimeChannel !== channel || realtimeKey !== key) return;
    subscribed = status === 'SUBSCRIBED';
    if (subscribed && !gameRequest) refresh();
  });
}

function queueRefresh(delay = 80) {
  if (!inGame() || document.hidden || (delay && refreshTimer)) return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    if (!document.hidden) void refreshGame();
  }, delay);
}

function reactToSnapshot(snapshot, prior) {
  const { round, waitingHints } = snapshot;
  const previous = prior.round;
  if (!round || previous?.id !== round.id || !state.gameReady) return;
  if (previous.total_drawn < round.total_drawn && round.last_drawn_number != null) {
    drawAnnouncer.textContent = `Số vừa gọi: ${round.last_drawn_number}`;
  }
  const alreadyWon = new Set(previous.winner_summary?.map((winner) => winner.ticket_id));
  const winners = (round.winner_summary ?? []).filter((winner) => !alreadyWon.has(winner.ticket_id));
  if (winners.length) {
    const me = winners.some((winner) => winner.user_id === state.profile.id);
    const names = winners.map((winner) => winner.display_name || `Phiếu ${twoDigits(winner.ticket_number)}`);
    if (me) hideDialog();
    toast(`${me ? 'Chúc mừng! ' : ''}${names.join(', ')} đã Kinh!`, 'win');
    if (!liveEffects.hidden) celebrateRound(liveEffects, me);
    return;
  }

  const previousHints = new Map(prior.waitingHints.map((hint) => [hint.ticket_id, hint.groups.join(', ')]));
  const fresh = (waitingHints ?? []).map((hint) => ({ ...hint,
    masked: hint.groups.filter((group) => /^[0-6]x$/.test(group)).join(', '),
  })).filter((hint) => hint.masked && previousHints.get(hint.ticket_id) !== hint.masked);
  if (fresh.length) {
    const ordered = fresh.sort((a, b) => Number(b.ticket_id === snapshot.ticket?.ticket_id)
      - Number(a.ticket_id === snapshot.ticket?.ticket_id));
    const messages = ordered.slice(0, 3).map((hint) => `${hint.display_name} đang Đợi ${hint.masked}`);
    if (ordered.length > 3) messages.push(`và ${ordered.length - 3} người khác đang Đợi`);
    toast(`${messages.join(' · ')}.`, 'wait');
  } else if (previous.status === 'waiting' && round.status === 'playing') {
    toast('Ván Lô tô đã bắt đầu!');
  }
}

function refreshGame() {
  if (!inGame()) return Promise.resolve();
  if (gameRequest) {
    refreshAgain = true;
    return gameRequest;
  }
  clearTimeout(refreshTimer);
  refreshTimer = null;
  const revision = gameRevision;
  gameRequest = (async () => {
    do {
      refreshAgain = false;
      try {
        const marksAtStart = markRevision;
        const catalog = state.route !== 'ticket';
        const snapshot = await api.loadRound({ catalog });
        if (!inGame() || revision !== gameRevision) return;
        if (!catalog && state.route === 'catalog') refreshAgain = true;
        const previous = state.round;
        const changedRound = previous?.id !== snapshot.round?.id;
        if (changedRound) {
          state.ticketQuery = '';
          state.availableOnly = false;
          state.timingDraft = {};
          state.musicVolumeDraft = null;
          seenBroadcasts.clear();
          clearRoundEffects();
        }
        lastRoundSync = performance.now();
        if (changedRound || state.ticket?.selection?.id !== snapshot.ticket?.selection?.id
            || state.ticket?.selection?.mark_mode !== snapshot.ticket?.selection?.mark_mode) {
          state.markUpdates = new Map();
        } else if (marksAtStart !== markRevision && snapshot.ticket) {
          // A mark completed after this read began. Never revert it with an older snapshot.
          snapshot.ticket.selection.marked_numbers = state.ticket.selection.marked_numbers;
          refreshAgain = true;
        }
        if (snapshot.permission?.can_send_reactions === false && dialog.querySelector('.reaction-picker')) hideDialog();
        Object.assign(state, snapshot, { gameReady: true, gameError: '' });
        syncRoundAudio();
        if (state.route === 'ticket' && (!state.ticket || (previous && changedRound && state.round?.status === 'waiting'))) {
          history.replaceState(null, '', '#loto');
          state.route = 'loto';
          hideDialog();
        } else if (!isAdmin() && ['loto', 'catalog'].includes(state.route) && state.ticket
          && previous?.id === state.round?.id && previous?.status === 'waiting' && state.round.status === 'playing') {
          history.replaceState(null, '', '#loto/phieu');
          state.route = 'ticket';
          hideDialog();
          window.scrollTo(0, 0);
        }
        if (previous?.status !== 'finished' && state.round?.status === 'finished') {
          state.historyReady = false;
          if (state.route === 'history' || isAdmin() && state.panel === 'history') void refreshHistory();
        }
        paint();
        watchRound();
      } catch (error) {
        if (!inGame() || revision !== gameRevision) return;
        state.gameError = friendlyError(error, 'Chưa cập nhật được ván chơi. Đang thử kết nối lại.');
        paint();
      }
    } while (refreshAgain && inGame() && revision === gameRevision);
  })().finally(() => {
    gameRequest = null;
    if (refreshAgain && inGame()) queueRefresh(0);
  });
  return gameRequest;
}

function refreshHistory() {
  if (historyRequest) return historyRequest;
  const revision = identityRevision;
  historyRequest = api.loadHistory().then((roundHistory) => {
    if (revision !== identityRevision) return;
    Object.assign(state, { roundHistory, historyReady: true, historyError: '' });
    paint();
  }).catch((error) => {
    if (revision !== identityRevision) return;
    state.historyError = friendlyError(error, 'Chưa tải được lịch sử ván chơi.');
    paint();
  }).finally(() => { historyRequest = null; });
  return historyRequest;
}

function readRoute() {
  const routes = { '#loto': 'loto', '#loto/phieu': 'ticket', '#loto/chon-phieu': 'catalog', '#loto/lich-su': 'history' };
  const route = routes[location.hash];
  return route ? isAdmin() ? 'loto' : route : 'lobby';
}

function routeChanged({ focus = false } = {}) {
  if (!state.profile) return;
  const previous = state.route;
  state.route = readRoute();
  if (previous !== state.route) {
    state.ticketQuery = '';
    hideDialog();
    window.scrollTo(0, 0);
  }
  if (inGame()) {
    watchRound();
    if (!state.gameReady || state.gameError || (state.route === 'catalog' && !state.covers.length) || performance.now() - lastRoundSync > 1800) void refreshGame();
    if (state.route === 'history') void refreshHistory();
  } else {
    if (previous !== 'lobby') refreshMenu?.();
    stopNumberAudio();
    gameRevision += 1;
    clearTimeout(refreshTimer);
    stopRealtime();
    seenBroadcasts.clear();
    state.waitingHints = [];
    state.round = null;
    state.ticket = null;
    state.markUpdates = new Map();
    refreshTimer = null;
    state.gameReady = false;
  }
  paint();
  if (previous !== state.route && focus) app.querySelector('#view-heading')?.focus({ preventScroll: true });
}

function navigate(hash, replace = false) {
  if (replace) history.replaceState(null, '', hash || location.pathname);
  else if (location.hash !== hash) history.pushState(null, '', hash || location.pathname);
  routeChanged({ focus: true });
}

async function startGame() {
  if (!api.supabase) {
    state.authError = 'Website chưa được cấu hình kết nối trò chơi.';
    state.ready = true;
    paint();
    return;
  }
  try {
    const session = await guardProtectedPage({ needsAccess: true });
    if (!session) return;
    refreshMenu = watchWheelLink(() => state.ready ? state.route === 'lobby' : readRoute() === 'lobby', (visible, access) => {
      if (!state.menuError && visible === state.wheelVisible && state.bau === access.bau
          && state.draw === access.draw && state.tien_len === access.tien_len
          && state.hasTable === access.has_table && state.loto === access.loto) return;
      state.menuError = false;
      state.bau = access.bau;
      state.draw = access.draw;
      state.tien_len = access.tien_len;
      state.hasTable = access.has_table;
      state.loto = access.loto;
      state.wheelVisible = visible;
      if (state.ready) paint();
    }, () => {
      state.menuError = true;
      if (state.ready) paint();
    });
    const { profile, games } = await api.loadAccount(session.userId);
    if (!profile?.is_active) {
      state.authError = 'Chưa xác nhận được quyền chơi của tài khoản.';
      state.ready = true;
      paint();
      return;
    }
    Object.assign(state, { profile, games, ready: true });
    routeChanged();
  } catch (error) {
    state.authError = friendlyError(error, 'Chưa tải được phiên đăng nhập. Vui lòng thử tải lại trang.');
    state.ready = true;
    paint();
  }
}

async function perform(action, { success, fallback = 'Thao tác chưa thực hiện được. Hãy thử lại.' } = {}) {
  if (state.busy) return false;
  const revision = identityRevision;
  state.busy = true;
  paint();
  try {
    await action();
    if (revision !== identityRevision) return false;
    await refreshGame();
    if (revision !== identityRevision) return false;
    if (success) toast(success, 'success');
    return true;
  } catch (error) {
    if (revision !== identityRevision) return false;
    toast(friendlyError(error, fallback), 'error');
    void refreshGame();
    return false;
  } finally {
    if (revision === identityRevision) {
      state.busy = false;
      paint();
    }
  }
}

function pickTicket(id) {
  const cover = state.covers.find((item) => String(item.ticket_id) === id);
  const round = state.round;
  if (!cover?.can_select || !round || state.busy) return;
  const change = async () => {
    if (await perform(() => api.changeTicket(round.id, cover.ticket_id))) navigate('#loto');
  };
  if (state.ticket) confirmAction(`Đổi sang phiếu ${twoDigits(cover.ticket_number)}?`,
    'Phiếu cũ sẽ được trả lại khi đổi thành công.', 'Đổi phiếu', change);
  else void change();
}

// Keep the same button (and focus) while a mark is being saved.
function paintMark(number) {
  if (state.route !== 'ticket' || !state.ticket) return;
  const control = app.querySelector(`[data-focus="mark-${number}"]`);
  if (!control) return;
  const selection = state.ticket.selection;
  const marked = state.markUpdates.get(number) ?? Boolean(selection.marked_numbers?.includes(number));
  const round = currentView().round;
  const latest = round.last_drawn_number === number;
  control.className = cellClass(selection.mark_mode,marked,round.drawn_numbers.includes(number),latest);
  if (selection.mark_mode === 'manual') {
    const missing = app.querySelectorAll('.ticket-cell.callable').length;
    app.querySelector('[data-mark-summary]').textContent = markSummary(selection.mark_mode, missing);
  }
  control.setAttribute('aria-busy',String(state.markUpdates.has(number)));
  control.setAttribute('aria-pressed',String(marked));
  if (marked && !control.querySelector('svg')) {
    control.insertAdjacentHTML('beforeend',icon('check'));
    createIcons({icons:{Check},root:control});
  } else if (!marked) control.querySelector('svg')?.remove();
}

async function toggleNumber(number, control) {
  const selection = state.ticket?.selection;
  const marked = selection?.marked_numbers?.includes(number);
  if (!['manual', 'blind'].includes(selection?.mark_mode) || state.markUpdates.has(number)) return;
  if (!currentView().round?.drawn_numbers.includes(number)) {
    if (selection.mark_mode === 'blind') {
      drawAnnouncer.textContent = `Số ${number} chưa được gọi.`;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const animation = control.animate([{ backgroundColor: '#ef7567' }, { backgroundColor: '#ffe2d9' }, {}], { duration: 450 });
      void animation.finished.catch(() => {});
    }
    return;
  }
  const pending = state.markUpdates;
  pending.set(number,!marked);
  paintMark(number);
  try {
    const result = await api.markCell(selection.id, number, !marked);
    if (state.markUpdates !== pending) return;
    const row = Array.isArray(result) ? result[0] : result;
    if (row?.id !== selection.id || !Array.isArray(row.marked_numbers)) {
      await refreshGame();
      return;
    }
    markRevision++;
    applyMark(state.ticket.selection, number, row.marked_numbers.includes(number));
  } catch (error) {
    if (state.markUpdates === pending) {
      toast(friendlyError(error, 'Chưa đánh dấu được số này.'), 'error');
      queueRefresh(0);
    }
  } finally {
    pending.delete(number);
    if (pending === state.markUpdates && state.route === 'ticket') {
      paintMark(number);
      previousMarkup = '';
    }
  }
}

async function sendReaction(index) {
  const { round, ticket } = state;
  if (round?.status !== 'playing' || state.permission?.can_send_reactions !== true
    || !ticket || !reactionsRemaining(ticket) || state.reactionSending) return;
  const revision = identityRevision;
  state.reactionSending = true;
  hideDialog();
  paint();
  try {
    const reaction = await api.sendReaction(round.id, index);
    if (revision === identityRevision && state.round?.id === round.id) {
      receiveBroadcast('reaction', reaction);
      await refreshGame();
    }
  } catch (error) {
    if (revision === identityRevision && state.round?.id === round.id) {
      toast(friendlyError(error, 'Chưa gửi được cảm xúc. Hãy kiểm tra kết nối.'), 'error');
      await refreshGame();
    }
  } finally {
    if (revision === identityRevision) {
      state.reactionSending = false;
      paint();
    }
  }
}

const roundConfirmations = {
  start: ['Bắt đầu ván?', 'Sau khi bắt đầu, người chơi sẽ không đổi được phiếu.', 'Bắt đầu'],
  finish: ['Kết thúc ván?', 'Hệ thống sẽ dừng gọi số và giữ kết quả hiện tại.', 'Kết thúc'],
  cancel: ['Hủy ván?', 'Người chơi sẽ không thể tham gia ván này.', 'Hủy ván'],
};

document.addEventListener('click', (event) => {
  const control = event.target.closest('[data-action]');
  if (!control || control.disabled) return;
  const { action, id, tab, mode, roundAction, number } = control.dataset;
  if (action === 'close-dialog') { hideDialog(); return; }
  if (action === 'confirm') {
    const proceed = confirmation;
    hideDialog();
    if (proceed) void proceed();
    return;
  }
  if (!state.profile) return;
  switch (action) {
    case 'logout':
      void signOut().catch(() => toast('Chưa đăng xuất được. Hãy thử lại.', 'error'));
      break;
    case 'refresh':
      void refreshGame();
      break;
    case 'retry-menu':
      state.menuError = false;
      paint();
      refreshMenu();
      break;
    case 'retry-history':
      state.historyError = '';
      state.historyReady = false;
      paint();
      void refreshHistory();
      break;
    case 'filter-open':
    case 'filter-all':
      state.availableOnly = action === 'filter-open';
      paint();
      break;
    case 'open-ticket':
      if (state.ticket) navigate('#loto/phieu');
      break;
    case 'pick-ticket':
      pickTicket(id);
      break;
    case 'revoke-ticket': {
      const round = state.round;
      if (!isAdmin() || round?.status !== 'waiting' || state.busy) return;
      const holder = state.board.find((entry) => String(entry.selection_id) === id);
      if (!holder?.can_revoke) return;
      confirmAction(`Thu hồi phiếu ${twoDigits(holder.ticket_number)} của ${holder.display_name}?`,
        'Người này sẽ rời ván và bị khóa quyền chọn phiếu. Bạn có thể cấp lại quyền trong Quản trị tài khoản.',
        'Thu hồi và khóa quyền', () => perform(() => api.revokeParticipantTicket(round.id, holder.selection_id), {
          success: 'Đã thu hồi phiếu và khóa quyền chọn.',
          fallback: 'Chưa thu hồi được phiếu. Hãy thử lại.',
        }), true);
      break;
    }
    case 'ticket-options':
      if (state.ticket) openDialog(ticketOptions(currentView()));
      break;
    case 'open-audio':
      previousAudioMarkup = audioOptions(state);
      openDialog(previousAudioMarkup);
      break;
    case 'toggle-number-audio':
      void toggleRoundAudio();
      break;
    case 'toggle-background-music':
      togglePersonalMusic();
      break;
    case 'toggle-round-music':
      if (isAdmin() && state.round) void perform(() => api.setBackgroundMusic(state.round.id,
        !state.round.background_music_enabled), { success: state.round.background_music_enabled ? 'Đã tắt nhạc nền cho ván.' : 'Đã bật nhạc nền cho ván.' });
      break;
    case 'open-reactions':
      if (state.ticket && state.round?.status === 'playing' && state.permission?.can_send_reactions === true) openDialog(reactionPicker(state));
      break;
    case 'send-reaction':
      void sendReaction(Number(control.dataset.index));
      break;
    case 'release-ticket': {
      const { round, ticket } = state;
      if (!ticket || round?.status !== 'waiting') return;
      confirmAction('Trả phiếu đang giữ?', 'Sau khi trả, người khác có thể chọn phiếu này.', 'Trả phiếu', async () => {
        if (await perform(() => api.releaseTicket(round.id, ticket.ticket_id), { success: 'Đã trả phiếu.' })) navigate('#loto', true);
      }, true);
      break;
    }
    case 'mode':
      if (!state.ticket || state.ticket.selection.mark_mode === mode) return;
      if (state.permission?.can_change_mark_mode !== true) {
        hideDialog();
        toast('Quản trị viên đã khóa quyền đổi chế độ.', 'error');
        return;
      }
      hideDialog();
      void perform(() => api.setMarkMode(state.ticket.selection.id, mode), {
        success: { auto: 'Đã bật tự động dò số.', manual: 'Đã bật chế độ gợi ý.', blind: 'Đã bật dò thủ công.' }[mode],
      });
      break;
    case 'mark':
      void toggleNumber(Number(number), control);
      break;
    case 'admin-tab':
      if (!isAdmin() || state.panel === tab) return;
      state.panel = tab;
      app.querySelector('.admin-nav')?.scrollIntoView({ block: 'nearest' });
      if (tab === 'history') void refreshHistory();
      paint();
      break;
    case 'round-action': {
      if (!isAdmin() || !state.round) return;
      const roundId = state.round.id;
      const run = () => perform(() => api.roundAction(roundId, roundAction));
      const details = roundConfirmations[roundAction];
      if (details) confirmAction(...details, run, roundAction !== 'start');
      else void run();
      break;
    }
    case 'voice-audience':
      if (isAdmin() && state.round?.voice_enabled) {
        const { id: roundId, voice_admin_only: adminOnly } = state.round;
        void perform(() => api.setVoiceAudience(roundId, !adminOnly), {
          success: adminOnly ? 'Người chơi có thể bật loa.' : 'Chỉ quản trị viên nghe tiếng gọi số.',
        });
      }
      break;
    case 'draw':
      if (isAdmin() && state.round) void perform(async () => {
        const result = await api.drawNumber(state.round.id);
        if (result?.reason === 'voice_cooldown') throw new Error('voice_cooldown');
      });
      break;

  }
});

document.addEventListener('input', (event) => {
  const field = event.target;
  if (field.matches('.ticket-search')) {
    state.ticketQuery = field.value;
    filterCatalog();
    return;
  }
  if (field.form?.dataset.form === 'new-round') {
    state.newRoundDraft[field.name] = field.type === 'checkbox' ? field.checked : field.value;
  } else if (field.form?.dataset.form === 'round-timing') {
    state.timingDraft[field.name] = field.type === 'checkbox' ? field.checked : field.value;
  }
  if (field.form?.dataset.form === 'music-volume' && field.name === 'volume') {
    state.musicVolumeDraft = Number(field.value);
    backgroundMusicAudio.volume = state.musicVolumeDraft / 100;
    field.form.querySelector('[data-music-volume-label]').textContent = `${state.musicVolumeDraft}%`;
    field.form.querySelector('[type="submit"]').disabled = state.busy
      || state.musicVolumeDraft === state.round?.background_music_volume;
  }
  if (field.dataset.draft === 'message') state.messageDraft = field.value;
});

document.addEventListener('change', (event) => {
  if (event.target.name !== 'voiceEnabled') return;
  const form = event.target.form;
  for (const fieldset of form.querySelectorAll('[data-timing]')) {
    const visible = event.target.checked === (fieldset.dataset.timing === 'voice');
    fieldset.hidden = !visible;
    fieldset.disabled = !visible;
  }
  const details = form.querySelector('[data-voice-details]');
  if (details) details.hidden = !event.target.checked;
  const audience = form.querySelector('[data-voice-audience]');
  if (audience) {
    audience.hidden = !event.target.checked;
    audience.querySelector('input').disabled = !event.target.checked;
  }
});

function voiceFields(data, round) {
  const enabled = data.has('voiceEnabled');
  const script = Object.fromEntries(voiceLines.map((line) => {
    const previous = voiceLineSettings(round, line);
    const key = line.key;
    return [key, {
      enabled: enabled ? data.has(`${key}Enabled`) : previous.enabled,
      repeats: Number(data.get(`${key}Repeats`) ?? previous.repeats),
      gap_ms: Math.round(Number(data.get(`${key}Gap`) ?? previous.gap_ms / 1000) * 1000),
    }];
  }));
  const gap = data.get('lineGap');
  script.line_gap_ms = gap == null ? (round?.voice_script?.line_gap_ms ?? 700) : Math.round(Number(gap) * 1000);
  return { enabled, script };
}

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const data = new FormData(form);
  const type = form.dataset.form;
  if (!isAdmin()) return;
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    if (type === 'new-round') {
      const title = String(data.get('title')).trim() || 'Ván Lô tô ngày Tết';
      const voice = { ...voiceFields(data), adminOnly: data.has('voiceAdminOnly') };
      if (await perform(() => api.createRound(title, Math.round(Number(data.get('speed') ?? 3.5) * 1000),
        data.has('stopOnWin'), voice),
        { success: 'Đã mở ván mới.' })) state.newRoundDraft = {};
    } else if (type === 'round-timing' && state.round) {
      const round = state.round;
      const voice = voiceFields(data, round);
      const speed = Math.round(Number(data.get('speed') ?? round.draw_interval_ms / 1000) * 1000);
      if (await perform(() => api.saveRoundVoice(round.id, { ...voice, speed }),
        { success: 'Đã lưu cài đặt gọi số.' })) {
        state.timingDraft = {};
        paint();
      }
    } else if (type === 'music-volume' && state.round) {
      const volume = Number(data.get('volume'));
      if (await perform(() => api.setBackgroundMusicVolume(state.round.id, volume),
        { success: `Đã lưu âm lượng nhạc nền ${volume}%.` })) {
        state.musicVolumeDraft = null;
        paint();
      }
    } else if (type === 'announce' && state.round) {
      const message = String(data.get('message')).trim();
      if (!message) { toast('Bạn chưa nhập thông báo.', 'error'); return; }
      if (await perform(() => api.announce(state.round.id, message), { success: 'Đã gửi thông báo.' })) {
        state.messageDraft = '';
        paint();
      }
    }
  } finally {
    button.disabled = false;
  }
});

dialog.addEventListener('close', () => {
  confirmation = null;
  if (!dialog.open && dialog.querySelector('[data-audio-options]')) {
    app.querySelector('[data-focus="audio-menu"]')?.focus({ preventScroll: true });
  }
});
dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) hideDialog();
});
function onNavigation() {
  if (state.route !== readRoute()) routeChanged({ focus: true });
}
window.addEventListener('hashchange', onNavigation);
window.addEventListener('popstate', onNavigation);
window.addEventListener('online', () => queueRefresh(0));
window.addEventListener('pageshow', event => { if (event.persisted) queueRefresh(0); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopNumberAudio();
  else queueRefresh(0);
});
// Keep the short fallback when disconnected. Presence still needs periodic updates.
setInterval(() => {
  const interval = subscribed && !state.gameError ? 12000 : 4000;
  if (!gameRequest && performance.now() - lastRoundSync >= interval) queueRefresh(0);
}, 1000);

window.addEventListener('thiep-session-expired', () => {
  identityRevision += 1;
  gameRevision += 1;
  state.profile = null;
  state.backgroundMusic = false;
  syncBackgroundMusic();
  stopRealtime();
});
void startGame();
