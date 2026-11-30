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
    expect(r.comentarios.at(-1)).toContain('vuelve a poner la etiqueta `factory:plan-aprobado`');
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
