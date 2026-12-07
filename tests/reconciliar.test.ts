import { describe, expect, test } from 'vitest';
import { comentarioTransicion, leerUltimaTransicion } from '../scripts/lib/estados.js';
import {
  ESTADOS_QUE_AVANZAN_SOLOS, type IssueFactory, MOTIVO_PAUSA_REINTENTO, PAUSAS_MAXIMAS, comentarioReintento, contarPausas, contarReintentos,
  decidirReconciliacion, fechaEntrada, leerMarcadorReintento,
} from '../scripts/lib/reconciliar.js';
import { MOTIVO_APAGADA, MOTIVO_FUERA_DE_HORARIO } from '../scripts/lib/guardia.js';
import { decidirPlan } from '../scripts/lib/plan.js';
import { decidirPublicacion } from '../scripts/lib/publicacion.js';
import type { Comentario } from '../scripts/lib/tipos.js';
import { decidirVeredicto } from '../scripts/lib/veredicto.js';

const ahora = new Date('2026-01-02T00:00:00Z');
const hace = (horas: number) => new Date(ahora.getTime() - horas * 3600e3).toISOString();
const iss = (etiquetas: string[], horasAtras: number, reintentos = 0): IssueFactory =>
  ({ numero: 1, etiquetas, reintentos, ultimaActividad: hace(horasAtras) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const d = (issue: IssueFactory, ultimaTransicion: any = null, puedeEjecutar = true) =>
  decidirReconciliacion({ issue, ultimaTransicion, ahora, horasLimite: 6, puedeEjecutar });

describe('decidirReconciliacion: los tests del plan', () => {
  test('una tarea activa hace poco no se toca', () => expect(d(iss(['factory:implementar'], 1)).accion).toBe('nada'));
  test('una tarea parada 7 horas se reintenta una vez', () =>
    expect(d(iss(['factory:implementar'], 7))).toMatchObject({ accion: 'reintentar', estado: 'factory:implementar' }));
  test('si ya se reintentó, se bloquea', () => expect(d(iss(['factory:implementar'], 7, 1)).accion).toBe('bloquear'));
  test('los estados que esperan a una persona no caducan', () => {
    expect(d(iss(['factory:plan-propuesto'], 100)).accion).toBe('nada');
    expect(d(iss(['factory:esperando-aprobacion'], 100)).accion).toBe('nada');
    expect(d(iss(['factory:pendiente'], 100)).accion).toBe('nada');
  });
  test('dos etiquetas de estado se bloquea', () =>
    expect(d(iss(['factory:lista', 'factory:en-curso'], 0)).accion).toBe('bloquear'));
  test('en pausa se reanuda al estado anterior', () =>
    expect(d(iss(['factory:en-pausa'], 1), { de: 'factory:en-revision', a: 'factory:en-pausa' }))
      .toMatchObject({ accion: 'reanudar', estado: 'factory:en-revision' }));
  test('en pausa no se reanuda si la factory no puede ejecutar', () =>
    expect(d(iss(['factory:en-pausa'], 1), { de: 'factory:en-revision', a: 'factory:en-pausa' }, false).accion).toBe('nada'));
  test('en pausa sin saber de dónde venía se bloquea', () =>
    expect(d(iss(['factory:en-pausa'], 1), null).accion).toBe('bloquear'));
});

describe('decidirReconciliacion', () => {
  test('los estados que avanzan solos son los del plan', () =>
    expect([...ESTADOS_QUE_AVANZAN_SOLOS].sort()).toEqual([
      'factory:cambios-pedidos', 'factory:en-revision', 'factory:fusionada', 'factory:implementar', 'factory:lista', 'factory:plan-aprobado',
    ]));

  test.each(ESTADOS_QUE_AVANZAN_SOLOS)('%s parado más de 6 horas se reintenta', estado =>
    expect(d(iss([estado], 7))).toMatchObject({ accion: 'reintentar', estado }));
  test.each(ESTADOS_QUE_AVANZAN_SOLOS)('%s parado más de 6 horas y ya reintentado se bloquea', estado =>
    expect(d(iss([estado], 7, 1))).toMatchObject({ accion: 'bloquear', estado }));
  test.each(ESTADOS_QUE_AVANZAN_SOLOS)('%s con actividad hace 5 horas no se toca', estado =>
    expect(d(iss([estado], 5)).accion).toBe('nada'));

  test('justo en el límite no se toca: tiene que pasar de él', () => {
    expect(d(iss(['factory:implementar'], 6)).accion).toBe('nada');
    expect(d(iss(['factory:implementar'], 6.001)).accion).toBe('reintentar');
  });
  test('el límite es el que se le pasa', () => {
    const issue = iss(['factory:implementar'], 3);
    expect(decidirReconciliacion({ issue, ultimaTransicion: null, ahora, horasLimite: 2, puedeEjecutar: true }).accion).toBe('reintentar');
    expect(decidirReconciliacion({ issue, ultimaTransicion: null, ahora, horasLimite: 4, puedeEjecutar: true }).accion).toBe('nada');
  });
  test('con más de un reintento también se bloquea', () => expect(d(iss(['factory:implementar'], 7, 3)).accion).toBe('bloquear'));

  // Reintentar un estado con agente gastaría cupo, y con la factory parada la guardia solo lo pausaría.
  test.each(['factory:lista', 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos'])(
    '%s parado no se reintenta ni se bloquea si la factory no puede ejecutar', estado => {
      expect(d(iss([estado], 7), null, false).accion).toBe('nada');
      expect(d(iss([estado], 7, 1), null, false).accion).toBe('nada');
    });
  test.each(['factory:plan-aprobado', 'factory:fusionada'])('%s no gasta cupo: se reintenta aunque la factory no pueda ejecutar', estado =>
    expect(d(iss([estado], 7), null, false).accion).toBe('reintentar'));

  test.each(['factory:plan-propuesto', 'factory:esperando-aprobacion', 'factory:pendiente', 'factory:en-curso', 'factory:hecha', 'factory:bloqueada'])(
    '%s no caduca nunca', estado => expect(d(iss([estado], 1000)).accion).toBe('nada'));
  test('sin estado no hace nada', () => expect(d(iss(['bug'], 1000))).toMatchObject({ accion: 'nada', estado: null }));

  test('dos estados: el motivo los nombra, y no hay un estado al que ir', () => {
    const r = d(iss(['factory:implementar', 'factory:en-revision', 'bug'], 0));
    expect(r).toMatchObject({ accion: 'bloquear', estado: null });
    expect(r.motivo).toContain('`factory:implementar`');
    expect(r.motivo).toContain('`factory:en-revision`');
  });
  test('dos estados también con la factory parada', () =>
    expect(d(iss(['factory:en-pausa', 'factory:bloqueada'], 0), null, false).accion).toBe('bloquear'));
  test('una etiqueta repetida no son dos estados', () =>
    expect(d(iss(['factory:implementar', 'factory:implementar'], 1)).accion).toBe('nada'));

  describe('en pausa', () => {
    test.each(['factory:lista', 'factory:plan-aprobado', 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos'])(
      'se reanuda a %s', de => expect(d(iss(['factory:en-pausa'], 1), { de, a: 'factory:en-pausa' })).toMatchObject({ accion: 'reanudar', estado: de }));
    test('no espera a que pase el límite', () =>
      expect(d(iss(['factory:en-pausa'], 0), { de: 'factory:implementar', a: 'factory:en-pausa' }).accion).toBe('reanudar'));
    // Si la última transición no es la que la pausó, su `de` no dice de dónde venía.
    test('si la última transición no lleva a la pausa, se bloquea', () =>
      expect(d(iss(['factory:en-pausa'], 1), { de: 'factory:en-revision', a: 'factory:implementar' }))
        .toMatchObject({ accion: 'bloquear', estado: 'factory:en-pausa' }));
    test.each(['factory:fusionada', 'factory:esperando-aprobacion', 'factory:bloqueada', 'factory:hecha', 'factory:pendiente', 'factory:en-curso'])(
      'venir de %s no se reanuda: se bloquea', de =>
        expect(d(iss(['factory:en-pausa'], 1), { de, a: 'factory:en-pausa' }).accion).toBe('bloquear'));
    test('sin saber de dónde venía y con la factory parada, espera', () =>
      expect(d(iss(['factory:en-pausa'], 1), null, false).accion).toBe('nada'));
    test(`a la pausa número ${PAUSAS_MAXIMAS} sin avanzar se bloquea, diciendo cómo seguir`, () => {
      const r = d({ ...iss(['factory:en-pausa'], 1), pausas: PAUSAS_MAXIMAS }, { de: 'factory:implementar', a: 'factory:en-pausa' });
      expect(r).toMatchObject({ accion: 'bloquear', estado: 'factory:en-pausa' });
      expect(r.motivo).toContain(`${PAUSAS_MAXIMAS} veces`);
      expect(r.motivo).toContain('deja `factory:implementar` como su única etiqueta de estado');
    });
    test('con una menos, se reanuda', () =>
      expect(d({ ...iss(['factory:en-pausa'], 1), pausas: PAUSAS_MAXIMAS - 1 }, { de: 'factory:implementar', a: 'factory:en-pausa' }).accion).toBe('reanudar'));
    test('son 3', () => expect(PAUSAS_MAXIMAS).toBe(3));
    test('con la factory parada espera, aunque haya llegado al límite', () =>
      expect(d({ ...iss(['factory:en-pausa'], 1), pausas: 9 }, { de: 'factory:implementar', a: 'factory:en-pausa' }, false).accion).toBe('nada'));
    test('no cuenta reintentos', () =>
      expect(d(iss(['factory:en-pausa'], 100, 5), { de: 'factory:implementar', a: 'factory:en-pausa' }).accion).toBe('reanudar'));
  });

  describe('PR fusionado y tarea esperando aprobación', () => {
    const esperando = (horasFusion: number | null, reintentos = 0): IssueFactory =>
      ({ ...iss(['factory:esperando-aprobacion'], 0, reintentos), prFusionado: horasFusion === null ? null : hace(horasFusion), entradaEstado: hace(24) });
    test('hace más de 6 horas: se reintenta, para verificarla', () =>
      expect(d(esperando(7))).toMatchObject({ accion: 'reintentar', estado: 'factory:esperando-aprobacion' }));
    test('hace menos: puede que el verificador esté trabajando', () => expect(d(esperando(5)).accion).toBe('nada'));
    // Una tarea que se repite reutiliza su rama: el último PR fusionado puede ser de la ronda anterior.
    test('un PR fusionado antes de que entrara en espera es de otra ronda: no se verifica', () =>
      expect(d({ ...esperando(48), entradaEstado: hace(1) }).accion).toBe('nada'));
    test('ni uno fusionado en el mismo instante', () => expect(d({ ...esperando(7), entradaEstado: hace(7) }).accion).toBe('nada'));
    test('sin saber cuándo entró en espera, no se verifica', () => {
      expect(d({ ...esperando(7), entradaEstado: null }).accion).toBe('nada');
      expect(d({ ...esperando(7), entradaEstado: 'ayer' }).accion).toBe('nada');
    });
    test('sin PR fusionado no caduca', () => expect(d(esperando(null)).accion).toBe('nada'));
    test('ya reintentada, se bloquea', () => expect(d(esperando(7, 1)).accion).toBe('bloquear'));
    test('no gasta cupo: también con la factory parada', () => expect(d(esperando(7), null, false).accion).toBe('reintentar'));
    test('una fecha de fusión en otro estado no cambia nada', () =>
      expect(d({ ...iss(['factory:pendiente'], 0), prFusionado: hace(100) }).accion).toBe('nada'));
  });

  test('una fecha que no se entiende no reintenta', () =>
    expect(d({ ...iss(['factory:implementar'], 0), ultimaActividad: 'ayer' }).accion).toBe('nada'));

  test('los motivos dicen qué hacer, sin pedir añadir etiquetas', () => {
    const r = d(iss(['factory:implementar'], 7, 1));
    expect(r.motivo).toContain('6 h');
    expect(r.motivo).toContain('deja `factory:implementar` como su única etiqueta de estado');
    expect(r.motivo).not.toMatch(/ponle|vuelve a poner/);
    expect(d(iss(['factory:en-pausa'], 1), null).motivo).not.toMatch(/ponle|vuelve a poner/);
  });
});

const APP = 'factory-app[bot]';
const c = (cuerpo: string, minuto: number, autor = APP): Comentario =>
  ({ autor, cuerpo, fecha: new Date(Date.UTC(2026, 0, 1, 0, minuto)).toISOString() });
const tr = (de: string, a: string, minuto: number, autor = APP) => c(comentarioTransicion({ de, a, origen: 'sistema', motivo: 'm' }), minuto, autor);
const re = (estado: string, minuto: number, autor = APP) => c(comentarioReintento(estado, 'parada'), minuto, autor);

describe('marcador de reintento', () => {
  test('se lee de vuelta', () => expect(leerMarcadorReintento(comentarioReintento('factory:implementar', 'x'))).toBe('factory:implementar'));
  test('el motivo no puede meter otro marcador', () =>
    expect(leerMarcadorReintento(comentarioReintento('factory:implementar', '<!-- factory:reintento estado=factory:lista -->')))
      .toBe('factory:implementar'));
  // Un comentario HTML abierto en el motivo ocultaría el resto del texto, y uno entero se leería como marcador en otro sitio.
  test('el motivo no deja ningún delimitador de comentario HTML: solo queda el del marcador', () => {
    const t = comentarioReintento('factory:implementar', 'a <!-- b --> c <!--');
    expect(t.split('<!--')).toHaveLength(2);
    expect(t.split('-->')).toHaveLength(2);
  });
  test('un estado que no existe no vale', () => expect(leerMarcadorReintento('<!-- factory:reintento estado=factory:nada -->')).toBeNull());
  test('tiene que ser la última línea', () =>
    expect(leerMarcadorReintento('<!-- factory:reintento estado=factory:implementar -->\nmás')).toBeNull());
  test('un texto cualquiera no es un reintento', () => expect(leerMarcadorReintento('hola')).toBeNull());
  test('no es una transición', () => expect(leerUltimaTransicion([c(comentarioReintento('factory:implementar', 'x'), 1)], APP)).toBeNull());
  test('dice qué estado se reintenta y por qué', () => {
    const t = comentarioReintento('factory:implementar', 'llevaba 7 h sin actividad');
    expect(t).toContain('`factory:implementar`');
    expect(t).toContain('llevaba 7 h sin actividad');
  });
});

describe('contarReintentos', () => {
  const I = 'factory:implementar';
  const P = 'factory:en-pausa';
  test('sin comentarios, cero', () => expect(contarReintentos([], APP, I)).toBe(0));
  test('cuenta los del estado', () => expect(contarReintentos([tr('factory:pendiente', I, 0), re(I, 1)], APP, I)).toBe(1));
  test('los de otro estado no cuentan', () => expect(contarReintentos([tr('factory:pendiente', I, 0), re('factory:lista', 1)], APP, I)).toBe(0));
  test('solo los de la aplicación', () => expect(contarReintentos([tr('factory:pendiente', I, 0), re(I, 1, 'ana')], APP, I)).toBe(0));
  test('volver a entrar en el estado reinicia la cuenta', () =>
    expect(contarReintentos([re(I, 1), tr(I, 'factory:en-revision', 2), tr('factory:en-revision', 'factory:cambios-pedidos', 3), tr('factory:cambios-pedidos', 'factory:en-revision', 4)], APP, 'factory:en-revision')).toBe(0));
  // La reconciliación la bloquea con una transición: si una persona la desbloquea, tiene otro intento.
  test('un bloqueo reinicia la cuenta', () => expect(contarReintentos([re(I, 1), tr(I, 'factory:bloqueada', 2)], APP, I)).toBe(0));
  // Las transiciones de un reintento, y las de una pausa, pasan por en-pausa: no son entrar en el estado.
  test('pasar por la pausa no reinicia la cuenta', () =>
    expect(contarReintentos([tr('factory:pendiente', I, 0), re(I, 1), tr(I, P, 2), tr(P, I, 3)], APP, I)).toBe(1));
  test('una transición de una persona no reinicia la cuenta', () =>
    expect(contarReintentos([re(I, 1), tr(I, 'factory:bloqueada', 2, 'ana')], APP, I)).toBe(1));
  test('cuenta por fecha, no por orden en la lista', () =>
    expect(contarReintentos([tr(I, 'factory:bloqueada', 2), re(I, 1)], APP, I)).toBe(0));
  // En el mismo segundo no se sabe el orden: gana la transición, y la persona tiene otro reintento antes que uno de menos.
  test('una transición en el mismo segundo que el reintento lo deja sin contar', () =>
    expect(contarReintentos([re(I, 1), tr(I, 'factory:bloqueada', 1)], APP, I)).toBe(0));
  test('desbloquear a mano tras una pausa sin salida también da otro', () =>
    expect(contarReintentos([re(I, 1), tr(I, 'factory:en-pausa', 2), tr('factory:en-pausa', 'factory:bloqueada', 3)], APP, I)).toBe(0));
  test('cuenta varios', () => expect(contarReintentos([re(I, 1), re(I, 2), tr(I, P, 3)], APP, I)).toBe(2));
});

// Paso 6 del plan: el cupo agotado se trata igual en los tres roles, y lo que dejan en pausa se reanuda donde estaba.
describe('cupo agotado', () => {
  const roles: [string, () => { accion: string; motivo?: string }, string][] = [
    ['planificador', () => decidirPlan('en-pausa', { tareas: [] }), 'factory:lista'],
    ['implementador', () => decidirPublicacion({ resultado: 'en-pausa', archivos: [], config: { maxArchivos: 1, maxLineas: 1, rutasProtegidas: [] } } as never), 'factory:implementar'],
    ['revisor', () => decidirVeredicto('en-pausa', { veredicto: 'aprobar' }), 'factory:en-revision'],
  ];
  test.each(roles)('el %s pausa con el mismo motivo, aunque haya dejado algo', (_, decidir) =>
    expect(decidir()).toEqual({ accion: 'pausar', motivo: 'cupo agotado' }));
  test.each(roles)('lo que pausa el %s se reanuda en su estado', (_, __, estado) =>
    expect(d(iss(['factory:en-pausa'], 0), { de: estado, a: 'factory:en-pausa' })).toMatchObject({ accion: 'reanudar', estado }));
  test('y desde cambios pedidos, también', () =>
    expect(d(iss(['factory:en-pausa'], 0), { de: 'factory:cambios-pedidos', a: 'factory:en-pausa' })).toMatchObject({ accion: 'reanudar', estado: 'factory:cambios-pedidos' }));
});

describe('fechaEntrada', () => {
  const E = 'factory:esperando-aprobacion';
  test('la última transición de la aplicación hacia el estado, aunque no vaya la última', () => {
    const cs = [tr('factory:en-revision', E, 30), tr('factory:en-revision', E, 10), tr(E, 'factory:en-pausa', 40)];
    expect(fechaEntrada(cs, APP, E)).toBe(cs[0].fecha);
  });
  test('las de otra persona no cuentan', () => expect(fechaEntrada([tr('factory:en-revision', E, 5, 'alguien')], APP, E)).toBeNull());
  test('las que salen del estado no cuentan', () => expect(fechaEntrada([tr(E, 'factory:fusionada', 5)], APP, E)).toBeNull());
  test('sin comentarios, null', () => expect(fechaEntrada([], APP, E)).toBeNull());
});

describe('contarPausas', () => {
  const I = 'factory:implementar';
  const P = 'factory:en-pausa';
  const pausa = (minuto: number, motivo = 'cupo agotado', de = I, autor = APP) =>
    c(comentarioTransicion({ de, a: P, origen: 'sistema', motivo }), minuto, autor);
  const vuelta = (minuto: number) => c(comentarioTransicion({ de: P, a: I, origen: 'sistema', motivo: 'se reanuda' }), minuto);

  test('cuenta las pausas del rol desde que entró en su estado', () =>
    expect(contarPausas([tr('factory:pendiente', I, 1), pausa(2), vuelta(3), pausa(4, 'el trabajo de agente se canceló o perdió su turno')], APP, I)).toBe(2));
  test('lo de antes de entrar no cuenta', () => expect(contarPausas([pausa(1), vuelta(2), tr('factory:en-revision', I, 3), pausa(4)], APP, I)).toBe(1));
  // La guardia pausa antes de que el rol arranque: no ha gastado nada.
  test.each([MOTIVO_APAGADA, MOTIVO_FUERA_DE_HORARIO])('una pausa de la guardia (%s) no cuenta', motivo =>
    expect(contarPausas([pausa(1, motivo), vuelta(2), pausa(3)], APP, I)).toBe(1));
  test('la pausa de un reintento no cuenta: los reintentos tienen su propio límite', () =>
    expect(contarPausas([pausa(1, MOTIVO_PAUSA_REINTENTO), vuelta(2)], APP, I)).toBe(0));
  test('un motivo que no se reconoce cuenta', () => expect(contarPausas([pausa(1, 'otra cosa')], APP, I)).toBe(1));
  test('ni las de otro estado', () => expect(contarPausas([pausa(1, 'cupo agotado', 'factory:en-revision')], APP, I)).toBe(0));
  test('ni las que no escribió la aplicación', () => expect(contarPausas([pausa(1, 'cupo agotado', I, 'ana')], APP, I)).toBe(0));
  test('el bloqueo pone la cuenta a cero, también desde la pausa', () =>
    expect(contarPausas([pausa(1), pausa(2), pausa(3), tr(P, 'factory:bloqueada', 4)], APP, I)).toBe(0));
  test('cuenta por fecha, no por orden en la lista', () =>
    expect(contarPausas([pausa(3), tr('factory:pendiente', I, 2), pausa(1)], APP, I)).toBe(1));
  test('el motivo de otra transición no se lee como el de la pausa', () =>
    expect(contarPausas([c(`Motivo: ${MOTIVO_APAGADA}\n\n` + comentarioTransicion({ de: I, a: P, origen: 'sistema', motivo: 'cupo agotado' }), 1)], APP, I)).toBe(1));
});
