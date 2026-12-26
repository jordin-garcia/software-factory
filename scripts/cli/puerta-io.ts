// La puerta de aprobación de un commit. Recibe el cliente, para poder probarla con uno falso. No clona ni ejecuta nada del PR: lo lee
// todo por la API, y la configuración siempre de main.
import { clasificarDiff } from '../lib/clasificador.js';
import { leerAprobadoras, leerConfig, plantillaDeConfig } from '../lib/config.js';
import { comentarioTransicion, leerEstado, tipoPorEstado } from '../lib/estados.js';
import type { ClienteGitHub, Issue } from '../lib/github.js';
import { ID_APP_GITHUB_ACTIONS, type Plantilla, checksObligatorios } from '../lib/proyecto.js';
import {
  CAMBIOS, CHECK_APROBACION, CHECK_CLASIFICADOR, type Conclusion, type DecisionPuerta, ESPERANDO, type EntradaPuerta, type RamaAtendida,
  RUTA_FACTORY, type TextoCheck, comentariosDeVuelta, diffCompleto, elegirPr, esActualizacion, esPlantillaDespachador, estadosDeChecks, evaluarPuerta, fechasDeVuelta, hayAprobacion, hayPeticionNueva,
  resumenClasificador, revisionesHumanas, sinLasDeOtraBase, soloTocaFactoryYml, soloVistas, tituloAprobacion, tituloPrevio, veredictoDe, vueltasPosibles,
} from '../lib/puerta.js';
import { leerTarea } from '../lib/tareas.js';
import type { Riesgo } from '../lib/tipos.js';
import { crearPermisoDe, puedeEscribir, validarAppLogin } from './permisos-io.js';
import { leerSiSigue, pasarA } from './publicar-io.js';

export interface DatosPuerta { riesgo: Riesgo; via: 'humana' | 'delegada' | null; cambiosPedidosPor: string | null }
export interface ResultadoPuerta {
  /** El PR que se evaluó, o null si no había ninguno que atender. */
  pr: number | null;
  /** Lo que se publicó en factory/aprobacion, o null si nada. */
  conclusion: Conclusion | null;
  motivo: string;
  /** Lo que hay que guardar en la rama de datos. La puerta corre muchas veces por PR: solo se guarda lo que cambia. */
  registro: { issue: number; estado: string; datos: DatosPuerta } | null;
}

export interface EntradaAtender {
  sha: string; repo: string; appLogin: string; appId: number; delegada: boolean;
  /** La cabeza anterior de la rama, si el evento es una subida. */
  anterior?: string;
  /** El factory.yml de una plantilla en esta misma versión de la factory, sin renderizar. Sin él, un PR del despachador solo puede cambiar el commit. */
  leerPlantilla?: (p: Plantilla) => string | null;
  /** Para no esperar de verdad en los tests. */
  esperar?: (ms: number) => Promise<void>;
}

/** Lo que se ve del PR en un momento dado, ya decidido. */
interface Foto {
  pr: number | null;
  aprobacion: TextoCheck;
  /** Null si no se puede ni clasificar: entonces no se publica. */
  clasificador: TextoCheck | null;
  decision: DecisionPuerta | null;
  riesgo: Riesgo | null;
  /** La tarea, si la hay y vale. */
  tarea: { issue: number; estado: string; peticionNueva: boolean } | null;
  previo: string | null;
}

/** La rama, escrita entera: con `main` a secas, una etiqueta de git con ese nombre podría pasar por ella. */
const MAIN = 'refs/heads/main';
/** Lo que se espera antes de cada reintento. Seguidos, los cogería a todos el mismo corte de GitHub. */
const ESPERAS_MS = [2_000, 5_000, 10_000, 20_000];
const REPETIR = 'Cuando esté arreglado, relanza esta ejecución.';
const HECHA = 'factory:hecha';

const esNoEncontrado = (e: unknown) => [404, 410].includes((e as { status?: number } | null)?.status ?? 0);

