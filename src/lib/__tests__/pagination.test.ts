import { describe, expect, it } from 'vitest';
import { pageCount, pageItems } from '../pagination';

describe('pageCount', () => {
  it('arredonda para cima', () => {
    expect(pageCount(55, 12)).toBe(5);
    expect(pageCount(48, 12)).toBe(4);
  });
  it('sem itens: nenhuma página', () => {
    expect(pageCount(0, 12)).toBe(0);
  });
});

// Páginas contadas a partir de 1; 'gap' é a reticência.
describe('pageItems', () => {
  it('poucas páginas: todas', () => {
    expect(pageItems(1, 1)).toEqual([1]);
    expect(pageItems(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageItems(7, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it('no começo: primeiras e a última', () => {
    expect(pageItems(1, 20)).toEqual([1, 2, 3, 4, 5, 'gap', 20]);
    expect(pageItems(4, 20)).toEqual([1, 2, 3, 4, 5, 'gap', 20]);
  });
  it('no meio: primeira, vizinhas e última', () => {
    expect(pageItems(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
  });
  it('no fim: primeira e as últimas', () => {
    expect(pageItems(20, 20)).toEqual([1, 'gap', 16, 17, 18, 19, 20]);
    expect(pageItems(17, 20)).toEqual([1, 'gap', 16, 17, 18, 19, 20]);
  });
  it('nunca passa de 7 posições', () => {
    for (let total = 1; total <= 40; total++) {
      for (let p = 1; p <= total; p++) expect(pageItems(p, total).length).toBeLessThanOrEqual(7);
    }
  });
  it('sem páginas: lista vazia', () => {
    expect(pageItems(1, 0)).toEqual([]);
  });
});
