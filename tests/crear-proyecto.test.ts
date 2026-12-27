// El envoltorio de verdad, en su proceso, con GitHub, `gh` y los repositorios remotos de mentira.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { ETIQUETAS } from '../scripts/lib/estados.js';
import { checksObligatorios, cuerpoIssueInicial } from '../scripts/lib/proyecto.js';

const SHA = 'a'.repeat(40);
const REGISTRADO = { nombre: 'viejo', repo: 'ana/viejo', descripcion: 'Otro', plantilla: 'web-estatica', creado: '2026-11-27T02:48:19.559Z' };
const SECRETO = 'NO-SE-IMPRIME';
const CUENTA = '0123456789abcdef'.repeat(2);
const ENTORNO = {
  GH_TOKEN: `${SECRETO}-token`, GITHUB_REPOSITORY: 'ana/software-factory', GITHUB_SHA: SHA,
  FACTORY_APP_ID: '99', FACTORY_APP_CLIENT_ID: 'Iv1', FACTORY_APP_LOGIN: 'factory-app[bot]',
  FACTORY_ACTIVA: 'true', FACTORY_HORARIO: '00-24', FACTORY_ZONA_HORARIA: 'UTC',
  CLAUDE_CODE_OAUTH_TOKEN: `${SECRETO}-claude`, FACTORY_APP_PRIVATE_KEY: `${SECRETO}-clave`,
};
const CLOUDFLARE = { CLOUDFLARE_ACCOUNT_ID: CUENTA, CLOUDFLARE_SUBDOMINIO: 'ana-cuenta' };

interface Suceso { que: string; cuerpo?: any; entrada?: string }
interface Estado { sucesos: Suceso[]; variables: Record<string, string>; entornos: Record<string, any>; [clave: string]: any }

let dir = '';
let factory = '';
const git = (args: string[], cwd: string) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crear-'));
  factory = join(dir, 'factory');
  for (const bare of ['origen.git', 'producto.git']) git(['init', '-q', '--bare', '-b', 'main', bare], dir);
  git(['clone', '-q', join(dir, 'origen.git'), 'factory'], dir);
  git(['checkout', '-q', '-B', 'main'], factory);
  registrar([REGISTRADO]);
  symlinkSync(resolve('plantillas'), join(factory, 'plantillas'), 'junction');
});
afterEach(() => {
  // Primero el enlace: así nunca se borra lo que hay detrás.
  unlinkSync(join(factory, 'plantillas'));
  rmSync(dir, { recursive: true, force: true });
});

function registrar(proyectos: unknown[]) {
  writeFileSync(join(factory, 'proyectos.json'), JSON.stringify(proyectos));
  git(['add', 'proyectos.json'], factory);
  git(['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-q', '-m', 'registro'], factory);
  git(['push', '-q', 'origin', 'main'], factory);
}

/** Lanza el script. Lo que hay en GitHub sigue de una vez a otra, salvo lo que diga `github`. */
function crear(plantilla: string, p: { nombre?: string; descripcion?: string; github?: object; entorno?: Record<string, string | undefined> } = {}) {
  const ruta = join(dir, 'estado.json');
  const previo = existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')) : {};
  writeFileSync(ruta, JSON.stringify({ ...previo, ...p.github, sucesos: [] }));
  const r = spawnSync(process.execPath, [
    '--import', import.meta.resolve('tsx'), '--import', pathToFileURL(resolve('tests/fixtures/github-crear.mjs')).href,
    resolve('scripts/cli/crear-proyecto.ts'), '--nombre', p.nombre ?? 'tienda', '--descripcion', p.descripcion ?? 'Una tienda', '--plantilla', plantilla,
  ], {
    cwd: factory, encoding: 'utf8', timeout: 60_000,
    env: {
      ...process.env, ...ENTORNO, CLOUDFLARE_ACCOUNT_ID: undefined, CLOUDFLARE_SUBDOMINIO: undefined, ...(plantilla === 'web-servidor' && CLOUDFLARE),
      FALSO_ESTADO: ruta, REMOTO: join(dir, 'producto.git'), ...p.entorno,
    },
  });
  const estado = JSON.parse(readFileSync(ruta, 'utf8')) as Estado;
  return { codigo: r.status, salida: r.stdout + r.stderr, estado, que: resumir(estado.sucesos) };
}

