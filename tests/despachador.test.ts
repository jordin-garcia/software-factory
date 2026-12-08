import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { ETIQUETAS } from '../scripts/lib/estados.js';

interface Paso {
  id?: string; if?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string>; 'working-directory'?: string;
  'continue-on-error'?: boolean;
}
interface Trabajo {
  if?: string; needs?: string | string[]; permissions?: Record<string, string>; steps: Paso[]; env?: Record<string, string>;
  outputs?: Record<string, string>; 'timeout-minutes'?: number; concurrency?: { group: string; 'cancel-in-progress': boolean };
  'continue-on-error'?: boolean;
}
interface Flujo { permissions: Record<string, string>; jobs: Record<string, Trabajo> }

const leer = (ruta: string) => parse(readFileSync(ruta, 'utf8')) as Flujo;
const despachador = leer('.github/workflows/despachador.yml');
const semanal = leer('.github/workflows/actualizar-claude-code.yml');

const texto = (t: Trabajo) => JSON.stringify(t);
const trabajos = Object.entries(despachador.jobs);
const deAgente = trabajos.filter(([, t]) => texto(t).includes('CLAUDE_CODE_OAUTH_TOKEN'));

/** Cada rol es un par de trabajos: el de agente y el de publicación. */
const PARES = [
  { rol: 'planificador', agente: 'planificar-agente', publicar: 'planificar-publicar', artefacto: 'plan', etiquetas: ['factory:lista'] },
  {
    rol: 'implementador', agente: 'implementar-agente', publicar: 'implementar-publicar', artefacto: 'implementacion',
    etiquetas: ['factory:implementar', 'factory:cambios-pedidos'],
  },
  { rol: 'revisor', agente: 'revisar-agente', publicar: 'revisar-publicar', artefacto: 'revision', etiquetas: ['factory:en-revision'] },
];
/** El paso que no lleva agente: no gasta cupo ni recibe el token de Claude. */
const CREAR = 'crear-tareas';
/** Consultivo y sin agente: tampoco gasta cupo. */
const EXTERNO = 'revisar-externo';
/** Decide si un PR se puede fusionar. Determinista, sin agente, y es lo único que arranca con un evento que no es de un issue. */
const PUERTA = 'puerta';
/** Los trabajos que responden a una etiqueta y dejan siempre un resumen. */
const DE_ISSUES = [...PARES.map(p => p.publicar), CREAR];
/** Tras fusionar el PR de una tarea: verifica main y libera la siguiente. Determinista, sin agente. */
const POST_MERGE = 'post-merge';
/** La reconciliación de cada media hora (Tarea 18). Determinista, sin agente. */
const RECONCILIAR = 'reconciliar';
/** La puerta de cada PR abierto que encontró la reconciliación. Registra en el mismo trabajo: son varios a la vez. */
const RECONCILIAR_PUERTA = 'reconciliar-puerta';
/** Los que dejan un resumen. La puerta, post-merge y la reconciliación, solo si hay algo que registrar. */
const PUBLICACIONES = [...DE_ISSUES, PUERTA, POST_MERGE, RECONCILIAR];
const ESTADOS = [...ETIQUETAS.map(e => e.nombre), 'bug'];

type Resultado = 'success' | 'failure' | 'cancelled' | 'skipped';
interface Contexto {
  evento?: string; etiqueta?: string; accion?: string; needs?: Record<string, Resultado>; pasos?: Record<string, Record<string, string>>;
  /** Una persona canceló el run entero. */
  cancelado?: boolean;
  /** La salida `externo` de la guardia. */
  externo?: string;
  /** La salida `registrar`: la misma para todos los trabajos, o la de cada uno. En GitHub, la de un trabajo saltado está vacía. */
  registrar?: string | Record<string, string>;
  /** El resto del evento: el PR, el run o el estado. */
  datos?: Record<string, unknown>;
  /** La salida `cabezas` de la reconciliación. */
  cabezas?: string;
}

/** Evalúa un `if` de los flujos. Sin función de estado, GitHub añade success(): que no falle ni se salte nada de lo que necesita. */
function corre(condicion: string | undefined, c: Contexto): boolean {
  const needs = Object.fromEntries(Object.entries(c.needs ?? {}).map(([n, result]) => [n, { result, outputs: { accion: c.accion ?? '', externo: c.externo ?? '', registrar: typeof c.registrar === 'string' ? c.registrar : c.registrar?.[n] ?? '', cabezas: c.cabezas ?? '' } }]));
  const steps = Object.fromEntries(Object.entries(c.pasos ?? {}).map(([n, outputs]) => [n, { outputs }]));
  const github = { event_name: c.evento ?? 'issues', repository: 'a/b', event: { label: { name: c.etiqueta ?? '' }, ...c.datos } };
  // Como GitHub: lo que no existe vale null, y pedirle algo también.
  const js = (condicion ?? 'success()').replace(/\b(needs|steps)\.([\w-]+)/g, '$1["$2"]').replace(/\bgithub\.[\w.]+/g, ruta => ruta.replaceAll('.', '?.'));
  const exito = Object.values(c.needs ?? {}).every(r => r === 'success');
  const valor = new Function('needs', 'steps', 'github', 'always', 'success', 'cancelled', 'startsWith', `return Boolean(${js})`)(
    needs, steps, github, () => true, () => exito, () => c.cancelado ?? false,
    (texto: unknown, prefijo: string) => String(texto ?? '').toLowerCase().startsWith(prefijo.toLowerCase())) as boolean;
  return /\b(always|success|failure|cancelled)\(\)/.test(condicion ?? '') ? valor : exito && valor;
}

const necesita = (t: Trabajo) => [t.needs ?? []].flat();

const PR = { head: { ref: 'factory/tarea-7', sha: 'abc', repo: { full_name: 'a/b' } }, base: { ref: 'main' } };
/** El cierre de un PR fusionado, al que responde post-merge. */
const FUSION = { action: 'closed', pull_request: { ...PR, number: 7, merged: true } };
const RUN = { head_branch: 'factory/tarea-7', head_sha: 'abc', event: 'pull_request', head_repository: { full_name: 'a/b' } };
/** Un evento de cada clase a los que responde la puerta. */
const DATOS_PUERTA: Record<string, Record<string, unknown>> = {
  pull_request: { action: 'synchronize', pull_request: PR }, pull_request_review: { action: 'submitted', pull_request: PR },
  workflow_run: { action: 'completed', workflow_run: RUN }, status: { context: 'factory/revisor', sha: 'abc' },
};

