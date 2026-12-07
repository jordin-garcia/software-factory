import { describe, expect, test } from 'vitest';
import { comentarioTransicion, leerUltimaTransicion } from '../scripts/lib/estados.js';
import type { Issue } from '../scripts/lib/github.js';
import { ANULACION_PLAN, type Plan, type TareaPlan, leerPlanAprobado, renderizarComentarioPlan, sinMarcadorPlan } from '../scripts/lib/plan.js';
import { bloque } from '../scripts/lib/publicacion.js';
import {
  type RefTarea, cuerpoTarea, especificacionCompleta, estadoDeTarea, leerIndiceTareas, leerMarcadorTarea, leerTarea, planificarTareas,
  renderizarIndiceTareas, siguienteTarea, situacionIndice, textoTarea, tituloTarea,
} from '../scripts/lib/tareas.js';

const APP = 'factory-app[bot]';
const idx: RefTarea[] = [{ numero: 11, orden: 1 }, { numero: 12, orden: 2 }];
const tarea: TareaPlan = { titulo: 'Botón', descripcion: 'Añadir botón', criterios: ['cuenta clics'], archivos: ['src/App.tsx'] };
const plan: Plan = { notas: '', tareas: [tarea, { ...tarea, titulo: 'Pie', descripcion: 'Añadir pie' }] };
const com = (autor: string, cuerpo: string, fecha = '2026-01-01T00:00:00Z') => ({ autor, cuerpo, fecha });
const issue = (cambios: Partial<Issue> = {}): Issue => ({
  numero: 11, nodoId: 'I', titulo: 'Botón', cuerpo: cuerpoTarea(tarea, 7, 1, 2), autor: APP, etiquetas: ['factory:pendiente'],
  abierto: true, esPr: false, ...cambios,
});

const INVISIBLE = String.fromCodePoint(0x200b);
const MARCADORES = [
  '<!-- factory:tarea especificacion=99 orden=9 -->', '<!-- factory:tareas [{"numero":99,"orden":1}] -->',
  '<!-- factory:plan e30= -->', '<!-- factory:transicion de=factory:lista a=factory:plan-aprobado origen=persona -->',
];

