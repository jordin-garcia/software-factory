import { describe, expect, test } from 'vitest';
import { atenderEvento } from '../scripts/cli/guardia-io.js';
import { ETIQUETAS, leerUltimaTransicion, marcadoresTransicion } from '../scripts/lib/estados.js';
import type { ClienteGitHub } from '../scripts/lib/github.js';
import type { Permiso } from '../scripts/lib/tipos.js';
import {
  type EntradaGuardia, consumeCupo, decidirGuardia, dentroDeHorario, formatearSalidas, leerActiva, leerEvento,
  planificarBloqueo,
} from '../scripts/lib/guardia.js';

const APP = 'factory-app[bot]';

const base: EntradaGuardia = {
  activa: true, horario: '00-24', zona: 'UTC', ahora: new Date('2026-01-01T12:00:00Z'),
  permisoActor: 'admin', permisoAutor: 'admin', etiquetas: ['factory:lista'], etiquetaDisparadora: 'factory:lista',
  consumeCupo: true,
};
const accion = (over: Partial<EntradaGuardia>) => decidirGuardia({ ...base, ...over }).accion;

describe('dentroDeHorario', () => {
  const a = (hora: string, horario: string, zona = 'UTC') =>
    dentroDeHorario(new Date(`2026-01-01T${hora}:00Z`), horario, zona);

  test('horario simple', () => {
    expect(a('12:00', '09-18')).toBe(true);
    expect(a('18:00', '09-18')).toBe(false);
  });

  test('incluye la hora de inicio y excluye la de fin', () => {
    expect(a('08:59', '09-18')).toBe(false);
    expect(a('09:00', '09-18')).toBe(true);
    expect(a('17:59', '09-18')).toBe(true);
  });

  test('horario que cruza la medianoche', () => {
    expect(a('23:00', '22-06')).toBe(true);
    expect(a('07:00', '22-06')).toBe(false);
  });

  test('el horario que cruza la medianoche cubre las dos partes y respeta los bordes', () => {
    expect(a('21:59', '22-06')).toBe(false);
    expect(a('22:00', '22-06')).toBe(true);
    expect(a('00:00', '22-06')).toBe(true);
    expect(a('05:59', '22-06')).toBe(true);
    expect(a('06:00', '22-06')).toBe(false);
  });

  test('00-24 es siempre, en las 24 horas', () => {
    for (let h = 0; h < 24; h++) expect(a(`${String(h).padStart(2, '0')}:30`, '00-24')).toBe(true);
  });

  test('la medianoche es la hora 0', () => {
    expect(a('00:00', '00-01')).toBe(true);
    expect(a('00:00', '23-24')).toBe(false);
    expect(a('00:00', '22-00')).toBe(false);
  });

  test('respeta la zona horaria', () => {
    expect(a('03:00', '20-23', 'America/Guatemala')).toBe(true);
    expect(a('03:00', '20-23', 'UTC')).toBe(false);
  });

  test('respeta el horario de verano de la zona', () => {
    expect(dentroDeHorario(new Date('2026-01-15T08:30:00Z'), '09-10', 'Europe/Madrid')).toBe(true);
    expect(dentroDeHorario(new Date('2026-07-15T08:30:00Z'), '09-10', 'Europe/Madrid')).toBe(false);
  });

  test.each(['siempre', '', '9-18', '09-18 ', '09:00-18:00', '24-06', '09-25', '30-40', '09-09', '00-00', '09-18\n'])(
    'el horario mal escrito %j lanza', horario => expect(() => a('12:00', horario)).toThrow(/HH-HH/));

  test.each(['', 'Marte/Olimpo'])('la zona inválida %j lanza', zona =>
    expect(() => a('12:00', '00-24', zona)).toThrow(/zona horaria/));

  // Los repositorios son públicos: el mensaje acaba en el registro del flujo.
  test.each([['el horario', 'valor-privado', 'UTC'], ['la zona', '00-24', 'valor-privado']])(
    'el error no repite el valor de %s', (_, horario, zona) => {
      expect(() => a('12:00', horario, zona)).toThrow(/^(?!.*valor-privado)/);
    });
});

