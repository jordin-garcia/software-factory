// El verificador tras el merge. Recibe el cliente, la red y el reloj, para poder probarlo con unos falsos.
// No se fía de quién fusionó: con la fusión automática GitHub fusiona en nombre de quien la activó, que puede ser la aplicación.
import { leerEstado } from '../lib/estados.js';
import type { ClienteGitHub, Issue } from '../lib/github.js';
import { ramaAtendida } from '../lib/puerta.js';
import { especificacionCompleta, leerTarea, situacionIndice } from '../lib/tareas.js';
import type { Resultado } from '../lib/tipos.js';
import {
  CI, DESPLIEGUE, type EntradaSalud, comoSeguir, cuerpoIncidencia, decidirInicio, estadoDeFlujo, evaluarSalud, leerMarcadorIncidencia, leerUrlDespliegue, seguirEsperando,
  seguirLaCola, tituloIncidencia,
} from '../lib/verificador.js';
import { validarAppLogin } from './permisos-io.js';
import { intentarPasarA, leerSiSigue, pasarA } from './publicar-io.js';
import { leerEstadosTareas, liberar } from './tareas-io.js';

const ESPERANDO = 'factory:esperando-aprobacion';
const FUSIONADA = 'factory:fusionada';
const HECHA = 'factory:hecha';
const BLOQUEADA = 'factory:bloqueada';
const EN_CURSO = 'factory:en-curso';

/** Lo que se espera como mucho a que terminen el CI y el despliegue de main, y cada cuánto se mira. */
const ESPERA_MAXIMA_MS = 15 * 60_000;
const INTERVALO_MS = 30_000;
/** Cuántas veces se relee la tarea recién hecha antes de liberar la siguiente, y cuánto se espera entre una y otra. */
const LECTURAS_HECHA = 5;
const ENTRE_LECTURAS_MS = 2_000;

const esNoEncontrado = (e: unknown) => [404, 410].includes((e as { status?: number } | null)?.status ?? 0);

/** La tarea y el commit de main de un PR fusionado, o por qué no es asunto del verificador. */
export async function comprobarFusion(gh: ClienteGitHub, p: { pr: number; repo: string; appLogin: string }):
  Promise<{ issue: number; sha: string } | { ignorar: string }> {
  validarAppLogin(p.appLogin);
  const f = await gh.leerFusion(p.pr);
  if (!f.fusionado) return { ignorar: 'el PR no se fusionó' };
  if (!f.commit || !/^[0-9a-f]{40}$/.test(f.commit)) return { ignorar: 'el PR no dice con qué commit se fusionó' };
  if (f.base !== 'main') return { ignorar: 'el PR no se fusionó en main' };
  if (f.repo === '' || f.repo.toLowerCase() !== p.repo.toLowerCase()) return { ignorar: 'la rama del PR no es de este repositorio' };
  const rama = ramaAtendida(f.rama);
  if (rama?.tipo !== 'tarea') return { ignorar: 'la rama del PR no es la de una tarea' };
  // La puerta no aprueba un PR que no abrió la aplicación: si se fusionó, fue saltándose la protección.
  if (f.autor !== p.appLogin) return { ignorar: 'el PR no lo abrió la aplicación de la factory' };
  return { issue: rama.issue, sha: f.commit };
}

export interface EntradaVerificar {
  issue: number; sha: string; pr: number; repo: string; appLogin: string;
  /** La ejecución, para enlazarla en el aviso. */
  url: string;
  /** El código HTTP con el que responde una dirección, o null si no responde. */
  consultar: (url: string) => Promise<number | null>;
  dormir: (ms: number) => Promise<void>;
  ahora: () => number;
}

export interface Verificacion {
  estado: string; resultado: Resultado; motivo: string;
  /** `sana` es null si no se llegó a mirar main. */
  datos: { sana: boolean | null; motivos: string[] };
}

const queHacer = (especificacion: number | null) => `Revisa main y, si está bien, ${comoSeguir('esta tarea', especificacion)}`;

