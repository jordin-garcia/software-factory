// Se carga con `node --import` antes de encender.ts o apagar.ts: sustituye la API de GitHub por un proyecto en memoria.
// FALSO_ESTADO es el archivo con { variable, crear, flujo, lanzamiento }: el estado HTTP con el que responde cada petición (por omisión,
// 204, 201, 200 y 200). `flujo` también puede ser el estado del flujo, como 'disabled_inactivity'.
// En `peticiones` se guarda cada una con su token y su cuerpo.
import { readFileSync, writeFileSync } from 'node:fs';

const ruta = process.env.FALSO_ESTADO;
const estado = JSON.parse(readFileSync(ruta, 'utf8'));
estado.peticiones = [];
const json = (status, datos) => new Response(JSON.stringify(datos), { status, headers: { 'content-type': 'application/json' } });
const vacia = status => new Response(null, { status });
const error = status => json(status, { message: `falso ${status}` });

function responder(peticion) {
  const sub = peticion.replace('/repos/jordin-garcia/proyecto-prueba', '');
  if (sub === 'PATCH /actions/variables/FACTORY_ACTIVA') {
    const s = estado.variable ?? 204;
    return s < 300 ? vacia(s) : error(s);
  }
  if (sub === 'POST /actions/variables') {
    const s = estado.crear ?? 201;
    return s < 300 ? json(s, {}) : error(s);
  }
  if (sub === 'GET /actions/workflows/factory.yml') {
    const f = estado.flujo ?? 'active';
    return typeof f === 'number' ? error(f) : json(200, { id: 1, path: '.github/workflows/factory.yml', state: f });
  }
  if (sub === 'POST /actions/workflows/factory.yml/dispatches') {
    const s = estado.lanzamiento ?? 200;
    if (s === 200) return json(200, { workflow_run_id: 99, run_url: 'https://api.github.com/x', html_url: 'https://github.com/jordin-garcia/proyecto-prueba/actions/runs/99' });
    return s < 300 ? vacia(s) : error(s);
  }
  return error(404);
}

globalThis.fetch = async (entrada, o = {}) => {
  const { pathname } = new URL(entrada);
  const peticion = `${o.method ?? 'GET'} ${decodeURIComponent(pathname)}`;
  estado.peticiones.push({ peticion, token: new Headers(o.headers).get('authorization'), cuerpo: o.body ? JSON.parse(o.body) : null });
  writeFileSync(ruta, JSON.stringify(estado));
  return responder(peticion);
};
