import { expect, test } from 'vitest';
import worker from './worker';

test('sin BASE_URL el Worker arranca y /salud responde 503 con el commit', async () => {
  const r = await worker.fetch(new Request('https://x/salud'), { COMMIT: 'abc' });
  expect([r.status, await r.json()]).toEqual([503, { estado: 'sin-base', commit: 'abc' }]);
});
