// Las reglas de las migraciones y cómo se aplican. Lo que llega del PR se trata como hostil.
// Lo ejecuta `node` sin compilar: solo sintaxis de tipos que se pueda borrar.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, type Stats } from 'node:fs';
import { join } from 'node:path';

/** Una entrada de `git ls-tree -r`. */
export interface EntradaGit { ruta: string; modo: string; blob: string }
/** Una regla que no se cumple: de Squawk o de `sql.ts`. */
export interface Hallazgo { archivo: string; regla: string; linea?: number }
/** Un permiso escrito por una persona para que una migración se salte una regla. */
export interface Excepcion { migracion: string; regla: string; motivo: string }

const CARPETA = 'migraciones/';
const NOMBRE = /^(\d{4})_[a-z0-9_]+\.sql$/;
const ARCHIVO_NORMAL = '100644';

const nombreDe = (ruta: string) => (ruta.startsWith(CARPETA) ? ruta.slice(CARPETA.length) : ruta);
/** Un nombre del PR, sin nada con lo que escribir órdenes de GitHub Actions (`::error::`, `##[debug]`) en el registro. */
const mostrar = (nombre: string) => nombre.replace(/[^A-Za-z0-9._/-]/g, '?').slice(0, 100);

/** Lee la salida de `git ls-tree -r -z`. Con `-z`, git no entrecomilla las rutas raras. */
export function leerArbol(salida: string): EntradaGit[] {
  const entradas = salida.split('\0');
  if (entradas.pop() !== '') throw new Error('La salida de git ls-tree está cortada');
  return entradas.map(entrada => {
    const partes = /^(\d{6}) [a-z]+ ([0-9a-f]+)\t([^]+)$/.exec(entrada);
    if (!partes) throw new Error('No se entiende la salida de git ls-tree');
    return { modo: partes[1], blob: partes[2], ruta: partes[3] };
  });
}

/** Los problemas de `migraciones/` en el PR, comparada con la de `main`. Vacío si está bien. */
export function revisarArbol(main: EntradaGit[], pr: EntradaGit[]): string[] {
  const problemas: string[] = [];
  const publicadas = new Set(main.map(e => e.ruta));

  for (const publicada of main) {
    const nombre = mostrar(nombreDe(publicada.ruta));
    const actual = pr.find(e => e.ruta === publicada.ruta);
    if (!actual) {
      problemas.push(`${nombre}: está en main y aquí falta. Una migración publicada no se borra ni se renombra: devuélvela a su sitio o actualiza la rama con main.`);
    } else if (actual.blob !== publicada.blob || actual.modo !== publicada.modo) {
      problemas.push(`${nombre}: está en main y aquí ha cambiado. Una migración publicada no se edita: déjala como en main y añade otra.`);
    }
  }

  const numeradas: { ruta: string; nombre: string; numero: number }[] = [];
  for (const { ruta, modo } of pr) {
    const nombre = nombreDe(ruta);
    const partes = NOMBRE.exec(nombre);
    if (!ruta.startsWith(CARPETA) || !partes) {
      problemas.push(`${mostrar(nombre)}: en migraciones/ solo puede haber archivos NNNN_nombre.sql, con minúsculas, números y guiones bajos.`);
      continue;
    }
    if (modo !== ARCHIVO_NORMAL) {
      problemas.push(`${nombre}: no es un archivo normal (modo ${modo}). No valen enlaces, submódulos ni archivos ejecutables.`);
    }
    numeradas.push({ ruta, nombre, numero: Number(partes[1]) });
  }

  // Con el mismo número, la publicada va primero: la que hay que cambiar es la nueva.
  numeradas.sort((a, b) => a.numero - b.numero || Number(publicadas.has(b.ruta)) - Number(publicadas.has(a.ruta)));
  const mal = numeradas.findIndex((m, i) => m.numero !== i + 1);
  if (mal !== -1) {
    problemas.push(`${numeradas[mal].nombre}: le toca el número ${String(mal + 1).padStart(4, '0')}. La numeración empieza en 0001 y no se repite ni deja huecos.`);
  }
  return problemas;
}

