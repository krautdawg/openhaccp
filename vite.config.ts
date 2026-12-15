import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { BRAND } from './src/shared/brand.ts';

export default defineConfig({
  root: 'src/web',
  plugins: [
    react(),
    // Name, favicon and theme colour of index.html come from shared/brand.ts.
    { name: 'brand', transformIndexHtml: (html) => html.replaceAll('%BRAND_NAME%', BRAND.name).replaceAll('%BRAND_THEME%', BRAND.themeColor).replaceAll('%BRAND_FAVICON%', BRAND.favicon) },
  ],
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3401', '/manifest.webmanifest': 'http://localhost:3401' } },
});
