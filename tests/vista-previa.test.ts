import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { configuracion, esVistaPreviaInexistente, urlVistaPrevia } from '../plantillas/web-servidor/.github/despliegue/lib/cloudflare.ts';
import { ErrorDespliegue } from '../plantillas/web-servidor/.github/despliegue/lib/errores.ts';
import { conUsuario, crearClienteNeon, ramasSobrantes, recrearRama, type ClienteNeon } from '../plantillas/web-servidor/.github/despliegue/lib/neon.ts';
import { crearEscenario, CREDENCIALES, SECRETO, sha, type Escenario } from './fixtures/scripts-despliegue.ts';

const fixture = (nombre: string) => readFileSync(join('tests/fixtures/wrangler', nombre), 'utf8');
const fallo = (p: Promise<unknown>) => p.then(() => { throw new Error('No ha fallado'); }, (e: Error) => e);

describe('salidas de Wrangler', () => {
  const salida = (url: unknown) => JSON.stringify({ preview: { urls: [url] } });

  test('la dirección es la de la vista previa, no la de ese despliegue', () =>
    expect(urlVistaPrevia(fixture('preview.json'))).toBe('https://pr-1-supuestos-pruebas.ejemplo.workers.dev'));

  test.each(['http://a.b.workers.dev', 'https://a.example.com', 'https://workers.dev.example.com', 'https://a.example.com/.workers.dev',
    'https://u:p@a.b.workers.dev', 'https://a.b.workers.dev:8443', 'https://a.b.workers.dev/otra', 'https://a.b.workers.dev\nurl=x', `${SECRETO}`, 7, null])(
    'rechaza %j sin enseñarla', url => {
      expect(() => urlVistaPrevia(salida(url))).toThrow(ErrorDespliegue);
      expect(() => urlVistaPrevia(salida(url))).toThrow(/^No se entiende lo que ha contestado Wrangler al pedirle la vista previa$/);
    });

  test.each(['', 'null', '{}', '{"preview":{"urls":[]}}', SECRETO])('rechaza una salida que no se entiende: %j', json =>
    expect(() => urlVistaPrevia(json)).toThrow(ErrorDespliegue));

  test('reconoce por el código que la vista previa no existía', () => {
    expect(esVistaPreviaInexistente(JSON.parse(fixture('preview-delete-inexistente.json')).error)).toBe(true);
    for (const otra of ['', 'Preview not found', '[code: 100250]', '[code: 10007]', '10025']) expect(esVistaPreviaInexistente(otra)).toBe(false);
  });
});

describe('conUsuario', () => {
  test('cambia el usuario y la contraseña y conserva el resto', () =>
    expect(conUsuario('postgresql://dueno:cla%40ve@ep-a.neon.invalid/tienda?sslmode=require', 'aplicacion', 'c1'))
      .toBe('postgresql://aplicacion:c1@ep-a.neon.invalid/tienda?sslmode=require'));
  test('una dirección mala falla sin enseñarla', () => {
    expect(() => conUsuario(SECRETO, 'aplicacion', 'c1')).toThrow(ErrorDespliegue);
    expect(() => conUsuario(SECRETO, 'aplicacion', 'c1')).not.toThrow(SECRETO);
  });
});

test('ramasSobrantes nunca devuelve la principal ni otros nombres', () => {
  expect(ramasSobrantes(['main', 'pr-3', 'pr-4', 'pr-x', 'otra-pr-5'], [4])).toEqual([3]);
  expect(ramasSobrantes(['pr-03', 'pr-0', 'pr-3-copia', 'PR-3', 'pr-3\n', 'pr--3', 'pr-3.5', 'pr-', 'pr-99999999999999999999'], [])).toEqual([]);
  expect(ramasSobrantes(['pr-3', 'pr-3'], [])).toEqual([3]);
});

test('recrea la rama si ya existía', async () => {
  const hecho: string[] = [];
  const neon: ClienteNeon = {
    ramas: async () => [{ id: 'br-main', nombre: 'main' }, { id: 'br-1', nombre: 'pr-1' }, { id: 'br-11', nombre: 'pr-11' }],
    borrar: async id => { hecho.push(`borrar ${id}`); },
    crear: async nombre => { hecho.push(`crear ${nombre}`); return 'br-nueva'; },
    conexion: async () => '',
  };
  expect(await recrearRama(neon, 'pr-1')).toBe('br-nueva');
  expect(hecho).toEqual(['borrar br-1', 'crear pr-1']);
});

