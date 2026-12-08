import { reactions } from './live-effects.js';
import { canPlayRoundVoice } from './number-audio.js';
import { voiceLines, voiceLineSettings } from './voice-script.js';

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
        <h1 id="page-title">Không gian<br>ngày Tết<span>.</span></h1>
        <div class="hero-ticket" aria-hidden="true">
          <span class="hero-ticket-title">LÔ TÔ</span><span class="hero-ticket-ball">50</span>
          <div class="hero-ticket-cells"><span>08</span><span>26</span><span>39</span><span>42</span></div>
        </div>
      </section>
      <section class="login-card" aria-labelledby="login-title">
        <h2 id="login-title">Đăng nhập</h2>
        <p>Dùng tài khoản do quản trị viên cấp để tiếp tục.</p>
        ${state.authError ? note(state.authError, 'problem') : ''}
        <form method="post" data-form="login" class="stack-form">
          <label for="login-user">Tên đăng nhập</label>
          <input id="login-user" name="username" placeholder="Nhập tên đăng nhập" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="32" value="${esc(state.loginUser)}">
          <label for="login-password">Mật khẩu</label>
          <div class="password-wrap"><input id="login-password" name="password" type="password" placeholder="Nhập mật khẩu" autocomplete="current-password" required>
            <button type="button" class="icon-button password-eye" data-action="show-password" aria-label="Hiện mật khẩu" aria-pressed="false">${icon('eye')}</button>
          </div>
          <label class="checkbox-label"><input type="checkbox" name="remember" ${state.remember ? 'checked' : ''}> Ghi nhớ trên thiết bị này trong 7 ngày</label>
          <button class="primary-button login-submit" type="submit" ${state.loginBusy || state.configMissing ? 'disabled' : ''}>${state.loginBusy ? 'Đang đăng nhập…' : 'Đăng nhập'}${icon('arrow-right')}</button>
        </form>
      </section>
    </div>
  </main>`;
}

const gameStyles = {
  loto_60: { title: 'Lô tô 50 số', text: 'Chọn phiếu và dò số cùng mọi người.', icon: 'ticket', theme: 'loto' },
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
  if (state.route === 'history') return `${topBar('#loto', 'Về phòng chờ', logoutButton())}
    <main class="content" id="view-heading" tabindex="-1"><header class="page-intro"><div><h1>Lịch sử Lô tô</h1><p>Tối đa 20 ván từ ngày bạn có tài khoản</p></div></header>${historyView(state)}</main>`;
  if (state.route !== 'catalog') return waitingRoom(state);
  const canPick = state.covers.some((cover) => cover.can_select);
  const hint = round?.status === 'waiting'
    ? permission?.can_pick_ticket !== true ? 'Chờ quản trị viên mở quyền chọn phiếu.'
      : ticket && canPick ? 'Chọn phiếu khác nếu bạn muốn đổi trước khi ván bắt đầu.'
        : ticket ? 'Phiếu của bạn đã sẵn sàng cho ván này.' : 'Chọn một phiếu để tham gia ván này.'
    : 'Việc chọn và đổi phiếu đã khóa.';
  return `${topBar('#loto', 'Về phòng chờ', logoutButton())}
    <main class="content catalog-page" id="view-heading" tabindex="-1">
      <header class="page-intro"><div><h1>Lô tô 50 số</h1><p>${round ? esc(round.title) : 'Chọn phiếu và dò số'}</p></div>${statusPill(round)}</header>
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

const localTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const winRate = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
const timeLabel = (iso) => iso ? localTime.format(new Date(iso)) : 'Chưa bắt đầu';
const modeLabels = { auto: 'Tự động', manual: 'Gợi ý', blind: 'Thủ công' };
export const reactionLimit = 60;

const roundNumberLimit = (round) => round.number_limit ?? 60;

export function canPlayRoundMusic(round) {
  return round?.background_music_enabled === true && ['waiting', 'playing', 'paused'].includes(round.status);
}

function audioButton(state) {
  const { round, numberAudio, backgroundMusic } = state;
  const on = (canPlayRoundVoice(round) && numberAudio) || (canPlayRoundMusic(round) && backgroundMusic);
  return `<button type="button" class="icon-button audio-button${on ? ' audio-on' : ''}"
    data-action="open-audio" data-focus="audio-menu" aria-haspopup="dialog"
    aria-label="Âm thanh trên thiết bị này" title="Âm thanh">${icon('headphones')}</button>`;
}