/** Las órdenes en su orden, sin la parte del repositorio y con las repetidas (etiquetas) una sola vez. */
const resumir = (sucesos: Suceso[]) => sucesos.map(s => s.que.replaceAll('/repos/ana/tienda', '')).filter((q, i, todas) => q !== todas[i - 1]);
const escrituras = (que: string[]) => que.filter(q => !q.startsWith('GET '));
const publicado = (ruta: string) => git(['show', `main:${ruta}`], join(dir, 'producto.git'));
const registro = () => JSON.parse(git(['show', 'main:proyectos.json'], join(dir, 'origen.git')));
const cuerpoDe = (estado: Estado, que: string) => estado.sucesos.find(s => s.que === que)?.cuerpo;

const VARIABLES = ['FACTORY_APP_ID', 'FACTORY_APP_CLIENT_ID', 'FACTORY_APP_LOGIN', 'FACTORY_ACTIVA', 'FACTORY_HORARIO', 'FACTORY_ZONA_HORARIA'];
const deVariables = (nombres: string[]) => nombres.flatMap(v => [`GET /actions/variables/${v}`, 'POST /actions/variables']);
const SECRETOS = ['gh secret set CLAUDE_CODE_OAUTH_TOKEN -R ana/tienda', 'gh secret set FACTORY_APP_PRIVATE_KEY -R ana/tienda'];
const SUBIR = ['GET /branches/main', 'git push -q https://github.com/ana/tienda.git main'];
const ENTORNOS = [
  'GET /environments/produccion', 'PUT /environments/produccion', 'GET /environments/produccion/deployment-branch-policies',
  'POST /environments/produccion/deployment-branch-policies',
  'GET /environments/vista-previa', 'PUT /environments/vista-previa', 'GET /environments/vista-previa/deployment-branch-policies',
  'POST /environments/vista-previa/deployment-branch-policies',
];
const PROPIAS = { protected_branches: false, custom_branch_policies: true };
const ramas = (...nombres: string[]) => nombres.map(name => ({ type: 'branch', name }));
const FINAL = ['PATCH ', 'PUT /branches/main/protection', 'git push -q origin HEAD:main', 'GET /issues', 'POST /issues'];

