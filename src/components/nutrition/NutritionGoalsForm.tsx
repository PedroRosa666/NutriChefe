// Metas diárias (frente 2, 06/12): fechado, uma linha com as metas e "Ajustar"; aberto, o formulário.
import React, { useEffect, useState } from 'react';
import { Loader2, Pencil, Sparkles, Stethoscope } from 'lucide-react';
import { useNutritionGoalsStore, GOAL_KEYS, type GoalKey, type NutritionGoals } from '../../store/nutrition-goals';
import { useHealthProfileStore } from '../../store/health-profile';
import { useToastStore } from '../../store/toast';
import { useTranslation } from '../../hooks/useTranslation';
import { ageFromBirthDate, suggestGoals } from '../../lib/nutrition-calculator';
import { confirmDialog } from '../../store/confirm';
import { appLocale } from '../../lib/format';

const UNIT: Record<GoalKey, string> = { calories: 'kcal', protein: 'g', carbs: 'g', fat: 'g', fiber: 'g' };
const num = (n: number) => n.toLocaleString(appLocale(), { maximumFractionDigits: 1 });

export function NutritionGoalsForm() {
  const { goals, saving, saveGoals, setBy, loaded } = useNutritionGoalsStore();
  const { profile: health } = useHealthProfileStore();
  const { showToast } = useToastStore();
  const t = useTranslation();
  const [formData, setFormData] = useState<NutritionGoals>(goals);
  const [editing, setEditing] = useState(false);

  // Metas chegam do banco depois do primeiro render.
  useEffect(() => setFormData(goals), [goals]);

  const age = ageFromBirthDate(health.birth_date);
  const canSuggest = Boolean(
    health.sex && age && health.height_cm && health.weight_kg && health.activity_level && health.goal
  );

  const handleSuggest = () => {
    if (!canSuggest) {
      showToast(t.health.fillToCalculate, 'info');
      return;
    }
    setFormData(
      suggestGoals({
        sex: health.sex!,
        age: age!,
        heightCm: health.height_cm!,
        weightKg: health.weight_kg!,
        activityLevel: health.activity_level!,
        goal: health.goal!,
      })
    );
    showToast(t.health.suggestedApplied, 'info');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Metas do nutricionista: mudar é possível, mas a pessoa precisa saber o que está fazendo.
    if (setBy && !(await confirmDialog(t.profileUi.replaceNutritionistGoals))) return;
    try {
      await saveGoals(formData);
      showToast(t.profile.goalsSaved, 'success');
      setEditing(false);
    } catch (error) {
      console.error('Error saving goals:', error);
      showToast(t.profile.goalsSaveError, 'error');
    }
  };

  const handleInputChange = (key: GoalKey, value: string) => {
    const n = parseFloat(value);
    setFormData((prev) => ({ ...prev, [key]: Number.isFinite(n) && n > 0 ? n : 0 }));
  };

  const changed = GOAL_KEYS.some((k) => formData[k] !== goals[k]);
  const names = t.profile.nutritionGoalsnames;

  return (
    <form onSubmit={handleSubmit}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-xl text-slate-900 dark:text-white">{t.profile.dailyGoals}</h3>
          {setBy && (
            <p className="mt-0.5 inline-flex items-center gap-1 text-sm text-emerald-800 dark:text-emerald-300">
              <Stethoscope className="h-4 w-4" aria-hidden="true" />
              {t.care.setBy}
            </p>
          )}
        </div>
        {editing ? (
          <button
            type="button"
            onClick={handleSuggest}
            className="tap-target inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
            title={canSuggest ? t.health.calculateHint : t.health.fillToCalculate}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {t.health.calculateGoals}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            // Antes de ler o banco o formulário abriria com os padrões (e salvar gravaria por cima).
            disabled={!loaded}
            className="tap-target inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors disabled:cursor-wait hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {t.profileUi.adjustGoals}
          </button>
        )}
      </div>

      {!editing ? (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          {GOAL_KEYS.map((key) => (
            <li key={key}>
              <span className="tabular text-base font-semibold text-slate-900 dark:text-white">
                {num(goals[key])}
                <span className="ml-0.5 text-xs font-medium text-slate-500">{UNIT[key]}</span>
              </span>
              <span className="ml-1.5 text-sm text-slate-600 dark:text-slate-300">{names[key]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {GOAL_KEYS.map((key) => (
              <label key={key} className="space-y-1">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  {names[key]} ({UNIT[key]})
                </span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={formData[key]}
                  onChange={(e) => handleInputChange(key, e.target.value)}
                  inputMode="decimal"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </label>
            ))}
          </div>

          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{t.health.disclaimer}</p>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setFormData(goals);
                setEditing(false);
              }}
              className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving || !changed}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t.profile.saveGoals}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
