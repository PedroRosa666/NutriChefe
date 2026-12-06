// Dica no momento certo (descoberta de recursos, 05/12): uma faixa discreta dentro da tela, nunca janela.
// Some com "Entendi" (para sempre, neste aparelho) ou quando o recurso é usado.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lightbulb } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useStartHereStore } from '../../store/start-here';
import { useTranslation } from '../../hooks/useTranslation';
import { dismissTip, featureEvents, isTipDismissed, useUsedFeatures } from '../../lib/feature-usage';
import { tipVisible, type TipId } from '../../lib/feature-tips';
import { cn } from '../../lib/utils';

export interface TipAction {
  label: string;
  to?: string;
  onClick?: () => void;
}

export function FeatureTip({ tip, text, action, className }: { tip: TipId; text: string; action?: TipAction; className?: string }) {
  const userId = useAuthStore((s) => s.user?.id);
  const used = useUsedFeatures(userId);
  const showing = useStartHereStore((s) => s.showing);
  const t = useTranslation();
  const [dismissed, setDismissed] = useState(() => (userId ? isTipDismissed(userId, tip) : true));

  // Outra parte da tela dispensou a mesma dica: acompanha.
  useEffect(() => {
    if (!userId) return;
    setDismissed(isTipDismissed(userId, tip));
    const refresh = () => setDismissed(isTipDismissed(userId, tip));
    featureEvents.addEventListener('nc-tip-dismissed', refresh);
    return () => featureEvents.removeEventListener('nc-tip-dismissed', refresh);
  }, [userId, tip]);

  if (!userId || !tipVisible(tip, used, dismissed, showing)) return null;

  const close = () => {
    dismissTip(userId, tip);
    setDismissed(true);
  };
  const actionClass =
    'tap-target inline-flex items-center rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-accent-ink shadow-sm transition-colors hover:bg-white/80 dark:bg-slate-900 dark:hover:bg-slate-800';

  return (
    <div role="note" className={cn('rise-in flex flex-wrap items-start gap-3 rounded-2xl bg-accent-soft/70 p-3.5 dark:bg-accent-soft/30', className)}>
      <Lightbulb className="mt-0.5 h-5 w-5 flex-shrink-0 text-accent-ink" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-48 text-sm text-slate-800 dark:text-slate-100">{text}</p>
      <div className="flex flex-shrink-0 items-center gap-1.5">
        {action &&
          (action.to ? (
            <Link to={action.to} onClick={action.onClick} className={actionClass}>
              {action.label}
            </Link>
          ) : (
            <button type="button" onClick={action.onClick} className={actionClass}>
              {action.label}
            </button>
          ))}
        <button
          type="button"
          onClick={close}
          className="tap-target rounded-full px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:bg-white/60 dark:text-slate-200 dark:hover:bg-slate-800/60"
        >
          {t.tips.gotIt}
        </button>
      </div>
    </div>
  );
}