function audioRow(symbol, label, description, { action, on, disabled }) {
  return `<div class="audio-row">
    <span class="audio-symbol">${icon(symbol)}</span>
    <div class="audio-copy"><strong>${label}</strong><small id="${action}-hint">${description}</small></div>
    <button type="button" class="switch" role="switch" aria-label="${label}" aria-checked="${on}" aria-describedby="${action}-hint"
      data-action="${action}" data-focus="${action}" ${disabled ? 'disabled' : ''}></button>
  </div>`;
}

export function audioOptions(state) {
  const { round } = state;
  const voice = canPlayRoundVoice(round);
  const music = canPlayRoundMusic(round);
  const noRound = !round || ['finished', 'cancelled'].includes(round.status);
  const voiceHint = voice ? (state.numberAudio ? 'Đang bật' : 'Đang tắt')
    : noRound ? 'Chưa có lượt gọi số'
      : round.voice_enabled ? 'Chỉ quản trị viên được nghe' : 'Ván này tắt tiếng gọi số';
  const musicHint = music ? (round.background_music_volume === 0 ? 'Âm lượng của ván đang ở 0%' : state.backgroundMusic ? 'Đang bật' : 'Đang tắt')
    : noRound ? 'Chưa có ván mở' : 'Ván này chưa bật nhạc nền';
  return `<div class="dialog-head" data-audio-options><h2 id="dialog-title">Âm thanh</h2>
    <button class="icon-button" type="button" data-action="close-dialog" data-focus="audio-close" aria-label="Đóng">${icon('x')}</button></div>
    <p class="muted">Chỉ áp dụng trên thiết bị này.</p>
    <div class="audio-rows">
      ${audioRow('volume-2', 'Nghe tiếng gọi số', voiceHint, { action: 'toggle-number-audio', on: voice && state.numberAudio, disabled: !voice })}
      ${audioRow('music-2', 'Nghe nhạc nền', musicHint, { action: 'toggle-background-music', on: music && state.backgroundMusic, disabled: !music })}
    </div>`;
}

function roundDetails(round, playerCount) {
  return `<dl class="round-details">
    <div><dt>Ván</dt><dd>${esc(round.title)}</dd></div>
    <div><dt>${!round.started_at && round.created_at ? 'Mở lúc' : 'Bắt đầu'}</dt><dd>${esc(timeLabel(round.started_at ?? round.created_at))}</dd></div>
    ${round.finished_at ? `<div><dt>Kết thúc</dt><dd>${esc(timeLabel(round.finished_at))}</dd></div>` : ''}
    <div><dt>Người chơi</dt><dd>${playerCount}</dd></div><div><dt>Số đã gọi</dt><dd>${round.total_drawn ?? round.draw_count ?? 0}${round.number_limit ? `/${round.number_limit}` : ""}</dd></div>
  </dl>`;
}

