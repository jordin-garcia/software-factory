import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { crearBaseDePruebas } from './base';

let carpeta = '';
beforeEach(() => { carpeta = mkdtempSync(join(tmpdir(), 'migraciones-')); });
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

test('el usuario de la aplicación no puede cambiar el esquema', async () => {
  const { consultar, cerrar } = await crearBaseDePruebas();
  await expect(consultar('create table z (a int)')).rejects.toMatchObject({ code: '42501' });
  await cerrar();
});

test('aplica las migraciones en orden y la aplicación usa sus tablas', async () => {
  writeFileSync(join(carpeta, '0002_b.sql'), 'alter table t add column b int; insert into t (a, b) values (1, 2);');
  writeFileSync(join(carpeta, '0001_a.sql'), 'create table t (a int);');
  writeFileSync(join(carpeta, 'LEEME.md'), 'esto no es SQL');
  const { consultar, cerrar } = await crearBaseDePruebas(carpeta);
  await consultar('insert into t (a, b) values ($1, $2)', [3, 4]);
  expect(await consultar('select a, b from t order by a')).toEqual([{ a: 1, b: 2 }, { a: 3, b: 4 }]);
  await cerrar();
});
