import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarClock,
  CalendarRange,
  ChevronRight,
  ClipboardList,
  HeartPulse,
  ListChecks,
  NotebookPen,
  Stethoscope,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useNextActions } from '../../hooks/useNextActions';
import { useNotificationsStore } from '../../store/notifications';
import { isGettingStartedHidden } from '../../lib/getting-started';
import { MAX_ACTIONS, type NextAction, type NextActionKind } from '../../lib/next-actions';
import { fmtCivilDate } from '../checkins/checkin-text';

const ICONS: Record<NextActionKind, LucideIcon> = {
  checkin: ListChecks,
  reschedule_proposal: CalendarClock,
  anamnesis: ClipboardList,
  plan_version: CalendarRange,
  guidance: NotebookPen,
  profile: HeartPulse,
  connect: Stethoscope,
  meal: UtensilsCrossed,
  first_meal: UtensilsCrossed,
  log_today: UtensilsCrossed,
};

const dismissKey = (userId: string) => `nc-next-actions-dismissed:${userId}`;

function readDismissed(userId: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(dismissKey(userId)) ?? '[]');
    // Quem escondeu os antigos "Primeiros passos" não volta a ver os mesmos convites.
    const legacy = isGettingStartedHidden(userId) ? ['connect', 'first_meal'] : [];
    return [...(Array.isArray(saved) ? saved : []), ...legacy];
  } catch {
    return [];
  }
}

/**
 * Próximas ações do Meu dia (DIA): uma lista curta do que fazer agora, cada item com o porquê e o
 * destino. Fonte que falhou aparece como indisponível, nunca como "nada pendente".
 */
export function NextActions({ userId }: { userId: string }) {
  const t = useTranslation();
  const n = t.nextActions;
  const { result, reload } = useNextActions();
  const markRead = useNotificationsStore((s) => s.markRead);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed(userId));
  const [expanded, setExpanded] = useState(false);

  if (!result) {
    return (
      <p className="sr-only" role="status">
        {n.loading}
      </p>
    );
  }

  const visible = result.actions.filter((a) => !(a.dismissible && dismissed.includes(a.id)));
  const shown = expanded ? visible : visible.slice(0, MAX_ACTIONS);
  if (!visible.length && !result.unavailable.length) return null;

  const dismiss = (id: string) => {
    const next = [...new Set([...dismissed, id])];
    setDismissed(next);
    try {
      localStorage.setItem(dismissKey(userId), JSON.stringify(next));
    } catch {
      // Sem armazenamento: dispensa só nesta visita.
    }
  };

  const text = (a: NextAction) => {
    const k = n.kinds[a.kind];
    const name = a.params.name || n.yourNutritionist;
    const fields = (a.params.fields ?? '')
      .split(',')
      .filter(Boolean)
      .map((f) => n.fields[f as keyof typeof n.fields] ?? f)
      .join(', ');
    const fill = (s: string) =>
      s.replace('{name}', name).replace('{meal}', a.params.meal ?? '').replace('{time}', a.params.time ?? '').replace('{fields}', fields);
    return { title: fill(k.title), why: fill(k.why) };
  };

  return (
    <section
      aria-labelledby="next-actions-title"
      className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <h2 id="next-actions-title" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {n.title}
      </h2>

      {shown.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {shown.map((a) => {
            const Icon = ICONS[a.kind];
            const { title, why } = text(a);
            return (
              <li key={a.id} className="flex items-center gap-2 py-2">
                <Link
                  to={a.to}
                  onClick={() => {
                    if (a.notificationId) markRead(a.notificationId);
                    // Destino na própria tela (#id): leva até o bloco.
                    const hash = a.to.split('#')[1];
                    if (hash) setTimeout(() => document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
                  }}
                  className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-slate-800/60"
                >
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900 dark:text-white">{title}</span>
                    <span className="block text-sm text-slate-600 dark:text-slate-300">{why}</span>
                    {a.due && (
                      <span className="mt-0.5 block text-xs font-medium text-amber-700 dark:text-amber-300">
                        {n.due.replace('{date}', fmtCivilDate(a.due))}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="h-4 w-4 flex-shrink-0 text-slate-400 group-hover:text-emerald-600" aria-hidden="true" />
                </Link>
                {a.dismissible && (
                  <button
                    type="button"
                    onClick={() => dismiss(a.id)}
                    className="tap-target flex-shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    aria-label={`${n.notNow}: ${title}`}
                  >
                    {n.notNow}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {visible.length > MAX_ACTIONS && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="tap-target mt-1 rounded-lg px-2 py-1 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
        >
          {expanded ? n.less : n.more.replace('{n}', String(visible.length - MAX_ACTIONS))}
        </button>
      )}

      {result.unavailable.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
          <AlertTriangle className="h-4 w-4 flex-shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <p className="min-w-0 flex-1">{n.unavailable.replace('{list}', result.unavailable.map((s) => n.sources[s]).join(', '))}</p>
          <button type="button" onClick={reload} className="tap-target rounded-lg px-2 py-1 font-semibold text-amber-800 underline dark:text-amber-200">
            {t.common.retry}
          </button>
        </div>
      )}
    </section>
  );
}
