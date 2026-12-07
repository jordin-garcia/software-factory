import { Octokit } from '@octokit/rest';
import type { ArchivoCambiado } from './clasificador.js';
import type { Comentario, Permiso } from './tipos.js';

export interface Issue {
  numero: number; nodoId: string; titulo: string; cuerpo: string; autor: string; etiquetas: string[]; abierto: boolean; esPr: boolean;
  /** Cuándo cambió por última vez, según GitHub: comentarios, etiquetas, cierre. */
  actualizado?: string;
}
export interface Revision { id: number; autor: string; estado: string; sha: string; fecha: string }
/** Un PR abierto. `repo` es el de su rama, como `dueño/nombre`: vacío si era de un fork que ya no existe. */
export interface PrAbierto { numero: number; rama: string; repo: string; sha: string; base: string; autor: string }
/** Un check run. `app` es el id de la aplicación que lo publicó, y `suite`, el grupo al que pertenece. */
export interface CheckRun { id: number; nombre: string; app: number; suite: number; estado: string; conclusion: string | null; titulo: string }
/** Un estado de commit. `autor` es la cuenta que lo publicó. */
export interface EstadoCommit { id: number; contexto: string; estado: string; autor: string }
/** Una ejecución de un flujo de Actions. `ruta` es su archivo, y `repo`, el de su rama: vacío si era de un fork que ya no existe. */
export interface EjecucionFlujo { id: number; ruta: string; evento: string; rama: string; repo: string; estado: string; conclusion: string | null }
/** Un PR ya cerrado. `commit` es el que dejó en la base al fusionarse. */
export interface Fusion { fusionado: boolean; commit: string | null; base: string; rama: string; repo: string; autor: string }

/** Los estados de una ejecución que aún no ha terminado. */
export const ESTADOS_ACTIVOS = ['requested', 'queued', 'pending', 'waiting', 'in_progress'] as const;

/** Lo que los envoltorios necesitan de GitHub. Se sustituye por un objeto falso en los tests. */
export interface ClienteGitHub {
  leerIssue(numero: number): Promise<Issue>;
  /** Todos los issues del repositorio, abiertos y cerrados, sin los PR. */
  listarIssues(): Promise<Issue[]>;
  leerComentarios(numero: number): Promise<Comentario[]>;
  leerArchivosPr(numero: number): Promise<ArchivoCambiado[]>;
  leerRevisiones(numero: number): Promise<Revision[]>;
  /** Cuándo se empezó cada revisión de un PR y cuándo cambió por última vez, por su id. */
  leerFechasRevisiones(numero: number): Promise<Record<number, { creada: string; cambiada: string }>>;
  /** Lo último que se subió a una rama de este repositorio, y cuándo, o null si no consta. Lo anota GitHub: no son las fechas del commit. */
  leerUltimaSubida(rama: string): Promise<{ sha: string; fecha: string } | null>;
  /** Cuándo cambió la base de un PR, cada vez. */
  leerCambiosBase(numero: number): Promise<string[]>;
  leerPermiso(usuario: string): Promise<Permiso>;
  leerArchivo(ruta: string, ref: string): Promise<string | null>;
  /** Número del PR abierto de una rama de este repositorio, o null. */
  buscarPr(rama: string): Promise<number | null>;
  /** Los PR abiertos del repositorio, también los de forks. */
  listarPrAbiertos(): Promise<PrAbierto[]>;
  /** `archivos` es cuántos archivos cambia el PR. */
  leerPr(numero: number): Promise<{ abierto: boolean; sha: string; base: string; archivos: number }>;
  /** El último PR fusionado desde una rama de este repositorio, y cuándo se fusionó, o null. */
  leerPrFusionado(rama: string): Promise<{ numero: number; fecha: string } | null>;
  /** Si un PR se fusionó, con qué commit y desde dónde. No dice quién lo fusionó: con la fusión automática, GitHub lo hace en nombre de otro. */
  leerFusion(numero: number): Promise<Fusion>;
  /** Las ejecuciones de un flujo del repositorio que aún no terminaron: en cola, esperando o en curso. */
  listarEjecucionesActivas(flujo: string): Promise<number[]>;
  /** Todas las ejecuciones de flujos de un commit. */
  leerEjecuciones(sha: string): Promise<EjecucionFlujo[]>;
  /** Todos los checks de un commit, también los que otros sustituyeron. */
  leerChecks(sha: string): Promise<CheckRun[]>;
  /** Si el commit es la cabeza de un PR que ya se fusionó en main. */
  estaFusionado(sha: string): Promise<boolean>;
  /** Todos los estados de un commit, también los que otros sustituyeron. */
  leerEstados(sha: string): Promise<EstadoCommit[]>;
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
  /** Lo cierra como completado. */
  cerrarIssue(numero: number): Promise<void>;
  /** Publica siempre un check nuevo, que tapa a los anteriores con su nombre. Con `pending` queda sin terminar. */
  publicarCheck(p: { sha: string; nombre: string; conclusion: 'success' | 'failure' | 'neutral' | 'pending'; titulo: string; resumen: string }): Promise<void>;
  publicarEstado(p: { sha: string; contexto: string; estado: 'success' | 'failure' | 'pending' | 'error'; descripcion: string }): Promise<void>;
}

