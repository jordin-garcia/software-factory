// Los envoltorios de publicación de verdad, en su proceso, con una API de GitHub falsa.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { comentarioTransicion } from '../scripts/lib/estados.js';
import { leerPlanAprobado, renderizarComentarioPlan } from '../scripts/lib/plan.js';
import { cuerpoTarea, leerIndiceTareas, renderizarIndiceTareas } from '../scripts/lib/tareas.js';
import { MAX_BYTES_PROMPT, componerPrompt } from '../scripts/lib/roles.js';
import { contarRondasAutomaticas, textoRevision } from '../scripts/lib/veredicto.js';

const APP = 'factory-app[bot]';
const plan = { notas: '', tareas: [{ titulo: 'Botón', descripcion: 'Añadir botón', criterios: ['cuenta clics'], archivos: ['src/App.tsx'] }] };
const ejecucion = {
  resultado: 'termino', modelo: 'opus', inicio: '2026-01-01T00:00:00Z', fin: '2026-01-01T00:01:00Z', eventos: [], salida: plan, aviso: null,
};

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'envoltorio-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

interface IssueFalso { titulo: string; cuerpo: string; autor: string; etiquetas: string[]; abierto: boolean; comentarios: string[] }
interface Lanzamiento {
  etiqueta: string; ejecucion?: unknown; args?: string[]; fallarEtiquetas?: number; etiquetas?: string[]; comentarios?: string[];
  issues?: Record<number, IssueFalso>; fallar?: Record<string, number>; entorno?: Record<string, string | undefined>;
  pr?: { numero: number; sha: string }; archivos?: Record<string, string>; puesta?: string; actor?: string; autor?: string; cuerpo?: string;
  estados?: { sha: string; contexto: string; estado: string; descripcion: string }[];
}

function lanzar(cli: string, p: Lanzamiento) {
  const estado = join(dir, 'estado.json');
  const resumen = join(dir, 'resumen.json');
  writeFileSync(estado, JSON.stringify({
    etiquetas: p.etiquetas ?? [p.etiqueta], abierto: true, comentarios: p.comentarios ?? [], fallarEtiquetas: p.fallarEtiquetas ?? 0,
    issues: p.issues ?? {}, fallar: p.fallar ?? {}, pr: p.pr, archivos: p.archivos, puesta: p.puesta, actor: p.actor, estados: p.estados,
    ...(p.autor ? { autor: p.autor } : {}), ...(p.cuerpo ? { cuerpo: p.cuerpo } : {}),
  }));
  if (p.ejecucion) writeFileSync(join(dir, 'ejecucion.json'), JSON.stringify(p.ejecucion));
  const r = spawnSync(process.execPath, [
    '--import', 'tsx', '--import', pathToFileURL('tests/fixtures/github-falso.mjs').href, `scripts/cli/${cli}.ts`,
    '--issue', '7', '--etiqueta', p.etiqueta, ...(['crear-tareas', 'preparar-tarea'].includes(cli) ? [] : ['--entrada', dir]),
    ...(cli === 'preparar-tarea' ? [] : ['--resumen', resumen]), ...(p.args ?? []),
  ], {
    encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, FALSO_ESTADO: estado, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'a/b', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '2', ...p.entorno },
  });
  const { etiquetas, comentarios, issues, estados } = JSON.parse(readFileSync(estado, 'utf8')) as {
    etiquetas: string[]; comentarios: string[]; issues: Record<number, IssueFalso>;
    estados?: { sha: string; contexto: string; estado: string; descripcion: string }[];
  };
  return {
    codigo: r.status, salida: r.stdout + r.stderr, etiquetas, comentarios, issues, estados: estados ?? [],
    resumen: existsSync(resumen) ? JSON.parse(readFileSync(resumen, 'utf8')) : null,
    aprobable: leerPlanAprobado(comentarios.map(cuerpo => ({ autor: APP, cuerpo, fecha: '2026-01-01T00:00:00Z' })), APP),
  };
}

describe('publicar-plan', { timeout: 90_000 }, () => {
  const etiqueta = 'factory:lista';

  test('propone el plan y deja el resumen del planificador', () => {
    const r = lanzar('publicar-plan', { etiqueta, ejecucion });
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:plan-propuesto'], aprobable: plan });
    expect(r.resumen).toMatchObject({
      tipo: 'especificacion', rol: 'planificador', resultado: 'termino', estadoResultante: 'factory:plan-propuesto', issue: 7,
      proyecto: 'a/b', urlEjecucion: 'https://github.com/a/b/actions/runs/1/attempts/2',
    });
    // Los registros son públicos: el plan va al issue, no a ellos.
    expect(r.salida).not.toContain('Botón');
  });

  test('cancelado sin dejar nada: en pausa', () =>
    expect(lanzar('publicar-plan', { etiqueta, args: ['--cancelado'] }))
      .toMatchObject({ codigo: 0, etiquetas: ['factory:en-pausa'], resumen: { resultado: 'en-pausa' }, aprobable: null }));

  test('sin cancelar y sin dejar nada: bloqueada', () =>
    expect(lanzar('publicar-plan', { etiqueta })).toMatchObject({ codigo: 0, etiquetas: ['factory:bloqueada'], resumen: { resultado: 'fallo' } }));

  test('si la publicación falla, bloquea, deja el resumen y termina mal', () => {
    const r = lanzar('publicar-plan', { etiqueta, ejecucion, fallarEtiquetas: 1 });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], aprobable: null });
    expect(r.resumen).toMatchObject({ resultado: 'fallo', estadoResultante: 'factory:bloqueada' });
    expect(r.comentarios.at(-1)).toContain('https://github.com/a/b/actions/runs/1/attempts/2');
  });

  test.each(['factory:implementar', 'factory:plan-propuesto'])('con %s no toca nada', otra =>
    expect(lanzar('publicar-plan', { etiqueta: otra, ejecucion })).toMatchObject({ codigo: 1, etiquetas: [otra], comentarios: [], resumen: null }));
});

