// Las reglas de las migraciones. Lo que llega del PR se trata como hostil.
// Lo ejecuta `node` sin compilar: solo sintaxis de tipos que se pueda borrar.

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

/** Reglas sin excepción posible: con ellas no se sabe qué hace el resto del archivo, o se sale de la transacción de la migración. */
const SIN_EXCEPCION = ['syntax-error', 'transaction-nesting', 'sql-sin-cerrar'];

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
const EXPLICACIONES: Record<string, string> = {
  'bloque-opaco': `aquí no se puede comprobar qué cambia (do, call, set, reset, drop owned, o crear una función, un procedimiento o una regla). Escribe los cambios como sentencias SQL normales. ${PEDIR_EXCEPCION}`,
  'borra-datos': `borra datos, y eso no se puede revertir. Quita el truncate o el delete. ${PEDIR_EXCEPCION}`,
  'sql-sin-cerrar': 'hay una comilla, un $$ o un comentario que no se cierra. Ciérralo.',
  'syntax-error': 'Squawk no entiende el SQL. Corrige la sintaxis.',
  'transaction-nesting': 'cada migración ya va en su propia transacción. Quita begin, commit y rollback.',
};

/** Qué pasa y qué hacer, para quien lo lea en el registro. */
export function explicar({ archivo, regla, linea }: Hallazgo): string {
  const texto = Object.hasOwn(EXPLICACIONES, regla) ? EXPLICACIONES[regla]
    : `Squawk no lo admite. Qué es y cómo evitarlo: https://squawkhq.com/docs/${regla}`;
  return `${archivo}, línea ${linea ?? '?'}: (regla ${regla}) ${texto}`;
}
