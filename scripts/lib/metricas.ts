// Las métricas de un proyecto y el criterio para proponer la aprobación delegada, calculados sobre el índice de la rama de datos.
// Solo informan: activar la aprobación delegada lo decide la persona operadora.
import type { ResumenEjecucion } from './tipos.js';

export const MIN_TAREAS_DELEGACION = 20;
export const MIN_PORCENTAJE_DELEGACION = 90;
/** Junto al índice, en la rama de datos. */
export const RUTA_METRICAS = 'ejecuciones/metricas.json';

/** La utilización de una ventana del cupo, de 0 a 1. Se mide al empezar cada ejecución de agente: no es lo que gasta. */
export interface UsoCupo { mediciones: number; media: number; maximo: number }
export interface Metricas {
  tareasHechas: number; tareasBloqueadas: number; rondasPorTarea: number;
  costoEstimadoPorTareaUsd: number; turnosPorTarea: number; pausasPorCupo: number; problemasTrasMerge: number;
  /** Cada ventana es null si ninguna ejecución la midió. */
  cupo: { cincoHoras: UsoCupo | null; sieteDias: UsoCupo | null };
}
export interface CriterioDelegacion {
  tareasRiesgoBajo: number; aprobadasSinCambios: number; porcentaje: number; problemasTrasMerge: number; cumple: boolean;
}

const HECHA = 'factory:hecha';
const BLOQUEADA = 'factory:bloqueada';

/** Las entradas de cada tarea, en el orden del índice (por `inicio`). Las de las especificaciones no cuentan. */
function porTarea(indice: ResumenEjecucion[]): ResumenEjecucion[][] {
  const tareas = new Map<number, ResumenEjecucion[]>();
  for (const r of indice) {
    if (r.tipo !== 'tarea') continue;
    tareas.set(r.issue, [...(tareas.get(r.issue) ?? []), r]);
  }
  return [...tareas.values()];
}

const dato = (r: ResumenEjecucion, clave: string): unknown => r.datos?.[clave];
const de = (entradas: ResumenEjecucion[], rol: ResumenEjecucion['rol']) => entradas.filter(r => r.rol === rol);
/** El último estado que registró la factory. Un cambio de etiqueta a mano no deja entrada: si una persona la da por hecha, no se ve aquí. */
const estadoFinal = (entradas: ResumenEjecucion[]) => entradas.at(-1)?.estadoResultante;
/** El verificador miró main tras el merge: `sana` es null si no llegó a mirarla. */
const verificada = (entradas: ResumenEjecucion[]) => de(entradas, 'verificador').some(r => typeof dato(r, 'sana') === 'boolean');
const conProblema = (entradas: ResumenEjecucion[]) => de(entradas, 'verificador').some(r => dato(r, 'sana') === false);
/** De riesgo bajo si la puerta la evaluó y nunca la vio de riesgo alto. */
function riesgoBajo(entradas: ResumenEjecucion[]): boolean {
  const puerta = de(entradas, 'puerta');
  return puerta.length > 0 && puerta.every(r => dato(r, 'riesgo') === 'bajo');
}
/**
 * La última entrada de la puerta es una aprobación humana, y nadie pidió cambios en ninguna. La puerta solo registra una entrada sin vía
 * si alguien pidió cambios, así que basta con mirar la última.
 */
function aprobadaSinCambios(entradas: ResumenEjecucion[]): boolean {
  const puerta = de(entradas, 'puerta');
  return puerta.at(-1)?.datos?.via === 'humana' && puerta.every(r => dato(r, 'cambiosPedidosPor') === null);
}

const redondear = (n: number, decimales: number) => Math.round(n * 10 ** decimales) / 10 ** decimales;
const media = (valores: number[]) => (valores.length === 0 ? 0 : valores.reduce((a, b) => a + b, 0) / valores.length);
const suma = (entradas: ResumenEjecucion[], valor: (r: ResumenEjecucion) => number) => entradas.reduce((a, r) => a + valor(r), 0);

function usoCupo(indice: ResumenEjecucion[], ventana: keyof Metricas['cupo']): UsoCupo | null {
  const valores = indice.map(r => (dato(r, 'cupo') as Partial<Record<string, unknown>> | null | undefined)?.[ventana])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valores.length === 0) return null;
  return { mediciones: valores.length, media: redondear(media(valores), 4), maximo: valores.reduce((a, b) => Math.max(a, b)) };
}

export function calcularMetricas(indice: ResumenEjecucion[]): Metricas {
  const tareas = porTarea(indice);
  const hechas = tareas.filter(t => estadoFinal(t) === HECHA);
  return {
    tareasHechas: hechas.length,
    tareasBloqueadas: tareas.filter(t => estadoFinal(t) === BLOQUEADA).length,
    // Una ronda es cada vez que el implementador terminó: la primera y una por cada petición de cambios, del revisor o de una persona.
    rondasPorTarea: redondear(media(hechas.map(t => de(t, 'implementador').filter(r => r.resultado === 'termino').length)), 2),
    costoEstimadoPorTareaUsd: redondear(media(hechas.map(t => suma(t, r => r.costoEstimadoUsd ?? 0))), 4),
    turnosPorTarea: redondear(media(hechas.map(t => suma(t, r => r.turnos ?? 0))), 2),
    pausasPorCupo: indice.filter(r => r.resultado === 'en-pausa').length,
    problemasTrasMerge: tareas.filter(conProblema).length,
    cupo: { cincoHoras: usoCupo(indice, 'cincoHoras'), sieteDias: usoCupo(indice, 'sieteDias') },
  };
}

/**
 * Cuentan las tareas de riesgo bajo que se fusionaron y el verificador miró. Se cumple con al menos 20, el 90% o más aprobadas por una
 * persona sin pedir cambios y ningún problema tras el merge entre ellas.
 */
export function evaluarCriterioDelegacion(indice: ResumenEjecucion[]): CriterioDelegacion {
  const bajas = porTarea(indice).filter(t => verificada(t) && riesgoBajo(t));
  const limpias = bajas.filter(aprobadaSinCambios).length;
  const problemas = bajas.filter(conProblema).length;
  // Hacia abajo, para no mostrar un 90 que no llega. El umbral se compara sin decimales.
  const porcentaje = bajas.length === 0 ? 0 : Math.floor((limpias * 1000) / bajas.length) / 10;
  return {
    tareasRiesgoBajo: bajas.length,
    aprobadasSinCambios: limpias,
    porcentaje,
    problemasTrasMerge: problemas,
    cumple: bajas.length >= MIN_TAREAS_DELEGACION && limpias * 100 >= MIN_PORCENTAJE_DELEGACION * bajas.length && problemas === 0,
  };
}

/** Lo que se guarda en `ejecuciones/metricas.json`. */
export function contenidoMetricas(indice: ResumenEjecucion[]) {
  return {
    metricas: calcularMetricas(indice),
    criterio: { ...evaluarCriterioDelegacion(indice), minimoTareas: MIN_TAREAS_DELEGACION, minimoPorcentaje: MIN_PORCENTAJE_DELEGACION },
  };
}
