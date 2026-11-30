// Prepara con git lo que lee el revisor, que no puede ejecutar ningún comando.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { git } from './git-io.js';

/** Los archivos que una herramienta podría tomar por instrucciones. Se comparan sin distinguir mayúsculas. */
const INSTRUCCIONES = /(^|\/)(\.claude(\/|$)|\.mcp\.json$|(claude|agents)(\.[^/]*)?\.md$)/i;

/** Lo que esconde archivos a las búsquedas del agente: las reglas para ignorar y las carpetas de control de versiones. */
const ESCONDEN = /(^|\/)(\.(git|rg)?ignore$|(\.(svn|hg|bzr|jj|sl|pijul)|_darcs|cvs)(\/|$))/i;

const NULO = String.fromCharCode(0);

/**
 * Deja en `producto`, que no puede existir, y devuelve el commit que se revisa:
 * - cambios.diff e historial.txt: lo que el PR cambia desde la base común con main, aunque main haya avanzado.
 * - rama/: los archivos del commit, sin los que podrían pasar por instrucciones o esconder otros. Si el PR los cambia, se ve en el diff.
 * - omitidos.txt: los que no están en rama/, y los que tienen bytes nulos, en los que las búsquedas no encuentran nada.
 * - main/: los archivos de main, de donde salen las reglas del proyecto.
 * La rama la escribió un agente: ni sus atributos, ni filtros, hooks, enlaces o submódulos pueden decidir nada.
 */
export function prepararRevision(p: { url: string; rama: string; producto: string; entorno: NodeJS.ProcessEnv }): string {
  if (existsSync(p.producto)) throw new Error('La carpeta de la revisión ya existe');
  mkdirSync(p.producto, { recursive: true });
  const g = (args: string[], o: { indice?: string; entrada?: string; crudo?: boolean } = {}) =>
    git(args, p.producto, o.indice ? { ...p.entorno, GIT_INDEX_FILE: join(p.producto, '.git', o.indice) } : p.entorno, { entrada: o.entrada, reservado: true, crudo: o.crudo });

  g(['init', '-q', '--template=', '-b', 'revision']);
  const ajustes: [string, string][] = [['core.autocrlf', 'false'], ['core.symlinks', 'false'], ['core.quotePath', 'false']];
  for (const [clave, valor] of ajustes) g(['config', clave, valor]);
  g(['remote', 'add', 'origin', p.url]);
  const refs = { main: 'refs/remotes/origin/main', rama: 'refs/remotes/origin/rama' };
  try {
    // Con toda la historia: sin ella no se encuentra la base común.
    g(['fetch', '-q', '--no-tags', '--no-recurse-submodules', 'origin', `+refs/heads/main:${refs.main}`, `+refs/heads/${p.rama}:${refs.rama}`]);
  } catch {
    throw new Error('No se pudo traer main y la rama de la tarea');
  }
  const sha = g(['rev-parse', `${refs.rama}^{commit}`]);
  const base = g(['merge-base', refs.main, sha]);

  // Un árbol vacío como fuente de atributos: ningún .gitattributes esconde, filtra ni transforma nada.
  const sinAtributos = `--attr-source=${g(['mktree'], { entrada: '' })}`;
  g([sinAtributos, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--find-renames', '--output=cambios.diff', base, sha]);
  // Git solo mira el principio para saber si un archivo es binario. Un byte nulo más adelante dejaría el diff sin búsquedas.
  const diff = join(p.producto, 'cambios.diff');
  const bytes = readFileSync(diff);
  if (bytes.includes(0)) writeFileSync(diff, bytes.toString('latin1').replaceAll(NULO, '[U+0000]'), 'latin1');
  g(['log', '--no-color', '--no-show-signature', '--no-notes', '--format=%h %an: %s', '--output=historial.txt', `${base}..${sha}`]);

  const extraer = (commit: string, carpeta: string, omitir: ((ruta: string) => boolean) | null): string[] => {
    const indice = `indice-${carpeta}`;
    g(['read-tree', commit], { indice });
    let fuera: string[] = [];
    if (omitir) {
      const rutas = g(['ls-files', '-z'], { indice, crudo: true }).split(NULO);
      // Un nombre que no es UTF-8 no se puede pasar a git tal como es, así que no se podría quitar.
      if (rutas.some(r => r.includes('\uFFFD'))) throw new Error('La rama tiene nombres de archivo que no se pueden leer');
      fuera = rutas.filter(omitir);
      if (fuera.length > 0) g(['update-index', '-z', '--force-remove', '--stdin'], { indice, entrada: fuera.map(r => r + NULO).join('') });
    }
    g([sinAtributos, 'checkout-index', '-q', '-a', `--prefix=${carpeta}/`], { indice });
    return fuera;
  };
  const omitidos = extraer(sha, 'rama', ruta => INSTRUCCIONES.test(ruta) || ESCONDEN.test(ruta));
  extraer(refs.main, 'main', null);

  const rama = join(p.producto, 'rama');
  const conNulos = existsSync(rama)
    ? readdirSync(rama, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => join(f.parentPath, f.name))
      .filter(ruta => readFileSync(ruta).includes(0)).map(ruta => relative(rama, ruta).replaceAll('\\', '/'))
    : [];
  const lista = (rutas: string[]) => (rutas.length > 0 ? rutas.map(r => `- ${JSON.stringify(r)}`) : ['- Ninguno.']);
  writeFileSync(join(p.producto, 'omitidos.txt'), [
    'Archivos del PR que no están en rama/. Si cambian, se ve en cambios.diff:', ...lista(omitidos), '',
    'Archivos de rama/ con bytes nulos, en los que las búsquedas no encuentran nada:', ...lista(conNulos), '',
  ].join('\n'));
  return sha;
}
