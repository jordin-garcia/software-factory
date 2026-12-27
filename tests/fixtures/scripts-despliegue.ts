// Ejecuta los scripts de .github/despliegue enteros, con `node` y sin red. Son de mentira Wrangler, la base (PGlite), `fetch` y el reloj.
// Todos leen y cambian el mismo estado.json, así que se puede mirar el orden de lo que se hizo: está en `pasos`.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { sentenciasRol } from '../../plantillas/web-servidor/.github/despliegue/lib/rol.ts';

export const SECRETO = 'dato-privado';
export const sha = (letra: string) => letra.repeat(40);
export const CREDENCIALES = {
  WORKER: 'tienda', CLOUDFLARE_ACCOUNT_ID: 'cuenta', CLOUDFLARE_SUBDOMINIO: 'equipo', CLOUDFLARE_API_TOKEN: 'token-secreto',
};
export const BASE = 'postgresql://dueno:clave-secreta@localhost/tienda';

interface Vista { commit: string; secretos: Record<string, string> }
export interface Estado {
  pasos: string[];
  /** Las versiones del Worker de producción. */
  versiones: [string, string | null][]; activa: string;
  /** Lo que recibió Wrangler en cada llamada. */
  llamadas: { args: string[]; env: Record<string, string>; cwd: string; config: string | null; configuracion: object | null; secretos: string | null }[];
  /** Las vistas previas que hay, por nombre, y las ramas del proyecto de Neon. */
  vistas: Record<string, Vista>; ramas: { id: string; name: string }[];
  conexiones: { host: string; user: string; password: string; database: string }[];
  /** Los números de los PR abiertos, y los que no salían en la lista pero lo están al mirarlos uno a uno. */
  abiertos: number[]; reabiertos?: number[];
  /** El comando de Wrangler que falla, los commits que no están sanos y las peticiones a Neon o a GitHub que fallan, como `DELETE /branches/br-3`. */
  falla?: string; enfermos?: string[]; fallan?: string[];
  /** La dirección que Wrangler da a la vista previa, y las vistas previas que no se pueden borrar. */
  url?: string; atascadas?: string[];
}

