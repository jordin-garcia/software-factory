// Git con autenticación por cabecera HTTP, pasada por variables de entorno.
// El token nunca va en la URL ni en los argumentos, así que no aparece en los mensajes de git.
import { spawnSync } from 'node:child_process';

// Sin la configuración del sistema ni de la cuenta, ni hooks: los runners traen git-lfs en ella, y un .gitattributes
// escrito por un agente lo lanzaría fuera del sandbox contra el servidor que diga su .lfsconfig.
const AISLADO = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' };

export function entornoGit(token: string): NodeJS.ProcessEnv {
  const credencial = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    ...process.env,
    ...AISLADO,
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${credencial}`,
    GIT_CONFIG_KEY_1: 'core.hooksPath',
    GIT_CONFIG_VALUE_1: '/dev/null',
    GIT_AUTHOR_NAME: 'github-actions[bot]',
    GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
    GIT_COMMITTER_NAME: 'github-actions[bot]',
    GIT_COMMITTER_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
  };
}

const VARIABLES_BASICAS = ['PATH', 'Path', 'HOME', 'USERPROFILE', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LANG'];

/** Entorno mínimo, sin tokens: para git sobre contenido que escribió un agente y para repositorios públicos. */
export function GIT_SIN_CREDENCIALES(): NodeJS.ProcessEnv {
  const entorno = Object.fromEntries(VARIABLES_BASICAS.flatMap(v => (process.env[v] ? [[v, process.env[v]]] : [])));
  return { ...entorno, ...AISLADO, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' };
}

const MAX_MS = 5 * 60 * 1000;

/**
 * `reservado`: el error no incluye lo que dice git, que puede citar nombres de archivo escritos por un agente.
 * `crudo`: no se recortan los espacios de los extremos, que en una lista de archivos pueden ser de un nombre.
 */
export function git(args: string[], cwd: string, env: NodeJS.ProcessEnv, o: { entrada?: string; reservado?: boolean; crudo?: boolean } = {}): string {
  const r = spawnSync('git', args, { cwd, env, input: o.entrada, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: MAX_MS });
  if (r.status !== 0) {
    const orden = args.find(a => /^[a-z][a-z-]*$/.test(a)) ?? '';
    throw new Error(`git ${orden} falló (código ${r.status})${o.reservado ? '' : `: ${(r.stderr ?? '').trim()}`}`);
  }
  return o.crudo ? r.stdout : r.stdout.trim();
}