/** Las migraciones del PR que no están en `main` y se pueden leer. El resto de lo nuevo ya es un problema de `revisarArbol`. */
export function migracionesNuevas(main: EntradaGit[], pr: EntradaGit[]): { nombre: string; blob: string }[] {
  const publicadas = new Set(main.map(e => e.ruta));
  return pr.filter(e => e.ruta.startsWith(CARPETA) && e.modo === ARCHIVO_NORMAL && !publicadas.has(e.ruta))
    .map(e => ({ nombre: nombreDe(e.ruta), blob: e.blob })).filter(m => NOMBRE.test(m.nombre));
}

/** Los problemas del texto de una migración que Squawk no puede ver, porque lo apagan. */
export function revisarContenido(nombre: string, sql: string): string[] {
  return /squawk-/i.test(sql)
    ? [`${mostrar(nombre)}: contiene «squawk-». No se puede silenciar Squawk desde una migración: quita ese comentario. Si una regla estorba, dilo en el resumen.`]
    : [];
}

/**
 * Los hallazgos de Squawk a partir de su JSON y de cómo terminó: su código de salida, la señal que lo mató o el error al arrancar.
 * Lanza si no se puede confiar en ellos.
 */
export function leerSquawk(codigo: number | string | null, salida: string, nombres: string[]): Hallazgo[] {
  let lista: unknown;
  try {
    lista = JSON.parse(salida);
  } catch {
    // El error de JSON.parse incluye parte del texto.
    throw new Error(`Squawk no ha devuelto JSON (terminó con ${codigo})`);
  }
  // Acaba con 0 si no encuentra nada y con 1 si encuentra algo.
  if (!Array.isArray(lista) || codigo !== (lista.length > 0 ? 1 : 0)) throw new Error(`El resultado de Squawk no cuadra con cómo terminó (${codigo})`);
  return lista.map((h: { file?: unknown; line?: unknown; rule_name?: unknown } | null) => {
    if (typeof h?.file !== 'string' || !nombres.includes(h.file) || typeof h.rule_name !== 'string' || typeof h.line !== 'number') {
      throw new Error('No se entiende un hallazgo de Squawk');
    }
    return { archivo: h.file, regla: h.rule_name, linea: h.line + 1 };
  });
}

/** Reglas sin excepción posible: no se sabe qué hace el resto del archivo, no cabe en la transacción de la migración o toca el registro. */
const SIN_EXCEPCION = ['syntax-error', 'sql-sin-cerrar', 'transaction-nesting', 'fuera-de-transaccion', 'ban-concurrent-index-creation-in-transaction', 'toca-registro'];

/** Lee `excepciones.json`. Lanza si algo no se entiende: una excepción mal escrita no puede pasar por buena. */
export function leerExcepciones(texto: string): Excepcion[] {
  let lista: unknown;
  try {
    lista = JSON.parse(texto);
  } catch {
    throw new Error('excepciones.json no es JSON');
  }
  if (!Array.isArray(lista)) throw new Error('excepciones.json debe ser una lista');
  return lista.map((x: unknown, i) => {
    const { migracion, regla, motivo, ...resto } = (x ?? {}) as Record<string, unknown>;
    if (typeof migracion !== 'string' || !NOMBRE.test(migracion) || typeof regla !== 'string' || !/^[a-z-]+$/.test(regla)
      || typeof motivo !== 'string' || motivo.trim() === '' || Object.keys(resto).length > 0) {
      throw new Error(`excepciones.json: el elemento ${i + 1} debe tener solo migracion (NNNN_nombre.sql), regla y motivo, y ninguno vacío`);
    }
    if (SIN_EXCEPCION.includes(regla)) throw new Error(`excepciones.json: la regla ${regla} no admite excepción`);
    return { migracion, regla, motivo };
  });
}

