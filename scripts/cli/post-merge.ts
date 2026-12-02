// Verifica main tras fusionarse el PR de una tarea y, si está sana, la da por hecha y libera la siguiente. Determinista: no lleva agente
// ni gasta cupo. Lo lanza el despachador con el token de la aplicación en GH_TOKEN y su login en FACTORY_APP_LOGIN.
// Escribe la salida registrar en GITHUB_OUTPUT y, si es true, el resumen que guarda la rama de datos, también si falla.
// Uso: tsx scripts/cli/post-merge.ts --pr <n> --resumen <archivo.json>
import { parseArgs } from 'node:util';
import { leerEstado } from '../lib/estados.js';
import { crearCliente } from '../lib/github.js';
import { ejecutar, escribirSalida, numeroIssue, requerida, urlEjecucion } from './entorno-io.js';
import { conResumen } from './resumen-io.js';
import { comprobarFusion, verificarFusion } from './verificador-io.js';

/** Solo el código: la página no se lee. Sin respuesta en 10 s, o con un error de red, null. */
async function consultar(url: string): Promise<number | null> {
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000), headers: { 'cache-control': 'no-cache' } });
    await r.body?.cancel();
    return r.status;
  } catch {
    return null;
  }
}

const dormir = (ms: number) => new Promise<void>(resolver => { setTimeout(resolver, ms); });

ejecutar(async () => {
  const { values } = parseArgs({ options: { pr: { type: 'string' }, resumen: { type: 'string' } }, strict: true });
  const pr = numeroIssue(values.pr);
  if (!values.resumen) throw new Error('Falta --resumen');
  const proyecto = requerida('GITHUB_REPOSITORY');
  const appLogin = requerida('FACTORY_APP_LOGIN');
  const gh = crearCliente(requerida('GH_TOKEN'), proyecto);
  const url = urlEjecucion();

  // Si falla aquí, la tarea no se entera de nada: una segunda oportunidad para un corte de un momento.
  const comprobar = () => comprobarFusion(gh, { pr, repo: proyecto, appLogin });
  const fusion = await comprobar().catch(async () => {
    await dormir(10_000);
    return comprobar();
  });
  if ('ignorar' in fusion) {
    escribirSalida('registrar', 'false');
    console.log(`- PR #${pr}: no se verifica (${fusion.ignorar})`);
    return;
  }
  escribirSalida('registrar', 'true');
  const { issue, sha } = fusion;
  await conResumen({
    ruta: values.resumen,
    base: { proyecto, issue, tipo: 'tarea', rol: 'verificador', urlEjecucion: url },
    ejecucion: null,
    datos: { sana: null, motivos: [] },
    // No se bloquea: relanzar la ejecución sigue desde donde se quedó. Si se bloqueara, el relanzamiento ya no la tocaría.
    alFallar: async () => {
      await gh.comentar(issue, `El verificador falló: ${url}. Para repetirlo, relanza la ejecución que falló.`)
        .catch(() => console.log(`- #${issue}: no se pudo avisar del fallo`));
      return leerEstado((await gh.leerIssue(issue)).etiquetas).estado ?? 'sin estado';
    },
  }, () => verificarFusion(gh, {
    issue, sha, pr, repo: proyecto, appLogin, url, consultar,
    dormir,
    ahora: () => Date.now(),
  }));
});