const texto = (conclusion: Conclusion, titulo: string, resumen: string): TextoCheck => ({ conclusion, titulo, resumen });

export async function atenderPuerta(gh: ClienteGitHub, p: EntradaAtender): Promise<ResultadoPuerta> {
  if (!/^[0-9a-f]{40}$/.test(p.sha)) throw new Error('El commit no es válido');
  const publicar = (nombre: string, c: TextoCheck) => gh.publicarCheck({ sha: p.sha, nombre, ...c });
  /** Una segunda oportunidad, y no más: un corte de un momento no puede retirar una aprobación buena, ni uno largo dejarla a la vista. */
  const leer = () => insistir(p, () => mirar(gh, p), ESPERAS_MS.slice(0, 1));

  /** El commit no es la cabeza de ningún PR que atender, pero si volviera a serlo su success de antes seguiría ahí. */
  async function tapar(sha: string): Promise<void> {
    if (!hayAprobacion(await gh.leerChecks(sha), p.appId) || await gh.estaFusionado(sha).catch(() => false)) return;
    const tapa = texto('pending', 'No se puede aprobar', `No hay ningún PR abierto hacia main con este commit. ${REPETIR}`);
    await gh.publicarCheck({ sha, nombre: CHECK_APROBACION, ...tapa });
  }

  /** El commit que la rama dejó atrás, salvo que ya haya vuelto a él o lo tenga otro PR: entonces lo evalúa su propia ejecución. */
  async function taparAnterior(sha: string): Promise<void> {
    const suyos = (await gh.listarPrAbiertos()).filter(x => x.repo.toLowerCase() === p.repo.toLowerCase());
    if (!suyos.some(x => x.sha === sha)) await tapar(sha);
  }

  async function sinPr(): Promise<ResultadoPuerta> {
    await tapar(p.sha);
    return { pr: null, conclusion: null, motivo: 'no hay ningún PR de la factory con ese commit', registro: null };
  }

  const { anterior } = p;
  if (!anterior || anterior === p.sha || !/^[0-9a-f]{40}$/.test(anterior) || /^0+$/.test(anterior)) return atenderCabeza();
  let fallo: { causa: unknown } | null = null;
  await insistir(p, () => taparAnterior(anterior)).catch((causa: unknown) => { fallo = { causa }; });
  // Lo de la cabeza no espera a que se arregle, pero que se vea que falló.
  const r = await atenderCabeza();
  if (fallo) throw (fallo as { causa: unknown }).causa;
  return r;

  async function atenderCabeza(): Promise<ResultadoPuerta> {
    try {
      validarAppLogin(p.appLogin);
      if (!Number.isSafeInteger(p.appId) || p.appId <= 0 || p.appId === ID_APP_GITHUB_ACTIONS) throw new Error('FACTORY_APP_ID no es válido');
      let foto = await leer();
      if (!foto) return await sinPr();
      if (foto.aprobacion.conclusion === 'success') {
        // El success es lo último, y después de volver a mirarlo todo: en cuanto esté, GitHub puede fusionar.
        const antes = foto.clasificador!;
        await publicar(CHECK_CLASIFICADOR, antes);
        foto = await leer();
        if (!foto) return await sinPr();
        if (foto.aprobacion.conclusion === 'success') {
          if (foto.clasificador!.resumen !== antes.resumen) await publicar(CHECK_CLASIFICADOR, foto.clasificador!);
          await publicar(CHECK_APROBACION, foto.aprobacion);
          return resultado(foto);
        }
      }
      // Lo primero es tapar un success de antes: si no, publicar el del clasificador podría completar los que faltan.
      await publicar(CHECK_APROBACION, foto.aprobacion);
      if (foto.clasificador) await publicar(CHECK_CLASIFICADOR, foto.clasificador);
      return await pedirCambios(gh, p, foto);
    } catch (e) {
      // Si no se sabe cómo está el PR, no puede quedar a la vista un success de antes.
      const retirada = texto('pending', 'La puerta no pudo terminar', 'Para repetirla, relanza la ejecución que falló.');
      await insistir(p, () => publicar(CHECK_APROBACION, retirada)).catch(() => console.log('- no se pudo retirar la aprobación'));
      throw e;
    }
  }
}