describe('crear-tareas', { timeout: 90_000 }, () => {
  const etiqueta = 'factory:plan-aprobado';
  const dos = { ...plan, tareas: [...plan.tareas, { ...plan.tareas[0], titulo: 'Pie' }] };
  const comentarios = [
    renderizarComentarioPlan(dos), comentarioTransicion({ de: 'factory:lista', a: 'factory:plan-propuesto', origen: 'sistema', motivo: '' }),
  ];
  const entorno = { FACTORY_APP_LOGIN: APP };
  const base = { etiqueta, comentarios, entorno };
  const indice = (cs: string[]) => leerIndiceTareas(cs.map(cuerpo => ({ autor: APP, cuerpo, fecha: '2026-01-01T00:00:00Z' })), APP);

  test('crea las tareas, libera la primera y deja el resumen', () => {
    const r = lanzar('crear-tareas', base);
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:en-curso'] });
    expect(Object.entries(r.issues).map(([n, i]) => [n, i.titulo, i.etiquetas])).toEqual([
      ['8', 'Botón', ['factory:implementar']], ['9', 'Pie', ['factory:pendiente']],
    ]);
    expect(indice(r.comentarios)).toEqual([{ numero: 8, orden: 1 }, { numero: 9, orden: 2 }]);
    expect(r.resumen).toMatchObject({
      tipo: 'especificacion', rol: 'crear-tareas', modelo: null, resultado: 'termino', estadoResultante: 'factory:en-curso', issue: 7, turnos: 0,
      proyecto: 'a/b', urlEjecucion: 'https://github.com/a/b/actions/runs/1/attempts/2',
    });
    expect(r.salida).not.toMatch(/Botón|Pie/);
  });

  test('sin un plan que valga, bloquea, dice qué hacer y termina bien', () => {
    const r = lanzar('crear-tareas', { ...base, comentarios: [] });
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:bloqueada'], issues: {}, resumen: { resultado: 'bloqueada', estadoResultante: 'factory:bloqueada' } });
    expect(r.comentarios.at(-1)).toContain('`factory:lista`');
  });

  test.each([
    ['leer los comentarios', { 'GET /repos/a/b/issues/7/comments': 1 }], ['buscar las tareas previas', { 'GET /repos/a/b/issues': 1 }],
    ['crear un issue', { 'POST /repos/a/b/issues': 1 }], ['cambiar las etiquetas', { 'PUT /repos/a/b/issues/7/labels': 1 }],
  ] as [string, Record<string, number>][])('si falla al %s, bloquea, deja el resumen y termina mal', (_, fallar) => {
    const r = lanzar('crear-tareas', { ...base, fallar });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'] });
    expect(r.resumen).toMatchObject({ rol: 'crear-tareas', resultado: 'fallo', estadoResultante: 'factory:bloqueada' });
    expect(r.comentarios.at(-1)).toContain('https://github.com/a/b/actions/runs/1/attempts/2');
    expect(r.comentarios.at(-1)).toContain('deja `factory:plan-aprobado` como su única etiqueta de estado');
    expect(r.comentarios.at(-1)).not.toContain('vuelve a poner');
    expect(Object.values(r.issues).flatMap(i => i.etiquetas)).not.toContain('factory:implementar');
  });

  test('si falla al liberar la primera, también bloquea', () => {
    const r = lanzar('crear-tareas', { ...base, fallar: { 'PUT /repos/a/b/issues/8/labels': 1 } });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], resumen: { resultado: 'fallo', estadoResultante: 'factory:bloqueada' } });
  });

  // El error de Octokit lleva la petición entera, con el texto de la tarea.
  test('al fallar no imprime el texto del plan', () =>
    expect(lanzar('crear-tareas', { ...base, fallar: { 'POST /repos/a/b/issues': 1 } }).salida).not.toMatch(/Botón|Añadir/));

  test.each([undefined, 'ana'])('si el login de la aplicación es %j, bloquea en lugar de quedarse sin responder', login => {
    const r = lanzar('crear-tareas', { ...base, entorno: { FACTORY_APP_LOGIN: login } });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], issues: {}, resumen: { resultado: 'fallo' } });
  });

  test('no necesita el token de Claude', () =>
    expect(lanzar('crear-tareas', { ...base, entorno: { ...entorno, CLAUDE_CODE_OAUTH_TOKEN: undefined } }).codigo).toBe(0));

  test('si el estado ya es otro, no toca nada y lo deja registrado', () => {
    const r = lanzar('crear-tareas', { ...base, etiquetas: ['factory:en-curso'] });
    expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:en-curso'], comentarios, issues: {}, resumen: { estadoResultante: 'factory:en-curso' } });
  });

  test.each(['factory:lista', 'factory:en-curso', 'factory:implementar'])('con %s no toca nada', otra =>
    expect(lanzar('crear-tareas', { ...base, etiqueta: otra })).toMatchObject({ codigo: 1, etiquetas: [otra], comentarios, issues: {}, resumen: null }));
});

describe('publicar-pr', { timeout: 90_000 }, () => {
  // La configuración no existe en la API falsa: no se publica sin límites.
  test('si la publicación falla, bloquea, deja el resumen del implementador y termina mal', () => {
    const r = lanzar('publicar-pr', { etiqueta: 'factory:implementar', args: ['--base', ''] });
    expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'] });
    expect(r.resumen).toMatchObject({ tipo: 'tarea', rol: 'implementador', resultado: 'fallo', estadoResultante: 'factory:bloqueada' });
  });

  test('una especificación no es una tarea', () =>
    expect(lanzar('publicar-pr', { etiqueta: 'factory:lista', args: ['--base', ''] })).toMatchObject({ codigo: 1, comentarios: [], resumen: null }));
});

