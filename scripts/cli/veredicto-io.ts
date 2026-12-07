// Publica el veredicto del revisor. Recibe el cliente, para poder probarlo con uno falso.
import { comentarioTransicion, marcadoresTransicion } from '../lib/estados.js';
import type { ClienteGitHub, Issue } from '../lib/github.js';
import { propiosEnOrden } from '../lib/plan.js';
import { type Ejecucion, desenlace, ramaDeTarea } from '../lib/publicacion.js';
import type { RevisionExterna } from '../lib/revisor-externo/tipos.js';
import { componerPrompt } from '../lib/roles.js';
import { leerTarea, textoTarea } from '../lib/tareas.js';
import type { Comentario, Resultado } from '../lib/tipos.js';
import {
  CONTEXTO_REVISOR, type DecisionVeredicto, comentarioRevision, contarRondasAutomaticas, decidirTrasVeredicto, decidirVeredicto,
  descripcionEstado, motivoTrasVeredicto, textoRevision,
} from '../lib/veredicto.js';
import { crearPermisoDe, puedeEscribir } from './permisos-io.js';
import { MOTIVO_INTERRUMPIDO, cambioDeManos, leerSiSigue, pasarA, resultadoDe } from './publicar-io.js';
import { SIN_MARCADOR } from './revision-io.js';

/** Lo que el revisor añade a su entrada del registro. Sin un veredicto aplicado, todo null. */
export interface DatosRevisor { veredicto: 'aprobado' | 'cambios' | null; ronda: number | null; revisorExterno: string | null }
export const SIN_VEREDICTO: DatosRevisor = { veredicto: null, ronda: null, revisorExterno: null };

type Desenlace = { estado: string; resultado: Resultado; motivo: string; datos: DatosRevisor };

const BLOQUEADA = 'factory:bloqueada';
const CAMBIOS = 'factory:cambios-pedidos';
const REPETIR = 'Para repetir la revisión, sustituye esta etiqueta por `factory:en-revision`';

// GitHub da las fechas en segundos, y el reloj del runner puede no ir igual. La etiqueta que lanzó la revisión se puso bastante antes
// de reunir la tarea: el trabajo de la guardia tarda más que esto en instalar sus dependencias.
const MARGEN_MS = 2_000;

const esCommit = (sha: string) => /^[0-9a-f]{40}$/.test(sha);

/** Si el veredicto se puede aplicar ahora mismo y, si no, por qué. */
type Vigencia =
  | { tipo: 'vigente'; issue: Issue; pr: number }
  /** Una persona cambió o cerró el issue: su decisión manda. */
  | { tipo: 'cambio'; estado: string | null }
  /** La etiqueta se volvió a poner después: responde la revisión nueva. */
  | { tipo: 'relevada' }
  | { tipo: 'bloquear'; motivo: string };

