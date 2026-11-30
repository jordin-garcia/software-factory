import { Ajv } from 'ajv';
import esquema from '../../esquemas/plan.schema.json' with { type: 'json' };
import { leerUltimaTransicion } from './estados.js';
import { bloque } from './publicacion.js';
import type { Comentario, Resultado } from './tipos.js';

export interface TareaPlan { titulo: string; descripcion: string; criterios: string[]; archivos: string[] }
/** Salida estructurada del planificador (esquemas/plan.schema.json). */
export interface Plan { tareas: TareaPlan[]; notas: string }

/** El máximo de caracteres que admite GitHub en un comentario. */
export const MAX_COMENTARIO = 65_536;

const ajv = new Ajv();
const cumpleEsquema = ajv.compile<Plan>(esquema);

/** Lanza si no cumple el esquema. El mensaje da rutas y reglas, nunca los valores: los escribió un agente. */
export function validarPlan(x: unknown): Plan {
  if (!cumpleEsquema(x)) {
    const { instancePath, keyword } = cumpleEsquema.errors![0];
    throw new Error(`El plan no cumple el esquema: \`${instancePath || '/'}\` incumple la regla \`${keyword}\``);
  }
  return x;
}

// Lo que no se ve o deja un hueco, salvo el espacio, el salto de línea y el selector que acompaña a un emoji.
const INVISIBLES = new RegExp([
  '[^\\n\\P{C}]', '[\\p{Zl}\\p{Zp}\\u2800\\uFFFC\\u{1D159}]', '(?! )\\p{Zs}',
  '(?<!\\p{Extended_Pictographic})\\uFE0F', '(?!\\uFE0F)\\p{Default_Ignorable_Code_Point}',
].join('|'), 'gu');

/** Escribe el código de los caracteres que no se ven: quien aprueba tiene que ver lo mismo que se va a construir. */
export function hacerVisible(texto: string): string {
  return texto.replaceAll('\r\n', '\n').replace(INVISIBLES, c =>
    `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`);
}

const ANCHO = 100;

const anchoDe = (texto: string) => [...texto].reduce((n, c) => n + (c.codePointAt(0)! < 0x1100 ? 1 : 2), 0);

/** Parte las líneas largas, que en un bloque de código quedarían fuera de la vista. Lo que sigue lleva la sangría. */
function plegar(texto: string, sangria = ''): string {
  return texto.split('\n').flatMap(linea => {
    const partes: string[] = [];
    let actual = '';
    let ancho = 0;
    for (const c of linea) {
      if (ancho + anchoDe(c) > ANCHO) {
        const espacio = actual.lastIndexOf(' ');
        const corte = espacio > sangria.length ? espacio : actual.length;
        partes.push(actual.slice(0, corte));
        actual = sangria + actual.slice(corte + 1);
        ancho = anchoDe(actual);
      }
      actual += c;
      ancho += anchoDe(c);
    }
    return [...partes, actual];
  }).join('\n');
}

// Sin recortar: un texto visible incompleto haría aprobar algo que no se ha visto.
const bloqueEntero = (texto: string) => bloque(plegar(hacerVisible(texto)), Infinity);
const bloqueLista = (lista: string[]) => bloque(lista.map(x => plegar(`- ${hacerVisible(x)}`, '  ')).join('\n'), Infinity);

// Cada campo va en su bloque: si no, la descripción podría imitar la lista de criterios o la de archivos.
const lineasTarea = (t: TareaPlan): string[] => [
  '', bloqueEntero(t.titulo), '', bloqueEntero(t.descripcion),
  '', 'Criterios de aceptación:', '', bloqueLista(t.criterios),
  '', 'Archivos:', '', bloqueLista(t.archivos),
];

const cuantas = (n: number) => (n === 1 ? '1 tarea' : `${n} tareas`);

/** Texto legible y, en la última línea, el marcador con el plan exacto. Lanza si no cabe en un comentario. */
export function renderizarComentarioPlan(plan: Plan): string {
  const n = plan.tareas.length;
  const comentario = [
    '## Plan propuesto',
    '',
    `${cuantas(n)}, en este orden. Para aprobarlo, cambia la etiqueta a \`factory:plan-aprobado\`. Para corregirlo, comenta qué cambiar y `
      + 'sustituye la etiqueta por `factory:lista`. Si se edita este comentario, el plan deja de valer.',
    ...plan.tareas.flatMap((t, i) => ['', `### Tarea ${i + 1} de ${n}`, ...lineasTarea(t)]),
    ...(plan.notas.trim() ? ['', '### Notas del planificador', '', bloqueEntero(plan.notas)] : []),
    '',
    `<!-- factory:plan ${Buffer.from(JSON.stringify(plan)).toString('base64')} -->`,
  ].join('\n');
  if (comentario.length > MAX_COMENTARIO) throw new Error('El plan no cabe en un comentario de GitHub');
  return comentario;
}

