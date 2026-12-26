import { neonConfig } from '@neondatabase/serverless';
import { afterEach, expect, test } from 'vitest';
import { conectar } from './conexion';

afterEach(() => { neonConfig.fetchFunction = undefined; });

test('manda el texto y los valores por separado y devuelve las filas', async () => {
  let cuerpo: unknown;
  neonConfig.fetchFunction = async (_url: string, opciones: { body: string }) => {
    cuerpo = JSON.parse(opciones.body);
    return Response.json({ fields: [{ name: 'total', dataTypeID: 23 }], rows: [['7']], command: 'SELECT', rowCount: 1 });
  };
  const filas = await conectar('postgres://usuario:clave@servidor.example/base')<{ total: number }>('select $1::int as total', [7]);
  expect(filas).toEqual([{ total: 7 }]);
  expect(cuerpo).toMatchObject({ query: 'select $1::int as total', params: ['7'] });
});

test.each(['', 'esto no es una dirección'])('con la dirección %j falla la consulta, no la conexión', async url => {
  const consultar = conectar(url);
  await expect(consultar('select 1')).rejects.toThrow();
});
