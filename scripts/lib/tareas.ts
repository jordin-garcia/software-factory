import { leerEstado, tipoPorEstado } from './estados.js';
import type { Issue } from './github.js';
import { MAX_COMENTARIO, type Plan, type TareaPlan, hacerVisible, posicionUltimoPlan, propiosEnOrden } from './plan.js';
import { recortar, valla } from './publicacion.js';
import type { Comentario } from './tipos.js';

/** Una tarea de una especificación: su issue y su posición, desde 1. */
export interface RefTarea { numero: number; orden: number }

const PENDIENTE = 'factory:pendiente';
const HECHA = 'factory:hecha';
const FUSIONADA = 'factory:fusionada';

/** El máximo de caracteres que admite GitHub en el cuerpo de un issue: el mismo que en un comentario. */
const MAX_CUERPO = MAX_COMENTARIO;

const esNumero = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

// GitHub no procesa nada de lo que hay en un bloque de código, así que `<` y `>` se quedan: el cuerpo es lo que lee el
// implementador. Solo se toca lo que abre un comentario HTML, para que ningún lector de marcadores encuentre uno dentro.
const ABRE = '<!--';
const ABRE_NEUTRO = '‹!--';

/** Bloque de código con un texto del plan. Como en el plan, lo que no se ve sale escrito, salvo el tabulador; las líneas no se parten. */
export function bloqueLiteral(texto: string): string {
  const limpio = texto.split('\t').map(hacerVisible).join('\t').replaceAll(ABRE, ABRE_NEUTRO);
  const v = valla(limpio);
  return `${v}text\n${limpio}\n${v}`;
}

/** Deshace el cambio de bloqueLiteral en los comentarios HTML: el texto vuelve a ser el que se escribió. */
export const restaurarLiteral = (texto: string): string => texto.replaceAll(ABRE_NEUTRO, ABRE);

const lista = (titulo: string, elementos: string[]) =>
  (elementos.length > 0 ? ['', `${titulo}:`, '', bloqueLiteral(elementos.map(x => `- ${x}`).join('\n'))] : []);

/** El cuerpo del issue de una tarea: su parte del plan y, en la última línea, su marcador. */
export function cuerpoTarea(t: TareaPlan, especificacion: number, orden: number, total: number): string {
  if (![especificacion, orden, total].every(esNumero) || orden > total) throw new Error('El número de la tarea no es válido');
  const cuerpo = [
    `Tarea ${orden} de ${total} de la especificación #${especificacion}. La escribió el planificador y la aprobó una persona.`,
    '', bloqueLiteral(t.titulo), '', bloqueLiteral(t.descripcion),
    ...lista('Criterios de aceptación', t.criterios), ...lista('Archivos', t.archivos),
    '', `<!-- factory:tarea especificacion=${especificacion} orden=${orden} -->`,
  ].join('\n');
  if (cuerpo.length > MAX_CUERPO) throw new Error(`La tarea ${orden} no cabe en un issue de GitHub`);
  return cuerpo;
}

const MAX_TITULO = 250;
/** Se ve como el guion normal, pero con él GitHub no reconoce un `GH-1`. */
const GUION = String.fromCodePoint(0x2010);

/**
 * El título del issue. No se puede poner en un bloque de código, y acaba en el título del PR y en el commit de fusión:
 * allí un `Fixes #1` cerraría otro issue, un `@` avisaría a alguien y un `[skip ci]` apagaría el CI de main.
 */
export function tituloTarea(titulo: string): string {
  return recortar(hacerVisible(titulo.replace(/\s+/g, ' ').trim())
    .replaceAll('<', '‹').replaceAll('>', '›').replaceAll('[', '(').replaceAll(']', ')')
    .replaceAll('@', '＠').replaceAll('#', '＃').replaceAll('://', ':／／')
    .replace(/(GH)-(?=\d)/gi, `$1${GUION}`), MAX_TITULO);
}

const normalizar = (cuerpo: string) => cuerpo.replaceAll('\r\n', '\n').trimEnd();

/** El marcador de la última línea, si es el único. No dice quién lo escribió: para eso está leerTarea. */
export function leerMarcadorTarea(cuerpo: string): { especificacion: number; orden: number } | null {
  const limpio = normalizar(cuerpo);
  const m = /(?:^|\n)<!-- factory:tarea especificacion=([1-9]\d*) orden=([1-9]\d*) -->$/.exec(limpio);
  if (!m || limpio.match(/<!--\s*factory:tarea\s/g)?.length !== 1) return null;
  const especificacion = Number(m[1]);
  const orden = Number(m[2]);
  return esNumero(especificacion) && esNumero(orden) ? { especificacion, orden } : null;
}

