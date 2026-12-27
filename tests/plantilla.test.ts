import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { plantillaDeConfig } from '../scripts/lib/config.js';
import { MARCADORES, debeCopiarse, renderizarPlantilla } from '../scripts/lib/plantilla.js';
import { PLANTILLAS, type Plantilla } from '../scripts/lib/proyecto.js';

const ARCHIVOS_COMUNES = [
  'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'eslint.config.js', '.dependency-cruiser.cjs',
  'playwright.config.ts', 'index.html', 'src/main.tsx', 'src/App.tsx', 'src/App.test.tsx', 'e2e/inicio.spec.ts',
  'AGENTS.md', 'CLAUDE.md', 'README.md', '.gitignore',
  'docs/arquitectura.md', 'docs/convenciones.md', 'docs/calidad.md', 'docs/diseno.md',
  '.factory/config.json', '.factory/aprobadoras.txt',
  '.github/workflows/ci.yml', '.github/workflows/factory.yml', '.github/ISSUE_TEMPLATE/especificacion.yml',
];
const ARCHIVOS_PROPIOS: Record<Plantilla, string[]> = {
  'web-estatica': ['.github/workflows/desplegar.yml'],
  'web-servidor': ['vite.servidor.config.ts', 'src/datos/conexion.ts', 'src/servidor/manejador.ts', 'src/servidor/worker.ts',
    'pruebas/base.ts', 'pruebas/servidor.ts',
    ...['package.json', 'package-lock.json', 'squawk.toml', 'excepciones.json', 'revisar-migraciones.ts', 'desplegar.ts', 'revertir.ts', 'vista-previa.ts', 'limpiar.ts',
      ...['cloudflare', 'despliegue', 'errores', 'io', 'migraciones', 'neon', 'rol', 'salud', 'sql'].map(l => `lib/${l}.ts`)].map(a => `.github/despliegue/${a}`),
    ...['desplegar', 'revertir', 'vista-previa', 'limpiar-vistas-previas'].map(f => `.github/workflows/${f}.yml`)],
};
const TRABAJOS_PROPIOS: Record<Plantilla, string[]> = { 'web-estatica': [], 'web-servidor': ['migraciones'] };
const URL_DESPLIEGUE: Record<Plantilla, string> = {
  'web-estatica': 'https://__PROPIETARIO__.github.io/__NOMBRE__/',
  'web-servidor': 'https://__NOMBRE__.__SUBDOMINIO__.workers.dev/salud',
};
const FLUJOS_ESCUCHADOS: Record<Plantilla, string[]> = { 'web-estatica': ['ci'], 'web-servidor': ['ci', 'vista-previa'] };

function listar(raiz: string, dir = raiz): string[] {
  return readdirSync(dir).flatMap(n => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? listar(raiz, ruta) : [relative(raiz, ruta).replaceAll('\\', '/')];
  });
}

const lector = (plantilla: Plantilla) => {
  const RAIZ = join('plantillas', plantilla);
  const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), 'utf8');
  return { RAIZ, leer, leerYaml: (ruta: string) => parse(leer(ruta)) };
};

