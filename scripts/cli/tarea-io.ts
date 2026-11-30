// Reúne lo que un agente puede leer de una tarea: solo texto de cuentas con permiso de escritura.
import { leerEstado, tipoPorEstado } from '../lib/estados.js';
import type { ClienteGitHub } from '../lib/github.js';
import { sinMarcadorPlan } from '../lib/plan.js';
import { ramaDeTarea } from '../lib/publicacion.js';
import type { Tarea } from '../lib/roles.js';
import { textoTarea } from '../lib/tareas.js';
import { esRevision, textoRevision } from '../lib/veredicto.js';
import { crearPermisoDe, puedeEscribir } from './permisos-io.js';

export async function reunirTarea(gh: ClienteGitHub, p: { issue: number; etiqueta: string; appLogin: string }): Promise<Tarea> {
  const permisoDe = crearPermisoDe(gh, p.appLogin);
  const issue = await gh.leerIssue(p.issue);
  if (!puedeEscribir(await permisoDe(issue.autor))) throw new Error('El autor del issue no tiene permiso de escritura');
  if (leerEstado(issue.etiquetas).estado !== p.etiqueta) throw new Error('El estado del issue ya no es el que disparó el rol');

  // Una especificación no tiene PR: el de una rama con su número sería de otra cosa.
  const pr = tipoPorEstado(p.etiqueta) === 'tarea' ? await gh.buscarPr(ramaDeTarea(p.issue)) : null;
  const textos = [...await gh.leerComentarios(p.issue), ...(pr === null ? [] : await gh.leerTextosPr(pr))]
    .sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha));

  const comentarios: Tarea['comentarios'] = [];
  for (const t of textos) {
    const sinPlan = sinMarcadorPlan(t.cuerpo);
    // La revisión llega tal como la escribió el revisor. Su marcador lo puede copiar cualquiera.
    const revision = t.autor === p.appLogin && esRevision(sinPlan);
    const cuerpo = revision ? textoRevision(sinPlan) : sinPlan;
    if (!cuerpo.trim()) continue;
    // Las transiciones son el registro de la factory: no le dicen nada al agente.
    if (t.autor === p.appLogin && t.cuerpo.includes('<!-- factory:transicion ')) continue;
    if (!puedeEscribir(await permisoDe(t.autor))) continue;
    // Solo la última revisión es imprescindible.
    if (revision) for (const c of comentarios) delete c.fija;
    comentarios.push(revision ? { autor: t.autor, cuerpo, fija: true } : { autor: t.autor, cuerpo });
  }
  const cuerpo = issue.autor === p.appLogin ? textoTarea(issue.cuerpo) : issue.cuerpo;
  return { issue: p.issue, etiqueta: p.etiqueta, titulo: issue.titulo, cuerpo, comentarios };
}
