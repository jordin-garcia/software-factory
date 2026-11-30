import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { GIT_SIN_CREDENCIALES, entornoGit, git } from '../scripts/cli/git-io.js';
import { abrirRepoTarea, buscarSecreto, copiarGitDir, generarParche } from '../scripts/cli/parche-io.js';

// Git de verdad sobre repositorios temporales: sin red. En Windows cada llamada a git es lenta.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });
const entorno = { ...GIT_SIN_CREDENCIALES(), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const RAMA = 'factory/tarea-7';
let raiz: string, remoto: string, producto: string, gitDir: string, parche: string, base: string;

const escribir = (ruta: string, texto: string) => {
  mkdirSync(join(producto, ruta, '..'), { recursive: true });
  writeFileSync(join(producto, ruta), texto);
};
const lineas = (n: number) => Array.from({ length: n }, (_, i) => `linea ${i}\n`).join('');

beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), 'parche-'));
  remoto = join(raiz, 'remoto.git');
  producto = join(raiz, 'producto');
  parche = join(raiz, 'cambios.patch');
  git(['init', '-q', '--bare', remoto], raiz, entorno);
  git(['init', '-q', '-b', 'main', producto], raiz, entorno);
  git(['config', 'core.autocrlf', 'false'], producto, entorno);
  escribir('src/a.ts', 'uno\ndos\n');
  escribir('.github/workflows/ci.yml', lineas(20));
  git(['add', '-A'], producto, entorno);
  git(['commit', '-q', '-m', 'inicial'], producto, entorno);
  git(['push', '-q', remoto, 'main'], producto, entorno);
  base = git(['rev-parse', 'HEAD'], producto, entorno);
  gitDir = copiarGitDir(producto, join(raiz, 'git-copia'));
});

afterEach(() => rmSync(raiz, { recursive: true, force: true }));

const abrir = (over: Partial<Parameters<typeof abrirRepoTarea>[0]> = {}) =>
  abrirRepoTarea({ dir: join(raiz, 'publicar'), url: remoto, rama: RAMA, base, parche, entorno, ...over });

/** Genera el parche con lo que haya en el producto y lo aplica en un clon nuevo. */
function aplicar() {
  generarParche(producto, gitDir, parche);
  const r = abrir().aplicar();
  if ('error' in r) throw new Error(r.error);
  return r;
}

