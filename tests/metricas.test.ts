import { describe, expect, test } from 'vitest';
import {
  MIN_PORCENTAJE_DELEGACION, MIN_TAREAS_DELEGACION, RUTA_METRICAS, calcularMetricas, contenidoMetricas, evaluarCriterioDelegacion,
} from '../scripts/lib/metricas.js';
import type { ResumenEjecucion, Riesgo } from '../scripts/lib/tipos.js';

const e = (over: Partial<ResumenEjecucion>) => ({ tipo: 'tarea', resultado: 'termino', turnos: 0, costoEstimadoUsd: null, ...over }) as ResumenEjecucion;

// Las entradas de una tarea que se fusionó y se verificó.
const tarea = (issue: number, o: { riesgo?: Riesgo; cambios?: boolean; sana?: boolean } = {}): ResumenEjecucion[] => [
  e({ issue, rol: 'implementador', turnos: 10, costoEstimadoUsd: 1, resultado: 'termino' }),
  ...(o.cambios ? [e({ issue, rol: 'puerta', datos: { riesgo: o.riesgo ?? 'bajo', via: null, cambiosPedidosPor: 'ana' } })] : []),
  e({ issue, rol: 'puerta', datos: { riesgo: o.riesgo ?? 'bajo', via: 'humana', cambiosPedidosPor: null } }),
  e({ issue, rol: 'verificador', estadoResultante: o.sana === false ? 'factory:bloqueada' : 'factory:hecha', datos: { sana: o.sana !== false } }),
];
const muchas = (n: number, conCambios: number) => Array.from({ length: n }, (_, i) => tarea(i + 1, { cambios: i < conCambios })).flat();