/** Los hallazgos que no cubre ninguna excepción. */
export function sinExcepciones(hallazgos: Hallazgo[], excepciones: Excepcion[]): Hallazgo[] {
  return hallazgos.filter(h => !excepciones.some(x => x.migracion === h.archivo && x.regla === h.regla && x.motivo.trim() !== ''));
}

const PEDIR_EXCEPCION = 'Si la tarea lo necesita, dilo en el resumen: la excepción la escribe una persona.';
const SIN_CONCURRENTLY = 'no puede ir dentro de una transacción, y cada migración va en la suya. Quita concurrently: usa create index y drop index a secas.';
const EXPLICACIONES: Record<string, string> = {
  'ban-concurrent-index-creation-in-transaction': SIN_CONCURRENTLY,
  'bloque-opaco': `aquí no se puede comprobar qué cambia (do, call, set, reset, drop owned, o crear una función, un procedimiento o una regla). Escribe los cambios como sentencias SQL normales. ${PEDIR_EXCEPCION}`,
  'borra-datos': `borra datos, y eso no se puede revertir. Quita el truncate o el delete. ${PEDIR_EXCEPCION}`,
  'cambia-permisos': `cambia permisos, dueños o usuarios (grant, revoke, owner to, create role…). Quítalo: aplicacion ya puede leer y escribir en cada tabla nueva de public. ${PEDIR_EXCEPCION}`,
  'fuera-de-transaccion': `${SIN_CONCURRENTLY} Quita también vacuum, create database, alter system y el reindex de una base o un esquema.`,
  'sql-sin-cerrar': 'hay una comilla, un $$ o un comentario que no se cierra. Ciérralo.',
  'syntax-error': 'Squawk no entiende el SQL. Corrige la sintaxis.',
  'toca-registro': 'nombra el esquema factory, que es del despliegue, o lleva un identificador U&"…", que puede esconderlo. Quítalo. Si factory es un alias o una tabla tuya, llámala de otra forma.',
  'transaction-nesting': 'cada migración ya va en su propia transacción. Quita begin, commit y rollback.',
};

/** Qué pasa y qué hacer, para quien lo lea en el registro. */
export function explicar({ archivo, regla, linea }: Hallazgo): string {
  const texto = Object.hasOwn(EXPLICACIONES, regla) ? EXPLICACIONES[regla]
    : `Squawk no lo admite. Qué es y cómo evitarlo: https://squawkhq.com/docs/${regla}`;
  return `${archivo}, línea ${linea ?? '?'}: (regla ${regla}) ${texto}`;
}

/** Lo mínimo que hace falta de una base. `ejecutar` admite varias sentencias en un envío; `consultar`, solo una. */
export interface Conexion { ejecutar(sql: string): Promise<void>; consultar(sql: string, valores?: unknown[]): Promise<Record<string, unknown>[]> }
export interface Migracion { nombre: string; sql: string }

/** Un fallo al migrar. Su mensaje se puede publicar: nunca lleva nada de lo que dijo Postgres, salvo el código. */
export class ErrorMigracion extends Error { override name = 'ErrorMigracion'; }

/** El código de un error de Postgres (SQLSTATE) o de Node (`ECONNRESET`). Es lo único de un error de la base que se puede enseñar. */
export function codigoDe(error: unknown): string | null {
  const codigo = (error as { code?: unknown } | null | undefined)?.code;
  return typeof codigo === 'string' && /^[A-Z0-9_]{1,60}$/.test(codigo) ? codigo : null;
}

/** Si contestó Postgres. `EPIPE` y otros errores de Node también tienen cinco letras. */
const esSqlstate = (codigo: string | null): codigo is string => codigo !== null && /^(?!E[A-Z]{4}$)[A-Z0-9]{5}$/.test(codigo);

function modoDe(datos: Stats): string {
  if (datos.isSymbolicLink()) return '120000';
  if (!datos.isFile()) return '040000';
  // Windows no tiene permiso de ejecución y nunca da 100755.
  return datos.mode & 0o111 ? '100755' : ARCHIVO_NORMAL;
}

