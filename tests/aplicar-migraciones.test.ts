import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  aplicarMigraciones, ErrorMigracion, leerMigraciones, type Conexion, type Migracion,
} from '../plantillas/web-servidor/.github/despliegue/lib/migraciones.ts';
import { sentenciasRol } from '../plantillas/web-servidor/.github/despliegue/lib/rol.ts';

const m1: Migracion = { nombre: '0001_a.sql', sql: 'create table v (a int)' };
const m2: Migracion = { nombre: '0002_b.sql', sql: 'insert into v values (2)' };
const m3: Migracion = { nombre: '0003_c.sql', sql: 'insert into v values (3)' };

let base: PGlite;
let c: Conexion;
/** Lo que se envió a la base, en orden. */
let envios: string[];

const conexion = (b: PGlite): Conexion => ({
  ejecutar: async sql => { envios.push(sql); await b.exec(sql); },
  consultar: async (sql, valores) => { envios.push(sql); return (await b.query<Record<string, unknown>>(sql, valores)).rows; },
});
const filas = async (sql: string) => (await base.query<Record<string, unknown>>(sql)).rows;
const valores = async () => (await filas('select a from v order by a')).map(f => f.a);
const anotadas = async () => (await filas('select nombre from factory.migraciones order by nombre')).map(f => f.nombre);
const hay = async (tabla: string) => (await filas(`select to_regclass('${tabla}') is not null as hay`))[0].hay;
const fallo = (migraciones: Migracion[], con = c) => aplicarMigraciones(con, migraciones).then(() => { throw new Error('No ha fallado'); }, (e: ErrorMigracion) => e);

beforeAll(async () => { base = new PGlite(); await base.waitReady; }, 60_000);
afterAll(() => base.close());
// Vaciarla es mucho más rápido que crear otra.
beforeEach(async () => {
  await base.exec('rollback');
  await base.exec('discard all');
  await base.exec(`drop schema if exists factory, otro, public cascade; create schema public; ${sentenciasRol(null)}`);
  envios = [];
  c = conexion(base);
});

/** Hace lo que diga `hacer` migrando con un usuario normal, como en Neon: el de PGlite es superusuario. */
async function conUsuarioNormal(hacer: (con: Conexion) => Promise<void>) {
  const [{ b }] = await filas('select current_database() as b');
  await base.exec(`create role migra createrole; alter schema public owner to migra; grant create on database ${b} to migra; set role migra; ${sentenciasRol(null)} reset role`);
  try {
    await hacer({ ...c, ejecutar: async s => c.ejecutar(s.replace('set local role none', 'set local role migra')) });
  } finally {
    for (const s of ['rollback', 'reset role', 'drop schema if exists factory cascade', 'drop owned by migra cascade', 'drop role migra']) await base.exec(s);
  }
}

