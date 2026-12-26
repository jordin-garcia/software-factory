import { describe, expect, test } from 'vitest';
import { atenderPuerta } from '../scripts/cli/puerta-io.js';
import type { ArchivoCambiado } from '../scripts/lib/clasificador.js';
import { comentarioTransicion, leerUltimaTransicion } from '../scripts/lib/estados.js';
import type { CheckRun, ClienteGitHub, EstadoCommit, Issue, PrAbierto, Revision } from '../scripts/lib/github.js';
import { ID_APP_GITHUB_ACTIONS } from '../scripts/lib/proyecto.js';
import { cuerpoTarea } from '../scripts/lib/tareas.js';
import type { Comentario } from '../scripts/lib/tipos.js';
import { contarRondasAutomaticas } from '../scripts/lib/veredicto.js';

const APP = 'factory-app[bot]';
const APP_ID = 99;
const SHA = 'a'.repeat(40);
const OTRO = 'b'.repeat(40);
const ESPERANDO = 'factory:esperando-aprobacion';
const CAMBIOS = 'factory:cambios-pedidos';
const CONFIG = '.factory/config.json';
const APROBADORAS = '.factory/aprobadoras.txt';
const DESPACHADOR = 'factory/despachador-0a1b2c3';

type Operacion = 'leerFechasRevisiones' | 'leerUltimaSubida' | 'vecesPuesta' | 'estaFusionado' | 'leerCambiosBase' | 'listarPrAbiertos' | 'leerPr' | 'leerArchivosPr' | 'leerRevisiones' | 'leerPermiso' | 'leerIssue' | 'leerComentarios' | 'leerChecks'
  | 'leerEstados' | 'leerArchivo' | 'check' | 'etiquetas' | 'comentar';
interface Publicado { sha: string; nombre: string; conclusion: string; titulo: string; resumen: string }
interface Estado {
  prs: PrAbierto[]; abierto: boolean; sha: string; base: string; total: number; archivos: ArchivoCambiado[]; revisiones: Revision[];
  permisos: Record<string, string>; issue: Partial<Issue>; etiquetas: string[]; comentarios: Comentario[]; estados: EstadoCommit[]; checks: CheckRun[];
  main: Record<string, string>; rama: Record<string, string>; cambiosBase: string[]; puestas: { fecha: string; actor: string }[]; fusionado: boolean; fechas: Record<number, { creada: string; cambiada: string }>; subida: { sha: string; fecha: string } | null; publicados: Publicado[];
}
interface Ganchos {
  /** Corre antes de cada operación. `n` es la vez que se hace, desde 1. Si lanza, la operación no se hace. */
  antes?: (op: Operacion, n: number, e: Estado, que: string) => void;
  /** Corre después: si lanza, se hizo pero la respuesta no llegó. */
  despues?: (op: Operacion, n: number, e: Estado, que: string) => void;
}

const unPr = (p: Partial<PrAbierto> = {}): PrAbierto => ({ numero: 12, rama: 'factory/tarea-7', repo: 'a/b', sha: SHA, base: 'main', autor: APP, ...p });
const revision = (estado: string, p: Partial<Revision> = {}): Revision => ({ id: 0, autor: 'ana', estado, sha: SHA, fecha: '2026-01-02T00:00:00Z', ...p });
const aprueba = revision('APPROVED');
const pide = revision('CHANGES_REQUESTED');
const verde = (nombre: string, id: number): CheckRun => ({ id, nombre, app: ID_APP_GITHUB_ACTIONS, suite: 1, estado: 'completed', conclusion: 'success', titulo: '' });
const veredicto = (estado = 'success'): EstadoCommit => ({ id: 1, contexto: 'factory/revisor', estado, autor: APP });
const error = () => { throw new Error('GitHub no responde'); };

function falso(p: Partial<Estado> = {}, g: Ganchos = {}) {
  const e: Estado = {
    prs: [unPr()], abierto: true, sha: SHA, base: 'main', total: 1, archivos: [{ ruta: 'src/a.ts', adiciones: 3, eliminaciones: 1 }], revisiones: [],
    permisos: { ana: 'admin', eva: 'write' }, issue: {}, etiquetas: [ESPERANDO], comentarios: [], estados: [veredicto()],
    checks: ['tipos', 'lint', 'tests', 'e2e', 'estatico', 'secretos'].map(verde),
    main: { [CONFIG]: JSON.stringify({ rutasSensibles: [], maxLineasDiff: 10 }), [APROBADORAS]: 'ana\neva\n' }, rama: {}, cambiosBase: [], puestas: [], fusionado: false, fechas: {}, subida: { sha: SHA, fecha: '2026-01-01T12:00:00Z' }, publicados: [], ...structuredClone(p),
  };
  const llamadas: string[] = [];
  const veces: Record<string, number> = {};
  async function op<T>(nombre: Operacion, que: string, hacer: () => T): Promise<T> {
    const n = veces[nombre] = (veces[nombre] ?? 0) + 1;
    g.antes?.(nombre, n, e, que);
    const r = structuredClone(hacer());
    g.despues?.(nombre, n, e, que);
    return r;
  }
  const cliente = {
    listarPrAbiertos: () => op('listarPrAbiertos', '', () => e.prs),
    leerPr: (n: number) => op('leerPr', String(n), () => ({ abierto: e.abierto, sha: e.sha, base: e.base, archivos: e.total })),
    leerArchivosPr: (n: number) => op('leerArchivosPr', String(n), () => e.archivos),
    leerRevisiones: (n: number) => op('leerRevisiones', String(n), () => (n === 12 ? e.revisiones.map((r, i) => ({ ...r, id: i + 1 })) : [])),
    // Las de una revisión que nadie tocó, salvo que se diga otra cosa.
    leerFechasRevisiones: (n: number) => op('leerFechasRevisiones', String(n), () => (
      n === 12 ? { ...Object.fromEntries(e.revisiones.map((r, i) => [i + 1, { creada: r.fecha, cambiada: r.fecha }])), ...e.fechas } : {})),
    leerPermiso: (u: string) => op('leerPermiso', u, () => e.permisos[u.toLowerCase()] ?? 'none'),
    leerIssue: (n: number) => op('leerIssue', String(n), () => ({
      numero: n, nodoId: 'I', titulo: 'T', cuerpo: 'C', autor: 'ana', abierto: true, esPr: false, etiquetas: e.etiquetas, ...e.issue,
    })),
    leerComentarios: (n: number) => op('leerComentarios', String(n), () => (n === 7 ? e.comentarios : [])),
    leerChecks: (sha: string) => op('leerChecks', sha, () => (sha === SHA ? e.checks : [])),
    leerEstados: (sha: string) => op('leerEstados', sha, () => (sha === SHA ? e.estados : [])),
    // Con `main` a secas, una etiqueta de git con ese nombre podría pasar por la rama.
    leerArchivo: (ruta: string, ref: string) => op('leerArchivo', `${ref}:${ruta}`, () => {
      if (ref !== 'refs/heads/main' && ref !== SHA) throw new Error(`Se leyó ${ruta} de ${ref}`);
      return (ref === SHA ? e.rama : e.main)[ruta] ?? null;
    }),
    leerCambiosBase: (n: number) => op('leerCambiosBase', String(n), () => (n === 12 ? e.cambiosBase : [])),
    publicarCheck: (c: Publicado) => op('check', c.nombre, () => {
      llamadas.push(`${c.nombre} ${c.conclusion}`);
      e.publicados.push(c);
      e.checks = [...e.checks, {
        id: 1000 + e.publicados.length, nombre: c.nombre, app: APP_ID, suite: 9, estado: c.conclusion === 'pending' ? 'in_progress' : 'completed',
        conclusion: c.conclusion === 'pending' ? null : c.conclusion, titulo: c.titulo,
      }];
    }),
    vecesPuesta: (n: number, etiqueta: string) => op('vecesPuesta', `${n} ${etiqueta}`, () => (n === 7 && etiqueta === CAMBIOS ? e.puestas : [])),
    leerUltimaSubida: (rama: string) => op('leerUltimaSubida', rama, () => (e.prs.some(x => x.rama === rama && x.repo === 'a/b') ? e.subida : null)),
    estaFusionado: (sha: string) => op('estaFusionado', sha, () => sha === SHA && e.fusionado),
    cambiarEtiquetas: (n: number, c: { quitar: string[]; poner: string[] }) => op('etiquetas', String(n), () => {
      llamadas.push(`etiquetas ${n} ${c.poner}`);
      e.etiquetas = [...e.etiquetas.filter(x => !c.quitar.includes(x)), ...c.poner];
      if (c.poner.includes(CAMBIOS)) e.puestas.push({ fecha: '2026-01-02T23:00:00Z', actor: APP });
    }),
    comentar: (n: number, cuerpo: string) => op('comentar', String(n), () => {
      llamadas.push(`comentar ${n}`);
      e.comentarios.push({ autor: APP, cuerpo, fecha: '2026-01-03T00:00:00Z' });
    }),
  } as unknown as ClienteGitHub;
  const ultimo = (nombre: string) => e.publicados.filter(c => c.nombre === nombre).at(-1) ?? null;
  const esperas: number[] = [];
  return {
    e, cliente, llamadas, veces, esperas,
    aprobacion: () => ultimo('factory/aprobacion')?.conclusion ?? null,
    clasificador: () => ultimo('factory/clasificador')?.conclusion ?? null,
    ultimo, transicion: () => leerUltimaTransicion(e.comentarios, APP),
    atender: (o: Partial<Parameters<typeof atenderPuerta>[1]> = {}) =>
      atenderPuerta(cliente, { sha: SHA, repo: 'a/b', appLogin: APP, appId: APP_ID, delegada: false, esperar: async ms => { esperas.push(ms); }, ...o }),
  };
}

