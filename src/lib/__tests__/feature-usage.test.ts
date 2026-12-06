// Registro local de "recurso já usado" e de "dica dispensada" (descoberta de recursos, 05/12).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dismissTip, featureEvents, isTipDismissed, markFeatureUsed, usedFeatures } from '../feature-usage';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = memoryStorage();
});
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('recursos usados', () => {
  it('marca e lê por usuário', () => {
    markFeatureUsed('u1', 'pantry');
    expect(usedFeatures('u1').has('pantry')).toBe(true);
    expect(usedFeatures('u2').size).toBe(0);
  });

  it('sem usuário não faz nada', () => {
    expect(() => markFeatureUsed(undefined, 'pantry')).not.toThrow();
  });

  it('JSON corrompido vira "nada usado"', () => {
    localStorage.setItem('nc-features-used:u1', '{x');
    expect(usedFeatures('u1').size).toBe(0);
  });

  it('sem armazenamento (modo privado) não quebra', () => {
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => markFeatureUsed('u1', 'pantry')).not.toThrow();
    expect(usedFeatures('u1').size).toBe(0);
  });

  it('avisa quem está ouvindo (outra parte da tela atualiza)', () => {
    let detail: unknown = null;
    const listener = (e: Event) => (detail = (e as CustomEvent).detail);
    featureEvents.addEventListener('nc-feature-used', listener);
    markFeatureUsed('u1', 'pantry');
    featureEvents.removeEventListener('nc-feature-used', listener);
    expect(detail).toEqual({ userId: 'u1', id: 'pantry' });
  });
});

describe('dicas dispensadas', () => {
  it('"Entendi" fica guardado por usuário', () => {
    dismissTip('u1', 'diary_photo');
    expect(isTipDismissed('u1', 'diary_photo')).toBe(true);
    expect(isTipDismissed('u2', 'diary_photo')).toBe(false);
  });
});
