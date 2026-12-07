// Reconciliación: tareas atascadas, reanudación tras una pausa y reintentos. Funciones puras.
import { ETIQUETAS, leerEstado, marcadoresTransicion } from './estados.js';
import { MOTIVO_APAGADA, MOTIVO_FUERA_DE_HORARIO, consumeCupo } from './guardia.js';
import type { Comentario } from './tipos.js';

const EN_PAUSA = 'factory:en-pausa';
const ESPERANDO = 'factory:esperando-aprobacion';
const FUSIONADA = 'factory:fusionada';
const BLOQUEADA = 'factory:bloqueada';

/** Cuántas veces se pausa un rol en su estado sin avanzar antes de bloquearlo: cada vuelta puede gastar una sesión de agente. */
export const PAUSAS_MAXIMAS = 3;
/** El motivo de la pausa por la que pasa un reintento. */
export const MOTIVO_PAUSA_REINTENTO = 'se reintenta';

/** Los estados que avanzan sin una persona: si llevan mucho sin actividad, algo murió por el camino. */
export const ESTADOS_QUE_AVANZAN_SOLOS: string[] = [
  'factory:lista', 'factory:plan-aprobado', 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos', FUSIONADA,
];

/** A los que se puede volver desde una pausa: los que lanzan su rol al ponerles la etiqueta. Fusionada no: la lanza el cierre del PR. */
const REANUDABLES = ESTADOS_QUE_AVANZAN_SOLOS.filter(e => e !== FUSIONADA);

export interface IssueFactory {
  numero: number; etiquetas: string[]; ultimaActividad: string; reintentos: number;
  /** Cuándo se fusionó el PR de la tarea, si se fusionó. Solo cuenta en esperando-aprobacion: el verificador no llegó a moverla. */
  prFusionado?: string | null;
  /** Cuándo la pasó la aplicación a su estado actual. En esperando-aprobacion, un PR fusionado antes es de otra ronda. */
  entradaEstado?: string | null;
  /** En pausa, las veces que se pausó el rol en el estado al que volvería sin avanzar (contarPausas). */
  pausas?: number;
}

export type AccionReconciliacion = 'nada' | 'reintentar' | 'reanudar' | 'bloquear';
export interface DecisionReconciliacion { accion: AccionReconciliacion; estado: string | null; motivo: string }

const horasDesde = (fecha: string, ahora: Date) => (ahora.getTime() - Date.parse(fecha)) / 3600e3;

/** El motivo es siempre texto fijo o nombres de estados: nunca texto del issue. */
export function decidirReconciliacion(p: {
  issue: IssueFactory; ultimaTransicion: { de: string; a: string } | null; ahora: Date; horasLimite: number; puedeEjecutar: boolean;
}): DecisionReconciliacion {
  const { issue, ahora, horasLimite } = p;
  const { estado, conflicto } = leerEstado(issue.etiquetas);
  if (conflicto) {
    const nombres = new Set(ETIQUETAS.map(e => e.nombre));
    const estados = [...new Set(issue.etiquetas.filter(e => nombres.has(e)))].map(e => `\`${e}\``).join(', ');
    return { accion: 'bloquear', estado: null, motivo: `el issue tenía más de una etiqueta de estado: ${estados}` };
  }
  if (estado === null) return { accion: 'nada', estado: null, motivo: 'no tiene ningún estado de la factory' };

  if (estado === EN_PAUSA) {
    if (!p.puedeEjecutar) return { accion: 'nada', estado, motivo: 'en pausa, y la factory aún no puede ejecutar' };
    const t = p.ultimaTransicion;
    if (t?.a !== EN_PAUSA || !REANUDABLES.includes(t.de)) {
      return {
        accion: 'bloquear', estado,
        motivo: 'está en pausa y no se sabe a qué estado volver. Revísalo y deja como su única etiqueta de estado aquella en la que tiene que seguir',
      };
    }
    if ((issue.pausas ?? 0) >= PAUSAS_MAXIMAS) {
      return {
        accion: 'bloquear', estado,
        motivo: `se ha pausado ${PAUSAS_MAXIMAS} veces en \`${t.de}\` sin avanzar: puede que se cancele, que no haya cupo o que algo lo confunda con un límite. `
          + `Revísalo y, para seguir, deja \`${t.de}\` como su única etiqueta de estado`,
      };
    }
    return { accion: 'reanudar', estado: t.de, motivo: 'la factory puede volver a ejecutar' };
  }

  const atascado = (desde: string, que: string): DecisionReconciliacion => {
    if (!(horasDesde(desde, ahora) > horasLimite)) return { accion: 'nada', estado, motivo: 'no lleva tanto tiempo parado' };
    if (issue.reintentos === 0) return { accion: 'reintentar', estado, motivo: `${que} hace más de ${horasLimite} h` };
    return {
      accion: 'bloquear', estado,
      motivo: `${que} hace más de ${horasLimite} h y ya se reintentó. Revísalo y, para reintentarlo, deja \`${estado}\` como su única etiqueta de estado`,
    };
  };

  if (ESTADOS_QUE_AVANZAN_SOLOS.includes(estado)) {
    // Con la factory parada, reintentar un rol con agente solo lo pausaría: se espera a que pueda.
    if (consumeCupo(estado) && !p.puedeEjecutar) return { accion: 'nada', estado, motivo: 'la factory no puede ejecutar ahora' };
    return atascado(issue.ultimaActividad, 'no avanza');
  }
  if (estado === ESPERANDO && issue.prFusionado && Date.parse(issue.prFusionado) > Date.parse(issue.entradaEstado ?? '')) {
    return atascado(issue.prFusionado, 'su PR se fusionó y nadie la verificó');
  }
  return { accion: 'nada', estado, motivo: 'espera a una persona o ya terminó' };
}

