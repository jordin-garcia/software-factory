// Pide la revisión al revisor externo del proyecto, espera su respuesta y la guarda. Es consultivo: si falla, la revisión sigue sin él.
// Solo se lanza si .factory/config.json de main nombra un revisor que existe. Hoy no hay ninguno (docs/supuestos.md, respuesta 4).
// Lo lanza el despachador con el token de la aplicación en GH_TOKEN. No gasta cupo.
// Uso: tsx scripts/cli/revisor-externo.ts --issue <n> --salida <archivo.json>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as dormir } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { leerConfigRevision } from '../lib/config.js';
import { crearCliente } from '../lib/github.js';
import { ramaDeTarea } from '../lib/publicacion.js';
import { esperarRevision, obtenerRevisorExterno } from '../lib/revisor-externo/indice.js';
import { ejecutar, numeroIssue, requerida } from './entorno-io.js';

ejecutar(async () => {
  const { values } = parseArgs({ options: { issue: { type: 'string' }, salida: { type: 'string' } }, strict: true });
  if (!values.salida) throw new Error('Falta --salida');
  const issue = numeroIssue(values.issue);
  const gh = crearCliente(requerida('GH_TOKEN'), requerida('GITHUB_REPOSITORY'));
  const { revisorExterno } = leerConfigRevision(await gh.leerArchivo('.factory/config.json', 'main'));
  const revisor = obtenerRevisorExterno(revisorExterno);
  if (!revisor) throw new Error('El proyecto no tiene revisor externo');
  const pr = await gh.buscarPr(ramaDeTarea(issue));
  if (pr === null) throw new Error('La tarea no tiene ningún PR abierto');
  const { sha } = await gh.leerPr(pr);
  await revisor.solicitar(gh, pr);
  const comentarios = await esperarRevision(revisor, gh, pr, sha, { intentos: 20, intervaloMs: 30_000, dormir: ms => dormir(ms) });
  mkdirSync(dirname(values.salida), { recursive: true });
  writeFileSync(values.salida, JSON.stringify({ nombre: revisor.nombre, comentarios }));
  console.log(`- #${issue}: ${comentarios === null ? 'el revisor externo no respondió' : `${comentarios.length} comentarios del revisor externo`}`);
});
