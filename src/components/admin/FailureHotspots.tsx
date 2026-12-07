import { useEffect, useState } from 'react';
import { useTranslation } from '../../hooks/useTranslation';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { adminOperationFailures, type OperationFailure } from '../../services/admin';
import { kindGroup } from '../../lib/failure-classify';
import { labelKind, labelScreen } from '../../lib/failure-labels';

const PERIODS = [7, 30] as const;

function FailureTable({ title, rows }: { title: string; rows: OperationFailure[] }) {
  const f = useTranslation().adminPanel.failures;
  if (rows.length === 0) return null;
  return (
    <div>
      <h4 className="font-semibold text-slate-900 dark:text-white">{title}</h4>
      {/* Celular: uma linha por falha; tabela só a partir de md. */}
      <ul className="mt-2 divide-y divide-slate-200 md:hidden dark:divide-slate-700">
        {rows.map((r) => (
          <li key={`${r.screen}|${r.operation}|${r.kind}`} className="py-2 text-sm">
            <p className="font-medium text-slate-900 dark:text-white">{labelScreen(r.screen, f)} · {labelKind(r.kind, f)}</p>
            <p className="break-all font-mono text-xs text-slate-500 dark:text-slate-400">{r.operation}</p>
            <p className="text-slate-700 dark:text-slate-200">{f.peopleFailures.replace('{p}', String(r.people)).replace('{n}', String(r.failures))}</p>
          </li>
        ))}
      </ul>
      <div className="mt-2 hidden md:block">
        <table className="w-full table-fixed text-left text-sm">
          <colgroup><col className="w-[22%]" /><col className="w-[34%]" /><col className="w-[26%]" /><col className="w-[9%]" /><col className="w-[9%]" /></colgroup>
          <thead className="text-xs text-slate-500 dark:text-slate-400">
            <tr>
              <th scope="col" className="py-1.5 pr-3 font-medium">{f.colScreen}</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">{f.colOperation}</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">{f.colKind}</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{f.colPeople}</th>
              <th scope="col" className="py-1.5 text-right font-medium">{f.colFailures}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-slate-700 dark:divide-slate-700 dark:text-slate-200">
            {rows.map((r) => (
              <tr key={`${r.screen}|${r.operation}|${r.kind}`}>
                <td className="py-2 pr-3">{labelScreen(r.screen, f)}</td>
                <td className="break-all py-2 pr-3 font-mono text-xs">{r.operation}</td>
                <td className="py-2 pr-3">{labelKind(r.kind, f)}</td>
                <td className="py-2 pr-3 text-right tabular-nums font-semibold">{r.people}</td>
                <td className="py-2 text-right tabular-nums">{r.failures}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Onde os usuários travam: chamadas ao servidor que falharam (regra em admin_operation_failures). */
export function FailureHotspots() {
  const a = useTranslation().adminPanel;
  const f = a.failures;
  const [days, setDays] = useState<7 | 30>(7);
  const [rows, setRows] = useState<OperationFailure[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setRows(null);
    setFailed(false);
    adminOperationFailures(days)
      .then((r) => alive && setRows(r ?? []))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [days]);

  const defects = rows?.filter((r) => kindGroup(r.kind) === 'defect') ?? [];
  const rules = rows?.filter((r) => kindGroup(r.kind) === 'rule') ?? [];

  return (
    <section className="surface p-5" aria-labelledby="failure-hotspots-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="failure-hotspots-title" className="font-display text-xl text-slate-900 dark:text-white">{f.title}</h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">{f.subtitle}</p>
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
              {p === 7 ? f.period7 : f.period30}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 space-y-6" aria-live="polite">
        {failed ? (
          <p className="text-sm text-rose-600 dark:text-rose-400">{a.loadError}</p>
        ) : !rows ? (
          <div className="flex justify-center py-6"><LoadingSpinner /></div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{f.empty}</p>
        ) : (
          <>
            <FailureTable title={f.defect} rows={defects} />
            <FailureTable title={f.rule} rows={rules} />
          </>
        )}
      </div>
    </section>
  );
}
