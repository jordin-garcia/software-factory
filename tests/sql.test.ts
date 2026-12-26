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

describe('no saltan', () => {
  test.each([
    '', ' ;; ', 'insert into v values (1) on conflict do nothing;', 'insert into v values (1) on conflict (a) do update set a = 2;',
    'create table w (v bigint references v (id) on delete cascade);', 'create table w (v bigint references v (id) on delete set null);',
    'grant delete on v to aplicacion;', 'grant truncate on v to aplicacion;', 'alter table v alter column a set default 1;', 'alter table v set (fillfactor = 70);',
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
  for (const trozo of ['-- ', "E'a' ", '/*', '$a', "'a' -- x\n", '$$ $$ ']) reglas(trozo.repeat(100_000));
  expect(Date.now() - inicio).toBeLessThan(5_000);
});
