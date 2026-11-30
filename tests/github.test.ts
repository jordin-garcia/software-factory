import { describe, expect, test } from 'vitest';
import { aArchivoCambiado, aComentario, aComentarioEnCodigo, aIssue, aPermiso, etiquetasTras, vecesPuesta } from '../scripts/lib/github.js';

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