/**
 * Tras fusionarse el PR de una tarea: la pasa a fusionada, espera al CI y al despliegue de su commit en main y mira la página publicada.
 * Si está sana, la pasa a hecha, la cierra y libera la siguiente de su especificación, o la completa. Si no, abre un aviso y la bloquea.
 * Se puede relanzar en cualquier punto.
 */
export async function verificarFusion(gh: ClienteGitHub, p: EntradaVerificar): Promise<Verificacion> {
  validarAppLogin(p.appLogin);
  const sinMirar = (estado: string | null, resultado: Resultado, motivo: string): Verificacion =>
    ({ estado: estado ?? 'sin estado', resultado, motivo, datos: { sana: null, motivos: [] } });

  let issue: Issue;
  try {
    issue = await gh.leerIssue(p.issue);
  } catch (e) {
    if (esNoEncontrado(e)) return sinMirar(null, 'termino', 'la tarea no existe');
    throw e;
  }
  const { estado } = leerEstado(issue.etiquetas);
  if (issue.esPr) return sinMirar(estado, 'termino', 'el número de la rama es el de un PR');
  const tarea = leerTarea(issue, p.appLogin);
  // Las tareas que crea la factory llevan su marcador. Las que escribe una persona, no.
  if (issue.autor === p.appLogin && !tarea) return sinMirar(estado, 'termino', 'el issue lo abrió la factory y no es una tarea');
  const especificacion = tarea?.especificacion ?? null;

  // No se puede bloquear sin un estado del que partir, pero que se sepa que se fusionó.
  const avisar = async (estadoAhora: string | null, porque: string): Promise<Verificacion> => {
    await gh.comentar(p.issue, `Se fusionó el PR #${p.pr}, pero ${porque}: la factory no verifica main ni libera la tarea siguiente. ${queHacer(especificacion)}.`);
    return sinMirar(estadoAhora, 'termino', porque);
  };
  // Si quedó en un estado del que no se parte (cerrada, bloqueada, sin un único estado), se dice cuál; si no, que cambió.
  const cambio = (estadoAhora: string, abierto: boolean) => {
    const d = decidirInicio(estadoAhora, abierto);
    return avisar(estadoAhora, d.accion === 'nada' ? d.motivo : 'la tarea cambió mientras se fusionaba su PR');
  };

  const inicio = decidirInicio(estado, issue.abierto);
  if (inicio.accion === 'nada') return avisar(estado, inicio.motivo);
  // Ya está hecha: no se mira main.
  const liberarHecha = async (abierto: boolean) => {
    if (abierto) await gh.cerrarIssue(p.issue);
    // Un intento anterior pudo pasarla a hecha y morir antes de cerrar el aviso, o la pasó a hecha una persona.
    await cerrarAvisos(gh, p, `La tarea #${p.issue} ya está hecha: se cierra este aviso.`);
    return sinMirar(HECHA, 'termino', await seguirCola(gh, p, especificacion));
  };
  // Si no fue ella quien la bloqueó (pasarA devolvería factory:bloqueada igual), que quede dicho que se fusionó; si la dieron por hecha, sigue.
  const bloquear = async (de: string, motivo: string): Promise<Verificacion> => {
    const r = await intentarPasarA(gh, p.issue, { de, a: BLOQUEADA, motivo: `PR #${p.pr}: ${motivo}. ${queHacer(especificacion)}` });
    if (r.escrito) return sinMirar(BLOQUEADA, 'bloqueada', motivo);
    return r.estado === HECHA ? liberarHecha(r.abierto) : cambio(r.estado, r.abierto);
  };
  if (inicio.accion === 'bloquear') return bloquear(estado!, inicio.motivo);
  if (inicio.accion === 'liberar') return liberarHecha(issue.abierto);

  if (estado === ESPERANDO) {
    const r = await intentarPasarA(gh, p.issue, { de: ESPERANDO, a: FUSIONADA, motivo: `PR #${p.pr} fusionado en main con ${p.sha.slice(0, 7)}` });
    const final = r.estado;
    if (final !== FUSIONADA) {
      // La puerta pudo pedir cambios mientras se fusionaba: con el PR ya fusionado, el implementador no tiene nada que hacer.
      const otra = decidirInicio(final, r.abierto);
      if (otra.accion === 'bloquear') return bloquear(final, `pasó a \`${final}\` mientras se fusionaba su PR: no se verifica ni se libera nada`);
      if (otra.accion === 'liberar') return liberarHecha(r.abierto);
      // Cerrada, bloqueada, sin un único estado o una lectura atrasada.
      return cambio(final, r.abierto);
    }
  }
  const salud = await medirSalud(gh, p);
  // La espera es larga: una persona pudo decidir otra cosa entre tanto. Si se acaba de pasar a fusionada, la lectura puede llegar atrasada.
  let ahora = await leerSiSigue(gh, p.issue, FUSIONADA);
  for (let i = 1; i < LECTURAS_HECHA && estado === ESPERANDO && ahora.issue.abierto && ahora.estado === ESPERANDO; i++) {
    await p.dormir(ENTRE_LECTURAS_MS);
    ahora = await leerSiSigue(gh, p.issue, FUSIONADA);
  }
  // Si una persona la dio por hecha mientras tanto, se cierra y sigue la cola, como en las demás carreras hacia hecha.
  if (!ahora.sigue && ahora.estado === HECHA) return { ...await liberarHecha(ahora.issue.abierto), datos: salud };
  if (!ahora.sigue) return { estado: ahora.estado ?? 'sin estado', resultado: 'termino', motivo: 'la tarea cambió mientras se verificaba: no se sigue', datos: salud };

  if (salud.sana) {
    const final = await pasarA(gh, p.issue, { de: FUSIONADA, a: HECHA, motivo: `main está sana tras fusionar el PR #${p.pr}` });
    if (final !== HECHA) return { estado: final, resultado: 'termino', motivo: 'la tarea cambió: no se sigue', datos: salud };
    await gh.cerrarIssue(p.issue);
    await cerrarAvisos(gh, p, `Al volver a verificar, main está sana: la tarea #${p.issue} queda hecha.`);
    return { estado: HECHA, resultado: 'termino', motivo: await seguirCola(gh, p, especificacion), datos: salud };
  }

  const aviso = await abrirIncidencia(gh, p, { especificacion, motivos: salud.motivos });
  const r = await intentarPasarA(gh, p.issue, {
    de: FUSIONADA, a: BLOQUEADA, motivo: `main no está sana tras fusionar el PR #${p.pr}. Detalles en #${aviso}: ${salud.motivos.join(' ')}`,
  });
  // Abrir el aviso lleva un momento: si una persona la dio por hecha entre tanto, se cierra, con el aviso, y sigue la cola.
  if (!r.escrito && r.estado === HECHA) return { ...await liberarHecha(r.abierto), datos: salud };
  if (!r.escrito) return { estado: r.estado, resultado: 'termino', motivo: `main no está sana (aviso en #${aviso}), pero la tarea cambió: no se bloquea`, datos: salud };
  return { estado: BLOQUEADA, resultado: 'bloqueada', motivo: `main no está sana: aviso en #${aviso}`, datos: salud };
}

