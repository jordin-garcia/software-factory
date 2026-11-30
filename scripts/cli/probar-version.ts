// Prueba una versión nueva de Claude Code. Lo lanza actualizar-claude-code.yml, sin token de escritura.
// Uso: tsx scripts/cli/probar-version.ts decidir   escribe las salidas actualizar y version
//      tsx scripts/cli/probar-version.ts prueba    lanza claude con el sandbox y comprueba que se entiende su salida
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clasificarSalida, extraerCupo, extraerResultado, leerStream } from '../lib/resumen.js';
import { VERSION_CLAUDE_CODE, ajustesClaude } from '../lib/roles.js';
import { decidirActualizacion } from '../lib/version.js';
import { ejecutar, escribirSalida, requerida } from './entorno-io.js';
import { GIT_SIN_CREDENCIALES } from './git-io.js';

function decidir() {
  const r = spawnSync('npm', ['view', '@anthropic-ai/claude-code', 'dist-tags.latest'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`npm view falló (código ${r.status})`);
  const ultima = r.stdout.trim();
  const actualizar = decidirActualizacion(VERSION_CLAUDE_CODE, ultima);
  escribirSalida('actualizar', String(actualizar));
  escribirSalida('version', ultima);
  console.log(`- Fijada ${VERSION_CLAUDE_CODE}, última ${ultima}: ${actualizar ? 'se prueba' : 'nada que hacer'}`);
}

/** No imprime la salida de claude: solo qué comprobación falló. */
function prueba() {
  const dir = mkdtempSync(join(tmpdir(), 'prueba-'));
  try {
    const r = spawnSync('claude', [
      '-p', 'Responde solo OK', '--max-turns', '1', '--model', 'haiku', '--output-format', 'stream-json', '--verbose',
      '--permission-mode', 'dontAsk', '--setting-sources', 'user', '--strict-mcp-config', '--settings', JSON.stringify(ajustesClaude([])),
    ], {
      cwd: dir, encoding: 'utf8', input: '', timeout: 300_000,
      env: { ...GIT_SIN_CREDENCIALES(), CI: 'true', CLAUDE_CODE_OAUTH_TOKEN: requerida('CLAUDE_CODE_OAUTH_TOKEN') },
    });
    const eventos = leerStream((r.stdout ?? '').split('\n'));
    const cupo = extraerCupo(eventos);
    const resultado = clasificarSalida({ codigoSalida: r.status ?? 1, resultado: extraerResultado(eventos), stderr: r.stderr ?? '', cupo });
    if (resultado !== 'termino') throw new Error(`La prueba no terminó bien: ${resultado} (código ${r.status})`);
    if (!cupo) throw new Error('La salida no trae rate_limit_event');
    console.log('- La versión responde y su salida se entiende');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

ejecutar(() => {
  const modo = process.argv[2];
  if (modo === 'decidir') return decidir();
  if (modo === 'prueba') return prueba();
  throw new Error('El modo es decidir o prueba');
});
