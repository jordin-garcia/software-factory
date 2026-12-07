import { describe, expect, test } from 'vitest';
import { type EntradaReconciliar, reconciliar } from '../scripts/cli/reconciliar-io.js';
import { crearTareas } from '../scripts/cli/tareas-io.js';
import { comentarioTransicion, leerEstado, leerUltimaTransicion, marcadoresTransicion } from '../scripts/lib/estados.js';
import type { ClienteGitHub, Issue, PrAbierto } from '../scripts/lib/github.js';
import { MOTIVO_APAGADA } from '../scripts/lib/guardia.js';
import { PAUSAS_MAXIMAS, comentarioReintento, contarReintentos, leerMarcadorReintento } from '../scripts/lib/reconciliar.js';
import { cuerpoTarea, renderizarIndiceTareas } from '../scripts/lib/tareas.js';
import type { Comentario } from '../scripts/lib/tipos.js';

const APP = 'factory-app[bot]';
const REPO = 'ana/web';
const AHORA = new Date('2026-01-10T12:00:00Z');
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3600e3).toISOString();
const SHA = 'a'.repeat(40);
const tareaPlan = { titulo: 't', descripcion: 'd', criterios: [], archivos: [] };
const E = 1;
const T1 = 9;
const T2 = 10;

interface Repo { issues: Map<number, Issue>; comentarios: Map<number, Comentario[]>; escrituras: string[] }
interface Opciones {
  issues?: (Partial<Issue> & { numero: number })[];
  comentarios?: Record<number, Comentario[]>;
  fusionados?: Record<string, { numero: number; fecha: string }>;
  prs?: Partial<PrAbierto>[];
  /** Corre antes de la llamada, por nombre y vez (`leerIssue 2`). Recibe el número que se pide. */
  antes?: Record<string, (r: Repo, n?: number) => void>;
  /** Quién puso la etiqueta de estado de cada issue. Si no se dice, la aplicación. */
  etiquetadoPor?: Record<number, string | null>;
  /** Las ejecuciones de factory.yml en cola o en curso. La propia es la 1. */
  activas?: number[];
}

function falso(o: Opciones = {}) {
  const repo: Repo = { issues: new Map(), comentarios: new Map(), escrituras: [] };
  for (const i of o.issues ?? []) {
    repo.issues.set(i.numero, { nodoId: `I${i.numero}`, titulo: 'T', cuerpo: '', autor: APP, etiquetas: [], abierto: true, esPr: false, actualizado: hace(0), ...i });
  }
  for (const [n, cs] of Object.entries(o.comentarios ?? {})) repo.comentarios.set(Number(n), cs);
  const veces: Record<string, number> = {};
  const llamadas: string[] = [];
  let reloj = 0;
  const llamar = async <T>(nombre: string, hacer: () => T, n?: number): Promise<T> => {
    veces[nombre] = (veces[nombre] ?? 0) + 1;
    llamadas.push(n === undefined ? nombre : `${nombre} ${n}`);
    o.antes?.[`${nombre} ${veces[nombre]}`]?.(repo, n);
    return hacer();
  };
  const leer = (n: number) => {
    const i = repo.issues.get(n);
    if (!i) throw Object.assign(new Error('404'), { status: 404 });
    return { ...i, etiquetas: [...i.etiquetas] };
  };
  // Cada escritura en un issue lo actualiza, como en GitHub, y los comentarios llevan una hora que avanza.
  const tocar = (n: number) => { repo.issues.get(n)!.actualizado = AHORA.toISOString(); };
  const cliente = {
    listarIssues: () => llamar('listarIssues', () => [...repo.issues.keys()].map(leer)),
    leerIssue: (n: number) => llamar('leerIssue', () => leer(n), n),
    leerComentarios: (n: number) => llamar('leerComentarios', () => [...(repo.comentarios.get(n) ?? [])], n),
    leerPrFusionado: (rama: string) => llamar('leerPrFusionado', () => o.fusionados?.[rama] ?? null),
    listarPrAbiertos: () => llamar('listarPrAbiertos', () => (o.prs ?? []).map((p, i) => ({
      numero: 20 + i, rama: 'factory/tarea-9', repo: REPO, sha: SHA, base: 'main', autor: APP, ...p,
    }))),
    cambiarEtiquetas: (n: number, d: { quitar: string[]; poner: string[] }) => llamar('cambiarEtiquetas', () => {
      const i = repo.issues.get(n)!;
      i.etiquetas = [...new Set([...i.etiquetas.filter(e => !d.quitar.includes(e)), ...d.poner])];
      tocar(n);
      repo.escrituras.push(`#${n} ${d.poner}`);
    }, n),
    comentar: (n: number, cuerpo: string) => llamar('comentar', () => {
      reloj += 1;
      repo.comentarios.set(n, [...(repo.comentarios.get(n) ?? []), { autor: APP, cuerpo, fecha: new Date(AHORA.getTime() + reloj * 1000).toISOString() }]);
      tocar(n);
      repo.escrituras.push(`#${n} comentario`);
    }, n),
    // La última vez es la que cuenta, aunque no vaya la última: antes la puso otra persona.
    vecesPuesta: (n: number, etiqueta: string) => llamar('vecesPuesta', () => {
      etiquetados.push([n, etiqueta]);
      const quien = o.etiquetadoPor && n in o.etiquetadoPor ? o.etiquetadoPor[n] : APP;
      return quien === null ? [] : [{ fecha: hace(7), actor: quien }, { fecha: hace(30), actor: quien === 'ana' ? 'eva' : 'ana' }];
    }, n),
    leerPermiso: async (login: string) => ({ ana: 'admin', eva: 'triage' } as Record<string, string>)[login] ?? 'read',
    listarEjecucionesActivas: (flujo: string) => llamar('listarEjecucionesActivas', () => {
      if (flujo !== 'factory.yml') throw new Error('otro flujo');
      return o.activas ?? [1];
    }),
    cerrarIssue: (n: number) => llamar('cerrarIssue', () => {
      repo.issues.get(n)!.abierto = false;
      repo.escrituras.push(`#${n} cerrar`);
    }, n),
  } as unknown as ClienteGitHub;
  const verificadas: { issue: number; pr: number }[] = [];
  const etiquetados: [number, string][] = [];
  const entrada = (e: Partial<EntradaReconciliar> = {}): EntradaReconciliar => ({
    repo: REPO, appLogin: APP, ahora: AHORA, horasLimite: 6, puedeEjecutar: true, flujo: 'factory.yml', ejecucionPropia: 1,
    verificar: async v => { verificadas.push(v); return null; }, ...e,
  });
  return {
    cliente, repo, veces, llamadas, verificadas, etiquetados,
    correr: (e: Partial<EntradaReconciliar> = {}) => reconciliar(cliente, entrada(e)),
    etiquetas: (n: number) => repo.issues.get(n)?.etiquetas,
    transicion: (n: number) => leerUltimaTransicion(repo.comentarios.get(n) ?? [], APP),
    comentarios: (n: number) => (repo.comentarios.get(n) ?? []).map(c => c.cuerpo),
    ultimo: (n: number) => repo.comentarios.get(n)?.at(-1)?.cuerpo ?? '',
    envejecer: (n: number, horas: number) => { repo.issues.get(n)!.actualizado = hace(horas); },
  };
}

