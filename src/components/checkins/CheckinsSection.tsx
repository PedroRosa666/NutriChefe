import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronDown, Crown, Eye, Loader2, Power, Save } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useToastStore } from '../../store/toast';
import { usePremiumStore } from '../../store/premium';
import { useTranslation } from '../../hooks/useTranslation';
import { errorCode } from '../../lib/app-errors';
import { cn } from '../../lib/utils';
import { CHECKIN_QUESTIONS, DEFAULT_CHECKIN_QUESTIONS, type CheckinQuestion } from '../../lib/checkin-questions';
import {
  getPatientCheckins,
  markCheckinRead,
  reviewCheckin,
  saveCheckinSchedule,
  type Checkin,
  type CheckinFrequency,
  type CheckinSchedule,
} from '../../services/checkins';
import { CheckinAnswersView, CheckinStatusBadge } from './CheckinParts';
import { usePeriodLabel } from './checkin-text';
import { LoadError } from '../common/LoadError';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { markFeatureUsed } from '../../lib/feature-usage';
import { premiumLink } from '../../lib/premium-upsell';

const card = 'rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';
const FREQUENCIES: CheckinFrequency[] = ['weekly', 'biweekly', 'monthly'];
const GUIDANCE_MAX = 2000;

/** Aba "Check-in" da ficha: programação (Premium) e respostas do paciente para ler e revisar. */
export function CheckinsSection({ clientId, onCountChange }: { clientId: string; onCountChange?: (n: number) => void }) {
  const user = useAuthStore((s) => s.user);
  const nutritionistPro = usePremiumStore((s) => s.nutritionistPro);
  const { showToast } = useToastStore();
  const t = useTranslation();
  const c = t.checkin;
  const periodLabel = usePeriodLabel();

  const [schedule, setSchedule] = useState<CheckinSchedule | null>(null);
  const [checkins, setCheckins] = useState<Checkin[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [frequency, setFrequency] = useState<CheckinFrequency>('weekly');
  const [questions, setQuestions] = useState<CheckinQuestion[]>(DEFAULT_CHECKIN_QUESTIONS);
  const [busy, setBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [guidance, setGuidance] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setFailed(false);
      const data = await getPatientCheckins(clientId, user.id);
      setSchedule(data.schedule);
      setCheckins(data.checkins);
      if (data.schedule) {
        setFrequency(data.schedule.frequency);
        setQuestions(data.schedule.questions);
      }
      onCountChange?.(data.checkins.filter((x) => x.status === 'submitted').length);
    } catch (error) {
      console.error('Error loading check-ins:', error);
      setFailed(true);
    }
  }, [clientId, user, onCountChange]);

  useEffect(() => {
    load();
  }, [load]);

  if (failed) return <LoadError onRetry={load} />;
  if (!checkins) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }

  const active = !!schedule?.active;
  const toggleQuestion = (key: CheckinQuestion) =>
    setQuestions((prev) => (prev.includes(key) ? prev.filter((q) => q !== key) : CHECKIN_QUESTIONS.map((q) => q.key).filter((q) => q === key || prev.includes(q))));

  const saveSchedule = async (nextActive: boolean) => {
    if (nextActive && !questions.length) {
      showToast(c.pickOne, 'warning');
      return;
    }
    setBusy('schedule');
    try {
      await saveCheckinSchedule(clientId, frequency, questions.length ? questions : DEFAULT_CHECKIN_QUESTIONS, nextActive);
      showToast(nextActive ? c.scheduleSaved : c.scheduleOff, 'success');
      if (nextActive) markFeatureUsed(user?.id, 'checkins');
      await load();
    } catch (error) {
      const code = errorCode(error);
      showToast(code === 'premium_required' ? c.premiumOnly : t.account.saveError, 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleOpen = (item: Checkin) => {
    const next = expanded === item.id ? null : item.id;
    setExpanded(next);
    if (next && item.revision > 0 && item.read_revision !== item.revision) {
      // "Lido" é só registro; se falhar, a revisão continua possível.
      markCheckinRead(item.id).catch((error) => console.error('Error marking check-in read:', error));
    }
  };

  const review = async (item: Checkin) => {
    setBusy(item.id);
    try {
      await reviewCheckin(item.id, item.revision, guidance[item.id] ?? item.guidance ?? '');
      showToast(c.reviewedToast, 'success');
    } catch (error) {
      if (errorCode(error) === 'version_conflict') showToast(c.reviewConflict, 'warning');
      else showToast(t.account.saveError, 'error');
    } finally {
      setBusy(null);
      load();
    }
  };

  return (
    <div className="space-y-6">
      <section className={card} aria-labelledby="checkin-schedule">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h3 id="checkin-schedule" className="min-w-0 flex-1 text-base font-semibold text-slate-900 dark:text-white">{c.scheduleTitle}</h3>
          <span
            className={cn(
              'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold',
              active ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            )}
          >
            {active ? c.active : c.inactive}
          </span>
        </div>
        <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{c.scheduleIntro}</p>

        {!nutritionistPro && !active ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
            <Crown className="h-5 w-5 flex-shrink-0 text-amber-600" aria-hidden="true" />
            <p className="min-w-0 flex-1">{c.premiumOnly}</p>
            <Link to={premiumLink('checkins')} className="font-semibold text-amber-800 underline dark:text-amber-200">
              {c.seePremium}
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-800 dark:text-slate-100">{c.frequencyLabel}</legend>
              <div className="flex flex-wrap gap-2">
                {FREQUENCIES.map((f) => (
                  <label
                    key={f}
                    className={cn(
                      'inline-flex min-h-[40px] cursor-pointer items-center rounded-lg border px-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500',
                      frequency === f
                        ? 'border-emerald-600 bg-emerald-50 font-semibold text-emerald-800 dark:border-emerald-400 dark:bg-emerald-900/30 dark:text-emerald-100'
                        : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                    )}
                  >
                    <input type="radio" name="checkin-frequency" value={f} checked={frequency === f} onChange={() => setFrequency(f)} className="sr-only" />
                    {c.frequency[f]}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-800 dark:text-slate-100">{c.questionsLabel}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {CHECKIN_QUESTIONS.map(({ key }) => (
                  <label key={key} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={questions.includes(key)}
                      onChange={() => toggleQuestion(key)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    {c.questions[key]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== null || (!active && !nutritionistPro)}
                onClick={() => saveSchedule(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {busy === 'schedule' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : active ? <Save className="h-4 w-4" aria-hidden="true" /> : <Power className="h-4 w-4" aria-hidden="true" />}
                {active ? c.saveSchedule : c.turnOn}
              </button>
              {active && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => saveSchedule(false)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {c.turnOff}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section className={card} aria-labelledby="checkin-answers">
        <h3 id="checkin-answers" className="mb-4 text-base font-semibold text-slate-900 dark:text-white">{c.answersTitle}</h3>
        {checkins.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{c.noAnswers}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {checkins.map((item) => {
              const isOpen = expanded === item.id;
              const canOpen = item.revision > 0;
              return (
                <li key={item.id} className="py-3">
                  <button
                    type="button"
                    disabled={!canOpen}
                    aria-expanded={canOpen ? isOpen : undefined}
                    onClick={() => toggleOpen(item)}
                    className="flex w-full flex-wrap items-center gap-2 text-left disabled:cursor-default"
                  >
                    <span className="min-w-0 flex-1 text-sm font-medium text-slate-900 dark:text-white">{periodLabel(item)}</span>
                    {item.read_revision != null && item.read_revision === item.revision && item.status === 'submitted' && (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        {c.read}
                      </span>
                    )}
                    <CheckinStatusBadge checkin={item} />
                    {canOpen && <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />}
                  </button>
                  {isOpen && (
                    <div className="mt-4 space-y-4">
                      <CheckinAnswersView checkin={item} />
                      {item.status === 'submitted' ? (
                        <div className="space-y-2 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50">
                          <label htmlFor={`guidance-${item.id}`} className="block text-sm font-medium text-slate-800 dark:text-slate-100">{c.guidanceLabel}</label>
                          <textarea
                            id={`guidance-${item.id}`}
                            rows={3}
                            maxLength={GUIDANCE_MAX}
                            placeholder={c.guidancePlaceholder}
                            value={guidance[item.id] ?? item.guidance ?? ''}
                            onChange={(e) => setGuidance((g) => ({ ...g, [item.id]: e.target.value }))}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => review(item)}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {busy === item.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                            {c.markReviewed}
                          </button>
                        </div>
                      ) : (
                        item.guidance && (
                          <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100">
                            <p className="mb-1 font-semibold">{c.guidanceLabel}</p>
                            <p className="whitespace-pre-wrap">{item.guidance}</p>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
