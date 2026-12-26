import { describe, expect, test } from 'vitest';
import { clasificarDiff } from '../scripts/lib/clasificador.js';
import { leerAprobadoras } from '../scripts/lib/config.js';
import { comentarioTransicion } from '../scripts/lib/estados.js';
import type { CheckRun, EstadoCommit, PrAbierto, Revision } from '../scripts/lib/github.js';
import { ID_APP_GITHUB_ACTIONS, PLANTILLAS, checksObligatorios } from '../scripts/lib/proyecto.js';
import {
  type EntradaPuerta, type RevisionHumana, comentariosDeVuelta, diffCompleto, elegirPr, esActualizacion, esPlantillaDespachador, estadosDeChecks, evaluarPuerta, fechasDeVuelta, hayAprobacion, hayPeticionNueva, ramaAtendida,
  resumenClasificador, revisionesHumanas, sinLasDeOtraBase, soloTocaFactoryYml, soloVistas, tituloAprobacion, tituloPrevio, veredictoDe, vueltasPosibles,
} from '../scripts/lib/puerta.js';

/** Da la vuelta al texto que le sigue, y no se ve. */
const RLO = String.fromCodePoint(0x202E);
const SHA = 'abc';
const ESPERANDO = 'factory:esperando-aprobacion';
const verdes = Object.fromEntries(['tipos', 'lint', 'tests', 'e2e', 'estatico', 'secretos', 'factory/clasificador'].map(c => [c, 'success'])) as EntradaPuerta['checks'];
const base: EntradaPuerta = {
  riesgo: 'bajo', excedeMaximo: false, shaCabeza: SHA, autorPr: 'factory-app[bot]',
  checks: verdes, checksRequeridos: [...Object.keys(verdes), 'factory/aprobacion'],
  veredictoRevisor: 'aprobado', revisiones: [], aprobadoras: ['ana'], delegada: false, estadoTarea: ESPERANDO, vueltas: [], vueltasPosibles: [],
};
const rev = (autor: string, estado: RevisionHumana['estado'], sha = SHA, fecha = '2026-01-01T00:00:00Z') => ({ autor, estado, sha, fecha });
const dia = (n: number) => `2026-01-0${n}T00:00:00Z`;

describe('evaluarPuerta, los del plan', () => {
  test('sin aprobación y sin delegación queda pendiente', () => expect(evaluarPuerta(base).conclusion).toBe('pending'));
  test('la aprobación de una aprobadora pasa por vía humana', () =>
    expect(evaluarPuerta({ ...base, revisiones: [rev('ana', 'APPROVED')] })).toMatchObject({ conclusion: 'success', via: 'humana' }));
  test('la aprobación sobre un commit anterior no cuenta', () =>
    expect(evaluarPuerta({ ...base, revisiones: [rev('ana', 'APPROVED', 'viejo')] }).conclusion).toBe('pending'));
  test('la aprobación de quien no es aprobadora no cuenta', () =>
    expect(evaluarPuerta({ ...base, revisiones: [rev('luis', 'APPROVED')] }).conclusion).toBe('pending'));
  test('el autor del PR no puede aprobarse', () =>
    expect(evaluarPuerta({ ...base, autorPr: 'ana', revisiones: [rev('ana', 'APPROVED')] }).conclusion).toBe('pending'));
  test('una petición de cambios posterior anula la aprobación', () => {
    const r = evaluarPuerta({ ...base, revisiones: [rev('ana', 'APPROVED'), rev('ana', 'CHANGES_REQUESTED', SHA, '2026-01-02T00:00:00Z')] });
    expect(r).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' });
  });
  test('delegada con riesgo bajo, veredicto y checks en verde pasa', () =>
    expect(evaluarPuerta({ ...base, delegada: true })).toMatchObject({ conclusion: 'success', via: 'delegada' }));
  test('delegada con riesgo alto espera a una persona', () =>
    expect(evaluarPuerta({ ...base, delegada: true, riesgo: 'alto' }).conclusion).toBe('pending'));
  test('delegada sin veredicto favorable no pasa', () => {
    expect(evaluarPuerta({ ...base, delegada: true, veredictoRevisor: null }).conclusion).toBe('pending');
    expect(evaluarPuerta({ ...base, delegada: true, veredictoRevisor: 'cambios' }).conclusion).toBe('pending');
  });
  test('delegada con un check requerido en rojo o ausente no pasa', () => {
    expect(evaluarPuerta({ ...base, delegada: true, checks: { ...verdes, tests: 'failure' } }).conclusion).toBe('pending');
    const { e2e, ...sinE2e } = verdes;
    expect(evaluarPuerta({ ...base, delegada: true, checks: sinE2e }).conclusion).toBe('pending');
  });
  test('un diff que excede el máximo falla aunque una persona apruebe', () =>
    expect(evaluarPuerta({ ...base, excedeMaximo: true, revisiones: [rev('ana', 'APPROVED')] }).conclusion).toBe('failure'));
  test('riesgo alto con aprobación humana pasa', () =>
    expect(evaluarPuerta({ ...base, riesgo: 'alto', revisiones: [rev('ana', 'APPROVED')] }).conclusion).toBe('success'));
});

describe('evaluarPuerta, la aprobación delegada', () => {
  const delegada = { ...base, delegada: true };

  // factory/revisor puede quedarse en success sin que la tarea haya llegado a esperar aprobación.
  test.each([
    'factory:en-revision', 'factory:implementar', 'factory:cambios-pedidos', 'factory:bloqueada', 'factory:en-pausa', 'factory:pendiente', 'factory:fusionada', null,
  ])('con la tarea en %s no pasa', estadoTarea => expect(evaluarPuerta({ ...delegada, estadoTarea })).toMatchObject({ conclusion: 'pending', via: null }));

  test.each(Object.keys(verdes))('con %s sin terminar no pasa', c =>
    expect(evaluarPuerta({ ...delegada, checks: { ...verdes, [c]: 'pending' } }).conclusion).toBe('pending'));
  test('factory/aprobacion no cuenta: es lo que se decide', () =>
    expect(evaluarPuerta({ ...delegada, checks: { ...verdes, 'factory/aprobacion': 'failure' } }).conclusion).toBe('success'));
  test('un check requerido con el nombre de algo heredado no pasa por estar', () =>
    expect(evaluarPuerta({ ...delegada, checksRequeridos: ['constructor'] }).conclusion).toBe('pending'));
  test('sin ningún check requerido no pasa', () => {
    expect(evaluarPuerta({ ...delegada, checksRequeridos: [] }).conclusion).toBe('pending');
    expect(evaluarPuerta({ ...delegada, checksRequeridos: ['factory/aprobacion'] }).conclusion).toBe('pending');
  });
  test('una petición de cambios la frena', () =>
    expect(evaluarPuerta({ ...delegada, revisiones: [rev('ana', 'CHANGES_REQUESTED')] })).toMatchObject({ conclusion: 'pending', via: null, cambiosPedidosPor: 'ana' }));
  test('con una aprobación de una persona, la vía es la humana', () =>
    expect(evaluarPuerta({ ...delegada, revisiones: [rev('ana', 'APPROVED')] }).via).toBe('humana'));
  test('un diff que excede el máximo falla', () => expect(evaluarPuerta({ ...delegada, excedeMaximo: true })).toMatchObject({ conclusion: 'failure', via: null }));
});