const c = (cuerpo: string, horasAtras: number, autor = APP): Comentario => ({ autor, cuerpo, fecha: hace(horasAtras) });
const tr = (de: string, a: string, horasAtras: number) => c(comentarioTransicion({ de, a, origen: 'sistema', motivo: 'm' }), horasAtras);
const tarea = (numero: number, etiquetas: string[], horas = 0, extra: Partial<Issue> = {}) => ({ numero, etiquetas, actualizado: hace(horas), ...extra });

describe('reintentar', () => {
  test('una tarea parada más de 6 horas: comenta el reintento y vuelve a poner su estado pasando por la pausa', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], comentarios: { [T1]: [tr('factory:pendiente', 'factory:implementar', 7)] } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'reintentar', motivo: expect.stringContaining('6 h') }]);
    expect(f.repo.escrituras).toEqual([`#${T1} comentario`, `#${T1} factory:en-pausa`, `#${T1} comentario`, `#${T1} factory:implementar`, `#${T1} comentario`]);
    expect(f.etiquetas(T1)).toEqual(['factory:implementar']);
    expect(leerMarcadorReintento(f.comentarios(T1)[1])).toBe('factory:implementar');
    expect(f.transicion(T1)).toEqual({ de: 'factory:en-pausa', a: 'factory:implementar', origen: 'sistema' });
    expect(contarReintentos(f.repo.comentarios.get(T1)!, APP, 'factory:implementar')).toBe(1);
  });

  test('reintentar un rol con agente gasta el arranque de la ejecución', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7), tarea(T2, ['factory:en-revision'], 7)] });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'reintentar'], [T2, 'aplazar']]);
    expect(f.etiquetas(T2)).toEqual(['factory:en-revision']);
  });
  test('si se vuelve a quedar parada, se bloquea con el motivo', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)] });
    await f.correr();
    f.envejecer(T1, 7);
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'bloquear', motivo: expect.stringContaining('ya se reintentó') }]);
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
    expect(f.transicion(T1)).toEqual({ de: 'factory:implementar', a: 'factory:bloqueada', origen: 'sistema' });
    expect(f.ultimo(T1)).toContain('deja `factory:implementar` como su única etiqueta de estado');
  });

  test('desbloqueada por una persona, tiene otro intento', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)] });
    await f.correr();
    f.envejecer(T1, 7);
    await f.correr();
    f.repo.issues.get(T1)!.etiquetas = ['factory:implementar'];
    f.envejecer(T1, 7);
    expect((await f.correr()).hechos[0].hecho).toBe('reintentar');
  });

  test('con actividad reciente no se toca', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 5)] });
    expect((await f.correr()).hechos).toEqual([]);
    expect(f.repo.escrituras).toEqual([]);
  });

  test('si una persona la cambió entre listarla y reintentar, no la toca', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], antes: { 'leerIssue 1': r => { r.issues.get(T1)!.etiquetas = ['factory:bloqueada']; } } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'nada', motivo: expect.any(String) }]);
    expect(f.repo.escrituras).toEqual([]);
  });

  test('si cambia justo después del comentario, no sigue', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], antes: { 'leerIssue 2': r => { r.issues.get(T1)!.etiquetas = ['factory:bloqueada']; } } });
    await f.correr();
    expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
  });

  // Si muere a mitad, queda en pausa con su transición: la siguiente reconciliación la reanuda.
  test('si muere entre la pausa y la vuelta, la siguiente la reanuda', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], antes: { 'leerIssue 3': () => { throw new Error('GitHub no responde'); } } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'fallo', motivo: 'GitHub no responde' }]);
    expect(f.etiquetas(T1)).toEqual(['factory:en-pausa']);
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'reanudar', motivo: expect.any(String) }]);
    expect(f.etiquetas(T1)).toEqual(['factory:implementar']);
  });

  test('plan-aprobado no gasta cupo: con la factory parada se reintenta igual, y los que gastan cupo esperan', async () => {
    const g = falso({ issues: [tarea(E, ['factory:plan-aprobado'], 7), tarea(T1, ['factory:implementar'], 7)] });
    expect((await g.correr({ puedeEjecutar: false })).hechos.map(h => [h.issue, h.hecho])).toEqual([[E, 'reintentar']]);
  });

  test('si al ir a reintentar el issue cambió, no lo toca y el arranque queda para otro', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:implementar'], 7), tarea(T2, ['factory:implementar'], 7)],
      antes: { 'leerIssue 1': r => { r.issues.get(T1)!.actualizado = AHORA.toISOString(); } },
    });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'nada'], [T2, 'reintentar']]);
    expect(f.comentarios(T1)).toEqual([]);
  });

  test('los comentarios no llevan texto del issue', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7, { titulo: 'SECRETO', cuerpo: 'SECRETO' })] });
    const r = await f.correr();
    expect(JSON.stringify(r)).not.toContain('SECRETO');
    expect(f.comentarios(T1).join()).not.toContain('SECRETO');
  });
});

