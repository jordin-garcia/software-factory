import { describe, expect, test } from 'vitest';
import { revisarSentencias } from '../plantillas/web-servidor/.github/despliegue/lib/sql.ts';

const reglas = (sql: string) => revisarSentencias('0002_b.sql', sql).map(h => h.regla);

describe('bloque-opaco', () => {
  test.each([
    'do $$ begin drop table v; end $$', 'DO LANGUAGE plpgsql $a$ begin null; end $a$;', 'select 1; do $$ begin null; end $$;',
    'create function f() returns void language sql as $$ drop table v $$;', 'create or replace function f() returns int language sql as $$ select 1 $$;',
    'create procedure p() language sql as $$ select 1 $$;', 'create or replace procedure p() language sql as $$ select 1 $$;',
    'create rule r as on insert to v do nothing;', 'create or replace rule r as on insert to v do nothing;', 'create/**/or -- x\n replace\tfunction f() returns int return 1;',
    'call p();', 'drop owned by aplicacion', 'set standard_conforming_strings = off', 'set role otro;', 'reset role;',
  ])('salta: %s', sql => expect(reglas(sql)).toEqual(['bloque-opaco']));
});

describe('borra-datos', () => {
  test.each([
    'truncate v;', 'TRUNCATE TABLE v', 'delete from v;', 'with x as (delete from v returning *) select 1', 'delete/**/from v', 'DELETE\nFROM v',
    'delete -- x\r from v', 'delete /* a /* b */ c */ from v', 'explain analyze delete from v', 'delete from "v"',
    'merge into v using w on v.a = w.a when matched then delete', "select '--'; truncate v;", "select 'a''b'; delete from v;",
    // Cada una esconde el borrado si las comillas o los comentarios se leen mal.
    "select '\\'; truncate v; --'", "select E'\\''; truncate v; --'", "select e'\\\\'; truncate v;", 'select "a""b"; truncate v;', 'select "\'"; truncate v; --\'',
    "select E'a'\n'\\''; truncate v; --'", "select E'a' -- x\n -- y\r\n  '\\''; truncate v; --'",
    "select $$'$$; truncate v; --'", "select $a$ $$ $b$ ' $a$; truncate v; --'", "select $ñ$'$ñ$; truncate v; --'", "select 1 as a$$; truncate v; --$$",
    "select $1$$'$$; truncate v; --'", "select 0x1$$'$$; truncate v; --'", "/* ' */ truncate v; --'", "-- '\ntruncate v; --'", "select 1*/* ' */2; truncate v; --'",
    "select type'\\'; truncate v; --'",
  ])('salta: %s', sql => expect(reglas(sql)).toEqual(['borra-datos']));
});

describe('fuera-de-transaccion', () => {
  test.each([
    'drop index concurrently i;', 'CREATE INDEX CONCURRENTLY i ON v (a);', 'create unique index concurrently i on v (a)', 'reindex (concurrently) table v;',
    'alter table v detach partition w concurrently;', 'create index/**/concurrently i on v (a);', 'vacuum v;', 'VACUUM', 'vacuum (full) v;',
    'create database d;', 'alter system set work_mem = 1;', 'reindex database d;', 'reindex system d;', 'reindex (verbose, tablespace t) schema public;',
  ])('salta: %s', sql => expect(reglas(sql)).toEqual(['fuera-de-transaccion']));
  // Esta sí cabe en una transacción.
  test.each(['refresh materialized view concurrently m;', 'reindex index i;', 'reindex (verbose) table v;', 'analyze v;', 'select 1 as "concurrently";', 'create table vacuum (a bigint);'])(
    'no salta: %s', sql => expect(reglas(sql)).toEqual([]));
});

describe('cambia-permisos', () => {
  test.each([
    'grant create on schema public to aplicacion;', 'grant delete on v to aplicacion;', 'grant truncate on v to aplicacion;', 'GRANT/**/pg_read_all_data TO aplicacion',
    'revoke all on v from aplicacion;', 'reassign owned by a to b;', 'alter default privileges in schema public revoke all on tables from aplicacion;',
    'alter default privileges for role a grant all on tables to aplicacion;',
    'create role r;', 'create user r;', 'alter role aplicacion password \'x\';', 'alter user aplicacion superuser;', 'alter group g add user aplicacion;',
    'drop role aplicacion;', 'drop user if exists aplicacion;', 'drop group g;', 'drop user mapping, aplicacion;',
    'alter table v owner to aplicacion;', 'alter schema public owner\nto "aplicacion";', 'alter table v add column a bigint, owner to aplicacion;',
    // Dentro de create schema caben permisos sobre cualquier cosa, y un dueño.
    'create schema s grant create on schema public to aplicacion;', 'create schema s authorization aplicacion;', 'create schema authorization aplicacion;',
  ])('salta: %s', sql => expect(reglas(sql)).toEqual(['cambia-permisos']));
  test.each([
    'create user mapping for a server s;', 'create user mapping if not exists for a server s;', 'drop user mapping if exists for a server s;', 'create schema s;',
    'create table role (owner text, "grant" text);', 'create index grants on v (a);', "insert into v values ('grant all on v to public');", 'alter table v add column role text;',
  ])('no salta: %s', sql => expect(reglas(sql)).toEqual([]));
});