describe('aplicar', () => {
  test('aplica las pendientes en orden y, repetida, no hace nada', async () => {
    expect(await aplicarMigraciones(c, [m1, m2])).toEqual(['0001_a.sql', '0002_b.sql']);
    expect(await aplicarMigraciones(c, [m1, m2])).toEqual([]);
    expect(await aplicarMigraciones(c, [m1, m2, m3])).toEqual(['0003_c.sql']);
    expect(await valores()).toEqual([2, 3]);
  });

  test('sin migraciones no crea nada', async () => {
    expect(await aplicarMigraciones(c, [])).toEqual([]);
    expect(await hay('factory.migraciones')).toBe(false);
  });

  test('si una falla, no deja nada suyo y conserva las anteriores', async () => {
    const mala = { nombre: '0002_b.sql', sql: 'create table w (a int); insert into v values (1); select 1/0; insert into v values (4)' };
    expect((await fallo([m1, mala, m3])).message).toBe('0002_b.sql: falló con el código 22012');
    expect(await hay('w')).toBe(false);
    expect(await valores()).toEqual([]);
    expect(await anotadas()).toEqual(['0001_a.sql']);
    expect(await aplicarMigraciones(c, [m1, m2])).toEqual(['0002_b.sql']);
  });

  test('un fallo que solo salta al confirmar también la deshace', async () => {
    const mala = { nombre: '0001_a.sql', sql: `create table p (a int primary key);
      create table h (a int references p deferrable initially deferred); insert into h values (7)` };
    expect((await fallo([mala])).message).toBe('0001_a.sql: falló con el código 23503');
    expect(await hay('p')).toBe(false);
  });

  test('cada una lleva los dos límites de tiempo', async () => {
    const ver = (n: string) => ({ nombre: n, sql: `${n === '0001_a.sql' ? 'create table l (lock text, sentencia text);' : ''}
      insert into l values (current_setting('lock_timeout'), current_setting('statement_timeout'))` });
    await aplicarMigraciones(c, [ver('0001_a.sql'), ver('0002_b.sql')]);
    expect(await filas('select * from l')).toEqual(Array(2).fill({ lock: '5s', sentencia: '1min' }));
  });

  test('sin el usuario aplicacion lanza antes de tocar nada', async () => {
    await base.exec('alter role aplicacion rename to otro_usuario');
    try {
      expect((await fallo([m1])).message).toMatch(/usuario aplicacion/);
      expect(await filas("select to_regnamespace('factory') is null and to_regclass('v') is null as nada")).toEqual([{ nada: true }]);
    } finally {
      await base.exec('alter role otro_usuario rename to aplicacion');
    }
  });

  test.each(['select * from factory.migraciones', 'delete from factory.migraciones', "insert into factory.migraciones values ('0009_x.sql', 'x')", 'create table factory.x (a int)'])(
    'aplicacion no puede: %s', async sql => {
      await aplicarMigraciones(c, [m1]);
      await base.exec('set role aplicacion');
      await expect(base.exec(sql)).rejects.toMatchObject({ code: '42501' });
      await base.exec('select * from v');
    });
});

describe('el registro y la carpeta', () => {
  /** Que el fallo llega antes de cambiar nada. */
  async function sinTocar(migraciones: Migracion[], mensaje: RegExp) {
    const antes = await anotadas();
    const error = await fallo(migraciones);
    expect(error).toBeInstanceOf(ErrorMigracion);
    expect(error.message).toMatch(mensaje);
    expect(await anotadas()).toEqual(antes);
    expect(await valores()).toEqual([2]);
  }

  test('una migración aplicada cuyo contenido cambió lanza', async () => {
    await aplicarMigraciones(c, [m1, m2]);
    await sinTocar([m1, { ...m2, sql: 'insert into v values (99)' }, m3], /^0002_b\.sql: cambió después de aplicarse/);
  });

  test('una aplicada que no está en la carpeta lanza y nombra el flujo revertir', async () => {
    await aplicarMigraciones(c, [m1, m2]);
    await sinTocar([m1], /^0002_b\.sql: .*no está en la carpeta.*revertir/);
    await sinTocar([m1, { nombre: '0002_z.sql', sql: m2.sql }, m3], /^0002_b\.sql: .*no está en la carpeta/);
  });

  test('una pendiente anterior a otra ya aplicada lanza', async () => {
    await aplicarMigraciones(c, [m1, m2, m3]);
    await base.exec("delete from factory.migraciones where nombre = '0002_b.sql'; delete from v where a = 3");
    await sinTocar([m1, m2, m3], /^0002_b\.sql: .*sin aplicar.*0003_c\.sql/);
  });

  test('los saltos de línea de Windows no cambian la huella', async () => {
    const lineas = 'create table v (\n  a int\n)';
    await aplicarMigraciones(c, [{ ...m1, sql: lineas }]);
    expect(await aplicarMigraciones(c, [{ ...m1, sql: lineas.replaceAll('\n', '\r\n') }])).toEqual([]);
  });

  test('la huella es el SHA-256 del SQL', async () => {
    await aplicarMigraciones(c, [{ nombre: '0001_a.sql', sql: 'select 1' }]);
    expect(await filas('select huella from factory.migraciones')).toEqual([{ huella: '822ae07d4783158bc1912bb623e5107cc9002d519e1143a9c200ed6ee18b6d0f' }]);
  });
});

