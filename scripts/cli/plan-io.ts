// Publica el plan del planificador. Recibe el cliente, para poder probarlo con uno falso.
import type { ClienteGitHub } from '../lib/github.js';
import { ANULACION_PLAN, type DecisionPlan, decidirPlan } from '../lib/plan.js';
import { type Ejecucion, desenlace } from '../lib/publicacion.js';
import type { Resultado } from '../lib/tipos.js';
import { MOTIVO_INTERRUMPIDO, cambioDeManos, leerSiSigue, pasarA, resultadoDe } from './publicar-io.js';

const PROPUESTO = 'factory:plan-propuesto';

/**
 * Comenta el plan y después cambia el estado. Si el cambio no se completa, porque algo falla o porque una persona lo cambió
 * antes, lo anula: un plan que no se propuso no se puede aprobar. Devuelve el estado en el que queda el issue.
 * La anulación es el aviso visible: aunque no se pueda escribir, leerPlanAprobado exige la transición que sigue al plan.
 */
async function proponer(gh: ClienteGitHub, issue: number, etiqueta: string, d: { comentario: string; motivo: string }): Promise<string> {
  let estado: string;
  try {
    await gh.comentar(issue, d.comentario);
    estado = await pasarA(gh, issue, { de: etiqueta, a: PROPUESTO, motivo: d.motivo });
  } catch (e) {
    const avisar = () => console.log(`- #${issue}: no se pudo deshacer la propuesta`);
    await gh.comentar(issue, ANULACION_PLAN).catch(avisar);
    // Si la etiqueta llegó a cambiar, el issue no puede quedarse como si el plan se pudiera aprobar.
    await pasarA(gh, issue, { de: PROPUESTO, a: 'factory:bloqueada', motivo: 'falló la publicación del plan' }).catch(avisar);
    throw e;
  }
  if (estado !== PROPUESTO) await gh.comentar(issue, ANULACION_PLAN);
  return estado;
}

export async function publicarPlan(gh: ClienteGitHub, p: {
  issue: number; etiqueta: string; ejecucion: Ejecucion<unknown> | null;
  /** El trabajo de agente se canceló: a mano, o porque otro le quitó el sitio en la cola. */
  cancelado: boolean;
}): Promise<{ estado: string; resultado: Resultado; motivo: string }> {
  const { ejecucion } = p;
  const { resultado, interrumpido } = resultadoDe(ejecucion, p.cancelado);
  const antes = await leerSiSigue(gh, p.issue, p.etiqueta);
  if (!antes.sigue) return cambioDeManos(antes.estado, resultado);

  const decision: DecisionPlan = interrumpido
    ? { accion: 'pausar', motivo: MOTIVO_INTERRUMPIDO }
    : decidirPlan(resultado, ejecucion?.salida);
  const final = desenlace(decision.accion, resultado, PROPUESTO);

  if (decision.accion === 'publicar') {
    const estado = await proponer(gh, p.issue, p.etiqueta, decision);
    return estado === PROPUESTO ? { ...final, estado, motivo: decision.motivo } : cambioDeManos(estado, resultado);
  }
  const motivo = ejecucion?.aviso ? `${decision.motivo}. ${ejecucion.aviso}` : decision.motivo;
  const estado = await pasarA(gh, p.issue, { de: p.etiqueta, a: final.estado, motivo });
  return { ...final, estado, motivo: decision.motivo };
}
