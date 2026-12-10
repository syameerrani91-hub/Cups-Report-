import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Builds the whole studio into ONE self-contained HTML file (dist/index.html)
// that runs offline in any modern browser. No server is needed.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  base: './',
  build: { chunkSizeWarningLimit: 20000, assetsInlineLimit: 100000000 },
});
