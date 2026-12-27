import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import {
  ID_APP_GITHUB_ACTIONS,
  PLANTILLAS,
  type Proyecto,
  actualizarShaDespachador,
  agregarAlRegistro,
  checksObligatorios,
  compararRamas,
  cuerpoIssueInicial,
  entornosDe,
  plantillaFactoryYml,
  proteccionRama,
  reglasDeEntorno,
  rutaFactoryYmlPlantilla,
  validarCuentaCloudflare,
  validarDescripcion,
  validarNombreProyecto,
  validarPlantilla,
  validarSha,
  validarSubdominio,
} from '../scripts/lib/proyecto.js';
import { plantillaDeConfig } from '../scripts/lib/config.js';
import { sentenciasRol } from '../plantillas/web-servidor/.github/despliegue/lib/rol.ts';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

describe('validarNombreProyecto', () => {
  test('acepta minúsculas, dígitos y guiones', () =>
    expect(() => validarNombreProyecto('panel-factory', [])).not.toThrow());

  test.each(['Panel', 'con espacio', '-inicio', 'fin-', 'a'.repeat(61), '', 'con_guion_bajo', 'punto.js'])('rechaza %s', n =>
    expect(() => validarNombreProyecto(n, [])).toThrow());

  test('acepta 60 caracteres', () => expect(() => validarNombreProyecto('a'.repeat(60), [])).not.toThrow());

  test('rechaza un nombre ya registrado', () =>
    expect(() => validarNombreProyecto('panel', [{ nombre: 'panel' } as Proyecto])).toThrow(/ya existe/));
});

describe('las plantillas', () => {
  test('web-servidor añade dos checks y web-estatica conserva los suyos', () => {
    expect(checksObligatorios('web-estatica')).toEqual(
      ['tipos', 'lint', 'tests', 'e2e', 'estatico', 'secretos', 'factory/clasificador', 'factory/aprobacion']);
    expect(checksObligatorios('web-servidor')).toEqual([...checksObligatorios('web-estatica'), 'migraciones', 'vista-previa']);
  });

  test('el nombre de web-servidor admite 40 caracteres', () => {
    expect(() => validarNombreProyecto('a'.repeat(40), [], 'web-servidor')).not.toThrow();
    expect(() => validarNombreProyecto('a'.repeat(41), [], 'web-servidor')).toThrow(/40/);
    expect(() => validarNombreProyecto('a'.repeat(60), [], 'web-estatica')).not.toThrow();
  });

  test.each(['web-estatica', 'web-servidor'])('%s es una plantilla', p => expect(validarPlantilla(p)).toBe(p));
  test.each(['../otra', '', 'Web-Servidor', 'toString'])('la plantilla desconocida %j lanza', p =>
    expect(() => validarPlantilla(p)).toThrow(/plantilla/));
});

describe('plantillaDeConfig', () => {
  test('sin la clave, el proyecto es web-estatica', () => expect(plantillaDeConfig('{}')).toBe('web-estatica'));
  test('con la clave, la que diga', () => expect(plantillaDeConfig('{"plantilla":"web-servidor"}')).toBe('web-servidor'));
  test.each([null, '', '{', 'null', '[]', '3', '{"plantilla":"otra"}', '{"plantilla":7}', '{"plantilla":null}', '{"plantilla":["web-servidor"]}'])(
    'una configuración que no vale (%j) lanza', c => expect(() => plantillaDeConfig(c)).toThrow(/config/));
});

describe('validarDescripcion', () => {
  test('acepta texto normal con acentos y signos', () =>
    expect(() => validarDescripcion('Panel de métricas: estado, costo y tareas (versión 1).')).not.toThrow());

  test.each(['', '   ', 'con "comillas"', 'con \\ barra', 'con <html>', 'con {llaves}', 'con `acento grave`', 'dos\nlíneas', 'x'.repeat(201)])(
    'rechaza %j', d => expect(() => validarDescripcion(d)).toThrow());
});

describe('agregarAlRegistro', () => {
  test('el registro queda ordenado por nombre', () =>
    expect(agregarAlRegistro([{ nombre: 'b' } as Proyecto], { nombre: 'a' } as Proyecto).map(p => p.nombre))
      .toEqual(['a', 'b']));

  test('añadir un proyecto que ya está no lo duplica', () =>
    expect(agregarAlRegistro([{ nombre: 'a' } as Proyecto], { nombre: 'a' } as Proyecto)).toHaveLength(1));

  test('no modifica el registro recibido', () => {
    const registro = [{ nombre: 'b' } as Proyecto];
    agregarAlRegistro(registro, { nombre: 'a' } as Proyecto);
    expect(registro).toHaveLength(1);
  });
});

