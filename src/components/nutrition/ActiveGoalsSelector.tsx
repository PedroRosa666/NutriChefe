// Metas para acompanhar (frente 2, 06/12): uma linha de botões liga/desliga, dentro do bloco das metas
// (antes eram cartões coloridos grandes, num estilo diferente do resto do app).
import { Check } from 'lucide-react';
import { useNutritionGoalsStore, GOAL_KEYS, type GoalKey } from '../../store/nutrition-goals';
import { useAuthStore } from '../../store/auth';
import { useToastStore } from '../../store/toast';
import { useTranslation } from '../../hooks/useTranslation';
import { cn } from '../../lib/utils';

export function ActiveGoalsSelector() {
  // Antes de ler o banco os botões mostram os padrões: ficam desligados até as metas chegarem.
  const { activeGoals, toggleGoal, loaded } = useNutritionGoalsStore();
  const { user } = useAuthStore();
  const { showToast } = useToastStore();
  const t = useTranslation();
  const goalLabels = t.profile.nutritionGoalsnames;

  const handleToggle = async (goalKey: GoalKey) => {
    if (!user?.id) return;
    try {
      await toggleGoal(goalKey);
    } catch (error) {
      console.error('Error toggling goal:', error);
      showToast(t.profile.goalsSaveError, 'error');
    }
  };

  return (
    <div role="group" aria-labelledby="track-goals-title">
      <h4 id="track-goals-title" className="text-sm font-semibold text-slate-900 dark:text-white">
        {t.profile.trackGoalsTitle}
      </h4>
      <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{t.profile.trackGoalsSubtitle}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {GOAL_KEYS.map((key) => {
          const isActive = activeGoals.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isActive}
              disabled={!loaded}
              onClick={() => handleToggle(key)}
              className={cn(
                'tap-target inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors disabled:cursor-wait',
                isActive
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              )}
            >
              {isActive && <Check className="h-4 w-4" aria-hidden="true" />}
              {goalLabels[key]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
