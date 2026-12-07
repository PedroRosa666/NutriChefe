// Catálogo com filtro de dieta: a conferência pelos ingredientes vem antes da paginação, para as páginas
// terem 12 receitas e o total bater com o que aparece (antes: página com menos de 12, total do servidor).
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../store/confirm', () => ({ confirmDialog: vi.fn() }));

import { dietPage } from '../recipe-diet';
import type { Recipe } from '../../types/recipe';

const recipe = (i: number, ingredients: string[]): Recipe =>
  ({ id: `r${i}`, title: `Receita ${i}`, description: '', category: 'vegan', ingredients, prepTime: 10, difficulty: 'easy', rating: 0 }) as unknown as Recipe;

describe('dietPage', () => {
  // 15 da categoria vegana, 3 com ingrediente animal (r2, r5, r8)
  const all = Array.from({ length: 15 }, (_, i) => recipe(i, [2, 5, 8].includes(i) ? ['2 ovos', 'sal'] : ['1 xícara de grão-de-bico']));

  it('primeira página com 12 que servem para a dieta; total = só as que servem', () => {
    const { recipes, total } = dietPage(all, 0, 12);
    expect(total).toBe(12);
    expect(recipes).toHaveLength(12);
    expect(recipes.map((r) => r.id)).not.toContain('r2');
  });

  it('página seguinte vazia quando tudo coube na primeira', () => {
    expect(dietPage(all, 1, 12)).toEqual({ recipes: [], total: 12 });
  });
});