describe('lo normal', () => {
  test('sin aprobación: primero retira la aprobación y luego clasifica', async () => {
    const f = falso();
    expect(await f.atender()).toEqual({ pr: 12, conclusion: 'pending', motivo: 'espera la aprobación de una persona', registro: null });
    expect(f.llamadas).toEqual(['factory/aprobacion pending', 'factory/clasificador success']);
  });

  test('aprobado: primero clasifica, y la aprobación es lo último', async () => {
    const f = falso({ revisiones: [aprueba] });
    expect(await f.atender()).toEqual({
      pr: 12, conclusion: 'success', motivo: 'lo aprobó una persona',
      registro: { issue: 7, estado: ESPERANDO, datos: { riesgo: 'bajo', via: 'humana', cambiosPedidosPor: null } },
    });
    expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/aprobacion success']);
  });

  test('todo se publica sobre el commit que se evaluó', async () => {
    for (const revisiones of [[], [aprueba], [pide]]) {
      const f = falso({ revisiones });
      await f.atender();
      expect(f.e.publicados.map(c => c.sha)).toEqual([SHA, SHA]);
    }
  });

  test('riesgo alto: se puede aprobar, y el clasificador lo dice', async () => {
    const f = falso({ revisiones: [aprueba], archivos: [{ ruta: 'package.json', adiciones: 1, eliminaciones: 0 }] });
    expect((await f.atender()).registro!.datos.riesgo).toBe('alto');
    expect(f.ultimo('factory/clasificador')).toMatchObject({ conclusion: 'success', titulo: 'Riesgo alto' });
  });

  test('un renombrado desde una ruta sensible es de riesgo alto', async () => {
    const f = falso({ revisiones: [aprueba], archivos: [{ ruta: 'src/a.ts', rutaAnterior: 'CLAUDE.md', adiciones: 0, eliminaciones: 0 }] });
    expect((await f.atender()).registro!.datos.riesgo).toBe('alto');
  });

  test('las rutas sensibles del proyecto cuentan', async () => {
    const f = falso({ main: { [CONFIG]: JSON.stringify({ rutasSensibles: ['src/**'], maxLineasDiff: 10 }), [APROBADORAS]: 'ana' }, revisiones: [aprueba] });
    expect((await f.atender()).registro!.datos.riesgo).toBe('alto');
  });

  test.each([[10, 'success', 'success'], [11, 'failure', 'failure']])('con %i líneas: clasificador %s y aprobación %s', async (n, c, a) => {
    const f = falso({ revisiones: [aprueba], archivos: [{ ruta: 'src/a.ts', adiciones: n, eliminaciones: 0 }] });
    await f.atender();
    expect([f.clasificador(), f.aprobacion()]).toEqual([c, a]);
  });

  test('si excede el máximo, nunca hubo un success a la vista', async () => {
    const f = falso({ revisiones: [aprueba], archivos: [{ ruta: 'src/a.ts', adiciones: 11, eliminaciones: 0 }] });
    expect((await f.atender()).registro).toBeNull();
    expect(f.llamadas).toEqual(['factory/aprobacion failure', 'factory/clasificador failure']);
  });

  test('la aprobación de otro commit no vale', async () => {
    const f = falso({ revisiones: [revision('APPROVED', { sha: OTRO })] });
    await f.atender();
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });

  test('la descartada tampoco', async () => {
    const f = falso({ revisiones: [revision('DISMISSED')] });
    await f.atender();
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });

  test('los textos de los checks son fijos', async () => {
    const f = falso({ archivos: [{ ruta: '.github/@ana <!-- x -->', adiciones: 1, eliminaciones: 0 }] });
    await f.atender();
    expect(f.ultimo('factory/aprobacion')).toMatchObject({ titulo: 'Espera la aprobación de una persona' });
    expect(f.ultimo('factory/aprobacion')!.resumen).not.toContain('@');
    expect(f.ultimo('factory/clasificador')!.titulo).toBe('Riesgo alto');
    expect(f.ultimo('factory/clasificador')!.resumen).not.toContain('<!--');
  });
});

describe('qué PR atiende', () => {
  test.each([
    ['no hay ninguno', []], ['es de otro commit', [unPr({ sha: OTRO })]], ['es de un fork', [unPr({ repo: 'x/b' })]], ['no va a main', [unPr({ base: 'otra' })]],
    ['su rama no es de la factory', [unPr({ rama: 'arreglo' })]], ['su rama imita el nombre', [unPr({ rama: 'factory/tarea-7-bis' })]],
  ] as [string, PrAbierto[]][])('si %s, no publica nada', async (_, prs) => {
    const f = falso({ prs, revisiones: [aprueba] });
    expect(await f.atender()).toMatchObject({ pr: null, conclusion: null, registro: null });
    expect(f.llamadas).toEqual([]);
  });

  test.each(['', 'abc', SHA.toUpperCase(), `${SHA}a`, `${SHA}\n`, 'refs/heads/main'])('con el commit %j no hace nada', async sha => {
    const f = falso({ prs: [unPr({ sha })], revisiones: [aprueba] });
    await expect(f.atender({ sha })).rejects.toThrow('commit');
    expect(f.llamadas).toEqual([]);
  });

  test('si lo abrió otra cuenta, no aprueba y retira lo que hubiera', async () => {
    const f = falso({ prs: [unPr({ autor: 'eva' })], revisiones: [aprueba] });
    expect(await f.atender({ delegada: true })).toMatchObject({ pr: 12, conclusion: 'pending', registro: null });
    expect(f.aprobacion()).toBe('pending');
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });

  test('si el mismo commit está en dos PR, tampoco', async () => {
    const f = falso({ prs: [unPr(), unPr({ numero: 13, rama: 'factory/tarea-8' })], revisiones: [aprueba] });
    expect(await f.atender({ delegada: true })).toMatchObject({ conclusion: 'pending', registro: null });
    expect(f.llamadas).toEqual(['factory/aprobacion pending']);
  });

  test('si el mismo commit está en un PR de un fork, no estorba', async () => {
    const f = falso({ prs: [unPr({ numero: 13, repo: 'x/b' }), unPr()], revisiones: [aprueba] });
    expect((await f.atender()).conclusion).toBe('success');
  });

  test.each([
    ['es un PR', { esPr: true }], ['está cerrado', { abierto: false }], ['no tiene estado', { etiquetas: ['bug'] }], ['tiene dos estados', { etiquetas: [ESPERANDO, CAMBIOS] }],
    ['es una especificación', { etiquetas: ['factory:en-curso'] }], ['ya está hecha', { etiquetas: ['factory:hecha'] }],
    ['es de la aplicación y no lleva el marcador de una tarea', { autor: APP }],
  ] as [string, Partial<Issue>][])('si el issue %s, no aprueba nadie', async (_, issue) => {
    const f = falso({ issue, revisiones: [aprueba] });
    expect(await f.atender({ delegada: true })).toMatchObject({ pr: 12, conclusion: 'pending', registro: null });
    expect(f.aprobacion()).toBe('pending');
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });

  test.each([404, 410])('si el issue no existe (%i), tampoco', async status => {
    const f = falso({ revisiones: [aprueba] }, { antes: op => { if (op === 'leerIssue') throw Object.assign(new Error('no'), { status }); } });
    expect(await f.atender()).toMatchObject({ conclusion: 'pending', registro: null });
    expect(f.aprobacion()).toBe('pending');
  });

  test('una tarea de la aplicación, con su marcador, vale', async () => {
    const cuerpo = cuerpoTarea({ titulo: 'T', descripcion: 'D', criterios: ['c'], archivos: [] }, 1, 1, 2);
    expect((await falso({ issue: { autor: APP, cuerpo }, revisiones: [aprueba] }).atender()).conclusion).toBe('success');
  });

  test('mira el issue de la rama, y no otro', async () => {
    const leidos = new Set<string>();
    await falso({ prs: [unPr({ rama: 'factory/tarea-345' })], revisiones: [aprueba] }, { antes: (op, _, __, que) => { if (op === 'leerIssue') leidos.add(que); } }).atender();
    expect([...leidos]).toEqual(['345']);
  });

  test.each(['factory:implementar', 'factory:en-revision', CAMBIOS, 'factory:bloqueada', 'factory:en-pausa'])('una persona puede aprobar con la tarea en %s', async estado => {
    const f = falso({ etiquetas: [estado], revisiones: [aprueba] });
    expect(await f.atender()).toMatchObject({ conclusion: 'success', registro: { estado } });
  });
});

describe('quién aprueba', () => {
  test('no lee ninguna configuración de la rama', async () => {
    const leidos = new Set<string>();
    await falso({ revisiones: [aprueba], rama: { [APROBADORAS]: 'luis' } }, { antes: (op, _, __, que) => { if (op === 'leerArchivo') leidos.add(que); } }).atender();
    expect([...leidos].toSorted()).toEqual([`refs/heads/main:${APROBADORAS}`, `refs/heads/main:${CONFIG}`]);
  });

  test.each([
    ['no está en la lista', { revisiones: [revision('APPROVED', { autor: 'luis' })], permisos: { luis: 'admin' } }],
    ['ya no tiene permiso de escritura', { revisiones: [aprueba], permisos: { ana: 'read' } }], ['ya no es colaboradora', { revisiones: [aprueba], permisos: {} }],
    ['es la aplicación', { revisiones: [revision('APPROVED', { autor: APP })] }],
  ] as [string, Partial<Estado>][])('si %s, no cuenta', async (_, p) => {
    const f = falso(p);
    await f.atender();
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });

  test('quien perdió el permiso tampoco puede pedir cambios', async () => {
    const f = falso({ revisiones: [pide, revision('APPROVED', { autor: 'eva' })], permisos: { eva: 'write' } });
    expect((await f.atender()).conclusion).toBe('success');
  });

  test('da igual cómo se escriba el login', async () => {
    const f = falso({ revisiones: [revision('APPROVED', { autor: 'ANA' })], main: { ...falso().e.main, [APROBADORAS]: 'Ana' } });
    expect((await f.atender()).conclusion).toBe('success');
  });

  test('solo pregunta el permiso de las aprobadoras que revisaron', async () => {
    const preguntados: string[] = [];
    await falso({ revisiones: [aprueba, revision('APPROVED', { autor: 'luis' })] }, { antes: (op, _, __, que) => { if (op === 'leerPermiso') preguntados.push(que); } }).atender();
    expect([...new Set(preguntados)]).toEqual(['ana']);
  });
});

