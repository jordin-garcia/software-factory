// El interruptor de la factory en un proyecto: la lógica, y los envoltorios de verdad, en su proceso, con una API de GitHub falsa.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { FLUJO_PROYECTO, VARIABLE_ACTIVA, avisoFlujoInactivo, avisoSinLanzamiento, buscarProyecto } from '../scripts/lib/interruptor.js';
import type { Proyecto } from '../scripts/lib/proyecto.js';

const p = (nombre: string, repo: string): Proyecto => ({ nombre, repo, descripcion: '', plantilla: 'web-estatica', creado: '' });
const REGISTRO = [p('panel', 'ana/panel'), p('proyecto-prueba', 'jordin-garcia/proyecto-prueba')];

describe('buscarProyecto', () => {
  test('por su nombre o por su repositorio', () => {
    expect(buscarProyecto(REGISTRO, 'proyecto-prueba')).toBe(REGISTRO[1]);
    expect(buscarProyecto(REGISTRO, 'ana/panel')).toBe(REGISTRO[0]);
  });
  // Solo se toca un proyecto de la factory: no se escribe una variable en un repositorio cualquiera.
  test('uno que no está en el registro no se encuentra, y se dice cuáles hay', () => {
    for (const nombre of ['otro', 'ana/otro', 'jordin-garcia/panel', 'PANEL', ' panel'])
      expect(() => buscarProyecto(REGISTRO, nombre)).toThrow(/no está en proyectos\.json.*panel, proyecto-prueba/);
  });
  test('sin nombre, tampoco', () => expect(() => buscarProyecto(REGISTRO, '')).toThrow(/--proyecto/));
});

describe('avisoSinLanzamiento', () => {
  const PROGRAMADA = /hora programada/;
  test('sin workflow_dispatch en main, dice cómo llevarlo', () => {
    expect(avisoSinLanzamiento(422)).toMatch(/workflow_dispatch/);
    expect(avisoSinLanzamiento(422)).toMatch(/actualizar-despachador/);
  });
  test('sin permiso, dice cuál falta', () => {
    for (const estado of [401, 403]) expect(avisoSinLanzamiento(estado)).toMatch(/Actions/);
  });
  // Un token de grano fino sin acceso al repositorio recibe 404, no 403.
  test('sin el flujo o sin acceso, dice las dos cosas', () => {
    expect(avisoSinLanzamiento(404)).toMatch(new RegExp(FLUJO_PROYECTO.replace('.', '\\.')));
    expect(avisoSinLanzamiento(404)).toMatch(/acceso/);
  });
  test('con el mensaje de GitHub, lo añade en una línea y recortado', () => {
    expect(avisoSinLanzamiento(422, "Workflow does not have 'workflow_dispatch' trigger")).toContain("GitHub: Workflow does not have 'workflow_dispatch' trigger");
    const largo = avisoSinLanzamiento(500, `uno\ndos ${'x'.repeat(500)}`);
    expect(largo).not.toContain('\n');
    expect(largo).toContain('GitHub: uno dos');
    expect(largo.length).toBeLessThan(avisoSinLanzamiento(500).length + 220);
  });
  test('otro fallo dice el estado, o que no lo hubo', () => {
    expect(avisoSinLanzamiento(500)).toMatch(/500/);
    expect(avisoSinLanzamiento(undefined)).toMatch(/sin respuesta/);
  });
  test('siempre dice que la reconciliación llegará igual', () => {
    for (const estado of [401, 403, 404, 422, 500, undefined]) expect(avisoSinLanzamiento(estado)).toMatch(PROGRAMADA);
  });
});

// En un repositorio público, GitHub desactiva un flujo con schedule tras 60 días sin actividad: entonces no corre con ningún evento.
describe('avisoFlujoInactivo', () => {
  test('activo, nada que decir', () => expect(avisoFlujoInactivo('active', 'a/b')).toBeNull());
  test.each(['disabled_inactivity', 'disabled_manually', 'disabled_fork', 'deleted', ''])('%j: dice que no correrá nada y cómo activarlo', estado => {
    const aviso = avisoFlujoInactivo(estado, 'a/b')!;
    expect(aviso).toMatch(/ningún evento/);
    expect(aviso).toContain('gh workflow enable factory.yml -R a/b');
    expect(aviso).not.toMatch(/hora programada/);
  });
  test('por inactividad o a mano, lo dice', () => {
    expect(avisoFlujoInactivo('disabled_inactivity', 'a/b')).toMatch(/inactividad/);
    expect(avisoFlujoInactivo('disabled_manually', 'a/b')).toMatch(/a mano/);
  });
});

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'interruptor-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

