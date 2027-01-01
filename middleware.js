import { protectRequest } from './server/session.js';
import { protectedRoute } from './server/routes.js';

function securityHeaders(pathname) {
  const route = protectedRoute(pathname);
  const login = /^\/dang-nhap(?:\.html)?\/?$/.test(pathname);
  if (!route && !login) return {};

  const headers = { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin' };
  if (login || ['/tro-choi-tet','/tro-choi-vui-ve','/xe-tang','/bong-nay','/me-cung','/lau-dai','/bat-dong-vat','/quay-so','/tai-khoan','/bau-cua','/rut-tham','/tien-len'].includes(route)) {
    let connections = "'self'";
    try {
      const api = new URL(process.env.VITE_SUPABASE_URL ?? '');
      if (api.protocol === 'https:') connections += ` ${api.origin} wss://${api.host}`;
    } catch { /* The page can still report missing configuration. */ }
    headers['Content-Security-Policy'] = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src ${connections}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`;
  }
  return headers;
}

export default async function middleware(request) {
  const decision = await protectRequest(request, process.env);
  // Vercel uses this response header to continue routing to the static output.
  return decision.response ?? new Response(null, { headers: { ...decision.headers,
    ...securityHeaders(new URL(request.url).pathname), 'x-middleware-next': '1' } });
}

export const config = {
  matcher: ['/((?!assets/|HN/|audio/|images/|img/|favicon.ico).*)'],
};
