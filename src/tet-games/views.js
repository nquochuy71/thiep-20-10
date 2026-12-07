import { reactions } from './live-effects.js';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value = '') => String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]);
export const icon = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
export const twoDigits = (value) => value == null ? '–' : String(value).padStart(2, '0');

const roundStatuses = {
  waiting: 'Chờ bắt đầu', playing: 'Đang chơi', paused: 'Tạm dừng', finished: 'Đã kết thúc', cancelled: 'Đã hủy',
};
export const roundStatus = (round) => roundStatuses[round?.status] ?? 'Chưa mở ván';
const color = (value, fallback) => /^#[\da-f]{6}$/i.test(value ?? '') ? value : fallback;
const initials = (name) => Array.from(String(name ?? '').trim()).slice(0, 2).join('').toLocaleUpperCase('vi');
const avatar = (name, extra = '') => `<span class="avatar ${extra}" aria-hidden="true">${esc(initials(name) || 'T')}</span>`;
const mark = () => `<span class="brand-mark">${icon('dices')}</span>`;

function topBar(back, label, right = '') {
  return `<header class="top-bar"><div class="top-bar-inner">
    <a class="icon-button back-link" href="${back}" aria-label="${esc(label)}">${icon('arrow-left')}</a>
    <span class="top-brand">${mark()} Trò chơi ngày Tết</span>
    <div class="top-right">${right}</div>
  </div></header>`;
}

function logoutButton() {
  return `<button class="icon-button" type="button" data-action="logout" aria-label="Đăng xuất" title="Đăng xuất">${icon('log-out')}</button>`;
}

export function note(message, kind = '') {
  return `<div class="note ${kind}" role="${kind === 'problem' ? 'alert' : 'status'}">${icon(kind === 'problem' ? 'circle-alert' : 'info')}<p>${esc(message)}</p></div>`;
}

export function loginView(state) {
  return `<main class="login-page">
    <div class="login-top"><a class="light-link" href="/">${icon('arrow-left')} Trang chủ</a>${mark()}</div>
    <div class="login-layout">
      <section class="login-hero" aria-labelledby="page-title">
        <span class="hero-flower" aria-hidden="true">✿</span><span class="hero-flower small" aria-hidden="true">✧</span>
        <h1 id="page-title">Trò chơi<br>ngày Tết<span>.</span></h1>
        <div class="hero-ticket" aria-hidden="true">
          <span class="hero-ticket-title">LÔ TÔ</span><span class="hero-ticket-ball">60</span>
          <div class="hero-ticket-cells"><span>08</span><span>26</span><span>39</span><span>52</span></div>
        </div>
      </section>
      <section class="login-card" aria-labelledby="login-title">
        <h2 id="login-title">Đăng nhập</h2>
        <p>Dùng tài khoản do quản trị viên cấp để vào chơi.</p>
        ${state.authError ? note(state.authError, 'problem') : ''}
        <form data-form="login" class="stack-form">
          <label for="login-user">Tên đăng nhập</label>
          <input id="login-user" name="username" placeholder="Nhập tên đăng nhập" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="32" value="${esc(state.loginUser)}">
          <label for="login-password">Mật khẩu</label>
          <div class="password-wrap"><input id="login-password" name="password" type="password" placeholder="Nhập mật khẩu" autocomplete="current-password" required>
            <button type="button" class="icon-button password-eye" data-action="show-password" aria-label="Hiện mật khẩu" aria-pressed="false">${icon('eye')}</button>
          </div>
          <button class="primary-button login-submit" type="submit" ${state.loginBusy || state.configMissing ? 'disabled' : ''}>${state.loginBusy ? 'Đang đăng nhập…' : 'Đăng nhập'}${icon('arrow-right')}</button>
        </form>
      </section>
    </div>
  </main>`;
}

