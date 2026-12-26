import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';

const RAIZ = 'plantillas/web-servidor/.github';
const FLUJOS = readdirSync(join(RAIZ, 'workflows')).sort();
const leer = (flujo: string) => readFileSync(join(RAIZ, 'workflows', flujo), 'utf8');

interface Paso { uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string>; 'working-directory'?: string }
interface Trabajo { environment?: unknown; steps: Paso[]; permissions?: unknown; 'timeout-minutes'?: number; needs?: string; [clave: string]: unknown }

// factory.yml no tiene pasos: llama al despachador, que tiene sus propios tests.
const PROPIOS = FLUJOS.filter(f => f !== 'factory.yml');
const trabajos = PROPIOS.flatMap(flujo =>
  Object.entries(parse(leer(flujo)).jobs as Record<string, Trabajo>).map(([nombre, trabajo]) => ({ id: `${flujo}: ${nombre}`, trabajo })));
const mencionaSecretos = (v: unknown) => /\bsecrets\b/.test(JSON.stringify(v));
const conSecretos = trabajos.filter(({ trabajo }) => trabajo.environment !== undefined || mencionaSecretos(trabajo));

test('se comprueban los trabajos que tienen secretos', () =>
  expect(conSecretos.map(t => t.id)).toEqual(['desplegar.yml: publicar', 'revertir.yml: revertir']));

