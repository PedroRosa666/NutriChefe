import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Info, ListChecks, MessageSquareQuote } from 'lucide-react';
import { useAuthStore } from '../store/auth';
import { useTranslation } from '../hooks/useTranslation';
import { canAnswer, listMyCheckins, type Checkin } from '../services/checkins';
import { CheckinForm } from '../components/checkins/CheckinForm';
import { PushPrompt } from '../components/common/PushPrompt';
import { CheckinAnswersView, CheckinStatusBadge } from '../components/checkins/CheckinParts';
import { fmtCivilDate, usePeriodLabel } from '../components/checkins/checkin-text';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { LoadError } from '../components/common/LoadError';

const card = 'rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';

/** Check-ins do paciente (/checkin): os abertos para responder e os anteriores, com a orientação. */
export function CheckinPage() {
  const user = useAuthStore((s) => s.user);
  const t = useTranslation();
  const c = t.checkin;
  const periodLabel = usePeriodLabel();
  const [params] = useSearchParams();
  const focusId = params.get('id');
  const [list, setList] = useState<Checkin[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(focusId);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setFailed(false);
      setList(await listMyCheckins(user.id));
    } catch (error) {
      console.error('Error loading check-ins:', error);
      setFailed(true);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) return <Navigate to="/login?next=%2Fcheckin" replace />;
  if (user.type !== 'Client') return <Navigate to="/perfil" replace />;

  const open = (list ?? []).filter((x) => x.status === 'available' && canAnswer(x));
  const past = (list ?? []).filter((x) => !open.includes(x));
  // Link antigo (aviso, ação): a origem fechou ou não é mais deste paciente. Explica em vez de abrir nada.
  const stale = !!focusId && !!list && !list.some((x) => x.id === focusId && canAnswer(x));

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:py-10">
      <Link to="/perfil" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-emerald-700 dark:text-slate-300">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t.common.back}
      </Link>
      <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-300">NutriChef</span>
      <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white">
        <ListChecks className="h-6 w-6 text-emerald-600" aria-hidden="true" />
        {c.pageTitle}
      </h1>
      <p className="mb-6 mt-2 text-sm text-slate-600 dark:text-slate-300">{c.pageIntro}</p>
      {/* Quem tem check-ins: avisar no celular quando abrir o próximo e quando vier a revisão. */}
      {!!list?.length && (
        <div className="mb-6">
          <PushPrompt text={t.pushPrompt.checkin} />
        </div>
      )}

      {stale && (
        <p role="status" className="mb-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
          <Info className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          {c.staleLink}
        </p>
      )}
      {failed ? (
        <LoadError onRetry={load} />
      ) : !list ? (
        <div className="flex justify-center py-12">
          <LoadingSpinner />
        </div>
      ) : list.length === 0 ? (
        <p className={`${card} text-sm text-slate-600 dark:text-slate-300`}>{c.none}</p>
      ) : (
        <div className="space-y-6">
          {open.map((item) => (
            <section key={item.id} className={card} aria-labelledby={`checkin-${item.id}`}>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <h2 id={`checkin-${item.id}`} className="min-w-0 flex-1 text-base font-semibold text-slate-900 dark:text-white">
                  {periodLabel(item)}
                  {item.nutritionist?.full_name && (
                    <span className="block text-sm font-normal text-slate-500 dark:text-slate-400">{item.nutritionist.full_name}</span>
                  )}
                </h2>
                <CheckinStatusBadge checkin={item} />
              </div>
              <p className="mb-4 text-sm font-medium text-slate-700 dark:text-slate-200">{c.dueBy.replace('{date}', fmtCivilDate(item.period_end))}</p>
              <CheckinForm key={`${item.id}:${item.revision}`} checkin={item} onChanged={load} />
            </section>
          ))}

          {past.length > 0 && (
            <section aria-labelledby="checkin-history">
              <h2 id="checkin-history" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{c.history}</h2>
              <ul className="space-y-3">
                {past.map((item) => {
                  const isOpen = expanded === item.id;
                  const editable = item.revision > 0 && canAnswer(item);
                  return (
                    <li key={item.id} className={card}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setExpanded(isOpen ? null : item.id)}
                        className="flex w-full flex-wrap items-center gap-2 text-left"
                      >
                        <span className="min-w-0 flex-1 text-sm font-semibold text-slate-900 dark:text-white">
                          {periodLabel(item)}
                          {item.nutritionist?.full_name && (
                            <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{item.nutritionist.full_name}</span>
                          )}
                        </span>
                        <CheckinStatusBadge checkin={item} />
                        <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                      </button>
                      {item.guidance && (
                        <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100">
                          <p className="mb-1 flex items-center gap-1.5 font-semibold">
                            <MessageSquareQuote className="h-4 w-4" aria-hidden="true" />
                            {c.guidanceTitle.replace('{name}', item.nutritionist?.full_name ?? '')}
                          </p>
                          <p className="whitespace-pre-wrap">{item.guidance}</p>
                        </div>
                      )}
                      {isOpen && (
                        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                          {editable ? (
                            <CheckinForm key={`${item.id}:${item.revision}`} checkin={item} onChanged={load} />
                          ) : item.revision > 0 ? (
                            <CheckinAnswersView checkin={item} />
                          ) : (
                            <p className="text-sm text-slate-500 dark:text-slate-400">{c.noAnswers}</p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
