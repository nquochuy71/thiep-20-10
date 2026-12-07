import {
  createIcons, ArrowLeft, ArrowRight, ArrowUpRight, Bell, Check, ChevronRight, CircleAlert, CircleCheck,
  Dices, Eye, EyeOff, Info, LayoutDashboard, LockKeyhole, LogOut, Menu, Pause, Play, Plus, RotateCw,
  Search, Send, SmilePlus, Ticket, TicketCheck, Trophy, UsersRound, WifiOff, X,
} from 'lucide';
import * as api from './api.js';
import {
  adminView, esc, icon, lobbyView, loginView, playerForm, playerView, reactionPicker,
  reactionsRemaining, ticketOptions, twoDigits,
} from './views.js';
import { celebrateRound, dropReaction } from './live-effects.js';
import './style.css';

const icons = {
  ArrowLeft, ArrowRight, ArrowUpRight, Bell, Check, ChevronRight, CircleAlert, CircleCheck, Dices, Eye,
  EyeOff, Info, LayoutDashboard, LockKeyhole, LogOut, Menu, Pause, Play, Plus, RotateCw, Search, Send, SmilePlus,
  Ticket, TicketCheck, Trophy, UsersRound, WifiOff, X,
};
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toasts = document.querySelector('#toasts');
const drawAnnouncer = document.querySelector('#draw-announcer');
const liveEffects = document.querySelector('#live-effects');

const state = {
  ready: false, profile: null, games: [], configMissing: !api.supabase,
  loginUser: '', loginBusy: false, authError: '', route: 'lobby', panel: 'round',
  busy: false, gameReady: false, peopleReady: false, gameError: '', peopleError: '',
  round: null, permission: null, covers: [], ticket: null, board: [], waitingHints: [], players: [],
  reactionSending: false,
  speedDraft: null, messageDraft: '', search: '', markUpdates: new Set(),
};

let previousMarkup = '';
let identityRevision = 0;
let gameRevision = 0;
let gameRequest = null;
let refreshAgain = false;
let refreshTimer;
let peopleRequest = null;
let realtimeChannel = null;
let broadcastChannel = null;
let realtimeKey = '';
let realtimeVersion = 0;
const seenBroadcasts = new Set();
let confirmation = null;

const isAdmin = () => state.profile?.role === 'admin';
const lotoGame = () => state.games.find((game) => game.code === 'loto_60');
const inGame = () => state.profile && state.route !== 'lobby';

