import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot, CalendarClock, Check, ClipboardCheck, Crown, FileText, ListChecks, Sparkles, Star, UserPlus, Users,
} from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { getSubscriptionPlans, startCheckout } from '../../services/subscription';
import { usePremiumStore } from '../../store/premium';
import { useToastStore } from '../../store/toast';
import type { SubscriptionPlan } from '../../types/subscription';
import { premiumFeatureOrder, subscribeButton, type PremiumFeature } from '../../lib/premium-upsell';

const ICONS: Record<PremiumFeature, typeof Users> = {
  pacientes: Users,
  agenda: CalendarClock,
  'primeira-consulta': UserPlus,
  checkins: ClipboardCheck,
  'ia-plano': Sparkles,
  assistente: Bot,
  pdf: FileText,
  fila: ListChecks,
  destaque: Star,
};

/**
 * Premium Nutricionista (/premium). `upsell`: venda para quem não tem; senão, "Você já tem".
 * `de`: recurso que trouxe a pessoa (vai para o topo, em destaque).
 */
export function NutritionistPremiumPage({ upsell, de }: { upsell: boolean; de: string | null }) {
  const t = useTranslation();
  const n = t.nutritionistPremium;
  const { showToast } = useToastStore();
  const freePatientLimit = usePremiumStore((s) => s.freePatientLimit);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(false);
  const [plansLoading, setPlansLoading] = useState(true);

  useEffect(() => {
    if (!upsell) return;
    getSubscriptionPlans()
      .then((ps) => setPlans(ps || []))
      .catch(() => showToast(t.premium.loadPlansError, 'error'))
      .finally(() => setPlansLoading(false));
  }, [upsell, showToast, t.premium.loadPlansError]);

  const plan = useMemo(() => plans.find((pl) => pl.features?.includes('nutritionist_pro')) ?? null, [plans]);
  const available = Boolean(plan?.stripe_price_id);
  const { order, from } = premiumFeatureOrder(upsell ? de : null);

  const subscribe = async () => {
    if (!plan || !available) return;
    setLoading(true);
    try {
      await startCheckout({ planId: plan.id });
    } catch (e) {
      showToast(e instanceof Error && e.message ? e.message : t.premium.checkoutErrorGeneric, 'error');
      setLoading(false);
    }
  };

  const text = (f: PremiumFeature) => n.features[f].text.replace('{max}', String(freePatientLimit));
  const [first, ...rest] = order;
  const highlighted = from ? first : null;
  const grid = highlighted ? rest : order;

  return (
    <div className="space-y-6">
      <section className="surface p-6 sm:p-8">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-ink">
          <Crown className="h-3.5 w-3.5" aria-hidden />
          {n.badge}
        </span>
        <h1 className="mt-4 font-display text-3xl leading-tight text-slate-900 sm:text-4xl dark:text-white">
          {upsell ? n.title : n.haveTitle}
        </h1>
        <p className="mt-2 max-w-2xl text-slate-600 dark:text-slate-300">{upsell ? n.subtitle : n.haveText}</p>
        {upsell ? (
          <>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              {plan && (
                <p className="text-3xl font-bold text-slate-900 dark:text-white">
                  R$ {Number(plan.price).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  <span className="ml-1 text-sm font-medium text-slate-500 dark:text-slate-400">/{t.premium.perMonthLabel}</span>
                </p>
              )}
              <button
                type="button"
                onClick={subscribe}
                disabled={!available || loading || plansLoading}
                className="press rounded-xl bg-emerald-700 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {{ loading: t.common.loading, subscribe: n.subscribe, soon: n.soon }[subscribeButton({ plansLoading, available, checkingOut: loading })]}
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{n.freeNote.replace('{max}', String(freePatientLimit))}</p>
          </>
        ) : (
          <Link
            to="/perfil?tab=account"
            className="tap-target press mt-5 inline-flex items-center rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-100"
          >
            {n.manage}
          </Link>
        )}
      </section>

      {highlighted && (
        <section className="surface p-6" aria-labelledby="premium-from">
          <p className="text-sm font-medium text-accent-ink">
            {n.fromLabel}
          </p>
          {(() => {
            const Icon = ICONS[highlighted];
            return (
              <div className="mt-3 flex items-start gap-3">
                <Icon className="mt-1 h-6 w-6 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <div>
                  <h2 id="premium-from" className="font-display text-2xl text-slate-900 dark:text-white">{n.features[highlighted].title}</h2>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{text(highlighted)}</p>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      <section className="surface p-6">
        <ul className="grid gap-x-8 gap-y-5 md:grid-cols-2">
          {grid.map((f) => {
            const Icon = ICONS[f];
            return (
              <li key={f} className="flex items-start gap-3">
                <Icon className="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <div>
                  <h2 className="text-base font-semibold leading-snug text-slate-900 dark:text-white">{n.features[f].title}</h2>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{text(f)}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-700">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">{n.compareTitle}</h2>
          <ul className="mt-2 space-y-1.5 text-sm text-slate-700 dark:text-slate-200">
            {n.compare.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