describe('evaluarPuerta, las revisiones', () => {
  const con = (...revisiones: RevisionHumana[]) => evaluarPuerta({ ...base, aprobadoras: ['ana', 'eva'], revisiones });

  // Con la aprobación de una persona basta, esté la tarea donde esté: ni el revisor ni el estado la pueden anular.
  test.each(['factory:en-revision', 'factory:bloqueada', null])('la aprobación de una persona vale con la tarea en %s', estadoTarea =>
    expect(evaluarPuerta({ ...base, estadoTarea, veredictoRevisor: 'cambios', checks: {}, revisiones: [rev('ana', 'APPROVED')] }).conclusion).toBe('success'));

  test('un comentario posterior no retira la aprobación', () =>
    expect(con(rev('ana', 'APPROVED', SHA, dia(1)), rev('ana', 'COMMENTED', SHA, dia(2))).conclusion).toBe('success'));
  test('un comentario solo no aprueba', () => expect(con(rev('ana', 'COMMENTED')).conclusion).toBe('pending'));
  test('un comentario posterior no retira una petición de cambios', () =>
    expect(con(rev('ana', 'CHANGES_REQUESTED', SHA, dia(1)), rev('ana', 'COMMENTED', SHA, dia(2))).cambiosPedidosPor).toBe('ana'));

  test('una aprobación descartada no cuenta', () => expect(con(rev('ana', 'DISMISSED')).conclusion).toBe('pending'));
  test('una aprobación descartada no resucita otra anterior', () =>
    expect(con(rev('ana', 'APPROVED', SHA, dia(1)), rev('ana', 'DISMISSED', SHA, dia(2))).conclusion).toBe('pending'));
  test('una petición de cambios descartada deja de contar', () =>
    expect(con(rev('ana', 'CHANGES_REQUESTED', SHA, dia(1)), rev('ana', 'DISMISSED', SHA, dia(2)))).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: null }));
  test('aprobar después de una descartada vale', () =>
    expect(con(rev('ana', 'DISMISSED', SHA, dia(1)), rev('ana', 'APPROVED', SHA, dia(2))).conclusion).toBe('success'));

  test('aprobar después de pedir cambios vale', () =>
    expect(con(rev('ana', 'CHANGES_REQUESTED', SHA, dia(1)), rev('ana', 'APPROVED', SHA, dia(2)))).toMatchObject({ conclusion: 'success', cambiosPedidosPor: null }));
  test('cuenta la más reciente por fecha, no por posición', () =>
    expect(con(rev('ana', 'CHANGES_REQUESTED', SHA, dia(2)), rev('ana', 'APPROVED', SHA, dia(1)))).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' }));
  test('con la misma fecha, la última que da la API', () => {
    expect(con(rev('ana', 'APPROVED'), rev('ana', 'CHANGES_REQUESTED')).cambiosPedidosPor).toBe('ana');
    expect(con(rev('ana', 'CHANGES_REQUESTED'), rev('ana', 'APPROVED')).conclusion).toBe('success');
  });
  test.each(['', 'ayer'])('una aprobación con la fecha %j no cuenta', fecha => expect(con(rev('ana', 'APPROVED', SHA, fecha)).conclusion).toBe('pending'));
  test('si la fecha de una petición de cambios no se entiende, frena igual', () =>
    expect(con(rev('ana', 'CHANGES_REQUESTED', SHA, ''), rev('ana', 'APPROVED', SHA, dia(1)))).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' }));

  test('lo que una aprueba y otra rechaza no pasa', () => {
    expect(con(rev('ana', 'APPROVED', SHA, dia(2)), rev('eva', 'CHANGES_REQUESTED', SHA, dia(1)))).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'eva' });
    expect(con(rev('ana', 'CHANGES_REQUESTED', SHA, dia(1)), rev('eva', 'APPROVED', SHA, dia(2)))).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' });
  });
  test('si varias piden cambios, se nombra a la última', () =>
    expect(con(rev('eva', 'CHANGES_REQUESTED', SHA, dia(2)), rev('ana', 'CHANGES_REQUESTED', SHA, dia(1))).cambiosPedidosPor).toBe('eva'));
  test('quien no es aprobadora no puede frenar', () =>
    expect(con(rev('luis', 'CHANGES_REQUESTED', SHA, dia(2)), rev('ana', 'APPROVED', SHA, dia(1)))).toMatchObject({ conclusion: 'success', cambiosPedidosPor: null }));

  // Una pestaña vieja: la persona opinó después, pero sobre otro commit. Lo prudente es no dar por buena la anterior.
  test.each(['CHANGES_REQUESTED', 'DISMISSED', 'APPROVED'] as const)('%s posterior sobre otro commit retira la aprobación de la cabeza', estado =>
    expect(con(rev('ana', 'APPROVED', SHA, dia(1)), rev('ana', estado, 'viejo', dia(2))))
      .toMatchObject({ conclusion: 'pending', cambiosPedidosPor: estado === 'CHANGES_REQUESTED' ? 'ana' : null }));
  test('un comentario posterior sobre otro commit no la retira', () =>
    expect(con(rev('ana', 'APPROVED', SHA, dia(1)), rev('ana', 'COMMENTED', 'viejo', dia(2))).conclusion).toBe('success'));
  test('una petición sobre la cabeza no se anula aprobando otro commit', () =>
    expect(con(rev('ana', 'CHANGES_REQUESTED', SHA, dia(1)), rev('ana', 'APPROVED', 'viejo', dia(2)), rev('eva', 'APPROVED', SHA, dia(3))))
      .toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' }));
  test('la aprobación de la cabeza, después de pedir cambios en otro commit, pasa', () =>
    expect(con(rev('ana', 'CHANGES_REQUESTED', 'viejo', dia(1)), rev('ana', 'APPROVED', SHA, dia(2))).conclusion).toBe('success'));

  test('una revisión sin commit no cuenta aunque falte también el de la cabeza', () =>
    expect(evaluarPuerta({ ...base, shaCabeza: '', revisiones: [rev('ana', 'APPROVED', '')] }).conclusion).toBe('pending'));

  test('los logins no distinguen mayúsculas', () => {
    expect(con(rev('ANA', 'APPROVED')).conclusion).toBe('success');
    expect(con(rev('ana', 'APPROVED', SHA, dia(1)), rev('Ana', 'CHANGES_REQUESTED', SHA, dia(2))).cambiosPedidosPor).toBe('ana');
    expect(evaluarPuerta({ ...base, aprobadoras: ['ANA'], autorPr: 'Ana', revisiones: [rev('ana', 'APPROVED')] }).conclusion).toBe('pending');
  });
  // El login acaba en el registro: es el de la lista, que está validado, y no el que da la API.
  test('a quien pide cambios se le nombra como está en la lista', () =>
    expect(evaluarPuerta({ ...base, aprobadoras: ['Ana'], revisiones: [rev('aNA', 'CHANGES_REQUESTED')] }).cambiosPedidosPor).toBe('Ana'));
  test('el autor tampoco puede pedir cambios en su PR', () =>
    expect(evaluarPuerta({ ...base, autorPr: 'ana', revisiones: [rev('ana', 'CHANGES_REQUESTED')] }).cambiosPedidosPor).toBeNull());
  test('sin aprobadoras no aprueba nadie, ni siquiera una cuenta vacía', () =>
    expect(evaluarPuerta({ ...base, aprobadoras: [], revisiones: [rev('', 'APPROVED'), rev('ana', 'APPROVED')] }).conclusion).toBe('pending'));
  test('si el PR excede el máximo y piden cambios, se sabe quién', () =>
    expect(evaluarPuerta({ ...base, excedeMaximo: true, revisiones: [rev('ana', 'CHANGES_REQUESTED')] })).toMatchObject({ conclusion: 'failure', cambiosPedidosPor: 'ana' }));
  test('el motivo es texto fijo', () => {
    for (const e of [base, { ...base, delegada: true }, { ...base, excedeMaximo: true }, { ...base, revisiones: [rev('ana', 'APPROVED')] }, { ...base, revisiones: [rev('ana', 'CHANGES_REQUESTED')] },
      { ...base, revisiones: [rev('ana', 'CHANGES_REQUESTED', 'viejo')] }]) {
      expect(evaluarPuerta(e).motivo).toMatch(/^[a-záéíóúñ ,:]+$/i);
    }
  });
  test('no cambia lo que recibe', () => {
    const revisiones = [rev('ana', 'APPROVED', SHA, dia(2)), rev('ana', 'COMMENTED', SHA, dia(1))];
    const copia = structuredClone(revisiones);
    con(...revisiones);
    evaluarPuerta({ ...base, revisiones });
    expect(revisiones).toEqual(copia);
  });
});