describe('el cliente de Neon', () => {
  const RAIZ = 'https://console.neon.tech/api/v2/projects/proyecto';
  type Contesta = { estado?: number; cuerpo?: unknown } | Error;
  /** Contesta en orden a cada petición. Se repite la última. El reloj es falso: `segundos` dice cuánto ha esperado. */
  function cliente(...respuestas: Contesta[]) {
    let ms = 0;
    const peticiones: { linea: string; cuerpo: unknown; opciones: RequestInit }[] = [];
    const falso = (async (url, opciones = {}) => {
      peticiones.push({ linea: `${opciones.method ?? 'GET'} ${String(url).replace(RAIZ, '')}`, cuerpo: opciones.body && JSON.parse(String(opciones.body)), opciones });
      const r = respuestas.length > 1 ? respuestas.shift()! : respuestas[0];
      if (r instanceof Error) throw r;
      const { estado = 200, cuerpo } = r;
      return new Response(cuerpo === undefined ? null : typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status: estado });
    }) as typeof fetch;
    const neon = crearClienteNeon({ clave: 'clave-neon', proyecto: 'proyecto', fetch: falso, dormir: async n => { ms += n; }, ahora: () => ms });
    return { neon, peticiones, lineas: () => peticiones.map(p => p.linea), segundos: () => ms / 1000 };
  }
  const op = (id: string, status: string) => ({ id, status, action: 'create_branch' });
  const rama = (id: string, name = 'pr-1') => ({ id, name, current_state: 'init' });

  test('toda petición lleva la clave, un límite de tiempo y no sigue redirecciones', async () => {
    const c = cliente({ cuerpo: { branches: [] } });
    await c.neon.ramas();
    for (const { opciones } of c.peticiones) {
      expect(opciones).toMatchObject({ headers: { authorization: 'Bearer clave-neon' }, redirect: 'error', signal: expect.any(AbortSignal) });
    }
  });

  test('lee todas las páginas de ramas', async () => {
    const c = cliente({ cuerpo: { branches: [rama('br-1')], pagination: { next: 'a/b=' } } }, { cuerpo: { branches: [rama('br-2', 'main')], pagination: { next: 'c' } } },
      { cuerpo: { branches: [], pagination: { next: 'c' } } });
    expect(await c.neon.ramas()).toEqual([{ id: 'br-1', nombre: 'pr-1' }, { id: 'br-2', nombre: 'main' }]);
    expect(c.lineas()).toEqual(['GET /branches?limit=100', 'GET /branches?limit=100&cursor=a%2Fb%3D', 'GET /branches?limit=100&cursor=c']);
  });

  test('crea la rama desde la principal, con cómputo, y espera a que Neon acabe todas las operaciones', async () => {
    const c = cliente({ estado: 201, cuerpo: { branch: rama('br-1'), operations: [op('a', 'running'), op('b', 'scheduling')] } },
      { cuerpo: { operation: op('a', 'finished') } }, { cuerpo: { operation: op('b', 'running') } }, { cuerpo: { operation: op('b', 'failed') } }, { cuerpo: { operation: op('b', 'finished') } });
    expect(await c.neon.crear('pr-1')).toBe('br-1');
    expect(c.lineas()).toEqual(['POST /branches', 'GET /operations/a', 'GET /operations/b', 'GET /operations/b', 'GET /operations/b']);
    expect(c.peticiones[0].cuerpo).toEqual({ branch: { name: 'pr-1' }, endpoints: [{ type: 'read_write' }] });
  });

  test('borra la rama y espera a que acabe', async () => {
    const c = cliente({ cuerpo: { branch: rama('br-1'), operations: [op('a', 'running'), op('b', 'skipped')] } }, { cuerpo: { operation: op('a', 'finished') } });
    await c.neon.borrar('br-1');
    expect(c.lineas()).toEqual(['DELETE /branches/br-1', 'GET /operations/a']);
  });

  test.each([204, 404])('borrar una rama que ya no está no es un fallo (%i)', async estado => {
    const c = cliente({ estado });
    await c.neon.borrar('br-1');
    expect(c.peticiones).toHaveLength(1);
  });

  test.each([423, 503, 429])('con el proyecto ocupado (%i), vuelve a pedirlo', async estado => {
    const c = cliente({ estado, cuerpo: SECRETO }, { estado, cuerpo: SECRETO }, { estado: 201, cuerpo: { branch: rama('br-1'), operations: [] } });
    expect(await c.neon.crear('pr-1')).toBe('br-1');
    expect(c.lineas()).toEqual(['POST /branches', 'POST /branches', 'POST /branches']);
    expect(c.segundos()).toBeGreaterThan(0);
  });

  test('ocupado para siempre, se rinde', async () => {
    const c = cliente({ estado: 423 });
    expect((await fallo(c.neon.borrar('br-1'))).message).toContain('HTTP 423');
    expect(c.segundos()).toBeGreaterThan(60);
    expect(c.segundos()).toBeLessThanOrEqual(120);
  });

  test('una operación que no acaba tiene un límite', async () => {
    const c = cliente({ estado: 201, cuerpo: { branch: rama('br-1'), operations: [op('a', 'running')] } }, { cuerpo: { operation: op('a', 'running') } });
    expect((await fallo(c.neon.crear('pr-1'))).message).toMatch(/120 segundos/);
    expect(c.segundos()).toBeGreaterThan(60);
    expect(c.segundos()).toBeLessThanOrEqual(120);
  });

  test.each(['error', 'cancelled'])('una operación que acaba en %s es un fallo', async estado => {
    const c = cliente({ cuerpo: { branch: rama('br-1'), operations: [{ ...op('a', estado), error: SECRETO }] } });
    const error = await fallo(c.neon.borrar('br-1'));
    expect(error).toBeInstanceOf(ErrorDespliegue);
    expect(error.message).not.toContain(SECRETO);
  });

  test('si se corta la red, repite lo que solo lee y no lo que cambia algo', async () => {
    const lee = cliente(new Error(SECRETO), { cuerpo: { branches: [] } });
    expect(await lee.neon.ramas()).toEqual([]);
    const crea = cliente(new Error(SECRETO), { cuerpo: { branch: rama('br-1'), operations: [] } });
    const error = await fallo(crea.neon.crear('pr-1'));
    expect(error.message).toContain('no contesta');
    expect(error.message).not.toContain(SECRETO);
    expect(crea.peticiones).toHaveLength(1);
  });

  test('un error de la API de Neon no muestra la clave ni la respuesta', async () => {
    for (const hacer of [(n: ClienteNeon) => n.ramas(), (n: ClienteNeon) => n.borrar('br-1'), (n: ClienteNeon) => n.crear('pr-1'), (n: ClienteNeon) => n.conexion('br-1')]) {
      const error = await fallo(hacer(cliente({ estado: 422, cuerpo: { message: `${SECRETO} clave-neon` } }).neon));
      expect(error).toBeInstanceOf(ErrorDespliegue);
      expect(error.message).toMatch(/^No se ha podido .* en Neon \(HTTP 422\)/);
      expect(`${error.message}${error.stack}${String(error.cause)}`).not.toMatch(/dato-privado|clave-neon/);
    }
  });

  test('si Neon rechaza crear la rama, recuerda el límite del plan', async () =>
    expect((await fallo(cliente({ estado: 422 }).neon.crear('pr-1'))).message).toContain('10 ramas'));

  test.each<Contesta>([{ estado: 423 }, { estado: 429 }, { estado: 503 }, { estado: 500 }, new Error('red')])('si falla por otra cosa, no habla del límite: %j', async respuesta =>
    expect((await fallo(cliente(respuesta).neon.crear('pr-1'))).message).not.toContain('10 ramas'));

  test('si Neon rechaza otra petición, tampoco', async () =>
    expect((await fallo(cliente({ estado: 422 }).neon.borrar('br-1'))).message).not.toContain('10 ramas'));

  test.each<[string, unknown]>([['no es JSON', SECRETO], ['está vacía', ''], ['no trae la rama', {}], ['trae un identificador raro', { branch: rama('../../otro'), operations: [] }],
    ['no trae operaciones', { branch: rama('br-1') }], ['trae una operación rara', { branch: rama('br-1'), operations: [op('../a', 'running')] }]])(
    'una respuesta que %s falla sin enseñarla', async (_, cuerpo) => {
      const error = await fallo(cliente({ cuerpo }).neon.crear('pr-1'));
      expect(error).toBeInstanceOf(ErrorDespliegue);
      expect(error.message).toMatch(/^No se entiende lo que ha contestado Neon/);
    });

  describe('conexion', () => {
    const base = (name: string, owner_name: string) => ({ id: 1, name, owner_name });
    test('pide la dirección directa de la base que hay, con su dueño', async () => {
      const c = cliente({ cuerpo: { databases: [base('mi base', 'ana')] } }, { cuerpo: { uri: 'postgresql://ana:x@ep/mi%20base' } });
      expect(await c.neon.conexion('br-1')).toBe('postgresql://ana:x@ep/mi%20base');
      expect(c.lineas()).toEqual(['GET /branches/br-1/databases', 'GET /connection_uri?branch_id=br-1&database_name=mi+base&role_name=ana&pooled=false']);
    });
    test.each([[[]], [[base('a', 'ana'), base('b', 'ana')]]])('si no hay una sola base, lo dice en vez de elegir', async databases =>
      expect((await fallo(cliente({ cuerpo: { databases } }).neon.conexion('br-1'))).message).toMatch(/una sola base/));
  });
});

