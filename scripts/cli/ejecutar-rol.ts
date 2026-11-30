// Lanza un agente de Claude Code sobre el proyecto y deja en --salida lo que necesita el trabajo de publicación:
// ejecucion.json y, para el implementador, cambios.patch. No imprime la salida del agente.
// CLAUDE_CODE_OAUTH_TOKEN es el único secreto de este trabajo.
// Uso: tsx scripts/cli/ejecutar-rol.ts <rol> --tarea <archivo.json> --producto <dir> --salida <dir>
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { contieneSecreto, reducirEventos, type Ejecucion } from '../lib/publicacion.js';
import { clasificarSalida, extraerCupo, extraerResultado, leerStream, necesitaOperadora } from '../lib/resumen.js';
import { ROLES, type Tarea, componerPrompt, construirArgsClaude, elegirModelo } from '../lib/roles.js';
import type { RolAgente } from '../lib/tipos.js';
import { ejecutar, requerida } from './entorno-io.js';
import { GIT_SIN_CREDENCIALES, git } from './git-io.js';
import { buscarSecreto, copiarGitDir, generarParche } from './parche-io.js';

// Menos que el límite del trabajo, para que un agente colgado acabe en un fallo registrado y no en una cancelación.
const MAX_MS = 90 * 60 * 1000;

const RAIZ = new URL('../../', import.meta.url);
const ESQUEMAS: Partial<Record<RolAgente, string>> = { implementador: 'esquemas/implementacion.schema.json' };

const deLaFactory = (ruta: string) => readFileSync(new URL(ruta, RAIZ), 'utf8');

/** La configuración sale de main, nunca de la rama de la tarea. */
function configDeMain(producto: string): unknown {
  const entorno = GIT_SIN_CREDENCIALES();
  git(['fetch', '-q', '--depth=1', 'origin', 'main'], producto, entorno);
  return JSON.parse(git(['show', 'FETCH_HEAD:.factory/config.json'], producto, entorno));
}

/** El agente recibe un entorno mínimo: del trabajo solo le llega el token de la suscripción. */
function lanzarClaude(args: string[], producto: string, token: string, privado: string): Promise<{ codigo: number; stdout: string; stderr: string }> {
  const rutas = { out: join(privado, 'stdout'), err: join(privado, 'stderr') };
  const out = openSync(rutas.out, 'w');
  const err = openSync(rutas.err, 'w');
  return new Promise((resolver, rechazar) => {
    const hijo = spawn('claude', args, {
      cwd: producto, stdio: ['ignore', out, err],
      env: { ...GIT_SIN_CREDENCIALES(), CI: 'true', CLAUDE_CODE_OAUTH_TOKEN: token },
    });
    const fin = setTimeout(() => {
      hijo.kill('SIGTERM');
      setTimeout(() => hijo.kill('SIGKILL'), 30_000).unref();
    }, MAX_MS);
    let cerrado = false;
    // Si claude no se puede lanzar, Node emite `error` y después `close`.
    const cerrar = () => {
      if (cerrado) return;
      cerrado = true;
      clearTimeout(fin);
      closeSync(out);
      closeSync(err);
    };
    hijo.on('error', () => {
      cerrar();
      rechazar(new Error('No se pudo lanzar claude'));
    });
    hijo.on('close', codigo => {
      cerrar();
      resolver({ codigo: codigo ?? 1, stdout: readFileSync(rutas.out, 'utf8'), stderr: readFileSync(rutas.err, 'utf8') });
    });
  });
}

ejecutar(async () => {
  const { values, positionals } = parseArgs({
    options: { tarea: { type: 'string' }, producto: { type: 'string' }, salida: { type: 'string' } },
    allowPositionals: true, strict: true,
  });
  const rol = positionals[0] as RolAgente;
  if (!Object.hasOwn(ROLES, rol ?? '')) throw new Error('El rol no existe');
  if (!values.tarea || !values.producto || !values.salida) throw new Error('Faltan --tarea, --producto o --salida');
  const token = requerida('CLAUDE_CODE_OAUTH_TOKEN');
  const producto = resolve(values.producto);
  const salida = resolve(values.salida);
  // Lo privado (la copia del .git y la salida del agente) no está en la carpeta que se sube como artefacto.
  const privado = mkdtempSync(join(tmpdir(), 'rol-'));
  mkdirSync(salida, { recursive: true });

  try {
    const tarea: Tarea = JSON.parse(readFileSync(values.tarea, 'utf8'));
    const esquema = ESQUEMAS[rol];
    const config = {
      ...ROLES[rol], modelo: elegirModelo(rol, configDeMain(producto)),
      esquema: esquema ? JSON.stringify(JSON.parse(deLaFactory(esquema))) : null,
    };
    const [opcionP, ...resto] = construirArgsClaude(config);
    const prompt = componerPrompt(deLaFactory(`roles/${rol}.md`), tarea);
    const gitDir = copiarGitDir(producto, join(privado, 'git'));

    const inicio = new Date().toISOString();
    const r = await lanzarClaude([opcionP, prompt, ...resto], producto, token, privado);
    const fin = new Date().toISOString();

    const eventos = leerStream(r.stdout.split('\n'));
    const resultadoAgente = extraerResultado(eventos);
    const ejecucion: Ejecucion = {
      resultado: clasificarSalida({ codigoSalida: r.codigo, resultado: resultadoAgente, stderr: r.stderr, cupo: extraerCupo(eventos) }),
      modelo: config.modelo, inicio, fin, eventos: reducirEventos(eventos),
      salida: (resultadoAgente?.salidaEstructurada ?? null) as Ejecucion['salida'],
      aviso: necesitaOperadora(resultadoAgente),
    };

    let parche = Buffer.alloc(0);
    if (rol === 'implementador' && ejecucion.resultado === 'termino') {
      const ruta = join(privado, 'cambios.patch');
      try {
        generarParche(producto, gitDir, ruta);
        parche = readFileSync(ruta);
      } catch {
        // El resumen se registra igual: la ejecución gastó turnos y cupo.
        ejecucion.resultado = 'fallo';
        ejecucion.aviso = 'No se pudo generar el parche con los cambios del agente';
      }
    }
    // Última defensa antes de que algo salga del trabajo: los artefactos de un repositorio público se pueden descargar.
    const json = JSON.stringify(ejecucion);
    const enParche = parche.length > 0 && buscarSecreto(producto, gitDir, join(privado, 'texto'), token);
    if (enParche || contieneSecreto(json, [token])) {
      throw new Error('La salida del agente contiene el token: no se publica nada');
    }
    writeFileSync(join(salida, 'ejecucion.json'), json);
    if (rol === 'implementador') writeFileSync(join(salida, 'cambios.patch'), parche);
    console.log(`- ${rol}: ${ejecucion.resultado} con ${config.modelo}, ${resultadoAgente?.turnos ?? 0} turnos, código ${r.codigo}`);
    if (ejecucion.aviso) console.log(`- ${ejecucion.aviso}`);
  } finally {
    rmSync(privado, { recursive: true, force: true });
  }
});