describe('proteccionRama', () => {
  const CHECKS = checksObligatorios('web-estatica');

  test('la protección aplica a administradores y no exige revisiones de GitHub', () => {
    const p = proteccionRama(CHECKS, 123) as any;
    expect(p.enforce_admins).toBe(true);
    expect(p.required_pull_request_reviews).toBeNull();
    expect(p.required_status_checks.strict).toBe(true);
  });

  test('los dos checks de la factory quedan atados a la aplicación', () => {
    const p = proteccionRama(CHECKS, 123) as any;
    const ch = p.required_status_checks.checks.filter((c: any) => c.context.startsWith('factory/'));
    expect(ch).toHaveLength(2);
    expect(ch.every((c: any) => c.app_id === 123)).toBe(true);
  });

  test('los checks de ci quedan atados a GitHub Actions', () => {
    const p = proteccionRama(CHECKS, 123) as any;
    const ch = p.required_status_checks.checks.filter((c: any) => !c.context.startsWith('factory/'));
    expect(ch).toHaveLength(6);
    expect(ch.every((c: any) => c.app_id === ID_APP_GITHUB_ACTIONS)).toBe(true);
  });

  test('no se puede forzar el push ni borrar la rama', () => {
    const p = proteccionRama(CHECKS, 123) as any;
    expect(p.allow_force_pushes).toBe(false);
    expect(p.allow_deletions).toBe(false);
  });

  test('los checks de ci son exactamente los trabajos del ci.yml de la plantilla', () => {
    const ci = parse(readFileSync('plantillas/web-estatica/.github/workflows/ci.yml', 'utf8'));
    expect(CHECKS.filter(c => !c.startsWith('factory/')).sort()).toEqual(Object.keys(ci.jobs).sort());
  });
});

describe('actualizarShaDespachador', () => {
  const factoryYml = (sha: string) => [
    'jobs:',
    '  despachar:',
    `    uses: ana/software-factory/.github/workflows/despachador.yml@${sha}`,
    '    with:',
    `      version_factory: ${sha}`,
    '      app_id: ${{ vars.FACTORY_APP_ID }}',
  ].join('\n');

  test('cambia el SHA del uses y de version_factory', () =>
    expect(actualizarShaDespachador(factoryYml(SHA_A), SHA_B)).toBe(factoryYml(SHA_B)));

  test('si ya tiene ese SHA no cambia nada', () =>
    expect(actualizarShaDespachador(factoryYml(SHA_B), SHA_B)).toBe(factoryYml(SHA_B)));

  test('falla si el archivo no tiene la forma esperada', () =>
    expect(() => actualizarShaDespachador('jobs: {}', SHA_B)).toThrow(/despachador/));

  test('falla con un SHA que no es de 40 caracteres hexadecimales', () =>
    expect(() => actualizarShaDespachador(factoryYml(SHA_A), 'main')).toThrow(/SHA/));

  test('la plantilla renderizada tiene la forma que espera', () => {
    const plantilla = readFileSync('plantillas/web-estatica/.github/workflows/factory.yml', 'utf8')
      .replaceAll('__SHA_FACTORY__', SHA_A);
    expect(actualizarShaDespachador(plantilla, SHA_B)).toContain(`despachador.yml@${SHA_B}`);
  });
});

describe('plantillaFactoryYml', () => {
  const PLANTILLA = [
    'on:', '  pull_request:', 'jobs:', '  despachar:', '    uses: __PROPIETARIO__/__REPO_FACTORY__/.github/workflows/despachador.yml@__SHA_FACTORY__',
    '    with:', '      version_factory: __SHA_FACTORY__', '',
  ].join('\n');
  const main = (repo = 'ana/software-factory', sha = SHA_A) =>
    `on:\n  pull_request_target:\njobs:\n  despachar:\n    uses: ${repo}/.github/workflows/despachador.yml@${sha}\n    with:\n      version_factory: ${sha}\n`;

  test('es la plantilla con el repositorio de la factory que usa main y el commit nuevo', () =>
    expect(plantillaFactoryYml(PLANTILLA, main(), SHA_B)).toBe(
      `on:\n  pull_request:\njobs:\n  despachar:\n    uses: ana/software-factory/.github/workflows/despachador.yml@${SHA_B}\n    with:\n      version_factory: ${SHA_B}\n`));
  test('el repositorio sale de main, no de la plantilla', () =>
    expect(plantillaFactoryYml(PLANTILLA, main('eva/fabrica'), SHA_B)).toContain(`uses: eva/fabrica/.github/workflows/despachador.yml@${SHA_B}`));
  test('la plantilla de verdad se puede renderizar así, y la sigue entendiendo actualizarShaDespachador', () => {
    const r = plantillaFactoryYml(readFileSync(rutaFactoryYmlPlantilla('web-estatica'), 'utf8'), main(), SHA_B);
    expect(actualizarShaDespachador(r, SHA_B)).toBe(r);
    expect(r).not.toContain('__');
  });
  test.each([
    ['main no usa el despachador', 'jobs: {}\n'], ['main lo usa dos veces', main() + main()], ['main no lo fija por SHA', main().replace(`@${SHA_A}`, '@main')],
    ['main lo usa con el repositorio incompleto', main('ana')],
    // Con comillas, el render dejaría un YAML roto que aun así fija el despachador una vez.
    ['main lo usa entre comillas', main('"ana/software-factory').replace(`@${SHA_A}`, `@${SHA_A}"`)], ['main lo usa con comilla simple', main("'ana/software-factory")],
  ])('falla si %s', (_, m) => expect(() => plantillaFactoryYml(PLANTILLA, m, SHA_B)).toThrow());
  test('falla si la plantilla lleva otro marcador', () => expect(() => plantillaFactoryYml(`${PLANTILLA}# __NOMBRE__\n`, main(), SHA_B)).toThrow(/NOMBRE/));
  test('falla si la plantilla no fija el despachador una sola vez', () => {
    expect(() => plantillaFactoryYml('jobs: {}\n', main(), SHA_B)).toThrow(/despachador/);
    expect(() => plantillaFactoryYml(PLANTILLA.replace('version_factory: __SHA_FACTORY__', `version_factory: ${SHA_A}`), main(), SHA_B)).toThrow();
  });
  test('falla con un SHA que no es de 40 caracteres hexadecimales', () => expect(() => plantillaFactoryYml(PLANTILLA, main(), 'main')).toThrow(/SHA/));
});