describe('reanudar', () => {
  const pausada = (n: number) => ({ issues: [tarea(n, ['factory:en-pausa'])], comentarios: { [n]: [tr('factory:en-revision', 'factory:en-pausa', 1)] } });
  test('vuelve al estado del que venía', async () => {
    const f = falso(pausada(T1));
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'reanudar', motivo: expect.any(String) }]);
    expect(f.etiquetas(T1)).toEqual(['factory:en-revision']);
    expect(f.transicion(T1)).toEqual({ de: 'factory:en-pausa', a: 'factory:en-revision', origen: 'sistema' });
  });
  test('si la factory no puede ejecutar, espera', async () => {
    const f = falso(pausada(T1));
    expect((await f.correr({ puedeEjecutar: false })).hechos).toEqual([]);
    expect(f.etiquetas(T1)).toEqual(['factory:en-pausa']);
  });
  test('sin saber de dónde venía, se bloquea', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:en-pausa'])] });
    expect((await f.correr()).hechos[0].hecho).toBe('bloquear');
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
    expect(f.transicion(T1)).toEqual({ de: 'factory:en-pausa', a: 'factory:bloqueada', origen: 'sistema' });
  });
  // La transición que cuenta es la de la aplicación.
  test('una transición que no escribió la aplicación no dice de dónde venía', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:en-pausa'])], comentarios: { [T1]: [{ ...tr('factory:implementar', 'factory:en-pausa', 1), autor: 'ana' }] } });
    expect((await f.correr()).hechos[0].hecho).toBe('bloquear');
  });

  test('la transición dice que se reanuda y por qué', async () => {
    const f = falso(pausada(T1));
    await f.correr();
    expect(f.ultimo(T1)).toContain('se reanuda: la factory puede volver a ejecutar');
  });
  // crear-tareas no lleva agente: no espera a que quede cupo.
  // crear-tareas no lleva agente, pero libera la primera tarea, y eso arranca el implementador.
  test('reanudar plan-aprobado también es un arranque', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:en-pausa']), tarea(T2, ['factory:en-pausa'])],
      comentarios: { [T1]: [tr('factory:plan-aprobado', 'factory:en-pausa', 1)], [T2]: [tr('factory:implementar', 'factory:en-pausa', 1)] },
    });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'reanudar'], [T2, 'aplazar']]);
    expect(f.etiquetas(T2)).toEqual(['factory:en-pausa']);
  });
  test('reintentar plan-aprobado, también', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:plan-aprobado'], 7), tarea(T2, ['factory:implementar'], 7)] });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'reintentar'], [T2, 'aplazar']]);
  });
  test('con la factory parada, reintentar plan-aprobado no espera a nada: la guardia pausaría lo que libere', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:plan-aprobado'], 7)] });
    expect((await f.correr({ puedeEjecutar: false })).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'reintentar']]);
  });
  test('con la factory parada, reintentar plan-aprobado no gasta el arranque: se reintentan todos', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:plan-aprobado'], 7), tarea(T2, ['factory:plan-aprobado'], 7)] });
    expect((await f.correr({ puedeEjecutar: false })).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'reintentar'], [T2, 'reintentar']]);
  });
  test(`a la pausa número ${PAUSAS_MAXIMAS} del rol sin avanzar, se bloquea`, async () => {
    const cupo = (min: number) => c(comentarioTransicion({ de: 'factory:implementar', a: 'factory:en-pausa', origen: 'sistema', motivo: 'cupo agotado' }), min);
    const vuelta = (min: number) => tr('factory:en-pausa', 'factory:implementar', min);
    const f = falso({ issues: [tarea(T1, ['factory:en-pausa'])], comentarios: { [T1]: [tr('factory:pendiente', 'factory:implementar', 9), cupo(8), vuelta(7), cupo(6), vuelta(5), cupo(4)] } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'bloquear', motivo: expect.stringContaining(`${PAUSAS_MAXIMAS} veces`) }]);
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
  });
  test('las pausas de la guardia no cuentan', async () => {
    const apagada = (min: number) => c(comentarioTransicion({ de: 'factory:implementar', a: 'factory:en-pausa', origen: 'sistema', motivo: MOTIVO_APAGADA }), min);
    const vuelta = (min: number) => tr('factory:en-pausa', 'factory:implementar', min);
    const f = falso({ issues: [tarea(T1, ['factory:en-pausa'])], comentarios: { [T1]: [apagada(8), vuelta(7), apagada(6), vuelta(5), apagada(4)] } });
    expect((await f.correr()).hechos[0].hecho).toBe('reanudar');
  });
  test('como mucho un arranque por ejecución: los demás esperan a la siguiente', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:en-pausa']), tarea(T2, ['factory:en-pausa']), tarea(11, ['factory:implementar'], 7)],
      comentarios: { [T1]: [tr('factory:implementar', 'factory:en-pausa', 1)], [T2]: [tr('factory:implementar', 'factory:en-pausa', 1)] },
    });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'reanudar'], [T2, 'aplazar'], [11, 'aplazar']]);
    expect(f.etiquetas(T2)).toEqual(['factory:en-pausa']);
    expect(f.etiquetas(11)).toEqual(['factory:implementar']);
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T2, 'reanudar'], [11, 'aplazar']]);
  });
  test('si una persona la cambió mientras, no la toca ni gasta el arranque', async () => {
    const f = falso({
      ...pausada(T1), issues: [tarea(T1, ['factory:en-pausa']), tarea(T2, ['factory:en-pausa'])],
      comentarios: { [T1]: [tr('factory:implementar', 'factory:en-pausa', 1)], [T2]: [tr('factory:implementar', 'factory:en-pausa', 1)] },
      antes: { 'leerIssue 1': r => { r.issues.get(T1)!.etiquetas = ['factory:bloqueada']; } },
    });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'nada'], [T2, 'reanudar']]);
  });
});

