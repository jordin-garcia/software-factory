// La reconciliación: lo que la factory hace sola cada media hora, sin que ningún evento de una tarea la lance. También la lanza a mano
// `encender`. Recibe el cliente y la verificación, para poder probarla con unos falsos. No gasta cupo por sí misma: lo gasta el rol que se relanza al cambiar la etiqueta.
import { ETIQUETAS, leerEstado, leerUltimaTransicion } from '../lib/estados.js';
import type { ClienteGitHub, Issue } from '../lib/github.js';
import type { Permiso } from '../lib/tipos.js';
import { consumeCupo, planificarBloqueo } from '../lib/guardia.js';
import { ramaAtendida } from '../lib/puerta.js';
import {
  type AccionReconciliacion, MOTIVO_PAUSA_REINTENTO, comentarioReintento, contarPausas, contarReintentos, decidirReconciliacion,
  fechaEntrada,
} from '../lib/reconciliar.js';
import { crearPermisoDe, puedeEscribir, validarAppLogin } from './permisos-io.js';
import { leerSiSigue, pasarA } from './publicar-io.js';
import { seguirColaDe } from './verificador-io.js';

const EN_PAUSA = 'factory:en-pausa';
const EN_CURSO = 'factory:en-curso';
const ESPERANDO = 'factory:esperando-aprobacion';
const FUSIONADA = 'factory:fusionada';
const BLOQUEADA = 'factory:bloqueada';
const PLAN_APROBADO = 'factory:plan-aprobado';
const NOMBRES = new Set(ETIQUETAS.map(e => e.nombre));
const CAMBIO = { hecho: 'nada', motivo: 'el issue cambió: no se toca' } as const;

