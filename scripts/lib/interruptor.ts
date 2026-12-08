// El interruptor de la factory en un proyecto: qué proyecto se toca y qué se dice si no se pudo lanzar la reconciliación.
import type { Proyecto } from './proyecto.js';

/** La variable de cada proyecto que enciende o apaga la factory. */
export const VARIABLE_ACTIVA = 'FACTORY_ACTIVA';
/** El flujo de cada proyecto que se lanza a mano: con workflow_dispatch, el despachador solo reconcilia. */
export const FLUJO_PROYECTO = 'factory.yml';

/** El proyecto del registro con ese nombre o ese repositorio. Solo se toca un proyecto de la factory. */
export function buscarProyecto(registro: Proyecto[], nombre: string): Proyecto {
  if (!nombre) throw new Error('Falta --proyecto: el nombre o el repositorio de un proyecto de proyectos.json');
  const p = registro.find(x => x.nombre === nombre || x.repo === nombre);
  if (!p) throw new Error(`${nombre} no está en proyectos.json. Los proyectos son: ${registro.map(x => x.nombre).join(', ')}`);
  return p;
}

/** El mensaje de GitHub, en una línea y recortado: no lleva el token, pero puede ser largo. */
const LARGO_DETALLE = 200;

/**
 * Por qué no se lanzó la reconciliación, según el estado HTTP y el mensaje de GitHub, y que llegará igual. Solo vale con el flujo activo:
 * si no lo está, ver avisoFlujoInactivo.
 */
export function avisoSinLanzamiento(estado: number | undefined, detalle = ''): string {
  const motivo =
    estado === 422 ? `Lo más probable es que el ${FLUJO_PROYECTO} de main aún no escuche workflow_dispatch: lanza actualizar-despachador y aprueba su PR.`
    : estado === 401 || estado === 403 ? 'El token no puede lanzar flujos en el proyecto: necesita Actions en escritura.'
    : estado === 404 ? `No se encuentra ${FLUJO_PROYECTO} en main del proyecto, o el token no tiene acceso al repositorio.`
    : `GitHub respondió ${estado ?? 'sin respuesta'}.`;
  const linea = detalle.replace(/\s+/g, ' ').trim().slice(0, LARGO_DETALLE);
  return `No se pudo lanzar la reconciliación. ${motivo}${linea ? ` (GitHub: ${linea})` : ''}`
    + ' La factory ya está encendida: la reconciliación llegará con la hora programada (schedule).';
}

/**
 * Null si el flujo está activo. Si no, por qué no correrá nada: un flujo desactivado no corre con ningún evento, ni a mano, ni a la hora
 * programada, ni al cambiar una etiqueta. En un repositorio público, GitHub lo desactiva tras 60 días sin actividad.
 */
export function avisoFlujoInactivo(estado: string, repo: string): string | null {
  if (estado === 'active') return null;
  const motivo =
    estado === 'disabled_inactivity' ? `GitHub desactivó ${FLUJO_PROYECTO} por inactividad`
    : estado === 'disabled_manually' ? `Alguien desactivó ${FLUJO_PROYECTO} a mano`
    : `${FLUJO_PROYECTO} está en el estado ${estado || 'desconocido'}`;
  return `${motivo}: no correrá con ningún evento. Actívalo con gh workflow enable ${FLUJO_PROYECTO} -R ${repo} y vuelve a lanzar encender.`;
}
