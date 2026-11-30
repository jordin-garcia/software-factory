// Se carga con `node --import` antes de un envoltorio: sustituye la API de GitHub por un repositorio en memoria.
// FALSO_ESTADO es el archivo con { etiquetas, abierto, comentarios, fallarEtiquetas, issues, fallar }: se lee al empezar y se guarda
// en cada cambio. Los cuatro primeros son del issue 7. `issues` son los demás, por número, y `fallar`, cuántas veces falla cada petición.
import { readFileSync, writeFileSync } from 'node:fs';

const ruta = process.env.FALSO_ESTADO;
const estado = JSON.parse(readFileSync(ruta, 'utf8'));
estado.issues ??= {};
estado.fallar ??= {};
const guardar = () => writeFileSync(ruta, JSON.stringify(estado));
const json = (status, datos) => new Response(JSON.stringify(datos), { status, headers: { 'content-type': 'application/json' } });

const APP = 'factory-app[bot]';
const guardado = n => (n === '7' ? { titulo: 'T', cuerpo: 'C', autor: 'ana', ...estado } : estado.issues[n]);
const issue = n => {
  const { titulo, cuerpo, autor, etiquetas, abierto } = guardado(n);
  return { number: Number(n), node_id: `I${n}`, title: titulo, body: cuerpo, user: { login: autor }, state: abierto ? 'open' : 'closed', labels: etiquetas.map(name => ({ name })) };
};
/** El objeto que se guarda de un issue: el del 7 es el estado mismo. */
const objeto = n => (n === '7' ? estado : estado.issues[n]);

function responder(peticion, cuerpo) {
  if (peticion === 'GET /repos/a/b/issues') return json(200, ['7', ...Object.keys(estado.issues)].map(issue));
  if (peticion === 'POST /repos/a/b/issues') {
    const n = Math.max(7, ...Object.keys(estado.issues).map(Number)) + 1;
    estado.issues[n] = { titulo: cuerpo.title, cuerpo: cuerpo.body, autor: APP, etiquetas: cuerpo.labels, abierto: true, comentarios: [] };
    return json(201, issue(String(n)));
  }
  const m = /^(GET|PUT|POST) \/repos\/a\/b\/issues\/(\d+)(\/labels|\/comments)?$/.exec(peticion);
  if (!m || !guardado(m[2])) return json(404, { message: 'no existe' });
  const [, metodo, n, sub] = m;
  if (metodo === 'GET' && !sub) return json(200, issue(n));
  if (metodo === 'GET' && sub === '/comments') {
    return json(200, objeto(n).comentarios.map(body => ({ body, user: { login: APP }, created_at: '2026-01-01T00:00:00Z' })));
  }
  if (metodo === 'PUT' && sub === '/labels') {
    objeto(n).etiquetas = cuerpo.labels;
    return json(200, []);
  }
  if (metodo === 'POST' && sub === '/comments') {
    objeto(n).comentarios.push(cuerpo.body);
    return json(201, {});
  }
  return json(404, { message: 'no existe' });
}

globalThis.fetch = async (entrada, opciones = {}) => {
  const { pathname } = new URL(typeof entrada === 'string' ? entrada : entrada.url);
  const peticion = `${opciones.method ?? 'GET'} ${pathname}`;
  const falla = peticion === 'PUT /repos/a/b/issues/7/labels' && estado.fallarEtiquetas-- > 0;
  if (falla || estado.fallar[peticion]-- > 0) {
    guardar();
    return json(403, { message: 'prohibido' });
  }
  const respuesta = responder(peticion, opciones.body ? JSON.parse(opciones.body) : null);
  guardar();
  return respuesta;
};