const NOMBRES = new Set(ETIQUETAS.map(e => e.nombre));
const MARCADOR_REINTENTO = /(?:^|\n)<!-- factory:reintento estado=(\S+) -->$/;

/** El comentario con que la reconciliación deja constancia de un reintento. El motivo no puede colar un marcador. */
export function comentarioReintento(estado: string, motivo: string): string {
  const limpio = motivo.replace(/<!--|-->/g, '').trim();
  return [`La factory reintenta \`${estado}\`: ${limpio}. Si vuelve a quedarse parado, se bloqueará.`, '', `<!-- factory:reintento estado=${estado} -->`].join('\n');
}

/** El estado que se reintentó, si el texto es un comentario de reintento. No dice quién lo escribió. */
export function leerMarcadorReintento(cuerpo: string): string | null {
  const estado = MARCADOR_REINTENTO.exec(cuerpo)?.[1];
  return estado && NOMBRES.has(estado) ? estado : null;
}

const fecha = (c: Comentario) => {
  const f = Date.parse(c.fecha);
  return Number.isNaN(f) ? -Infinity : f;
};

/**
 * Cuándo entró el issue en su estado por última vez, según las transiciones de la aplicación. Las de o hacia la pausa no cuentan como
 * entrar: por ella pasan los reintentos y las pausas. Bloquearlo sí, también desde la pausa: desbloquearlo a mano empieza de nuevo.
 */
function entrada(propios: Comentario[]): number {
  return Math.max(-Infinity, ...propios
    .filter(c => marcadoresTransicion(c.cuerpo).some(t => t !== null && ((t.de !== EN_PAUSA && t.a !== EN_PAUSA) || t.a === BLOQUEADA)))
    .map(fecha));
}

/** Los reintentos de un estado desde la última vez que el issue entró en un estado, según los comentarios de la aplicación. */
export function contarReintentos(comentarios: Comentario[], appLogin: string, estado: string): number {
  const propios = comentarios.filter(c => c.autor === appLogin);
  const desde = entrada(propios);
  return propios.filter(c => fecha(c) > desde && leerMarcadorReintento(c.cuerpo) === estado).length;
}

/** La fecha del último comentario de la aplicación que lleva el issue a ese estado, o null si no hay ninguno. */
export function fechaEntrada(comentarios: Comentario[], appLogin: string, estado: string): string | null {
  const ultimo = comentarios
    .filter(c => c.autor === appLogin && marcadoresTransicion(c.cuerpo).some(t => t?.a === estado))
    .reduce<Comentario | null>((max, c) => (max === null || fecha(c) > fecha(max) ? c : max), null);
  return ultimo?.fecha ?? null;
}

const NO_CUENTAN = [MOTIVO_APAGADA, MOTIVO_FUERA_DE_HORARIO, MOTIVO_PAUSA_REINTENTO];

/** El último motivo del comentario: el de la transición, que va justo antes de su marcador. */
const motivoDe = (cuerpo: string) => [...cuerpo.matchAll(/^Motivo: (.*)$/gm)].at(-1)?.[1] ?? null;

/**
 * Las veces que la aplicación pausó un estado desde la última vez que el issue entró en un estado. Las de la guardia no cuentan:
 * el rol no llegó a arrancar. Las de un reintento tampoco: tienen su propio límite.
 */
export function contarPausas(comentarios: Comentario[], appLogin: string, estado: string): number {
  const propios = comentarios.filter(c => c.autor === appLogin);
  const desde = entrada(propios);
  return propios.filter(c => {
    const t = marcadoresTransicion(c.cuerpo).at(-1);
    return fecha(c) > desde && t?.de === estado && t.a === EN_PAUSA && !NO_CUENTAN.includes(motivoDe(c.cuerpo) ?? '');
  }).length;
}
