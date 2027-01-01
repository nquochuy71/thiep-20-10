const protectedPaths = new Map([
  ['/bau-cua', '/bau-cua'],
  ['/rut-tham', '/rut-tham'],
  ['/tien-len', '/tien-len'],
  ['/tro-choi-vui-ve', '/tro-choi-vui-ve'],
  ['/tro-choi-vui-ve/index', '/tro-choi-vui-ve'],
  ['/xe-tang', '/xe-tang'],
  ['/bong-nay', '/bong-nay'],
  ['/me-cung', '/me-cung'],
  ['/lau-dai', '/lau-dai'],
  ['/bat-dong-vat', '/bat-dong-vat'],
  ['/quay-so', '/quay-so'],
  ['/tai-khoan', '/tai-khoan'],
  ['/dem-nguoc-tet', '/dem-nguoc-tet'],
  ['/dem-nguoc-tet/index', '/dem-nguoc-tet'],
  ['/dong-ho', '/dong-ho'],
  ['/dong-ho/index', '/dong-ho'],
  ['/tro-choi-tet', '/tro-choi-tet'],
  ['/tro-choi-tet/index', '/tro-choi-tet'],
  ['/api/time', '/api/time'],
]);

export function protectedRoute(pathname) {
  try {
    const normalized = decodeURIComponent(pathname).toLowerCase().replaceAll(/\/{2,}/g, '/').replace(/\/$/, '').replace(/\.html$/, '');
    return protectedPaths.get(normalized) ?? null;
  } catch {
    return null;
  }
}

export function safeReturnPath(value) {
  if (typeof value !== 'string') return '/';
  const route = protectedRoute(value);
  return route && route !== '/api/time' ? route : '/';
}

export function signInPath(returnPath) {
  return `/dang-nhap?next=${encodeURIComponent(safeReturnPath(returnPath))}`;
}