describe('cuerpoTarea', () => {
  test('el cuerpo de la tarea enlaza su especificación y se lee de vuelta', () => {
    const c = cuerpoTarea({ titulo: 't', descripcion: 'd', criterios: ['c'], archivos: [] }, 7, 2, 3);
    expect(c).toContain('#7');
    expect(leerMarcadorTarea(c)).toEqual({ especificacion: 7, orden: 2 });
  });

  test('lleva su parte del plan entera', () => {
    const c = cuerpoTarea({ titulo: 'T1', descripcion: 'D1', criterios: ['C1', 'C2'], archivos: ['A1', 'A2'] }, 7, 2, 3);
    for (const x of ['Tarea 2 de 3', 'T1', 'D1', '- C1\n- C2', '- A1\n- A2']) expect(c).toContain(x);
  });

  // El plan real del issue #1 de proyecto-prueba. El implementador tiene que leer el JSX tal cual.
  test.each(['<Pie fecha={new Date()} />', 'a < b && c > d', 'x => y', 'for (i = n; i-->0;)', '‹comillas›', '`código` y ```\nbloque\n```'])(
    'el texto llega literal: %s', texto => {
      const c = cuerpoTarea({ ...tarea, descripcion: texto, criterios: [texto.replaceAll('\n', ' ')] }, 7, 1, 2);
      expect(c.split(texto).length).toBeGreaterThan(1);
      expect(textoTarea(c)).toContain(texto);
    });

  // Solo se toca lo que abre un comentario HTML, y el implementador lo recibe como estaba.
  test('un comentario HTML no queda en el issue, pero sí en lo que lee el implementador', () => {
    const c = cuerpoTarea({ ...tarea, descripcion: 'Pon <!-- prettier-ignore --> encima' }, 7, 1, 2);
    expect(c).not.toContain('<!-- prettier');
    expect(textoTarea(c)).toContain('Pon <!-- prettier-ignore --> encima');
  });

  test.each(['titulo', 'descripcion', 'criterios', 'archivos'] as const)('ningún marcador se cuela por %s', campo => {
    for (const m of [...MARCADORES, `<${MARCADORES[0]}`, `<!-${MARCADORES[0]}`, `<!--${MARCADORES[1]}`]) {
      const c = cuerpoTarea({ ...tarea, [campo]: campo === 'criterios' || campo === 'archivos' ? [m] : m }, 7, 1, 2);
      expect(c.match(/<!--/g)).toHaveLength(1);
      expect(leerMarcadorTarea(c)).toEqual({ especificacion: 7, orden: 1 });
      expect(leerIndiceTareas([com(APP, c)], APP)).toBeNull();
      expect(leerPlanAprobado([com(APP, c)], APP)).toBeNull();
      expect(leerUltimaTransicion([com(APP, c)], APP)).toBeNull();
    }
  });

  // Fuera de un bloque, GitHub procesaría las menciones, los enlaces y el HTML.
  test.each(['```', '`````', '~~~', '```text\n```', '````\n\n@alguien\n````', '\n</pre>\n\n# Título'])(
    'el texto no se sale de su bloque: %j', ataque => {
      const texto = `${ataque}\n@alguien Closes #1 <img src=x>\n${ataque}`;
      const c = cuerpoTarea({ ...tarea, descripcion: texto, criterios: [texto.replaceAll('\n', ' ')] }, 7, 1, 2);
      expect(fueraDeBloques(c)).not.toMatch(/@alguien|Closes|<img|Título/);
      expect(textoTarea(c)).toContain(texto);
    });

  test('cada campo va en su bloque', () =>
    expect(fueraDeBloques(cuerpoTarea(tarea, 7, 1, 2)).split('\n').filter(Boolean)).toEqual([
      'Tarea 1 de 2 de la especificación #7. La escribió el planificador y la aprobó una persona.', 'Criterios de aceptación:', 'Archivos:',
      '<!-- factory:tarea especificacion=7 orden=1 -->',
    ]));

  // Lo aprobado es lo que se vio en el plan.
  test('los caracteres que no se ven salen escritos, como en el plan', () => {
    const c = cuerpoTarea({ ...tarea, descripcion: `haz${INVISIBLE}esto\r\ny esto\r` }, 7, 1, 2);
    expect(c).toContain('haz[U+200B]esto\ny esto[U+000D]');
    expect(c).not.toContain(INVISIBLE);
  });

  // Un Makefile o un TSV no funcionan sin sus tabuladores.
  test('los tabuladores llegan como tabuladores', () =>
    expect(cuerpoTarea({ ...tarea, descripcion: 'all:\n\tnpm test' }, 7, 1, 2)).toContain('all:\n\tnpm test'));

  test('las líneas largas no se parten: el implementador copia rutas y código', () => {
    const larga = `const x = '${'a'.repeat(300)} ${'b'.repeat(300)}';`;
    expect(cuerpoTarea({ ...tarea, descripcion: larga }, 7, 1, 2)).toContain(larga);
  });

  // Un plan que cabe en un comentario siempre da tareas que caben en un issue.
  test('si no cabe en un issue, lanza sin repetir el texto', () =>
    expect(() => cuerpoTarea({ ...tarea, descripcion: 'INTRUSO'.repeat(10_000) }, 7, 1, 2)).toThrow(/^La tarea 1 no cabe en un issue de GitHub$/));

  test.each([[0, 1, 1], [7, 0, 1], [7, 2, 1], [-7, 1, 1], [1.5, 1, 1]])('con números que no valen lanza: %j', (e, o, t) =>
    expect(() => cuerpoTarea(tarea, e, o, t)).toThrow(/número/));
});