describe('bloquear', () => {
  test('con dos estados deja solo factory:bloqueada, con una transición que se puede leer', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar', 'factory:en-revision', 'bug'])] });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'bloquear', motivo: expect.stringContaining('`factory:en-revision`') }]);
    expect(f.etiquetas(T1)).toEqual(['bug', 'factory:bloqueada']);
    expect(marcadoresTransicion(f.ultimo(T1))).toEqual([{ de: 'factory:implementar', a: 'factory:bloqueada', origen: 'sistema' }]);
  });
  test('también con la factory parada', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:hecha', 'factory:bloqueada'])] });
    await f.correr({ puedeEjecutar: false });
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
    expect(marcadoresTransicion(f.ultimo(T1))).toEqual([{ de: 'factory:hecha', a: 'factory:bloqueada', origen: 'sistema' }]);
  });
  test('si al releerlo ya no tiene dos estados, no lo toca', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar', 'factory:en-revision'])], antes: { 'leerIssue 1': r => { r.issues.get(T1)!.etiquetas = ['factory:en-revision']; } } });
    await f.correr();
    expect(f.repo.escrituras).toEqual([]);
  });
  test('si al releerlo está cerrado, no lo toca', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar', 'factory:en-revision'])], antes: { 'leerIssue 1': r => { r.issues.get(T1)!.abierto = false; } } });
    await f.correr();
    expect(f.repo.escrituras).toEqual([]);
  });
});

