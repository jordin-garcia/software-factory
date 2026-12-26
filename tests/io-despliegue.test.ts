import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as servidorHttp, type RequestListener, type Server as ServidorHttp } from 'node:http';
import { createServer, Socket, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSecureContext, getCACertificates, setDefaultCACertificates, TLSSocket } from 'node:tls';
import { inspect } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { setTimeout as esperar } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { conPg, ErrorBase, pedirSalud, requeridas, revisarArtefacto } from '../plantillas/web-servidor/.github/despliegue/lib/io.ts';
import { aplicarMigraciones } from '../plantillas/web-servidor/.github/despliegue/lib/migraciones.ts';
import { sentenciasRol } from '../plantillas/web-servidor/.github/despliegue/lib/rol.ts';

// Solo se vigila: espera de verdad salvo donde un test diga otra cosa.
vi.mock('node:timers/promises', async original => { const real = await original<typeof import('node:timers/promises')>(); return { ...real, setTimeout: vi.fn(real.setTimeout) }; });

describe('requeridas', () => {
  afterEach(() => vi.unstubAllEnvs());
  test('devuelve las que se piden', () => {
    vi.stubEnv('T5_UNA', '1');
    vi.stubEnv('T5_OTRA', '2');
    expect(requeridas('T5_UNA', 'T5_OTRA')).toEqual({ T5_UNA: '1', T5_OTRA: '2' });
  });
  test('nombra todas las que faltan, también las vacías, y ningún valor', () => {
    vi.stubEnv('T5_UNA', 'valor-secreto');
    vi.stubEnv('T5_VACIA', '');
    expect(() => requeridas('T5_UNA', 'T5_VACIA', 'T5_NADA')).toThrow(/^Faltan estas variables o secretos: T5_VACIA, T5_NADA$/);
  });
});

