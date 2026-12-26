import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  explicar, leerArbol, leerExcepciones, leerSquawk, migracionesNuevas, revisarArbol, revisarContenido, sinExcepciones, type Excepcion,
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

  test('si falta una publicada, dice las dos salidas', () =>
    expect(revisarArbol([e('0001_a.sql')], [])).toEqual([expect.stringMatching(/devuélvela a su sitio o actualiza la rama con main/)]));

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
      ...['syntax-error', 'transaction-nesting', 'sql-sin-cerrar', 'fuera-de-transaccion', 'ban-concurrent-index-creation-in-transaction', 'toca-registro'].map(regla => [regla, { ...excepcion, regla }] as const),
    ] as const).map(([nombre, x]) => [nombre, JSON.stringify([x])]),
  ])('lanza si no lo entiende: %s', (_, texto) => expect(() => leerExcepciones(texto)).toThrow(/excepciones\.json/));
});

describe('leerSquawk', () => {
  const uno = { file: '0002_b.sql', line: 1, level: 'Warning', rule_name: 'ban-drop-column', message: 'x' };
  const nuevas = ['0002_b.sql'];
  test('sin hallazgos', () => expect(leerSquawk(0, '[]', nuevas)).toEqual([]));
  // Squawk cuenta las líneas desde 0.
  test('con hallazgos', () => expect(leerSquawk(1, JSON.stringify([uno]), nuevas)).toEqual([{ archivo: '0002_b.sql', regla: 'ban-drop-column', linea: 2 }]));

  test.each<[string, number | string | null, unknown]>([
    ['no es JSON', 0, 'todo bien'], ['vacío', 0, ''], ['no es una lista', 0, '{}'], ['falla sin hallazgos', 1, '[]'],
    ['acaba bien con hallazgos', 0, [uno]], ['otro código', 2, [uno]], ['lo mata una señal', 'SIGKILL', '[]'],
    ['sin regla', 1, [{ ...uno, rule_name: undefined }]], ['de otro archivo', 1, [{ ...uno, file: '0009_z.sql' }]], ['elemento nulo', 1, [null]],
  ])('lanza si no se puede confiar en el resultado: %s', (_, codigo, salida) =>
    expect(() => leerSquawk(codigo, typeof salida === 'string' ? salida : JSON.stringify(salida), nuevas)).toThrow(/Squawk/));
});

test.each([[101, 'algo'], ['ENOENT', ''], ['SIGKILL', '[]']])('si Squawk falla, dice con qué terminó (%s) y no lo que escribió', (codigo, salida) => {
  let mensaje = '';
  try { leerSquawk(codigo, salida, []); } catch (error) { mensaje = (error as Error).message; }
  expect(mensaje).toContain(String(codigo));
  expect(mensaje).not.toContain('algo');
});

describe('explicar', () => {
  const texto = (regla: string) => explicar({ archivo: '0002_b.sql', regla, linea: 3 });
  test('las reglas de Squawk enlazan su página', () =>
    expect(texto('ban-drop-column')).toMatch(/^0002_b\.sql, línea 3: .*ban-drop-column.*https:\/\/squawkhq\.com\/docs\/ban-drop-column/));
  test.each(['bloque-opaco', 'borra-datos', 'cambia-permisos'])('%s dice qué hacer y quién escribe la excepción', regla => {
    expect(texto(regla)).toMatch(new RegExp(`^0002_b\\.sql, línea 3: .*${regla}.*persona`));
    expect(texto(regla)).not.toContain('squawkhq');
  });
  test.each(['sql-sin-cerrar', 'syntax-error', 'transaction-nesting', 'fuera-de-transaccion', 'ban-concurrent-index-creation-in-transaction', 'toca-registro'])('%s no ofrece excepción', regla => {
    expect(texto(regla)).toContain(regla);
    expect(texto(regla)).not.toMatch(/persona|squawkhq/);
  });
});

