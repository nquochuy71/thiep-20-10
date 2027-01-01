import {
  ChevronRight, createIcons, Download, LockKeyhole, LogIn, LogOut, MapPin, Moon,
} from 'lucide';
import { convertSolar2Lunar, getVnDateParts, getYearCanChi } from '../tet/lunar.js';
import { rememberMenu, removeLegacySession, signOut, watchPublicSession } from '../auth/client.js';
import { armFeatureFullscreen } from '../fullscreen/feature.js';
import { createInstallControl } from '../pwa/install.js';
import './fullscreen.js';

const signIn = document.querySelector('#hubSignIn');
const signOutButton = document.querySelector('#hubSignOut');
const guestAccess = document.querySelector('#guestAccess');
const accountStatus = document.querySelector('#hubAccountStatus');
const checking = document.querySelector('#hubSession');
const retry = document.querySelector('#hubRetry');
const menu = document.querySelector('#menuGrid');
document.querySelector('#site-fonts').rel = 'stylesheet';
const installControl = createInstallControl();
armFeatureFullscreen(menu);
menu.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  link.setAttribute('aria-busy', 'true');
  setTimeout(() => link.removeAttribute('aria-busy'), 8000);
});
window.addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return;
  menu.querySelectorAll('[aria-busy]').forEach(link => link.removeAttribute('aria-busy'));
  signOutButton.disabled = false;
  signOutButton.removeAttribute('aria-busy');
});

createIcons({ icons: { ChevronRight, Download, LockKeyhole, LogIn, LogOut, MapPin, Moon } });
removeLegacySession();

const clock = document.querySelector('#localTime');
const date = document.querySelector('#todayDate');
const lunar = document.querySelector('#lunarDate');
let minuteTimer;
function updateToday() {
  clearTimeout(minuteTimer);
  if (document.hidden) return;
  const vn = getVnDateParts(Date.now());
  clock.dateTime = vn.isoVn;
  clock.textContent = vn.timeStr.slice(0, 5);
  date.textContent = `${vn.weekdayName}, ${vn.day} tháng ${vn.month}, ${vn.year}`;
  const [day, month, year, leap] = convertSolar2Lunar(vn.day, vn.month, vn.year);
  lunar.textContent = `Âm lịch · ${day}/${month}${leap ? ' nhuận' : ''} năm ${getYearCanChi(year)}`;
  minuteTimer = setTimeout(updateToday, 60_000 - vn.second * 1000 - vn.millisecond);
}
document.addEventListener('visibilitychange', updateToday);
updateToday();

const wheelLink = menu.querySelector('.tool-wheel');
const funLink = menu.querySelector('.tool-fun');
let wheelWatch;
let followWheel = false;
function applyMenu(show, features, admin, showFun = !funLink.hidden) {
  wheelLink.hidden = !show;
  funLink.hidden = !showFun;
  for (const link of menu.querySelectorAll('[data-feature]')) {
    link.hidden = !admin && features?.[link.dataset.feature] === false;
  }
  document.querySelector('#noFeatures').hidden = Boolean(menu.querySelector('a:not([hidden])'));
}

// A remembered layout is already visible. Only start live updates after the
// server has verified the current session.
installControl.setSignedIn(!signOutButton.hidden);
const refreshSession = watchPublicSession((signedIn, isAdmin, features, canFun) => {
  const watching = followWheel;
  // Admins always have the wheel link. Other feature flags already come from
  // the live profile, so only eligible players need the realtime client.
  followWheel = signedIn && !isAdmin && features?.wheel !== false;
  document.querySelector('.site-admin').hidden = !signedIn || !isAdmin;
  if (!signedIn) {
    applyMenu(false, undefined, false, false);
  } else {
    const show = isAdmin || (!wheelLink.hidden && features?.wheel !== false);
    const showFun = isAdmin || canFun === true;
    applyMenu(show, features, isAdmin, showFun);
    rememberMenu({ ...features, visible:show });
    if (followWheel && !wheelWatch) {
      wheelWatch = import('../wheel/menu.js').then(({ watchWheelLink }) =>
        watchWheelLink(() => followWheel, (visible, access) => {
          applyMenu(visible, access, access.admin, showFun);
          rememberMenu(access);
        })).catch(() => { wheelWatch = null; });
    } else if (followWheel && !watching) {
      wheelWatch.then(refresh => refresh?.());
    }
  }
  checking.hidden = true;
  retry.hidden = true;
  signIn.hidden = signedIn;
  signOutButton.hidden = !signedIn;
  guestAccess.hidden = signedIn;
  installControl.setSignedIn(signedIn);
  if (accountStatus.dataset.error === 'session') accountStatus.hidden = true;
}, () => {
  checking.hidden = true;
  if (signOutButton.hidden) signIn.hidden = false;
  retry.hidden = false;
  accountStatus.dataset.error = 'session';
  accountStatus.textContent = 'Chưa kiểm tra được phiên đăng nhập. Hãy kiểm tra kết nối và thử lại.';
  accountStatus.hidden = false;
});

retry.addEventListener('click', () => {
  retry.hidden = true;
  checking.hidden = false;
  accountStatus.hidden = true;
  refreshSession();
});

signOutButton.addEventListener('click', async () => {
  signOutButton.disabled = true;
  signOutButton.setAttribute('aria-busy', 'true');
  accountStatus.hidden = true;
  try {
    await signOut();
  } catch {
    signOutButton.disabled = false;
    signOutButton.removeAttribute('aria-busy');
    accountStatus.dataset.error = 'logout';
    accountStatus.textContent = 'Chưa đăng xuất được. Vui lòng thử lại.';
    accountStatus.hidden = false;
  }
});
