import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', assetsDir: 'build', chunkSizeWarningLimit: 1200 },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 5173 },
  test: { environment: 'node', include: ['tests/**/*.test.js'] },
});