// Node ejecuta los scripts quitando los tipos: `enum` o las propiedades en el constructor fallarían en el flujo.
describe('sintaxis que Node puede ejecutar', () => {
  const scripts = readdirSync(DESPLIEGUE, { recursive: true, encoding: 'utf8' }).filter(r => r.endsWith('.ts') && !r.includes('node_modules'));
  test('hay scripts que mirar', () => expect(scripts.length).toBeGreaterThan(2));
  test.each(scripts)('%s', ruta => expect(() => stripTypeScriptTypes(readFileSync(join(DESPLIEGUE, ruta), 'utf8'))).not.toThrow());
  test.each(['enum A { B }', 'class A { constructor(private b: string) {} }'])('no vale: %s', codigo => expect(() => stripTypeScriptTypes(codigo)).toThrow());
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
  function revisar(head: string, enMain = main, despliegue = DESPLIEGUE) {
    git(['update-ref', 'refs/remotes/origin/main', enMain]);
    git(['update-ref', '--no-deref', 'HEAD', head]);
    const r = spawnSync(process.execPath, [join(despliegue, 'revisar-migraciones.ts')], { cwd: join(repo, 'sub'), encoding: 'utf8' });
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

  /** El script de verdad, en una copia con otro excepciones.json y con las dependencias que diga `modulos`. */
  function revisarCon(excepciones: string, head: string, modulos = resolve('node_modules')) {
    const copia = mkdtempSync(join(tmpdir(), 'despliegue-'));
    cpSync(DESPLIEGUE, copia, { recursive: true, filter: ruta => !ruta.includes('node_modules') });
    writeFileSync(join(copia, 'excepciones.json'), excepciones);
    symlinkSync(modulos, join(copia, 'node_modules'), 'junction');
    try {
      return revisar(head, main, copia);
    } finally {
      // Primero el enlace: así nunca se borra lo que hay detrás.
      unlinkSync(join(copia, 'node_modules'));
      rmSync(copia, { recursive: true, force: true });
    }
  }
  const permiso = (regla: string) => JSON.stringify([{ migracion: '0002_b.sql', regla, motivo: 'Prueba' }]);

  test.each([['ban-drop-column', 'alter table v drop column b;'], ['borra-datos', 'delete from v;'], ['bloque-opaco', 'do $$ begin null; end $$;'],
    ['cambia-permisos', 'grant select on v to public;']])(
    'una excepción de %s deja pasar su migración y no otra', (regla, sql) => {
      expect(revisarCon(permiso(regla), commit(main, { 'migraciones/0002_b.sql': sql }))).toMatchObject({ codigo: 0 });
      const otra = revisarCon(permiso(regla), commit(main, { 'migraciones/0002_b.sql': 'select 1;', 'migraciones/0003_c.sql': sql }));
      expect(otra.codigo).toBe(1);
      expect(otra.salida).toMatch(new RegExp(`0003_c\\.sql.*${regla}`));
    });

  test('un excepciones.json roto falla sin traza y sin perder el resto', () => {
    const r = revisarCon('[,', commit(main, { 'migraciones/0002_b.sql': 'drop table v;', 'migraciones/9.md': 'x' }));
    expect(r.codigo).toBe(1);
    for (const texto of ['excepciones.json', '9.md', 'ban-drop-table']) expect(r.salida).toContain(texto);
    expect(r.salida).not.toMatch(/^\s+at /m);
  });

  test('si Squawk no está, falla sin traza y sin perder el resto', () => {
    const vacia = join(repo, 'vacia');
    mkdirSync(vacia, { recursive: true });
    const r = revisarCon('[]', commit(main, { 'migraciones/0002_b.sql': 'truncate v;' }), vacia);
    expect(r.codigo).toBe(1);
    for (const texto of ['Squawk', 'borra-datos']) expect(r.salida).toContain(texto);
    expect(r.salida).not.toMatch(/^\s+at /m);
  });

  test('sin origin/main falla sin traza y dice qué falta', () => {
    git(['update-ref', '-d', 'refs/remotes/origin/main']);
    const r = spawnSync(process.execPath, [join(DESPLIEGUE, 'revisar-migraciones.ts')], { cwd: repo, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain('refs/remotes/origin/main');
    expect(r.stdout + r.stderr).not.toMatch(/^\s+at /m);
  });

  describe('la tabla de docs/arquitectura.md', () => {
    const reglasDe = (sentencias: string[]) => {
      const nombre = (i: number) => `${String(i + 2).padStart(4, '0')}_x.sql`;
      const { salida } = revisar(commit(main, Object.fromEntries(sentencias.map((sql, i) => [`migraciones/${nombre(i)}`, sql]))));
      return sentencias.map((sql, i) => [sql, [...salida.matchAll(new RegExp(`${nombre(i)}, .*?\\(regla ([a-z-]+)\\)`, 'g'))].map(m => m[1]).sort()]);
    };
    const esperado = (casos: [string, string[]][]) => expect(reglasDe(casos.map(([sql]) => sql))).toEqual(casos);

    test('lo que da por rechazado se rechaza', () => esperado([
      ['alter table v alter column a set not null;', ['adding-not-nullable-field']],
      ['alter table v alter column a drop not null;', ['ban-drop-not-null']],
      ['alter table v alter column a drop default;', ['ban-drop-default']],
      ['alter table v add constraint v_a unique (a);', ['disallowed-unique-constraint']],
      ['alter table v add column n bigint unique;', ['disallowed-unique-constraint']],
      ['alter table v alter column a type bigint;', ['changing-column-type']],
      ['alter table v add constraint v_w foreign key (w_id) references w (id);', ['adding-foreign-key-constraint', 'constraint-missing-not-valid']],
      ['alter table v add column w_id bigint references w (id);', ['adding-foreign-key-constraint']],
      ['alter table v add constraint v_a check (a > 0);', ['constraint-missing-not-valid']],
      ['create table x (c char(3));', ['ban-char-field']], ['create table x (c varchar(3));', ['prefer-text-field']],
      ['alter table v add column t bigint generated always as (a * 2) stored;', ['adding-field-with-default']],
      ["alter type e add value 'x';", ['require-enum-value-ordering']],
      ['drop index concurrently i;', ['fuera-de-transaccion']], ['create database d;', ['fuera-de-transaccion']], ['alter system set work_mem = 1;', ['fuera-de-transaccion']],
      ['revoke all on v from aplicacion;', ['cambia-permisos']], ['alter table v owner to aplicacion;', ['cambia-permisos']], ['create role r;', ['cambia-permisos']],
      ['select factory.id from v factory;', ['toca-registro']], ['select U&"a" from v;', ['toca-registro']],
      ['alter table v drop constraint v_a;', ['ban-drop-constraint']],
    ]));

    test('lo que propone pasa', () => esperado(([
      'alter table v add constraint v_a check (a is not null) not valid;', 'alter table v validate constraint v_a;', "alter table v alter column a set default '';",
      'create unique index v_a on v (a);', 'create index i on v (a);', 'drop index i;', 'alter table v add column a2 text;', 'update v set a2 = a;',
      'alter table v add column w_id bigint;', 'alter table v add constraint v_w foreign key (w_id) references w (id) not valid;', 'alter table v validate constraint v_w;',
      'create table x (w_id bigint references w (id), c text check (length(c) = 3), t bigint generated always as (w_id * 2) stored);',
      'alter table v add column c text check (length(c) = 3);', 'create view x as select a, a * 2 as t from v;', "alter type e add value 'x' after 'y';",
    ]).map(sql => [sql, []])));
  });

  // Reglas de squawk.toml, con Squawk de verdad.
  test.each([
    ['alter table v add column m bigint;', null], ['create index i on v (total);', null],
    ['alter table v drop column m;', 'ban-drop-column'], ['drop table v;', 'ban-drop-table'],
    ['alter table v rename column a to b;', 'renaming-column'], ['alter table v add y bigint not null;', 'adding-required-field'],
    ['commit; select 1;', 'transaction-nesting'], ['do $$ begin drop table v; end $$;', 'bloque-opaco'], ['truncate v;', 'borra-datos'],
    // El check no puede pedir `concurrently`, que no cabe en la transacción de la migración.
    ['drop index i;', null], ['alter table v detach partition w;', null], ['reindex index i;', null],
    ['drop index concurrently i;', 'fuera-de-transaccion'], ['create index concurrently i on v (a);', 'fuera-de-transaccion'], ['vacuum v;', 'fuera-de-transaccion'],
    ['grant create on schema public to aplicacion;', 'cambia-permisos'], ['create view w as select * from factory.migraciones;', 'toca-registro'],
  ])('Squawk: %s', (sql, regla) => {
    const r = revisar(commit(main, { 'migraciones/0002_b.sql': sql }));
    expect(r.codigo).toBe(regla ? 1 : 0);
    const reglas = [...r.salida.matchAll(/\(regla ([a-z-]+)\)/g)].map(m => m[1]);
    expect(reglas).toEqual(regla ? [regla] : []);
  });
}, 60_000);
