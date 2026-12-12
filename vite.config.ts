import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

// Tauri expects a fixed dev port and no screen clearing.
export default defineConfig({
  plugins: [preact()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'] },
});
