import { resolve } from 'path';
import { defineConfig } from 'vite';
import { getCountdownSnapshot } from './src/tet/lunar.js';

function localTimeApiMiddleware() {
  const attach = (middlewares) => {
    middlewares.use('/api/time', (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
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
    });
  };

  return {
    name: 'tet-local-time-api',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [localTimeApiMiddleware()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        sinhNhat: resolve(__dirname, 'sinh-nhat/index.html'),
      },
    },
  },
});
