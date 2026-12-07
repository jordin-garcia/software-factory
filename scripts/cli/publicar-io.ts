// Publica el trabajo del implementador, y tiene lo que comparten los demás roles.
// Recibe el cliente y el repositorio, para poder probarlo con unos falsos.
import type { ConfigClasificador } from '../lib/clasificador.js';
import { type Origen, comentarioTransicion, leerEstado } from '../lib/estados.js';
import type { ClienteGitHub } from '../lib/github.js';
import {
  type Ejecucion, cuerpoPr, decidirPublicacion, desenlace, motivoBloqueo, ramaDeTarea, recortar,
} from '../lib/publicacion.js';
import type { Resultado } from '../lib/tipos.js';
import type { RepoTarea } from './parche-io.js';

/**
 * Pasa un issue de un estado a otro y deja el comentario con su marcador. Si entre tanto alguien lo cambió o lo cerró, no toca nada:
 * su decisión manda. Devuelve el estado en el que queda. El origen es 'sistema', salvo que se diga otro.
 */
export async function pasarA(gh: ClienteGitHub, issue: number, p: { de: string; a: string; motivo: string; origen?: Origen }): Promise<string> {
  return (await intentarPasarA(gh, issue, p)).estado;
}

/**
 * Como pasarA, pero dice además si fue ella quien lo cambió y si el issue estaba abierto. Hace falta cuando el estado que queda no basta
 * para saberlo: si ya estaba en el estado de destino, pasarA devuelve lo mismo que si lo hubiera cambiado.
 */
export async function intentarPasarA(gh: ClienteGitHub, issue: number, p: { de: string; a: string; motivo: string; origen?: Origen }):
  Promise<{ escrito: boolean; estado: string; abierto: boolean }> {
  const { estado, sigue, issue: leido } = await leerSiSigue(gh, issue, p.de);
  if (!sigue) return { escrito: false, estado: estado ?? 'sin estado', abierto: leido.abierto };
  await gh.cambiarEtiquetas(issue, { quitar: [p.de], poner: [p.a] });
  await gh.comentar(issue, comentarioTransicion({ de: p.de, a: p.a, origen: p.origen ?? 'sistema', motivo: p.motivo }));
  return { escrito: true, estado: p.a, abierto: true };
}

/** Bloquea el issue tras un error, salvo que su estado ya sea otro. */
export function bloquearSiSigue(gh: ClienteGitHub, issue: number, etiqueta: string, motivo: string): Promise<string> {
  return pasarA(gh, issue, { de: etiqueta, a: 'factory:bloqueada', motivo });
}

/** Una persona puede mover o cerrar el issue en cualquier momento: su decisión manda. */
export async function leerSiSigue(gh: ClienteGitHub, issue: number, etiqueta: string) {
  const leido = await gh.leerIssue(issue);
  const { estado } = leerEstado(leido.etiquetas);
  return { issue: leido, estado, sigue: leido.abierto && estado === etiqueta };
}

/** Cómo acabó el agente. Si se canceló sin dejar nada, en pausa: se puede reanudar. */
export function resultadoDe(ejecucion: Ejecucion<unknown> | null, cancelado: boolean): { resultado: Resultado; interrumpido: boolean } {
  const interrumpido = cancelado && !ejecucion;
  return { resultado: ejecucion?.resultado ?? (interrumpido ? 'en-pausa' : 'fallo'), interrumpido };
}

export const MOTIVO_INTERRUMPIDO = 'el trabajo de agente se canceló o perdió su turno';

/** Lo que se registra cuando el issue cambió de manos y no se publica nada. */
export const cambioDeManos = (estado: string | null, resultadoAgente: Resultado) => ({
  estado: estado ?? 'sin estado', resultado: resultadoAgente === 'termino' ? 'bloqueada' as const : resultadoAgente,
  motivo: 'el issue cambió mientras el agente trabajaba: no se publica nada',
});

const tituloPr = (issue: number, titulo: string) => recortar(`Tarea #${issue}: ${titulo.replace(/\s+/g, ' ').trim()}`, 200);

type Aplicado = ReturnType<RepoTarea['aplicar']>;

const SIN_CAMBIOS: Aplicado = { archivos: [], total: { archivos: [], enlaces: [] }, ramaPrevia: false };

export async function publicarTarea(gh: ClienteGitHub, repo: RepoTarea, p: {
  issue: number; etiqueta: string; ejecucion: Ejecucion | null; config: ConfigClasificador;
  /** El trabajo de agente se canceló: a mano, o porque otro le quitó el sitio en la cola. */
  cancelado: boolean;
}): Promise<{ estado: string; resultado: Resultado; motivo: string }> {
  const { ejecucion } = p;
  const { resultado: resultadoAgente, interrumpido } = resultadoDe(ejecucion, p.cancelado);
  const rama = ramaDeTarea(p.issue);
  const leer = () => leerSiSigue(gh, p.issue, p.etiqueta);

  const antes = await leer();
  if (!antes.sigue) return cambioDeManos(antes.estado, resultadoAgente);
  const { issue } = antes;

  // El parche solo se abre si el agente terminó.
  const aplicado = resultadoAgente === 'termino' ? repo.aplicar() : SIN_CAMBIOS;
  let pr = 'error' in aplicado ? null : await gh.buscarPr(rama);
  const decision = ((): ReturnType<typeof decidirPublicacion> => {
    if (interrumpido) return { accion: 'pausar', motivo: MOTIVO_INTERRUMPIDO };
    if ('error' in aplicado) return { accion: 'bloquear', motivo: aplicado.error };
    // Sin cambios nuevos solo hay algo que publicar si una publicación anterior subió la rama y no llegó a abrir el PR.
    const nadaNuevo = aplicado.archivos.length === 0 && !(aplicado.ramaPrevia && pr === null);
    // Las reglas se aplican al PR entero: si no, cada ronda podría añadir el máximo de líneas.
    const { archivos, enlaces } = nadaNuevo ? { archivos: [], enlaces: [] } : aplicado.total;
    return decidirPublicacion({ resultado: resultadoAgente, archivos, enlaces, config: p.config });
  })();
  const final = desenlace(decision.accion, resultadoAgente);

  if (decision.accion === 'publicar' && !('error' in aplicado)) {
    const ahora = await leer();
    if (!ahora.sigue) return cambioDeManos(ahora.estado, resultadoAgente);
    if (aplicado.archivos.length > 0) repo.subir(`Tarea #${p.issue}`);
    pr ??= await gh.crearPr({ titulo: tituloPr(p.issue, issue.titulo), cuerpo: cuerpoPr(p.issue, ejecucion?.salida ?? null), rama });
    try {
      await gh.activarFusionAutomatica(pr);
    } catch {
      console.log(`- PR #${pr}: no se pudo activar la fusión automática`);
    }
    // El estado va al final: dispara la revisión, que necesita el PR.
    const estado = await pasarA(gh, p.issue, { de: p.etiqueta, a: final.estado, motivo: `PR #${pr}` });
    return { ...final, estado, motivo: decision.motivo };
  }

  const motivo = ejecucion?.aviso ? `${decision.motivo}. ${ejecucion.aviso}` : decision.motivo;
  const salida = decision.accion === 'bloquear' ? ejecucion?.salida ?? null : null;
  const estado = await pasarA(gh, p.issue, { de: p.etiqueta, a: final.estado, motivo: motivoBloqueo(motivo, salida) });
  return { ...final, estado, motivo: decision.motivo };
}
