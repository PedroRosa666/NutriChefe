import { describe, expect, it } from 'vitest';
import { isGoalReached, newlyUnlocked, readCelebrations, streakGrew, writeCelebrations } from '../celebrations';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

const broken: Storage = {
  length: 0,
  clear: () => { throw new Error('x'); },
  getItem: () => { throw new Error('x'); },
  key: () => null,
  removeItem: () => { throw new Error('x'); },
  setItem: () => { throw new Error('x'); },
};

describe('isGoalReached', () => {
  it('vale de 90% a 110% da meta, inclusive', () => {
    expect(isGoalReached(1800, 2000)).toBe(true);
    expect(isGoalReached(2200, 2000)).toBe(true);
    expect(isGoalReached(2000, 2000)).toBe(true);
  });
  it('fora da faixa não vale', () => {
    expect(isGoalReached(1799, 2000)).toBe(false);
    expect(isGoalReached(2201, 2000)).toBe(false);
  });
  it('sem meta não vale', () => {
    expect(isGoalReached(500, 0)).toBe(false);
  });
});

describe('newlyUnlocked', () => {
  it('primeira visita não comemora nada', () => {
    expect(newlyUnlocked(null, ['firstLog'])).toEqual([]);
  });
  it('devolve só as novas', () => {
    expect(newlyUnlocked(['firstLog'], ['firstLog', 'week'])).toEqual(['week']);
  });
  it('perder conquista não comemora', () => {
    expect(newlyUnlocked(['firstLog', 'week'], ['firstLog'])).toEqual([]);
  });
});

describe('streakGrew', () => {
  it('sem valor visto não comemora', () => {
    expect(streakGrew(null, 3)).toBe(false);
  });
  it('comemora só ao subir acima do último visto', () => {
    expect(streakGrew(2, 3)).toBe(true);
    expect(streakGrew(3, 3)).toBe(false);
    expect(streakGrew(3, 1)).toBe(false);
  });
});

describe('memória das comemorações', () => {
  it('mescla gravações e separa por usuário', () => {
    const mem = memoryStorage();
    writeCelebrations('a', { streak: 2 }, mem);
    writeCelebrations('a', { goalDay: '2026-12-06' }, mem);
    expect(readCelebrations('a', mem)).toEqual({ streak: 2, goalDay: '2026-12-06' });
    expect(readCelebrations('b', mem)).toEqual({});
  });
  it('meta do dia já comemorada fica guardada', () => {
    const mem = memoryStorage();
    writeCelebrations('a', { goalDay: '2026-12-06' }, mem);
    expect(readCelebrations('a', mem).goalDay).toBe('2026-12-06');
  });
  it('JSON inválido vira estado vazio', () => {
    const mem = memoryStorage({ 'nc:celebrations:a': '{' });
    expect(readCelebrations('a', mem)).toEqual({});
  });
  it('campos com tipo errado são descartados', () => {
    const mem = memoryStorage({ 'nc:celebrations:a': JSON.stringify({ achievements: 3, streak: 'x', goalDay: 5 }) });
    expect(readCelebrations('a', mem)).toEqual({});
    const mixed = memoryStorage({ 'nc:celebrations:a': JSON.stringify({ achievements: ['firstLog', 2], streak: 4 }) });
    expect(readCelebrations('a', mixed)).toEqual({ achievements: ['firstLog'], streak: 4 });
  });
  it('armazenamento que falha não quebra', () => {
    expect(readCelebrations('a', broken)).toEqual({});
    expect(() => writeCelebrations('a', { streak: 1 }, broken)).not.toThrow();
  });
  it('sem armazenamento: estado vazio', () => {
    expect(readCelebrations('a', null)).toEqual({});
    expect(() => writeCelebrations('a', { streak: 1 }, null)).not.toThrow();
  });
});