describe('el verificador', () => {
  const rama = `factory/tarea-${T1}`;
  test('una tarea parada en fusionada: comenta el reintento y lo vuelve a lanzar con su PR, sin tocar la etiqueta', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'reintentar', motivo: expect.stringContaining('#15') }]);
    expect(f.verificadas).toEqual([{ issue: T1, pr: 15 }]);
    expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
    expect(leerMarcadorReintento(f.ultimo(T1))).toBe('factory:fusionada');
    expect(f.etiquetas(T1)).toEqual(['factory:fusionada']);
  });
  test('ya reintentada, se bloquea', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } },
      comentarios: { [T1]: [tr('factory:esperando-aprobacion', 'factory:fusionada', 9), c(comentarioReintento('factory:fusionada', 'x'), 8)] },
    });
    await f.correr();
    expect(f.verificadas).toEqual([]);
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
  });
  test('sin un PR fusionado, se bloquea diciendo qué rama buscó', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7)] });
    await f.correr();
    expect(f.verificadas).toEqual([]);
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
    expect(f.ultimo(T1)).toContain(rama);
  });
  const enEspera = { [T1]: [tr('factory:en-revision', 'factory:esperando-aprobacion', 10)] };
  test('una tarea esperando aprobación con su PR fusionado hace más de 6 horas se verifica', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:esperando-aprobacion'], 0)], fusionados: { [rama]: { numero: 15, fecha: hace(7) } }, comentarios: enEspera });
    await f.correr();
    expect(f.verificadas).toEqual([{ issue: T1, pr: 15 }]);
    expect(leerMarcadorReintento(f.ultimo(T1))).toBe('factory:esperando-aprobacion');
  });
  // Una tarea repetida vuelve a usar su rama: el último PR fusionado es de la ronda anterior, y el de ahora espera a una persona.
  test('un PR fusionado antes de que la tarea entrara en espera es de otra ronda: no se verifica', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:esperando-aprobacion'], 0)], fusionados: { [rama]: { numero: 15, fecha: hace(48) } },
      comentarios: { [T1]: [tr('factory:en-revision', 'factory:esperando-aprobacion', 1)] },
    });
    expect((await f.correr()).hechos).toEqual([]);
    expect(f.verificadas).toEqual([]);
    expect(f.repo.escrituras).toEqual([]);
  });
  test('sin una transición de la aplicación hacia la espera, tampoco', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:esperando-aprobacion'], 0)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } },
      comentarios: { [T1]: [{ ...tr('factory:en-revision', 'factory:esperando-aprobacion', 10), autor: 'ana' }] } });
    await f.correr();
    expect(f.verificadas).toEqual([]);
  });
  test('si se fusionó hace poco, puede que el verificador esté trabajando: no', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:esperando-aprobacion'], 0)], fusionados: { [rama]: { numero: 15, fecha: hace(1) } } });
    await f.correr();
    expect(f.verificadas).toEqual([]);
    expect(f.repo.escrituras).toEqual([]);
  });
  test('esperando aprobación sin PR fusionado no se toca', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:esperando-aprobacion'], 100)] });
    await f.correr();
    expect(f.repo.escrituras).toEqual([]);
  });
  test('no gasta cupo: también con la factory parada', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } } });
    await f.correr({ puedeEjecutar: false });
    expect(f.verificadas).toHaveLength(1);
  });
  test('si una persona la cambia antes de volver a verificar, no se verifica ni se comenta', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } },
      antes: { 'leerPrFusionado 1': r => { r.issues.get(T1)!.etiquetas = ['factory:hecha']; } },
    });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'nada', motivo: 'el issue cambió: no se toca' }]);
    expect(f.verificadas).toEqual([]);
    expect(f.repo.escrituras).toEqual([]);
  });
  test('como mucho una verificación por ejecución', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:fusionada'], 7), tarea(T2, ['factory:fusionada'], 7)],
      fusionados: { [rama]: { numero: 15, fecha: hace(8) }, [`factory/tarea-${T2}`]: { numero: 16, fecha: hace(8) } },
    });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'reintentar'], [T2, 'aplazar']]);
    expect(f.verificadas).toEqual([{ issue: T1, pr: 15 }]);
  });
  test('también con la factory parada, cuando verificar no gasta arranque', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:fusionada'], 7), tarea(T2, ['factory:fusionada'], 7)],
      fusionados: { [rama]: { numero: 15, fecha: hace(8) }, [`factory/tarea-${T2}`]: { numero: 16, fecha: hace(8) } },
    });
    expect((await f.correr({ puedeEjecutar: false })).hechos).toEqual([
      { issue: T1, hecho: 'reintentar', motivo: expect.stringContaining('#15') },
      { issue: T2, hecho: 'aplazar', motivo: 'ya se verifica otra tarea en esta reconciliación' },
    ]);
    expect(f.verificadas).toEqual([{ issue: T1, pr: 15 }]);
  });
  test('si el PR no es uno que verifique la factory, se bloquea diciendo por qué', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } } });
    const r = await f.correr({ verificar: async () => 'el PR no lo abrió la aplicación de la factory' });
    expect(r.hechos).toEqual([{ issue: T1, hecho: 'bloquear', motivo: expect.stringContaining('#15') }]);
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
    expect(f.ultimo(T1)).toContain('el PR no lo abrió la aplicación de la factory');
    expect(f.ultimo(T1)).toContain('#15');
    expect(f.transicion(T1)).toEqual({ de: 'factory:fusionada', a: 'factory:bloqueada', origen: 'sistema' });
  });
  test('si cambió mientras se comprobaba el PR, no la bloquea', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } } });
    const r = await f.correr({ verificar: async () => { f.repo.issues.get(T1)!.etiquetas = ['factory:hecha']; return 'x'; } });
    expect(r.hechos).toEqual([{ issue: T1, hecho: 'nada', motivo: 'el issue cambió: no se toca' }]);
    expect(f.etiquetas(T1)).toEqual(['factory:hecha']);
  });
  test('si la verificación falla, se cuenta y se sigue con los demás', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7), tarea(T2, ['factory:implementar', 'factory:lista'])], fusionados: { [rama]: { numero: 15, fecha: hace(8) } },
      prs: [{}] });
    const r = await reconciliar(f.cliente, {
      repo: REPO, appLogin: APP, ahora: AHORA, horasLimite: 6, puedeEjecutar: true, flujo: 'factory.yml', ejecucionPropia: 1, verificar: async () => { throw new Error('se cortó'); },
    });
    expect(r.hechos.map(h => [h.issue, h.hecho])).toEqual([[T1, 'fallo'], [T2, 'bloquear']]);
    expect(r.cabezas).toEqual([SHA]);
    // El reintento quedó contado: la próxima vez se bloquea en lugar de repetir.
    expect(contarReintentos(f.repo.comentarios.get(T1)!, APP, 'factory:fusionada')).toBe(1);
  });
});

