import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';

interface Paso { uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string>; 'working-directory'?: string }
interface Trabajo {
  if?: string; permissions?: Record<string, string>; steps: Paso[]; env?: Record<string, string>; 'timeout-minutes'?: number;
  concurrency?: { group: string; 'cancel-in-progress': boolean };
}
interface Flujo { permissions: Record<string, string>; jobs: Record<string, Trabajo> }

const leer = (ruta: string) => parse(readFileSync(ruta, 'utf8')) as Flujo;
const despachador = leer('.github/workflows/despachador.yml');
const semanal = leer('.github/workflows/actualizar-claude-code.yml');

const texto = (t: Trabajo) => JSON.stringify(t);
const trabajos = Object.entries(despachador.jobs);
const deAgente = trabajos.filter(([, t]) => texto(t).includes('CLAUDE_CODE_OAUTH_TOKEN'));

describe('trabajos del despachador', () => {
  test('el flujo solo lee y ningún trabajo lo amplía', () => {
    expect(despachador.permissions).toEqual({ contents: 'read' });
    for (const [, t] of trabajos) expect(t.permissions ?? { contents: 'read' }).toEqual({ contents: 'read' });
  });

  test('están los trabajos del plan', () =>
    expect(Object.keys(despachador.jobs)).toEqual(
      expect.arrayContaining(['guardia', 'implementar-agente', 'implementar-publicar', 'registrar'])));

  // Los PR no llegan a estos trabajos: ni de un fork ni del propio repositorio.
  test('la guardia solo corre con eventos de issues y los demás dependen de ella', () => {
    expect(despachador.jobs.guardia.if).toBe("github.event_name == 'issues'");
    expect(despachador.jobs['implementar-agente'].if).toContain("needs.guardia.outputs.accion == 'ejecutar'");
    expect(despachador.jobs['implementar-publicar'].if).toContain("needs.guardia.outputs.accion == 'ejecutar'");
  });

  test('ningún texto del evento se interpola en un comando', () => {
    for (const [, t] of trabajos) for (const s of t.steps) expect(s.run ?? '').not.toContain('${{');
  });

  test('la factory se clona en el commit al que está fijado el proyecto', () => {
    for (const [, t] of trabajos) {
      const clon = t.steps.find(s => s.with?.path === '.factory-src');
      expect(clon?.with?.ref).toBe('${{ inputs.version_factory }}');
    }
  });

  test('ningún checkout deja credenciales en el disco', () => {
    for (const [, t] of trabajos) {
      for (const s of t.steps.filter(x => x.uses?.startsWith('actions/checkout@'))) expect(s.with?.['persist-credentials']).toBe(false);
    }
  });

  test('todos tienen límite de tiempo', () => {
    for (const [, t] of trabajos) expect(t['timeout-minutes']).toBeGreaterThan(0);
  });

  test('cada token de la aplicación se pide con permisos concretos', () => {
    for (const [, t] of trabajos) {
      for (const s of t.steps.filter(x => x.uses?.startsWith('actions/create-github-app-token@'))) {
        expect(Object.keys(s.with ?? {}).some(k => k.startsWith('permission-'))).toBe(true);
      }
    }
  });
});

