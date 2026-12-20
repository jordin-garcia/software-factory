import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { VERSION_CLAUDE_CODE } from '../scripts/lib/roles.js';
import { cambiarVersion, decidirActualizacion, pasoFallido, prsSustituidos } from '../scripts/lib/version.js';

describe('decidirActualizacion', () => {
  test.each([
    ['2.1.332', '2.1.333', true],
    ['2.1.332', '2.2.0', true],
    ['2.1.332', '3.0.0', true],
    ['2.1.332', '2.1.332', false],
    ['2.1.332', '2.1.99', false],
    ['2.10.0', '2.9.9', false],
  ])('de %s a %s: %s', (actual, ultima, esperado) => expect(decidirActualizacion(actual, ultima)).toBe(esperado));

  test.each(['', 'latest', '2.1', '2.1.333-beta.1', '2.1.333; rm -rf /', '2.1.333\n'])(
    'una versión que no es x.y.z (%j) lanza', v => {
      expect(() => decidirActualizacion('2.1.332', v)).toThrow(/versión/);
      expect(() => decidirActualizacion(v, '2.1.332')).toThrow(/versión/);
    });
});

describe('cambiarVersion', () => {
  test('cambia solo la versión del archivo real', () => {
    const antes = readFileSync('scripts/lib/roles.ts', 'utf8');
    const despues = cambiarVersion(antes, '99.0.1');
    expect(despues).toBe(antes.replace(`'${VERSION_CLAUDE_CODE}'`, "'99.0.1'"));
    expect(despues).not.toBe(antes);
  });

  test('lanza si no encuentra la constante', () => expect(() => cambiarVersion('nada', '1.2.3')).toThrow());

  test('lanza si la versión no vale', () =>
    expect(() => cambiarVersion("export const VERSION_CLAUDE_CODE = '1.0.0';", "1'; x")).toThrow(/versión/));
});

describe('pasoFallido', () => {
  test('si todo pasó, ninguno', () =>
    expect(pasoFallido([['instalar', 'success'], ['tests', 'success']])).toBeNull());

  test('da el primero que no pasó', () =>
    expect(pasoFallido([['instalar', 'success'], ['tests', 'failure'], ['prueba', 'skipped']])).toBe('tests'));

  test('un paso sin resultado cuenta como fallido', () => expect(pasoFallido([['instalar', '']])).toBe('instalar'));
});

describe('prsSustituidos', () => {
  const APP = 'factory[bot]';
  const pr = (numero: number, rama: string, autor = APP) => ({ numero, rama, autor });

  test('da los PR de la aplicación para versiones anteriores a la propuesta', () =>
    expect(prsSustituidos([
      pr(1, 'factory/claude-code-2.1.337'),
      pr(2, 'factory/claude-code-2.1.347'),
      pr(3, 'factory/claude-code-2.1.353'),
    ], '2.1.353', APP)).toEqual([1, 2]));

  test('compara versiones como números, no como texto', () =>
    expect(prsSustituidos([pr(1, 'factory/claude-code-2.1.99'), pr(2, 'factory/claude-code-2.2.0')], '2.10.0', APP))
      .toEqual([1, 2]));

  test('no da el de la versión propuesta ni los de versiones más nuevas', () =>
    expect(prsSustituidos([pr(1, 'factory/claude-code-2.1.353'), pr(2, 'factory/claude-code-2.1.360')], '2.1.353', APP))
      .toEqual([]));

  test('no da los PR de otras personas, aunque la rama tenga ese nombre', () =>
    expect(prsSustituidos([pr(1, 'factory/claude-code-2.1.337', 'una-persona')], '2.1.353', APP)).toEqual([]));

  test.each(['factory/despachador-b627cbb', 'factory/claude-code-2.1', 'factory/claude-code-2.1.337-beta', 'otra/claude-code-2.1.337'])(
    'no da un PR cuya rama no es de una versión (%s)', rama =>
      expect(prsSustituidos([pr(1, rama)], '2.1.353', APP)).toEqual([]));

  test('sin login de la aplicación no da ninguno', () =>
    expect(prsSustituidos([pr(1, 'factory/claude-code-2.1.337', '')], '2.1.353', '')).toEqual([]));

  test('lanza si la versión propuesta no vale', () =>
    expect(() => prsSustituidos([], '2.1', APP)).toThrow(/versión/));
});
