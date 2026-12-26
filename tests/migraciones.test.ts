import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  leerArbol, leerExcepciones, leerSquawk, migracionesNuevas, revisarArbol, revisarContenido, sinExcepciones, type Excepcion,
} from '../plantillas/web-servidor/.github/despliegue/lib/migraciones.ts';

const DESPLIEGUE = resolve('plantillas/web-servidor/.github/despliegue');
const leerJson = (ruta: string) => JSON.parse(readFileSync(ruta, 'utf8'));

const e = (n: string, blob = n, modo = '100644') => ({ ruta: `migraciones/${n}`, modo, blob });

describe('leerArbol', () => {
  const blob = 'a'.repeat(40);
  test('lee la salida de git ls-tree -r -z', () =>
    expect(leerArbol(`100644 blob ${blob}\tmigraciones/0001_a.sql\x00120000 blob ${blob}\tmigraciones/a\tb\nñ\0`)).toEqual([
      { ruta: 'migraciones/0001_a.sql', modo: '100644', blob }, { ruta: 'migraciones/a\tb\nñ', modo: '120000', blob }]));
  test('una carpeta que no existe no tiene entradas', () => expect(leerArbol('')).toEqual([]));
  test('lanza si no entiende una entrada', () => expect(() => leerArbol('otra cosa\0')).toThrow(/ls-tree/));
  test('lanza si la salida está cortada', () => expect(() => leerArbol(`100644 blob ${blob}\tmigraciones/0001_a`)).toThrow(/ls-tree/));
});