describe('trabajos del despachador', () => {
  test('el flujo solo lee y ningún trabajo lo amplía', () => {
    expect(despachador.permissions).toEqual({ contents: 'read' });
    for (const [, t] of trabajos) expect(t.permissions ?? { contents: 'read' }).toEqual({ contents: 'read' });
  });

  test('están los trabajos del plan', () =>
    expect(Object.keys(despachador.jobs).toSorted()).toEqual(
      [
        'crear-tareas', 'guardia', 'implementar-agente', 'implementar-publicar', 'planificar-agente', 'planificar-publicar', 'post-merge', 'puerta',
        'reconciliar', 'reconciliar-puerta', 'registrar',
        'revisar-agente', 'revisar-externo', 'revisar-publicar',
      ]));

  // Publicar factory/revisor dispara el evento status, y comentar o fusionar, otros. Solo llegan a la puerta, y no a todos responde.
  test.each([...Object.keys(DATOS_PUERTA), 'check_run', 'check_suite', 'push', 'pull_request_target'])('el evento %s no lanza nada que no sea la puerta', evento => {
    const datos = DATOS_PUERTA[evento];
    for (const [nombre, t] of trabajos) {
      const needs = Object.fromEntries(necesita(t).map(n => [n, 'skipped'] as [string, Resultado]));
      expect([nombre, corre(t.if, { evento, datos, needs })]).toEqual([nombre, nombre === PUERTA && datos !== undefined]);
    }
  });
  test('la hora programada solo lanza la reconciliación', () => {
    for (const [nombre, t] of trabajos) {
      const needs = Object.fromEntries(necesita(t).map(n => [n, 'skipped'] as [string, Resultado]));
      expect([nombre, corre(t.if, { evento: 'schedule', needs })]).toEqual([nombre, nombre === RECONCILIAR]);
    }
  });
  // Lo lanza `encender` al poner FACTORY_ACTIVA en true: lo mismo que la hora programada, y nada más.
  test('lanzarlo a mano solo lanza la reconciliación', () => {
    for (const [nombre, t] of trabajos) {
      const needs = Object.fromEntries(necesita(t).map(n => [n, 'skipped'] as [string, Resultado]));
      expect([nombre, corre(t.if, { evento: 'workflow_dispatch', needs })]).toEqual([nombre, nombre === RECONCILIAR]);
    }
  });
  // Los demás esperan a alguno de los que no esperan a nadie: basta con que estos no corran.
  test('lanzarlo a mano, aunque el evento traiga una etiqueta, un PR o un run, solo arranca la reconciliación', () => {
    const iniciales = trabajos.filter(([, t]) => necesita(t).length === 0);
    expect(iniciales.map(([n]) => n).toSorted()).toEqual(['guardia', 'post-merge', 'puerta', 'reconciliar']);
    for (const datos of [{}, ...Object.values(DATOS_PUERTA), FUSION])
      for (const etiqueta of ['', ...ESTADOS])
        for (const [nombre, t] of iniciales)
          expect([nombre, corre(t.if, { evento: 'workflow_dispatch', datos, etiqueta })]).toEqual([nombre, nombre === RECONCILIAR]);
  });
  test('el cierre de un PR fusionado solo lanza post-merge', () => {
    for (const [nombre, t] of trabajos) {
      const needs = Object.fromEntries(necesita(t).map(n => [n, 'skipped'] as [string, Resultado]));
      expect([nombre, corre(t.if, { evento: 'pull_request', datos: FUSION, needs })]).toEqual([nombre, nombre === POST_MERGE]);
    }
  });
  test('y sin los datos que espera la puerta, no lanzan nada', () => {
    for (const evento of Object.keys(DATOS_PUERTA)) expect(corre(despachador.jobs[PUERTA].if, { evento })).toBe(false);
  });

  // Los PR no llegan a estos trabajos: ni de un fork ni del propio repositorio.
  test('la guardia solo corre con eventos de issues y los demás dependen de ella', () => {
    expect(despachador.jobs.guardia.if).toBe("github.event_name == 'issues'");
    for (const { agente, publicar } of PARES) {
      for (const n of [agente, publicar]) {
        expect(necesita(despachador.jobs[n])).toContain('guardia');
        expect(despachador.jobs[n].if).toContain("needs.guardia.outputs.accion == 'ejecutar'");
      }
    }
  });

  test('la guardia pasa su decisión a los demás', () =>
    expect(despachador.jobs.guardia.outputs).toMatchObject({
      accion: '${{ steps.guardia.outputs.accion }}', issue: '${{ steps.guardia.outputs.issue }}',
      momento: '${{ steps.tarea.outputs.momento }}', externo: '${{ steps.tarea.outputs.externo }}',
    }));

  test('y la toma del paso que reúne la tarea', () =>
    expect(despachador.jobs.guardia.steps.find(s => s.id === 'tarea')!.run).toContain('preparar-tarea.ts'));

  // El estado de commit es para retirar el veredicto anterior cuando se vuelve a pedir una revisión.
  test('el token de la guardia solo escribe en issues y en el estado del commit', () => {
    const token = despachador.jobs.guardia.steps.find(s => s.uses?.startsWith('actions/create-github-app-token@'))!;
    expect(Object.entries(token.with!).filter(([k]) => k.startsWith('permission-')).toSorted()).toEqual([
      ['permission-contents', 'read'], ['permission-issues', 'write'], ['permission-metadata', 'read'], ['permission-pull-requests', 'read'], ['permission-statuses', 'write'],
    ]);
  });

  test('ningún texto del evento se interpola en un comando', () => {
    for (const [, t] of trabajos) for (const s of t.steps) expect(s.run ?? '').not.toContain('${{');
  });

  test('la factory se clona en el commit al que está fijado el proyecto', () => {
    for (const [, t] of trabajos) {
      const clon = t.steps.find(s => s.with?.path === '.factory-src');
      expect(clon?.with?.ref).toBe('${{ inputs.version_factory }}');
    }
  });

  test('ningún checkout deja credenciales en el disco', () => {
    for (const [, t] of trabajos) {
      for (const s of t.steps.filter(x => x.uses?.startsWith('actions/checkout@'))) expect(s.with?.['persist-credentials']).toBe(false);
    }
  });

  test('todos tienen límite de tiempo', () => {
    for (const [, t] of trabajos) expect(t['timeout-minutes']).toBeGreaterThan(0);
  });

  test('cada token de la aplicación se pide con permisos concretos', () => {
    for (const [, t] of trabajos) {
      for (const s of t.steps.filter(x => x.uses?.startsWith('actions/create-github-app-token@'))) {
        expect(Object.keys(s.with ?? {}).some(k => k.startsWith('permission-'))).toBe(true);
      }
    }
  });
});

describe('qué dispara cada etiqueta', () => {
  test.each(PARES)('$agente solo corre con las suyas y si la guardia deja', ({ agente, etiquetas }) => {
    const t = despachador.jobs[agente];
    for (const etiqueta of ESTADOS) {
      expect(corre(t.if, { etiqueta, accion: 'ejecutar', needs: { guardia: 'success' } })).toBe(etiquetas.includes(etiqueta));
      for (const accion of ['ignorar', 'bloquear', 'esperar', '']) {
        expect(corre(t.if, { etiqueta, accion, needs: { guardia: 'success' } })).toBe(false);
      }
    }
    // Si la guardia falla después de decidir, no se gasta cupo.
    expect(corre(t.if, { etiqueta: etiquetas[0], accion: 'ejecutar', needs: { guardia: 'failure' } })).toBe(false);
  });

  // Lo que pone el revisor: pedir cambios lanza un implementador y nada más; aprobar, bloquear o pausar no lanza nada.
  test.each([
    ['factory:cambios-pedidos', ['implementar-agente']], ['factory:esperando-aprobacion', []], ['factory:bloqueada', []], ['factory:en-pausa', []],
  ])('%s lanza %j después de la guardia', (etiqueta, esperados) => {
    const lanzados = trabajos.filter(([n, t]) => n !== 'guardia' && n !== 'registrar' && corre(t.if, {
      etiqueta, accion: 'ejecutar', needs: Object.fromEntries(necesita(t).map(x => [x, x === 'guardia' ? 'success' : 'skipped'] as [string, Resultado])),
    })).map(([n]) => n);
    expect(lanzados).toEqual(esperados);
  });

  // La guardia reúne el texto: sin él, el trabajo de agente no tiene nada que leer.
  test('la guardia reúne y sube el texto para todos los agentes, y solo para ellos', () => {
    const pasos = despachador.jobs.guardia.steps.filter(s => /preparar-tarea|upload-artifact/.test(`${s.run} ${s.uses}`));
    expect(pasos).toHaveLength(2);
    const conAgente = PARES.flatMap(p => p.etiquetas);
    for (const { if: condicion } of pasos) {
      for (const etiqueta of ESTADOS) {
        expect(corre(condicion, { etiqueta, pasos: { guardia: { accion: 'ejecutar' } } })).toBe(conAgente.includes(etiqueta));
        expect(corre(condicion, { etiqueta, pasos: { guardia: { accion: 'bloquear' } } })).toBe(false);
      }
    }
  });
});