/** Las migraciones de una carpeta, en orden. Lanza si algo no cumple las reglas del check. Sin carpeta no hay ninguna: no existe hasta la primera. */
export function leerMigraciones(dir: string): Migracion[] {
  const carpeta = lstatSync(dir, { throwIfNoEntry: false });
  if (!carpeta) return [];
  if (!carpeta.isDirectory()) throw new ErrorMigracion('migraciones no es una carpeta normal');
  const nombres = readdirSync(dir).sort();
  const problemas = revisarArbol([], nombres.map(n => ({ ruta: CARPETA + n, modo: modoDe(lstatSync(join(dir, n))), blob: '' })));
  if (problemas.length > 0) throw new ErrorMigracion(problemas.join('\n'));
  return nombres.map(nombre => {
    try {
      return { nombre, sql: new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(join(dir, nombre))) };
    } catch {
      throw new ErrorMigracion(`${nombre}: no es texto UTF-8 o no se puede leer`);
    }
  });
}

/** Con autocrlf, git cambia los saltos de línea en Windows: no cuentan. */
const huellaDe = (sql: string) => createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');

/** Una fila del registro: su huella y la fila entera, para saber si ha cambiado algo. */
interface Anotada { huella: string; fila: string }
type Registro = Map<string, Anotada>;

/** Las que faltan por aplicar. Lanza si lo aplicado no es justo el principio de la lista. */
function pendientes(registro: Registro | null, migraciones: Migracion[]): Migracion[] {
  const aplicadas = registro ?? new Map<string, Anotada>();
  const sobra = [...aplicadas.keys()].find(nombre => !migraciones.some(m => m.nombre === nombre));
  if (sobra !== undefined) {
    throw new ErrorMigracion(`${mostrar(sobra)}: está aplicada en la base y no está en la carpeta. No se despliega un código más antiguo que la base: para volver a una versión anterior está el flujo revertir, que no toca la base.`);
  }
  const cambiada = migraciones.find(m => aplicadas.has(m.nombre) && aplicadas.get(m.nombre)?.huella !== huellaDe(m.sql));
  if (cambiada) throw new ErrorMigracion(`${cambiada.nombre}: cambió después de aplicarse. Déjala como estaba y añade otra.`);
  const resto = migraciones.slice(aplicadas.size);
  const saltada = resto.find(m => aplicadas.has(m.nombre));
  if (saltada) {
    const falta = migraciones.find(m => !aplicadas.has(m.nombre));
    throw new ErrorMigracion(`${falta?.nombre}: está sin aplicar y es anterior a ${saltada.nombre}, que ya lo está. Una persona debe revisar la base.`);
  }
  return resto;
}

/** Devuelve la sesión a sus valores iniciales y suelta lo que dejara la migración anterior. No cabe en una transacción ni con otras sentencias. */
const LIMPIAR = 'discard all';
/**
 * Los valores iniciales tampoco son de fiar: una migración puede cambiarlos con `alter role … set`. Aquí se fija lo que decide cómo lee
 * Postgres el SQL (las barras y la codificación), dónde crea las cosas, con qué usuario y qué datos da: '01/02/2026' es otro día con DMY.
 * Son los que puede cambiar un usuario normal y cambian el resultado. Los que solo hacen fallar la migración no están.
 * Tiene que ir en un envío anterior al de la migración: Postgres separa en palabras cada envío entero antes de ejecutar nada de él.
 */
const AJUSTES = `set local role none;
set local standard_conforming_strings = on;
set local client_encoding = 'UTF8';
set local search_path = public;
set local datestyle = 'ISO, MDY';
set local timezone = 'UTC';
set local timezone_abbreviations = 'Default';
set local intervalstyle = 'postgres';
set local array_nulls = on;
set local transform_null_equals = off;
set local extra_float_digits = 1;
set local bytea_output = 'hex';
set local xmlbinary = 'base64';
set local quote_all_identifiers = off;
set local default_text_search_config = 'pg_catalog.english';
set local gin_fuzzy_search_limit = 0;
set local lc_monetary = 'C';
set local lc_numeric = 'C';
set local lc_time = 'C';
set local lock_timeout = '5s';
set local statement_timeout = '60s'`;
/** Un número cualquiera, siempre el mismo: identifica el bloqueo de las migraciones. */
const BLOQUEO = 20261225;