// GitHub pasa a la cabeza nueva una aprobación ya enviada, aunque quien aprobó no la haya visto.
describe('una revisión que GitHub reancló a la cabeza', () => {
  const subida = { sha: SHA, fecha: '2026-01-02T00:00:01Z' };
  test.each([false, true])('una aprobación enviada antes de subir la cabeza no pasa, con la delegada en %s', async delegada => {
    const f = falso({ revisiones: [aprueba], subida, estados: [] });
    expect(await f.atender({ delegada })).toMatchObject({ conclusion: 'pending', registro: null });
    expect(f.llamadas).toEqual(['factory/aprobacion pending', 'factory/clasificador success']);
  });
  // Es lo que dejó GitHub en vivo: el commit es el nuevo y solo la fecha del cambio la delata.
  test('una que cambió después de enviarse no pasa, aunque se enviara después de subir', async () => {
    const f = falso({ revisiones: [aprueba], fechas: { 1: { creada: aprueba.fecha, cambiada: '2026-01-02T00:01:12Z' } } });
    expect((await f.atender()).conclusion).toBe('pending');
    expect(f.ultimo('factory/aprobacion')!.resumen).toContain('Vuelve a aprobar');
  });
  test('una que consta cambiada un segundo después de enviarse pasa', async () =>
    expect((await falso({ revisiones: [aprueba], fechas: { 1: { creada: aprueba.fecha, cambiada: '2026-01-02T00:00:01Z' } } }).atender()).conclusion).toBe('success'));
  test('una que se empezó antes de subir la cabeza no pasa', async () => {
    const f = falso({ revisiones: [aprueba], fechas: { 1: { creada: '2026-01-01T11:00:00Z', cambiada: aprueba.fecha } } });
    expect((await f.atender()).conclusion).toBe('pending');
  });
  test('de una sola que no valga, la buena de otra persona sí pasa', async () => {
    const f = falso({ revisiones: [aprueba, revision('APPROVED', { autor: 'eva' })], fechas: { 1: { creada: aprueba.fecha, cambiada: '2026-01-02T00:01:12Z' } } });
    expect((await f.atender()).conclusion).toBe('success');
    expect(f.ultimo('factory/aprobacion')!.resumen).not.toContain('Vuelve a aprobar');
  });
  test('sin ninguna aprobación, no pide que se vuelva a aprobar', async () => {
    const f = falso();
    await f.atender();
    expect(f.ultimo('factory/aprobacion')!.resumen).not.toContain('Vuelve a aprobar');
  });
  test('si la de otro commit es la única, tampoco', async () => {
    const f = falso({ revisiones: [revision('APPROVED', { sha: OTRO })] });
    await f.atender();
    expect(f.ultimo('factory/aprobacion')!.resumen).not.toContain('Vuelve a aprobar');
  });
  // Leídas al revés, una subida de antes podría juntarse con unas revisiones que GitHub ya movió.
  test('lee las revisiones, después sus fechas y al final cuándo se subió la cabeza', async () => {
    const orden: string[] = [];
    await falso({ revisiones: [aprueba] }, { antes: op => { if (['leerRevisiones', 'leerFechasRevisiones', 'leerUltimaSubida'].includes(op)) orden.push(op); } }).atender();
    expect(orden).toEqual(['leerRevisiones', 'leerFechasRevisiones', 'leerUltimaSubida', 'leerRevisiones', 'leerFechasRevisiones', 'leerUltimaSubida']);
  });
  test.each([
    ['se volvió a subir el commit que rechazó', { sha: SHA, fecha: '2026-01-09T00:00:00Z' }], ['no se sabe cuándo se subió', null],
  ])('una petición atendida sobre la cabeza frena la delegada aunque %s', async (_, s) => {
    const vuelta: Comentario = { autor: APP, fecha: '2026-01-02T00:05:01Z', cuerpo: comentarioTransicion({ de: ESPERANDO, a: CAMBIOS, origen: 'persona', motivo: '' }) };
    const f = falso({ revisiones: [pide], subida: s, comentarios: [vuelta], puestas: [{ fecha: '2026-01-02T00:05:00Z', actor: APP }] });
    await f.atender({ delegada: true });
    expect(f.llamadas).not.toContain('factory/aprobacion success');
    expect(f.e.etiquetas).toEqual([ESPERANDO]);
  });
  test('la del mismo segundo tampoco', async () => {
    const f = falso({ revisiones: [aprueba], subida: { sha: SHA, fecha: aprueba.fecha } });
    expect((await f.atender()).conclusion).toBe('pending');
  });
  test('una posterior sí', async () =>
    expect((await falso({ revisiones: [revision('APPROVED', { fecha: '2026-01-02T00:01:02Z' })], subida }).atender()).conclusion).toBe('success'));
  test('en el minuto siguiente, no', async () =>
    expect((await falso({ revisiones: [revision('APPROVED', { fecha: '2026-01-02T00:00:30Z' })], subida }).atender()).conclusion).toBe('pending'));
  test('si la que no vale es de quien no es aprobadora, no pide que se vuelva a aprobar', async () => {
    const f = falso({ revisiones: [revision('APPROVED', { autor: 'luis' })], subida });
    await f.atender();
    expect(f.ultimo('factory/aprobacion')!.resumen).not.toContain('Vuelve a aprobar');
  });
  test.each([['no se sabe cuándo se subió', null], ['lo último que consta es otro commit', { sha: OTRO, fecha: '2026-01-01T00:00:00Z' }], ['su fecha no se entiende', { sha: SHA, fecha: '' }]])(
    'si %s, no pasa', async (_, s) => {
      const f = falso({ revisiones: [aprueba], subida: s });
      expect((await f.atender()).conclusion).toBe('pending');
      expect(f.llamadas).not.toContain('factory/aprobacion success');
    });
  test('si se sube otra vez el mismo commit entre las dos lecturas, no llega a pasar', async () => {
    const f = falso({ revisiones: [aprueba] }, { despues: (op, n, e) => { if (op === 'check' && n === 1) e.subida = subida; } });
    await f.atender();
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });
  test('una petición reanclada no se pierde, y se atiende una vez', async () => {
    const f = falso({ revisiones: [pide], subida });
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS, datos: { cambiosPedidosPor: 'ana' } });
    f.e.etiquetas = [ESPERANDO];
    await f.atender();
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toHaveLength(1);
  });
  test('también en las actualizaciones del despachador', async () => {
    const preguntadas = new Set<string>();
    const f = falso({ prs: [unPr({ rama: DESPACHADOR })], archivos: [{ ruta: '.github/workflows/factory.yml', adiciones: 2, eliminaciones: 2 }], revisiones: [aprueba], subida,
      main: { ...falso().e.main, '.github/workflows/factory.yml': `uses: x/.github/workflows/despachador.yml@${OTRO}\nversion_factory: ${OTRO}\n` },
      rama: { '.github/workflows/factory.yml': `uses: x/.github/workflows/despachador.yml@0a1b2c3${'d'.repeat(33)}\nversion_factory: 0a1b2c3${'d'.repeat(33)}\n` } },
    { antes: (op, _, __, que) => { if (op === 'leerUltimaSubida') preguntadas.add(que); } });
    expect((await f.atender()).conclusion).toBe('pending');
    expect([...preguntadas]).toEqual([DESPACHADOR]);
  });
});