const gameStyles = {
  loto_60: { title: 'Lô tô 60 số', text: 'Chọn phiếu và dò số cùng mọi người.', icon: 'ticket', theme: 'loto' },
  lucky_spin: { title: 'Quay số may mắn', text: 'Vòng quay bất ngờ.', icon: 'rotate-cw', theme: 'spin' },
  bau_cua: { title: 'Bầu cua', text: 'Trò chơi dân gian ngày Tết.', icon: 'dices', theme: 'bau-cua' },
};

export function lobbyView(state) {
  const label = state.profile.role === 'admin' ? 'Quản trị viên' : 'Người chơi';
  const userName = state.profile.display_name || state.profile.username;
  return `${topBar('/', 'Trang chủ', logoutButton())}
    <main class="content lobby-page" id="view-heading" tabindex="-1">
      <section class="lobby-banner">
        <span class="lobby-flower" aria-hidden="true">✿</span>
        <div class="user-chip">${avatar(userName)} <span>${esc(label)}</span></div>
        <h1>Chào, ${esc(userName)}!</h1>
        <p>Chọn trò chơi để bắt đầu.</p>
      </section>
      <h2 class="section-title">Trò chơi</h2>
      <div class="game-list">${state.games.map((game) => {
        const design = gameStyles[game.code];
        if (!design || game.status === 'disabled') return '';
        const enabled = game.code === 'loto_60' && (game.status === 'active' || state.profile.role === 'admin');
        const body = `<span class="game-symbol">${icon(design.icon)}</span><span class="game-copy"><strong>${esc(game.name || design.title)}</strong><span>${esc(design.text)}</span></span>
          ${enabled ? `<span class="game-arrow">${icon('arrow-right')}</span>` : `<span class="pill subtle">${game.status === 'maintenance' ? 'Bảo trì' : 'Sắp mở'}</span>`}`;
        return enabled ? `<a class="game-link ${design.theme}" href="#loto">${body}</a>` : `<div class="game-link ${design.theme} locked" aria-disabled="true">${body}</div>`;
      }).join('')}</div>
    </main>`;
}

function statusPill(round) {
  return `<span class="pill status ${esc(round?.status)}"><span></span>${roundStatus(round)}</span>`;
}

function emptyState(title, text, ico = 'ticket') {
  return `<div class="empty-state"><div class="empty-icon">${icon(ico)}</div><h2>${esc(title)}</h2><p>${esc(text)}</p></div>`;
}

function drawnStrip(round, maximum = 12) {
  const all = round?.drawn_numbers ?? [];
  return all.length ? `<div class="draw-history" aria-label="Các số đã gọi">${all.slice(-maximum).reverse().map((number, index) =>
    `<span class="${index === 0 ? 'latest' : ''}">${twoDigits(number)}</span>`).join('')}</div>` : '<p class="muted">Chưa có số nào được gọi.</p>';
}

function ticketCover(cover, busy) {
  const action = cover.is_mine ? 'open-ticket' : 'pick-ticket';
  const state = cover.is_mine ? 'mine' : cover.is_taken ? 'taken' : cover.can_select ? 'available' : 'locked';
  const badge = { mine: 'Phiếu của bạn', taken: 'Đã có người chọn', available: 'Có thể chọn', locked: 'Đang khóa' }[state];
  return `<button type="button" class="cover ${state}" style="--cover-accent:${color(cover.color_hex, '#26735b')};--cover-paper:${color(cover.bg_hex, '#f6f0dd')}"
    data-action="${action}" data-id="${esc(cover.ticket_id)}" data-focus="cover-${esc(cover.ticket_id)}"
    ${busy || (!cover.is_mine && !cover.can_select) ? 'disabled' : ''} aria-label="Phiếu ${twoDigits(cover.ticket_number)} · ${esc(cover.color_name)} · ${badge}">
    <span class="cover-top"><span>Phiếu ${twoDigits(cover.ticket_number)}</span>${icon(state === 'mine' ? 'circle-check' : state === 'available' ? 'arrow-up-right' : 'lock-keyhole')}</span>
    <span class="cover-pattern" aria-hidden="true">${'<span></span>'.repeat(15)}</span>
    <span class="cover-foot"><span>${esc(cover.color_name || cover.name)}</span><small>${badge}</small></span>
  </button>`;
}

