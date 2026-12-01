// Se carga con `node --import` antes de un envoltorio: sustituye la API de GitHub por un repositorio en memoria.
// FALSO_ESTADO es el archivo con { etiquetas, abierto, comentarios, fallarEtiquetas, issues, fallar }: se lee al empezar y se guarda
// en cada cambio. Los cuatro primeros son del issue 7. `issues` son los demás, por número, y `fallar`, cuántas veces falla cada petición.
// Para el revisor: `pr` es el PR abierto { numero, sha }, `archivos` son los de main, `puesta` es cuándo se puso la etiqueta del 7,
// y en `estados` se guardan los estados de commit que se publican. Los comentarios del PR van en el issue con su número.
// Para la puerta: `pr` lleva además { rama, repo, autor, archivos, total }, `revisiones` son las suyas y `checks`, los de su commit:
// ahí se guardan los que se publican. `archivosRama` son los de su commit, y `cambiosBase`, cuándo cambió de base; `fusionado`, si su PR se fusionó; `subida`, cuándo llegó la cabeza a la rama. `peticiones` son todas las que se hicieron, en orden.
import { readFileSync, writeFileSync } from 'node:fs';

const ruta = process.env.FALSO_ESTADO;
const estado = JSON.parse(readFileSync(ruta, 'utf8'));
estado.issues ??= {};
estado.fallar ??= {};
estado.estados ??= [];
estado.archivos ??= {};
estado.puesta ??= '2026-01-01T00:00:00Z';
estado.revisiones ??= [];
estado.checks ??= [];
estado.peticiones ??= [];
const guardar = () => writeFileSync(ruta, JSON.stringify(estado));
const json = (status, datos) => new Response(JSON.stringify(datos), { status, headers: { 'content-type': 'application/json' } });

const APP = 'factory-app[bot]';
const guardado = n => (n === '7' ? { titulo: 'T', cuerpo: 'C', autor: 'ana', ...estado } : estado.issues[n]);
const issue = n => {
  const { titulo, cuerpo, autor, etiquetas, abierto } = guardado(n);
  return { number: Number(n), node_id: `I${n}`, title: titulo, body: cuerpo, user: { login: autor }, state: abierto ? 'open' : 'closed', labels: etiquetas.map(name => ({ name })) };
};
/** El objeto que se guarda de un issue: el del 7 es el estado mismo. */
const objeto = n => (n === '7' ? estado : estado.issues[n]);

