import { resolve } from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        sinhNhat: resolve(__dirname, 'sinh-nhat/index.html'),
      },
    },
  },
});
