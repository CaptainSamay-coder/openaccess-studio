import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  test: {
    // Serialize the JVM-backed Access integration tests to avoid HSQLDB class-loading flakiness.
    maxWorkers: 1,
    testTimeout: 30000
  }
});
