import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Crown } from 'lucide-react';
import { useDialog } from '../../hooks/useDialog';
import { useTranslation } from '../../hooks/useTranslation';
import { premiumLink, type PremiumFeature } from '../../lib/premium-upsell';

/** Recurso do Premium Nutricionista tocado sem o plano: diz o motivo antes de levar à página. */
export function PremiumGateDialog({ feature, title, text, onClose }: {
  feature: PremiumFeature;
  title: string;
  text: string;
  onClose: () => void;
}) {
  const n = useTranslation().nutritionistPremium;
  const ref = useRef<HTMLDivElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  useDialog(ref, { onClose, initialFocus: laterRef, active: true });

  return (
    <div
      ref={ref}
      className="backdrop-in fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="premium-gate-title"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog-in w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
          <Crown className="h-3.5 w-3.5" aria-hidden />
          {n.badge}
        </span>
        <h2 id="premium-gate-title" className="font-display text-xl text-slate-900 dark:text-white">{title}</h2>
        <p className="text-sm text-slate-700 dark:text-slate-200">{text}</p>
        <div className="flex justify-end gap-2 pt-1">
          <button
            ref={laterRef}
            type="button"
            onClick={onClose}
            className="tap-target press rounded-lg px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {n.notNow}
          </button>
          <Link
            to={premiumLink(feature)}
            className="tap-target press inline-flex items-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            {n.learnMore}
          </Link>
        </div>
      </div>
    </div>
  );
}