export function playerView(state) {
  const { round, ticket, permission } = state;
  if (state.route === 'ticket' && ticket && round) return liveTicket(state);
  const canPick = state.covers.some((cover) => cover.can_select);
  const hint = round?.status === 'waiting'
    ? permission?.can_pick_ticket !== true ? 'Chờ quản trị viên mở quyền chọn phiếu.'
      : ticket && canPick ? 'Chọn phiếu khác nếu bạn muốn đổi trước khi ván bắt đầu.'
        : ticket ? 'Phiếu của bạn đã sẵn sàng cho ván này.' : 'Chọn một phiếu để tham gia ván này.'
    : 'Việc chọn và đổi phiếu đã khóa.';
  return `${topBar('#', 'Menu trò chơi', logoutButton())}
    <main class="content catalog-page" id="view-heading" tabindex="-1">
      <header class="page-intro"><div><h1>Lô tô 60 số</h1><p>${round ? esc(round.title) : 'Chọn phiếu và dò số'}</p></div>${statusPill(round)}</header>
      ${state.gameError ? note(state.gameError, 'problem') : ''}
      ${!state.gameReady ? '<p class="loading" role="status">Đang tải ván chơi…</p>' : permission?.can_access === false
        ? emptyState('Chưa có quyền vào Lô tô', 'Liên hệ quản trị viên để mở quyền tham gia.', 'lock-keyhole')
        : !round ? emptyState('Chưa có ván để chơi', 'Ván mới sẽ hiện ở đây khi quản trị viên mở.')
          : `<section aria-labelledby="ticket-list-heading">
              ${ticket ? `<a href="#loto/phieu" class="own-ticket-link">${icon('ticket-check')}<span><strong>Phiếu ${twoDigits(ticket.ticket_number)} của bạn</strong><small>Mở phiếu dò số</small></span>${icon('chevron-right')}</a>` : ''}
              <div class="section-line"><h2 id="ticket-list-heading">Chọn phiếu</h2><span>${state.covers.length} phiếu</span></div>
              <p class="catalog-hint">${hint}</p>
              <div class="cover-grid">${state.covers.map((cover) => ticketCover(cover, state.busy)).join('')}</div>
            </section>`}
      ${state.gameError ? `<button type="button" class="secondary-button retry-button" data-action="refresh">${icon('rotate-cw')} Thử lại</button>` : ''}
    </main>`;
}

