import { describe, expect, it } from 'vitest';
import { funnelRows } from '../activation-funnel';

const steps = (...counts: number[]) => counts.map((count, i) => ({ key: `s${i}`, count }));

describe('funnelRows', () => {
  it('percentual sobre a primeira etapa, quantos pararam e a maior queda', () => {
    const rows = funnelRows(steps(10, 8, 2, 1));
    expect(rows.map((r) => r.pctOfStart)).toEqual([100, 80, 20, 10]);
    expect(rows.map((r) => r.dropped)).toEqual([0, 2, 6, 1]);
    expect(rows.map((r) => r.isBiggestDrop)).toEqual([false, false, true, false]);
  });

  it('sem contas: tudo zero e nenhuma queda marcada', () => {
    const rows = funnelRows(steps(0, 0, 0));
    expect(rows.map((r) => r.pctOfStart)).toEqual([0, 0, 0]);
    expect(rows.some((r) => r.isBiggestDrop)).toBe(false);
  });

  it('sem queda nenhuma: nada marcado', () => {
    expect(funnelRows(steps(5, 5, 5)).some((r) => r.isBiggestDrop)).toBe(false);
  });

  it('empate na taxa de queda fica com a primeira', () => {
    // 10 -> 5 (50%) e 4 -> 2 (50%)
    const rows = funnelRows(steps(10, 5, 4, 2));
    expect(rows.map((r) => r.isBiggestDrop)).toEqual([false, true, false, false]);
  });

  it('a queda é medida pela taxa, não pelo número', () => {
    // 100 -> 80 (20 pessoas, 20%) e 80 -> 40 (40 pessoas, 50%) e 40 -> 10 (30 pessoas, 75%)
    const rows = funnelRows(steps(100, 80, 40, 10));
    expect(rows.findIndex((r) => r.isBiggestDrop)).toBe(3);
  });

  it('mantém a chave e a contagem', () => {
    expect(funnelRows([{ key: 'signed_up', count: 3 }])[0]).toMatchObject({ key: 'signed_up', count: 3, dropped: 0 });
  });
});
