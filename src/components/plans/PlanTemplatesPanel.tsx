import { useEffect, useMemo, useState } from 'react';
import { countText } from '../../lib/format';
import { CalendarDays, Loader2, Save, Trash2 } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useFoodsStore } from '../../store/foods';
import { useToastStore } from '../../store/toast';
import { useTranslation } from '../../hooks/useTranslation';
import type { MealPlanItem, PlanMeal } from '../../services/care';
import { createTemplate, deleteTemplate, listTemplates, type PlanTemplate } from '../../services/templates';
import { composeWeek, draftSummary, instantiateTemplate, templateContent, templateTexts, type MergeMode } from '../../lib/plan-templates';
import { ALL_DAYS } from '../../lib/plan-meals';
import { confirmDialog } from '../../store/confirm';
import { cn } from '../../lib/utils';
import { markFeatureUsed } from '../../lib/feature-usage';

export interface TemplateApplication {
  meals: PlanMeal[];
  items: MealPlanItem[];
  title: string;
  notes: string;
  mode: MergeMode;
  /** Identifica o que foi aplicado (modelo ou semana montada), para avisar de repetição. */
  key: string;
}

interface PlanTemplatesPanelProps {
  /** Cardápio aberto no editor (para salvar como modelo e para a escolha substituir/acrescentar). */
  meals: PlanMeal[];
  items: MealPlanItem[];
  title: string;
  notes: string;
  /** Dia aberto no editor (0 = segunda): base do "modelo de dia". */
  day: number;
  /** O que já foi acrescentado a este rascunho (aplicar de novo pede confirmação). */
  appliedKeys: ReadonlySet<string>;
  /** false: acrescentar passaria do limite de blocos. */
  onApply: (input: TemplateApplication) => boolean;
}

type Pending = { incoming: { meals: PlanMeal[]; items: MealPlanItem[] }; title: string; notes: string; key: string; missing: number };

const selectClass =
  'w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const smallButton =
  'tap-target inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60';

/**
 * Modelos do usuário dentro do editor: aplicar um modelo da semana (substituir ou acrescentar),
 * montar a semana com modelos de dia ("Dia de treino", "Dia de descanso") e salvar o cardápio
 * atual como modelo da semana ou do dia, revisando as observações antes.
 */