/** Lo que GitHub procesa como Markdown: todo menos los bloques de código. */
function fueraDeBloques(texto: string): string {
  let valla: string | null = null;
  return texto.split('\n').filter(linea => {
    const m = /^(`{3,})(.*)$/.exec(linea);
    if (valla === null) {
      if (!m) return true;
      valla = m[1];
    } else if (m && m[1].length >= valla.length && m[2].trim() === '') valla = null;
    return false;
  }).join('\n');
}

describe('tituloTarea', () => {
  test('un título normal queda igual', () =>
    expect(tituloTarea('Añadir a la página de inicio un pie con «© » y el año actual')).toBe('Añadir a la página de inicio un pie con «© » y el año actual'));

  // El título acaba en el del PR, y de ahí en el mensaje del commit de fusión: allí GitHub cierra issues y avisa a gente.
  test.each([
    'Fixes #1', 'closes GH-1', 'Closes gh-12', 'resolves otro/repo#3', 'fix https://github.com/a/b/issues/1', 'fix HTTP://github.com/a/b/issues/1',
    '@alguien mira esto', 'cc @org/equipo', 'arregla [skip ci] esto', '[ci skip]', '[no ci]', '<!-- factory:tarea especificacion=1 orden=1 -->', '<img src=x>',
  ])('no cuela nada que GitHub procese: %s', titulo =>
    expect(tituloTarea(titulo)).not.toMatch(/[@#<>[\]]|GH-\d|:\/\//i));

  test('conserva las palabras', () => expect(tituloTarea('Fixes #1 de @ana en <Pie>')).toBe('Fixes ＃1 de ＠ana en ‹Pie›'));

  test('lo que no se ve sale escrito', () => expect(tituloTarea(`a${INVISIBLE}b`)).toBe('a(U+200B)b'));

  test('queda en una línea y sin espacios de más', () => expect(tituloTarea('  a\n b  c ')).toBe('a b c'));

  // GitHub rechaza los títulos de más de 256 caracteres, y lo que no se ve ocupa ocho al escribirlo.
  test.each([INVISIBLE.repeat(119), '😀'.repeat(119), `${INVISIBLE.repeat(20)}${'😀'.repeat(99)}`, `b${INVISIBLE.repeat(20)}${'😀'.repeat(98)}`])('cabe en un título de GitHub: %j', c => {
    const t = tituloTarea(`a${c}`);
    expect(t.length).toBeLessThanOrEqual(250);
    expect(t).not.toMatch(/\p{Surrogate}/u);
  });
});

describe('leerMarcadorTarea', () => {
  const marca = '<!-- factory:tarea especificacion=7 orden=1 -->';

  test('un issue normal no tiene marcador', () => expect(leerMarcadorTarea('hola')).toBeNull());

  test.each([
    ['vacío', ''], ['no es la última línea', `${marca}\nmás`], ['no ocupa su línea', `texto ${marca}`], ['está repetido', `${marca}\n${marca}`],
    ['hay otro antes', `<!-- factory:tarea especificacion=9 orden=1 -->\n\n${marca}`], ['hay otro con otra forma', `<!--factory:tarea x-->\n${marca}`],
    ['es el del índice', renderizarIndiceTareas(idx)],
    ['el número es cero', marca.replace('=7', '=0')], ['el número es negativo', marca.replace('=7', '=-7')], ['el orden es cero', marca.replace('=1', '=0')],
    ['el número no es entero', marca.replace('=7', '=7.5')], ['el número empieza por cero', marca.replace('=7', '=07')],
    ['el orden empieza por cero', marca.replace('=1', '=01')], ['el número no cabe', marca.replace('=7', '=99999999999999999')], ['falta el orden', '<!-- factory:tarea especificacion=7 -->'],
    ['tiene algo de más', marca.replace(' -->', ' x=1 -->')],
  ])('un cuerpo cuyo marcador %s no es el de una tarea', (_, cuerpo) => expect(leerMarcadorTarea(cuerpo)).toBeNull());

  test('los saltos de línea de Windows no estorban', () =>
    expect(leerMarcadorTarea(`${cuerpoTarea(tarea, 7, 1, 2).replaceAll('\n', '\r\n')}\r\n`)).toEqual({ especificacion: 7, orden: 1 }));
});

// El marcador solo no basta: lo puede copiar cualquiera que abra un issue.
describe('leerTarea', () => {
  test('una tarea es un issue de la aplicación con su marcador', () =>
    expect(leerTarea(issue(), APP)).toEqual({ especificacion: 7, orden: 1 }));

  test.each(['ana', '', 'factory-app', 'Factory-app[bot]', 'factory-app[bot] '])('un issue de %j con el marcador copiado no es una tarea', autor =>
    expect(leerTarea(issue({ autor }), APP)).toBeNull());

  test('el de una cuenta borrada tampoco, aunque falte el login de la aplicación', () =>
    expect(leerTarea(issue({ autor: '' }), '')).toBeNull());

  test('un PR no es una tarea', () => expect(leerTarea(issue({ esPr: true }), APP)).toBeNull());
  test('un issue de la aplicación sin marcador no es una tarea', () => expect(leerTarea(issue({ cuerpo: 'hola' }), APP)).toBeNull());
});

describe('textoTarea', () => {
  test('quita el marcador y deja lo demás', () => {
    const t = textoTarea(cuerpoTarea(tarea, 7, 1, 2));
    expect(t).not.toContain('<!--');
    expect(t).toContain('Añadir botón');
  });

  test('un cuerpo que no es de una tarea queda igual', () =>
    expect(textoTarea('hola ‹!-- x -->\n')).toBe('hola ‹!-- x -->\n'));
});

describe('renderizarIndiceTareas y leerIndiceTareas', () => {
  const c = renderizarIndiceTareas(idx);
  const leer = (cuerpo: string) => leerIndiceTareas([com(APP, cuerpo)], APP);
  const marca = (json: string) => c.replace(/<!--.*-->/, () => `<!-- factory:tareas ${json} -->`);

  test('el índice se lee de vuelta solo si lo escribió la aplicación', () => {
    expect(leer(c)).toEqual(idx);
    expect(leerIndiceTareas([com('intruso', c)], APP)).toBeNull();
  });

  test('enlaza las tareas en orden, aunque lleguen desordenadas', () => {
    expect(c.indexOf('#11')).toBeLessThan(c.indexOf('#12'));
    expect(renderizarIndiceTareas([...idx].reverse())).toBe(c);
  });

  test.each(['', 'Factory-app[bot]', 'factory-app', 'factory-app[bot] '])('el de una cuenta parecida no vale: %j', autor =>
    expect(leerIndiceTareas([com(autor, c)], APP)).toBeNull());

  test('sin login de la aplicación no hay índice', () => expect(leerIndiceTareas([com('', c)], '')).toBeNull());
  test('sin comentarios no hay índice', () => expect(leerIndiceTareas([], APP)).toBeNull());

  test('un índice ajeno más reciente no tapa el de la aplicación', () =>
    expect(leerIndiceTareas([com(APP, c), com('intruso', renderizarIndiceTareas([{ numero: 99, orden: 1 }]), '2026-01-02T00:00:00Z')], APP)).toEqual(idx));

  test('gana el más reciente de la aplicación, venga como venga la lista', () => {
    const otro: RefTarea[] = [{ numero: 21, orden: 1 }];
    const lista = [com(APP, c, '2026-01-01T00:00:00Z'), com(APP, renderizarIndiceTareas(otro), '2026-01-02T00:00:00Z')];
    expect(leerIndiceTareas(lista, APP)).toEqual(otro);
    expect(leerIndiceTareas(lista.reverse(), APP)).toEqual(otro);
  });

  // Volver a uno anterior liberaría tareas de otro plan.
  test('si el más reciente no vale, no se vuelve al anterior', () =>
    expect(leerIndiceTareas([com(APP, c), com(APP, '<!-- factory:tareas roto -->', '2026-01-02T00:00:00Z')], APP)).toBeNull());

  test.each([
    ['no es JSON', marca('hola')], ['no es una lista', marca('{}')], ['está vacío', marca('[]')], ['contiene null', marca('[null]')],
    ['contiene números', marca('[11,12]')], ['le falta el orden', marca('[{"numero":11}]')],
    ['le falta el número', marca('[{"orden":1}]')], ['trae un campo de más', marca('[{"numero":11,"orden":1,"x":1},{"numero":12,"orden":2}]')],
    ['lleva un número como texto', marca('[{"numero":"11","orden":1},{"numero":12,"orden":2}]')],
    ['no se cierra', c.replace(' -->', '')], ['no es la última línea', `${c}\nmás`], ['se repite', `${c}\n${c}`],
    ['es solo el marcador', c.split('\n').at(-1)!], ['lleva otro marcador delante', `${MARCADORES[1]}\n${c}`],
    ['no coincide con el texto: otro número', c.replace('#12', '#99')], ['no coincide con el texto: otro marcador', marca('[{"numero":11,"orden":1},{"numero":99,"orden":2}]')],
    ['es el de una tarea', cuerpoTarea(tarea, 7, 1, 2)],
  ])('un índice que %s no vale', (_, cuerpo) => expect(leer(cuerpo)).toBeNull());

  // También si el texto visible cuadra: quien tiene escritura puede editar las dos partes.
  test.each([
    ['repite una tarea', [{ numero: 11, orden: 1 }, { numero: 11, orden: 2 }]], ['repite un orden', [{ numero: 11, orden: 1 }, { numero: 12, orden: 1 }]],
    ['se salta un orden', [{ numero: 11, orden: 1 }, { numero: 12, orden: 3 }]], ['no empieza por el uno', [{ numero: 11, orden: 2 }]],
    ['tiene un número negativo', [{ numero: -11, orden: 1 }]], ['tiene el número cero', [{ numero: 0, orden: 1 }]],
    ['tiene un número con decimales', [{ numero: 1.5, orden: 1 }]], ['tiene un número que no cabe', [{ numero: 2 ** 53, orden: 1 }]],
    ['no tiene tareas', []],
  ] as [string, RefTarea[]][])('no se puede escribir ni leer un índice que %s', (_, malo) => {
    expect(() => renderizarIndiceTareas(malo)).toThrow(/índice/);
    expect(leer(marca(JSON.stringify(malo)))).toBeNull();
    const texto = `## Tareas\n\n${malo.map(t => `${t.orden}. #${t.numero}`).join('\n')}\n\n<!-- factory:tareas ${JSON.stringify(malo)} -->`;
    expect(leer(texto)).toBeNull();
  });

  test('los saltos de línea de Windows y los espacios del final no estorban', () =>
    expect(leer(`${c.replaceAll('\n', '\r\n')}\r\n  `)).toEqual(idx));

  describe('ningún marcador se confunde con otro', () => {
    const t = comentarioTransicion({ de: 'factory:plan-aprobado', a: 'factory:en-curso', origen: 'sistema', motivo: '' });
    const p = renderizarComentarioPlan(plan);

    test('el índice no es un plan ni una transición', () => {
      expect(leerPlanAprobado([com(APP, c)], APP)).toBeNull();
      expect(leerUltimaTransicion([com(APP, c)], APP)).toBeNull();
      expect(sinMarcadorPlan(c)).toBe(c);
    });

    test.each([['un plan', p], ['una anulación', ANULACION_PLAN], ['una transición', t], ['el cuerpo de una tarea', cuerpoTarea(tarea, 7, 1, 2)]])('%s no es un índice, ni tapa el que hay', (_, cuerpo) => {
      expect(leer(cuerpo)).toBeNull();
      expect(leerIndiceTareas([com(APP, c), com(APP, cuerpo)], APP)).toEqual(idx);
    });

    test('un índice posterior no tapa el plan', () => expect(leerPlanAprobado([com(APP, p), com(APP, c)], APP)).toEqual(plan));

    test('un plan o un bloqueo que cita marcadores no cuela ningún índice', () => {
      const hostil: Plan = { notas: MARCADORES.join('\n'), tareas: [{ ...tarea, descripcion: MARCADORES.join('\n') }] };
      expect(leer(renderizarComentarioPlan(hostil))).toBeNull();
      const bloqueo = comentarioTransicion({ de: 'factory:lista', a: 'factory:bloqueada', origen: 'sistema', motivo: bloque(MARCADORES.join('\n')) });
      expect(leerIndiceTareas([com(APP, c), com(APP, bloqueo)], APP)).toEqual(idx);
    });
  });
});

