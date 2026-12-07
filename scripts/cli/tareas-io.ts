// Crea las tareas de un plan aprobado y libera la que toca. Recibe el cliente, para poder probarlo con uno falso.
import type { ClienteGitHub } from '../lib/github.js';
import { leerPlanAprobado } from '../lib/plan.js';
import {
  type RefTarea, type TareaPrevista, especificacionCompleta, estadoDeTarea, fueraDeTurno, leerIndiceTareas, leerTarea,
  planificarTareas, primeraSinHacer, renderizarIndiceTareas, siguienteTarea, situacionIndice,
} from '../lib/tareas.js';
import type { Resultado } from '../lib/tipos.js';
import { validarAppLogin } from './permisos-io.js';
import { leerSiSigue, pasarA } from './publicar-io.js';

const EN_CURSO = 'factory:en-curso';
const BLOQUEADA = 'factory:bloqueada';
const PENDIENTE = 'factory:pendiente';
const IMPLEMENTAR = 'factory:implementar';
const HECHA = 'factory:hecha';

/** El estado de cada tarea del índice. Falta el de la que no es una tarea de la especificación o no tiene un estado claro. */
export async function leerEstadosTareas(gh: ClienteGitHub, indice: RefTarea[], especificacion: number, appLogin: string):
  Promise<Record<number, string>> {
  const estados: Record<number, string> = {};
  for (const ref of indice) {
    const estado = estadoDeTarea(await gh.leerIssue(ref.numero), ref, especificacion, appLogin);
    if (estado !== null) estados[ref.numero] = estado;
  }
  return estados;
}

/** Qué pasó al liberar. El verificador (Tarea 17) puede bloquear la especificación si queda atascada. */
export type Liberacion =
  | { tipo: 'liberada'; numero: number }
  /** La que toca ya está en marcha o espera a una persona, con su estado a la vista. */
  | { tipo: 'nada' }
  | { tipo: 'completa' }
  /** La especificación ya no está en curso: lo decidió una persona. */
  | { tipo: 'detenida'; estado: string }
  /** No se puede saber cuál toca. */
  | { tipo: 'atascada'; motivo: string };

/** Como liberarSiguiente, pero dice por qué no se liberó ninguna. */
export async function liberar(gh: ClienteGitHub, especificacion: number, appLogin: string): Promise<Liberacion> {
  validarAppLogin(appLogin);
  const situacion = situacionIndice(await gh.leerComentarios(especificacion), appLogin);
  if (situacion.tipo !== 'vigente') return { tipo: 'atascada', motivo: 'no hay un índice de tareas que valga, y sin él no se sabe cuál toca' };
  const { indice } = situacion;
  const estados = await leerEstadosTareas(gh, indice, especificacion, appLogin);
  const numero = siguienteTarea(indice, estados);

  // Justo antes de liberar: leer las tareas lleva un tiempo.
  const { estado, sigue } = await leerSiSigue(gh, especificacion, EN_CURSO);
  if (!sigue) return { tipo: 'detenida', estado: estado ?? 'sin estado' };

  if (especificacionCompleta(indice, estados)) return { tipo: 'completa' };
  const primera = primeraSinHacer(indice, estados)!;
  const atascada: Liberacion = {
    tipo: 'atascada',
    motivo: `la tarea #${primera} está cerrada sin hacer, no tiene un único estado o no es de esta especificación: deja `
      + '`factory:pendiente` como su única etiqueta de estado y reábrela si está cerrada. Si ya no hace falta, deja `factory:hecha` como su única etiqueta de estado',
  };
  if (numero === null) {
    const otras = fueraDeTurno(indice, estados);
    if (estados[primera] !== PENDIENTE || otras.length === 0) return estados[primera] ? { tipo: 'nada' } : atascada;
    const motivo = `le toca a #${primera}, pero no están pendientes ni hechas: ${otras.map(n => `#${n}`).join(', ')}. Van de una en una`;
    return { tipo: 'atascada', motivo };
  }
  const orden = indice.find(t => t.numero === numero)!.orden;
  const final = await pasarA(gh, numero, {
    de: PENDIENTE, a: IMPLEMENTAR, motivo: `le toca: es la tarea ${orden} de ${indice.length} de #${especificacion}`,
  });
  if (final === IMPLEMENTAR) return { tipo: 'liberada', numero };
  // Una persona la cambió justo antes: se vuelve a mirar. Si la cerró, no está en marcha y nadie lo vería.
  const ahora = estadoDeTarea(await gh.leerIssue(numero), { numero, orden }, especificacion, appLogin);
  if (ahora === HECHA) return liberar(gh, especificacion, appLogin);
  return ahora === null || ahora === PENDIENTE ? atascada : { tipo: 'nada' };
}

/**
 * Pasa a factory:implementar la tarea que toca y devuelve su número, o null si no hay ninguna o no se puede saber.
 * Solo con la especificación en curso y su índice publicado. Llamarla dos veces no hace nada la segunda.
 */
export async function liberarSiguiente(gh: ClienteGitHub, especificacion: number, appLogin: string): Promise<number | null> {
  const r = await liberar(gh, especificacion, appLogin);
  return r.tipo === 'liberada' ? r.numero : null;
}

type Desenlace = { estado: string; resultado: Resultado; motivo: string };