// Al subir otro commit, el success del anterior se queda en él: un force-push que volviera lo encontraría puesto.
describe('el commit anterior de la rama', () => {
  const ANTERIOR = 'c'.repeat(40);
  const con = (p: Partial<Estado> = {}, g: Ganchos = {}, conclusion: string | null = 'success') => {
    const previo: CheckRun = { id: 500, nombre: 'factory/aprobacion', app: APP_ID, suite: 9, estado: conclusion === null ? 'in_progress' : 'completed', conclusion, titulo: 't' };
    const f = falso({ revisiones: [], ...p }, g);
    const leer = f.cliente.leerChecks;
    f.cliente.leerChecks = async sha => (sha === ANTERIOR ? [previo] : leer(sha));
    return f;
  };
  const enAnterior = (f: ReturnType<typeof falso>) => f.e.publicados.filter(c => c.sha === ANTERIOR).map(c => [c.nombre, c.conclusion]);

  test('si tenía un success, lo tapa antes de nada', async () => {
    const f = con();
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([['factory/aprobacion', 'pending']]);
    expect(f.e.publicados[0].sha).toBe(ANTERIOR);
    expect(f.e.publicados.slice(1).map(c => c.sha)).toEqual([SHA, SHA]);
  });
  test.each([[null], ['failure']])('si tenía %j, no lo toca', async conclusion => {
    const f = con({}, {}, conclusion);
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([]);
  });
  test('si ya se fusionó, no lo toca', async () => {
    const f = con();
    f.cliente.estaFusionado = async sha => sha === ANTERIOR;
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([]);
  });
  test.each(['', SHA, 'main', '0'.repeat(40)])('con %j no hay anterior', async anterior => {
    const puesto: CheckRun = { id: 500, nombre: 'factory/aprobacion', app: APP_ID, suite: 9, estado: 'completed', conclusion: 'success', titulo: 't' };
    const leidos = new Set<string>();
    const f = con({ revisiones: [aprueba], checks: [...falso().e.checks, puesto] });
    const leer = f.cliente.leerChecks;
    f.cliente.leerChecks = async sha => { leidos.add(sha); return leer(sha); };
    expect((await f.atender({ anterior })).conclusion).toBe('success');
    expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/aprobacion success']);
    expect([...leidos]).toEqual([SHA]);
  });
  test('si ya no se sabe si se fusionó, lo tapa', async () => {
    const f = con({}, { antes: op => { if (op === 'estaFusionado') error(); } });
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([['factory/aprobacion', 'pending']]);
  });
  // Un run atrasado o relanzado: la rama ya volvió a ese commit, o es la cabeza de otro PR.
  test.each([['la cabeza de este PR', unPr({ sha: ANTERIOR })], ['la de otro', unPr({ numero: 13, rama: 'factory/tarea-8', sha: ANTERIOR })]])('si es %s, no lo toca', async (_, otro) => {
    const f = con({ prs: [unPr({ numero: 14 }), otro] });
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([]);
  });
  // Si no, cualquiera evitaría que se tapara abriendo un PR con él.
  test('si lo tiene el PR de un fork, lo tapa igual', async () => {
    const f = con({ prs: [unPr(), unPr({ numero: 13, repo: 'x/b', sha: ANTERIOR })] });
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([['factory/aprobacion', 'pending']]);
  });
  test('el nombre del repositorio no distingue mayúsculas', async () => {
    const f = con({ prs: [unPr(), unPr({ numero: 13, repo: 'A/B', sha: ANTERIOR })] });
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([]);
  });
  test.each([1, 2, 3, 4])('si falla %i veces, insiste', async fallos => {
    let restantes = fallos;
    const f = con({}, { antes: op => { if (op === 'check' && restantes-- > 0) error(); } });
    await f.atender({ anterior: ANTERIOR });
    expect(enAnterior(f)).toEqual([['factory/aprobacion', 'pending']]);
    expect(f.esperas).toHaveLength(fallos);
  });
  // Lo de la cabeza no espera a que se arregle.
  test('si no hay manera, evalúa la cabeza igual y termina mal', async () => {
    const f = con({ revisiones: [pide] });
    const publicar = f.cliente.publicarCheck;
    f.cliente.publicarCheck = async c => (c.sha === ANTERIOR ? error() : publicar(c));
    await expect(f.atender({ anterior: ANTERIOR })).rejects.toThrow('GitHub no responde');
    expect(f.e.publicados.map(c => [c.sha, c.nombre, c.titulo])).toEqual([[SHA, 'factory/aprobacion', 'Cambios pedidos'], [SHA, 'factory/clasificador', 'Riesgo bajo']]);
    expect(f.e.etiquetas).toEqual([CAMBIOS]);
  });
  test('lo mira antes de leer nada del PR, por si luego falla', async () => {
    const f = con({}, { antes: (op, _, e) => { if (op === 'leerPr') { expect(e.publicados.map(c => c.sha)).toEqual([ANTERIOR]); error(); } } });
    await expect(f.atender({ anterior: ANTERIOR })).rejects.toThrow();
    expect(enAnterior(f)).toEqual([['factory/aprobacion', 'pending']]);
  });
});

describe('si cambia la base del PR', () => {
  test('una aprobación anterior ya no vale: el diff era otro', async () => {
    const f = falso({ revisiones: [aprueba], cambiosBase: ['2026-01-02T00:00:01Z'] });
    await f.atender();
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });
  test('una posterior sí', async () => expect((await falso({ revisiones: [aprueba], cambiosBase: ['2026-01-01T00:00:00Z'] }).atender()).conclusion).toBe('success'));
});

test('el resumen de la aprobación no lleva nada de las revisiones', async () => {
  const f = falso({ revisiones: [aprueba] });
  await f.atender();
  expect(f.ultimo('factory/aprobacion')!.resumen).toBe('Resultado: lo aprobó una persona.');
});

describe('la configuración de main', () => {
  const sin = (...rutas: string[]) => Object.fromEntries(Object.entries(falso().e.main).filter(([r]) => !rutas.includes(r)));
  test.each([
    ['falta config.json', sin(CONFIG)], ['config.json no se entiende', { ...falso().e.main, [CONFIG]: '{' }], ['config.json no tiene máximo', { ...falso().e.main, [CONFIG]: '{"rutasSensibles":[]}' }],
    ['falta aprobadoras.txt', sin(APROBADORAS)], ['aprobadoras.txt está vacío', { ...falso().e.main, [APROBADORAS]: '' }],
    ['solo tiene comentarios', { ...falso().e.main, [APROBADORAS]: '# ana\n' }], ['tiene la aplicación', { ...falso().e.main, [APROBADORAS]: `ana\n${APP}\n` }],
    ['faltan los dos', {}],
  ] as [string, Record<string, string>][])('si %s, no aprueba nadie: ni una persona ni la aprobación delegada', async (_, main) => {
    const f = falso({ main, revisiones: [aprueba] });
    expect(await f.atender({ delegada: true })).toMatchObject({ pr: 12, conclusion: 'failure', registro: null });
    expect(f.aprobacion()).toBe('failure');
    expect(f.clasificador()).toBe('failure');
    expect(f.llamadas[0]).toBe('factory/aprobacion failure');
    // Sin lista no hay a quién hacer caso.
    const g = falso({ main, revisiones: [pide] });
    await g.atender();
    expect(g.e.etiquetas).toEqual([ESPERANDO]);
  });
});

describe('la plantilla del proyecto', () => {
  const conPlantilla = (plantilla: string) => ({ ...falso().e.main, [CONFIG]: JSON.stringify({ plantilla, rutasSensibles: [], maxLineasDiff: 10 }) });

  test('en web-servidor no se delega sin vista-previa ni migraciones', async () => {
    for (const falta of [['vista-previa', 'migraciones'], ['vista-previa'], ['migraciones']]) {
      const checks = [...falso().e.checks, ...['vista-previa', 'migraciones'].filter(c => !falta.includes(c)).map((c, i) => verde(c, 10 + i))];
      const f = falso({ main: conPlantilla('web-servidor'), checks });
      expect((await f.atender({ delegada: true })).conclusion).toBe('pending');
      expect(f.llamadas).not.toContain('factory/aprobacion success');
    }
  });

  test('en web-servidor se delega con los dos en verde', async () => {
    const checks = [...falso().e.checks, verde('vista-previa', 10), verde('migraciones', 11)];
    const f = falso({ main: conPlantilla('web-servidor'), checks });
    expect(await f.atender({ delegada: true })).toMatchObject({ conclusion: 'success', registro: { datos: { via: 'delegada' } } });
  });

  test('una plantilla desconocida en config.json impide aprobar', async () => {
    const f = falso({ main: conPlantilla('../otra'), revisiones: [aprueba] });
    expect(await f.atender({ delegada: true })).toMatchObject({ pr: 12, conclusion: 'failure', registro: null });
    expect([f.aprobacion(), f.clasificador()]).toEqual(['failure', 'failure']);
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });
});

describe('el diff', () => {
  test.each([
    ['faltan archivos', { total: 2 }], ['sobran archivos', { total: 0 }], ['no hay archivos', { total: 0, archivos: [] }],
    ['son tantos que la API no los da todos', { total: 3000, archivos: Array.from({ length: 3000 }, (_, i) => ({ ruta: `x${i}`, adiciones: 0, eliminaciones: 0 })) }],
    ['no se entienden las líneas', { archivos: [{ ruta: 'a', adiciones: NaN, eliminaciones: 0 }] }],
  ] as [string, Partial<Estado>][])('si %s, falla cerrado', async (_, p) => {
    const f = falso({ ...p, revisiones: [aprueba] });
    expect(await f.atender({ delegada: true })).toMatchObject({ conclusion: 'failure', registro: null });
    expect([f.aprobacion(), f.clasificador()]).toEqual(['failure', 'failure']);
    expect(f.llamadas).toEqual(['factory/aprobacion failure', 'factory/clasificador failure']);
  });

  test('son los de ese PR', async () => {
    const de = new Set<string>();
    await falso({ revisiones: [aprueba] }, { antes: (op, _, __, que) => { if (['leerArchivosPr', 'leerRevisiones', 'leerPr'].includes(op)) de.add(que); } }).atender();
    expect([...de]).toEqual(['12']);
  });
});

describe('la aprobación delegada', () => {
  const con = async (p: Partial<Estado> = {}, o = {}) => {
    const f = falso(p);
    const r = await f.atender({ delegada: true, ...o });
    return { ...r, pasa: f.aprobacion() === 'success' };
  };

  test('con todo en verde pasa, y queda como delegada', async () =>
    expect(await con()).toMatchObject({ pasa: true, registro: { datos: { riesgo: 'bajo', via: 'delegada', cambiosPedidosPor: null } } }));
  test('desactivada no pasa', async () => expect((await con({}, { delegada: false })).pasa).toBe(false));

  test.each([[], [veredicto('failure')], [veredicto('pending')], [veredicto('error')]].map(e => [e]))('sin un veredicto favorable no pasa', async estados =>
    expect((await con({ estados })).pasa).toBe(false));
  test.each(['github-actions[bot]', 'ana'])('con un veredicto que publicó %s no pasa', async autor => expect((await con({ estados: [{ ...veredicto(), autor }] })).pasa).toBe(false));

  // Con la factory apagada, devolver a revisión un commit aprobado no retira su success.
  test.each(['factory:en-revision', 'factory:implementar', CAMBIOS, 'factory:bloqueada', 'factory:en-pausa', 'factory:pendiente', 'factory:fusionada'])(
    'con la tarea en %s no pasa, aunque el commit tenga el success del revisor', async estado => expect((await con({ etiquetas: [estado] })).pasa).toBe(false));

  test.each(['tipos', 'lint', 'tests', 'e2e', 'estatico', 'secretos'])('sin %s no pasa', async nombre => {
    const checks = falso().e.checks;
    expect((await con({ checks: checks.filter(c => c.nombre !== nombre) })).pasa).toBe(false);
    for (const cambio of [{ conclusion: 'failure' }, { conclusion: 'skipped' }, { conclusion: 'neutral' }, { conclusion: 'cancelled' }, { estado: 'in_progress', conclusion: null }, { app: APP_ID }, { app: 1 }]) {
      expect((await con({ checks: checks.map(c => (c.nombre === nombre ? { ...c, ...cambio } : c)) })).pasa).toBe(false);
    }
  });

  test('con riesgo alto no pasa', async () => expect((await con({ archivos: [{ ruta: 'package.json', adiciones: 1, eliminaciones: 0 }] })).pasa).toBe(false));
  test('si una persona pide cambios no pasa', async () => expect((await con({ revisiones: [pide] })).pasa).toBe(false));
});

