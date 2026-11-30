import { useTranslation } from '../../hooks/useTranslation';
import { cn } from '../../lib/utils';
import { changedSinceReview, type Anamnesis } from '../../services/anamnesis';

const TONE = {
  draft: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  submitted: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
  reviewed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200',
} as const;

/** Situação da anamnese; "atualizada depois da revisão" quando a marca de revisado ficou para trás. */
export function AnamnesisStatusBadge({ anamnesis, className }: { anamnesis: Anamnesis; className?: string }) {
  const a = useTranslation().anamnesis;
  const stale = anamnesis.status !== 'reviewed' && changedSinceReview(anamnesis);
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', TONE[anamnesis.status], className)}>
      {stale ? a.changedSinceReview : a.statusLabel[anamnesis.status]}
    </span>
  );
}
