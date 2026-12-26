import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const TESTS_DEL_SERVIDOR = ['src/{servidor,datos}/**/*.test.ts', 'pruebas/**/*.test.ts'];

// La interfaz. El servidor se compila con vite.servidor.config.ts.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist/interfaz' },
  // `npm run dev` pide los datos a `npm run preview`, que se lanza aparte.
  server: { proxy: { '/api/': 'http://localhost:4173' } },
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'interfaz', environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], exclude: TESTS_DEL_SERVIDOR },
      },
      {
        extends: true,
        // Arrancar PGlite tarda más que un test normal.
        test: { name: 'servidor', environment: 'node', include: TESTS_DEL_SERVIDOR, testTimeout: 30_000, hookTimeout: 30_000 },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/main.tsx'],
      reporter: ['text', 'cobertura'],
    },
  },
});
