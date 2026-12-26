import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  configuracion, leerVersiones, versionActiva, versionAnterior, type Version,
} from '../plantillas/web-servidor/.github/despliegue/lib/cloudflare.ts';
import { desplegar, revertir, type EfectosDespliegue } from '../plantillas/web-servidor/.github/despliegue/lib/despliegue.ts';
import { ErrorDespliegue } from '../plantillas/web-servidor/.github/despliegue/lib/errores.ts';
import { esperarSalud } from '../plantillas/web-servidor/.github/despliegue/lib/salud.ts';
import { sentenciasRol } from '../plantillas/web-servidor/.github/despliegue/lib/rol.ts';

const fixture = (nombre: string) => readFileSync(join('tests/fixtures/wrangler', nombre), 'utf8');
const sha = (letra: string) => letra.repeat(40);
const version = (id: string, commit: string | null): Version => ({ id, commit, creada: '2026-12-26T00:00:00Z' });
const SECRETO = 'dato-privado';

describe('salidas de Wrangler', () => {
  test('la configuración no compila nada y solo pasa por el Worker /api/ y /salud', () =>
    expect(configuracion({ worker: 'x', artefacto: '/a', commit: 'c' })).toMatchObject({
      name: 'x', main: '/a/servidor/index.js', no_bundle: true, workers_dev: true, vars: { COMMIT: 'c' }, previews: { vars: { COMMIT: 'c' } },
      compatibility_date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      assets: { directory: '/a/interfaz', not_found_handling: 'single-page-application', run_worker_first: ['/api/*', '/salud'] } }));

  test('lee las versiones, de la más antigua a la más nueva, y la del panel no tiene commit', () => {
    const versiones = leerVersiones(fixture('versions-list.json'));
    expect(versiones.map(v => v.commit?.[0] ?? null)).toEqual([null, 'b', 'c', 'a', 'b', 'c']);
    expect(versiones[1]).toEqual({ id: '4f50cc7d-1628-4f85-b80d-a40a13189632', commit: sha('b'), creada: '2026-12-26T07:04:49.991829Z' });
  });

  test.each(['Un cambio', 'a'.repeat(39), 'a'.repeat(41), `${sha('a')}\n`, sha('A'), 7])('un mensaje que no es un SHA no es un commit: %j', mensaje =>
    expect(leerVersiones(JSON.stringify([{ id: 'v', metadata: { created_on: 'hoy' }, annotations: { 'workers/message': mensaje } }]))[0].commit).toBeNull());

  test('lee la versión activa', () => expect(versionActiva(fixture('deployments-status.json'))).toBe('073464f2-39f4-45dd-8042-785e69cb2249'));

  test('con el tráfico repartido no hay una versión activa', () =>
    expect(versionActiva(JSON.stringify({ versions: [{ version_id: 'a', percentage: 90 }, { version_id: 'b', percentage: 10 }] }))).toBeNull());

  test.each(['', `${SECRETO} no es JSON`, 'null', '{}', '[{}]', '7'])('una salida que no se entiende falla sin enseñarla: %j', salida => {
    for (const leer of [leerVersiones, versionActiva]) {
      expect(() => leer(salida)).toThrow(ErrorDespliegue);
      expect(() => leer(salida)).not.toThrow(SECRETO);
    }
  });

  describe('versión anterior', () => {
    const lista = [version('panel', null), version('1', sha('a')), version('2', sha('b')), version('suelta', null), version('3', sha('c')), version('4', sha('c'))];
    test.each([['4', '2'], ['3', '2'], ['2', '1'], ['1', null], ['panel', null], ['no-esta', null], [null, null]])('la anterior a %s es %s', (activa, id) =>
      expect(versionAnterior(lista, activa)?.id ?? null).toBe(id));
  });
});