function responder(peticion, cuerpo, consulta) {
  const { pr } = estado;
  // Como GitHub: sin los filtros llegarían también los PR de otras ramas y los cerrados.
  if (peticion === 'GET /repos/a/b/pulls' && !consulta.has('head')) {
    const abierto = { number: pr?.numero, head: { ref: pr?.rama, sha: pr?.sha, repo: { full_name: pr?.repo ?? 'a/b' } }, base: { ref: 'main' }, user: { login: pr?.autor ?? APP } };
    return json(200, [{ number: 99, head: { ref: 'otra', sha: 'f'.repeat(40), repo: null }, base: { ref: 'main' }, user: null }, ...(pr?.rama ? [abierto] : [])]);
  }
  if (pr?.archivos && peticion === `GET /repos/a/b/pulls/${pr.numero}/files`) return json(200, pr.archivos);
  if (pr?.rama && peticion === `GET /repos/a/b/pulls/${pr.numero}/reviews`) {
    return json(200, estado.revisiones.map((r, i) => ({ id: i + 1, user: { login: r.autor }, state: r.estado, commit_id: r.sha, submitted_at: r.fecha })));
  }
  // Las fechas de una revisión que nadie tocó, salvo que lleve `creada` o `cambiada`.
  if (peticion === 'POST /graphql' && cuerpo.variables?.pr === pr?.numero) {
    const nodes = estado.revisiones.map((r, i) => ({ fullDatabaseId: String(i + 1), createdAt: r.creada ?? r.fecha, updatedAt: r.cambiada ?? r.fecha }));
    return json(200, { data: { repository: { pullRequest: { reviews: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } } } });
  }
  if (peticion === 'GET /repos/a/b/activity') {
    const suya = pr && consulta.get('ref') === `refs/heads/${pr.rama}`;
    return json(200, suya ? [{ after: pr.sha, before: '0'.repeat(40), timestamp: estado.subida ?? '2025-12-31T00:00:00Z' }] : []);
  }
  const pulls = /^GET \/repos\/a\/b\/commits\/([0-9a-f]{40})\/pulls$/.exec(peticion);
  if (pulls) return json(200, [{ merged_at: [true, pulls[1]].includes(estado.fusionado) ? '2026-01-01T00:00:00Z' : null, head: { sha: pulls[1] }, base: { ref: 'main' } }]);
  const deCommit = /^GET \/repos\/a\/b\/commits\/([0-9a-f]{40})\/(check-runs|statuses)$/.exec(peticion);
  if (deCommit && deCommit[2] === 'check-runs') return json(200, { total_count: estado.checks.length, check_runs: estado.checks.filter(c => c.head_sha === deCommit[1]) });
  if (deCommit) {
    return json(200, estado.estados.filter(e => e.sha === deCommit[1]).map((e, i) => ({ id: i + 1, context: e.contexto, state: e.estado, creator: { login: APP } })).reverse());
  }
  if (peticion === 'POST /repos/a/b/check-runs') {
    estado.checks.push({ id: 1000 + estado.checks.length, conclusion: null, ...cuerpo, app: { id: estado.appId ?? 99 }, check_suite: { id: 5 } });
    return json(201, {});
  }
  if (peticion === 'GET /repos/a/b/pulls') {
    const suyo = consulta.get('head') === 'a:factory/tarea-7' && consulta.get('state') === 'open';
    if (!suyo) return json(200, [{ number: 99, head: { sha: 'f'.repeat(40) }, base: { ref: 'main' } }]);
    return json(200, pr ? [{ number: pr.numero, head: { sha: pr.sha } }] : []);
  }
  if (pr && peticion === `GET /repos/a/b/pulls/${pr.numero}`) return json(200, { number: pr.numero, state: 'open', head: { sha: pr.sha }, base: { ref: 'main' }, changed_files: pr.total ?? pr.archivos?.length });
  if (pr && [`GET /repos/a/b/pulls/${pr.numero}/reviews`, `GET /repos/a/b/pulls/${pr.numero}/comments`].includes(peticion)) return json(200, []);
  if (peticion === 'GET /repos/a/b/issues/7/events') {
    return json(200, estado.etiquetas.map(name => ({ event: 'labeled', label: { name }, created_at: estado.puesta, actor: { login: estado.actor ?? 'ana' } })));
  }
  const commit = /^POST \/repos\/a\/b\/statuses\/([0-9a-f]{40})$/.exec(peticion);
  if (commit) {
    estado.estados.push({ sha: commit[1], contexto: cuerpo.context, estado: cuerpo.state, descripcion: cuerpo.description });
    return json(201, {});
  }
  if (pr && peticion === `GET /repos/a/b/issues/${pr.numero}/events`) {
    return json(200, (estado.cambiosBase ?? []).map(created_at => ({ event: 'base_ref_changed', created_at })));
  }
  const archivo = /^GET \/repos\/a\/b\/contents\/(.+)$/.exec(peticion);
  // La rama del PR tiene los suyos: los de main no se leen de ella.
  const deMain = ['main', 'refs/heads/main'].includes(consulta.get('ref'));
  const contenido = archivo && (deMain ? estado.archivos : estado.archivosRama ?? {})[decodeURIComponent(archivo[1])];
  if (typeof contenido === 'string') return json(200, { type: 'file', content: Buffer.from(contenido).toString('base64') });
  const permiso = /^GET \/repos\/a\/b\/collaborators\/([^/]+)\/permission$/.exec(peticion);
  if (permiso) return json(200, { permission: permiso[1].toLowerCase() === 'ana' ? 'write' : 'read' });
  if (peticion === 'GET /repos/a/b/issues') return json(200, ['7', ...Object.keys(estado.issues)].map(issue));
  if (peticion === 'POST /repos/a/b/issues') {
    const n = Math.max(7, ...Object.keys(estado.issues).map(Number)) + 1;
    estado.issues[n] = { titulo: cuerpo.title, cuerpo: cuerpo.body, autor: APP, etiquetas: cuerpo.labels, abierto: true, comentarios: [] };
    return json(201, issue(String(n)));
  }
  const m = /^(GET|PUT|POST) \/repos\/a\/b\/issues\/(\d+)(\/labels|\/comments)?$/.exec(peticion);
  if (!m || !guardado(m[2])) return json(404, { message: 'no existe' });
  const [, metodo, n, sub] = m;
  if (metodo === 'GET' && !sub) return json(200, issue(n));
  if (metodo === 'GET' && sub === '/comments') {
    return json(200, objeto(n).comentarios.map(body => ({ body, user: { login: APP }, created_at: '2026-01-01T00:00:00Z' })));
  }
  if (metodo === 'PUT' && sub === '/labels') {
    objeto(n).etiquetas = cuerpo.labels;
    return json(200, []);
  }
  if (metodo === 'POST' && sub === '/comments') {
    objeto(n).comentarios.push(cuerpo.body);
    return json(201, {});
  }
  return json(404, { message: 'no existe' });
}

globalThis.fetch = async (entrada, opciones = {}) => {
  const { pathname, searchParams } = new URL(typeof entrada === 'string' ? entrada : entrada.url);
  const peticion = `${opciones.method ?? 'GET'} ${pathname}`;
  estado.peticiones.push(peticion);
  const falla = peticion === 'PUT /repos/a/b/issues/7/labels' && estado.fallarEtiquetas-- > 0;
  if (falla || estado.fallar[peticion]-- > 0) {
    guardar();
    return json(403, { message: 'prohibido' });
  }
  const respuesta = responder(peticion, opciones.body ? JSON.parse(opciones.body) : null, searchParams);
  guardar();
  // Octokit pagina los checks a partir de la URL de la respuesta.
  return Object.defineProperty(respuesta, 'url', { value: typeof entrada === 'string' ? entrada : entrada.url });
};