describe('una migración que toca el registro', () => {
  const HUELLA_M2 = createHash('sha256').update(m2.sql).digest('hex');
  test.each([
    ['anota la siguiente', `insert into factory.migraciones (nombre, huella) values ('0003_c.sql', '${HUELLA_M2}')`],
    ['borra una anterior', 'delete from factory.migraciones'],
    ['cambia la huella de una anterior', "update factory.migraciones set huella = 'x'"],
    ['cambia la fecha de una anterior', "update factory.migraciones set aplicada = '2020-01-01'"],
    ['borra el registro', 'drop table factory.migraciones'],
    ['borra el esquema', 'drop schema factory cascade'],
    ['esconde el registro al leerlo', `alter table factory.migraciones enable row level security, force row level security;
      create policy p on factory.migraciones for insert with check (true); create policy q on factory.migraciones for select using (nombre = '0001_a.sql')`],
  ])('si %s, falla y se deshace entera', async (_, sql) => {
    // A un superusuario no le afectan las políticas.
    await conUsuarioNormal(async con => {
      await aplicarMigraciones(con, [m1]);
      const antes = await filas('select * from factory.migraciones');
      const error = await fallo([m1, { nombre: '0002_b.sql', sql: `create table w (a int); ${sql}` }], con);
      expect(error.message).toMatch(/^0002_b\.sql: ha cambiado el registro de migraciones/);
      expect(await hay('w')).toBe(false);
      expect(await filas('select * from factory.migraciones')).toEqual(antes);
    });
  });

  test('la primera tampoco puede anotar la segunda', async () => {
    const lista = [{ ...m1, sql: `${m1.sql}; insert into factory.migraciones (nombre, huella) values ('0002_b.sql', '${HUELLA_M2}')` }, m2];
    expect((await fallo(lista)).message).toMatch(/^0001_a\.sql: ha cambiado el registro/);
    expect(await hay('v')).toBe(false);
    expect(await hay('factory.migraciones')).toBe(false);
  });

  test.each([
    ['a aplicacion, el esquema', 'grant usage on schema factory to aplicacion'],
    ['a aplicacion, la tabla', 'grant select on factory.migraciones to aplicacion'],
    ['a aplicacion, una columna', 'grant update (huella) on factory.migraciones to aplicacion'],
    ['a public, el esquema', 'grant usage on schema factory to public'],
    ['a public, la tabla', 'grant insert on factory.migraciones to public'],
    ['por otro rol', 'create role intermedio; grant select on factory.migraciones to intermedio; grant intermedio to aplicacion'],
    ['por otro rol que no hereda', 'create role intermedio; grant select on factory.migraciones to intermedio; grant intermedio to aplicacion with inherit false'],
    ['por un rol de Postgres', 'grant pg_read_all_data to aplicacion'],
  ])('no puede dar permiso %s', async (_, sql) => {
    expect((await fallo([m1, { nombre: '0002_b.sql', sql: `create table w (a int); ${sql}` }])).message)
      .toMatch(/^0002_b\.sql: el usuario aplicacion tiene permiso sobre el registro/);
    expect(await hay('w')).toBe(false);
    expect(await anotadas()).toEqual(['0001_a.sql']);
    expect(await aplicarMigraciones(c, [m1, m2])).toEqual(['0002_b.sql']);
  });

  // Los permisos por defecto de public llegan a lo que se cree allí, y una vista lee con los permisos de su dueño.
  // El check no ve estas: el nombre del esquema va en un texto.
  const SIN_NOMBRARLO = "select set_config('search_path', 'factory', true);";
  test.each([
    ['una vista', 'create view public.w as select * from migraciones'],
    ['una tabla hija', "create table public.w () inherits (migraciones); insert into public.w values ('0009_x.sql', 'x')"],
    ['una clave ajena', 'create table public.w (a text references migraciones (nombre))'],
  ])('no puede dejar %s que lo use', async (_, sql) => {
    await conUsuarioNormal(async con => {
      expect((await fallo([m1, { nombre: '0002_b.sql', sql: `${SIN_NOMBRARLO} ${sql}` }], con)).message)
        .toMatch(/^0002_b\.sql: el usuario aplicacion tiene permiso sobre el registro.*vista/);
      expect(await hay('w')).toBe(false);
      expect(await anotadas()).toEqual(['0001_a.sql']);
    });
  });

  test('una tabla hija que ya estaba no cuenta como registro', async () => {
    await aplicarMigraciones(c, [m1]);
    await base.exec("create table h () inherits (factory.migraciones); insert into h values ('0002_b.sql', 'x')");
    const error = await fallo([m1, m2]);
    expect(error.message).toMatch(/^El usuario aplicacion tiene permiso sobre el registro/);
    await base.exec('drop table h');
    expect(await aplicarMigraciones(c, [m1, m2])).toEqual(['0002_b.sql']);
  });

  test('una tabla temporal llamada pg_roles no esconde el permiso', async () => {
    const sql = 'grant pg_read_all_data to aplicacion; create temp table pg_roles (oid oid, rolname name)';
    expect((await fallo([{ nombre: '0001_a.sql', sql }])).message).toMatch(/^0001_a\.sql: el usuario aplicacion tiene permiso sobre el registro/);
  });

  test('tablas temporales con nombres del catálogo no rompen las comprobaciones', async () => {
    const temporales = ['pg_roles', 'pg_depend', 'pg_class', 'text', 'regclass'].map(n => `create temp table ${n} (a int);`).join(' ');
    expect(await aplicarMigraciones(c, [{ nombre: '0001_a.sql', sql: temporales }, m1].map((m, i) => ({ ...m, nombre: `000${i + 1}_a.sql` })))).toHaveLength(2);
  });

  test('si ya lo tenía de antes, lo dice sin culpar a ninguna migración', async () => {
    await aplicarMigraciones(c, [m1]);
    await base.exec('grant usage on schema factory to public');
    expect((await fallo([m1, m2])).message).toMatch(/^El usuario aplicacion tiene permiso sobre el registro/);
    expect(await valores()).toEqual([]);
  });

  test('crear tablas y dar permisos en public sigue valiendo', async () => {
    expect(await aplicarMigraciones(c, [m1, { nombre: '0002_b.sql', sql: 'create table w (a int); grant select on w to public' }])).toHaveLength(2);
  });
});

