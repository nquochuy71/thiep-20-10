// Only five display flags and a local deadline. This cookie never authorizes a
// request. The session itself stays in the separate encrypted HttpOnly cookie.
const key = 'h9_view';
function write(value, lifetime = '') {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = key + '=' + value + '; Path=/; SameSite=Lax' + lifetime + secure;
  } catch { /* Browsers may disallow nonessential cookies. */ }
}

export function clearView() {
  write('', '; Max-Age=0');
}

export function saveView(session, menu) {
  if (!session?.features || !Number.isFinite(session.deadline)) return;
  const seconds = Math.floor((session.deadline - performance.now()) / 1000);
  if (seconds <= 0) return clearView();
  const { features, isAdmin } = session;
  const enabled = name => isAdmin || (menu ? menu[name] !== false : features[name] === true);
  const wheel = isAdmin || (features.wheel && Boolean(menu?.visible));
  const flags = [isAdmin, enabled('games'), wheel, enabled('tet'), enabled('clock')].map(Number).join('');
  const until = Date.now() + seconds * 1000;
  write(flags + '.' + until, session.persistent ? '; Max-Age=' + seconds : '');
}
