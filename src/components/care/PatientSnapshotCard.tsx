// Quadro "Desde a última consulta" no Resumo da ficha (frente 2, 06/12): o que mudou e a próxima
// consulta, em linhas curtas com valor e contexto. O cálculo fica em `lib/patient-snapshot`.
import type { ReactNode } from 'react';
import { CalendarClock, ClipboardCheck, Flame, NotebookPen, Scale } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { appLocale } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { PatientSnapshot } from '../../lib/patient-snapshot';

const num = (n: number, digits = 1) => n.toLocaleString(appLocale(), { maximumFractionDigits: digits });
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${num(Math.abs(n))}`;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit' });

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-3">
      <span className="mt-0.5 flex-shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</dt>
        <dd className="mt-0.5 text-sm text-slate-900 dark:text-slate-100">{children}</dd>
      </div>
    </div>
  );
}

export function PatientSnapshotCard({
  snapshot: s,
  onSchedule,
  className,
}: {
  snapshot: PatientSnapshot;
  onSchedule: () => void;
  className?: string;
}) {
  const t = useTranslation();
  const c = t.care.snapshot;
  const title = s.since
    ? (s.capped ? c.titleSinceCapped : c.titleSince).replace('{date}', shortDate(s.since))
    : c.titleWeek;
  const pctTone = (pct: number) =>
    pct > 110 ? 'text-rose-700 dark:text-rose-300' : pct >= 85 ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300';

  return (
    <section aria-labelledby="snapshot-title" className={cn('surface p-5', className)}>
      <h3 id="snapshot-title" className="text-lg text-slate-900 dark:text-white font-display">
        {title}
      </h3>
      <dl className="mt-1 divide-y divide-slate-200/70 dark:divide-slate-700/60">
        {s.weight && (
          <Row icon={<Scale className="h-4 w-4" />} label={c.weight}>
            <span className="tabular font-semibold">{num(s.weight.current)} kg</span>
            {s.weight.delta !== null && s.weight.newInPeriod && (
              <span className="tabular font-semibold">, {signed(s.weight.delta)} kg</span>
            )}
            {!s.weight.newInPeriod && <span className="text-slate-600 dark:text-slate-300">, {c.noNewWeight}</span>}
            {s.weight.toTarget !== null && s.weight.toTarget !== 0 && (
              <span className="block text-slate-600 dark:text-slate-300">
                {c.toTarget.replace('{kg}', num(Math.abs(s.weight.toTarget))).replace('{target}', num(s.weight.target ?? s.weight.current - s.weight.toTarget))}
              </span>
            )}
          </Row>
        )}
        <Row icon={<NotebookPen className="h-4 w-4" />} label={c.logging}>
          <span className="tabular">{c.loggingValue.replace('{n}', String(s.logging.days)).replace('{total}', String(s.logging.of))}</span>
        </Row>
        {s.calories && (
          <Row icon={<Flame className="h-4 w-4" />} label={c.calories}>
            <span className="tabular">{c.caloriesValue.replace('{kcal}', num(s.calories.avg, 0))}</span>
            {s.calories.pct !== null && (
              <span className={cn('tabular font-semibold', pctTone(s.calories.pct))}>, {c.caloriesPct.replace('{pct}', String(s.calories.pct))}</span>
            )}
          </Row>
        )}
        {s.adherence && (
          <Row icon={<ClipboardCheck className="h-4 w-4" />} label={c.adherence}>
            {s.adherence === 'unknown' ? (
              <span className="text-slate-600 dark:text-slate-300">{c.unknown}</span>
            ) : s.adherence.percent === null ? (
              c.adherenceNoData
            ) : s.adherence.fewData ? (
              c.adherenceFew.replace('{n}', String(s.adherence.planned))
            ) : (
              <>
                <span className="tabular">{c.adherenceValue.replace('{pct}', String(s.adherence.percent))}</span>
                {s.adherence.delta !== null && s.adherence.delta !== 0 && (
                  <span className={cn('tabular font-semibold', s.adherence.delta > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300')}>
                    {' '}({c.adherenceDelta.replace('{delta}', `${s.adherence.delta > 0 ? '+' : ''}${s.adherence.delta}`)})
                  </span>
                )}
              </>
            )}
          </Row>
        )}
        <Row icon={<CalendarClock className="h-4 w-4" />} label={c.next}>
          {s.next === 'unknown' ? (
            <span className="text-slate-600 dark:text-slate-300">{c.unknown}</span>
          ) : s.next ? (
            <span className="inline-block font-semibold first-letter:uppercase">
              {new Date(s.next.starts_at).toLocaleString(appLocale(), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
            </span>
          ) : (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-slate-600 dark:text-slate-300">{c.noneScheduled}</span>
              <button
                type="button"
                onClick={onSchedule}
                className="tap-target -my-1.5 inline-flex items-center rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
              >
                {c.schedule}
              </button>
            </span>
          )}
        </Row>
      </dl>
    </section>
  );
}