describe('el revisor', { timeout: 120_000 }, () => {
  const etiqueta = 'factory:en-revision';
  const SHA = 'a'.repeat(40);
  const OTRO = 'b'.repeat(40);
  const entorno = { FACTORY_APP_LOGIN: APP };
  const archivos = { '.factory/config.json': JSON.stringify({ maxRondas: 3, revisorExterno: 'ninguno' }) };
  const hilo = (): Record<number, IssueFalso> => ({ 12: { titulo: 'PR', cuerpo: '', autor: APP, etiquetas: [], abierto: true, comentarios: [] } });
  const base = () => ({ etiqueta, entorno, archivos, pr: { numero: 12, sha: SHA }, issues: hilo(), puesta: '2026-01-01T00:00:00Z' });
  const ronda = comentarioTransicion({ de: etiqueta, a: 'factory:cambios-pedidos', origen: 'revisor', motivo: '' });
  const rondas = (cs: string[]) => contarRondasAutomaticas(cs.map(cuerpo => ({ autor: APP, cuerpo, fecha: '2026-01-01T00:00:00Z' })), APP);

  describe('publicar-veredicto', () => {
    const aprobado = { ...ejecucion, salida: { veredicto: 'aprobado', resumen: 'TEXTO_AGENTE', hallazgos: [] } };
    const cambios = { ...ejecucion, salida: {
      veredicto: 'cambios', resumen: 'TEXTO_AGENTE', hallazgos: [{ archivo: 'src/a.ts', linea: 3, severidad: 'alta', descripcion: 'Usa <Pie />' }],
    } };
    const args = (sha = SHA, momento = '2026-01-01T00:01:00Z') => ['--sha', sha, '--momento', momento, '--externo', join(dir, 'externo.json')];
    const publicar = (p: Partial<Lanzamiento> = {}) => lanzar('publicar-veredicto', { ...base(), ejecucion: aprobado, args: args(), ...p });

    test('aprobado: comenta en el PR, publica el estado, cambia la etiqueta y deja el resumen', () => {
      const r = publicar();
      expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:esperando-aprobacion'] });
      expect(r.estados).toEqual([{ sha: SHA, contexto: 'factory/revisor', estado: 'success', descripcion: 'Aprobado, sin hallazgos' }]);
      expect(r.issues[12].comentarios).toHaveLength(1);
      expect(r.issues[12].comentarios[0]).toContain('TEXTO_AGENTE');
      expect(r.comentarios).toHaveLength(1);
      expect(r.comentarios[0]).toContain('origen=revisor');
      expect(r.resumen).toMatchObject({
        tipo: 'tarea', rol: 'revisor', modelo: 'opus', resultado: 'termino', estadoResultante: 'factory:esperando-aprobacion', issue: 7,
        proyecto: 'a/b', urlEjecucion: 'https://github.com/a/b/actions/runs/1/attempts/2',
        datos: { veredicto: 'aprobado', ronda: 1, revisorExterno: null, cupo: null },
      });
      // Los registros son públicos.
      expect(r.salida).not.toContain('TEXTO_AGENTE');
    });

    test('cambios: vuelve al implementador, con el texto literal y una ronda más', () => {
      const r = publicar({ ejecucion: cambios, comentarios: [ronda] });
      expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:cambios-pedidos'], resumen: { datos: { veredicto: 'cambios', ronda: 2 } } });
      expect(r.estados.map(e => e.estado)).toEqual(['failure']);
      expect(r.issues[12].comentarios[0]).toContain('Usa <Pie />');
      expect(rondas(r.comentarios)).toBe(2);
    });

    test.each([[2, 'factory:bloqueada'], [1, 'factory:cambios-pedidos']])('el máximo de rondas sale de la configuración de main', (n, estado) => {
      const r = publicar({
        ejecucion: cambios, comentarios: Array(n).fill(ronda), archivos: { '.factory/config.json': JSON.stringify({ maxRondas: 2, revisorExterno: 'ninguno' }) },
      });
      expect(r).toMatchObject({ codigo: 0, etiquetas: [estado] });
    });

    // El implementador no podría leerla, y la ronda se gastaría sin él.
    test('cuenta lo que ocupan las instrucciones del implementador y la tarea', () => {
      const larga = { ...cambios, salida: { ...cambios.salida, hallazgos: Array(20).fill({ ...cambios.salida.hallazgos[0], descripcion: 'x'.repeat(2_000) }) } };
      const revision = textoRevision(publicar({ ejecucion: larga }).issues[12].comentarios[0]);
      const prompt = (cuerpo: string) => componerPrompt(readFileSync('roles/implementador.md', 'utf8'), {
        issue: 7, etiqueta: 'factory:cambios-pedidos', titulo: 'T', cuerpo, comentarios: [{ autor: APP, cuerpo: revision, fija: true }],
      });
      const justo = 'x'.repeat(MAX_BYTES_PROMPT - Buffer.byteLength(prompt('')));
      expect(publicar({ ejecucion: larga, cuerpo: justo }).etiquetas).toEqual(['factory:cambios-pedidos']);
      expect(publicar({ ejecucion: larga, cuerpo: `${justo}x` }).etiquetas).toEqual(['factory:bloqueada']);
    });

    test('con el revisor externo, queda en el PR y en el resumen', () => {
      writeFileSync(join(dir, 'externo.json'), JSON.stringify({ nombre: 'copilot', comentarios: [] }));
      const r = publicar();
      expect(r.resumen.datos.revisorExterno).toBe('copilot');
      expect(r.issues[12].comentarios[0]).toContain('Revisor externo: copilot');
    });

    test('si la rama cambió, bloquea y no aprueba', () => {
      const r = publicar({ pr: { numero: 12, sha: OTRO } });
      expect(r).toMatchObject({ codigo: 0, etiquetas: ['factory:bloqueada'], resumen: { resultado: 'bloqueada', datos: { veredicto: null, ronda: null } } });
      expect(r.estados.map(e => e.estado)).not.toContain('success');
    });

    test('si la etiqueta se volvió a poner, no toca nada y lo deja registrado', () => {
      const r = publicar({ puesta: '2026-01-01T00:02:00Z' });
      expect(r).toMatchObject({ codigo: 0, etiquetas: [etiqueta], comentarios: [], estados: [], resumen: { estadoResultante: etiqueta, datos: { veredicto: null } } });
    });

    test('si la volvió a poner alguien sin permiso, el veredicto se aplica', () =>
      expect(publicar({ puesta: '2026-01-01T00:02:00Z', actor: 'externo' })).toMatchObject({ codigo: 0, etiquetas: ['factory:esperando-aprobacion'] }));

    test('cancelado sin dejar nada: en pausa', () =>
      expect(publicar({ ejecucion: undefined, args: [...args(''), '--cancelado'] }))
        .toMatchObject({ codigo: 0, etiquetas: ['factory:en-pausa'], resumen: { resultado: 'en-pausa', datos: { veredicto: null } } }));

    test('sin cancelar y sin dejar nada: bloqueada', () =>
      expect(publicar({ ejecucion: undefined, args: args('', '') })).toMatchObject({ codigo: 0, etiquetas: ['factory:bloqueada'], resumen: { resultado: 'fallo' } }));

    test.each([
      ['leer la configuración', { 'GET /repos/a/b/contents/.factory%2Fconfig.json': 1 }], ['leer el PR', { 'GET /repos/a/b/pulls/12': 1 }],
      ['comentar en el PR', { 'POST /repos/a/b/issues/12/comments': 1 }], ['publicar el estado', { [`POST /repos/a/b/statuses/${SHA}`]: 1 }],
      ['cambiar la etiqueta', { 'PUT /repos/a/b/issues/7/labels': 1 }], ['comentar la transición', { 'POST /repos/a/b/issues/7/comments': 1 }],
    ] as [string, Record<string, number>][])('si falla al %s, bloquea, deja el resumen, no queda un success y termina mal', (_, fallar) => {
      const r = publicar({ fallar });
      expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'] });
      expect(r.estados.map(e => e.estado).filter((e, i, todos) => e === 'success' && i === todos.length - 1)).toEqual([]);
      expect(r.resumen).toMatchObject({
        rol: 'revisor', resultado: 'fallo', estadoResultante: 'factory:bloqueada', datos: { veredicto: null, ronda: null, revisorExterno: null },
      });
      expect(r.salida).not.toContain('TEXTO_AGENTE');
    });

    test.each([undefined, '{}', '{"maxRondas":"3","revisorExterno":"ninguno"}'])('con la configuración %j, bloquea: no se revisa sin límite de rondas', c => {
      const r = publicar({ archivos: c === undefined ? {} : { '.factory/config.json': c } });
      expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], estados: [], resumen: { resultado: 'fallo' } });
      expect(r.comentarios.at(-1)).toContain('https://github.com/a/b/actions/runs/1/attempts/2');
    });

    test.each([undefined, 'ana'])('si el login de la aplicación es %j, bloquea', login =>
      expect(publicar({ entorno: { FACTORY_APP_LOGIN: login } })).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], estados: [], resumen: { resultado: 'fallo' } }));

    test.each(['factory:implementar', 'factory:lista', 'factory:esperando-aprobacion'])('con %s no toca nada', otra =>
      expect(publicar({ etiqueta: otra })).toMatchObject({ codigo: 1, etiquetas: [otra], comentarios: [], estados: [], resumen: null }));
  });

  describe('preparar-tarea', () => {
    const doble = { ...plan, tareas: [...plan.tareas, { ...plan.tareas[0], titulo: 'Pie', descripcion: 'Pon <Pie />' }] };
    const spec: IssueFalso = {
      titulo: 'Espec', cuerpo: 'TEXTO_ESPEC', autor: 'ana', etiquetas: ['factory:en-curso'], abierto: true,
      comentarios: [
        renderizarComentarioPlan(doble), comentarioTransicion({ de: 'factory:lista', a: 'factory:plan-propuesto', origen: 'sistema', motivo: '' }),
        renderizarIndiceTareas([{ numero: 6, orden: 1 }, { numero: 7, orden: 2 }]),
      ],
    };
    const deSpec = { autor: APP, cuerpo: cuerpoTarea(doble.tareas[1], 1, 2, 2) };
    const preparar = (p: Partial<Lanzamiento> = {}) => {
      const salidas = join(dir, 'salidas');
      writeFileSync(salidas, '');
      const antes = new Date().toISOString();
      const r = lanzar('preparar-tarea', {
        ...base(), args: ['--salida', join(dir, 'tarea/tarea.json')], ...p, entorno: { ...entorno, GITHUB_OUTPUT: salidas, ...p.entorno },
      });
      const ruta = join(dir, 'tarea/tarea.json');
      return {
        ...r, antes, tarea: existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')) : null,
        outputs: Object.fromEntries(readFileSync(salidas, 'utf8').trim().split('\n').filter(Boolean).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])),
      };
    };

    test('reúne la tarea, la especificación y el plan, y dice cuándo y que no hay revisor externo', () => {
      const r = preparar({ ...deSpec, issues: { ...hilo(), 1: spec } });
      expect(r.codigo).toBe(0);
      expect(r.tarea).toMatchObject({ issue: 7, etiqueta, especificacion: { numero: 1, titulo: 'Espec', cuerpo: 'TEXTO_ESPEC' }, plan: doble });
      expect(r.outputs.externo).toBe('false');
      expect(r.outputs.momento >= r.antes && r.outputs.momento <= new Date().toISOString()).toBe(true);
      expect(r.salida).not.toMatch(/TEXTO_ESPEC|Pie/);
      expect(r.etiquetas).toEqual([etiqueta]);
    });

    test('la de una persona se revisa sin especificación', () => {
      const r = preparar();
      expect(r).toMatchObject({ codigo: 0, tarea: { issue: 7 }, outputs: { externo: 'false' } });
      expect(r.tarea).not.toHaveProperty('especificacion');
    });

    // Volver a pedir la revisión retira el veredicto anterior: ningún fallo de después puede dejarlo a la vista.
    const success = [{ sha: SHA, contexto: 'factory/revisor', estado: 'success', descripcion: 'de antes' }];
    test.each([
      ['se puede revisar', {}], ['la especificación no existe', { ...deSpec }], ['la configuración no vale', { archivos: {} }],
      ['falla al leer los comentarios', { fallar: { 'GET /repos/a/b/issues/7/comments': 1 } }],
    ] as [string, Partial<Lanzamiento>][])('si %s, el commit ya no tiene el success de antes', (_, p) =>
      expect(preparar({ estados: success, ...p }).estados.at(-1)).toMatchObject({ sha: SHA, contexto: 'factory/revisor', estado: 'pending' }));
    test('si no se puede retirar, no se revisa', () =>
      expect(preparar({ fallar: { [`POST /repos/a/b/statuses/${SHA}`]: 1 } })).toMatchObject({ codigo: 1, tarea: null }));
    test.each(['factory:esperando-aprobacion', 'factory:bloqueada'])('si ya está en %s, no toca el commit', otra =>
      expect(preparar({ etiquetas: [otra], estados: success })).toMatchObject({ codigo: 1, estados: success, tarea: null }));

    test.each([
      ['la especificación no existe', { ...deSpec, issues: hilo() }], ['no hay plan', { ...deSpec, issues: { ...hilo(), 1: { ...spec, comentarios: [] } } }],
      ['la especificación es de alguien sin permiso', { ...deSpec, issues: { ...hilo(), 1: { ...spec, autor: 'externo' } } }], ['no hay PR', { pr: undefined }],
    ] as [string, Partial<Lanzamiento>][])('si %s, bloquea con el motivo y falla sin dejar la tarea', (_, p) => {
      const r = preparar(p);
      expect(r).toMatchObject({ codigo: 1, etiquetas: ['factory:bloqueada'], tarea: null });
      expect(r.comentarios.at(-1)).toContain('sustituye esta etiqueta por `factory:en-revision`');
      expect(r.salida).toContain('La tarea no se puede revisar');
      expect(r.salida).not.toContain('TEXTO_ESPEC');
    });

    test('si GitHub falla, no bloquea aquí: responde el trabajo de publicación', () =>
      expect(preparar({ fallar: { 'GET /repos/a/b/pulls': 1 } })).toMatchObject({ codigo: 1, etiquetas: [etiqueta], comentarios: [], tarea: null }));

    test('sin una configuración que valga, falla', () => expect(preparar({ archivos: {} })).toMatchObject({ codigo: 1, tarea: null }));

    test('un revisor externo que no existe es como ninguno', () =>
      expect(preparar({ archivos: { '.factory/config.json': '{"maxRondas":3,"revisorExterno":"copilot"}' } })).toMatchObject({ codigo: 0, outputs: { externo: 'false' } }));

    // Los demás roles no usan nada de esto.
    test('para el implementador no necesita la configuración, ni dice nada del revisor externo', () => {
      const r = preparar({ etiqueta: 'factory:implementar', archivos: {}, pr: undefined });
      expect(r).toMatchObject({ codigo: 0, tarea: { issue: 7, etiqueta: 'factory:implementar' }, estados: [] });
      expect(Object.keys(r.outputs)).toEqual(['momento']);
    });
  });

  test('revisor-externo no hace nada si el proyecto no tiene', () => {
    const estado = join(dir, 'estado.json');
    writeFileSync(estado, JSON.stringify({ etiquetas: [etiqueta], abierto: true, comentarios: [], archivos, pr: { numero: 12, sha: SHA } }));
    const r = spawnSync(process.execPath, [
      '--import', 'tsx', '--import', pathToFileURL('tests/fixtures/github-falso.mjs').href, 'scripts/cli/revisor-externo.ts',
      '--issue', '7', '--salida', join(dir, 'externo.json'),
    ], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, FALSO_ESTADO: estado, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'a/b' } });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('no tiene revisor externo');
    expect(existsSync(join(dir, 'externo.json'))).toBe(false);
  });
});