async function insistir<T>(p: EntradaAtender, hacer: () => Promise<T>, esperas = ESPERAS_MS): Promise<T> {
  const esperar = p.esperar ?? (ms => new Promise<void>(resolver => { setTimeout(resolver, ms); }));
  for (const ms of esperas) {
    try {
      return await hacer();
    } catch {
      await esperar(ms);
    }
  }
  return hacer();
}

/** Solo se registra una decisión sobre la tarea, y solo si no es la que ya tenía el commit. */
function resultado(foto: Foto, aplicada = false): ResultadoPuerta {
  const { decision: d, tarea, riesgo } = foto;
  const algo = d !== null && (d.via !== null || d.cambiosPedidosPor !== null);
  const registro = algo && tarea && riesgo && (aplicada || foto.previo !== foto.aprobacion.titulo)
    ? { issue: tarea.issue, estado: aplicada ? CAMBIOS : tarea.estado, datos: { riesgo, via: d.via, cambiosPedidosPor: d.cambiosPedidosPor } }
    : null;
  return { pr: foto.pr, conclusion: foto.aprobacion.conclusion, motivo: foto.decision?.motivo ?? foto.aprobacion.titulo, registro };
}

const pideCambios = (f: Foto | null): f is Foto & { tarea: NonNullable<Foto['tarea']> } =>
  f !== null && f.aprobacion.conclusion !== 'success' && f.tarea !== null && f.tarea.estado === ESPERANDO && f.tarea.peticionNueva;

/** Si una persona pidió cambios, la tarea vuelve al implementador: una sola vez por petición, y solo si esperaba aprobación. */
async function pedirCambios(gh: ClienteGitHub, p: EntradaAtender, foto: Foto): Promise<ResultadoPuerta> {
  if (!pideCambios(foto)) return resultado(foto);
  if (!pideCambios(await mirar(gh, p))) return resultado(foto);
  const { issue } = foto.tarea;
  const paso = { de: ESPERANDO, a: CAMBIOS, motivo: `una persona pidió cambios en el PR #${foto.pr}`, origen: 'persona' as const };
  const vueltas = async () => comentariosDeVuelta(await gh.leerComentarios(issue), p.appLogin).length;
  const previas = await vueltas();
  let fallo: { causa: unknown } | null = null;
  try {
    await pasarA(gh, issue, paso);
  } catch (causa) {
    fallo = { causa };
  }
  // pasarA no dice si la etiqueta la puso ella o ya estaba: lo dice el comentario.
  if (await insistir(p, vueltas) > previas) return resultado(foto, true);
  if (!fallo) return resultado(foto);
  if (!(await insistir(p, () => leerSiSigue(gh, issue, CAMBIOS))).sigue) throw fallo.causa;
  // La etiqueta cambió y falta el comentario. Sin él no se sabría por qué, ni que la petición ya se atendió.
  await insistir(p, () => gh.comentar(issue, comentarioTransicion(paso)));
  return resultado(foto, true);
}