function waitingRoom(state) {
  const { round, ticket, roster, permission } = state;
  const selected = state.selectedCount;
  const canSelect = round?.status === 'waiting';
  return `${topBar('#', 'Menu trò chơi', audioButton(state) + logoutButton())}
    <main class="content room-page" id="view-heading" tabindex="-1">
      <header class="page-intro"><div><h1>Phòng chờ Lô tô</h1><p>${esc(round?.title || 'Lô tô 50 số')}</p></div>${statusPill(round)}</header>
      ${state.gameError ? note(state.gameError, 'problem') : ''}
      ${!state.gameReady ? '<p class="loading" role="status">Đang tải phòng chờ…</p>' : permission?.can_access === false
        ? emptyState('Chưa có quyền vào Lô tô', 'Liên hệ quản trị viên để mở quyền tham gia.', 'lock-keyhole')
        : `<section class="panel room-round">
            <div class="section-line"><h2>${round ? 'Thông tin ván' : 'Chưa mở ván'}</h2><a class="room-link" href="#loto/lich-su">Lịch sử ${icon('chevron-right')}</a></div>
            ${round ? roundDetails(round, selected) : '<p class="muted">Ván mới sẽ hiện khi quản trị viên mở.</p>'}
            ${round ? winnerList(round) : ''}
            <div class="round-controls">
              ${canSelect ? `<a class="${ticket ? 'secondary-button' : 'primary-button'}" href="#loto/chon-phieu">${icon('ticket')} ${ticket ? 'Đổi phiếu' : 'Chọn phiếu'}</a>` : ''}
              ${ticket ? `<a href="#loto/phieu" class="${canSelect ? 'secondary-button' : 'primary-button'}">${icon('ticket-check')} Phiếu ${twoDigits(ticket.ticket_number)}</a>` : ''}
            </div>
            ${canSelect && ticket ? '<p class="muted">Phiếu này sẽ được dùng nếu bạn giữ nguyên khi ván bắt đầu.</p>' : ''}
          </section>
          <section class="panel room-players" aria-labelledby="room-players-title">
            <div class="section-line"><h2 id="room-players-title">Người chơi đang online</h2><span class="pill subtle">${roster.length} online · ${selected} đã chọn</span></div>
            ${roster.length ? `<ul>${roster.map((player) => `<li>${avatar(player.display_name)}<div class="room-player-info">
              <strong>${esc(player.display_name)}${player.is_me ? ' <small>(Bạn)</small>' : ''}</strong>
              <span>${player.wins} Kinh · ${player.games_played} ván · ${winRate.format(player.games_played ? player.wins / player.games_played : 0)} thắng</span></div>
              <span class="pill ${player.ticket_number != null ? 'win' : 'subtle'}">${player.ticket_number != null ? `Phiếu ${twoDigits(player.ticket_number)}` : 'Chưa chọn'}</span></li>`).join('')}</ul>` : '<p class="muted">Hiện chưa có người chơi nào đang online.</p>'}
          </section>`}
    </main>`;
}

function historyView(state) {
  if (!state.historyReady) return state.historyError ? note(state.historyError, 'problem') : '<p class="loading" role="status">Đang tải lịch sử…</p>';
  if (!state.roundHistory.length) return emptyState('Chưa có ván đã hoàn thành', 'Kết quả sẽ xuất hiện sau khi ván kết thúc.', 'trophy');
  return `<div class="round-history">${state.roundHistory.map((round) => `<article class="panel">
    <div class="section-line"><h2>${esc(round.title)}</h2><span class="pill subtle">${esc(round.session_code)}</span></div>
    ${roundDetails(round, round.player_count)}
    ${round.winners?.length ? `<ul class="history-winners">${round.winners.map((winner) => `<li>${icon('trophy')}<div>
      <strong>${esc(winner.display_name)}</strong><span>Phiếu ${twoDigits(winner.ticket_number)}${winner.draw_order == null ? '' : ` · Kinh ở lượt ${esc(winner.draw_order)}`}</span>
      ${(winner.rows ?? []).map((row) => `<div class="history-winning-row" aria-label="Dãy Kinh">${(row.row_numbers ?? []).map((number) => `<span>${esc(twoDigits(number))}</span>`).join('')}</div>`).join('')}
      </div></li>`).join('')}</ul>` : '<p class="muted">Ván kết thúc mà chưa có người Kinh.</p>'}
  </article>`).join('')}</div>`;
}

