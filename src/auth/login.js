import { ArrowLeft, ArrowRight, CalendarClock, Clock, createIcons, Dices, Eye, EyeOff, LayoutGrid, Mail } from 'lucide';
import { safeReturnPath } from '../../server/routes.js';
import { removeLegacySession, requestSession } from './client.js';

const redirect = safeReturnPath(new URLSearchParams(location.search).get('next'));
const destinations = {
  '/tro-choi-tet': 'Trò chơi ngày Tết',
  '/dem-nguoc-tet': 'Đếm ngược Tết',
  '/dong-ho': 'Đồng hồ',
};
const icons = { ArrowLeft, ArrowRight, CalendarClock, Clock, Dices, Eye, EyeOff, LayoutGrid, Mail };
const errors = {
  invalid_credentials: 'Tên đăng nhập hoặc mật khẩu chưa đúng.',
  account_inactive: 'Tài khoản chưa được mở. Vui lòng liên hệ quản trị viên.',
  too_many_attempts: 'Có quá nhiều lần thử. Vui lòng chờ một lúc rồi thử lại.',
  auth_not_configured: 'Máy chủ chưa có cấu hình đăng nhập.',
  login_limit_not_configured: 'Máy chủ chưa cấu hình bảo vệ đăng nhập.',
};

const form = document.querySelector('#login-form');
const password = document.querySelector('#login-password');
const passwordToggle = document.querySelector('#password-toggle');
const submit = form.querySelector('button[type="submit"]');
const submitLabel = document.querySelector('#login-submit-label');
const errorNotice = document.querySelector('#login-error');
const destination = document.querySelector('#login-destination');
let submitted = false;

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
  submitLabel.textContent = busy ? 'Đang đăng nhập…' : 'Đăng nhập';
  form.setAttribute('aria-busy', String(busy));
}

if (destinations[redirect]) {
  destination.textContent = `Tiếp tục đến ${destinations[redirect]}`;
  destination.hidden = false;
}

passwordToggle.addEventListener('click', () => showPassword(password.type === 'password'));
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  submitted = true;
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
setBusy(false);
removeLegacySession();
requestSession('status').then((session) => {
  if (session && !submitted) location.replace(redirect);
}).catch((error) => {
  if (!submitted) showError(errors[error.message] || 'Chưa kiểm tra được phiên đăng nhập. Bạn vẫn có thể thử đăng nhập.');
});