interface Peticion { peticion: string; token: string; cuerpo: Record<string, unknown> | null }
const RUTA = '/repos/jordin-garcia/proyecto-prueba';
const VARIABLE = `PATCH ${RUTA}/actions/variables/${VARIABLE_ACTIVA}`;
const FLUJO = `GET ${RUTA}/actions/workflows/${FLUJO_PROYECTO}`;
const LANZAR = `POST ${RUTA}/actions/workflows/${FLUJO_PROYECTO}/dispatches`;

/** Sin PATH: así no se encuentra `gh`. En Windows la variable puede llamarse Path. */
function sinPath(entorno: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(Object.entries(entorno).filter(([k]) => k.toUpperCase() !== 'PATH')), PATH: dir };
}

function lanzar(cli: 'encender' | 'apagar', o: {
  variable?: number; crear?: number; flujo?: string | number; lanzamiento?: number; argumentos?: string[]; entorno?: NodeJS.ProcessEnv;
} = {}) {
  const estado = join(dir, 'estado.json');
  writeFileSync(estado, JSON.stringify({ variable: o.variable, crear: o.crear, flujo: o.flujo, lanzamiento: o.lanzamiento }));
  const r = spawnSync(process.execPath, [
    '--import', 'tsx', '--import', pathToFileURL('tests/fixtures/github-interruptor.mjs').href, `scripts/cli/${cli}.ts`,
    ...(o.argumentos ?? ['--proyecto', 'proyecto-prueba']),
  ], { encoding: 'utf8', timeout: 60_000, env: o.entorno ?? { ...process.env, FALSO_ESTADO: estado, GH_TOKEN: 'OPERADORA' } });
  const { peticiones } = JSON.parse(readFileSync(estado, 'utf8')) as { peticiones?: Peticion[] };
  return { codigo: r.status, salida: r.stdout + r.stderr, peticiones: peticiones ?? [] };
}

