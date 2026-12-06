// Partes comuns dos formulários de criar e editar receita (13/12, cores mais vivas):
// janela com fundo sólido, cabeçalho com faixa menta → pêssego (paleta "Creme solar") e seções
// com cor própria (ícone num selo do tom e título na fonte da marca).
import type { ReactNode } from 'react';
import { ChefHat } from 'lucide-react';
import { cn } from '../../lib/utils';

/** Painel da janela: fundo sólido (antes um degradê translúcido deixava ver a página atrás). */
export const recipeDialogClass =
  'dialog-in relative h-[100dvh] w-full max-w-3xl overflow-y-auto bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl dark:bg-slate-900';

export type SectionTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'accent';

const TONE: Record<SectionTone, string> = {
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  rose: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
  sky: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
  accent: 'bg-accent-soft text-accent-ink',
};

export function RecipeFormHeader({ titleId, title, subtitle }: { titleId: string; title: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="bg-gradient-to-br from-[rgb(209_245_226/0.55)] via-transparent to-[rgb(255_226_204/0.5)] px-4 pb-5 pt-5 pr-14 sm:px-7 dark:from-emerald-400/[0.10] dark:via-transparent dark:to-accent/[0.07]">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm shadow-emerald-700/30">
          <ChefHat className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="truncate text-xl text-slate-900 sm:text-2xl dark:text-slate-50">
            {title}
          </h2>
          {subtitle && <p className="text-sm text-slate-600 dark:text-slate-300">{subtitle}</p>}
        </div>
      </div>
    </div>
  );
}

interface RecipeFormSectionProps {
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  tone?: SectionTone;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function RecipeFormSection({ title, description, icon, tone = 'emerald', action, children, className }: RecipeFormSectionProps) {
  return (
    <section className={cn('space-y-3', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {icon && (
              <span aria-hidden="true" className={cn('inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl', TONE[tone])}>
                {icon}
              </span>
            )}
            {title && <h3 className="font-display text-lg text-slate-900 dark:text-slate-50">{title}</h3>}
          </div>
          {action}
        </header>
      )}
      {description && <p className="text-sm text-slate-600 dark:text-slate-300">{description}</p>}
      {children}
    </section>
  );
}