/** A qué especificación pertenece un issue, o null si no es una tarea. El marcador lo puede copiar cualquiera: solo vale el de la aplicación. */
export function leerTarea(issue: Issue, appLogin: string): { especificacion: number; orden: number } | null {
  if (appLogin === '' || issue.autor !== appLogin || issue.esPr) return null;
  return leerMarcadorTarea(issue.cuerpo);
}

/** El cuerpo de una tarea como lo lee el implementador: sin el marcador y con los comentarios HTML del plan como estaban. */
export function textoTarea(cuerpo: string): string {
  if (!leerMarcadorTarea(cuerpo)) return cuerpo;
  return restaurarLiteral(normalizar(cuerpo).replace(/<!--[^\n]*-->$/, '').trimEnd());
}

function esIndice(v: unknown): v is RefTarea[] {
  return Array.isArray(v) && v.length > 0
    && v.every((t, i) => esNumero(t?.numero) && t.orden === i + 1)
    && new Set(v.map(t => t.numero)).size === v.length;
}

/** El comentario de la especificación con sus tareas. Las órdenes tienen que ser 1, 2, 3… y los números, distintos. */
export function renderizarIndiceTareas(tareas: RefTarea[]): string {
  const indice = tareas.map(({ numero, orden }) => ({ numero, orden })).sort((a, b) => a.orden - b.orden);
  if (!esIndice(indice)) throw new Error('El índice de tareas no es válido');
  return [
    '## Tareas',
    '',
    'En este orden: cada una empieza cuando la anterior está hecha. Si se edita este comentario, la factory deja de liberar tareas.',
    '',
    ...indice.map(t => `${t.orden}. #${t.numero}`),
    '',
    `<!-- factory:tareas ${JSON.stringify(indice)} -->`,
  ].join('\n');
}

const posicionUltimoIndice = (propios: Comentario[]) => propios.findLastIndex(c => /<!--\s*factory:tareas\s/.test(c.cuerpo));

/** El índice de un comentario, o null si el comentario no es exactamente el que publicó la factory. */
function leerMarcadorIndice(cuerpo: string): RefTarea[] | null {
  const limpio = normalizar(cuerpo);
  const m = /<!-- factory:tareas (\[[^\n]*\]) -->$/.exec(limpio);
  if (!m) return null;
  try {
    const indice: unknown = JSON.parse(m[1]);
    return esIndice(indice) && renderizarIndiceTareas(indice) === limpio ? indice : null;
  } catch {
    return null;
  }
}

/** El índice del comentario más reciente de la aplicación que lleve su marcador. Si ese no vale, null: no se vuelve a uno anterior. */
export function leerIndiceTareas(comentarios: Comentario[], appLogin: string): RefTarea[] | null {
  const propios = propiosEnOrden(comentarios, appLogin);
  const ultimo = posicionUltimoIndice(propios);
  return ultimo < 0 ? null : leerMarcadorIndice(propios[ultimo].cuerpo);
}

/** Qué índice tiene el plan actual de una especificación. El de un plan anterior no cuenta. */
export function situacionIndice(comentarios: Comentario[], appLogin: string):
  { tipo: 'ninguno' } | { tipo: 'ilegible' } | { tipo: 'vigente'; indice: RefTarea[] } {
  const propios = propiosEnOrden(comentarios, appLogin);
  const ultimo = posicionUltimoIndice(propios);
  if (ultimo < 0 || ultimo < posicionUltimoPlan(propios)) return { tipo: 'ninguno' };
  const indice = leerMarcadorIndice(propios[ultimo].cuerpo);
  return indice ? { tipo: 'vigente', indice } : { tipo: 'ilegible' };
}

/**
 * La primera que no está hecha, si está pendiente y las demás están hechas o pendientes. Con cualquier otra cosa, ninguna: también si
 * falta un estado, o si una persona adelantó una posterior. Van de una en una.
 */
export function siguienteTarea(indice: RefTarea[], estados: Record<number, string>): number | null {
  const primera = primeraSinHacer(indice, estados);
  return primera !== null && estados[primera] === PENDIENTE && fueraDeTurno(indice, estados).length === 0 ? primera : null;
}

/** Las tareas que no están hechas ni pendientes, sin contar la que marca el paso. */
export function fueraDeTurno(indice: RefTarea[], estados: Record<number, string>): number[] {
  const primera = primeraSinHacer(indice, estados);
  return indice.map(t => t.numero).filter(n => n !== primera && estados[n] !== HECHA && estados[n] !== PENDIENTE);
}

