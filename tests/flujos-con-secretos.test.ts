import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';

const RAIZ = 'plantillas/web-servidor/.github';
const FLUJOS = readdirSync(join(RAIZ, 'workflows')).sort();
const leer = (flujo: string) => readFileSync(join(RAIZ, 'workflows', flujo), 'utf8');

interface Paso { id?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string>; 'working-directory'?: string }
interface Trabajo { environment?: unknown; steps: Paso[]; permissions?: unknown; 'timeout-minutes'?: number; needs?: string | string[]; outputs?: Record<string, string>; [clave: string]: unknown }

// factory.yml no tiene pasos: llama al despachador, que tiene sus propios tests.
const PROPIOS = FLUJOS.filter(f => f !== 'factory.yml');
const trabajos = PROPIOS.flatMap(flujo =>
  Object.entries(parse(leer(flujo)).jobs as Record<string, Trabajo>).map(([nombre, trabajo]) => ({ id: `${flujo}: ${nombre}`, trabajo })));
const mencionaSecretos = (v: unknown) => /\bsecrets\b|github\.token/.test(JSON.stringify(v));
const conSecretos = trabajos.filter(({ trabajo }) => trabajo.environment !== undefined || mencionaSecretos(trabajo));

const MISMO_REPO = 'github.event.pull_request.head.repo.full_name == github.repository';
/** El entorno, la condición y los permisos exactos de cada trabajo con secretos. Lo que falta no puede estar en el trabajo. */
const ESPERADO: Record<string, { environment: unknown; if?: string; permissions?: unknown }> = {
  'desplegar.yml: publicar': { environment: 'produccion' },
  'limpiar-vistas-previas.yml: limpiar': {
    environment: 'vista-previa', if: `github.event_name == 'schedule' || ${MISMO_REPO}`, permissions: { contents: 'read', 'pull-requests': 'read' },
  },
  'revertir.yml: revertir': { environment: 'produccion' },
  'vista-previa.yml: desplegar': { environment: { name: 'vista-previa', url: '${{ steps.desplegar.outputs.url }}' }, if: MISMO_REPO },
};

test('se comprueban los trabajos que tienen secretos', () => expect(conSecretos.map(t => t.id)).toEqual(Object.keys(ESPERADO)));

