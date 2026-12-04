import { resolve } from 'path';
import { defineConfig } from 'vite';
import { getCountdownSnapshot } from './src/tet/lunar.js';

function localApiAndCleanUrlsPlugin() {
  const cleanRoutes = new Map([
    ['/dem-nguoc-tet', '/dem-nguoc-tet/index.html'],
    ['/sinh-nhat', '/sinh-nhat/index.html'],
    ['/dong-ho', '/dong-ho/index.html'],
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
  plugins: [localApiAndCleanUrlsPlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        demNguocTet: resolve(__dirname, 'dem-nguoc-tet/index.html'),
        sinhNhat: resolve(__dirname, 'sinh-nhat/index.html'),
        dongHo: resolve(__dirname, 'dong-ho/index.html'),
      },
    },
  },
});
