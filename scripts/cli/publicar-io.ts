// Publica el trabajo del implementador. Recibe el cliente y el repositorio, para poder probarlo con unos falsos.
import type { ConfigClasificador } from '../lib/clasificador.js';
import { comentarioTransicion, leerEstado } from '../lib/estados.js';
import type { ClienteGitHub } from '../lib/github.js';
import {
  type Ejecucion, cuerpoPr, decidirPublicacion, desenlace, motivoBloqueo, ramaDeTarea,
} from '../lib/publicacion.js';
import type { Resultado } from '../lib/tipos.js';
import type { RepoTarea } from './parche-io.js';

/**
 * Pasa un issue de un estado a otro y deja el comentario con su marcador. Si entre tanto alguien lo cambió, no toca nada:
 * su decisión manda. Devuelve el estado en el que queda.
 */
export async function pasarA(gh: ClienteGitHub, issue: number, p: { de: string; a: string; motivo: string }): Promise<string> {
  const { estado } = leerEstado((await gh.leerIssue(issue)).etiquetas);
  if (estado !== p.de) return estado ?? 'sin estado';
  await gh.cambiarEtiquetas(issue, { quitar: [p.de], poner: [p.a] });
  await gh.comentar(issue, comentarioTransicion({ de: p.de, a: p.a, origen: 'sistema', motivo: p.motivo }));
  return p.a;
}

/** Bloquea el issue tras un error, salvo que su estado ya sea otro. */
export function bloquearSiSigue(gh: ClienteGitHub, issue: number, etiqueta: string, motivo: string): Promise<string> {
  return pasarA(gh, issue, { de: etiqueta, a: 'factory:bloqueada', motivo });
}

const tituloPr = (issue: number, titulo: string) => `Tarea #${issue}: ${titulo.replace(/\s+/g, ' ').trim()}`.slice(0, 200);

type Aplicado = ReturnType<RepoTarea['aplicar']>;

const SIN_CAMBIOS: Aplicado = { archivos: [], total: { archivos: [], enlaces: [] }, ramaPrevia: false };

export async function publicarTarea(gh: ClienteGitHub, repo: RepoTarea, p: {
  issue: number; etiqueta: string; ejecucion: Ejecucion | null; config: ConfigClasificador;
  /** El trabajo de agente se canceló: a mano, o porque otro le quitó el sitio en la cola. */
  cancelado: boolean;
}): Promise<{ estado: string; resultado: Resultado; motivo: string }> {
  const { ejecucion } = p;
  const interrumpido = p.cancelado && !ejecucion;
  const resultadoAgente: Resultado = ejecucion?.resultado ?? (interrumpido ? 'en-pausa' : 'fallo');
  const rama = ramaDeTarea(p.issue);
  const cambioDeManos = (estado: string | null) => ({
    estado: estado ?? 'sin estado', resultado: resultadoAgente === 'termino' ? 'bloqueada' as const : resultadoAgente,
    motivo: 'la tarea cambió mientras el agente trabajaba: no se publica nada',
  });
  // Una persona puede mover o cerrar la tarea en cualquier momento: su decisión manda.
  const leer = async () => {
    const issue = await gh.leerIssue(p.issue);
    const { estado } = leerEstado(issue.etiquetas);
    return { issue, estado, sigue: issue.abierto && estado === p.etiqueta };
  };

  const antes = await leer();
  if (!antes.sigue) return cambioDeManos(antes.estado);
  const { issue } = antes;

  // El parche solo se abre si el agente terminó.
  const aplicado = resultadoAgente === 'termino' ? repo.aplicar() : SIN_CAMBIOS;
  let pr = 'error' in aplicado ? null : await gh.buscarPr(rama);
  const decision = ((): ReturnType<typeof decidirPublicacion> => {
    if (interrumpido) return { accion: 'pausar', motivo: 'el trabajo de agente se canceló o perdió su turno' };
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
    if (!ahora.sigue) return cambioDeManos(ahora.estado);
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