const WRANGLER = `
const fs = require('node:fs'), path = require('node:path');
const estado = path.join(__dirname, '../../../../../estado.json');
const e = JSON.parse(fs.readFileSync(estado, 'utf8'));
const args = process.argv.slice(2);
const [a, b] = args;
const opcion = n => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const config = opcion('--config'), secretos = opcion('--secrets-file'), nombre = opcion('--name');
const leer = ruta => ruta && JSON.parse(fs.readFileSync(ruta, 'utf8'));
e.llamadas.push({ args, env: process.env, cwd: process.cwd(), config, configuracion: leer(config), secretos });
e.pasos.push('wrangler ' + (b === 'delete' ? 'preview delete ' + nombre : a));
let codigo = 0;
const fallar = () => { console.log('${SECRETO}'); console.error('${SECRETO}'); codigo = 3; };
if (a === 'versions') console.log(JSON.stringify(e.versiones.map(([id, m]) => ({ id, metadata: { created_on: 'hoy' }, annotations: m ? { 'workers/message': m } : {} }))));
if (a === 'deployments') console.log(JSON.stringify({ versions: [{ version_id: e.activa, percentage: 100 }] }));
if (a === 'rollback') e.activa = b;
if (a === 'deploy') { e.versiones.push(['nueva', opcion('--message')]); e.activa = 'nueva'; }
if (a === 'preview' && b !== 'delete') {
  e.vistas[nombre] = { commit: leer(config).previews.vars.COMMIT, secretos: leer(secretos) };
  console.log(JSON.stringify({ preview: { urls: [e.url ?? 'https://' + nombre + '-tienda-pruebas.equipo.workers.dev'] } }));
}
if (b === 'delete') {
  if (e.atascadas?.includes(nombre)) fallar();
  else if (!e.vistas[nombre]) { console.error('Preview not found. [code: 10025] ${SECRETO}'); codigo = 1; }
  else delete e.vistas[nombre];
}
if (e.falla === a) fallar();
fs.writeFileSync(estado, JSON.stringify(e));
process.exitCode = codigo;
`;
// `query` sin valores admite varias sentencias, como el de verdad. El usuario aplicacion solo está hecho en la base de producción.
const PG = `
import { readFileSync, writeFileSync } from 'node:fs';
import { PGlite } from ${JSON.stringify(import.meta.resolve('@electric-sql/pglite'))};
class DatabaseError extends Error {}
class Client {
  constructor({ host, user, password, database }) { this.datos = { host, user, password, database }; }
  on() {}
  async connect() {
    const e = JSON.parse(readFileSync('ESTADO', 'utf8'));
    e.conexiones.push(this.datos);
    e.pasos.push('base ' + this.datos.host);
    writeFileSync('ESTADO', JSON.stringify(e));
    this.base = new PGlite();
    if (this.datos.host === 'localhost') await this.base.exec(${JSON.stringify(sentenciasRol(null))});
  }
  async query(sql, valores) { return valores ? this.base.query(sql, valores) : (await this.base.exec(sql)).at(-1) ?? { rows: [] }; }
  async end() { await this.base.close(); }
}
export default { Client, DatabaseError };
`;
const PRECARGA = `
import { readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';
let ms = 0;
Date.now = () => ms;
timers.setTimeout = async n => { ms += n; };
syncBuiltinESMExports();

const NEON = 'https://console.neon.tech/api/v2/projects/proyecto-pruebas';
function neon(e, metodo, ruta, consulta, cuerpo) {
  const [, , id, que] = ruta.split('/');
  const rama = e.ramas.find(r => r.id === id);
  if (metodo === 'GET' && ruta === '/branches') return { branches: e.ramas, pagination: {} };
  if (metodo === 'POST' && ruta === '/branches') {
    const nueva = { id: 'br-nueva', name: cuerpo.branch.name };
    e.ramas.push(nueva);
    return { branch: nueva, operations: [{ id: 'op-1', status: 'finished' }] };
  }
  if (metodo === 'DELETE' && rama) { e.ramas = e.ramas.filter(r => r !== rama); return { branch: rama, operations: [] }; }
  if (que === 'databases' && rama) return { databases: [{ name: 'tienda', owner_name: 'dueno' }] };
  if (ruta === '/connection_uri') return { uri: 'postgresql://dueno:clave-secreta@' + consulta.get('branch_id') + '.neon.invalid/tienda?sslmode=require' };
  return null;
}

globalThis.fetch = async (direccion, opciones = {}) => {
  const e = JSON.parse(readFileSync('ESTADO', 'utf8'));
  const url = new URL(direccion), metodo = opciones.method ?? 'GET';
  const autorizado = clave => new Headers(opciones.headers).get('authorization') === 'Bearer ' + clave;
  if (url.pathname === '/salud') {
    const vista = Object.entries(e.vistas).find(([n]) => url.hostname === n + '-tienda-pruebas.equipo.workers.dev')?.[1];
    if (!vista && url.hostname !== 'tienda.equipo.workers.dev') throw new Error('Dirección inesperada');
    const commit = vista ? vista.commit : e.versiones.find(([id]) => id === e.activa)[1];
    return Response.json({ commit }, { status: e.enfermos?.includes(commit) ? 503 : 200 });
  }
  const github = url.origin === 'https://api.github.com';
  const ruta = github ? url.pathname : direccion.startsWith(NEON) ? direccion.slice(NEON.length).split('?')[0] : null;
  if (ruta === null || !autorizado(github ? 'token-github' : 'clave-neon')) throw new Error('Petición inesperada');
  const paso = metodo + ' ' + ruta;
  e.pasos.push((github ? 'github ' : 'neon ') + paso);
  let r = null;
  if (e.fallan?.includes(paso)) r = undefined;
  else if (!github) r = neon(e, metodo, ruta, url.searchParams, opciones.body && JSON.parse(opciones.body));
  else if (ruta === '/repos/ana/tienda/pulls' && url.searchParams.get('state') === 'open') {
    const cuantos = Number(url.searchParams.get('per_page')), pagina = Number(url.searchParams.get('page'));
    r = e.abiertos.slice((pagina - 1) * cuantos, pagina * cuantos).map(number => ({ number }));
  } else if (ruta.startsWith('/repos/ana/tienda/pulls/')) {
    const number = Number(ruta.split('/').at(-1));
    r = { number, state: [...e.abiertos, ...(e.reabiertos ?? [])].includes(number) ? 'open' : 'closed' };
  }
  writeFileSync('ESTADO', JSON.stringify(e));
  if (r === undefined) return Response.json({ message: '${SECRETO}' }, { status: 500 });
  return r === null ? Response.json({}, { status: 404 }) : Response.json(r);
};
`;