function liveTicket(state) {
  const { round, ticket } = state;
  const selection = ticket.selection;
  const marks = new Set(selection.marked_numbers ?? []);
  const drawn = new Set(round.drawn_numbers ?? []);
  const hinted = selection.mark_mode === 'manual';
  const blind = selection.mark_mode === 'blind';
  const manual = hinted || blind;
  const grid = ticket.grid;
  const canMark = manual && ['playing', 'paused', 'finished'].includes(round.status);
  const ticketColor = color(ticket.color_hex, '#277258');
  const border = color(ticket.border_hex, '#277258');
  const winningRows = new Set((selection.kinh_rows ?? []).map((row) => row.row_index));
  const rows = grid.map((row, rowIndex) => `<div class="ticket-row ${roundNumberLimit(round) === 60 && rowIndex > 0 && rowIndex % 3 === 0 ? 'block-start' : ''}${winningRows.has(rowIndex) ? ' winning-row' : ''}"
      ${winningRows.has(rowIndex) ? `role="group" aria-label="Hàng ${rowIndex + 1} đã Kinh"` : ''}>${row.map((number) => {
    if (number == null) return '<span class="ticket-cell blank" aria-hidden="true"></span>';
    const marked = marks.has(number);
    const called = drawn.has(number);
    const latest = number === round.last_drawn_number;
    const showHint = !marked && (hinted && called || blind && latest);
    const classes = `ticket-cell filled${marked ? ' marked' : ''}${showHint ? ' callable' : ''}${latest && (!blind || !marked) ? ' latest-cell' : ''}`;
    const body = `<span>${twoDigits(number)}</span>${marked ? icon('check') : ''}`;
    return manual ? `<button type="button" class="${classes}" data-action="mark" data-number="${number}"
      data-focus="mark-${number}" aria-pressed="${marked}" aria-label="Số ${number}${hinted && !called ? ', chưa gọi' : ''}"
      ${!canMark || (!called && !blind) ? 'disabled' : ''}>${body}</button>` : `<span class="${classes}" aria-label="Số ${number}${marked ? ', đã đánh dấu' : ''}">${body}</span>`;
  }).join('')}</div>`).join('');
  const winning = selection.is_kinh ? 'Bạn đã Kinh!' : selection.is_waiting ? 'Bạn đang Đợi!' : '';
  const remaining = reactionsRemaining(ticket);
  const canReact = state.permission?.can_send_reactions === true;
  return `<main class="live-page" id="view-heading" tabindex="-1" style="--ticket-accent:${ticketColor};--ticket-border:${border}">
    <header class="live-toolbar">
      <a href="#loto" class="icon-button" aria-label="Về phòng chờ">${icon('arrow-left')}</a>
      <div class="live-title"><strong>Phiếu ${twoDigits(ticket.ticket_number)}</strong><span>${esc(winning || roundStatus(round))}</span></div>
      ${audioButton(state)}
      <button type="button" class="icon-button live-react-button" data-action="open-reactions" data-focus="reactions" aria-haspopup="dialog"
        aria-label="${canReact ? `Thả cảm xúc, còn ${remaining} lượt` : 'Thả cảm xúc đang bị khóa'}" ${!canReact || round.status !== 'playing' || state.reactionSending ? 'disabled' : ''}>
        ${icon('smile-plus')}<span aria-hidden="true">${remaining}</span></button>
      <button type="button" class="icon-button options-button" data-action="ticket-options" aria-haspopup="dialog" aria-label="Tùy chọn phiếu">${icon('menu')}</button>
    </header>
    <div class="live-recent" aria-label="Năm số vừa đọc xong">
      <span>Gần nhất</span>
      <div class="live-recent-balls">${Array.from({ length: 5 }, (_, index) => {
        const call = round.voice_call;
        const serverNow = round.voiceClock?.serverMs + performance.now() - round.voiceClock?.sampleMs;
        const numberPending = call?.reveal_at && Number.isFinite(serverNow) && serverNow < Date.parse(call.reveal_at);
        const visibleNumbers = numberPending ? round.drawn_numbers?.slice(0, -1) : round.drawn_numbers;
        const number = visibleNumbers?.at(-1 - index);
        return `<strong class="number-ball${index === 0 ? ' newest-ball' : ''}${number == null ? ' undrawn' : ''}">${twoDigits(number)}</strong>`;
      }).join('')}</div>
    </div>
    ${state.gameError ? `<div class="live-error" role="status">${icon('wifi-off')} ${esc(state.gameError)}</div>` : ''}
    <section class="ticket-paper" aria-label="Phiếu Lô tô ${twoDigits(ticket.ticket_number)}">
      <div class="ticket-grid" style="--ticket-rows:${grid.length};--ticket-cols:${grid[0].length}">${rows}</div>
    </section>
    <footer class="live-footer"><span>${modeLabels[selection.mark_mode] ?? 'Tự động'}</span><span>${round.total_drawn || 0}/${roundNumberLimit(round)} số đã gọi</span></footer>
  </main>`;
}

export function reactionsRemaining(ticket) {
  return Math.max(0, reactionLimit - (ticket?.selection?.reactions_used ?? 0));
}

export function reactionPicker(state) {
  const remaining = reactionsRemaining(state.ticket);
  return `<div class="dialog-head"><h2 id="dialog-title">Thả cảm xúc</h2>
    <button class="icon-button" type="button" data-action="close-dialog" aria-label="Đóng">${icon('x')}</button></div>
    <p class="reaction-limit">${remaining ? `Còn ${remaining}/${reactionLimit} lượt trong ván này` : `Bạn đã dùng hết ${reactionLimit} lượt trong ván này.`}</p>
    <div class="reaction-picker">${reactions.map(([emoji, label], index) => `<button type="button" data-action="send-reaction"
      data-index="${index}" aria-label="${esc(label)}" ${remaining ? '' : 'disabled'}>${emoji}</button>`).join('')}</div>`;
}