describe('situacionIndice', () => {
  const p = com(APP, renderizarComentarioPlan(plan));
  const i = com(APP, renderizarIndiceTareas(idx));

  test('sin índice', () => expect(situacionIndice([p], APP)).toEqual({ tipo: 'ninguno' }));
  test('con un índice posterior al plan', () => expect(situacionIndice([p, i], APP)).toEqual({ tipo: 'vigente', indice: idx }));

  // Hay un plan nuevo: el índice es el de otro plan.
  test('con un índice anterior al plan', () => expect(situacionIndice([p, i, p], APP)).toEqual({ tipo: 'ninguno' }));
  test('un plan anulado después del índice también lo deja atrás', () =>
    expect(situacionIndice([p, i, com(APP, ANULACION_PLAN)], APP)).toEqual({ tipo: 'ninguno' }));

  // Tratarlo como si no hubiera índice crearía las tareas otra vez.
  test('con un índice que no se puede leer', () =>
    expect(situacionIndice([p, com(APP, `${i.cuerpo}\neditado`)], APP)).toEqual({ tipo: 'ilegible' }));

  test('aunque se haya borrado el comentario del plan', () => expect(situacionIndice([i], APP)).toEqual({ tipo: 'vigente', indice: idx }));
  test('el de otra cuenta no cuenta', () => expect(situacionIndice([p, com('intruso', i.cuerpo)], APP)).toEqual({ tipo: 'ninguno' }));
  test('un plan de otra cuenta no lo deja atrás', () =>
    expect(situacionIndice([p, i, com('intruso', p.cuerpo)], APP)).toEqual({ tipo: 'vigente', indice: idx }));

  test('manda la fecha y no el orden de la lista', () =>
    expect(situacionIndice([{ ...i, fecha: '2026-01-02T00:00:00Z' }, p], APP)).toEqual({ tipo: 'vigente', indice: idx }));
});