/** Lee todo lo que decide y lo decide. Null si el commit no es la cabeza de ningún PR abierto de la factory. */
async function mirar(gh: ClienteGitHub, p: EntradaAtender): Promise<Foto | null> {
  const elegido = elegirPr(await gh.listarPrAbiertos(), p.sha, p.repo);
  if (elegido.tipo === 'ninguno') return null;
  // El check es del commit, así que no hace falta saber en cuál de los PR está.
  if (elegido.tipo === 'varios') return impedida(null, `Hay más de un PR abierto con este mismo commit. ${REPETIR}`);
  const { pr, rama } = elegido;
  const sigue = async () => {
    const leido = await gh.leerPr(pr.numero);
    return leido.abierto && leido.sha === p.sha && leido.base === 'main' ? leido : null;
  };

  const leido = await sigue();
  if (!leido) return null;
  if (pr.autor !== p.appLogin) return impedida(pr.numero, 'Este PR no lo abrió la aplicación de la factory.');
  const tarea = rama.tipo === 'tarea' ? await leerTareaDe(gh, rama.issue, p.appLogin) : null;
  if (rama.tipo === 'tarea' && !tarea) return impedida(pr.numero, `El issue de esta rama no es una tarea abierta con un único estado. ${REPETIR}`);

  const foto = await evaluar(gh, p, { pr: pr.numero, autor: pr.autor, total: leido.archivos, nombreRama: pr.rama, rama, tarea });
  // Se leyó en varias peticiones: si entre tanto cambió la cabeza, no es todo del mismo commit.
  return (await sigue()) ? foto : null;
}

function impedida(pr: number | null, resumen: string, conclusion: Conclusion = 'pending'): Foto {
  return { pr, aprobacion: texto(conclusion, 'No se puede aprobar', resumen), clasificador: null, decision: null, riesgo: null, tarea: null, previo: null };
}

async function leerTareaDe(gh: ClienteGitHub, numero: number, appLogin: string): Promise<{ issue: number; estado: string } | null> {
  let issue: Issue;
  try {
    issue = await gh.leerIssue(numero);
  } catch (e) {
    if (esNoEncontrado(e)) return null;
    throw e;
  }
  const { estado } = leerEstado(issue.etiquetas);
  if (issue.esPr || !issue.abierto || estado === null || estado === HECHA || tipoPorEstado(estado) === 'especificacion') return null;
  // Las tareas que crea la factory llevan su marcador. Las que escribe una persona, no.
  if (issue.autor === appLogin && !leerTarea(issue, appLogin)) return null;
  return { issue: numero, estado };
}

