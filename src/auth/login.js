import { ArrowLeft, ArrowRight, CalendarClock, Clock, createIcons, Dices, Eye, EyeOff, LayoutGrid, KeyRound, UserRound, X } from 'lucide';
import { safeReturnPath } from '../../server/routes.js';
import { removeLegacySession, requestSession } from './client.js';

const redirect = safeReturnPath(new URLSearchParams(location.search).get('next'));
const destinations = {
  '/tro-choi-tet': 'Trò chơi ngày Tết',
  '/tro-choi-vui-ve': 'Trò chơi vui vẻ',
  '/xe-tang': 'Xe tăng cán bóng',
  '/bong-nay': 'Bóng nảy',
  '/me-cung': 'Xe tăng mê cung',
  '/lau-dai': 'Xây lâu đài bắn ná',
  '/bat-dong-vat': 'Bắt động vật',
  '/quay-so': 'Quay số may mắn',
  '/bau-cua': 'Bầu cua tôm cá',
  '/rut-tham': 'Rút thăm may mắn',
  '/tien-len': 'Tiến lên miền Nam',
  '/tai-khoan': 'Quản trị tài khoản',
  '/dem-nguoc-tet': 'Đếm ngược Tết',
  '/dong-ho': 'Đồng hồ',
};
const icons = { ArrowLeft, ArrowRight, CalendarClock, Clock, Dices, Eye, EyeOff, LayoutGrid, KeyRound, UserRound, X };
const errors = {
  invalid_credentials: 'Tên đăng nhập hoặc mật khẩu chưa đúng.',
  account_inactive: 'Tài khoản chưa được mở. Vui lòng liên hệ quản trị viên.',
  too_many_attempts: 'Có quá nhiều lần thử. Vui lòng chờ một lúc rồi thử lại.',
  auth_not_configured: 'Máy chủ chưa có cấu hình đăng nhập.',
  login_limit_not_configured: 'Máy chủ chưa cấu hình bảo vệ đăng nhập.',
};

const form = document.querySelector('#login-form');
const username = document.querySelector('#login-user');
const clearUser = document.querySelector('#clear-user');
const password = document.querySelector('#login-password');
const passwordToggle = document.querySelector('#password-toggle');
const submit = form.querySelector('button[type="submit"]');
const submitLabel = document.querySelector('#login-submit-label');
const errorNotice = document.querySelector('#login-error');
const destination = document.querySelector('#login-destination');
document.querySelector('#site-fonts').rel = 'stylesheet';

function showError(message) {
  errorNotice.textContent = message;
  errorNotice.hidden = !message;
}

function showPassword(show) {
  password.type = show ? 'text' : 'password';
  passwordToggle.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}" aria-hidden="true"></i>`;
  passwordToggle.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  passwordToggle.setAttribute('aria-pressed', String(show));
  createIcons({ icons, root: passwordToggle });
}

function setBusy(busy) {
  submit.disabled = busy;
  passwordToggle.disabled = busy;
  clearUser.disabled = busy;
  username.readOnly = password.readOnly = busy;
  form.elements.remember.disabled = busy;
  submitLabel.textContent = busy ? 'Đang đăng nhập…' : 'Đăng nhập';
  form.setAttribute('aria-busy', String(busy));
}

if (destinations[redirect]) {
  destination.textContent = `Tiếp tục đến ${destinations[redirect]}`;
}

passwordToggle.addEventListener('click', () => showPassword(password.type === 'password'));
clearUser.addEventListener('click', () => {
  username.value = '';
  username.dispatchEvent(new Event('input', { bubbles: true }));
  username.focus();
});
username.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || password.value) return;
  event.preventDefault();
  if (username.reportValidity()) password.focus();
});
form.addEventListener('input', () => {
  clearUser.hidden = !username.value;
  if (!errorNotice.hidden) showError('');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && password.type === 'text') showPassword(false);
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  const fields = new FormData(form);
  showError('');
  showPassword(false);
  setBusy(true);
  try {
    await requestSession('login', {
      username: String(fields.get('username')).trim().toLowerCase(),
      password: fields.get('password'),
      remember: fields.has('remember'),
    });
    location.replace(redirect);
  } catch (error) {
    setBusy(false);
    showError(errors[error.message] || 'Chưa đăng nhập được. Vui lòng thử lại.');
    errorNotice.focus();
  }
});

createIcons({ icons });
clearUser.hidden = !username.value;
setBusy(false);
removeLegacySession();
// Middleware checks normal navigations. Restored pages can bypass it.
window.addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return;
  password.value = '';
  showPassword(false);
  setBusy(false);
  void requestSession('status').then(session => {
    if (session && !submit.disabled) location.replace(redirect);
  }).catch(() => { /* Keep the form usable when the network is unavailable. */ });
});
window.addEventListener('thiep-session-started', () => {
  if (!submit.disabled) location.replace(redirect);
});