/** La tarea que marca el paso de la especificación, o null si están todas hechas. */
export function primeraSinHacer(indice: RefTarea[], estados: Record<number, string>): number | null {
  return indice.toSorted((a, b) => a.orden - b.orden).find(t => estados[t.numero] !== HECHA)?.numero ?? null;
}

export function especificacionCompleta(indice: RefTarea[], estados: Record<number, string>): boolean {
  return indice.length > 0 && primeraSinHacer(indice, estados) === null;
}

/** El estado de una tarea que sigue viva o se hizo. Null si se cerró sin hacerse o no tiene un único estado, y de tarea. */
function estadoUtil(issue: Issue): string | null {
  const { estado } = leerEstado(issue.etiquetas);
  if (estado === null || tipoPorEstado(estado) === 'especificacion') return null;
  return issue.abierto || estado === HECHA ? estado : null;
}

/** El estado de una tarea del índice, o null si su issue no es esa tarea o no tiene un estado útil. */
export function estadoDeTarea(issue: Issue, ref: RefTarea, especificacion: number, appLogin: string): string | null {
  const tarea = leerTarea(issue, appLogin);
  if (issue.numero !== ref.numero || tarea?.especificacion !== especificacion || tarea.orden !== ref.orden) return null;
  return estadoUtil(issue);
}

/** Una tarea por crear o, si ya tiene número, creada por un intento anterior. */
export interface TareaPrevista { orden: number; numero: number | null; titulo: string; cuerpo: string }

const nombrar = (issues: Issue[]) => issues.map(i => i.numero).toSorted((a, b) => a - b).map(n => `#${n}`).join(', ');

/**
 * Qué tareas hay que crear. Las que ya existen se aprovechan si son las de este plan, estén en el estado que estén: crear otra vez
 * una empezada o hecha repetiría su trabajo. Con cualquier otra tarea abierta de la especificación, bloquea.
 * Las cerradas sin hacer no cuentan: si siguen en el plan, se crean de nuevo.
 */
export function planificarTareas(plan: Plan, especificacion: number, issues: Issue[], appLogin: string):
  { accion: 'crear'; tareas: TareaPrevista[] } | { accion: 'bloquear'; motivo: string } {
  const total = plan.tareas.length;
  const suyas = issues.filter(i => leerTarea(i, appLogin)?.especificacion === especificacion).sort((a, b) => a.numero - b.numero);
  const previstas = plan.tareas.map((t, i) => {
    const cuerpo = cuerpoTarea(t, especificacion, i + 1, total);
    const iguales = suyas.filter(s => normalizar(s.cuerpo) === cuerpo && estadoUtil(s) !== null);
    const hechas = iguales.filter(s => estadoUtil(s) === HECHA);
    // De varias hechas basta una. Con una abierta además, no se sabe cuál vale.
    const candidatas = [...hechas.slice(0, 1), ...iguales.filter(s => !hechas.includes(s))];
    const sinVerificar = suyas.filter(s => !s.abierto && leerEstado(s.etiquetas).estado === FUSIONADA && normalizar(s.cuerpo) === cuerpo);
    return { orden: i + 1, titulo: tituloTarea(t.titulo), cuerpo, iguales, candidatas, sinVerificar };
  });

  const sinVerificar = previstas.flatMap(t => t.sinVerificar);
  if (sinVerificar.length > 0) {
    const motivo = `hay tareas fusionadas que se cerraron sin verificar: ${nombrar(sinVerificar)}. `
      + 'Si están bien, deja `factory:hecha` como su única etiqueta de estado. Después, deja `factory:plan-aprobado` como su única etiqueta de estado';
    return { accion: 'bloquear', motivo };
  }

  const ajenas = suyas.filter(i => i.abierto && !previstas.some(t => t.iguales.includes(i)));
  if (ajenas.length > 0) {
    const motivo = `ya hay tareas abiertas de esta especificación que no son las de este plan o no tienen un único estado: ${nombrar(ajenas)}. `
      + 'Ciérralas si no hacen falta, con su PR si lo tienen, y deja `factory:plan-aprobado` como su única etiqueta de estado';
    return { accion: 'bloquear', motivo };
  }
  const repetidas = previstas.find(t => t.candidatas.length > 1);
  if (repetidas) {
    const motivo = `hay más de una tarea para lo mismo: ${nombrar(repetidas.candidatas)}. `
      + 'Cierra la que sobre, con su PR si lo tiene (si es una hecha, quítale además `factory:hecha`), y deja `factory:plan-aprobado` como su única etiqueta de estado';
    return { accion: 'bloquear', motivo };
  }
  return {
    accion: 'crear',
    tareas: previstas.map(({ orden, titulo, cuerpo, candidatas }) => ({ orden, numero: candidatas[0]?.numero ?? null, titulo, cuerpo })),
  };
}
