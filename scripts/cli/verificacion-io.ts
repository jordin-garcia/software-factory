// Lo que comparten post-merge y la reconciliación para verificar main tras un PR fusionado: la red, el reloj y el resumen.
import { leerEstado } from '../lib/estados.js';
import type { ClienteGitHub } from '../lib/github.js';
import { conResumen } from './resumen-io.js';
import { comprobarFusion, verificarFusion } from './verificador-io.js';

/** Solo el código: la página no se lee. Sin respuesta en 10 s, o con un error de red, null. */
export async function consultar(url: string): Promise<number | null> {
  try {
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000), headers: { 'cache-control': 'no-cache' } });
    await r.body?.cancel();
    return r.status;
  } catch {
    return null;
  }
}

export const dormir = (ms: number) => new Promise<void>(resolver => { setTimeout(resolver, ms); });

/** Comprueba el PR, con una segunda oportunidad para un corte de un momento: si falla aquí, la tarea no se entera de nada. */
export function comprobarConReintento(gh: ClienteGitHub, p: { pr: number; repo: string; appLogin: string }) {
  const comprobar = () => comprobarFusion(gh, p);
  return comprobar().catch(async () => {
    await dormir(10_000);
    return comprobar();
  });
}

/**
 * Verifica la tarea del PR y deja el resumen en la ruta, también si falla. Si falla, lo dice en la tarea, con `comoSeguir`, y lanza.
 * `comoSeguir` es una frase fija: depende de quién lanzó la verificación.
 */
export async function verificarConResumen(gh: ClienteGitHub, p: {
  issue: number; sha: string; pr: number; proyecto: string; appLogin: string; url: string; resumen: string; comoSeguir: string;
}): Promise<void> {
  const { issue, sha, pr, proyecto, appLogin, url } = p;
  await conResumen({
    ruta: p.resumen,
    base: { proyecto, issue, tipo: 'tarea', rol: 'verificador', urlEjecucion: url },
    ejecucion: null,
    datos: { sana: null, motivos: [] },
    // No se bloquea: relanzarla sigue desde donde se quedó. Si se bloqueara, el relanzamiento ya no la tocaría.
    alFallar: async () => {
      await gh.comentar(issue, `El verificador falló: ${url}. ${p.comoSeguir}`)
        .catch(() => console.log(`- #${issue}: no se pudo avisar del fallo`));
      return leerEstado((await gh.leerIssue(issue)).etiquetas).estado ?? 'sin estado';
    },
  }, () => verificarFusion(gh, { issue, sha, pr, repo: proyecto, appLogin, url, consultar, dormir, ahora: () => Date.now() }));
}
