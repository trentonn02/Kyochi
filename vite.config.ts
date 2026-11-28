import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // only watch the web app's sources: Rust builds (src-tauri/target) and installers being written lock files
  // on Windows and crash the watcher (EBUSY); the data/tool folders are large and never change while developing
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/*.exe', '**/data/**', '**/tools/**', '**/dist/**', '**/*.zip'] },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as any);
