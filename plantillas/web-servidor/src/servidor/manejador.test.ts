import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { crearBaseDePruebas } from '../../pruebas/base';
import { crearManejador } from './manejador';

const registro = vi.spyOn(console, 'error');
beforeEach(() => { registro.mockReset(); });
afterEach(() => { expect(JSON.stringify(registro.mock.calls)).not.toMatch(/clave|privado/); });

test('/salud responde 200 con el commit si la base contesta', async () => {
  const r = await crearManejador({ consultar: async () => [], commit: 'abc' })(new Request('https://x/salud'));
  expect([r.status, r.headers.get('cache-control'), await r.json()]).toEqual([200, 'no-store', { estado: 'bien', commit: 'abc' }]);
  expect(registro).not.toHaveBeenCalled();
});

test('/salud pregunta de verdad a la base', async () => {
  const { consultar, cerrar } = await crearBaseDePruebas();
  const r = await crearManejador({ consultar, commit: 'abc' })(new Request('https://x/salud'));
  await cerrar();
  const cerrada = await crearManejador({ consultar, commit: 'abc' })(new Request('https://x/salud'));
  expect([r.status, cerrada.status]).toEqual([200, 503]);
});

test('/salud responde 503 sin detalles si la base falla', async () => {
  const consultar = async () => { throw new Error('postgres://usuario:clave@servidor'); };
  const r = await crearManejador({ consultar, commit: 'abc' })(new Request('https://x/salud?a=privado'));
  expect([r.status, await r.json()]).toEqual([503, { estado: 'sin-base', commit: 'abc' }]);
  expect(registro.mock.calls).toEqual([['GET /salud: Error']]);
});

test('/salud responde 503 si la base no contesta a tiempo', async () => {
  const consultar = () => new Promise<never>(() => {});
  const r = await crearManejador({ consultar, commit: 'abc', esperaSaludMs: 10 })(new Request('https://x/salud'));
  expect([r.status, await r.json()]).toEqual([503, { estado: 'sin-base', commit: 'abc' }]);
  expect(registro.mock.calls).toEqual([['GET /salud: TimeoutError']]);
});

test('una ruta de /api/ que no existe responde 404 en JSON', async () => {
  const r = await crearManejador({ consultar: async () => [], commit: 'abc' })(new Request('https://x/api/nada'));
  expect([r.status, r.headers.get('content-type'), await r.json()]).toEqual([404, 'application/json', { error: 'No existe' }]);
});

test('una ruta responde solo a su método y recibe la conexión', async () => {
  const manejar = crearManejador({
    consultar: async () => [], commit: 'abc',
    rutas: { 'GET /api/filas': async (_, consultar) => Response.json(await consultar('select 1')) },
  });
  const estados = await Promise.all(['GET', 'POST'].map(async method => (await manejar(new Request('https://x/api/filas?a=1', { method }))).status));
  expect(estados).toEqual([200, 404]);
});

test('un error en una ruta responde 500 sin su mensaje', async () => {
  const falla = async () => { throw new Error('postgres://usuario:clave@servidor'); };
  const r = await crearManejador({ consultar: async () => [], commit: 'abc', rutas: { 'GET /api/falla': falla } })(
    new Request('https://x/api/falla'));
  expect([r.status, await r.json()]).toEqual([500, { error: 'Error interno' }]);
});

test.each([
  ['un error de la base, su SQLSTATE', Object.assign(new Error('dato privado'), { code: '23505' }), '23505'],
  ['un código que no es un SQLSTATE, el nombre', Object.assign(new TypeError('dato privado'), { code: 'dato privado' }), 'TypeError'],
  ['algo que no es un error, solo que no lo es', 'dato privado', 'desconocido'],
])('de un 500 se registra la ruta y, de %s', async (_, error, esperado) => {
  const rutas = { 'POST /api/falla': async () => { throw error; } };
  await crearManejador({ consultar: async () => [], commit: 'abc', rutas })(new Request('https://x/api/falla?a=privado', { method: 'POST' }));
  expect(registro.mock.calls).toEqual([[`POST /api/falla: ${esperado}`]]);
});

test('el SQLSTATE de un error real de la base llega al registro', async () => {
  const { consultar, cerrar } = await crearBaseDePruebas();
  const rutas = { 'GET /api/falla': async () => Response.json(await consultar('select $1::int', ['privado'])) };
  await crearManejador({ consultar, commit: 'abc', rutas })(new Request('https://x/api/falla'));
  await cerrar();
  expect(registro.mock.calls).toEqual([['GET /api/falla: 22P02']]);
});
