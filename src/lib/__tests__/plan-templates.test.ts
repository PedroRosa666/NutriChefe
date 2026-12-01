// MOD: modelos de plano (src/lib/plan-templates.ts). Critérios MOD 01 a 06 do plano de implementação.
import { describe, expect, it } from 'vitest';
import type { MealPlanItem, MealSlot, PlanMeal } from '../../services/care';
import type { Food } from '../../services/foods';
import type { Recipe } from '../../types/recipe';
import {
  composeWeek,
  instantiateTemplate,
  mergeIntoDraft,
  pendingItems,
  templateContent,
  templateTexts,
  type TemplateItem,
} from '../plan-templates';
import { MEAL_LIMITS } from '../plan-meals';

const NAMES: Record<MealSlot, string> = { breakfast: 'Café da manhã', lunch: 'Almoço', snack: 'Lanche', dinner: 'Jantar' } as Record<MealSlot, string>;

const meal = (id: string, over: Partial<PlanMeal> = {}): PlanMeal => ({
  id,
  name: id,
  category: null,
  days: [0, 1, 2, 3, 4, 5, 6],
  time: null,
  guidance: '',
  dayOverrides: {},
  kcalShare: null,
  ...over,
});

const item = (meal_id: string, day: number, over: Partial<MealPlanItem> = {}): MealPlanItem => ({
  day,
  meal_id,
  recipe_id: 'r1',
  servings: 1,
  food_id: null,
  grams: null,
  measure_label: null,
  option_group: null,
  note: '',
  ...over,
});

const FOOD = { id: 'f1', name: 'Arroz integral cozido' } as Food;
const foods = new Map([[FOOD.id, FOOD]]);

describe('salvar como modelo', () => {
  const draft = {
    notes: 'Carla tem gastrite; evitar café em jejum',
    meals: [
      meal('cafe', { name: 'Café', guidance: 'Sem açúcar', time: '07:00', dayOverrides: { '2': { time: '06:00', guidance: 'Antes do treino' } } }),
      meal('jantar', { name: 'Jantar', days: [0, 1] }),
    ],
    items: [item('cafe', 0, { note: 'Ela não gosta de banana' }), item('cafe', 2), item('jantar', 0), item('jantar', 1)],
  };

  it('sem marcar, observações, orientações e notas de item ficam de fora (MOD 06)', () => {
    const c = templateContent(draft, 'week', false);
    expect(c.notes).toBe('');
    expect(c.meals.every((m) => m.guidance === '')).toBe(true);
    expect(c.meals[0].dayOverrides).toEqual({ '2': { time: '06:00' } });
    expect(c.items.every((i) => i.note === '')).toBe(true);
    // Só conteúdo alimentar: nada de paciente nos itens.
    expect(Object.keys(c.items[0]).sort()).toEqual(
      ['day', 'food_id', 'grams', 'meal', 'meal_id', 'measure_label', 'note', 'option_group', 'recipe_id', 'servings'].sort(),
    );
  });

  it('a revisão lista os textos que iriam junto', () => {
    const texts = templateTexts(draft, 'week').map((x) => x.text);
    expect(texts).toEqual(['Carla tem gastrite; evitar café em jejum', 'Sem açúcar', 'Antes do treino', 'Ela não gosta de banana']);
    expect(templateContent(draft, 'week', true).items[0].note).toBe('Ela não gosta de banana');
  });

  it('modelo de dia: só os blocos e itens daquele dia, no dia 0, com o horário do dia', () => {
    const c = templateContent(draft, 2, true);
    expect(c.kind).toBe('day');
    expect(c.meals.map((m) => [m.id, m.days, m.time, m.guidance])).toEqual([['cafe', [0], '06:00', 'Antes do treino']]);
    expect(c.items).toHaveLength(1);
    expect(c.items[0].day).toBe(0);
  });
});