describe('trabajos de agente', () => {
  test('son los de los roles, y ningún otro trabajo recibe el token de Claude', () =>
    expect(deAgente.map(([n]) => n).toSorted()).toEqual(['implementar-agente', 'planificar-agente', 'revisar-agente']));

  test.each(deAgente)('%s no recibe ningún token de GitHub ni la clave de la aplicación', (_, t) =>
    expect(texto(t)).not.toMatch(/FACTORY_APP_PRIVATE_KEY|create-github-app-token|GITHUB_TOKEN|GH_TOKEN|github\.token|app_client_id/));

  test.each(deAgente)('%s da el token de Claude solo al último paso de agente', (_, t) => {
    expect(JSON.stringify(t.env ?? {})).not.toContain('CLAUDE_CODE_OAUTH_TOKEN');
    const con = t.steps.filter(s => JSON.stringify(s).includes('CLAUDE_CODE_OAUTH_TOKEN'));
    expect(con).toHaveLength(1);
    expect(con[0].run).toContain('ejecutar-rol.ts');
    expect(con[0].env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: '${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}' });
    expect(t.steps.slice(t.steps.indexOf(con[0]) + 1).map(s => s.uses?.split('@')[0])).toEqual(['actions/upload-artifact']);
  });

  test.each(PARES)('$agente ejecuta el rol $rol', ({ agente, rol }) =>
    expect(texto(despachador.jobs[agente])).toContain(`ejecutar-rol.ts ${rol} `));

  test.each(deAgente)('%s declara sus permisos', (_, t) => expect(t.permissions).toEqual({ contents: 'read' }));

  test.each(deAgente)('%s espera su turno sin cancelar al que está en curso', (_, t) =>
    expect(t.concurrency).toEqual({ group: 'factory-agente-${{ github.repository }}', 'cancel-in-progress': false }));

  // Lo que se ejecuta fuera del sandbox sale de main: la rama de la tarea la escribió un agente.
  test.each(deAgente)('%s no ejecuta fuera del sandbox nada que no sea de main', (_, t) => {
    expect(t.steps.filter(s => s.run && s['working-directory'] === 'producto')).toEqual([]);
    for (const s of t.steps.filter(x => x.run && /\b(npm|npx|node|tsx)\b/.test(x.run))) {
      expect(['.factory-src', '.deps']).toContain(s['working-directory']);
      if (s['working-directory'] === '.deps') expect(s.run).toMatch(/^npm ci --ignore-scripts\b/);
    }
    for (const s of t.steps.filter(x => x.with?.path === '.deps')) expect(s.with?.ref).toBe('main');
  });

  // Ni con un cd, ni por ruta, ni con una acción local.
  test.each(deAgente)('%s no nombra el producto fuera de los pasos que lo preparan', (_, t) => {
    const permitidos = ['rm -rf producto/node_modules && mv .deps/node_modules producto/node_modules'];
    for (const { run } of t.steps) {
      if (!run || permitidos.includes(run)) continue;
      expect(run.replace('--producto "$GITHUB_WORKSPACE/producto"', '')).not.toMatch(/producto|\.deps|\bcd\b|\.\.\//);
    }
    for (const { uses } of t.steps) if (uses) expect(uses).not.toMatch(/^\./);
  });

  test('planificar-agente solo ejecuta los scripts de la factory', () =>
    expect(despachador.jobs['planificar-agente'].steps.flatMap(s => s.run ?? [])).toEqual([
      'npm ci',
      'npx tsx scripts/cli/preparar-agente.ts',
      'npx tsx scripts/cli/ejecutar-rol.ts planificador --tarea "$RUNNER_TEMP/tarea/tarea.json" --producto "$GITHUB_WORKSPACE/producto" --salida "$RUNNER_TEMP/plan"',
    ]));

  test.each(deAgente)('%s recibe el texto que reunió la guardia', (_, t) => {
    const bajada = t.steps.find(s => s.uses?.startsWith('actions/download-artifact@'))!;
    expect(bajada.with).toEqual({ name: 'tarea', path: '${{ runner.temp }}/tarea' });
    expect(bajada['continue-on-error']).toBeUndefined();
    expect(t['continue-on-error']).toBeUndefined();
  });

  // Los artefactos de un repositorio público los descarga cualquiera.
  test.each(PARES)('$agente solo sube la carpeta de su salida', ({ agente, artefacto }) => {
    const { steps } = despachador.jobs[agente];
    const subidas = steps.filter(s => s.uses?.startsWith('actions/upload-artifact@'));
    expect(subidas.map(s => s.with?.path)).toEqual([`\${{ runner.temp }}/${artefacto}`]);
    expect(steps.find(s => s.run?.includes('ejecutar-rol.ts'))!.run).toContain(`--salida "$RUNNER_TEMP/${artefacto}"`);
  });

  test.each(deAgente)('%s solo clona la factory, el producto y las dependencias', (_, t) =>
    expect(['.factory-src', '.deps', 'producto']).toEqual(expect.arrayContaining(
      t.steps.filter(s => s.uses?.startsWith('actions/checkout@')).map(s => s.with?.path))));

  test('implementar-agente instala las dependencias de main y sin scripts de instalación', () => {
    const t = despachador.jobs['implementar-agente'];
    expect(t.steps.some(s => s.with?.path === '.deps' && s.with?.ref === 'main')).toBe(true);
    // La rama de la tarea podría traer su propio node_modules.
    expect(t.steps.some(s => s.run === 'rm -rf producto/node_modules && mv .deps/node_modules producto/node_modules')).toBe(true);
    const instalaciones = t.steps.filter(s => /npm ci/.test(s.run ?? '') && s['working-directory'] === '.deps');
    expect(instalaciones.length).toBeGreaterThan(0);
    for (const s of instalaciones) expect(s.run).toContain('--ignore-scripts');
  });

  // Solo lee: no necesita la rama de ninguna tarea ni instalar nada del producto.
  test('planificar-agente trabaja sobre main y no instala nada del producto', () => {
    const t = despachador.jobs['planificar-agente'];
    const productos = t.steps.filter(s => s.uses?.startsWith('actions/checkout@') && s.with?.path !== '.factory-src');
    expect(productos.map(s => [s.with?.path, s.with?.ref])).toEqual([['producto', 'main']]);
    expect(t.steps.filter(s => s.run && s['working-directory'] !== '.factory-src')).toEqual([]);
    expect(texto(t)).not.toContain('base-tarea');
  });

  test.each(deAgente)('%s prepara el sandbox antes de ejecutar el rol', (_, t) => {
    const posicion = (s: string) => t.steps.findIndex(x => x.run?.includes(s));
    expect(posicion('preparar-agente.ts')).toBeGreaterThan(0);
    expect(posicion('preparar-agente.ts')).toBeLessThan(posicion('ejecutar-rol.ts'));
  });

  test.each(deAgente)('%s no usa el sysctl global', (_, t) => expect(texto(t)).not.toContain('sysctl'));
});

describe('trabajos de publicación', () => {
  describe.each(PARES)('$publicar', ({ agente, publicar, artefacto, etiquetas }) => {
    const t = despachador.jobs[publicar];
    const [etiqueta] = etiquetas;
    const con = (guardia: Resultado, a: Resultado, resto: Contexto = {}) =>
      corre(t.if, { etiqueta, accion: 'ejecutar', needs: { guardia, [agente]: a }, ...resto });

    test('espera a la guardia y a su agente', () => expect(necesita(t).toSorted()).toEqual(['guardia', agente].toSorted()));

    // Si la guardia falla después de decidir, o el agente se cancela, la tarea no puede quedarse sin respuesta.
    test.each([
      ['el agente terminó', 'success', 'success'], ['el agente falló', 'success', 'failure'],
      ['el agente se canceló', 'success', 'cancelled'], ['falló la guardia después de decidir', 'failure', 'skipped'],
    ] as const)('corre si %s', (_, guardia, a) => expect(con(guardia, a)).toBe(true));

    test('no corre si no había nada que ejecutar', () => {
      expect(con('success', 'skipped', { accion: 'bloquear' })).toBe(false);
      expect(con('success', 'skipped', { accion: 'ignorar' })).toBe(false);
      expect(con('failure', 'skipped', { accion: '' })).toBe(false);
      expect(con('success', 'skipped')).toBe(false);
    });

    test.each(ESTADOS)('con %s solo corre si es una de las suyas', e =>
      expect(con('success', 'failure', { etiqueta: e })).toBe(etiquetas.includes(e)));

    test('lo que publica es lo que dejó su agente, en el issue que decidió la guardia', () => {
      const paso = t.steps.find(s => s.run?.includes('--entrada'))!;
      expect(paso.env).toMatchObject({ ISSUE: '${{ needs.guardia.outputs.issue }}', ETIQUETA: '${{ github.event.label.name }}' });
      expect(paso.run).toContain('--issue "$ISSUE" --etiqueta "$ETIQUETA"');
      expect(paso.run).toContain(`--entrada "$RUNNER_TEMP/${artefacto}" --resumen "$RUNNER_TEMP/resumen.json"`);
      expect(t.steps.at(-1)!.with?.path).toBe('${{ runner.temp }}/resumen.json');
    });

    // Un agente que falló o se canceló no deja artefacto: aun así hay que responder.
    test('sigue si el agente no dejó nada', () => {
      const bajada = t.steps.find(s => s.uses?.startsWith('actions/download-artifact@'))!;
      expect(bajada['continue-on-error']).toBe(true);
      expect(bajada.with?.path).toBe(`\${{ runner.temp }}/${artefacto}`);
    });

    // En el grupo de los agentes, otro trabajo que llegara a la cola podría cancelarla.
    test('no espera en la cola de los agentes', () => expect(t.concurrency).toBeUndefined());

    test('avisa de que el agente se canceló', () => {
      const paso = t.steps.find(s => s.run?.includes('--entrada'))!;
      expect(paso.env?.CANCELADO).toBe(`\${{ needs.${agente}.result == 'cancelled' && '--cancelado' || '' }}`);
      expect(paso.run).toContain('${CANCELADO:+"$CANCELADO"}');
    });

    // Al relanzar un run, el artefacto de un intento anterior no puede pasar por el de este.
    test('el artefacto del agente lleva el intento que lo creó', () => {
      expect(despachador.jobs[agente].outputs?.intento).toBe('${{ github.run_attempt }}');
      expect(texto(despachador.jobs[agente])).toContain(`"name":"${artefacto}-\${{ github.run_attempt }}"`);
      expect(texto(t)).toContain(`"name":"${artefacto}-\${{ needs.${agente}.outputs.intento }}"`);
    });

    test('no instala ni ejecuta nada del producto', () => expect(texto(t)).not.toMatch(/"path":"producto"|\.deps/));

    test('sube siempre el resumen, también si publicar falló', () => {
      const paso = t.steps.at(-1)!;
      expect(paso.if).toBe('always()');
      expect(paso.with).toMatchObject({ name: 'resumen', overwrite: true });
    });
  });

  test('quien publica un plan solo puede escribir en issues', () => {
    const token = despachador.jobs['planificar-publicar'].steps.find(s => s.uses?.startsWith('actions/create-github-app-token@'))!;
    expect(Object.entries(token.with!).filter(([k]) => k.startsWith('permission-'))).toEqual([['permission-issues', 'write']]);
  });

  // Comentar en el PR, leer y cambiar el issue, publicar el estado del commit y leer la configuración de main. No puede escribir código.
  test('el token de quien publica un veredicto tiene solo lo suyo', () => {
    const token = despachador.jobs['revisar-publicar'].steps.find(s => s.uses?.startsWith('actions/create-github-app-token@'))!;
    expect(Object.entries(token.with!).filter(([k]) => k.startsWith('permission-')).toSorted()).toEqual([
      ['permission-contents', 'read'], ['permission-issues', 'write'], ['permission-pull-requests', 'write'], ['permission-statuses', 'write'],
    ]);
  });

  test('revisar-publicar publica el veredicto del commit que leyó el agente', () => {
    const t = despachador.jobs['revisar-publicar'];
    const paso = t.steps.find(s => s.run?.includes('publicar-veredicto.ts'))!;
    expect(paso.env).toEqual({
      GH_TOKEN: '${{ steps.token.outputs.token }}', FACTORY_APP_LOGIN: '${{ inputs.app_login }}',
      ISSUE: '${{ needs.guardia.outputs.issue }}', ETIQUETA: '${{ github.event.label.name }}',
      MOMENTO: '${{ needs.guardia.outputs.momento }}', SHA: '${{ needs.revisar-agente.outputs.sha }}',
      CANCELADO: "${{ needs.revisar-agente.result == 'cancelled' && '--cancelado' || '' }}",
    });
    expect(paso.run).toContain('--sha "$SHA" --momento "$MOMENTO" --externo "$RUNNER_TEMP/externo/externo.json"');
    expect(despachador.jobs['revisar-agente'].outputs?.sha).toBe('${{ steps.revision.outputs.sha }}');
  });

  // Entre la guardia y el agente está el revisor externo: si se cancela ahí, el agente ni empieza.
  test('si se cancela el run antes de que el agente empiece, también responde', () =>
    expect(corre(despachador.jobs['revisar-publicar'].if, {
      etiqueta: 'factory:en-revision', accion: 'ejecutar', needs: { guardia: 'success', 'revisar-agente': 'skipped' }, cancelado: true,
    })).toBe(true));

  test('planificar-publicar publica el plan e implementar-publicar el parche', () => {
    expect(texto(despachador.jobs['planificar-publicar'])).toContain('publicar-plan.ts');
    expect(texto(despachador.jobs['implementar-publicar'])).toContain('publicar-pr.ts');
  });
});

