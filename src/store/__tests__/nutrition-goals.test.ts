// Metas do diário: antes de ler o banco, o store tem os padrões e nada pode ser gravado por cima
// (senão as metas do nutricionista e as escolhas de "Metas para acompanhar" virariam os padrões).
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Os stores leem o localStorage ao carregar: um em memória antes dos imports.
vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
});

const upsert = vi.fn(async () => ({ error: null }));
vi.mock('../../lib/supabase', () => ({ supabase: { from: () => ({ upsert }) } }));

import { useAuthStore } from '../auth';
import { DEFAULT_GOALS, useNutritionGoalsStore } from '../nutrition-goals';

beforeEach(() => {
  upsert.mockClear();
  useNutritionGoalsStore.getState().reset();
  useAuthStore.setState({ user: { id: 'u1' } } as never);
});

describe('metas antes de ler o banco', () => {
  it('salvar as metas é recusado e nada é gravado', async () => {
    await expect(useNutritionGoalsStore.getState().saveGoals({ ...DEFAULT_GOALS, protein: 90 })).rejects.toThrow('goals_not_loaded');
    expect(upsert).not.toHaveBeenCalled();
    expect(useNutritionGoalsStore.getState().goals).toEqual(DEFAULT_GOALS);
  });

  it('ligar ou desligar uma meta é recusado e nada é gravado', async () => {
    await expect(useNutritionGoalsStore.getState().toggleGoal('fiber')).rejects.toThrow('goals_not_loaded');
    expect(upsert).not.toHaveBeenCalled();
  });

  it('depois de lidas, salvar grava', async () => {
    useNutritionGoalsStore.setState({ loaded: true });
    await useNutritionGoalsStore.getState().saveGoals({ ...DEFAULT_GOALS, protein: 90 });
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});