export async function publicarVeredicto(gh: ClienteGitHub, p: {
  issue: number; etiqueta: string; ejecucion: Ejecucion<unknown> | null;
  /** El trabajo de agente se canceló: a mano, o porque otro le quitó el sitio en la cola. */
  cancelado: boolean;
  /** El commit que leyó el agente. Vacío si no llegó a elegirlo. */
  sha: string;
  /** Cuándo reunió la guardia lo que leyó el agente. Vacío si no llegó a hacerlo. */
  momento: string;
  externo: RevisionExterna; maxRondas: number; appLogin: string;
  /** Las del rol: con ellas se comprueba que la revisión le va a caber en el prompt. */
  instruccionesImplementador: string;
}): Promise<Desenlace> {
  const permisoDe = crearPermisoDe(gh, p.appLogin);
  const { ejecucion, etiqueta } = p;
  const { resultado, interrumpido } = resultadoDe(ejecucion, p.cancelado);
  const rama = ramaDeTarea(p.issue);

  const sinTocar = (estado: string | null): Desenlace => ({ ...cambioDeManos(estado, resultado), datos: SIN_VEREDICTO });
  const relevada: Desenlace = {
    ...sinTocar(etiqueta), motivo: 'la tarea volvió a revisión después de empezar esta: responde la nueva',
  };

  /**
   * Si alguien volvió a poner la etiqueta después de reunir la tarea, o null si no se puede saber. Solo cuenta quien puede pedir una
   * revisión: con los demás, la guardia no arranca otra y nadie respondería.
   */
  async function relevo(): Promise<boolean | null> {
    const veces = (await gh.vecesPuesta(p.issue, etiqueta)).map(v => ({ ...v, instante: Date.parse(v.fecha) }));
    const reunida = Date.parse(p.momento);
    if (veces.length === 0 || Number.isNaN(reunida) || veces.some(v => Number.isNaN(v.instante))) return null;
    for (const v of veces.filter(x => x.instante > reunida - MARGEN_MS)) {
      if (puedeEscribir(await permisoDe(v.actor))) return true;
    }
    return false;
  }

  async function comprobar(prPrevio: number | null): Promise<Vigencia> {
    const { issue, estado, sigue } = await leerSiSigue(gh, p.issue, etiqueta);
    if (!sigue) return { tipo: 'cambio', estado };
    const relevado = await relevo();
    if (relevado) return { tipo: 'relevada' };
    if (relevado === null) return { tipo: 'bloquear', motivo: 'no se puede saber si esta revisión es la última que se pidió' };
    if (!esCommit(p.sha)) return { tipo: 'bloquear', motivo: 'no se sabe qué commit se revisó' };
    const pr = await gh.buscarPr(rama);
    if (pr === null) {
      const motivo = `no hay ningún PR abierto de la rama \`${rama}\`. Si se fusionó, sustituye esta etiqueta por \`factory:fusionada\`. `
        + 'Si se cerró, reábrelo y deja `factory:en-revision` como única etiqueta de estado de la tarea, o deja `factory:implementar` para que se abra otro';
      return { tipo: 'bloquear', motivo };
    }
    const { sha, base } = await gh.leerPr(pr);
    if (sha !== p.sha || base !== 'main' || (prPrevio !== null && pr !== prPrevio)) {
      return { tipo: 'bloquear', motivo: 'la rama o el PR cambiaron mientras se revisaba, y el veredicto vale para un solo commit' };
    }
    return { tipo: 'vigente', issue, pr };
  }

  const marcar = (sha: string, estado: 'pending' | 'error', descripcion: string) =>
    gh.publicarEstado({ sha, contexto: CONTEXTO_REVISOR, estado, descripcion });

  /** Un success de antes no puede seguir a la vista si esta revisión acabó sin veredicto. No impide responder en el issue. */
  async function quitarVeredicto(estado: 'pending' | 'error', descripcion: string): Promise<void> {
    try {
      const pr = esCommit(p.sha) ? null : await gh.buscarPr(rama);
      const sha = esCommit(p.sha) ? p.sha : pr === null ? null : (await gh.leerPr(pr)).sha;
      if (sha !== null) await marcar(sha, estado, descripcion);
    } catch {
      console.log(`- #${p.issue}: no se pudo marcar el commit`);
    }
  }

  async function terminar(accion: 'bloquear' | 'pausar', motivo: string): Promise<Desenlace> {
    const final = desenlace(accion, resultado);
    if (accion === 'pausar') await quitarVeredicto('pending', 'La revisión está en pausa');
    else await quitarVeredicto('error', 'La revisión acabó sin veredicto');
    const conAviso = ejecucion?.aviso ? `${motivo}. ${ejecucion.aviso}` : motivo;
    const estado = await pasarA(gh, p.issue, { de: etiqueta, a: final.estado, motivo: accion === 'bloquear' ? `${conAviso}. ${REPETIR}` : conAviso });
    return { ...final, estado, motivo, datos: SIN_VEREDICTO };
  }

  /** Lo que se hace cuando el veredicto no se puede aplicar. */
  async function rendirse(v: Exclude<Vigencia, { tipo: 'vigente' }>): Promise<Desenlace> {
    if (v.tipo === 'cambio') return sinTocar(v.estado);
    return v.tipo === 'relevada' ? relevada : terminar('bloquear', v.motivo);
  }

  const antes = await leerSiSigue(gh, p.issue, etiqueta);
  if (!antes.sigue) return sinTocar(antes.estado);
  if (await relevo()) return relevada;

  const decision: DecisionVeredicto = interrumpido
    ? { accion: 'pausar', motivo: MOTIVO_INTERRUMPIDO }
    : decidirVeredicto(resultado, ejecucion?.salida);
  if (decision.accion !== 'publicar') return terminar(decision.accion, decision.motivo);
  const { veredicto } = decision;

  const primera = await comprobar(null);
  if (primera.tipo !== 'vigente') return rendirse(primera);
  const { pr } = primera;
  // Entre reunir la tarea y publicar, alguien pudo estropear el marcador: entonces no se sabe contra qué se revisó.
  const tarea = leerTarea(primera.issue, p.appLogin);
  if (!tarea && primera.issue.autor === p.appLogin) return terminar('bloquear', SIN_MARCADOR);

  const previos = await gh.leerComentarios(p.issue);
  const rondas = contarRondasAutomaticas(previos, p.appLogin);
  const final = decidirTrasVeredicto(veredicto, rondas, p.maxRondas);

  let comentario: string;
  try {
    comentario = comentarioRevision(veredicto, p.externo, { sha: p.sha, especificacion: tarea?.especificacion ?? null });
  } catch (e) {
    return terminar('bloquear', (e as Error).message);
  }

  // Sin la revisión delante, el implementador gastaría la ronda a ciegas o no arrancaría.
  if (final.estado === CAMBIOS) {
    const { issue } = primera;
    const cuerpo = tarea ? textoTarea(issue.cuerpo) : issue.cuerpo;
    const revision = { autor: p.appLogin, cuerpo: textoRevision(comentario), fija: true as const };
    try {
      componerPrompt(p.instruccionesImplementador, { issue: p.issue, etiqueta: final.estado, titulo: issue.titulo, cuerpo, comentarios: [revision] });
    } catch {
      return terminar('bloquear', 'la tarea y la revisión no caben juntas en lo que lee el implementador. Acorta la tarea o divídela');
    }
  }

  // Si un intento anterior se quedó a medias, la revisión puede estar ya en el PR.
  const igual = (cuerpo: string) => cuerpo.replaceAll('\r\n', '\n').trimEnd() === comentario;
  const publicada = (await gh.leerComentarios(pr)).some(c => c.autor === p.appLogin && igual(c.cuerpo));
  if (!publicada) await gh.comentar(pr, comentario);

  const segunda = await comprobar(pr);
  if (segunda.tipo !== 'vigente') {
    const r = await rendirse(segunda);
    // El commit puede tener un success de antes.
    if (segunda.tipo === 'cambio') await quitarVeredicto('error', 'El veredicto no se aplicó');
    return r;
  }

  const motivo = motivoTrasVeredicto(final.estado, { pr, rondas, maxRondas: p.maxRondas });
  const aplicado: Desenlace = {
    estado: final.estado, resultado: final.estado === BLOQUEADA ? 'bloqueada' : 'termino', motivo,
    datos: { veredicto: veredicto.veredicto, ronda: rondas + 1, revisorExterno: p.externo.comentarios === null ? null : p.externo.nombre },
  };
  const deEsteVeredicto = (comentarios: Comentario[]) => propiosEnOrden(comentarios, p.appLogin)
    .filter(c => marcadoresTransicion(c.cuerpo).some(t => t?.de === etiqueta && t.a === final.estado && t.origen === 'revisor')).length;
  /** Si el último paso llegó a hacerse y solo se perdió la respuesta. */
  const seAplico = async () => (await leerSiSigue(gh, p.issue, final.estado)).sigue
    && deEsteVeredicto(await gh.leerComentarios(p.issue)) > deEsteVeredicto(previos);

  /** Si se llegó a intentar el cambio de estado del issue. Antes de eso, lo que tenga lo puso otro. */
  let cambiando = false;
  const noAplicado = () => marcar(p.sha, 'error', 'El veredicto no se aplicó');
  try {
    await gh.publicarEstado({ sha: p.sha, contexto: CONTEXTO_REVISOR, estado: final.estadoCommit, descripcion: descripcionEstado(veredicto) });
    const tercera = await comprobar(pr);
    if (tercera.tipo !== 'vigente') {
      await noAplicado();
      return await rendirse(tercera);
    }
    cambiando = true;
    const estado = await pasarA(gh, p.issue, { de: etiqueta, a: final.estado, motivo, origen: 'revisor' });
    if (estado !== final.estado) {
      await noAplicado();
      return sinTocar(estado);
    }
    return aplicado;
  } catch (e) {
    if (cambiando && await seAplico().catch(() => false)) return aplicado;
    // Ni un success sin su transición, ni un implementador en marcha con una ronda sin contar.
    const avisar = () => console.log(`- #${p.issue}: no se pudo deshacer la publicación del veredicto`);
    await noAplicado().catch(avisar);
    if (cambiando && final.estado !== BLOQUEADA) {
      const fallo = `falló la publicación de la revisión. ${REPETIR}`;
      await pasarA(gh, p.issue, { de: final.estado, a: BLOQUEADA, motivo: fallo }).catch(avisar);
    } else if (cambiando) {
      await explicarBloqueo().catch(avisar);
    }
    throw e;
  }

  /** La etiqueta llegó a cambiar y su comentario no: sin él, nadie sabría por qué se bloqueó ni qué hacer. */
  async function explicarBloqueo() {
    if (!(await leerSiSigue(gh, p.issue, BLOQUEADA)).sigue) return;
    await gh.comentar(p.issue, comentarioTransicion({ de: etiqueta, a: BLOQUEADA, origen: 'revisor', motivo }));
  }
}

/**
 * Retira el veredicto anterior del commit que se va a revisar. Se hace antes de nada: así, falle lo que falle después, no queda un
 * success de una revisión anterior en una tarea que se volvió a revisar.
 */
export async function retirarVeredicto(gh: ClienteGitHub, issue: number, etiqueta: string): Promise<void> {
  if (!(await leerSiSigue(gh, issue, etiqueta)).sigue) return;
  const pr = await gh.buscarPr(ramaDeTarea(issue));
  if (pr === null) return;
  const { sha } = await gh.leerPr(pr);
  await gh.publicarEstado({ sha, contexto: CONTEXTO_REVISOR, estado: 'pending', descripcion: 'En revisión' });
}