describe.each(conSecretos)('$id', ({ id, trabajo }) => {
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

  // Los atributos de la raíz valen para todo el repositorio, aunque el archivo no se descargue.
  test.each(['* text eol=crlf', '* ident', '* working-tree-encoding=UTF-16LE'])('un .gitattributes en la raíz con «%s» no cambia lo que se descarga', atributos => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'atributos-')));
    try {
      const origen = join(dir, 'origen');
      const copia = join(dir, 'copia');
      const archivos = { '.github/despliegue/a.ts': 'const a = 1;\n// $Id$\n', 'migraciones/0001_a.sql': 'select 1; -- $Id$\n' };
      const git = (cwd: string, args: string[], env?: Record<string, string>) => {
        const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
        expect(r.status, r.stderr).toBe(0);
      };
      git(dir, ['init', '-q', origen]);
      const confirmar = (contenidos: Record<string, string>) => {
        for (const [ruta, texto] of Object.entries(contenidos)) { mkdirSync(dirname(join(origen, ruta)), { recursive: true }); writeFileSync(join(origen, ruta), texto); }
        git(origen, ['add', ...Object.keys(contenidos)]);
        git(origen, ['-c', 'user.name=a', '-c', 'user.email=a@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'a']);
      };
      confirmar(archivos);
      confirmar({ '.gitattributes': `.gitattributes -text\n${atributos.replace('*', '.github/**')}\n${atributos.replace('*', 'migraciones/**')}\n` });
      // Todas las órdenes de git de actions/checkout reciben el `env` del paso.
      const { env } = una('actions/checkout')!;
      git(dir, ['init', '-q', copia], env);
      git(copia, ['fetch', '-q', '--depth=1', origen, 'HEAD'], env);
      git(copia, ['sparse-checkout', 'set', '--no-cone', '.github/despliegue', 'migraciones'], env);
      git(copia, ['checkout', '-q', '--force', 'FETCH_HEAD'], env);
      for (const [ruta, texto] of Object.entries(archivos)) expect(readFileSync(join(copia, ruta), 'utf8'), ruta).toBe(texto);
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

  test('declara justo su entorno, su condición y sus permisos, y no esconde los fallos', () => {
    const { environment, if: condicion, permissions } = trabajo;
    expect({ environment, if: condicion, permissions }).toEqual({ if: undefined, permissions: undefined, ...ESPERADO[id] });
    for (const clave of ['continue-on-error', 'container', 'services', 'defaults', 'env']) expect(trabajo).not.toHaveProperty(clave);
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

/** Evalúa una expresión de GitHub sin funciones. Lo que no existe vale null. */
const evaluar = (expresion: string, github: object) =>
  new Function('github', `return ${expresion.replace(/\bgithub\.[\w.]+/g, ruta => ruta.replaceAll('.', '?.'))}`)(github) as unknown;
const dePr = (repo: string | null) => ({ repository: 'a/b', event_name: 'pull_request', event: { pull_request: { number: 7, head: { repo: repo && { full_name: repo } } } } });

describe('vista-previa.yml', () => {
  const y = parse(leer('vista-previa.yml'));
  const { compilar, desplegar, 'vista-previa': final } = y.jobs as Record<string, Trabajo>;

  test('corre al abrir, reabrir o cambiar un PR, solo lee y todo trabajo tiene límite', () => {
    // La factory escucha el flujo por su nombre, y el check obligatorio es el nombre del último trabajo.
    expect(y.name).toBe('vista-previa');
    expect(Object.keys(y.jobs)).toEqual(['compilar', 'desplegar', 'vista-previa']);
    expect(y.on).toEqual({ pull_request: { types: ['opened', 'reopened', 'synchronize'] } });
    expect(y.permissions).toEqual({ contents: 'read' });
    for (const t of [compilar, desplegar, final]) expect(t['timeout-minutes']).toBeGreaterThan(0);
    // En el peor caso normal: la base y Neon tardan unos 8 minutos, y Wrangler y la salud, 2 cada uno.
    expect(desplegar['timeout-minutes']).toBeGreaterThanOrEqual(20);
  });

  test('compila en otro trabajo, sin secretos, igual que al desplegar', () => {
    expect(compilar).toEqual(parse(leer('desplegar.yml')).jobs.compilar);
    expect(desplegar.needs).toBe('compilar');
  });

  test('pasa al script cada credencial de donde la guarda la persona operadora, y la dirección al último trabajo', () => {
    const paso = desplegar.steps.at(-1)!;
    expect(paso).toMatchObject({ id: 'desplegar', run: 'node vista-previa.ts' });
    expect(paso.env).toEqual({
      WORKER: '__NOMBRE__-pruebas', PR: '${{ github.event.pull_request.number }}', COMMIT: '${{ github.sha }}', ARTEFACTO: '${{ runner.temp }}/artefacto',
      CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}', CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
      NEON_PROYECTO_PRUEBAS: '${{ vars.NEON_PROYECTO_PRUEBAS }}', NEON_API_KEY: '${{ secrets.NEON_API_KEY }}',
    });
    expect(desplegar.outputs).toEqual({ url: '${{ steps.desplegar.outputs.url }}' });
  });

  test('el PR de un fork no llega a los secretos', () => {
    expect(evaluar(desplegar.if as string, dePr('a/b'))).toBe(true);
    for (const repo of ['otro/b', null]) expect(evaluar(desplegar.if as string, dePr(repo))).toBe(false);
  });

  // GitHub da por bueno un check obligatorio saltado.
  test('el último trabajo corre siempre, y falla si algo de lo anterior falló o se saltó', () => {
    expect(final.if).toBe('always()');
    expect(final.needs).toEqual(['compilar', 'desplegar']);
    expect(final.steps[0].run).toBe('test "$COMPILAR" = success && test "$DESPLEGAR" = success');
    expect(final.steps[0].env).toEqual({ COMPILAR: '${{ needs.compilar.result }}', DESPLEGAR: '${{ needs.desplegar.result }}' });
    expect(final.environment).toBeUndefined();
    for (const clave of ['name', 'continue-on-error', 'permissions']) expect(final).not.toHaveProperty(clave);
    for (const paso of final.steps) for (const clave of ['continue-on-error', 'if']) expect(paso).not.toHaveProperty(clave);
  });

  // Sin dirección, Playwright probaría la compilación local y el check saldría verde.
  test('prueba la vista previa, y no la compilación local si falta la dirección', () => {
    const comprueba = final.steps.findIndex(p => p.run === 'test -n "$URL_BASE"');
    const e2e = final.steps.findIndex(p => p.run === 'npm run e2e');
    expect(comprueba).toBeGreaterThan(0);
    expect(e2e).toBeGreaterThan(comprueba);
    for (const i of [comprueba, e2e]) expect(final.steps[i].env).toEqual({ URL_BASE: '${{ needs.desplegar.outputs.url }}' });
  });
});

describe('limpiar-vistas-previas.yml', () => {
  const y = parse(leer('limpiar-vistas-previas.yml'));
  const { limpiar } = y.jobs as Record<string, Trabajo>;

  test('corre al cerrar un PR y una vez al día', () => {
    expect(Object.keys(y.on).sort()).toEqual(['pull_request', 'schedule']);
    expect(y.on.pull_request).toEqual({ types: ['closed'] });
    expect(y.on.schedule).toEqual([{ cron: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
    expect(Object.keys(y.jobs)).toEqual(['limpiar']);
    expect(y.permissions).toEqual({ contents: 'read' });
    expect(limpiar['timeout-minutes']).toBeGreaterThanOrEqual(30);
  });

  test('corre a la hora programada y con los PR del repositorio, y no con los de un fork', () => {
    const corre = (github: object) => evaluar(limpiar.if as string, github);
    expect(corre({ repository: 'a/b', event_name: 'schedule', event: {} })).toBe(true);
    expect(corre(dePr('a/b'))).toBe(true);
    for (const repo of ['otro/b', null]) expect(corre(dePr(repo))).toBe(false);
  });

  test('pasa al script lo justo', () =>
    expect(limpiar.steps.at(-1)).toMatchObject({ run: 'node limpiar.ts', env: {
      WORKER: '__NOMBRE__-pruebas', PR: '${{ github.event.pull_request.number }}', TOKEN_GITHUB: '${{ github.token }}',
      CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}', CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
      NEON_PROYECTO_PRUEBAS: '${{ vars.NEON_PROYECTO_PRUEBAS }}', NEON_API_KEY: '${{ secrets.NEON_API_KEY }}',
    } }));

  test('va de uno en uno con vista-previa.yml para el mismo PR, y la hora programada va aparte', () => {
    const grupo = (flujo: string, github: object) => {
      const { group, 'cancel-in-progress': cancelar } = parse(leer(flujo)).concurrency;
      expect(cancelar).toBe(false);
      return (group as string).replace(/\$\{\{(.+?)\}\}/g, (_, e: string) => String(evaluar(e, github)));
    };
    expect(grupo('vista-previa.yml', dePr('a/b'))).toBe('vista-previa-7');
    expect(grupo('limpiar-vistas-previas.yml', dePr('a/b'))).toBe('vista-previa-7');
    expect(grupo('limpiar-vistas-previas.yml', { event: {} })).toBe('vista-previa-diaria');
  });
});

test('el CI de la factory ejecuta los scripts sin credenciales, con la plantilla renderizada', () => {
  const pasos = parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.plantilla.steps as (Paso & { if?: string })[];
  const paso = pasos.find(p => p.run?.includes('Faltan estas variables o secretos'));
  expect(paso).toMatchObject({ if: "matrix.plantilla == 'web-servidor'", 'working-directory': '${{ runner.temp }}/plantilla/.github/despliegue' });
  expect(paso?.run).toContain('npm ci --ignore-scripts');
  expect(paso?.run).toContain('for script in desplegar revertir vista-previa limpiar; do');
});
