// Las llamadas a GitHub de la guardia. Recibe el cliente, para poder probarla con uno falso.
import { tipoPorEstado } from '../lib/estados.js';
import type { ClienteGitHub } from '../lib/github.js';
import {
  type EventoGuardia, type SalidasGuardia, consumeCupo, decidirGuardia, planificarBloqueo,
} from '../lib/guardia.js';
import { crearPermisoDe } from './permisos-io.js';
import { pasarA } from './publicar-io.js';

export interface ConfigGuardia { activa: boolean; horario: string; zona: string; ahora: Date; appLogin: string }

export async function atenderEvento(gh: ClienteGitHub, evento: EventoGuardia | null, config: ConfigGuardia):
  Promise<{ salidas: SalidasGuardia; motivo: string }> {
  const permisoDe = crearPermisoDe(gh, config.appLogin);

  if (!evento) {
    return { salidas: { accion: 'ignorar', issue: null, tipo: null }, motivo: 'el evento no es un issue etiquetado' };
  }

  // Las etiquetas ajenas y los estados compartidos (hecha, en-pausa, bloqueada) no disparan ningún rol. Se cortan aquí,
  // antes de las reglas: si no, la factory:bloqueada que pone la guardia volvería a bloquear el issue sin fin.
  const tipo = tipoPorEstado(evento.etiqueta);
  if (!tipo) {
    return { salidas: { accion: 'ignorar', issue: evento.issue, tipo: null }, motivo: 'la etiqueta no dispara ningún rol' };
  }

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
  // Con la factory apagada o fuera de horario, en pausa: la reconciliación lo devuelve a este estado cuando pueda trabajar.
  // Si entre tanto alguien lo cambió, pasarA no toca nada.
  if (accion === 'esperar') await pasarA(gh, evento.issue, { de: evento.etiqueta, a: 'factory:en-pausa', motivo });
  return { salidas: { accion, issue: evento.issue, tipo }, motivo };
}