export function ticketOptions(state) {
  const { round, ticket, permission, selectedCount } = state;
  const canChangeMode = permission?.can_change_mark_mode === true;
  return `<div class="dialog-head"><h2 id="dialog-title">Phiếu ${twoDigits(ticket.ticket_number)}</h2>
    <button class="icon-button" type="button" data-action="close-dialog" aria-label="Đóng">${icon('x')}</button></div>
    <h3>Thông tin ván</h3>${roundDetails(round, selectedCount)}${winnerList(round)}
    <h3>Chế độ dò số</h3><div class="segmented three-modes" role="group" aria-label="Chế độ dò số">
      ${Object.entries(modeLabels).map(([mode, label]) => `<button type="button" data-action="mode" data-mode="${mode}" aria-pressed="${ticket.selection.mark_mode === mode}" ${canChangeMode ? '' : 'disabled'}>${label}</button>`).join('')}
    </div>
    ${canChangeMode ? '' : '<p class="muted">Quản trị viên đã khóa quyền đổi chế độ.</p>'}
    ${ticket.selection.mark_mode === 'blind' ? '<p class="muted">Tự chọn ô. Ô sai nháy đỏ; chỉ số vừa gọi được nhắc nhẹ nếu bạn chưa đánh dấu.</p>' : ''}
    <h3>Số đã gọi <span class="muted">${round.total_drawn || 0}/${roundNumberLimit(round)}</span></h3>${drawnStrip(round, roundNumberLimit(round))}
    <div class="dialog-actions ticket-actions"><a class="secondary-button" href="#loto" data-action="close-dialog">${icon('arrow-left')} Phòng chờ</a>
      ${round.status === 'waiting' ? '<button type="button" class="text-button danger" data-action="release-ticket">Trả phiếu</button>' : ''}</div>`;
}

function roundTimingFields(id, { voice = true, speed = 3.5, locked = false, adminOnly, round, draft } = {}) {
  return `<label class="checkbox-label audio-checkbox"><input type="checkbox" name="voiceEnabled" data-focus="${id}-voice-enabled"
    ${voice ? 'checked' : ''} ${locked ? 'disabled' : ''}> Phát tiếng gọi số trong ván</label>
    ${locked ? '<p class="muted">Tạm dừng ván để bật đọc số.</p>' : ''}
    ${id === 'new' ? `<label class="checkbox-label audio-checkbox" data-voice-audience ${voice ? '' : 'hidden'}><input type="checkbox" name="voiceAdminOnly"
      data-focus="voice-audience" ${adminOnly ? 'checked' : ''} ${voice ? '' : 'disabled'}> Chỉ quản trị viên được nghe</label>` : ''}
    <details class="voice-details" data-voice-details="${id}" ${voice ? '' : 'hidden'}>
      <summary data-focus="${id}-voice-details">Câu đọc, số lần lặp và khoảng nghỉ</summary>
    <fieldset class="timing-fields voice-script" data-timing="voice" aria-label="Các dòng gọi số" ${voice ? '' : 'hidden disabled'}>
      <p class="muted">Chỉnh thời gian nghỉ giữa lần lặp và giữa hai câu. Số 50 bỏ qua dòng gợi hàng chục.</p>
      <div class="voice-line voice-between-lines"><label for="${id}-line-gap">Nghỉ giữa các câu (giây)</label>
        <input id="${id}-line-gap" name="lineGap" type="number" value="${esc((draft.lineGap ?? (round?.voice_script?.line_gap_ms ?? 700) / 1000))}"
          data-focus="${id}-line-gap" min="0" max="15" step="0.1" required></div>
      ${voiceLines.map((line) => {
        const { key, label } = line;
        const saved = voiceLineSettings(round, line);
        const on = draft[`${key}Enabled`] ?? saved.enabled;
        const repeats = draft[`${key}Repeats`] ?? saved.repeats;
        const gap = draft[`${key}Gap`] ?? saved.gap_ms / 1000;
        const field = `${id}-${key}`;
        return `<div class="voice-line">
          <label class="checkbox-label"><input type="checkbox" name="${key}Enabled" data-focus="${field}-enabled"
            ${on ? 'checked' : ''}> ${esc(label)}</label>
          <div class="voice-line-timing">
            <div><label for="${field}-repeats">Số lần đọc</label><input id="${field}-repeats" name="${key}Repeats"
              type="number" value="${esc(repeats)}" data-focus="${field}-repeats" min="1" max="5" step="1" required></div>
            <div><label for="${field}-gap">Nghỉ (giây)</label><input id="${field}-gap" name="${key}Gap"
              type="number" value="${esc(gap)}" data-focus="${field}-gap" min="0" max="15" step="0.001" required></div>
          </div>
        </div>`;
      }).join('')}
    </fieldset>
    </details>
    <fieldset class="timing-fields" data-timing="silent" ${voice ? 'hidden disabled' : ''}>
      <div><label for="${id}-speed">Giây giữa hai lượt quay</label>
        <input id="${id}-speed" name="speed" type="number" value="${esc(speed)}"
          data-focus="${id}-speed" min="1" max="60" step="0.1" required></div>
    </fieldset>`;
}