function liveTicket(state) {
  const { round, ticket } = state;
  const selection = ticket.selection;
  const marks = new Set(selection.marked_numbers ?? []);
  const drawn = new Set(round.drawn_numbers ?? []);
  const manual = selection.mark_mode === 'manual';
  const grid = ticket.grid;
  const canMark = manual && ['playing', 'paused', 'finished'].includes(round.status);
  const ticketColor = color(ticket.color_hex, '#277258');
  const border = color(ticket.border_hex, '#277258');
  const rows = grid.map((row, rowIndex) => `<div class="ticket-row ${rowIndex > 0 && rowIndex % 3 === 0 ? 'block-start' : ''}">${row.map((number) => {
    if (number == null) return '<span class="ticket-cell blank" aria-hidden="true"></span>';
    const marked = marks.has(number);
    const called = drawn.has(number);
    const latest = number === round.last_drawn_number;
    const classes = `ticket-cell filled${marked ? ' marked' : ''}${manual && called && !marked ? ' callable' : ''}${latest ? ' latest-cell' : ''}`;
    const body = `<span>${twoDigits(number)}</span>${marked ? icon('check') : ''}`;
    return manual ? `<button type="button" class="${classes}" data-action="mark" data-number="${number}"
      data-focus="mark-${number}" aria-pressed="${marked}" aria-label="Số ${number}${called ? '' : ', chưa gọi'}"
      ${!canMark || !called ? 'disabled' : ''}>${body}</button>` : `<span class="${classes}" aria-label="Số ${number}${marked ? ', đã đánh dấu' : ''}">${body}</span>`;
  }).join('')}</div>`).join('');
  const winning = selection.is_kinh ? 'Bạn đã Kinh!' : selection.is_waiting ? 'Bạn đang Đợi!' : '';
  const remaining = reactionsRemaining(ticket);
  return `<main class="live-page" id="view-heading" tabindex="-1" style="--ticket-accent:${ticketColor};--ticket-border:${border}">
    <header class="live-toolbar">
      <a href="#loto" class="icon-button" aria-label="Về danh sách phiếu">${icon('arrow-left')}</a>
      <div class="live-title"><strong>Phiếu ${twoDigits(ticket.ticket_number)}</strong><span>${esc(winning || roundStatus(round))}</span></div>
      <div class="current-draw"><span>Số vừa gọi</span><strong class="number-ball ${round.last_drawn_number == null ? 'undrawn' : ''}">${twoDigits(round.last_drawn_number)}</strong></div>
      <button type="button" class="icon-button live-react-button" data-action="open-reactions" data-focus="reactions" aria-haspopup="dialog"
        aria-label="Thả cảm xúc, còn ${remaining} lượt" ${round.status !== 'playing' || state.reactionSending ? 'disabled' : ''}>
        ${icon('smile-plus')}<span aria-hidden="true">${remaining}</span></button>
      <button type="button" class="icon-button options-button" data-action="ticket-options" aria-haspopup="dialog" aria-label="Tùy chọn phiếu">${icon('menu')}</button>
    </header>
    ${state.gameError ? `<div class="live-error" role="status">${icon('wifi-off')} ${esc(state.gameError)}</div>` : ''}
    <section class="ticket-paper" aria-label="Phiếu Lô tô ${twoDigits(ticket.ticket_number)}">
      <div class="ticket-grid" style="--ticket-rows:${grid.length};--ticket-cols:${grid[0].length}">${rows}</div>
    </section>
    <footer class="live-footer"><span>${manual ? 'Đánh dấu thủ công' : 'Tự động dò số'}</span><span>${round.total_drawn || 0}/60 số đã gọi</span></footer>
  </main>`;
}

export function reactionsRemaining(ticket) {
  return Math.max(0, 5 - (ticket?.selection?.reactions_used ?? 0));
}

export function reactionPicker(state) {
  const remaining = reactionsRemaining(state.ticket);
  return `<div class="dialog-head"><h2 id="dialog-title">Thả cảm xúc</h2>
    <button class="icon-button" type="button" data-action="close-dialog" aria-label="Đóng">${icon('x')}</button></div>
    <p class="reaction-limit">${remaining ? `Còn ${remaining}/5 lượt trong ván này` : 'Bạn đã dùng hết 5 lượt trong ván này.'}</p>
    <div class="reaction-picker">${reactions.map(([emoji, label], index) => `<button type="button" data-action="send-reaction"
      data-index="${index}" aria-label="${esc(label)}" ${remaining ? '' : 'disabled'}>${emoji}</button>`).join('')}</div>`;
}

