import { describe, expect, it } from 'vitest';
import { isStaleBuildError, nextReload } from '../stale-build';

describe('nextReload', () => {
  const at = (first: number, n: number) => JSON.stringify({ first, n });

  it('tenta de novo com espera crescente: 0 s, 3 s, 8 s e 20 s', () => {
    const now = 1_000_000;
    expect(nextReload(null, now)).toEqual({ delay: 0, save: { first: now, n: 1 } });
    expect(nextReload(at(now, 1), now + 1_000)).toEqual({ delay: 3_000, save: { first: now, n: 2 } });
    expect(nextReload(at(now, 2), now + 5_000)).toEqual({ delay: 8_000, save: { first: now, n: 3 } });
    expect(nextReload(at(now, 3), now + 15_000)).toEqual({ delay: 20_000, save: { first: now, n: 4 } });
  });

  it('depois de 4 tentativas em 2 minutos, desiste (mostra a tela de erro)', () => {
    expect(nextReload(at(1_000_000, 4), 1_000_000 + 60_000)).toBeNull();
  });

  it('passados 2 minutos, recomeça (outra publicação, horas depois, na mesma aba)', () => {
    expect(nextReload(at(1_000_000, 4), 1_000_000 + 120_000)).toEqual({ delay: 0, save: { first: 1_120_000, n: 1 } });
  });

  it('valor antigo ou estragado no sessionStorage vale como primeira tentativa', () => {
    expect(nextReload('1700000000000', 5)).toEqual({ delay: 0, save: { first: 5, n: 1 } });
    expect(nextReload('{x', 5)).toEqual({ delay: 0, save: { first: 5, n: 1 } });
  });
});

describe('isStaleBuildError', () => {
  it('reconhece o erro de arquivo da versão antiga nos navegadores', () => {
    expect(isStaleBuildError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js'))).toBe(true);
    expect(isStaleBuildError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isStaleBuildError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isStaleBuildError('Unable to preload CSS for /assets/x.css')).toBe(true);
  });

  it('não confunde com outros erros', () => {
    expect(isStaleBuildError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isStaleBuildError(null)).toBe(false);
  });
});
