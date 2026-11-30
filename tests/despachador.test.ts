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
/** Los trabajos que cambian el issue y dejan un resumen. */
const PUBLICACIONES = [...PARES.map(p => p.publicar), CREAR];
const ESTADOS = [...ETIQUETAS.map(e => e.nombre), 'bug'];

type Resultado = 'success' | 'failure' | 'cancelled' | 'skipped';
interface Contexto {
  evento?: string; etiqueta?: string; accion?: string; needs?: Record<string, Resultado>; pasos?: Record<string, Record<string, string>>;
  /** Una persona canceló el run entero. */
  cancelado?: boolean;
  /** La salida `externo` de la guardia. */
  externo?: string;
}

/** Evalúa un `if` de los flujos. Sin función de estado, GitHub añade success(): que no falle ni se salte nada de lo que necesita. */
function corre(condicion: string | undefined, c: Contexto): boolean {
  const needs = Object.fromEntries(Object.entries(c.needs ?? {}).map(([n, result]) => [n, { result, outputs: { accion: c.accion ?? '', externo: c.externo ?? '' } }]));
  const steps = Object.fromEntries(Object.entries(c.pasos ?? {}).map(([n, outputs]) => [n, { outputs }]));
  const github = { event_name: c.evento ?? 'issues', event: { label: { name: c.etiqueta ?? '' } } };
  const js = (condicion ?? 'success()').replace(/\b(needs|steps)\.([\w-]+)/g, '$1["$2"]');
  const exito = Object.values(c.needs ?? {}).every(r => r === 'success');
  const valor = new Function('needs', 'steps', 'github', 'always', 'success', 'cancelled', `return Boolean(${js})`)(
    needs, steps, github, () => true, () => exito, () => c.cancelado ?? false) as boolean;
  return /\b(always|success|failure|cancelled)\(\)/.test(condicion ?? '') ? valor : exito && valor;
}

const necesita = (t: Trabajo) => [t.needs ?? []].flat();

describe('trabajos del despachador', () => {
  test('el flujo solo lee y ningún trabajo lo amplía', () => {
    expect(despachador.permissions).toEqual({ contents: 'read' });
    for (const [, t] of trabajos) expect(t.permissions ?? { contents: 'read' }).toEqual({ contents: 'read' });
  });

  test('están los trabajos del plan', () =>
    expect(Object.keys(despachador.jobs).toSorted()).toEqual(
      [
        'crear-tareas', 'guardia', 'implementar-agente', 'implementar-publicar', 'planificar-agente', 'planificar-publicar', 'registrar',
        'revisar-agente', 'revisar-externo', 'revisar-publicar',
      ]));

  // Publicar factory/revisor dispara el evento status, y comentar o fusionar, otros.
  test.each(['status', 'pull_request_target', 'pull_request_review', 'workflow_run', 'schedule'])('el evento %s no lanza ningún trabajo', evento => {
    expect(corre(despachador.jobs.guardia.if, { evento })).toBe(false);
    for (const [nombre, t] of trabajos.filter(([n]) => n !== 'guardia')) {
      const needs = Object.fromEntries(necesita(t).map(n => [n, 'skipped'] as [string, Resultado]));
      expect([nombre, corre(t.if, { evento, needs })]).toEqual([nombre, false]);
    }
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

describe('quién publica', () => {
  test('son los que suben un resumen, y nadie más', () =>
    expect(trabajos.filter(([, t]) => t.steps.some(s => s.with?.name === 'resumen' && s.uses?.includes('upload-artifact'))).map(([n]) => n).toSorted())
      .toEqual(PUBLICACIONES.toSorted()));

  test('cada evento lanza como mucho uno', () => {
    for (const etiqueta of ESTADOS) {
      const corren = PUBLICACIONES.filter(n => corre(despachador.jobs[n].if, {
        etiqueta, accion: 'ejecutar', needs: Object.fromEntries(necesita(despachador.jobs[n]).map(x => [x, 'success'] as [string, Resultado])),
      }));
      expect(corren.length).toBeLessThanOrEqual(1);
    }
  });
});

describe('registrar', () => {
  const t = despachador.jobs.registrar;
  const publicaciones = PUBLICACIONES;
  const con = (resultados: Record<string, Resultado>) =>
    corre(t.if, { needs: { ...Object.fromEntries(publicaciones.map(n => [n, 'skipped' as const])), ...resultados } });

  test('espera a todos los trabajos de publicación', () => expect(necesita(t).toSorted()).toEqual(publicaciones.toSorted()));

  test.each(publicaciones)('registra lo que publicó %s, también si falló', n => {
    expect(con({ [n]: 'success' })).toBe(true);
    expect(con({ [n]: 'failure' })).toBe(true);
  });

  test('registra el resumen que subió la publicación', () =>
    expect(t.steps.find(s => s.uses?.startsWith('actions/download-artifact@'))!.with).toEqual({ name: 'resumen', path: '${{ runner.temp }}/resumen' }));

  test('si no publicó nadie no hay nada que registrar', () => {
    expect(con({})).toBe(false);
    for (const n of publicaciones) expect(con({ [n]: 'cancelled' })).toBe(false);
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
