import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { sentenciasRol } from '../plantillas/web-servidor/.github/despliegue/lib/rol.ts';

const CLAVE = '0123456789abcdef'.repeat(4);

describe('la clave', () => {
  test.each([
    ['vacía', ''], ['con comillas', `${CLAVE.slice(0, 63)}'`], ['en mayúsculas', CLAVE.toUpperCase()],
    ['de 63 caracteres', CLAVE.slice(1)], ['de 65 caracteres', `${CLAVE}0`], ['con un salto de línea al final', `${CLAVE}\n`],
  ])('%s lanza sin mostrarla', (_, clave) => {
    let mensaje = '';
    try { sentenciasRol(clave); } catch (e) { mensaje = (e as Error).message; }
    expect(mensaje).toBe('La clave del usuario aplicacion debe tener 64 caracteres hexadecimales en minúscula');
  });

  test('una válida va en el SQL', () => expect(sentenciasRol(CLAVE)).toContain(`password '${CLAVE}'`));
  test('null no pone contraseña', () => expect(sentenciasRol(null)).not.toMatch(/password/i));
});

describe('en una base', () => {
  let base: PGlite;
  const clave = async () => (await base.query<{ rolpassword: string | null }>(
    "select rolpassword from pg_authid where rolname = 'aplicacion'")).rows[0].rolpassword;

  beforeAll(async () => {
    base = new PGlite();
    await base.exec(sentenciasRol(null));
    await base.exec('create table v (id serial primary key, total int not null)');
  }, 60_000);
  afterAll(() => base.close());

  test('se puede ejecutar otra vez, y entonces pone la clave', async () => {
    expect(await clave()).toBeNull();
    await base.exec(sentenciasRol(CLAVE));
    expect(await clave()).toMatch(/^SCRAM-SHA-256\$/);
  });

  test('sin clave no quita la que había', async () => {
    await base.exec(sentenciasRol(CLAVE));
    await base.exec(sentenciasRol(null));
    expect(await clave()).toMatch(/^SCRAM-SHA-256\$/);
  });

  test('aplicacion lee y escribe una tabla creada después, con su secuencia', async () => {
    await base.exec('set role aplicacion');
    try {
      await base.exec('insert into v (total) values (1), (2); update v set total = 5 where total = 1; delete from v where total = 2');
      expect((await base.query('select id, total from v')).rows).toEqual([{ id: 1, total: 5 }]);
    } finally {
      await base.exec('reset role');
    }
  });

  test.each(['create table z (a int)', 'alter table v add column m int', 'drop table v', 'truncate v', 'create schema s'])(
    'aplicacion no puede: %s', async sql => {
      await base.exec('set role aplicacion');
      try {
        await expect(base.exec(sql)).rejects.toMatchObject({ code: '42501' });
      } finally {
        await base.exec('reset role');
      }
    });
});