async function abrir(c: Conexion): Promise<void> {
  await c.ejecutar(LIMPIAR);
  await c.ejecutar('begin isolation level read committed read write');
  await c.ejecutar(AJUSTES);
}

// En las consultas que siguen al SQL de una migración, las tablas y los tipos llevan su esquema: sin él, Postgres mira antes las temporales.

/** Lo anotado, por nombre, o `null` si no hay registro. */
async function leerRegistro(c: Conexion): Promise<Registro | null> {
  const [{ hay }] = await c.consultar("select to_regclass('factory.migraciones') is not null as hay");
  if (!hay) return null;
  // `only`: las filas de una tabla hija también saldrían.
  const filas = await c.consultar('select nombre, huella, to_jsonb(m)::pg_catalog.text as fila from only factory.migraciones m order by nombre');
  return new Map(filas.map(f => [String(f.nombre), { huella: String(f.huella), fila: String(f.fila) }]));
}

/** El registro va en su esquema, y no en `public`, donde `aplicacion` recibe permiso sobre todo lo que se crea. */
const CREAR_REGISTRO = `create schema if not exists factory;
create table factory.migraciones (nombre text primary key, huella text not null, aplicada timestamptz not null default now())`;

/**
 * Si `aplicacion` puede hacer algo con el registro: por sí mismo, por `public` o por un rol al que pertenece, aunque no lo herede.
 * Un superusuario pertenece a todos. Con el registro a su alcance, la aplicación podría dar por aplicada una migración.
 * También cuenta lo que otro objeto haga con él: una vista o una tabla hija en `public` recibe los permisos por defecto, y una vista lee y
 * escribe con los de su dueño. Lo propio del registro (su clave, su tipo) no depende de él con el tipo `n`.
 */
async function aplicacionLlegaAlRegistro(c: Conexion): Promise<boolean> {
  const [{ llega }] = await c.consultar(`select exists (select from pg_catalog.pg_roles r where pg_has_role('aplicacion', r.oid, 'member')
    and (has_schema_privilege(r.oid, 'factory', 'usage, create')
      or has_table_privilege(r.oid, 'factory.migraciones', 'select, insert, update, delete, truncate, references, trigger')
      or has_any_column_privilege(r.oid, 'factory.migraciones', 'select, insert, update, references')))
    or exists (select from pg_catalog.pg_depend where refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
      and refobjid = 'factory.migraciones'::pg_catalog.regclass and deptype = 'n') as llega`);
  return llega !== false;
}
const CON_PERMISO = 'usuario aplicacion tiene permiso sobre el registro de migraciones (esquema factory), o hay una vista u otro objeto que lo usa';

/** Los permisos que le faltan a `aplicacion` sobre lo que crea quien migra. Deja una tabla: solo vale en una transacción que se deshaga. */
async function permisosQueFaltan(c: Conexion): Promise<string[]> {
  await c.ejecutar('create table public.factory_prueba_de_permisos (id bigint generated always as identity)');
  // Uno a uno: en una lista con comas basta con tener alguno.
  const filas = await c.consultar(`select permiso from (values
    (1, 'usage en el esquema', has_schema_privilege('aplicacion', 'public', 'usage')),
    (2, 'select', has_table_privilege('aplicacion', 'public.factory_prueba_de_permisos', 'select')),
    (3, 'insert', has_table_privilege('aplicacion', 'public.factory_prueba_de_permisos', 'insert')),
    (4, 'update', has_table_privilege('aplicacion', 'public.factory_prueba_de_permisos', 'update')),
    (5, 'delete', has_table_privilege('aplicacion', 'public.factory_prueba_de_permisos', 'delete')),
    (6, 'usage en las secuencias', has_sequence_privilege('aplicacion', pg_get_serial_sequence('public.factory_prueba_de_permisos', 'id'), 'usage'))
  ) p (orden, permiso, tiene) where tiene is not true order by orden`);
  return filas.map(f => String(f.permiso));
}

