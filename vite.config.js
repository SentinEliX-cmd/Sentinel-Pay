import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  // base './' + singlefile → dist/index.html is fully self-contained
  // and works when opened directly from disk (file://), no server needed.
  base: './',
  plugins: [react(), viteSingleFile()],
  server: { port: 5175 },
  build: {
    assetsInlineLimit: 100000000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});