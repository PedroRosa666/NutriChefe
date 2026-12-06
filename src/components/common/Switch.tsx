// Interruptor liga/desliga: um checkbox nativo com papel de switch (teclado e leitor de tela de graça).
import { cn } from '../../lib/utils';

export function Switch({
  checked,
  onChange,
  label,
  describedBy,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Nome para leitor de tela (o texto visível fica com quem usa). */
  label: string;
  describedBy?: string;
  className?: string;
}) {
  return (
    <span className={cn('relative inline-flex h-7 w-12 flex-shrink-0', className)}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        aria-checked={checked}
        aria-label={label}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.checked)}
        className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer appearance-none rounded-full opacity-0"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full bg-slate-300 transition-colors duration-200 peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 peer-focus-visible:ring-offset-2 dark:bg-slate-600 dark:peer-checked:bg-emerald-500 dark:peer-focus-visible:ring-offset-slate-900"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-300 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)] peer-checked:translate-x-5"
      />
    </span>
  );
}
