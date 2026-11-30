// Los envoltorios de publicación de verdad, en su proceso, con una API de GitHub falsa.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { comentarioTransicion } from '../scripts/lib/estados.js';
import { leerPlanAprobado, renderizarComentarioPlan } from '../scripts/lib/plan.js';
import { leerIndiceTareas } from '../scripts/lib/tareas.js';

const APP = 'factory-app[bot]';
const plan = { notas: '', tareas: [{ titulo: 'Botón', descripcion: 'Añadir botón', criterios: ['cuenta clics'], archivos: ['src/App.tsx'] }] };
const ejecucion = {
  resultado: 'termino', modelo: 'opus', inicio: '2026-01-01T00:00:00Z', fin: '2026-01-01T00:01:00Z', eventos: [], salida: plan, aviso: null,
};

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'envoltorio-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

interface IssueFalso { titulo: string; cuerpo: string; autor: string; etiquetas: string[]; abierto: boolean; comentarios: string[] }
interface Lanzamiento {
  etiqueta: string; ejecucion?: unknown; args?: string[]; fallarEtiquetas?: number; etiquetas?: string[]; comentarios?: string[];
  issues?: Record<number, IssueFalso>; fallar?: Record<string, number>; entorno?: Record<string, string | undefined>;
}

function lanzar(cli: string, p: Lanzamiento) {
  const estado = join(dir, 'estado.json');
  const resumen = join(dir, 'resumen.json');
  writeFileSync(estado, JSON.stringify({
    etiquetas: p.etiquetas ?? [p.etiqueta], abierto: true, comentarios: p.comentarios ?? [], fallarEtiquetas: p.fallarEtiquetas ?? 0,
    issues: p.issues ?? {}, fallar: p.fallar ?? {},
  }));
  if (p.ejecucion) writeFileSync(join(dir, 'ejecucion.json'), JSON.stringify(p.ejecucion));
  const r = spawnSync(process.execPath, [
    '--import', 'tsx', '--import', pathToFileURL('tests/fixtures/github-falso.mjs').href, `scripts/cli/${cli}.ts`,
    '--issue', '7', '--etiqueta', p.etiqueta, ...(cli === 'crear-tareas' ? [] : ['--entrada', dir]), '--resumen', resumen, ...(p.args ?? []),
  ], {
    encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, FALSO_ESTADO: estado, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'a/b', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '2', ...p.entorno },
  });
  const { etiquetas, comentarios, issues } = JSON.parse(readFileSync(estado, 'utf8')) as {
    etiquetas: string[]; comentarios: string[]; issues: Record<number, IssueFalso>;
  };
  return {
    codigo: r.status, salida: r.stdout + r.stderr, etiquetas, comentarios, issues,
    resumen: existsSync(resumen) ? JSON.parse(readFileSync(resumen, 'utf8')) : null,
    aprobable: leerPlanAprobado(comentarios.map(cuerpo => ({ autor: APP, cuerpo, fecha: '2026-01-01T00:00:00Z' })), APP),
  };
}

describe('publicar-plan', { timeout: 90_000 }, () => {
  const etiqueta = 'factory:lista';

  test('propone el plan y deja el resumen del planificador', () => {
    const r = lanzar('publicar-plan', { etiqueta, ejecucion });
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:plan-propuesto'], aprobable: plan });
    expect(r.resumen).toMatchObject({
      tipo: 'especificacion', rol: 'planificador', resultado: 'termino', estadoResultante: 'factory:plan-propuesto', issue: 7,
      proyecto: 'a/b', urlEjecucion: 'https://github.com/a/b/actions/runs/1/attempts/2',
    });
    // Los registros son públicos: el plan va al issue, no a ellos.
    expect(r.salida).not.toContain('Botón');
  });

  test('cancelado sin dejar nada: en pausa', () =>
    expect(lanzar('publicar-plan', { etiqueta, args: ['--cancelado'] }))
      .toMatchObject({ codigo: 0, etiquetas: ['factory:en-pausa'], resumen: { resultado: 'en-pausa' }, aprobable: null }));

  test('sin cancelar y sin dejar nada: bloqueada', () =>
    expect(lanzar('publicar-plan', { etiqueta })).toMatchObject({ codigo: 0, etiquetas: ['factory:bloqueada'], resumen: { resultado: 'fallo' } }));

  test('si la publicación falla, bloquea, deja el resumen y termina mal', () => {
    const r = lanzar('publicar-plan', { etiqueta, ejecucion, fallarEtiquetas: 1 });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], aprobable: null });
    expect(r.resumen).toMatchObject({ resultado: 'fallo', estadoResultante: 'factory:bloqueada' });
    expect(r.comentarios.at(-1)).toContain('https://github.com/a/b/actions/runs/1/attempts/2');
  });

  test.each(['factory:implementar', 'factory:plan-propuesto'])('con %s no toca nada', otra =>
    expect(lanzar('publicar-plan', { etiqueta: otra, ejecucion })).toMatchObject({ codigo: 1, etiquetas: [otra], comentarios: [], resumen: null }));
});

