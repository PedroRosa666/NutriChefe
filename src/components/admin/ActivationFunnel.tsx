import { useEffect, useState } from 'react';
import { useTranslation } from '../../hooks/useTranslation';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { adminActivationFunnel } from '../../services/admin';
import { funnelRows, type ActivationFunnel as Funnel, type FunnelDays, type FunnelStep } from '../../lib/activation-funnel';

const PERIODS: FunnelDays[] = [30, 90, 365];

function FunnelColumn({ title, steps, labels, extra, pendingLast = 0 }: {
  title: string;
  steps: FunnelStep[];
  labels: Record<string, string>;
  extra?: string;
  pendingLast?: number;
}) {
  const f = useTranslation().adminPanel.funnel;
  return (
    <div>
      <h4 className="font-semibold text-slate-900 dark:text-white">{title}</h4>
      <ol className="mt-3 space-y-3">
        {funnelRows(steps, pendingLast).map((row) => {
          const label = labels[row.key] ?? row.key;
          return (
            <li key={row.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-700 dark:text-slate-200">
                  {label}
                  {row.isBiggestDrop && (
                    <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-ink">
                      {f.biggestDrop}
                    </span>
                  )}
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums font-semibold text-slate-900 dark:text-white">
                  {row.count} <span className="font-normal text-slate-500 dark:text-slate-400">({row.pctOfStart}%)</span>
                </span>
              </div>
              <div
                role="img"
                aria-label={`${label}: ${row.count} (${row.pctOfStart}%)`}
                className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-500 ease-out-expo motion-reduce:transition-none ${row.isBiggestDrop ? 'bg-accent' : 'bg-emerald-500'}`}
                  style={{ width: `${row.pctOfStart}%` }}
                />
              </div>
              {row.dropped > 0 && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{row.dropped === 1 ? f.droppedOne : f.dropped.replace('{n}', String(row.dropped))}</p>
              )}
            </li>
          );
        })}
      </ol>
      {extra && <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{extra}</p>}
    </div>
  );
}

/** Funil de ativação do painel do administrador (só contagens; regra em admin_activation_funnel). */
export function ActivationFunnel() {
  const a = useTranslation().adminPanel;
  const f = a.funnel;
  const [days, setDays] = useState<FunnelDays>(90);
  const [data, setData] = useState<Funnel | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    setFailed(false);
    adminActivationFunnel(days)
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [days]);

  const empty = data && (data.client.steps[0]?.count ?? 0) === 0 && (data.nutritionist.steps[0]?.count ?? 0) === 0;

  return (
    <section className="surface p-5" aria-labelledby="activation-funnel-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="activation-funnel-title" className="font-display text-xl text-slate-900 dark:text-white">{f.title}</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">{f.subtitle.replace('{days}', String(days))}</p>
        </div>
        <div role="group" aria-label={f.periodLabel} className="flex gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={days === p}
              onClick={() => setDays(p)}
              className={`tap-target press rounded-full px-3 py-1 text-sm font-medium ${days === p ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}
            >
              {f[`period${p}` as 'period30' | 'period90' | 'period365']}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4" aria-live="polite">
        {failed ? (
          <p className="text-sm text-rose-600 dark:text-rose-400">{a.loadError}</p>
        ) : !data ? (
          <div className="flex justify-center py-6"><LoadingSpinner /></div>
        ) : empty ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{f.empty}</p>
        ) : (
          <div className="grid gap-8 md:grid-cols-2">
            <FunnelColumn
              title={f.client}
              steps={data.client.steps}
              pendingLast={data.client.too_recent}
              labels={f.steps.client}
              extra={data.client.too_recent > 0 ? f.tooRecent.replace('{n}', String(data.client.too_recent)) : undefined}
            />
            <FunnelColumn title={f.nutritionist} steps={data.nutritionist.steps} labels={f.steps.nutritionist} />
          </div>
        )}
        {/* Assinaturas: de qualquer conta, não só das criadas no período (aparece mesmo sem contas novas). */}
        {data && !failed && (
          <p className="mt-5 border-t border-slate-200 pt-4 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-200">
            {f.premium
              .replace('{n}', String(data.nutritionist.premium_new ?? 0))
              .replace('{m}', String(data.nutritionist.premium_active ?? 0))}
          </p>
        )}
      </div>
    </section>
  );
}