function paint() {
  if (!state.ready) return;
  const markup = !state.profile ? loginView(state) : state.route === 'lobby' ? lobbyView(state)
    : isAdmin() ? adminView(state) : playerView(state);
  if (markup === previousMarkup) return;

  const active = document.activeElement;
  const focusKey = app.contains(active) ? active?.dataset.focus : null;
  const selection = focusKey && typeof active.selectionStart === 'number'
    ? [active.selectionStart, active.selectionEnd] : null;
  previousMarkup = markup;
  app.innerHTML = markup;
  const live = Boolean(app.querySelector('.live-page'));
  document.body.classList.toggle('live-view', live);
  liveEffects.hidden = !live;
  if (!live) liveEffects.replaceChildren();
  createIcons({ icons, root: app });
  if (focusKey) {
    const replacement = app.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`);
    replacement?.focus({ preventScroll: true });
    if (replacement && selection && typeof replacement.setSelectionRange === 'function') {
      replacement.setSelectionRange(...selection);
    }
  }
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
  if (/already selected|unique|duplicate|ticket limit|23505/.test(message)) return 'Phiếu vừa có người chọn hoặc bạn đã có phiếu. Danh sách đã được cập nhật.';
  if (/selection is locked|access required|42501/.test(message)) return 'Bạn chưa có quyền thực hiện. Hãy kiểm tra lại với quản trị viên.';
  if (/locked once|when play starts|switching is disabled|session is closed/.test(message)) return 'Thao tác này đã khóa theo trạng thái ván.';
  if (/not been drawn|manual marking/.test(message)) return 'Chỉ đánh dấu thủ công những số đã được gọi.';
  if (message.includes('reaction_limit')) return 'Bạn đã dùng hết 5 lượt thả cảm xúc trong ván này.';
  if (message.includes('round_not_playing')) return 'Bạn có thể thả cảm xúc khi ván đang chơi.';
  if (message.includes('reaction_not_allowed')) return 'Hãy chọn phiếu để tham gia thả cảm xúc.';
  if (/username_taken/.test(message)) return 'Tên đăng nhập này đã được dùng.';
  if (/weak_password|invalid_password_length/.test(message)) return 'Hãy dùng mật khẩu mạnh có ít nhất 12 ký tự.';
  if (/invalid_account|email_address_invalid/.test(message)) return 'Tên đăng nhập hoặc tên hiển thị chưa hợp lệ.';
  if (/invalid login credentials|invalid_credentials/.test(message)) return 'Tên đăng nhập hoặc mật khẩu chưa đúng.';
  if (/failed to fetch|network|fetcherror/.test(message)) return 'Mất kết nối. Hãy kiểm tra mạng và thử lại.';
  return fallback;
}

function hideDialog() {
  if (dialog.open) dialog.close();
}

function openDialog(markup) {
  dialog.innerHTML = markup;
  createIcons({ icons, root: dialog });
  if (!dialog.open) dialog.showModal();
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

  if (kind === 'reaction' && !liveEffects.hidden && Number.isInteger(payload.index)) {
    dropReaction(liveEffects, payload.index);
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

  const refresh = () => queueRefresh();
  // Include a unique topic because Supabase removes the previous channel asynchronously.
  let channel = api.supabase.channel(`tet-loto-ui-${++realtimeVersion}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'loto_sessions' }, refresh)
    .on('postgres_changes', {
      event: '*', schema: 'public', table: 'user_game_permissions',
      ...(isAdmin() ? {} : { filter: `user_id=eq.${state.profile.id}` }),
    }, () => {
      refresh();
      if (isAdmin() && state.panel === 'players') void refreshPlayers();
    });
  if (state.round) {
    const roundId = state.round.id;
    const filter = `session_id=eq.${roundId}`;
    channel = channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'loto_events', filter }, ({ new: event }) => {
      if (event.event_type === 'ticket_selected' || event.event_type === 'ticket_released') refresh();
    });
    if (!isAdmin()) {
      channel = channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'loto_session_tickets', filter }, refresh);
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
    if (status === 'SUBSCRIBED' && realtimeKey === key) refresh();
  });
}

function queueRefresh(delay = 110) {
  if (!inGame()) return;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void refreshGame(), delay);
}

