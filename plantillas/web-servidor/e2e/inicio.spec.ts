import { expect, test } from '@playwright/test';

test('la página de inicio muestra el nombre del proyecto', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('__NOMBRE__');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('__NOMBRE__');
});

test('/salud responde 200: el servidor llega a la base', async ({ request }) => {
  const respuesta = await request.get('/salud');
  expect(respuesta.status()).toBe(200);
  expect(await respuesta.json()).toMatchObject({ estado: 'bien' });
});
