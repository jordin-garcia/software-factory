import { ETIQUETAS, comentarioTransicion, leerEstado } from './estados.js';
import type { Permiso, TipoIssue } from './tipos.js';

export type Accion = 'ejecutar' | 'ignorar' | 'bloquear' | 'esperar';

export interface EntradaGuardia {
  activa: boolean; horario: string; zona: string; ahora: Date;
  permisoActor: Permiso; permisoAutor: Permiso; etiquetas: string[]; etiquetaDisparadora: string; consumeCupo: boolean;
}

const BLOQUEADA = 'factory:bloqueada';
const HECHA = 'factory:hecha';

const ESTADOS = new Set(ETIQUETAS.map(e => e.nombre));

// Los estados que lanzan un agente. Los demás no hacen nada o lanzan un paso determinista.
const CON_AGENTE = new Set(['factory:lista', 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos']);

/** Indica si lo que dispara un estado gasta cupo de la suscripción. */
export function consumeCupo(estado: string): boolean {
  return CON_AGENTE.has(estado);
}

// Los errores no repiten el valor: el registro del flujo es público.
function horaLocal(ahora: Date, zona: string): number {
  let formato: Intl.DateTimeFormat;
  try {
    formato = new Intl.DateTimeFormat('en-US', { timeZone: zona, hour: '2-digit', hourCycle: 'h23' });
  } catch {
    throw new Error('La zona horaria no es válida');
  }
  return Number(formato.formatToParts(ahora).find(p => p.type === 'hour')?.value);
}

/** Franja `HH-HH`: incluye la hora de inicio y excluye la de fin. Si el inicio es mayor, cruza la medianoche. */
export function dentroDeHorario(ahora: Date, horario: string, zona: string): boolean {
  const partes = /^(\d{2})-(\d{2})$/.exec(horario);
  const inicio = Number(partes?.[1]);
  const fin = Number(partes?.[2]);
  // Inicio y fin iguales pueden leerse como "nunca" o como "siempre": siempre se escribe 00-24.
  if (!partes || inicio > 23 || fin > 24 || inicio === fin) throw new Error('El horario no tiene el formato HH-HH');
  const hora = horaLocal(ahora, zona);
  return inicio < fin ? hora >= inicio && hora < fin : hora >= inicio || hora < fin;
}

const puedeEscribir = (p: Permiso) => p === 'admin' || p === 'write';

const estadosDe = (etiquetas: string[]) => [...new Set(etiquetas.filter(e => ESTADOS.has(e)))];

/** Los motivos con que la guardia pausa: el rol no llegó a arrancar. La reconciliación no cuenta esas pausas. */
export const MOTIVO_APAGADA = 'la factory está apagada';
export const MOTIVO_FUERA_DE_HORARIO = 'la factory está fuera de horario';

/** El motivo es siempre texto fijo o nombres de estados: nunca texto del issue. */
export function decidirGuardia(e: EntradaGuardia): { accion: Accion; motivo: string } {
  if (!puedeEscribir(e.permisoActor)) {
    return { accion: 'ignorar', motivo: 'quien puso la etiqueta no tiene permiso de escritura' };
  }
  if (!puedeEscribir(e.permisoAutor)) {
    return { accion: 'bloquear', motivo: 'el autor del issue no tiene permiso de escritura en este repositorio' };
  }
  const { estado, conflicto } = leerEstado(e.etiquetas);
  if (conflicto) {
    const estados = estadosDe(e.etiquetas).map(n => `\`${n}\``).join(', ');
    return { accion: 'bloquear', motivo: `el issue tenía más de una etiqueta de estado: ${estados}` };
  }
  if (estado !== e.etiquetaDisparadora) {
    return { accion: 'ignorar', motivo: 'el estado del issue ya no es el que disparó el evento' };
  }
  if (e.consumeCupo && !e.activa) return { accion: 'esperar', motivo: MOTIVO_APAGADA };
  if (e.consumeCupo && !dentroDeHorario(e.ahora, e.horario, e.zona)) return { accion: 'esperar', motivo: MOTIVO_FUERA_DE_HORARIO };
  return { accion: 'ejecutar', motivo: 'el evento puede ejecutar su rol' };
}

/**
 * Cambios que dejan el issue solo con factory:bloqueada, o null si no hay nada que cambiar.
 * Con dos estados no hay un único origen: se anota la etiqueta disparadora si sigue puesta, porque es el último
 * cambio, y los demás quedan en el motivo. El origen es siempre un estado conocido, para que el marcador se pueda leer.
 */
export function planificarBloqueo(etiquetas: string[], disparadora: string, motivo: string):
  { quitar: string[]; poner: string[]; comentario: string } | null {
  const estados = estadosDe(etiquetas);
  if (estados.length === 1 && (estados[0] === BLOQUEADA || estados[0] === HECHA)) return null;
  const de = estados.includes(disparadora)
    ? disparadora
    : estados.find(e => e !== BLOQUEADA && e !== HECHA) ?? disparadora;
  return {
    quitar: estados.filter(e => e !== BLOQUEADA),
    poner: estados.includes(BLOQUEADA) ? [] : [BLOQUEADA],
    comentario: comentarioTransicion({ de, a: BLOQUEADA, origen: 'sistema', motivo }),
  };
}

export interface EventoGuardia { issue: number; etiqueta: string; actor: string }

const texto = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Lo que la guardia necesita de un issue recién etiquetado, o null si el evento es otro. */
export function leerEvento(nombre: string, contenido: unknown): EventoGuardia | null {
  if (nombre !== 'issues') return null;
  const e = contenido as {
    action?: unknown; issue?: { number?: unknown }; label?: { name?: unknown }; sender?: { login?: unknown };
  } | null;
  if (e && e.action !== 'labeled') return null;
  const issue = e?.issue?.number;
  const etiqueta = e?.label?.name;
  const actor = e?.sender?.login;
  if (typeof issue !== 'number' || !Number.isInteger(issue) || issue <= 0 || !texto(etiqueta) || !texto(actor)) {
    throw new Error('El evento no tiene el formato esperado');
  }
  return { issue, etiqueta, actor };
}

/** Un valor desconocido lanza: ni se arranca por error ni se queda apagada en silencio. */
export function leerActiva(valor: string): boolean {
  if (valor !== 'true' && valor !== 'false') throw new Error('FACTORY_ACTIVA debe ser true o false');
  return valor === 'true';
}

export interface SalidasGuardia { accion: Accion; issue: number | null; tipo: TipoIssue | null }

/** Líneas para GITHUB_OUTPUT. Ningún campo admite texto libre. */
export function formatearSalidas(s: SalidasGuardia): string {
  return `accion=${s.accion}\nissue=${s.issue ?? ''}\ntipo=${s.tipo ?? ''}\n`;
}