/** Lanza si el registro no es `antes` más, si se da, la fila `propia`. */
async function comprobarRegistro(c: Conexion, nombre: string, antes: Registro, propia?: string): Promise<void> {
  const ahora = await leerRegistro(c);
  const bienAnotada = propia === undefined || ahora?.get(nombre)?.huella === propia;
  if (propia !== undefined) ahora?.delete(nombre);
  if (!ahora || !bienAnotada || JSON.stringify([...ahora]) !== JSON.stringify([...antes])) {
    throw new ErrorMigracion(`${nombre}: ha cambiado el registro de migraciones (factory.migraciones), que solo escribe el despliegue. No se ha aplicado: quita esa parte.`);
  }
}

/** Si la conexión sigue en la transacción `id`. */
async function enLaTransaccion(c: Conexion, id: unknown): Promise<boolean> {
  const [{ actual }] = await c.consultar('select pg_current_xact_id_if_assigned()::pg_catalog.text as actual');
  return actual === id;
}

/** Los códigos que da volver al punto si la transacción ya no es la misma: no hay ninguna, o no tiene ese punto. */
const OTRA_TRANSACCION = ['25P01', '3B001'];

/** Tras un error de la migración, si ella había cerrado la transacción `id`. Un corte o un límite de tiempo no lo demuestran. */
async function laCerro(c: Conexion, id: unknown): Promise<boolean> {
  try {
    // Tras un error, la transacción no admite consultas hasta volver al punto.
    await c.ejecutar('rollback to savepoint factory_antes');
    return !await enLaTransaccion(c, id);
  } catch (error) {
    return OTRA_TRANSACCION.includes(codigoDe(error) ?? '');
  }
}

/** Aplica una en su transacción y la anota en ella. Devuelve si la ha aplicado: otro despliegue puede haberlo hecho antes. */
async function aplicarUna(c: Conexion, migraciones: Migracion[], { nombre, sql }: Migracion): Promise<boolean> {
  let id: unknown = null;
  let fase: 'preparar' | 'migrar' | 'anotar' | 'confirmar' = 'preparar';
  try {
    await abrir(c);
    // Dura lo que la transacción, y así no lo suelta `discard all`.
    const [{ libre }] = await c.consultar(`select pg_try_advisory_xact_lock(${BLOQUEO}) as libre`);
    if (!libre) throw new ErrorMigracion(`${nombre}: hay otro despliegue aplicando migraciones. Vuelve a ejecutar este cuando termine.`);
    const registro = await leerRegistro(c);
    if (!pendientes(registro, migraciones).some(m => m.nombre === nombre)) {
      await c.ejecutar('rollback');
      return false;
    }
    if (!registro) await c.ejecutar(CREAR_REGISTRO);
    [{ id }] = await c.consultar('select pg_current_xact_id()::text as id');
    await c.ejecutar('savepoint factory_antes');

    fase = 'migrar';
    await c.ejecutar(sql);
    if (!await enLaTransaccion(c, id)) throw cerrada(nombre);

    fase = 'anotar';
    // Otra vez: la migración puede haber cambiado de usuario.
    await c.ejecutar(AJUSTES);
    const antes: Registro = registro ?? new Map();
    await comprobarRegistro(c, nombre, antes);
    const huella = huellaDe(sql);
    await c.consultar('insert into factory.migraciones (nombre, huella) values ($1, $2)', [nombre, huella]);
    // Un disparador o una política que dejara la migración puede cambiar lo que se acaba de escribir, o esconderlo.
    await comprobarRegistro(c, nombre, antes, huella);
    if (await aplicacionLlegaAlRegistro(c)) throw new ErrorMigracion(`${nombre}: el ${CON_PERMISO}. No se ha aplicado: quita esa parte.`);

    fase = 'confirmar';
    await c.ejecutar('commit');
    return true;
  } catch (error) {
    const seCerro = fase === 'migrar' && !(error instanceof ErrorMigracion) && await laCerro(c, id);
    // Si no contesta, Postgres la deshace al perder la conexión.
    await c.ejecutar('rollback').catch(() => {});
    if (error instanceof ErrorMigracion) throw error;
    if (seCerro) throw cerrada(nombre);
    const codigo = codigoDe(error);
    if (esSqlstate(codigo)) throw new ErrorMigracion(`${nombre}: falló con el código ${codigo}`);
    if (fase === 'confirmar') {
      throw new ErrorMigracion(`${nombre}: se cortó la conexión al confirmarla y no se sabe si se aplicó. Vuelve a ejecutar el despliegue: si se aplicó, está anotada y no se repite.`);
    }
    throw new ErrorMigracion(`${nombre}: falló ${codigo ? `con el error ${codigo}, sin un código de Postgres` : 'sin un código de Postgres, quizá por perder la conexión'}. Vuelve a ejecutar el despliegue.`);
  }
}