describe('un usuario aplicacion mal creado', () => {
  test('el de la consola de Neon se rechaza antes de migrar, y dice el remedio', async () => {
    await conUsuarioNormal(async con => {
      // Los de la consola pertenecen a `neon_superuser`, que lee y escribe todo.
      await base.exec('create role imita_neon; grant pg_read_all_data, pg_write_all_data to imita_neon; grant imita_neon to aplicacion');
      try {
        const error = await fallo([m1], con);
        expect(error.message).toMatch(/^El usuario aplicacion tiene permiso sobre el registro.*consola de Neon.*sentenciasRol/);
        expect(await filas("select to_regnamespace('factory') is null and to_regclass('v') is null as nada")).toEqual([{ nada: true }]);
      } finally {
        await base.exec('rollback; reset role; drop role imita_neon');
      }
    });
  });

  test.each([
    ['select', 'alter default privileges in schema public revoke select on tables from aplicacion'],
    ['insert', 'alter default privileges in schema public revoke insert on tables from aplicacion'],
    ['update', 'alter default privileges in schema public revoke update on tables from aplicacion'],
    ['delete', 'alter default privileges in schema public revoke delete on tables from aplicacion'],
    ['usage en las secuencias', 'alter default privileges in schema public revoke usage, select on sequences from aplicacion'],
    ['usage en el esquema', 'revoke usage on schema public from aplicacion, public'],
  ])('si le falta %s, lo dice y no deja nada', async (permiso, sql) => {
    await conUsuarioNormal(async con => {
      await base.exec(`set role migra; ${sql}; reset role`);
      const { message } = await fallo([m1], con);
      expect(message).toContain(`(${permiso})`);
      expect(message).toMatch(/sentenciasRol.*mismo usuario que migra/);
      expect(await filas("select count(*)::int as n from pg_class where relnamespace in (select oid from pg_namespace where nspname in ('public', 'factory'))")).toEqual([{ n: 0 }]);
      await base.exec(`set role migra; ${sentenciasRol(null)} reset role`);
      expect(await aplicarMigraciones(con, [m1])).toEqual(['0001_a.sql']);
    });
  });

  test('si los permisos por defecto los dio otro usuario, también', async () => {
    await conUsuarioNormal(async con => {
      await base.exec('set role migra; alter default privileges in schema public revoke all on tables from aplicacion; reset role');
      await base.exec(sentenciasRol(null));
      expect((await fallo([m1], con)).message).toContain('(select, insert, update, delete)');
    });
  });
});