export function aArchivoCambiado(f: { filename: string; previous_filename?: string; additions: number; deletions: number; status?: string }): ArchivoCambiado {
  const archivo: ArchivoCambiado = { ruta: f.filename, adiciones: f.additions, eliminaciones: f.deletions };
  if (f.previous_filename) archivo.rutaAnterior = f.previous_filename;
  return archivo;
}

export function aPrAbierto(d: {
  number: number; user?: { login: string } | null; base: { ref: string };
  head: { ref: string; sha: string; repo?: { full_name: string } | null };
}): PrAbierto {
  return { numero: d.number, rama: d.head.ref, repo: d.head.repo?.full_name ?? '', sha: d.head.sha, base: d.base.ref, autor: d.user?.login ?? '' };
}

export function aCheckRun(c: {
  id: number; name: string; status: string; conclusion: string | null; app?: { id: number } | null; check_suite?: { id: number } | null;
  output?: { title?: string | null } | null;
}): CheckRun {
  return {
    id: c.id, nombre: c.name, app: c.app?.id ?? 0, suite: c.check_suite?.id ?? 0, estado: c.status, conclusion: c.conclusion, titulo: c.output?.title ?? '',
  };
}

export function aEstadoCommit(e: { id: number; context: string; state: string; creator?: { login: string } | null }): EstadoCommit {
  return { id: e.id, contexto: e.context, estado: e.state, autor: e.creator?.login ?? '' };
}

export function aEjecucionFlujo(r: {
  id: number; path: string; event: string; head_branch: string | null; head_repository?: { full_name: string } | null; status: string | null;
  conclusion: string | null;
}): EjecucionFlujo {
  return {
    id: r.id, ruta: r.path, evento: r.event, rama: r.head_branch ?? '', repo: r.head_repository?.full_name ?? '', estado: r.status ?? '',
    conclusion: r.conclusion,
  };
}

type EtiquetaApi = string | { name?: string | null };

