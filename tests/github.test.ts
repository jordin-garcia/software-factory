import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  aArchivoCambiado, aCheckRun, aComentario, aComentarioEnCodigo, aEstadoCommit, aIssue, aPermiso, aPrAbierto, cambiosDeBase, crearCliente, ESTADOS_ACTIVOS, etiquetasTras, vecesPuesta,
} from '../scripts/lib/github.js';

describe('aPermiso', () => {
  test.each([
    ['admin', 'admin'], ['maintain', 'write'], ['write', 'write'], ['triage', 'read'], ['read', 'read'], ['none', 'none'], ['raro', 'none'],
  ])('%s se trata como %s', (api, esperado) => expect(aPermiso(api)).toBe(esperado));
});

describe('aArchivoCambiado', () => {
  test('convierte un archivo del PR', () =>
    expect(aArchivoCambiado({ filename: 'src/a.ts', additions: 3, deletions: 1, status: 'modified' }))
      .toEqual({ ruta: 'src/a.ts', adiciones: 3, eliminaciones: 1 }));

  test('un archivo movido conserva su ruta anterior', () =>
    expect(aArchivoCambiado({ filename: 'src/ci.yml', previous_filename: '.github/workflows/ci.yml', additions: 0, deletions: 0, status: 'renamed' }))
      .toEqual({ ruta: 'src/ci.yml', rutaAnterior: '.github/workflows/ci.yml', adiciones: 0, eliminaciones: 0 }));
});

describe('aComentario', () => {
  test('usa el login del autor, el cuerpo y la fecha de creación', () =>
    expect(aComentario({ user: { login: 'app[bot]' }, body: 'hola', created_at: '2026-01-01T00:00:00Z' }))
      .toEqual({ autor: 'app[bot]', cuerpo: 'hola', fecha: '2026-01-01T00:00:00Z' }));

  test('un comentario sin autor ni cuerpo no rompe nada', () =>
    expect(aComentario({ user: null, created_at: '2026-01-01T00:00:00Z' }))
      .toEqual({ autor: '', cuerpo: '', fecha: '2026-01-01T00:00:00Z' }));
});

describe('etiquetasTras', () => {
  test('quita y pone a la vez, y conserva las demás', () =>
    expect(etiquetasTras(['bug', 'factory:implementar'], { quitar: ['factory:implementar'], poner: ['factory:en-revision'] }))
      .toEqual(['bug', 'factory:en-revision']));
  test('no repite una etiqueta que ya está', () =>
    expect(etiquetasTras(['a'], { quitar: [], poner: ['a', 'b'] })).toEqual(['a', 'b']));
  test('quitar una que no está no falla', () => expect(etiquetasTras(['a'], { quitar: ['x'], poner: [] })).toEqual(['a']));
});

describe('aComentarioEnCodigo', () => {
  const c = { user: { login: 'ana' }, body: 'falta un test', created_at: '2026-01-01T00:00:00Z', path: 'src/a.ts' };

  test('dice a qué línea se refiere', () => expect(aComentarioEnCodigo({ ...c, line: 7 }).cuerpo).toBe('src/a.ts:7\nfalta un test'));
  test('si la línea ya no existe, dice el archivo', () => expect(aComentarioEnCodigo({ ...c, line: null }).cuerpo).toBe('src/a.ts\nfalta un test'));
  test('vacío se queda vacío', () => expect(aComentarioEnCodigo({ ...c, body: '' }).cuerpo).toBe(''));
});

describe('aIssue', () => {
  const base = {
    number: 7, node_id: 'I_kw7', title: 't', body: null, user: { login: 'ana' }, state: 'closed',
    labels: ['suelta', { name: 'factory:hecha' }, { name: null }],
  };

  test('convierte un issue con su id de nodo y sus etiquetas', () =>
    expect(aIssue(base)).toEqual({
      numero: 7, nodoId: 'I_kw7', titulo: 't', cuerpo: '', autor: 'ana',
      etiquetas: ['suelta', 'factory:hecha'], abierto: false, esPr: false,
    }));

  test('reconoce un PR', () =>
    expect(aIssue({ ...base, state: 'open', pull_request: {} })).toMatchObject({ abierto: true, esPr: true }));

  test('guarda cuándo cambió por última vez, si lo dice', () => {
    expect(aIssue({ ...base, updated_at: '2026-01-02T00:00:00Z' }).actualizado).toBe('2026-01-02T00:00:00Z');
    expect(aIssue(base)).not.toHaveProperty('actualizado');
  });
});

