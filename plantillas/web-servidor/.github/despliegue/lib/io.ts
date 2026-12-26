// La entrada y salida de los scripts de despliegue: el entorno, Wrangler, `/salud`, la conexión con la base y el resumen.
// Lo ejecuta `node` sin compilar: solo sintaxis de tipos que se pueda borrar.
import { spawnSync } from 'node:child_process';
import { appendFileSync, lstatSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import pg from 'pg';
import { esCommit, leerVersiones, versionActiva } from './cloudflare.ts';
import type { EfectosDespliegue, Resultado } from './despliegue.ts';
import { ErrorDespliegue } from './errores.ts';
import { codigoDe, ErrorMigracion, type Conexion } from './migraciones.ts';
import { esperarSalud, type Respuesta } from './salud.ts';

/** Las variables de entorno pedidas. GitHub da un secreto que no existe como texto vacío: cuenta como que falta. */
export function requeridas<N extends string>(...nombres: N[]): Record<N, string> {
  const faltan = nombres.filter(n => !process.env[n]);
  if (faltan.length > 0) throw new ErrorDespliegue(`Faltan estas variables o secretos: ${faltan.join(', ')}`);
  return Object.fromEntries(nombres.map(n => [n, process.env[n]])) as Record<N, string>;
}

/** Un fallo de la base o de la conexión. Se puede publicar: solo lleva el código, nunca el mensaje, el SQL ni la dirección. */
export class ErrorBase extends Error {
  override name = 'ErrorBase';
  code: string | null;
  constructor(mensaje: string, code: string | null = null) {
    super(mensaje);
    this.code = code;
  }
}

/** Los errores de `pg` sin código que conviene distinguir. Se comparan enteros: el texto original no se enseña nunca. */
const SIN_CODIGO: Record<string, string> = {
  'timeout expired': 'no contesta',
  'The server does not support SSL connections': 'el servidor no admite TLS',
};

/** Qué pasó al conectar y si puede arreglarse esperando. Con un usuario, una base o un certificado malos no sirve de nada. */
function explicarConexion(error: unknown): { codigo: string | null; motivo: string; reintentar: boolean } {
  const codigo = codigoDe(error);
  const conocido = error instanceof Error && Object.hasOwn(SIN_CODIGO, error.message) ? SIN_CODIGO[error.message] : 'sin código';
  const motivo = codigo ?? conocido;
  return { codigo, motivo, reintentar: !/^28|^3D000$|CERT|^UNABLE_TO_|admite TLS/.test(motivo) };
}

/**
 * Los datos de la conexión. No se usa `connectionString`: así los parámetros de la dirección no cuentan, y ni `sslmode=disable` ni
 * `no-verify` pueden rebajar el TLS. (En pg 8.23.1, `sslmode=require` verifica el certificado, pero deja de hacerlo con
 * `uselibpqcompat=true`, dejará de hacerlo en la versión 9 y escribe un aviso).
 */
function leerDireccion(url: string): pg.ClientConfig {
  const datos = separar(url);
  if (!datos) throw new ErrorBase('La dirección de la base no es válida. Debe ser postgresql://usuario:contraseña@servidor/base, con los símbolos de la contraseña codificados');
  if (/^[^.]*-pooler/i.test(datos.host)) {
    throw new ErrorBase('La dirección de la base es la del agrupador de conexiones. Usa la conexión directa de Neon: en su consola, desactiva «Connection pooling» y copia la dirección, sin «-pooler»');
  }
  return datos;
}

function separar(url: string) {
  try {
    const u = new URL(url);
    const datos = {
      host: u.hostname.replace(/^\[(.+)\]$/, '$1'), port: Number(u.port || 5432),
      user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: decodeURIComponent(u.pathname.slice(1)),
    };
    if (/^postgres(ql)?:$/.test(u.protocol) && datos.host && datos.user && datos.password && datos.database) return datos;
  } catch {
    // El error de `URL` lleva dentro la dirección.
  }
  return null;
}

const LIMITE_CONEXION_MS = 15_000;
const LIMITE_CIERRE_MS = 2_000;
/** Sin él, el sistema espera horas antes de comprobar si una conexión callada sigue viva. */
const COMPROBAR_VIVA_MS = 10_000;

/**
 * Conecta, llama a `hacer` y cierra siempre. Solo reintenta la conexión, porque la base puede estar dormida: nunca `hacer`.
 * Siempre va por TLS y comprueba el certificado. Rechaza el agrupador de Neon (`-pooler`): el motivo está en `aplicarMigraciones`.
 */
export async function conPg<T>(url: string, hacer: (c: Conexion) => Promise<T>, { intentos = 5, esperaMs = 3000 } = {}): Promise<T> {
  const datos = leerDireccion(url);
  for (let intento = 1; ; intento++) {
    const socket = new Socket();
    const cliente = new pg.Client({
      ...datos, ssl: { rejectUnauthorized: true }, stream: () => socket, connectionTimeoutMillis: LIMITE_CONEXION_MS,
      keepAlive: true, keepAliveInitialDelayMillis: COMPROBAR_VIVA_MS,
    });
    // Sin esto, perder la conexión sin una consulta en marcha tira el proceso y escribe el error entero.
    cliente.on('error', () => {});
    const cerrar = async () => {
      // `end` espera a que cierre el otro lado, que puede no contestar.
      const corte = setTimeout(() => socket.destroy(), LIMITE_CIERRE_MS);
      await cliente.end().catch(() => {});
      clearTimeout(corte);
      socket.destroy();
    };
    try {
      await cliente.connect();
    } catch (error) {
      await cerrar();
      const { codigo, motivo, reintentar } = explicarConexion(error);
      if (reintentar && intento < intentos) {
        await esperar(esperaMs);
        continue;
      }
      throw new ErrorBase(`No se ha podido conectar con la base (${motivo})${intento > 1 ? ` tras ${intento} intentos` : ''}`, codigo);
    }
    const consultar = async (sql: string, valores?: unknown[]) => {
      try {
        return (await cliente.query<Record<string, unknown>>(sql, valores)).rows;
      } catch (error) {
        const codigo = codigoDe(error);
        throw new ErrorBase(error instanceof pg.DatabaseError && codigo ? `La base respondió con el error ${codigo}`
          : `Se ha perdido la conexión con la base (${codigo ?? 'sin código'})`, codigo);
      }
    };
    try {
      return await hacer({ consultar, ejecutar: async sql => { await consultar(sql); } });
    } finally {
      await cerrar();
    }
  }
}

const LIMITE_WRANGLER_MS = 2 * 60_000;

/**
 * Ejecuta Wrangler y devuelve su salida. Si falla, solo dice el comando y el código: lo que escribe puede llevar datos de la cuenta.
 * Trabaja en una carpeta temporal, donde no hay un `wrangler.json` ni un `.env` del proyecto, y no recibe la credencial de la base.
 */
export function wrangler(args: string[], configuracion?: object): string {
  const credenciales = requeridas('CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN');
  const programa = join(createRequire(import.meta.url).resolve('wrangler/package.json'), '../bin/wrangler.js');
  const temporal = mkdtempSync(join(tmpdir(), 'wrangler-'));
  try {
    const opciones: string[] = [];
    if (configuracion) {
      const ruta = join(temporal, 'wrangler.json');
      writeFileSync(ruta, JSON.stringify(configuracion));
      opciones.push('--config', ruta);
    }
    const r = spawnSync(process.execPath, [programa, ...args, ...opciones], {
      cwd: temporal, encoding: 'utf8', timeout: LIMITE_WRANGLER_MS, maxBuffer: 64 * 1024 * 1024,
      // `HOME`: allí deja sus registros. `CI`: no pregunta nada.
      env: { PATH: process.env.PATH, HOME: temporal, CI: 'true', WRANGLER_SEND_METRICS: 'false', ...credenciales },
    });
    if (r.status !== 0 || r.error) {
      throw new ErrorDespliegue(`wrangler ${args[0]} ha fallado (${(r.error as NodeJS.ErrnoException | undefined)?.code ?? r.status ?? r.signal})`);
    }
    return r.stdout;
  } finally {
    rmSync(temporal, { recursive: true, force: true });
  }
}

/**
 * Lanza si el artefacto no es una compilación normal. El trabajo que lo sube ejecuta código del proyecto, así que no basta con lo que
 * comprobara él: un enlace simbólico publicaría un archivo de este runner.
 */
export function revisarArtefacto(dir: string): void {
  const revisar = (ruta: string, tipo?: 'archivo' | 'carpeta') => {
    const datos = lstatSync(join(dir, ruta), { throwIfNoEntry: false });
    const es = datos?.isFile() ? 'archivo' : datos?.isDirectory() ? 'carpeta' : null;
    // Entre comillas, un nombre con saltos de línea no puede escribir órdenes para el runner en el registro.
    if (!es || (tipo && es !== tipo)) {
      throw new ErrorDespliegue(`La compilación no vale: ${JSON.stringify(ruta)} ${datos ? `no es ${tipo ? `del tipo ${tipo}` : 'un archivo ni una carpeta'}` : 'no está'}`);
    }
    if (es === 'carpeta') for (const nombre of readdirSync(join(dir, ruta))) revisar(ruta === '.' ? nombre : `${ruta}/${nombre}`);
  };
  revisar('.', 'carpeta');
  revisar('servidor/index.js', 'archivo');
  revisar('interfaz', 'carpeta');
}

/** Lo que contesta `/salud`, o null si falla o tarda demasiado. La base puede estar dormida, y el Worker la espera 5 segundos. */
export async function pedirSalud(url: string, limiteMs = 10_000): Promise<Respuesta | null> {
  try {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(limiteMs) });
    return { estado: r.status, commit: leerCommit(await r.text()) };
  } catch {
    return null;
  }
}