const VOLVER = 'deja `factory:plan-aprobado` como su única etiqueta de estado';
const REINTENTAR = `y ${VOLVER}`;

/** Crea las que faltan. Devuelve el índice, o el estado de la especificación si una persona la cambió a mitad. */
async function crearIssues(gh: ClienteGitHub, p: { especificacion: number; etiqueta: string; tareas: TareaPrevista[] }):
  Promise<{ indice: RefTarea[] } | { estado: string | null }> {
  const indice: RefTarea[] = [];
  for (const { orden, numero, titulo, cuerpo } of p.tareas) {
    const { sigue, estado } = await leerSiSigue(gh, p.especificacion, p.etiqueta);
    if (!sigue) return { estado };
    indice.push({ orden, numero: numero ?? await gh.crearIssue({ titulo, cuerpo, etiquetas: [PENDIENTE] }) });
  }
  return { indice };
}

/**
 * Crea las tareas del plan aprobado, publica el índice, pasa la especificación a en curso y libera la primera, en ese orden.
 * Se puede relanzar en cualquier punto: si el índice ya está, no crea nada, y si no, aprovecha las tareas que encuentre.
 */
export async function crearTareas(gh: ClienteGitHub, p: { especificacion: number; etiqueta: string; appLogin: string }): Promise<Desenlace> {
  const { especificacion, etiqueta, appLogin } = p;
  validarAppLogin(appLogin);
  const cambioDeManos = (estado: string | null): Desenlace =>
    ({ estado: estado ?? 'sin estado', resultado: 'bloqueada', motivo: 'la especificación cambió: no se sigue' });
  const bloquear = async (de: string, motivo: string): Promise<Desenlace> =>
    ({ estado: await pasarA(gh, especificacion, { de, a: BLOQUEADA, motivo }), resultado: 'bloqueada', motivo });

  const antes = await leerSiSigue(gh, especificacion, etiqueta);
  if (!antes.sigue) return cambioDeManos(antes.estado);

  if (leerTarea(antes.issue, appLogin)) {
    return bloquear(etiqueta, 'este issue es una tarea y no una especificación: no tiene un plan que aprobar. Devuélvele su estado de tarea');
  }

  const comentarios = await gh.leerComentarios(especificacion);
  const situacion = situacionIndice(comentarios, appLogin);
  if (situacion.tipo === 'ilegible') {
    return bloquear(etiqueta, `el comentario con el índice de tareas se editó y ya no vale. Bórralo ${REINTENTAR}`);
  }
  if (situacion.tipo === 'ninguno') {
    // Hay un índice, pero es anterior al último plan.
    const seguir = leerIndiceTareas(comentarios, appLogin)
      ? '. Para seguir con las tareas que ya había, borra los comentarios del plan posteriores a su índice ' + REINTENTAR : '';
    const plan = leerPlanAprobado(comentarios, appLogin);
    if (!plan) {
      return bloquear(etiqueta, 'no hay ningún plan que se pueda aprobar: no llegó a proponerse, se rechazó, se editó o se borró. '
        + `Para pedir otro, deja \`factory:lista\` como su única etiqueta de estado${seguir}`);
    }
    const prevision = planificarTareas(plan, especificacion, await gh.listarIssues(), appLogin);
    if (prevision.accion === 'bloquear') return bloquear(etiqueta, prevision.motivo + seguir);

    const creadas = await crearIssues(gh, { especificacion, etiqueta, tareas: prevision.tareas });
    if ('estado' in creadas) return cambioDeManos(creadas.estado);
    const { sigue, estado } = await leerSiSigue(gh, especificacion, etiqueta);
    if (!sigue) return cambioDeManos(estado);
    await gh.comentar(especificacion, renderizarIndiceTareas(creadas.indice));
  }

  try {
    const estado = await pasarA(gh, especificacion, { de: etiqueta, a: EN_CURSO, motivo: 'sus tareas están creadas' });
    if (estado !== EN_CURSO) return cambioDeManos(estado);
    const r = await liberar(gh, especificacion, appLogin);
    if (r.tipo === 'detenida') return cambioDeManos(r.estado);
    if (r.tipo === 'atascada') return await bloquear(EN_CURSO, `${r.motivo}. Cuando esté corregido, ${VOLVER}`);
    if (r.tipo === 'completa') {
      return await bloquear(EN_CURSO, 'todas sus tareas están hechas: no queda nada por liberar. Si está terminada, '
        + 'deja `factory:hecha` como su única etiqueta de estado y ciérrala. Para repetir una tarea, reábrela y '
        + `deja \`factory:pendiente\` como su única etiqueta de estado; después, en esta especificación, ${VOLVER}`);
    }
    const motivo = r.tipo === 'liberada' ? `tareas creadas; le toca a #${r.numero}` : 'la tarea que toca ya está en marcha o espera a una persona';
    return { estado: EN_CURSO, resultado: 'termino', motivo };
  } catch (e) {
    // En curso y sin ninguna tarea liberada se quedaría parada sin que nadie lo viera.
    const frenar = () => pasarA(gh, especificacion, { de: EN_CURSO, a: BLOQUEADA, motivo: `falló al liberar la primera tarea. Revísalo ${REINTENTAR}` });
    await frenar().catch(frenar).catch(() => console.log(`- #${especificacion}: no se pudo bloquear tras el fallo`));
    throw e;
  }
}