describe('crear-proyecto', { timeout: 90_000 }, () => {
  describe('web-estatica', () => {
    test('hace cada cosa en su orden', () => {
      const r = crear('web-estatica');
      expect(r.salida).toContain('Proyecto listo');
      expect(r.codigo).toBe(0);
      expect(r.que).toEqual([
        'GET /user', 'GET ', 'POST /user/repos', 'GET /pages', 'POST /pages', ...SECRETOS,
        ...deVariables([...VARIABLES, 'FACTORY_APROBACION_DELEGADA']), 'POST /labels', ...SUBIR, ...FINAL,
      ]);
      expect(r.estado.etiquetas).toEqual(ETIQUETAS.map(e => e.nombre));
      expect(Object.keys(r.estado.variables)).toEqual([...VARIABLES, 'FACTORY_APROBACION_DELEGADA']);
      expect(r.estado.variables.FACTORY_APROBACION_DELEGADA).toBe('false');
      expect(r.estado.entornos).toEqual({});
      expect(r.estado.sucesos.filter(s => s.entrada).map(s => s.entrada)).toEqual([`${SECRETO}-claude`, `${SECRETO}-clave`]);
      expect(r.salida).not.toContain(SECRETO);
    });

    test('publica su plantilla, protege main con sus checks y se registra', () => {
      const { estado } = crear('web-estatica');
      expect(JSON.parse(publicado('.factory/config.json'))).toMatchObject({ urlDespliegue: 'https://ana.github.io/tienda/' });
      expect(git(['log', '--format=%s'], join(dir, 'producto.git')).trim()).toBe('Proyecto creado desde la plantilla web-estatica de ana/software-factory@aaaaaaa');
      const { checks } = cuerpoDe(estado, 'PUT /repos/ana/tienda/branches/main/protection').required_status_checks;
      expect(checks.map((c: { context: string }) => c.context)).toEqual(checksObligatorios('web-estatica'));
      expect(registro()).toEqual([
        { nombre: 'tienda', repo: 'ana/tienda', descripcion: 'Una tienda', plantilla: 'web-estatica', creado: expect.any(String) }, REGISTRADO,
      ]);
      expect(estado.issues).toEqual([{ number: 1, title: 'Especificación: primera versión', body: ISSUE_ESTATICA }]);
    });

    test('si Pages no se puede activar antes del push, lo activa después y lanza el despliegue', () => {
      const r = crear('web-estatica', { github: { pagesTrasPush: true } });
      expect(r.codigo).toBe(0);
      const push = r.que.indexOf(SUBIR[1]);
      expect(r.que.slice(push + 1, push + 5)).toEqual(['GET /pages', 'POST /pages', 'POST /actions/workflows/desplegar.yml/dispatches', 'PATCH ']);
    });

    test('al relanzarlo no repite nada', () => {
      crear('web-estatica');
      const antes = registro();
      const r = crear('web-estatica');
      expect(r.codigo).toBe(0);
      expect(escrituras(r.que).filter(q => !q.includes('/labels'))).toEqual([...SECRETOS, 'PATCH ', 'PUT /branches/main/protection']);
      expect(registro()).toEqual(antes);
    });

    test('no toca un repositorio que no creó la factory', () => {
      const r = crear('web-estatica', { github: { repo: true, config: null } });
      expect(r.codigo).toBe(1);
      expect(r.salida).toContain('no lo creó la factory');
      expect(escrituras(r.que)).toEqual([]);
    });
  });

  describe('web-servidor', () => {
    test('crea los entornos con sus ramas antes de subir el código, y no toca Pages', () => {
      const r = crear('web-servidor');
      expect(r.salida).toContain('Proyecto listo');
      expect(r.codigo).toBe(0);
      expect(r.que).toEqual([
        'GET /user', 'GET ', 'POST /user/repos', ...ENTORNOS, ...SECRETOS,
        ...deVariables([...VARIABLES, 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_SUBDOMINIO', 'FACTORY_APROBACION_DELEGADA']), 'POST /labels', ...SUBIR, ...FINAL,
      ]);
      expect(r.estado.entornos).toMatchObject({
        produccion: { politica: PROPIAS, ramas: ramas('main') }, 'vista-previa': { politica: PROPIAS, ramas: ramas('main', 'refs/pull/*/merge') },
      });
      expect(r.estado.variables).toMatchObject(CLOUDFLARE);
      expect(r.salida).not.toContain(SECRETO);
    });

    test('publica su plantilla, protege main con sus checks y se registra', () => {
      const { estado } = crear('web-servidor');
      expect(JSON.parse(publicado('.factory/config.json'))).toMatchObject({ plantilla: 'web-servidor', urlDespliegue: 'https://tienda.ana-cuenta.workers.dev/salud' });
      expect(publicado('.github/workflows/vista-previa.yml')).toContain('WORKER: tienda-pruebas');
      const { checks } = cuerpoDe(estado, 'PUT /repos/ana/tienda/branches/main/protection').required_status_checks;
      expect(checks.map((c: { context: string }) => c.context)).toEqual(checksObligatorios('web-servidor'));
      expect(registro()[0]).toMatchObject({ nombre: 'tienda', plantilla: 'web-servidor' });
      expect(estado.issues).toEqual([{ number: 1, title: 'Especificación: primera versión', body: cuerpoIssueInicial('web-servidor', 'tienda') }]);
    });

    test('al relanzarlo no repite nada', () => {
      const { estado } = crear('web-servidor');
      const antes = registro();
      const r = crear('web-servidor');
      expect(r.codigo).toBe(0);
      expect(escrituras(r.que).filter(q => !q.includes('/labels'))).toEqual([...SECRETOS, 'PATCH ', 'PUT /branches/main/protection']);
      expect(r.estado.entornos).toEqual(estado.entornos);
      expect(r.salida).not.toContain('Aviso');
      expect(registro()).toEqual(antes);
    });

    test('si se cortó después de crear el repositorio, sigue donde estaba', () => {
      const r = crear('web-servidor', { github: { repo: true, entornos: { produccion: { politica: PROPIAS, ramas: [] } } } });
      expect(r.codigo).toBe(0);
      expect(r.estado.entornos).toMatchObject({ produccion: { ramas: ramas('main') }, 'vista-previa': { ramas: ramas('main', 'refs/pull/*/merge') } });
      expect(r.que).not.toContain('POST /user/repos');
      expect(r.que).not.toContain('PUT /environments/produccion');
    });

    test.each([['sin reglas de rama', null], ['con las ramas protegidas', { protected_branches: true, custom_branch_policies: false }]])(
      'un entorno que ya existe %s acaba con ellas y conserva lo que puso una persona', (_, politica) => {
        const personas = [{ type: 'User', id: 5 }, { type: 'Team', id: 6 }];
        const r = crear('web-servidor', { github: { entornos: { produccion: { politica, ramas: [], espera: 10, personas, sinAutor: true } } } });
        expect(r.codigo).toBe(0);
        expect(r.estado.entornos.produccion).toEqual({ politica: PROPIAS, ramas: ramas('main'), espera: 10, personas, sinAutor: true });
      });

    test('avisa de las reglas que sobran y no las quita', () => {
      const ajenas = [{ type: 'branch', name: 'otra' }, { type: 'tag', name: 'main' }];
      const r = crear('web-servidor', { github: { entornos: { produccion: { politica: PROPIAS, ramas: ajenas } } } });
      expect(r.codigo).toBe(0);
      expect(r.estado.entornos.produccion.ramas).toEqual([...ajenas, ...ramas('main')]);
      expect(r.salida).toMatch(/Aviso: el entorno produccion .*"otra", "main" \(etiqueta\)/);
    });
  });

  describe('lo que no vale se rechaza antes de llamar a GitHub', () => {
    test.each([
      ['una plantilla desconocida', 'otra', {}, /plantilla/],
      ['un nombre de 41 caracteres en web-servidor', 'web-servidor', { nombre: 'a'.repeat(41) }, /40 caracteres/],
      ['una descripción con comillas', 'web-servidor', { descripcion: 'La "mejor"' }, /descripción/],
      ['web-servidor sin la cuenta', 'web-servidor', { entorno: { CLOUDFLARE_ACCOUNT_ID: '' } }, /CLOUDFLARE_ACCOUNT_ID/],
      ['web-servidor sin el subdominio', 'web-servidor', { entorno: { CLOUDFLARE_SUBDOMINIO: '' } }, /CLOUDFLARE_SUBDOMINIO/],
      ['una cuenta mal escrita', 'web-servidor', { entorno: { CLOUDFLARE_ACCOUNT_ID: 'ana' } }, /CLOUDFLARE_ACCOUNT_ID/],
      ['un subdominio mal escrito', 'web-servidor', { entorno: { CLOUDFLARE_SUBDOMINIO: 'ana.workers.dev' } }, /CLOUDFLARE_SUBDOMINIO/],
      ['un proyecto registrado con otra plantilla', 'web-servidor', { nombre: 'viejo' }, /viejo.*registrado.*web-estatica/],
    ])('%s', (_, plantilla, p, mensaje) => {
      const r = crear(plantilla, p);
      expect(r.codigo).toBe(1);
      expect(r.salida).toMatch(mensaje);
      expect(r.que).toEqual([]);
    });

    test.each([
      ['web-servidor', '{}', 'web-estatica'], ['web-estatica', '{"plantilla":"web-servidor"}', 'web-servidor'],
    ])('un repositorio sin registrar que no es de %s', (plantilla, config, suya) => {
      const r = crear(plantilla, { github: { repo: true, config } });
      expect(r.codigo).toBe(1);
      expect(r.salida).toContain(`ana/tienda se creó con la plantilla ${suya}`);
      expect(escrituras(r.que)).toEqual([]);
    });
  });
});

/** El texto entero: es el de los proyectos que ya existen y no debe cambiar. */
const ISSUE_ESTATICA = `Escribe aquí la primera especificación del proyecto. Cuando esté completa, ponle la etiqueta \`factory:lista\`.

### Qué debe hacer

_El comportamiento que quieres, desde el punto de vista de quien usa la aplicación._

### Criterios de aceptación

_Una lista de comprobaciones concretas._

### Qué no debe tocar

_Partes del proyecto que deben quedar como están._`;