describe('revisarArbol', () => {
  test('acepta una migración nueva al final', () => expect(revisarArbol([e('0001_a.sql')], [e('0001_a.sql'), e('0002_b.sql')])).toEqual([]));
  test('acepta un proyecto sin migraciones', () => expect(revisarArbol([], [])).toEqual([]));
  test('acepta las entradas en cualquier orden', () =>
    expect(revisarArbol([e('0001_a.sql')], [e('0003_c.sql'), e('0001_a.sql'), e('0002_b.sql')])).toEqual([]));

  test.each([
    ['cambiada', [e('0001_a.sql', 'otro')]], ['borrada', []], ['renombrada', [e('0001_z.sql', '0001_a.sql')]],
    ['número repetido', [e('0001_a.sql'), e('0001_b.sql')]], ['hueco', [e('0001_a.sql'), e('0003_c.sql')]],
    ['enlace simbólico', [e('0001_a.sql'), e('0002_b.sql', 'x', '120000')]],
    ['submódulo', [e('0001_a.sql'), e('0002_b.sql', 'x', '160000')]],
    ['ejecutable', [e('0001_a.sql'), e('0002_b.sql', 'x', '100755')]],
    ['publicada que pasa a enlace', [e('0001_a.sql', '0001_a.sql', '120000')]],
    ['nombre que no vale', [e('0001_a.sql'), e('0002-B.sql')]], ['subcarpeta', [e('0001_a.sql'), e('sub/0002_b.sql')]],
    ['otro tipo de archivo', [e('0001_a.sql'), e('LEEME.md')]], ['salto de línea al final', [e('0001_a.sql'), e('0002_b.sql\n')]],
    ['anterior a la primera', [e('0000_a.sql'), e('0001_a.sql')]],
    ['la carpeta es un enlace', [{ ruta: 'migraciones', modo: '120000', blob: 'x' }]],
  ])('rechaza: %s', (_, pr) => expect(revisarArbol([e('0001_a.sql')], pr)).not.toEqual([]));

  test('la primera es la 0001', () => expect(revisarArbol([], [e('0002_a.sql')])).toEqual([expect.stringContaining('0001')]));

  // GitHub Actions lee `::orden::` al empezar la línea y `##[orden]` en cualquier parte.
  test('un nombre no puede escribir órdenes en el registro', () => {
    const [problema, ...otros] = revisarArbol([], [e('a\n::error::x ##[add-mask]y\r\u2028ñ')]);
    expect(otros).toEqual([]);
    expect(problema).toContain('add-mask');
    expect(problema).not.toMatch(/::|##\[|[\r\n\u2028]/);
  });
});

test('las nuevas son las que no están en main y se pueden leer', () =>
  expect(migracionesNuevas([e('0001_a.sql')], [e('0001_a.sql', 'otro'), e('0002_b.sql'), e('0003_c.sql', 'x', '120000'), e('LEEME.md'),
    e('sub/0004_d.sql'), { ruta: '0005_e.sql', modo: '100644', blob: 'x' }])).toEqual([{ nombre: '0002_b.sql', blob: '0002_b.sql' }]));

describe('revisarContenido', () => {
  test.each(['-- squawk-ignore ban-drop-column', '/* SQUAWK-IGNORE-FILE */', '-- squawk-disable-assume-in-transaction'])('rechaza %s', c =>
    expect(revisarContenido('0002_b.sql', `${c}\nselect 1;`)).toHaveLength(1));
  test('acepta una migración normal, con comentarios', () =>
    expect(revisarContenido('0002_b.sql', '-- Visitas de cada día\ncreate table v (dia date primary key);')).toEqual([]));
});

describe('excepciones', () => {
  const hallazgo = { archivo: '0002_b.sql', regla: 'ban-drop-column' };
  const excepcion: Excepcion = { migracion: '0002_b.sql', regla: 'ban-drop-column', motivo: 'Nadie la usa desde la 0001' };

  test('una excepción solo vale para su migración, su regla y con motivo', () => {
    expect(sinExcepciones([hallazgo], [excepcion])).toEqual([]);
    expect(sinExcepciones([hallazgo], [])).toEqual([hallazgo]);
    for (const otra of [{ migracion: '0003_c.sql' }, { regla: 'ban-drop-table' }, { motivo: '' }, { motivo: '  ' }]) {
      expect(sinExcepciones([hallazgo], [{ ...excepcion, ...otra }])).toEqual([hallazgo]);
    }
  });

  test('lee el archivo', () => {
    expect(leerExcepciones('[]')).toEqual([]);
    expect(leerExcepciones(JSON.stringify([excepcion]))).toEqual([excepcion]);
  });

  test.each([
    ['no es JSON', '[,'], ['no es una lista', '{}'], ['vacío', ''], ['null', 'null'],
    ...([
      ['un elemento que no es un objeto', null], ['falta el motivo', { ...excepcion, motivo: undefined }], ['motivo en blanco', { ...excepcion, motivo: ' ' }],
      ['regla que no es texto', { ...excepcion, regla: ['ban-drop-column'] }], ['regla vacía', { ...excepcion, regla: '' }],
      ['clave desconocida', { ...excepcion, reglas: 'todas' }], ['migración con ruta', { ...excepcion, migracion: 'migraciones/0002_b.sql' }],
      ['error de sintaxis', { ...excepcion, regla: 'syntax-error' }],
    ] as const).map(([nombre, x]) => [nombre, JSON.stringify([x])]),
  ])('lanza si no lo entiende: %s', (_, texto) => expect(() => leerExcepciones(texto)).toThrow(/excepciones\.json/));
});

describe('leerSquawk', () => {
  const uno = { file: '0002_b.sql', line: 1, level: 'Warning', rule_name: 'ban-drop-column', message: 'x' };
  const nuevas = ['0002_b.sql'];
  test('sin hallazgos', () => expect(leerSquawk(0, '[]', nuevas)).toEqual([]));
  // Squawk cuenta las líneas desde 0.
  test('con hallazgos', () => expect(leerSquawk(1, JSON.stringify([uno]), nuevas)).toEqual([{ archivo: '0002_b.sql', regla: 'ban-drop-column', linea: 2 }]));

  test.each<[string, number | null, unknown]>([
    ['no es JSON', 0, 'todo bien'], ['vacío', 0, ''], ['no es una lista', 0, '{}'], ['falla sin hallazgos', 1, '[]'],
    ['acaba bien con hallazgos', 0, [uno]], ['otro código', 2, [uno]], ['lo mata una señal', null, '[]'],
    ['sin regla', 1, [{ ...uno, rule_name: undefined }]], ['de otro archivo', 1, [{ ...uno, file: '0009_z.sql' }]], ['elemento nulo', 1, [null]],
  ])('lanza si no se puede confiar en el resultado: %s', (_, codigo, salida) =>
    expect(() => leerSquawk(codigo, typeof salida === 'string' ? salida : JSON.stringify(salida), nuevas)).toThrow(/Squawk/));
});

describe('instalación', () => {
  const pkg = leerJson(join(DESPLIEGUE, 'package.json'));
  const lock = leerJson(join(DESPLIEGUE, 'package-lock.json'));

  test('las versiones son exactas y el lockfile coincide', () => {
    expect(pkg).toMatchObject({ type: 'module', private: true });
    expect(pkg.dependencies).toEqual({ pg: '8.23.1', 'squawk-cli': '2.77.0', wrangler: '4.177.0' });
    expect(lock.packages[''].dependencies).toEqual(pkg.dependencies);
  });

  // `npm ci --ignore-scripts` no descarga nada aparte: el binario del runner tiene que estar en el lockfile.
  test('el lockfile trae Squawk para Linux', () => expect(lock.packages['node_modules/@squawk-cli/linux-x64']).toMatchObject({ version: '2.77.0', optional: true }));

  test('la factory prueba con la misma versión de Squawk', () =>
    expect(leerJson('package.json').devDependencies['squawk-cli']).toBe(pkg.dependencies['squawk-cli']));

  test('la plantilla empieza sin excepciones', () => expect(leerExcepciones(readFileSync(join(DESPLIEGUE, 'excepciones.json'), 'utf8'))).toEqual([]));
});

describe('revisar-migraciones.ts sobre un repositorio', () => {
  let repo = '';
  let main = '';
  const git = (args: string[], input = '') => execFileSync('git', ['-c', 'user.name=prueba', '-c', 'user.email=prueba@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'core.protectNTFS=false', ...args], { cwd: repo, input, encoding: 'utf8' }).trim();

  /** Un commit sobre `padre` con su árbol y estos archivos. Se fabrica sin tocar el disco: así valen los enlaces también en Windows. */
  function commit(padre: string | null, archivos: Record<string, string | Buffer | { enlace: string } | null>): string {
    git(padre ? ['read-tree', padre] : ['read-tree', '--empty']);
    const lineas = Object.entries(archivos).map(([ruta, contenido]) => {
      if (contenido === null) return `0 ${'0'.repeat(40)}\t${ruta}\0`;
      const enlace = typeof contenido === 'object' && 'enlace' in contenido;
      const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: enlace ? contenido.enlace : contenido, encoding: 'utf8' }).trim();
      return `${enlace ? '120000' : '100644'} ${blob}\t${ruta}\0`;
    });
    git(['update-index', '-z', '--index-info'], lineas.join(''));
    return git(['commit-tree', git(['write-tree']), ...(padre ? ['-p', padre] : []), '-m', 'x']);
  }

  /** Lo ejecuta como el CI, desde una subcarpeta del repositorio. */
  function revisar(head: string, enMain = main) {
    git(['update-ref', 'refs/remotes/origin/main', enMain]);
    git(['update-ref', '--no-deref', 'HEAD', head]);
    const r = spawnSync(process.execPath, [join(DESPLIEGUE, 'revisar-migraciones.ts')], { cwd: join(repo, 'sub'), encoding: 'utf8' });
    return { codigo: r.status, salida: r.stdout + r.stderr };
  }

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'migraciones-'));
    mkdirSync(join(repo, 'sub'));
    git(['init', '-q']);
    // La de main no pasaría Squawk: solo se analizan las nuevas.
    main = commit(null, { 'migraciones/0001_a.sql': 'create table v (a int, b int);', 'LEEME.md': 'hola' });
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  test('un PR limpio pasa', () => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': 'alter table v add column m bigint;' }));
    expect(r).toMatchObject({ codigo: 0 });
    expect(r.salida).toContain('0002_b.sql');
  });

  test('un PR sin migraciones nuevas pasa', () => expect(revisar(commit(main, { 'LEEME.md': 'adiós' }))).toMatchObject({ codigo: 0 }));

  test('la primera migración de un proyecto pasa', () => {
    const vacio = commit(null, { 'LEEME.md': 'hola' });
    expect(revisar(vacio, vacio)).toMatchObject({ codigo: 0 });
    expect(revisar(commit(vacio, { 'migraciones/0001_a.sql': 'create table v (a bigint);' }), vacio)).toMatchObject({ codigo: 0 });
  });

  test('en main pasa, también si ya hay una fusión posterior', () => {
    expect(revisar(main)).toMatchObject({ codigo: 0 });
    expect(revisar(main, commit(main, { 'migraciones/0002_b.sql': 'select 1;' }))).toMatchObject({ codigo: 0 });
  });

  // Dos PR correctos por separado pueden traer el mismo número.
  test('en main falla si la numeración quedó mal', () => {
    const mal = commit(main, { 'migraciones/0001_b.sql': 'select 1;' });
    expect(revisar(mal, mal)).toMatchObject({ codigo: 1 });
  });

  test('un enlace simbólico falla y no se lee', () => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': { enlace: '/etc/passwd' } }));
    expect(r.codigo).toBe(1);
    expect(r.salida).toMatch(/0002_b\.sql.*archivo normal/);
    expect(r.salida).not.toContain('passwd');
  });

  test('la carpeta entera como enlace simbólico falla', () =>
    expect(revisar(commit(main, { 'migraciones/0001_a.sql': null, migraciones: { enlace: 'sub' } }))).toMatchObject({ codigo: 1 }));

  test('squawk-ignore falla', () => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': '-- squawk-ignore ban-drop-column\nalter table v drop column b;' }));
    expect(r.codigo).toBe(1);
    expect(r.salida).toMatch(/0002_b\.sql.*squawk-/);
  });

  test('borrar una columna falla y dice la regla y la línea', () => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': 'select 1;\nalter table v drop column b;' }));
    expect(r.codigo).toBe(1);
    expect(r.salida).toMatch(/0002_b\.sql.*línea 2.*ban-drop-column/);
  });

  test('analiza todas las nuevas, no solo la última', () => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': 'drop table v;', 'migraciones/0003_c.sql': 'select 1;' }));
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain('ban-drop-table');
  });

  test('un error de sintaxis falla', () => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': 'selec 1;' }));
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain('syntax-error');
  });

  test('un archivo que no es UTF-8 falla', () => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': Buffer.from([0x2d, 0x2d, 0xff]) }));
    expect(r.codigo).toBe(1);
    expect(r.salida).toMatch(/0002_b\.sql.*UTF-8/);
  });

  test('cambiar una publicada falla', () =>
    expect(revisar(commit(main, { 'migraciones/0001_a.sql': 'select 1;' }))).toMatchObject({ codigo: 1 }));

  test('un nombre raro falla y no escribe órdenes en el registro', () => {
    const r = revisar(commit(main, { 'migraciones/ñ\n::error::x ##[debug]y': 'select 1;' }));
    expect(r.codigo).toBe(1);
    expect(r.salida).not.toMatch(/::error|##\[/);
  });

  test('no se fía de una etiqueta que se llama como origin/main', () => {
    const malo = commit(main, { 'migraciones/0001_a.sql': 'select 1;' });
    git(['update-ref', 'refs/tags/origin/main', malo]);
    try {
      expect(revisar(malo)).toMatchObject({ codigo: 1 });
    } finally {
      git(['update-ref', '-d', 'refs/tags/origin/main']);
    }
  });

  // Reglas de squawk.toml, con Squawk de verdad.
  test.each([
    ['alter table v add column m bigint;', null], ['create index i on v (total);', null],
    ['alter table v drop column m;', 'ban-drop-column'], ['drop table v;', 'ban-drop-table'],
    ['alter table v rename column a to b;', 'renaming-column'], ['alter table v add y bigint not null;', 'adding-required-field'],
    ['commit; select 1;', 'transaction-nesting'],
  ])('Squawk: %s', (sql, regla) => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': sql }));
    expect(r.codigo).toBe(regla ? 1 : 0);
    const reglas = [...r.salida.matchAll(/regla ([a-z-]+)/g)].map(m => m[1]);
    expect(reglas).toEqual(regla ? [regla] : []);
  });
}, 60_000);