async function evaluar(gh: ClienteGitHub, p: EntradaAtender, de: {
  pr: number; autor: string; total: number; nombreRama: string; rama: RamaAtendida; tarea: { issue: number; estado: string } | null;
}): Promise<Foto> {
  const checks = await gh.leerChecks(p.sha);
  const comentarios = de.tarea ? await gh.leerComentarios(de.tarea.issue) : [];
  const puestas = de.tarea ? await gh.vecesPuesta(de.tarea.issue, CAMBIOS) : [];
  const estados = await gh.leerEstados(p.sha);
  const contenido = { config: await gh.leerArchivo('.factory/config.json', MAIN), lista: await gh.leerArchivo('.factory/aprobadoras.txt', MAIN) };
  // La del proyecto según su main, no la de proyectos.json: el proyecto usa la factory en un commit anterior a su propio registro.
  const plantilla = entender(() => plantillaDeConfig(contenido.config));
  // De la rama solo se lee esto, y solo para compararlo con lo de main y con la plantilla.
  const actualiza = de.rama.tipo !== 'despachador' || await (async () => {
    const [enMain, enRama] = [await gh.leerArchivo(RUTA_FACTORY, MAIN), await gh.leerArchivo(RUTA_FACTORY, p.sha)];
    return esActualizacion(enMain, enRama, de.nombreRama) || esPlantillaDespachador(enMain, enRama, de.nombreRama, (plantilla && p.leerPlantilla?.(plantilla)) ?? null);
  })();
  const archivos = await gh.leerArchivosPr(de.pr);
  // Las revisiones, al final: son lo que puede cambiar en cualquier momento.
  const cambiosBase = await gh.leerCambiosBase(de.pr);
  const leidas = revisionesHumanas(await gh.leerRevisiones(de.pr));
  // En este orden: si una subida movió las revisiones leídas, sus fechas y la última subida ya lo dicen.
  const fechas = await gh.leerFechasRevisiones(de.pr);
  const vistas = soloVistas(leidas, fechas, p.sha, await gh.leerUltimaSubida(de.nombreRama));
  const revisiones = sinLasDeOtraBase(vistas.revisiones, cambiosBase);
  const config = entender(() => leerConfig(contenido.config));
  const lista = entender(() => leerAprobadoras(contenido.lista));
  const impedir = (motivo: string): Foto => {
    const conSalida = `${motivo} ${REPETIR}`;
    return { ...impedida(de.pr, conSalida, 'failure'), clasificador: texto('failure', 'No se puede clasificar', conSalida) };
  };
  if (!config || !plantilla) return impedir('.factory/config.json falta en main o no se entiende.');
  if (!lista) return impedir('.factory/aprobadoras.txt falta en main, está vacío o no se entiende.');
  if (!diffCompleto(archivos, de.total)) return impedir('No se puede saber el diff entero.');
  if (!actualiza || (de.rama.tipo === 'despachador' && !soloTocaFactoryYml(archivos))) {
    // Si la plantilla cambió, el despachador de main no la reconoce: lo aprueba el del commit nuevo, que corre en los eventos del PR.
    return impedir('Este PR no se limita a cambiar el commit del despachador ni es la plantilla de esta versión de la factory.');
  }

  const clasificacion = clasificarDiff(archivos, config);
  const permisoDe = crearPermisoDe(gh, p.appLogin);
  const revisaron = new Set(revisiones.map(r => r.autor.toLowerCase()));
  const aprobadoras: string[] = [];
  for (const login of lista.filter(l => revisaron.has(l.toLowerCase()))) {
    // Quien perdió el acceso no aprueba aunque siga en la lista: además, su nombre lo podría tener ahora otra persona.
    if (puedeEscribir(await permisoDe(login))) aprobadoras.push(login);
  }
  // La guardia no arranca el implementador si la etiqueta la puso alguien sin permiso.
  const lanzan: typeof puestas = [];
  for (const x of puestas) if (puedeEscribir(await permisoDe(x.actor))) lanzan.push(x);
  const clasificador = resumenClasificador(clasificacion, config.maxLineasDiff);
  const obligatorios = checksObligatorios(plantilla);
  const entrada: EntradaPuerta = {
    riesgo: clasificacion.riesgo, excedeMaximo: clasificacion.excedeMaximo, shaCabeza: p.sha, autorPr: de.autor,
    // El del clasificador lo acaba de calcular esta ejecución: no se lee el publicado.
    checks: { ...estadosDeChecks(checks, obligatorios, p.appId), [CHECK_CLASIFICADOR]: clasificador.conclusion },
    checksRequeridos: obligatorios, veredictoRevisor: veredictoDe(estados, p.appLogin), revisiones, aprobadoras,
    delegada: p.delegada && de.rama.tipo === 'tarea', estadoTarea: de.tarea?.estado ?? null,
    vueltas: fechasDeVuelta(comentarios, puestas, p.appLogin), vueltasPosibles: vueltasPosibles(comentarios, lanzan, p.appLogin),
  };
  const decision = evaluarPuerta(entrada);
  const repetir = decision.conclusion === 'pending' && vistas.fuera.some(x => aprobadoras.some(l => l.toLowerCase() === x.toLowerCase()))
    ? ' Hay una aprobación que no vale: es anterior a la última subida o del minuto siguiente, o cambió después de enviarse. Vuelve a aprobar.' : '';
  return {
    pr: de.pr, clasificador, decision, riesgo: clasificacion.riesgo,
    aprobacion: texto(decision.conclusion, tituloAprobacion(decision), `Resultado: ${decision.motivo}.${repetir}`),
    tarea: de.tarea ? { ...de.tarea, peticionNueva: hayPeticionNueva(entrada) } : null,
    previo: tituloPrevio(checks, p.appId),
  };
}

/** Un archivo de configuración que no se entiende impide aprobar, pero no es un fallo de la puerta: lo arregla una persona. */
function entender<T>(leer: () => T): T | null {
  try {
    return leer();
  } catch {
    return null;
  }
}