describe('validarSha', () => {
  test('acepta 40 caracteres hexadecimales en minúsculas', () => expect(() => validarSha(SHA_A)).not.toThrow());
  test.each(['main', 'A'.repeat(40), 'a'.repeat(39), ''])('rechaza %j', s => expect(() => validarSha(s)).toThrow());
});

describe('entornosDe', () => {
  test('los entornos solo aceptan las ramas de la spec', () => {
    expect(entornosDe('web-estatica')).toEqual([]);
    expect(entornosDe('web-servidor')).toEqual([
      { nombre: 'produccion', ramas: ['main'] }, { nombre: 'vista-previa', ramas: ['main', 'refs/pull/*/merge'] }]);
  });

  test.each(PLANTILLAS)('son los que usan los flujos de %s', plantilla => {
    const dir = `plantillas/${plantilla}/.github/workflows`;
    const usados = readdirSync(dir).flatMap(f => Object.values(parse(readFileSync(`${dir}/${f}`, 'utf8')).jobs as Record<string, any>))
      // El de Pages lo crea GitHub.
      .flatMap(j => (j.environment ? [j.environment.name ?? j.environment] : [])).filter(e => e !== 'github-pages');
    expect([...new Set(usados)].sort()).toEqual(entornosDe(plantilla).map(e => e.nombre));
  });
});

describe('compararRamas', () => {
  test('dice las que faltan y las que sobran', () =>
    expect(compararRamas(['main', 'refs/pull/*/merge'], [{ name: 'main', type: 'branch' }, { name: 'otra' }])).toEqual({ faltan: ['refs/pull/*/merge'], sobran: ['"otra"'] }));
  test('una etiqueta que se llame igual no vale', () =>
    expect(compararRamas(['main'], [{ name: 'main', type: 'tag' }])).toEqual({ faltan: ['main'], sobran: ['"main" (etiqueta)'] }));
});

describe('reglasDeEntorno', () => {
  const PROPIAS = { protected_branches: false, custom_branch_policies: true };
  test('uno nuevo solo lleva la política de ramas', () => expect(reglasDeEntorno(null)).toEqual({ deployment_branch_policy: PROPIAS }));
  test('uno que ya las tiene no se cambia', () => expect(reglasDeEntorno({ deployment_branch_policy: PROPIAS })).toBeNull());
  test('uno sin ellas conserva la espera y quién lo aprueba', () =>
    expect(reglasDeEntorno({
      deployment_branch_policy: null,
      protection_rules: [{ type: 'wait_timer', wait_timer: 5 }, { type: 'required_reviewers', prevent_self_review: true, reviewers: [{ type: 'User', reviewer: { id: 7 } }] }],
    })).toEqual({ wait_timer: 5, prevent_self_review: true, reviewers: [{ type: 'User', id: 7 }], deployment_branch_policy: PROPIAS }));
});