describe('especificaciones en curso', () => {
  const conIndice = (estados: Record<number, string[]>, extra: Partial<Opciones> = {}): Opciones => ({
    issues: [
      tarea(E, ['factory:en-curso'], 0, { autor: 'ana' }),
      tarea(T1, estados[T1], 0, { cuerpo: cuerpoTarea(tareaPlan, E, 1, 2), abierto: !estados[T1].includes('factory:hecha') }),
      tarea(T2, estados[T2], 0, { cuerpo: cuerpoTarea(tareaPlan, E, 2, 2) }),
    ],
    comentarios: { [E]: [c(renderizarIndiceTareas([{ numero: T1, orden: 1 }, { numero: T2, orden: 2 }]), 10)] },
    ...extra,
  });
  test('libera la tarea que toca si nadie lo hizo', async () => {
    const f = falso(conIndice({ [T1]: ['factory:hecha'], [T2]: ['factory:pendiente'] }));
    expect((await f.correr()).hechos).toEqual([{ issue: E, hecho: 'liberar', motivo: expect.stringContaining(`#${T2}`) }]);
    expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
  });
  test('llamarla otra vez no hace nada', async () => {
    const f = falso(conIndice({ [T1]: ['factory:hecha'], [T2]: ['factory:pendiente'] }));
    await f.correr();
    const antes = f.repo.escrituras.length;
    expect((await f.correr()).hechos).toEqual([]);
    expect(f.repo.escrituras).toHaveLength(antes);
  });
  test('con la factory parada no libera: arrancaría el implementador', async () => {
    const f = falso(conIndice({ [T1]: ['factory:hecha'], [T2]: ['factory:pendiente'] }));
    await f.correr({ puedeEjecutar: false });
    expect(f.etiquetas(T2)).toEqual(['factory:pendiente']);
  });
  test('liberar gasta el arranque de la ejecución', async () => {
    const f = falso({ ...conIndice({ [T1]: ['factory:hecha'], [T2]: ['factory:pendiente'] }) });
    f.repo.issues.set(11, { numero: 11, nodoId: 'I11', titulo: 'T', cuerpo: '', autor: APP, etiquetas: ['factory:en-pausa'], abierto: true, esPr: false, actualizado: hace(0) });
    f.repo.comentarios.set(11, [tr('factory:implementar', 'factory:en-pausa', 1)]);
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[E, 'liberar'], [11, 'aplazar']]);
  });
  test('una especificación que no libera nada no gasta el arranque', async () => {
    const f = falso(conIndice({ [T1]: ['factory:implementar'], [T2]: ['factory:pendiente'] }));
    f.repo.issues.set(11, { numero: 11, nodoId: 'I11', titulo: 'T', cuerpo: '', autor: APP, etiquetas: ['factory:en-pausa'], abierto: true, esPr: false, actualizado: hace(0) });
    f.repo.comentarios.set(11, [tr('factory:implementar', 'factory:en-pausa', 1)]);
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[11, 'reanudar']]);
  });
  test('si liberar falla después de poner la etiqueta, el arranque ya cuenta: el implementador pudo arrancar', async () => {
    const f = falso({ ...conIndice({ [T1]: ['factory:hecha'], [T2]: ['factory:pendiente'] }), antes: { 'comentar 1': () => { throw new Error('se cortó'); } } });
    f.repo.issues.set(11, { numero: 11, nodoId: 'I11', titulo: 'T', cuerpo: '', autor: APP, etiquetas: ['factory:en-pausa'], abierto: true, esPr: false, actualizado: hace(0) });
    f.repo.comentarios.set(11, [tr('factory:implementar', 'factory:en-pausa', 1)]);
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[E, 'fallo'], [11, 'aplazar']]);
    expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
  });
  test('si todas están hechas, la completa y la cierra', async () => {
    const f = falso(conIndice({ [T1]: ['factory:hecha'], [T2]: ['factory:hecha'] }));
    f.repo.issues.get(T2)!.abierto = false;
    expect((await f.correr()).hechos).toEqual([{ issue: E, hecho: 'completar', motivo: expect.any(String) }]);
    expect(f.etiquetas(E)).toEqual(['factory:hecha']);
    expect(f.repo.issues.get(E)!.abierto).toBe(false);
  });
  test('si no se sabe cuál toca, la bloquea con lo que dice el verificador, y seguirlo deja la cola siguiendo', async () => {
    const f = falso(conIndice({ [T1]: ['factory:pendiente'], [T2]: ['factory:pendiente'] }));
    f.repo.issues.get(T1)!.abierto = false;
    expect((await f.correr()).hechos[0]).toMatchObject({ issue: E, hecho: 'bloquear' });
    expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
    expect(f.ultimo(E)).not.toMatch(/ponle|vuelve a poner/);
    f.repo.issues.get(T1)!.etiquetas = ['factory:hecha'];
    f.repo.issues.get(E)!.etiquetas = ['factory:plan-aprobado'];
    await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP });
    expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
  });
  // La cuarta lectura de un issue es la de la especificación justo antes de escribir: las tres primeras, sus dos tareas y ella.
  test.each<[string, Record<number, string[]>, Partial<Issue>]>([
    ['bloquearla', { [T1]: ['factory:pendiente'], [T2]: ['factory:pendiente'] }, { etiquetas: ['factory:plan-aprobado'] }],
    ['completarla', { [T1]: ['factory:hecha'], [T2]: ['factory:hecha'] }, { etiquetas: ['factory:hecha'], abierto: false }],
  ])('si una persona cambia la especificación justo antes de %s, no la toca ni lo cuenta', async (_, estados, cambio) => {
    const f = falso({ ...conIndice(estados), antes: { 'leerIssue 4': r => { Object.assign(r.issues.get(E)!, cambio); } } });
    f.repo.issues.get(T1)!.abierto = false;
    f.repo.issues.get(T2)!.abierto = !estados[T2].includes('factory:hecha');
    expect((await f.correr()).hechos).toEqual([]);
    expect(f.llamadas.filter(l => l.startsWith('leerIssue'))).toEqual([`leerIssue ${T1}`, `leerIssue ${T2}`, `leerIssue ${E}`, `leerIssue ${E}`]);
    expect(f.repo.escrituras).toEqual([]);
  });
  test('sin arranque en esta ejecución, no libera', async () => {
    const S = 20;
    const f = falso({
      issues: [
        tarea(T1, ['factory:hecha'], 0, { cuerpo: cuerpoTarea(tareaPlan, S, 1, 2), abierto: false }),
        tarea(T2, ['factory:pendiente'], 0, { cuerpo: cuerpoTarea(tareaPlan, S, 2, 2) }),
        tarea(11, ['factory:en-pausa']), tarea(S, ['factory:en-curso'], 0, { autor: 'ana' }),
      ],
      comentarios: { [S]: [c(renderizarIndiceTareas([{ numero: T1, orden: 1 }, { numero: T2, orden: 2 }]), 10)], 11: [tr('factory:implementar', 'factory:en-pausa', 1)] },
    });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[11, 'reanudar']]);
    expect(f.etiquetas(T2)).toEqual(['factory:pendiente']);
  });
  test('si la que toca ya está en marcha, no hace nada', async () => {
    const f = falso(conIndice({ [T1]: ['factory:hecha'], [T2]: ['factory:en-revision'] }));
    expect((await f.correr()).hechos).toEqual([]);
    expect(f.repo.escrituras).toEqual([]);
  });
});