describe('lo que cambia a mitad', () => {
  // La fusión automática no espera: antes del success se vuelve a mirar todo.
  const trasClasificar = (cambio: (e: Estado) => void): Ganchos =>
    ({ despues: (op, n, e) => { if (op === 'check' && n === 1) cambio(e); } });
  const aprobado = { revisiones: [aprueba] };

  test.each([
    ['piden cambios', e => { e.revisiones.push(revision('CHANGES_REQUESTED', { fecha: '2026-01-02T00:00:05Z' })); }],
    ['se descarta la aprobación', e => { e.revisiones = [revision('DISMISSED')]; }],
    ['quien aprobó pierde el permiso', e => { e.permisos = {}; }],
    ['quien aprobó sale de la lista', e => { e.main[APROBADORAS] = 'eva'; }],
    ['la lista deja de entenderse', e => { e.main[APROBADORAS] = ''; }],
    ['la configuración deja de entenderse', e => { e.main[CONFIG] = ''; }],
    ['el máximo baja', e => { e.main[CONFIG] = '{"rutasSensibles":[],"maxLineasDiff":1}'; }],
    ['el issue se cierra', e => { e.issue = { abierto: false }; }],
    ['aparece otro PR con el mismo commit', e => { e.prs.push(unPr({ numero: 13, rama: 'x' })); }],
  ] as [string, (e: Estado) => void][])('si %s, no llega a haber un success', async (_, cambio) => {
    const f = falso(aprobado, trasClasificar(cambio));
    expect((await f.atender()).conclusion).not.toBe('success');
    expect(f.llamadas).not.toContain('factory/aprobacion success');
    expect(f.aprobacion()).not.toBe('success');
    expect(f.aprobacion()).not.toBeNull();
  });

  test.each([
    ['se sube un commit', e => { e.sha = OTRO; e.prs = [unPr({ sha: OTRO })]; }], ['se cierra el PR', e => { e.abierto = false; e.prs = []; }],
    ['se sube un commit y la lista de PR aún no lo dice', e => { e.sha = OTRO; }], ['se cierra y la lista aún no lo dice', e => { e.abierto = false; }],
    ['cambia de base', e => { e.base = 'otra'; }],
  ] as [string, (e: Estado) => void][])('si %s, no publica la aprobación', async (_, cambio) => {
    const f = falso(aprobado, trasClasificar(cambio));
    expect(await f.atender()).toMatchObject({ conclusion: null, registro: null });
    expect(f.llamadas).toEqual(['factory/clasificador success']);
  });

  test.each([
    ['el revisor retira su veredicto', e => { e.estados.push({ id: 2, contexto: 'factory/revisor', estado: 'pending', autor: APP }); }],
    ['la tarea vuelve a revisión', e => { e.etiquetas = ['factory:en-revision']; }], ['se relanza un check', e => { e.checks.push({ ...verde('tests', 500), estado: 'queued', conclusion: null }); }],
    ['el riesgo sube', e => { e.main[CONFIG] = '{"rutasSensibles":["src/**"],"maxLineasDiff":10}'; }],
  ] as [string, (e: Estado) => void][])('con aprobación delegada, si %s, no llega a haber un success', async (_, cambio) => {
    const f = falso({}, trasClasificar(cambio));
    await f.atender({ delegada: true });
    expect(f.llamadas).not.toContain('factory/aprobacion success');
    expect(f.aprobacion()).toBe('pending');
  });

  // El diff y las revisiones se leen en varias peticiones: si la cabeza cambia entre ellas, no son del mismo commit.
  test.each(['leerFechasRevisiones', 'leerUltimaSubida', 'leerArchivosPr', 'leerRevisiones', 'leerChecks', 'leerEstados', 'leerIssue', 'leerArchivo'] as Operacion[])('si la cabeza cambia al hacer %s, no publica nada', async cual => {
    const f = falso(aprobado, { antes: (op, n, e) => { if (op === cual && n === 1) e.sha = OTRO; } });
    expect(await f.atender()).toMatchObject({ conclusion: null });
    expect(f.llamadas).toEqual([]);
  });

  test('si cambia el riesgo pero sigue aprobado, el clasificador lo dice antes de aprobar', async () => {
    const f = falso(aprobado, trasClasificar(e => { e.main[CONFIG] = '{"rutasSensibles":["src/**"],"maxLineasDiff":10}'; }));
    expect((await f.atender()).registro!.datos.riesgo).toBe('alto');
    expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/clasificador success', 'factory/aprobacion success']);
    expect(f.ultimo('factory/clasificador')!.titulo).toBe('Riesgo alto');
  });
});

describe('un success de antes', () => {
  // GitHub se queda con el más nuevo: comprobado en el experimento del 2026-12-01.
  const previo: CheckRun = { id: 500, nombre: 'factory/aprobacion', app: APP_ID, suite: 9, estado: 'completed', conclusion: 'success', titulo: 'Aprobado por una persona' };
  const conPrevio = () => [...falso().e.checks, previo];

  test.each([
    ['ya no hay aprobación', { revisiones: [] }], ['se descartó', { revisiones: [revision('DISMISSED')] }], ['piden cambios', { revisiones: [pide] }],
    ['el PR no lo abrió la aplicación', { prs: [unPr({ autor: 'eva' })], revisiones: [aprueba] }], ['el commit está en dos PR', { prs: [unPr(), unPr({ numero: 13 })], revisiones: [aprueba] }],
    ['el issue no es una tarea', { issue: { esPr: true }, revisiones: [aprueba] }], ['ya no hay ningún PR abierto', { prs: [], revisiones: [aprueba] }],
    ['el PR va a otra base', { prs: [unPr({ base: 'otra' })], revisiones: [aprueba] }], ['el PR se cerró y la lista aún no lo dice', { abierto: false, revisiones: [aprueba] }],
    ['la cabeza es otra y la lista aún no lo dice', { sha: OTRO, revisiones: [aprueba] }], ['el diff no se puede saber', { total: 9, revisiones: [aprueba] }],
    ['la lista no se entiende', { main: {}, revisiones: [aprueba] }],
  ] as [string, Partial<Estado>][])('si %s, lo primero que se publica es otro check que lo tapa', async (_, p) => {
    const f = falso({ ...p, checks: conPrevio() });
    await f.atender();
    expect(f.llamadas[0]).toMatch(/^factory\/aprobacion (pending|failure)$/);
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });

  test('si ya está tapado, no se publica nada más', async () => {
    const tapado: CheckRun = { ...previo, id: 501, estado: 'in_progress', conclusion: null };
    const f = falso({ prs: [], checks: [...conPrevio(), tapado] });
    expect(await f.atender()).toMatchObject({ pr: null, conclusion: null, registro: null });
    expect(f.llamadas).toEqual([]);
  });

  // Ya no hay nada que frenar, y el aviso sería falso.
  test('si el PR ya se fusionó, se deja como está', async () => {
    const f = falso({ prs: [], checks: conPrevio(), fusionado: true });
    await f.atender();
    expect(f.llamadas).toEqual([]);
  });

  // Un corte de un momento, en un evento cualquiera, no puede retirar una aprobación buena.
  test('si una lectura falla una vez, se vuelve a leer todo', async () => {
    for (const cual of ['listarPrAbiertos', 'leerPr', 'leerRevisiones', 'leerArchivo'] as Operacion[]) {
      const f = falso({ revisiones: [aprueba], checks: conPrevio() }, { antes: (op, n) => { if (op === cual && n === 1) error(); } });
      expect((await f.atender()).conclusion).toBe('success');
      expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/aprobacion success']);
      expect(f.esperas).toHaveLength(1);
    }
  });
  test('también después de publicar el clasificador', async () => {
    const f = falso({ revisiones: [aprueba], checks: conPrevio() }, { antes: (op, n) => { if (op === 'leerRevisiones' && n === 2) error(); } });
    expect((await f.atender()).conclusion).toBe('success');
    expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/aprobacion success']);
  });
  test('y si falla otra vez, se tapa sin esperar más', async () => {
    const f = falso({ revisiones: [aprueba], checks: conPrevio() }, { antes: op => { if (op === 'leerRevisiones') error(); } });
    await expect(f.atender()).rejects.toThrow();
    expect(f.veces.leerRevisiones).toBe(2);
    expect(f.llamadas).toEqual(['factory/aprobacion pending']);
  });

  test('si el de antes es de otra aplicación, no hay nada que tapar', async () => {
    const f = falso({ prs: [], checks: [...falso().e.checks, { ...previo, app: 1 }] });
    await f.atender();
    expect(f.llamadas).toEqual([]);
  });

  test('si se cierra el PR entre las dos lecturas, también se tapa', async () => {
    const f = falso({ revisiones: [aprueba], checks: conPrevio() }, { despues: (op, n, e) => { if (op === 'check' && n === 1) e.prs = []; } });
    await f.atender();
    expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/aprobacion pending']);
  });

  test.each(['leerFechasRevisiones', 'leerUltimaSubida', 'vecesPuesta', 'leerCambiosBase', 'listarPrAbiertos', 'leerPr', 'leerArchivosPr', 'leerRevisiones', 'leerPermiso', 'leerIssue', 'leerChecks', 'leerEstados', 'leerArchivo', 'leerComentarios'] as Operacion[])(
    'si falla %s, lo tapa y termina mal', async cual => {
      const f = falso({ revisiones: [aprueba], checks: conPrevio() }, { antes: op => { if (op === cual) error(); } });
      await expect(f.atender()).rejects.toThrow('GitHub no responde');
      expect(f.llamadas).toEqual(['factory/aprobacion pending']);
      expect(f.ultimo('factory/aprobacion')).toMatchObject({ sha: SHA, titulo: 'La puerta no pudo terminar' });
    });
});