describe('revisar-agente', () => {
  const t = despachador.jobs['revisar-agente'];
  const con = (resto: Contexto) => corre(t.if, { etiqueta: 'factory:en-revision', accion: 'ejecutar', ...resto });

  test('espera a la guardia y al revisor externo', () => expect(necesita(t)).toEqual(['guardia', EXTERNO]));

  // Es consultivo: sin él, la revisión sigue.
  test.each(['success', 'failure', 'cancelled', 'skipped'] as const)('corre aunque el revisor externo acabe en %s', externo =>
    expect(con({ needs: { guardia: 'success', [EXTERNO]: externo } })).toBe(true));
  test.each(['failure', 'cancelled', 'skipped'] as const)('no corre si la guardia acaba en %s', guardia =>
    expect(con({ needs: { guardia, [EXTERNO]: 'skipped' } })).toBe(false));
  test('si una persona cancela el run, no corre', () =>
    expect(con({ needs: { guardia: 'success', [EXTERNO]: 'skipped' }, cancelado: true })).toBe(false));

  // La rama la escribió un agente: no se clona con una acción, no se instala y no se ejecuta nada de ella.
  test('no clona el producto: solo lo prepara el script de la factory', () =>
    expect(t.steps.filter(s => s.uses?.startsWith('actions/checkout@')).map(s => s.with?.path)).toEqual(['.factory-src']));

  test('solo ejecuta los scripts de la factory, y en este orden', () => {
    expect(t.steps.flatMap(s => s.run ?? [])).toEqual([
      'npm ci',
      'npx tsx scripts/cli/preparar-agente.ts',
      'npx tsx scripts/cli/preparar-revision.ts --issue "$ISSUE" --producto "$GITHUB_WORKSPACE/producto" --tarea "$RUNNER_TEMP/tarea/tarea.json" --externo "$RUNNER_TEMP/externo/externo.json"',
      'npx tsx scripts/cli/ejecutar-rol.ts revisor --tarea "$RUNNER_TEMP/tarea/tarea.json" --producto "$GITHUB_WORKSPACE/producto" --salida "$RUNNER_TEMP/revision"',
    ]);
    for (const s of t.steps.filter(x => x.run)) expect(s['working-directory']).toBe('.factory-src');
    expect(t.steps.find(s => s.id === 'revision')!.run).toContain('preparar-revision.ts');
  });

  test('solo usa acciones conocidas', () =>
    expect(t.steps.flatMap(s => s.uses?.split('@')[0] ?? [])).toEqual([
      'actions/checkout', 'actions/setup-node', 'actions/download-artifact', 'actions/download-artifact', 'actions/upload-artifact',
    ]));

  test('no tiene nada más: ni entorno, ni servicios, ni contenedor', () =>
    expect(Object.keys(t).toSorted()).toEqual(['concurrency', 'if', 'needs', 'outputs', 'permissions', 'runs-on', 'steps', 'timeout-minutes']));

  test('lo que dejó el revisor externo es opcional', () => {
    const bajada = t.steps.filter(s => s.uses?.startsWith('actions/download-artifact@'))[1];
    expect(bajada).toMatchObject({ 'continue-on-error': true, with: { name: 'externo', path: '${{ runner.temp }}/externo' } });
    expect(bajada.if).toBe("needs.revisar-externo.result == 'success'");
  });

  // Al relanzar puede quedar el artefacto de otro intento: se dice que lo hubo solo si el agente lo leyó.
  test('quien publica solo usa el revisor externo que leyó el agente', () => {
    expect(t.outputs?.externo).toBe('${{ needs.revisar-externo.result }}');
    const bajada = despachador.jobs['revisar-publicar'].steps.filter(s => s.uses?.startsWith('actions/download-artifact@'))[1];
    expect(bajada.if).toBe("needs.revisar-agente.outputs.externo == 'success'");
    expect(bajada).toMatchObject({ 'continue-on-error': true, with: { name: 'externo', path: '${{ runner.temp }}/externo' } });
  });
});

describe('revisar-externo', () => {
  const t = despachador.jobs[EXTERNO];
  const con = (externo: string, resto: Contexto = {}) =>
    corre(t.if, { etiqueta: 'factory:en-revision', accion: 'ejecutar', needs: { guardia: 'success' }, externo, ...resto });

  // Con `revisorExterno: "ninguno"`, la guardia dice que no hay.
  test.each([['true', true], ['false', false], ['', false]])('si la guardia dice externo=%j, corre: %s', (externo, esperado) => expect(con(externo)).toBe(esperado));
  test.each(ESTADOS)('con %s solo corre si es en-revision', etiqueta => expect(con('true', { etiqueta })).toBe(etiqueta === 'factory:en-revision'));
  test.each(['ignorar', 'bloquear', 'esperar', ''])('si la guardia decide %j no corre', accion => expect(con('true', { accion })).toBe(false));
  test('si la guardia falla, no corre', () => expect(con('true', { needs: { guardia: 'failure' } })).toBe(false));

  test('no recibe el token de Claude, ni clona ni ejecuta nada del producto', () => {
    expect(texto(t)).not.toMatch(/CLAUDE_CODE|ejecutar-rol|preparar-agente|producto|\.deps/);
    expect(t.steps.flatMap(s => s.run ?? [])).toEqual([
      'npm ci', 'npx tsx scripts/cli/revisor-externo.ts --issue "$ISSUE" --salida "$RUNNER_TEMP/externo/externo.json"',
    ]);
  });

  test('su token solo puede pedir la revisión', () => {
    const token = t.steps.find(s => s.uses?.startsWith('actions/create-github-app-token@'))!;
    expect(Object.entries(token.with!).filter(([k]) => k.startsWith('permission-'))).toEqual([['permission-contents', 'read'], ['permission-pull-requests', 'write']]);
  });

  test('solo sube lo suyo', () =>
    expect(t.steps.at(-1)!.with).toEqual({ name: 'externo', path: '${{ runner.temp }}/externo', 'retention-days': 1, overwrite: true }));
});

