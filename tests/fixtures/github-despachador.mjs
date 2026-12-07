// Se carga con `node --import` antes de actualizar-despachador.ts: sustituye la API de GitHub por un proyecto en memoria.
// FALSO_ESTADO es el archivo con { contenido, plantilla, abiertos, comparacion }. En `peticiones` se guarda cada una con su token, su consulta y su cuerpo.
import { readFileSync, writeFileSync } from 'node:fs';

const ruta = process.env.FALSO_ESTADO;
const estado = JSON.parse(readFileSync(ruta, 'utf8'));
estado.peticiones = [];
const json = (status, datos) => new Response(JSON.stringify(datos), { status, headers: { 'content-type': 'application/json' } });

function responder(peticion) {
  if (/^GET \/repos\/a\/software-factory\/compare\//.test(peticion)) return json(200, { status: estado.comparacion ?? 'identical' });
  if (peticion.startsWith('GET /repos/a/software-factory/contents/')) {
    return json(200, { type: 'file', sha: 'plantilla', content: Buffer.from(estado.plantilla).toString('base64') });
  }
  const sub = peticion.replace('/repos/jordin-garcia/proyecto-prueba', '');
  if (sub.startsWith('GET /contents/')) return json(200, { type: 'file', sha: 'blob', content: Buffer.from(estado.contenido).toString('base64') });
  if (sub === 'GET /pulls') return json(200, estado.abiertos ?? []);
  if (sub === 'GET /branches/main') return json(200, { commit: { sha: 'c'.repeat(40) } });
  if (sub === 'POST /pulls') return json(201, { number: 20 });
  return json(201, {});
}

globalThis.fetch = async (entrada, o = {}) => {
  const { pathname, search } = new URL(entrada);
  const peticion = `${o.method ?? 'GET'} ${decodeURIComponent(pathname)}`;
  estado.peticiones.push({ peticion, consulta: search, token: new Headers(o.headers).get('authorization'), cuerpo: o.body ? JSON.parse(o.body) : null });
  writeFileSync(ruta, JSON.stringify(estado));
  return responder(peticion);
};