describe('trabajos de agente', () => {
  test('hay alguno', () => expect(deAgente.map(([n]) => n)).toEqual(['implementar-agente']));

  test.each(deAgente)('%s no recibe ningún token de GitHub ni la clave de la aplicación', (_, t) =>
    expect(texto(t)).not.toMatch(/FACTORY_APP_PRIVATE_KEY|create-github-app-token|GITHUB_TOKEN|GH_TOKEN|github\.token|app_client_id/));

  test.each(deAgente)('%s da el token de Claude solo al último paso de agente', (_, t) => {
    expect(JSON.stringify(t.env ?? {})).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
    const con = t.steps.filter(s => JSON.stringify(s).includes('CLAUDE_CODE_OAUTH_TOKEN'));
    expect(con).toHaveLength(1);
    expect(con[0].run).toContain('ejecutar-rol.ts');
  });

  test.each(deAgente)('%s declara sus permisos', (_, t) => expect(t.permissions).toEqual({ contents: 'read' }));

  test.each(deAgente)('%s espera su turno sin cancelar al que está en curso', (_, t) =>
    expect(t.concurrency).toEqual({ group: 'factory-agente-${{ github.repository }}', 'cancel-in-progress': false }));

  // Lo que se ejecuta fuera del sandbox sale de main: la rama de la tarea la escribió un agente.
  test.each(deAgente)('%s instala las dependencias de main y sin scripts de instalación', (_, t) => {
    expect(t.steps.some(s => s.with?.path === '.deps' && s.with?.ref === 'main')).toBe(true);
    expect(t.steps.filter(s => s.run && s['working-directory'] === 'producto')).toEqual([]);
    // La rama de la tarea podría traer su propio node_modules.
    expect(t.steps.some(s => s.run === 'rm -rf producto/node_modules && mv .deps/node_modules producto/node_modules')).toBe(true);
    const instalaciones = t.steps.filter(s => /npm ci/.test(s.run ?? '') && s['working-directory'] === '.deps');
    expect(instalaciones.length).toBeGreaterThan(0);
    for (const s of instalaciones) expect(s.run).toContain('--ignore-scripts');
  });

  test.each(deAgente)('%s no usa el sysctl global', (_, t) => expect(texto(t)).not.toContain('sysctl'));
});

describe('trabajos de publicación', () => {
  const publicar = despachador.jobs['implementar-publicar'];

  // Si la guardia falla después de decidir, o el agente se cancela, la tarea no puede quedarse sin respuesta.
  test('publicar corre también si falló la guardia o se canceló el agente', () => {
    expect(publicar.if).toContain("needs.guardia.result == 'failure'");
    expect(publicar.if).not.toContain("'cancelled'");
    expect(JSON.stringify(publicar)).toContain('needs.implementar-agente.result');
  });

  // Al relanzar un run, el artefacto de un intento anterior no puede pasar por el de este.
  test('el artefacto del agente lleva el intento que lo creó', () => {
    expect(texto(despachador.jobs['implementar-agente'])).toContain('implementacion-${{ github.run_attempt }}');
    expect(texto(publicar)).toContain('implementacion-${{ needs.implementar-agente.outputs.intento }}');
  });

  test('publicar no instala ni ejecuta nada del producto', () =>
    expect(texto(despachador.jobs['implementar-publicar'])).not.toMatch(/"path":"producto"|\.deps/));
});

// Con esa variable, los comandos del agente pueden escribir fuera del proyecto (docs/supuestos.md, Tarea 12).
describe('sandbox', () => {
  const fuentes = ['.github/workflows', 'scripts/cli', 'scripts/lib'].flatMap(d => readdirSync(d).map(n => `${d}/${n}`));

  test.each(fuentes)('%s no activa CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', ruta =>
    expect(readFileSync(ruta, 'utf8')).not.toMatch(/SUBPROCESS_ENV_SCRUB['"]?\s*[:=]/));
});

// Una versión de Claude Code sin revisar podría envenenar la caché que restauran los trabajos con credenciales.
describe('caché', () => {
  test.each(['actualizar-claude-code', 'nuevo-proyecto', 'actualizar-despachador', 'tablero', 'despachador'])('%s no usa la caché de npm', n =>
    expect(readFileSync(`.github/workflows/${n}.yml`, 'utf8')).not.toMatch(/^\s*cache:/m));
});

describe('actualización semanal de Claude Code', () => {
  test('quien prueba la versión nueva no tiene tokens de escritura', () => {
    expect(semanal.permissions).toEqual({ contents: 'read' });
    expect(texto(semanal.jobs.probar)).not.toMatch(/FACTORY_APP_PRIVATE_KEY|create-github-app-token|GH_TOKEN/);
  });

  test('quien propone no tiene el token de Claude', () =>
    expect(texto(semanal.jobs.proponer)).not.toContain('CLAUDE_CODE_OAUTH_TOKEN'));
});
