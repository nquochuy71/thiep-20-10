import { createIcons, ArrowLeft, ArrowRight, CircleAlert, Dices, Eye, EyeOff } from 'lucide';
import { safeReturnPath } from '../../server/routes.js';
import { loginView } from '../tet-games/views.js';
import { removeLegacySession, requestSession } from './client.js';
import '../tet-games/style.css';

const app = document.getElementById('app');
const redirect = safeReturnPath(new URLSearchParams(location.search).get('next'));
const state = { loginUser: '', loginBusy: false, authError: '', remember: false };
const icons = { ArrowLeft, ArrowRight, CircleAlert, Dices, Eye, EyeOff };
const errors = {
  invalid_credentials: 'Tên đăng nhập hoặc mật khẩu chưa đúng.',
  account_inactive: 'Tài khoản chưa được mở. Vui lòng liên hệ quản trị viên.',
  too_many_attempts: 'Có quá nhiều lần thử. Vui lòng chờ một lúc rồi thử lại.',
  auth_not_configured: 'Máy chủ chưa có cấu hình đăng nhập.',
  login_limit_not_configured: 'Máy chủ chưa cấu hình bảo vệ đăng nhập.',
};

function paint() {
  app.innerHTML = loginView(state);
  createIcons({ icons, root: app });
}

removeLegacySession();
requestSession('status').then((session) => {
  if (session) location.replace(redirect);
  else paint();
}).catch((error) => {
  state.authError = errors[error.message] || 'Chưa kiểm tra được phiên đăng nhập. Bạn có thể thử đăng nhập lại.';
  paint();
});

app.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="show-password"]');
  if (!button) return;
  const input = app.querySelector('#login-password');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  button.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}" aria-hidden="true"></i>`;
  button.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  button.setAttribute('aria-pressed', String(show));
  createIcons({ icons, root: button });
});

app.addEventListener('submit', async (event) => {
  if (event.target.dataset.form !== 'login') return;
  event.preventDefault();
  if (state.loginBusy) return;
  const values = new FormData(event.target);
  state.loginUser = String(values.get('username')).trim().toLowerCase();
  state.remember = values.has('remember');
  state.loginBusy = true;
  state.authError = '';
  paint();
  try {
    await requestSession('login', { username: state.loginUser, password: values.get('password'), remember: state.remember });
    location.replace(redirect);
  } catch (error) {
    state.authError = errors[error.message] || 'Chưa đăng nhập được. Vui lòng thử lại.';
    state.loginBusy = false;
    paint();
  }
});
