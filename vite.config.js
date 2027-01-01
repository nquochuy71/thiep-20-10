import { readdirSync } from 'fs';
import { extname, resolve } from 'path';
import { Readable } from 'node:stream';
import { defineConfig, loadEnv } from 'vite';
import { getCountdownSnapshot } from './src/tet/lunar.js';
import { handleSession, protectRequest } from './server/session.js';

const HN_VIRTUAL_ID = 'virtual:hn-wallpapers';
const HN_RESOLVED_ID = '\0' + HN_VIRTUAL_ID;
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif']);

function hnWallpapersPlugin() {
  const hnDir = resolve(__dirname, 'public/HN');

  const scanWallpapers = () => {
    try {
      return readdirSync(hnDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && IMAGE_EXTS.has(extname(entry.name).toLowerCase()))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
        .map((name) => `/HN/${encodeURIComponent(name)}`);
    } catch {
      return [];
    }
  };

  return {
    name: 'hn-wallpapers-virtual-manifest',
    resolveId(id) {
      if (id === HN_VIRTUAL_ID) return HN_RESOLVED_ID;
      return null;
    },
    load(id) {
      if (id === HN_RESOLVED_ID) {
        const list = scanWallpapers();
        return `export const HN_WALLPAPERS = ${JSON.stringify(list)};`;
      }
      return null;
    },
  };
}

function localApiAndCleanUrlsPlugin(env) {
  const cleanRoutes = new Map([
    ['/dem-nguoc-tet', '/dem-nguoc-tet/index.html'],
    ['/dong-ho', '/dong-ho/index.html'],
    ['/tro-choi-tet', '/tro-choi-tet.html'],
    ['/tro-choi-vui-ve', '/tro-choi-vui-ve.html'],
    ['/xe-tang', '/xe-tang.html'],
    ['/bong-nay', '/bong-nay.html'],
    ['/me-cung', '/me-cung.html'],
    ['/lau-dai', '/lau-dai.html'],
    ['/bat-dong-vat', '/bat-dong-vat.html'],
    ['/quay-so', '/quay-so.html'],
    ['/bau-cua', '/bau-cua.html'],
    ['/rut-tham', '/rut-tham.html'],
    ['/tien-len', '/tien-len.html'],
    ['/tai-khoan', '/tai-khoan.html'],
    ['/dang-nhap', '/dang-nhap.html'],
  ]);

  const attach = (middlewares) => {
    middlewares.use(async (req, res, next) => {
      const [pathname, query] = (req.url || '').split('?');
      const normalized = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;

      const write = async (response) => {
        res.statusCode = response.status;
        response.headers.forEach((value, name) => res.setHeader(name, value));
        res.end(Buffer.from(await response.arrayBuffer()));
      };
      try {
        const sessionEndpoint = normalized === '/api/session' || normalized === '/api/session.html';
        const protocol = req.socket.encrypted ? 'https' : 'http';
        const request = new Request(new URL(req.url, `${protocol}://${req.headers.host}`), {
          method: req.method, headers: req.headers,
          ...(sessionEndpoint && req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
        });
        if (sessionEndpoint) { await write(await handleSession(request, env, { local: true })); return; }
        const protection = await protectRequest(request, env);
        if (protection.response) { await write(protection.response); return; }
        for (const [name, value] of Object.entries(protection.headers ?? {})) res.setHeader(name, value);
      } catch (error) {
        next(error);
        return;
      }

      if (normalized === '/api/time' && (req.method === 'GET' || req.method === 'HEAD')) {
        const serverEpochMs = Date.now();
        const payload = {
          ok: true,
          source: 'local-api',
          serverEpochMs,
          ...getCountdownSnapshot(serverEpochMs),
        };
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload));
        return;
      }

      if (cleanRoutes.has(normalized)) {
        const dest = cleanRoutes.get(normalized);
        req.url = query ? `${dest}?${query}` : dest;
      }

      next();
    });
  };

  return {
    name: 'tet-local-api-and-clean-urls',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

// Inject after Vite bundles the page. A normal module tag here would be
// merged into the deferred UI entry and wait for all its dependencies.
function sessionWarmupPlugin() {
  return {
    name: 'session-warmup',
    transformIndexHtml(html, { path, bundle }) {
      if (!/^\/(index|tro-choi-tet|tro-choi-vui-ve|xe-tang|bong-nay|me-cung|lau-dai|bat-dong-vat|quay-so|bau-cua|rut-tham|tien-len|tai-khoan)\.html$/.test(path)) return;
      const entry = bundle && Object.values(bundle).find(chunk => chunk.isEntry && chunk.name === 'sessionStart');
      const src = entry ? '/' + entry.fileName : '/src/auth/warmup.js';
      return [{ tag:'script', attrs:{ type:'module', async:true, src }, injectTo:'head-prepend' }];
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [localApiAndCleanUrlsPlugin(loadEnv(mode, __dirname, '')), hnWallpapersPlugin(), sessionWarmupPlugin()],
  build: {
    rollupOptions: {
      input: {
        sessionStart: resolve(__dirname, 'src/auth/warmup.js'),
        main: resolve(__dirname, 'index.html'),
        demNguocTet: resolve(__dirname, 'dem-nguoc-tet/index.html'),
        dongHo: resolve(__dirname, 'dong-ho/index.html'),
        troChoiTet: resolve(__dirname, 'tro-choi-tet.html'),
        troChoiVuiVe: resolve(__dirname, 'tro-choi-vui-ve.html'),
        xeTang: resolve(__dirname, 'xe-tang.html'),
        bongNay: resolve(__dirname, 'bong-nay.html'),
        meCung: resolve(__dirname, 'me-cung.html'),
        lauDai: resolve(__dirname, 'lau-dai.html'),
        batDongVat: resolve(__dirname, 'bat-dong-vat.html'),
        wheel: resolve(__dirname, 'quay-so.html'),
        bauCua: resolve(__dirname, 'bau-cua.html'),
        rutTham: resolve(__dirname, 'rut-tham.html'),
        tienLen: resolve(__dirname, 'tien-len.html'),
        accounts: resolve(__dirname, 'tai-khoan.html'),
        dangNhap: resolve(__dirname, 'dang-nhap.html'),
      },
    },
  },
}));
