import { existsSync, readdirSync } from 'fs';
import { extname, resolve } from 'path';
import { defineConfig } from 'vite';
import { getCountdownSnapshot } from './src/tet/lunar.js';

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

function localApiAndCleanUrlsPlugin() {
  const cleanRoutes = new Map([
    ['/dem-nguoc-tet', '/dem-nguoc-tet/index.html'],
    ['/sinh-nhat', '/sinh-nhat/index.html'],
    ['/dong-ho', '/dong-ho/index.html'],
    ['/tro-choi-tet', '/tro-choi-tet.html'],
  ]);

  const attach = (middlewares) => {
    middlewares.use((req, res, next) => {
      const [pathname, query] = (req.url || '').split('?');
      const normalized = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;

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

export default defineConfig({
  plugins: [localApiAndCleanUrlsPlugin(), hnWallpapersPlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        demNguocTet: resolve(__dirname, 'dem-nguoc-tet/index.html'),
        ...(existsSync(resolve(__dirname, 'sinh-nhat/index.html')) && {
          sinhNhat: resolve(__dirname, 'sinh-nhat/index.html'),
        }),
        dongHo: resolve(__dirname, 'dong-ho/index.html'),
        troChoiTet: resolve(__dirname, 'tro-choi-tet.html'),
      },
    },
  },
});