/** Los estados en los que hace falta leer los comentarios para decidir. Los demás esperan a una persona o ya terminaron. */
const A_MIRAR = new Set([EN_PAUSA, ESPERANDO, 'factory:lista', PLAN_APROBADO, 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos', FUSIONADA]);

/** Lo que arranca un rol con agente: el suyo, o el implementador de la tarea que libera crear-tareas. */
const arranca = (estado: string) => consumeCupo(estado) || estado === PLAN_APROBADO;

export interface EntradaReconciliar {
  repo: string; appLogin: string; ahora: Date; horasLimite: number;
  /** La factory está activa y dentro de su horario. */
  puedeEjecutar: boolean;
  /** El flujo de la factory en el proyecto, y la ejecución de la reconciliación, que no cuenta como otra en marcha. */
  flujo: string; ejecucionPropia: number;
  /**
   * Vuelve a verificar main tras el PR fusionado de una tarea. Lo da el envoltorio: lleva la red, el reloj y el registro.
   * Devuelve null si lo verificó, o por qué ese PR no es asunto del verificador (no lo abrió la aplicación, no fue a main...).
   */
  verificar: (p: { issue: number; pr: number }) => Promise<string | null>;
}

export type Hecho = AccionReconciliacion | 'liberar' | 'completar' | 'aplazar' | 'fallo';
export interface Reconciliacion {
  /** Lo que se hizo con cada issue, salvo los que no necesitaban nada. Los motivos son texto fijo o estados, nunca texto del issue. */
  hechos: { issue: number; hecho: Hecho; motivo: string }[];
  /** Las cabezas de los PR abiertos que atiende la puerta, para volver a evaluarlos. */
  cabezas: string[];
}

type Resultado = { hecho: Hecho; motivo: string } | null;
/** Una verificación que espera al final: puede tardar 15 minutos, y lo demás se decidiría con datos viejos. */
type Pendiente = { issue: number; hacer: () => Promise<Resultado> };

/** Lo que se comparte entre los issues de una ejecución. */
interface Contexto {
  gh: ClienteGitHub; p: EntradaReconciliar;
  /** Arranques que quedan: uno por ejecución, y ninguno si había otra ejecución de la factory en cola o en curso. */
  arranques: number; porQueNo: string;
  verificacion: Pendiente | null;
  permisoDe: (login: string) => Promise<Permiso>;
}

/**
 * Reintenta lo que se quedó parado, reanuda lo que estaba en pausa, bloquea lo que no tiene arreglo y libera las tareas que tocan.
 * Como mucho un arranque por ejecución (reanudar o reintentar un rol, liberar una tarea o verificar con la factory en marcha), y como
 * mucho una verificación, que va al final. Un fallo en un issue no para los demás: se cuenta y se sigue.
 */
export async function reconciliar(gh: ClienteGitHub, p: EntradaReconciliar): Promise<Reconciliacion> {
  validarAppLogin(p.appLogin);
  const hechos: Reconciliacion['hechos'] = [];
  const ctx: Contexto = { gh, p, arranques: 1, porQueNo: 'ya se arrancó un rol en esta reconciliación', verificacion: null, permisoDe: crearPermisoDe(gh, p.appLogin) };

  // Antes de escribir nada: cada cambio de etiqueta lanza una ejecución. Con otra en cola, un arranque le quitaría el sitio en la cola
  // del agente. Con la factory parada no hace falta mirar: lo que se lance lo pausa la guardia.
  if (p.puedeEjecutar && (await gh.listarEjecucionesActivas(p.flujo)).some(id => id !== p.ejecucionPropia)) {
    ctx.arranques = 0;
    ctx.porQueNo = 'hay otra ejecución de la factory en cola o en curso';
  }

  const issues = (await gh.listarIssues())
    .filter(i => i.abierto && !i.esPr && i.etiquetas.some(e => NOMBRES.has(e)))
    .sort((a, b) => a.numero - b.numero);
  const intentar = async (numero: number, hacer: () => Promise<Resultado>) => {
    try {
      const r = await hacer();
      if (r) hechos.push({ issue: numero, ...r });
    } catch (e) {
      // Solo el mensaje: un error de Octokit lleva la petición entera.
      hechos.push({ issue: numero, hecho: 'fallo', motivo: e instanceof Error ? e.message : 'error desconocido' });
    }
  };
  for (const issue of issues) await intentar(issue.numero, () => atender(ctx, issue));
  const { verificacion } = ctx;
  if (verificacion) await intentar(verificacion.issue, verificacion.hacer);
  // En orden de número, también la verificación, que se hizo al final.
  hechos.sort((a, b) => a.issue - b.issue);

  const cabezas = new Set((await gh.listarPrAbiertos())
    .filter(pr => pr.repo.toLowerCase() === p.repo.toLowerCase() && ramaAtendida(pr.rama) !== null && /^[0-9a-f]{40}$/.test(pr.sha))
    .map(pr => pr.sha));
  return { hechos, cabezas: [...cabezas] };
}

/** Si queda arranque, lo gasta y devuelve null; si no, el aplazamiento. */
function gastarArranque(ctx: Contexto): Resultado {
  if (ctx.arranques < 1) return { hecho: 'aplazar', motivo: ctx.porQueNo };
  ctx.arranques--;
  return null;
}

/** Hace algo que arranca un rol si `arranca`: gasta el arranque antes, y lo devuelve si al final no se tocó porque el issue cambió. */
async function conArranque(ctx: Contexto, arranca: boolean, hacer: () => Promise<Resultado>): Promise<Resultado> {
  if (!arranca) return hacer();
  const aplazado = gastarArranque(ctx);
  if (aplazado) return aplazado;
  const r = await hacer();
  if (r === CAMBIO) ctx.arranques++;
  return r;
}

/** Sigue en su estado y nadie lo tocó desde que se listó. */
async function sigueIgual(gh: ClienteGitHub, issue: Issue, estado: string): Promise<boolean> {
  const ahora = await leerSiSigue(gh, issue.numero, estado);
  return ahora.sigue && ahora.issue.actualizado === issue.actualizado;
}

async function atender(ctx: Contexto, issue: Issue): Promise<Resultado> {
  const { gh, p } = ctx;
  const { estado, conflicto } = leerEstado(issue.etiquetas);
  if (!conflicto && estado === EN_CURSO) return atenderEspecificacion(ctx, issue.numero);
  if (!conflicto && !A_MIRAR.has(estado ?? '')) return null;

  const comentarios = await gh.leerComentarios(issue.numero);
  const prFusionado = !conflicto && (estado === ESPERANDO || estado === FUSIONADA) ? await gh.leerPrFusionado(`factory/tarea-${issue.numero}`) : null;
  const ultimaTransicion = leerUltimaTransicion(comentarios, p.appLogin);
  const decision = decidirReconciliacion({
    issue: {
      numero: issue.numero, etiquetas: issue.etiquetas, ultimaActividad: issue.actualizado ?? '', prFusionado: prFusionado?.fecha ?? null,
      reintentos: estado ? contarReintentos(comentarios, p.appLogin, estado) : 0,
      entradaEstado: estado ? fechaEntrada(comentarios, p.appLogin, estado) : null,
      pausas: estado === EN_PAUSA && ultimaTransicion?.a === EN_PAUSA ? contarPausas(comentarios, p.appLogin, ultimaTransicion.de) : 0,
    },
    ultimaTransicion, ahora: p.ahora, horasLimite: p.horasLimite, puedeEjecutar: p.puedeEjecutar,
  });
  const { motivo } = decision;

  switch (decision.accion) {
    case 'nada': return null;
    case 'bloquear':
      if (decision.estado === null) return bloquearConflicto(gh, issue.numero, motivo);
      return cambiado(await pasarA(gh, issue.numero, { de: decision.estado, a: BLOQUEADA, motivo }), BLOQUEADA, 'bloquear', motivo);
    case 'reanudar': {
      const a = decision.estado!;
      return conArranque(ctx, p.puedeEjecutar && arranca(a), async () =>
        cambiado(await pasarA(gh, issue.numero, { de: EN_PAUSA, a, motivo: `se reanuda: ${motivo}` }), a, 'reanudar', motivo));
    }
    case 'reintentar': {
      const x = decision.estado!;
      // La guardia no deja arrancar un rol a quien no tiene escritura. Al reintentar, la etiqueta la pone la aplicación: se mira antes
      // quién la puso, para no convertir en una ejecución lo que la guardia ignoró.
      const sinPermiso = await sinPermisoDeEscritura(ctx, issue.numero, x);
      if (sinPermiso) return cambiado(await pasarA(gh, issue.numero, { de: x, a: BLOQUEADA, motivo: sinPermiso }), BLOQUEADA, 'bloquear', sinPermiso);
      if (x === FUSIONADA || x === ESPERANDO) return reservarVerificacion(ctx, issue, x, prFusionado?.numero ?? null, motivo);
      return conArranque(ctx, p.puedeEjecutar && arranca(x), async () => {
        if (!(await sigueIgual(gh, issue, x))) return CAMBIO;
        // Primero el comentario: si algo falla después, el reintento ya cuenta y la próxima vez se bloquea en lugar de repetir sin fin.
        await gh.comentar(issue.numero, comentarioReintento(x, motivo));
        // Por la pausa, con un cambio de etiquetas cada vez: si muere a mitad, queda en pausa y se reanuda. Poner la misma etiqueta no lanza nada.
        const pausa = await pasarA(gh, issue.numero, { de: x, a: EN_PAUSA, motivo: MOTIVO_PAUSA_REINTENTO });
        if (pausa !== EN_PAUSA) return CAMBIO;
        return cambiado(await pasarA(gh, issue.numero, { de: EN_PAUSA, a: x, motivo: `se reintenta: ${motivo}` }), x, 'reintentar', motivo);
      });
    }
  }
}

const cambiado = (final: string, a: string, hecho: Hecho, motivo: string): Resultado => (final === a ? { hecho, motivo } : CAMBIO);

/** Por qué no se reintenta, si la etiqueta del estado no la puso la aplicación ni nadie con escritura. */
async function sinPermisoDeEscritura(ctx: Contexto, numero: number, estado: string): Promise<string | null> {
  const fecha = (v: { fecha: string }) => (Number.isNaN(Date.parse(v.fecha)) ? -Infinity : Date.parse(v.fecha));
  const ultima = (await ctx.gh.vecesPuesta(numero, estado)).reduce<{ fecha: string; actor: string } | null>(
    (max, v) => (max === null || fecha(v) > fecha(max) ? v : max), null);
  if (ultima !== null && puedeEscribir(await ctx.permisoDe(ultima.actor))) return null;
  return `la etiqueta \`${estado}\` no la puso la factory ni nadie con permiso de escritura, así que no se reintenta. `
    + `Revísalo y, si debe seguir, deja \`${estado}\` como su única etiqueta de estado`;
}

/** Con dos estados no hay un único origen: como la guardia, deja solo factory:bloqueada. Se relee: lo listado puede ser viejo. */
async function bloquearConflicto(gh: ClienteGitHub, numero: number, motivo: string): Promise<Resultado> {
  const issue = await gh.leerIssue(numero);
  if (!issue.abierto || !leerEstado(issue.etiquetas).conflicto) return CAMBIO;
  const estados = issue.etiquetas.filter(e => NOMBRES.has(e));
  const plan = planificarBloqueo(issue.etiquetas, estados.find(e => e !== BLOQUEADA) ?? BLOQUEADA, motivo);
  if (!plan) return null;
  await gh.cambiarEtiquetas(numero, { quitar: plan.quitar, poner: plan.poner });
  await gh.comentar(numero, plan.comentario);
  return { hecho: 'bloquear', motivo };
}

/**
 * El cierre del PR es lo que lanza el verificador, no la etiqueta: se lanza otra vez, con su PR, al final. Con la factory en marcha
 * cuenta como arranque: si main está sana, libera la tarea siguiente.
 */
async function reservarVerificacion(ctx: Contexto, issue: Issue, estado: string, pr: number | null, motivo: string): Promise<Resultado> {
  const { gh, p } = ctx;
  const numero = issue.numero;
  if (pr === null) {
    const porque = `está en \`${estado}\`, pero no se encuentra el PR fusionado de su rama \`factory/tarea-${numero}\`. Revísalo y deja como su `
      + 'única etiqueta de estado la que le corresponda';
    return cambiado(await pasarA(gh, numero, { de: estado, a: BLOQUEADA, motivo: porque }), BLOQUEADA, 'bloquear', porque);
  }
  if (ctx.verificacion) return { hecho: 'aplazar', motivo: 'ya se verifica otra tarea en esta reconciliación' };
  // El arranque se gasta ya: verificar va al final, y para entonces los demás ya lo habrían usado.
  if (p.puedeEjecutar) {
    const aplazado = gastarArranque(ctx);
    if (aplazado) return aplazado;
  }
  ctx.verificacion = {
    issue: numero,
    hacer: async () => {
      if (!(await sigueIgual(gh, issue, estado))) return CAMBIO;
      await gh.comentar(numero, comentarioReintento(estado, `${motivo}: se vuelve a verificar el PR #${pr}`));
      const ignorado = await p.verificar({ issue: numero, pr });
      if (ignorado !== null) {
        // Sin verificar, nadie la dará por hecha: que lo decida una persona.
        const porque = `su PR #${pr} no se puede verificar: ${ignorado}. Revísalo y deja como su única etiqueta de estado la que le corresponda`;
        return cambiado(await pasarA(gh, numero, { de: estado, a: BLOQUEADA, motivo: porque }), BLOQUEADA, 'bloquear', porque);
      }
      return { hecho: 'reintentar', motivo: `${motivo}: se volvió a verificar el PR #${pr}` };
    },
  };
  return null;
}

/** Una especificación en curso: libera la tarea que toca, o la completa. Liberar se puede llamar varias veces. */
async function atenderEspecificacion(ctx: Contexto, numero: number): Promise<Resultado> {
  // Liberar arranca el implementador: solo si puede trabajar y queda arranque en esta reconciliación.
  if (!ctx.p.puedeEjecutar || ctx.arranques < 1) return null;
  // Se gasta antes: si falla después de poner la etiqueta, el implementador pudo arrancar. Se devuelve si no liberó nada. Si falla
  // antes de ponerla, se pierde a propósito: no se sabe hasta dónde llegó, y lo peor es que otro issue espere a la vuelta siguiente.
  ctx.arranques--;
  const r = await seguirColaDe(ctx.gh, numero, ctx.p.appLogin);
  if (r.tipo !== 'liberada') ctx.arranques++;
  if (!r.escrito) return null;
  if (r.tipo === 'liberada') return { hecho: 'liberar', motivo: r.motivo };
  if (r.tipo === 'completa') return { hecho: 'completar', motivo: r.motivo };
  return r.tipo === 'atascada' ? { hecho: 'bloquear', motivo: r.motivo } : null;
}