export function PlanTemplatesPanel({ meals, items, title, notes, day, appliedKeys, onApply }: PlanTemplatesPanelProps) {
  const user = useAuthStore((s) => s.user);
  const { showToast } = useToastStore();
  const t = useTranslation();
  const s = t.templates;
  const [templates, setTemplates] = useState<PlanTemplate[] | null>(null);
  const [name, setName] = useState(title);
  const [scope, setScope] = useState<'week' | 'day'>('week');
  const [includeNotes, setIncludeNotes] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // Dois passos separados: usar um modelo ou salvar o cardápio como modelo (antes era tudo junto).
  const [step, setStep] = useState<'use' | 'save'>('use');
  const [week, setWeek] = useState<(string | '')[]>(() => ALL_DAYS.map(() => ''));

  useEffect(() => {
    if (!user) return;
    listTemplates(user.id)
      .then(setTemplates)
      .catch((error) => {
        console.error('Error loading templates:', error);
        setTemplates([]);
      });
  }, [user]);

  const weekTemplates = (templates ?? []).filter((x) => x.kind === 'week');
  const dayTemplates = (templates ?? []).filter((x) => x.kind === 'day');
  const draft = { notes, meals, items };
  const texts = useMemo(() => templateTexts({ notes, meals, items }, scope === 'week' ? 'week' : day), [notes, meals, items, scope, day]);
  const summary = draftSummary({ meals, items });

  const loadFoods = async () => {
    // Os alimentos do modelo precisam do catálogo carregado (nome e nutrientes).
    await useFoodsStore.getState().fetch();
    return new Map(useFoodsStore.getState().foods.map((f) => [f.id, f]));
  };

  const finish = (p: Pending, mode: MergeMode) => {
    if (!onApply({ ...p.incoming, title: p.title, notes: p.notes, mode, key: p.key })) {
      showToast(s.appendLimit, 'warning');
      return;
    }
    setPending(null);
    markFeatureUsed(user?.id, 'plan_builder');
    showToast(p.missing ? s.appliedMissing.replace('{n}', String(p.missing)) : s.applied, p.missing ? 'warning' : 'success');
  };

  /** Rascunho vazio: aplica direto. Com itens: pergunta se substitui ou acrescenta. */
  const offer = (p: Pending) => {
    if (!items.length) finish(p, 'replace');
    else setPending(p);
  };

  const applyWeek = async (template: PlanTemplate) => {
    setBusyId(template.id);
    try {
      const foods = await loadFoods();
      // Cópia com ids novos: o plano não fica ligado ao modelo nem a quem o usou antes.
      const incoming = instantiateTemplate(template, foods, t.plan.meals);
      const missing = incoming.items.filter((i) => i.food_id && !i.food).length;
      offer({ incoming, title: template.title, notes: template.notes, key: `template:${template.id}`, missing });
    } catch (error) {
      console.error('Error applying template:', error);
      showToast(s.error, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const applyComposed = async () => {
    const assign = week.map((id) => dayTemplates.find((x) => x.id === id) ?? null);
    if (assign.every((x) => !x)) {
      showToast(s.weekNeedsDay, 'warning');
      return;
    }
    setBusyId('week');
    try {
      const foods = await loadFoods();
      const incoming = composeWeek(assign, foods, t.plan.meals);
      const missing = incoming.items.filter((i) => i.food_id && !i.food).length;
      offer({ incoming, title: '', notes: '', key: `week:${week.join(',')}`, missing });
    } catch (error) {
      console.error('Error composing week:', error);
      showToast(s.error, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const save = async () => {
    if (!user || !name.trim()) return;
    const content = templateContent(draft, scope === 'week' ? 'week' : day, includeNotes);
    if (!content.items.length) {
      showToast(scope === 'week' ? s.saveNeedsItems : s.saveDayNeedsItems, 'warning');
      return;
    }
    setSaving(true);
    try {
      const created = await createTemplate(user.id, name, content);
      setTemplates((prev) => [created, ...(prev ?? [])]);
      showToast(s.saved, 'success');
      setStep('use');
    } catch (error) {
      console.error('Error saving template:', error);
      showToast(s.error, 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (template: PlanTemplate) => {
    if (!(await confirmDialog(s.deleteConfirm.replace('{name}', template.title)))) return;
    setBusyId(template.id);
    try {
      await deleteTemplate(template.id);
      setTemplates((prev) => (prev ?? []).filter((x) => x.id !== template.id));
      setWeek((w) => w.map((id) => (id === template.id ? '' : id)));
    } catch (error) {
      console.error('Error deleting template:', error);
      showToast(s.error, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const templateRow = (template: PlanTemplate, action: React.ReactNode) => (
    <li key={template.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-2.5 dark:bg-slate-900">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{template.title}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {countText(s.itemsCount, template.items.length)}
          {template.formatVersion === 1 && ` · ${s.legacy}`}
        </p>
      </div>
      <div className="flex items-center gap-1">
        {action}
        <button
          type="button"
          onClick={() => remove(template)}
          disabled={busyId !== null}
          aria-label={`${s.delete}: ${template.title}`}
          className="tap-target rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-60 dark:hover:bg-rose-900/20"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </li>
  );

  return (
    <div className="space-y-4 rounded-xl border border-sky-200 bg-sky-50/50 p-3 sm:p-4 dark:border-sky-900/40 dark:bg-sky-900/10">
      {/* Substituir ou acrescentar: o que já está montado nunca some sem a pessoa escolher. */}
      {pending && (
        <div role="group" aria-labelledby="template-choice-title" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-800/40 dark:bg-amber-900/20">
          <p id="template-choice-title" className="text-sm font-semibold text-amber-900 dark:text-amber-100">
            {s.choiceTitle}
          </p>
          <p className="text-sm text-amber-900 dark:text-amber-100">
            {s.choiceSummary
              .replace('{items}', countText(s.itemsCount, summary.items))
              .replace('{meals}', String(summary.meals))
              .replace('{days}', String(summary.days))}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => finish(pending, 'replace')} className={cn(smallButton, 'bg-amber-600 text-white hover:bg-amber-700')}>
              {s.replace}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!(await confirmAppendAgain(pending.key))) return;
                finish(pending, 'append');
              }}
              className={cn(smallButton, 'border border-amber-300 bg-white text-amber-900 hover:bg-amber-100 dark:bg-slate-900 dark:text-amber-100')}
            >
              {s.append}
            </button>
            <button type="button" onClick={() => setPending(null)} className={cn(smallButton, 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')}>
              {s.cancel}
            </button>
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-200">{s.choiceHint}</p>
        </div>
      )}

      <div role="group" aria-label={s.stepsLabel} className="inline-flex gap-1 rounded-lg bg-white p-1 dark:bg-slate-900">
        {(['use', 'save'] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={step === key}
            onClick={() => setStep(key)}
            className={cn(
              'tap-target rounded-md px-3 py-1.5 text-sm font-semibold',
              step === key ? 'bg-sky-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            {key === 'use' ? s.stepUse : s.stepSave}
          </button>
        ))}
      </div>

      {step === 'use' && (
      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{s.useTitle}</p>
        {templates === null ? (
          <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
        ) : !weekTemplates.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{s.empty}</p>
        ) : (
          <ul className="space-y-1.5">
            {weekTemplates.map((template) =>
              templateRow(
                template,
                <button
                  type="button"
                  onClick={() => applyWeek(template)}
                  disabled={busyId !== null}
                  className={cn(smallButton, 'bg-sky-600 text-white hover:bg-sky-700')}
                >
                  {busyId === template.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {s.apply}
                </button>,
              ),
            )}
          </ul>
        )}
        <p className="text-xs text-slate-500 dark:text-slate-400">{s.applyHint}</p>
      </div>
      )}

      {/* Sem modelos de dia ainda: diz que existem e para que servem. */}
      {step === 'use' && templates !== null && dayTemplates.length === 0 && (
        <p className="rounded-lg bg-white p-2.5 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
          <CalendarDays className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
          {s.dayTemplatesTip}
        </p>
      )}

      {step === 'use' && dayTemplates.length > 0 && (
        <fieldset className="space-y-2 border-t border-sky-200 pt-3 dark:border-sky-900/40">
          <legend className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            {s.weekTitle}
          </legend>
          <p className="text-xs text-slate-500 dark:text-slate-400">{s.weekHint}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {ALL_DAYS.map((d) => (
              <label key={d} className="space-y-1">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t.plan.daysLong[d]}</span>
                <select
                  value={week[d]}
                  onChange={(e) => setWeek((w) => w.map((x, i) => (i === d ? e.target.value : x)))}
                  className={selectClass}
                >
                  <option value="">{s.noDay}</option>
                  {dayTemplates.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={applyComposed}
            disabled={busyId !== null}
            className={cn(smallButton, 'bg-sky-600 text-white hover:bg-sky-700')}
          >
            {busyId === 'week' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {s.applyWeek}
          </button>
          <ul className="space-y-1.5">{dayTemplates.map((template) => templateRow(template, null))}</ul>
        </fieldset>
      )}

      {step === 'save' && (
      <div className="space-y-2">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{s.saveTitle}</p>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700 dark:text-slate-200">
          <legend className="sr-only">{s.scopeLabel}</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="template-scope" checked={scope === 'week'} onChange={() => setScope('week')} />
            {s.scopeWeek}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="template-scope" checked={scope === 'day'} onChange={() => setScope('day')} />
            {s.scopeDay.replace('{day}', t.plan.daysLong[day])}
          </label>
        </fieldset>
        {scope === 'day' && <p className="text-xs text-slate-500 dark:text-slate-400">{s.scopeDayHint}</p>}
        {/* Observações podem ter dado do paciente: ficam de fora, a não ser que a pessoa revise e marque. */}
        {texts.length > 0 && (
          <div className="space-y-1.5 rounded-lg bg-white p-2.5 text-sm dark:bg-slate-900">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} className="mt-0.5" />
              <span>
                <span className="font-medium text-slate-800 dark:text-slate-100">{s.includeNotes}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{s.includeNotesHint.replace('{n}', String(texts.length))}</span>
              </span>
            </label>
            {includeNotes && (
              <ul className="max-h-48 space-y-1 overflow-y-auto border-t border-slate-100 pt-1.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                {texts.map((x, i) => (
                  <li key={i}>
                    <span className="font-semibold">{x.where === 'plan' ? s.textPlan : `${x.meal}:`}</span> {x.text}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            placeholder={scope === 'week' ? s.namePlaceholder : s.dayNamePlaceholder}
            aria-label={s.nameLabel}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={save}
            disabled={saving || !name.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-60 dark:bg-slate-700"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {s.save}
          </button>
        </div>
      </div>
      )}
    </div>
  );

  /** Acrescentar o mesmo modelo de novo duplica o cardápio: só com confirmação. */
  function confirmAppendAgain(key: string): Promise<boolean> {
    return appliedKeys.has(key) ? confirmDialog(s.appendAgainConfirm) : Promise.resolve(true);
  }
}