export function ticketOptions(state) {
  const { round, ticket } = state;
  return `<div class="dialog-head"><h2 id="dialog-title">Phiếu ${twoDigits(ticket.ticket_number)}</h2>
    <button class="icon-button" type="button" data-action="close-dialog" aria-label="Đóng">${icon('x')}</button></div>
    <h3>Chế độ dò số</h3><div class="segmented" role="group" aria-label="Chế độ dò số">
      ${[['auto', 'Tự động'], ['manual', 'Thủ công']].map(([mode, label]) => `<button type="button" data-action="mode" data-mode="${mode}" aria-pressed="${ticket.selection.mark_mode === mode}">${label}</button>`).join('')}
    </div>
    <h3>Số đã gọi <span class="muted">${round.total_drawn || 0}/60</span></h3>${drawnStrip(round, 60)}
    <div class="dialog-actions ticket-actions"><a class="secondary-button" href="#loto" data-action="close-dialog">${icon('arrow-left')} Danh sách phiếu</a>
      ${round.status === 'waiting' ? '<button type="button" class="text-button danger" data-action="release-ticket">Trả phiếu</button>' : ''}</div>`;
}

function adminRound(state) {
  const { round, board } = state;
  if (!round || ['finished', 'cancelled'].includes(round.status)) {
    return `${round ? `<section class="panel last-round"><div class="section-line"><h2>Ván gần nhất</h2>${statusPill(round)}</div>
      <p>${esc(round.title)} · ${round.total_drawn || 0}/60 số</p>${winnerList(round)}</section>` : ''}
      <section class="panel"><h2>Mở ván mới</h2><form class="stack-form" data-form="new-round">
      <label for="new-title">Tên ván</label><input id="new-title" name="title" maxlength="80" placeholder="Ván Lô tô ngày Tết" data-focus="new-title">
      <label for="new-speed">Giây giữa hai lượt</label><input type="number" id="new-speed" name="speed" value="3.5" min="1" max="60" step="0.1" required>
      <label class="checkbox-label"><input type="checkbox" name="stopOnWin" checked> Tự dừng khi có người Kinh</label>
      <button class="primary-button" type="submit">${icon('plus')} Mở ván mới</button></form></section>`;
  }
  const waiting = round.status === 'waiting';
  const playing = round.status === 'playing';
  return `<div class="admin-round-grid">
    <section class="panel round-panel"><div class="section-line"><div><h2>${esc(round.title)}</h2><p class="muted">${esc(round.session_code)}</p></div>${statusPill(round)}</div>
      <div class="admin-ball-line"><div><span>Số vừa gọi</span><strong class="number-ball ${round.last_drawn_number == null ? 'undrawn' : ''}">${twoDigits(round.last_drawn_number)}</strong></div><div><strong>${round.total_drawn || 0}<small> / 60</small></strong><span>Số đã gọi</span></div></div>
      ${drawnStrip(round)}
      <div class="round-controls">
        ${waiting ? `<button class="primary-button" data-action="round-action" data-round-action="start" type="button" ${state.busy || !board.length ? 'disabled' : ''}>${icon('play')} Bắt đầu ván</button>` : ''}
        ${playing ? `<button class="primary-button" data-action="round-action" data-round-action="pause" type="button" ${state.busy ? 'disabled' : ''}>${icon('pause')} Tạm dừng</button>` : ''}
        ${round.status === 'paused' ? `<button class="primary-button" data-action="round-action" data-round-action="resume" type="button" ${state.busy ? 'disabled' : ''}>${icon('play')} Tiếp tục</button>` : ''}
        ${playing && !round.auto_draw_enabled ? `<button class="secondary-button" data-action="draw" type="button" ${state.busy ? 'disabled' : ''}>${icon('dices')} Quay số</button>` : ''}
        <button class="secondary-button" data-action="round-action" data-round-action="${waiting ? 'cancel' : 'finish'}" type="button" ${state.busy ? 'disabled' : ''}>${waiting ? 'Hủy ván' : 'Kết thúc'}</button>
      </div>
      ${waiting && !board.length ? '<p class="muted control-hint">Cần ít nhất một người chọn phiếu để bắt đầu.</p>' : ''}
    </section>
    <section class="panel round-settings"><h2>Cài đặt quay số</h2>
      <form data-form="speed" class="speed-form"><label for="round-speed">Giây giữa hai lượt</label><div>
      <input type="number" id="round-speed" name="speed" value="${esc(state.speedDraft ?? round.draw_interval_ms / 1000)}" data-draft="speed" data-focus="round-speed" min="1" max="60" step="0.1" required>
      <button class="secondary-button" type="submit">Lưu</button></div></form>
      <div class="toggle-row"><span>Quay tự động</span><button class="switch" type="button" role="switch" aria-checked="${round.auto_draw_enabled}" aria-label="Quay tự động" data-action="round-action" data-round-action="${round.auto_draw_enabled ? 'auto_off' : 'auto_on'}" ${state.busy ? 'disabled' : ''}></button></div>
      ${waiting ? `<div class="toggle-row"><span>Cho phép đồng hạng</span><button class="switch" type="button" role="switch" aria-checked="${round.allow_multiple_winners !== false}" aria-label="Cho phép đồng hạng" data-action="round-action" data-round-action="${round.allow_multiple_winners !== false ? 'disallow_multiple_winners' : 'allow_multiple_winners'}" ${state.busy ? 'disabled' : ''}></button></div>` : ''}
    </section>
  </div>
  <section class="panel board-panel"><div class="section-line"><h2>Người đã chọn phiếu</h2><span class="pill subtle">${board.length}/20</span></div>
    ${board.length ? `<ul class="board-list">${board.map((player) => `<li>${avatar(player.display_name)}<strong>${esc(player.display_name)}</strong><span>Phiếu ${twoDigits(player.ticket_number)}</span>
      ${player.is_kinh ? '<span class="pill win">Kinh</span>' : player.is_waiting ? '<span class="pill wait">Đợi</span>' : ''}</li>`).join('')}</ul>` : '<p class="muted">Chưa có người chọn phiếu.</p>'}
  </section>`;
}