function adminRound(state) {
  const { round, board, unselectedCount } = state;
  if (!round || ['finished', 'cancelled'].includes(round.status)) {
    const draft = state.newRoundDraft;
    return `${round ? `<section class="panel last-round"><div class="section-line"><h2>Ván gần nhất</h2>${statusPill(round)}</div>
      <p>${esc(round.title)} · ${round.total_drawn || 0}/${roundNumberLimit(round)} số</p>${winnerList(round)}</section>` : ''}
      <section class="panel"><h2>Mở ván mới</h2><form class="stack-form" data-form="new-round">
      <label for="new-title">Tên ván</label><input id="new-title" name="title" maxlength="80" placeholder="Ván Lô tô ngày Tết" data-focus="new-title" value="${esc(draft.title)}">
      <fieldset class="round-audio-card stack-form"><legend>Tiếng gọi số</legend>
        ${roundTimingFields('new', { voice: draft.voiceEnabled, speed: draft.speed, adminOnly: draft.voiceAdminOnly, draft })}
      </fieldset>
      <label class="checkbox-label"><input type="checkbox" name="stopOnWin" ${draft.stopOnWin !== false ? 'checked' : ''}> Tự dừng khi có người Kinh</label>
      <button class="primary-button" type="submit">${icon('plus')} Mở ván mới</button></form></section>`;
  }
  const waiting = round.status === 'waiting';
  const playing = round.status === 'playing';
  const draft = state.timingDraft;
  return `<div class="admin-round-grid">
    <section class="panel round-panel"><div class="section-line"><div><h2>${esc(round.title)}</h2><p class="muted">${esc(round.session_code)}</p></div>${statusPill(round)}</div>
      <div class="admin-ball-line"><div><span>Số vừa gọi</span><strong class="number-ball ${round.last_drawn_number == null ? 'undrawn' : ''}">${twoDigits(round.last_drawn_number)}</strong></div><div><strong>${round.total_drawn || 0}<small> / ${roundNumberLimit(round)}</small></strong><span>Số đã gọi</span></div></div>
      ${drawnStrip(round)}
      ${waiting ? `<div class="round-readiness">
        <strong>${unselectedCount}/${board.length + unselectedCount} người chưa chọn phiếu</strong>
        <p class="muted">Tổng gồm người đang online có quyền vào Lô tô và những người đang giữ phiếu.</p>
      </div>` : ''}
      <div class="round-controls">
        ${waiting ? `<button class="primary-button" data-action="round-action" data-round-action="start" type="button" ${state.busy || !board.length ? 'disabled' : ''}>${icon('play')} Bắt đầu ván</button>` : ''}
        ${playing ? `<button class="primary-button" data-action="round-action" data-round-action="pause" type="button" ${state.busy ? 'disabled' : ''}>${icon('pause')} Tạm dừng</button>` : ''}
        ${round.status === 'paused' ? `<button class="primary-button" data-action="round-action" data-round-action="resume" type="button" ${state.busy ? 'disabled' : ''}>${icon('play')} Tiếp tục</button>` : ''}
        ${playing && !round.auto_draw_enabled ? `<button class="secondary-button" data-action="draw" type="button" ${state.busy ? 'disabled' : ''}>${icon('dices')} Quay số</button>` : ''}
        <button class="secondary-button" data-action="round-action" data-round-action="${waiting ? 'cancel' : 'finish'}" type="button" ${state.busy ? 'disabled' : ''}>${waiting ? 'Hủy ván' : 'Kết thúc'}</button>
      </div>
      ${waiting && !board.length ? '<p class="muted control-hint">Cần ít nhất một người chọn phiếu để bắt đầu.</p>' : ''}
      <div class="toggle-row"><span>Quay tự động</span><button class="switch" type="button" role="switch" aria-checked="${round.auto_draw_enabled}" aria-label="Quay tự động" data-action="round-action" data-round-action="${round.auto_draw_enabled ? 'auto_off' : 'auto_on'}" ${state.busy ? 'disabled' : ''}></button></div>
      ${waiting && roundNumberLimit(round) === 60 ? `<div class="toggle-row"><span>Cho phép đồng hạng</span><button class="switch" type="button" role="switch" aria-checked="${round.allow_multiple_winners !== false}" aria-label="Cho phép đồng hạng" data-action="round-action" data-round-action="${round.allow_multiple_winners !== false ? 'disallow_multiple_winners' : 'allow_multiple_winners'}" ${state.busy ? 'disabled' : ''}></button></div>` : ''}
      <div class="round-participants">
        <div class="section-line"><h3>${waiting ? 'Đang giữ phiếu và sẽ tham gia' : 'Người tham gia'}</h3><span class="pill subtle">${board.length} người</span></div>
        ${board.length ? `<ul class="board-list">${board.map((player) => `<li>${avatar(player.display_name)}<strong>${esc(player.display_name)}</strong>
          <span>Phiếu ${twoDigits(player.ticket_number)}</span>
          ${waiting && !player.is_online ? '<span class="pill subtle">Offline</span>' : ''}
          ${player.is_kinh ? '<span class="pill win">Kinh</span>' : player.is_waiting ? '<span class="pill wait">Đợi</span>' : ''}
          ${waiting && player.can_revoke ? `<button class="text-button danger revoke-ticket" type="button" data-action="revoke-ticket"
            data-id="${esc(player.selection_id)}" data-focus="revoke-${esc(player.selection_id)}"
            aria-label="Thu hồi phiếu và khóa quyền chọn của ${esc(player.display_name)}" ${state.busy ? 'disabled' : ''}>Thu hồi phiếu</button>` : ''}</li>`).join('')}</ul>`
          : '<p class="muted">Chưa có người chọn phiếu.</p>'}
      </div>
    </section>
    <section class="panel round-settings"><h2>Âm thanh của ván</h2>
      <div class="round-audio-card">
        <div class="section-line"><h3>${icon('volume-2')} Tiếng gọi số</h3>
          <span class="pill subtle">${round.voice_enabled ? (round.voice_admin_only ? 'Chỉ quản trị viên' : 'Mọi người') : 'Tắt'}</span></div>
        ${round.voice_enabled ? `<div class="toggle-row"><span>Chỉ quản trị viên được nghe</span>
          <button class="switch" type="button" role="switch" aria-checked="${round.voice_admin_only === true}"
            aria-label="Chỉ quản trị viên được nghe" data-action="voice-audience" data-focus="voice-audience"
            ${state.busy ? 'disabled' : ''}></button></div>` : ''}
        ${playing && round.voice_enabled
          ? '<p class="muted">Tạm dừng ván để đổi chế độ gọi số hoặc chỉnh câu đọc.</p>'
          : `<form data-form="round-timing" class="stack-form">${roundTimingFields('round', {
            voice: playing ? false : (draft.voiceEnabled ?? round.voice_enabled === true),
            speed: draft.speed ?? round.draw_interval_ms / 1000, locked: playing, round, draft,
          })}<button class="secondary-button" type="submit" ${state.busy ? 'disabled' : ''}>Lưu cài đặt gọi số</button></form>`}
      </div>
      <div class="round-audio-card">
        <div class="section-line"><h3>${icon('music-2')} Nhạc nền</h3>
          <button class="switch" type="button" role="switch" aria-checked="${round.background_music_enabled === true}"
            aria-label="Bật nhạc nền cho ván" data-action="toggle-round-music" data-focus="round-music"
            ${state.busy ? 'disabled' : ''}></button></div>
        ${round.background_music_enabled ? `<form class="music-volume-form" data-form="music-volume">
          <label for="round-music-volume">Âm lượng của ván <output for="round-music-volume" data-music-volume-label>${esc(state.musicVolumeDraft ?? round.background_music_volume ?? 30)}%</output></label>
          <input id="round-music-volume" name="volume" type="range" min="0" max="100" step="1" data-focus="music-volume"
            value="${esc(state.musicVolumeDraft ?? round.background_music_volume ?? 30)}" ${state.busy ? 'disabled' : ''}>
          <button class="secondary-button" type="submit" ${state.busy || state.musicVolumeDraft == null || state.musicVolumeDraft === round.background_music_volume ? 'disabled' : ''}>Lưu âm lượng</button>
        </form>` : ''}
      </div>
    </section>
  </div>`;
}