function reactToSnapshot(snapshot) {
  const { round, waitingHints } = snapshot;
  const previous = state.round;
  if (!round || previous?.id !== round.id || !state.gameReady) return;
  if (previous.total_drawn < round.total_drawn && round.last_drawn_number != null) {
    drawAnnouncer.textContent = `Số vừa gọi: ${round.last_drawn_number}`;
  }
  const alreadyWon = new Set(previous.winner_summary?.map((winner) => winner.ticket_id));
  const winners = (round.winner_summary ?? []).filter((winner) => !alreadyWon.has(winner.ticket_id));
  if (winners.length) {
    const me = winners.some((winner) => winner.user_id === state.profile.id);
    const names = winners.slice(0, 3).map((winner) => winner.display_name).filter(Boolean);
    if (me) {
      hideDialog();
      toast('Chúc mừng! Bạn đã Kinh!', 'win');
    } else {
      const suffix = winners.length > 3 ? ` và ${winners.length - 3} người khác` : '';
      toast(names.length ? `${names.join(', ')}${suffix} đã Kinh!` : 'Đã có người Kinh!', 'win');
    }
    if (!liveEffects.hidden) celebrateRound(liveEffects, me);
    return;
  }

  const previousHints = new Map(state.waitingHints.map((hint) => [hint.ticket_id, hint.groups.join(', ')]));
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
  const revision = gameRevision;
  gameRequest = (async () => {
    do {
      refreshAgain = false;
      try {
        const snapshot = await api.loadRound({
          isAdmin: isAdmin(), profileId: state.profile.id, gameId: lotoGame()?.id, previousRound: state.round?.id,
        });
        if (!inGame() || revision !== gameRevision) return;
        if (state.round?.id !== snapshot.round?.id) {
          state.speedDraft = null;
          seenBroadcasts.clear();
          liveEffects.replaceChildren();
        }
        reactToSnapshot(snapshot);
        Object.assign(state, snapshot, { gameReady: true, gameError: '' });
        if (state.route === 'ticket' && !state.ticket) {
          history.replaceState(null, '', '#loto');
          state.route = 'loto';
          hideDialog();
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

function refreshPlayers() {
  if (!isAdmin() || !lotoGame()) return Promise.resolve();
  if (peopleRequest) return peopleRequest;
  const revision = identityRevision;
  peopleRequest = (async () => {
    try {
      const players = await api.loadPlayers(lotoGame().id);
      if (revision !== identityRevision) return;
      Object.assign(state, { players, peopleReady: true, peopleError: '' });
    } catch (error) {
      if (revision !== identityRevision) return;
      state.peopleError = friendlyError(error, 'Chưa tải được danh sách người chơi.');
    }
    paint();
  })().finally(() => { peopleRequest = null; });
  return peopleRequest;
}

function readRoute() {
  if (location.hash === '#loto/phieu' && !isAdmin()) return 'ticket';
  return location.hash === '#loto' || location.hash === '#loto/phieu' ? 'loto' : 'lobby';
}

function routeChanged({ focus = false } = {}) {
  if (!state.profile) return;
  const previous = state.route;
  state.route = readRoute();
  if (previous !== state.route) {
    hideDialog();
    window.scrollTo(0, 0);
  }
  if (inGame()) {
    watchRound();
    void refreshGame();
  } else {
    gameRevision += 1;
    clearTimeout(refreshTimer);
    stopRealtime();
    seenBroadcasts.clear();
    state.waitingHints = [];
    state.round = null;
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

async function adoptSession(session) {
  if (session && state.profile?.id === session.user.id) return;
  const revision = ++identityRevision;
  gameRevision += 1;
  clearTimeout(refreshTimer);
  stopRealtime();
  seenBroadcasts.clear();
  liveEffects.replaceChildren();
  hideDialog();
  toasts.replaceChildren();
  drawAnnouncer.textContent = '';
  Object.assign(state, {
    profile: null, games: [], route: 'lobby', panel: 'round', busy: false,
    gameReady: false, gameError: '', peopleReady: false, peopleError: '',
    round: null, permission: null, covers: [], ticket: null, board: [], waitingHints: [], players: [], reactionSending: false,
    speedDraft: null, messageDraft: '', search: '', markUpdates: new Set(),
  });
  try {
    if (session) {
      const { profile, games } = await api.loadAccount(session.user.id);
      if (revision !== identityRevision) return;
      if (!profile?.is_active) {
        state.authError = 'Tài khoản chưa được mở. Vui lòng liên hệ quản trị viên.';
        void api.supabase.auth.signOut({ scope: 'local' });
      } else {
        Object.assign(state, { profile, games, authError: '', loginUser: '' });
      }
    }
  } catch (error) {
    if (revision === identityRevision) state.authError = friendlyError(error, 'Chưa tải được tài khoản. Vui lòng thử lại.');
  } finally {
    if (revision === identityRevision) {
      state.ready = true;
      if (state.profile) routeChanged();
      else paint();
    }
  }
}

async function perform(action, { success, fallback = 'Thao tác chưa thực hiện được. Hãy thử lại.', people = false } = {}) {
  if (state.busy) return false;
  const revision = identityRevision;
  state.busy = true;
  paint();
  try {
    await action();
    if (revision !== identityRevision) return false;
    if (people) await refreshPlayers();
    else await refreshGame();
    if (revision !== identityRevision) return false;
    if (success) toast(success, 'success');
    return true;
  } catch (error) {
    if (revision !== identityRevision) return false;
    toast(friendlyError(error, fallback), 'error');
    if (!people) void refreshGame();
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
    if (await perform(() => api.changeTicket(round.id, cover.ticket_id))) navigate('#loto/phieu');
  };
  if (state.ticket) confirmAction(`Đổi sang phiếu ${twoDigits(cover.ticket_number)}?`,
    'Phiếu cũ sẽ được trả lại khi đổi thành công.', 'Đổi phiếu', change);
  else void change();
}

async function toggleNumber(number) {
  const selection = state.ticket?.selection;
  const marked = selection?.marked_numbers?.includes(number);
  if (selection?.mark_mode !== 'manual' || state.markUpdates.has(number) || !state.round?.drawn_numbers.includes(number)) return;
  const pending = state.markUpdates;
  pending.add(number);
  try {
    await api.markCell(selection.id, number, !marked);
    await refreshGame();
  } catch (error) {
    if (state.markUpdates === pending) toast(friendlyError(error, 'Chưa đánh dấu được số này.'), 'error');
  } finally {
    pending.delete(number);
  }
}

async function sendReaction(index) {
  const { round, ticket } = state;
  if (round?.status !== 'playing' || !ticket || !reactionsRemaining(ticket) || state.reactionSending) return;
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
  const { action, id, tab, mode, roundAction, player, permission, number } = control.dataset;
  if (action === 'show-password') {
    const field = control.closest('.password-wrap').querySelector('input');
    field.type = field.type === 'password' ? 'text' : 'password';
    const visible = field.type === 'text';
    control.setAttribute('aria-pressed', String(visible));
    control.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    control.innerHTML = icon(visible ? 'eye-off' : 'eye');
    createIcons({ icons, root: control });
    return;
  }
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
      history.replaceState(null, '', location.pathname);
      void api.supabase.auth.signOut({ scope: 'local' }).then(({ error }) => {
        if (error) toast('Chưa đăng xuất được. Hãy thử lại.', 'error');
        else if (state.profile) void adoptSession(null);
      });
      break;
    case 'refresh':
      void refreshGame();
      break;
    case 'open-ticket':
      if (state.ticket) navigate('#loto/phieu');
      break;
    case 'pick-ticket':
      pickTicket(id);
      break;
    case 'ticket-options':
      if (state.ticket) openDialog(ticketOptions(state));
      break;
    case 'open-reactions':
      if (state.ticket && state.round?.status === 'playing') openDialog(reactionPicker(state));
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
      hideDialog();
      void perform(() => api.setMarkMode(state.ticket.selection.id, mode), {
        success: mode === 'manual' ? 'Đã bật đánh dấu thủ công.' : 'Đã bật tự động dò số.',
      });
      break;
    case 'mark':
      void toggleNumber(Number(number));
      break;
    case 'admin-tab':
      if (!isAdmin() || state.panel === tab) return;
      state.panel = tab;
      if (tab === 'players') void refreshPlayers();
      paint();
      break;
    case 'new-player':
      if (isAdmin()) openDialog(playerForm());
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
    case 'draw':
      if (isAdmin() && state.round) void perform(() => api.drawNumber(state.round.id));
      break;
    case 'permission': {
      const current = state.players.find((user) => user.id === player);
      if (!isAdmin() || !current) return;
      const access = permission === 'access' ? !current.can_access : current.can_access;
      const pick = permission === 'pick' ? !current.can_pick_ticket : access && current.can_pick_ticket;
      void perform(() => api.setPlayerPermission(current.id, access, pick), { people: true, success: 'Đã cập nhật quyền.' });
      break;
    }
    case 'player-active': {
      const current = state.players.find((user) => user.id === player);
      if (!isAdmin() || !current) return;
      const run = () => perform(() => api.setPlayerActive(current.id, !current.is_active), { people: true, success: 'Đã cập nhật tài khoản.' });
      if (current.is_active) confirmAction(`Khóa ${current.display_name}?`, 'Người này sẽ mất quyền vào trò chơi.', 'Khóa tài khoản', run, true);
      else void run();
      break;
    }
  }
});

document.addEventListener('input', (event) => {
  const field = event.target;
  if (field.dataset.draft === 'speed') state.speedDraft = field.value;
  if (field.dataset.draft === 'message') state.messageDraft = field.value;
  if (field.dataset.draft === 'search') {
    state.search = field.value;
    const term = state.search.toLocaleLowerCase('vi');
    app.querySelectorAll('[data-search]').forEach((row) => { row.hidden = !row.dataset.search.includes(term); });
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const data = new FormData(form);
  const type = form.dataset.form;
  if (type === 'login') {
    if (state.loginBusy || !api.supabase) return;
    const username = String(data.get('username')).trim().toLowerCase();
    const password = String(data.get('password'));
    Object.assign(state, { loginUser: username, loginBusy: true, authError: '' });
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
      Object.assign(state, { loginBusy: false, authError: 'Kiểm tra lại tên đăng nhập được cấp.' });
      paint();
      return;
    }
    paint();
    try {
      const session = await api.signIn(username, password);
      history.replaceState(null, '', location.pathname);
      await adoptSession(session);
    } catch (error) {
      state.authError = friendlyError(error, 'Đăng nhập chưa thành công. Vui lòng thử lại.');
    } finally {
      state.loginBusy = false;
      paint();
    }
    return;
  }
  if (!isAdmin()) return;
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    if (type === 'create-player') {
      const errorLine = form.querySelector('.form-error');
      errorLine.hidden = true;
      try {
        const user = await api.createPlayer({ username: String(data.get('username')).trim(),
          displayName: String(data.get('displayName')).trim(), password: String(data.get('password')) });
        form.reset();
        hideDialog();
        toast(`Đã tạo @${user.username}. Bạn có thể mở quyền chọn phiếu.`, 'success');
        await refreshPlayers();
      } catch (error) {
        errorLine.textContent = friendlyError(error, 'Chưa tạo được tài khoản. Hãy thử lại.');
        errorLine.hidden = false;
      }
    } else if (type === 'new-round') {
      const title = String(data.get('title')).trim() || 'Ván Lô tô ngày Tết';
      await perform(() => api.createRound(title, Math.round(Number(data.get('speed')) * 1000), data.has('stopOnWin')),
        { success: 'Đã mở ván mới.' });
    } else if (type === 'speed' && state.round) {
      const speed = Math.round(Number(data.get('speed')) * 1000);
      if (await perform(() => api.roundAction(state.round.id, 'set_speed', speed), { success: 'Đã lưu tốc độ.' })) {
        state.speedDraft = null;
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

dialog.addEventListener('close', () => { confirmation = null; });
dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) hideDialog();
});
window.addEventListener('hashchange', () => routeChanged({ focus: true }));
window.addEventListener('popstate', () => routeChanged({ focus: true }));
window.addEventListener('online', () => queueRefresh(0));
document.addEventListener('visibilitychange', () => { if (!document.hidden) queueRefresh(0); });
setInterval(() => { if (!document.hidden && inGame()) queueRefresh(0); }, 4000);

if (api.supabase) {
  api.supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED' || state.loginBusy) return;
    setTimeout(() => { if (!state.loginBusy) void adoptSession(session); }, 0);
  });
  api.supabase.auth.getSession().then(({ data, error }) => {
    if (error) state.authError = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    return adoptSession(data.session);
  }).catch(() => {
    state.authError = 'Chưa đọc được phiên đăng nhập.';
    void adoptSession(null);
  });
} else {
  Object.assign(state, { ready: true, authError: 'Website chưa được cấu hình kết nối trò chơi.' });
  paint();
}
