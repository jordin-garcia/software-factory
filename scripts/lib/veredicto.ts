import { Ajv } from 'ajv';
import esquema from '../../esquemas/veredicto.schema.json' with { type: 'json' };
import { marcadoresTransicion } from './estados.js';
import { MAX_COMENTARIO, propiosEnOrden } from './plan.js';
import type { RevisionExterna } from './revisor-externo/tipos.js';
import { bloqueLiteral, restaurarLiteral } from './tareas.js';
import type { Comentario, Resultado } from './tipos.js';

export interface Hallazgo { archivo: string; linea: number | null; severidad: 'alta' | 'media' | 'baja'; descripcion: string }
/** Salida estructurada del revisor (esquemas/veredicto.schema.json). */
export interface Veredicto { veredicto: 'aprobado' | 'cambios'; resumen: string; hallazgos: Hallazgo[] }

/** El estado de commit con el veredicto. Vale solo para el commit en el que está. */
export const CONTEXTO_REVISOR = 'factory/revisor';

const ESPERANDO = 'factory:esperando-aprobacion';
const CAMBIOS = 'factory:cambios-pedidos';
const BLOQUEADA = 'factory:bloqueada';

const ajv = new Ajv();
const cumpleEsquema = ajv.compile<Veredicto>(esquema);

/**
 * Lanza si no cumple el esquema, que tampoco admite pedir cambios sin hallazgos ni aprobar con uno alto: no se sabría qué quiso decir.
 * El mensaje da rutas y reglas, nunca los valores: los escribió un agente.
 */
export function validarVeredicto(x: unknown): Veredicto {
  if (!cumpleEsquema(x)) {
    const { instancePath, keyword } = cumpleEsquema.errors![0];
    throw new Error(`El veredicto no cumple el esquema: \`${instancePath || '/'}\` incumple la regla \`${keyword}\``);
  }
  return x;
}

export type DecisionVeredicto =
  | { accion: 'publicar'; veredicto: Veredicto }
  | { accion: 'bloquear' | 'pausar'; motivo: string };

/** Qué se hace con lo que dejó el revisor. Los motivos no llevan texto del agente. */
export function decidirVeredicto(resultado: Resultado, salida: unknown): DecisionVeredicto {
  if (resultado === 'en-pausa') return { accion: 'pausar', motivo: 'cupo agotado' };
  if (resultado !== 'termino') return { accion: 'bloquear', motivo: 'el agente no terminó bien' };
  if (salida === null || salida === undefined) return { accion: 'bloquear', motivo: 'el revisor no devolvió ningún veredicto' };
  try {
    return { accion: 'publicar', veredicto: validarVeredicto(salida) };
  } catch (e) {
    return { accion: 'bloquear', motivo: e instanceof Error ? e.message : 'el veredicto no es válido' };
  }
}

/** `rondas` son las automáticas que ya hubo. No aplica las reglas del esquema: para eso está validarVeredicto. */
export function decidirTrasVeredicto(v: Veredicto, rondas: number, maxRondas: number):
  { estado: string; estadoCommit: 'success' | 'failure' } {
  if (v.veredicto === 'aprobado') return { estado: ESPERANDO, estadoCommit: 'success' };
  return { estado: rondas < maxRondas ? CAMBIOS : BLOQUEADA, estadoCommit: 'failure' };
}

/**
 * Las veces que el revisor devolvió la tarea al implementador. Solo cuentan los comentarios de la aplicación, y cada uno como mucho
 * una vez. Si alguien lo editó, cuenta mientras conserve ese marcador: equivocarse de más solo hace que lo mire una persona antes.
 */
export function contarRondasAutomaticas(comentarios: Comentario[], appLogin: string): number {
  return propiosEnOrden(comentarios, appLogin)
    .filter(c => marcadoresTransicion(c.cuerpo).some(t => t?.a === CAMBIOS && t.origen === 'revisor')).length;
}