/** Espera a que el CI y el despliegue del commit terminen, como mucho ESPERA_MAXIMA_MS, y decide. */
async function medirSalud(gh: ClienteGitHub, p: EntradaVerificar): Promise<{ sana: boolean; motivos: string[] }> {
  // Del commit fusionado: es el que se verifica, y ya está en main.
  const contenido = await gh.leerArchivo('.factory/config.json', p.sha);
  let urlDespliegue: string | null = null;
  const previos: string[] = [];
  try {
    urlDespliegue = leerUrlDespliegue(contenido);
  } catch (e) {
    previos.push((e as Error).message);
  }
  const medir = async (): Promise<EntradaSalud> => {
    const ejecuciones = await gh.leerEjecuciones(p.sha);
    const ciPrincipal = estadoDeFlujo(ejecuciones, CI, p.repo);
    // También sin dirección: si el proyecto despliega, su despliegue cuenta.
    const despliegue = estadoDeFlujo(ejecuciones, DESPLIEGUE, p.repo);
    const estadoHttp = urlDespliegue !== null && despliegue === 'success' ? await p.consultar(urlDespliegue) : null;
    return { ciPrincipal, despliegue, estadoHttp, urlDespliegue };
  };

  // Un corte de GitHub no puede parar la verificación: se vuelve a mirar en la siguiente vuelta. Solo si dura hasta el final, falla.
  let entrada: EntradaSalud | null = null;
  let fallo: { causa: unknown } | null = null;
  const mirar = async () => {
    try {
      entrada = await medir();
      fallo = null;
    } catch (causa) {
      fallo = { causa };
    }
  };
  const limite = p.ahora() + ESPERA_MAXIMA_MS;
  await mirar();
  while ((fallo !== null || seguirEsperando(entrada!)) && p.ahora() < limite) {
    await p.dormir(INTERVALO_MS);
    await mirar();
  }
  if (fallo !== null) throw (fallo as { causa: unknown }).causa;
  const s = evaluarSalud(entrada!);
  const motivos = [...previos, ...(s.pendiente ? ['Pasaron 15 minutos y no terminó.'] : []), ...s.motivos];
  return { sana: motivos.length === 0, motivos };
}