describe('siguienteTarea', () => {
  test('al empezar libera la primera', () =>
    expect(siguienteTarea(idx, { 11: 'factory:pendiente', 12: 'factory:pendiente' })).toBe(11));
  test('no libera la segunda mientras la primera no está hecha', () =>
    expect(siguienteTarea(idx, { 11: 'factory:en-revision', 12: 'factory:pendiente' })).toBeNull());
  test('libera la segunda cuando la primera está hecha', () =>
    expect(siguienteTarea(idx, { 11: 'factory:hecha', 12: 'factory:pendiente' })).toBe(12));
  test('una tarea bloqueada detiene la cola', () =>
    expect(siguienteTarea(idx, { 11: 'factory:bloqueada', 12: 'factory:pendiente' })).toBeNull());

  test('cuando todas están hechas no queda ninguna', () =>
    expect(siguienteTarea(idx, { 11: 'factory:hecha', 12: 'factory:hecha' })).toBeNull());

  test.each(['factory:implementar', 'factory:cambios-pedidos', 'factory:esperando-aprobacion', 'factory:fusionada', 'factory:en-pausa', 'factory:lista', '', 'bug'])(
    'con la primera en %j no libera ninguna', estado => {
      expect(siguienteTarea(idx, { 11: estado, 12: 'factory:pendiente' })).toBeNull();
      expect(siguienteTarea(idx, { 11: 'factory:hecha', 12: estado })).toBeNull();
    });

  test('si falta el estado de una anterior, no libera ninguna', () => expect(siguienteTarea(idx, { 12: 'factory:pendiente' })).toBeNull());
  test('si falta el suyo, tampoco', () => expect(siguienteTarea(idx, { 11: 'factory:hecha' })).toBeNull());
  // De una en una: si una persona adelantó una posterior, no se lanza otra a la vez.
  test.each(['factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos', 'factory:esperando-aprobacion', 'factory:fusionada', 'factory:en-pausa', 'factory:bloqueada', ''])(
    'si una posterior está en %j, no libera ninguna', estado =>
      expect(siguienteTarea(idx, { 11: 'factory:pendiente', 12: estado })).toBeNull());
  test('si falta el estado de una posterior, tampoco', () => expect(siguienteTarea(idx, { 11: 'factory:pendiente' })).toBeNull());
  test('una posterior ya hecha no estorba', () =>
    expect(siguienteTarea(idx, { 11: 'factory:pendiente', 12: 'factory:hecha' })).toBe(11));

  test('con el índice vacío no hay ninguna', () => expect(siguienteTarea([], { 11: 'factory:pendiente' })).toBeNull());

  test('manda el orden y no la posición, y el índice no cambia', () => {
    const al = [...idx].reverse();
    expect(siguienteTarea(al, { 11: 'factory:pendiente', 12: 'factory:pendiente' })).toBe(11);
    expect(siguienteTarea(al, { 11: 'factory:bloqueada', 12: 'factory:pendiente' })).toBeNull();
    expect(al[0].numero).toBe(12);
  });

  test('una tarea de fuera del índice no cuenta', () =>
    expect(siguienteTarea(idx, { 9: 'factory:pendiente', 11: 'factory:hecha', 12: 'factory:en-revision' })).toBeNull());
});