describe('aplicar modelo', () => {
  it('modelo antigo (sem blocos) continua aplicável pelo adaptador (MOD 01)', () => {
    const legacy: TemplateItem[] = [
      { day: 0, meal: 'breakfast', recipe_id: 'r1', servings: 1, food_id: null, grams: null, measure_label: null, option_group: null, note: '' },
      { day: 1, meal: 'dinner', recipe_id: null, servings: 1, food_id: 'f1', grams: 100, measure_label: null, option_group: null, note: '' },
    ];
    const out = instantiateTemplate({ meals: [], items: legacy }, foods, NAMES);
    expect(out.meals.map((m) => m.category)).toEqual(['breakfast', 'dinner']);
    expect(out.items.every((i) => out.meals.some((m) => m.id === i.meal_id))).toBe(true);
    expect(out.items[1].food).toBe(FOOD);
  });

  it('cada aplicação cria ids novos para blocos e itens (MOD 02)', () => {
    const t = { meals: [meal('m1')], items: [item('m1', 0, { id: 'x' }) as TemplateItem] };
    const a = instantiateTemplate(t, foods, NAMES);
    const b = instantiateTemplate(t, foods, NAMES);
    expect(a.meals[0].id).not.toBe('m1');
    expect(a.meals[0].id).not.toBe(b.meals[0].id);
    expect(a.items[0].meal_id).toBe(a.meals[0].id);
    expect(a.items[0].id).toBeUndefined();
  });

  it('alimento que não existe mais fica como pendência, não some (MOD 03)', () => {
    const t = { meals: [meal('m1')], items: [item('m1', 0, { recipe_id: null, food_id: 'sumiu', grams: 50 }) as TemplateItem] };
    const out = instantiateTemplate(t, foods, NAMES);
    expect(out.items).toHaveLength(1);
    expect(out.items[0].food).toBeNull();
    const recipes = new Map<string, Recipe>([['r1', { id: 'r1', title: 'Omelete' } as Recipe]]);
    expect(pendingItems(out.items, recipes, () => false).map((p) => p.reason)).toEqual(['unavailable']);
  });

  it('alergia ou restrição do paciente aparece como pendência sem tirar o item', () => {
    const recipes = new Map<string, Recipe>([['r1', { id: 'r1', title: 'Pasta de amendoim' } as Recipe]]);
    const out = pendingItems([item('m1', 0)], recipes, (_i, r) => Boolean(r?.title.includes('amendoim')));
    expect(out).toEqual([{ item: item('m1', 0), reason: 'restricted' }]);
  });

  it('acrescentar junta; substituir troca; acrescentar além do limite é recusado (MOD 05)', () => {
    const current = { meals: [meal('a')], items: [item('a', 0)] };
    const incoming = { meals: [meal('b')], items: [item('b', 0)] };
    expect(mergeIntoDraft(current, incoming, 'replace')).toBe(incoming);
    const appended = mergeIntoDraft(current, incoming, 'append')!;
    expect(appended.meals.map((m) => m.id)).toEqual(['a', 'b']);
    expect(appended.items).toHaveLength(2);
    const full = { meals: Array.from({ length: MEAL_LIMITS.mealsPerDay }, (_, i) => meal(`m${i}`)), items: [] };
    expect(mergeIntoDraft(full, incoming, 'append')).toBeNull();
  });
});

describe('variantes: semana montada com modelos de dia', () => {
  const treino = { id: 't', meals: [meal('pre', { days: [0] }), meal('almoco', { days: [0] })], items: [item('pre', 0), item('almoco', 0), item('almoco', 0, { recipe_id: 'r2' })] as TemplateItem[] };
  const descanso = { id: 'd', meals: [meal('almoco', { days: [0] })], items: [item('almoco', 0, { recipe_id: 'r3' })] as TemplateItem[] };

  it('cada dia recebe só os itens do modelo escolhido (MOD 04)', () => {
    const week = composeWeek([treino, descanso, treino, descanso, treino, null, null], foods, NAMES);
    const perDay = [0, 1, 2, 3, 4, 5, 6].map((d) => week.items.filter((i) => i.day === d).length);
    expect(perDay).toEqual([3, 1, 3, 1, 3, 0, 0]);
    // Um conjunto de blocos por modelo, ativo só nos dias dele.
    expect(week.meals.map((m) => m.days)).toEqual([[0, 2, 4], [0, 2, 4], [1, 3]]);
    expect(week.items.every((i) => week.meals.find((m) => m.id === i.meal_id)!.days.includes(i.day))).toBe(true);
    expect(week.items.filter((i) => i.day === 1).map((i) => i.recipe_id)).toEqual(['r3']);
  });
});