describe('qué mira', () => {
  test('solo issues abiertos con un estado de la factory; los PR y los cerrados no', async () => {
    const f = falso({ issues: [
      tarea(1, ['factory:implementar'], 7, { abierto: false }), tarea(2, ['factory:implementar'], 7, { esPr: true }), tarea(3, ['bug'], 100), tarea(4, [], 100),
    ] });
    expect((await f.correr()).hechos).toEqual([]);
    expect(f.llamadas).toEqual(['listarEjecucionesActivas', 'listarIssues', 'listarPrAbiertos']);
  });
  test('solo busca el PR fusionado de las tareas que esperan aprobación o están fusionadas', async () => {
    const f = falso({ issues: [tarea(1, ['factory:implementar'], 1), tarea(2, ['factory:esperando-aprobacion'], 1), tarea(3, ['factory:fusionada'], 1)] });
    await f.correr();
    expect(f.llamadas.filter(l => l.startsWith('leerPrFusionado'))).toHaveLength(2);
  });
  test('los estados que esperan a una persona no leen nada más', async () => {
    const f = falso({ issues: [tarea(1, ['factory:plan-propuesto'], 100), tarea(2, ['factory:pendiente'], 100), tarea(3, ['factory:bloqueada'], 100), tarea(4, ['factory:hecha'], 100)] });
    await f.correr();
    expect(f.llamadas).toEqual(['listarEjecucionesActivas', 'listarIssues', 'listarPrAbiertos']);
  });
  test('un fallo en un issue no para los demás', async () => {
    const f = falso({ issues: [tarea(1, ['factory:implementar'], 7), tarea(2, ['factory:implementar'], 7)], antes: { 'leerComentarios 1': () => { throw new Error('se cortó'); } } });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho])).toEqual([[1, 'fallo'], [2, 'reintentar']]);
  });
  test('en orden de número', async () => {
    const f = falso({ issues: [tarea(5, ['factory:implementar', 'factory:lista']), tarea(2, ['factory:implementar', 'factory:lista'])] });
    expect((await f.correr()).hechos.map(h => h.issue)).toEqual([2, 5]);
  });
  test('un login de la aplicación que no vale, lanza', async () => {
    await expect(falso().correr({ appLogin: 'ana' })).rejects.toThrow();
  });
});

describe('cabezas de los PR', () => {
  test('las de los PR abiertos de la factory en este repositorio, sin repetir', async () => {
    const otro = 'b'.repeat(40);
    const f = falso({ prs: [
      { sha: SHA }, { sha: SHA, rama: 'factory/tarea-10' }, { sha: otro, rama: 'factory/despachador-0a1b2c3', repo: 'Ana/Web' },
      { sha: 'c'.repeat(40), repo: 'x/web' }, { sha: 'd'.repeat(40), repo: '' }, { sha: 'e'.repeat(40), rama: 'feature/x' },
      { sha: 'f'.repeat(40), rama: 'x/factory/tarea-9' }, { sha: 'nohex' },
    ] });
    expect((await f.correr()).cabezas).toEqual([SHA, otro]);
  });
});

// Lo que deja la reconciliación tiene que poder leerse como siempre.
test('tras reintentar, el estado y la última transición son los de antes', async () => {
  const f = falso({ issues: [tarea(T1, ['factory:cambios-pedidos'], 7)] });
  await f.correr();
  expect(leerEstado(f.etiquetas(T1)!).estado).toBe('factory:cambios-pedidos');
  expect(f.transicion(T1)?.a).toBe('factory:cambios-pedidos');
});