function winnerList(round) {
  return Array.isArray(round.winner_summary) && round.winner_summary.length
    ? `<p class="winner-line">${icon('trophy')} ${round.winner_summary.map((winner) => esc(winner.display_name)).join(', ')}</p>` : '';
}

function adminPlayers(state) {
  return `<section class="panel player-panel"><div class="section-line"><div><h2>Tài khoản người chơi</h2><p class="muted">Mở quyền chọn phiếu cho từng người.</p></div>
    <button class="primary-button small-button" data-action="new-player" type="button">${icon('plus')} <span>Thêm</span></button></div>
    ${state.peopleError ? note(state.peopleError, 'problem') : ''}
    ${!state.peopleReady ? '<p role="status" class="loading">Đang tải tài khoản…</p>' : ''}
    ${state.peopleReady && !state.players.length ? emptyState('Chưa có người chơi', 'Bấm Thêm để tạo tài khoản đầu tiên.', 'users-round') : ''}
    ${state.players.length ? `<label class="search-field" for="people-search">${icon('search')}
      <input type="search" id="people-search" data-draft="search" data-focus="people-search" value="${esc(state.search)}" placeholder="Tìm tên người chơi" aria-label="Tìm tên người chơi"></label>
      <ul class="people-list">${state.players.map((player) => `<li class="person" data-search="${esc(`${player.display_name} ${player.username}`.toLocaleLowerCase('vi'))}"
        ${state.search && !`${player.display_name} ${player.username}`.toLocaleLowerCase('vi').includes(state.search.toLocaleLowerCase('vi')) ? 'hidden' : ''}>
        <div class="person-head">${avatar(player.display_name)}<div><strong>${esc(player.display_name)}</strong><small>@${esc(player.username)}</small></div>
        <button class="text-button ${player.is_active ? 'danger' : ''}" type="button" data-action="player-active" data-player="${esc(player.id)}" data-focus="active-${esc(player.id)}" ${state.busy ? 'disabled' : ''}>${player.is_active ? 'Khóa tài khoản' : 'Mở tài khoản'}</button></div>
        <div class="person-access"><div class="toggle-row"><span>Vào Lô tô</span><button class="switch" type="button" role="switch" aria-label="Cho phép ${esc(player.display_name)} vào Lô tô" aria-checked="${player.can_access}" data-action="permission" data-player="${esc(player.id)}" data-permission="access" data-focus="access-${esc(player.id)}" ${state.busy || !player.is_active ? 'disabled' : ''}></button></div>
        <div class="toggle-row"><span>Chọn phiếu</span><button class="switch" type="button" role="switch" aria-label="Cho phép ${esc(player.display_name)} chọn phiếu" aria-checked="${player.can_pick_ticket}" data-action="permission" data-player="${esc(player.id)}" data-permission="pick" data-focus="pick-${esc(player.id)}" ${state.busy || !player.can_access || !player.is_active ? 'disabled' : ''}></button></div></div>
      </li>`).join('')}</ul>` : ''}
  </section>`;
}