describe('a la vez que otro despliegue', () => {
  test('si el otro aplicó la siguiente mientras tanto, no la repite', async () => {
    let otro = false;
    const con: Conexion = { ...c, ejecutar: async sql => {
      // El otro se cuela entre la primera migración y la segunda.
      if (!otro && sql.startsWith('discard') && await hay('factory.migraciones')) { otro = true; await aplicarMigraciones(c, [m1, m2]); }
      await c.ejecutar(sql);
    } };
    expect(await aplicarMigraciones(con, [m1, m2, m3])).toEqual(['0001_a.sql', '0003_c.sql']);
    expect(await valores()).toEqual([2, 3]);
  });

  test('si el otro tiene el bloqueo, falla sin tocar nada y dice qué hacer', async () => {
    const con: Conexion = { ...c, consultar: async (sql, v) => (/pg_try_advisory_xact_lock/.test(sql) ? [{ libre: false }] : c.consultar(sql, v)) };
    expect((await fallo([m1], con)).message).toMatch(/otro despliegue/);
    expect(await hay('v')).toBe(false);
  });

  test('el bloqueo se toma dentro de la transacción y antes de volver a leer el registro', async () => {
    await aplicarMigraciones(c, [m1]);
    const bloqueo = envios.findIndex(e => /pg_try_advisory_xact_lock/.test(e));
    expect(envios.slice(0, bloqueo).findLast(e => /^(begin|commit|rollback)/.test(e))).toMatch(/^begin/);
    expect(envios.slice(bloqueo, envios.indexOf(m1.sql)).some(e => /factory\.migraciones/.test(e))).toBe(true);
  });
});