describe('si falla al escribir', () => {
  test('el clasificador: no se aprueba', async () => {
    const f = falso({ revisiones: [aprueba] }, { antes: (op, _, __, que) => { if (op === 'check' && que === 'factory/clasificador') error(); } });
    await expect(f.atender()).rejects.toThrow('GitHub no responde');
    expect(f.llamadas).toEqual(['factory/aprobacion pending']);
  });

  test('la segunda lectura: no se aprueba', async () => {
    const f = falso({ revisiones: [aprueba] }, { antes: (op, n) => { if (op === 'leerRevisiones' && n >= 2) error(); } });
    await expect(f.atender()).rejects.toThrow();
    expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/aprobacion pending']);
  });

  test('la respuesta de la aprobación no llega: se retira, por si no era lo que se pensaba', async () => {
    const f = falso({ revisiones: [aprueba] }, { despues: (op, n) => { if (op === 'check' && n === 2) error(); } });
    await expect(f.atender()).rejects.toThrow();
    expect(f.llamadas.at(-1)).toBe('factory/aprobacion pending');
  });

  test.each([1, 2, 3, 4])('retirarla se intenta varias veces: falla %i', async fallos => {
    let restantes = fallos + 1;
    const f = falso({}, { antes: (op, _, __, que) => { if (op === 'check' && que === 'factory/aprobacion' && restantes-- > 0) error(); } });
    await expect(f.atender()).rejects.toThrow();
    expect(f.aprobacion()).toBe('pending');
  });

  // Seguidas, las cogería todas el mismo corte de GitHub.
  test('entre intento e intento espera cada vez más', async () => {
    const f = falso({}, { antes: op => { if (op === 'check') error(); } });
    await expect(f.atender()).rejects.toThrow();
    expect(f.esperas.length).toBeGreaterThanOrEqual(4);
    expect(f.esperas.every((ms, i) => ms >= 1000 && (i === 0 || ms > f.esperas[i - 1]))).toBe(true);
    expect(f.esperas.reduce((a, b) => a + b)).toBeGreaterThan(20_000);
    expect(f.esperas.reduce((a, b) => a + b)).toBeLessThan(120_000);
  });

  test('si no hay manera, termina mal con el primer error', async () => {
    const f = falso({}, { antes: op => { if (op === 'check') error(); if (op === 'leerIssue') throw new Error('el primero'); } });
    await expect(f.atender()).rejects.toThrow('el primero');
    expect(f.llamadas).toEqual([]);
  });
});

