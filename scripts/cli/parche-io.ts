// El camino del parche entre el trabajo de agente y el de publicación, con git.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ArchivoCambiado } from '../lib/clasificador.js';
import { contieneSecreto, leerEnlaces, leerNumstat } from '../lib/publicacion.js';
import { GIT_SIN_CREDENCIALES, git } from './git-io.js';

/** Guarda fuera del proyecto el .git de antes del agente. Debe hacerse antes de lanzarlo. */
export function copiarGitDir(producto: string, destino: string): string {
  cpSync(join(producto, '.git'), destino, { recursive: true });
  return destino;
}

/**
 * Escribe en `destino` lo que el agente cambió. Usa la copia del .git: el agente puede escribir en el del proyecto, y una
 * configuración suya (core.fsmonitor, filtros) se ejecutaría aquí, fuera del sandbox.
 */
export function generarParche(producto: string, gitDir: string, destino: string): void {
  const g = gitDelProducto(producto, gitDir);
  g(['add', '-A']);
  g(['diff', '--cached', '--binary', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', `--output=${destino}`]);
}

function gitDelProducto(producto: string, gitDir: string) {
  const comun = [
    `--git-dir=${gitDir}`, `--work-tree=${producto}`,
    '-c', 'core.autocrlf=false', '-c', 'core.fsmonitor=false', '-c', 'advice.addEmbeddedRepo=false',
  ];
  return (args: string[], entrada?: string) =>
    git([...comun, ...args], producto, GIT_SIN_CREDENCIALES(), { entrada, reservado: true });
}

/** Un árbol cuyo único atributo dice que todo es texto: con él, ni un .gitattributes ni un byte nulo esconden contenido. */
function arbolTodoTexto(g: (args: string[], entrada?: string) => string): string {
  const blob = g(['hash-object', '-w', '--stdin'], '* diff\n');
  return g(['mktree'], `100644 blob ${blob}\t.gitattributes\n`);
}

/** Busca un secreto en el contenido y los nombres de lo que se va a publicar. Se llama después de generarParche. */
export function buscarSecreto(producto: string, gitDir: string, temporal: string, secreto: string): boolean {
  const g = gitDelProducto(producto, gitDir);
  g([`--attr-source=${arbolTodoTexto(g)}`, 'diff', '--cached', '--text', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames',
    `--output=${temporal}`]);
  try {
    return contieneSecreto(readFileSync(temporal, 'latin1'), [secreto]);
  } finally {
    rmSync(temporal, { force: true });
  }
}

export interface RepoTarea {
  /**
   * Aplica el parche sobre la base y dice qué toca, o por qué no se puede aplicar. `archivos` es lo que cambió en esta
   * ronda; `total`, lo que cambia el PR entero respecto a main; `ramaPrevia`, si la rama de la tarea ya existía.
   */
  aplicar(): { archivos: ArchivoCambiado[]; total: { archivos: ArchivoCambiado[]; enlaces: string[] }; ramaPrevia: boolean }
    | { error: string };
  subir(mensaje: string): void;
}

/** Un clon nuevo en el que se aplica el parche. Los archivos que toca los calcula aquí: no se cree lo que diga el agente. */
export function abrirRepoTarea(p: {
  dir: string; url: string; rama: string; base: string; parche: string; entorno: NodeJS.ProcessEnv;
}): RepoTarea {
  if (!/^[0-9a-f]{40}$/.test(p.base)) throw new Error('La base del parche no es un commit');
  const g = (args: string[], entrada?: string) => git(args, p.dir, p.entorno, { entrada, reservado: true });

  return {
    aplicar() {
      if (!existsSync(p.parche)) return { error: 'el trabajo de agente no dejó ningún parche' };
      mkdirSync(p.dir, { recursive: true });
      g(['init', '-q', '-b', p.rama]);
      g(['config', 'core.autocrlf', 'false']);
      const remota = g(['ls-remote', '--heads', p.url, `refs/heads/${p.rama}`]).split(/\s/)[0];
      if (remota && remota !== p.base) return { error: 'la rama de la tarea cambió mientras el agente trabajaba' };
      g(['fetch', '-q', p.url, p.base, '+refs/heads/main:refs/remotes/origin/main']);
      g(['reset', '-q', '--hard', p.base]);
      if (readFileSync(p.parche).length > 0) {
        try {
          g(['apply', '--index', '--binary', '--whitespace=nowarn', p.parche]);
        } catch {
          return { error: 'el parche del agente no se puede aplicar' };
        }
      }
      // Todo cuenta como texto: si no, un .gitattributes del parche escondería líneas del tamaño.
      const atributos = arbolTodoTexto(g);
      const diff = (desde: string, ...opciones: string[]) =>
        g([`--attr-source=${atributos}`, 'diff', '--cached', '-z', '--no-ext-diff', ...opciones, desde]);
      const origen = g(['merge-base', p.base, 'refs/remotes/origin/main']);
      return {
        archivos: leerNumstat(diff(p.base, '--numstat', '-M')),
        total: { archivos: leerNumstat(diff(origen, '--numstat', '-M')), enlaces: leerEnlaces(diff(origen, '--raw', '--no-renames')) },
        ramaPrevia: Boolean(remota),
      };
    },
    subir(mensaje) {
      g(['commit', '-q', '-m', mensaje]);
      // Sin forzar: si la rama avanzó entre tanto, el push falla.
      g(['push', '-q', p.url, `HEAD:refs/heads/${p.rama}`]);
    },
  };
}