describe('vecesPuesta', () => {
  const e = (event: string, name: string, created_at: string, login = 'ana') => ({ event, created_at, label: { name }, actor: { login } });
  const eventos = [
    e('labeled', 'a', '2026-01-02T00:00:00Z'), e('labeled', 'a', '2026-01-01T00:00:00Z', 'app[bot]'), e('unlabeled', 'a', '2026-01-03T00:00:00Z'),
    e('labeled', 'b', '2026-01-04T00:00:00Z'), { event: 'closed', created_at: '2026-01-05T00:00:00Z' },
    { event: 'labeled', created_at: '2026-01-06T00:00:00Z', label: { name: 'a' }, actor: null },
  ];
  test('son las de esa etiqueta, con quién la puso', () => expect(vecesPuesta(eventos, 'a')).toEqual([
    { fecha: '2026-01-02T00:00:00Z', actor: 'ana' }, { fecha: '2026-01-01T00:00:00Z', actor: 'app[bot]' }, { fecha: '2026-01-06T00:00:00Z', actor: '' },
  ]));
  test('si no se puso nunca, ninguna', () => expect(vecesPuesta(eventos, 'c')).toEqual([]));
});

describe('aPrAbierto', () => {
  const d = { number: 12, user: { login: 'app[bot]' }, base: { ref: 'main' }, head: { ref: 'factory/tarea-7', sha: 'abc', repo: { full_name: 'a/b' } } };
  test('dice de qué repositorio es la rama, y quién lo abrió', () =>
    expect(aPrAbierto(d)).toEqual({ numero: 12, rama: 'factory/tarea-7', repo: 'a/b', sha: 'abc', base: 'main', autor: 'app[bot]' }));
  test('de un fork borrado no se sabe el repositorio', () => expect(aPrAbierto({ ...d, head: { ...d.head, repo: null } }).repo).toBe(''));
  test('sin autor', () => expect(aPrAbierto({ ...d, user: null }).autor).toBe(''));
});

describe('aCheckRun', () => {
  const c = { id: 5, name: 'tests', status: 'completed', conclusion: 'success', app: { id: 15368 }, check_suite: { id: 8 }, output: { title: 'T' } };
  test('con la aplicación que lo publicó y su grupo', () =>
    expect(aCheckRun(c)).toEqual({ id: 5, nombre: 'tests', app: 15368, suite: 8, estado: 'completed', conclusion: 'success', titulo: 'T' }));
  test('sin terminar, con su estado y sin conclusión', () =>
    expect(aCheckRun({ ...c, status: 'in_progress', conclusion: null })).toMatchObject({ estado: 'in_progress', conclusion: null }));
  test('sin aplicación, sin grupo y sin título no rompe nada', () =>
    expect(aCheckRun({ ...c, app: null, check_suite: null, output: { title: null } })).toMatchObject({ app: 0, suite: 0, titulo: '' }));
});

describe('aEstadoCommit', () => {
  const e = { id: 5, context: 'factory/revisor', state: 'success', creator: { login: 'app[bot]' } };
  test('con quién lo publicó', () => expect(aEstadoCommit(e)).toEqual({ id: 5, contexto: 'factory/revisor', estado: 'success', autor: 'app[bot]' }));
  test('sin autor', () => expect(aEstadoCommit({ ...e, creator: null }).autor).toBe(''));
});

describe('cambiosDeBase', () => {
  const e = (event: string, dia: number) => ({ event, created_at: `2026-01-0${dia}T00:00:00Z` });
  test('cuándo cambió la base de un PR, a mano o sola', () =>
    expect(cambiosDeBase([e('labeled', 1), e('base_ref_changed', 2), e('closed', 3), e('automatic_base_change_succeeded', 4)]))
      .toEqual(['2026-01-02T00:00:00Z', '2026-01-04T00:00:00Z']));
});

