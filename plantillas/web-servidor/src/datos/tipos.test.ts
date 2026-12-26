// La base de pruebas y Neon tienen que devolver lo mismo. Si no, los tests pasan con un tipo que en producción no llega.
import { PGlite } from '@electric-sql/pglite';
import { neonConfig } from '@neondatabase/serverless';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { conectar, type Consultar } from './conexion';
import { crearBaseDePruebas } from '../../pruebas/base';

let postgres: PGlite;
let pruebas: Awaited<ReturnType<typeof crearBaseDePruebas>>;
const neon: Consultar = conectar('postgres://usuario:clave@servidor.example/base');

beforeAll(async () => {
  postgres = new PGlite();
  pruebas = await crearBaseDePruebas();
  // El servicio de Neon responde con el texto que da Postgres, sin interpretar. Aquí ese texto lo da un Postgres de verdad.
  const sinInterpretar = new Proxy({}, { get: () => (texto: string) => texto });
  neonConfig.fetchFunction = async (_url: string, { body }: { body: string }) => {
    const { query, params } = JSON.parse(body) as { query: string; params: unknown[] };
    const { fields, rows } = await postgres.query<unknown[]>(query, params, { rowMode: 'array', parsers: sinInterpretar });
    return Response.json({ fields, rows, command: 'SELECT', rowCount: rows.length });
  };
});
afterAll(async () => {
  neonConfig.fetchFunction = undefined;
  await Promise.all([postgres.close(), pruebas.cerrar()]);
});

test.each([
  '5::int', '5::smallint', '5::bigint', '9007199254740993::bigint', 'count(*)', 'sum(1::int)', 'avg(1::int)', '1.50::numeric', '1.5::real',
  '1.5::double precision', 'true', 'false', "'a'::text", "'a'::varchar", "'0b1e6d5a-7c1f-4d2e-9a3b-1c2d3e4f5a6b'::uuid",
  "'2026-01-02'::date", "'infinity'::date", "'2026-01-02 03:04:05.678'::timestamp", "'2026-01-02 03:04:05.678+02'::timestamptz",
  "'03:04:05'::time", "'1 day 02:00'::interval",
  `'{"a": [1, null, "b"]}'::json`, `'{"a": [1, null, "b"]}'::jsonb`, "'null'::jsonb", "'\\x0001ff'::bytea",
  'array[1, null, 3]::int[]', 'array[1, 2]::bigint[]', 'array[1.5]::numeric[]', "array['a', null, 'b,\"c']::text[]", 'array[true, false]',
  "array['2026-01-02', null]::date[]", "array['2026-01-02 03:04:05']::timestamp[]", "array['2026-01-02 03:04:05+00']::timestamptz[]",
  `array['{"a": 1}']::jsonb[]`, `array['{"a": 1}']::json[]`, "array['\\x01']::bytea[]", "'{}'::int[]", 'array[[1, 2], [3, 4]]',
  'null::bigint', 'null::date', 'null::int[]',
])('%s llega igual de las dos bases', async expresion => {
  const consulta = `select ${expresion} as v`;
  expect(await pruebas.consultar(consulta)).toStrictEqual(await neon(consulta));
});

test.each([
  ['5::bigint', '5'], ['array[5]::bigint[]', ['5']], ['1.50::numeric', '1.50'], ['array[1.50]::numeric[]', ['1.50']],
  // Una fecha sin zona no se convierte en `Date`: cambiaría de día según la zona de la máquina.
  ["'2026-01-02'::date", '2026-01-02'], ["'2026-01-02 03:04:05'::timestamp", '2026-01-02 03:04:05'],
  ["array['2026-01-02']::date[]", ['2026-01-02']], ["array['2026-01-02 03:04:05']::timestamp[]", ['2026-01-02 03:04:05']],
  ["'2026-01-02 03:04:05+02'::timestamptz", new Date('2026-01-02T01:04:05Z')],
])('%s llega como dice docs/arquitectura.md', async (expresion, esperado) => {
  for (const consultar of [pruebas.consultar, neon]) expect(await consultar(`select ${expresion} as v`)).toStrictEqual([{ v: esperado }]);
});