describe('una migración que cambia la sesión', () => {
  const ajuste = (nombre: string) => ({ nombre: '0002_b.sql', sql: `create table visto as select current_setting('${nombre}') as valor` });

  test.each([['search_path', 'otro', 'public'], ['client_encoding', 'SQL_ASCII', 'UTF8'], ['statement_timeout', '0', '1min']])(
    'con set_config de %s no afecta a la siguiente', async (nombre, malo, bueno) => {
      await aplicarMigraciones(c, [{ nombre: '0001_a.sql', sql: `create schema otro; select set_config('${nombre}', '${malo}', false)` }, ajuste(nombre)]);
      expect(await filas('select valor from public.visto')).toEqual([{ valor: bueno }]);
    });

  // Lo que ve una conexión nueva tras `alter role … set`: ese es su valor inicial, y `discard all` vuelve a él.
  test.each([
    ['search_path', 'otro', 'public'], ['client_encoding', 'SQL_ASCII', 'UTF8'], ['role', 'aplicacion', 'none'],
    ['datestyle', 'ISO, DMY', 'ISO, MDY'], ['timezone', 'Asia/Tokyo', 'UTC'], ['timezone_abbreviations', 'India', 'Default'],
    ['intervalstyle', 'sql_standard', 'postgres'], ['array_nulls', 'off', 'on'], ['transform_null_equals', 'on', 'off'],
    ['extra_float_digits', '-10', '1'], ['bytea_output', 'escape', 'hex'], ['xmlbinary', 'hex', 'base64'], ['quote_all_identifiers', 'on', 'off'],
    ['default_text_search_config', 'pg_catalog.simple', 'pg_catalog.english'], ['gin_fuzzy_search_limit', '5', '0'],
    ['lc_monetary', 'POSIX', 'C'], ['lc_numeric', 'POSIX', 'C'], ['lc_time', 'POSIX', 'C'],
  ])(
    'con alter role … set %s no afecta a las del siguiente despliegue', async (nombre, malo, bueno) => {
      await base.exec('create schema otro');
      const con: Conexion = { ...c, ejecutar: async sql => {
        await c.ejecutar(sql);
        if (sql === 'discard all') await base.exec(`set ${nombre} = '${malo}'`);
      } };
      await aplicarMigraciones(con, [m1, ajuste(nombre)]);
      await base.exec('discard all');
      expect(await filas('select valor from public.visto')).toEqual([{ valor: bueno }]);
    });

  test('con otra fecha y otra zona horaria guarda los mismos datos', async () => {
    const con: Conexion = { ...c, ejecutar: async sql => {
      await c.ejecutar(sql);
      if (sql === 'discard all') await base.exec("set datestyle = 'ISO, DMY'; set timezone = 'Asia/Tokyo'");
    } };
    await aplicarMigraciones(con, [{ nombre: '0001_a.sql', sql: "create table f as select '01/02/2026'::date as dia, '2026-01-02 03:04'::timestamptz as momento" }]);
    expect(await filas("select dia::text, extract(epoch from momento)::text as s from f")).toEqual([{ dia: '2026-01-02', s: `${Date.UTC(2026, 0, 2, 3, 4) / 1000}.000000` }]);
  });

  test('una tabla temporal no tapa a la de verdad en la siguiente', async () => {
    await aplicarMigraciones(c, [{ nombre: '0001_a.sql', sql: 'create table v (a int); create temp table v (a int)' }, m2]);
    expect(await valores()).toEqual([2]);
  });

  test('si acaba con otro usuario, se anota igual', async () => {
    await aplicarMigraciones(c, [{ nombre: '0001_a.sql', sql: "create table v (a int); select set_config('role', 'aplicacion', false)" }, m2]);
    expect(await anotadas()).toEqual(['0001_a.sql', '0002_b.sql']);
  });

  // El Postgres 19 de PGlite ya no admite `standard_conforming_strings = off`, y el 17 sí. Este doble imita cómo lo trata el 17:
  // cada envío se lee entero con el valor que había antes de ejecutarlo.
  describe('y las barras de los textos, en Postgres 17', () => {
    function postgres17() {
      let deUsuario = 'on', deSesion = 'on', local: string | null = null;
      const lecturas: string[] = [];
      const con: Conexion = {
        consultar: (sql, v) => c.consultar(sql, v),
        ejecutar: async sql => {
          if (sql.startsWith('--')) lecturas.push(local ?? deSesion);
          if (sql === 'discard all') deSesion = deUsuario;
          if (/^(begin|commit|rollback$)/.test(sql)) local = null;
          if (/set local standard_conforming_strings = on/.test(sql)) local = 'on';
          if (sql.includes('set_config')) { deSesion = 'off'; local = null; }
          if (sql.includes('alter role')) deUsuario = 'off';
          await c.ejecutar(sql.startsWith('--') ? 'select 1' : sql);
        },
      };
      return { con, lecturas, conectar: () => { deSesion = deUsuario; local = null; } };
    }
    const normal = { nombre: '0002_b.sql', sql: "-- select 'a\\'" };

    test('set_config no cambia cómo se lee la siguiente', async () => {
      const { con, lecturas } = postgres17();
      await aplicarMigraciones(con, [{ nombre: '0001_a.sql', sql: "-- select set_config('standard_conforming_strings', 'off', false)" }, normal]);
      expect(lecturas).toEqual(['on', 'on']);
    });

    test('alter role … set no cambia cómo se lee la siguiente, ni en esta conexión ni en otra', async () => {
      const { con, lecturas, conectar } = postgres17();
      const primera = { nombre: '0001_a.sql', sql: '-- alter role neondb_owner set standard_conforming_strings = off' };
      await aplicarMigraciones(con, [primera, normal]);
      conectar();
      await aplicarMigraciones(con, [primera, normal, { nombre: '0003_c.sql', sql: '-- select 3' }]);
      expect(lecturas).toEqual(['on', 'on', 'on']);
    });

    test('los ajustes van en un envío anterior al de la migración', async () => {
      await aplicarMigraciones(c, [m1]);
      const sql = envios.indexOf(m1.sql);
      expect(sql).toBeGreaterThan(0);
      expect(envios.slice(0, sql).findLastIndex(e => /set local standard_conforming_strings = on/.test(e)))
        .toBeGreaterThan(envios.slice(0, sql).findLastIndex(e => /^begin/.test(e)));
    });
  });
});