describe('crearCliente', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  /** Un cliente contra una API que responde con `responder`. Guarda cada petición. */
  function con(responder: (ruta: URL) => unknown) {
    const peticiones: { metodo: string; ruta: string; consulta: Record<string, string>; cuerpo: unknown }[] = [];
    vi.stubGlobal('fetch', async (entrada: string, o: { method?: string; body?: string } = {}) => {
      const url = new URL(entrada);
      peticiones.push({ metodo: o.method ?? 'GET', ruta: url.pathname, consulta: Object.fromEntries(url.searchParams), cuerpo: o.body ? JSON.parse(o.body) : null });
      const pagina = Number(url.searchParams.get('page') ?? '1');
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      const siguiente = new URL(url);
      siguiente.searchParams.set('page', String(pagina + 1));
      if (pagina < 3 && (o.method ?? 'GET') === 'GET') headers.link = `<${siguiente.href}>; rel="next"`;
      // Octokit pagina los checks a partir de la URL de la respuesta, que aquí no pone nadie.
      return Object.defineProperty(new Response(JSON.stringify(responder(url)), { status: 200, headers }), 'url', { value: url.href });
    });
    return { cliente: crearCliente('x', 'a/b'), peticiones };
  }
  const pagina = (u: URL) => Number(u.searchParams.get('page') ?? '1');

  describe('publicarCheck', () => {
    const c = { sha: 'abc', nombre: 'factory/aprobacion', titulo: 'T', resumen: 'R' };
    test.each(['success', 'failure', 'neutral'] as const)('%s queda terminado', async conclusion => {
      const { cliente, peticiones } = con(() => ({}));
      await cliente.publicarCheck({ ...c, conclusion });
      expect(peticiones).toEqual([{ metodo: 'POST', ruta: '/repos/a/b/check-runs', consulta: {}, cuerpo: {
        head_sha: 'abc', name: 'factory/aprobacion', status: 'completed', conclusion, output: { title: 'T', summary: 'R' },
      } }]);
    });
    // Con una conclusión, GitHub lo daría por terminado.
    test('pending es uno nuevo sin terminar', async () => {
      const { cliente, peticiones } = con(() => ({}));
      await cliente.publicarCheck({ ...c, conclusion: 'pending' });
      expect(peticiones).toEqual([{ metodo: 'POST', ruta: '/repos/a/b/check-runs', consulta: {}, cuerpo: {
        head_sha: 'abc', name: 'factory/aprobacion', status: 'in_progress', output: { title: 'T', summary: 'R' },
      } }]);
    });
  });

  test('leerPr dice cuántos archivos cambia', async () => {
    const { cliente } = con(() => ({ state: 'open', head: { sha: 'abc' }, base: { ref: 'main' }, changed_files: 7 }));
    expect(await cliente.leerPr(12)).toEqual({ abierto: true, sha: 'abc', base: 'main', archivos: 7 });
  });
  test('y si está cerrado', async () => {
    const { cliente } = con(() => ({ state: 'closed', head: { sha: 'abc' }, base: { ref: 'main' }, changed_files: 7 }));
    expect((await cliente.leerPr(12)).abierto).toBe(false);
  });

  test('listarPrAbiertos los lee todos, y solo los abiertos', async () => {
    const { cliente, peticiones } = con(u => [{ number: pagina(u), user: null, base: { ref: 'main' }, head: { ref: 'r', sha: 's', repo: null } }]);
    expect((await cliente.listarPrAbiertos()).map(p => p.numero)).toEqual([1, 2, 3]);
    expect(peticiones[0]).toMatchObject({ ruta: '/repos/a/b/pulls', consulta: { state: 'open', per_page: '100' } });
    expect(peticiones[0].consulta).not.toHaveProperty('head');
  });

  describe('leerPrFusionado', () => {
    const pr = (number: number, merged_at: string | null) => ({ number, merged_at });
    test('busca los cerrados de esa rama de este repositorio, todos', async () => {
      const { cliente, peticiones } = con(() => []);
      await cliente.leerPrFusionado('factory/tarea-7');
      expect(peticiones[0]).toMatchObject({ ruta: '/repos/a/b/pulls', consulta: { state: 'closed', head: 'a:factory/tarea-7', per_page: '100' } });
      expect(peticiones).toHaveLength(3);
    });
    test('el que se fusionó, con su fecha; los cerrados sin fusionar no cuentan', async () => {
      const { cliente } = con(u => (pagina(u) === 1 ? [pr(4, null), pr(5, '2026-01-01T00:00:00Z')] : []));
      expect(await cliente.leerPrFusionado('r')).toEqual({ numero: 5, fecha: '2026-01-01T00:00:00Z' });
    });
    test('de varios, el último en fusionarse', async () => {
      const fechas = ['', '2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z', '2026-01-01T00:00:00Z'];
      const { cliente } = con(u => [pr(pagina(u), fechas[pagina(u)])]);
      expect(await cliente.leerPrFusionado('r')).toEqual({ numero: 2, fecha: '2026-01-03T00:00:00Z' });
    });
    test('si no hay ninguno fusionado, null', async () => {
      const { cliente } = con(() => [pr(4, null)]);
      expect(await cliente.leerPrFusionado('r')).toBeNull();
    });
  });

  describe('listarEjecucionesActivas', () => {
    test('pide cada estado sin terminar de ese flujo, todas las páginas, y junta los ids sin repetir', async () => {
      const { cliente, peticiones } = con(u => ({ total_count: 3, workflow_runs: pagina(u) === 1 ? [{ id: 5 }, { id: 6 }] : [{ id: 6 }] }));
      expect((await cliente.listarEjecucionesActivas('factory.yml')).sort()).toEqual([5, 6]);
      const estados = peticiones.filter(p => (p.consulta.page ?? '1') === '1').map(p => p.consulta.status);
      expect(estados.sort()).toEqual([...ESTADOS_ACTIVOS].sort());
      for (const p of peticiones) expect(p).toMatchObject({ metodo: 'GET', ruta: '/repos/a/b/actions/workflows/factory.yml/runs', consulta: { per_page: '100' } });
      expect(peticiones.length).toBeGreaterThan(ESTADOS_ACTIVOS.length);
    });
    test('sin ninguna, vacío', async () => {
      const { cliente } = con(() => ({ total_count: 0, workflow_runs: [] }));
      expect(await cliente.listarEjecucionesActivas('factory.yml')).toEqual([]);
    });
  });
  test('no falta ningún estado sin terminar', () =>
    expect([...ESTADOS_ACTIVOS].sort()).toEqual(['in_progress', 'pending', 'queued', 'requested', 'waiting']));

  test('leerChecks los lee todos, también los sustituidos', async () => {
    const { cliente, peticiones } = con(u => ({ total_count: 3, check_runs: [{ id: pagina(u), name: 'tests', status: 'queued', conclusion: null }] }));
    expect((await cliente.leerChecks('abc')).map(c => c.id)).toEqual([1, 2, 3]);
    expect(peticiones[0]).toMatchObject({ ruta: '/repos/a/b/commits/abc/check-runs', consulta: { filter: 'all', per_page: '100' } });
  });

  test.each([
    ['su PR se fusionó', [{ merged_at: '2026-01-01T00:00:00Z', head: { sha: 'abc' }, base: { ref: 'main' } }], true],
    ['se fusionó en otra rama', [{ merged_at: '2026-01-01T00:00:00Z', head: { sha: 'abc' }, base: { ref: 'otra' } }], false], ['se cerró sin fusionar', [{ merged_at: null, head: { sha: 'abc' }, base: { ref: 'main' } }], false],
    ['el que se fusionó lo lleva, pero no es su cabeza', [{ merged_at: '2026-01-01T00:00:00Z', head: { sha: 'otro' }, base: { ref: 'main' } }], false], ['no está en ninguno', [], false],
  ])('estaFusionado: si %s', async (_, prs, esperado) => {
    const { cliente, peticiones } = con(() => prs);
    expect(await cliente.estaFusionado('abc')).toBe(esperado);
    expect(peticiones[0].ruta).toBe('/repos/a/b/commits/abc/pulls');
  });

  // REST no dice cuándo se empezó una revisión ni si cambió después de enviarse.
  describe('leerFechasRevisiones', () => {
    const nodo = (n: number) => ({ fullDatabaseId: String(n), createdAt: `c${n}`, updatedAt: `u${n}` });
    const respuesta = (nodes: unknown[], hasNextPage: boolean, endCursor: string | null) => ({ data: { repository: { pullRequest: { reviews: { nodes, pageInfo: { hasNextPage, endCursor } } } } } });
    test('las lee todas, por su id', async () => {
      let llamada = 0;
      const { cliente, peticiones } = con(() => (++llamada === 1 ? respuesta([nodo(6130748053)], true, 'X') : respuesta([nodo(2)], false, null)));
      expect(await cliente.leerFechasRevisiones(12)).toEqual({ 6130748053: { creada: 'c6130748053', cambiada: 'u6130748053' }, 2: { creada: 'c2', cambiada: 'u2' } });
      // updatedAt es lo único que delata una aprobación movida: ni un alias ni otro campo valen.
      expect((peticiones[0].cuerpo as { query: string }).query.replace(/\s+/g, ' ')).toBe('query($owner: String!, $repo: String!, $pr: Int!, $desde: String) { '
        + 'repository(owner: $owner, name: $repo) { pullRequest(number: $pr) { reviews(first: 100, after: $desde) { '
        + 'nodes { fullDatabaseId createdAt updatedAt } pageInfo { hasNextPage endCursor } } } } }');
      expect(peticiones.map(p => [p.metodo, p.ruta, (p.cuerpo as { variables: unknown }).variables])).toEqual([
        ['POST', '/graphql', { owner: 'a', repo: 'b', pr: 12, desde: null }], ['POST', '/graphql', { owner: 'a', repo: 'b', pr: 12, desde: 'X' }],
      ]);
    });
    test('solo lee', async () => {
      const { cliente, peticiones } = con(() => respuesta([], false, null));
      expect(await cliente.leerFechasRevisiones(12)).toEqual({});
      expect((peticiones[0].cuerpo as { query: string }).query.trim()).toMatch(/^query/);
    });
  });

  describe('leerUltimaSubida', () => {
    test('es la primera que da la API, de esa rama', async () => {
      const { cliente, peticiones } = con(() => [{ after: 'abc', timestamp: '2026-01-02T00:00:00Z' }, { after: 'viejo', timestamp: '2026-01-01T00:00:00Z' }]);
      expect(await cliente.leerUltimaSubida('factory/tarea-7')).toEqual({ sha: 'abc', fecha: '2026-01-02T00:00:00Z' });
      expect(peticiones).toHaveLength(1);
      // Sin filtrar por tipo: un force-push también es una subida.
      expect(peticiones[0]).toMatchObject({ ruta: '/repos/a/b/activity' });
      expect(peticiones[0].consulta).toEqual({ ref: 'refs/heads/factory/tarea-7', direction: 'desc', per_page: '1' });
    });
    test('si no hay ninguna, null', async () => expect(await con(() => []).cliente.leerUltimaSubida('r')).toBeNull());
  });

  test('leerCambiosBase los lee todos', async () => {
    const { cliente, peticiones } = con(u => [{ event: 'base_ref_changed', created_at: `f${pagina(u)}` }]);
    expect(await cliente.leerCambiosBase(12)).toEqual(['f1', 'f2', 'f3']);
    expect(peticiones[0]).toMatchObject({ ruta: '/repos/a/b/issues/12/events', consulta: { per_page: '100' } });
  });

  test('leerEstados los lee todos', async () => {
    const { cliente, peticiones } = con(u => [{ id: pagina(u), context: 'c', state: 'success', creator: null }]);
    expect((await cliente.leerEstados('abc')).map(e => e.id)).toEqual([1, 2, 3]);
    expect(peticiones[0]).toMatchObject({ ruta: '/repos/a/b/commits/abc/statuses', consulta: { per_page: '100' } });
  });

  // El riesgo y el tamaño salen de los archivos, y de las revisiones quién aprueba.
  test('leerArchivosPr y leerRevisiones los leen todos', async () => {
    const archivos = con(u => [{ filename: `f${pagina(u)}`, previous_filename: 'antes', additions: 1, deletions: 0 }]);
    expect(await archivos.cliente.leerArchivosPr(12)).toMatchObject([1, 2, 3].map(n => ({ ruta: `f${n}`, rutaAnterior: 'antes' })));
    expect(archivos.peticiones[0]).toMatchObject({ ruta: '/repos/a/b/pulls/12/files', consulta: { per_page: '100' } });
    const revisiones = con(u => [{ id: 40 + pagina(u), user: { login: 'ana' }, state: 'APPROVED', commit_id: `c${pagina(u)}`, submitted_at: '2026-01-01T00:00:00Z' }]);
    expect((await revisiones.cliente.leerRevisiones(12)).map(r => [r.id, r.sha])).toEqual([[41, 'c1'], [42, 'c2'], [43, 'c3']]);
  });
});
