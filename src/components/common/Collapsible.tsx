// Bloco recolhido (frente 2, 06/12): título e um resumo na linha fechada, conteúdo ao abrir.
// Usa <details>/<summary> (teclado e leitor de tela de graça). Sem fundo próprio: vive dentro de uma
// `.surface`, separado dos vizinhos por linha fina. Com `open`, o estado fica com quem usa.
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

interface CollapsibleProps {
  title: ReactNode;
  /** Resumo na linha fechada (o que se veria ao abrir, em uma frase). */
  summary?: ReactNode;
  icon?: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}

export function Collapsible({ title, summary, icon, open, onToggle, children, className }: CollapsibleProps) {
  return (
    <details
      className={cn('group', className)}
      open={open}
      onToggle={(e) => {
        const next = (e.currentTarget as HTMLDetailsElement).open;
        if (next !== open) onToggle?.(next);
      }}
    >
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
        {icon && <span className="flex-shrink-0" aria-hidden="true">{icon}</span>}
        <div className="min-w-0 flex-1">
          {/* Título de verdade: quem navega por títulos no leitor de tela continua achando a seção. */}
          <h3 className="block text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
          {summary && <span className="mt-0.5 block text-sm text-slate-600 dark:text-slate-300">{summary}</span>}
        </div>
        <ChevronDown
          aria-hidden="true"
          className="h-5 w-5 flex-shrink-0 text-slate-500 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none dark:text-slate-400"
        />
      </summary>
      <div className="nc-open-in pb-4">{children}</div>
    </details>
  );
}