describe('una migración que cierra la transacción', () => {
  test.each([
    ['commit', 'create table w (a int); commit'],
    ['commit y otra', 'create table w (a int); commit; begin; select 1'],
    ['rollback', 'rollback; create table w (a int)'],
    ['commit y un error', 'create table w (a int); commit; select 1/0'],
    ['commit, otra y un error', 'create table w (a int); commit; begin; select 1/0'],
    ['rollback, commit, otra y un error', 'rollback; create table w (a int); commit; begin; select 1/0'],
  ])('con %s falla, avisa y no se anota', async (_, sql) => {
    const error = await fallo([m1, { nombre: '0002_b.sql', sql }, m3]);
    expect(error).toBeInstanceOf(ErrorMigracion);
    expect(error.message).toMatch(/^0002_b\.sql: cerró la transacción por su cuenta.*a medias/);
    expect(await anotadas()).toEqual(['0001_a.sql']);
    expect(await valores()).toEqual([]);
    // El límite: lo que ella misma confirmó no se puede deshacer.
    expect(await hay('w')).toBe(true);
  });
});

describe('si la base corta la comprobación de la transacción', () => {
  const con = (trozo: string, code: string): Conexion => {
    const cortar = (sql: string) => { if (sql.includes(trozo)) throw Object.assign(new Error('x'), { code }); };
    return { ejecutar: async s => { cortar(s); await c.ejecutar(s); }, consultar: async (s, v) => { cortar(s); return c.consultar(s, v); } };
  };
  test.each(['57014', '57P01'])('tras un error, un %s no culpa a la migración', async code =>
    expect((await fallo([{ nombre: '0001_a.sql', sql: 'select 1/0' }], con('rollback to savepoint', code))).message).toBe('0001_a.sql: falló con el código 22012'));

  test('si fue bien, da ese código y no la anota', async () => {
    expect((await fallo([m1], con('pg_current_xact_id_if_assigned', '57014'))).message).toBe('0001_a.sql: falló con el código 57014');
    expect(await hay('v')).toBe(false);
  });
});

describe('los errores', () => {
  const PRIVADO = 'dato-privado';
  /** Todo lo que se podría escribir de un error, también lo que no es enumerable. */
  const todo = (e: Error) => [e.message, e.stack, JSON.stringify([e, e.cause]), inspect(e, { depth: 9, showHidden: true })].join('\n');

  test('el error no contiene el dato que lo causó', async () => {
    const error = await fallo([m1, { nombre: '0002_b.sql', sql: `insert into v values ('${PRIVADO}')` }]);
    expect(error.message).toBe('0002_b.sql: falló con el código 22P02');
    expect(error.name).toBe('ErrorMigracion');
    expect(error.cause).toBeUndefined();
    expect(todo(error)).not.toContain(PRIVADO);
  });

  test.each([
    ['sin código', new Error(PRIVADO), '0001_a.sql: falló sin un código de Postgres, quizá por perder la conexión.'],
    ['con un código de red', Object.assign(new Error(PRIVADO), { code: 'ECONNRESET', address: PRIVADO }), '0001_a.sql: falló con el error ECONNRESET, sin un código de Postgres.'],
    ['con EPIPE, que no es un SQLSTATE', Object.assign(new Error(PRIVADO), { code: 'EPIPE' }), '0001_a.sql: falló con el error EPIPE, sin un código de Postgres.'],
    ['con un código que no lo parece', Object.assign(new Error('x'), { code: PRIVADO }), '0001_a.sql: falló sin un código de Postgres, quizá por perder la conexión.'],
    ['que no es un error', PRIVADO, '0001_a.sql: falló sin un código de Postgres, quizá por perder la conexión.'],
  ])('un fallo %s da un mensaje útil y sin datos', async (_, causa, mensaje) => {
    let cortada = false;
    const cortar = (sql: string) => { cortada ||= sql === m1.sql; if (cortada) throw causa; };
    const con: Conexion = {
      ejecutar: async sql => { cortar(sql); await c.ejecutar(sql); }, consultar: async (sql, v) => { cortar(sql); return c.consultar(sql, v); },
    };
    const error = await fallo([m1], con);
    expect(error.message).toContain(mensaje);
    expect(error.message).toMatch(/Vuelve a ejecutar/);
    expect(todo(error)).not.toContain(PRIVADO);
  });

  test('si la conexión se corta al confirmar, no afirma que haya fallado', async () => {
    const con: Conexion = { ...c, ejecutar: async sql => { await c.ejecutar(sql); if (sql === 'commit') throw new Error(PRIVADO); } };
    expect((await fallo([m1], con)).message).toMatch(/no se sabe si se aplicó/);
    expect(await aplicarMigraciones(c, [m1])).toEqual([]);
  });

  test('un fallo antes de la primera migración tampoco enseña nada', async () => {
    const con: Conexion = { ...c, consultar: async () => { throw Object.assign(new Error(PRIVADO), { code: '42501', detail: PRIVADO }); } };
    const error = await fallo([m1], con);
    expect(error.message).toMatch(/registro de migraciones.*42501/);
    expect(todo(error)).not.toContain(PRIVADO);
  });
});

