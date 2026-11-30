import { Octokit } from '@octokit/rest';
import type { ArchivoCambiado } from './clasificador.js';
import type { Comentario, Permiso } from './tipos.js';

export interface Issue { numero: number; nodoId: string; titulo: string; cuerpo: string; autor: string; etiquetas: string[]; abierto: boolean; esPr: boolean }
export interface Revision { autor: string; estado: string; sha: string; fecha: string }

/** Lo que los envoltorios necesitan de GitHub. Se sustituye por un objeto falso en los tests. */
export interface ClienteGitHub {
  leerIssue(numero: number): Promise<Issue>;
  /** Todos los issues del repositorio, abiertos y cerrados, sin los PR. */
  listarIssues(): Promise<Issue[]>;
  leerComentarios(numero: number): Promise<Comentario[]>;
  leerArchivosPr(numero: number): Promise<ArchivoCambiado[]>;
  leerRevisiones(numero: number): Promise<Revision[]>;
  leerPermiso(usuario: string): Promise<Permiso>;
  leerArchivo(ruta: string, ref: string): Promise<string | null>;
  /** Número del PR abierto de una rama de este repositorio, o null. */
  buscarPr(rama: string): Promise<number | null>;
  leerPr(numero: number): Promise<{ abierto: boolean; sha: string; base: string }>;
  /** Cuándo se puso una etiqueta en un issue, y quién, cada vez que se puso. */
  vecesPuesta(numero: number, etiqueta: string): Promise<{ fecha: string; actor: string }[]>;
  /** Todo lo que se ha escrito en un PR: conversación, revisiones y comentarios en el código. */
  leerTextosPr(numero: number): Promise<Comentario[]>;
  /** Abre un PR hacia main y devuelve su número. */
  crearPr(p: { titulo: string; cuerpo: string; rama: string }): Promise<number>;
  activarFusionAutomatica(pr: number): Promise<void>;
  cambiarEtiquetas(numero: number, p: { quitar: string[]; poner: string[] }): Promise<void>;
  comentar(numero: number, cuerpo: string): Promise<void>;
  crearIssue(p: { titulo: string; cuerpo: string; etiquetas: string[] }): Promise<number>;
  publicarCheck(p: { sha: string; nombre: string; conclusion: 'success' | 'failure' | 'neutral'; titulo: string; resumen: string }): Promise<void>;
  publicarEstado(p: { sha: string; contexto: string; estado: 'success' | 'failure' | 'pending' | 'error'; descripcion: string }): Promise<void>;
}

export function aArchivoCambiado(f: { filename: string; previous_filename?: string; additions: number; deletions: number; status?: string }): ArchivoCambiado {
  const archivo: ArchivoCambiado = { ruta: f.filename, adiciones: f.additions, eliminaciones: f.deletions };
  if (f.previous_filename) archivo.rutaAnterior = f.previous_filename;
  return archivo;
}

type EtiquetaApi = string | { name?: string | null };

export function aIssue(d: {
  number: number; node_id: string; title: string; body?: string | null; user?: { login: string } | null;
  state: string; labels: EtiquetaApi[]; pull_request?: unknown;
}): Issue {
  return {
    numero: d.number,
    nodoId: d.node_id,
    titulo: d.title,
    cuerpo: d.body ?? '',
    autor: d.user?.login ?? '',
    etiquetas: d.labels.map(l => (typeof l === 'string' ? l : l.name ?? '')).filter(Boolean),
    abierto: d.state === 'open',
    esPr: d.pull_request !== undefined,
  };
}

export function aComentario(c: { user?: { login: string } | null; body?: string | null; created_at: string }): Comentario {
  return { autor: c.user?.login ?? '', cuerpo: c.body ?? '', fecha: c.created_at };
}

/** Comentario en el código de un PR, con el archivo y la línea delante. */
export function aComentarioEnCodigo(c: {
  user?: { login: string } | null; body?: string | null; created_at: string; path: string; line?: number | null;
}): Comentario {
  const lugar = c.line ? `${c.path}:${c.line}` : c.path;
  return { ...aComentario(c), cuerpo: c.body ? `${lugar}\n${c.body}` : '' };
}

/** Las veces que se puso una etiqueta, según los eventos de un issue. */
export function vecesPuesta(
  eventos: { event: string; created_at: string; label?: { name?: string | null }; actor?: { login: string } | null }[], etiqueta: string,
): { fecha: string; actor: string }[] {
  return eventos.filter(e => e.event === 'labeled' && e.label?.name === etiqueta).map(e => ({ fecha: e.created_at, actor: e.actor?.login ?? '' }));
}

/** Las etiquetas de un issue después de un cambio. */
export function etiquetasTras(actuales: string[], { quitar, poner }: { quitar: string[]; poner: string[] }): string[] {
  return [...new Set([...actuales.filter(e => !quitar.includes(e)), ...poner])];
}

/** La API devuelve seis niveles; la factory solo distingue cuatro. `maintain` escribe y `triage` solo lee. */
export function aPermiso(nivel: string): Permiso {
  switch (nivel) {
    case 'admin': return 'admin';
    case 'maintain':
    case 'write': return 'write';
    case 'triage':
    case 'read': return 'read';
    default: return 'none';
  }
}

