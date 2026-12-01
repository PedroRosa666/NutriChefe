import { useState } from 'react';
import { Loader2, Save, Send } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useToastStore } from '../../store/toast';
import { errorCode } from '../../lib/app-errors';
import { cn } from '../../lib/utils';
import { CHECKIN_TEXT_MAX, cleanCheckinAnswers, questionType, type CheckinAnswers } from '../../lib/checkin-questions';
import { saveCheckin, type Checkin } from '../../services/checkins';

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

/** Respostas do paciente a um check-in: rascunho (só ele vê) e envio, também parcial. */
export function CheckinForm({ checkin, onChanged }: { checkin: Checkin; onChanged: () => void }) {
  const t = useTranslation();
  const c = t.checkin;
  const { showToast } = useToastStore();
  const [answers, setAnswers] = useState<CheckinAnswers>(() => ({ ...(checkin.draft ?? checkin.answers) }));
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);
  const sent = checkin.revision > 0;

  const set = (key: keyof CheckinAnswers, value: number | string) => setAnswers((prev) => ({ ...prev, [key]: value }));

  const save = async (submit: boolean) => {
    const clean = cleanCheckinAnswers(answers, checkin.questions);
    if (submit && Object.keys(clean).length === 0) {
      showToast(c.emptyAnswers, 'warning');
      return;
    }
    setBusy(submit ? 'submit' : 'draft');
    try {
      await saveCheckin(checkin.id, clean, checkin.revision, submit);
      showToast(submit ? c.submitted : c.draftSaved, 'success');
      onChanged();
    } catch (error) {
      const code = errorCode(error);
      if (code === 'version_conflict') {
        showToast(c.conflict, 'warning');
        onChanged();
      } else if (code === 'resource_archived') {
        showToast(c.closed, 'warning');
        onChanged();
      } else {
        // As respostas continuam na tela para tentar de novo.
        showToast(c.saveFailed, 'error');
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        save(true);
      }}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{c.optionalAll}</p>
      {checkin.questions.map((key) => {
        const type = questionType(key);
        const id = `checkin-${checkin.id}-${key}`;
        const label = (
          <>
            {c.questions[key]} <span className="font-normal text-slate-500 dark:text-slate-400">({c.optional})</span>
          </>
        );
        if (type === 'scale') {
          const labels = key === 'hunger' ? c.hungerScale : c.scale;
          return (
            <fieldset key={key}>
              <legend className="mb-2 text-sm font-medium text-slate-800 dark:text-slate-100">{label}</legend>
              <div className="grid grid-cols-5 gap-1.5">
                {([1, 2, 3, 4, 5] as const).map((n) => {
                  const checked = answers[key] === n;
                  return (
                    <label
                      key={n}
                      className={cn(
                        'flex min-h-[56px] cursor-pointer flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-center text-xs transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500',
                        checked
                          ? 'border-emerald-600 bg-emerald-50 font-semibold text-emerald-800 dark:border-emerald-400 dark:bg-emerald-900/30 dark:text-emerald-100'
                          : 'border-slate-200 text-slate-700 hover:border-emerald-300 dark:border-slate-700 dark:text-slate-200'
                      )}
                    >
                      <input type="radio" name={id} value={n} checked={checked} onChange={() => set(key, n)} className="sr-only" />
                      <span className="text-base font-bold">{n}</span>
                      <span className="leading-tight">{labels[n]}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        }
        if (type === 'weight') {
          return (
            <div key={key}>
              <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-100">{label}</label>
              <input
                id={id}
                type="number"
                inputMode="decimal"
                step="0.1"
                min={20}
                max={400}
                value={answers.weight ?? ''}
                onChange={(e) => set('weight', e.target.value)}
                className={cn(inputClass, 'max-w-[10rem]')}
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{c.weightNote}</p>
            </div>
          );
        }
        return (
          <div key={key}>
            <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-800 dark:text-slate-100">{label}</label>
            <textarea
              id={id}
              rows={3}
              maxLength={CHECKIN_TEXT_MAX}
              value={String(answers[key] ?? '')}
              onChange={(e) => set(key, e.target.value)}
              className={inputClass}
            />
          </div>
        );
      })}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy !== null}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {busy === 'submit' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
          {sent ? c.resubmit : c.submit}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => save(false)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {busy === 'draft' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
          {c.saveDraft}
        </button>
      </div>
    </form>
  );
}