/** Comentario que deja sin valor el plan anterior: su marcador es el más reciente y no contiene un plan. */
export const ANULACION_PLAN = [
  'El plan anterior queda anulado: no llegó a proponerse y no se puede aprobar. Para pedir otro, pon la etiqueta `factory:lista`.',
  '',
  '<!-- factory:plan anulado -->',
].join('\n');

/** El plan del marcador de un comentario, o null si el comentario no es exactamente el que publicó la factory. */
function leerMarcador(cuerpo: string): Plan | null {
  const m = /<!-- factory:plan ([A-Za-z0-9+/]+={0,2}) -->$/.exec(cuerpo);
  if (!m) return null;
  try {
    const plan = validarPlan(JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')));
    // Quien tiene escritura puede editar un comentario de la aplicación: lo que se ve y lo que se lee tienen que ser lo mismo.
    return renderizarComentarioPlan(plan) === cuerpo ? plan : null;
  } catch {
    return null;
  }
}

/** Los comentarios de la aplicación, del más viejo al más nuevo. Sin login, ninguno: el de una cuenta borrada también es ''. */
export function propiosEnOrden(comentarios: Comentario[], appLogin: string): Comentario[] {
  const instante = (c: Comentario) => {
    const fecha = Date.parse(c.fecha);
    return Number.isNaN(fecha) ? 0 : fecha;
  };
  // El orden de sort es estable: GitHub da la fecha en segundos, y con la misma manda el orden de la lista.
  return comentarios.filter(c => appLogin !== '' && c.autor === appLogin).sort((a, b) => instante(a) - instante(b));
}

/** Dónde está el último comentario con un marcador de plan, aunque no valga, o -1. Recibe los de propiosEnOrden. */
export const posicionUltimoPlan = (propios: Comentario[]): number =>
  propios.findLastIndex(c => /<!--\s*factory:plan\s/.test(c.cuerpo));

/**
 * El plan que se aprueba: el del comentario más reciente de la aplicación que lleve un marcador. Si ese no vale, null:
 * volver a uno anterior construiría un plan distinto del que vio quien aprobó.
 * Si la aplicación ya registró alguna transición, además tiene que seguirle la que lo propuso, y ninguna otra desde
 * factory:lista. Así no valen un plan que no llegó a proponerse, uno rechazado, ni el anterior a uno borrado.
 */
export function leerPlanAprobado(comentarios: Comentario[], appLogin: string): Plan | null {
  const propios = propiosEnOrden(comentarios, appLogin);
  const ultimo = posicionUltimoPlan(propios);
  if (ultimo < 0) return null;
  const transiciones = (lista: Comentario[]) => lista.flatMap(c => leerUltimaTransicion([c], appLogin) ?? []);
  if (transiciones(propios).length > 0) {
    const [propuesta, ...resto] = transiciones(propios.slice(ultimo + 1));
    if (propuesta?.de !== 'factory:lista' || propuesta.a !== 'factory:plan-propuesto') return null;
    if (resto.some(t => t.de === 'factory:lista')) return null;
  }
  return leerMarcador(propios[ultimo].cuerpo.replaceAll('\r\n', '\n').trimEnd());
}

/** Quita el marcador de un comentario: al planificador le sirve el texto de su plan anterior, no el base64. */
export function sinMarcadorPlan(cuerpo: string): string {
  return cuerpo.replace(/<!-- factory:plan [A-Za-z0-9+/=]* -->/g, '').trimEnd();
}

export type DecisionPlan =
  | { accion: 'publicar'; motivo: string; comentario: string }
  | { accion: 'bloquear' | 'pausar'; motivo: string };

/** Qué se hace con lo que dejó el planificador. Los motivos no llevan texto del agente. */
export function decidirPlan(resultado: Resultado, salida: unknown): DecisionPlan {
  if (resultado === 'en-pausa') return { accion: 'pausar', motivo: 'cupo agotado' };
  if (resultado !== 'termino') return { accion: 'bloquear', motivo: 'el agente no terminó bien' };
  if (salida === null || salida === undefined) return { accion: 'bloquear', motivo: 'el planificador no devolvió ningún plan' };
  try {
    const plan = validarPlan(salida);
    const comentario = renderizarComentarioPlan(plan);
    return { accion: 'publicar', motivo: `el planificador propone ${cuantas(plan.tareas.length)}`, comentario };
  } catch (e) {
    return { accion: 'bloquear', motivo: e instanceof Error ? e.message : 'el plan no es válido' };
  }
}