describe('crear-tareas', () => {
  const t = despachador.jobs[CREAR];
  const etiqueta = 'factory:plan-aprobado';
  const con = (resto: Contexto = {}) => corre(t.if, { etiqueta, accion: 'ejecutar', needs: { guardia: 'success' }, ...resto });

  test('solo espera a la guardia', () => expect(necesita(t)).toEqual(['guardia']));

  test.each(ESTADOS)('con %s solo corre si es plan-aprobado', e => expect(con({ etiqueta: e })).toBe(e === etiqueta));
  test.each(['ignorar', 'bloquear', 'esperar', ''])('si la guardia decide %j no corre', accion => expect(con({ accion })).toBe(false));

  // La especificación no puede quedarse en plan-aprobado sin respuesta.
  test.each(['failure', 'cancelled'] as const)('corre aunque la guardia acabe en %s después de decidir', guardia =>
    expect(con({ needs: { guardia } })).toBe(true));
  test('si la guardia falla antes de decidir, no corre', () => expect(con({ needs: { guardia: 'failure' }, accion: '' })).toBe(false));
  test('si una persona cancela el run, no corre', () => expect(con({ cancelado: true })).toBe(false));

  // Determinista: ni agente, ni cupo, ni código del producto.
  test('no recibe el token de Claude ni ejecuta ningún agente', () =>
    expect(texto(t)).not.toMatch(/CLAUDE_CODE|ejecutar-rol|preparar-agente|download-artifact|GITHUB_TOKEN|github\.token/));

  test('no clona, instala ni ejecuta nada del producto', () => {
    const clones = t.steps.filter(s => s.uses?.startsWith('actions/checkout@'));
    expect(clones.map(s => [s.with?.repository, s.with?.path])).toEqual([['jordin-garcia/software-factory', '.factory-src']]);
    expect(t.steps.flatMap(s => s.run ?? [])).toEqual([
      'npm ci', 'npx tsx scripts/cli/crear-tareas.ts --issue "$ISSUE" --etiqueta "$ETIQUETA" --resumen "$RUNNER_TEMP/resumen.json"',
    ]);
    expect(t.steps.filter(s => s.run && s['working-directory'] !== '.factory-src')).toEqual([]);
    expect(t.steps.flatMap(s => s.uses?.split('@')[0] ?? [])).toEqual([
      'actions/checkout', 'actions/setup-node', 'actions/create-github-app-token', 'actions/upload-artifact',
    ]);
  });

  test('su token solo puede escribir en issues, y solo lo recibe el paso que crea las tareas', () => {
    const tokens = t.steps.filter(s => s.uses?.startsWith('actions/create-github-app-token@'));
    expect(tokens.map(s => s.with)).toEqual([{
      'client-id': '${{ inputs.app_client_id }}', 'private-key': '${{ secrets.FACTORY_APP_PRIVATE_KEY }}', 'permission-issues': 'write',
    }]);
    expect(t.env).toBeUndefined();
    const pasos = t.steps.filter(s => s.env);
    expect(pasos.map(s => s.env)).toEqual([{
      GH_TOKEN: '${{ steps.token.outputs.token }}', FACTORY_APP_LOGIN: '${{ inputs.app_login }}',
      ISSUE: '${{ needs.guardia.outputs.issue }}', ETIQUETA: '${{ github.event.label.name }}',
    }]);
    expect(pasos[0].run).toContain('crear-tareas.ts');
  });

  test('no tiene nada más: ni entorno, ni permisos propios, ni valores por defecto', () =>
    expect(Object.keys(t).toSorted()).toEqual(['concurrency', 'if', 'needs', 'runs-on', 'steps', 'timeout-minutes']));

  // Dos a la vez podrían crear las mismas tareas. No comparte cola con los agentes: un tercer trabajo podría cancelarlo.
  test('espera su turno por issue, sin cancelar al que está en curso', () =>
    expect(t.concurrency).toEqual({ group: 'factory-crear-tareas-${{ github.repository }}-${{ github.event.issue.number }}', 'cancel-in-progress': false }));

  test('sube siempre el resumen, también si falló', () => {
    const paso = t.steps.at(-1)!;
    expect(paso.if).toBe('always()');
    expect(paso.with).toEqual({ name: 'resumen', path: '${{ runner.temp }}/resumen.json', 'retention-days': 1, overwrite: true });
    expect(t['continue-on-error']).toBeUndefined();
    for (const s of t.steps) expect(s['continue-on-error']).toBeUndefined();
  });
});

// Crear una tarea pone esta etiqueta y dispara el despachador: no puede lanzar nada.
test.each(['factory:pendiente', 'factory:en-curso'])('%s no lanza ningún trabajo después de la guardia', etiqueta => {
  for (const [nombre, t] of trabajos) {
    if (nombre === 'guardia' || nombre === 'registrar') continue;
    const needs = Object.fromEntries(necesita(t).map(n => [n, n === 'guardia' ? 'success' : 'skipped'] as [string, Resultado]));
    expect(corre(t.if, { etiqueta, accion: 'ejecutar', needs })).toBe(false);
  }
});

