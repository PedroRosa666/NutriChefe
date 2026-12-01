import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ListChecks } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useTranslation } from '../../hooks/useTranslation';
import { canAnswer, listMyCheckins, type Checkin } from '../../services/checkins';
import { fmtCivilDate } from './checkin-text';

/**
 * Tarefa do Meu dia: check-in aberto para responder. A tarefa vem do banco, não do aviso: se o push
 * falhar, ela continua aqui. Sem nutricionista (ou sem check-in aberto), não mostra nada.
 */
export function CheckinTaskCard() {
  const user = useAuthStore((s) => s.user);
  const c = useTranslation().checkin;
  const [open, setOpen] = useState<Checkin[]>([]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    listMyCheckins(user.id)
      .then((list) => !cancelled && setOpen(list.filter((x) => x.status === 'available' && canAnswer(x))))
      .catch(() => !cancelled && setOpen([]));
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!open.length) return null;
  return (
    <div className="space-y-3">
      {open.map((item) => (
        <Link
          key={item.id}
          to={`/checkin?id=${item.id}`}
          className="flex items-center gap-4 rounded-2xl border border-sky-200 bg-sky-50 p-4 transition hover:bg-sky-100 dark:border-sky-900/50 dark:bg-sky-900/20 dark:hover:bg-sky-900/30"
        >
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-white text-sky-700 dark:bg-slate-900 dark:text-sky-300">
            <ListChecks className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900 dark:text-white">
              {c.taskTitle}
              {item.nutritionist?.full_name ? ` · ${item.nutritionist.full_name}` : ''}
            </span>
            <span className="block text-sm text-slate-600 dark:text-slate-300">{c.taskHint.replace('{date}', fmtCivilDate(item.period_end))}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-sky-800 dark:text-sky-200">
            {c.taskOpen}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </Link>
      ))}
    </div>
  );
}
