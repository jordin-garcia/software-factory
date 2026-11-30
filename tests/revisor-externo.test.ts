import { describe, expect, test } from 'vitest';
import type { ClienteGitHub } from '../scripts/lib/github.js';
import { conRevisionExterna, esperarRevision, leerRevisionExterna, obtenerRevisorExterno } from '../scripts/lib/revisor-externo/indice.js';
import type { RevisorExterno } from '../scripts/lib/revisor-externo/tipos.js';

test('un revisor desconocido o "ninguno" devuelve null', () => {
  for (const nombre of ['ninguno', 'otro', '', 'copilot', 'constructor', '__proto__', 'toString']) expect(obtenerRevisorExterno(nombre)).toBeNull();
});

describe('esperarRevision', () => {
  const o = (intentos: number) => {
    const dormidas: number[] = [];
    return { dormidas, opciones: { intentos, intervaloMs: 7, dormir: async (ms: number) => { dormidas.push(ms); } } };
  };
  const revisor = (recoger: RevisorExterno['recoger']): RevisorExterno => ({ nombre: 'x', solicitar: async () => {}, recoger });

  test('se rinde tras los intentos y devuelve null', async () => {
    const { dormidas, opciones } = o(3);
    expect(await esperarRevision(revisor(async () => null), {} as ClienteGitHub, 1, 'sha', opciones)).toBeNull();
    expect(dormidas).toEqual([7, 7, 7]);
  });

  test('devuelve los comentarios en cuanto llegan', async () => {
    let n = 0;
    const { dormidas, opciones } = o(5);
    const r = await esperarRevision(revisor(async () => (++n < 2 ? null : [{ archivo: null, linea: null, texto: 'ok' }])), {} as ClienteGitHub, 1, 'sha', opciones);
    expect(r).toHaveLength(1);
    expect(dormidas).toHaveLength(1);
  });

  test('una revisión sin comentarios también es una respuesta', async () => {
    const { dormidas, opciones } = o(5);
    expect(await esperarRevision(revisor(async () => []), {} as ClienteGitHub, 1, 'sha', opciones)).toEqual([]);
    expect(dormidas).toEqual([]);
  });

  test('pide los comentarios de ese PR y ese commit', async () => {
    const gh = {} as ClienteGitHub;
    const vistos: unknown[][] = [];
    await esperarRevision(revisor(async (...a) => { vistos.push(a); return null; }), gh, 12, 'abc', o(1).opciones);
    expect(vistos).toEqual([[gh, 12, 'abc']]);
  });
});

describe('leerRevisionExterna', () => {
  const sin = { nombre: 'ninguno', comentarios: null };
  const c = { archivo: 'a.ts', linea: 3, texto: 't' };

  test('lee lo que dejó el revisor', () =>
    expect(leerRevisionExterna(JSON.stringify({ nombre: 'x', comentarios: [c, { archivo: null, linea: null, texto: '' }] })))
      .toEqual({ nombre: 'x', comentarios: [c, { archivo: null, linea: null, texto: '' }] }));
  test('sin comentarios no es lo mismo que sin respuesta', () =>
    expect(leerRevisionExterna('{"nombre":"x","comentarios":[]}')).toEqual({ nombre: 'x', comentarios: [] }));
  test('no deja pasar nada más', () =>
    expect(leerRevisionExterna(JSON.stringify({ nombre: 'x', comentarios: [{ ...c, otro: 1 }], otro: 1 }))).toEqual({ nombre: 'x', comentarios: [c] }));
  test.each([null, '', 'x', 'null', '[]', '{}', '{"nombre":"x","comentarios":null}', '{"nombre":1,"comentarios":[]}', '{"nombre":"x","comentarios":[null]}',
    '{"nombre":"x","comentarios":[{"archivo":null,"linea":null}]}', '{"nombre":"x","comentarios":[{"archivo":1,"linea":null,"texto":""}]}',
    '{"nombre":"x","comentarios":[{"archivo":null,"linea":"1","texto":""}]}'])('%j es como si no hubiera respondido', contenido =>
    expect(leerRevisionExterna(contenido)).toEqual(sin));
});

describe('conRevisionExterna', () => {
  const tarea = { issue: 7, cuerpo: 'C' };
  test('si el revisor respondió, la añade a lo que lee el agente', () => {
    const externo = { nombre: 'x', comentarios: [] };
    expect(conRevisionExterna(tarea, externo)).toEqual({ ...tarea, externo });
  });
  test('si no, la tarea queda igual', () => expect(conRevisionExterna(tarea, { nombre: 'ninguno', comentarios: null })).toEqual(tarea));
});