describe('salud', () => {
  const NUEVO = sha('b');
  const bien = { estado: 200, commit: NUEVO };
  /** Un reloj falso. `contestar` recibe el segundo en que se pide; `tarda`, cuántos segundos cuesta cada petición. */
  async function probar(contestar: (s: number) => { estado: number; commit: string | null } | null, tarda: (s: number) => number = () => 0) {
    let ms = 0;
    const peticiones: number[] = [];
    const r = await esperarSalud({
      url: 'https://x/salud', commit: NUEVO, ahora: () => ms, dormir: async n => { ms += n; },
      pedir: async url => {
        expect(url).toBe('https://x/salud');
        const s = ms / 1000;
        peticiones.push(s);
        ms += tarda(s) * 1000;
        return contestar(s);
      },
    });
    return { ...r, segundos: ms / 1000, peticiones };
  }

  test('da por bueno tras 30 segundos seguidos de respuestas buenas, pidiendo cada 5', async () =>
    expect(await probar(() => bien)).toMatchObject({ bien: true, segundos: 30, peticiones: [0, 5, 10, 15, 20, 25, 30] }));

  test('una sola respuesta buena no basta', async () =>
    expect(await probar(s => (s === 0 ? bien : null))).toMatchObject({ bien: false, segundos: 120 }));

  test.each([['de la versión anterior', { estado: 200, commit: sha('a') }], ['503', { estado: 503, commit: NUEVO }], ['ninguna', null]])(
    'una respuesta distinta en medio reinicia la cuenta: %s', async (_, otra) =>
      expect(await probar(s => (s === 25 ? otra : bien))).toMatchObject({ bien: true, segundos: 60 }));

  test('200 con otro commit no vale y sigue esperando', async () => {
    const r = await probar(() => ({ estado: 200, commit: sha('a') }));
    expect(r).toMatchObject({ bien: false, segundos: 120 });
    expect(r.peticiones).toHaveLength(25);
    expect(r.motivo).toContain(sha('a'));
  });

  test('se rinde a los 120 s', async () => {
    expect(await probar(() => null)).toMatchObject({ bien: false, segundos: 120, motivo: expect.stringMatching(/120 segundos.*no contesta/) });
    expect((await probar(() => ({ estado: 503, commit: NUEVO }))).motivo).toContain('503');
  });

  test('si empieza a contestar bien a los 90 s, llega justo; a los 95, no', async () => {
    expect(await probar(s => (s >= 90 ? bien : null))).toMatchObject({ bien: true, segundos: 120 });
    expect(await probar(s => (s >= 95 ? bien : null))).toMatchObject({ bien: false, segundos: 120, motivo: expect.stringContaining('30 segundos seguidos') });
  });

  test('una petición lenta que vuelve bien después del límite no cuenta', async () => {
    const r = await probar(s => (s >= 90 ? bien : null), s => (s === 115 ? 10 : 0));
    expect(r).toMatchObject({ bien: false, segundos: 125 });
  });
});

/** Un Cloudflare falso que anota las llamadas. Las versiones publicadas van detrás, y `sana` dice qué commits contestan bien. */
function falso(p: { activa?: string | null; versiones?: Version[]; sana?: (commit: string) => boolean; cambios?: Partial<EfectosDespliegue> } = {}) {
  const versiones = p.versiones ?? [version('panel', null), version('v1', sha('a')), version('v2', sha('b'))];
  let activa = p.activa === undefined ? versiones[versiones.length - 1].id : p.activa;
  const llamadas: string[] = [];
  const base: EfectosDespliegue = {
    migrar: async () => [],
    versiones: async () => [...versiones],
    activa: async () => activa,
    publicar: async commit => { versiones.push(version('nueva', commit)); activa = 'nueva'; },
    volverA: async id => { activa = id; },
    salud: async commit => (p.sana?.(commit) ?? true ? { bien: true, motivo: 'bien' } : { bien: false, motivo: `${commit[0]} contesta 503` }),
  };
  const efectos = Object.fromEntries(Object.entries({ ...base, ...p.cambios }).map(([nombre, hacer]) => [nombre, (...args: string[]) => {
    llamadas.push([nombre, ...args].join(' '));
    return (hacer as (...a: string[]) => unknown)(...args);
  }])) as unknown as EfectosDespliegue;
  return { efectos, base, llamadas, cambian: () => llamadas.filter(l => !/^(versiones|activa)$/.test(l)) };
}
const NUEVO = sha('c');
const falla = (mensaje = 'wrangler deploy ha fallado') => () => Promise.reject(new ErrorDespliegue(mensaje));

