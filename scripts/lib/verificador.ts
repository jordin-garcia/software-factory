// Decide si main está sana tras fusionar el PR de una tarea. Determinista: no usa ningún modelo ni gasta cupo.
import type { EjecucionFlujo } from './github.js';

export type EstadoFlujo = 'success' | 'failure' | 'pending' | null;
export interface EntradaSalud { ciPrincipal: EstadoFlujo; despliegue: EstadoFlujo; estadoHttp: number | null; urlDespliegue: string | null }

/** Los flujos de la plantilla que corren al llegar un commit a main. */
export const CI = '.github/workflows/ci.yml';
export const DESPLIEGUE = '.github/workflows/desplegar.yml';

const HECHA = 'factory:hecha';
const BLOQUEADA = 'factory:bloqueada';
const VERIFICABLES = ['factory:esperando-aprobacion', 'factory:fusionada'];
const DE_TAREA = [
  'factory:pendiente', 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos', 'factory:esperando-aprobacion', 'factory:fusionada',
  HECHA, BLOQUEADA, 'factory:en-pausa',
];

function motivoFlujo(nombre: string, estado: EstadoFlujo): string | null {
  switch (estado) {
    case 'success': return null;
    case 'failure': return `${nombre} falló.`;
    case 'pending': return `${nombre} sigue en marcha.`;
    default: return `${nombre} no ha empezado.`;
  }
}

/**
 * Sana si el CI de main está en verde y, si el proyecto despliega, el despliegue también y su dirección responde 200. La página solo se
 * pide con el despliegue en verde. Pendiente si algo sigue en marcha y nada está en rojo: esperar ya no cambiaría nada.
 */
export function evaluarSalud(p: EntradaSalud): { sana: boolean; pendiente: boolean; motivos: string[] } {
  const motivos: string[] = [];
  const ci = motivoFlujo('El CI de main', p.ciPrincipal);
  if (ci) motivos.push(ci);
  const despliega = p.urlDespliegue !== null || p.despliegue !== null;
  const despliegue = despliega ? motivoFlujo('El despliegue de main', p.despliegue) : null;
  if (despliegue) motivos.push(despliegue);
  if (p.urlDespliegue !== null && p.despliegue === 'success' && p.estadoHttp !== 200) {
    motivos.push(p.estadoHttp === null ? `${p.urlDespliegue} no responde.` : `${p.urlDespliegue} responde ${p.estadoHttp}, y no 200.`);
  }
  const enRojo = p.ciPrincipal === 'failure' || (despliega && p.despliegue === 'failure');
  const enMarcha = p.ciPrincipal !== 'success' || (despliega && p.despliegue !== 'success');
  return { sana: motivos.length === 0, pendiente: enMarcha && !enRojo, motivos };
}

/** Si tiene sentido volver a mirar: algo sigue en marcha, o solo falta que la página responda (GitHub Pages tarda en servirla). */
export function seguirEsperando(p: EntradaSalud): boolean {
  const s = evaluarSalud(p);
  return !s.sana && p.ciPrincipal !== 'failure' && p.despliegue !== 'failure';
}

const igual = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Cómo va un flujo en un commit de main: su ejecución más reciente por un push a main de este repositorio. */
export function estadoDeFlujo(ejecuciones: EjecucionFlujo[], ruta: string, repo: string): EstadoFlujo {
  const suyas = ejecuciones.filter(e => e.ruta === ruta && e.evento === 'push' && e.rama === 'main' && e.repo !== '' && igual(e.repo, repo));
  const ultima = suyas.reduce<EjecucionFlujo | null>((a, e) => (a === null || e.id > a.id ? e : a), null);
  if (!ultima) return null;
  if (ultima.estado !== 'completed') return 'pending';
  return ultima.conclusion === 'success' ? 'success' : 'failure';
}

