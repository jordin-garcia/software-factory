import { defineConfig, devices } from '@playwright/test';

const URL_LOCAL = 'http://localhost:4173';
// Con URL_BASE se prueba esa dirección, por ejemplo una vista previa, y no se arranca nada.
const publicada = process.env.URL_BASE;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: publicada || URL_LOCAL },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: publicada
    ? undefined
    : { command: 'npm run build && npm run preview', url: `${URL_LOCAL}/salud`, reuseExistingServer: !process.env.CI },
});