describe('revisionesHumanas', () => {
  const una = (estado: string): Revision => ({ id: 1, autor: 'ana', estado, sha: SHA, fecha: dia(1) });
  test.each(['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED'])('%s se queda igual', e => expect(revisionesHumanas([una(e)])).toEqual([una(e)]));
  test('la que aún no se envió se ignora', () => expect(revisionesHumanas([una('PENDING')])).toEqual([]));
  // Lo que no se conoce no aprueba, y retira lo anterior.
  test.each(['', 'approved', 'NUEVO'])('%j es como una descartada', e => expect(revisionesHumanas([una(e)])).toEqual([una('DISMISSED')]));
});

describe('leerAprobadoras', () => {
  test('una por línea, sin comentarios ni líneas en blanco', () =>
    expect(leerAprobadoras('# Personas\n\nana\n  eva-2  \n   # otra\n\n')).toEqual(['ana', 'eva-2']));
  test('con saltos de Windows y marca de orden de bytes', () =>
    expect(leerAprobadoras(`${String.fromCodePoint(0xFEFF)}ana\r\neva\r\n`)).toEqual(['ana', 'eva']));
  test('las mayúsculas se conservan, y no repite a nadie', () => expect(leerAprobadoras('Ana\nana\nANA')).toEqual(['Ana']));
  test('la de la plantilla se entiende', () => expect(leerAprobadoras('# Personas que pueden aprobar.\njordin-garcia\n')).toEqual(['jordin-garcia']));
  test.each([null, '', '\n \n', '# solo comentarios\n'])('si falta o está vacía (%j), lanza', v => expect(() => leerAprobadoras(v)).toThrow(/aprobadoras/));
  // Una línea que no se entiende invalida la lista entera: no se adivina quién puede aprobar.
  test.each([
    'factory-app[bot]', '@ana', 'ana eva', 'ana # jefa', 'ana,eva', '-ana', 'ana@example.com', '<!-- ana -->', 'ána', `a${'b'.repeat(39)}`, 'ana\teva', '*',
  ])('con la línea %j, lanza', linea => expect(() => leerAprobadoras(`eva\n${linea}\n`)).toThrow(/aprobadoras/));
  test('el error no repite lo que había', () => {
    try {
      leerAprobadoras('TEXTO RARO');
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain('TEXTO');
    }
  });
});

describe('ramaAtendida', () => {
  test('una tarea', () => expect(ramaAtendida('factory/tarea-12')).toEqual({ tipo: 'tarea', issue: 12 }));
  test('una actualización del despachador', () => expect(ramaAtendida('factory/despachador-0a1b2c3')).toEqual({ tipo: 'despachador' }));
  test.each([
    'factory/tarea-', 'factory/tarea-0', 'factory/tarea-07', 'factory/tarea-7a', 'factory/tarea-7/x', 'factory/tarea--7', 'x/factory/tarea-7', 'factory/tarea-7\n',
    'Factory/tarea-7', 'factory/tarea-٧', 'factory/tarea-99999999999999999999', 'factory/despachador-', 'factory/despachador-0a1b2c', 'factory/despachador-0a1b2c34',
    'factory/despachador-0A1B2C3', 'factory/despachador-xyzxyzx', 'factory/claude-code-2.1.332', 'main', '',
  ])('%j no es de la factory', rama => expect(ramaAtendida(rama)).toBeNull());
});

describe('elegirPr', () => {
  const pr = (p: Partial<PrAbierto> = {}): PrAbierto => ({ numero: 12, rama: 'factory/tarea-7', repo: 'a/b', sha: SHA, base: 'main', autor: 'factory-app[bot]', ...p });
  const elegir = (...prs: PrAbierto[]) => elegirPr(prs, SHA, 'a/b');

  test('el de ese commit', () =>
    expect(elegir(pr({ numero: 1, sha: 'otro' }), pr())).toEqual({ tipo: 'uno', pr: pr(), rama: { tipo: 'tarea', issue: 7 } }));
  test('el nombre del repositorio no distingue mayúsculas', () => expect(elegir(pr({ repo: 'A/B' })).tipo).toBe('uno'));
  test.each([
    ['ninguno', []], ['de un fork', [pr({ repo: 'x/b' })]], ['de un fork borrado', [pr({ repo: '' })]], ['hacia otra rama', [pr({ base: 'otra' })]],
    ['de otra rama', [pr({ rama: 'arreglo' })]], ['de una rama que imita el nombre', [pr({ rama: 'factory/tarea-7x' })]], ['de otro commit', [pr({ sha: 'otro' })]],
  ] as [string, PrAbierto[]][])('%s: no hay nada que hacer', (_, prs) => expect(elegir(...prs)).toEqual({ tipo: 'ninguno' }));
  // Un check es del commit: el de un PR valdría también para el otro.
  test.each([
    ['de otra tarea', pr({ numero: 13, rama: 'factory/tarea-8' })], ['de una rama cualquiera', pr({ numero: 13, rama: 'arreglo' })],
  ])('si hay otro %s con el mismo commit, no se elige', (_, otro) => {
    expect(elegir(pr(), otro)).toEqual({ tipo: 'varios' });
    expect(elegir(otro, pr())).toEqual({ tipo: 'varios' });
  });
  // Con más de una página, uno que se abra o se cierre mientras se leen puede repetir otro.
  test('el mismo dos veces en la lista es uno', () => expect(elegir(pr(), pr())).toMatchObject({ tipo: 'uno', pr: { numero: 12 } }));
  // Si no, cualquiera podría frenar un PR abriendo otro con su commit.
  test.each([['de un fork', pr({ numero: 13, repo: 'x/b' })], ['hacia otra rama', pr({ numero: 13, base: 'otra' })]])('otro %s con el mismo commit no estorba', (_, otro) =>
    expect(elegir(otro, pr())).toMatchObject({ tipo: 'uno', pr: { numero: 12 } }));
  test('dos de ramas ajenas con el mismo commit no son asunto de la puerta', () =>
    expect(elegir(pr({ rama: 'x' }), pr({ rama: 'y' }))).toEqual({ tipo: 'ninguno' }));
});

describe('estadosDeChecks', () => {
  const APP = 99;
  const run = (p: Partial<CheckRun> = {}): CheckRun =>
    ({ id: 1, nombre: 'tests', app: ID_APP_GITHUB_ACTIONS, suite: 1, estado: 'completed', conclusion: 'success', titulo: '', ...p });
  const de = (...runs: CheckRun[]) => estadosDeChecks(runs, ['tests', 'factory/clasificador'], APP);

  test('en verde', () => expect(de(run())).toEqual({ tests: 'success' }));
  test('el que no está no sale', () => expect(de()).toEqual({}));
  test('solo salen los que se piden', () => expect(de(run({ nombre: 'otro' }))).toEqual({}));

  test.each([APP, 1, 0])('uno de ci publicado por la aplicación %s no cuenta', app => expect(de(run({ app }))).toEqual({}));
  test('uno de la factory solo cuenta si lo publicó la aplicación', () => {
    expect(de(run({ nombre: 'factory/clasificador', app: APP }))).toEqual({ 'factory/clasificador': 'success' });
    expect(de(run({ nombre: 'factory/clasificador' }))).toEqual({});
  });
  test('uno falso no tapa al bueno', () => {
    expect(de(run({ id: 1, conclusion: 'failure' }), run({ id: 2, app: 1 }))).toEqual({ tests: 'failure' });
    expect(de(run({ id: 1 }), run({ id: 2, app: 1, conclusion: 'failure' }))).toEqual({ tests: 'success' });
  });

  // GitHub da por buenos skipped y neutral; la puerta no: no demuestran que se haya comprobado nada.
  test.each(['failure', 'neutral', 'skipped', 'cancelled', 'timed_out', 'action_required', 'stale', 'startup_failure', 'otra', null])(
    'terminado en %s no es success', conclusion => expect(de(run({ conclusion }))).toEqual({ tests: 'failure' }));
  test.each(['queued', 'in_progress', 'waiting', 'requested', 'pending', 'otro'])('en %s está sin terminar, aunque traiga una conclusión', estado =>
    expect(de(run({ estado }))).toEqual({ tests: 'pending' }));

  test('al relanzarlo cuenta el más nuevo de su grupo, por id', () => {
    expect(de(run({ id: 2 }), run({ id: 1, conclusion: 'failure' }))).toEqual({ tests: 'success' });
    expect(de(run({ id: 1 }), run({ id: 2, conclusion: 'failure' }))).toEqual({ tests: 'failure' });
    expect(de(run({ id: 10 }), run({ id: 9, estado: 'in_progress' }))).toEqual({ tests: 'success' });
    expect(de(run({ id: 1 }), run({ id: 2, estado: 'in_progress', conclusion: null }))).toEqual({ tests: 'pending' });
  });
  test('si hay varios grupos, todos tienen que estar en verde', () => {
    expect(de(run({ id: 1, suite: 1, conclusion: 'failure' }), run({ id: 2, suite: 2 }))).toEqual({ tests: 'failure' });
    expect(de(run({ id: 2, suite: 1 }), run({ id: 1, suite: 2, conclusion: 'failure' }))).toEqual({ tests: 'failure' });
    expect(de(run({ id: 1, suite: 1 }), run({ id: 2, suite: 2, estado: 'queued' }))).toEqual({ tests: 'pending' });
    expect(de(run({ id: 1, suite: 1, conclusion: 'failure' }), run({ id: 2, suite: 2, estado: 'queued' }))).toEqual({ tests: 'failure' });
    expect(de(run({ id: 1, suite: 1 }), run({ id: 2, suite: 2 }))).toEqual({ tests: 'success' });
  });
  test.each(PLANTILLAS)('los obligatorios de %s salen todos', plantilla => {
    const obligatorios = checksObligatorios(plantilla);
    const runs = obligatorios.map((nombre, i) => run({ id: i, nombre, app: nombre.startsWith('factory/') ? APP : ID_APP_GITHUB_ACTIONS }));
    expect(Object.keys(estadosDeChecks(runs, obligatorios, APP))).toEqual(obligatorios);
  });
});

