// El check `migraciones`: compara las migraciones de HEAD con las de main y pasa Squawk a las nuevas.
// Uso, dentro del repositorio y con todo el historial: node revisar-migraciones.ts
// El SQL se lee de git y no del disco: en el PR, un archivo puede ser un enlace a otro del runner.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leerArbol, leerExcepciones, leerSquawk, migracionesNuevas, revisarArbol, revisarContenido, sinExcepciones } from './lib/migraciones.ts';

const MAXIMO = 256 * 1024 * 1024;
// El nombre completo: una etiqueta o una rama también se pueden llamar `origin/main`.
const MAIN = 'refs/remotes/origin/main';

function git(...args: string[]): Buffer {
  const r = spawnSync('git', args, { maxBuffer: MAXIMO });
  if (r.status !== 0) throw new Error(`Ha fallado git ${args[0]}. ¿Se ha descargado todo el historial, con ${MAIN}?`);
  return r.stdout;
}

// `--full-tree`: sin él, git busca la ruta desde la carpeta actual y no encontraría nada.
const arbol = (commit: string) => leerArbol(git('ls-tree', '-r', '-z', '--full-tree', commit, '--', 'migraciones').toString('utf8'));

// En un push a main, HEAD ya está en main, y main puede ir por delante si hubo otra fusión: no hay nada nuevo que comparar.
const enMain = git('rev-list', '--count', `${MAIN}..HEAD`).toString('utf8').trim() === '0';
const pr = arbol('HEAD');
const main = enMain ? pr : arbol(MAIN);

const problemas = revisarArbol(main, pr);
const excepciones = leerExcepciones(readFileSync(join(import.meta.dirname, 'excepciones.json'), 'utf8'));

const nuevas = migracionesNuevas(main, pr);

const temporal = mkdtempSync(join(tmpdir(), 'migraciones-'));
try {
  const analizables: string[] = [];
  for (const { nombre, blob } of nuevas) {
    const contenido = git('show', blob);
    let sql: string;
    try {
      sql = new TextDecoder('utf-8', { fatal: true }).decode(contenido);
    } catch {
      problemas.push(`${nombre}: no es texto UTF-8. Guárdala en UTF-8.`);
      continue;
    }
    problemas.push(...revisarContenido(nombre, sql));
    writeFileSync(join(temporal, nombre), contenido);
    analizables.push(nombre);
  }

  if (analizables.length > 0) {
    // `--config`: sin él, Squawk busca un `.squawk.toml` hacia arriba.
    const squawk = spawnSync(process.execPath, [createRequire(import.meta.url).resolve('squawk-cli/js/bin/squawk'),
      '--config', join(import.meta.dirname, 'squawk.toml'), '--reporter', 'json', ...analizables],
    { cwd: temporal, encoding: 'utf8', maxBuffer: MAXIMO });
    for (const h of sinExcepciones(leerSquawk(squawk.status, squawk.stdout, analizables), excepciones)) {
      problemas.push(`${h.archivo}, línea ${h.linea}: ${h.regla === 'syntax-error'
        ? 'Squawk no entiende el SQL (syntax-error). Corrige la sintaxis.'
        : `no cumple la regla ${h.regla} de Squawk. Qué es y cómo evitarla: https://squawkhq.com/docs/${h.regla}`}`);
    }
  }
} finally {
  rmSync(temporal, { recursive: true, force: true });
}

if (problemas.length > 0) {
  console.log(`Las migraciones no cumplen las reglas de docs/arquitectura.md:\n${problemas.map(p => `- ${p}`).join('\n')}`);
  process.exitCode = 1;
} else {
  console.log(`Migraciones correctas: ${pr.length}. Nuevas: ${nuevas.map(m => m.nombre).join(', ') || 'ninguna'}.`);
}