describe('toca-registro', () => {
  test.each([
    'create view w as select * from factory.migraciones;', 'create table h () inherits (factory.migraciones);', 'select * from "factory" . migraciones;',
    'select * from FACTORY.migraciones;', 'select * from factory/**/./**/migraciones;', 'select * from U&"f\\0061ctory".migraciones;', 'select * from u&"f!0061ctory" uescape \'!\';',
    'select * from base.factory.migraciones;', 'alter table x set schema factory;', 'alter schema "factory" rename to f;', 'drop schema if exists factory cascade;',
    'create extension x with schema factory;', 'select factory.id from v factory;',
  ])('salta: %s', sql => expect(reglas(sql)).toEqual(['toca-registro']));
  test('también junto a otra regla', () => expect(reglas('grant usage on schema public, factory to aplicacion;').sort()).toEqual(['cambia-permisos', 'toca-registro']));
  test.each([
    '-- factory.migraciones\nselect 1;', '/* schema factory */ select 1;', "select 'factory.migraciones';", 'create table factory (a bigint);', 'create table w (factory text);',
    'select * from "Factory".x;', 'select * from "factory.migraciones";', 'select * from mi_factory.x;', 'create schema s; select a from factory;', 'select a.factory from a;', "select u&'f\\0061ctory.x';",
  ])('no salta: %s', sql => expect(reglas(sql)).toEqual([]));
});

describe('no saltan', () => {
  test.each([
    '', ' ;; ', 'insert into v values (1) on conflict do nothing;', 'insert into v values (1) on conflict (a) do update set a = 2;',
    'create table w (v bigint references v (id) on delete cascade);', 'create table w (v bigint references v (id) on delete set null);',
    'alter table v alter column a set default 1;', 'alter table v set (fillfactor = 70);',
    'update v set a = 1;', "select 'delete from v', E'do \\' delete from v', $$; truncate v; do $$, $x$ delete from v $x$;", 'select 1 as "delete from v", 2 as "do";',
    '-- delete from v\nselect 1;', '/* do; /* truncate v; */ delete from v */ select 1;', "select 'a'\n'; truncate v;';",
    'create table do_x (a bigint);', 'create index settings on v (a);', 'create trigger t after delete on v for each row execute function f();', "select U&'d\\0061t', 1.5e3, $1;",
  ])('%s', sql => expect(reglas(sql)).toEqual([]));
});

describe('sql-sin-cerrar', () => {
  test.each(["select 'a", "select 'a''", "select E'a\\'", 'select "a', 'select $$a', 'select $a$ $$ $A$', '/* /* */ select 1;', "select E'a'\n'b"])(
    'salta: %s', sql => expect(reglas(sql)).toEqual(['sql-sin-cerrar']));
  test('no oculta lo que ya se había visto', () => expect(reglas("truncate v; select 'a")).toEqual(['borra-datos', 'sql-sin-cerrar']));
});

test('dice el archivo y la línea de cada sentencia', () =>
  expect(revisarSentencias('0002_b.sql', "-- x\ntruncate v;\nselect '\n';\nwith x as (\n  delete from v) select 1;\n\ndo $$ $$;\nselect 'a\n")).toEqual([
    { archivo: '0002_b.sql', regla: 'borra-datos', linea: 2 }, { archivo: '0002_b.sql', regla: 'borra-datos', linea: 6 },
    { archivo: '0002_b.sql', regla: 'bloque-opaco', linea: 8 }, { archivo: '0002_b.sql', regla: 'sql-sin-cerrar', linea: 9 }]));

// Un fallo aquí no se salta el check, pero lo dejaría colgado.
test('un archivo grande se revisa en poco tiempo', () => {
  const inicio = Date.now();
  for (const trozo of ['-- ', "E'a' ", '/*', '$a', "'a' -- x\n", '$$ $$ ', 'truncate v;\n', 'schema factory ']) reglas(trozo.repeat(100_000));
  expect(Date.now() - inicio).toBeLessThan(5_000);
});
