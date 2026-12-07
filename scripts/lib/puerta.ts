// La puerta de aprobación: decide si un PR puede fusionarse. Es una regla determinista, sin ningún modelo.
// Con la fusión automática activada, un success de más no se puede deshacer: ante la duda, pendiente.
import type { ArchivoCambiado, clasificarDiff } from './clasificador.js';
import { marcadoresTransicion } from './estados.js';
import type { CheckRun, EstadoCommit, PrAbierto, Revision } from './github.js';
import { hacerVisible, propiosEnOrden } from './plan.js';
import { actualizarShaDespachador, fuenteDeCheck, plantillaFactoryYml } from './proyecto.js';
import { recortar } from './publicacion.js';
import { bloqueLiteral } from './tareas.js';
import type { Comentario, Riesgo } from './tipos.js';
import { CONTEXTO_REVISOR } from './veredicto.js';

export const CHECK_APROBACION = 'factory/aprobacion';
export const CHECK_CLASIFICADOR = 'factory/clasificador';
export const ESPERANDO = 'factory:esperando-aprobacion';
export const CAMBIOS = 'factory:cambios-pedidos';

export type Conclusion = 'success' | 'failure' | 'pending';
export interface RevisionHumana { autor: string; estado: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED'; sha: string; fecha: string }
export interface EntradaPuerta {
  riesgo: Riesgo; excedeMaximo: boolean; shaCabeza: string; autorPr: string;
  checks: Record<string, Conclusion>; checksRequeridos: string[];
  veredictoRevisor: 'aprobado' | 'cambios' | null; revisiones: RevisionHumana[];
  aprobadoras: string[]; delegada: boolean;
  /** El estado de la tarea. factory/revisor puede seguir en success aunque la tarea haya vuelto atrás. */
  estadoTarea: string | null;
  /** Cuándo volvió la tarea al implementador porque lo pidió una persona. Atiende todo lo que se hubiera pedido hasta entonces. */
  vueltas: string[];
  /** Además, cuándo pudo volver aunque no conste. No deja pasar nada: solo evita devolverla otra vez por lo mismo. */
  vueltasPosibles: string[];
}
export interface DecisionPuerta { conclusion: Conclusion; via: 'humana' | 'delegada' | null; motivo: string; cambiosPedidosPor: string | null }

const igual = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Una fecha que no se entiende cuenta como la más reciente: así nunca deja en pie una aprobación anterior. */
const instante = (r: RevisionHumana) => {
  const t = Date.parse(r.fecha);
  return Number.isNaN(t) ? Infinity : t;
};

/** La última opinión de una persona. Un comentario no es una opinión: ni retira una aprobación ni una petición de cambios, como en GitHub. */
function ultimaOpinion(revisiones: RevisionHumana[]): RevisionHumana | null {
  let ultima: RevisionHumana | null = null;
  for (const r of revisiones) if (r.estado !== 'COMMENTED' && (ultima === null || instante(r) >= instante(ultima))) ultima = r;
  return ultima;
}

interface Opinion {
  login: string; aprueba: boolean;
  /** Pide cambios en la cabeza: el PR no pasa. */
  frena: boolean;
  /** Lo último que dijo, sobre el commit que sea, es pedir cambios, y nadie lo atendió. */
  pendiente: boolean;
  /** Está pendiente y tampoco pudo atenderse sin que conste. */
  nueva: boolean;
  fecha: number;
}

/**
 * Lo que opina cada aprobadora. Solo aprueba si su última opinión, sobre el commit que sea, es una aprobación de la cabeza. Pedir cambios
 * en un commit anterior no frena a las demás, pero no se pierde hasta que se atiende: la cabeza pudo cambiar antes de que nadie lo viera.
 */
function opiniones(e: EntradaPuerta): Opinion[] {
  return e.aprobadoras.filter(login => !igual(login, e.autorPr)).map(login => {
    const suyas = e.revisiones.filter(r => igual(r.autor, login));
    const ultima = ultimaOpinion(suyas);
    const enCabeza = ultimaOpinion(suyas.filter(r => e.shaCabeza !== '' && r.sha === e.shaCabeza));
    const peticion = ultima?.estado === 'CHANGES_REQUESTED' ? ultima : null;
    return {
      login, frena: enCabeza?.estado === 'CHANGES_REQUESTED', fecha: ultima === null ? -Infinity : instante(ultima),
      aprueba: enCabeza !== null && enCabeza === ultima && enCabeza.estado === 'APPROVED' && instante(enCabeza) !== Infinity,
      // Si alguna fecha no se entiende, sigue pendiente, pero no es nueva: ni se deja pasar ni se lanza otro implementador.
      pendiente: peticion !== null && !e.vueltas.some(v => Date.parse(v) >= Date.parse(peticion.fecha)),
      nueva: peticion !== null && [...e.vueltas, ...e.vueltasPosibles].every(v => Date.parse(peticion.fecha) > Date.parse(v)),
    };
  });
}

/** Si la aprobación delegada deja pasar el PR: con todo lo demás en verde y la tarea esperando justo esto. */
function pasaDelegada(e: EntradaPuerta): boolean {
  const requeridos = e.checksRequeridos.filter(c => c !== CHECK_APROBACION);
  return e.delegada && e.riesgo === 'bajo' && e.veredictoRevisor === 'aprobado' && e.estadoTarea === ESPERANDO
    && requeridos.length > 0 && requeridos.every(c => Object.hasOwn(e.checks, c) && e.checks[c] === 'success');
}

/** El motivo es siempre texto fijo. */
export function evaluarPuerta(e: EntradaPuerta): DecisionPuerta {
  const todas = opiniones(e);
  const cambiosPedidosPor = todas.filter(o => o.frena || o.pendiente).toSorted((a, b) => b.fecha - a.fecha)[0]?.login ?? null;
  if (e.excedeMaximo) return { conclusion: 'failure', via: null, motivo: 'el cambio excede el tamaño máximo', cambiosPedidosPor };
  const pedidos: DecisionPuerta = { conclusion: 'pending', via: null, motivo: 'una persona pidió cambios', cambiosPedidosPor };
  if (todas.some(o => o.frena)) return pedidos;
  if (todas.some(o => o.aprueba)) return { conclusion: 'success', via: 'humana', motivo: 'lo aprobó una persona', cambiosPedidosPor };
  if (cambiosPedidosPor !== null) return pedidos;
  if (pasaDelegada(e)) return { conclusion: 'success', via: 'delegada', motivo: 'cumple la aprobación delegada', cambiosPedidosPor };
  return { conclusion: 'pending', via: null, motivo: 'espera la aprobación de una persona', cambiosPedidosPor };
}

/** Si hay una petición de cambios que aún no se atendió. */
export const hayPeticionNueva = (e: EntradaPuerta): boolean => opiniones(e).some(o => o.nueva);

const esVuelta = (c: Comentario, origen: 'persona' | 'revisor') =>
  marcadoresTransicion(c.cuerpo).some(t => t?.a === CAMBIOS && t.origen === origen && (origen === 'revisor' || t.de === ESPERANDO));

/** Los comentarios con los que la puerta devolvió la tarea al implementador, en orden. */
export const comentariosDeVuelta = (comentarios: Comentario[], appLogin: string): Comentario[] =>
  propiosEnOrden(comentarios, appLogin).filter(c => esVuelta(c, 'persona'));

/**
 * Cuándo volvió la tarea al implementador, según esos comentarios: cuando la aplicación puso la etiqueta, que es lo que lo lanza. El
 * comentario puede tardar, y lo que se pidió entre los dos no lo leyó nadie. Sin su etiqueta, un comentario no demuestra nada.
 */
export function fechasDeVuelta(comentarios: Comentario[], puestas: { fecha: string; actor: string }[], appLogin: string): string[] {
  return comentariosDeVuelta(comentarios, appLogin).flatMap(c => {
    const antes = puestas.filter(p => p.actor === appLogin && Date.parse(p.fecha) <= Date.parse(c.fecha));
    return antes.toSorted((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha)).slice(0, 1).map(p => p.fecha);
  });
}

/**
 * Las veces que la tarea pudo volver al implementador porque lo pidió una persona, aunque no conste del todo.
 * `puestas` son las veces que se puso la etiqueta, sin las de quien no puede lanzarlo. Cuentan las que puso una persona y las de la
 * aplicación, salvo si las explica un comentario del revisor: el de la puerta pudo no llegar, y el implementador arrancó igual. También
 * cuenta un comentario de la puerta si falta su etiqueta.
 */
export function vueltasPosibles(comentarios: Comentario[], puestas: { fecha: string; actor: string }[], appLogin: string): string[] {
  const delRevisor = propiosEnOrden(comentarios, appLogin).filter(c => esVuelta(c, 'revisor')).map(c => Date.parse(c.fecha));
  const enOrden = puestas.toSorted((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha));
  const porEtiqueta = enOrden.filter(({ fecha, actor }, i) => {
    const hasta = i + 1 < enOrden.length ? Date.parse(enOrden[i + 1].fecha) : Infinity;
    return actor !== appLogin || !delRevisor.some(t => t >= Date.parse(fecha) && t < hasta);
  });
  const sinEtiqueta = comentariosDeVuelta(comentarios, appLogin)
    .filter(c => !puestas.some(p => p.actor === appLogin && Date.parse(p.fecha) <= Date.parse(c.fecha)));
  return [...sinEtiqueta, ...porEtiqueta].map(x => x.fecha);
}

// GitHub da las fechas en segundos, y mueve las aprobaciones un momento después de la subida. Si una se enviara justo entonces, su fecha
// no lo diría.
const MARGEN_SUBIDA_MS = 60_000;
// Al enviar una revisión, GitHub puede anotar el cambio un segundo después. No abre nada: para moverla hace falta una subida posterior.
const MARGEN_ENVIO_MS = 5_000;

/** Cuándo se empezó una revisión y cuándo cambió por última vez, por su id. */
export type FechasRevisiones = Record<number, { creada: string; cambiada: string }>;

/**
 * Deja como de la cabeza solo las aprobaciones de quien la vio. El commit que da la API no basta: al subir otro, GitHub pasa a él una
 * aprobación ya enviada, y solo la delata la fecha del cambio. Vale si se empezó y se envió después de subir la cabeza, y nada la ha
 * cambiado desde que se envió. Ante la duda, no. Lo demás no se toca: una petición de cambios tiene que seguir frenando.
 * `fuera` son quienes tienen alguna que no vale.
 */
export function soloVistas<R extends RevisionHumana & { id: number }>(
  revisiones: R[], fechas: FechasRevisiones, cabeza: string, subida: { sha: string; fecha: string } | null,
): { revisiones: R[]; fuera: string[] } {
  const desde = subida?.sha === cabeza ? Date.parse(subida.fecha) + MARGEN_SUBIDA_MS : NaN;
  const vista = (r: R): boolean => {
    const enviada = Date.parse(r.fecha);
    const f = fechas[r.id];
    return f !== undefined && Date.parse(f.creada) > desde && enviada > desde
      && Date.parse(f.cambiada) >= enviada && Date.parse(f.cambiada) <= enviada + MARGEN_ENVIO_MS;
  };
  const noVista = (r: R) => r.estado === 'APPROVED' && r.sha === cabeza && !vista(r);
  return { revisiones: revisiones.map(r => (noVista(r) ? { ...r, sha: '' } : r)), fuera: revisiones.filter(noVista).map(r => r.autor) };
}

/** Una aprobación anterior a un cambio de base se dio viendo otro diff, aunque el commit sea el mismo: vale como una descartada. */
export function sinLasDeOtraBase(revisiones: RevisionHumana[], cambios: string[]): RevisionHumana[] {
  return revisiones.map(r => (
    r.estado !== 'APPROVED' || cambios.every(c => Date.parse(r.fecha) > Date.parse(c)) ? r : { ...r, estado: 'DISMISSED' }
  ));
}

/** Las revisiones de la API. La que aún no se envió no cuenta, y lo que no se conoce vale como una descartada: no aprueba nada. */
export function revisionesHumanas(revisiones: Revision[]): (RevisionHumana & { id: number })[] {
  return revisiones.filter(r => r.estado !== 'PENDING').map(r => ({
    ...r,
    estado: r.estado === 'APPROVED' || r.estado === 'CHANGES_REQUESTED' || r.estado === 'COMMENTED' ? r.estado : 'DISMISSED',
  }));
}

export type RamaAtendida = { tipo: 'tarea'; issue: number } | { tipo: 'despachador' };

/** Qué es una rama para la puerta, o null si no es asunto suyo. */
export function ramaAtendida(rama: string): RamaAtendida | null {
  const issue = /^factory\/tarea-([1-9][0-9]*)$/.exec(rama);
  if (issue && Number.isSafeInteger(Number(issue[1]))) return { tipo: 'tarea', issue: Number(issue[1]) };
  return /^factory\/despachador-[0-9a-f]{7}$/.test(rama) ? { tipo: 'despachador' } : null;
}

/**
 * El PR de un commit, de entre los abiertos. Un check es del commit: si el mismo está en dos PR del repositorio hacia main, lo que se
 * publique valdría para los dos. Los de un fork no cuentan: si no, cualquiera podría frenar un PR abriendo otro con su commit.
 */
export function elegirPr(abiertos: PrAbierto[], sha: string, repo: string):
  { tipo: 'ninguno' } | { tipo: 'varios' } | { tipo: 'uno'; pr: PrAbierto; rama: RamaAtendida } {
  // Si se abre o se cierra otro mientras se leen las páginas, uno puede salir dos veces.
  const unicos = abiertos.filter((p, i) => abiertos.findIndex(x => x.numero === p.numero) === i);
  const propios = unicos.filter(p => p.sha === sha && igual(p.repo, repo) && p.base === 'main');
  const atendidos = propios.flatMap(pr => {
    const rama = ramaAtendida(pr.rama);
    return rama ? [{ pr, rama }] : [];
  });
  if (atendidos.length === 0) return { tipo: 'ninguno' };
  return propios.length > 1 ? { tipo: 'varios' } : { tipo: 'uno', ...atendidos[0] };
}

const estadoDe = (c: CheckRun): Conclusion => {
  if (c.estado !== 'completed') return 'pending';
  return c.conclusion === 'success' ? 'success' : 'failure';
};

/**
 * Cómo está cada check, contando solo los de su fuente. De los que se llaman igual vale el más nuevo de cada grupo: relanzar uno lo
 * sustituye. Si hay varios grupos, el peor: GitHub se conformaría con el último, y aquí no hay una persona mirando. Solo `success`
 * es success: `skipped` y `neutral`, que GitHub da por buenos, no demuestran que se haya comprobado nada.
 */
export function estadosDeChecks(runs: CheckRun[], nombres: string[], appId: number): Record<string, Conclusion> {
  const estados: Record<string, Conclusion> = {};
  for (const nombre of nombres) {
    const suyos = runs.filter(c => c.nombre === nombre && c.app === fuenteDeCheck(nombre, appId));
    if (suyos.length === 0) continue;
    const porGrupo = [...new Set(suyos.map(c => c.suite))].map(s => estadoDe(masNuevo(suyos.filter(c => c.suite === s))));
    estados[nombre] = (['failure', 'pending'] as const).find(x => porGrupo.includes(x)) ?? 'success';
  }
  return estados;
}

const masNuevo = <T extends { id: number }>(lista: T[]): T => lista.reduce((a, b) => (b.id > a.id ? b : a));

/** El veredicto del commit. Solo cuentan los estados que publicó la aplicación, y de ellos el último. */
export function veredictoDe(estados: EstadoCommit[], appLogin: string): 'aprobado' | 'cambios' | null {
  const suyos = appLogin === '' ? [] : estados.filter(e => e.contexto === CONTEXTO_REVISOR && e.autor === appLogin);
  if (suyos.length === 0) return null;
  const { estado } = masNuevo(suyos);
  if (estado === 'success') return 'aprobado';
  return estado === 'failure' ? 'cambios' : null;
}

/** El máximo de archivos que da la API: con tantos no se sabe si hay más. */
const MAX_ARCHIVOS = 3000;

const esLineas = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;

/** Si los archivos leídos son el diff entero. `total` son los que el PR dice tener. */
export function diffCompleto(archivos: ArchivoCambiado[], total: number): boolean {
  return archivos.length > 0 && archivos.length === total && total < MAX_ARCHIVOS
    && archivos.every(a => a.ruta !== '' && esLineas(a.adiciones) && esLineas(a.eliminaciones));
}

export const RUTA_FACTORY = '.github/workflows/factory.yml';

export function soloTocaFactoryYml(archivos: ArchivoCambiado[]): boolean {
  const [a, ...resto] = archivos;
  return a !== undefined && resto.length === 0 && a.ruta === RUTA_FACTORY && a.rutaAnterior === undefined;
}

/** El commit al que fija el factory.yml de la rama, si es el del nombre de la rama. */
function shaDeLaRama(nuevo: string | null, rama: string): string | null {
  const sha = /version_factory: *([0-9a-f]{40})/.exec(nuevo ?? '')?.[1];
  return sha !== undefined && rama === `factory/despachador-${sha.slice(0, 7)}` ? sha : null;
}

/** Si el factory.yml de la rama es el de main con el commit del nombre de la rama: lo que hacía actualizar-despachador.ts, y nada más. */
export function esActualizacion(main: string | null, nuevo: string | null, rama: string): boolean {
  const sha = shaDeLaRama(nuevo, rama);
  if (main === null || sha === null) return false;
  try {
    return actualizarShaDespachador(main, sha) === nuevo;
  } catch {
    return false;
  }
}

/**
 * Si el factory.yml de la rama es la plantilla con el commit del nombre de la rama: lo que hace actualizar-despachador.ts. La plantilla es la
 * de la factory que evalúa, así que solo la admite el despachador del commit nuevo (o uno con la misma plantilla).
 */
export function esPlantillaDespachador(main: string | null, nuevo: string | null, rama: string, plantilla: string | null): boolean {
  const sha = shaDeLaRama(nuevo, rama);
  if (main === null || plantilla === null || sha === null) return false;
  try {
    return plantillaFactoryYml(plantilla, main, sha) === nuevo;
  } catch {
    return false;
  }
}

export interface TextoCheck { conclusion: Conclusion; titulo: string; resumen: string }

const MAX_MOTIVO = 300;
// El resumen de un check admite 65 535 caracteres.
const MAX_MOTIVOS = 40_000; // en bytes, por si el máximo también lo es

/** El check del clasificador. Los motivos llevan rutas que escribió un agente: van en un bloque de código, y lo demás es texto fijo. */
export function resumenClasificador(c: ReturnType<typeof clasificarDiff>, maximo: number): TextoCheck {
  const caben: string[] = [];
  let ocupado = 0;
  for (const motivo of c.motivos.map(m => recortar(m, MAX_MOTIVO))) {
    ocupado += Buffer.byteLength(hacerVisible(motivo)) + 1;
    if (ocupado > MAX_MOTIVOS) break;
    caben.push(motivo);
  }
  const faltan = c.motivos.length - caben.length;
  return {
    conclusion: c.excedeMaximo ? 'failure' : 'success',
    titulo: c.excedeMaximo ? 'Excede el tamaño máximo' : `Riesgo ${c.riesgo}`,
    resumen: [
      `Riesgo ${c.riesgo}. Son ${c.lineas} líneas, con un máximo de ${maximo}.`,
      ...(caben.length > 0 ? ['', bloqueLiteral(caben.join('\n'))] : []),
      ...(faltan > 0 ? ['', `y ${faltan} más`] : []),
    ].join('\n'),
  };
}

/** El título del check de aprobación. Con él se sabe después qué se había decidido: cada decisión tiene el suyo. */
export function tituloAprobacion(d: DecisionPuerta): string {
  if (d.via === 'humana') return d.cambiosPedidosPor === null ? 'Aprobado por una persona' : 'Aprobado por una persona, y otra pidió cambios';
  if (d.via === 'delegada') return 'Aprobación delegada';
  if (d.cambiosPedidosPor !== null) return 'Cambios pedidos';
  return d.conclusion === 'failure' ? 'No se puede aprobar' : 'Espera la aprobación de una persona';
}

const ultimaAprobacion = (runs: CheckRun[], appId: number): CheckRun | null => {
  const suyos = runs.filter(c => c.nombre === CHECK_APROBACION && c.app === appId);
  return suyos.length === 0 ? null : masNuevo(suyos);
};

/** El título del último check de aprobación del commit, o null si no hay ninguno. */
export const tituloPrevio = (runs: CheckRun[], appId: number): string | null => ultimaAprobacion(runs, appId)?.titulo ?? null;

/** Si el commit tiene a la vista un success de la puerta. */
export function hayAprobacion(runs: CheckRun[], appId: number): boolean {
  const ultima = ultimaAprobacion(runs, appId);
  return ultima !== null && estadoDe(ultima) === 'success';
}