function adminMessages(state) {
  const enabled = state.round && !['finished', 'cancelled'].includes(state.round.status);
  return `<section class="panel"><h2>Gửi thông báo</h2><p class="muted">Thông báo sẽ hiện trên màn hình của người chơi trong ván.</p>
    ${enabled ? `<form class="stack-form" data-form="announce"><label for="announce-message">Nội dung</label>
      <textarea id="announce-message" name="message" maxlength="300" rows="3" required data-draft="message" data-focus="announce-message" placeholder="Nhập thông báo…">${esc(state.messageDraft)}</textarea>
      <button class="primary-button" type="submit">${icon('send')} Gửi thông báo</button></form>` : '<p>Hãy mở ván để gửi thông báo.</p>'}
  </section>`;
}

export function adminView(state) {
  const tabs = [['round', 'layout-dashboard', 'Ván chơi'], ['players', 'users-round', 'Người chơi'], ['messages', 'bell', 'Thông báo']];
  return `${topBar('#', 'Menu trò chơi', logoutButton())}
    <main class="content admin-page" id="view-heading" tabindex="-1"><header class="page-intro"><div>
      <h1>Quản trị Lô tô</h1><p>Điều hành ván Lô tô 60 số</p></div></header>
      <nav class="admin-nav" aria-label="Quản trị Lô tô">${tabs.map(([id, ico, label]) =>
        `<button type="button" data-action="admin-tab" data-tab="${id}" data-focus="tab-${id}" aria-current="${state.panel === id ? 'page' : 'false'}">${icon(ico)} ${label}</button>`).join('')}</nav>
      ${state.gameError ? note(state.gameError, 'problem') : ''}
      ${state.panel === 'players' ? adminPlayers(state) : state.panel === 'messages' ? adminMessages(state)
        : state.gameReady ? adminRound(state) : '<p class="loading" role="status">Đang tải ván chơi…</p>'}
    </main>`;
}

export function playerForm() {
  return `<div class="dialog-head"><h2 id="dialog-title">Thêm người chơi</h2><button class="icon-button" type="button" data-action="close-dialog" aria-label="Đóng">${icon('x')}</button></div>
    <form class="stack-form" data-form="create-player">
      <label for="player-display">Tên hiển thị</label><input id="player-display" name="displayName" maxlength="80" required autocomplete="off">
      <label for="player-username">Tên đăng nhập</label><input id="player-username" name="username" minlength="3" maxlength="32" autocapitalize="none" spellcheck="false" autocomplete="off" required aria-describedby="username-hint">
      <small id="username-hint" class="muted">Dùng chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.</small>
      <label for="player-password">Mật khẩu</label><div class="password-wrap"><input id="player-password" name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required>
        <button type="button" class="icon-button password-eye" data-action="show-password" aria-label="Hiện mật khẩu" aria-pressed="false">${icon('eye')}</button></div>
      <small class="muted">Ít nhất 12 ký tự.</small><p class="form-error" role="alert" hidden></p>
      <button class="primary-button" type="submit">${icon('plus')} Tạo tài khoản</button>
    </form>`;
}