describe('quién puso la etiqueta', () => {
  test('si fue alguien sin escritura, no se reintenta: se bloquea diciendo por qué', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], etiquetadoPor: { [T1]: 'eva' } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'bloquear', motivo: expect.stringContaining('permiso de escritura') }]);
    expect(f.etiquetas(T1)).toEqual(['factory:bloqueada']);
    expect(f.comentarios(T1).map(leerMarcadorReintento)).toEqual([null]);
    expect(f.ultimo(T1)).toContain('deja `factory:implementar` como su única etiqueta de estado');
  });
  test('si no se sabe quién, tampoco', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], etiquetadoPor: { [T1]: null } });
    expect((await f.correr()).hechos[0].hecho).toBe('bloquear');
  });
  test('una persona con escritura, sí', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], etiquetadoPor: { [T1]: 'ana' } });
    expect((await f.correr()).hechos[0].hecho).toBe('reintentar');
  });
  test('la aplicación, sí', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)] });
    expect((await f.correr()).hechos[0].hecho).toBe('reintentar');
    expect(f.etiquetados).toEqual([[T1, 'factory:implementar']]);
  });
  test('también antes de volver a verificar', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [`factory/tarea-${T1}`]: { numero: 15, fecha: hace(8) } }, etiquetadoPor: { [T1]: 'eva' } });
    expect((await f.correr()).hechos[0].hecho).toBe('bloquear');
    expect(f.verificadas).toEqual([]);
  });
  test('solo se mira al ir a reintentar', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 1), tarea(T2, ['factory:implementar'], 7, {}), tarea(11, ['factory:en-pausa'])],
      comentarios: { 11: [tr('factory:implementar', 'factory:en-pausa', 1)] } });
    await f.correr({ puedeEjecutar: true });
    expect(f.etiquetados.map(([n]) => n)).not.toContain(T1);
    expect(f.etiquetados.map(([n]) => n)).not.toContain(11);
  });
});

describe('la cola de la factory', () => {
  const pausada = { issues: [tarea(T1, ['factory:en-pausa'])], comentarios: { [T1]: [tr('factory:implementar', 'factory:en-pausa', 1)] } };
  test('con otra ejecución en cola o en curso, no arranca nada: podría quitarle el sitio', async () => {
    const f = falso({ ...pausada, activas: [1, 7] });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'aplazar', motivo: 'hay otra ejecución de la factory en cola o en curso' }]);
    expect(f.etiquetas(T1)).toEqual(['factory:en-pausa']);
  });
  test('la propia no cuenta', async () => {
    const f = falso({ ...pausada, activas: [1] });
    expect((await f.correr()).hechos[0].hecho).toBe('reanudar');
  });
  test('se mira una vez, antes de escribir nada: lo que escribe la reconciliación lanza ejecuciones', async () => {
    const f = falso({ issues: [tarea(2, ['factory:implementar', 'factory:lista']), ...pausada.issues], comentarios: pausada.comentarios });
    await f.correr();
    expect(f.llamadas.filter(l => l === 'listarEjecucionesActivas')).toHaveLength(1);
    expect(f.llamadas.indexOf('listarEjecucionesActivas')).toBeLessThan(f.llamadas.findIndex(l => l.startsWith('cambiarEtiquetas')));
  });
  test('con la factory parada no se mira: no se arranca nada', async () => {
    const f = falso(pausada);
    await f.correr({ puedeEjecutar: false });
    expect(f.llamadas).not.toContain('listarEjecucionesActivas');
  });
  test('lo que no arranca nada sigue: bloquear, por ejemplo', async () => {
    const f = falso({ issues: [tarea(2, ['factory:implementar', 'factory:lista'])], activas: [1, 7] });
    expect((await f.correr()).hechos[0].hecho).toBe('bloquear');
  });
});

describe('verificar al final', () => {
  const rama = `factory/tarea-${T1}`;
  test('la verificación cuenta como arranque con la factory en marcha: puede liberar la siguiente tarea', async () => {
    const f = falso({
      issues: [tarea(T1, ['factory:fusionada'], 7), tarea(T2, ['factory:en-pausa'])], fusionados: { [rama]: { numero: 15, fecha: hace(8) } },
      comentarios: { [T2]: [tr('factory:implementar', 'factory:en-pausa', 1)] },
    });
    expect((await f.correr()).hechos.map(h => [h.issue, h.hecho]).sort()).toEqual([[T1, 'reintentar'], [T2, 'aplazar']].sort());
  });
  test('va después de los demás: espera hasta 15 minutos, y lo demás se decidiría con datos viejos', async () => {
    let bloqueadaAntes = false;
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7), tarea(T2, ['factory:implementar', 'factory:lista'])], fusionados: { [rama]: { numero: 15, fecha: hace(8) } } });
    await f.correr({ verificar: async () => { bloqueadaAntes = f.etiquetas(T2)!.includes('factory:bloqueada'); return null; } });
    expect(bloqueadaAntes).toBe(true);
  });
  test('si el issue tuvo actividad desde que se listó, no se verifica', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:fusionada'], 7)], fusionados: { [rama]: { numero: 15, fecha: hace(8) } },
      antes: { 'leerIssue 1': r => { r.issues.get(T1)!.actualizado = AHORA.toISOString(); } } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'nada', motivo: 'el issue cambió: no se toca' }]);
    expect(f.verificadas).toEqual([]);
  });
});

describe('actividad', () => {
  test('si el issue tuvo actividad desde que se listó, no se reintenta', async () => {
    const f = falso({ issues: [tarea(T1, ['factory:implementar'], 7)], antes: { 'leerIssue 1': r => { r.issues.get(T1)!.actualizado = AHORA.toISOString(); } } });
    expect((await f.correr()).hechos).toEqual([{ issue: T1, hecho: 'nada', motivo: 'el issue cambió: no se toca' }]);
    expect(f.repo.escrituras).toEqual([]);
  });
});
