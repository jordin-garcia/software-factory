// Las reglas propias: lo peligroso que Squawk no ve.
// Lee el SQL como Postgres (src/backend/parser/scan.l): si aquí un texto acabara en otro sitio, podría esconder una sentencia.
// Lo ejecuta `node` sin compilar: solo sintaxis de tipos que se pueda borrar.
import type { Hallazgo } from './migraciones.ts';

interface Ficha { texto: string; inicio: number }

// Para Postgres, todo lo que no es ASCII es letra.
const PALABRA = /[a-z_\u0080-\uffff][a-z0-9_$\u0080-\uffff]*/iy;
const NUMERO = /0[xob][0-9a-f_]+|[0-9][0-9_]*(?:\.[0-9_]*)?(?:e[+-]?[0-9]+)?/iy;
const DOLAR = /\$(?:[a-z_\u0080-\uffff][a-z0-9_\u0080-\uffff]*)?\$/iy;
const ESPACIO = /[ \t\n\r\f\v]/;
/** Lo que ocupa el sitio de un texto o de un identificador entre comillas. */
const NEUTRA = '…';
/** El esquema del registro de migraciones. Es el único identificador entre comillas que se conserva. */
const REGISTRO = 'factory';
/** Un identificador U&"…": con escapes puede ser cualquier nombre. */
const CON_ESCAPES = 'U&""';

function encaja(patron: RegExp, sql: string, desde: number): string | null {
  patron.lastIndex = desde;
  return patron.exec(sql)?.[0] ?? null;
}

function finDeLinea(sql: string, desde: number): number {
  let i = desde;
  while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
  return i;
}

// Las tres devuelven dónde acaba, o -1 si no se cierra.
function finDeComentario(sql: string, desde: number): number {
  let abiertos = 0;
  for (let i = desde; i < sql.length;) {
    const par = sql.slice(i, i + 2);
    if (par === '/*') abiertos++;
    else if (par === '*/') abiertos--;
    else { i++; continue; }
    i += 2;
    if (abiertos === 0) return i;
  }
  return -1;
}

function finDeComillas(sql: string, desde: number, conBarras: boolean): number {
  const comilla = sql[desde];
  for (let i = desde + 1; i < sql.length; i++) {
    if (conBarras && sql[i] === '\\') i++;
    else if (sql[i] === comilla) {
      if (sql[i + 1] !== comilla) return i + 1;
      i++;
    }
  }
  return -1;
}

/** Un E'…' sigue en la línea siguiente si allí empieza otro '…', y sus barras siguen contando. */
function finDeTextoConBarras(sql: string, desde: number): number {
  let fin = finDeComillas(sql, desde, true);
  while (fin !== -1) {
    let i = fin;
    let otraLinea = false;
    for (;;) {
      if (sql.startsWith('--', i)) i = finDeLinea(sql, i);
      else if (i < sql.length && ESPACIO.test(sql[i])) {
        otraLinea ||= sql[i] === '\n' || sql[i] === '\r';
        i++;
      } else break;
    }
    if (!otraLinea || sql[i] !== "'") return fin;
    fin = finDeComillas(sql, i, true);
  }
  return -1;
}

/** Las palabras y los signos, en minúsculas y sin comentarios. `abierto` es dónde empieza lo que no se cierra. */
function leerFichas(sql: string): { fichas: Ficha[]; abierto: number | null } {
  const fichas: Ficha[] = [];
  let i = 0;
  while (i < sql.length) {
    const inicio = i;
    if (ESPACIO.test(sql[i])) { i++; continue; }
    if (sql.startsWith('--', i)) { i = finDeLinea(sql, i); continue; }
    if (sql.startsWith('/*', i)) {
      i = finDeComentario(sql, i);
      if (i === -1) return { fichas, abierto: inicio };
      continue;
    }

    let texto = NEUTRA;
    const palabra = encaja(PALABRA, sql, i);
    const dolar = encaja(DOLAR, sql, i);
    if (palabra?.toLowerCase() === 'e' && sql[i + 1] === "'") {
      i = finDeTextoConBarras(sql, i + 1);
    } else if (palabra?.toLowerCase() === 'u' && sql.startsWith('&"', i + 1)) {
      texto = CON_ESCAPES;
      i = finDeComillas(sql, i + 2, false);
    } else if (sql[i] === "'" || sql[i] === '"') {
      i = finDeComillas(sql, i, false);
      if (sql.slice(inicio, i) === `"${REGISTRO}"`) texto = REGISTRO;
    } else if (dolar) {
      const cierre = sql.indexOf(dolar, i + dolar.length);
      i = cierre === -1 ? -1 : cierre + dolar.length;
    } else {
      texto = (palabra ?? encaja(NUMERO, sql, i) ?? sql[i]).toLowerCase();
      i += (palabra ?? encaja(NUMERO, sql, i) ?? sql[i]).length;
    }
    if (i === -1) return { fichas, abierto: inicio };
    fichas.push({ texto, inicio });
  }
  return { fichas, abierto: null };
}