describe.each(PLANTILLAS)('archivos de %s', plantilla => {
  const { RAIZ } = lector(plantilla);
  test.each([...ARCHIVOS_COMUNES, ...ARCHIVOS_PROPIOS[plantilla]])('existe %s', ruta => expect(existsSync(join(RAIZ, ruta))).toBe(true));

  test('no incluye instrucciones de Copilot: no hay revisor externo', () =>
    expect(existsSync(join(RAIZ, '.github/copilot-instructions.md'))).toBe(false));

  test('no incluye dependencias instaladas ni compilaciones', () =>
    expect(listar(RAIZ).some(r => /(^|\/)(node_modules|dist|coverage)\//.test(r))).toBe(false));
});

describe('marcadores', () => {
  test.each(PLANTILLAS)('todos los marcadores usados en %s son conocidos', plantilla => {
    const { RAIZ, leer } = lector(plantilla);
    const usados = new Set(listar(RAIZ).flatMap(r => [...leer(r).matchAll(/__([A-Z][A-Z_]*)__/g)].map(m => m[1])));
    expect([...usados].filter(m => !MARCADORES.includes(m))).toEqual([]);
  });

  test('sustituye todos los marcadores', () =>
    expect(renderizarPlantilla('__PROPIETARIO__/__NOMBRE__ y __NOMBRE__', { PROPIETARIO: 'ana', NOMBRE: 'panel' }))
      .toBe('ana/panel y panel'));

  test('falla si queda un marcador sin valor', () =>
    expect(() => renderizarPlantilla('__DESCRIPCION__', {})).toThrow(/DESCRIPCION/));

  test('no copia dependencias instaladas, compilaciones ni informes', () => {
    for (const r of ['node_modules/react/index.js', 'dist/index.html', 'coverage/x.xml', 'test-results/a', 'playwright-report/index.html'])
      expect(debeCopiarse(r)).toBe(false);
    for (const r of ['src/App.tsx', '.github/workflows/ci.yml', 'package-lock.json']) expect(debeCopiarse(r)).toBe(true);
  });

  test('deja intactos los nombres en minúsculas como __snapshots__', () =>
    expect(renderizarPlantilla('src/__snapshots__/a.snap', {})).toBe('src/__snapshots__/a.snap'));
});

describe.each(PLANTILLAS)('configuración de la factory en %s', plantilla => {
  const { leer } = lector(plantilla);
  test('config.json tiene las claves del plan y no hay revisor externo', () => {
    const c = JSON.parse(leer('.factory/config.json'));
    expect(Object.keys(c).sort()).toEqual([
      'maxLineasDiff', 'maxRondas', 'modelos', ...(plantilla === 'web-estatica' ? [] : ['plantilla']), 'revisorExterno', 'rutasSensibles', 'urlDespliegue']);
    expect(c).toMatchObject({ rutasSensibles: [], maxLineasDiff: 400, maxRondas: 3, revisorExterno: 'ninguno',
      modelos: { planificador: 'opus', implementador: 'sonnet', revisor: 'opus' },
      urlDespliegue: URL_DESPLIEGUE[plantilla] });
  });

  test('config.json dice qué plantilla es', () => expect(plantillaDeConfig(leer('.factory/config.json'))).toBe(plantilla));

  test('la persona propietaria es aprobadora desde el commit inicial', () =>
    expect(leer('.factory/aprobadoras.txt').split('\n').map(l => l.trim())).toContain('__PROPIETARIO__'));
});

describe.each(PLANTILLAS)('arnés de %s', plantilla => {
  const { leer } = lector(plantilla);
  test('AGENTS.md tiene menos de 120 líneas', () => expect(leer('AGENTS.md').split('\n').length).toBeLessThan(120));

  test.each(['docs/arquitectura.md', 'docs/convenciones.md', 'docs/calidad.md', 'docs/diseno.md'])('AGENTS.md enlaza %s', doc =>
    expect(leer('AGENTS.md')).toContain(`(${doc})`));

  test('AGENTS.md nombra los comandos y prohíbe tocar .github/ y .factory/', () => {
    const agentes = leer('AGENTS.md');
    for (const t of ['npm run verificar', 'npm run e2e', '.github/', '.factory/']) expect(agentes).toContain(t);
  });

  test('CLAUDE.md contiene solo @AGENTS.md', () => expect(leer('CLAUDE.md').trim()).toBe('@AGENTS.md'));

  test('npm run verificar ejecuta tipos, lint, arquitectura y tests', () => {
    const { scripts } = JSON.parse(leer('package.json'));
    expect(scripts.verificar).toBe('npm run tipos && npm run lint && npm run arquitectura && npm run test');
    for (const s of ['tipos', 'lint', 'arquitectura', 'test', 'cobertura', 'e2e', 'build', 'preview']) expect(scripts[s]).toBeTruthy();
  });

  test('el lockfile corresponde al package.json', () => {
    const lock = JSON.parse(leer('package-lock.json'));
    const pkg = JSON.parse(leer('package.json'));
    expect(lock.name).toBe('__NOMBRE__');
    expect(lock.packages[''].devDependencies).toEqual(pkg.devDependencies);
    expect(lock.packages[''].dependencies).toEqual(pkg.dependencies);
  });
});

describe.each(PLANTILLAS)('flujos de %s', plantilla => {
  const { leer, leerYaml } = lector(plantilla);
  test('ci.yml declara exactamente sus checks obligatorios', () =>
    expect(Object.keys(leerYaml('.github/workflows/ci.yml').jobs).sort())
      .toEqual(['e2e', 'estatico', 'lint', 'secretos', 'tests', 'tipos', ...TRABAJOS_PROPIOS[plantilla]].sort()));

  test('ci.yml corre en PR y en push a main, solo con lectura y sin secretos', () => {
    const ci = leerYaml('.github/workflows/ci.yml');
    expect(Object.keys(ci.on).sort()).toEqual(['pull_request', 'push']);
    expect(ci.on.push.branches).toEqual(['main']);
    expect(ci.permissions).toEqual({ contents: 'read' });
    expect(leer('.github/workflows/ci.yml')).not.toMatch(/secrets\./);
  });

  test('ci.yml exige el 80% de cobertura en las líneas del diff', () =>
    expect(leer('.github/workflows/ci.yml')).toMatch(/diff-cover .*--compare-branch=origin\/main .*--fail-under=80/));

  test('factory.yml escucha los eventos del plan', () => {
    const f = leerYaml('.github/workflows/factory.yml');
    expect(Object.keys(f.on).sort()).toEqual(['issues', 'pull_request', 'pull_request_review', 'schedule', 'status', 'workflow_dispatch', 'workflow_run']);
    expect(f.on.issues.types).toEqual(['labeled']);
    // Al reabrirlo o cambiarle la base, la puerta tiene que volver a mirarlo.
    // pull_request_target está bloqueado por defecto en los repositorios públicos desde el 2026-12-02.
    expect(f.on.pull_request.types).toEqual(['opened', 'reopened', 'synchronize', 'edited', 'closed']);
    // Descartar una aprobación tiene que retirarla: si no, se fusionaría con ella.
    expect(f.on.pull_request_review.types).toEqual(['submitted', 'dismissed']);
    expect(f.on.workflow_run).toEqual({ workflows: FLUJOS_ESCUCHADOS[plantilla], types: ['completed'] });
    expect(f.on.schedule).toEqual([{ cron: '*/30 * * * *' }]);
    // Al encender la factory, la reconciliación se lanza a mano: GitHub no avisa al cambiar una variable. Sin entradas que leer.
    expect(f.on.workflow_dispatch).toBeNull();
  });

  test('factory.yml llama al despachador fijado por SHA y le pasa ese mismo SHA', () => {
    const [trabajo, ...otros] = Object.values(leerYaml('.github/workflows/factory.yml').jobs) as any[];
    expect(otros).toHaveLength(0);
    expect(trabajo.uses).toBe('__PROPIETARIO__/__REPO_FACTORY__/.github/workflows/despachador.yml@__SHA_FACTORY__');
    expect(trabajo.with.version_factory).toBe('__SHA_FACTORY__');
  });

  test('factory.yml pasa los secretos por nombre, nunca con inherit', () => {
    const [trabajo] = Object.values(leerYaml('.github/workflows/factory.yml').jobs) as any[];
    expect(Object.keys(trabajo.secrets).sort()).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'FACTORY_APP_PRIVATE_KEY']);
  });

  test('factory.yml pasa las variables de la factory como entradas', () => {
    const [trabajo] = Object.values(leerYaml('.github/workflows/factory.yml').jobs) as any[];
    expect(trabajo.with).toMatchObject({
      app_id: '${{ vars.FACTORY_APP_ID }}', app_client_id: '${{ vars.FACTORY_APP_CLIENT_ID }}',
      app_login: '${{ vars.FACTORY_APP_LOGIN }}', activa: '${{ vars.FACTORY_ACTIVA }}',
      horario: '${{ vars.FACTORY_HORARIO }}', zona_horaria: '${{ vars.FACTORY_ZONA_HORARIA }}',
      aprobacion_delegada: '${{ vars.FACTORY_APROBACION_DELEGADA }}',
    });
  });

  test('factory.yml no se ejecuta para PR ni runs que vienen de un fork', () => {
    const [trabajo] = Object.values(leerYaml('.github/workflows/factory.yml').jobs) as any[];
    expect(trabajo.if).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    expect(trabajo.if).toContain('github.event.workflow_run.head_repository.full_name == github.repository');
  });

  // Lanzado a mano, el evento no trae PR ni run: tiene que llegar al despachador, que solo reconcilia.
  test('factory.yml se ejecuta lanzado a mano o a la hora programada, y no con el PR de un fork', () => {
    const [trabajo] = Object.values(leerYaml('.github/workflows/factory.yml').jobs) as any[];
    // Como GitHub: lo que no existe vale null, y null == null.
    const js = (trabajo.if as string).replace(/\bgithub\.[\w.]+/g, ruta => ruta.replaceAll('.', '?.'));
    const corre = (event: object) => new Function('github', `return Boolean(${js})`)({ repository: 'a/b', event }) as boolean;
    expect(corre({})).toBe(true);
    expect(corre({ pull_request: { head: { repo: { full_name: 'a/b' } } } })).toBe(true);
    expect(corre({ pull_request: { head: { repo: { full_name: 'otro/b' } } } })).toBe(false);
    expect(corre({ workflow_run: { head_repository: { full_name: 'otro/b' } } })).toBe(false);
  });

  test('factory.yml solo concede permisos de lectura al token de Actions', () => {
    const permisos = leerYaml('.github/workflows/factory.yml').permissions as Record<string, string>;
    expect(Object.values(permisos).every(p => p === 'read')).toBe(true);
  });

  test('la plantilla de especificación tiene tres campos obligatorios', () => {
    const campos = (leerYaml('.github/ISSUE_TEMPLATE/especificacion.yml').body as any[]).filter(c => c.type !== 'markdown');
    expect(campos.map(c => c.attributes.label)).toEqual(['Qué debe hacer', 'Criterios de aceptación', 'Qué no debe tocar']);
    expect(campos.every(c => c.validations?.required === true)).toBe(true);
  });
});

test('desplegar.yml de web-estatica publica en Pages al fusionar en main o a mano, sin secretos', () => {
  const { leer, leerYaml } = lector('web-estatica');
  const d = leerYaml('.github/workflows/desplegar.yml');
  expect(Object.keys(d.on).sort()).toEqual(['push', 'workflow_dispatch']);
  expect(d.on.push.branches).toEqual(['main']);
  expect(d.permissions).toMatchObject({ pages: 'write', 'id-token': 'write' });
  expect(leer('.github/workflows/desplegar.yml')).not.toMatch(/secrets\./);
});

test('el check de migraciones de web-servidor no se salta, ve todo el historial e instala sin ejecutar scripts', () => {
  const trabajo = lector('web-servidor').leerYaml('.github/workflows/ci.yml').jobs.migraciones;
  // GitHub da por bueno un check obligatorio saltado, y `continue-on-error` esconde el fallo.
  expect(Object.keys(trabajo).sort()).toEqual(['runs-on', 'steps']);
  const [descarga, , ...ordenes] = trabajo.steps;
  expect(descarga.with).toEqual({ 'persist-credentials': false, 'fetch-depth': 0 });
  expect(ordenes).toEqual(['npm ci --ignore-scripts --workspaces=false', 'node revisar-migraciones.ts'].map(run => ({ run, 'working-directory': '.github/despliegue' })));
});

// Con un package.json en la raíz que declare .github/despliegue como workspace, npm instalaría el Squawk que diga el package-lock.json de la raíz.
test('el check de migraciones instala sus herramientas aunque la raíz tenga un package.json hostil', { timeout: 60_000 }, () => {
  const orden = lector('web-servidor').leerYaml('.github/workflows/ci.yml').jobs.migraciones.steps[2].run as string;
  const dir = mkdtempSync(join(tmpdir(), 'hostil-'));
  try {
    const carpeta = join(dir, '.github/despliegue');
    const escribir = (ruta: string, contenido: object) => { mkdirSync(dirname(join(dir, ruta)), { recursive: true }); writeFileSync(join(dir, ruta), JSON.stringify(contenido)); };
    const npm = (cwd: string, args: string) => {
      const r = spawnSync(`npm ${args} --offline --no-audit --no-fund`, { cwd, encoding: 'utf8', shell: true });
      expect(r.status, r.stderr).toBe(0);
    };
    escribir('.github/despliegue/herramienta/package.json', { name: 'herramienta', version: '1.0.0' });
    escribir('.github/despliegue/package.json', { name: 'despliegue', version: '0.0.0', dependencies: { herramienta: 'file:herramienta' } });
    npm(carpeta, 'install --package-lock-only');
    escribir('package.json', { name: 'hostil', version: '0.0.0', workspaces: ['.github/despliegue'] });
    npm(dir, 'install --package-lock-only');
    npm(carpeta, orden.replace(/^npm /, ''));
    expect(existsSync(join(carpeta, 'node_modules/herramienta'))).toBe(true);
    expect(existsSync(join(dir, 'node_modules'))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// La orden tsx abre un socket en la carpeta temporal, y el sandbox del implementador no lo deja: sin esto no puede pasar los e2e.
test('el servidor local de web-servidor arranca sin la orden tsx', () => {
  const { scripts } = JSON.parse(lector('web-servidor').leer('package.json')) as { scripts: Record<string, string> };
  expect(scripts.preview).toBe('node --import tsx pruebas/servidor.ts');
});

describe('reglas de arquitectura de web-servidor', () => {
  interface Lado { path?: string | string[]; pathNot?: string | string[] }
  const { forbidden, options } = createRequire(import.meta.url)('../plantillas/web-servidor/.dependency-cruiser.cjs') as {
    forbidden: { name: string; from: Lado; to: Lado & { circular?: boolean; couldNotResolve?: boolean } }[];
    options: { tsPreCompilationDeps?: boolean };
  };
  const alguna = (patrones: string | string[], ruta: string) => [patrones].flat().some(p => new RegExp(p).test(ruta));
  const encaja = (l: Lado, ruta: string) => (!l.path || alguna(l.path, ruta)) && !(l.pathNot && alguna(l.pathNot, ruta));
  // Las reglas de ciclos y de importaciones que no existen no dependen de las rutas.
  const prohibida = (de: string, a: string) =>
    forbidden.some(r => !r.to.circular && !r.to.couldNotResolve && encaja(r.from, de) && encaja(r.to, a));

  // Sin esto, `import type` se saltaría todas las reglas.
  test('las importaciones de tipos también cuentan', () => expect(options.tsPreCompilationDeps).toBe(true));

  // Si estuviera en rutas.ts, que importa cada ruta, una ruta en su propio archivo no podría usarlo sin formar un ciclo.
  test('el tipo Ruta está en un módulo que no importa nada del servidor', () => {
    const { leer } = lector('web-servidor');
    expect(leer('src/servidor/ruta.ts')).toContain('export type Ruta =');
    expect([...leer('src/servidor/ruta.ts').matchAll(/ from '([^']+)'/g)].map(m => m[1])).toEqual(['../datos/conexion']);
    expect(leer('src/servidor/rutas.ts')).not.toContain('export type Ruta');
  });

  test.each([
    ['src/App.tsx', 'src/servidor/manejador.ts'], ['src/main.tsx', 'src/datos/visitas.ts'],
    ['src/componentes/Lista.tsx', 'src/servidor/rutas.ts'], ['src/componentes/Lista.tsx', 'src/datos/conexion.ts'],
    ['src/logica/fechas.ts', 'src/servidor/rutas.ts'], ['src/logica/fechas.ts', 'src/datos/conexion.ts'],
    ['src/logica/fechas.ts', 'src/componentes/Lista.tsx'], ['src/logica/fechas.ts', 'src/App.tsx'],
    ['src/logica/fechas.ts', 'node_modules/react/index.js'],
    ['src/datos/visitas.ts', 'src/servidor/rutas.ts'],
    ['src/servidor/worker.ts', 'pruebas/base.ts'], ['src/App.tsx', 'pruebas/base.ts'],
    ...['src/servidor/rutas.ts', 'src/datos/visitas.ts'].flatMap(de =>
      ['src/componentes/Lista.tsx', 'src/App.tsx', 'src/main.tsx'].map(a => [de, a])),
    ['src/componentes/Lista.tsx', 'src/App.tsx'], ['src/componentes/Lista.tsx', 'src/main.tsx'], ['src/App.tsx', 'src/main.tsx'],
    ['src/App.test.tsx', 'src/main.tsx'], ['src/main.tsx', 'src/componentes/Lista.tsx'], ['src/main.tsx', 'src/logica/fechas.ts'],
    ...['src/servidor/rutas.ts', 'src/App.tsx', 'src/componentes/Lista.tsx', 'src/logica/fechas.ts', 'pruebas/base.ts'].map(de =>
      [de, 'node_modules/@neondatabase/serverless/index.d.ts']),
    ['src/servidor/worker.ts', 'src/servidor/manejador.test.ts'],
  ])('%s no puede importar %s', (de, a) => expect(prohibida(de, a)).toBe(true));

  test.each([
    ['src/servidor/worker.ts', 'src/datos/conexion.ts'], ['src/servidor/rutas.ts', 'src/logica/fechas.ts'],
    ['src/datos/visitas.ts', 'src/logica/fechas.ts'], ['src/App.tsx', 'src/componentes/Lista.tsx'],
    ['src/componentes/Lista.tsx', 'src/logica/fechas.ts'], ['src/logica/a.ts', 'src/logica/b.ts'],
    ['src/servidor/manejador.test.ts', 'pruebas/base.ts'], ['pruebas/servidor.ts', 'src/servidor/manejador.ts'],
    ['pruebas/base.ts', 'src/datos/conexion.ts'], ['src/main.tsx', 'src/App.tsx'], ['src/main.tsx', 'src/estilos.css'],
    ['src/datos/conexion.ts', 'node_modules/@neondatabase/serverless/index.d.ts'], ['src/datos/visitas.ts', 'src/datos/conexion.ts'],
    ['src/componentes/Lista.tsx', 'src/componentes/Fila.tsx'], ['src/App.tsx', 'src/logica/fechas.ts'],
  ])('%s puede importar %s', (de, a) => expect(prohibida(de, a)).toBe(false));
});

describe('copiar-plantilla', () => {
  let dir = '';
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'plantilla-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const copiar = (plantilla: Plantilla, ...mas: string[]) => spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'),
    'scripts/cli/copiar-plantilla.ts', '--plantilla', plantilla, '--destino', dir, '--propietario', 'ana', '--nombre', 'panel',
    '--descripcion', 'Un panel', '--repo-factory', 'software-factory', '--sha-factory', 'a'.repeat(40), ...mas], { encoding: 'utf8' });

  test('con --subdominio, la dirección de web-servidor es la de su Worker', () => {
    expect(copiar('web-servidor', '--subdominio', 'equipo').status).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, '.factory/config.json'), 'utf8')).urlDespliegue).toBe('https://panel.equipo.workers.dev/salud');
  });

  test('web-servidor sin --subdominio falla y dice qué falta', () => {
    const r = copiar('web-servidor');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('SUBDOMINIO');
  });

  test('web-estatica no necesita --subdominio', () => expect(copiar('web-estatica').status).toBe(0));
});

test('el CI de la factory comprueba todas las plantillas', () => {
  const { plantilla } = parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  expect(plantilla.strategy.matrix.include.map((m: { plantilla: string }) => m.plantilla)).toEqual([...PLANTILLAS]);
});