describe('especificacionCompleta', () => {
  test('completa solo cuando todas están hechas', () => {
    expect(especificacionCompleta(idx, { 11: 'factory:hecha', 12: 'factory:hecha' })).toBe(true);
    expect(especificacionCompleta(idx, { 11: 'factory:hecha', 12: 'factory:fusionada' })).toBe(false);
  });

  test('si falta un estado no está completa', () => expect(especificacionCompleta(idx, { 11: 'factory:hecha' })).toBe(false));
  test('sin tareas no está completa', () => expect(especificacionCompleta([], {})).toBe(false));
});

describe('estadoDeTarea', () => {
  const de = (cambios: Partial<Issue>) => estadoDeTarea(issue(cambios), { numero: 11, orden: 1 }, 7, APP);

  test('el estado de una tarea', () => expect(de({})).toBe('factory:pendiente'));
  test('las etiquetas ajenas no estorban', () => expect(de({ etiquetas: ['bug', 'factory:hecha'] })).toBe('factory:hecha'));
  test('sin estado, null', () => expect(de({ etiquetas: ['bug'] })).toBeNull());
  test('con dos estados, null', () => expect(de({ etiquetas: ['factory:pendiente', 'factory:hecha'] })).toBeNull());
  test.each(['factory:lista', 'factory:plan-aprobado', 'factory:en-curso'])('%s no es un estado de tarea: null', e => expect(de({ etiquetas: [e] })).toBeNull());
  test('cerrada sin estar hecha, null', () => expect(de({ abierto: false })).toBeNull());
  test('hecha, aunque ya esté cerrada', () => expect(de({ abierto: false, etiquetas: ['factory:hecha'] })).toBe('factory:hecha'));

  // El índice lo puede editar quien tiene escritura: el issue tiene que decir lo mismo.
  test.each([
    ['es de otra cuenta', { autor: 'ana' }], ['no tiene marcador', { cuerpo: 'x' }], ['es de otra especificación', { cuerpo: cuerpoTarea(tarea, 8, 1, 2) }],
    ['tiene otro orden', { cuerpo: cuerpoTarea(tarea, 7, 2, 2) }], ['es un PR', { esPr: true }], ['es otro issue', { numero: 99 }],
  ])('un issue que %s no cuenta', (_, cambios) => expect(de(cambios)).toBeNull());
});