const OPACA = /^(?:do|call|set|reset|drop owned|create (?:or replace )?(?:function|procedure|rule))(?: |$)/;

/** Las que Postgres no admite en una transacción y Squawk deja pasar. Las demás de ese tipo, poco corrientes, fallan al aplicarse. */
const FUERA = /^(?:vacuum|create database|alter system|reindex (?:\( .*?\) )?(?:database|system|schema))(?: |$)/;
/** `grant` y los dueños se buscan aparte: también caben dentro de otra sentencia. */
const PERMISOS = /^(?:revoke|reassign owned|alter default privileges|(?:create|alter|drop) (?:role|group|user(?! mapping (?:for|if) )))(?: |$)/;

/** Dónde incumple una sentencia cada regla propia. */
function revisarSentencia(sentencia: Ficha[]): [regla: string, ficha: Ficha | undefined][] {
  const primera = sentencia[0];
  const texto = sentencia.map(f => f.texto).join(' ');
  const creaEsquema = texto.startsWith('create schema ');
  const esquema = sentencia.findIndex(f => f.texto === 'schema');
  return [
    ['bloque-opaco', OPACA.test(texto) ? primera : undefined],
    ['borra-datos', sentencia.find((f, i) => (i === 0 && f.texto === 'truncate')
      || (f.texto === 'delete' && (sentencia[i + 1]?.texto === 'from' || sentencia[i - 1]?.texto === 'then')))],
    // `refresh materialized view concurrently` sí cabe en una transacción.
    ['fuera-de-transaccion', FUERA.test(texto) ? primera : sentencia.find(f => f.texto === 'concurrently' && primera.texto !== 'refresh')],
    ['cambia-permisos', PERMISOS.test(texto) ? primera : sentencia.find((f, i) => f.texto === 'grant'
      || (f.texto === 'owner' && sentencia[i + 1]?.texto === 'to') || (creaEsquema && f.texto === 'authorization'))],
    ['toca-registro', sentencia.find((f, i) => f.texto === CON_ESCAPES
      || (f.texto === REGISTRO && (sentencia[i + 1]?.texto === '.' || (esquema !== -1 && esquema < i))))],
  ];
}

/** Los hallazgos de las reglas propias, en el orden del archivo. Qué significa cada una está en `explicar`. */
export function revisarSentencias(archivo: string, sql: string): Hallazgo[] {
  const { fichas, abierto } = leerFichas(sql);
  const vistos: { regla: string; inicio: number }[] = [];
  let sentencia: Ficha[] = [];
  for (const ficha of [...fichas, { texto: ';', inicio: sql.length }]) {
    if (ficha.texto !== ';') { sentencia.push(ficha); continue; }
    if (sentencia.length > 0) {
      for (const [regla, donde] of revisarSentencia(sentencia)) if (donde) vistos.push({ regla, inicio: donde.inicio });
    }
    sentencia = [];
  }
  if (abierto !== null) vistos.push({ regla: 'sql-sin-cerrar', inicio: abierto });

  // En orden, para contar las líneas de una sola pasada: contarlas desde el principio en cada hallazgo tarda minutos en un archivo grande.
  vistos.sort((a, b) => a.inicio - b.inicio);
  let linea = 1;
  let salto = sql.indexOf('\n');
  return vistos.map(({ regla, inicio }) => {
    for (; salto !== -1 && salto < inicio; salto = sql.indexOf('\n', salto + 1)) linea++;
    return { archivo, regla, linea };
  });
}