/** El aviso de que main no está sana. Si ya hay uno abierto de la aplicación para este PR, ese: relanzar no abre otro. */
async function abrirIncidencia(gh: ClienteGitHub, p: EntradaVerificar, d: { especificacion: number | null; motivos: string[] }): Promise<number> {
  const existente = (await gh.listarIssues())
    .find(i => i.autor === p.appLogin && i.abierto && !i.esPr && leerMarcadorIncidencia(i.cuerpo) === p.pr);
  if (existente) return existente.numero;
  const cuerpo = cuerpoIncidencia({ pr: p.pr, tarea: p.issue, especificacion: d.especificacion, sha: p.sha, motivos: d.motivos, url: p.url });
  // Sin etiquetas: no es una tarea, y una etiqueta de la factory lanzaría un rol.
  return gh.crearIssue({ titulo: tituloIncidencia(p.pr), cuerpo, etiquetas: [] });
}

/** Cierra los avisos abiertos de este PR, con el porqué: un intento anterior vio main rota, y la tarea ya está hecha. */
async function cerrarAvisos(gh: ClienteGitHub, p: EntradaVerificar, porque: string): Promise<void> {
  for (const i of (await gh.listarIssues()).filter(x => x.autor === p.appLogin && x.abierto && !x.esPr && leerMarcadorIncidencia(x.cuerpo) === p.pr)) {
    await gh.comentar(i.numero, porque);
    await gh.cerrarIssue(i.numero);
  }
}

/** Libera la siguiente tarea de la especificación, o la completa. Devuelve qué pasó. */
async function seguirCola(gh: ClienteGitHub, p: EntradaVerificar, especificacion: number | null): Promise<string> {
  if (especificacion === null) return 'la tarea no es de ninguna especificación';
  // Lo que se acaba de escribir puede leerse atrasado, y liberar vería la tarea sin hacer.
  for (let i = 1; i < LECTURAS_HECHA; i++) {
    if (leerEstado((await gh.leerIssue(p.issue)).etiquetas).estado === HECHA) break;
    await p.dormir(ENTRE_LECTURAS_MS);
  }
  const s = await seguirColaDe(gh, especificacion, p.appLogin);
  if (s.tipo === 'detenida' && s.estado !== HECHA) await avisarDetenida(gh, p.issue, especificacion, p.appLogin, s.estado);
  return s.motivo;
}

/** Qué pasó con la cola. Escrito dice si se cambió algo: una persona pudo cambiar la especificación entre tanto. */
export type Seguimiento =
  | { tipo: 'liberada' | 'nada' | 'atascada' | 'completa'; escrito: boolean; motivo: string }
  | { tipo: 'detenida'; escrito: boolean; estado: string; motivo: string };