describe('puerta', () => {
  const t = despachador.jobs[PUERTA];
  const con = (evento: string, cambio: Record<string, unknown> = {}) => corre(t.if, { evento, datos: { ...DATOS_PUERTA[evento], ...cambio } });
  const deRama = (ref: string) => ({ pull_request: { head: { ...PR.head, ref } } });

  test('no espera a ningún trabajo: ni a la guardia ni a un agente', () => expect(necesita(t)).toEqual([]));

  describe.each(['pull_request', 'pull_request_review'])('%s', evento => {
    test.each(['factory/tarea-7', 'factory/despachador-0a1b2c3'])('responde a la rama %s', ref => expect(con(evento, deRama(ref))).toBe(true));
    test.each(['main', 'arreglo', 'x/factory/tarea-7', 'factory/claude-code-2.1.332', 'factory/tarea', ''])('no responde a la rama %j', ref => expect(con(evento, deRama(ref))).toBe(false));
    test.each(['x/b', ''])('no responde a un PR del repositorio %j', full_name =>
      expect(con(evento, { pull_request: { head: { ...PR.head, repo: { full_name } } } })).toBe(false));
    test('ni al de un fork que ya no existe', () => expect(con(evento, { pull_request: { head: { ...PR.head, repo: null } } })).toBe(false));
  });

  // Lo que pasa al cerrarse es de la Tarea 17.
  test.each([['opened', true], ['reopened', true], ['synchronize', true], ['closed', false]])('un PR %s: %s', (action, esperado) =>
    expect(con('pull_request', { action })).toBe(esperado));
  test('un PR editado, solo si cambió de base', () => {
    expect(con('pull_request', { action: 'edited', changes: { base: { ref: { from: 'otra' } } } })).toBe(true);
    expect(con('pull_request', { action: 'edited', changes: { title: { from: 'x' } } })).toBe(false);
  });
  test.each(['submitted', 'dismissed'])('una revisión %s: sí', action => expect(con('pull_request_review', { action })).toBe(true));
  // GitHub lo bloquea por defecto en los repositorios públicos: un factory.yml que aún lo escuche no tiene que lanzar la puerta dos veces.
  test.each(['opened', 'synchronize', 'edited'])('pull_request_target %s ya no la lanza', action =>
    expect(con('pull_request_target', { action, pull_request: PR, changes: { base: { ref: { from: 'otra' } } } })).toBe(false));

  describe('workflow_run', () => {
    const run = (cambio: object) => con('workflow_run', { workflow_run: { ...RUN, ...cambio } });
    test.each(['factory/tarea-7', 'factory/despachador-0a1b2c3'])('responde a la rama %s', head_branch => expect(run({ head_branch })).toBe(true));
    test.each(['main', 'x/factory/tarea-7', null])('no responde a la rama %j', head_branch => expect(run({ head_branch })).toBe(false));
    test('no responde a un fork', () => expect(run({ head_repository: { full_name: 'x/b' } })).toBe(false));
    // La lista de PR del run puede venir vacía: no se usa.
    test('no depende de que el run diga de qué PR es', () => expect(run({ pull_requests: [] })).toBe(true));
    test('el ci de un push no es de un PR', () => expect(run({ event: 'push' })).toBe(false));
  });

  test.each([['factory/revisor', true], ['factory/otro', false], ['ci', false], ['', false]])('un estado de commit %j: %s', (context, esperado) =>
    expect(con('status', { context })).toBe(esperado));

  // Ni una etiqueta ni lo que la propia puerta publica (check_run) la lanzan: no puede llamarse a sí misma.
  test('ninguna etiqueta la lanza', () => {
    for (const etiqueta of ESTADOS) expect(corre(t.if, { etiqueta, accion: 'ejecutar' })).toBe(false);
  });
  test('el factory.yml de los proyectos no escucha los checks que publica', () =>
    expect(Object.keys((parse(readFileSync('plantillas/web-estatica/.github/workflows/factory.yml', 'utf8')) as { on: object }).on)
      .filter(e => e.startsWith('check_'))).toEqual([]));

  // Un checkout de la rama ejecutaría, con secretos, lo que escribió otro: un agente o, en el PR de un fork, cualquiera.
  test('no clona, instala ni ejecuta nada del PR: solo la factory, en el commit fijado', () => {
    const clones = t.steps.filter(s => s.uses?.startsWith('actions/checkout@'));
    expect(clones.map(s => s.with)).toEqual([{
      repository: 'jordin-garcia/software-factory', ref: '${{ inputs.version_factory }}', path: '.factory-src', 'persist-credentials': false,
    }]);
    expect(t.steps.flatMap(s => s.run ?? [])).toEqual(['npm ci', 'npx tsx scripts/cli/puerta.ts --sha "$SHA" --anterior "$ANTERIOR" --resumen "$RUNNER_TEMP/resumen.json"']);
    for (const s of t.steps.filter(x => x.run)) expect(s['working-directory']).toBe('.factory-src');
    expect(t.steps.flatMap(s => s.uses?.split('@')[0] ?? [])).toEqual([
      'actions/checkout', 'actions/setup-node', 'actions/create-github-app-token', 'actions/upload-artifact',
    ]);
  });

  test('ningún trabajo que reciba la clave de la aplicación clona la rama de un PR', () => {
    for (const [, trabajo] of trabajos.filter(([, x]) => texto(x).includes('FACTORY_APP_PRIVATE_KEY'))) {
      for (const s of trabajo.steps.filter(x => x.uses?.startsWith('actions/checkout@'))) {
        expect(s.with).toMatchObject({ repository: 'jordin-garcia/software-factory', ref: '${{ inputs.version_factory }}' });
      }
      expect(JSON.stringify(trabajo.steps.map(s => [s.run, s.with]))).not.toMatch(/head\.(ref|sha)|head_branch|head_sha|refs\/pull|git (clone|fetch|checkout)|gh pr checkout/);
    }
  });

  test('no recibe el token de Claude ni usa el de Actions', () =>
    expect(texto(t)).not.toMatch(/CLAUDE_CODE|ejecutar-rol|preparar-agente|download-artifact|GITHUB_TOKEN|github\.token|secrets\.(?!FACTORY_APP_PRIVATE_KEY)/));

  // Publicar checks y pasar la tarea a cambios pedidos. No puede escribir código, aprobar un PR ni fusionarlo.
  test('su token tiene solo lo suyo, y solo lo recibe el paso de la puerta', () => {
    const tokens = t.steps.filter(s => s.uses?.startsWith('actions/create-github-app-token@'));
    expect(tokens.map(s => s.with)).toEqual([{
      'client-id': '${{ inputs.app_client_id }}', 'private-key': '${{ secrets.FACTORY_APP_PRIVATE_KEY }}',
      'permission-checks': 'write', 'permission-contents': 'read', 'permission-issues': 'write', 'permission-metadata': 'read',
      'permission-pull-requests': 'read', 'permission-statuses': 'read',
    }]);
    expect(tokens[0].id).toBe('token');
    expect(t.env).toBeUndefined();
    const pasos = t.steps.filter(s => s.env);
    expect(pasos.map(s => s.env)).toEqual([{
      GH_TOKEN: '${{ steps.token.outputs.token }}', FACTORY_APP_LOGIN: '${{ inputs.app_login }}', FACTORY_APP_ID: '${{ inputs.app_id }}',
      FACTORY_APROBACION_DELEGADA: '${{ inputs.aprobacion_delegada }}',
      SHA: '${{ github.event.pull_request.head.sha || github.event.workflow_run.head_sha || github.event.sha }}',
      ANTERIOR: "${{ github.event.action == 'synchronize' && github.event.before || '' }}",
    }]);
    expect(pasos[0].run).toContain('puerta.ts');
    expect(pasos[0].id).toBe('puerta');
  });

  // Dos a la vez sobre el mismo commit podrían publicar un success después de un pendiente. Y cancelar la que está en curso podría
  // dejarla entre dos escrituras: la que llega espera, y lee cómo está todo entonces.
  test('espera su turno por commit, sin cancelar a la que está en curso', () =>
    expect(t.concurrency).toEqual({
      group: 'factory-puerta-${{ github.repository }}-${{ github.event.pull_request.head.sha || github.event.workflow_run.head_sha || github.event.sha }}',
      'cancel-in-progress': false,
    }));

  test('solo sube el resumen si hay algo que registrar', () => {
    const paso = t.steps.at(-1)!;
    expect(paso.with).toEqual({ name: 'resumen', path: '${{ runner.temp }}/resumen.json', 'retention-days': 1, overwrite: true });
    expect(paso.if).toBe("steps.puerta.outputs.registrar == 'true'");
    expect(t.outputs).toEqual({ registrar: '${{ steps.puerta.outputs.registrar }}' });
  });

  test('si falla, se ve que falló', () => {
    expect(t['continue-on-error']).toBeUndefined();
    for (const s of t.steps) expect(s['continue-on-error']).toBeUndefined();
  });

  test('no tiene nada más', () => expect(Object.keys(t).toSorted()).toEqual(['concurrency', 'if', 'outputs', 'runs-on', 'steps', 'timeout-minutes']));
});

describe('post-merge', () => {
  const t = despachador.jobs[POST_MERGE];
  const con = (cambio: Record<string, unknown> = {}, pr: Record<string, unknown> = {}, evento = 'pull_request') =>
    corre(t.if, { evento, datos: { ...FUSION, ...cambio, pull_request: { ...FUSION.pull_request, ...pr } } });

  test('responde al cierre de un PR de tarea fusionado en main', () => expect(con()).toBe(true));
  test('no espera a ningún trabajo', () => expect(necesita(t)).toEqual([]));
  test.each(['opened', 'reopened', 'synchronize', 'edited'])('no responde a %s', action => expect(con({ action })).toBe(false));
  test('un PR cerrado sin fusionar no se verifica', () => {
    expect(con({}, { merged: false })).toBe(false);
    expect(con({}, { merged: null })).toBe(false);
  });
  test.each(['factory/despachador-0a1b2c3', 'main', 'x/factory/tarea-7', 'arreglo', ''])('no responde a la rama %j', ref =>
    expect(con({}, { head: { ...PR.head, ref } })).toBe(false));
  test('no responde a un PR hacia otra rama', () => expect(con({}, { base: { ref: 'otra' } })).toBe(false));
  test.each(['x/b', ''])('no responde a un PR del repositorio %j', full_name =>
    expect(con({}, { head: { ...PR.head, repo: { full_name } } })).toBe(false));
  test('ni al de un fork que ya no existe', () => expect(con({}, { head: { ...PR.head, repo: null } })).toBe(false));
  test.each(['pull_request_review', 'pull_request_target', 'issues', 'workflow_run', 'status', 'push'])('con el evento %s, no', evento =>
    expect(con({}, {}, evento)).toBe(false));
  test('ninguna etiqueta la lanza', () => {
    for (const etiqueta of ESTADOS) expect(corre(t.if, { etiqueta, accion: 'ejecutar' })).toBe(false);
  });

  // Como la puerta: corre con la clave de la aplicación y no puede ejecutar nada de lo que se fusionó.
  test('no clona, instala ni ejecuta nada del producto: solo la factory, en el commit fijado', () => {
    expect(t.steps.filter(s => s.uses?.startsWith('actions/checkout@')).map(s => s.with)).toEqual([{
      repository: 'jordin-garcia/software-factory', ref: '${{ inputs.version_factory }}', path: '.factory-src', 'persist-credentials': false,
    }]);
    expect(t.steps.flatMap(s => s.run ?? [])).toEqual(['npm ci', 'npx tsx scripts/cli/post-merge.ts --pr "$PR" --resumen "$RUNNER_TEMP/resumen.json"']);
    for (const s of t.steps.filter(x => x.run)) expect(s['working-directory']).toBe('.factory-src');
    expect(t.steps.flatMap(s => s.uses?.split('@')[0] ?? [])).toEqual([
      'actions/checkout', 'actions/setup-node', 'actions/create-github-app-token', 'actions/upload-artifact',
    ]);
  });

  test('no recibe el token de Claude ni usa el de Actions', () =>
    expect(texto(t)).not.toMatch(/CLAUDE_CODE|ejecutar-rol|preparar-agente|download-artifact|GITHUB_TOKEN|github\.token|secrets\.(?!FACTORY_APP_PRIVATE_KEY)/));

  // Lee los runs del commit de main y escribe en issues. No puede escribir código, publicar checks ni tocar un PR.
  test('su token tiene solo lo suyo, y solo lo recibe el paso que verifica', () => {
    const tokens = t.steps.filter(s => s.uses?.startsWith('actions/create-github-app-token@'));
    expect(tokens.map(s => s.with)).toEqual([{
      'client-id': '${{ inputs.app_client_id }}', 'private-key': '${{ secrets.FACTORY_APP_PRIVATE_KEY }}',
      'permission-actions': 'read', 'permission-contents': 'read', 'permission-issues': 'write', 'permission-metadata': 'read',
      'permission-pull-requests': 'read',
    }]);
    expect(tokens[0].id).toBe('token');
    expect(t.env).toBeUndefined();
    const pasos = t.steps.filter(s => s.env);
    expect(pasos.map(s => s.env)).toEqual([{
      GH_TOKEN: '${{ steps.token.outputs.token }}', FACTORY_APP_LOGIN: '${{ inputs.app_login }}', PR: '${{ github.event.pull_request.number }}',
    }]);
    expect(pasos[0].id).toBe('verificar');
  });

  // Espera hasta 15 minutos al CI y al despliegue de main.
  test('le da tiempo a esperar', () => expect(t['timeout-minutes']).toBeGreaterThanOrEqual(20));

  test('uno por PR, sin cancelar al que está en curso', () =>
    expect(t.concurrency).toEqual({ group: 'factory-post-merge-${{ github.repository }}-${{ github.event.pull_request.number }}', 'cancel-in-progress': false }));

  test('sube el resumen si hay algo que registrar, también si falló', () => {
    const paso = t.steps.at(-1)!;
    expect(paso.with).toEqual({ name: 'resumen', path: '${{ runner.temp }}/resumen.json', 'retention-days': 1, overwrite: true });
    expect(paso.if).toBe("always() && steps.verificar.outputs.registrar == 'true'");
    expect(t.outputs).toEqual({ registrar: '${{ steps.verificar.outputs.registrar }}' });
  });

  test('si falla, se ve que falló', () => {
    expect(t['continue-on-error']).toBeUndefined();
    for (const s of t.steps) expect(s['continue-on-error']).toBeUndefined();
  });

  test('no tiene nada más', () => expect(Object.keys(t).toSorted()).toEqual(['concurrency', 'if', 'outputs', 'runs-on', 'steps', 'timeout-minutes']));

  test('el factory.yml de la plantilla escucha el cierre de los PR', () =>
    expect((parse(readFileSync('plantillas/web-estatica/.github/workflows/factory.yml', 'utf8')) as { on: { pull_request: { types: string[] } } })
      .on.pull_request.types).toContain('closed'));
});

