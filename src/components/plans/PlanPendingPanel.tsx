import { AlertTriangle } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import type { PlanMeal } from '../../services/care';
import type { Recipe } from '../../types/recipe';
import type { PendingItem } from '../../lib/plan-templates';

const SHOWN = 8;

/**
 * Pendências do cardápio antes de publicar (MOD): itens cuja receita ou alimento não existe mais
 * ou não é visível (saem ao publicar) e itens que batem com alergia ou restrição do paciente.
 * Tocar no item leva ao dia dele.
 */
export function PlanPendingPanel({
  pending,
  meals,
  recipesById,
  onShowDay,
}: {
  pending: PendingItem[];
  meals: PlanMeal[];
  recipesById: Map<string, Recipe>;
  onShowDay: (day: number) => void;
}) {
  const t = useTranslation();
  const p = t.plan;
  if (!pending.length) return null;
  const mealName = new Map(meals.map((m) => [m.id, m.name]));
  const label = ({ item }: PendingItem) =>
    item.food_id ? (item.food?.name ?? p.foodUnavailable) : (item.recipe_id && recipesById.get(item.recipe_id)?.title) || p.recipeUnavailable;

  return (
    <section
      aria-labelledby="plan-pending-title"
      className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800/40 dark:bg-amber-900/20 dark:text-amber-100"
    >
      <h4 id="plan-pending-title" className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4 flex-shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        {p.pendingTitle.replace('{n}', String(pending.length))}
      </h4>
      <ul className="space-y-1">
        {pending.slice(0, SHOWN).map((x, i) => (
          <li key={`${x.item.id ?? i}-${x.item.day}-${x.item.meal_id}`}>
            <button type="button" onClick={() => onShowDay(x.item.day)} className="tap-target text-left hover:underline">
              <span className="font-medium">{label(x)}</span>
              {' · '}
              {p.days[x.item.day]} · {mealName.get(x.item.meal_id) ?? ''}
              {' — '}
              {x.reason === 'unavailable' ? p.pendingUnavailable : p.pendingRestricted}
            </button>
          </li>
        ))}
      </ul>
      {pending.length > SHOWN && <p className="text-xs">{p.pendingMore.replace('{n}', String(pending.length - SHOWN))}</p>}
    </section>
  );
}