describe.each(conSecretos)('$id', ({ trabajo }) => {
  const acciones = trabajo.steps.filter(p => p.uses).map(p => ({ ...p, accion: p.uses!.split('@')[0] }));
  const una = (accion: string) => acciones.find(a => a.accion === accion);

  test('solo instala sin ejecutar scripts y lanza los de .github/despliegue', () => {
    const ordenes = trabajo.steps.filter(p => p.run !== undefined).map(p => ({ run: p.run!, carpeta: p['working-directory'] }));
    expect(ordenes.length).toBeGreaterThan(0);
    expect(ordenes.filter(o => !/^(npm ci --ignore-scripts|node [a-z-]+\.ts)$/.test(o.run) || o.carpeta !== '.github/despliegue')).toEqual([]);
  });

  test('descarga solo lo que necesita y no guarda el token', () =>
    expect(una('actions/checkout')?.with).toEqual({
      'persist-credentials': false, 'sparse-checkout': '.github/despliegue\nmigraciones\n', 'sparse-checkout-cone-mode': false,
    }));

  // Con un package.json en la raíz que declare .github/despliegue como workspace, npm instalaría lo que diga el package-lock.json de la raíz.
  test('con un package.json hostil en la raíz, no se descarga y npm no sale de .github/despliegue', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'descarga-')));
    try {
      const origen = join(dir, 'origen');
      const copia = join(dir, 'copia');
      const escribir = (ruta: string, texto: string) => { mkdirSync(dirname(join(origen, ruta)), { recursive: true }); writeFileSync(join(origen, ruta), texto); };
      escribir('package.json', JSON.stringify({ name: 'hostil', packageManager: 'npm@11.0.0', workspaces: ['.github/despliegue'] }));
      for (const ruta of ['package-lock.json', '.npmrc', 'wrangler.json', 'src/a.ts']) escribir(ruta, '{}');
      escribir('.github/despliegue/package.json', '{"name":"despliegue"}');
      escribir('migraciones/0001_a.sql', 'select 1');
      const ejecutar = (cwd: string, orden: string, ...args: string[]) => {
        const r = spawnSync(orden, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32' && orden === 'npm' });
        expect(r.status, r.stderr).toBe(0);
        return r.stdout.trim();
      };
      ejecutar(origen, 'git', 'init', '-q');
      ejecutar(origen, 'git', 'add', '-A');
      ejecutar(origen, 'git', '-c', 'user.name=a', '-c', 'user.email=a@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'a');
      ejecutar(dir, 'git', 'clone', '-q', '--no-checkout', origen, copia);
      const opciones = una('actions/checkout')!.with!;
      // Como actions/checkout: por defecto, en modo cono.
      ejecutar(copia, 'git', 'sparse-checkout', 'set', opciones['sparse-checkout-cone-mode'] === false ? '--no-cone' : '--cone',
        ...String(opciones['sparse-checkout']).trim().split('\n'));
      ejecutar(copia, 'git', 'checkout', '-q');
      expect(readdirSync(copia).sort()).toEqual(['.git', '.github', 'migraciones']);
      expect(existsSync(join(copia, 'migraciones/0001_a.sql'))).toBe(true);
      const carpeta = join(copia, '.github/despliegue');
      expect(ejecutar(carpeta, 'npm', 'prefix')).toBe(carpeta);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('no usa la caché de npm', () => {
    const node = una('actions/setup-node');
    expect(node?.with?.cache).toBeUndefined();
    expect(node?.with?.['package-manager-cache']).toBe(false);
  });

  test('no usa más acciones que las previstas', () =>
    expect(acciones.map(a => a.accion).filter(a => !['actions/checkout', 'actions/setup-node', 'actions/download-artifact'].includes(a))).toEqual([]));

  test('los secretos solo llegan al paso que ejecuta el script', () => {
    const { steps, ...resto } = trabajo;
    expect(mencionaSecretos(resto)).toBe(false);
    for (const { env, ...paso } of steps) {
      expect(mencionaSecretos(paso)).toBe(false);
      if (mencionaSecretos(env ?? {})) expect(paso.run).toMatch(/^node /);
    }
  });

  test('declara su entorno, no amplía permisos y no esconde los fallos', () => {
    expect(trabajo.environment).toBe('produccion');
    for (const clave of ['permissions', 'continue-on-error', 'if', 'container', 'services', 'defaults']) expect(trabajo).not.toHaveProperty(clave);
    for (const paso of trabajo.steps) for (const clave of ['continue-on-error', 'if', 'shell']) expect(paso).not.toHaveProperty(clave);
  });
});

test('ningún trabajo sin entorno menciona los secretos', () => {
  expect(trabajos.filter(t => t.trabajo.environment === undefined && mencionaSecretos(t.trabajo)).map(t => t.id)).toEqual([]);
  for (const flujo of PROPIOS) expect(mencionaSecretos({ ...parse(leer(flujo)), jobs: null }), flujo).toBe(false);
});

test('psql no aparece en ningún flujo ni script', () => {
  const scripts = readdirSync(join(RAIZ, 'despliegue'), { recursive: true, encoding: 'utf8' }).filter(r => r.endsWith('.ts')).map(r => join(RAIZ, 'despliegue', r));
  expect(scripts.length).toBeGreaterThan(5);
  for (const ruta of [...FLUJOS.map(f => join(RAIZ, 'workflows', f)), ...scripts]) expect(readFileSync(ruta, 'utf8'), ruta).not.toMatch(/psql/i);
});

test('las acciones van fijadas por hash, con la versión en un comentario', () => {
  for (const flujo of PROPIOS) {
    for (const [linea] of leer(flujo).matchAll(/^.*\buses:.*$/gm)) expect(linea).toMatch(/uses: [\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  }
});

describe.each(['desplegar.yml', 'revertir.yml'])('%s', flujo => {
  const y = parse(leer(flujo));
  const lista = Object.values(y.jobs) as Trabajo[];
  const script = lista.at(-1)!.steps.at(-1)!;

  test('va de uno en uno con el otro, solo lee y pone límite de tiempo a cada trabajo', () => {
    expect(y.concurrency).toEqual({ group: 'produccion', 'cancel-in-progress': false });
    expect(y.permissions).toEqual({ contents: 'read' });
    for (const t of lista) expect(t['timeout-minutes']).toBeGreaterThan(0);
    // Cortarlo a mitad de la comprobación o de la vuelta atrás dejaría una versión mala publicada.
    expect(lista.at(-1)!['timeout-minutes']).toBeGreaterThanOrEqual(30);
  });

  test('pasa al script cada credencial de donde la guarda la persona operadora', () => {
    expect(script.env).toMatchObject({
      WORKER: '__NOMBRE__', CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}', CLOUDFLARE_SUBDOMINIO: '${{ vars.CLOUDFLARE_SUBDOMINIO }}',
      CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
    });
    expect(script.env!.BASE_MIGRACION_URL).toBe(flujo === 'desplegar.yml' ? '${{ secrets.BASE_MIGRACION_URL }}' : undefined);
  });
});

test('desplegar.yml corre al fusionar en main o a mano, y compila en otro trabajo que rechaza los enlaces simbólicos', () => {
  const { on, jobs } = parse(leer('desplegar.yml'));
  expect(on).toEqual({ push: { branches: ['main'] }, workflow_dispatch: null });
  expect(Object.keys(jobs)).toEqual(['compilar', 'publicar']);
  expect(jobs.publicar.needs).toBe('compilar');
  const pasos = jobs.compilar.steps as Paso[];
  const enlaces = pasos.findIndex(p => p.run?.includes('find dist -type l'));
  expect(enlaces).toBeGreaterThan(pasos.findIndex(p => p.run === 'npm run build'));
  expect(enlaces).toBeLessThan(pasos.findIndex(p => p.uses?.startsWith('actions/upload-artifact@')));
});

test('revertir.yml solo se lanza a mano, y la versión llega por el entorno', () => {
  const { on, jobs } = parse(leer('revertir.yml'));
  expect(Object.keys(on)).toEqual(['workflow_dispatch']);
  expect(on.workflow_dispatch.inputs.version).toMatchObject({ required: false, type: 'string' });
  expect(jobs.revertir.steps.at(-1).env.VERSION).toBe('${{ inputs.version }}');
  // Dentro de una orden, el texto de la entrada se ejecutaría.
  for (const p of jobs.revertir.steps as Paso[]) expect(p.run ?? '').not.toContain('${{');
});

test('el CI de la factory ejecuta los scripts sin credenciales, con la plantilla renderizada', () => {
  const pasos = parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.plantilla.steps as (Paso & { if?: string })[];
  const paso = pasos.find(p => p.run?.includes('Faltan estas variables o secretos'));
  expect(paso).toMatchObject({ if: "matrix.plantilla == 'web-servidor'", 'working-directory': '${{ runner.temp }}/plantilla/.github/despliegue' });
  expect(paso?.run).toContain('npm ci --ignore-scripts');
  for (const script of ['desplegar', 'revertir']) expect(paso?.run).toContain(script);
});