/** El commit de la respuesta. Lo escribe código del proyecto y se enseña en el registro: solo vale un SHA. */
function leerCommit(cuerpo: string): string | null {
  try {
    const { commit } = JSON.parse(cuerpo) as { commit?: unknown };
    return esCommit(commit) ? commit : null;
  } catch {
    return null;
  }
}

/** Los efectos sobre un Worker que comparten desplegar y revertir. */
export function efectosWorker(worker: string, subdominio: string): Pick<EfectosDespliegue, 'versiones' | 'activa' | 'volverA' | 'salud'> {
  return {
    versiones: async () => leerVersiones(wrangler(['versions', 'list', '--name', worker, '--json'])),
    activa: async () => versionActiva(wrangler(['deployments', 'status', '--name', worker, '--json'])),
    volverA: async id => { wrangler(['rollback', id, '--name', worker, '--message', 'Volver a una versión anterior', '--yes']); },
    salud: commit => esperarSalud({
      url: `https://${worker}.${subdominio}.workers.dev/salud`, commit, pedir: pedirSalud, dormir: async ms => { await esperar(ms); }, ahora: Date.now,
    }),
  };
}

/** Lo que se puede publicar de un error. De uno desconocido, solo su código: el mensaje puede llevar datos. */
function mensajePublicable(error: unknown): string {
  if (error instanceof ErrorDespliegue || error instanceof ErrorMigracion || error instanceof ErrorBase) return error.message;
  return `Ha fallado algo inesperado (${codigoDe(error) ?? 'sin código'})`;
}

/**
 * Ejecuta la operación y escribe cómo ha ido, también en el resumen del flujo. Si va mal, el script termina con código 1.
 * `siLanza` se añade si la operación se para antes de cambiar la versión publicada.
 */
export async function ejecutar(operacion: () => Promise<Resultado>, siLanza = ''): Promise<void> {
  let bien = false;
  let texto: string;
  try {
    const r = await operacion();
    bien = r.bien;
    texto = `${r.motivo}.\n\nVersión publicada: ${r.version ? `\`${r.version}\`` : 'no se ha podido saber'}.`;
  } catch (error) {
    texto = `${mensajePublicable(error)}\n\nNo se ha cambiado la versión publicada.${siLanza && ` ${siLanza}`}`;
  }
  console.log(texto);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${bien ? 'Ha ido bien' : 'Ha fallado'}: ${texto}\n`);
  if (!bien) process.exitCode = 1;
}
