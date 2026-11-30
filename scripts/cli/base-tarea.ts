// Decide sobre qué commit trabaja el agente: la rama de la tarea si ya existe, o main. Escribe la salida base.
// Se calcula dentro del trabajo de agente, después de esperar su turno, y sin token: los productos son públicos.
// Uso: tsx scripts/cli/base-tarea.ts --issue <n>
import { parseArgs } from 'node:util';
import { ramaDeTarea } from '../lib/publicacion.js';
import { shaDeLsRemote } from '../lib/registro.js';
import { ejecutar, escribirSalida, numeroIssue, requerida } from './entorno-io.js';
import { GIT_SIN_CREDENCIALES, git } from './git-io.js';

ejecutar(() => {
  const { values } = parseArgs({ options: { issue: { type: 'string' } }, strict: true });
  const issue = numeroIssue(values.issue);
  const url = `https://github.com/${requerida('GITHUB_REPOSITORY')}.git`;
  const sha = (rama: string) => shaDeLsRemote(git(['ls-remote', '--heads', url, `refs/heads/${rama}`], '.', GIT_SIN_CREDENCIALES()), rama);
  const deTarea = sha(ramaDeTarea(issue));
  const base = deTarea ?? sha('main');
  if (!base) throw new Error('El repositorio no tiene rama main');
  escribirSalida('base', base);
  console.log(`- #${issue}: el agente parte de ${deTarea ? 'la rama de la tarea' : 'main'} (${base.slice(0, 7)})`);
});