describe('reconciliar', () => {
  const t = despachador.jobs[RECONCILIAR];
  const evento = (e: string) => corre(t.if, { evento: e });

  test('solo corre a la hora programada o lanzado a mano', () => {
    expect(evento('schedule')).toBe(true);
    expect(evento('workflow_dispatch')).toBe(true);
    for (const e of ['issues', 'pull_request', 'pull_request_target', 'pull_request_review', 'workflow_run', 'status', 'push', 'repository_dispatch', 'workflow_call']) expect(evento(e)).toBe(false);
  });
  test('no espera a ningún trabajo', () => expect(necesita(t)).toEqual([]));
  test('ninguna etiqueta la lanza', () => {
    for (const etiqueta of ESTADOS) expect(corre(t.if, { etiqueta, accion: 'ejecutar' })).toBe(false);
  });

  test('no clona, instala ni ejecuta nada del producto: solo la factory, en el commit fijado', () => {
    expect(t.steps.filter(s => s.uses?.startsWith('actions/checkout@')).map(s => s.with)).toEqual([{
      repository: 'jordin-garcia/software-factory', ref: '${{ inputs.version_factory }}', path: '.factory-src', 'persist-credentials': false,
    }]);
    expect(t.steps.flatMap(s => s.run ?? [])).toEqual(['npm ci', 'npx tsx scripts/cli/reconciliar.ts --resumen "$RUNNER_TEMP/resumen.json"']);
    for (const s of t.steps.filter(x => x.run)) expect(s['working-directory']).toBe('.factory-src');
    expect(t.steps.flatMap(s => s.uses?.split('@')[0] ?? [])).toEqual([
      'actions/checkout', 'actions/setup-node', 'actions/create-github-app-token', 'actions/upload-artifact',
    ]);
  });

  test('no recibe el token de Claude ni usa el de Actions', () =>
    expect(texto(t)).not.toMatch(/CLAUDE_CODE|ejecutar-rol|preparar-agente|download-artifact|GITHUB_TOKEN|github\.token|secrets\.(?!FACTORY_APP_PRIVATE_KEY)/));

  // Cambia etiquetas y comenta; lee PR, el CI de main y la configuración. No puede escribir código, publicar checks ni tocar un PR.
  test('su token tiene solo lo suyo, y solo lo recibe el paso que reconcilia', () => {
    const tokens = t.steps.filter(s => s.uses?.startsWith('actions/create-github-app-token@'));
    expect(tokens.map(s => s.with)).toEqual([{
      'client-id': '${{ inputs.app_client_id }}', 'private-key': '${{ secrets.FACTORY_APP_PRIVATE_KEY }}',
      'permission-actions': 'read', 'permission-contents': 'read', 'permission-issues': 'write', 'permission-metadata': 'read',
      'permission-pull-requests': 'read',
    }]);
    expect(tokens[0].id).toBe('token');
    expect(t.env).toBeUndefined();
    const pasos = t.steps.filter(s => s.env);
    expect(pasos.map(s => s.env)).toEqual([{
      GH_TOKEN: '${{ steps.token.outputs.token }}', FACTORY_APP_LOGIN: '${{ inputs.app_login }}', FACTORY_ACTIVA: '${{ inputs.activa }}',
      FACTORY_HORARIO: '${{ inputs.horario }}', FACTORY_ZONA_HORARIA: '${{ inputs.zona_horaria }}',
    }]);
    expect(pasos[0].id).toBe('reconciliar');
  });

  // Puede verificar una tarea, que espera hasta 15 minutos.
  test('le da tiempo a verificar', () => expect(t['timeout-minutes']).toBeGreaterThanOrEqual(25));

  test('una por proyecto, sin cancelar a la que está en curso', () =>
    expect(t.concurrency).toEqual({ group: 'factory-reconciliar-${{ github.repository }}', 'cancel-in-progress': false }));

  test('sube el resumen si hay algo que registrar, también si falló', () => {
    const paso = t.steps.at(-1)!;
    expect(paso.with).toEqual({ name: 'resumen', path: '${{ runner.temp }}/resumen.json', 'retention-days': 1, overwrite: true });
    expect(paso.if).toBe("always() && steps.reconciliar.outputs.registrar == 'true'");
    expect(t.outputs).toEqual({ registrar: '${{ steps.reconciliar.outputs.registrar }}', cabezas: '${{ steps.reconciliar.outputs.cabezas }}' });
  });

  test('si falla, se ve que falló', () => {
    expect(t['continue-on-error']).toBeUndefined();
    for (const s of t.steps) expect(s['continue-on-error']).toBeUndefined();
  });

  test('no tiene nada más', () => expect(Object.keys(t).toSorted()).toEqual(['concurrency', 'if', 'outputs', 'runs-on', 'steps', 'timeout-minutes']));

  test('el factory.yml de la plantilla escucha la hora programada y se puede lanzar a mano', () =>
    expect(Object.keys((parse(readFileSync('plantillas/web-estatica/.github/workflows/factory.yml', 'utf8')) as { on: object }).on))
      .toEqual(expect.arrayContaining(['schedule', 'workflow_dispatch'])));
});