describe('decidirGuardia', () => {
  test('caso normal ejecuta', () => expect(accion({})).toBe('ejecutar'));

  test.each(['read', 'none'] as const)('actor con permiso %s se ignora', p =>
    expect(accion({ permisoActor: p })).toBe('ignorar'));

  test.each(['read', 'none'] as const)('issue de un autor con permiso %s etiquetado por un colaborador se bloquea', p =>
    expect(accion({ permisoAutor: p })).toBe('bloquear'));

  test('write basta para el actor y para el autor', () =>
    expect(accion({ permisoActor: 'write', permisoAutor: 'write' })).toBe('ejecutar'));

  test('dos etiquetas de estado se bloquea', () =>
    expect(accion({ etiquetas: ['factory:lista', 'factory:en-curso'] })).toBe('bloquear'));

  test('una etiqueta ajena no es conflicto', () =>
    expect(accion({ etiquetas: ['bug', 'factory:lista'] })).toBe('ejecutar'));

  test('evento viejo cuyo estado ya cambió se ignora', () =>
    expect(accion({ etiquetas: ['factory:plan-propuesto'] })).toBe('ignorar'));

  test('si ya no hay ninguna etiqueta de estado se ignora', () =>
    expect(accion({ etiquetas: ['bug'] })).toBe('ignorar'));

  test('factory apagada espera', () => expect(accion({ activa: false })).toBe('esperar'));

  test('fuera de horario espera', () => expect(accion({ horario: '13-18' })).toBe('esperar'));

  test('un trabajo sin cupo corre aunque esté apagada', () =>
    expect(accion({ activa: false, consumeCupo: false })).toBe('ejecutar'));

  test('un trabajo sin cupo corre fuera de horario', () =>
    expect(accion({ horario: '13-18', consumeCupo: false })).toBe('ejecutar'));

  test('un horario mal escrito lanza cuando hay que consultarlo', () =>
    expect(() => accion({ horario: 'siempre' })).toThrow(/HH-HH/));

  describe('orden de las reglas', () => {
    const conflicto = ['factory:lista', 'factory:en-curso'];

    test('un actor sin escritura no puede hacer que se bloquee nada', () =>
      expect(accion({ permisoActor: 'read', permisoAutor: 'none', etiquetas: conflicto })).toBe('ignorar'));

    test('el autor se comprueba antes que el conflicto', () =>
      expect(decidirGuardia({ ...base, permisoAutor: 'none', etiquetas: conflicto }).motivo).toMatch(/autor/));

    test('el autor se comprueba antes que el evento viejo', () =>
      expect(accion({ permisoAutor: 'none', etiquetas: ['factory:plan-propuesto'] })).toBe('bloquear'));

    test('el conflicto se comprueba antes que el evento viejo', () =>
      expect(accion({ etiquetas: ['factory:implementar', 'factory:en-curso'] })).toBe('bloquear'));

    test('el autor se comprueba aunque la factory esté apagada', () =>
      expect(accion({ activa: false, permisoAutor: 'none' })).toBe('bloquear'));

    test('el evento viejo se ignora aunque la factory esté apagada', () =>
      expect(accion({ activa: false, etiquetas: ['factory:plan-propuesto'] })).toBe('ignorar'));
  });

  test('el motivo del conflicto nombra solo etiquetas de estado', () => {
    const { motivo } = decidirGuardia({ ...base, etiquetas: ['texto ajeno', 'factory:lista', 'factory:en-curso', 'factory:x'] });
    expect(motivo).toContain('factory:lista');
    expect(motivo).toContain('factory:en-curso');
    expect(motivo).not.toMatch(/texto ajeno|factory:x/);
  });
});

describe('consumeCupo', () => {
  const CON_AGENTE = ['factory:lista', 'factory:implementar', 'factory:en-revision', 'factory:cambios-pedidos'];
  test.each(ETIQUETAS.map(e => e.nombre))('%s', estado =>
    expect(consumeCupo(estado)).toBe(CON_AGENTE.includes(estado)));
});