export type Escenario = ReturnType<typeof crearEscenario>;

/** Una copia de los scripts en una carpeta temporal, con las piezas de mentira, una migración y un artefacto. */
export function crearEscenario() {
  const dir = mkdtempSync(join(tmpdir(), 'despliegue-'));
  const despliegue = join(dir, '.github/despliegue');
  const estado = join(dir, 'estado.json');
  const conEstado = (texto: string) => texto.replaceAll("'ESTADO'", JSON.stringify(estado));
  const escribir = (ruta: string, texto: string) => {
    mkdirSync(join(dir, ruta, '..'), { recursive: true });
    writeFileSync(join(dir, ruta), texto);
  };
  cpSync(resolve('plantillas/web-servidor/.github/despliegue'), despliegue, { recursive: true });
  escribir('.github/despliegue/node_modules/wrangler/package.json', '{"name":"wrangler","type":"commonjs"}');
  escribir('.github/despliegue/node_modules/wrangler/bin/wrangler.js', WRANGLER);
  escribir('.github/despliegue/node_modules/pg/package.json', '{"name":"pg","type":"module","exports":"./index.js"}');
  escribir('.github/despliegue/node_modules/pg/index.js', conEstado(PG));
  escribir('precarga.mjs', conEstado(PRECARGA));
  escribir('migraciones/0001_visitas.sql', 'create table visitas (total bigint);');
  escribir('artefacto/servidor/index.js', 'export default {};');
  escribir('artefacto/interfaz/index.html', '<p>');
  mkdirSync(join(dir, 'tmp'));

  const leerSiEsta = (ruta: string) => (existsSync(join(dir, ruta)) ? readFileSync(join(dir, ruta), 'utf8') : '');

  function ejecutar(script: string, env: Record<string, string>, cambios: Partial<Estado> | object = {}) {
    const inicial: Estado = { pasos: [], versiones: [['v1', sha('a')], ['v2', sha('b')]], activa: 'v2', llamadas: [], vistas: {}, ramas: [], conexiones: [], abiertos: [], ...cambios };
    writeFileSync(estado, JSON.stringify(inicial));
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(dir, 'precarga.mjs')).href, `${script}.ts`], {
      cwd: despliegue, encoding: 'utf8', timeout: 60_000,
      env: { PATH: process.env.PATH, TMPDIR: join(dir, 'tmp'), TEMP: join(dir, 'tmp'), TMP: join(dir, 'tmp'),
        GITHUB_STEP_SUMMARY: join(dir, 'resumen.md'), GITHUB_OUTPUT: join(dir, 'salidas.txt'), ...env },
    });
    const final = JSON.parse(readFileSync(estado, 'utf8')) as Estado;
    const resumen = leerSiEsta('resumen.md');
    const salidas = leerSiEsta('salidas.txt');
    for (const secreto of [SECRETO, 'token-secreto', 'clave-secreta', 'clave-neon', 'token-github']) {
      expect(r.stdout + r.stderr + resumen + salidas).not.toContain(secreto);
    }
    return { ...final, codigo: r.status, salida: r.stdout, error: r.stderr, resumen, salidas, comandos: final.llamadas.map(l => l.args[0]) };
  }

  return { dir, escribir, ejecutar, borrar: () => rmSync(dir, { recursive: true, force: true }) };
}