export function aIssue(d: {
  number: number; node_id: string; title: string; body?: string | null; user?: { login: string } | null;
  state: string; labels: EtiquetaApi[]; pull_request?: unknown; updated_at?: string;
}): Issue {
  const issue: Issue = {
    numero: d.number,
    nodoId: d.node_id,
    titulo: d.title,
    cuerpo: d.body ?? '',
    autor: d.user?.login ?? '',
    etiquetas: d.labels.map(l => (typeof l === 'string' ? l : l.name ?? '')).filter(Boolean),
    abierto: d.state === 'open',
    esPr: d.pull_request !== undefined,
  };
  if (d.updated_at) issue.actualizado = d.updated_at;
  return issue;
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

/** Cuándo cambió la base de un PR, según sus eventos: a mano, o sola al borrarse la que tenía. */
export function cambiosDeBase(eventos: { event: string; created_at: string }[]): string[] {
  return eventos.filter(e => ['base_ref_changed', 'automatic_base_change_succeeded'].includes(e.event)).map(e => e.created_at);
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
      return datos.map(r => ({ id: r.id, autor: r.user?.login ?? '', estado: r.state, sha: r.commit_id ?? '', fecha: r.submitted_at ?? '' }));
    },
    async leerFechasRevisiones(numero) {
      // REST no da estas fechas.
      const consulta = `query($owner: String!, $repo: String!, $pr: Int!, $desde: String) { repository(owner: $owner, name: $repo) {
        pullRequest(number: $pr) { reviews(first: 100, after: $desde) {
          nodes { fullDatabaseId createdAt updatedAt } pageInfo { hasNextPage endCursor } } } } }`;
      type Pagina = { repository: { pullRequest: { reviews: {
        nodes: { fullDatabaseId: string; createdAt: string; updatedAt: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null };
      } } } };
      const fechas: Record<number, { creada: string; cambiada: string }> = {};
      for (let desde: string | null = null; ;) {
        const r: Pagina = await gh.graphql<Pagina>(consulta, { owner, repo, pr: numero, desde });
        const { nodes, pageInfo } = r.repository.pullRequest.reviews;
        for (const n of nodes) fechas[Number(n.fullDatabaseId)] = { creada: n.createdAt, cambiada: n.updatedAt };
        if (!pageInfo.hasNextPage) return fechas;
        desde = pageInfo.endCursor;
      }
    },
    async leerUltimaSubida(rama) {
      const { data } = await gh.rest.repos.listActivities({ ...base, ref: `refs/heads/${rama}`, direction: 'desc', per_page: 1 });
      return data[0] ? { sha: data[0].after, fecha: data[0].timestamp } : null;
    },
    async leerCambiosBase(numero) {
      return cambiosDeBase(await gh.paginate(gh.rest.issues.listEvents, { ...base, issue_number: numero, per_page: 100 }));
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
      return { abierto: data.state === 'open', sha: data.head.sha, base: data.base.ref, archivos: data.changed_files };
    },
    async leerPrFusionado(rama) {
      const datos = await gh.paginate(gh.rest.pulls.list, { ...base, state: 'closed', head: `${owner}:${rama}`, per_page: 100 });
      const fusionados = datos.filter(p => p.merged_at).map(p => ({ numero: p.number, fecha: p.merged_at as string }));
      return fusionados.reduce<{ numero: number; fecha: string } | null>((ultimo, p) => (!ultimo || p.fecha > ultimo.fecha ? p : ultimo), null);
    },
    async leerFusion(numero) {
      const { data } = await gh.rest.pulls.get({ ...base, pull_number: numero });
      return {
        fusionado: data.merged, commit: data.merge_commit_sha, base: data.base.ref, rama: data.head.ref, repo: data.head.repo?.full_name ?? '',
        autor: data.user?.login ?? '',
      };
    },
    async leerEjecuciones(sha) {
      const datos = await gh.paginate(gh.rest.actions.listWorkflowRunsForRepo, { ...base, head_sha: sha, per_page: 100 });
      return datos.map(aEjecucionFlujo);
    },
    async listarEjecucionesActivas(flujo) {
      // El filtro admite un solo estado: se pide cada uno de los que no han terminado. Sin filtro habría que leer todo el historial.
      const ids = new Set<number>();
      for (const status of ESTADOS_ACTIVOS) {
        const datos = await gh.paginate(gh.rest.actions.listWorkflowRuns, { ...base, workflow_id: flujo, status, per_page: 100 });
        for (const e of datos) ids.add(e.id);
      }
      return [...ids];
    },
    async listarPrAbiertos() {
      const datos = await gh.paginate(gh.rest.pulls.list, { ...base, state: 'open', per_page: 100 });
      return datos.map(aPrAbierto);
    },
    async leerChecks(sha) {
      const datos = await gh.paginate(gh.rest.checks.listForRef, { ...base, ref: sha, filter: 'all', per_page: 100 });
      return datos.map(aCheckRun);
    },
    async estaFusionado(sha) {
      const { data } = await gh.rest.repos.listPullRequestsAssociatedWithCommit({ ...base, commit_sha: sha, per_page: 100 });
      return data.some(p => p.merged_at && p.head.sha === sha && p.base.ref === 'main');
    },
    async leerEstados(sha) {
      const datos = await gh.paginate(gh.rest.repos.listCommitStatusesForRef, { ...base, ref: sha, per_page: 100 });
      return datos.map(aEstadoCommit);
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
    async cerrarIssue(numero) {
      await gh.rest.issues.update({ ...base, issue_number: numero, state: 'closed', state_reason: 'completed' });
    },
    async publicarCheck({ sha, nombre, conclusion, titulo, resumen }) {
      // Nunca se actualiza uno que ya está: GitHub responde que sí al devolver un success a in_progress, pero lo deja como estaba.
      const salida = { ...base, head_sha: sha, name: nombre, output: { title: titulo, summary: resumen } };
      if (conclusion === 'pending') await gh.rest.checks.create({ ...salida, status: 'in_progress' });
      else await gh.rest.checks.create({ ...salida, status: 'completed', conclusion });
    },
    async publicarEstado({ sha, contexto, estado, descripcion }) {
      await gh.rest.repos.createCommitStatus({ ...base, sha, state: estado, context: contexto, description: descripcion.slice(0, 140) });
    },
  };
}
