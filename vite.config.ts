/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Static, relative-path build: dist/index.html at root, no CDN, all assets bundled locally.
export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  test: {
    include: ['src/**/__tests__/**/*.test.ts'],
    environment: 'node',
  },
});