describe('planificarTareas', () => {
  const planificar = (issues: Issue[]) => planificarTareas(plan, 7, issues, APP);
  const primera = issue();
  const segunda = issue({ numero: 12, cuerpo: cuerpoTarea(plan.tareas[1], 7, 2, 2) });

  test('sin tareas previas se crean todas, en orden y con su parte del plan', () => {
    const r = planificar([]);
    expect(r).toEqual({
      accion: 'crear',
      tareas: [
        { orden: 1, numero: null, titulo: 'Botón', cuerpo: cuerpoTarea(plan.tareas[0], 7, 1, 2) },
        { orden: 2, numero: null, titulo: 'Pie', cuerpo: cuerpoTarea(plan.tareas[1], 7, 2, 2) },
      ],
    });
  });

  const numeros = (issues: Issue[]) => {
    const r = planificar(issues);
    return r.accion === 'crear' ? r.tareas.map(t => t.numero) : r.motivo;
  };

  // Un intento anterior creó una parte y no llegó al índice.
  test('las que ya creó un intento anterior se aprovechan', () => {
    expect(numeros([primera])).toEqual([11, null]);
    expect(numeros([segunda])).toEqual([null, 12]);
    expect(numeros([segunda, primera])).toEqual([11, 12]);
  });

  test('GitHub puede cambiar los saltos de línea', () =>
    expect(numeros([issue({ cuerpo: `${primera.cuerpo.replaceAll('\n', '\r\n')}\r\n` })])).toEqual([11, null]));

  test.each([
    ['son de una persona con el marcador copiado', issue({ autor: 'ana' })], ['son de otra especificación', issue({ cuerpo: cuerpoTarea(tarea, 8, 1, 2) })],
    ['no tienen marcador', issue({ cuerpo: 'hola' })], ['son un PR', issue({ esPr: true })],
    ['los cerró una persona', issue({ abierto: false })], ['cerró una persona estando en revisión', issue({ abierto: false, etiquetas: ['factory:en-revision'] })], ['se hicieron con un plan anterior', issue({ abierto: false, etiquetas: ['factory:hecha'], cuerpo: cuerpoTarea({ ...tarea, descripcion: 'otra' }, 7, 1, 1) })],
  ].map(([n, i]) => [n, i] as [string, Issue]))('los issues que %s ni se aprovechan ni estorban', (_, i) => expect(numeros([i])).toEqual([null, null]));

  // Crearlas otra vez dejaría dos tareas para lo mismo.
  test.each([
    ['es de otro plan', issue({ cuerpo: cuerpoTarea({ ...tarea, descripcion: 'otra' }, 7, 1, 2) })],
    ['es de un plan con otro número de tareas', issue({ cuerpo: cuerpoTarea(tarea, 7, 1, 3) })],
    ['sobra', issue({ cuerpo: cuerpoTarea(tarea, 7, 3, 3) })],
    ['no tiene estado', issue({ etiquetas: [] })], ['tiene un estado de especificación', issue({ etiquetas: ['factory:lista'] })],
    ['tiene dos estados', issue({ etiquetas: ['factory:pendiente', 'factory:implementar'] })],
    ['se editó', issue({ cuerpo: primera.cuerpo.replace('Añadir botón', 'Otra cosa') })],
  ])('si hay una tarea abierta de la especificación que %s, bloquea y la nombra', (_, i) => {
    const r = planificar([segunda, i]);
    expect(r.accion).toBe('bloquear');
    expect(numeros([segunda, i])).toMatch(/#11\b.*ciérrala/i);
    expect(numeros([segunda, i])).toContain('`factory:plan-aprobado`');
    expect(numeros([segunda, i])).not.toContain('#12');
  });

  // Si se borra el índice, crear otra vez una tarea empezada o hecha repetiría su trabajo.
  test.each(['factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos', 'factory:esperando-aprobacion', 'factory:fusionada', 'factory:bloqueada', 'factory:en-pausa', 'factory:hecha'])(
    'una tarea de este plan que ya está en %s se aprovecha', estado => expect(numeros([issue({ etiquetas: [estado] })])).toEqual([11, null]));

  test('una tarea hecha se aprovecha aunque esté cerrada', () =>
    expect(numeros([issue({ abierto: false, etiquetas: ['factory:hecha'] }), segunda])).toEqual([11, 12]));

  // Su código ya está en main: volver a crearla lo repetiría.
  test('una fusionada que se cerró sin verificar bloquea y se nombra', () => {
    expect(numeros([issue({ abierto: false, etiquetas: ['factory:fusionada'] })])).toMatch(/#11.*`factory:hecha`.*`factory:plan-aprobado`/);
    expect(numeros([issue({ abierto: false, etiquetas: ['factory:fusionada'], cuerpo: cuerpoTarea({ ...tarea, descripcion: 'otra' }, 7, 1, 2) })])).toEqual([null, null]);
  });

  test('con una hecha y otra abierta para lo mismo, bloquea', () =>
    expect(numeros([issue({ abierto: false, etiquetas: ['factory:hecha'] }), issue({ numero: 13 })])).toMatch(/#11, #13/));

  test('con dos hechas para lo mismo, vale la primera', () =>
    expect(numeros([issue({ numero: 13, abierto: false, etiquetas: ['factory:hecha'] }), issue({ abierto: false, etiquetas: ['factory:hecha'] })])).toEqual([11, null]));

  test('una hecha que cerró otra cuenta haciéndose pasar por la aplicación no cuenta', () =>
    expect(numeros([issue({ autor: 'ana', abierto: false, etiquetas: ['factory:hecha'] })])).toEqual([null, null]));

  test('dos tareas abiertas para lo mismo: bloquea y nombra las dos', () =>
    expect(numeros([primera, issue({ numero: 13 })])).toMatch(/#11, #13/));

  // La especificación queda bloqueada: añadir una etiqueta le dejaría dos estados, y la guardia la volvería a bloquear.
  test.each<[string, Issue[]]>([
    ['una fusionada sin verificar', [issue({ abierto: false, etiquetas: ['factory:fusionada'] })]],
    ['una tarea ajena', [segunda, issue({ etiquetas: [] })]],
    ['dos para lo mismo', [primera, issue({ numero: 13 })]],
  ])('con %s, pide dejar una única etiqueta de estado, no añadir otra', (_, issues) => {
    const motivo = String(numeros(issues));
    expect(motivo).not.toMatch(/ponle|ponles|vuelve a poner/);
    expect(motivo).toContain('deja `factory:plan-aprobado` como su única etiqueta de estado');
  });
  test('con una fusionada sin verificar, pide dejarla hecha como su única etiqueta', () =>
    expect(numeros([issue({ abierto: false, etiquetas: ['factory:fusionada'] })])).toContain('deja `factory:hecha` como su única etiqueta de estado'));

  test('el motivo no lleva texto del plan', () =>
    expect(numeros([issue({ titulo: 'INTRUSO', cuerpo: cuerpoTarea({ ...tarea, descripcion: 'INTRUSO' }, 7, 1, 2) })])).not.toContain('INTRUSO'));

  test('sin login de la aplicación no se aprovecha ninguna', () =>
    expect(planificarTareas(plan, 7, [issue({ autor: '' })], '')).toMatchObject({ accion: 'crear', tareas: [{ numero: null }, { numero: null }] }));
});
