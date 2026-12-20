// El envoltorio de verdad, en su proceso, con una API de GitHub falsa.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { actualizarShaDespachador, plantillaFactoryYml } from '../scripts/lib/proyecto.js';
import { esActualizacion, esPlantillaDespachador, ramaAtendida } from '../scripts/lib/puerta.js';

const VIEJO = 'a'.repeat(40);
const NUEVO = 'b'.repeat(40);
const factoryYml = (sha: string) => `jobs:\n  despachar:\n    uses: x/y/.github/workflows/despachador.yml@${sha}\n    with:\n      version_factory: ${sha}\n`;
/** La plantilla en el commit que se fija: no es la de main de la factory, y escucha otro evento. */
const PLANTILLA = 'on:\n  pull_request:\njobs:\n  despachar:\n    uses: __PROPIETARIO__/__REPO_FACTORY__/.github/workflows/despachador.yml@__SHA_FACTORY__\n    with:\n      version_factory: __SHA_FACTORY__\n';
const NUEVA = plantillaFactoryYml(PLANTILLA, factoryYml(VIEJO), NUEVO);
const REGISTRADO = { nombre: 'proyecto-prueba', repo: 'jordin-garcia/proyecto-prueba', descripcion: 'Proyecto de prueba de la factory', plantilla: 'web-estatica', creado: '2026-11-27T02:48:19.559Z' };

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'despachador-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

interface Peticion { peticion: string; consulta: string; token: string; cuerpo: Record<string, unknown> | null }

function lanzar(p: { contenido?: string; plantilla?: string; abiertos?: unknown[]; comparacion?: string; entorno?: Record<string, string | undefined> } = {}) {
  const estado = join(dir, 'estado.json');
  writeFileSync(estado, JSON.stringify({ contenido: p.contenido ?? factoryYml(VIEJO), plantilla: p.plantilla ?? PLANTILLA, abiertos: p.abiertos, comparacion: p.comparacion }));
  // Un registro propio, en su carpeta: el proyectos.json real crece con cada proyecto que se crea.
  writeFileSync(join(dir, 'proyectos.json'), JSON.stringify([REGISTRADO]));
  const r = spawnSync(process.execPath, [
    '--import', import.meta.resolve('tsx'), '--import', pathToFileURL(resolve('tests/fixtures/github-despachador.mjs')).href,
    resolve('scripts/cli/actualizar-despachador.ts'), '--sha', NUEVO,
  ], { cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...process.env, FALSO_ESTADO: estado, GH_TOKEN: 'ADMIN', GH_TOKEN_APP: 'APLICACION', GITHUB_REPOSITORY: 'a/software-factory', ...p.entorno } });
  const { peticiones } = JSON.parse(readFileSync(estado, 'utf8')) as { peticiones?: Peticion[] };
  return { codigo: r.status, salida: r.stdout + r.stderr, peticiones: peticiones ?? [], escrituras: (peticiones ?? []).filter(x => !x.peticion.startsWith('GET ')) };
}