describe('desplegar', () => {
  test('migra, publica y comprueba, en ese orden', async () => {
    const f = falso();
    expect(await desplegar(f.efectos, NUEVO)).toMatchObject({ bien: true, version: 'nueva' });
    expect(f.cambian()).toEqual(['migrar', `publicar ${NUEVO}`, `salud ${NUEVO}`]);
  });

  test.each(['versiones', 'activa'] as const)('si Cloudflare no dice %s, no toca la base', async cual => {
    const f = falso({ cambios: { [cual]: falla('sin respuesta') } });
    await expect(desplegar(f.efectos, NUEVO)).rejects.toThrow('sin respuesta');
    expect(f.cambian()).toEqual([]);
  });

  test('si la migración falla, no publica', async () => {
    const f = falso({ cambios: { migrar: falla('0001_a.sql: falló') } });
    await expect(desplegar(f.efectos, NUEVO)).rejects.toThrow('0001_a.sql: falló');
    expect(f.cambian()).toEqual(['migrar']);
  });

  test('si la salud falla, vuelve a la versión activa de antes y termina mal', async () => {
    const f = falso({ sana: c => c !== NUEVO });
    const r = await desplegar(f.efectos, NUEVO);
    expect(r).toMatchObject({ bien: false, version: 'v2' });
    expect(r.motivo).toMatch(/c contesta 503.*Se ha vuelto a la versión v2/s);
    expect(f.cambian().slice(2)).toEqual([`salud ${NUEVO}`, 'volverA v2', `salud ${sha('b')}`]);
  });

  test('vuelve a la que estaba activa, aunque no fuera la más nueva', async () => {
    const f = falso({ activa: 'v1', sana: c => c !== NUEVO });
    expect(await desplegar(f.efectos, NUEVO)).toMatchObject({ bien: false, version: 'v1' });
  });

  test.each([
    ['no la publicó la factory', 'panel', 'no la publicó la factory'], ['no está en la lista', 'antigua', 'no está entre las 10 últimas'],
    ['no se sabe cuál era', null, 'ninguna versión recibía todo el tráfico'],
  ])('si la versión de antes %s, no vuelve a ella y dice por qué', async (_, activa, porque) => {
      const f = falso({ activa, sana: () => false });
      const r = await desplegar(f.efectos, NUEVO);
      expect(r).toMatchObject({ bien: false, version: 'nueva', motivo: expect.stringContaining(porque) });
      expect(f.llamadas.some(l => l.startsWith('volverA'))).toBe(false);
    });

  test('si la vuelta atrás tampoco está sana, el motivo lo dice', async () => {
    const r = await desplegar(falso({ sana: () => false }).efectos, NUEVO);
    expect(r).toMatchObject({ bien: false, version: 'v2' });
    expect(r.motivo).toMatch(/c contesta 503.*tampoco está sana.*b contesta 503/s);
  });

  test('si no se puede volver atrás, lo dice y nombra la versión que queda', async () => {
    const r = await desplegar(falso({ sana: () => false, cambios: { volverA: falla('wrangler rollback ha fallado') } }).efectos, NUEVO);
    expect(r).toMatchObject({ bien: false, version: 'nueva', motivo: expect.stringContaining('wrangler rollback ha fallado') });
  });

  test('si publicar falla sin cambiar nada, no vuelve atrás', async () => {
    const f = falso({ cambios: { publicar: falla() } });
    const r = await desplegar(f.efectos, NUEVO);
    expect(r).toMatchObject({ bien: false, version: 'v2', motivo: expect.stringContaining('wrangler deploy ha fallado') });
    expect(f.cambian()).toEqual(['migrar', `publicar ${NUEVO}`]);
  });

  test('si publicar falla después de activar la nueva, vuelve atrás y termina mal', async () => {
    const f = falso({ cambios: { publicar: async c => { await f.base.publicar(c); throw new ErrorDespliegue('a medias'); } } });
    expect(await desplegar(f.efectos, NUEVO)).toMatchObject({ bien: false, version: 'v2', motivo: expect.stringContaining('a medias') });
    expect(f.cambian().slice(2)).toEqual(['volverA v2', `salud ${sha('b')}`]);
  });

  test('si publicar falla y no se sabe qué quedó activo, vuelve atrás por si acaso', async () => {
    let veces = 0;
    const f = falso({ cambios: { publicar: falla(), activa: async () => { if (++veces > 1) throw new Error(SECRETO); return 'v2'; } } });
    const r = await desplegar(f.efectos, NUEVO);
    expect(r).toMatchObject({ bien: false, version: 'v2' });
    expect(f.llamadas).toContain('volverA v2');
    expect(r.motivo).not.toContain(SECRETO);
  });

  test('un error desconocido al publicar no enseña su mensaje', async () => {
    const r = await desplegar(falso({ cambios: { publicar: () => Promise.reject(new Error(SECRETO)) } }).efectos, NUEVO);
    expect(r.bien).toBe(false);
    expect(r.motivo).not.toContain(SECRETO);
  });
});