describe('los scripts', { timeout: 90_000 }, () => {
  const COMMIT = sha('c');
  const URL_7 = 'https://pr-7-tienda-pruebas.equipo.workers.dev';
  const { CLOUDFLARE_SUBDOMINIO: _, ...CLOUDFLARE } = CREDENCIALES;
  const NEON = { ...CLOUDFLARE, WORKER: 'tienda-pruebas', NEON_PROYECTO_PRUEBAS: 'proyecto-pruebas', NEON_API_KEY: 'clave-neon' };
  const GITHUB = { GITHUB_REPOSITORY: 'ana/tienda', TOKEN_GITHUB: 'token-github' };
  const vista = { commit: sha('a'), secretos: {} };
  const rama = (n: number) => ({ id: `br-${n}`, name: `pr-${n}` });
  const MAIN = { id: 'br-main', name: 'main' };
  let escenario: Escenario;
  beforeEach(() => { escenario = crearEscenario(); });
  afterEach(() => escenario.borrar());

  describe('vista-previa', () => {
    const crear = (env: object = {}, estado: object = {}) =>
      escenario.ejecutar('vista-previa', { ...NEON, PR: '7', COMMIT, ARTEFACTO: join(escenario.dir, 'artefacto'), ...env }, { ramas: [MAIN], ...estado });

    test('recrea la base, migra, publica, comprueba la salud y deja la dirección', () => {
      const r = crear({}, { ramas: [MAIN, rama(7), rama(70)] });
      expect(r).toMatchObject({ codigo: 0, error: '', salidas: `url=${URL_7}\n` });
      expect(r.pasos).toEqual(['neon GET /branches', 'neon DELETE /branches/br-7', 'neon POST /branches', 'neon GET /branches/br-nueva/databases',
        'neon GET /connection_uri', 'base br-nueva.neon.invalid', 'wrangler preview']);
      expect(r.ramas.map(x => x.name)).toEqual(['main', 'pr-70', 'pr-7']);
      expect(r.conexiones).toEqual([{ host: 'br-nueva.neon.invalid', user: 'dueno', password: 'clave-secreta', database: 'tienda' }]);
      expect(r.salida).toContain('0001_visitas.sql');
      expect(r.resumen).toContain(URL_7);
      expect(r.resumen).not.toContain('Versión publicada');
    });

    test('el Worker recibe la dirección del usuario aplicacion, y su clave se oculta antes de nada', () => {
      const r = crear();
      const { BASE_URL, ...otros } = r.vistas['pr-7'].secretos;
      expect(otros).toEqual({});
      const [, clave] = /^postgresql:\/\/aplicacion:([0-9a-f]{64})@br-nueva\.neon\.invalid\/tienda\?sslmode=require$/.exec(BASE_URL) ?? [];
      expect(clave).toBeDefined();
      const [primera, ...resto] = r.salida.split('\n');
      expect(primera).toBe(`::add-mask::${clave}`);
      expect(resto.join('\n') + r.resumen + r.salidas).not.toContain(clave);
      expect(JSON.stringify(r.llamadas)).not.toContain(clave);
      expect(crear().vistas['pr-7'].secretos.BASE_URL).not.toBe(BASE_URL);
    });

    test('Wrangler recibe el nombre, el commit como mensaje y los secretos en su carpeta temporal, que se borra', () => {
      const [llamada] = crear().llamadas;
      const { args, cwd, config, secretos, env } = llamada;
      expect(args).toEqual(['preview', '--name', 'pr-7', '--message', COMMIT, '--json', '--config', config, '--secrets-file', secretos]);
      expect(llamada.configuracion).toEqual(configuracion({ worker: 'tienda-pruebas', artefacto: join(escenario.dir, 'artefacto'), commit: COMMIT }));
      expect(secretos!.startsWith(cwd)).toBe(true);
      expect(() => readFileSync(secretos!)).toThrow(/ENOENT/);
      expect(Object.keys(env).filter(n => /NEON|BASE|GITHUB/.test(n))).toEqual([]);
    });

    test('si no está sana, termina en rojo y dice por qué', () => {
      const r = crear({}, { enfermos: [COMMIT] });
      expect(r).toMatchObject({ codigo: 1, error: '', resumen: expect.stringMatching(/no está sana.*503/s) });
    });

    test.each(['', '0', '-1', '7a', '7\n::error::x', '../7', '07'])('un número de PR que no lo es no toca nada: %j', PR =>
      expect(crear({ PR })).toMatchObject({ codigo: 1, pasos: [] }));

    test('un artefacto o unas migraciones malas se rechazan antes de tocar nada', () => {
      escenario.escribir('migraciones/0003_otra.sql', 'select 1');
      expect(crear()).toMatchObject({ codigo: 1, pasos: [], salida: expect.stringContaining('0003_otra.sql') });
      rmSync(join(escenario.dir, 'artefacto/interfaz'), { recursive: true });
      expect(crear()).toMatchObject({ codigo: 1, pasos: [], salida: expect.stringContaining('interfaz') });
    });

    test('si falla una migración, dice cuál y el código, y no publica', () => {
      escenario.escribir('migraciones/0002_mala.sql', `select '${SECRETO}'::int`);
      const r = crear();
      expect(r).toMatchObject({ codigo: 1, vistas: {}, salida: expect.stringContaining('0002_mala.sql: falló con el código 22P02') });
    });

    test.each([['preview', {}], ['una dirección que no vale', { url: `https://${SECRETO}.example.com` }]])('si Wrangler falla (%s), no deja dirección ni enseña lo que escribió', (falla, estado) =>
      expect(crear({}, { falla, ...estado })).toMatchObject({ codigo: 1, error: '', salidas: '' }));

    test('si Neon falla, no publica', () =>
      expect(crear({}, { fallan: ['POST /branches'] })).toMatchObject({ codigo: 1, vistas: {}, salida: expect.stringContaining('HTTP 500') }));
  });

  describe('limpiar, al cerrar un PR', () => {
    const limpiar = (estado: object) => escenario.ejecutar('limpiar', { ...NEON, ...GITHUB, PR: '7' }, estado);

    test('al limpiar, borra la vista previa y después la rama', () => {
      const r = limpiar({ ramas: [MAIN, rama(7), rama(8)], vistas: { 'pr-7': vista, 'pr-8': vista } });
      expect(r).toMatchObject({ codigo: 0, error: '', ramas: [MAIN, rama(8)], vistas: { 'pr-8': vista } });
      expect(r.pasos).toEqual(['wrangler preview delete pr-7', 'neon GET /branches', 'neon DELETE /branches/br-7']);
      expect(r.llamadas[0].args).toEqual(['preview', 'delete', '--worker-name', 'tienda-pruebas', '--name', 'pr-7', '--skip-confirmation']);
      expect(r.resumen).not.toContain('ersión publicada');
    });

    test('si no se puede borrar la vista previa, conserva la rama para reintentarlo', () =>
      expect(limpiar({ ramas: [MAIN, rama(7)], vistas: { 'pr-7': vista }, atascadas: ['pr-7'] })).toMatchObject({ codigo: 1, ramas: [MAIN, rama(7)] }));

    test('si la vista previa no existía, borra la rama igual', () =>
      expect(limpiar({ ramas: [MAIN, rama(7)] })).toMatchObject({ codigo: 0, ramas: [MAIN] }));

    test('si no hay rama, borra la vista previa igual', () =>
      expect(limpiar({ ramas: [MAIN], vistas: { 'pr-7': vista } })).toMatchObject({ codigo: 0, vistas: {} }));

    test('si no queda nada, termina bien', () => expect(limpiar({ ramas: [MAIN] })).toMatchObject({ codigo: 0 }));

    test('si no se puede borrar la rama, termina en rojo', () =>
      expect(limpiar({ ramas: [rama(7)], fallan: ['DELETE /branches/br-7'] })).toMatchObject({ codigo: 1, salida: expect.stringContaining('HTTP 500') }));

    // La limpieza diaria busca por ramas: sin rama, no encuentra la vista previa.
    test('si falla y ya no hay rama, dice que hay que repetirla a mano', () =>
      expect(limpiar({ vistas: { 'pr-7': vista }, atascadas: ['pr-7'] })).toMatchObject({ codigo: 1, resumen: expect.stringMatching(/diaria.*mientras quede la rama.*Si ya no queda.*a mano/) }));
  });

  describe('limpiar, cada día', () => {
    const limpiar = (estado: object) => escenario.ejecutar('limpiar', { ...NEON, ...GITHUB, PR: '' }, estado);
    const PULLS = 'github GET /repos/ana/tienda/pulls';

    test('lee las ramas antes que los PR abiertos, y borra solo las de PR cerrados', () => {
      const r = limpiar({ ramas: [MAIN, rama(3), rama(4)], vistas: { 'pr-3': vista, 'pr-4': vista }, abiertos: [4] });
      expect(r).toMatchObject({ codigo: 0, error: '', ramas: [MAIN, rama(4)], vistas: { 'pr-4': vista } });
      expect(r.pasos.slice(0, 2)).toEqual(['neon GET /branches', PULLS]);
      expect(r.salida).toContain('pr-3');
    });

    test('mira todas las páginas de PR abiertos', () => {
      const abiertos = Array.from({ length: 201 }, (_, i) => 500 - i);
      expect(limpiar({ ramas: [rama(300), rama(299)], abiertos })).toMatchObject({ codigo: 0, ramas: [rama(300)] });
    });

    test('si una falla, sigue con las demás y termina en rojo', () => {
      const r = limpiar({ ramas: [rama(3), rama(4), rama(5)], vistas: { 'pr-3': vista, 'pr-5': vista }, atascadas: ['pr-3'], fallan: ['DELETE /branches/br-4'] });
      expect(r).toMatchObject({ codigo: 1, ramas: [rama(3), rama(4)], vistas: { 'pr-3': vista } });
      expect(r.salida).toMatch(/pr-3.*pr-4/s);
    });

    test('mira cada PR justo antes de borrar lo suyo, y se salta el que está abierto', () => {
      const r = limpiar({ ramas: [rama(3), rama(4)], vistas: { 'pr-3': vista, 'pr-4': vista }, reabiertos: [3] });
      expect(r).toMatchObject({ codigo: 0, ramas: [rama(3)], vistas: { 'pr-3': vista } });
      expect(r.pasos.slice(-4)).toEqual([`${PULLS}/3`, `${PULLS}/4`, 'wrangler preview delete pr-4', 'neon DELETE /branches/br-4']);
      expect(r.salida).toContain('pr-4');
      expect(r.salida).not.toContain('pr-3');
    });

    test('si no puede leer un PR, no borra lo suyo, sigue con los demás y termina en rojo', () => {
      const r = limpiar({ ramas: [rama(3), rama(4)], vistas: { 'pr-3': vista, 'pr-4': vista }, fallan: ['GET /repos/ana/tienda/pulls/3'] });
      expect(r).toMatchObject({ codigo: 1, ramas: [rama(3)], vistas: { 'pr-3': vista }, salida: expect.stringMatching(/pr-3: .*HTTP 500/) });
    });

    test('si no puede leer los PR, no borra nada', () =>
      expect(limpiar({ ramas: [rama(3)], fallan: ['GET /repos/ana/tienda/pulls'] })).toMatchObject({ codigo: 1, ramas: [rama(3)], llamadas: [] }));

    test('si no sobra ninguna, termina bien', () => expect(limpiar({ ramas: [MAIN] })).toMatchObject({ codigo: 0, llamadas: [] }));
  });

  const COMUNES = 'CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, NEON_PROYECTO_PRUEBAS, NEON_API_KEY';
  test.each([['vista-previa', `WORKER, PR, COMMIT, ARTEFACTO, ${COMUNES}`], ['limpiar', `WORKER, ${COMUNES}, GITHUB_REPOSITORY, TOKEN_GITHUB`]])(
    '%s sin credenciales termina con código 1 y dice todas las que faltan', (script, faltan) => {
      const r = escenario.ejecutar(script, {});
      expect(r).toMatchObject({ codigo: 1, error: '', pasos: [] });
      expect(r.salida.split('\n')[0]).toBe(`Faltan estas variables o secretos: ${faltan}`);
    });
});