describe('actualizar-despachador', { timeout: 90_000 }, () => {
  // Si lo abriera la cuenta de administración, quien la tiene no podría aprobarlo: GitHub no deja aprobar un PR propio.
  test('la rama y el commit son de la cuenta de administración, y el PR lo abre la aplicación', () => {
    const r = lanzar();
    expect(r.codigo).toBe(0);
    expect(r.escrituras.map(x => [x.peticion.replace('/repos/jordin-garcia/proyecto-prueba', ''), x.token])).toEqual([
      ['POST /git/refs', 'token ADMIN'], ['PUT /contents/.github/workflows/factory.yml', 'token ADMIN'], ['POST /pulls', 'token APLICACION'],
    ]);
  });

  test('el PR va a main, desde una rama que atiende la puerta, y cambia solo lo que ella admite', () => {
    const { escrituras } = lanzar();
    const pr = escrituras.find(x => x.peticion.startsWith('POST') && x.peticion.endsWith('/pulls'))!.cuerpo!;
    expect(pr).toMatchObject({ head: `factory/despachador-${NUEVO.slice(0, 7)}`, base: 'main' });
    expect(ramaAtendida(pr.head as string)).toEqual({ tipo: 'despachador' });
    const contenido = Buffer.from(escrituras.find(x => x.peticion.startsWith('PUT'))!.cuerpo!.content as string, 'base64').toString('utf8');
    expect(contenido).toBe(NUEVA);
    expect(contenido).toContain('pull_request:');
    // La aprueba la puerta del commit nuevo, que tiene esa plantilla. La de main, con solo el commit cambiado, ya no lo es.
    expect(esPlantillaDespachador(factoryYml(VIEJO), contenido, pr.head as string, PLANTILLA)).toBe(true);
    expect(esActualizacion(factoryYml(VIEJO), contenido, pr.head as string)).toBe(false);
  });

  test('lee la plantilla del commit que fija, en la factory, con el token de administración', () => {
    const lecturas = lanzar().peticiones.filter(x => x.peticion.startsWith('GET /repos/a/software-factory/contents/'));
    expect(lecturas.map(x => [x.peticion, x.consulta, x.token])).toEqual([
      ['GET /repos/a/software-factory/contents/plantillas/web-estatica/.github/workflows/factory.yml', `?ref=${NUEVO}`, 'token ADMIN'],
    ]);
  });

  test('si la plantilla de ese commit no se puede renderizar, no toca nada', () => {
    const r = lanzar({ plantilla: `${PLANTILLA}# __NOMBRE__\n` });
    expect(r).toMatchObject({ codigo: 1, escrituras: [] });
  });

  test('si main ya es la plantilla de ese commit, no abre nada', () => {
    const r = lanzar({ contenido: NUEVA });
    expect(r).toMatchObject({ codigo: 0, escrituras: [] });
    expect(r.salida).toContain('ya usa');
  });

  // Antes solo cambiaba el commit: un proyecto con el commit nuevo y los eventos viejos se queda sin ellos.
  test('si ya usa ese commit pero no la plantilla, abre el PR', () =>
    expect(lanzar({ contenido: factoryYml(NUEVO) }).escrituras.map(x => x.peticion.replace('/repos/jordin-garcia/proyecto-prueba', ''))).toEqual([
      'POST /git/refs', 'PUT /contents/.github/workflows/factory.yml', 'POST /pulls',
    ]));

  // El factory.yml de la plantilla es el que tienen los proyectos.
  test('la puerta admite también la actualización del de la plantilla', () => {
    const plantilla = readFileSync('plantillas/web-estatica/.github/workflows/factory.yml', 'utf8').replaceAll('__SHA_FACTORY__', VIEJO);
    expect(esActualizacion(plantilla, actualizarShaDespachador(plantilla, NUEVO), `factory/despachador-${NUEVO.slice(0, 7)}`)).toBe(true);
  });

  test('no activa la fusión automática: la fusiona una persona', () =>
    expect(lanzar().peticiones.map(x => x.peticion)).not.toContain('POST /graphql'));

  test.each([undefined, ''])('sin el token de la aplicación (%j) no toca nada', valor => {
    const r = lanzar({ entorno: { GH_TOKEN_APP: valor } });
    expect(r).toMatchObject({ codigo: 1, peticiones: [] });
    expect(r.salida).toContain('GH_TOKEN_APP');
  });

  test('si ya tiene el PR, no abre otro', () => {
    const r = lanzar({ abiertos: [{ number: 5 }] });
    expect(r).toMatchObject({ codigo: 0, escrituras: [] });
    expect(r.salida).toContain('ya tiene el PR #5');
    expect(r.salida).toContain('ciérralo');
  });
  test('un commit que no está en main de la factory no se fija', () => expect(lanzar({ comparacion: 'diverged' })).toMatchObject({ codigo: 1, escrituras: [] }));
  test('no imprime los tokens', () => expect(lanzar().salida).not.toMatch(/ADMIN|APLICACION/));
});

describe('el flujo', () => {
  interface Paso { id?: string; run?: string; uses?: string; with?: Record<string, unknown>; env?: Record<string, string> }
  const flujo = parse(readFileSync('.github/workflows/actualizar-despachador.yml', 'utf8')) as { on: object; jobs: Record<string, { steps: Paso[] }> };
  const { steps } = flujo.jobs.actualizar;

  test('solo se lanza a mano', () => expect(Object.keys(flujo.on)).toEqual(['workflow_dispatch']));

  test('el token de la aplicación solo puede abrir PR', () =>
    expect(steps.filter(s => s.uses?.startsWith('actions/create-github-app-token@')).map(s => s.with)).toEqual([{
      'client-id': '${{ vars.FACTORY_APP_CLIENT_ID }}', 'private-key': '${{ secrets.FACTORY_APP_PRIVATE_KEY }}',
      owner: '${{ github.repository_owner }}', 'permission-pull-requests': 'write',
    }]));

  test('cada token llega solo al paso que abre los PR', () => {
    const con = steps.filter(s => s.env);
    expect(con.map(s => s.env)).toEqual([{
      SHA: '${{ inputs.sha }}', GH_TOKEN: '${{ secrets.FACTORY_ADMIN_TOKEN }}', GH_TOKEN_APP: '${{ steps.token.outputs.token }}',
    }]);
    expect(con[0].run).toContain('actualizar-despachador.ts');
    expect(steps.find(s => s.id === 'token')!.uses).toMatch(/^actions\/create-github-app-token@/);
  });
});