describe('evaluarCriterioDelegacion', () => {
  test('los umbrales son 20 tareas y el 90%', () => {
    expect(MIN_TAREAS_DELEGACION).toBe(20);
    expect(MIN_PORCENTAJE_DELEGACION).toBe(90);
  });

  test('con 19 tareas no se cumple aunque todas sean limpias', () =>
    expect(evaluarCriterioDelegacion(muchas(19, 0))).toMatchObject({ tareasRiesgoBajo: 19, aprobadasSinCambios: 19, porcentaje: 100, cumple: false }));

  test('con 20 tareas y 18 limpias se cumple justo en el 90%', () =>
    expect(evaluarCriterioDelegacion(muchas(20, 2))).toEqual({ tareasRiesgoBajo: 20, aprobadasSinCambios: 18, porcentaje: 90, problemasTrasMerge: 0, cumple: true }));

  test('con 20 tareas y 17 limpias no se cumple', () =>
    expect(evaluarCriterioDelegacion(muchas(20, 3))).toMatchObject({ aprobadasSinCambios: 17, porcentaje: 85, cumple: false }));

  test('el porcentaje se redondea hacia abajo y no da por cumplido lo que no llega', () => {
    expect(evaluarCriterioDelegacion(muchas(199, 20))).toMatchObject({ aprobadasSinCambios: 179, porcentaje: 89.9, cumple: false });
    expect(evaluarCriterioDelegacion(muchas(3, 1))).toMatchObject({ aprobadasSinCambios: 2, porcentaje: 66.6 });
  });

  test('las tareas de riesgo alto no cuentan', () =>
    expect(evaluarCriterioDelegacion([...muchas(19, 0), ...tarea(99, { riesgo: 'alto' })]).tareasRiesgoBajo).toBe(19));

  test('una tarea que en algún commit fue de riesgo alto no cuenta como de riesgo bajo', () => {
    const mixta = [e({ issue: 99, rol: 'puerta', datos: { riesgo: 'alto', via: null, cambiosPedidosPor: null } }), ...tarea(99)];
    expect(evaluarCriterioDelegacion([...muchas(19, 0), ...mixta]).tareasRiesgoBajo).toBe(19);
  });

  test('una tarea sin entradas de la puerta no tiene riesgo conocido y no cuenta', () => {
    const sinPuerta = tarea(99).filter(x => x.rol !== 'puerta');
    expect(evaluarCriterioDelegacion([...muchas(19, 0), ...sinPuerta]).tareasRiesgoBajo).toBe(19);
  });

  test('un problema tras el merge impide cumplirlo', () =>
    expect(evaluarCriterioDelegacion([...muchas(20, 0), ...tarea(99, { sana: false })])).toMatchObject({ tareasRiesgoBajo: 21, problemasTrasMerge: 1, cumple: false }));

  test('un problema tras el merge cuenta aunque una verificación posterior diga que main está sana', () => {
    const dos = [...tarea(99, { sana: false }), e({ issue: 99, rol: 'verificador', estadoResultante: 'factory:hecha', datos: { sana: true } })];
    expect(evaluarCriterioDelegacion([...muchas(20, 0), ...dos])).toMatchObject({ problemasTrasMerge: 1, cumple: false });
  });

  test('un problema tras el merge de una tarea de riesgo alto no impide cumplirlo', () =>
    expect(evaluarCriterioDelegacion([...muchas(20, 0), ...tarea(99, { riesgo: 'alto', sana: false })])).toMatchObject({ problemasTrasMerge: 0, cumple: true }));

  test('solo cuentan las tareas que el verificador miró', () => {
    const sinVerificar = tarea(98).filter(x => x.rol !== 'verificador');
    const aMano = tarea(99).map(x => (x.rol === 'verificador' ? { ...x, datos: { sana: null, motivos: [] } } : x));
    expect(evaluarCriterioDelegacion([...muchas(19, 0), ...sinVerificar, ...aMano])).toMatchObject({ tareasRiesgoBajo: 19, cumple: false });
  });

  test('una aprobación humana con otra persona pidiendo cambios no es limpia', () => {
    const ambas = tarea(1).map(x => (x.rol === 'puerta' ? { ...x, datos: { riesgo: 'bajo', via: 'humana', cambiosPedidosPor: 'ana' } } : x));
    expect(evaluarCriterioDelegacion([...ambas, ...muchas(20, 0).filter(x => x.issue !== 1)]).aprobadasSinCambios).toBe(19);
  });

  test('una petición de cambios después de la aprobación la deja sin aprobar', () => {
    const despues = [...tarea(1), e({ issue: 1, rol: 'puerta', datos: { riesgo: 'bajo', via: null, cambiosPedidosPor: 'ana' } })];
    expect(evaluarCriterioDelegacion(despues).aprobadasSinCambios).toBe(0);
  });

  test('una tarea aprobada por la vía delegada no cuenta como aprobada por una persona', () => {
    const delegada = tarea(1).map(x => (x.rol === 'puerta' ? { ...x, datos: { riesgo: 'bajo', via: 'delegada', cambiosPedidosPor: null } } : x));
    expect(evaluarCriterioDelegacion(delegada)).toMatchObject({ tareasRiesgoBajo: 1, aprobadasSinCambios: 0 });
  });

  test('vale la última vía con la que la puerta aprobó', () => {
    const delegada = e({ rol: 'puerta', datos: { riesgo: 'bajo', via: 'delegada', cambiosPedidosPor: null } });
    expect(evaluarCriterioDelegacion([{ ...delegada, issue: 1 }, ...tarea(1)]).aprobadasSinCambios).toBe(1);
    expect(evaluarCriterioDelegacion([...tarea(2), { ...delegada, issue: 2 }]).aprobadasSinCambios).toBe(0);
  });

  test('una entrada de la puerta sin vía no cuenta como aprobada', () => {
    const sinVia = tarea(1).map(x => (x.rol === 'puerta' ? { ...x, datos: { riesgo: 'bajo', cambiosPedidosPor: null } } : x));
    expect(evaluarCriterioDelegacion(sinVia)).toMatchObject({ tareasRiesgoBajo: 1, aprobadasSinCambios: 0 });
  });

  test('una entrada de la puerta que no dice si se pidieron cambios no cuenta como limpia', () => {
    const sinCampo = tarea(1).map(x => (x.rol === 'puerta' ? { ...x, datos: { riesgo: 'bajo', via: 'humana' } } : x));
    expect(evaluarCriterioDelegacion(sinCampo)).toMatchObject({ tareasRiesgoBajo: 1, aprobadasSinCambios: 0 });
  });

  test('un riesgo que no es bajo ni alto no cuenta como bajo', () => {
    const raro = tarea(1).map(x => (x.rol === 'puerta' ? { ...x, datos: { riesgo: 'medio', via: 'humana', cambiosPedidosPor: null } } : x));
    expect(evaluarCriterioDelegacion(raro).tareasRiesgoBajo).toBe(0);
  });

  test('las entradas de las especificaciones no cuentan', () => {
    const espec = tarea(50).map(x => ({ ...x, tipo: 'especificacion' as const }));
    expect(evaluarCriterioDelegacion(espec).tareasRiesgoBajo).toBe(0);
  });

  test('un índice vacío no divide por cero', () =>
    expect(evaluarCriterioDelegacion([])).toEqual({ tareasRiesgoBajo: 0, aprobadasSinCambios: 0, porcentaje: 0, problemasTrasMerge: 0, cumple: false }));

  test('unas entradas sin datos o con datos raros no la rompen', () => {
    const raras = [e({ issue: 1, rol: 'puerta' }), e({ issue: 1, rol: 'verificador', datos: { sana: 'sí' } }), e({ issue: 2, rol: 'puerta', datos: { riesgo: 7 } })];
    expect(evaluarCriterioDelegacion(raras)).toMatchObject({ tareasRiesgoBajo: 0, cumple: false });
  });
});

