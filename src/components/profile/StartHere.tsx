// "Comece por aqui" (descoberta de recursos, 05/12): os recursos principais de cada perfil, com o
// atalho para experimentar. Aparece para contas novas e antigas, por 30 dias a partir da primeira vez
// neste aparelho; some quando tudo foi feito ou com "Esconder".
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Crown, X } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useCanUseAI, usePremiumStore } from '../../store/premium';
import { useStartHereStore } from '../../store/start-here';
import { useTranslation } from '../../hooks/useTranslation';
import { useUsedFeatures, type FeatureId } from '../../lib/feature-usage';
import { startHereItems, startHereNeedsPatient, startHereVisible, type StartHereSignals } from '../../lib/start-here';
import { loadStartHereSignals } from '../../services/start-here';
import { cn } from '../../lib/utils';

const hiddenKey = (id: string) => `nc-start-here-hidden:${id}`;
const firstKey = (id: string) => `nc-start-here-first:${id}`;
/** Passos pendentes mostrados antes de "Ver todos". */
const SHORT_LIST = 3;

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sem armazenamento: o cartão volta na próxima visita, sem prejuízo.
  }
}

export function StartHere({ role, signals }: { role: 'client' | 'nutritionist'; signals?: StartHereSignals }) {
  const user = useAuthStore((s) => s.user);
  const canUseAI = useCanUseAI();
  const nutritionistPro = usePremiumStore((s) => s.nutritionistPro);
  const setShowing = useStartHereStore((s) => s.setShowing);
  const t = useTranslation();
  const h = t.startHere;
  const used = useUsedFeatures(user?.id);
  const [loaded, setLoaded] = useState<StartHereSignals>({});
  const [hidden, setHidden] = useState(() => (user ? readStorage(hiddenKey(user.id)) === '1' : true));
  // Celular (frente 3): só os 3 próximos passos pendentes; o resto a um toque.
  const [showAll, setShowAll] = useState(false);
  const [firstShown] = useState(() => {
    const raw = user ? Number(readStorage(firstKey(user.id))) : NaN;
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  });

  useEffect(() => {
    if (!user || hidden) return;
    let alive = true;
    loadStartHereSignals(role, user.id).then((s) => alive && setLoaded(s));
    return () => {
      alive = false;
    };
  }, [role, user, hidden]);

  const items = useMemo(
    () => startHereItems(role, { ...loaded, ...signals }, used, { premium: role === 'client' ? canUseAI : nutritionistPro }),
    [role, loaded, signals, used, canUseAI, nutritionistPro],
  );
  const visible = !!user && startHereVisible(Date.now(), firstShown, hidden, items);

  // Primeira exibição: começa a contar os 30 dias. E avisa as dicas do que o cartão já mostra.
  useEffect(() => {
    if (!user) return;
    if (visible && firstShown === null) writeStorage(firstKey(user.id), String(Date.now()));
    setShowing(visible ? (items.filter((i) => !i.done && i.id !== 'crn').map((i) => i.id) as FeatureId[]) : []);
    return () => setShowing([]);
  }, [visible, items, firstShown, user, setShowing]);

  if (!visible || !user) return null;

  const done = items.filter((i) => i.done).length;
  const hide = () => {
    writeStorage(hiddenKey(user.id), '1');
    setHidden(true);
  };
  const noPatient = role === 'nutritionist' && startHereNeedsPatient({ ...loaded, ...signals });

  return (
    <section aria-labelledby="start-here-title" className="surface rise-in p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="start-here-title" className="text-2xl text-slate-900 dark:text-white">
            {h.title}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{role === 'client' ? h.subtitleClient : h.subtitleNutritionist}</p>
        </div>
        <button
          type="button"
          onClick={hide}
          className="tap-target inline-flex flex-shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          {h.hide}
        </button>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-[width] duration-500 ease-out-expo motion-reduce:transition-none"
            style={{ width: `${(done / items.length) * 100}%` }}
          />
        </div>
        <span className="tabular text-sm font-medium text-slate-700 dark:text-slate-200">
          {h.progress.replace('{n}', String(done)).replace('{total}', String(items.length))}
        </span>
      </div>

      <ol className="mt-3 divide-y divide-slate-200/70 dark:divide-slate-700/60">
        {(showAll ? items : items.filter((i) => !i.done).slice(0, SHORT_LIST)).map((item) => {
          const copy = h.items[item.id as keyof typeof h.items];
          const needsPatient = noPatient && (item.id === 'plan_builder' || item.id === 'checkins');
          return (
            <li key={item.id} className="flex items-center gap-3 py-3">
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full transition-colors',
                  item.done ? 'bg-emerald-600 text-white' : 'border-2 border-slate-300 dark:border-slate-600',
                )}
              >
                {item.done && <Check className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn('flex items-center gap-1.5 font-medium', item.done ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white')}>
                  {copy.title}
                  {item.premium && <Crown className="h-4 w-4 flex-shrink-0 text-amber-500" aria-label="Premium" />}
                  {item.done && <span className="sr-only">({h.done})</span>}
                </p>
                {!item.done && (
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{needsPatient ? h.inviteFirst : copy.hint}</p>
                )}
              </div>
              {!item.done && (
                <Link
                  to={item.to}
                  aria-label={`${h.tryIt}: ${copy.title}`}
                  className="tap-target group inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-600 hover:text-white dark:bg-emerald-900/30 dark:text-emerald-200"
                >
                  <span className="hidden sm:inline">{h.tryIt}</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              )}
            </li>
          );
        })}
      </ol>
      {items.length > SHORT_LIST && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          aria-expanded={showAll}
          className="tap-target mt-1 inline-flex items-center rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
        >
          {showAll ? h.showLess : h.showAll.replace('{n}', String(items.length))}
        </button>
      )}
    </section>
  );
}
