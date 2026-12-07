import { describe, expect, test } from 'vitest';
import { crearTareas } from '../scripts/cli/tareas-io.js';
import { comprobarFusion, verificarFusion } from '../scripts/cli/verificador-io.js';
import { leerUltimaTransicion } from '../scripts/lib/estados.js';
import { type ClienteGitHub, type EjecucionFlujo, type Issue, aEjecucionFlujo } from '../scripts/lib/github.js';
import { cuerpoTarea, renderizarIndiceTareas } from '../scripts/lib/tareas.js';
import type { Comentario } from '../scripts/lib/tipos.js';
import {
  type EntradaSalud, CI, DESPLIEGUE, cuerpoIncidencia, decidirInicio, estadoDeFlujo, evaluarSalud, leerMarcadorIncidencia, leerUrlDespliegue,
  seguirEsperando, tituloIncidencia,
} from '../scripts/lib/verificador.js';

describe('evaluarSalud', () => {
  const ok = { ciPrincipal: 'success', despliegue: 'success', estadoHttp: 200, urlDespliegue: 'https://x' } as const;
  test('todo en verde es sana', () => expect(evaluarSalud(ok)).toEqual({ sana: true, pendiente: false, motivos: [] }));
  test('CI en rojo no es sana y dice por qué', () => {
    const r = evaluarSalud({ ...ok, ciPrincipal: 'failure' });
    expect(r.sana).toBe(false);
    expect(r.motivos[0]).toMatch(/CI/);
  });
  test('la página que no responde 200 no es sana', () =>
    expect(evaluarSalud({ ...ok, estadoHttp: 404 }).sana).toBe(false));
  test('sin respuesta HTTP no es sana', () => expect(evaluarSalud({ ...ok, estadoHttp: null }).sana).toBe(false));
  test('mientras algo sigue corriendo es pendiente', () =>
    expect(evaluarSalud({ ...ok, despliegue: 'pending' })).toMatchObject({ sana: false, pendiente: true }));
  test('un proyecto sin despliegue solo mira el CI', () =>
    expect(evaluarSalud({ ciPrincipal: 'success', despliegue: null, estadoHttp: null, urlDespliegue: null }).sana).toBe(true));

  // Más allá del plan.
  test('cada motivo dice qué falla', () => {
    expect(evaluarSalud({ ...ok, ciPrincipal: 'pending' }).motivos).toEqual(['El CI de main sigue en marcha.']);
    expect(evaluarSalud({ ...ok, ciPrincipal: null }).motivos).toEqual(['El CI de main no ha empezado.']);
    expect(evaluarSalud({ ...ok, despliegue: 'failure' }).motivos).toEqual(['El despliegue de main falló.']);
    expect(evaluarSalud({ ...ok, despliegue: null }).motivos).toEqual(['El despliegue de main no ha empezado.']);
    expect(evaluarSalud({ ...ok, estadoHttp: 404 }).motivos).toEqual(['https://x responde 404, y no 200.']);
    expect(evaluarSalud({ ...ok, estadoHttp: null }).motivos).toEqual(['https://x no responde.']);
  });
  test('el CI va antes que el despliegue', () =>
    expect(evaluarSalud({ ...ok, ciPrincipal: 'failure', despliegue: 'failure' }).motivos).toEqual(['El CI de main falló.', 'El despliegue de main falló.']));
  test('el CI que no ha empezado también es pendiente', () =>
    expect(evaluarSalud({ ...ok, ciPrincipal: null })).toMatchObject({ sana: false, pendiente: true }));
  // Esperar no cambiaría nada: ya no puede estar sana.
  test('con algo en rojo no es pendiente aunque otra cosa siga corriendo', () => {
    expect(evaluarSalud({ ...ok, ciPrincipal: 'failure', despliegue: 'pending' }).pendiente).toBe(false);
    expect(evaluarSalud({ ...ok, ciPrincipal: 'pending', despliegue: 'failure' }).pendiente).toBe(false);
  });
  test('la página solo se mira con el despliegue en verde', () => {
    expect(evaluarSalud({ ...ok, despliegue: 'pending', estadoHttp: null }).motivos).toEqual(['El despliegue de main sigue en marcha.']);
    expect(evaluarSalud({ ...ok, despliegue: 'failure', estadoHttp: 200 }).sana).toBe(false);
  });
  test('una página que no responde no es pendiente', () => expect(evaluarSalud({ ...ok, estadoHttp: 503 }).pendiente).toBe(false));
  test('con un despliegue y sin dirección mira el despliegue, pero no la página', () => {
    expect(evaluarSalud({ ...ok, urlDespliegue: null, estadoHttp: null }).sana).toBe(true);
    expect(evaluarSalud({ ...ok, urlDespliegue: null, despliegue: 'failure' }).sana).toBe(false);
  });
  test.each([199, 201, 204, 301, 500])('responder %i no es sana', estadoHttp => expect(evaluarSalud({ ...ok, estadoHttp }).sana).toBe(false));
});

describe('seguirEsperando', () => {
  const ok: EntradaSalud = { ciPrincipal: 'success', despliegue: 'success', estadoHttp: 200, urlDespliegue: 'https://x' };
  test('sana, no', () => expect(seguirEsperando(ok)).toBe(false));
  test('con algo en marcha, sí', () => {
    expect(seguirEsperando({ ...ok, ciPrincipal: 'pending' })).toBe(true);
    expect(seguirEsperando({ ...ok, despliegue: null })).toBe(true);
  });
  // GitHub Pages tarda en servir lo que se acaba de desplegar.
  test('si solo falta que la página responda, sí', () => {
    expect(seguirEsperando({ ...ok, estadoHttp: 404 })).toBe(true);
    expect(seguirEsperando({ ...ok, estadoHttp: null })).toBe(true);
  });
  test('con el CI o el despliegue en rojo, no', () => {
    expect(seguirEsperando({ ...ok, ciPrincipal: 'failure' })).toBe(false);
    expect(seguirEsperando({ ...ok, despliegue: 'failure', estadoHttp: null })).toBe(false);
    expect(seguirEsperando({ ...ok, ciPrincipal: 'failure', estadoHttp: 404 })).toBe(false);
  });
});

const REPO = 'ana/web';
const SHA = 'a'.repeat(40);
const run = (c: Partial<EjecucionFlujo> = {}): EjecucionFlujo =>
  ({ id: 1, ruta: CI, evento: 'push', rama: 'main', repo: REPO, estado: 'completed', conclusion: 'success', ...c });

describe('estadoDeFlujo', () => {
  test('sin ejecución, null', () => expect(estadoDeFlujo([], CI, REPO)).toBeNull());
  test.each([['success', 'success'], ['failure', 'failure'], ['cancelled', 'failure'], ['skipped', 'failure'], ['timed_out', 'failure'], [null, 'failure']])(
    'terminada con %j es %s', (conclusion, esperado) => expect(estadoDeFlujo([run({ conclusion })], CI, REPO)).toBe(esperado));
  test.each(['queued', 'in_progress', 'waiting', 'requested', 'pending'])('%s es pendiente', estado =>
    expect(estadoDeFlujo([run({ estado, conclusion: null })], CI, REPO)).toBe('pending'));
  test('cuenta la más reciente', () => {
    expect(estadoDeFlujo([run({ id: 2 }), run({ id: 3, conclusion: 'failure' }), run({ id: 1 })], CI, REPO)).toBe('failure');
    expect(estadoDeFlujo([run({ id: 3 }), run({ id: 2, conclusion: 'failure' })], CI, REPO)).toBe('success');
  });
  // Lo que se ejecuta con el mismo commit desde otra rama, otro evento u otro archivo no es el CI de main.
  test.each([
    ['otro flujo', { ruta: DESPLIEGUE }], ['otro evento', { evento: 'pull_request' }], ['otra rama', { rama: 'factory/tarea-1' }],
    ['otro repositorio', { repo: 'x/web' }], ['un fork borrado', { repo: '' }], ['el mismo flujo en otra ruta', { ruta: `x/${CI}` }],
  ])('no cuenta %s', (_, c) => expect(estadoDeFlujo([run({ id: 9, conclusion: 'failure', ...c }), run()], CI, REPO)).toBe('success'));
  test('el repositorio no distingue mayúsculas', () => expect(estadoDeFlujo([run({ repo: 'Ana/Web' })], CI, REPO)).toBe('success'));
});