describe('pedir cambios', () => {
  const conPeticion = { revisiones: [pide] };

  test('la tarea pasa a cambios pedidos, a petición de una persona', async () => {
    const f = falso(conPeticion);
    expect(await f.atender()).toEqual({
      pr: 12, conclusion: 'pending', motivo: 'una persona pidió cambios',
      registro: { issue: 7, estado: CAMBIOS, datos: { riesgo: 'bajo', via: null, cambiosPedidosPor: 'ana' } },
    });
    expect(f.llamadas).toEqual(['factory/aprobacion pending', 'factory/clasificador success', `etiquetas 7 ${CAMBIOS}`, 'comentar 7']);
    expect(f.transicion()).toEqual({ de: ESPERANDO, a: CAMBIOS, origen: 'persona' });
    expect(f.e.etiquetas).toEqual([CAMBIOS]);
  });

  test('no cuenta como ronda automática', async () => {
    const f = falso(conPeticion);
    await f.atender();
    expect(contarRondasAutomaticas(f.e.comentarios, APP)).toBe(0);
  });

  test('el motivo es fijo y nombra el PR', async () => {
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { autor: 'ana' })] });
    await f.atender();
    expect(f.e.comentarios[0].cuerpo).toContain('Motivo: una persona pidió cambios en el PR #12');
    expect(f.e.comentarios[0].cuerpo).not.toMatch(/\bana\b/);
  });

  // Cada vez que se pone la etiqueta arranca un implementador.
  test('repetirla no lanza otro implementador', async () => {
    const f = falso(conPeticion);
    await f.atender();
    expect((await f.atender()).registro).toBeNull();
    expect((await f.atender()).registro).toBeNull();
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toHaveLength(1);
  });

  test('si una persona devuelve la tarea a esperar aprobación, la misma petición no vuelve a contar', async () => {
    const f = falso(conPeticion);
    await f.atender();
    f.e.etiquetas = [ESPERANDO];
    const r = await f.atender();
    expect(r).toMatchObject({ conclusion: 'pending', registro: null });
    expect(f.e.etiquetas).toEqual([ESPERANDO]);
  });

  test('otra petición posterior sí', async () => {
    const f = falso(conPeticion);
    await f.atender();
    f.e.etiquetas = [ESPERANDO];
    f.e.revisiones.push(revision('CHANGES_REQUESTED', { fecha: '2026-01-04T00:00:00Z' }));
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
    expect(f.e.etiquetas).toEqual([CAMBIOS]);
  });

  test('de dos personas a la vez sale un solo cambio de estado', async () => {
    const f = falso({ revisiones: [pide, revision('CHANGES_REQUESTED', { autor: 'eva', fecha: '2026-01-02T00:00:01Z' })] });
    expect((await f.atender()).registro!.datos.cambiosPedidosPor).toBe('eva');
    await f.atender();
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toHaveLength(1);
  });

  test.each(['factory:implementar', 'factory:en-revision', CAMBIOS, 'factory:bloqueada', 'factory:en-pausa', 'factory:pendiente', 'factory:fusionada'])(
    'con la tarea en %s no la toca', async estado => {
      const f = falso({ ...conPeticion, etiquetas: [estado] });
      expect((await f.atender()).conclusion).toBe('pending');
      expect(f.e.etiquetas).toEqual([estado]);
      expect(f.e.comentarios).toEqual([]);
    });

  test.each([
    ['descartada', [revision('DISMISSED')]], ['de quien no es aprobadora', [revision('CHANGES_REQUESTED', { autor: 'luis' })]],
    ['retirada con una aprobación', [pide, revision('APPROVED', { fecha: '2026-01-02T01:00:00Z' })]], ['que solo es un comentario', [revision('COMMENTED')]],
  ])('una %s no la toca', async (_, revisiones) => {
    const f = falso({ revisiones });
    await f.atender();
    expect(f.e.etiquetas).toEqual([ESPERANDO]);
  });

  // Por ejemplo, alguien puso la rama al día antes de que la puerta llegara a verla.
  test('una sobre un commit anterior que nadie atendió tampoco se pierde, y solo cuenta una vez', async () => {
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO })] });
    expect(await f.atender()).toMatchObject({ conclusion: 'pending', registro: { estado: CAMBIOS, datos: { cambiosPedidosPor: 'ana' } } });
    expect(f.e.etiquetas).toEqual([CAMBIOS]);
    f.e.etiquetas = [ESPERANDO];
    expect((await f.atender()).registro).toBeNull();
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toHaveLength(1);
  });

  test('y frena la aprobación delegada, también fuera de esperar aprobación', async () => {
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO })] });
    await f.atender({ delegada: true });
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });

  test('si otra aprobadora aprueba la cabeza, se fusiona: la tarea no vuelve atrás, pero consta', async () => {
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO }), revision('APPROVED', { autor: 'eva' })] });
    expect(await f.atender()).toMatchObject({ conclusion: 'success', registro: { estado: ESPERANDO, datos: { via: 'humana', cambiosPedidosPor: 'ana' } } });
    expect(f.e.etiquetas).toEqual([ESPERANDO]);
  });

  test('sin una petición, aunque otra ya se atendiera, no la toca', async () => {
    const f = falso();
    await f.atender();
    expect(f.llamadas).toEqual(['factory/aprobacion pending', 'factory/clasificador success']);
  });

  test('un PR que excede el máximo también puede volver al implementador', async () => {
    const f = falso({ ...conPeticion, archivos: [{ ruta: 'src/a.ts', adiciones: 11, eliminaciones: 0 }] });
    await f.atender();
    expect(f.aprobacion()).toBe('failure');
    expect(f.e.etiquetas).toEqual([CAMBIOS]);
  });

  // Los checks ya están puestos: se vuelve a mirar antes de lanzar un implementador.
  test.each([
    ['se retira la petición', e => { e.revisiones.push(revision('APPROVED', { fecha: '2026-01-02T01:00:00Z' })); }], ['se descarta', e => { e.revisiones = [revision('DISMISSED')]; }],
    ['se sube un commit', e => { e.sha = OTRO; e.prs = [unPr({ sha: OTRO })]; }], ['se cierra el PR', e => { e.abierto = false; e.prs = []; }],
    ['cambia de base', e => { e.base = 'otra'; }], ['una persona mueve la tarea', e => { e.etiquetas = ['factory:en-revision']; }],
    ['otra ejecución ya la atendió y una persona devolvió la tarea', e => {
      e.comentarios.push({ autor: APP, fecha: '2026-01-03T00:00:00Z', cuerpo: comentarioTransicion({ de: ESPERANDO, a: CAMBIOS, origen: 'persona', motivo: '' }) });
    }],
  ] as [string, (e: Estado) => void][])('si %s a mitad, no la toca', async (_, cambio) => {
    const f = falso(conPeticion, { despues: (op, n, e) => { if (op === 'check' && n === 2) cambio(e); } });
    await f.atender();
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toEqual([]);
  });

  test('si falla al cambiar la etiqueta, termina mal y la aprobación sigue retirada', async () => {
    const f = falso(conPeticion, { antes: op => { if (op === 'etiquetas') error(); } });
    await expect(f.atender()).rejects.toThrow('GitHub no responde');
    expect(f.aprobacion()).toBe('pending');
    expect(f.e.etiquetas).toEqual([ESPERANDO]);
  });

  test('y al relanzar, la atiende y la registra', async () => {
    let fallos = 1;
    const f = falso(conPeticion, { antes: op => { if (op === 'etiquetas' && fallos-- > 0) error(); } });
    await expect(f.atender()).rejects.toThrow();
    expect(await f.atender()).toMatchObject({ registro: { estado: CAMBIOS, datos: { cambiosPedidosPor: 'ana' } } });
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toHaveLength(1);
  });

  // Sin el comentario no se sabría por qué cambió, ni que la petición ya se atendió.
  test('si la etiqueta cambia y el comentario falla, se vuelve a intentar', async () => {
    const f = falso(conPeticion, { antes: (op, n) => { if (op === 'comentar' && n === 1) error(); } });
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
    expect(f.transicion()).toEqual({ de: ESPERANDO, a: CAMBIOS, origen: 'persona' });
    expect(f.e.comentarios).toHaveLength(1);
  });

  test('si el comentario llegó y solo se perdió la respuesta, no se repite', async () => {
    const f = falso(conPeticion, { despues: (op, n) => { if (op === 'comentar' && n === 1) error(); } });
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
    expect(f.e.comentarios).toHaveLength(1);
  });

  test('si se perdió la respuesta del cambio de etiqueta, se explica igual', async () => {
    const f = falso(conPeticion, { despues: op => { if (op === 'etiquetas') error(); } });
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
    expect(f.e.comentarios).toHaveLength(1);
  });

  test.each([1, 2, 3])('el comentario se intenta varias veces, esperando entre ellas: falla %i', async fallos => {
    const f = falso(conPeticion, { antes: (op, n) => { if (op === 'comentar' && n <= fallos) error(); } });
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
    expect(f.e.comentarios).toHaveLength(1);
    expect(f.esperas).toHaveLength(fallos - 1);
  });

  test('si el comentario no hay manera de dejarlo, termina mal; al relanzar, se registra y no se lanza otro implementador', async () => {
    let caido = true;
    const f = falso(conPeticion, { antes: op => { if (op === 'comentar' && caido) error(); } });
    await expect(f.atender()).rejects.toThrow('GitHub no responde');
    expect(f.aprobacion()).toBe('pending');
    caido = false;
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS, datos: { cambiosPedidosPor: 'ana' } });
    // El implementador sube otro commit y la tarea vuelve a esperar: la petición ya se atendió, aunque falte el comentario.
    f.e.etiquetas = [ESPERANDO];
    f.e.revisiones = [revision('CHANGES_REQUESTED', { sha: OTRO })];
    await f.atender();
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toHaveLength(1);
  });

  // El corte que se lleva el comentario se lleva también lo que se lee después.
  test.each(['leerComentarios', 'leerIssue'] as Operacion[])('si además falla %s un momento, también se intenta', async cual => {
    let cortado = false;
    let fallos = 2;
    const f = falso(conPeticion, { antes: op => {
      if (op === 'comentar' && !cortado) { cortado = true; error(); }
      if (cortado && op === cual && fallos-- > 0) error();
    } });
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
    expect(f.e.comentarios).toHaveLength(1);
  });

  // Con la tarea en otro estado, es lo que haría cualquiera después de pedir cambios.
  test.each([['ana', 0], ['luis', 1]])('si la etiqueta la puso %s a mano, la puerta la repite %i veces', async (actor, esperadas) => {
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO })], puestas: [{ fecha: '2026-01-02T00:05:00Z', actor }] });
    await f.atender();
    expect(f.llamadas.filter(l => l.startsWith('etiquetas'))).toHaveLength(esperadas);
  });

  // Si el revisor devolvió la tarea, no fue por esta petición.
  test('si volvió por el revisor, la petición sigue pendiente', async () => {
    const delRevisor: Comentario = { autor: APP, fecha: '2026-01-02T00:05:01Z', cuerpo: comentarioTransicion({ de: 'factory:en-revision', a: CAMBIOS, origen: 'revisor', motivo: '' }) };
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO })], puestas: [{ fecha: '2026-01-02T00:05:00Z', actor: APP }], comentarios: [delRevisor] });
    await f.atender();
    expect(f.e.etiquetas).toEqual([CAMBIOS]);
  });

  // El revisor pasó la tarea a cambios pedidos, falló su comentario y se bloqueó: ningún implementador leyó la petición.
  test('una etiqueta sin comentario no deja pasar la aprobación delegada', async () => {
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO })], puestas: [{ fecha: '2026-01-02T00:05:00Z', actor: APP }] });
    const r = await f.atender({ delegada: true });
    expect(f.llamadas).not.toContain('factory/aprobacion success');
    expect(r.registro).toMatchObject({ datos: { via: null, cambiosPedidosPor: 'ana' } });
    expect(f.e.etiquetas).toEqual([ESPERANDO]);
  });
  test('con el comentario de la puerta, sí', async () => {
    const vuelta: Comentario = { autor: APP, fecha: '2026-01-02T00:05:01Z', cuerpo: comentarioTransicion({ de: ESPERANDO, a: CAMBIOS, origen: 'persona', motivo: '' }) };
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO })], comentarios: [vuelta], puestas: [{ fecha: '2026-01-02T00:05:00Z', actor: APP }] });
    expect((await f.atender({ delegada: true })).conclusion).toBe('success');
  });

  test('una hecha entre la etiqueta y su comentario no la leyó nadie: frena la delegada y vuelve al implementador', async () => {
    const vuelta: Comentario = { autor: APP, fecha: '2026-01-02T00:05:37Z', cuerpo: comentarioTransicion({ de: ESPERANDO, a: CAMBIOS, origen: 'persona', motivo: '' }) };
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO, fecha: '2026-01-02T00:05:35Z' })], comentarios: [vuelta], puestas: [{ fecha: '2026-01-02T00:05:00Z', actor: APP }] });
    await f.atender({ delegada: true });
    expect(f.llamadas).not.toContain('factory/aprobacion success');
    expect(f.e.etiquetas).toEqual([CAMBIOS]);
  });

  test('si otra aprobadora aprueba entre las dos lecturas, la tarea no vuelve atrás', async () => {
    const f = falso({ revisiones: [revision('CHANGES_REQUESTED', { sha: OTRO })] }, { despues: (op, n, e) => { if (op === 'check' && n === 2) e.revisiones.push(revision('APPROVED', { autor: 'eva' })); } });
    await f.atender();
    expect(f.e.etiquetas).toEqual([ESPERANDO]);
  });

  // Entre la última lectura y el cambio, una persona puso ella la etiqueta: no es cosa de la puerta.
  test('si la etiqueta la puso otro, no se cuenta como hecho', async () => {
    let leidos = 0;
    const f = falso(conPeticion, { antes: (op, _, e) => { if (op === 'leerIssue' && ++leidos === 3) e.etiquetas = [CAMBIOS]; } });
    const r = await f.atender();
    expect(f.llamadas).toEqual(['factory/aprobacion pending', 'factory/clasificador success']);
    expect(r.registro).toMatchObject({ estado: ESPERANDO });
  });
  test('ni si la movió a otro sitio', async () => {
    let leidos = 0;
    const f = falso(conPeticion, { antes: (op, _, e) => { if (op === 'leerIssue' && ++leidos === 3) e.etiquetas = ['factory:bloqueada']; } });
    await f.atender();
    expect(f.e.etiquetas).toEqual(['factory:bloqueada']);
    expect(f.llamadas).toEqual(['factory/aprobacion pending', 'factory/clasificador success']);
  });
  test('una vuelta anterior de otra petición no se confunde con esta', async () => {
    const antes: Comentario = { autor: APP, fecha: '2026-01-01T00:00:00Z', cuerpo: comentarioTransicion({ de: ESPERANDO, a: CAMBIOS, origen: 'persona', motivo: 'otra' }) };
    const f = falso({ ...conPeticion, comentarios: [antes] }, { antes: (op, n) => { if (op === 'comentar' && n === 1) error(); } });
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
    expect(f.e.comentarios).toHaveLength(2);
  });
});

