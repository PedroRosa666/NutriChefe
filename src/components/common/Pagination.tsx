// Páginas numeradas "‹ 1 2 3 … 9 ›" (13/12). Regra dos números em src/lib/pagination.ts.
// `page` a partir de 1. A página atual tem aria-current; anterior/próxima somem do teclado quando
// não há para onde ir (ficam desabilitadas).
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { pageItems } from '../../lib/pagination';
import { cn } from '../../lib/utils';

interface PaginationProps {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  disabled?: boolean;
  labels: { nav: string; prev: string; next: string; page: string };
}

export function Pagination({ page, totalPages, onChange, disabled = false, labels }: PaginationProps) {
  if (totalPages <= 1) return null;
  const base =
    'press inline-flex h-11 min-w-11 items-center justify-center rounded-full px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40';
  const idle = 'bg-white text-slate-700 shadow-sm hover:bg-emerald-50 hover:text-emerald-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-emerald-900/40 dark:hover:text-emerald-200';
  return (
    <nav aria-label={labels.nav} className="flex items-center justify-center gap-1.5 sm:gap-2">
      <button type="button" className={cn(base, idle)} onClick={() => onChange(page - 1)} disabled={disabled || page <= 1} aria-label={labels.prev}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      {pageItems(page, totalPages).map((item, i) =>
        item === 'gap' ? (
          <span key={`gap-${i}`} aria-hidden="true" className="px-1 text-slate-500 dark:text-slate-400">
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            onClick={() => item !== page && onChange(item)}
            disabled={disabled && item !== page}
            aria-current={item === page ? 'page' : undefined}
            aria-label={labels.page.replace('{n}', String(item))}
            className={cn(base, item === page ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-700/25' : idle)}
          >
            {item}
          </button>
        ),
      )}
      <button type="button" className={cn(base, idle)} onClick={() => onChange(page + 1)} disabled={disabled || page >= totalPages} aria-label={labels.next}>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