/**
 * Libera la tarea que toca de una especificación en curso, o la bloquea si no se sabe cuál toca, o la completa y la cierra.
 * La usan el verificador, tras dar una tarea por hecha, y la reconciliación. Se puede llamar varias veces.
 */
export async function seguirColaDe(gh: ClienteGitHub, especificacion: number, appLogin: string): Promise<Seguimiento> {
  const r = await liberar(gh, especificacion, appLogin);
  switch (r.tipo) {
    case 'liberada': return { tipo: 'liberada', escrito: true, motivo: `le toca a #${r.numero}` };
    case 'nada': return { tipo: 'nada', escrito: false, motivo: 'la tarea que toca ya está en marcha o espera a una persona' };
    case 'atascada': {
      const b = await intentarPasarA(gh, especificacion, {
        de: EN_CURSO, a: BLOQUEADA, motivo: `${r.motivo}. Cuando esté corregido, deja \`factory:plan-aprobado\` como única etiqueta de estado`,
      });
      return { tipo: 'atascada', escrito: b.escrito, motivo: `no se sabe qué tarea toca en #${especificacion}${b.escrito ? ': se bloquea' : ', pero cambió: no se bloquea'}` };
    }
    case 'completa': {
      const c = await intentarPasarA(gh, especificacion, { de: EN_CURSO, a: HECHA, motivo: 'todas sus tareas están hechas y verificadas' });
      if (c.estado !== HECHA) return { tipo: 'completa', escrito: false, motivo: `#${especificacion} cambió: no se cierra` };
      // Si una persona la dio por hecha justo antes, también se cierra; si además la cerró, no se vuelve a cerrar.
      if (c.abierto) await gh.cerrarIssue(especificacion);
      return { tipo: 'completa', escrito: c.escrito || c.abierto, motivo: `#${especificacion} completa` };
    }
    case 'detenida':
      // Un intento anterior la pasó a hecha y no llegó a cerrarla.
      if (r.estado === HECHA && await completaYAbierta(gh, especificacion, appLogin)) {
        await gh.cerrarIssue(especificacion);
        return { tipo: 'completa', escrito: true, motivo: `#${especificacion} completa` };
      }
      if (r.estado === HECHA) return { tipo: 'detenida', escrito: false, estado: r.estado, motivo: `#${especificacion} ya está hecha: no se libera nada` };
      return { tipo: 'detenida', escrito: false, estado: r.estado, motivo: `#${especificacion} está en \`${r.estado}\`: no se libera nada` };
  }
}

/** Lo decidió una persona, pero tiene que saber que la cola no sigue sola. Una vez: relanzar no lo repite. */
async function avisarDetenida(gh: ClienteGitHub, tarea: number, especificacion: number, appLogin: string, estado: string): Promise<void> {
  const { abierto } = await gh.leerIssue(especificacion);
  // Ya está hecho lo que pediría: al aprobarla, crearTareas libera la que toca.
  if (abierto && estado === 'factory:plan-aprobado') return;
  const texto = `La tarea #${tarea} quedó hecha, pero esta especificación no está abierta en \`${EN_CURSO}\`: la factory no libera la tarea siguiente. `
    + `Para que siga, ${abierto ? '' : 'reábrela y '}${seguirLaCola}.`;
  if ((await gh.leerComentarios(especificacion)).some(c => c.autor === appLogin && c.cuerpo === texto)) return;
  await gh.comentar(especificacion, texto);
}

async function completaYAbierta(gh: ClienteGitHub, especificacion: number, appLogin: string): Promise<boolean> {
  if (!(await gh.leerIssue(especificacion)).abierto) return false;
  const situacion = situacionIndice(await gh.leerComentarios(especificacion), appLogin);
  if (situacion.tipo !== 'vigente') return false;
  return especificacionCompleta(situacion.indice, await leerEstadosTareas(gh, situacion.indice, especificacion, appLogin));
}