const esNoEncontrado = (e: unknown) => typeof e === 'object' && e !== null && (e as { status?: number }).status === 404;

export function crearCliente(token: string, repositorio: string): ClienteGitHub {
  const [owner, repo] = repositorio.split('/');
  if (!owner || !repo) throw new Error(`Repositorio con formato inválido: ${repositorio}`);
  const gh = new Octokit({ auth: token });
  const base = { owner, repo };

  return {
    async leerIssue(numero) {
      const { data } = await gh.rest.issues.get({ ...base, issue_number: numero });
      return aIssue(data);
    },
    async listarIssues() {
      const datos = await gh.paginate(gh.rest.issues.listForRepo, { ...base, state: 'all', per_page: 100 });
      return datos.map(aIssue).filter(i => !i.esPr);
    },
    async leerComentarios(numero) {
      const datos = await gh.paginate(gh.rest.issues.listComments, { ...base, issue_number: numero, per_page: 100 });
      return datos.map(aComentario);
    },
    async leerArchivosPr(numero) {
      const datos = await gh.paginate(gh.rest.pulls.listFiles, { ...base, pull_number: numero, per_page: 100 });
      return datos.map(aArchivoCambiado);
    },
    async leerRevisiones(numero) {
      const datos = await gh.paginate(gh.rest.pulls.listReviews, { ...base, pull_number: numero, per_page: 100 });
      return datos.map(r => ({ autor: r.user?.login ?? '', estado: r.state, sha: r.commit_id ?? '', fecha: r.submitted_at ?? '' }));
    },
    async leerPermiso(usuario) {
      try {
        const { data } = await gh.rest.repos.getCollaboratorPermissionLevel({ ...base, username: usuario });
        return aPermiso(data.permission);
      } catch (e) {
        if (esNoEncontrado(e)) return 'none';
        throw e;
      }
    },
    async leerArchivo(ruta, ref) {
      try {
        const { data } = await gh.rest.repos.getContent({ ...base, path: ruta, ref });
        if (Array.isArray(data) || data.type !== 'file') return null;
        return Buffer.from(data.content, 'base64').toString('utf8');
      } catch (e) {
        if (esNoEncontrado(e)) return null;
        throw e;
      }
    },
    async buscarPr(rama) {
      const { data } = await gh.rest.pulls.list({ ...base, head: `${owner}:${rama}`, state: 'open' });
      return data[0]?.number ?? null;
    },
    async leerPr(numero) {
      const { data } = await gh.rest.pulls.get({ ...base, pull_number: numero });
      return { abierto: data.state === 'open', sha: data.head.sha, base: data.base.ref };
    },
    async vecesPuesta(numero, etiqueta) {
      const eventos = await gh.paginate(gh.rest.issues.listEvents, { ...base, issue_number: numero, per_page: 100 });
      return vecesPuesta(eventos, etiqueta);
    },
    async leerTextosPr(numero) {
      const conversacion = await gh.paginate(gh.rest.issues.listComments, { ...base, issue_number: numero, per_page: 100 });
      const revisiones = await gh.paginate(gh.rest.pulls.listReviews, { ...base, pull_number: numero, per_page: 100 });
      const enCodigo = await gh.paginate(gh.rest.pulls.listReviewComments, { ...base, pull_number: numero, per_page: 100 });
      return [
        ...conversacion.map(aComentario),
        ...revisiones.map(r => ({ autor: r.user?.login ?? '', cuerpo: r.body, fecha: r.submitted_at ?? '' })),
        ...enCodigo.map(aComentarioEnCodigo),
      ];
    },
    async crearPr({ titulo, cuerpo, rama }) {
      const { data } = await gh.rest.pulls.create({ ...base, title: titulo, body: cuerpo, head: rama, base: 'main' });
      return data.number;
    },
    async activarFusionAutomatica(pr) {
      const { data } = await gh.rest.pulls.get({ ...base, pull_number: pr });
      if (data.auto_merge) return;
      await gh.graphql(
        `mutation($pr: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $pr, mergeMethod: SQUASH }) { clientMutationId } }`,
        { pr: data.node_id },
      );
    },
    async cambiarEtiquetas(numero, { quitar, poner }) {
      // En una sola llamada: con dos, un fallo entre ellas dejaría el issue sin estado.
      const { data } = await gh.rest.issues.get({ ...base, issue_number: numero });
      await gh.rest.issues.setLabels({ ...base, issue_number: numero, labels: etiquetasTras(aIssue(data).etiquetas, { quitar, poner }) });
    },
    async comentar(numero, cuerpo) {
      await gh.rest.issues.createComment({ ...base, issue_number: numero, body: cuerpo });
    },
    async crearIssue({ titulo, cuerpo, etiquetas }) {
      const { data } = await gh.rest.issues.create({ ...base, title: titulo, body: cuerpo, labels: etiquetas });
      return data.number;
    },
    async publicarCheck({ sha, nombre, conclusion, titulo, resumen }) {
      await gh.rest.checks.create({ ...base, head_sha: sha, name: nombre, status: 'completed', conclusion, output: { title: titulo, summary: resumen } });
    },
    async publicarEstado({ sha, contexto, estado, descripcion }) {
      await gh.rest.repos.createCommitStatus({ ...base, sha, state: estado, context: contexto, description: descripcion.slice(0, 140) });
    },
  };
}