describe('veredictoDe', () => {
  const APP = 'factory-app[bot]';
  const e = (p: Partial<EstadoCommit> = {}): EstadoCommit => ({ id: 1, contexto: 'factory/revisor', estado: 'success', autor: APP, ...p });
  test('aprobado', () => expect(veredictoDe([e()], APP)).toBe('aprobado'));
  test('cambios', () => expect(veredictoDe([e({ estado: 'failure' })], APP)).toBe('cambios'));
  test.each(['pending', 'error', 'otro', ''])('con %j no hay veredicto', estado => expect(veredictoDe([e({ estado })], APP)).toBeNull());
  test('sin estados no hay veredicto', () => expect(veredictoDe([], APP)).toBeNull());
  test.each(['github-actions[bot]', 'ana', '', 'factory-app'])('el que publicó %j no cuenta', autor => {
    expect(veredictoDe([e({ autor })], APP)).toBeNull();
    expect(veredictoDe([e({ id: 1, estado: 'failure' }), e({ id: 2, autor })], APP)).toBe('cambios');
  });
  test('otro contexto no cuenta', () => expect(veredictoDe([e({ contexto: 'factory/otro' })], APP)).toBeNull());
  test('cuenta el último, por id y no por posición', () => {
    expect(veredictoDe([e({ id: 1 }), e({ id: 2, estado: 'pending' })], APP)).toBeNull();
    expect(veredictoDe([e({ id: 2, estado: 'pending' }), e({ id: 1 })], APP)).toBeNull();
    expect(veredictoDe([e({ id: 10 }), e({ id: 9, estado: 'failure' })], APP)).toBe('aprobado');
  });
  test('sin login de la aplicación no vale ninguno', () => expect(veredictoDe([e({ autor: '' })], '')).toBeNull());
});

describe('diffCompleto', () => {
  const a = (n = 1, resto = {}) => Array.from({ length: n }, (_, i) => ({ ruta: `src/${i}.ts`, adiciones: 1, eliminaciones: 0, ...resto }));
  test('están todos', () => expect(diffCompleto(a(3), 3)).toBe(true));
  test.each([[2, 3], [4, 3], [0, 0], [0, 1]])('con %i de %i no se sabe el diff entero', (n, total) => expect(diffCompleto(a(n), total)).toBe(false));
  // La API no da más de 3000: con 3000 justos no se sabe si hay más.
  test.each([[2999, true], [3000, false], [3001, false]])('con %i archivos: %s', (n, esperado) => expect(diffCompleto(a(n), n)).toBe(esperado));
  test.each([NaN, -1, 1.5, undefined])('unas líneas que no se entienden (%s) no valen', n => {
    expect(diffCompleto(a(1, { adiciones: n }), 1)).toBe(false);
    expect(diffCompleto(a(1, { eliminaciones: n }), 1)).toBe(false);
  });
  test('un archivo sin ruta no vale', () => expect(diffCompleto(a(1, { ruta: '' }), 1)).toBe(false));
});

describe('soloTocaFactoryYml', () => {
  const f = { ruta: '.github/workflows/factory.yml', adiciones: 2, eliminaciones: 2 };
  test('el factory.yml y nada más', () => expect(soloTocaFactoryYml([f])).toBe(true));
  test.each([
    ['nada', []], ['otro archivo', [{ ...f, ruta: '.github/workflows/ci.yml' }]], ['algo más', [f, { ...f, ruta: 'src/a.ts' }]],
    ['un renombrado', [{ ...f, rutaAnterior: '.github/workflows/otro.yml' }]],
  ])('%s: no', (_, archivos) => expect(soloTocaFactoryYml(archivos)).toBe(false));
});