describe('crear-tareas', { timeout: 90_000 }, () => {
  const etiqueta = 'factory:plan-aprobado';
  const dos = { ...plan, tareas: [...plan.tareas, { ...plan.tareas[0], titulo: 'Pie' }] };
  const comentarios = [
    renderizarComentarioPlan(dos), comentarioTransicion({ de: 'factory:lista', a: 'factory:plan-propuesto', origen: 'sistema', motivo: '' }),
  ];
  const entorno = { FACTORY_APP_LOGIN: APP };
  const base = { etiqueta, comentarios, entorno };
  const indice = (cs: string[]) => leerIndiceTareas(cs.map(cuerpo => ({ autor: APP, cuerpo, fecha: '2026-01-01T00:00:00Z' })), APP);

  test('crea las tareas, libera la primera y deja el resumen', () => {
    const r = lanzar('crear-tareas', base);
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:en-curso'] });
    expect(Object.entries(r.issues).map(([n, i]) => [n, i.titulo, i.etiquetas])).toEqual([
      ['8', 'Botón', ['factory:implementar']], ['9', 'Pie', ['factory:pendiente']],
    ]);
    expect(indice(r.comentarios)).toEqual([{ numero: 8, orden: 1 }, { numero: 9, orden: 2 }]);
    expect(r.resumen).toMatchObject({
      tipo: 'especificacion', rol: 'crear-tareas', modelo: null, resultado: 'termino', estadoResultante: 'factory:en-curso', issue: 7, turnos: 0,
      proyecto: 'a/b', urlEjecucion: 'https://github.com/a/b/actions/runs/1/attempts/2',
    });
    expect(r.salida).not.toMatch(/Botón|Pie/);
  });

  test('sin un plan que valga, bloquea, dice qué hacer y termina bien', () => {
    const r = lanzar('crear-tareas', { ...base, comentarios: [] });
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:bloqueada'], issues: {}, resumen: { resultado: 'bloqueada', estadoResultante: 'factory:bloqueada' } });
    expect(r.comentarios.at(-1)).toContain('`factory:lista`');
  });

  test.each([
    ['leer los comentarios', { 'GET /repos/a/b/issues/7/comments': 1 }], ['buscar las tareas previas', { 'GET /repos/a/b/issues': 1 }],
    ['crear un issue', { 'POST /repos/a/b/issues': 1 }], ['cambiar las etiquetas', { 'PUT /repos/a/b/issues/7/labels': 1 }],
  ] as [string, Record<string, number>][])('si falla al %s, bloquea, deja el resumen y termina mal', (_, fallar) => {
    const r = lanzar('crear-tareas', { ...base, fallar });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'] });
    expect(r.resumen).toMatchObject({ rol: 'crear-tareas', resultado: 'fallo', estadoResultante: 'factory:bloqueada' });
    expect(r.comentarios.at(-1)).toContain('https://github.com/a/b/actions/runs/1/attempts/2');
    expect(r.comentarios.at(-1)).toContain('vuelve a poner la etiqueta `factory:plan-aprobado`');
    expect(Object.values(r.issues).flatMap(i => i.etiquetas)).not.toContain('factory:implementar');
  });

  test('si falla al liberar la primera, también bloquea', () => {
    const r = lanzar('crear-tareas', { ...base, fallar: { 'PUT /repos/a/b/issues/8/labels': 1 } });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], resumen: { resultado: 'fallo', estadoResultante: 'factory:bloqueada' } });
  });

  // El error de Octokit lleva la petición entera, con el texto de la tarea.
  test('al fallar no imprime el texto del plan', () =>
    expect(lanzar('crear-tareas', { ...base, fallar: { 'POST /repos/a/b/issues': 1 } }).salida).not.toMatch(/Botón|Añadir/));

  test.each([undefined, 'ana'])('si el login de la aplicación es %j, bloquea en lugar de quedarse sin responder', login => {
    const r = lanzar('crear-tareas', { ...base, entorno: { FACTORY_APP_LOGIN: login } });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], issues: {}, resumen: { resultado: 'fallo' } });
  });

  test('no necesita el token de Claude', () =>
    expect(lanzar('crear-tareas', { ...base, entorno: { ...entorno, CLAUDE_CODE_OAUTH_TOKEN: undefined } }).codigo).toBe(0));

  test('si el estado ya es otro, no toca nada y lo deja registrado', () => {
    const r = lanzar('crear-tareas', { ...base, etiquetas: ['factory:en-curso'] });
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:en-curso'], comentarios, issues: {}, resumen: { estadoResultante: 'factory:en-curso' } });
  });

  test.each(['factory:lista', 'factory:en-curso', 'factory:implementar'])('con %s no toca nada', otra =>
    expect(lanzar('crear-tareas', { ...base, etiqueta: otra })).toMatchObject({ codigo: 1, etiquetas: [otra], comentarios, issues: {}, resumen: null }));
});

describe('publicar-pr', { timeout: 90_000 }, () => {
  // La configuración no existe en la API falsa: no se publica sin límites.
  test('si la publicación falla, bloquea, deja el resumen del implementador y termina mal', () => {
    const r = lanzar('publicar-pr', { etiqueta: 'factory:implementar', args: ['--base', ''] });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'] });
    expect(r.resumen).toMatchObject({ tipo: 'tarea', rol: 'implementador', resultado: 'fallo', estadoResultante: 'factory:bloqueada' });
  });

  test('una especificación no es una tarea', () =>
    expect(lanzar('publicar-pr', { etiqueta: 'factory:lista', args: ['--base', ''] })).toMatchObject({ codigo: 1, comentarios: [], resumen: null }));
});