describe('planificarBloqueo', () => {
  const motivo = 'motivo fijo';
  const leer = (comentario: string) =>
    leerUltimaTransicion([{ autor: APP, cuerpo: comentario, fecha: '2026-01-01T00:00:00Z' }], APP);

  test('cambia el estado por bloqueada y deja el marcador', () => {
    const p = planificarBloqueo(['bug', 'factory:lista'], 'factory:lista', motivo)!;
    expect(p).toMatchObject({ quitar: ['factory:lista'], poner: ['factory:bloqueada'] });
    expect(p.comentario).toContain(motivo);
    expect(leer(p.comentario)).toEqual({ de: 'factory:lista', a: 'factory:bloqueada', origen: 'sistema' });
  });

  test('no quita las etiquetas ajenas', () =>
    expect(planificarBloqueo(['bug', 'factory:x', 'factory:lista'], 'factory:lista', motivo)!.quitar)
      .toEqual(['factory:lista']));

  test('con dos estados quita los dos y el origen es la etiqueta disparadora', () => {
    const p = planificarBloqueo(['factory:plan-propuesto', 'factory:plan-aprobado'], 'factory:plan-aprobado', motivo)!;
    expect(p.quitar).toEqual(['factory:plan-propuesto', 'factory:plan-aprobado']);
    expect(p.poner).toEqual(['factory:bloqueada']);
    expect(leer(p.comentario)).toEqual({ de: 'factory:plan-aprobado', a: 'factory:bloqueada', origen: 'sistema' });
  });

  test('si el estado ya no es el de la etiqueta disparadora, el origen es el estado actual', () =>
    expect(leer(planificarBloqueo(['factory:en-curso'], 'factory:lista', motivo)!.comentario)!.de)
      .toBe('factory:en-curso'));

  test.each([
    ['final', ['factory:hecha', 'factory:en-curso']],
    ['bloqueada', ['factory:bloqueada', 'factory:en-curso']],
  ])('con dos estados y la disparadora ausente, el origen no es el estado %s', (_, etiquetas) =>
    expect(leer(planificarBloqueo(etiquetas, 'factory:lista', motivo)!.comentario)!.de).toBe('factory:en-curso'));

  test('si ya no queda ningún estado, el origen es la etiqueta disparadora', () => {
    const p = planificarBloqueo(['bug'], 'factory:lista', motivo)!;
    expect(p).toMatchObject({ quitar: [], poner: ['factory:bloqueada'] });
    expect(leer(p.comentario)!.de).toBe('factory:lista');
  });

  test('bloqueada junto a otro estado: quita el otro y no vuelve a ponerla', () => {
    const p = planificarBloqueo(['factory:bloqueada', 'factory:lista'], 'factory:lista', motivo)!;
    expect(p).toMatchObject({ quitar: ['factory:lista'], poner: [] });
    expect(leer(p.comentario)!.de).toBe('factory:lista');
  });

  // Sin esto, dos eventos seguidos del mismo issue dejarían el comentario dos veces.
  test.each(['factory:bloqueada', 'factory:hecha'])('si el estado ya es solo %s no hay nada que cambiar', estado =>
    expect(planificarBloqueo([estado], 'factory:lista', motivo)).toBeNull());
});

describe('leerEvento', () => {
  const evento = { action: 'labeled', issue: { number: 7 }, label: { name: 'factory:lista' }, sender: { login: 'ana' } };

  test('lee un issue etiquetado', () =>
    expect(leerEvento('issues', evento)).toEqual({ issue: 7, etiqueta: 'factory:lista', actor: 'ana' }));

  test.each(['pull_request', 'pull_request_target', 'pull_request_review', 'workflow_run', 'status', 'schedule'])(
    'el evento %s no es de la guardia', nombre => expect(leerEvento(nombre, evento)).toBeNull());

  test('otra acción sobre un issue no es de la guardia', () =>
    expect(leerEvento('issues', { ...evento, action: 'unlabeled' })).toBeNull());

  test.each([
    ['sin issue', { ...evento, issue: undefined }],
    ['con un número que no es entero positivo', { ...evento, issue: { number: '7\naccion=ejecutar' } }],
    ['con número 0', { ...evento, issue: { number: 0 } }],
    ['sin etiqueta', { ...evento, label: undefined }],
    ['sin actor', { ...evento, sender: undefined }],
    ['con el actor vacío', { ...evento, sender: { login: '' } }],
    ['si no es un objeto', null],
  ])('lanza %s', (_, e) => expect(() => leerEvento('issues', e)).toThrow(/evento/));
});

describe('leerActiva', () => {
  test('true y false', () => {
    expect(leerActiva('true')).toBe(true);
    expect(leerActiva('false')).toBe(false);
  });

  test.each(['', 'TRUE', 'si', '1'])('%j lanza en lugar de suponer un valor', v =>
    expect(() => leerActiva(v)).toThrow(/FACTORY_ACTIVA/));
});

describe('formatearSalidas', () => {
  test('escribe accion, issue y tipo, una por línea', () =>
    expect(formatearSalidas({ accion: 'ejecutar', issue: 7, tipo: 'tarea' })).toBe('accion=ejecutar\nissue=7\ntipo=tarea\n'));

  test('sin issue ni tipo quedan vacías', () =>
    expect(formatearSalidas({ accion: 'ignorar', issue: null, tipo: null })).toBe('accion=ignorar\nissue=\ntipo=\n'));
});

