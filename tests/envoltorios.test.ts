// Los envoltorios de publicación de verdad, en su proceso, con una API de GitHub falsa.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { leerPlanAprobado } from '../scripts/lib/plan.js';

const APP = 'factory-app[bot]';
const plan = { notas: '', tareas: [{ titulo: 'Botón', descripcion: 'Añadir botón', criterios: ['cuenta clics'], archivos: ['src/App.tsx'] }] };
const ejecucion = {
  resultado: 'termino', modelo: 'opus', inicio: '2026-01-01T00:00:00Z', fin: '2026-01-01T00:01:00Z', eventos: [], salida: plan, aviso: null,
};

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'envoltorio-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function lanzar(cli: string, p: { etiqueta: string; ejecucion?: unknown; args?: string[]; fallarEtiquetas?: number }) {
  const estado = join(dir, 'estado.json');
  const resumen = join(dir, 'resumen.json');
  writeFileSync(estado, JSON.stringify({ etiquetas: [p.etiqueta], abierto: true, comentarios: [], fallarEtiquetas: p.fallarEtiquetas ?? 0 }));
  if (p.ejecucion) writeFileSync(join(dir, 'ejecucion.json'), JSON.stringify(p.ejecucion));
  const r = spawnSync(process.execPath, [
    '--import', 'tsx', '--import', pathToFileURL('tests/fixtures/github-falso.mjs').href, `scripts/cli/${cli}.ts`,
    '--issue', '7', '--etiqueta', p.etiqueta, '--entrada', dir, '--resumen', resumen, ...(p.args ?? []),
  ], {
    encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, FALSO_ESTADO: estado, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'a/b', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '2' },
  });
  const { etiquetas, comentarios } = JSON.parse(readFileSync(estado, 'utf8')) as { etiquetas: string[]; comentarios: string[] };
  return {
    codigo: r.status, salida: r.stdout + r.stderr, etiquetas, comentarios,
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