describe('cuándo se registra', () => {
  test('una aprobación se registra una vez por commit', async () => {
    const f = falso({ revisiones: [aprueba] });
    expect((await f.atender()).registro).not.toBeNull();
    expect((await f.atender()).registro).toBeNull();
    expect((await f.atender()).registro).toBeNull();
    expect(f.aprobacion()).toBe('success');
  });

  test('mientras espera no se registra nada', async () => {
    const f = falso();
    for (let i = 0; i < 3; i++) expect((await f.atender()).registro).toBeNull();
  });

  test('si se retira y se vuelve a aprobar, se registra otra vez', async () => {
    const f = falso({ revisiones: [aprueba] });
    await f.atender();
    f.e.revisiones = [];
    expect((await f.atender()).registro).toBeNull();
    f.e.revisiones = [aprueba];
    expect((await f.atender()).registro).toMatchObject({ datos: { via: 'humana' } });
  });

  test('si cambia la vía, se registra', async () => {
    const f = falso();
    expect((await f.atender({ delegada: true })).registro).toMatchObject({ datos: { via: 'delegada' } });
    f.e.revisiones = [aprueba];
    expect((await f.atender({ delegada: true })).registro).toMatchObject({ datos: { via: 'humana' } });
  });

  // La Tarea 19 no cuenta como aprobada sin cambios una tarea con una petición, aunque la pidieran en otro estado.
  test('una petición se registra aunque la tarea no estuviera esperando aprobación, y una sola vez', async () => {
    const f = falso({ revisiones: [pide], etiquetas: ['factory:en-revision'] });
    expect((await f.atender()).registro).toEqual({ issue: 7, estado: 'factory:en-revision', datos: { riesgo: 'bajo', via: null, cambiosPedidosPor: 'ana' } });
    expect((await f.atender()).registro).toBeNull();
  });

  test('si otra pide cambios sobre un commit anterior después de aprobarse, se registra', async () => {
    const f = falso({ revisiones: [revision('APPROVED', { autor: 'eva' })] });
    await f.atender();
    f.e.revisiones.push(revision('CHANGES_REQUESTED', { sha: OTRO }));
    expect((await f.atender()).registro).toMatchObject({ datos: { via: 'humana', cambiosPedidosPor: 'ana' } });
    expect((await f.atender()).registro).toBeNull();
  });

  test('y si después se atiende, se registra el cambio de estado', async () => {
    const f = falso({ revisiones: [pide], etiquetas: ['factory:en-revision'] });
    await f.atender();
    f.e.etiquetas = [ESPERANDO];
    expect((await f.atender()).registro).toMatchObject({ estado: CAMBIOS });
  });

  test('un check con el mismo título de otra aplicación no evita el registro', async () => {
    const ajeno: CheckRun = { id: 9999, nombre: 'factory/aprobacion', app: 1, suite: 3, estado: 'completed', conclusion: 'success', titulo: 'Aprobado por una persona' };
    expect((await falso({ revisiones: [aprueba], checks: [...falso().e.checks, ajeno] }).atender()).registro).not.toBeNull();
  });
});

describe('las actualizaciones del despachador', () => {
  const yml = (sha: string, resto = '') => `uses: x/.github/workflows/despachador.yml@${sha}\nversion_factory: ${sha}\n${resto}`;
  const FACTORY = '.github/workflows/factory.yml';
  const NUEVO = `0a1b2c3${'d'.repeat(33)}`;
  const enMain = { ...falso().e.main, [FACTORY]: yml(OTRO) };
  const fijar: ArchivoCambiado = { ruta: '.github/workflows/factory.yml', adiciones: 2, eliminaciones: 2 };
  const base = { prs: [unPr({ rama: DESPACHADOR })], archivos: [fijar], main: enMain, rama: { [FACTORY]: yml(NUEVO) } };
  const con = (p: Partial<Estado> = {}) => falso({ ...base, ...p }, { antes: op => { if (op === 'leerIssue' || op === 'leerComentarios') error(); } });

  test('las aprueba una persona: ni tienen tarea ni se registran', async () => {
    const f = con({ revisiones: [aprueba] });
    expect(await f.atender()).toEqual({ pr: 12, conclusion: 'success', motivo: 'lo aprobó una persona', registro: null });
    expect(f.llamadas).toEqual(['factory/clasificador success', 'factory/aprobacion success']);
    expect(f.ultimo('factory/clasificador')!.titulo).toBe('Riesgo alto');
  });
  test('sin aprobación, esperan', async () => {
    const f = con();
    expect((await f.atender()).conclusion).toBe('pending');
  });
  test('la aprobación delegada no las deja pasar nunca', async () => {
    const f = con();
    await f.atender({ delegada: true });
    expect(f.aprobacion()).toBe('pending');
  });
  test.each([
    ['cambian algo más', { archivos: [fijar, { ruta: 'src/a.ts', adiciones: 1, eliminaciones: 0 }], total: 2 }], ['cambian otra cosa', { archivos: [{ ruta: 'src/a.ts', adiciones: 2, eliminaciones: 2 }] }],
    ['cambian otras líneas', { rama: { [FACTORY]: yml(NUEVO, 'x') } }], ['es otro commit', { rama: { [FACTORY]: yml('e'.repeat(40)) } }], ['main no lo tiene', { main: falso().e.main }],
    ['lo borra', { rama: {} }], ['las abrió una persona', { prs: [unPr({ rama: DESPACHADOR, autor: 'eva' })] }],
    ['no se sabe el diff', { total: 2 }], ['la lista no se entiende', { main: {} }],
  ] as [string, Partial<Estado>][])('si %s, no las aprueba nadie', async (_, p) => {
    const f = con({ ...p, revisiones: [aprueba] });
    expect((await f.atender()).conclusion).not.toBe('success');
    expect(f.llamadas[0]).toMatch(/^factory\/aprobacion (pending|failure)$/);
    expect(f.llamadas).not.toContain('factory/aprobacion success');
  });
  test('pedir cambios no toca ningún issue', async () => {
    const f = con({ revisiones: [pide] });
    expect(await f.atender()).toMatchObject({ conclusion: 'pending', registro: null });
    expect(f.llamadas).toEqual(['factory/aprobacion pending', 'factory/clasificador success']);
  });

  // Lo que escribe actualizar-despachador: así le llegan al proyecto también los cambios de la plantilla, como sus eventos.
  describe('con la plantilla de la factory', () => {
    const PLANTILLA = 'on:\n  pull_request:\nuses: __PROPIETARIO__/__REPO_FACTORY__/.github/workflows/despachador.yml@__SHA_FACTORY__\nversion_factory: __SHA_FACTORY__\n';
    const ymlRepo = (sha: string, evento: string) => `on:\n  ${evento}:\nuses: x/y/.github/workflows/despachador.yml@${sha}\nversion_factory: ${sha}\n`;
    const conPlantilla = { main: { ...enMain, [FACTORY]: ymlRepo(OTRO, 'pull_request_target') }, rama: { [FACTORY]: ymlRepo(NUEVO, 'pull_request') } };
    const fijarPlantilla: ArchivoCambiado = { ruta: FACTORY, adiciones: 3, eliminaciones: 3 };

    test('la aprueba una persona aunque cambie más que el commit', async () => {
      const f = con({ ...conPlantilla, archivos: [fijarPlantilla], revisiones: [aprueba] });
      expect(await f.atender({ leerPlantilla: () => PLANTILLA })).toEqual({ pr: 12, conclusion: 'success', motivo: 'lo aprobó una persona', registro: null });
      expect(f.ultimo('factory/clasificador')!.titulo).toBe('Riesgo alto');
    });
    test('un PR del despachador se compara con la plantilla del proyecto', async () => {
      const main = { ...conPlantilla.main, [CONFIG]: JSON.stringify({ plantilla: 'web-servidor', rutasSensibles: [], maxLineasDiff: 10 }) };
      const f = con({ ...conPlantilla, main, archivos: [fijarPlantilla], revisiones: [aprueba] });
      const pedidas = new Set<string>();
      expect((await f.atender({ leerPlantilla: p => { pedidas.add(p); return PLANTILLA; } })).conclusion).toBe('success');
      expect([...pedidas]).toEqual(['web-servidor']);
    });
    test('sin aprobación, espera', async () => {
      const f = con({ ...conPlantilla, archivos: [fijarPlantilla] });
      expect((await f.atender({ leerPlantilla: () => PLANTILLA })).conclusion).toBe('pending');
    });
    test.each([
      ['no tiene la plantilla', undefined], ['su plantilla es otra', PLANTILLA.replace('pull_request:', 'pull_request_target:')],
      ['su plantilla no se puede renderizar', `${PLANTILLA}# __NOMBRE__\n`],
    ])('si la puerta %s, no la aprueba nadie', async (_, plantilla) => {
      const f = con({ ...conPlantilla, archivos: [fijarPlantilla], revisiones: [aprueba] });
      await f.atender({ leerPlantilla: plantilla === undefined ? undefined : () => plantilla });
      expect(f.llamadas).not.toContain('factory/aprobacion success');
      expect(f.aprobacion()).toBe('failure');
      // Si lo evalúa el despachador de main y la plantilla cambió, que se entienda por qué: lo aprueba el del commit nuevo.
      expect(f.ultimo('factory/aprobacion')!.resumen).toContain('ni es la plantilla de esta versión de la factory');
    });
    test.each([
      ['cambia algo más', { rama: { [FACTORY]: `${ymlRepo(NUEVO, 'pull_request')}# x\n` } }],
      ['toca otro archivo', { archivos: [fijarPlantilla, { ruta: 'src/a.ts', adiciones: 1, eliminaciones: 0 }], total: 2 }],
      ['es otro commit', { rama: { [FACTORY]: ymlRepo('e'.repeat(40), 'pull_request') } }],
      ['cambia el repositorio de la factory', { rama: { [FACTORY]: ymlRepo(NUEVO, 'pull_request').replace('x/y', 'z/y') } }],
      ['la abrió una persona', { prs: [unPr({ rama: DESPACHADOR, autor: 'eva' })] }],
    ] as [string, Partial<Estado>][])('si %s, no la aprueba nadie', async (_, p) => {
      const f = con({ ...conPlantilla, archivos: [fijarPlantilla], ...p, revisiones: [aprueba] });
      await f.atender({ leerPlantilla: () => PLANTILLA });
      expect(f.llamadas).not.toContain('factory/aprobacion success');
    });
  });
});

test.each(['', 'ana', 'factory-app'])('con el login de la aplicación %j no aprueba y lo retira', async appLogin => {
  const f = falso({ revisiones: [aprueba], prs: [unPr({ autor: appLogin })] });
  await expect(f.atender({ appLogin })).rejects.toThrow('FACTORY_APP_LOGIN');
  expect(f.llamadas).toEqual(['factory/aprobacion pending']);
});
test.each([0, -1, NaN, 1.5, ID_APP_GITHUB_ACTIONS])('con el id de la aplicación %s no aprueba y lo retira', async appId => {
  const f = falso({ revisiones: [aprueba] });
  await expect(f.atender({ appId })).rejects.toThrow('FACTORY_APP_ID');
  expect(f.llamadas).toEqual(['factory/aprobacion pending']);
});