describe('encender', { timeout: 90_000 }, () => {
  // El orden importa: la reconciliación lee FACTORY_ACTIVA al arrancar.
  test('pone FACTORY_ACTIVA en true y después lanza factory.yml en main, con el token de la persona', () => {
    const r = lanzar('encender');
    expect(r.codigo).toBe(0);
    expect(r.peticiones.map(x => [x.peticion, x.token, x.cuerpo])).toEqual([
      [VARIABLE, 'token OPERADORA', { value: 'true' }],
      [FLUJO, 'token OPERADORA', null],
      [LANZAR, 'token OPERADORA', { ref: 'main', return_run_details: true }],
    ]);
    expect(r.salida).toContain('https://github.com/jordin-garcia/proyecto-prueba/actions/runs/99');
  });

  // La reconciliación arranca como mucho un rol por vuelta, y ninguno si hay otro run de factory.yml en curso.
  test('avisa de que reanuda como mucho una tarea', () => expect(lanzar('encender').salida).toMatch(/como mucho una tarea/));

  test('acepta también el repositorio', () =>
    expect(lanzar('encender', { argumentos: ['--proyecto', 'jordin-garcia/proyecto-prueba'] }).peticiones.map(x => x.peticion))
      .toEqual([VARIABLE, FLUJO, LANZAR]));

  test('si la variable no existe, la crea', () => {
    const r = lanzar('encender', { variable: 404 });
    expect(r.codigo).toBe(0);
    expect(r.peticiones.map(x => [x.peticion, x.cuerpo])).toEqual([
      [VARIABLE, { value: 'true' }],
      [`POST ${RUTA}/actions/variables`, { name: VARIABLE_ACTIVA, value: 'true' }],
      [FLUJO, null],
      [LANZAR, { ref: 'main', return_run_details: true }],
    ]);
  });

  // Un token de grano fino sin acceso al repositorio recibe 404 en las dos.
  test('si tampoco puede crearla, no lanza nada, acaba mal y dice qué puede faltar', () => {
    const r = lanzar('encender', { variable: 404, crear: 404 });
    expect(r.codigo).toBe(1);
    expect(r.peticiones.map(x => x.peticion)).toEqual([VARIABLE, `POST ${RUTA}/actions/variables`]);
    expect(r.salida).toMatch(/Variables en escritura/);
  });

  test.each(['disabled_inactivity', 'disabled_manually'])('si el flujo está desactivado (%s), no lo lanza, dice cómo activarlo y acaba mal', flujo => {
    const r = lanzar('encender', { flujo });
    expect(r.codigo).toBe(1);
    expect(r.peticiones.map(x => x.peticion)).toEqual([VARIABLE, FLUJO]);
    expect(r.salida).toContain(avisoFlujoInactivo(flujo, 'jordin-garcia/proyecto-prueba'));
  });

  test('si no puede leer el flujo, avisa como si no lo pudiera lanzar y acaba bien', () => {
    const r = lanzar('encender', { flujo: 404 });
    expect(r.codigo).toBe(0);
    expect(r.peticiones.map(x => x.peticion)).toEqual([VARIABLE, FLUJO]);
    expect(r.salida).toContain('No se pudo lanzar la reconciliación');
    expect(r.salida).toMatch(/hora programada/);
  });

  // Con una versión de la API que no devuelve el run.
  test('si GitHub no dice qué run lanzó, dice dónde mirarlo', () => {
    const r = lanzar('encender', { lanzamiento: 204 });
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain('https://github.com/jordin-garcia/proyecto-prueba/actions/workflows/factory.yml');
  });

  // La factory ya está encendida: lo que falta lo hará la hora programada.
  test.each([403, 404, 422, 500])('si no se puede lanzar (%i), lo dice, avisa de que llegará con la hora programada y acaba bien', estado => {
    const r = lanzar('encender', { lanzamiento: estado });
    expect(r.codigo).toBe(0);
    expect(r.peticiones.map(x => x.peticion)).toEqual([VARIABLE, FLUJO, LANZAR]);
    expect(r.salida).toContain(avisoSinLanzamiento(estado, `falso ${estado}`));
  });

  test('si no puede poner la variable, no lanza nada y acaba mal', () => {
    const r = lanzar('encender', { variable: 403 });
    expect(r.codigo).toBe(1);
    expect(r.peticiones.map(x => x.peticion)).toEqual([VARIABLE]);
  });

  test('un proyecto que no es de la factory no se toca', () => {
    const r = lanzar('encender', { argumentos: ['--proyecto', 'ana/otro'] });
    expect(r).toMatchObject({ codigo: 1, peticiones: [] });
    expect(r.salida).toContain('proyectos.json');
  });

  test.each([[[]], [['--otro', 'x']]])('sin --proyecto (%j), no toca nada', argumentos => {
    expect(lanzar('encender', { argumentos })).toMatchObject({ codigo: 1, peticiones: [] });
  });

  // Ni GH_TOKEN ni sesión de gh: no hay con qué, y no se usa ningún otro token.
  test('sin GH_TOKEN ni gh, no toca nada y dice qué falta', () => {
    const estado = join(dir, 'estado.json');
    const entorno = sinPath({ ...process.env, FALSO_ESTADO: estado });
    delete entorno.GH_TOKEN;
    const r = lanzar('encender', { entorno });
    expect(r).toMatchObject({ codigo: 1, peticiones: [] });
    expect(r.salida).toMatch(/GH_TOKEN/);
    expect(r.salida).toMatch(/gh auth login/);
  });

  test('no imprime el token', () => {
    for (const o of [{}, { lanzamiento: 422 }, { variable: 403 }]) expect(lanzar('encender', o).salida).not.toContain('OPERADORA');
  });
});

describe('apagar', { timeout: 90_000 }, () => {
  test('pone FACTORY_ACTIVA en false y no lanza nada', () => {
    const r = lanzar('apagar');
    expect(r.codigo).toBe(0);
    expect(r.peticiones.map(x => [x.peticion, x.token, x.cuerpo])).toEqual([[VARIABLE, 'token OPERADORA', { value: 'false' }]]);
  });

  test('si la variable no existe, la crea', () =>
    expect(lanzar('apagar', { variable: 404 }).peticiones.map(x => [x.peticion, x.cuerpo])).toEqual([
      [VARIABLE, { value: 'false' }],
      [`POST ${RUTA}/actions/variables`, { name: VARIABLE_ACTIVA, value: 'false' }],
    ]));

  test('si no puede poner la variable, acaba mal', () => expect(lanzar('apagar', { variable: 403 }).codigo).toBe(1));

  test('un proyecto que no es de la factory no se toca', () =>
    expect(lanzar('apagar', { argumentos: ['--proyecto', 'otro'] })).toMatchObject({ codigo: 1, peticiones: [] }));

  test('no imprime el token', () => expect(lanzar('apagar').salida).not.toContain('OPERADORA'));
});