function winnerList(round) {
  return Array.isArray(round.winner_summary) && round.winner_summary.length
    ? `<p class="winner-line">${icon('trophy')} <strong>Đã Kinh</strong> ${round.winner_summary.map((winner) => esc(winner.display_name)).join(', ')}</p>` : '';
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
        <div class="person-access">${permissionToggle(state, player, 'access', 'Vào Lô tô', player.can_access)}
          ${permissionToggle(state, player, 'pick', 'Chọn phiếu', player.can_pick_ticket)}
          ${permissionToggle(state, player, 'reactions', 'Thả icon', player.can_send_reactions)}
          ${permissionToggle(state, player, 'mode', 'Đổi chế độ', player.can_change_mark_mode)}</div>
      </li>`).join('')}</ul>` : ''}
  </section>`;
}

function permissionToggle(state, player, option, label, checked) {
  const disabled = state.busy || !player.is_active || (option === 'pick' && !player.can_access);
  return `<div class="toggle-row"><span>${label}</span><button class="switch" type="button" role="switch"
    aria-label="${label} · ${esc(player.display_name)}" aria-checked="${checked}" data-action="permission"
    data-player="${esc(player.id)}" data-permission="${option}" data-focus="${option}-${esc(player.id)}" ${disabled ? 'disabled' : ''}></button></div>`;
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
  const tabs = [['round', 'layout-dashboard', 'Ván chơi'], ['players', 'users-round', 'Người chơi'], ['messages', 'bell', 'Thông báo'], ['history', 'trophy', 'Lịch sử']];
  return `${topBar('#', 'Menu trò chơi', audioButton(state) + logoutButton())}
    <main class="content admin-page" id="view-heading" tabindex="-1"><header class="page-intro"><div>
      <h1>Quản trị Lô tô</h1><p>Điều hành ván Lô tô 50 số</p></div></header>
      <nav class="admin-nav" aria-label="Quản trị Lô tô">${tabs.map(([id, ico, label]) =>
        `<button type="button" data-action="admin-tab" data-tab="${id}" data-focus="tab-${id}" aria-current="${state.panel === id ? 'page' : 'false'}">${icon(ico)} ${label}</button>`).join('')}</nav>
      ${state.gameError ? note(state.gameError, 'problem') : ''}
      ${state.panel === 'history' ? historyView(state) : state.panel === 'players' ? adminPlayers(state) : state.panel === 'messages' ? adminMessages(state)
        : state.gameReady ? adminRound(state) : '<p class="loading" role="status">Đang tải ván chơi…</p>'}
    </main>`;
}

export function playerForm() {
  return `<div class="dialog-head"><h2 id="dialog-title">Thêm người chơi</h2><button class="icon-button" type="button" data-action="close-dialog" aria-label="Đóng">${icon('x')}</button></div>
    <form class="stack-form" data-form="create-player">
      <label for="player-display">Tên hiển thị</label><input id="player-display" name="displayName" maxlength="80" required autocomplete="off">
      <label for="player-username">Tên đăng nhập</label><input id="player-username" name="username" minlength="3" maxlength="32" autocapitalize="none" spellcheck="false" autocomplete="off" required aria-describedby="username-hint">
      <small id="username-hint" class="muted">Dùng chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.</small>
      <label for="player-password">Mật khẩu</label><div class="password-wrap"><input id="player-password" name="password" type="password" minlength="6" maxlength="128" autocomplete="new-password" required>
        <button type="button" class="icon-button password-eye" data-action="show-password" aria-label="Hiện mật khẩu" aria-pressed="false">${icon('eye')}</button></div>
      <small class="muted">Ít nhất 6 ký tự.</small><p class="form-error" role="alert" hidden></p>
      <button class="primary-button" type="submit">${icon('plus')} Tạo tài khoản</button>
    </form>`;
}
