// Las llamadas a GitHub de la guardia. Recibe el cliente, para poder probarla con uno falso.
import { tipoPorEstado } from '../lib/estados.js';
import type { ClienteGitHub } from '../lib/github.js';
import {
  type EventoGuardia, type SalidasGuardia, consumeCupo, decidirGuardia, planificarBloqueo,
} from '../lib/guardia.js';
import type { Permiso } from '../lib/tipos.js';

export interface ConfigGuardia { activa: boolean; horario: string; zona: string; ahora: Date; appLogin: string }

export async function atenderEvento(gh: ClienteGitHub, evento: EventoGuardia | null, config: ConfigGuardia):
  Promise<{ salidas: SalidasGuardia; motivo: string }> {
  // Los corchetes no caben en el login de una persona: así nadie recibe los permisos de la aplicación por llamarse igual.
  if (!/^[A-Za-z0-9-]+\[bot\]$/.test(config.appLogin)) throw new Error('FACTORY_APP_LOGIN no tiene el formato <slug>[bot]');

  if (!evento) {
    return { salidas: { accion: 'ignorar', issue: null, tipo: null }, motivo: 'el evento no es un issue etiquetado' };
  }

  // Las etiquetas ajenas y los estados compartidos (hecha, en-pausa, bloqueada) no disparan ningún rol. Se cortan aquí,
  // antes de las reglas: si no, la factory:bloqueada que pone la guardia volvería a bloquear el issue sin fin.
  const tipo = tipoPorEstado(evento.etiqueta);
  if (!tipo) {
    return { salidas: { accion: 'ignorar', issue: evento.issue, tipo: null }, motivo: 'la etiqueta no dispara ningún rol' };
  }

  // La aplicación crea las tareas y mueve las etiquetas, pero no es colaboradora: la API no le da permiso.
  const permisoDe = async (login: string): Promise<Permiso> => {
    if (login === config.appLogin) return 'write';
    return login === '' ? 'none' : gh.leerPermiso(login);
  };

  // Las etiquetas se leen ahora y no del evento, que puede ser viejo.
  const issue = await gh.leerIssue(evento.issue);
  const { accion, motivo } = decidirGuardia({
    activa: config.activa, horario: config.horario, zona: config.zona, ahora: config.ahora,
    permisoActor: await permisoDe(evento.actor), permisoAutor: await permisoDe(issue.autor),
    etiquetas: issue.etiquetas, etiquetaDisparadora: evento.etiqueta, consumeCupo: consumeCupo(evento.etiqueta),
  });

  if (accion === 'bloquear') {
    const plan = planificarBloqueo(issue.etiquetas, evento.etiqueta, motivo);
    if (plan) {
      await gh.cambiarEtiquetas(evento.issue, { quitar: plan.quitar, poner: plan.poner });
      await gh.comentar(evento.issue, plan.comentario);
    }
  }
  return { salidas: { accion, issue: evento.issue, tipo }, motivo };
}
