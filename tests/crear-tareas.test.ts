import { describe, expect, test } from 'vitest';
import { atenderEvento } from '../scripts/cli/guardia-io.js';
import { bloquearSiSigue } from '../scripts/cli/publicar-io.js';
import { reunirTarea } from '../scripts/cli/tarea-io.js';
import { crearTareas, leerEstadosTareas, liberarSiguiente } from '../scripts/cli/tareas-io.js';
import { comentarioTransicion, leerUltimaTransicion } from '../scripts/lib/estados.js';
import type { ClienteGitHub, Issue } from '../scripts/lib/github.js';
import { ANULACION_PLAN, type Plan, leerPlanAprobado, renderizarComentarioPlan } from '../scripts/lib/plan.js';
import { cuerpoTarea, leerIndiceTareas, renderizarIndiceTareas } from '../scripts/lib/tareas.js';
import type { Comentario } from '../scripts/lib/tipos.js';

const APP = 'factory-app[bot]';
const E = 1;
const plan: Plan = {
  notas: '',
  tareas: [
    { titulo: 'Botón', descripcion: 'Añadir botón', criterios: ['cuenta clics'], archivos: ['src/App.tsx'] },
    { titulo: 'Pie', descripcion: 'Renderiza <Pie fecha={new Date()} />', criterios: ['muestra el año'], archivos: ['src/Pie.tsx'] },
  ],
};
const propuesto = comentarioTransicion({ de: 'factory:lista', a: 'factory:plan-propuesto', origen: 'sistema', motivo: '' });

type Antes = (repo: Repo) => void;
interface Repo { issues: Map<number, Issue>; comentarios: Map<number, Comentario[]>; escrituras: string[] }

/** Un repositorio en memoria. `antes` y `despues` corren alrededor de cada llamada, por nombre y número de vez (`crearIssue 2`). */
function falso(p: {
  etiquetas?: string[]; comentarios?: Comentario[]; tareas?: Partial<Issue>[]; antes?: Record<string, Antes>; despues?: Record<string, Antes>;
} = {}) {
  const repo: Repo = { issues: new Map(), comentarios: new Map(), escrituras: [] };
  const poner = (i: Partial<Issue> & { numero: number }) => repo.issues.set(i.numero, {
    nodoId: `I${i.numero}`, titulo: 'T', cuerpo: 'C', autor: 'ana', etiquetas: [], abierto: true, esPr: false, ...i,
  });
  poner({ numero: E, etiquetas: p.etiquetas ?? ['factory:plan-aprobado'] });
  repo.comentarios.set(E, p.comentarios ?? [c(APP, renderizarComentarioPlan(plan)), c(APP, propuesto)]);
  for (const t of p.tareas ?? []) poner({ numero: 8, autor: APP, etiquetas: ['factory:pendiente'], ...t });

  const veces: Record<string, number> = {};
  let ganchos = { antes: p.antes ?? {}, despues: p.despues ?? {} };
  const llamar = async <T>(nombre: string, hacer: () => T): Promise<T> => {
    const vez = `${nombre} ${veces[nombre] = (veces[nombre] ?? 0) + 1}`;
    (ganchos.antes[vez] ?? ganchos.antes[`${nombre} *`])?.(repo);
    const r = hacer();
    (ganchos.despues[vez] ?? ganchos.despues[`${nombre} *`])?.(repo);
    return r;
  };
  const leer = (n: number) => {
    const i = repo.issues.get(n);
    if (!i) throw new Error('404');
    return { ...i, etiquetas: [...i.etiquetas] };
  };
  const cliente = {
    leerIssue: (n: number) => llamar('leerIssue', () => leer(n)),
    listarIssues: () => llamar('listarIssues', () => [...repo.issues.keys()].map(leer).reverse()),
    leerComentarios: (n: number) => llamar('leerComentarios', () => [...(repo.comentarios.get(n) ?? [])]),
    leerPermiso: async (u: string) => (u === 'ana' ? 'admin' : 'read'),
    buscarPr: async () => null,
    crearIssue: (d: { titulo: string; cuerpo: string; etiquetas: string[] }) => llamar('crearIssue', () => {
      const numero = Math.max(...repo.issues.keys()) + 1;
      poner({ numero, autor: APP, ...d });
      repo.escrituras.push(`crear #${numero} ${d.etiquetas}`);
      return numero;
    }),
    cambiarEtiquetas: (n: number, d: { quitar: string[]; poner: string[] }) => llamar('cambiarEtiquetas', () => {
      const i = repo.issues.get(n)!;
      i.etiquetas = [...new Set([...i.etiquetas.filter(e => !d.quitar.includes(e)), ...d.poner])];
      repo.escrituras.push(`#${n} ${d.poner}`);
    }),
    comentar: (n: number, cuerpo: string) => llamar('comentar', () => {
      repo.comentarios.set(n, [...(repo.comentarios.get(n) ?? []), c(APP, cuerpo)]);
      repo.escrituras.push(`#${n} comentario${cuerpo.includes('<!-- factory:tareas ') ? ' índice' : ''}`);
    }),
  } as unknown as ClienteGitHub;
  return {
    cliente, repo,
    /** Deja de fallar, como cuando una persona relanza más tarde. */
    arreglar: () => { ganchos = { antes: {}, despues: {} }; },
    etiquetas: (n: number) => repo.issues.get(n)?.etiquetas,
    marcar: (n: number, ...etiquetas: string[]) => { repo.issues.get(n)!.etiquetas = etiquetas; },
    tareas: () => [...repo.issues.values()].filter(i => i.autor === APP).map(i => i.numero),
    enMarcha: () => [...repo.issues.values()].filter(i => i.etiquetas.includes('factory:implementar')).map(i => i.numero),
    indice: () => leerIndiceTareas(repo.comentarios.get(E) ?? [], APP),
    transicion: (n: number) => leerUltimaTransicion(repo.comentarios.get(n) ?? [], APP),
    ultimo: (n: number) => repo.comentarios.get(n)!.at(-1)!.cuerpo,
  };
}
type Falso = ReturnType<typeof falso>;