describe('puerta', { timeout: 90_000 }, () => {
  const SHA = 'a'.repeat(40);
  const OTRO = 'b'.repeat(40);
  const ESPERANDO = 'factory:esperando-aprobacion';
  const CAMBIOS = 'factory:cambios-pedidos';
  const verde = (name: string, id: number) =>
    ({ id, name, head_sha: SHA, status: 'completed', conclusion: 'success', app: { id: 15368 }, check_suite: { id: 1 }, output: { title: null } });
  const CI = ['tipos', 'lint', 'tests', 'e2e', 'estatico', 'secretos'];
  const archivos = { '.factory/config.json': '{"rutasSensibles":["src/privado/**"],"maxLineasDiff":10}', '.factory/aprobadoras.txt': '# Personas\nAna\n' };
  const pr = { numero: 12, sha: SHA, rama: 'factory/tarea-7', archivos: [{ filename: 'src/TEXTO_AGENTE.ts', additions: 3, deletions: 1 }] };
  const aprueba = { autor: 'ana', estado: 'APPROVED', sha: SHA, fecha: '2026-01-01T00:00:00Z' };
  const pide = { ...aprueba, estado: 'CHANGES_REQUESTED', fecha: '2026-01-02T00:00:00Z' };

  interface Puerta {
    sha?: string; delegada?: string; entorno?: Record<string, string | undefined>; args?: string[];
    estado?: Record<string, unknown>;
  }
  interface Check { name: string; head_sha: string; status: string; conclusion: string | null; output: { title: string; summary: string } }

  function puerta(p: Puerta = {}) {
    const estado = join(dir, 'estado.json');
    const resumen = join(dir, 'resumen.json');
    const salidas = join(dir, 'salidas');
    rmSync(resumen, { force: true });
    writeFileSync(salidas, '');
    writeFileSync(estado, JSON.stringify({
      etiquetas: [ESPERANDO], abierto: true, comentarios: [], archivos, pr, checks: CI.map(verde), revisiones: [], autor: 'ana',
      estados: [{ sha: SHA, contexto: 'factory/revisor', estado: 'success', descripcion: '' }], ...p.estado,
    }));
    const r = spawnSync(process.execPath, [
      '--import', 'tsx', '--import', pathToFileURL('tests/fixtures/github-falso.mjs').href, 'scripts/cli/puerta.ts', '--sha', p.sha ?? SHA, '--anterior', '', '--resumen', resumen, ...(p.args ?? []),
    ], {
      encoding: 'utf8', timeout: 60_000,
      env: {
        ...process.env, FALSO_ESTADO: estado, GH_TOKEN: 'x', GITHUB_REPOSITORY: 'a/b', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '2', GITHUB_OUTPUT: salidas,
        FACTORY_APP_LOGIN: APP, FACTORY_APP_ID: '99', FACTORY_APROBACION_DELEGADA: p.delegada ?? 'false', CLAUDE_CODE_OAUTH_TOKEN: undefined, ...p.entorno,
      },
    });
    const final = JSON.parse(readFileSync(estado, 'utf8')) as { checks: Check[]; etiquetas: string[]; comentarios: string[]; peticiones?: string[] };
    const publicados = final.checks.slice(((p.estado?.checks as unknown[] | undefined) ?? CI).length);
    const ultimo = (n: string) => publicados.filter(c => c.name === n).at(-1) ?? null;
    return {
      codigo: r.status, salida: r.stdout + r.stderr, publicados, aprobacion: ultimo('factory/aprobacion'), clasificador: ultimo('factory/clasificador'),
      etiquetas: final.etiquetas, comentarios: final.comentarios, peticiones: final.peticiones ?? [], salidas: readFileSync(salidas, 'utf8'),
      resumen: existsSync(resumen) ? JSON.parse(readFileSync(resumen, 'utf8')) : null,
      success: publicados.some(c => c.name === 'factory/aprobacion' && c.conclusion === 'success'),
    };
  }

  test('sin aprobación queda pendiente y no registra nada', () => {
    const r = puerta();
    expect(r).toMatchObject({ codigo: 0, salidas: 'registrar=false\n', resumen: null, etiquetas: [ESPERANDO], comentarios: [] });
    expect(r.publicados.map(c => [c.name, c.head_sha, c.status, c.conclusion])).toEqual([
      ['factory/aprobacion', SHA, 'in_progress', null], ['factory/clasificador', SHA, 'completed', 'success'],
    ]);
  });

  test('aprobada por una persona: pasa, y se registra', () => {
    const r = puerta({ estado: { revisiones: [aprueba] } });
    expect(r).toMatchObject({ codigo: 0, salidas: 'registrar=true\n', etiquetas: [ESPERANDO] });
    expect(r.publicados.map(c => [c.name, c.conclusion])).toEqual([['factory/clasificador', 'success'], ['factory/aprobacion', 'success']]);
    expect(r.resumen).toMatchObject({
      tipo: 'tarea', rol: 'puerta', modelo: null, resultado: 'termino', estadoResultante: ESPERANDO, issue: 7, turnos: 0, costoEstimadoUsd: null,
      proyecto: 'a/b', urlEjecucion: 'https://github.com/a/b/actions/runs/1/attempts/2', datos: { riesgo: 'bajo', via: 'humana', cambiosPedidosPor: null },
    });
    expect(Date.parse(r.resumen.inicio)).toBeLessThan(Date.parse(r.resumen.fin));
  });

  test('la de otro commit no pasa', () => expect(puerta({ estado: { revisiones: [{ ...aprueba, sha: OTRO }] } })).toMatchObject({ codigo: 0, success: false }));

  test('si piden cambios, la tarea vuelve al implementador y se registra', () => {
    const r = puerta({ estado: { revisiones: [aprueba, pide] } });
    expect(r).toMatchObject({ codigo: 0, success: false, salidas: 'registrar=true\n', etiquetas: [CAMBIOS] });
    expect(r.comentarios).toHaveLength(1);
    expect(r.comentarios[0]).toContain('origen=persona');
    expect(r.resumen).toMatchObject({ estadoResultante: CAMBIOS, datos: { riesgo: 'bajo', via: null, cambiosPedidosPor: 'Ana' } });
  });

  // El esquema del registro es el que decide si la entrada entra en factory-datos.
  test('el resumen cumple el esquema del registro', async () => {
    const { Ajv } = await import('ajv');
    const validar = new Ajv().compile(JSON.parse(readFileSync('esquemas/resumen-ejecucion.schema.json', 'utf8')));
    expect(validar(puerta({ estado: { revisiones: [aprueba] } }).resumen)).toBe(true);
  });

  describe('la aprobación delegada', () => {
    test('con «true» y todo en verde pasa', () =>
      expect(puerta({ delegada: 'true' })).toMatchObject({ codigo: 0, success: true, resumen: { datos: { riesgo: 'bajo', via: 'delegada' } } }));
    test.each(['false', '', 'TRUE', '1', 'si'])('con %j está desactivada', delegada =>
      expect(puerta({ delegada })).toMatchObject({ codigo: 0, success: false, aprobacion: { status: 'in_progress' } }));
    test('si no se dice nada está desactivada', () => 
      expect(puerta({ entorno: { FACTORY_APROBACION_DELEGADA: undefined } })).toMatchObject({ codigo: 0, success: false, aprobacion: { status: 'in_progress' } }));
    test.each([
      ['falta un check', { checks: CI.slice(1).map(verde) }], ['un check es de otra aplicación', { checks: CI.map(verde).map(c => (c.name === 'tests' ? { ...c, app: { id: 99 } } : c)) }],
      ['no hay veredicto', { estados: [] }], ['la tarea no espera aprobación', { etiquetas: ['factory:en-revision'] }],
      ['toca una ruta sensible del proyecto', { pr: { ...pr, archivos: [{ filename: 'src/b.ts', previous_filename: 'src/privado/b.ts', additions: 0, deletions: 0 }] } }],
      ['toca una ruta sensible de siempre', { pr: { ...pr, archivos: [{ filename: 'package.json', additions: 1, deletions: 0 }] } }],
    ] as [string, Record<string, unknown>][])('si %s no pasa', (_, estado) => expect(puerta({ delegada: 'true', estado })).toMatchObject({ codigo: 0, success: false }));
  });

  test('el PR que actualiza el despachador lo aprueba una persona', () => {
    const ruta = '.github/workflows/factory.yml';
    const yml = (sha: string) => `uses: x/.github/workflows/despachador.yml@${sha}\nversion_factory: ${sha}\n`;
    const estado = {
      pr: { ...pr, rama: 'factory/despachador-0a1b2c3', archivos: [{ filename: ruta, additions: 2, deletions: 2 }] },
      archivos: { ...archivos, [ruta]: yml(OTRO) }, archivosRama: { [ruta]: yml(`0a1b2c3${'d'.repeat(33)}`) },
    };
    expect(puerta({ estado: { ...estado, revisiones: [aprueba] } })).toMatchObject({ codigo: 0, success: true, salidas: 'registrar=false\n', resumen: null });
    expect(puerta({ estado: { ...estado, archivosRama: { [ruta]: `${yml(`0a1b2c3${'d'.repeat(33)}`)}x` }, revisiones: [aprueba] } })).toMatchObject({ codigo: 0, success: false, aprobacion: { conclusion: 'failure' } });
    expect(puerta({ delegada: 'true', estado })).toMatchObject({ success: false, aprobacion: { status: 'in_progress' } });
  });

  // La plantilla es la de la propia factory, la de este checkout: así le llegan al proyecto, por ejemplo, los eventos nuevos.
  test('también el que deja factory.yml como la plantilla de la factory en el commit nuevo', () => {
    const ruta = '.github/workflows/factory.yml';
    const NUEVO = `0a1b2c3${'d'.repeat(33)}`;
    const plantilla = readFileSync('plantillas/web-estatica/.github/workflows/factory.yml', 'utf8');
    const renderizada = (sha: string) => plantilla.replaceAll('__PROPIETARIO__', 'x').replaceAll('__REPO_FACTORY__', 'y').replaceAll('__SHA_FACTORY__', sha);
    const estado = {
      pr: { ...pr, rama: 'factory/despachador-0a1b2c3', archivos: [{ filename: ruta, additions: 3, deletions: 3 }] },
      archivos: { ...archivos, [ruta]: renderizada(OTRO).replace('  pull_request:\n', '  pull_request_target:\n') }, archivosRama: { [ruta]: renderizada(NUEVO) },
    };
    expect(puerta({ estado: { ...estado, revisiones: [aprueba] } })).toMatchObject({ codigo: 0, success: true });
    expect(puerta({ estado: { ...estado, archivosRama: { [ruta]: renderizada(NUEVO).replace('x/y/', 'z/y/') }, revisiones: [aprueba] } }))
      .toMatchObject({ codigo: 0, success: false, aprobacion: { conclusion: 'failure' } });
  });

  test.each([
    ['de un fork', { repo: 'x/b' }], ['de otra rama', { rama: 'arreglo' }], ['de otro commit', { sha: OTRO }],
  ])('un PR %s no es asunto suyo', (_, cambio) =>
    expect(puerta({ estado: { pr: { ...pr, ...cambio }, revisiones: [aprueba] } })).toMatchObject({ codigo: 0, publicados: [], salidas: 'registrar=false\n', resumen: null }));

  test.each(['ana', 'eva'])('el que abrió %s no pasa', autor => expect(puerta({ estado: { pr: { ...pr, autor }, revisiones: [aprueba] } })).toMatchObject({ codigo: 0, success: false, aprobacion: { status: 'in_progress' } }));

  test.each(['.factory/config.json', '.factory/aprobadoras.txt'])('sin %s en main no pasa', ruta => {
    const r = puerta({ delegada: 'true', estado: { revisiones: [aprueba], archivos: Object.fromEntries(Object.entries(archivos).filter(([n]) => n !== ruta)) } });
    expect(r).toMatchObject({ codigo: 0, success: false, aprobacion: { conclusion: 'failure' } });
  });

  test('si no se sabe el diff entero no pasa', () =>
    expect(puerta({ estado: { pr: { ...pr, total: 2 }, revisiones: [aprueba] } })).toMatchObject({ success: false, aprobacion: { conclusion: 'failure' }, clasificador: { conclusion: 'failure' } }));

  // Todo lo que escribe son checks y, si piden cambios, la tarea.
  test('no escribe nada más', () => {
    const escrituras = (r: ReturnType<typeof puerta>) => r.peticiones.filter(p => !p.startsWith('GET '));
    expect(escrituras(puerta({ estado: { revisiones: [aprueba] } }))).toEqual(['POST /graphql', 'POST /repos/a/b/check-runs', 'POST /graphql', 'POST /repos/a/b/check-runs']);
    expect(escrituras(puerta({ estado: { revisiones: [pide] } }))).toEqual([
      'POST /graphql', 'POST /repos/a/b/check-runs', 'POST /repos/a/b/check-runs', 'POST /graphql', 'PUT /repos/a/b/issues/7/labels', 'POST /repos/a/b/issues/7/comments',
    ]);
  });

  test.each([
    ['listar los PR', { 'GET /repos/a/b/pulls': 9 }], ['leer el PR', { 'GET /repos/a/b/pulls/12': 9 }], ['leer las revisiones', { 'GET /repos/a/b/pulls/12/reviews': 9 }],
    ['leer los archivos', { 'GET /repos/a/b/pulls/12/files': 9 }], ['leer la configuración', { 'GET /repos/a/b/contents/.factory%2Fconfig.json': 9 }],
    ['leer las fechas de las revisiones', { 'POST /graphql': 9 }], ['leer el issue', { 'GET /repos/a/b/issues/7': 9 }], ['leer cuándo se subió la cabeza', { 'GET /repos/a/b/activity': 9 }], ['publicar el primer check', { 'POST /repos/a/b/check-runs': 1 }],
  ] as [string, Record<string, number>][])('si falla al %s, termina mal y no queda ningún success', (_, fallar) => {
    const r = puerta({ estado: { revisiones: [aprueba], fallar } });
    expect(r).toMatchObject({ codigo: 1, success: false, resumen: null, aprobacion: { status: 'in_progress', conclusion: null } });
    expect(r.salidas).not.toContain('registrar=true');
  });

  test('si falla al cambiar la tarea, termina mal y no registra un cambio que no hubo', () => {
    const r = puerta({ estado: { revisiones: [pide], fallarEtiquetas: 1 } });
    expect(r).toMatchObject({ codigo: 1, success: false, etiquetas: [ESPERANDO], resumen: null, aprobacion: { status: 'in_progress' } });
    expect(r.salida).toContain('prohibido');
  });

  test('una que cambió después de enviarse no pasa', () =>
    expect(puerta({ estado: { revisiones: [{ ...aprueba, cambiada: '2026-01-01T00:01:12Z' }] } })).toMatchObject({ codigo: 0, success: false, aprobacion: { status: 'in_progress' } }));

  test('si el commit anterior ya se fusionó, no lo toca', () => {
    const previo = { ...verde('factory/aprobacion', 500), head_sha: OTRO, app: { id: 99 } };
    const r = puerta({ args: ['--anterior', OTRO], estado: { checks: [...CI.map(verde), previo], fusionado: OTRO } });
    expect(r.publicados.map(c => c.head_sha)).toEqual([SHA, SHA]);
  });

  test('tapa el success del commit anterior de la rama', () => {
    const previo = { ...verde('factory/aprobacion', 500), head_sha: OTRO, app: { id: 99 } };
    const r = puerta({ args: ['--anterior', OTRO], estado: { checks: [...CI.map(verde), previo] } });
    expect(r.codigo).toBe(0);
    expect(r.publicados.map(c => [c.name, c.head_sha, c.status])).toEqual([
      ['factory/aprobacion', OTRO, 'in_progress'], ['factory/aprobacion', SHA, 'in_progress'], ['factory/clasificador', SHA, 'completed'],
    ]);
  });

  // GitHub le cambia el commit a una aprobación ya enviada cuando se sube otro.
  test('una aprobación anterior a la subida de la cabeza no pasa, aunque diga ser de ella', () =>
    expect(puerta({ estado: { revisiones: [aprueba], subida: '2026-01-01T00:00:01Z' } })).toMatchObject({ codigo: 0, success: false, aprobacion: { status: 'in_progress' } }));

  test('una aprobación anterior a un cambio de base no pasa', () =>
    expect(puerta({ estado: { revisiones: [aprueba], cambiosBase: ['2026-01-01T00:00:01Z'] } })).toMatchObject({ codigo: 0, success: false, aprobacion: { status: 'in_progress' } }));

  test('si una lectura falla una vez, se repite', () =>
    expect(puerta({ estado: { revisiones: [aprueba], fallar: { 'GET /repos/a/b/pulls/12/reviews': 1 } } })).toMatchObject({ codigo: 0, success: true }));

  test('si el PR se fusionó, no toca su success', () => {
    const previo = { ...verde('factory/aprobacion', 500), app: { id: 99 } };
    expect(puerta({ estado: { pr: { ...pr, repo: 'x/b' }, checks: [...CI.map(verde), previo], fusionado: true } })).toMatchObject({ codigo: 0, publicados: [] });
  });

  test('si el PR ya no está abierto, tapa el success de antes', () => {
    const previo = { ...verde('factory/aprobacion', 500), app: { id: 99 } };
    const r = puerta({ estado: { pr: { ...pr, repo: 'x/b' }, checks: [...CI.map(verde), previo] } });
    expect(r).toMatchObject({ codigo: 0, success: false, aprobacion: { status: 'in_progress', head_sha: SHA }, salidas: 'registrar=false\n' });
  });

  test.each([['FACTORY_APP_LOGIN', undefined], ['FACTORY_APP_LOGIN', 'ana'], ['FACTORY_APP_ID', undefined], ['FACTORY_APP_ID', 'x'], ['FACTORY_APP_ID', '15368'], ['FACTORY_APP_ID', '']])(
    'con %s=%j no aprueba y retira lo que hubiera', (nombre, valor) => {
      const r = puerta({ estado: { revisiones: [aprueba] }, entorno: { [nombre]: valor } });
      expect(r).toMatchObject({ codigo: 1, success: false, aprobacion: { status: 'in_progress' }, resumen: null });
    });

  test.each(['', 'main', 'A'.repeat(40), `${SHA}0`])('con el commit %j no hace nada', sha => {
    const r = puerta({ sha, estado: { revisiones: [aprueba] } });
    expect(r).toMatchObject({ codigo: 1, publicados: [], peticiones: [], resumen: null });
    expect(r.salida).toMatch(/El commit no es válido|Faltan argumentos/);
  });

  test.each([[{}], [{ revisiones: [aprueba] }], [{ revisiones: [pide] }], [{ fallar: { 'GET /repos/a/b/pulls/12/reviews': 9 } }]])('el registro del flujo no lleva texto del PR ni el token: %j', estado => {
    const { salida } = puerta({ estado, entorno: { GH_TOKEN: 'TOKEN_SECRETO' } });
    expect(salida).toMatch(/PR #12|prohibido/);
    expect(salida).not.toMatch(/TEXTO_AGENTE|TOKEN_SECRETO/);
    expect(salida).not.toMatch(/\bana\b/i);
  });
});