describe('leerMigraciones', () => {
  let raiz: string;
  let dir: string;
  const escribir = (nombre: string, contenido: string | Buffer) => writeFileSync(join(dir, nombre), contenido);
  beforeEach(() => { raiz = mkdtempSync(join(tmpdir(), 'leer-')); dir = join(raiz, 'migraciones'); mkdirSync(dir); });
  afterEach(() => rmSync(raiz, { recursive: true, force: true }));

  test('las devuelve en orden', () => {
    escribir('0002_b.sql', 'select 2');
    escribir('0001_a.sql', "select 'ñ'");
    expect(leerMigraciones(dir)).toEqual([{ nombre: '0001_a.sql', sql: "select 'ñ'" }, { nombre: '0002_b.sql', sql: 'select 2' }]);
  });

  test('sin carpeta, que no existe hasta la primera, no hay ninguna', () => expect(leerMigraciones(join(raiz, 'nada'))).toEqual([]));

  test.each(['LEEME.md', '0002_B.sql', '0002-b.sql', '.gitkeep'])('un nombre que no vale lanza: %s', nombre => {
    escribir('0001_a.sql', '');
    escribir(nombre, '');
    expect(() => leerMigraciones(dir)).toThrow(/NNNN_nombre\.sql/);
  });

  test('un hueco en la numeración lanza', () => {
    escribir('0002_a.sql', '');
    expect(() => leerMigraciones(dir)).toThrow(/0001/);
  });

  test('una carpeta con nombre de migración lanza', () => {
    mkdirSync(join(dir, '0001_a.sql'));
    expect(() => leerMigraciones(dir)).toThrow(/no es un archivo normal/);
  });

  test('un enlace simbólico lanza y no se lee', () => {
    const fuera = join(raiz, 'fuera');
    mkdirSync(fuera);
    // En Windows, `junction` no pide permisos especiales. En Linux es un enlace simbólico normal.
    symlinkSync(fuera, join(dir, '0001_a.sql'), 'junction');
    expect(() => leerMigraciones(dir)).toThrow(/no es un archivo normal \(modo 120000\)/);
  });

  test('la carpeta entera como enlace simbólico lanza', () => {
    escribir('0001_a.sql', 'select 1');
    symlinkSync(dir, join(raiz, 'enlace'), 'junction');
    expect(() => leerMigraciones(join(raiz, 'enlace'))).toThrow(/no es una carpeta normal/);
  });

  test('un archivo que no es UTF-8 lanza sin enseñarlo', () => {
    escribir('0001_a.sql', Buffer.from([0x73, 0xf1]));
    expect(() => leerMigraciones(dir)).toThrow(/^0001_a\.sql: no es texto UTF-8/);
  });
});
