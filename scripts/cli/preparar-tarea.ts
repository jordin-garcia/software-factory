// Guarda en un archivo lo que el agente va a leer de la tarea. Lo lanza el trabajo de la guardia con el token de la
// aplicación en GH_TOKEN: el trabajo de agente no puede consultar los permisos de quien comenta.
// Escribe la salida momento y, si es para el revisor, externo: si hay que esperar a un revisor externo. Para el revisor, además,
// retira antes el veredicto anterior del commit, y si no se puede revisar bloquea la tarea con el motivo y falla: el agente no arranca.
// Lo mismo, para cualquier rol, con un issue de la aplicación que no es una tarea, como el aviso que abre el verificador.
// Uso: tsx scripts/cli/preparar-tarea.ts --issue <n> --etiqueta <estado> --salida <archivo.json>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { leerConfigRevision } from '../lib/config.js';
import { type ClienteGitHub, crearCliente } from '../lib/github.js';
import { obtenerRevisorExterno } from '../lib/revisor-externo/indice.js';
import type { Tarea } from '../lib/roles.js';
import { ejecutar, escribirSalida, numeroIssue, requerida } from './entorno-io.js';
import { bloquearSiSigue } from './publicar-io.js';
import { reunirRevision } from './revision-io.js';
import { comprobarQueEsTarea, reunirTarea } from './tarea-io.js';
import { retirarVeredicto } from './veredicto-io.js';

async function paraElRevisor(gh: ClienteGitHub, p: { issue: number; etiqueta: string; appLogin: string }): Promise<Tarea> {
  await retirarVeredicto(gh, p.issue, p.etiqueta);
  const { revisorExterno } = leerConfigRevision(await gh.leerArchivo('.factory/config.json', 'main'));
  const instrucciones = readFileSync(new URL('../../roles/revisor.md', import.meta.url), 'utf8');
  const r = await reunirRevision(gh, { ...p, instrucciones });
  if ('impedimento' in r) {
    await bloquearSiSigue(gh, p.issue, p.etiqueta, r.impedimento);
    throw new Error('La tarea no se puede revisar: el motivo está en el issue');
  }
  escribirSalida('externo', String(obtenerRevisorExterno(revisorExterno) !== null));
  return r.tarea;
}

ejecutar(async () => {
  const { values } = parseArgs({
    options: { issue: { type: 'string' }, etiqueta: { type: 'string' }, salida: { type: 'string' } }, strict: true,
  });
  if (!values.etiqueta || !values.salida) throw new Error('Faltan --etiqueta o --salida');
  const issue = numeroIssue(values.issue);
  // Antes de leer nada: si la etiqueta se vuelve a poner después, lo que se lee aquí puede ser viejo.
  escribirSalida('momento', new Date().toISOString());
  const gh = crearCliente(requerida('GH_TOKEN'), requerida('GITHUB_REPOSITORY'));
  const datos = { issue, etiqueta: values.etiqueta, appLogin: requerida('FACTORY_APP_LOGIN') };
  await comprobarQueEsTarea(gh, datos);
  const tarea = values.etiqueta === 'factory:en-revision' ? await paraElRevisor(gh, datos) : await reunirTarea(gh, datos);
  mkdirSync(dirname(values.salida), { recursive: true });
  writeFileSync(values.salida, JSON.stringify(tarea));
  console.log(`- #${issue}: tarea preparada con ${tarea.comentarios.length} comentarios`);
});
