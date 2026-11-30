// Prepara la carpeta que lee el revisor: el diff del PR, sus archivos y los de main. Escribe la salida sha, el commit que se revisa.
// Corre en el trabajo de agente, después de esperar su turno, y sin token: los productos son públicos.
// Si el revisor externo dejó comentarios, los añade a la tarea que lee el agente.
// Uso: tsx scripts/cli/preparar-revision.ts --issue <n> --producto <dir> --tarea <archivo.json> --externo <archivo.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ramaDeTarea } from '../lib/publicacion.js';
import { conRevisionExterna, leerRevisionExterna } from '../lib/revisor-externo/indice.js';
import type { Tarea } from '../lib/roles.js';
import { ejecutar, escribirSalida, leerSiExiste, numeroIssue, requerida } from './entorno-io.js';
import { GIT_SIN_CREDENCIALES } from './git-io.js';
import { prepararRevision } from './revision-git.js';

ejecutar(() => {
  const { values } = parseArgs({
    options: { issue: { type: 'string' }, producto: { type: 'string' }, tarea: { type: 'string' }, externo: { type: 'string' } }, strict: true,
  });
  if (!values.producto || !values.tarea || !values.externo) throw new Error('Faltan --producto, --tarea o --externo');
  const issue = numeroIssue(values.issue);
  const externo = leerRevisionExterna(leerSiExiste(values.externo));
  const tarea: Tarea = JSON.parse(readFileSync(values.tarea, 'utf8'));
  writeFileSync(values.tarea, JSON.stringify(conRevisionExterna(tarea, externo)));
  const sha = prepararRevision({
    url: `https://github.com/${requerida('GITHUB_REPOSITORY')}.git`, rama: ramaDeTarea(issue), producto: resolve(values.producto),
    entorno: GIT_SIN_CREDENCIALES(),
  });
  escribirSalida('sha', sha);
  console.log(`- #${issue}: se revisa ${sha.slice(0, 7)}, ${externo.comentarios === null ? 'sin' : 'con'} revisor externo`);
});
