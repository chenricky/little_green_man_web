import { defineConfig } from 'vite';

// base './' keeps the build working from any sub-path (GitHub Pages project sites, local preview, Capacitor later)
export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'es2020', chunkSizeWarningLimit: 900 },
  server: { host: true, port: 5173 },
});