/** Un certificado para `localhost` firmado por sí mismo. Se fabrica aquí para no guardar una clave privada en el repositorio. */
function certificado() {
  const der = (tipo: number, ...partes: Buffer[]): Buffer => {
    const cuerpo = Buffer.concat(partes);
    const largo = cuerpo.length < 128 ? [cuerpo.length] : [0x82, cuerpo.length >> 8, cuerpo.length & 255];
    return Buffer.concat([Buffer.from([tipo, ...largo]), cuerpo]);
  };
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecdsaSha256 = der(0x30, der(0x06, Buffer.from('2a8648ce3d040302', 'hex')));
  const nombre = der(0x30, der(0x31, der(0x30, der(0x06, Buffer.from('550403', 'hex')), der(0x0c, Buffer.from('localhost')))));
  const validez = der(0x30, der(0x17, Buffer.from('200101000000Z')), der(0x17, Buffer.from('491231000000Z')));
  const datos = der(0x30, der(0x02, Buffer.from([1])), ecdsaSha256, nombre, validez, nombre, publicKey.export({ type: 'spki', format: 'der' }));
  const firma = der(0x03, Buffer.from([0]), sign('sha256', datos, privateKey));
  const pem = der(0x30, datos, ecdsaSha256, firma).toString('base64').replace(/.{64}/g, '$&\n');
  return { cert: `-----BEGIN CERTIFICATE-----\n${pem}\n-----END CERTIFICATE-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

const CLAVE = 'clave-secreta';
const PRIVADO = 'dato-privado';
const { cert, key } = certificado();
const contexto = createSecureContext({ cert, key });

const mensaje = (tipo: string, cuerpo: Buffer) => {
  const cabecera = Buffer.alloc(5);
  cabecera.write(tipo);
  cabecera.writeInt32BE(cuerpo.length + 4, 1);
  return Buffer.concat([cabecera, cuerpo]);
};
const LISTO = mensaje('Z', Buffer.from('I'));
const BIENVENIDA = Buffer.concat([mensaje('R', Buffer.alloc(4)), LISTO]);
const errorPg = (codigo: string) => mensaje('E', Buffer.from(
  `SFATAL\0VFATAL\0C${codigo}\0M${PRIVADO}\0D${PRIVADO}\0H${PRIVADO}\0W${PRIVADO}\0\0`));

interface Falso { url: string; conexiones: number; abiertas: Set<Socket>; mensajes: string[] }
let servidores: Server[] = [];
/** Un servidor con el principio del protocolo de Postgres. Sin `tls`, contesta que no lo admite. */
async function servidor(p: { arrancar?: (intento: number) => Buffer | null; atender?: (m: Buffer) => Promise<Buffer | null> | Buffer | null; cortar?: boolean; tls?: boolean }): Promise<Falso> {
  const falso: Falso = { url: '', conexiones: 0, abiertas: new Set(), mensajes: [] };
  const s = createServer(crudo => {
    const intento = ++falso.conexiones;
    falso.abiertas.add(crudo);
    crudo.on('error', () => {}).on('close', () => falso.abiertas.delete(crudo));
    crudo.once('data', () => {
      if (p.tls === false) { crudo.write('N'); return; }
      crudo.write('S');
      const seguro = new TLSSocket(crudo, { isServer: true, secureContext: contexto });
      let resto = Buffer.alloc(0);
      let arrancado = false;
      let cola = Promise.resolve();
      const responder = (r: Buffer | null | undefined) => { if (r) seguro.write(r); else seguro.destroy(); };
      seguro.on('error', () => {}).on('data', trozo => {
        resto = Buffer.concat([resto, trozo]);
        for (;;) {
          const inicio = arrancado ? 1 : 0;
          if (resto.length < inicio + 4 || resto.length < inicio + resto.readInt32BE(inicio)) return;
          const uno = resto.subarray(0, inicio + resto.readInt32BE(inicio));
          resto = resto.subarray(uno.length);
          if (!arrancado) { arrancado = true; responder(p.arrancar ? p.arrancar(intento) : BIENVENIDA); continue; }
          falso.mensajes.push(String.fromCharCode(uno[0]));
          cola = cola.then(async () => { if (uno[0] === 0x58) seguro.end(); else responder(await p.atender?.(uno)); if (p.cortar) seguro.end(); });
        }
      });
    });
  });
  servidores.push(s);
  await new Promise<void>(listo => { s.listen(0, 'localhost', listo); });
  falso.url = `postgresql://dueno:${CLAVE}@localhost:${(s.address() as AddressInfo).port}/tienda?sslmode=require&channel_binding=require`;
  return falso;
}

const RAPIDO = { intentos: 3, esperaMs: 1 };
const fallo = (p: Promise<unknown>) => p.then(() => { throw new Error('No ha fallado'); }, (e: Error) => e);
const todo = (e: Error) => [e.message, e.stack, JSON.stringify([e, e.cause]), inspect(e, { depth: 9, showHidden: true })].join('\n');
function sinDatos(error: Error) {
  expect(error).toBeInstanceOf(ErrorBase);
  expect(error.cause).toBeUndefined();
  for (const dato of [CLAVE, PRIVADO, 'localhost', '127.0.0.1', '::1', 'dueno', 'tienda']) expect(todo(error)).not.toContain(dato);
}

describe('conPg', () => {
  const deFabrica = getCACertificates('default');
  beforeAll(() => setDefaultCACertificates([...deFabrica, cert]));
  afterAll(() => setDefaultCACertificates(deFabrica));
  afterEach(async () => {
    const cerrar = servidores.map(s => new Promise(listo => { s.close(listo); }));
    servidores = [];
    await Promise.all(cerrar);
  });

  describe('con una base de verdad detrás', () => {
    let base: PGlite;
    let falso: Falso;
    beforeAll(async () => { base = new PGlite(); await base.exec(sentenciasRol(null)); }, 60_000);
    afterAll(() => base.close());
    const conBase = async () => { falso = await servidor({ atender: async m => Buffer.from(await base.execProtocolRaw(m)) }); };

    test('aplica migraciones, consulta con valores y cierra la conexión', async () => {
      await conBase();
      const migraciones = [{ nombre: '0001_a.sql', sql: 'create table v (a int); insert into v values (1), (2)' }, { nombre: '0002_b.sql', sql: 'insert into v values (3)' }];
      expect(await conPg(falso.url, async c => [await aplicarMigraciones(c, migraciones), await c.consultar('select a from v where a > $1 order by a', [1])], RAPIDO))
        .toEqual([['0001_a.sql', '0002_b.sql'], [{ a: 2 }, { a: 3 }]]);
      expect(falso.mensajes.at(-1)).toBe('X');
      await vi.waitFor(() => expect(falso.abiertas.size).toBe(0));
    });

    test('un error de Postgres solo enseña el código, y no repite nada', async () => {
      await conBase();
      let veces = 0;
      const error = await fallo(conPg(falso.url, c => { veces++; return c.ejecutar(`select '${PRIVADO}'::int`); }, RAPIDO));
      expect(error).toMatchObject({ code: '22P02', message: 'La base respondió con el error 22P02' });
      sinDatos(error);
      expect(veces).toBe(1);
      sinDatos(await fallo(conPg(falso.url, c => c.consultar('select $1::int', [PRIVADO]), RAPIDO)));
    });

    test('al migrar, el código llega al mensaje', async () => {
      await conBase();
      const mala = [{ nombre: '0001_a.sql', sql: 'create table v (a int); insert into v values (1), (2)' }, { nombre: '0002_b.sql', sql: 'insert into v values (3)' },
        { nombre: '0003_c.sql', sql: `insert into v values ('${PRIVADO}')` }];
      expect((await fallo(conPg(falso.url, c => aplicarMigraciones(c, mala), RAPIDO))).message).toBe('0003_c.sql: falló con el código 22P02');
    });

    test('lo que lanza quien la usa pasa igual y no se reintenta, y la conexión se cierra', async () => {
      await conBase();
      const suyo = new Error('mío');
      expect(await fallo(conPg(falso.url, () => { throw suyo; }, RAPIDO))).toBe(suyo);
      expect(falso.conexiones).toBe(1);
      await vi.waitFor(() => expect(falso.abiertas.size).toBe(0));
    });
  });

  test('reintenta la conexión hasta que la base despierta', async () => {
    const falso = await servidor({ arrancar: intento => (intento < 3 ? errorPg('57P03') : BIENVENIDA) });
    expect(await conPg(falso.url, async () => 'bien', RAPIDO)).toBe('bien');
    expect(falso.conexiones).toBe(3);
    await vi.waitFor(() => expect(falso.abiertas.size).toBe(0));
  });

  test('se rinde tras los intentos y solo dice el código', async () => {
    const falso = await servidor({ arrancar: () => errorPg('57P03') });
    const error = await fallo(conPg(falso.url, async () => 'bien', RAPIDO));
    expect(error).toMatchObject({ code: '57P03', message: 'No se ha podido conectar con la base (57P03) tras 3 intentos' });
    sinDatos(error);
    expect(falso.conexiones).toBe(3);
  });

  test.each(['28P01', '28000', '3D000'])('no reintenta %s, que no se arregla esperando', async codigo => {
    const falso = await servidor({ arrancar: () => errorPg(codigo) });
    const error = await fallo(conPg(falso.url, async () => 'bien', RAPIDO));
    expect(error).toMatchObject({ code: codigo, message: `No se ha podido conectar con la base (${codigo})` });
    sinDatos(error);
    expect(falso.conexiones).toBe(1);
  });

  test('un puerto cerrado', async () => {
    const falso = await servidor({});
    await new Promise(listo => { servidores.pop()?.close(listo); });
    const error = await fallo(conPg(falso.url, async () => 'bien', RAPIDO));
    expect(error).toMatchObject({ code: 'ECONNREFUSED', message: 'No se ha podido conectar con la base (ECONNREFUSED) tras 3 intentos' });
    sinDatos(error);
  });

  test('por defecto son 5 intentos, con 3 segundos entre ellos', async () => {
    const falso = await servidor({ arrancar: () => errorPg('57P03') });
    const espera = vi.mocked(esperar);
    espera.mockClear().mockResolvedValue(undefined);
    try {
      expect((await fallo(conPg(falso.url, async () => 'bien'))).message).toMatch(/tras 5 intentos$/);
      expect(falso.conexiones).toBe(5);
      expect(espera.mock.calls).toEqual(Array(4).fill([3000]));
    } finally {
      espera.mockReset();
    }
  });

  test('avisa pronto de que la conexión se ha muerto', async () => {
    const falso = await servidor({});
    const vivo = vi.spyOn(Socket.prototype, 'setKeepAlive');
    try {
      await conPg(falso.url, async () => 'bien', RAPIDO);
      expect(vivo).toHaveBeenCalledWith(true, 10_000);
    } finally {
      vivo.mockRestore();
    }
  });

  test.each(['ep-frio-123-pooler.eu-central-1.neon.invalid', 'EP-frio-123-POOLER.neon.invalid', 'x-pooler'])('rechaza el agrupador de Neon: %s', async servidorNeon => {
    const error = await fallo(conPg(`postgresql://dueno:${CLAVE}@${servidorNeon}/tienda`, async () => 'bien', RAPIDO));
    expect(error.message).toMatch(/conexión directa de Neon.*sin «-pooler»/);
    sinDatos(error);
    expect(todo(error)).not.toMatch(/frio|neon\.invalid|x-pooler/i);
  });

  test('si la base cierra sin decir nada, el mensaje sirve igual', async () => {
    const falso = await servidor({ arrancar: () => null });
    const error = await fallo(conPg(falso.url, async () => 'bien', RAPIDO));
    expect(error.message).toMatch(/^No se ha podido conectar con la base \(.+\) tras 3 intentos$/);
    sinDatos(error);
  });

  test('si se corta a mitad, falla sin tirar el proceso y sin repetir', async () => {
    const falso = await servidor({ atender: () => null });
    let veces = 0;
    const error = await fallo(conPg(falso.url, async c => {
      veces++;
      await c.ejecutar('select 1').catch(() => {});
      await c.ejecutar(`select '${PRIVADO}'`);
    }, RAPIDO));
    expect(error.message).toMatch(/^Se ha perdido la conexión con la base/);
    sinDatos(error);
    expect(veces).toBe(1);
  });

  test('si la base corta con un error mientras no se le pide nada, tampoco tira el proceso', async () => {
    const falso = await servidor({ cortar: true, atender: () => Buffer.concat([mensaje('I', Buffer.alloc(0)), LISTO, errorPg('57P01')]) });
    expect(await conPg(falso.url, async c => {
      await c.ejecutar('');
      await vi.waitFor(() => expect(falso.abiertas.size).toBe(0));
      return 'bien';
    }, RAPIDO)).toBe('bien');
  });

  describe('TLS', () => {
    test.each(['require', 'disable', 'no-verify', 'prefer&uselibpqcompat=true', 'require&uselibpqcompat=true'])(
      'con sslmode=%s rechaza un certificado que no es de fiar, sin reintentar ni avisos', async modo => {
        const falso = await servidor({});
        const avisos = vi.spyOn(process, 'emitWarning').mockImplementation(() => {});
        setDefaultCACertificates(deFabrica);
        try {
          const error = await fallo(conPg(falso.url.replace('sslmode=require', `sslmode=${modo}`), async () => 'bien', RAPIDO));
          expect(error).toMatchObject({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
          sinDatos(error);
          expect(falso.conexiones).toBe(1);
          expect(falso.mensajes).toEqual([]);
          expect(avisos).not.toHaveBeenCalled();
        } finally {
          setDefaultCACertificates([...deFabrica, cert]);
          avisos.mockRestore();
        }
      });

    test('rechaza un certificado de otro nombre', async () => {
      const falso = await servidor({});
      const { address, family } = servidores[0].address() as AddressInfo;
      const error = await fallo(conPg(falso.url.replace('localhost', family === 'IPv6' ? `[${address}]` : address), async () => 'bien', RAPIDO));
      expect(error).toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
      sinDatos(error);
      expect(falso.conexiones).toBe(1);
    });

    test('si el servidor no lo admite, no sigue sin él', async () => {
      const falso = await servidor({ tls: false });
      const error = await fallo(conPg(falso.url, async () => 'bien', RAPIDO));
      expect(error.message).toBe('No se ha podido conectar con la base (el servidor no admite TLS)');
      sinDatos(error);
      expect(falso.conexiones).toBe(1);
    });
  });

  test.each([
    ['vacía', ''], ['que no es una dirección', `${CLAVE} ${PRIVADO}`], ['de otro protocolo', `https://dueno:${CLAVE}@localhost/tienda`],
    ['con el puerto mal', `postgres://dueno:${CLAVE}@localhost:99999/tienda`], ['con un % suelto', `postgres://dueno:${CLAVE}%@localhost/tienda`],
    ['sin contraseña', 'postgres://dueno@localhost/tienda'], ['sin usuario', `postgres://:${CLAVE}@localhost/tienda`],
    ['sin base', `postgres://dueno:${CLAVE}@localhost`], ['sin servidor', `postgres://dueno:${CLAVE}@/tienda`],
  ])('una dirección %s falla sin enseñarla', async (_, url) => {
    const error = await fallo(conPg(url, async () => 'bien', RAPIDO));
    expect(error.message).toMatch(/^La dirección de la base no es válida/);
    sinDatos(error);
  });
});

describe('revisarArtefacto', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'artefacto-'));
    mkdirSync(join(dir, 'bueno/servidor'), { recursive: true });
    mkdirSync(join(dir, 'bueno/interfaz/assets'), { recursive: true });
    writeFileSync(join(dir, 'bueno/servidor/index.js'), '');
    writeFileSync(join(dir, 'bueno/interfaz/index.html'), '');
    writeFileSync(join(dir, 'secreto'), PRIVADO);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const en = (ruta: string) => join(dir, 'bueno', ruta);

  test('acepta una compilación normal', () => expect(() => revisarArtefacto(join(dir, 'bueno'))).not.toThrow());

  test('rechaza un enlace simbólico a un archivo, a cualquier profundidad', () => {
    symlinkSync(join(dir, 'secreto'), en('interfaz/assets/a.txt'));
    expect(() => revisarArtefacto(join(dir, 'bueno'))).toThrow(/interfaz\/assets\/a\.txt/);
  });

  test.each(['servidor/index.js', 'interfaz'])('rechaza que %s sea un enlace', ruta => {
    rmSync(en(ruta), { recursive: true });
    symlinkSync(ruta === 'interfaz' ? dir : join(dir, 'secreto'), en(ruta));
    expect(() => revisarArtefacto(join(dir, 'bueno'))).toThrow(ruta);
  });

  test('rechaza que la carpeta entera sea un enlace', () => {
    symlinkSync(join(dir, 'bueno'), join(dir, 'enlace'));
    expect(() => revisarArtefacto(join(dir, 'enlace'))).toThrow();
  });

  test.skipIf(process.platform === 'win32')('rechaza lo que no es un archivo ni una carpeta', () => {
    expect(spawnSync('mkfifo', [en('interfaz/tubo')]).status).toBe(0);
    expect(() => revisarArtefacto(join(dir, 'bueno'))).toThrow('interfaz/tubo');
  });

  test.each(['servidor/index.js', 'interfaz'])('rechaza que falte %s', ruta => {
    rmSync(en(ruta), { recursive: true });
    expect(() => revisarArtefacto(join(dir, 'bueno'))).toThrow(ruta);
  });

  test('rechaza que el servidor sea una carpeta y la interfaz un archivo', () => {
    rmSync(en('servidor/index.js'));
    mkdirSync(en('servidor/index.js'));
    expect(() => revisarArtefacto(join(dir, 'bueno'))).toThrow('servidor/index.js');
  });

  // El nombre lo elige el código que compila: con un salto de línea podría escribir órdenes para el runner en el registro.
  test.skipIf(process.platform === 'win32')('un nombre con saltos de línea sale en una sola línea', () => {
    symlinkSync('x', en('interfaz/a\n::error::b'));
    expect(() => revisarArtefacto(join(dir, 'bueno'))).toThrow(/^.*$/);
  });
});