describe('generarParche y aplicar', () => {
  test('llevan cambios, archivos nuevos y borrados', () => {
    escribir('src/a.ts', 'uno\ntres\n');
    escribir('src/nuevo.ts', 'x\n');
    unlinkSync(join(producto, '.github/workflows/ci.yml'));
    const { archivos } = aplicar();
    expect(archivos).toContainEqual({ ruta: 'src/a.ts', adiciones: 1, eliminaciones: 1 });
    expect(archivos).toContainEqual({ ruta: 'src/nuevo.ts', adiciones: 1, eliminaciones: 0 });
    expect(archivos).toContainEqual({ ruta: '.github/workflows/ci.yml', adiciones: 0, eliminaciones: 20 });
  });

  test('un archivo binario llega entero', () => {
    const bytes = Buffer.from([0, 1, 2, 255, 10, 0]);
    writeFileSync(join(producto, 'logo.png'), bytes);
    aplicar();
    expect(readFileSync(join(raiz, 'publicar/logo.png'))).toEqual(bytes);
  });

  test('mover un flujo de CI deja ver su ruta anterior', () => {
    escribir('src/ci.yml', lineas(20));
    unlinkSync(join(producto, '.github/workflows/ci.yml'));
    const rutas = aplicar().archivos.flatMap(a => [a.ruta, a.rutaAnterior]);
    expect(rutas).toContain('.github/workflows/ci.yml');
  });

  // Con `-diff` o `binary`, git no cuenta las líneas y el tamaño saldría 0.
  test.each(['-diff', 'binary', '-text'])('un .gitattributes con %s no esconde el tamaño', atributo => {
    escribir('.gitattributes', `* ${atributo}\n`);
    escribir('src/grande.ts', lineas(500));
    expect(aplicar().archivos.find(a => a.ruta === 'src/grande.ts')!.adiciones).toBe(500);
  });

  test('un byte nulo tampoco esconde el tamaño', () => {
    escribir('src/grande.ts', `\0${lineas(500)}`);
    expect(aplicar().archivos.find(a => a.ruta === 'src/grande.ts')!.adiciones).toBe(500);
  });

  test('un repositorio anidado se detecta como enlace', () => {
    const sub = join(producto, 'sub');
    git(['init', '-q', sub], raiz, entorno);
    writeFileSync(join(sub, 'x'), 'x');
    git(['add', '-A'], sub, entorno);
    git(['commit', '-q', '-m', 'x'], sub, entorno);
    expect(aplicar().total.enlaces).toEqual(['sub']);
  });

  // El agente puede escribir en el .git del proyecto: no se usa después de que termine.
  test('un filtro que deje el agente en .git/config no se ejecuta', () => {
    const marca = join(raiz, 'ejecutado').replaceAll('\\', '/');
    escribir('.gitattributes', '* filter=malo\n');
    writeFileSync(join(producto, '.git/config'),
      `[core]\n\trepositoryformatversion = 0\n[filter "malo"]\n\tclean = "touch '${marca}'; cat"\n\tsmudge = "touch '${marca}'; cat"\n`);
    escribir('src/a.ts', 'otro\n');
    aplicar();
    expect(existsSync(marca)).toBe(false);
  });

  // Los runners traen git-lfs en la configuración de sistema: un .gitattributes lo lanzaría contra el servidor que diga el agente.
  test('un filtro de la configuración del sistema o de la cuenta no se ejecuta', () => {
    const marca = join(raiz, 'ejecutado').replaceAll('\\', '/');
    const config = join(raiz, 'gitconfig');
    writeFileSync(config, `[filter "lfs"]\n\tclean = "touch '${marca}'; cat"\n\tsmudge = "touch '${marca}'; cat"\n\trequired = true\n`);
    vi.stubEnv('GIT_CONFIG_GLOBAL', config);
    vi.stubEnv('GIT_CONFIG_SYSTEM', config);
    try {
      escribir('.gitattributes', '* filter=lfs\n');
      escribir('src/grande.ts', lineas(50));
      generarParche(producto, gitDir, parche);
      const repo = abrir({ entorno: { ...entornoGit('t'), GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t' } });
      const r = repo.aplicar();
      expect('archivos' in r && r.archivos.find(a => a.ruta === 'src/grande.ts')!.adiciones).toBe(50);
      repo.subir('x');
    } finally {
      vi.unstubAllEnvs();
    }
    expect(existsSync(marca)).toBe(false);
  });

  test('los errores de git sobre contenido del agente no repiten sus nombres', () => {
    git(['init', '-q', join(producto, 'NOMBRE-DEL-AGENTE')], raiz, entorno);
    expect(() => generarParche(producto, gitDir, parche)).toThrow(/^(?!.*NOMBRE-DEL-AGENTE)/s);
  });

  test('un commit del agente no esconde sus cambios', () => {
    escribir('src/a.ts', 'otro\n');
    git(['commit', '-q', '-am', 'del agente'], producto, entorno);
    expect(aplicar().archivos).toHaveLength(1);
  });

  test('sin cambios el parche está vacío y no hay archivos', () => {
    expect(aplicar()).toEqual({ archivos: [], total: { archivos: [], enlaces: [] }, ramaPrevia: false });
    expect(readFileSync(parche, 'utf8')).toBe('');
  });

  test('un parche que no se puede aplicar da un error, no una excepción', () => {
    writeFileSync(parche, 'esto no es un parche\n');
    expect(abrir().aplicar()).toHaveProperty('error');
  });

  test('un parche que falta da un error', () => expect(abrir().aplicar()).toHaveProperty('error'));
});

describe('segunda ronda', () => {
  // El tamaño y las rutas se miden sobre el PR entero: si no, cada ronda podría añadir el máximo.
  test('el total se mide contra main y el parche contra la rama', () => {
    escribir('src/uno.ts', lineas(30));
    git(['add', '-A'], producto, entorno);
    git(['commit', '-q', '-m', 'ronda 1'], producto, entorno);
    git(['push', '-q', remoto, `HEAD:refs/heads/${RAMA}`], producto, entorno);
    const rama = git(['rev-parse', 'HEAD'], producto, entorno);
    // Otra persona avanza main entre tanto: no cuenta como cambio de la tarea.
    git(['checkout', '-q', '-b', 'otra', base], producto, entorno);
    escribir('src/ajeno.ts', lineas(9));
    git(['add', '-A'], producto, entorno);
    git(['commit', '-q', '-m', 'ajeno'], producto, entorno);
    git(['push', '-q', remoto, 'HEAD:main'], producto, entorno);
    git(['checkout', '-q', rama], producto, entorno);

    const copia = copiarGitDir(producto, join(raiz, 'git-copia-2'));
    escribir('src/dos.ts', lineas(20));
    generarParche(producto, copia, parche);
    const r = abrir({ base: rama }).aplicar();
    if ('error' in r) throw new Error(r.error);
    expect(r.ramaPrevia).toBe(true);
    expect(r.archivos).toEqual([{ ruta: 'src/dos.ts', adiciones: 20, eliminaciones: 0 }]);
    expect(r.total.archivos.map(a => [a.ruta, a.adiciones])).toEqual([['src/dos.ts', 20], ['src/uno.ts', 30]]);
  });

  test('sin cambios nuevos, el total sigue siendo lo que ya hay en la rama', () => {
    escribir('src/uno.ts', lineas(30));
    git(['add', '-A'], producto, entorno);
    git(['commit', '-q', '-m', 'ronda 1'], producto, entorno);
    git(['push', '-q', remoto, `HEAD:refs/heads/${RAMA}`], producto, entorno);
    writeFileSync(parche, '');
    const r = abrir({ base: git(['rev-parse', 'HEAD'], producto, entorno) }).aplicar();
    expect(r).toMatchObject({ archivos: [], ramaPrevia: true, total: { archivos: [{ ruta: 'src/uno.ts' }] } });
  });
});

describe('buscarSecreto', () => {
  const SECRETO = 'sk-ant-oat01-secreto-de-prueba';

  // Un archivo marcado como binario viaja comprimido en el parche: buscar en su texto no encontraría nada.
  test.each([['en un archivo de texto', ''], ['en un archivo marcado como binario', '* binary\n']])('lo encuentra %s', (_, atributos) => {
    escribir('.gitattributes', atributos);
    escribir('src/a.txt', `${lineas(40)}${SECRETO}\n`);
    generarParche(producto, gitDir, parche);
    expect(buscarSecreto(producto, gitDir, join(raiz, 'texto'), SECRETO)).toBe(true);
  });

  test('lo encuentra en el nombre de un archivo', () => {
    escribir(`src/${SECRETO}.txt`, 'x');
    generarParche(producto, gitDir, parche);
    expect(buscarSecreto(producto, gitDir, join(raiz, 'texto'), SECRETO)).toBe(true);
  });

  test('sin él no encuentra nada', () => {
    escribir('src/a.txt', 'x');
    generarParche(producto, gitDir, parche);
    expect(buscarSecreto(producto, gitDir, join(raiz, 'texto'), SECRETO)).toBe(false);
  });
});

describe('subir', () => {
  const remota = () => git(['ls-remote', '--heads', remoto, RAMA], raiz, entorno).split('\t')[0];

  test('crea la rama de la tarea sobre su base', () => {
    escribir('src/a.ts', 'otro\n');
    generarParche(producto, gitDir, parche);
    const repo = abrir();
    repo.aplicar();
    repo.subir('Tarea #7');
    expect(git(['rev-parse', `${remota()}^`], remoto, entorno)).toBe(base);
    expect(git(['log', '-1', '--format=%s', remota()], remoto, entorno)).toBe('Tarea #7');
  });

  test('si la rama avanzó mientras el agente trabajaba, no se aplica', () => {
    escribir('src/a.ts', 'otro\n');
    generarParche(producto, gitDir, parche);
    git(['commit', '-q', '--allow-empty', '-m', 'de una persona'], producto, entorno);
    git(['push', '-q', remoto, `HEAD:refs/heads/${RAMA}`], producto, entorno);
    const r = abrir().aplicar();
    expect('error' in r && r.error).toMatch(/cambió/);
  });

  test.each(['', 'main', 'abc'])('una base que no es un commit (%j) lanza', b => expect(() => abrir({ base: b })).toThrow());
});