/** El límite: lo que la migración confirmó por su cuenta ya no se puede deshacer. Solo se puede avisar. */
const cerrada = (nombre: string) => new ErrorMigracion(`${nombre}: cerró la transacción por su cuenta, con un commit o un rollback. No está anotada, y la base puede haber quedado a medias: una persona debe revisarla antes de volver a desplegar.`);

/**
 * Aplica las pendientes, cada una en su transacción, y devuelve sus nombres. Se para en la primera que falla y conserva las anteriores.
 *
 * Necesita la conexión directa de Neon, no la del agrupador (la que lleva `-pooler`, que `conPg` rechaza): el agrupador reparte las transacciones entre varias
 * sesiones, y `discard all` limpiaría una distinta de la que ensució la migración. El bloqueo sí funciona con las dos.
 */
export async function aplicarMigraciones(c: Conexion, migraciones: Migracion[]): Promise<string[]> {
  let porAplicar: Migracion[];
  try {
    await abrir(c);
    const rol = await c.consultar("select 1 from pg_catalog.pg_roles where rolname = 'aplicacion'");
    if (rol.length === 0) throw new ErrorMigracion('Falta el usuario aplicacion en la base. Créalo antes de migrar: sin él, la aplicación no tendría permiso sobre las tablas nuevas.');
    const registro = await leerRegistro(c);
    // Todo esto se deshace. Sin crear el registro aquí, un usuario mal creado parecería culpa de la primera migración.
    if (!registro) await c.ejecutar(CREAR_REGISTRO);
    if (await aplicacionLlegaAlRegistro(c)) {
      throw new ErrorMigracion(`El ${CON_PERMISO}. Una persona debe quitarlo antes de migrar. Si el usuario se creó en la consola de Neon, hay que borrarlo allí y crearlo con el SQL de sentenciasRol (lib/rol.ts).`);
    }
    const faltan = await permisosQueFaltan(c);
    if (faltan.length > 0) {
      throw new ErrorMigracion(`Al usuario aplicacion le faltan permisos sobre lo que se crea en public (${faltan.join(', ')}). Ejecuta el SQL de sentenciasRol (lib/rol.ts) con el mismo usuario que migra: los permisos por defecto solo valen para lo que crea quien los da.`);
    }
    porAplicar = pendientes(registro, migraciones);
    await c.ejecutar('rollback');
  } catch (error) {
    await c.ejecutar('rollback').catch(() => {});
    if (error instanceof ErrorMigracion) throw error;
    throw new ErrorMigracion(`No se han podido comprobar los permisos y el registro de migraciones (${codigoDe(error) ?? 'sin código'}). No se ha aplicado ninguna.`);
  }
  const aplicadas: string[] = [];
  for (const migracion of porAplicar) if (await aplicarUna(c, migraciones, migracion)) aplicadas.push(migracion.nombre);
  return aplicadas;
}