describe('atenderEvento', () => {
  interface Falso { autor?: string; etiquetas?: string[]; permisos?: Record<string, Permiso> }

  // Anota las llamadas. Un login sin permiso declarado no tiene ninguno.
  function falso(p: Falso = {}) {
    const llamadas: string[] = [];
    const comentarios: string[] = [];
    let etiquetas = p.etiquetas ?? ['factory:lista'];
    const cliente = {
      leerIssue: async (numero: number) => {
        llamadas.push(`leerIssue ${numero}`);
        return {
          numero, nodoId: 'I_1', titulo: 'TITULO DEL ISSUE', cuerpo: 'CUERPO DEL ISSUE', autor: p.autor ?? 'ana',
          etiquetas, abierto: true, esPr: false,
        };
      },
      leerPermiso: async (usuario: string) => {
        llamadas.push(`leerPermiso ${usuario}`);
        return (p.permisos ?? { ana: 'admin' })[usuario] ?? 'none';
      },
      cambiarEtiquetas: async (_: number, c: { quitar: string[]; poner: string[] }) => {
        llamadas.push('cambiarEtiquetas');
        etiquetas = [...etiquetas.filter(e => !c.quitar.includes(e)), ...c.poner];
      },
      comentar: async (_: number, cuerpo: string) => {
        llamadas.push('comentar');
        comentarios.push(cuerpo);
      },
    } as unknown as ClienteGitHub;
    return { cliente, llamadas, comentarios, etiquetas: () => etiquetas };
  }

  const evento = { issue: 7, etiqueta: 'factory:lista', actor: 'ana' };
  const config = { activa: true, horario: '00-24', zona: 'UTC', ahora: new Date('2026-01-01T12:00:00Z'), appLogin: APP };

  test('caso normal: ejecuta y no escribe nada', async () => {
    const f = falso();
    expect((await atenderEvento(f.cliente, evento, config)).salidas)
      .toEqual({ accion: 'ejecutar', issue: 7, tipo: 'especificacion' });
    expect(f.llamadas).not.toContain('cambiarEtiquetas');
    expect(f.llamadas).not.toContain('comentar');
  });

  test('un evento que no es de la guardia se ignora sin llamar a la API', async () => {
    const f = falso();
    expect((await atenderEvento(f.cliente, null, config)).salidas).toEqual({ accion: 'ignorar', issue: null, tipo: null });
    expect(f.llamadas).toEqual([]);
  });

  // Los estados compartidos no disparan ningún rol. Además, la guardia pone factory:bloqueada y eso lanza otro evento.
  test.each(['factory:hecha', 'factory:en-pausa', 'factory:bloqueada', 'bug', 'factory:inventada'])(
    'la etiqueta %s no tiene tipo: se ignora sin llamar a la API, aunque el autor sea externo', async etiqueta => {
      const f = falso({ autor: 'externo', etiquetas: [etiqueta] });
      expect((await atenderEvento(f.cliente, { ...evento, etiqueta }, config)).salidas)
        .toEqual({ accion: 'ignorar', issue: 7, tipo: null });
      expect(f.llamadas).toEqual([]);
    });

  test('issue de un externo etiquetado por un colaborador: bloquea, comenta y no copia su texto', async () => {
    const f = falso({ autor: 'externo', etiquetas: ['ETIQUETA AJENA', 'factory:lista'] });
    const r = await atenderEvento(f.cliente, evento, config);
    expect(r.salidas).toEqual({ accion: 'bloquear', issue: 7, tipo: 'especificacion' });
    expect(f.etiquetas()).toEqual(['ETIQUETA AJENA', 'factory:bloqueada']);
    expect(f.comentarios).toHaveLength(1);
    expect(f.comentarios[0]).toContain('autor');
    expect(f.comentarios[0] + r.motivo).not.toMatch(/TITULO|CUERPO|AJENA/);
  });

  test('un segundo evento del mismo issue bloqueado no repite el comentario', async () => {
    const f = falso({ autor: 'externo' });
    await atenderEvento(f.cliente, evento, config);
    expect((await atenderEvento(f.cliente, evento, config)).salidas.accion).toBe('bloquear');
    expect(f.comentarios).toHaveLength(1);
  });

  test('dos etiquetas de estado: queda solo bloqueada y el comentario nombra las dos', async () => {
    const f = falso({ etiquetas: ['factory:plan-propuesto', 'factory:lista'] });
    expect((await atenderEvento(f.cliente, evento, config)).salidas.accion).toBe('bloquear');
    expect(f.etiquetas()).toEqual(['factory:bloqueada']);
    expect(f.comentarios[0]).toContain('`factory:plan-propuesto`, `factory:lista`');
  });

  test('un actor sin escritura no cambia nada', async () => {
    const f = falso({ autor: 'externo' });
    expect((await atenderEvento(f.cliente, { ...evento, actor: 'otro' }, config)).salidas.accion).toBe('ignorar');
    expect(f.comentarios).toEqual([]);
    expect(f.etiquetas()).toEqual(['factory:lista']);
  });

  // La aplicación crea las tareas y mueve las etiquetas, y no es colaboradora del repositorio.
  test('la aplicación de la factory vale como actor y como autor', async () => {
    const f = falso({ autor: APP, etiquetas: ['factory:implementar'], permisos: {} });
    expect((await atenderEvento(f.cliente, { issue: 7, etiqueta: 'factory:implementar', actor: APP }, config)).salidas)
      .toEqual({ accion: 'ejecutar', issue: 7, tipo: 'tarea' });
    expect(f.llamadas).toEqual(['leerIssue 7']);
  });

  test('otra aplicación no vale como autora', async () => {
    const f = falso({ autor: 'otra-app[bot]' });
    expect((await atenderEvento(f.cliente, evento, config)).salidas.accion).toBe('bloquear');
  });

  test('un autor borrado no tiene permiso', async () => {
    const f = falso({ autor: '', permisos: { ana: 'admin', '': 'admin' } });
    expect((await atenderEvento(f.cliente, evento, config)).salidas.accion).toBe('bloquear');
  });

  // Un login de persona daría permiso de escritura a quien se llame así.
  test.each(['', 'ana', 'factory-app', '[bot]'])('el login de la aplicación %j lanza', async appLogin => {
    const f = falso();
    await expect(atenderEvento(f.cliente, evento, { ...config, appLogin })).rejects.toThrow(/FACTORY_APP_LOGIN/);
    expect(f.llamadas).toEqual([]);
  });

  // En pausa, con la transición: la reconciliación lo devuelve a su estado cuando la factory pueda trabajar.
  test.each<[string, Partial<typeof config>, string]>([
    ['apagada', { activa: false }, 'la factory está apagada'],
    ['fuera de horario', { horario: '13-18' }, 'la factory está fuera de horario'],
  ])('%s: un estado con agente espera en pausa', async (_, cambio, motivo) => {
    const f = falso({ etiquetas: ['bug', 'factory:lista'] });
    const r = await atenderEvento(f.cliente, evento, { ...config, ...cambio });
    expect(r.salidas).toEqual({ accion: 'esperar', issue: 7, tipo: 'especificacion' });
    expect(f.etiquetas()).toEqual(['bug', 'factory:en-pausa']);
    expect(f.comentarios).toHaveLength(1);
    expect(marcadoresTransicion(f.comentarios[0])).toEqual([{ de: 'factory:lista', a: 'factory:en-pausa', origen: 'sistema' }]);
    expect(f.comentarios[0]).toContain(motivo);
    expect(f.comentarios[0]).not.toMatch(/TITULO|CUERPO/);
  });

  test('apagada: si al ir a pausarlo ya no está en ese estado, no lo toca', async () => {
    const f = falso();
    let lecturas = 0;
    const leer = f.cliente.leerIssue;
    f.cliente.leerIssue = async (n: number) => {
      const i = await leer(n);
      return ++lecturas === 2 ? { ...i, etiquetas: ['factory:bloqueada'] } : i;
    };
    expect((await atenderEvento(f.cliente, evento, { ...config, activa: false })).salidas.accion).toBe('esperar');
    expect(f.llamadas).not.toContain('cambiarEtiquetas');
    expect(f.comentarios).toEqual([]);
  });

  test('apagada: un evento que ya no vale no pausa nada', async () => {
    const f = falso({ etiquetas: ['factory:plan-propuesto'] });
    expect((await atenderEvento(f.cliente, evento, { ...config, activa: false })).salidas.accion).toBe('ignorar');
    expect(f.comentarios).toEqual([]);
  });

  test('apagada: un estado sin agente ejecuta', async () => {
    const f = falso({ etiquetas: ['factory:plan-aprobado'] });
    const r = await atenderEvento(f.cliente, { ...evento, etiqueta: 'factory:plan-aprobado' }, { ...config, activa: false });
    expect(r.salidas.accion).toBe('ejecutar');
  });

  test('si no se puede leer un permiso, lanza en lugar de ejecutar', async () => {
    const f = falso();
    f.cliente.leerPermiso = async () => { throw new Error('API caída'); };
    await expect(atenderEvento(f.cliente, evento, config)).rejects.toThrow('API caída');
  });
});
