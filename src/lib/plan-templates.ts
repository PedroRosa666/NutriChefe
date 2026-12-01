// MOD: regras dos modelos de plano (salvar, aplicar, montar a semana com modelos de dia e o que
// fica pendente antes de publicar). Funções puras: o editor e os testes usam as mesmas.
import type { MealPlanItem, MealSlot, PlanMeal } from '../services/care';
import type { Food } from '../services/foods';
import type { Recipe } from '../types/recipe';
import { ALL_DAYS, MEAL_LIMITS, copyMealsAndItems, mealGuidanceOn, mealsFromLegacy, mealsOnDay, mealTimeOn } from './plan-meals';
import { isItemAvailable } from './plan-items';

export type TemplateKind = 'week' | 'day';

/** Item guardado no modelo: o mesmo do plano, sem id e sem o alimento carregado. */
export type TemplateItem = Omit<MealPlanItem, 'id' | 'food' | 'meal_id' | 'reason'> & { meal_id?: string | null };

/** O que um modelo tem (o resto, título e data, fica no serviço). */
export interface TemplateContent {
  kind: TemplateKind;
  notes: string;
  /** Vazio no formato 1 (legado): os itens trazem só o código da refeição. */
  meals: PlanMeal[];
  items: TemplateItem[];
}

interface Draft {
  notes: string;
  meals: PlanMeal[];
  items: MealPlanItem[];
}

const toTemplateItem = (i: MealPlanItem): TemplateItem => ({
  day: i.day,
  meal_id: i.meal_id,
  meal: i.meal ?? null,
  recipe_id: i.food_id ? null : i.recipe_id,
  servings: i.servings,
  food_id: i.food_id,
  grams: i.grams,
  measure_label: i.measure_label,
  option_group: i.option_group,
  note: i.note,
});

/** Texto que vai junto com o modelo e pode ter dado pessoal (o nutricionista revisa antes de salvar). */
export interface TemplateText {
  where: 'plan' | 'meal' | 'item';
  /** Nome do bloco (orientação do bloco ou observação de item). */
  meal?: string;
  text: string;
}

/**
 * Conteúdo para salvar como modelo. `scope` = 'week' (a semana toda) ou um dia (0 = segunda), que
 * vira um modelo de dia: só os blocos daquele dia, com o horário e a orientação do dia, no dia 0.
 * Sem `includeNotes`, saem as observações do plano, as orientações dos blocos e as dos itens.
 */
export function templateContent(draft: Draft, scope: 'week' | number, includeNotes: boolean): TemplateContent {
  let meals: PlanMeal[];
  let items: MealPlanItem[];
  if (scope === 'week') {
    meals = draft.meals.map((m) => ({ ...m, days: [...m.days], dayOverrides: { ...m.dayOverrides } }));
    items = draft.items;
  } else {
    meals = mealsOnDay(draft.meals, scope).map((m) => ({
      ...m,
      days: [0],
      time: mealTimeOn(m, scope),
      guidance: mealGuidanceOn(m, scope),
      dayOverrides: {},
    }));
    const kept = new Set(meals.map((m) => m.id));
    items = draft.items.filter((i) => i.day === scope && kept.has(i.meal_id)).map((i) => ({ ...i, day: 0 }));
  }
  if (!includeNotes) {
    meals = meals.map((m) => ({
      ...m,
      guidance: '',
      // Horário por dia é rotina, não dado pessoal: fica. A orientação por dia sai.
      dayOverrides: Object.fromEntries(
        Object.entries(m.dayOverrides).flatMap(([day, o]) => (o.time ? [[day, { time: o.time }]] : [])),
      ),
    }));
    items = items.map((i) => ({ ...i, note: '' }));
  }
  return { kind: scope === 'week' ? 'week' : 'day', notes: includeNotes ? draft.notes : '', meals, items: items.map(toTemplateItem) };
}

/** Textos livres que iriam no modelo (para a revisão antes de salvar). */
export function templateTexts(draft: Draft, scope: 'week' | number): TemplateText[] {
  const content = templateContent(draft, scope, true);
  const names = new Map(content.meals.map((m) => [m.id, m.name]));
  const texts: TemplateText[] = [];
  if (content.notes.trim()) texts.push({ where: 'plan', text: content.notes.trim() });
  for (const m of content.meals) {
    const all = [m.guidance, ...Object.values(m.dayOverrides).map((o) => o.guidance ?? '')];
    for (const g of new Set(all.map((x) => x.trim()).filter(Boolean))) texts.push({ where: 'meal', meal: m.name, text: g });
  }
  for (const i of content.items) {
    if (i.note.trim()) texts.push({ where: 'item', meal: names.get(i.meal_id ?? '') ?? '', text: i.note.trim() });
  }
  return texts;
}

