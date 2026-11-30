// Se carga con `node --import` antes de un envoltorio: sustituye la API de GitHub por un issue en memoria.
// FALSO_ESTADO es el archivo con { etiquetas, abierto, comentarios, fallarEtiquetas }: se lee al empezar y se guarda en cada cambio.
import { readFileSync, writeFileSync } from 'node:fs';

const ruta = process.env.FALSO_ESTADO;
const estado = JSON.parse(readFileSync(ruta, 'utf8'));
const guardar = () => writeFileSync(ruta, JSON.stringify(estado));
const json = (status, datos) => new Response(JSON.stringify(datos), { status, headers: { 'content-type': 'application/json' } });

const issue = () => ({
  number: 7, node_id: 'I', title: 'T', body: 'C', user: { login: 'ana' }, state: estado.abierto ? 'open' : 'closed',
  labels: estado.etiquetas.map(name => ({ name })),
});

globalThis.fetch = async (entrada, opciones = {}) => {
  const { pathname } = new URL(typeof entrada === 'string' ? entrada : entrada.url);
  const peticion = `${opciones.method ?? 'GET'} ${pathname}`;
  const cuerpo = opciones.body ? JSON.parse(opciones.body) : null;
  if (peticion === 'GET /repos/a/b/issues/7') return json(200, issue());
  if (peticion === 'PUT /repos/a/b/issues/7/labels') {
    if (estado.fallarEtiquetas-- > 0) {
      guardar();
      return json(403, { message: 'prohibido' });
    }
    estado.etiquetas = cuerpo.labels;
    guardar();
    return json(200, []);
  }
  if (peticion === 'POST /repos/a/b/issues/7/comments') {
    estado.comentarios.push(cuerpo.body);
    guardar();
    return json(201, {});
  }
  return json(404, { message: 'no existe' });
};