/** La dirección publicada de `.factory/config.json`, o null si el proyecto no despliega. Si no se entiende, lanza con el motivo. */
export function leerUrlDespliegue(contenido: string | null): string | null {
  let v: unknown;
  try {
    v = JSON.parse(contenido ?? '');
  } catch {
    v = null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('.factory/config.json falta en main o no se entiende.');
  const url = (v as { urlDespliegue?: unknown }).urlDespliegue;
  if (url === undefined || url === null) return null;
  const invalida = new Error('urlDespliegue de .factory/config.json no es una dirección https válida.');
  // URL quita los espacios y saltos de línea, pero la dirección se escribe tal cual en los motivos: no puede llevarlos.
  if (typeof url !== 'string' || /[\s\u0000-\u001f\u007f]/.test(url)) throw invalida;
  let leida: URL;
  try {
    leida = new URL(url);
  } catch {
    throw invalida;
  }
  // Los marcadores de la plantilla sin sustituir darían una dirección de otro.
  if (leida.protocol !== 'https:' || leida.username || leida.password || url.includes('__')) throw invalida;
  return url;
}

export type Inicio = { accion: 'verificar' | 'liberar' | 'nada' | 'bloquear'; motivo: string };

/** Qué hacer con la tarea de un PR recién fusionado, según su estado. Con cualquier duda, no se toca: lo decidió una persona. */
export function decidirInicio(estado: string | null, abierto: boolean): Inicio {
  if (estado === HECHA) return { accion: 'liberar', motivo: 'ya estaba hecha' };
  if (!abierto) return { accion: 'nada', motivo: 'la tarea está cerrada sin hacer' };
  if (estado === null || !DE_TAREA.includes(estado)) return { accion: 'nada', motivo: 'la tarea no tiene un único estado de tarea' };
  if (estado === BLOQUEADA) return { accion: 'nada', motivo: 'la tarea está bloqueada' };
  if (VERIFICABLES.includes(estado)) return { accion: 'verificar', motivo: '' };
  return { accion: 'bloquear', motivo: `se fusionó su PR estando en \`${estado}\`, sin esperar aprobación: no se verifica ni se libera nada` };
}

const MARCADOR_INCIDENCIA = /(?:^|\n)<!-- factory:incidencia pr=([1-9]\d*) -->$/;

export const tituloIncidencia = (pr: number): string => `Main no está sana tras fusionar el PR #${pr}`;

/**
 * Cómo dar la tarea por hecha a mano y que siga la cola. Se pide dejar una única etiqueta de estado, no añadir otra: en la
 * especificación la guardia bloquea, y en la tarea liberar no sabe en qué estado está y bloquea la especificación. Y en ese
 * orden: si la especificación sigue antes, liberar ve que la tarea que toca espera a una persona y no hace nada.
 */
export function comoSeguir(tarea: string, especificacion: number | null): string {
  return `deja \`factory:hecha\` como única etiqueta de estado de ${tarea}`
    + (especificacion === null ? '' : `. Después, para que siga la cola de #${especificacion}, ${seguirLaCola}`);
}

/** Lo que se pide en la especificación para que siga su cola. */
export const seguirLaCola = 'deja `factory:plan-aprobado` como su única etiqueta de estado (si era su última tarea, deja `factory:hecha` y ciérrala)';

/** Quita los delimitadores de comentario HTML hasta que no quede ninguno: lo que rodea a uno puede formar otro. */
function sinComentarios(t: string): string {
  let antes: string;
  let ahora = t;
  do {
    antes = ahora;
    ahora = antes.replace(/<!--|-->/g, '');
  } while (ahora !== antes);
  return ahora;
}

/** El aviso de que main no está sana. No es una tarea: no lleva su marcador, y la factory no lo implementa. */
export function cuerpoIncidencia(p: { pr: number; tarea: number; especificacion: number | null; sha: string; motivos: string[]; url: string }): string {
  const limpio = sinComentarios;
  return [
    `La factory fusionó el PR #${p.pr} (tarea #${p.tarea}) y después main no está sana:`,
    '',
    ...p.motivos.map(m => `- ${limpio(m)}`),
    '',
    `Commit: ${p.sha}`,
    `Ejecución: ${limpio(p.url)}`,
    '',
    `La tarea #${p.tarea} queda en \`factory:bloqueada\`.`,
    '',
    'Este issue es un aviso y no es una tarea de la factory: si le pones una etiqueta de la factory, se bloquea sin gastar cupo. '
      + 'Para arreglar main, revierte el commit o escribe tú una tarea nueva. '
      + `Cuando main esté sana, cierra este issue y ${comoSeguir(`la tarea #${p.tarea}`, p.especificacion)}.`,
    '',
    `<!-- factory:incidencia pr=${p.pr} -->`,
  ].join('\n');
}

/** El PR de un aviso, si el marcador es el único y está en la última línea. No dice quién lo escribió. */
export function leerMarcadorIncidencia(cuerpo: string): number | null {
  const limpio = cuerpo.replaceAll('\r\n', '\n').trimEnd();
  const m = MARCADOR_INCIDENCIA.exec(limpio);
  if (!m || limpio.match(/<!--\s*factory:incidencia\s/g)?.length !== 1) return null;
  const pr = Number(m[1]);
  return Number.isSafeInteger(pr) ? pr : null;
}
