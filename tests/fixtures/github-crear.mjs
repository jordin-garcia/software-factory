// Se carga con `node --import` antes de crear-proyecto.ts: sustituye GitHub por uno en memoria. Nada sale a la red.
// FALSO_ESTADO es el archivo con lo que hay en GitHub, y dura entre ejecuciones:
// { repo, config, variables, etiquetas, issues, pages, pagesTrasPush, entornos }. `config` es el .factory/config.json de main (null: main lo tiene
// sin él; sin definir: no hay main). `sucesos` guarda en orden cada petición con su cuerpo, cada `gh` con su entrada y cada `git push`.
// REMOTO es el repositorio local que hace de https://github.com/ana/<nombre>.git.
import childProcess from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const { FALSO_ESTADO: ruta, REMOTO } = process.env;
const estado = JSON.parse(readFileSync(ruta, 'utf8'));
for (const [clave, vacio] of Object.entries({ variables: {}, etiquetas: [], issues: [], entornos: {} })) estado[clave] ??= vacio;
estado.sucesos = [];
const anotar = suceso => {
  estado.sucesos.push(suceso);
  writeFileSync(ruta, JSON.stringify(estado));
};

const lanzar = childProcess.spawnSync;
childProcess.spawnSync = (programa, args, opciones) => {
  if (programa === 'gh') {
    anotar({ que: `gh ${args.join(' ')}`, entrada: opciones.input });
    return { status: 0, stdout: null, stderr: '' };
  }
  if (programa !== 'git') return lanzar(programa, args, opciones);
  const r = lanzar(programa, args.map(a => (a.startsWith('https://github.com/') ? REMOTO : a)), opciones);
  if (args[0] === 'push') {
    if (args.some(a => a.startsWith('https://'))) estado.config = lanzar('git', ['show', 'HEAD:.factory/config.json'], { cwd: opciones.cwd, encoding: 'utf8' }).stdout;
    anotar({ que: `git ${args.join(' ')}` });
  }
  return r;
};
syncBuiltinESMExports();

const json = (status, datos) => new Response(status === 204 ? null : JSON.stringify(datos), { status, headers: { 'content-type': 'application/json' } });
const noEsta = () => json(404, { message: 'no existe' });

function entornos(metodo, sub, cuerpo) {
  const [, nombre, reglas] = /^\/environments\/([^/]+)(\/deployment-branch-policies)?$/.exec(sub);
  const actual = estado.entornos[nombre];
  if (metodo === 'PUT' && !reglas) {
    // Lo más estricto que puede hacer GitHub: lo que no se manda se pierde.
    const { wait_timer: espera, reviewers: personas, prevent_self_review: sinAutor, deployment_branch_policy: politica = null } = cuerpo ?? {};
    estado.entornos[nombre] = { ramas: actual?.ramas ?? [], espera, personas, sinAutor, politica };
    return json(200, {});
  }
  if (!actual) return noEsta();
  if (metodo === 'GET' && !reglas) {
    return json(200, {
      name: nombre, deployment_branch_policy: actual.politica, protection_rules: [
        ...(actual.espera ? [{ id: 1, type: 'wait_timer', wait_timer: actual.espera }] : []),
        ...(actual.personas?.length ? [{ id: 2, type: 'required_reviewers', prevent_self_review: actual.sinAutor ?? false,
          reviewers: actual.personas.map(({ type, id }) => ({ type, reviewer: { id, login: `x${id}` } })) }] : []),
        ...(actual.politica ? [{ id: 3, type: 'branch_policy' }] : []),
      ],
    });
  }
  if (metodo === 'GET') return json(200, { total_count: actual.ramas.length, branch_policies: actual.ramas });
  if (!actual.politica?.custom_branch_policies) return noEsta();
  actual.ramas.push({ type: 'branch', ...cuerpo });
  return json(200, {});
}

function responder(metodo, camino, cuerpo) {
  if (camino === '/user') return json(200, { login: 'ana' });
  if (camino === '/user/repos') {
    estado.repo = true;
    return json(201, {});
  }
  const sub = camino.replace(/^\/repos\/ana\/[^/]+/, '');
  if (!estado.repo) return noEsta();
  if (sub === '') return json(200, {});
  if (sub === '/branches/main') return estado.config === undefined ? noEsta() : json(200, {});
  if (sub === '/contents/.factory/config.json') {
    return typeof estado.config === 'string' ? json(200, { type: 'file', content: Buffer.from(estado.config).toString('base64') }) : noEsta();
  }
  if (sub.startsWith('/environments/')) return entornos(metodo, sub, cuerpo);
  if (sub === '/pages') {
    if (metodo === 'GET') return estado.pages ? json(200, { build_type: 'workflow' }) : noEsta();
    if (estado.pagesTrasPush && estado.config === undefined) return json(409, {});
    estado.pages = true;
    return json(201, {});
  }
  if (sub.startsWith('/actions/variables')) {
    const nombre = metodo === 'POST' ? cuerpo.name : sub.split('/').at(-1);
    if (metodo === 'GET') return nombre in estado.variables ? json(200, { name: nombre, value: estado.variables[nombre] }) : noEsta();
    estado.variables[nombre] = cuerpo.value;
    return json(metodo === 'POST' ? 201 : 204, {});
  }
  if (sub === '/labels' && metodo === 'POST') {
    if (estado.etiquetas.includes(cuerpo.name)) return json(422, {});
    estado.etiquetas.push(cuerpo.name);
    return json(201, {});
  }
  if (sub === '/issues' && metodo === 'GET') return json(200, estado.issues);
  if (sub === '/issues') {
    estado.issues.push({ number: 1, ...cuerpo });
    return json(201, { number: 1 });
  }
  return json(metodo === 'POST' && sub.endsWith('/dispatches') ? 204 : 200, {});
}

globalThis.fetch = async (entrada, o = {}) => {
  const metodo = o.method ?? 'GET';
  const camino = decodeURIComponent(new URL(entrada).pathname);
  const cuerpo = o.body ? JSON.parse(o.body) : undefined;
  const respuesta = responder(metodo, camino, cuerpo);
  anotar({ que: `${metodo} ${camino}`, cuerpo });
  return respuesta;
};
