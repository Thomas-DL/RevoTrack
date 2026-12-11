import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    // Le cœur métier est du TypeScript : il est intégré au bundle au lieu
    // d'être chargé depuis node_modules.
    build: { externalizeDeps: { exclude: ['@revotrack/core'] } },
  },
  preload: {},
  renderer: {
    resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
    plugins: [react(), tailwindcss()],
  },
});