describe('los datos de Cloudflare', () => {
  test('valen una cuenta de 32 hexadecimales y un subdominio', () => {
    expect(() => validarCuentaCloudflare('0123456789abcdef'.repeat(2))).not.toThrow();
    for (const s of ['ana', 'a', 'ana-2', 'a'.repeat(63)]) expect(() => validarSubdominio(s)).not.toThrow();
  });
  test.each(['', 'a'.repeat(31), 'a'.repeat(33), 'A'.repeat(32), 'g'.repeat(32), `${'a'.repeat(32)}\n`])('la cuenta %j no vale', c =>
    expect(() => validarCuentaCloudflare(c)).toThrow(/CLOUDFLARE_ACCOUNT_ID/));
  test.each(['', 'ana.workers.dev', 'Ana', '-ana', 'ana-', 'a'.repeat(64), 'ana/..', 'ana\n', '"'])('el subdominio %j no vale', s =>
    expect(() => validarSubdominio(s)).toThrow(/CLOUDFLARE_SUBDOMINIO/));
});

describe('el flujo nuevo-proyecto', () => {
  const flujo = parse(readFileSync('.github/workflows/nuevo-proyecto.yml', 'utf8'));
  const paso = flujo.jobs.crear.steps.find((s: { run?: string }) => s.run?.includes('crear-proyecto.ts'));

  test('ofrece las plantillas conocidas, con web-estatica por defecto', () =>
    expect(flujo.on.workflow_dispatch.inputs.plantilla).toMatchObject({ type: 'choice', options: [...PLANTILLAS], default: 'web-estatica' }));
  test('pasa la plantilla y los datos de Cloudflare al script', () => {
    expect(paso.env).toMatchObject({
      PLANTILLA: '${{ inputs.plantilla }}', CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}', CLOUDFLARE_SUBDOMINIO: '${{ vars.CLOUDFLARE_SUBDOMINIO }}',
    });
    expect(paso.run).toContain('--plantilla "$PLANTILLA"');
    expect(paso.run).not.toContain('${{');
  });
});

describe('cuerpoIssueInicial', () => {
  const ESPECIFICACION = cuerpoIssueInicial('web-estatica', 'panel');

  // El texto entero de web-estatica lo fija crear-proyecto.test.ts.
  test('tiene los tres apartados de la plantilla de especificación y dice cómo pasarla a la factory', () => {
    for (const t of ['### Qué debe hacer', '### Criterios de aceptación', '### Qué no debe tocar', 'factory:lista']) expect(ESPECIFICACION).toContain(t);
  });

  describe('de web-servidor', () => {
    const cuerpo = cuerpoIssueInicial('web-servidor', 'panel');
    const lista = cuerpo.slice(0, -ESPECIFICACION.length);

    test('la lista va antes de la especificación, que es la misma', () => {
      expect(cuerpo.endsWith(ESPECIFICACION)).toBe(true);
      expect(lista).toMatch(/\n---\n\n$/);
    });

    test('nombra los dos Workers, los dos proyectos de Neon y los dos entornos', () => {
      for (const t of ['Worker `panel`', 'Worker `panel-pruebas`', 'proyecto `panel`', 'proyecto `panel-pruebas`', 'entorno `produccion`', 'entorno `vista-previa`']) expect(lista).toContain(t);
    });

    test('nombra lo que crea la persona, que es lo que los flujos no reciben ya', () => {
      const dir = 'plantillas/web-servidor/.github/workflows';
      const textos = ['desplegar', 'revertir', 'vista-previa', 'limpiar-vistas-previas'].map(f => readFileSync(`${dir}/${f}.yml`, 'utf8')).join('\n');
      const usados = [...textos.matchAll(/\b(?:secrets|vars)\.([A-Z_]+)/g)].map(m => m[1]).filter(n => !['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_SUBDOMINIO'].includes(n));
      expect([...new Set(usados)].sort()).toEqual(['BASE_MIGRACION_URL', 'CLOUDFLARE_API_TOKEN', 'NEON_API_KEY', 'NEON_PROYECTO_PRUEBAS']);
      for (const n of [...usados, 'BASE_URL']) expect(lista).toContain(`\`${n}\``);
    });

    test('avisa de que es público y de borrar la lista antes de poner la etiqueta', () => {
      expect(lista).toMatch(/público.*nunca/i);
      expect(lista).toMatch(/borra.*antes de.*factory:lista/i);
    });

    test('lleva a una sección que existe en la guía de la factory', () => {
      const seccion = /«([^»]+)» de `docs\/operacion\.md`/.exec(lista)?.[1];
      expect(readFileSync('docs/operacion.md', 'utf8')).toContain(`\n## ${seccion}\n`);
    });
  });
});

describe('docs/operacion.md', () => {
  test('el SQL del usuario aplicacion es el de sentenciasRol', () => {
    const clave = '0'.repeat(64);
    const bloques = [...readFileSync('docs/operacion.md', 'utf8').matchAll(/^```sql\n([^]*?)^```$/gm)].map(m => m[1]);
    expect(bloques).toContain(sentenciasRol(clave).replace(clave, 'CLAVE'));
  });
});