describe('resumenClasificador', () => {
  const config = { rutasSensibles: ['secreto/**'], maxLineasDiff: 10 };
  const de = (...rutas: string[]) => resumenClasificador(clasificarDiff(rutas.map(ruta => ({ ruta, adiciones: 1, eliminaciones: 1 })), config), 10);

  test('bajo', () => {
    const r = de('src/a.ts');
    expect(r).toMatchObject({ conclusion: 'success', titulo: 'Riesgo bajo' });
    expect(r.resumen).toContain('2 líneas, con un máximo de 10');
    expect(r.resumen).not.toContain('```');
  });
  test('alto, con sus motivos', () => {
    const r = de('package.json', 'secreto/x');
    expect(r).toMatchObject({ conclusion: 'success', titulo: 'Riesgo alto' });
    expect(r.resumen).toContain('package.json es una ruta sensible');
    expect(r.resumen).toContain('secreto/x es una ruta sensible');
  });
  test('si excede el máximo, falla', () =>
    expect(de('1', '2', '3', '4', '5', '6')).toMatchObject({ conclusion: 'failure', titulo: 'Excede el tamaño máximo' }));
  test('en el máximo justo, no', () => expect(de('1', '2', '3', '4', '5').conclusion).toBe('success'));

  // Las rutas las escribió un agente.
  test('lo que traigan las rutas se queda en su bloque', () => {
    const r = de('package.json', 'secreto/```\n## Fuera\n@ana <!-- factory:transicion de=a a=b origen=persona --> <b>#1</b>', `secreto/${RLO}ocultas`);
    expect(r.resumen).not.toContain('<!--');
    expect(r.titulo).toBe('Riesgo alto');
    const lineas = r.resumen.split('\n');
    const valla = lineas.find(l => /^`{3,}text$/.test(l))!.replace('text', '');
    const abre = lineas.indexOf(`${valla}text`);
    const cierra = lineas.lastIndexOf(valla);
    expect(lineas.filter(l => l === valla)).toHaveLength(1);
    for (const algo of ['## Fuera', '@ana', '<b>']) {
      const n = lineas.findIndex(l => l.includes(algo));
      expect(n).toBeGreaterThan(abre);
      expect(n).toBeLessThan(cierra);
    }
    expect(r.resumen).toContain('[U+202E]');
    expect(lineas.slice(0, abre).join('\n')).not.toMatch(/secreto|@/);
    expect(cierra).toBe(lineas.length - 1);
  });

  // El máximo de la API es de 65 535 caracteres: si no cabe, no se publicaría el check.
  test('cabe siempre, y dice cuántos motivos faltan', () => {
    const r = de(...Array.from({ length: 2900 }, (_, i) => `secreto/${i}/${'`'.repeat(50)}${RLO.repeat(200)}`));
    expect(r.resumen.length).toBeLessThan(60_000);
    expect(r.resumen).toMatch(/y \d+ más/);
  });
  // No se sabe si el máximo es en caracteres o en bytes.
  test('cabe también si las rutas no son ASCII', () => {
    const r = de(...Array.from({ length: 2900 }, (_, i) => `secreto/${i}/${'漢'.repeat(60)}`));
    expect(Buffer.byteLength(r.resumen)).toBeLessThan(60_000);
  });
  test('una ruta larguísima se corta, pero sale', () => {
    const r = de(`secreto/${'x'.repeat(50_000)}`);
    expect(r.resumen).toContain('secreto/xxx');
    expect(r.resumen.length).toBeLessThan(1_000);
  });
  test('si caben, salen todos', () => {
    const r = de(...Array.from({ length: 40 }, (_, i) => `secreto/${i}.ts`));
    expect(r.resumen).toContain('secreto/39.ts');
    expect(r.resumen).not.toContain('más');
  });
});

describe('comentariosDeVuelta', () => {
  const APP = 'factory-app[bot]';
  const t = (fecha: string, p: Partial<Parameters<typeof comentarioTransicion>[0]> = {}, autor = APP) =>
    ({ autor, fecha, cuerpo: comentarioTransicion({ de: ESPERANDO, a: 'factory:cambios-pedidos', origen: 'persona', motivo: '', ...p }) });

  test('cuándo volvió la tarea al implementador porque lo pidió una persona', () => expect(comentariosDeVuelta([t(dia(4)), t(dia(1))], APP).map(c => c.fecha)).toEqual([dia(1), dia(4)]));
  test.each([
    ['del revisor', t(dia(4), { origen: 'revisor' })], ['del sistema', t(dia(4), { origen: 'sistema' })], ['hacia otro estado', t(dia(4), { a: 'factory:fusionada' })],
    ['desde otro estado', t(dia(4), { de: 'factory:en-revision' })], ['que no escribió la aplicación', t(dia(4), {}, 'ana')], ['que no lo es', { ...t(dia(4)), cuerpo: 'hola' }],
  ])('una transición %s no cuenta', (_, c) => expect(comentariosDeVuelta([c], APP)).toEqual([]));
});

describe('vueltasPosibles', () => {
  const APP = 'factory-app[bot]';
  const t = (fecha: string, p: Partial<Parameters<typeof comentarioTransicion>[0]> = {}, autor = APP) =>
    ({ autor, fecha, cuerpo: comentarioTransicion({ de: ESPERANDO, a: 'factory:cambios-pedidos', origen: 'persona', motivo: '', ...p }) });

  const puesta = (fecha: string, actor = 'ana') => ({ fecha, actor });
  const delRevisor = (fecha: string) => t(fecha, { de: 'factory:en-revision', origen: 'revisor' });
  // Es la salida natural si la tarea no esperaba aprobación, y no deja ningún comentario de la aplicación.
  test('cuenta si la etiqueta la puso una persona', () => expect(vueltasPosibles([], [puesta(dia(2))], APP)).toEqual([dia(2)]));
  test('cuenta también un comentario de vuelta si falta su etiqueta', () => {
    expect(vueltasPosibles([t(dia(3))], [], APP)).toEqual([dia(3)]);
    expect(vueltasPosibles([t(dia(3))], [puesta(dia(4), APP)], APP)).toEqual([dia(3), dia(4)]);
    expect(vueltasPosibles([t(dia(3))], [puesta(dia(2))], APP)).toEqual([dia(3), dia(2)]);
  });
  // Lo que se pidió entre la etiqueta y el comentario no lo leyó nadie: tiene que poder volver.
  test('con su etiqueta, cuenta la de la etiqueta y no la suya', () => expect(vueltasPosibles([t(dia(3))], [puesta(dia(2), APP)], APP)).toEqual([dia(2)]));
  // El proceso pudo morir entre la etiqueta y el comentario: el implementador arrancó igual.
  test('cuenta si la puso la aplicación y no se sabe por qué', () => expect(vueltasPosibles([], [puesta(dia(2), APP)], APP)).toEqual([dia(2)]));
  test('no cuenta si la puso la aplicación por el revisor', () => {
    expect(vueltasPosibles([delRevisor(dia(2))], [puesta(dia(2), APP)], APP)).toEqual([]);
    expect(vueltasPosibles([delRevisor('2026-01-02T00:00:03Z')], [puesta(dia(2), APP)], APP)).toEqual([]);
  });
  test('cada vez que se puso se mira con su comentario, estén en el orden que estén', () => {
    const puestas = [puesta(dia(5), APP), puesta(dia(1), APP), puesta(dia(3), APP)];
    expect(vueltasPosibles([delRevisor(dia(3))], puestas, APP)).toEqual([dia(1), dia(5)]);
    expect(vueltasPosibles([delRevisor(dia(1)), delRevisor(dia(5))], puestas, APP)).toEqual([dia(3)]);
  });
  test('un comentario del revisor anterior a la etiqueta es de otra vez', () => expect(vueltasPosibles([delRevisor(dia(1))], [puesta(dia(2), APP)], APP)).toEqual([dia(2)]));
  test('una transición del revisor hacia otro estado no tiene que ver', () =>
    expect(vueltasPosibles([t(dia(2), { de: 'factory:en-revision', a: ESPERANDO, origen: 'revisor' })], [puesta(dia(2), APP)], APP)).toEqual([dia(2)]));
  test('ni un comentario que lo imita', () => expect(vueltasPosibles([{ ...delRevisor(dia(2)), autor: 'ana' }], [puesta(dia(2), APP)], APP)).toEqual([dia(2)]));
  test('la que puso una persona cuenta aunque el revisor comentara después', () => expect(vueltasPosibles([delRevisor(dia(3))], [puesta(dia(2))], APP)).toEqual([dia(2)]));
});

describe('hayPeticionNueva', () => {
  const e = { ...base, aprobadoras: ['ana', 'eva'], revisiones: [rev('ana', 'CHANGES_REQUESTED', SHA, dia(3))] };
  const con = (...vueltas: string[]) => hayPeticionNueva({ ...e, vueltas });

  test('si nadie la atendió, sí', () => expect(con()).toBe(true));
  test('si ya se atendió, no', () => expect(con(dia(4))).toBe(false));
  test('con la misma fecha, ya se atendió', () => expect(con(dia(3))).toBe(false));
  test('si lo que se atendió fue otra anterior, sí', () => expect(con(dia(2))).toBe(true));
  test('cuenta la última atendida, estén en el orden que estén', () => {
    expect(con(dia(4), dia(1))).toBe(false);
    expect(con(dia(1), dia(4))).toBe(false);
  });
  test('si nadie pide cambios, no', () => expect(hayPeticionNueva({ ...e, revisiones: [rev('ana', 'APPROVED')] })).toBe(false));

  // Pedir cambios y que alguien ponga la rama al día enseguida: la petición no se puede perder.
  test('una de un commit anterior que nadie atendió también lo es', () => {
    const revisiones = [rev('ana', 'CHANGES_REQUESTED', 'viejo', dia(3))];
    expect(hayPeticionNueva({ ...e, revisiones })).toBe(true);
    expect(hayPeticionNueva({ ...e, revisiones, vueltas: [dia(4)] })).toBe(false);
    expect(hayPeticionNueva({ ...e, revisiones, vueltas: [dia(2)] })).toBe(true);
  });
  test.each(['APPROVED', 'DISMISSED'] as const)('salvo que después dijera otra cosa: %s', estado =>
    expect(hayPeticionNueva({ ...e, revisiones: [rev('ana', 'CHANGES_REQUESTED', 'viejo', dia(3)), rev('ana', estado, SHA, dia(4))] })).toBe(false));
  test('un comentario posterior no la retira', () =>
    expect(hayPeticionNueva({ ...e, revisiones: [rev('ana', 'CHANGES_REQUESTED', 'viejo', dia(3)), rev('ana', 'COMMENTED', SHA, dia(4))] })).toBe(true));
  test('la de quien no es aprobadora no cuenta', () => expect(hayPeticionNueva({ ...e, revisiones: [rev('luis', 'CHANGES_REQUESTED', 'viejo', dia(3))] })).toBe(false));

  test('basta con que una de las peticiones sea nueva', () => {
    const revisiones = [rev('eva', 'CHANGES_REQUESTED', SHA, dia(5)), rev('ana', 'CHANGES_REQUESTED', SHA, dia(3))];
    expect(hayPeticionNueva({ ...e, revisiones, vueltas: [dia(4)] })).toBe(true);
    expect(hayPeticionNueva({ ...e, revisiones: revisiones.toReversed(), vueltas: [dia(4)] })).toBe(true);
  });
  // Frena, pero lo último que dijo no es pedir cambios: no hay nada nuevo que atender.
  test('si después aprobó otro commit, no es nueva', () =>
    expect(hayPeticionNueva({ ...e, revisiones: [rev('ana', 'CHANGES_REQUESTED', SHA, dia(3)), rev('ana', 'APPROVED', 'viejo', dia(4))] })).toBe(false));
  test('una posterior sobre otro commit es nueva, aunque la de la cabeza ya se atendiera', () =>
    expect(hayPeticionNueva({ ...e, revisiones: [rev('ana', 'CHANGES_REQUESTED', SHA, dia(2)), rev('ana', 'CHANGES_REQUESTED', 'viejo', dia(4))], vueltas: [dia(3)] })).toBe(true));
  // Si no se sabe cuándo se pidió, se atiende una vez y no más: si no, cada evento lanzaría un implementador.
  test('con una fecha que no se entiende, solo la primera vez', () => {
    const sinFecha = { ...e, revisiones: [rev('ana', 'CHANGES_REQUESTED', SHA, '')] };
    expect(hayPeticionNueva(sinFecha)).toBe(true);
    expect(hayPeticionNueva({ ...sinFecha, vueltas: [dia(1)] })).toBe(false);
  });
  test('si la fecha de lo atendido no se entiende, se da por atendida', () => expect(con('')).toBe(false));
});

// La etiqueta sola no demuestra que el implementador llegara a leer la petición: evita lanzar otro, pero no deja pasar nada.
describe('una petición que quizá se atendió', () => {
  const vieja = rev('ana', 'CHANGES_REQUESTED', 'viejo', dia(2));
  const e = { ...base, aprobadoras: ['ana', 'eva'], revisiones: [vieja], vueltasPosibles: [dia(3)] };
  test('no es nueva', () => expect(hayPeticionNueva(e)).toBe(false));
  test('pero frena la aprobación delegada', () => expect(evaluarPuerta({ ...e, delegada: true })).toMatchObject({ conclusion: 'pending', via: null, cambiosPedidosPor: 'ana' }));
  test('y consta si otra persona aprueba', () =>
    expect(evaluarPuerta({ ...e, revisiones: [vieja, rev('eva', 'APPROVED', SHA, dia(4))] })).toMatchObject({ via: 'humana', cambiosPedidosPor: 'ana' }));
  test('una posterior a la etiqueta es nueva', () => expect(hayPeticionNueva({ ...e, vueltasPosibles: [dia(1)] })).toBe(true));
});

describe('una petición de un commit anterior', () => {
  const vieja = rev('ana', 'CHANGES_REQUESTED', 'viejo', dia(2));
  const con = (p: Partial<EntradaPuerta> = {}) => evaluarPuerta({ ...base, aprobadoras: ['ana', 'eva'], revisiones: [vieja], ...p });

  test('si nadie la atendió, sigue pendiente', () => expect(con()).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' }));
  test('y frena la aprobación delegada', () => expect(con({ delegada: true })).toMatchObject({ conclusion: 'pending', via: null, cambiosPedidosPor: 'ana' }));
  // Para dejar pasar, lo que no se entiende no demuestra nada.
  test('si no se sabe cuándo se atendió o se pidió, sigue pendiente', () => {
    expect(con({ vueltas: [''], delegada: true })).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' });
    expect(con({ revisiones: [{ ...vieja, fecha: '' }], vueltas: [dia(3)], delegada: true })).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' });
  });
  test('atendida en el mismo segundo, o antes de otra vuelta', () => {
    expect(con({ vueltas: [dia(2)], delegada: true }).conclusion).toBe('success');
    expect(con({ vueltas: [dia(1), dia(3)], delegada: true }).conclusion).toBe('success');
    expect(con({ vueltas: [dia(1)], delegada: true }).conclusion).toBe('pending');
  });
  test('si ya se atendió, no', () => {
    expect(con({ vueltas: [dia(3)] })).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: null });
    expect(con({ vueltas: [dia(3)], delegada: true })).toMatchObject({ conclusion: 'success', via: 'delegada', cambiosPedidosPor: null });
  });
  // La Tarea 19 no puede contarla como aprobada sin cambios.
  test('otra aprobadora puede aprobar la cabeza, pero consta quién los pidió', () =>
    expect(con({ revisiones: [vieja, rev('eva', 'APPROVED', SHA, dia(3))] })).toMatchObject({ conclusion: 'success', via: 'humana', cambiosPedidosPor: 'ana' }));
  test('si la aprueba quien la pidió, ya no consta', () =>
    expect(con({ revisiones: [vieja, rev('ana', 'APPROVED', SHA, dia(3))] })).toMatchObject({ conclusion: 'success', cambiosPedidosPor: null }));
  test('una de la cabeza frena aunque ya se atendiera', () =>
    expect(con({ revisiones: [rev('ana', 'CHANGES_REQUESTED', SHA, dia(2)), rev('eva', 'APPROVED', SHA, dia(3))], vueltas: [dia(4)] })).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' }));
  test('se nombra a quien pidió lo último', () =>
    expect(con({ revisiones: [vieja, rev('eva', 'CHANGES_REQUESTED', SHA, dia(1))] }).cambiosPedidosPor).toBe('ana'));
});

// GitHub cambia el commit de una aprobación ya enviada al subir otro: comprobado en proyecto-prueba el 2026-12-01.
describe('soloVistas', () => {
  const subida = { sha: SHA, fecha: dia(2) };
  const ap = (fecha: string, sha = SHA) => ({ ...rev('ana', 'APPROVED', sha, fecha), id: 1 });
  const fechas = (creada: string, cambiada: string) => ({ 1: { creada, cambiada } });
  const vale = (r: RevisionHumana & { id: number }, f: Record<number, { creada: string; cambiada: string }>, s: { sha: string; fecha: string } | null = subida) =>
    soloVistas([r], f, SHA, s).revisiones[0].sha === SHA;

  test('enviada después de subir la cabeza y sin tocar desde entonces: vale', () => expect(vale(ap(dia(3)), fechas(dia(3), dia(3)))).toBe(true));
  test('empezada y enviada después, también', () => expect(vale(ap(dia(4)), fechas(dia(3), dia(4)))).toBe(true));
  // Si GitHub moviera la aprobación en el mismo segundo en que se envía, las fechas no lo dirían: hace falta un margen.
  test.each([['2026-01-02T00:00:01Z', false], ['2026-01-02T00:00:59Z', false], ['2026-01-02T00:01:00Z', false], ['2026-01-02T00:01:01Z', true]])('enviada a las %s: %s', (f, esperado) =>
    expect(vale(ap(f), fechas(f, f))).toBe(esperado));
  test('empezada dentro del margen y enviada fuera, no vale', () => expect(vale(ap(dia(3)), fechas('2026-01-02T00:00:30Z', dia(3)))).toBe(false));
  // Al enviarla, GitHub a veces anota el cambio un segundo después: comprobado el 2026-12-01 con `gh pr review --approve`.
  test.each([[0, true], [1, true], [5, true], [6, false], [60, false], [-1, false]])('si consta cambiada %i segundos después de enviarse: %s', (s, esperado) =>
    expect(vale(ap(dia(3)), fechas(dia(3), new Date(Date.parse(dia(3)) + s * 1000).toISOString()))).toBe(esperado));
  // Una subida justo después de enviarla la mueve enseguida: la delata la hora de la subida, no la del cambio.
  test('movida por una subida de un segundo después, no vale', () =>
    expect(vale(ap(dia(3)), fechas(dia(3), '2026-01-03T00:00:02Z'), { sha: SHA, fecha: '2026-01-03T00:00:01Z' })).toBe(false));
  test('empezada o enviada justo en el margen, no vale', () => {
    expect(vale(ap(dia(3)), fechas('2026-01-02T00:01:00Z', dia(3)))).toBe(false);
    expect(vale(ap('2026-01-02T00:01:00Z'), fechas(dia(3), '2026-01-02T00:01:00Z'))).toBe(false);
  });
  test.each([
    ['enviada antes de subir la cabeza', ap(dia(1)), fechas(dia(1), dia(1))], ['la que reancló GitHub: enviada antes y cambiada después', ap(dia(1)), fechas(dia(1), dia(2))],
    ['en el mismo segundo', ap(dia(2)), fechas(dia(2), dia(2))], ['enviada antes aunque conste empezada después', ap(dia(1)), fechas(dia(3), dia(1))],
    ['enviada en el mismo segundo aunque conste empezada después', ap(dia(2)), fechas(dia(3), dia(2))], ['empezada antes y enviada después', ap(dia(3)), fechas(dia(1), dia(3))], ['empezada en el mismo segundo', ap(dia(3)), fechas(dia(2), dia(3))],
    ['tocada después de enviarla', ap(dia(3)), fechas(dia(3), dia(4))], ['sin sus fechas', ap(dia(3)), {}],
    ['con la fecha de empezarla ilegible', ap(dia(3)), fechas('', dia(3))], ['con la de cambiarla ilegible', ap(dia(3)), fechas(dia(3), '')], ['con todas ilegibles', ap(''), fechas('', '')],
  ])('%s: no vale', (_, r, f) => expect(vale(r, f)).toBe(false));
  test.each([
    ['no se sabe cuándo se subió', null], ['lo último que consta es otro commit', { sha: 'otro', fecha: dia(1) }], ['se borró la rama', { sha: '0'.repeat(40), fecha: dia(1) }],
    ['la fecha no se entiende', { sha: SHA, fecha: 'ayer' }], ['no hay fecha', { sha: SHA, fecha: '' }],
  ])('si %s, no vale ninguna', (_, s) => expect(vale(ap(dia(3)), fechas(dia(3), dia(3)), s)).toBe(false));
  test('una fecha escrita de otra forma es la misma', () => expect(vale(ap('2026-01-03T00:00:00Z'), fechas('2026-01-03T00:00:00.000Z', '2026-01-03T01:00:00+01:00'))).toBe(true));

  test('la de otro commit se queda en el suyo', () => expect(soloVistas([ap(dia(1), 'viejo')], {}, SHA, subida).revisiones[0].sha).toBe('viejo'));
  // Frenar de más es lo prudente: si no se sabe de qué commit es, se queda en el que dice GitHub.
  test.each(['CHANGES_REQUESTED', 'DISMISSED', 'COMMENTED'] as const)('%s se queda como está', estado => {
    const r = { ...ap(dia(1)), estado };
    for (const s of [subida, null]) expect(soloVistas([r], {}, SHA, s).revisiones).toEqual([r]);
  });
  test('dice de quién dejó alguna fuera', () => {
    expect(soloVistas([ap(dia(1))], fechas(dia(1), dia(1)), SHA, subida).fuera).toEqual(['ana']);
    expect(soloVistas([ap(dia(3)), ap(dia(1), 'viejo')], fechas(dia(3), dia(3)), SHA, subida).fuera).toEqual([]);
  });
  test('cada una, con sus fechas', () => {
    const eva = { ...rev('eva', 'APPROVED', SHA, dia(4)), id: 2 };
    const f = { 1: { creada: dia(3), cambiada: dia(5) }, 2: { creada: dia(4), cambiada: dia(4) } };
    expect(soloVistas([ap(dia(3)), eva], f, SHA, subida)).toEqual({ revisiones: [{ ...ap(dia(3)), sha: '' }, eva], fuera: ['ana'] });
    expect(soloVistas([eva, ap(dia(3))], f, SHA, subida)).toEqual({ revisiones: [eva, { ...ap(dia(3)), sha: '' }], fuera: ['ana'] });
  });
  test('la que no vale tapa una anterior que sí valía', () => {
    const { revisiones } = soloVistas([{ ...ap(dia(3)), id: 1 }, { ...ap(dia(4)), id: 2 }], { 1: { creada: dia(3), cambiada: dia(3) }, 2: { creada: dia(4), cambiada: dia(5) } }, SHA, subida);
    expect(evaluarPuerta({ ...base, revisiones }).conclusion).toBe('pending');
  });
  test('una petición sobre la cabeza no la retira una aprobación que no vale', () => {
    const { revisiones } = soloVistas([{ ...rev('ana', 'CHANGES_REQUESTED', SHA, dia(3)), id: 2 }, ap(dia(4))], fechas(dia(1), dia(4)), SHA, subida);
    expect(evaluarPuerta({ ...base, revisiones })).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' });
  });
  // Volver a un commit que una persona rechazó, o no saber cuándo se subió, no puede quitar su petición de en medio.
  test.each([[null], [{ sha: SHA, fecha: dia(9) }], [{ sha: 'otro', fecha: dia(1) }]])('con la petición ya atendida y la subida en %j, la delegada sigue frenada', s => {
    const { revisiones } = soloVistas([{ ...rev('ana', 'CHANGES_REQUESTED', SHA, dia(3)), id: 1 }], {}, SHA, s);
    expect(evaluarPuerta({ ...base, delegada: true, revisiones, vueltas: [dia(4)] })).toMatchObject({ conclusion: 'pending', cambiosPedidosPor: 'ana' });
  });
});

describe('fechasDeVuelta', () => {
  const APP = 'factory-app[bot]';
  const vuelta = (fecha: string) => ({ autor: APP, fecha, cuerpo: comentarioTransicion({ de: ESPERANDO, a: 'factory:cambios-pedidos', origen: 'persona', motivo: '' }) });
  const puesta = (fecha: string, actor = APP) => ({ fecha, actor });
  // El implementador arranca con la etiqueta, y el comentario puede tardar: lo que se pidió entre los dos no lo leyó nadie.
  test('cuenta desde que se puso la etiqueta, no desde el comentario', () => expect(fechasDeVuelta([vuelta(dia(3))], [puesta(dia(2))], APP)).toEqual([dia(2)]));
  test('la etiqueta es la última antes del comentario', () => expect(fechasDeVuelta([vuelta(dia(4))], [puesta(dia(5)), puesta(dia(3)), puesta(dia(1))], APP)).toEqual([dia(3)]));
  test('en el mismo segundo', () => expect(fechasDeVuelta([vuelta(dia(3))], [puesta(dia(3))], APP)).toEqual([dia(3)]));
  test('sin su etiqueta no demuestra nada', () => expect(fechasDeVuelta([vuelta(dia(3))], [], APP)).toEqual([]));
  test('ni con una posterior, ni con la de una persona', () => expect(fechasDeVuelta([vuelta(dia(3))], [puesta(dia(4)), puesta(dia(2), 'ana')], APP)).toEqual([]));
  test('ni una etiqueta sin comentario', () => expect(fechasDeVuelta([], [puesta(dia(2))], APP)).toEqual([]));
  test('cada comentario, con la suya', () => expect(fechasDeVuelta([vuelta(dia(5)), vuelta(dia(2))], [puesta(dia(1)), puesta(dia(4))], APP)).toEqual([dia(1), dia(4)]));
});

describe('sinLasDeOtraBase', () => {
  const de = (revisiones: RevisionHumana[], ...cambios: string[]) => sinLasDeOtraBase(revisiones, cambios).map(r => r.estado);
  const aprobada = rev('ana', 'APPROVED', SHA, dia(2));
  test('sin cambios de base se quedan igual', () => expect(sinLasDeOtraBase([aprobada], [])).toEqual([aprobada]));
  // Al cambiar la base cambia el diff, y el commit es el mismo.
  test('una aprobación anterior al cambio ya no vale', () => expect(de([aprobada], dia(3))).toEqual(['DISMISSED']));
  test('la del mismo segundo tampoco', () => expect(de([aprobada], dia(2))).toEqual(['DISMISSED']));
  test('una posterior sí', () => expect(de([aprobada], dia(1))).toEqual(['APPROVED']));
  test('cuenta el último cambio', () => {
    expect(de([aprobada], dia(1), dia(3))).toEqual(['DISMISSED']);
    expect(de([aprobada], dia(3), dia(1))).toEqual(['DISMISSED']);
  });
  test.each(['', 'ayer'])('si la fecha del cambio es %j, no vale ninguna', f => expect(de([aprobada], f)).toEqual(['DISMISSED']));
  test.each(['CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED'] as const)('%s se queda igual', estado => expect(de([rev('ana', estado, SHA, dia(1))], dia(3))).toEqual([estado]));
});

describe('esActualizacion', () => {
  const yml = (sha: string, resto = '') => `jobs:\n  d:\n    uses: x/y/.github/workflows/despachador.yml@${sha}\n    with:\n      version_factory: ${sha}\n${resto}`;
  const A = 'a'.repeat(40);
  const B = `0a1b2c3${'d'.repeat(33)}`;
  const rama = 'factory/despachador-0a1b2c3';
  test('cambia el commit al de la rama, y nada más', () => expect(esActualizacion(yml(A), yml(B), rama)).toBe(true));
  test.each([
    ['cambia algo más', yml(A), yml(B, '# x\n'), rama], ['cambia otra cosa', yml(A), yml(A, '# x\n'), rama], ['no es el commit de la rama', yml(A), yml('e'.repeat(40)), rama],
    ['solo cambia uno de los dos', yml(A), yml(B).replace(`version_factory: ${B}`, `version_factory: ${A}`), rama], ['cambia el repositorio', yml(A), yml(B).replace('x/y', 'z/y'), rama],
    ['usa dos commits', yml(A), yml(B).replace(`despachador.yml@${B}`, `despachador.yml@0a1b2c3${'e'.repeat(33)}`), rama], ['falta en main', null, yml(B), rama], ['se borra', yml(A), null, rama],
    ['main no se entiende', 'x', yml(B), rama], ['el nuevo no se entiende', yml(A), 'x', rama], ['la rama es otra', yml(A), yml(B), 'factory/despachador-0a1b2c4'],
    ['la rama no lo es', yml(A), yml(B), 'factory/tarea-7'],
  ])('si %s, no', (_, main, nuevo, r) => expect(esActualizacion(main, nuevo, r)).toBe(false));
});

describe('esPlantillaDespachador', () => {
  const PLANTILLA = 'on:\n  pull_request:\njobs:\n  d:\n    uses: __PROPIETARIO__/__REPO_FACTORY__/.github/workflows/despachador.yml@__SHA_FACTORY__\n    with:\n      version_factory: __SHA_FACTORY__\n';
  const yml = (sha: string, evento = 'pull_request_target', repo = 'x/y') =>
    `on:\n  ${evento}:\njobs:\n  d:\n    uses: ${repo}/.github/workflows/despachador.yml@${sha}\n    with:\n      version_factory: ${sha}\n`;
  const A = 'a'.repeat(40);
  const B = `0a1b2c3${'d'.repeat(33)}`;
  const rama = 'factory/despachador-0a1b2c3';
  test('es la plantilla con el commit de la rama, aunque cambie más que el commit', () =>
    expect(esPlantillaDespachador(yml(A), yml(B, 'pull_request'), rama, PLANTILLA)).toBe(true));
  test('también si main ya era la plantilla', () => expect(esPlantillaDespachador(yml(A, 'pull_request'), yml(B, 'pull_request'), rama, PLANTILLA)).toBe(true));
  test.each([
    ['no hay plantilla', yml(A), yml(B, 'pull_request'), rama, null], ['es la de main con el commit cambiado, no la plantilla', yml(A), yml(B), rama, PLANTILLA],
    ['cambia algo más', yml(A), `${yml(B, 'pull_request')}# x\n`, rama, PLANTILLA], ['no es el commit de la rama', yml(A), yml('e'.repeat(40), 'pull_request'), rama, PLANTILLA],
    ['cambia el repositorio de la factory', yml(A), yml(B, 'pull_request', 'z/y'), rama, PLANTILLA], ['falta en main', null, yml(B, 'pull_request'), rama, PLANTILLA],
    ['se borra', yml(A), null, rama, PLANTILLA], ['main no se entiende', 'x', yml(B, 'pull_request'), rama, PLANTILLA],
    ['la rama es otra', yml(A), yml(B, 'pull_request'), 'factory/despachador-0a1b2c4', PLANTILLA], ['la rama no lo es', yml(A), yml(B, 'pull_request'), 'factory/tarea-7', PLANTILLA],
    ['la plantilla no se puede renderizar', yml(A), yml(B, 'pull_request'), rama, `${PLANTILLA}# __NOMBRE__\n`],
  ])('si %s, no', (_, main, nuevo, r, plantilla) => expect(esPlantillaDespachador(main, nuevo, r, plantilla)).toBe(false));
});

describe('hayAprobacion', () => {
  const run = (p: Partial<CheckRun> = {}): CheckRun => ({ id: 1, nombre: 'factory/aprobacion', app: 99, suite: 1, estado: 'completed', conclusion: 'success', titulo: 't', ...p });
  test('si el último de la aplicación es un success', () => expect(hayAprobacion([run({ conclusion: 'failure' }), run({ id: 2 })], 99)).toBe(true));
  test.each([
    ['no hay ninguno', []], ['lo tapa uno sin terminar', [run(), run({ id: 2, estado: 'in_progress', conclusion: null })]], ['lo tapa un fallo', [run({ id: 2, conclusion: 'failure' }), run()]],
    ['es de otra aplicación', [run({ app: 1 })]], ['es otro check', [run({ nombre: 'factory/clasificador' })]],
  ] as [string, CheckRun[]][])('si %s, no', (_, runs) => expect(hayAprobacion(runs, 99)).toBe(false));
});

describe('tituloAprobacion y tituloPrevio', () => {
  const titulo = (p: Partial<EntradaPuerta>) => tituloAprobacion(evaluarPuerta({ ...base, ...p }));
  test.each([
    ['Espera la aprobación de una persona', {}], ['Aprobado por una persona', { revisiones: [rev('ana', 'APPROVED')] }],
    ['Aprobación delegada', { delegada: true }], ['Cambios pedidos', { revisiones: [rev('ana', 'CHANGES_REQUESTED')] }],
    ['No se puede aprobar', { excedeMaximo: true }], ['Cambios pedidos', { revisiones: [rev('ana', 'CHANGES_REQUESTED', 'viejo')] }],
    ['Aprobado por una persona, y otra pidió cambios', { aprobadoras: ['ana', 'eva'], revisiones: [rev('ana', 'CHANGES_REQUESTED', 'viejo'), rev('eva', 'APPROVED')] }], ['Cambios pedidos', { excedeMaximo: true, revisiones: [rev('ana', 'CHANGES_REQUESTED')] }],
  ] as [string, Partial<EntradaPuerta>][])('%s', (esperado, p) => expect(titulo(p)).toBe(esperado));

  const run = (p: Partial<CheckRun>): CheckRun => ({ id: 1, nombre: 'factory/aprobacion', app: 99, suite: 1, estado: 'completed', conclusion: 'success', titulo: 't1', ...p });
  test('el del último check que publicó la aplicación, por id', () => {
    expect(tituloPrevio([run({ id: 2, titulo: 't2' }), run({ id: 1 })], 99)).toBe('t2');
    expect(tituloPrevio([run({ id: 1 }), run({ id: 2, titulo: 't2' })], 99)).toBe('t2');
    expect(tituloPrevio([run({ id: 9 }), run({ id: 10, titulo: 't2' })], 99)).toBe('t2');
  });
  test('ni el de otra aplicación ni otro check', () => expect(tituloPrevio([run({ app: 1 }), run({ nombre: 'factory/clasificador' })], 99)).toBeNull());
});