describe('reconciliar-puerta', () => {
  const t = despachador.jobs[RECONCILIAR_PUERTA] as Trabajo & { strategy?: { 'fail-fast': boolean; matrix: Record<string, string> } };
  const puerta = despachador.jobs[PUERTA];
  const con = (reconciliar: Resultado, cabezas: string, resto: Contexto = {}) =>
    corre(t.if, { evento: 'schedule', needs: { [RECONCILIAR]: reconciliar }, cabezas, ...resto });

  test('espera a la reconciliación', () => expect(necesita(t)).toEqual([RECONCILIAR]));
  test('corre si hay alguna cabeza, también si la reconciliación falló con otro issue', () => {
    expect(con('success', '["abc"]')).toBe(true);
    expect(con('failure', '["abc"]')).toBe(true);
  });
  test('sin cabezas, o si se canceló, no', () => {
    expect(con('success', '[]')).toBe(false);
    expect(con('success', '')).toBe(false);
    expect(con('skipped', '')).toBe(false);
    expect(con('cancelled', '["abc"]', { cancelado: true })).toBe(false);
  });
  test('solo a la hora programada o lanzada a mano', () => {
    expect(con('success', '["abc"]', { evento: 'workflow_dispatch' })).toBe(true);
    for (const evento of ['issues', 'pull_request', 'pull_request_review', 'workflow_run', 'status', 'push'])
      expect(con('success', '["abc"]', { evento })).toBe(false);
  });

  test('una vuelta de la puerta por cabeza, y una que falla no para a las demás', () =>
    expect(t.strategy).toEqual({ 'fail-fast': false, matrix: { sha: '${{ fromJSON(needs.reconciliar.outputs.cabezas) }}' } }));

  // Dos a la vez sobre el mismo commit podrían publicar un success después de un pendiente: el mismo grupo que la de los eventos.
  test('comparte el turno por commit con la puerta de los eventos', () => {
    expect(t.concurrency).toEqual({ group: 'factory-puerta-${{ github.repository }}-${{ matrix.sha }}', 'cancel-in-progress': false });
    expect(puerta.concurrency!.group.startsWith('factory-puerta-${{ github.repository }}-')).toBe(true);
  });

  test('no clona, instala ni ejecuta nada del PR: solo la factory, en el commit fijado', () => {
    expect(t.steps.filter(s => s.uses?.startsWith('actions/checkout@')).map(s => s.with)).toEqual([{
      repository: 'jordin-garcia/software-factory', ref: '${{ inputs.version_factory }}', path: '.factory-src', 'persist-credentials': false,
    }]);
    expect(t.steps.flatMap(s => s.run ?? [])).toEqual([
      'npm ci', 'npx tsx scripts/cli/puerta.ts --sha "$SHA" --resumen "$RUNNER_TEMP/resumen.json"',
      'npx tsx scripts/cli/registrar.ts --resumen "$RUNNER_TEMP/resumen.json"',
    ]);
    for (const s of t.steps.filter(x => x.run)) expect(s['working-directory']).toBe('.factory-src');
    expect(t.steps.flatMap(s => s.uses?.split('@')[0] ?? [])).toEqual([
      'actions/checkout', 'actions/setup-node', 'actions/create-github-app-token', 'actions/create-github-app-token',
    ]);
  });

  test('no recibe el token de Claude ni usa el de Actions', () =>
    expect(texto(t)).not.toMatch(/CLAUDE_CODE|ejecutar-rol|preparar-agente|artifact|GITHUB_TOKEN|github\.token|secrets\.(?!FACTORY_APP_PRIVATE_KEY)/));

  // La puerta, con el token de la puerta; el registro, con uno que solo escribe contenido, y solo si hay algo que registrar.
  test('cada paso recibe solo su token', () => {
    const tokens = t.steps.filter(s => s.uses?.startsWith('actions/create-github-app-token@'));
    const deLaPuerta = puerta.steps.find(s => s.uses?.startsWith('actions/create-github-app-token@'))!;
    expect(tokens.map(s => [s.id, s.if, s.with])).toEqual([
      ['token', undefined, deLaPuerta.with],
      ['token-datos', "steps.puerta.outputs.registrar == 'true'", {
        'client-id': '${{ inputs.app_client_id }}', 'private-key': '${{ secrets.FACTORY_APP_PRIVATE_KEY }}', 'permission-contents': 'write',
      }],
    ]);
    expect(t.env).toBeUndefined();
    const pasos = t.steps.filter(s => s.env);
    expect(pasos.map(s => [s.id, s.if, s.env])).toEqual([
      ['puerta', undefined, {
        GH_TOKEN: '${{ steps.token.outputs.token }}', FACTORY_APP_LOGIN: '${{ inputs.app_login }}', FACTORY_APP_ID: '${{ inputs.app_id }}',
        FACTORY_APROBACION_DELEGADA: '${{ inputs.aprobacion_delegada }}', SHA: '${{ matrix.sha }}',
      }],
      [undefined, "steps.puerta.outputs.registrar == 'true'", { GH_TOKEN: '${{ steps.token-datos.outputs.token }}' }],
    ]);
    // El token que escribe contenido se pide después de la puerta: ella no lo ve.
    expect(t.steps.findIndex(s => s.id === 'token-datos')).toBeGreaterThan(t.steps.findIndex(s => s.id === 'puerta'));
  });

  test('tiene límite de tiempo, como la puerta', () => expect(t['timeout-minutes']).toBe(puerta['timeout-minutes']));

  test('si falla, se ve que falló', () => {
    expect(t['continue-on-error']).toBeUndefined();
    for (const s of t.steps) expect(s['continue-on-error']).toBeUndefined();
  });

  test('no tiene nada más', () => expect(Object.keys(t).toSorted()).toEqual(['concurrency', 'if', 'needs', 'runs-on', 'steps', 'strategy', 'timeout-minutes']));
});

describe('quién publica', () => {
  test('son los que suben un resumen, y nadie más', () =>
    expect(trabajos.filter(([, t]) => t.steps.some(s => s.with?.name === 'resumen' && s.uses?.includes('upload-artifact'))).map(([n]) => n).toSorted())
      .toEqual(PUBLICACIONES.toSorted()));

  test('cada etiqueta lanza como mucho uno, y nunca la puerta', () => {
    for (const etiqueta of ESTADOS) {
      const corren = PUBLICACIONES.filter(n => corre(despachador.jobs[n].if, {
        etiqueta, accion: 'ejecutar', needs: Object.fromEntries(necesita(despachador.jobs[n]).map(x => [x, 'success'] as [string, Resultado])),
      }));
      expect(corren.length).toBeLessThanOrEqual(1);
      expect(corren).not.toContain(PUERTA);
    }
  });
});

describe('registrar', () => {
  const t = despachador.jobs.registrar;
  const publicaciones = PUBLICACIONES;
  const con = (resultados: Record<string, Resultado>, resto: Contexto = {}) =>
    corre(t.if, { needs: { ...Object.fromEntries(publicaciones.map(n => [n, 'skipped' as const])), ...resultados }, ...resto });

  test('espera a todos los trabajos de publicación', () => expect(necesita(t).toSorted()).toEqual(publicaciones.toSorted()));

  // La puerta corre muchas veces por PR: la rama de datos no puede llenarse de entradas iguales.
  test.each(['success', 'failure', 'cancelled'] as const)('de la puerta, acabe en %s, solo registra lo que ella dice', resultado => {
    expect(con({ [PUERTA]: resultado }, { registrar: { [PUERTA]: 'true' } })).toBe(true);
    for (const registrar of ['false', '']) expect(con({ [PUERTA]: resultado }, { registrar: { [PUERTA]: registrar } })).toBe(false);
  });

  test.each(['success', 'failure'] as const)('de la reconciliación, acabe en %s, solo registra lo que ella dice', resultado => {
    expect(con({ [RECONCILIAR]: resultado }, { registrar: { [RECONCILIAR]: 'true' } })).toBe(true);
    for (const registrar of ['false', '']) expect(con({ [RECONCILIAR]: resultado }, { registrar: { [RECONCILIAR]: registrar } })).toBe(false);
  });

  test.each(['success', 'failure'] as const)('de post-merge, acabe en %s, solo registra lo que él dice', resultado => {
    expect(con({ [POST_MERGE]: resultado }, { registrar: { [POST_MERGE]: 'true' } })).toBe(true);
    for (const registrar of ['false', '']) expect(con({ [POST_MERGE]: resultado }, { registrar: { [POST_MERGE]: registrar } })).toBe(false);
  });

  test.each(DE_ISSUES)('registra lo que publicó %s, también si falló', n => {
    expect(con({ [n]: 'success' })).toBe(true);
    expect(con({ [n]: 'failure' })).toBe(true);
  });

  test('registra el resumen que subió la publicación', () =>
    expect(t.steps.find(s => s.uses?.startsWith('actions/download-artifact@'))!.with).toEqual({ name: 'resumen', path: '${{ runner.temp }}/resumen' }));

  test('si no publicó nadie no hay nada que registrar', () => {
    expect(con({})).toBe(false);
    for (const n of DE_ISSUES) expect(con({ [n]: 'cancelled' })).toBe(false);
  });
});

// Con esa variable, los comandos del agente pueden escribir fuera del proyecto (docs/supuestos.md, Tarea 12).
describe('sandbox', () => {
  const fuentes = ['.github/workflows', 'scripts'].flatMap(d => readdirSync(d, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`.replaceAll('\\', '/')));

  test('mira también las subcarpetas', () =>
    expect(fuentes).toEqual(expect.arrayContaining(['.github/workflows/despachador.yml', 'scripts/cli/ejecutar-rol.ts', 'scripts/lib/revisor-externo/indice.ts'])));

  test.each(fuentes)('%s no activa CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', ruta =>
    expect(readFileSync(ruta, 'utf8')).not.toMatch(/SUBPROCESS_ENV_SCRUB['"]?\s*[:=]/));
});

// Una versión de Claude Code sin revisar podría envenenar la caché que restauran los trabajos con credenciales.
describe('caché', () => {
  test.each(['actualizar-claude-code', 'nuevo-proyecto', 'actualizar-despachador', 'tablero', 'despachador'])('%s no usa la caché de npm', n =>
    expect(readFileSync(`.github/workflows/${n}.yml`, 'utf8')).not.toMatch(/^\s*cache:/m));
});

describe('actualización semanal de Claude Code', () => {
  test('quien prueba la versión nueva no tiene tokens de escritura', () => {
    expect(semanal.permissions).toEqual({ contents: 'read' });
    expect(texto(semanal.jobs.probar)).not.toMatch(/FACTORY_APP_PRIVATE_KEY|create-github-app-token|GH_TOKEN/);
  });

  test('quien propone no tiene el token de Claude', () =>
    expect(texto(semanal.jobs.proponer)).not.toContain('CLAUDE_CODE_OAUTH_TOKEN'));
});