describe('leerUrlDespliegue', () => {
  test('la de la configuración', () => expect(leerUrlDespliegue('{"urlDespliegue":"https://ana.github.io/web/"}')).toBe('https://ana.github.io/web/'));
  test('sin ella, el proyecto no despliega', () => {
    expect(leerUrlDespliegue('{}')).toBeNull();
    expect(leerUrlDespliegue('{"urlDespliegue":null}')).toBeNull();
  });
  test.each([null, '', 'no', '[]', 'null', '{"urlDespliegue":3}', '{"urlDespliegue":"http://ana.github.io/"}', '{"urlDespliegue":"ftp://x"}',
    '{"urlDespliegue":"https://"}', '{"urlDespliegue":"https://__PROPIETARIO__.github.io/__NOMBRE__/"}', '{"urlDespliegue":""}',
    '{"urlDespliegue":"https://usuario:clave@ana.github.io/"}', '{"urlDespliegue":"https://usuario@ana.github.io/"}',
    '{"urlDespliegue":"https://:clave@ana.github.io/"}', '{"urlDespliegue":["https://ana.github.io/"]}', '{"urlDespliegue":{"href":"https://ana.github.io/"}}',
    '{"urlDespliegue":"https://ana.github.io/\\n@alguien"}', '{"urlDespliegue":"https://ana.github.io/\\t"}', '{"urlDespliegue":" https://ana.github.io/"}',
  ])('%j no vale', c => expect(() => leerUrlDespliegue(c)).toThrow());
  test('dice si lo que falla es la configuración o la dirección', () => {
    for (const c of [null, 'null', '[]', '3']) expect(() => leerUrlDespliegue(c)).toThrow('.factory/config.json falta en main o no se entiende.');
    expect(() => leerUrlDespliegue('{"urlDespliegue":3}')).toThrow('no es una dirección https válida');
  });
});

