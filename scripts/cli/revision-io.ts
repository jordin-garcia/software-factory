// Reúne lo que el revisor puede leer: lo mismo que el implementador y, si la tarea viene de una especificación, ella y su plan.
import type { ClienteGitHub, Issue } from '../lib/github.js';
import { leerPlanAprobado } from '../lib/plan.js';
import { ramaDeTarea } from '../lib/publicacion.js';
import { type Tarea, componerPrompt } from '../lib/roles.js';
import { leerTarea, situacionIndice } from '../lib/tareas.js';
import { crearPermisoDe, puedeEscribir } from './permisos-io.js';
import { reunirTarea } from './tarea-io.js';

export const SIN_MARCADOR = 'la tarea la creó la factory y su marcador no se puede leer, así que no se sabe de qué especificación viene. '
  + 'El marcador tiene que ser la última línea del issue, y estar una sola vez: si añadiste algo, ponlo antes';

const REPETIR = 'Cuando esté corregido, sustituye esta etiqueta por `factory:en-revision`';

/** Un issue, o null si no existe. Que GitHub no responda no es lo mismo: entonces lanza. */
async function leerSiEsta(gh: ClienteGitHub, numero: number): Promise<Issue | null> {
  try {
    return await gh.leerIssue(numero);
  } catch (e) {
    const { status } = e as { status?: number };
    if (status === 404 || status === 410) return null;
    throw e;
  }
}

/**
 * La tarea para el revisor o, si no se puede revisar, el motivo: es texto fijo y dice qué hacer. Revisar sin la especificación o
 * sin el plan que le corresponden sería aprobar contra otra cosa. La tarea que escribió una persona no los tiene y se revisa igual.
 * `instrucciones` son las del rol: con ellas se comprueba que todo cabe en el prompt antes de gastar cupo.
 */
export async function reunirRevision(gh: ClienteGitHub, p: { issue: number; etiqueta: string; appLogin: string; instrucciones: string }):
  Promise<{ tarea: Tarea } | { impedimento: string }> {
  const tarea = await reunirTarea(gh, p);
  const impedir = (motivo: string) => ({ impedimento: `${motivo}. ${REPETIR}` });

  const rama = ramaDeTarea(p.issue);
  const pr = await gh.buscarPr(rama);
  if (pr === null) {
    return impedir(`no hay ningún PR abierto de la rama \`${rama}\` que revisar. Reábrelo o, para que se abra otro, pon \`factory:implementar\``);
  }

  // El diff que se revisa es contra main.
  if ((await gh.leerPr(pr)).base !== 'main') return impedir(`el PR de la rama \`${rama}\` no va a \`main\``);

  const issue = await gh.leerIssue(p.issue);
  const ref = leerTarea(issue, p.appLogin);
  // Sin marcador legible no es una tarea de una persona: es una de la factory que no se sabe de qué especificación viene.
  if (!ref && issue.autor === p.appLogin) return impedir(SIN_MARCADOR);
  if (ref) {
    const { especificacion: numero, orden } = ref;
    const especificacion = await leerSiEsta(gh, numero);
    if (!especificacion || especificacion.esPr || !puedeEscribir(await crearPermisoDe(gh, p.appLogin)(especificacion.autor))) {
      return impedir(`no se puede leer la especificación #${numero}: no existe o su autor no tiene permiso de escritura`);
    }
    const comentarios = await gh.leerComentarios(numero);
    const situacion = situacionIndice(comentarios, p.appLogin);
    const suya = situacion.tipo === 'vigente' && situacion.indice.some(t => t.numero === p.issue && t.orden === orden);
    const plan = suya ? leerPlanAprobado(comentarios, p.appLogin) : null;
    if (!plan) {
      return impedir(`la tarea no es del plan vigente de la especificación #${numero}, o el plan o el índice de tareas se editaron o se borraron`);
    }
    tarea.especificacion = { numero, titulo: especificacion.titulo, cuerpo: especificacion.cuerpo };
    tarea.plan = plan;
  }

  try {
    componerPrompt(p.instrucciones, tarea);
  } catch {
    return impedir('la tarea, la especificación, el plan y la última revisión no caben juntos en un prompt. Acorta la especificación o divide la tarea');
  }
  return { tarea };
}