function c(autor: string, cuerpo: string, fecha = '2026-01-01T00:00:00Z'): Comentario {
  return { autor, cuerpo, fecha };
}

const p = { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP };
const correr = (f: Falso) => crearTareas(f.cliente, p);
const error = () => { throw new Error('GitHub no responde'); };
const marcarE = (...etiquetas: string[]): Antes => r => { r.issues.get(E)!.etiquetas = etiquetas; };
const cerrarE: Antes = r => { r.issues.get(E)!.abierto = false; };

describe('crearTareas', () => {
  test('crea las tareas, publica el índice, pasa la especificación a en curso y libera la primera, en ese orden', async () => {
    const f = falso();
    expect(await correr(f)).toEqual({ estado: 'factory:en-curso', resultado: 'termino', motivo: expect.stringContaining('#2') });
    expect(f.repo.escrituras).toEqual([
      'crear #2 factory:pendiente', 'crear #3 factory:pendiente', '#1 comentario índice',
      '#1 factory:en-curso', '#1 comentario', '#2 factory:implementar', '#2 comentario',
    ]);
    expect(f.indice()).toEqual([{ numero: 2, orden: 1 }, { numero: 3, orden: 2 }]);
    expect([1, 2, 3].map(f.etiquetas)).toEqual([['factory:en-curso'], ['factory:implementar'], ['factory:pendiente']]);
    expect(f.transicion(E)).toEqual({ de: 'factory:plan-aprobado', a: 'factory:en-curso', origen: 'sistema' });
    expect(f.transicion(2)).toEqual({ de: 'factory:pendiente', a: 'factory:implementar', origen: 'sistema' });
  });

  test('cada issue lleva su título y su parte del plan', async () => {
    const f = falso();
    await correr(f);
    for (const [i, numero] of [2, 3].entries()) {
      expect(f.repo.issues.get(numero)).toMatchObject({ titulo: plan.tareas[i].titulo, cuerpo: cuerpoTarea(plan.tareas[i], E, i + 1, 2) });
    }
  });

  test('las etiquetas que no son de estado se conservan', async () => {
    const f = falso({ etiquetas: ['bug', 'factory:plan-aprobado'] });
    await correr(f);
    expect(f.etiquetas(E)).toEqual(['bug', 'factory:en-curso']);
  });

  // Punto 1 de Review Focus.
  test.each([
    ['no hay ninguno', []],
    ['lo escribió otra cuenta', [c('intruso', renderizarComentarioPlan(plan)), c('intruso', propuesto)]],
    ['no llegó a proponerse', [c(APP, renderizarComentarioPlan(plan)), c(APP, propuesto), c(APP, renderizarComentarioPlan({ ...plan, notas: 'otro' }))]],
    ['se anuló', [c(APP, renderizarComentarioPlan(plan)), c(APP, ANULACION_PLAN)]],
    ['se editó', [c(APP, renderizarComentarioPlan(plan).replace('Añadir', 'Quitar')), c(APP, propuesto)]],
    ['se rechazó', [c(APP, renderizarComentarioPlan(plan)), c(APP, propuesto), c(APP, comentarioTransicion({ de: 'factory:lista', a: 'factory:bloqueada', origen: 'sistema', motivo: '' }))]],
  ])('si el plan no vale porque %s, bloquea, dice qué hacer y no crea nada', async (_, comentarios) => {
    const f = falso({ comentarios });
    expect(leerPlanAprobado(comentarios, APP)).toBeNull();
    expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
    expect(f.repo.escrituras).toEqual(['#1 factory:bloqueada', '#1 comentario']);
    expect(f.ultimo(E)).toContain('Para pedir otro, deja `factory:lista` como su única etiqueta de estado');
    expect(f.transicion(E)).toEqual({ de: 'factory:plan-aprobado', a: 'factory:bloqueada', origen: 'sistema' });
  });

  test.each([[['factory:bloqueada']], [['factory:en-curso']], [[]], [['factory:plan-aprobado', 'factory:lista']]])(
    'si el estado ya es otro (%j), no toca nada', async etiquetas => {
      const f = falso({ etiquetas });
      expect(await correr(f)).toMatchObject({ estado: etiquetas.length === 1 ? etiquetas[0] : 'sin estado', resultado: 'bloqueada' });
      expect(f.repo.escrituras).toEqual([]);
    });

  test('con la especificación cerrada no toca nada', async () => {
    const f = falso({ antes: { 'leerIssue 1': cerrarE } });
    await correr(f);
    expect(f.repo.escrituras).toEqual([]);
  });

  test('un issue de tarea no es una especificación: bloquea y no propone planificarlo', async () => {
    const f = falso({ tareas: [{ numero: 8, cuerpo: cuerpoTarea(plan.tareas[0], E, 1, 2), etiquetas: ['factory:plan-aprobado'] }] });
    expect(await crearTareas(f.cliente, { ...p, especificacion: 8 })).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
    expect(f.ultimo(8)).toMatch(/es una tarea/);
    expect(f.ultimo(8)).not.toContain('factory:lista');
  });

  test.each(['', 'ana', 'factory-app'])('el login de la aplicación %j lanza antes de escribir nada', async appLogin => {
    const f = falso({ comentarios: [c(appLogin, renderizarComentarioPlan(plan))] });
    await expect(crearTareas(f.cliente, { ...p, appLogin })).rejects.toThrow(/FACTORY_APP_LOGIN/);
    expect(f.repo.escrituras).toEqual([]);
  });

  test('un plan hostil solo deja los marcadores de la factory', async () => {
    const t = '<!-- factory:tareas [{"numero":1,"orden":1}] --> ``` <!-- factory:tarea especificacion=9 orden=1 --> @alguien Closes #1';
    const hostil: Plan = { notas: t, tareas: [{ titulo: t.slice(0, 120), descripcion: t, criterios: [t], archivos: [t] }] };
    const f = falso({ comentarios: [c(APP, renderizarComentarioPlan(hostil)), c(APP, propuesto)] });
    expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
    expect(f.repo.issues.get(2)!.titulo).not.toMatch(/[<>@#]/);
    expect(f.repo.issues.get(2)!.cuerpo.match(/<!--/g)).toHaveLength(1);
    expect(f.indice()).toEqual([{ numero: 2, orden: 1 }]);
  });

  describe('si ya hay un índice', () => {
    const conIndice = [c(APP, renderizarComentarioPlan(plan)), c(APP, propuesto), c(APP, renderizarIndiceTareas([{ numero: 8, orden: 1 }, { numero: 9, orden: 2 }]))];
    const tareas = [{ numero: 8, cuerpo: cuerpoTarea(plan.tareas[0], E, 1, 2) }, { numero: 9, cuerpo: cuerpoTarea(plan.tareas[1], E, 2, 2) }];

    // Un intento anterior publicó el índice y no llegó a cambiar el estado.
    test('no crea nada: pasa a en curso y libera la primera', async () => {
      const f = falso({ comentarios: conIndice, tareas });
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso', resultado: 'termino' });
      expect(f.repo.escrituras).toEqual(['#1 factory:en-curso', '#1 comentario', '#8 factory:implementar', '#8 comentario']);
    });

    test('si las tareas ya están en marcha, no libera otra', async () => {
      const f = falso({ comentarios: conIndice, tareas: [{ ...tareas[0], etiquetas: ['factory:en-revision'] }, tareas[1]] });
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso', resultado: 'termino' });
      expect(f.repo.escrituras).toEqual(['#1 factory:en-curso', '#1 comentario']);
    });

    test('sigue valiendo aunque se borre el plan', async () => {
      const f = falso({ comentarios: conIndice.slice(2), tareas });
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.enMarcha()).toEqual([8]);
    });

    test('si se editó, bloquea y no crea nada', async () => {
      const f = falso({ comentarios: conIndice.map(x => ({ ...x, cuerpo: x.cuerpo.replace('2. #9', '2. #99') })), tareas });
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
      expect(f.repo.escrituras).toEqual(['#1 factory:bloqueada', '#1 comentario']);
      expect(f.ultimo(E)).toMatch(/índice.*bórralo/is);
      expect(f.ultimo(E)).toContain('deja `factory:plan-aprobado` como su única etiqueta de estado');
      expect(f.ultimo(E)).not.toMatch(/ponle|vuelve a poner/);
    });

    test('y si después se borra, se recupera sin duplicar tareas', async () => {
      const f = falso({ comentarios: conIndice.slice(0, 2), tareas });
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.tareas()).toEqual([8, 9]);
      expect(f.indice()).toEqual([{ numero: 8, orden: 1 }, { numero: 9, orden: 2 }]);
    });

    // Lo que pide el motivo del bloqueo no puede repetir el trabajo ya hecho.
    test.each([
      ['hecha', { abierto: false, etiquetas: ['factory:hecha'] }, [9], 9], ['en revisión', { etiquetas: ['factory:en-revision'] }, [], null],
    ] as [string, Partial<Issue>, number[], number | null][])('y si la primera ya está %s, no la vuelve a crear ni a lanzar', async (_, cambios, enMarcha) => {
      const f = falso({ comentarios: conIndice.slice(0, 2), tareas: [{ ...tareas[0], ...cambios }, tareas[1]] });
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.tareas()).toEqual([8, 9]);
      expect(f.enMarcha()).toEqual(enMarcha);
    });

    test.each([
      ['las dos existen', {}], ['la primera se cerró sin hacer', { abierto: false }],
    ])('y si una persona adelantó la segunda (%s), no lanza otra a la vez: bloquea y la nombra', async (_, cambios) => {
      const f = falso({ comentarios: conIndice.slice(0, 2), tareas: [{ ...tareas[0], ...cambios }, { ...tareas[1], etiquetas: ['factory:implementar'] }] });
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
      expect(f.enMarcha()).toEqual([9]);
      expect(f.ultimo(E)).toContain('#9');
      f.marcar(9, 'factory:hecha');
      f.marcar(E, 'factory:plan-aprobado');
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.enMarcha()).toEqual([f.indice()![0].numero]);
    });

    test.each([
      ['un plan nuevo', renderizarComentarioPlan({ ...plan, tareas: [{ ...plan.tareas[0], descripcion: 'otra' }] }), [c(APP, propuesto)]], ['una anulación', ANULACION_PLAN, []],
    ])('si tras el índice hay %s, el bloqueo dice cómo seguir con lo que ya había', async (_, cuerpo, resto) => {
      const f = falso({ comentarios: [...conIndice, c(APP, cuerpo), ...resto], tareas });
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada' });
      expect(f.ultimo(E)).toMatch(/seguir con las tareas que ya había, borra/);
      f.repo.comentarios.set(E, conIndice);
      f.marcar(E, 'factory:plan-aprobado');
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.enMarcha()).toEqual([8]);
    });

    test('con todas hechas no vuelve a empezar: bloquea y lo dice', async () => {
      const hecha = { abierto: false, etiquetas: ['factory:hecha'] };
      for (const comentarios of [conIndice, conIndice.slice(0, 2)]) {
        const f = falso({ comentarios, tareas: tareas.map(t => ({ ...t, ...hecha })) });
        expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
        expect(f.ultimo(E)).toMatch(/hechas/);
        expect(f.ultimo(E)).toContain('deja `factory:hecha` como su única etiqueta de estado y ciérrala');
        expect(f.ultimo(E)).toContain('reábrela y deja `factory:pendiente` como su única etiqueta de estado; después, en esta especificación, deja `factory:plan-aprobado`');
        expect(f.ultimo(E)).toContain('deja `factory:plan-aprobado` como su única etiqueta de estado');
        expect(f.ultimo(E)).not.toMatch(/ponle|vuelve a poner/);
        expect(f.tareas()).toEqual([8, 9]);
        expect(f.enMarcha()).toEqual([]);
      }
    });

    test('uno de otra cuenta no cuenta', async () => {
      const f = falso({ comentarios: conIndice.map((x, i) => (i === 2 ? { ...x, autor: 'intruso' } : x)) });
      await correr(f);
      expect(f.tareas()).toEqual([2, 3]);
    });

    // El plan se rechazó después de crear las tareas y se aprobó otro.
    test('si es de un plan anterior con tareas abiertas, bloquea y las nombra', async () => {
      const otro = { ...plan, tareas: [{ ...plan.tareas[0], descripcion: 'otra' }] };
      const f = falso({ comentarios: [...conIndice, c(APP, renderizarComentarioPlan(otro)), c(APP, propuesto)], tareas });
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada' });
      expect(f.ultimo(E)).toContain('#8, #9');
      expect(f.enMarcha()).toEqual([]);
    });

    test.each([
      ['atascada', { abierto: false }], ['completa', { abierto: false, etiquetas: ['factory:hecha'] }],
    ])('si está %s y falla al bloquear, lo vuelve a intentar', async (_, cambios) => {
      const f = falso({ comentarios: conIndice, tareas: tareas.map(t => ({ ...t, ...cambios })), antes: { 'cambiarEtiquetas 2': error } });
      await expect(correr(f)).rejects.toThrow('GitHub no responde');
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
    });

    test('si una persona cierra las del plan anterior, se crean las del nuevo y solo esas se liberan', async () => {
      const otro = { ...plan, tareas: [{ ...plan.tareas[0], descripcion: 'otra' }] };
      const f = falso({
        comentarios: [...conIndice, c(APP, renderizarComentarioPlan(otro)), c(APP, propuesto)], tareas: tareas.map(t => ({ ...t, abierto: false })),
      });
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.indice()).toEqual([{ numero: 10, orden: 1 }]);
      expect(f.enMarcha()).toEqual([10]);
    });

    test.each([
      ['es de una persona', { autor: 'ana' }], ['es de otra especificación', { cuerpo: cuerpoTarea(plan.tareas[0], 5, 1, 2) }],
      ['está cerrada', { abierto: false }], ['no tiene estado', { etiquetas: [] }], ['tiene un estado de especificación', { etiquetas: ['factory:lista'] }],
    ])('si la tarea que toca %s, bloquea y la nombra', async (_, cambios) => {
      const f = falso({ comentarios: conIndice, tareas: [{ ...tareas[0], ...cambios }, tareas[1]] });
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
      expect(f.enMarcha()).toEqual([]);
      expect(f.ultimo(E)).toMatch(/#8.*`factory:plan-aprobado`/s);
      expect(f.transicion(E)).toEqual({ de: 'factory:en-curso', a: 'factory:bloqueada', origen: 'sistema' });
    });
  });

  // Si falla a mitad y se relanza, ni se duplica nada ni queda una tarea suelta que luego se libere.
  describe('si falla a mitad', () => {
    /** Como crear-tareas.ts. */
    const conBloqueo = async (f: Falso) => {
      await expect(correr(f)).rejects.toThrow('GitHub no responde');
      return bloquearSiSigue(f.cliente, E, p.etiqueta, 'm').catch(() => 'desconocido');
    };
    const relanzar = async (f: Falso) => {
      f.arreglar();
      f.marcar(E, 'factory:plan-aprobado');
      return correr(f);
    };

    test.each([
      ['al leer el estado', { antes: { 'leerIssue 1': error } }], ['al leer los comentarios', { antes: { 'leerComentarios 1': error } }],
      ['al buscar tareas previas', { antes: { 'listarIssues 1': error } }],
      ['antes de crear la primera', { antes: { 'crearIssue 1': error } }], ['tras crear la primera sin que llegue la respuesta', { despues: { 'crearIssue 1': error } }],
      ['al releer antes de la segunda', { antes: { 'leerIssue 3': error } }],
      ['antes de crear la segunda', { antes: { 'crearIssue 2': error } }], ['tras crear la segunda sin que llegue la respuesta', { despues: { 'crearIssue 2': error } }],
      ['al releer antes del índice', { antes: { 'leerIssue 4': error } }],
      ['antes del índice', { antes: { 'comentar 1': error } }], ['tras el índice sin que llegue la respuesta', { despues: { 'comentar 1': error } }],
      ['antes de pasar a en curso', { antes: { 'cambiarEtiquetas 1': error } }], ['tras pasar a en curso sin que llegue la respuesta', { despues: { 'cambiarEtiquetas 1': error } }],
      ['al comentar la transición', { antes: { 'comentar 2': error } }], ['tras comentar la transición', { despues: { 'comentar 2': error } }],
      ['al releer los comentarios', { antes: { 'leerComentarios 2': error } }],
      ['antes de liberar', { antes: { 'cambiarEtiquetas 2': error } }],
    ])('%s: queda bloqueada, sin nada en marcha, y al relanzar termina sin duplicar', async (_, fallo) => {
      const f = falso(fallo);
      expect(await conBloqueo(f)).toBe('factory:bloqueada');
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
      expect(f.enMarcha()).toEqual([]);
      expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();

      expect(await relanzar(f)).toMatchObject({ estado: 'factory:en-curso', resultado: 'termino' });
      expect(f.tareas()).toEqual([2, 3]);
      expect(f.indice()!.map(t => f.repo.issues.get(t.numero)!.titulo)).toEqual(['Botón', 'Pie']);
      expect(f.enMarcha()).toEqual([f.indice()![0].numero]);
      expect(f.repo.escrituras.filter(x => x.includes('índice'))).toHaveLength(1);
    });

    // La primera tarea ya arrancó: relanzar no puede volver a lanzarla ni liberar la segunda.
    test.each([
      ['tras liberar sin que llegue la respuesta', { despues: { 'cambiarEtiquetas 2': error } }], ['al comentar la liberación', { antes: { 'comentar 3': error } }],
    ])('%s: queda bloqueada y al relanzar no libera otra', async (_, fallo) => {
      const f = falso(fallo);
      expect(await conBloqueo(f)).toBe('factory:bloqueada');
      expect(f.enMarcha()).toEqual([2]);
      f.repo.escrituras.length = 0;
      expect(await relanzar(f)).toMatchObject({ estado: 'factory:en-curso', resultado: 'termino' });
      expect(f.repo.escrituras).toEqual(['#1 factory:en-curso', '#1 comentario']);
    });

    test('si GitHub deja de responder, no libera nada y el error que se ve es el primero', async () => {
      const f = falso({ antes: { 'comentar 1': error, 'cambiarEtiquetas *': () => { throw new Error('otro'); } } });
      expect(await conBloqueo(f)).toBe('desconocido');
      expect(f.enMarcha()).toEqual([]);
      expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
      expect(await relanzar(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.tareas()).toEqual([2, 3]);
    });

    // En curso y sin nada en marcha no lo vería nadie: un fallo suelto al bloquear no puede dejarla así.
    test('si falla al liberar y la primera vez también al bloquear, acaba bloqueada', async () => {
      const f = falso({ antes: { 'leerComentarios 2': error, 'leerIssue 6': () => { throw new Error('otro'); } } });
      await expect(correr(f)).rejects.toThrow('GitHub no responde');
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
      expect(f.ultimo(E)).toContain('deja `factory:plan-aprobado` como su única etiqueta de estado');
    });

    test('si falla al liberar y tampoco se puede bloquear, el error que se ve es el primero', async () => {
      const f = falso({ antes: { 'leerComentarios 2': error, 'cambiarEtiquetas 2': () => { throw new Error('otro'); }, 'cambiarEtiquetas 3': () => { throw new Error('otro'); } } });
      await expect(correr(f)).rejects.toThrow('GitHub no responde');
      expect(f.enMarcha()).toEqual([]);
    });

    test('un plan nuevo tras un fallo no libera las tareas sueltas del anterior', async () => {
      const f = falso({ antes: { 'crearIssue 2': error } });
      await conBloqueo(f);
      f.repo.comentarios.get(E)!.push(c(APP, renderizarComentarioPlan({ ...plan, tareas: [{ ...plan.tareas[0], descripcion: 'otra' }] })), c(APP, propuesto));
      expect(await relanzar(f)).toMatchObject({ estado: 'factory:bloqueada' });
      expect(f.ultimo(E)).toContain('#2');
      f.repo.issues.get(2)!.abierto = false;
      expect(await relanzar(f)).toMatchObject({ estado: 'factory:en-curso' });
      expect(f.enMarcha()).toEqual([3]);
    });
  });

  describe('si una persona cambia algo a mitad, manda', () => {
    test.each([
      ['antes de crear la primera', { antes: { 'leerIssue 2': marcarE('factory:lista') } }, 0],
      ['antes de crear la segunda', { despues: { 'crearIssue 1': marcarE('factory:lista') } }, 1],
      ['antes del índice', { despues: { 'crearIssue 2': marcarE('factory:lista') } }, 2],
      ['antes de pasar a en curso', { despues: { 'comentar 1': marcarE('factory:lista') } }, 2],
    ])('%s', async (momento, cambio, creadas) => {
      const f = falso(cambio);
      expect(await correr(f)).toMatchObject({ estado: 'factory:lista', resultado: 'bloqueada' });
      expect(f.etiquetas(E)).toEqual(['factory:lista']);
      expect(f.tareas()).toHaveLength(creadas);
      expect(f.enMarcha()).toEqual([]);
      expect(f.indice() === null).toBe(momento !== 'antes de pasar a en curso');
      expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
    });

    test('si la cierra, no se crea nada más', async () => {
      const f = falso({ despues: { 'crearIssue 1': cerrarE } });
      expect(await correr(f)).toMatchObject({ resultado: 'bloqueada' });
      expect(f.tareas()).toEqual([2]);
      expect(f.indice()).toBeNull();
    });

    test('si borra el índice justo después de pasar a en curso, bloquea: no se sabe qué tarea toca', async () => {
      const f = falso({ despues: { 'comentar 2': r => { r.comentarios.set(E, []); } } });
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
      expect(f.enMarcha()).toEqual([]);
      expect(f.ultimo(E)).toContain('deja `factory:plan-aprobado` como su única etiqueta de estado');
      expect(f.ultimo(E)).not.toMatch(/ponle|vuelve a poner/);
    });

    test('si la bloquea justo después de pasar a en curso, no se libera nada', async () => {
      const f = falso({ despues: { 'comentar 2': marcarE('factory:bloqueada') } });
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
      expect(f.enMarcha()).toEqual([]);
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
    });

    test('si cierra la primera tarea justo antes de que se libere, bloquea: si no, quedaría parada sin que se vea', async () => {
      const f = falso();
      const { leerIssue } = f.cliente;
      let lecturas = 0;
      f.cliente.leerIssue = async n => {
        const i = await leerIssue(n);
        if (n === 2 && ++lecturas === 1) f.repo.issues.get(2)!.abierto = false;
        return i;
      };
      expect(await correr(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada' });
      expect(f.enMarcha()).toEqual([]);
    });

    test.each([
      ['la marca como hecha', ['factory:hecha'], 'factory:en-curso', [3]], ['le pone un estado de especificación', ['factory:lista'], 'factory:bloqueada', []],
      ['le quita el estado', [], 'factory:bloqueada', []], ['la bloquea', ['factory:bloqueada'], 'factory:en-curso', []],
    ])('si justo antes de liberar la primera %s, se vuelve a mirar cuál toca', async (_, etiquetas, estado, enMarcha) => {
      const f = falso();
      const { leerIssue } = f.cliente;
      let lecturas = 0;
      f.cliente.leerIssue = async n => {
        const i = await leerIssue(n);
        if (n === 2 && ++lecturas === 1) f.marcar(2, ...etiquetas);
        return i;
      };
      expect(await correr(f)).toMatchObject({ estado });
      expect(f.enMarcha()).toEqual(enMarcha);
    });

    test('si bloquea la primera tarea antes de que se libere, no se libera ninguna', async () => {
      const f = falso({ despues: { 'comentar 2': r => { r.issues.get(2)!.etiquetas = ['factory:bloqueada']; } } });
      expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso', resultado: 'termino' });
      expect(f.enMarcha()).toEqual([]);
      expect(f.etiquetas(2)).toEqual(['factory:bloqueada']);
    });
  });

  test('un segundo run del mismo evento no hace nada', async () => {
    const f = falso();
    await correr(f);
    f.repo.escrituras.length = 0;
    expect(await correr(f)).toMatchObject({ estado: 'factory:en-curso' });
    expect(f.repo.escrituras).toEqual([]);
  });

  test('si una persona devuelve la primera a pendiente, un segundo run no la libera', async () => {
    const f = falso();
    await correr(f);
    f.marcar(2, 'factory:pendiente');
    f.repo.escrituras.length = 0;
    await correr(f);
    expect(f.repo.escrituras).toEqual([]);
  });

  // La cola por issue lo evita en el flujo; si aun así pasara, no puede quedar más de una tarea en marcha.
  test('dos runs a la vez no dejan dos tareas en marcha', async () => {
    const f = falso();
    await Promise.allSettled([correr(f), correr(f)]);
    expect(f.enMarcha().length).toBeLessThanOrEqual(1);
    expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
  });
});

describe('liberarSiguiente', () => {
  const en = async (...estados: string[][]) => {
    const f = falso();
    await correr(f);
    for (const [i, etiquetas] of estados.entries()) f.marcar(i + 2, ...etiquetas);
    f.repo.escrituras.length = 0;
    return f;
  };
  const H = ['factory:hecha'];
  const P = ['factory:pendiente'];

  // Así la usará el verificador (Tarea 17).
  test('cuando la primera está hecha, libera la segunda', async () => {
    const f = await en(H, P);
    f.repo.issues.get(2)!.abierto = false;
    expect(await liberarSiguiente(f.cliente, E, APP)).toBe(3);
    expect(f.repo.escrituras).toEqual(['#3 factory:implementar', '#3 comentario']);
    expect(f.transicion(3)).toEqual({ de: 'factory:pendiente', a: 'factory:implementar', origen: 'sistema' });
  });

  test('llamada dos veces, la segunda no hace nada', async () => {
    const f = await en(H, P);
    await liberarSiguiente(f.cliente, E, APP);
    f.repo.escrituras.length = 0;
    expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
    expect(f.repo.escrituras).toEqual([]);
  });

  test.each([
    ['todas están hechas', [H, H]], ['la primera sigue en marcha', [['factory:en-revision'], P]], ['la primera está bloqueada', [['factory:bloqueada'], P]],
    ['la primera no tiene estado', [[], P]], ['la primera tiene dos estados', [['factory:hecha', 'factory:pendiente'], P]],
    ['la que toca tiene dos estados', [H, ['factory:pendiente', 'factory:lista']]],
  ])('si %s, no hace nada', async (_, estados) => {
    const f = await en(...estados);
    expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
    expect(f.repo.escrituras).toEqual([]);
  });

  test.each([
    ['la especificación está bloqueada', (f: Falso) => f.marcar(E, 'factory:bloqueada')],
    ['la especificación está en dos estados', (f: Falso) => f.marcar(E, 'factory:en-curso', 'factory:lista')],
    ['la especificación está cerrada', (f: Falso) => { f.repo.issues.get(E)!.abierto = false; }],
    ['la especificación sigue en plan-aprobado', (f: Falso) => f.marcar(E, 'factory:plan-aprobado')],
    ['hay un plan posterior al índice', (f: Falso) => { f.repo.comentarios.get(E)!.push(c(APP, renderizarComentarioPlan(plan)), c(APP, propuesto)); }],
    ['el índice se borró', (f: Falso) => { f.repo.comentarios.set(E, []); }],
    ['el índice lo escribió otra cuenta', (f: Falso) => { f.repo.comentarios.set(E, [c('intruso', renderizarIndiceTareas([{ numero: 2, orden: 1 }, { numero: 3, orden: 2 }]))]); }],
    ['el índice se editó', (f: Falso) => { f.repo.comentarios.set(E, f.repo.comentarios.get(E)!.map(x => ({ ...x, cuerpo: x.cuerpo.replace('2. #3', '2. #4') }))); }],
    ['la que toca está cerrada', (f: Falso) => { f.repo.issues.get(3)!.abierto = false; }],
    ['la que toca perdió su marcador', (f: Falso) => { f.repo.issues.get(3)!.cuerpo = 'x'; }],
    ['la que toca es de una persona', (f: Falso) => { f.repo.issues.get(3)!.autor = 'ana'; }],
    ['la anterior no es una tarea', (f: Falso) => { f.repo.issues.get(2)!.autor = 'ana'; }],
  ])('si %s, no hace nada', async (_, romper) => {
    const f = await en(H, P);
    romper(f);
    expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
    expect(f.repo.escrituras).toEqual([]);
  });

  // Quien tiene escritura puede editar el comentario entero, pero no hacer que otro issue pase por una tarea.
  test('un índice que apunta a otro issue no lo libera', async () => {
    const f = await en(H, P);
    f.repo.issues.set(50, { ...f.repo.issues.get(3)!, numero: 50, autor: 'ana', etiquetas: [...P] });
    f.repo.comentarios.set(E, [c(APP, renderizarIndiceTareas([{ numero: 2, orden: 1 }, { numero: 50, orden: 2 }]))]);
    expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
    expect(f.enMarcha()).toEqual([]);
  });

  test.each(['leerComentarios', 'leerIssue'])('si %s falla, lanza y no libera nada', async nombre => {
    const f = await en(H, P);
    (f.cliente as unknown as Record<string, () => Promise<never>>)[nombre] = async () => error();
    await expect(liberarSiguiente(f.cliente, E, APP)).rejects.toThrow('GitHub no responde');
    expect(f.enMarcha()).toEqual([]);
  });

  test('si una persona la mueve justo antes, manda y no cuenta como liberada', async () => {
    const f = await en(H, P);
    const { leerIssue } = f.cliente;
    let lecturas = 0;
    f.cliente.leerIssue = async n => {
      const i = await leerIssue(n);
      if (n === 3 && ++lecturas === 1) f.marcar(3, 'factory:bloqueada');
      return i;
    };
    expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
    expect(f.etiquetas(3)).toEqual(['factory:bloqueada']);
  });

  test('si la especificación se bloquea mientras lee las tareas, no libera nada', async () => {
    const f = await en(H, P);
    const { leerIssue } = f.cliente;
    f.cliente.leerIssue = async n => {
      const i = await leerIssue(n);
      if (n === 3) f.marcar(E, 'factory:bloqueada');
      return i;
    };
    expect(await liberarSiguiente(f.cliente, E, APP)).toBeNull();
    expect(f.enMarcha()).toEqual([]);
  });

  test.each(['', 'ana'])('el login de la aplicación %j lanza', async appLogin =>
    await expect(liberarSiguiente((await en(H, P)).cliente, E, appLogin)).rejects.toThrow(/FACTORY_APP_LOGIN/));
});

test('leerEstadosTareas deja fuera lo que no es una tarea de la especificación', async () => {
  const f = falso();
  await correr(f);
  f.repo.issues.get(3)!.autor = 'ana';
  expect(await leerEstadosTareas(f.cliente, f.indice()!, E, APP)).toEqual({ 2: 'factory:implementar' });
});

// Lo que pasa después, con los eventos que genera la aplicación.
describe('después de crear las tareas', () => {
  const config = { activa: true, horario: '00-24', zona: 'UTC', ahora: new Date('2026-01-01T12:00:00Z'), appLogin: APP };
  const evento = (issue: number, etiqueta: string) => ({ issue, etiqueta, actor: APP });

  test('la guardia deja pasar la tarea liberada, con la aplicación como autora y como actora', async () => {
    const f = falso();
    await correr(f);
    expect((await atenderEvento(f.cliente, evento(2, 'factory:implementar'), config)).salidas).toEqual({ accion: 'ejecutar', issue: 2, tipo: 'tarea' });
    // El evento de su creación llega cuando ya está en factory:implementar.
    expect((await atenderEvento(f.cliente, evento(2, 'factory:pendiente'), config)).salidas.accion).toBe('ignorar');
  });

  test('una tarea pendiente no cambia nada ni se bloquea', async () => {
    const f = falso();
    await correr(f);
    f.repo.escrituras.length = 0;
    await atenderEvento(f.cliente, evento(3, 'factory:pendiente'), config);
    expect(f.repo.escrituras).toEqual([]);
  });

  // Con la factory apagada, crear-tareas corre y la tarea espera con su etiqueta: la reconciliación (Tarea 18) la reintenta.
  // La reconciliación la reanuda al volver a encenderse: lo dice la transición.
  test('con la factory apagada, la tarea liberada pasa a en pausa recordando de dónde venía', async () => {
    const f = falso();
    const apagada = { ...config, activa: false };
    expect((await atenderEvento(f.cliente, { issue: E, etiqueta: 'factory:plan-aprobado', actor: 'ana' }, apagada)).salidas.accion).toBe('ejecutar');
    await correr(f);
    f.repo.escrituras.length = 0;
    expect((await atenderEvento(f.cliente, evento(2, 'factory:implementar'), apagada)).salidas.accion).toBe('esperar');
    expect(f.repo.escrituras).toEqual(['#2 factory:en-pausa', '#2 comentario']);
    expect(f.etiquetas(2)).toEqual(['factory:en-pausa']);
    expect(f.transicion(2)).toMatchObject({ de: 'factory:implementar', a: 'factory:en-pausa', origen: 'sistema' });
  });

  test('el implementador recibe su parte del plan tal cual', async () => {
    const f = falso();
    await correr(f);
    f.marcar(3, 'factory:implementar');
    const { titulo, cuerpo, comentarios } = await reunirTarea(f.cliente, { issue: 3, etiqueta: 'factory:implementar', appLogin: APP });
    expect(titulo).toBe('Pie');
    expect(cuerpo).toContain('Renderiza <Pie fecha={new Date()} />');
    expect(cuerpo).not.toContain('<!--');
    expect(comentarios).toEqual([]);
  });

  // Solo el texto que escribió la factory se restaura.
  test('el cuerpo de un issue de una persona llega sin cambios, aunque copie el marcador', async () => {
    const cuerpo = cuerpoTarea({ ...plan.tareas[0], descripcion: 'a <!-- b' }, E, 1, 2);
    const f = falso({ tareas: [{ numero: 8, autor: 'ana', cuerpo, etiquetas: ['factory:implementar'] }] });
    expect((await reunirTarea(f.cliente, { issue: 8, etiqueta: 'factory:implementar', appLogin: APP })).cuerpo).toBe(cuerpo);
  });
});