/**
 * Cópia do modelo pronta para o editor: ids novos (nada fica ligado ao modelo nem ao paciente de
 * antes). Alimento que não existe mais ou não é visível continua na lista sem o alimento: o editor
 * mostra como indisponível e o aviso de pendência aparece antes de publicar (nada some calado).
 * Formato 1 (sem blocos) passa pelo adaptador de itens antigos.
 */
export function instantiateTemplate(
  template: Pick<TemplateContent, 'meals' | 'items'>,
  foodsById: Map<string, Food>,
  mealNames: Record<MealSlot, string>,
): { meals: PlanMeal[]; items: MealPlanItem[] } {
  const withFood = template.items.map((i) => ({ ...i, food: i.food_id ? (foodsById.get(i.food_id) ?? null) : null }));
  if (!template.meals.length) return mealsFromLegacy(withFood, mealNames);
  const known = new Set(template.meals.map((m) => m.id));
  return copyMealsAndItems(
    template.meals,
    withFood.flatMap((i) => (i.meal_id && known.has(i.meal_id) ? [{ ...i, meal_id: i.meal_id }] : [])),
  );
}

/**
 * Semana montada com modelos de dia: `assign[d]` é o modelo do dia d (0 = segunda) ou null (dia
 * sem nada). Cada modelo usado vira um conjunto de blocos ativo só nos dias escolhidos para ele, e
 * os itens entram só nesses dias (a soma de cada dia é a do modelo escolhido).
 */
export function composeWeek(
  assign: (Pick<TemplateContent, 'meals' | 'items'> & { id: string } | null)[],
  foodsById: Map<string, Food>,
  mealNames: Record<MealSlot, string>,
): { meals: PlanMeal[]; items: MealPlanItem[] } {
  const daysByTemplate = new Map<string, { template: NonNullable<(typeof assign)[number]>; days: number[] }>();
  ALL_DAYS.forEach((day) => {
    const t = assign[day];
    if (!t) return;
    const entry = daysByTemplate.get(t.id) ?? { template: t, days: [] };
    entry.days.push(day);
    daysByTemplate.set(t.id, entry);
  });
  const meals: PlanMeal[] = [];
  const items: MealPlanItem[] = [];
  for (const { template, days } of daysByTemplate.values()) {
    const copy = instantiateTemplate(template, foodsById, mealNames);
    // Modelo de dia: os itens estão no dia 0 (formato antigo pode trazer outro dia: vale o 0).
    const dayItems = copy.items.filter((i) => i.day === 0);
    meals.push(
      ...copy.meals.map((m) => ({
        ...m,
        days: [...days],
        // Horário e orientação do modelo de dia valem para todos os dias escolhidos.
        dayOverrides: {},
      })),
    );
    for (const day of days) items.push(...dayItems.map((i) => ({ ...i, day })));
  }
  return { meals, items };
}

export type MergeMode = 'replace' | 'append';

/**
 * Junta o que veio do modelo ao rascunho. 'replace' troca tudo; 'append' acrescenta os blocos do
 * modelo aos atuais. Devolve null se acrescentar passaria do limite de blocos (por dia ou no plano).
 */
export function mergeIntoDraft(
  current: { meals: PlanMeal[]; items: MealPlanItem[] },
  incoming: { meals: PlanMeal[]; items: MealPlanItem[] },
  mode: MergeMode,
): { meals: PlanMeal[]; items: MealPlanItem[] } | null {
  if (mode === 'replace') return incoming;
  const meals = [...current.meals, ...incoming.meals];
  if (meals.length > MEAL_LIMITS.mealsPerPlan) return null;
  if (ALL_DAYS.some((d) => mealsOnDay(meals, d).length > MEAL_LIMITS.mealsPerDay)) return null;
  return { meals, items: [...current.items, ...incoming.items] };
}

/** Resumo do rascunho para a escolha "substituir ou acrescentar". */
export const draftSummary = (draft: { meals: PlanMeal[]; items: MealPlanItem[] }) => ({
  items: draft.items.length,
  meals: new Set(draft.items.map((i) => i.meal_id)).size,
  days: new Set(draft.items.map((i) => i.day)).size,
});

export interface PendingItem {
  item: MealPlanItem;
  reason: 'unavailable' | 'restricted';
}

/**
 * O que precisa da atenção do nutricionista antes de publicar: itens cuja receita ou alimento não
 * existe mais ou não é visível (saem ao publicar) e itens que batem com alergia ou restrição do
 * paciente (ficam, mas com aviso). `isBlocked` diz se uma receita ou alimento tem algo bloqueado.
 */
export function pendingItems(
  items: MealPlanItem[],
  recipesById: Map<string, Recipe>,
  isBlocked: (item: MealPlanItem, recipe: Recipe | undefined) => boolean,
): PendingItem[] {
  return items.flatMap((item): PendingItem[] => {
    if (!isItemAvailable(item, recipesById)) return [{ item, reason: 'unavailable' }];
    const recipe = item.recipe_id ? recipesById.get(item.recipe_id) : undefined;
    return isBlocked(item, recipe) ? [{ item, reason: 'restricted' }] : [];
  });
}