describe('decidirInicio', () => {
  test('esperando aprobación o fusionada, se verifica', () => {
    expect(decidirInicio('factory:esperando-aprobacion', true).accion).toBe('verificar');
    expect(decidirInicio('factory:fusionada', true).accion).toBe('verificar');
  });
  test('hecha, solo libera', () => {
    expect(decidirInicio('factory:hecha', true).accion).toBe('liberar');
    expect(decidirInicio('factory:hecha', false).accion).toBe('liberar');
  });
  test.each(['factory:pendiente', 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos', 'factory:en-pausa'])('en %s, se bloquea', estado =>
    expect(decidirInicio(estado, true)).toMatchObject({ accion: 'bloquear', motivo: expect.stringContaining(`\`${estado}\``) }));
  test('bloqueada, no se toca', () => expect(decidirInicio('factory:bloqueada', true).accion).toBe('nada'));
  // Una persona la cerró sin hacerla: su decisión manda.
  test.each(['factory:esperando-aprobacion', 'factory:fusionada', 'factory:implementar', null])('cerrada en %s, no se toca', estado =>
    expect(decidirInicio(estado, false).accion).toBe('nada'));
  test.each([null, 'factory:en-curso', 'factory:lista', 'bug'])('sin estado de tarea (%s), no se toca', estado =>
    expect(decidirInicio(estado, true).accion).toBe('nada'));
});

describe('incidencia', () => {
  const datos = { pr: 11, tarea: 9, especificacion: 1, sha: SHA, motivos: ['El CI de main falló.'], url: 'https://github.com/ana/web/actions/runs/1' };
  test('el cuerpo lleva los motivos, el PR, la tarea, el commit y la ejecución', () => {
    const c = cuerpoIncidencia(datos);
    for (const x of ['El CI de main falló.', '#11', '#9', SHA, datos.url]) expect(c).toContain(x);
  });
  test('dice cómo seguir, y que no es una tarea de la factory', () => {
    const c = cuerpoIncidencia(datos);
    expect(c).toMatch(/no es una tarea/);
    expect(c).toContain('deja `factory:hecha` como única etiqueta de estado de la tarea #9');
    expect(c).toContain('Después, para que siga la cola de #1, deja `factory:plan-aprobado` como su única etiqueta de estado');
    expect(c).toContain('si era su última tarea, deja `factory:hecha` y ciérrala');
  });
  // Con dos etiquetas de estado la guardia bloquea: no se puede pedir que se añada una.
  test('pide cambiar la etiqueta de estado, no añadir otra', () => expect(cuerpoIncidencia(datos)).not.toMatch(/ponle|vuelve a poner/));
  test('sin especificación, no habla de ella', () => expect(cuerpoIncidencia({ ...datos, especificacion: null })).not.toContain('plan-aprobado'));
  test('se lee de vuelta el PR', () => expect(leerMarcadorIncidencia(cuerpoIncidencia(datos))).toBe(11));
  test('un texto cualquiera no es una incidencia', () => {
    expect(leerMarcadorIncidencia('hola')).toBeNull();
    expect(leerMarcadorIncidencia(`${cuerpoIncidencia(datos)}\nmás`)).toBeNull();
    expect(leerMarcadorIncidencia(`<!-- factory:incidencia pr=3 -->\n${cuerpoIncidencia(datos)}`)).toBeNull();
  });
  // Lo que no escribió la factory no puede colar un marcador.
  test('un motivo no puede meter un comentario HTML', () => {
    // Quitar los delimitadores una sola vez no basta: lo que queda alrededor vuelve a formarlos.
    const anidado = cuerpoIncidencia({ ...datos, motivos: ['x <<!--!-- y --->> z'], url: 'a <<!--!---->> b' });
    expect(anidado.match(/<!--/g)).toHaveLength(1);
    expect(anidado.match(/-->/g)).toHaveLength(1);
    const c = cuerpoIncidencia({ ...datos, motivos: ['x <!-- factory:incidencia pr=3 --> y'] });
    expect(c.match(/<!--/g)).toHaveLength(1);
  });
  test('el título nombra el PR', () => expect(tituloIncidencia(11)).toContain('#11'));
});

describe('aEjecucionFlujo', () => {
  test('lee lo que hace falta de un run', () =>
    expect(aEjecucionFlujo({
      id: 5, path: CI, event: 'push', head_branch: 'main', head_repository: { full_name: REPO }, status: 'completed', conclusion: 'success',
    })).toEqual(run({ id: 5 })));
  test('lo que falta queda vacío', () =>
    expect(aEjecucionFlujo({ id: 5, path: CI, event: 'push', head_branch: null, head_repository: null, status: null, conclusion: null }))
      .toEqual(run({ id: 5, rama: '', repo: '', estado: '', conclusion: null })));
});

// ---------------------------------------------------------------------------------------------------------------------------------

const APP = 'factory-app[bot]';
const E = 1;
const T1 = 9;
const T2 = 10;
const PR = 15;
const tareaPlan = { titulo: 't', descripcion: 'd', criterios: [], archivos: [] };
const verde = (ruta: string, id: number) => run({ id, ruta, conclusion: 'success' });
const CONFIG = '{"urlDespliegue":"https://ana.github.io/web/"}';
const MINUTO = 60_000;

interface Opciones {
  tareas?: Partial<Issue>[]; especificacion?: Partial<Issue>; indice?: string | null; config?: string | null;
  /** Lo que devuelve GitHub para el commit, según cuántas veces se ha preguntado (desde 1). */
  ejecuciones?: (vez: number) => EjecucionFlujo[]; http?: (vez: number) => number | null;
  fusion?: Partial<{ fusionado: boolean; commit: string | null; base: string; rama: string; repo: string; autor: string }>;
  /** Corre antes de la llamada, por nombre y vez (`leerIssue 2`) o en todas (`leerIssue *`). Recibe el número que se pide, si lo hay. */
  antes?: Record<string, (r: Repo, n?: number) => void>;
}
interface Repo { issues: Map<number, Issue>; comentarios: Map<number, Comentario[]>; escrituras: string[] }

function falso(o: Opciones = {}) {
  const repo: Repo = { issues: new Map(), comentarios: new Map(), escrituras: [] };
  const poner = (i: Partial<Issue> & { numero: number }) => repo.issues.set(i.numero, {
    nodoId: `I${i.numero}`, titulo: 'T', cuerpo: '', autor: APP, etiquetas: [], abierto: true, esPr: false, ...i,
  });
  poner({ numero: E, autor: 'ana', etiquetas: ['factory:en-curso'], ...o.especificacion });
  poner({ numero: T1, cuerpo: cuerpoTarea(tareaPlan, E, 1, 2), etiquetas: ['factory:esperando-aprobacion'] });
  poner({ numero: T2, cuerpo: cuerpoTarea(tareaPlan, E, 2, 2), etiquetas: ['factory:pendiente'] });
  for (const t of o.tareas ?? []) poner({ numero: T1, ...repo.issues.get(t.numero ?? T1), ...t });
  const indice = o.indice === undefined ? renderizarIndiceTareas([{ numero: T1, orden: 1 }, { numero: T2, orden: 2 }]) : o.indice;
  repo.comentarios.set(E, indice === null ? [] : [{ autor: APP, cuerpo: indice, fecha: '2026-01-01T00:00:00Z' }]);

  const veces: Record<string, number> = {};
  const llamar = async <T>(nombre: string, hacer: () => T, n?: number): Promise<T> => {
    veces[nombre] = (veces[nombre] ?? 0) + 1;
    (o.antes?.[`${nombre} ${veces[nombre]}`] ?? o.antes?.[`${nombre} *`])?.(repo, n);
    return hacer();
  };
  const leer = (n: number) => {
    const i = repo.issues.get(n);
    if (!i) throw Object.assign(new Error('404'), { status: 404 });
    return { ...i, etiquetas: [...i.etiquetas] };
  };
  const cliente = {
    leerIssue: (n: number) => llamar('leerIssue', () => leer(n), n),
    listarIssues: () => llamar('listarIssues', () => [...repo.issues.keys()].map(leer)),
    leerComentarios: (n: number) => llamar('leerComentarios', () => [...(repo.comentarios.get(n) ?? [])]),
    leerArchivo: (ruta: string, ref: string) => llamar('leerArchivo', () => {
      repo.escrituras.push(`leer ${ruta} ${ref}`);
      return o.config === undefined ? CONFIG : o.config;
    }),
    leerFusion: (n: number) => llamar('leerFusion', () => ({
      fusionado: true, commit: SHA, base: 'main', rama: `factory/tarea-${T1}`, repo: REPO, autor: APP, ...(n === PR ? {} : { fusionado: false }), ...o.fusion,
    })),
    leerEjecuciones: (sha: string) => llamar('leerEjecuciones', () => {
      if (sha !== SHA) throw new Error('otro commit');
      return o.ejecuciones ? o.ejecuciones(veces.leerEjecuciones) : [verde(CI, 1), verde(DESPLIEGUE, 2)];
    }),
    cambiarEtiquetas: (n: number, d: { quitar: string[]; poner: string[] }) => llamar('cambiarEtiquetas', () => {
      const i = repo.issues.get(n)!;
      i.etiquetas = [...new Set([...i.etiquetas.filter(e => !d.quitar.includes(e)), ...d.poner])];
      repo.escrituras.push(`#${n} ${d.poner}`);
    }),
    comentar: (n: number, cuerpo: string) => llamar('comentar', () => {
      repo.comentarios.set(n, [...(repo.comentarios.get(n) ?? []), { autor: APP, cuerpo, fecha: '2026-01-02T00:00:00Z' }]);
      repo.escrituras.push(`#${n} comentario`);
    }),
    cerrarIssue: (n: number) => llamar('cerrarIssue', () => {
      repo.issues.get(n)!.abierto = false;
      repo.escrituras.push(`#${n} cerrar`);
    }),
    crearIssue: (d: { titulo: string; cuerpo: string; etiquetas: string[] }) => llamar('crearIssue', () => {
      const numero = Math.max(...repo.issues.keys()) + 1;
      poner({ numero, titulo: d.titulo, cuerpo: d.cuerpo, etiquetas: d.etiquetas });
      repo.escrituras.push(`crear #${numero} ${d.etiquetas}`);
      return numero;
    }),
  } as unknown as ClienteGitHub;

  let reloj = 0;
  const pedidas: string[] = [];
  const dormidas: number[] = [];
  const entorno = {
    consultar: async (url: string) => {
      pedidas.push(url);
      return o.http ? o.http(pedidas.length) : 200;
    },
    dormir: async (ms: number) => { dormidas.push(ms); reloj += ms; },
    ahora: () => reloj,
  };
  return {
    cliente, repo, entorno, pedidas, dormidas, veces,
    etiquetas: (n: number) => repo.issues.get(n)?.etiquetas,
    abierto: (n: number) => repo.issues.get(n)?.abierto,
    transicion: (n: number) => leerUltimaTransicion(repo.comentarios.get(n) ?? [], APP),
    ultimo: (n: number) => repo.comentarios.get(n)?.at(-1)?.cuerpo ?? '',
  };
}
type Falso = ReturnType<typeof falso>;

const datos = { issue: T1, sha: SHA, pr: PR, repo: REPO, appLogin: APP, url: 'https://github.com/ana/web/actions/runs/7/attempts/1' };
const verificar = (f: Falso) => verificarFusion(f.cliente, { ...datos, ...f.entorno });

describe('comprobarFusion', () => {
  const comprobar = (f: Falso, pr = PR) => comprobarFusion(f.cliente, { pr, repo: REPO, appLogin: APP });
  test('un PR de la aplicación desde factory/tarea-n hacia main, fusionado: su tarea y el commit de main', async () =>
    expect(await comprobar(falso())).toEqual({ issue: T1, sha: SHA }));
  test('no se fía de quién fusionó: no lo pregunta', async () => {
    const f = falso();
    await comprobar(f);
    expect(Object.keys(f.veces)).toEqual(['leerFusion']);
  });
  test.each<[string, Opciones['fusion']]>([
    ['no se fusionó', { fusionado: false }],
    ['no tiene commit', { commit: null }],
    ['el commit no es válido', { commit: 'abc' }],
    ['va a otra rama', { base: 'desarrollo' }],
    ['viene de otro repositorio', { repo: 'x/web' }],
    ['viene de un fork borrado', { repo: '' }],
    ['no es de una tarea', { rama: 'factory/despachador-0a1b2c3' }],
    ['la rama solo se parece', { rama: 'x/factory/tarea-9' }],
    ['la rama no tiene número', { rama: 'factory/tarea-' }],
    ['la rama empieza por cero', { rama: 'factory/tarea-09' }],
    ['no lo abrió la aplicación', { autor: 'ana' }],
    ['lo abrió una cuenta que se llama casi igual', { autor: 'factory-app' }],
  ])('si %s, no hace nada', async (_, fusion) => {
    const f = falso({ fusion });
    expect(await comprobar(f)).toMatchObject({ ignorar: expect.any(String) });
    expect(f.repo.escrituras).toEqual([]);
  });
  test('el repositorio no distingue mayúsculas', async () => expect(await comprobar(falso({ fusion: { repo: 'Ana/Web' } }))).toMatchObject({ issue: T1 }));
  test('un login de la aplicación que no vale, lanza', async () =>
    expect(comprobarFusion(falso().cliente, { pr: PR, repo: REPO, appLogin: 'ana' })).rejects.toThrow());
});

describe('verificarFusion', () => {
  test('sana: fusionada, hecha, cerrada y la siguiente liberada, en ese orden', async () => {
    const f = falso();
    expect(await verificar(f)).toEqual({
      estado: 'factory:hecha', resultado: 'termino', motivo: expect.stringContaining(`#${T2}`), datos: { sana: true, motivos: [] },
    });
    expect(f.repo.escrituras).toEqual([
      `#${T1} factory:fusionada`, `#${T1} comentario`, `leer .factory/config.json ${SHA}`, `#${T1} factory:hecha`, `#${T1} comentario`, `#${T1} cerrar`,
      `#${T2} factory:implementar`, `#${T2} comentario`,
    ]);
    expect(f.transicion(T1)).toEqual({ de: 'factory:fusionada', a: 'factory:hecha', origen: 'sistema' });
    expect(f.transicion(T2)).toEqual({ de: 'factory:pendiente', a: 'factory:implementar', origen: 'sistema' });
    expect(f.abierto(T1)).toBe(false);
    expect(f.pedidas).toEqual(['https://ana.github.io/web/']);
  });

  test('el comentario de la fusión nombra el PR y el commit', async () => {
    const f = falso();
    await verificar(f);
    const fusion = f.repo.comentarios.get(T1)![0].cuerpo;
    expect(fusion).toContain(`#${PR}`);
    expect(fusion).toContain(SHA.slice(0, 7));
  });

  test('la última tarea completa la especificación: la pasa a hecha y la cierra', async () => {
    const f = falso({ tareas: [{ numero: T1, etiquetas: ['factory:hecha'], abierto: false }, { numero: T2, etiquetas: ['factory:esperando-aprobacion'] }] });
    expect(await verificarFusion(f.cliente, { ...datos, issue: T2, ...f.entorno })).toMatchObject({ estado: 'factory:hecha', datos: { sana: true } });
    expect(f.etiquetas(E)).toEqual(['factory:hecha']);
    expect(f.abierto(E)).toBe(false);
    expect(f.transicion(E)).toEqual({ de: 'factory:en-curso', a: 'factory:hecha', origen: 'sistema' });
    expect(f.repo.escrituras.slice(-4)).toEqual([`#${T2} cerrar`, `#${E} factory:hecha`, `#${E} comentario`, `#${E} cerrar`]);
  });

  test('una tarea escrita por una persona se verifica y se cierra, sin especificación', async () => {
    const f = falso({ tareas: [{ numero: T1, autor: 'ana', cuerpo: 'Haz un botón' }] });
    expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', motivo: 'la tarea no es de ninguna especificación', datos: { sana: true } });
    expect(f.abierto(T1)).toBe(false);
    expect(f.etiquetas(T2)).toEqual(['factory:pendiente']);
    expect(f.repo.escrituras.filter(e => e.startsWith(`#${E} `))).toEqual([]);
  });

  test('sin dirección, el despliegue cuenta si lo hay, pero no se pide ninguna página', async () => {
    const f = falso({ config: '{}', ejecuciones: () => [verde(CI, 1), run({ id: 2, ruta: DESPLIEGUE, conclusion: 'failure' })] });
    expect((await verificar(f)).datos).toEqual({ sana: false, motivos: ['El despliegue de main falló.'] });
    expect(f.pedidas).toEqual([]);
  });

  test('un proyecto sin despliegue solo espera al CI y no pide ninguna página', async () => {
    const f = falso({ config: '{"rutasSensibles":[]}', ejecuciones: () => [verde(CI, 1)] });
    expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', datos: { sana: true } });
    expect(f.pedidas).toEqual([]);
  });

  describe('espera', () => {
    test('a que terminen el CI y el despliegue, cada 30 s', async () => {
      const f = falso({
        ejecuciones: v => (v < 3 ? [run({ estado: 'in_progress', conclusion: null })] : v < 5 ? [verde(CI, 1), run({ id: 2, ruta: DESPLIEGUE, estado: 'queued', conclusion: null })] : [verde(CI, 1), verde(DESPLIEGUE, 2)]),
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', datos: { sana: true } });
      expect(f.dormidas).toEqual([30_000, 30_000, 30_000, 30_000]);
      expect(f.pedidas).toHaveLength(1);
    });

    test('a que la página responda, sin volver a pedirla antes de tiempo', async () => {
      const f = falso({ http: v => (v < 3 ? 404 : 200) });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', datos: { sana: true } });
      expect(f.pedidas).toHaveLength(3);
      expect(f.dormidas).toEqual([30_000, 30_000]);
    });

    test('como mucho 15 minutos: después, bloquea y dice que no terminó', async () => {
      const f = falso({ ejecuciones: () => [verde(CI, 1)] });
      const r = await verificar(f);
      expect(r).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada', datos: { sana: false } });
      expect(r.datos.motivos).toEqual(['Pasaron 15 minutos y no terminó.', 'El despliegue de main no ha empezado.']);
      expect(f.dormidas.reduce((a, b) => a + b, 0)).toBe(15 * MINUTO);
    });

    test('un corte de GitHub al mirar no la para: vuelve a mirar en la siguiente vuelta', async () => {
      const f = falso({ antes: { 'leerEjecuciones 1': () => { throw new Error('502'); } } });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', datos: { sana: true } });
      expect(f.dormidas).toEqual([30_000]);
    });

    test('si el corte dura hasta el final, falla sin tocar la tarea', async () => {
      const f = falso({ antes: { 'leerEjecuciones *': () => { throw new Error('502'); } } });
      await expect(verificar(f)).rejects.toThrow('502');
      expect(f.dormidas.reduce((a, b) => a + b, 0)).toBe(15 * MINUTO);
      expect(f.etiquetas(T1)).toEqual(['factory:fusionada']);
    });

    test('un corte en la última vuelta también falla: no se sabe cómo está', async () => {
      const f = falso({
        ejecuciones: () => [run({ estado: 'in_progress', conclusion: null })],
        antes: { 'leerEjecuciones 31': () => { throw new Error('502'); } },
      });
      await expect(verificar(f)).rejects.toThrow('502');
    });

    test('con el CI en rojo no espera al despliegue', async () => {
      const f = falso({ ejecuciones: () => [run({ conclusion: 'failure' }), run({ id: 2, ruta: DESPLIEGUE, estado: 'in_progress', conclusion: null })] });
      expect((await verificar(f)).datos).toEqual({ sana: false, motivos: ['El CI de main falló.', 'El despliegue de main sigue en marcha.'] });
      expect(f.dormidas).toEqual([]);
    });
  });

  describe('si main no está sana', () => {
    const rojo = { ejecuciones: () => [run({ conclusion: 'failure' }), verde(DESPLIEGUE, 2)] };

    test('abre un issue sin etiquetas con los motivos, y bloquea la tarea enlazándolo', async () => {
      const f = falso(rojo);
      expect(await verificar(f)).toEqual({
        estado: 'factory:bloqueada', resultado: 'bloqueada', motivo: expect.stringContaining('#11'), datos: { sana: false, motivos: ['El CI de main falló.'] },
      });
      const nuevo = 11;
      expect(f.repo.escrituras.slice(-3)).toEqual([`crear #${nuevo} `, `#${T1} factory:bloqueada`, `#${T1} comentario`]);
      const incidencia = f.repo.issues.get(nuevo)!;
      expect(incidencia).toMatchObject({ titulo: tituloIncidencia(PR), etiquetas: [] });
      expect(leerMarcadorIncidencia(incidencia.cuerpo)).toBe(PR);
      expect(incidencia.cuerpo).toContain('El CI de main falló.');
      expect(f.ultimo(T1)).toContain(`#${nuevo}`);
      expect(f.ultimo(T1)).toContain('El CI de main falló.');
      expect(f.transicion(T1)).toEqual({ de: 'factory:fusionada', a: 'factory:bloqueada', origen: 'sistema' });
      expect(f.abierto(T1)).toBe(true);
      expect(f.etiquetas(T2)).toEqual(['factory:pendiente']);
      expect(f.etiquetas(E)).toEqual(['factory:en-curso']);
    });

    test('si se relanza, no abre otro: usa el que abrió la aplicación', async () => {
      const f = falso(rojo);
      await verificar(f);
      f.repo.issues.get(T1)!.etiquetas = ['factory:fusionada'];
      await verificar(f);
      expect(f.repo.escrituras.filter(e => e.startsWith('crear'))).toHaveLength(1);
      expect(f.ultimo(T1)).toContain('#11');
    });

    test('uno con el mismo marcador escrito por otra cuenta, o ya cerrado, no cuenta', async () => {
      const copia = cuerpoIncidencia({ pr: PR, tarea: T1, especificacion: E, sha: SHA, motivos: [], url: '' });
      const f = falso({ ...rojo, tareas: [{ numero: 20, autor: 'intruso', cuerpo: copia }, { numero: 21, cuerpo: copia, abierto: false }] });
      await verificar(f);
      expect(f.repo.escrituras).toContain('crear #22 ');
      expect(f.ultimo(T1)).toContain('#22');
    });

    test('el aviso de otro PR no cuenta', async () => {
      const otro = cuerpoIncidencia({ pr: 99, tarea: 3, especificacion: null, sha: SHA, motivos: [], url: '' });
      const f = falso({ ...rojo, tareas: [{ numero: 20, cuerpo: otro }] });
      await verificar(f);
      expect(f.repo.escrituras).toContain('crear #21 ');
      expect(f.abierto(20)).toBe(true);
    });

    test('al cerrar el aviso deja los de otro PR y los que no escribió la aplicación', async () => {
      const otro = cuerpoIncidencia({ pr: 99, tarea: 3, especificacion: null, sha: SHA, motivos: [], url: '' });
      const copia = cuerpoIncidencia({ pr: PR, tarea: T1, especificacion: E, sha: SHA, motivos: [], url: '' });
      const f = falso({ tareas: [{ numero: 20, cuerpo: otro }, { numero: 21, autor: 'intruso', cuerpo: copia }] });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha' });
      expect(f.abierto(20)).toBe(true);
      expect(f.abierto(21)).toBe(true);
    });

    // Un intento anterior la pasó a hecha y murió antes de cerrar el aviso.
    test('si se relanza con la tarea ya hecha, también cierra el aviso', async () => {
      const aviso = cuerpoIncidencia({ pr: PR, tarea: T1, especificacion: E, sha: SHA, motivos: [], url: '' });
      const f = falso({ tareas: [{ numero: T1, etiquetas: ['factory:hecha'], abierto: false }, { numero: 20, cuerpo: aviso }] });
      await verificar(f);
      expect(f.abierto(20)).toBe(false);
      // No se ha mirado main: el aviso no puede decir que está sana.
      expect(f.ultimo(20)).toContain(`La tarea #${T1} ya está hecha`);
      expect(f.ultimo(20)).not.toContain('sana');
    });

    // Como en las demás carreras hacia hecha: se cierra, se cierra el aviso y sigue la cola.
    test('si una persona la da por hecha mientras se abre el aviso, la cierra, cierra el aviso y libera la siguiente', async () => {
      const f = falso({ ...rojo, antes: { 'crearIssue 1': r => { r.issues.get(T1)!.etiquetas = ['factory:hecha']; } } });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', resultado: 'termino', datos: { sana: false } });
      expect(f.abierto(T1)).toBe(false);
      expect(f.abierto(11)).toBe(false);
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('si una persona la cambia a otra cosa mientras se abre el aviso, no la toca ni dice que la bloqueó', async () => {
      const f = falso({ ...rojo, antes: { 'crearIssue 1': r => { r.issues.get(T1)!.etiquetas = ['factory:bloqueada']; } } });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'termino' });
      expect(f.transicion(T1)).toMatchObject({ a: 'factory:fusionada' });
    });

    // Lo que dice el aviso tiene que dejar la factory siguiendo sola.
    test('si una persona hace lo que dice el aviso, en ese orden, la cola sigue', async () => {
      const f = falso(rojo);
      await verificar(f);
      f.repo.issues.get(T1)!.etiquetas = ['factory:hecha'];
      f.repo.issues.get(E)!.etiquetas = ['factory:plan-aprobado'];
      expect(await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP }))
        .toMatchObject({ estado: 'factory:en-curso', motivo: `tareas creadas; le toca a #${T2}` });
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('en el otro orden la cola se queda parada: por eso el aviso dice cuál va antes', async () => {
      const f = falso(rojo);
      await verificar(f);
      f.repo.issues.get(E)!.etiquetas = ['factory:plan-aprobado'];
      await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP });
      expect(f.etiquetas(T2)).toEqual(['factory:pendiente']);
      expect(f.repo.issues.get(11)!.cuerpo).toMatch(/hecha` como única etiqueta de estado de la tarea #9\. Después, .*#1/);
    });

    test('si al relanzar main ya está sana, cierra el aviso', async () => {
      const f = falso({ ejecuciones: v => (v === 1 ? rojo.ejecuciones() : [verde(CI, 1), verde(DESPLIEGUE, 2)]) });
      await verificar(f);
      f.repo.issues.get(T1)!.etiquetas = ['factory:fusionada'];
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', datos: { sana: true } });
      expect(f.abierto(11)).toBe(false);
      expect(f.ultimo(11)).toContain('main está sana');
      expect(f.abierto(T1)).toBe(false);
    });

    test('una dirección de despliegue que no vale bloquea', async () => {
      const f = falso({ config: '{"urlDespliegue":"http://x"}' });
      expect((await verificar(f)).datos).toEqual({ sana: false, motivos: ['urlDespliegue de .factory/config.json no es una dirección https válida.'] });
      expect(f.pedidas).toEqual([]);
    });

    test('sin configuración, también', async () => {
      const f = falso({ config: null });
      expect((await verificar(f)).datos.sana).toBe(false);
    });
  });

  describe('estados', () => {
    test('fusionada (un relanzamiento) se verifica sin volver a pasarla', async () => {
      const f = falso({ tareas: [{ numero: T1, etiquetas: ['factory:fusionada'] }] });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha' });
      expect(f.repo.escrituras[0]).toBe(`leer .factory/config.json ${SHA}`);
    });

    test('hecha y abierta: la cierra y libera, sin verificar', async () => {
      const f = falso({ tareas: [{ numero: T1, etiquetas: ['factory:hecha'] }] });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', datos: { sana: null, motivos: [] } });
      expect(f.repo.escrituras).toEqual([`#${T1} cerrar`, `#${T2} factory:implementar`, `#${T2} comentario`]);
    });

    test('hecha y cerrada: solo libera', async () => {
      const f = falso({ tareas: [{ numero: T1, etiquetas: ['factory:hecha'], abierto: false }] });
      await verificar(f);
      expect(f.repo.escrituras).toEqual([`#${T2} factory:implementar`, `#${T2} comentario`]);
    });

    test.each(['factory:cambios-pedidos', 'factory:en-revision', 'factory:implementar', 'factory:en-pausa', 'factory:pendiente'])(
      'en %s la bloquea con el motivo, sin verificar ni liberar', async estado => {
        const f = falso({ tareas: [{ numero: T1, etiquetas: [estado] }] });
        expect(await verificar(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada', datos: { sana: null } });
        expect(f.repo.escrituras).toEqual([`#${T1} factory:bloqueada`, `#${T1} comentario`]);
        expect(f.ultimo(T1)).toContain(`#${PR}`);
        expect(f.ultimo(T1)).toContain('Después, para que siga la cola de #1');
        expect(f.transicion(T1)).toEqual({ de: estado, a: 'factory:bloqueada', origen: 'sistema' });
      });

    // No se puede bloquear sin un estado del que partir, pero queda dicho que el PR se fusionó.
    test.each<[string, Partial<Issue>]>([
      ['bloqueada', { etiquetas: ['factory:bloqueada'] }],
      ['cerrada sin hacer', { abierto: false }],
      ['con dos estados', { etiquetas: ['factory:esperando-aprobacion', 'factory:fusionada'] }],
      ['sin estado', { etiquetas: [] }],
      ['con un estado de especificación', { etiquetas: ['factory:en-curso'] }],
    ])('%s, no la toca, pero comenta que se fusionó', async (_, t) => {
      const f = falso({ tareas: [{ numero: T1, ...t }] });
      expect(await verificar(f)).toMatchObject({ resultado: 'termino', datos: { sana: null } });
      expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
      expect(f.ultimo(T1)).toContain(`PR #${PR}`);
      expect(f.ultimo(T1)).toContain('no verifica main');
      expect(f.ultimo(T1)).toContain('Después, para que siga la cola de #1');
      expect(f.repo.issues.get(T1)).toMatchObject(t);
    });

    test.each<[string, Partial<Issue>]>([
      ['un PR de la aplicación', { esPr: true }],
      ['un PR de una persona', { esPr: true, autor: 'ana' }],
      ['de la aplicación sin marcador de tarea', { cuerpo: 'aviso' }],
      ['de la aplicación con el marcador repetido', { cuerpo: `${cuerpoTarea(tareaPlan, E, 1, 2)}\n<!-- factory:tarea especificacion=1 orden=1 -->` }],
    ])('%s, no lo toca ni comenta', async (_, t) => {
      const f = falso({ tareas: [{ numero: T1, ...t }] });
      expect(await verificar(f)).toMatchObject({ resultado: 'termino', datos: { sana: null } });
      expect(f.repo.escrituras).toEqual([]);
    });

    test('si el issue no existe, no hace nada', async () => {
      const f = falso();
      expect(await verificarFusion(f.cliente, { ...datos, issue: 99, ...f.entorno })).toMatchObject({ estado: 'sin estado', datos: { sana: null } });
      expect(f.repo.escrituras).toEqual([]);
    });

    test('un error que no es 404 al leer el issue, lanza', async () => {
      const f = falso({ antes: { 'leerIssue 1': () => { throw new Error('GitHub no responde'); } } });
      await expect(verificar(f)).rejects.toThrow('GitHub no responde');
    });
  });

  describe('una persona manda', () => {
    test('si cambia la tarea mientras se espera, no se publica nada más', async () => {
      const f = falso({
        ejecuciones: v => (v < 2 ? [run({ estado: 'in_progress', conclusion: null })] : [verde(CI, 1), verde(DESPLIEGUE, 2)]),
        antes: { 'leerEjecuciones 2': r => { r.issues.get(T1)!.etiquetas = ['factory:bloqueada']; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'termino' });
      expect(f.repo.escrituras.filter(e => !e.startsWith('leer'))).toEqual([`#${T1} factory:fusionada`, `#${T1} comentario`]);
    });

    test('si main no está sana y la cambia mientras se espera, no abre ningún aviso', async () => {
      const f = falso({
        ejecuciones: v => (v < 2 ? [run({ estado: 'in_progress', conclusion: null })] : [run({ conclusion: 'failure' })]),
        antes: { 'leerEjecuciones 2': r => { r.issues.get(T1)!.etiquetas = ['factory:cambios-pedidos']; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:cambios-pedidos', resultado: 'termino', datos: { sana: false } });
      expect(f.repo.escrituras.filter(e => e.startsWith('crear'))).toEqual([]);
    });

    test('si la cambia justo antes de pasarla a hecha, no la cierra ni libera', async () => {
      // Lecturas: la del principio, la de pasarla a fusionada, la de después de esperar y la de pasarla a hecha.
      const f = falso({ antes: { 'leerIssue 4': r => { r.issues.get(T1)!.etiquetas = ['factory:cambios-pedidos']; } } });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:cambios-pedidos', resultado: 'termino', datos: { sana: true } });
      expect(f.abierto(T1)).toBe(true);
      expect(f.etiquetas(T2)).toEqual(['factory:pendiente']);
    });

    test('si cambia la especificación justo antes de completarla, no la cierra', async () => {
      let lecturas = 0;
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:hecha'], abierto: false }, { numero: T2, etiquetas: ['factory:esperando-aprobacion'] }],
        antes: { 'leerIssue *': (r, n) => { if (n === E && ++lecturas === 2) r.issues.get(E)!.etiquetas = ['factory:bloqueada']; } },
      });
      await verificarFusion(f.cliente, { ...datos, issue: T2, ...f.entorno });
      expect(lecturas).toBeGreaterThanOrEqual(2);
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
      expect(f.abierto(E)).toBe(true);
    });

    test.each([true, false])('si una persona la da por hecha justo antes de completarla (abierta: %s), queda cerrada sin cerrarla dos veces', async abierta => {
      let lecturas = 0;
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:hecha'], abierto: false }, { numero: T2, etiquetas: ['factory:esperando-aprobacion'] }],
        antes: { 'leerIssue *': (r, n) => { if (n === E && ++lecturas === 2) Object.assign(r.issues.get(E)!, { etiquetas: ['factory:hecha'], abierto: abierta }); } },
      });
      expect((await verificarFusion(f.cliente, { ...datos, issue: T2, ...f.entorno })).motivo).toBe(`#${E} completa`);
      expect(f.abierto(E)).toBe(false);
      expect(f.repo.escrituras.filter(e => e === `#${E} cerrar`)).toHaveLength(abierta ? 1 : 0);
      expect(f.transicion(E)).toBeNull();
    });

    // La puerta pudo pedir cambios a la vez que se fusionaba: el implementador trabajaría sobre un PR ya fusionado.
    test('si antes de pasarla a fusionada pasa a cambios pedidos, la bloquea', async () => {
      const f = falso({ antes: { 'leerIssue 2': r => { r.issues.get(T1)!.etiquetas = ['factory:cambios-pedidos']; } } });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'bloqueada', datos: { sana: null } });
      expect(f.transicion(T1)).toEqual({ de: 'factory:cambios-pedidos', a: 'factory:bloqueada', origen: 'sistema' });
      expect(f.ultimo(T1)).toContain(`#${PR}`);
      // No se fusionó en cambios pedidos: pasó a cambios pedidos mientras se fusionaba.
      expect(f.ultimo(T1)).toContain('pasó a `factory:cambios-pedidos` mientras se fusionaba su PR');
      expect(f.repo.escrituras.filter(e => e.startsWith('leer .factory'))).toEqual([]);
    });

    test('si antes de pasarla a fusionada una persona la da por hecha, la cierra y libera la siguiente', async () => {
      const f = falso({ antes: { 'leerIssue 2': r => { r.issues.get(T1)!.etiquetas = ['factory:hecha']; } } });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', resultado: 'termino', datos: { sana: null } });
      expect(f.abierto(T1)).toBe(false);
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('si antes de pasarla a fusionada una persona la da por hecha y la cierra, libera la siguiente sin volver a cerrarla', async () => {
      const f = falso({ antes: { 'leerIssue 2': r => { Object.assign(r.issues.get(T1)!, { etiquetas: ['factory:hecha'], abierto: false }); } } });
      await verificar(f);
      expect(f.repo.escrituras).toEqual([`#${T2} factory:implementar`, `#${T2} comentario`]);
    });

    // Como al principio: sin un estado del que partir no se toca, pero queda dicho que el PR se fusionó.
    test.each<[string, (t: Issue) => void, string]>([
      ['la bloquea una persona', t => { t.etiquetas = ['factory:bloqueada']; }, 'la tarea está bloqueada'],
      ['le quita el estado', t => { t.etiquetas = []; }, 'la tarea no tiene un único estado de tarea'],
      ['le deja dos estados', t => { t.etiquetas = ['factory:esperando-aprobacion', 'factory:implementar']; }, 'la tarea no tiene un único estado de tarea'],
      ['la cierra', t => { t.abierto = false; }, 'la tarea está cerrada sin hacer'],
    ])('si antes de pasarla a fusionada %s, no la toca, pero comenta que se fusionó y por qué', async (_, cambiar, motivo) => {
      const f = falso({ antes: { 'leerIssue 2': r => cambiar(r.issues.get(T1)!) } });
      expect(await verificar(f)).toMatchObject({ resultado: 'termino', motivo, datos: { sana: null } });
      expect(f.ultimo(T1)).toContain(motivo);
      expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
      expect(f.ultimo(T1)).toContain(`Se fusionó el PR #${PR}`);
      expect(f.ultimo(T1)).toContain('Después, para que siga la cola de #1');
    });

    // Una lectura atrasada en pasarA: ve un estado anterior, y al ir a bloquear ya no está.
    test('si al ir a bloquear la tarea ya no está en ese estado, no la toca, pero comenta que se fusionó', async () => {
      const f = falso({
        antes: {
          'leerIssue 2': r => { r.issues.get(T1)!.etiquetas = ['factory:en-revision']; },
          'leerIssue 3': r => { r.issues.get(T1)!.etiquetas = ['factory:esperando-aprobacion']; },
        },
      });
      const r = await verificar(f);
      expect(r).toMatchObject({ estado: 'factory:esperando-aprobacion', resultado: 'termino', datos: { sana: null } });
      expect(r.motivo).not.toContain('pasó a');
      expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
      expect(f.ultimo(T1)).toContain(`Se fusionó el PR #${PR}`);
      expect(f.ultimo(T1)).toContain('Después, para que siga la cola de #1');
    });

    test('si una persona la bloquea justo cuando se iba a bloquear al empezar, comenta que se fusionó', async () => {
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:implementar'] }],
        antes: { 'leerIssue 2': r => { r.issues.get(T1)!.etiquetas = ['factory:bloqueada']; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:bloqueada', resultado: 'termino' });
      expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
      expect(f.ultimo(T1)).toContain(`Se fusionó el PR #${PR}`);
    });

    test('si una persona la da por hecha justo cuando se iba a bloquear, la cierra y libera la siguiente', async () => {
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:implementar'] }],
        antes: { 'leerIssue 2': r => { r.issues.get(T1)!.etiquetas = ['factory:hecha']; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', resultado: 'termino' });
      expect(f.abierto(T1)).toBe(false);
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('si una persona la da por hecha y la cierra justo cuando se iba a bloquear, no la vuelve a cerrar', async () => {
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:implementar'] }],
        antes: { 'leerIssue 2': r => { Object.assign(r.issues.get(T1)!, { etiquetas: ['factory:hecha'], abierto: false }); } },
      });
      await verificar(f);
      expect(f.repo.escrituras).toEqual([`#${T2} factory:implementar`, `#${T2} comentario`]);
    });

    test('si una persona la cierra justo cuando se iba a bloquear, comenta que se fusionó y que está cerrada', async () => {
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:implementar'] }],
        antes: { 'leerIssue 2': r => { r.issues.get(T1)!.abierto = false; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:implementar', resultado: 'termino', motivo: 'la tarea está cerrada sin hacer' });
      expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
    });

    // Se leyó en su estado, pero al bloquear (pasarA vuelve a leer) ya no lo estaba.
    test('si la tarea cambia entre la lectura y el bloqueo, no la toca, pero comenta que se fusionó', async () => {
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:implementar'] }],
        antes: { 'leerIssue 2': r => { r.issues.get(T1)!.etiquetas = []; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'sin estado', resultado: 'termino' });
      expect(f.repo.escrituras).toEqual([`#${T1} comentario`]);
      expect(f.ultimo(T1)).toContain(`Se fusionó el PR #${PR}`);
    });

    test('si la especificación ya no está en curso, no libera ni la cierra, pero lo dice en ella', async () => {
      const f = falso({ especificacion: { etiquetas: ['factory:bloqueada'] } });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha' });
      expect(f.etiquetas(T2)).toEqual(['factory:pendiente']);
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
      expect(f.abierto(E)).toBe(true);
      expect(f.ultimo(E)).toContain(`La tarea #${T1} quedó hecha`);
      expect(f.ultimo(E)).toContain('no está abierta en `factory:en-curso`');
      expect(f.ultimo(E)).toContain('deja `factory:plan-aprobado` como su única etiqueta de estado');
      expect(f.ultimo(E)).toContain('si era su última tarea, deja `factory:hecha` y ciérrala');
      // No es una transición: no lleva marcador.
      expect(f.transicion(E)).toBeNull();
    });

    test('si la especificación está cerrada, el comentario pide reabrirla, y hacerlo deja la cola siguiendo', async () => {
      const f = falso({ especificacion: { abierto: false } });
      await verificar(f);
      expect(f.ultimo(E)).toContain('reábrela y deja `factory:plan-aprobado`');
      Object.assign(f.repo.issues.get(E)!, { abierto: true, etiquetas: ['factory:plan-aprobado'] });
      await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP });
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('abierta, no pide reabrirla', async () => {
      const f = falso({ especificacion: { etiquetas: ['factory:bloqueada'] } });
      await verificar(f);
      expect(f.ultimo(E)).not.toContain('reábrela');
    });

    test('si ya se dejó la especificación en plan aprobado, no pide hacerlo otra vez', async () => {
      const f = falso({ especificacion: { etiquetas: ['factory:plan-aprobado'] } });
      await verificar(f);
      expect(f.repo.comentarios.get(E)!.filter(c => c.cuerpo.includes('quedó hecha'))).toEqual([]);
    });

    test('cerrada en plan aprobado, sí: hay que reabrirla', async () => {
      const f = falso({ especificacion: { etiquetas: ['factory:plan-aprobado'], abierto: false } });
      await verificar(f);
      expect(f.ultimo(E)).toContain('reábrela');
    });

    test('al relanzar no repite el comentario en la especificación', async () => {
      const f = falso({ especificacion: { etiquetas: ['factory:bloqueada'] } });
      await verificar(f);
      await verificar(f);
      expect(f.repo.comentarios.get(E)!.filter(c => c.cuerpo.includes(`La tarea #${T1} quedó hecha`))).toHaveLength(1);
    });

    test('el mismo texto escrito por otra cuenta no cuenta: lo dice igual', async () => {
      const f = falso({ especificacion: { etiquetas: ['factory:bloqueada'] } });
      await verificar(f);
      const texto = f.ultimo(E);
      f.repo.comentarios.set(E, f.repo.comentarios.get(E)!.map(c => (c.cuerpo === texto ? { ...c, autor: 'ana' } : c)));
      await verificar(f);
      expect(f.repo.comentarios.get(E)!.filter(c => c.cuerpo === texto).map(c => c.autor)).toEqual(['ana', APP]);
    });

    // Lo que dice el verificador de una carrera hacia hecha: se cierra y se libera la siguiente.
    test('si una persona la da por hecha mientras se espera al CI, la cierra y libera la siguiente', async () => {
      const f = falso({
        ejecuciones: v => (v < 2 ? [run({ estado: 'in_progress', conclusion: null })] : [verde(CI, 1), verde(DESPLIEGUE, 2)]),
        antes: { 'leerEjecuciones 2': r => { r.issues.get(T1)!.etiquetas = ['factory:hecha']; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', resultado: 'termino', datos: { sana: true } });
      expect(f.abierto(T1)).toBe(false);
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('si una persona la da por hecha y la cierra mientras se espera al CI, libera la siguiente sin volver a cerrarla', async () => {
      const f = falso({
        ejecuciones: v => (v < 2 ? [run({ estado: 'in_progress', conclusion: null })] : [verde(CI, 1), verde(DESPLIEGUE, 2)]),
        antes: { 'leerEjecuciones 2': r => { Object.assign(r.issues.get(T1)!, { etiquetas: ['factory:hecha'], abierto: false }); } },
      });
      await verificar(f);
      expect(f.repo.escrituras.filter(e => e === `#${T1} cerrar`)).toEqual([]);
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('si la especificación ya no está en curso y una persona hace lo que dice, la cola sigue', async () => {
      const f = falso({ especificacion: { etiquetas: ['factory:bloqueada'] } });
      await verificar(f);
      f.repo.issues.get(E)!.etiquetas = ['factory:plan-aprobado'];
      await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP });
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });
  });

  describe('la cola de la especificación', () => {
    test('si no se sabe cuál toca, bloquea la especificación y dice cómo seguir', async () => {
      const f = falso({ indice: null });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha' });
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
      expect(f.ultimo(E)).toContain('deja `factory:plan-aprobado` como única etiqueta de estado');
      expect(f.ultimo(E)).not.toContain('vuelve a poner');
      expect(f.transicion(E)).toEqual({ de: 'factory:en-curso', a: 'factory:bloqueada', origen: 'sistema' });
    });

    // La tarea 2 de 3 está cerrada sin hacer: no se sabe si toca. Lo que dice el bloqueo tiene que dejar la cola siguiendo.
    test.each<[string, Partial<Issue>]>([
      ['cerrada sin hacer', { etiquetas: ['factory:pendiente'], abierto: false }],
      ['con dos estados', { etiquetas: ['factory:pendiente', 'factory:implementar'] }],
    ])('si una tarea anterior está %s, lo que dice el bloqueo, seguido al pie de la letra, deja la cola siguiendo', async (_, t2) => {
      const T3 = 12;
      const f = falso({
        indice: renderizarIndiceTareas([{ numero: T1, orden: 1 }, { numero: T2, orden: 2 }, { numero: T3, orden: 3 }]),
        tareas: [
          { numero: T1, cuerpo: cuerpoTarea(tareaPlan, E, 1, 3) },
          { numero: T2, cuerpo: cuerpoTarea(tareaPlan, E, 2, 3), ...t2 },
          { numero: T3, cuerpo: cuerpoTarea(tareaPlan, E, 3, 3), etiquetas: ['factory:pendiente'] },
        ],
      });
      await verificar(f);
      expect(f.etiquetas(E)).toEqual(['factory:bloqueada']);
      const dice = f.ultimo(E);
      expect(dice).not.toMatch(/ponle|vuelve a poner/);
      expect(dice).toContain(`#${T2}`);
      expect(dice).toContain('deja `factory:hecha` como su única etiqueta de estado');
      // Lo que dice, en su orden: la tarea que sobra, hecha; la especificación, otra vez aprobada.
      f.repo.issues.get(T2)!.etiquetas = ['factory:hecha'];
      f.repo.issues.get(E)!.etiquetas = ['factory:plan-aprobado'];
      expect(await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP }))
        .toMatchObject({ estado: 'factory:en-curso', motivo: `tareas creadas; le toca a #${T3}` });
      expect(f.etiquetas(T3)).toEqual(['factory:implementar']);
    });

    // Si la corrigiera quitando pendiente, quedaría en implementar sin que nadie la trabajara: el texto dice cuál dejar.
    test.each<[string, Partial<Issue>]>([
      ['cerrada sin hacer', { etiquetas: ['factory:pendiente'], abierto: false }],
      ['con dos estados', { etiquetas: ['factory:pendiente', 'factory:implementar'] }],
    ])('si una tarea anterior está %s y se deja en pendiente, como dice el bloqueo, se libera', async (_, t2) => {
      const T3 = 12;
      const f = falso({
        indice: renderizarIndiceTareas([{ numero: T1, orden: 1 }, { numero: T2, orden: 2 }, { numero: T3, orden: 3 }]),
        tareas: [
          { numero: T1, cuerpo: cuerpoTarea(tareaPlan, E, 1, 3) },
          { numero: T2, cuerpo: cuerpoTarea(tareaPlan, E, 2, 3), ...t2 },
          { numero: T3, cuerpo: cuerpoTarea(tareaPlan, E, 3, 3), etiquetas: ['factory:pendiente'] },
        ],
      });
      await verificar(f);
      expect(f.ultimo(E)).toContain('deja `factory:pendiente` como su única etiqueta de estado y reábrela si está cerrada');
      Object.assign(f.repo.issues.get(T2)!, { abierto: true, etiquetas: ['factory:pendiente'] });
      f.repo.issues.get(E)!.etiquetas = ['factory:plan-aprobado'];
      await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP });
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
      expect(f.etiquetas(T3)).toEqual(['factory:pendiente']);
    });

    test('si la especificación cambia antes de bloquearla, no la toca y no dice que se bloquea', async () => {
      const f = falso({ indice: null, antes: { 'leerComentarios *': r => { r.issues.get(E)!.etiquetas = ['factory:bloqueada']; } } });
      const r = await verificar(f);
      expect(r.motivo).toContain('pero cambió: no se bloquea');
      expect(f.transicion(E)).toBeNull();
    });

    // Reabierta tal cual, una tarea cerrada en implementar parecería en marcha y nadie la trabajaría.
    test('si una tarea anterior se cerró a medias, el bloqueo dice con qué estado reabrirla, y hacerlo la libera', async () => {
      const f = falso({ tareas: [{ numero: T2, etiquetas: ['factory:implementar'], abierto: false }] });
      await verificar(f);
      expect(f.ultimo(E)).toContain('deja `factory:pendiente` como su única etiqueta de estado y reábrela si está cerrada');
      Object.assign(f.repo.issues.get(T2)!, { abierto: true, etiquetas: ['factory:pendiente'] });
      f.repo.issues.get(E)!.etiquetas = ['factory:plan-aprobado'];
      await crearTareas(f.cliente, { especificacion: E, etiqueta: 'factory:plan-aprobado', appLogin: APP });
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });

    test('si la siguiente ya está en marcha, no hace nada', async () => {
      const f = falso({ tareas: [{ numero: T2, etiquetas: ['factory:implementar'] }] });
      await verificar(f);
      expect(f.repo.escrituras.filter(e => e.startsWith(`#${T2}`) || e.startsWith(`#${E}`))).toEqual([]);
    });

    test('si la especificación quedó hecha pero abierta, la cierra al relanzar', async () => {
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:hecha'], abierto: false }, { numero: T2, etiquetas: ['factory:hecha'], abierto: false }],
        especificacion: { etiquetas: ['factory:hecha'] },
      });
      await verificarFusion(f.cliente, { ...datos, issue: T2, ...f.entorno });
      expect(f.repo.escrituras).toEqual([`#${E} cerrar`]);
    });

    test.each<[string, Opciones]>([
      ['cerrada', { especificacion: { etiquetas: ['factory:hecha'], abierto: false } }],
      ['con una tarea sin hacer', { especificacion: { etiquetas: ['factory:hecha'] } }],
      // Liberar lo vio, y deja de valer justo antes de cerrarla.
      ['con un índice que deja de valer', { especificacion: { etiquetas: ['factory:hecha'] }, antes: { 'leerComentarios 2': r => { r.comentarios.set(E, []); } } }],
    ])('una especificación hecha %s no se cierra', async (_, o) => {
      const f = falso({ tareas: [{ numero: T1, etiquetas: ['factory:hecha'], abierto: false }, { numero: T2, etiquetas: ['factory:hecha'], abierto: false }], ...o });
      if (_ === 'con una tarea sin hacer') f.repo.issues.get(T2)!.etiquetas = ['factory:pendiente'];
      await verificarFusion(f.cliente, { ...datos, issue: T1, ...f.entorno });
      expect(f.repo.escrituras).toEqual([]);
    });

    // Lo que se acaba de escribir puede leerse atrasado: tras pasarla a fusionada, la tarea no puede parecer cambiada por una persona.
    test('espera a ver la tarea fusionada después de esperar al CI', async () => {
      const f = falso({
        antes: {
          'leerIssue 3': r => {
            const t = r.issues.get(T1)!;
            t.etiquetas = ['factory:esperando-aprobacion'];
            queueMicrotask(() => { t.etiquetas = ['factory:fusionada']; });
          },
        },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:hecha', datos: { sana: true } });
      expect(f.dormidas).toEqual([2_000]);
    });

    test('una tarea que una persona devolvió a esperar aprobación en un relanzamiento no se espera', async () => {
      const f = falso({
        tareas: [{ numero: T1, etiquetas: ['factory:fusionada'] }],
        antes: { 'leerEjecuciones 1': r => { r.issues.get(T1)!.etiquetas = ['factory:esperando-aprobacion']; } },
      });
      expect(await verificar(f)).toMatchObject({ estado: 'factory:esperando-aprobacion', resultado: 'termino' });
      expect(f.dormidas).toEqual([]);
    });

    // Lo que se acaba de escribir puede leerse atrasado: liberar no puede ver la tarea sin hacer.
    test('espera a ver la tarea hecha antes de liberar', async () => {
      let viejas = 2;
      const f = falso({
        antes: {
          'leerIssue *': r => {
            const t = r.issues.get(T1)!;
            if (t.etiquetas.includes('factory:hecha') && viejas-- > 0) {
              t.etiquetas = ['factory:fusionada'];
              queueMicrotask(() => { t.etiquetas = ['factory:hecha']; });
            }
          },
        },
      });
      await verificar(f);
      expect(f.etiquetas(T2)).toEqual(['factory:implementar']);
    });
  });
});