describe('revertir', () => {
  test('sin versión elige la anterior a la activa', async () => {
    const f = falso();
    expect(await revertir(f.efectos, '')).toMatchObject({ bien: true, version: 'v1' });
    expect(f.cambian()).toEqual(['volverA v1', `salud ${sha('a')}`]);
  });

  test('después de revertir retrocede una más', async () => {
    const f = falso({ versiones: [version('v1', sha('a')), version('v2', sha('b')), version('v3', sha('c'))] });
    expect((await revertir(f.efectos, '')).version).toBe('v2');
    expect((await revertir(f.efectos, '')).version).toBe('v1');
  });

  test('a una versión pedida, aunque sea más nueva', async () =>
    expect(await revertir(falso({ activa: 'v1' }).efectos, ' v2 ')).toMatchObject({ bien: true, version: 'v2' }));

  test.each([['sin commit', 'panel'], ['que no está entre las 10 últimas', 'antigua'], ['que parece una opción', '--name=otro']])(
    'a una versión %s lanza, y dice cuáles valen', async (_, id) => {
      const f = falso();
      await expect(revertir(f.efectos, id)).rejects.toThrow(/v1.*v2/s);
      await expect(revertir(f.efectos, id)).rejects.toThrow(ErrorDespliegue);
      expect(f.cambian()).toEqual([]);
    });

  test('sin una versión anterior lanza', async () => {
    const f = falso({ activa: 'v1' });
    await expect(revertir(f.efectos, '')).rejects.toThrow(/No hay una versión anterior/);
    expect(f.cambian()).toEqual([]);
  });

  describe('si la elegida no está sana', () => {
    test('vuelve una sola vez a la que estaba activa, termina mal y dice que se puede elegir otra', async () => {
      const f = falso({ sana: c => c !== sha('a') });
      const r = await revertir(f.efectos, '');
      expect(r).toMatchObject({ bien: false, version: 'v2' });
      expect(r.motivo).toMatch(/versión v1 no está sana: a contesta 503.*Se ha vuelto a la versión v2.*identificador.*- v1: .*- v2: /s);
      expect(f.cambian()).toEqual(['volverA v1', `salud ${sha('a')}`, 'volverA v2', `salud ${sha('b')}`]);
    });

    test('y la de antes tampoco, lo dice y no sigue probando', async () => {
      const f = falso({ sana: () => false });
      const r = await revertir(f.efectos, '');
      expect(r).toMatchObject({ bien: false, version: 'v2' });
      expect(r.motivo).toMatch(/a contesta 503.*tampoco está sana.*b contesta 503/s);
      expect(f.cambian()).toHaveLength(4);
    });

    test('y la de antes no la publicó la factory, no vuelve a ella', async () => {
      const f = falso({ activa: 'panel', sana: () => false });
      expect(await revertir(f.efectos, 'v1')).toMatchObject({ bien: false, version: 'v1', motivo: expect.stringContaining('no la publicó la factory') });
      expect(f.cambian()).toEqual(['volverA v1', `salud ${sha('a')}`]);
    });

    test('y ya era la activa, no hay otra a la que volver', async () => {
      const f = falso({ sana: () => false });
      expect(await revertir(f.efectos, 'v2')).toMatchObject({ bien: false, version: 'v2', motivo: expect.stringContaining('Ya era la versión publicada') });
      expect(f.cambian()).toEqual(['volverA v2', `salud ${sha('b')}`]);
    });
  });

  test('si Wrangler falla sin cambiar nada, termina mal y sigue la de antes', async () => {
    const f = falso({ cambios: { volverA: falla('wrangler rollback ha fallado') } });
    expect(await revertir(f.efectos, '')).toMatchObject({ bien: false, version: 'v2', motivo: expect.stringMatching(/wrangler rollback ha fallado.*identificador/s) });
    expect(f.cambian()).toEqual(['volverA v1']);
  });

  test('si Wrangler falla después de cambiarla, vuelve a la de antes y termina mal', async () => {
    const f = falso({ cambios: { volverA: async id => { await f.base.volverA(id); if (id === 'v1') throw new ErrorDespliegue('a medias'); } } });
    expect(await revertir(f.efectos, '')).toMatchObject({ bien: false, version: 'v2', motivo: expect.stringContaining('a medias') });
    expect(f.cambian()).toEqual(['volverA v1', 'volverA v2', `salud ${sha('b')}`]);
  });

  test('si Wrangler falla y no se sabe qué quedó activo, vuelve a la de antes por si acaso', async () => {
    let veces = 0;
    const f = falso({ cambios: {
      activa: async () => { if (++veces > 1) throw new Error(SECRETO); return 'v2'; },
      volverA: async id => { if (id === 'v1') throw new ErrorDespliegue('sin respuesta'); },
    } });
    expect(await revertir(f.efectos, '')).toMatchObject({ bien: false, version: 'v2' });
    expect(f.cambian()).toEqual(['volverA v1', 'volverA v2', `salud ${sha('b')}`]);
  });
});

