// Verifica main tras fusionarse el PR de una tarea y, si está sana, la da por hecha y libera la siguiente. Determinista: no lleva agente
// ni gasta cupo. Lo lanza el despachador con el token de la aplicación en GH_TOKEN y su login en FACTORY_APP_LOGIN.
// Escribe la salida registrar en GITHUB_OUTPUT y, si es true, el resumen que guarda la rama de datos, también si falla.
// Uso: tsx scripts/cli/post-merge.ts --pr <n> --resumen <archivo.json>
import { parseArgs } from 'node:util';
import { crearCliente } from '../lib/github.js';
import { ejecutar, escribirSalida, numeroIssue, requerida, urlEjecucion } from './entorno-io.js';
import { comprobarConReintento, verificarConResumen } from './verificacion-io.js';

ejecutar(async () => {
  const { values } = parseArgs({ options: { pr: { type: 'string' }, resumen: { type: 'string' } }, strict: true });
  const pr = numeroIssue(values.pr);
  if (!values.resumen) throw new Error('Falta --resumen');
  const proyecto = requerida('GITHUB_REPOSITORY');
  const appLogin = requerida('FACTORY_APP_LOGIN');
  const gh = crearCliente(requerida('GH_TOKEN'), proyecto);

  const fusion = await comprobarConReintento(gh, { pr, repo: proyecto, appLogin });
  if ('ignorar' in fusion) {
    escribirSalida('registrar', 'false');
    console.log(`- PR #${pr}: no se verifica (${fusion.ignorar})`);
    return;
  }
  escribirSalida('registrar', 'true');
  await verificarConResumen(gh, { issue: fusion.issue, sha: fusion.sha, pr, proyecto, appLogin, url: urlEjecucion(), resumen: values.resumen,
    comoSeguir: 'Para repetirlo, relanza la ejecución que falló.' });
});
