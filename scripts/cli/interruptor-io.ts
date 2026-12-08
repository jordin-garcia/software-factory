// Enciende o apaga la factory en un proyecto: pone FACTORY_ACTIVA en su repositorio y, al encenderla, lanza su factory.yml a mano para
// que reconcilie ya. GitHub no emite ningún evento al cambiar una variable, y la hora programada puede tardar horas.
// Lo ejecuta la persona operadora en su máquina, desde la raíz de la factory, con su propia sesión: GH_TOKEN si está y, si no, la de
// `gh` (`gh auth token`). Necesita Variables y Actions en escritura en el proyecto. No usa el token de administración, que no sale del
// repositorio de la factory, ni el de la aplicación, que no tiene esos permisos a propósito: su clave está en cada proyecto.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Octokit } from '@octokit/rest';
import { FLUJO_PROYECTO, VARIABLE_ACTIVA, avisoFlujoInactivo, avisoSinLanzamiento, buscarProyecto } from '../lib/interruptor.js';
import type { Proyecto } from '../lib/proyecto.js';

/** GH_TOKEN o, si no está, el de la sesión de gh. No se imprime nunca. */
function tokenOperadora(): string {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (token) return token;
  } catch {
    // Sin gh o sin sesión: se dice abajo, sin el detalle, que podría llevar el token.
  }
  throw new Error('Falta GH_TOKEN, y no hay sesión de gh: ejecuta gh auth login');
}

const estadoDe = (e: unknown): number | undefined => (e as { status?: number }).status;
/** El mensaje de GitHub de un error de Octokit. No lleva el token ni la petición. */
const mensajeDe = (e: unknown): string => (e as { response?: { data?: { message?: unknown } } }).response?.data?.message?.toString() ?? '';

async function fijarActiva(gh: Octokit, owner: string, repo: string, value: 'true' | 'false'): Promise<void> {
  try {
    await gh.rest.actions.updateRepoVariable({ owner, repo, name: VARIABLE_ACTIVA, value });
  } catch (e) {
    if (estadoDe(e) !== 404) throw e;
    try {
      await gh.rest.actions.createRepoVariable({ owner, repo, name: VARIABLE_ACTIVA, value });
    } catch (e2) {
      // Un token de grano fino sin acceso al repositorio recibe 404 en las dos: «Not Found» no diría nada.
      throw new Error(`No se pudo poner ${VARIABLE_ACTIVA} en ${owner}/${repo} (${estadoDe(e2) ?? 'sin respuesta'}): `
        + 'no existe el repositorio, o el token no tiene Variables en escritura en él');
    }
  }
}

/**
 * La URL del run lanzado, o la del flujo si GitHub no la dice; o el aviso si no se pudo lanzar, y si es porque el flujo no está activo:
 * entonces tampoco correrá a la hora programada.
 */
async function lanzarReconciliacion(gh: Octokit, owner: string, repo: string): Promise<{ url: string } | { aviso: string; inactivo: boolean }> {
  try {
    const { data: flujo } = await gh.rest.actions.getWorkflow({ owner, repo, workflow_id: FLUJO_PROYECTO });
    const inactivo = avisoFlujoInactivo(flujo.state, `${owner}/${repo}`);
    if (inactivo) return { aviso: inactivo, inactivo: true };
    const { data } = await gh.rest.actions.createWorkflowDispatch({
      owner, repo, workflow_id: FLUJO_PROYECTO, ref: 'main', return_run_details: true,
    });
    const run = (data as { html_url?: string } | undefined)?.html_url;
    return { url: run ?? `https://github.com/${owner}/${repo}/actions/workflows/${FLUJO_PROYECTO}` };
  } catch (e) {
    return { aviso: avisoSinLanzamiento(estadoDe(e), mensajeDe(e)), inactivo: false };
  }
}

export async function cambiarInterruptor(activa: boolean): Promise<void> {
  const { values } = parseArgs({ options: { proyecto: { type: 'string' } }, strict: true });
  const registro: Proyecto[] = JSON.parse(readFileSync('proyectos.json', 'utf8'));
  const proyecto = buscarProyecto(registro, values.proyecto ?? '');
  const [owner, repo] = proyecto.repo.split('/');
  const gh = new Octokit({ auth: tokenOperadora() });

  await fijarActiva(gh, owner, repo, activa ? 'true' : 'false');
  console.log(`- ${proyecto.repo}: ${VARIABLE_ACTIVA}=${activa}`);
  if (!activa) {
    console.log('- Lo que ya está en curso no se cancela.');
    return;
  }
  const r = await lanzarReconciliacion(gh, owner, repo);
  if ('url' in r) {
    console.log(`- Reconciliación lanzada: ${r.url}`);
    console.log('- Reanuda como mucho una tarea, y ninguna si hay otro run de factory.yml en curso. Si había más en pausa, vuelve a lanzar'
      + ' encender cuando acabe ese run, o espera a la hora programada.');
    return;
  }
  // Encendida, pero no correrá nada: no puede acabar bien.
  if (r.inactivo) throw new Error(r.aviso);
  console.log(`- ${r.aviso}`);
}