describe('calcularMetricas', () => {
  test('el costo por tarea es la media de las tareas hechas', () =>
    expect(calcularMetricas(muchas(4, 0)).costoEstimadoPorTareaUsd).toBe(1));

  test('cuenta las tareas por su último estado', () => {
    const bloqueadaYLuegoHecha = [...tarea(3, { sana: false }), e({ issue: 3, rol: 'verificador', estadoResultante: 'factory:hecha', datos: { sana: true } })];
    const indice = [...tarea(1), ...tarea(2, { sana: false }), ...bloqueadaYLuegoHecha, e({ issue: 4, rol: 'implementador', estadoResultante: 'factory:en-revision' })];
    expect(calcularMetricas(indice)).toMatchObject({ tareasHechas: 2, tareasBloqueadas: 1 });
  });

  test('una tarea hecha que se reabre deja de contar como hecha', () => {
    const reabierta = [...tarea(1), e({ issue: 1, rol: 'implementador', estadoResultante: 'factory:en-revision' })];
    expect(calcularMetricas(reabierta).tareasHechas).toBe(0);
  });

  test('suma lo de cada tarea hecha y saca la media, con el costo desconocido como cero', () => {
    const indice = [
      e({ issue: 1, rol: 'revisor', turnos: 4, costoEstimadoUsd: 0.5 }),
      e({ issue: 1, rol: 'implementador', turnos: 6, costoEstimadoUsd: null }),
      ...tarea(1),
      ...tarea(2),
      // No está hecha: no cuenta.
      e({ issue: 3, rol: 'implementador', turnos: 100, costoEstimadoUsd: 100, estadoResultante: 'factory:en-revision' }),
    ];
    expect(calcularMetricas(indice)).toMatchObject({ tareasHechas: 2, costoEstimadoPorTareaUsd: 1.25, turnosPorTarea: 15 });
  });

  test('el costo no arrastra los decimales de la suma', () => {
    const indice = [e({ issue: 1, rol: 'revisor', costoEstimadoUsd: 0.2 }), ...tarea(1).map(x => (x.rol === 'implementador' ? { ...x, costoEstimadoUsd: 0.1 } : x))];
    expect(calcularMetricas(indice).costoEstimadoPorTareaUsd).toBe(0.3);
  });

  test('las medias se redondean a dos decimales', () => {
    const indice = [e({ issue: 1, rol: 'revisor', turnos: 1 }), ...tarea(1), ...tarea(2), ...tarea(3)];
    expect(calcularMetricas(indice).turnosPorTarea).toBe(10.33);
  });

  test('las rondas son las veces que el implementador terminó', () => {
    const indice = [
      e({ issue: 1, rol: 'implementador', resultado: 'termino' }),
      e({ issue: 1, rol: 'implementador', resultado: 'fallo' }),
      e({ issue: 1, rol: 'implementador', resultado: 'en-pausa' }),
      e({ issue: 1, rol: 'revisor', resultado: 'termino' }),
      ...tarea(1),
      ...tarea(2),
    ];
    expect(calcularMetricas(indice).rondasPorTarea).toBe(1.5);
  });

  test('cuenta las pausas por cupo de todas las ejecuciones, también las de especificación', () => {
    const indice = [
      e({ issue: 1, rol: 'implementador', resultado: 'en-pausa' }),
      e({ issue: 1, rol: 'implementador', resultado: 'en-pausa' }),
      e({ issue: 5, tipo: 'especificacion', rol: 'planificador', resultado: 'en-pausa' }),
      e({ issue: 1, rol: 'implementador', resultado: 'fallo' }),
    ];
    expect(calcularMetricas(indice).pausasPorCupo).toBe(3);
  });

  test('cuenta una vez cada tarea con problemas tras el merge, sea del riesgo que sea', () => {
    const dosVeces = [...tarea(1, { sana: false }), e({ issue: 1, rol: 'verificador', estadoResultante: 'factory:bloqueada', datos: { sana: false } })];
    expect(calcularMetricas([...dosVeces, ...tarea(2, { riesgo: 'alto', sana: false }), ...tarea(3)]).problemasTrasMerge).toBe(2);
  });

  test('una verificación que no llegó a mirar main no es un problema', () => {
    const sinMirar = e({ issue: 1, rol: 'verificador', estadoResultante: 'factory:hecha', datos: { sana: null, motivos: [] } });
    expect(calcularMetricas([...tarea(1), sinMirar]).problemasTrasMerge).toBe(0);
  });

  test('las especificaciones no son tareas', () => {
    const espec = e({ issue: 5, tipo: 'especificacion', rol: 'crear-tareas', estadoResultante: 'factory:hecha', turnos: 9, costoEstimadoUsd: 9 });
    expect(calcularMetricas([espec, ...tarea(1)])).toMatchObject({ tareasHechas: 1, turnosPorTarea: 10, costoEstimadoPorTareaUsd: 1 });
  });

  test('un índice vacío da ceros', () =>
    expect(calcularMetricas([])).toEqual({
      tareasHechas: 0, tareasBloqueadas: 0, rondasPorTarea: 0, costoEstimadoPorTareaUsd: 0, turnosPorTarea: 0, pausasPorCupo: 0, problemasTrasMerge: 0,
      cupo: { cincoHoras: null, sieteDias: null },
    }));

  describe('cupo', () => {
    const conCupo = (cupo: unknown, over: Partial<ResumenEjecucion> = {}) => e({ issue: 1, rol: 'implementador', datos: { cupo }, ...over });

    test('da la media y el máximo de cada ventana, y cuántas ejecuciones la midieron', () =>
      expect(calcularMetricas([
        conCupo({ cincoHoras: 0.1, sieteDias: 0.5 }), conCupo({ cincoHoras: 0.9, sieteDias: 0.51 }), conCupo({ cincoHoras: 0.2, sieteDias: 0.52 }),
      ]).cupo).toEqual({ cincoHoras: { mediciones: 3, media: 0.4, maximo: 0.9 }, sieteDias: { mediciones: 3, media: 0.51, maximo: 0.52 } }));

    test('cuenta todas las ejecuciones, también las de especificación y las que no terminaron', () =>
      expect(calcularMetricas([
        conCupo({ cincoHoras: 0, sieteDias: 0 }, { tipo: 'especificacion', rol: 'planificador' }), conCupo({ cincoHoras: 1, sieteDias: 0.3 }, { resultado: 'en-pausa' }),
      ]).cupo.cincoHoras).toEqual({ mediciones: 2, media: 0.5, maximo: 1 }));

    test('una ventana sin dato no cuenta como cero', () =>
      expect(calcularMetricas([conCupo({ cincoHoras: 0.4, sieteDias: null }), conCupo({ cincoHoras: null, sieteDias: null }), conCupo(null)]).cupo)
        .toEqual({ cincoHoras: { mediciones: 1, media: 0.4, maximo: 0.4 }, sieteDias: null }));

    test('las medias se redondean a cuatro decimales', () =>
      expect(calcularMetricas([0.1, 0.1, 0.2].map(n => conCupo({ cincoHoras: n, sieteDias: null }))).cupo.cincoHoras?.media).toBe(0.1333));

    test('unos datos raros no la rompen ni cuentan', () =>
      expect(calcularMetricas(['x', 3, [], {}, { cincoHoras: '0.5' }, { cincoHoras: Number.NaN }].map(c => conCupo(c))).cupo)
        .toEqual({ cincoHoras: null, sieteDias: null }));
  });
});

describe('contenidoMetricas', () => {
  test('se guarda junto al índice', () => expect(RUTA_METRICAS).toBe('ejecuciones/metricas.json'));

  test('lleva las métricas, el estado del criterio y sus umbrales', () => {
    const indice = muchas(20, 2);
    expect(contenidoMetricas(indice)).toEqual({
      metricas: calcularMetricas(indice),
      criterio: { ...evaluarCriterioDelegacion(indice), minimoTareas: 20, minimoPorcentaje: 90 },
    });
  });
});
