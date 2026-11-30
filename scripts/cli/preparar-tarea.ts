// Guarda en un archivo lo que el agente va a leer de la tarea. Lo lanza el trabajo de la guardia con el token de la
// aplicación en GH_TOKEN: el trabajo de agente no puede consultar los permisos de quien comenta.
// Uso: tsx scripts/cli/preparar-tarea.ts --issue <n> --etiqueta <estado> --salida <archivo.json>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { crearCliente } from '../lib/github.js';
import { ejecutar, numeroIssue, requerida } from './entorno-io.js';
import { reunirTarea } from './tarea-io.js';

ejecutar(async () => {
  const { values } = parseArgs({
    options: { issue: { type: 'string' }, etiqueta: { type: 'string' }, salida: { type: 'string' } }, strict: true,
  });
  if (!values.etiqueta || !values.salida) throw new Error('Faltan --etiqueta o --salida');
  const issue = numeroIssue(values.issue);
  const gh = crearCliente(requerida('GH_TOKEN'), requerida('GITHUB_REPOSITORY'));
  const tarea = await reunirTarea(gh, { issue, etiqueta: values.etiqueta, appLogin: requerida('FACTORY_APP_LOGIN') });
  mkdirSync(dirname(values.salida), { recursive: true });
  writeFileSync(values.salida, JSON.stringify(tarea));
  console.log(`- #${issue}: tarea preparada con ${tarea.comentarios.length} comentarios`);
});
