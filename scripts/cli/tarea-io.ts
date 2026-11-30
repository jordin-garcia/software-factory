// Reúne lo que un agente puede leer de una tarea: solo texto de cuentas con permiso de escritura.
import { leerEstado } from '../lib/estados.js';
import type { ClienteGitHub } from '../lib/github.js';
import { ramaDeTarea } from '../lib/publicacion.js';
import type { Tarea } from '../lib/roles.js';
import { crearPermisoDe, puedeEscribir } from './permisos-io.js';

export async function reunirTarea(gh: ClienteGitHub, p: { issue: number; etiqueta: string; appLogin: string }): Promise<Tarea> {
  const permisoDe = crearPermisoDe(gh, p.appLogin);
  const issue = await gh.leerIssue(p.issue);
  if (!puedeEscribir(await permisoDe(issue.autor))) throw new Error('El autor del issue no tiene permiso de escritura');
  if (leerEstado(issue.etiquetas).estado !== p.etiqueta) throw new Error('El estado del issue ya no es el que disparó el rol');

  const pr = await gh.buscarPr(ramaDeTarea(p.issue));
  const textos = [...await gh.leerComentarios(p.issue), ...(pr === null ? [] : await gh.leerTextosPr(pr))]
    .sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha));

  const comentarios: Tarea['comentarios'] = [];
  for (const t of textos) {
    if (!t.cuerpo.trim()) continue;
    // Las transiciones son el registro de la factory: no le dicen nada al agente.
    if (t.autor === p.appLogin && t.cuerpo.includes('<!-- factory:transicion ')) continue;
    if (puedeEscribir(await permisoDe(t.autor))) comentarios.push({ autor: t.autor, cuerpo: t.cuerpo });
  }
  return { issue: p.issue, etiqueta: p.etiqueta, titulo: issue.titulo, cuerpo: issue.cuerpo, comentarios };
}