describe('pedirSalud', () => {
  let web: ServidorHttp | undefined;
  afterEach(() => { web?.closeAllConnections(); web?.close(); });
  const servir = async (atender: RequestListener) => {
    web = servidorHttp(atender);
    await new Promise<void>(listo => { web!.listen(0, '127.0.0.1', listo); });
    return `http://127.0.0.1:${(web.address() as AddressInfo).port}/salud`;
  };
  const COMMIT = 'a'.repeat(40);

  test.each([200, 503])('devuelve el estado %i y el commit', async estado => {
    const url = await servir((_, r) => { r.writeHead(estado).end(JSON.stringify({ commit: COMMIT })); });
    expect(await pedirSalud(url)).toEqual({ estado, commit: COMMIT });
  });

  test.each(['<html>', 'null', '{}', '{"commit":7}', `{"commit":"${PRIVADO}"}`])('sin un commit que se entienda, es null: %s', async cuerpo => {
    const url = await servir((_, r) => { r.end(cuerpo); });
    expect(await pedirSalud(url)).toEqual({ estado: 200, commit: null });
  });

  test('no sigue las redirecciones', async () => {
    const url = await servir((p, r) => { if (p.url === '/salud') r.writeHead(302, { location: '/otra' }).end(); else r.end(JSON.stringify({ commit: COMMIT })); });
    expect(await pedirSalud(url)).toEqual({ estado: 302, commit: null });
  });

  test.each<[string, RequestListener]>([
    ['no contesta', () => {}],
    ['se queda a medias', (_, r) => { r.writeHead(200).write(`{"commit":"${COMMIT}"`); }],
    ['corta la conexión', (_, r) => { r.destroy(); }],
  ])('si el servidor %s, devuelve null', async (_, atender) => expect(await pedirSalud(await servir(atender), 200)).toBeNull());
});

test('node puede cargar los módulos sin compilar', () => {
  const lib = resolve('plantillas/web-servidor/.github/despliegue/lib');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "const { pathToFileURL } = await import('node:url'); for (const m of ['io', 'migraciones']) await import(pathToFileURL(`${process.argv[1]}/${m}.ts`));", lib], { encoding: 'utf8' });
  expect(r).toMatchObject({ status: 0 });
});
