import { type ArchivoCambiado, type ConfigClasificador, clasificarDiff, rutasProhibidas } from './clasificador.js';
import { tipoDeDenegacion } from './denegaciones.js';
import { modeloDeRespuesta, type EventoStream } from './resumen.js';
import type { Resultado } from './tipos.js';

export type AccionPublicacion = 'publicar' | 'bloquear' | 'pausar';

/** Salida estructurada del implementador (esquemas/implementacion.schema.json). */
export interface SalidaImplementador { resumen: string; pruebasEjecutadas: string[] }

/** Lo que el trabajo de agente deja para el de publicación. `S` es la salida estructurada de su rol. */
export interface Ejecucion<S = SalidaImplementador> {
  resultado: Resultado; modelo: string; inicio: string; fin: string;
  eventos: EventoStream[]; salida: S | null; aviso: string | null;
}

/** Rama de una tarea: un issue equivale a un PR. */
export function ramaDeTarea(issue: number): string {
  if (!Number.isInteger(issue) || issue <= 0) throw new Error('El número de issue no es válido');
  return `factory/tarea-${issue}`;
}

/** Los motivos son texto fijo: las rutas las escribió el agente. `enlaces` son los enlaces simbólicos y submódulos. */
export function decidirPublicacion(p: {
  resultado: Resultado; archivos: ArchivoCambiado[]; config: ConfigClasificador; enlaces?: string[];
}): { accion: AccionPublicacion; motivo: string } {
  if (p.resultado === 'en-pausa') return { accion: 'pausar', motivo: 'cupo agotado' };
  if (p.resultado !== 'termino') return { accion: 'bloquear', motivo: 'el agente no terminó bien' };
  if (p.archivos.length === 0) return { accion: 'bloquear', motivo: 'el agente no cambió nada' };
  if (rutasProhibidas(p.archivos).length > 0) {
    return { accion: 'bloquear', motivo: 'el parche toca `.github/` o `.factory/`, que solo cambia una persona' };
  }
  if (p.enlaces && p.enlaces.length > 0) {
    return { accion: 'bloquear', motivo: 'el parche contiene enlaces simbólicos o submódulos' };
  }
  // Sustituirían las dependencias con las que trabaja la ronda siguiente.
  if (p.archivos.some(a => a.ruta.split('/').includes('node_modules'))) {
    return { accion: 'bloquear', motivo: 'el parche contiene una carpeta `node_modules`' };
  }
  const { lineas, excedeMaximo } = clasificarDiff(p.archivos, p.config);
  if (excedeMaximo) {
    return { accion: 'bloquear', motivo: `el parche tiene ${lineas} líneas y el máximo es ${p.config.maxLineasDiff}` };
  }
  return { accion: 'publicar', motivo: 'el parche cumple las reglas de publicación' };
}

/** Estado en el que queda el issue y resultado que se registra. `alPublicar` es el estado al que lleva el rol si todo va bien. */
export function desenlace(accion: AccionPublicacion, resultado: Resultado, alPublicar = 'factory:en-revision'):
  { estado: string; resultado: Resultado } {
  if (accion === 'publicar') return { estado: alPublicar, resultado: 'termino' };
  if (accion === 'pausar') return { estado: 'factory:en-pausa', resultado: 'en-pausa' };
  return { estado: 'factory:bloqueada', resultado: resultado === 'fallo' ? 'fallo' : 'bloqueada' };
}

/** Lee `git diff --numstat -z`. Un archivo movido trae la ruta vacía y después la anterior y la nueva. */
export function leerNumstat(salida: string): ArchivoCambiado[] {
  const campos = salida.split('\0');
  const archivos: ArchivoCambiado[] = [];
  for (let i = 0; i < campos.length - 1; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(campos[i]);
    if (!m) throw new Error('No se entiende la lista de archivos del parche');
    const [, mas, menos, ruta] = m;
    const lineas = { adiciones: mas === '-' ? 0 : Number(mas), eliminaciones: menos === '-' ? 0 : Number(menos) };
    if (ruta) {
      archivos.push({ ruta, ...lineas });
      continue;
    }
    const anterior = campos[++i];
    const nueva = campos[++i];
    if (!anterior || !nueva) throw new Error('No se entiende la lista de archivos del parche');
    archivos.push({ ruta: nueva, rutaAnterior: anterior, ...lineas });
  }
  if (campos.at(-1) !== '') throw new Error('No se entiende la lista de archivos del parche');
  return archivos;
}