// Los scripts enteros, con `node` y sin red. Son de mentira Wrangler, la base (PGlite), `fetch` y el reloj.
describe('los scripts', { timeout: 90_000 }, () => {
  const ORIGEN = 'plantillas/web-servidor/.github/despliegue';
  const CREDENCIALES = {
    WORKER: 'tienda', CLOUDFLARE_ACCOUNT_ID: 'cuenta', CLOUDFLARE_SUBDOMINIO: 'equipo', CLOUDFLARE_API_TOKEN: 'token-secreto',
  };
  const BASE = 'postgresql://dueno:clave-secreta@localhost/tienda';
  let dir = '';
  const despliegue = () => join(dir, '.github/despliegue');
  const escribir = (ruta: string, texto: string) => {
    mkdirSync(join(dir, ruta, '..'), { recursive: true });
    writeFileSync(join(dir, ruta), texto);
  };

  const WRANGLER = `
const fs = require('node:fs'), path = require('node:path');
const estado = path.join(__dirname, '../../../../../estado.json');
const e = JSON.parse(fs.readFileSync(estado, 'utf8'));
const [a, b] = process.argv.slice(2);
const opcion = n => process.argv[process.argv.indexOf(n) + 1];
const config = process.argv.includes('--config') ? opcion('--config') : null;
e.llamadas.push({ args: process.argv.slice(2), env: process.env, cwd: process.cwd(), config, configuracion: config && JSON.parse(fs.readFileSync(config, 'utf8')) });
if (a === 'versions') console.log(JSON.stringify(e.versiones.map(([id, m]) => ({ id, metadata: { created_on: 'hoy' }, annotations: m ? { 'workers/message': m } : {} }))));
if (a === 'deployments') console.log(JSON.stringify({ versions: [{ version_id: e.activa, percentage: 100 }] }));
if (a === 'rollback') e.activa = b;
if (a === 'deploy') { e.versiones.push(['nueva', opcion('--message')]); e.activa = 'nueva'; }
fs.writeFileSync(estado, JSON.stringify(e));
if (e.falla === a) { console.log('${SECRETO}'); console.error('${SECRETO}'); process.exit(3); }
`;
  // `query` sin valores admite varias sentencias, como el de verdad.
  const PG = `
import { PGlite } from ${JSON.stringify(import.meta.resolve('@electric-sql/pglite'))};
class DatabaseError extends Error {}
class Client {
  on() {}
  async connect() { this.base = new PGlite(); await this.base.exec(${JSON.stringify(sentenciasRol(null))}); }
  async query(sql, valores) { return valores ? this.base.query(sql, valores) : (await this.base.exec(sql)).at(-1) ?? { rows: [] }; }
  async end() { await this.base.close(); }
}
export default { Client, DatabaseError };
`;
  const PRECARGA = `
import { readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';
let ms = 0;
Date.now = () => ms;
timers.setTimeout = async n => { ms += n; };
syncBuiltinESMExports();
globalThis.fetch = async url => {
  const e = JSON.parse(readFileSync(${JSON.stringify('ESTADO')}, 'utf8'));
  const commit = e.versiones.find(([id]) => id === e.activa)[1];
  if (url !== 'https://tienda.equipo.workers.dev/salud') throw new Error('Dirección inesperada');
  return Response.json({ commit }, { status: e.enfermos?.includes(commit) ? 503 : 200 });
};
`;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'despliegue-'));
    cpSync(ORIGEN, despliegue(), { recursive: true });
    escribir('.github/despliegue/node_modules/wrangler/package.json', '{"name":"wrangler","type":"commonjs"}');
    escribir('.github/despliegue/node_modules/wrangler/bin/wrangler.js', WRANGLER);
    escribir('.github/despliegue/node_modules/pg/package.json', '{"name":"pg","type":"module","exports":"./index.js"}');
    escribir('.github/despliegue/node_modules/pg/index.js', PG);
    escribir('precarga.mjs', PRECARGA.replace('"ESTADO"', JSON.stringify(join(dir, 'estado.json'))));
    escribir('migraciones/0001_visitas.sql', 'create table visitas (total bigint);');
    escribir('artefacto/servidor/index.js', 'export default {};');
    escribir('artefacto/interfaz/index.html', '<p>');
    mkdirSync(join(dir, 'tmp'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function ejecutar(script: string, env: Record<string, string>, estado: object = {}) {
    writeFileSync(join(dir, 'estado.json'), JSON.stringify({ versiones: [['v1', sha('a')], ['v2', sha('b')]], activa: 'v2', llamadas: [], ...estado }));
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(dir, 'precarga.mjs')).href, `${script}.ts`], {
      cwd: despliegue(), encoding: 'utf8', timeout: 60_000,
      env: { PATH: process.env.PATH, TMPDIR: join(dir, 'tmp'), TEMP: join(dir, 'tmp'), TMP: join(dir, 'tmp'), GITHUB_STEP_SUMMARY: join(dir, 'resumen.md'), ...env },
    });
    const final = JSON.parse(readFileSync(join(dir, 'estado.json'), 'utf8')) as {
      activa: string; llamadas: { args: string[]; env: Record<string, string>; cwd: string; config: string | null; configuracion: object | null }[];
    };
    const resumen = existsSync(join(dir, 'resumen.md')) ? readFileSync(join(dir, 'resumen.md'), 'utf8') : '';
    for (const secreto of [SECRETO, 'token-secreto', 'clave-secreta']) expect(r.stdout + r.stderr + resumen).not.toContain(secreto);
    return { ...final, codigo: r.status, salida: r.stdout, error: r.stderr, resumen, comandos: final.llamadas.map(l => l.args[0]) };
  }
  const paraDesplegar = () => ({ ...CREDENCIALES, BASE_MIGRACION_URL: BASE, COMMIT: NUEVO, ARTEFACTO: join(dir, 'artefacto') });

  test('desplegar migra, publica y escribe en el resumen la versión que queda', () => {
    const r = ejecutar('desplegar', paraDesplegar());
    expect(r).toMatchObject({ codigo: 0, error: '', activa: 'nueva', resumen: expect.stringMatching(/`nueva`/) });
    // Con una ruta mala, la carpeta no existiría y el despliegue saldría en verde sin aplicar nada.
    expect(r.salida).toContain('0001_visitas.sql');
    const deploy = r.llamadas.find(l => l.args[0] === 'deploy');
    expect(deploy?.args).toEqual(['deploy', '--message', NUEVO, '--config', deploy?.config]);
    expect(deploy?.configuracion).toEqual(configuracion({ worker: 'tienda', artefacto: join(dir, 'artefacto'), commit: NUEVO }));
  });

  test('Wrangler solo recibe el entorno que necesita, trabaja en una carpeta temporal y no la deja', () => {
    const r = ejecutar('desplegar', { ...paraDesplegar(), NODE_OPTIONS: '--no-deprecation' });
    expect(r.llamadas.length).toBeGreaterThan(2);
    for (const { env, cwd, config } of r.llamadas) {
      // Windows y macOS añaden las suyas.
      expect(Object.keys(env).filter(n => /BASE|URL|TOKEN|COMMIT|NODE_OPTIONS|GITHUB/.test(n))).toEqual(['CLOUDFLARE_API_TOKEN']);
      expect(env).toMatchObject({ CLOUDFLARE_ACCOUNT_ID: 'cuenta', CLOUDFLARE_API_TOKEN: 'token-secreto', WRANGLER_SEND_METRICS: 'false' });
      expect(existsSync(cwd)).toBe(false);
      expect(cwd.startsWith(despliegue())).toBe(false);
      if (config) expect(existsSync(config)).toBe(false);
    }
  });

  test('si la nueva no está sana, desplegar vuelve atrás y termina en rojo', () => {
    const r = ejecutar('desplegar', paraDesplegar(), { enfermos: [NUEVO] });
    expect(r).toMatchObject({ codigo: 1, activa: 'v2', resumen: expect.stringMatching(/503.*`v2`/s) });
  });

  test('si Wrangler falla, solo se dice el comando y el código', () => {
    const r = ejecutar('desplegar', paraDesplegar(), { falla: 'versions' });
    expect(r).toMatchObject({ codigo: 1, activa: 'v2', comandos: ['deployments', 'versions'] });
    expect(r.salida).toContain('wrangler versions ha fallado (3)');
    expect(r.resumen).toContain('No se ha cambiado');
  });

  test('un artefacto malo se rechaza antes de tocar nada', () => {
    rmSync(join(dir, 'artefacto/servidor'), { recursive: true });
    expect(ejecutar('desplegar', paraDesplegar())).toMatchObject({ codigo: 1, llamadas: [], salida: expect.stringContaining('servidor/index.js') });
  });

  test('un problema de las migraciones se explica, y no se publica', () => {
    escribir('migraciones/0003_otra.sql', 'select 1');
    const r = ejecutar('desplegar', paraDesplegar());
    expect(r).toMatchObject({ codigo: 1, activa: 'v2', salida: expect.stringContaining('0003_otra.sql') });
    expect(r.resumen).toMatch(/las anteriores ya están aplicadas/);
    expect(r.comandos).not.toContain('deploy');
  });

  test('de un error desconocido no se enseña el mensaje', () => {
    escribir('.github/despliegue/node_modules/pg/index.js', `export default { Client: class { constructor() { throw new Error('${SECRETO}'); } } };`);
    expect(ejecutar('desplegar', paraDesplegar())).toMatchObject({ codigo: 1, activa: 'v2', error: '' });
  });

  test('revertir vuelve a la anterior sin la credencial de la base', () => {
    const r = ejecutar('revertir', CREDENCIALES);
    expect(r).toMatchObject({ codigo: 0, error: '', activa: 'v1', resumen: expect.stringMatching(/`v1`/) });
    expect(r.llamadas.at(-1)?.args.slice(0, 4)).toEqual(['rollback', 'v1', '--name', 'tienda']);
  });

  test('revertir a la versión pedida', () =>
    expect(ejecutar('revertir', { ...CREDENCIALES, VERSION: 'v2' }, { activa: 'v1' })).toMatchObject({ codigo: 0, activa: 'v2' }));

  test('revertir a una versión que no vale no llega a pedirlo, y no habla de la base', () => {
    const r = ejecutar('revertir', { ...CREDENCIALES, VERSION: 'otra' });
    expect(r).toMatchObject({ codigo: 1, activa: 'v2', comandos: ['deployments', 'versions'] });
    expect(r.resumen).not.toContain('migraci');
  });

  test.each([
    ['desplegar', 'WORKER, COMMIT, ARTEFACTO, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_SUBDOMINIO, CLOUDFLARE_API_TOKEN, BASE_MIGRACION_URL'],
    ['revertir', 'WORKER, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_SUBDOMINIO, CLOUDFLARE_API_TOKEN'],
  ])('%s sin credenciales termina con código 1 y dice todas las que faltan', (script, faltan) => {
    const r = ejecutar(script, {});
    expect(r).toMatchObject({ codigo: 1, error: '', llamadas: [] });
    expect(r.salida.split('\n')[0]).toBe(`Faltan estas variables o secretos: ${faltan}`);
  });
});