/** El motivo de la transición. Es texto fijo: el del agente va en el comentario del PR. */
export function motivoTrasVeredicto(estado: string, p: { pr: number; rondas: number; maxRondas: number }): string {
  if (estado === ESPERANDO) return `el revisor aprueba el PR #${p.pr}`;
  if (estado === CAMBIOS) return `el revisor pide cambios en el PR #${p.pr} (ronda automática ${p.rondas + 1} de ${p.maxRondas})`;
  return `el revisor vuelve a pedir cambios en el PR #${p.pr} y ya hubo ${p.rondas} rondas automáticas, con un máximo de ${p.maxRondas}. `
    + 'Lee su última revisión en el PR y sustituye esta etiqueta: por `factory:cambios-pedidos` para que el implementador lo intente otra vez, '
    + 'por `factory:en-revision` si lo corriges tú, o por `factory:esperando-aprobacion` si no estás de acuerdo con el revisor. '
    + 'La cuenta de rondas no se reinicia: si el revisor vuelve a pedir cambios, la tarea se bloqueará de nuevo';
}

const cuantos = (n: number, uno: string, varios = `${uno}s`) => `${n} ${n === 1 ? uno : varios}`;

/** La descripción del estado de commit. Es texto fijo. */
export function descripcionEstado(v: Veredicto): string {
  const n = v.hallazgos.length;
  if (v.veredicto === 'cambios') return `Pide cambios: ${cuantos(n, 'hallazgo')}`;
  return n === 0 ? 'Aprobado, sin hallazgos' : `Aprobado, con ${cuantos(n, 'hallazgo menor', 'hallazgos menores')}`;
}

function lineaExterno({ nombre, comentarios }: RevisionExterna): string {
  if (comentarios === null) return 'Revisión sin revisor externo.';
  const quien = /^[a-z0-9-]+$/.test(nombre) ? `${nombre}, ` : '';
  return `Revisor externo: ${quien}${cuantos(comentarios.length, 'comentario')}.`;
}

// Cada campo va en su bloque, y literal: el implementador lo lee en la ronda siguiente y un `<Pie />` no se puede deformar.
const lineasHallazgo = (h: Hallazgo, i: number, total: number): string[] => [
  '', `### Hallazgo ${i + 1} de ${total}: severidad ${h.severidad}`,
  '', bloqueLiteral(h.linea === null ? h.archivo : `${h.archivo}:${h.linea}`),
  '', bloqueLiteral(h.descripcion),
];

/** El texto de la revisión. Lo que escribió el agente va en bloques de código, donde GitHub no procesa nada. */
export function renderizarRevision(v: Veredicto, externo: RevisionExterna): string {
  return [
    `## Revisión: ${v.veredicto === 'aprobado' ? 'aprobada' : 'pide cambios'}`,
    '', bloqueLiteral(v.resumen),
    ...v.hallazgos.flatMap((h, i) => lineasHallazgo(h, i, v.hallazgos.length)),
    '', lineaExterno(externo),
  ].join('\n');
}

/** El comentario del PR: la revisión, qué se revisó y, en la última línea, su marcador. Lanza si no cabe: no se recorta. */
export function comentarioRevision(v: Veredicto, externo: RevisionExterna, p: { sha: string; especificacion: number | null }): string {
  if (!/^[0-9a-f]{40}$/.test(p.sha)) throw new Error('El commit revisado no es válido');
  const contra = p.especificacion === null
    ? 'la tarea, que no viene de una especificación' : `la tarea, la especificación #${p.especificacion} y su plan`;
  const comentario = [
    renderizarRevision(v, externo),
    '', `Commit revisado: ${p.sha.slice(0, 7)}, contra ${contra}.`,
    '', `<!-- factory:revision sha=${p.sha} -->`,
  ].join('\n');
  if (comentario.length > MAX_COMENTARIO) throw new Error('La revisión no cabe en un comentario de GitHub');
  return comentario;
}

/** Dónde empieza el marcador de una revisión, si el texto lo es: en la última línea, y el único. No dice quién lo escribió. */
function marcadorRevision(limpio: string): number | null {
  const m = /\n<!-- factory:revision sha=[0-9a-f]{40} -->$/.exec(limpio);
  return m && limpio.match(/<!--\s*factory:revision\s/g)?.length === 1 ? m.index : null;
}

const normalizar = (cuerpo: string) => cuerpo.replaceAll('\r\n', '\n').trimEnd();

export const esRevision = (cuerpo: string): boolean => marcadorRevision(normalizar(cuerpo)) !== null;

/** Una revisión como la lee el implementador: sin el marcador y con el texto tal como se escribió. Lo demás queda igual. */
export function textoRevision(cuerpo: string): string {
  const limpio = normalizar(cuerpo);
  const fin = marcadorRevision(limpio);
  return fin === null ? cuerpo : restaurarLiteral(limpio.slice(0, fin).trimEnd());
}
