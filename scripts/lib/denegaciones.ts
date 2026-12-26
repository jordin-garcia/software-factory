// Qué intentaba el agente cuando se le denegó algo. Solo sale un tipo de una lista cerrada: el registro es público y la
// orden puede llevar texto del agente.
import type { EventoStream } from './resumen.js';

export const TIPOS_DENEGACION = [
  'heredoc', 'codigo-salida', 'cambio-carpeta', 'git-escritura', 'git', 'archivos', 'otro', 'otra-herramienta',
] as const;
export type TipoDenegacion = (typeof TIPOS_DENEGACION)[number];

type Objeto = Record<string, unknown>;

const esObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);
const esTipo = (v: unknown): v is TipoDenegacion => (TIPOS_DENEGACION as readonly unknown[]).includes(v);

/** Un programa al principio de la orden o de una de sus partes, no dentro de un argumento. */
const programa = (patron: string) => new RegExp(`(?:^|[;&|(\\n])[ \\t]*${patron}`);

// Gana el primero que coincide. El heredoc va delante porque su contenido puede parecer cualquier otra orden.
const PATRONES: [TipoDenegacion, RegExp][] = [
  ['heredoc', /<</],
  ['codigo-salida', /\$\?|PIPESTATUS|pipefail/],
  ['cambio-carpeta', programa('cd\\b')],
  // Entre `git` y la suborden puede haber opciones, cada una con un valor o sin él.
  ['git-escritura', programa('git[ \\t]+(?:-\\S+[ \\t]+(?:[^-\\s]\\S*[ \\t]+)?)*'
    + '(?:add|am|apply|branch|checkout|clean|commit|config|merge|mv|rebase|reset|restore|rm|stash|switch|tag)\\b')],
  ['git', programa('git\\b')],
  ['archivos', programa('(?:(?:chmod|cp|ln|mkdir|mv|rm|rmdir|tee|touch)\\b|sed[ \\t](?:[^;&|\\n]*[ \\t])?-i)')],
];

/** El tipo de un elemento de `permission_denials`, tal como llega o ya reducido (`tipo` en lugar de `tool_input`). */
export function tipoDeDenegacion(d: Objeto): TipoDenegacion {
  if (d.tool_input === undefined && esTipo(d.tipo)) return d.tipo;
  if (d.tool_name !== 'Bash') return 'otra-herramienta';
  const orden = esObjeto(d.tool_input) ? d.tool_input.command : undefined;
  if (typeof orden !== 'string') return 'otro';
  return PATRONES.find(([, patron]) => patron.test(orden))?.[0] ?? 'otro';
}

/** Cuántas denegaciones hubo de cada tipo, según el evento final. */
export function contarDenegaciones(eventos: EventoStream[]): Partial<Record<TipoDenegacion, number>> {
  const denegados = eventos.findLast(e => e.type === 'result')?.permission_denials;
  const cuenta: Partial<Record<TipoDenegacion, number>> = {};
  for (const d of Array.isArray(denegados) ? denegados.filter(esObjeto) : []) {
    const tipo = tipoDeDenegacion(d);
    cuenta[tipo] = (cuenta[tipo] ?? 0) + 1;
  }
  return cuenta;
}