/** Lee `git diff --raw -z --no-renames`: rutas que quedan como enlace simbólico (120000) o submódulo (160000). */
export function leerEnlaces(salida: string): string[] {
  const campos = salida.split('\0').slice(0, -1);
  const enlaces: string[] = [];
  for (let i = 0; i < campos.length; i += 2) {
    const m = /^:\d{6} (\d{6}) /.exec(campos[i]);
    if (!m || !campos[i + 1]) throw new Error('No se entienden los modos del parche');
    if (m[1] === '120000' || m[1] === '160000') enlaces.push(campos[i + 1]);
  }
  return enlaces;
}

const MAX_TEXTO = 4_000;

/** Los primeros caracteres de un texto, sin partir ninguno: un emoji ocupa dos unidades. */
export function recortar(texto: string, maximo: number): string {
  let corto = '';
  for (const c of texto) {
    if (corto.length + c.length > maximo) break;
    corto += c;
  }
  return corto;
}

/** La valla de un bloque de código que el texto no puede cerrar. */
export function valla(texto: string): string {
  const mayor = (texto.match(/`+/g) ?? []).reduce((n, g) => Math.max(n, g.length), 2);
  return '`'.repeat(mayor + 1);
}

/** Bloque de código con el texto del agente: GitHub no procesa en él menciones, cierres de issues ni HTML. */
export function bloque(texto: string, maximo = MAX_TEXTO): string {
  // También `>`: comentarioTransicion quita los `-->` después, y eso juntaría acentos graves hasta cerrar la valla.
  const limpio = texto.replaceAll('<', '‹').replaceAll('>', '›').slice(0, maximo);
  const v = valla(limpio);
  return `${v}text\n${limpio}\n${v}`;
}

function textoDe(s: SalidaImplementador): string {
  const pruebas = s.pruebasEjecutadas.map(p => `- ${p}`);
  return pruebas.length > 0 ? [s.resumen, '', 'Pruebas ejecutadas:', ...pruebas].join('\n') : s.resumen;
}

export function cuerpoPr(issue: number, salida: SalidaImplementador | null): string {
  const lineas = [`Tarea: #${issue}`];
  if (salida) lineas.push('', 'Lo que dice el implementador:', '', bloque(textoDe(salida)));
  return `${lineas.join('\n')}\n`;
}

export function motivoBloqueo(motivo: string, salida: SalidaImplementador | null): string {
  return salida ? `${motivo}\n\nLo que dice el implementador:\n\n${bloque(textoDe(salida))}` : motivo;
}

/** Lo que queda de un texto en base64 según dónde empiece: solo los caracteres que no dependen de sus vecinos. */
function formasBase64(b: Buffer): string[] {
  return [0, 1, 2].map(desplazado => Buffer.concat([Buffer.alloc(desplazado), b]).toString('base64')
    .slice(Math.ceil((desplazado * 8) / 6), Math.floor(((desplazado + b.length) * 8) / 6)));
}

/** Busca un secreto en lo que va a salir del trabajo de agente, también en base64 y hexadecimal. */
export function contieneSecreto(texto: string, secretos: (string | undefined)[]): boolean {
  return secretos.some(s => {
    if (!s) return false;
    const b = Buffer.from(s);
    return [s, b.toString('hex'), ...formasBase64(b)].some(forma => texto.includes(forma));
  });
}

type Objeto = Record<string, unknown>;

const esObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);

const solo = (o: Objeto, claves: string[]): Objeto =>
  Object.fromEntries(claves.filter(c => o[c] !== undefined).map(c => [c, o[c]]));

/** Deja en los eventos solo lo que usa el resumen: ni texto, ni entradas de herramientas, ni rutas. */
export function reducirEventos(eventos: EventoStream[]): EventoStream[] {
  return eventos.flatMap((e): EventoStream[] => {
    if (e.type === 'assistant') {
      const contenido = esObjeto(e.message) && Array.isArray(e.message.content) ? e.message.content : [];
      const usos = contenido.filter(esObjeto).filter(b => b.type === 'tool_use' && typeof b.name === 'string');
      const model = modeloDeRespuesta(e);
      return usos.length > 0 || model !== null
        ? [{ type: 'assistant', message: { ...(model !== null ? { model } : {}), content: usos.map(b => ({ type: 'tool_use', name: b.name })) } }]
        : [];
    }
    if (e.type === 'rate_limit_event' && esObjeto(e.rate_limit_info)) {
      const ventanas = esObjeto(e.rate_limit_info.unifiedWindows) ? e.rate_limit_info.unifiedWindows : {};
      const unifiedWindows = Object.fromEntries(['five_hour', 'seven_day'].flatMap(n => {
        const v = ventanas[n];
        return esObjeto(v) ? [[n, solo(v, ['utilization', 'resetsAt', 'status'])]] : [];
      }));
      return [{ type: e.type, rate_limit_info: { ...solo(e.rate_limit_info, ['status']), unifiedWindows } }];
    }
    if (e.type === 'result') {
      const denegados = Array.isArray(e.permission_denials) ? e.permission_denials.filter(esObjeto) : [];
      return [{
        type: 'result', ...solo(e, ['num_turns', 'total_cost_usd', 'is_error', 'terminal_reason', 'api_error_status']),
        permission_denials: denegados.map(d => ({ ...solo(d, ['tool_name']), tipo: tipoDeDenegacion(d) })),
      }];
    }
    return [];
  });
}

const RESULTADOS: readonly unknown[] = ['termino', 'fallo', 'bloqueada', 'en-pausa'];

const esSalida = (v: unknown): v is SalidaImplementador =>
  esObjeto(v) && typeof v.resumen === 'string'
  && Array.isArray(v.pruebasEjecutadas) && v.pruebasEjecutadas.every(p => typeof p === 'string');

const leerSalidaImplementador = (v: unknown): SalidaImplementador | null =>
  (esSalida(v) ? { resumen: v.resumen, pruebasEjecutadas: v.pruebasEjecutadas } : null);

/**
 * Lee lo que dejó el trabajo de agente. Si falta o no se entiende, es como si no hubiera terminado: null.
 * `leerSalida` lee la salida estructurada del rol; por defecto, la del implementador.
 */
export function leerEjecucion(contenido: string | null): Ejecucion | null;
export function leerEjecucion<S>(contenido: string | null, leerSalida: (v: unknown) => S | null): Ejecucion<S> | null;
export function leerEjecucion(
  contenido: string | null, leerSalida: (v: unknown) => unknown = leerSalidaImplementador,
): Ejecucion<unknown> | null {
  let v: unknown;
  try {
    v = JSON.parse(contenido ?? '');
  } catch {
    return null;
  }
  if (!esObjeto(v) || !RESULTADOS.includes(v.resultado) || typeof v.modelo !== 'string' || !Array.isArray(v.eventos)) return null;
  const duracion = Date.parse(String(v.fin)) - Date.parse(String(v.inicio));
  if (!(duracion >= 0)) return null;
  return {
    resultado: v.resultado as Resultado, modelo: v.modelo, inicio: String(v.inicio), fin: String(v.fin),
    eventos: v.eventos.filter((e): e is EventoStream => esObjeto(e) && typeof e.type === 'string'),
    salida: leerSalida(v.salida) ?? null,
    aviso: typeof v.aviso === 'string' ? v.aviso : null,
  };
}
