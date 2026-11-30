import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ClipboardList } from 'lucide-react';
import { useAuthStore } from '../store/auth';
import { useTranslation } from '../hooks/useTranslation';
import { listMyAnamneses, type Anamnesis } from '../services/anamnesis';
import { listMyNutritionists } from '../services/care';
import { AnamnesisForm } from '../components/anamnesis/AnamnesisForm';
import { AnamnesisStatusBadge } from '../components/anamnesis/AnamnesisStatusBadge';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { LoadError } from '../components/common/LoadError';

/** Anamnese do paciente (/anamnese, ?id= para escolher entre nutricionistas). */
export function AnamnesisPage() {
  const user = useAuthStore((s) => s.user);
  const t = useTranslation();
  const a = t.anamnesis;
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<Anamnesis[] | null>(null);
  const [activeNutritionists, setActiveNutritionists] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setFailed(false);
      const [list, links] = await Promise.all([listMyAnamneses(user.id), listMyNutritionists(user.id)]);
      setItems(list);
      setActiveNutritionists(new Set(links.map((l) => l.person.id)));
    } catch (error) {
      console.error('Error loading anamnesis:', error);
      // Falha ao carregar: nunca mostra um formulário vazio que poderia gravar por cima (ANA 02).
      setFailed(true);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) return <Navigate to="/login?next=%2Fanamnese" replace />;
  if (user.type !== 'Client') return <Navigate to="/perfil" replace />;

  const selectedId = searchParams.get('id');
  const selected = items?.find((i) => i.id === selectedId) ?? (items?.length === 1 ? items[0] : null);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:py-10">
      <Link to="/perfil" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-emerald-700 dark:text-slate-300">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t.common.back}
      </Link>
      <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-300">NutriChef</span>
      <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white">
        <ClipboardList className="h-6 w-6 text-emerald-600" aria-hidden="true" />
        {a.title}
      </h1>

      {failed ? (
        <div className="mt-6">
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">{a.loadFailed}</p>
          <LoadError onRetry={load} />
        </div>
      ) : !items ? (
        <div className="flex justify-center py-16">
          <LoadingSpinner size="lg" />
        </div>
      ) : !items.length ? (
        <p className="mt-6 rounded-2xl border border-slate-100 bg-white p-5 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          {a.none}
        </p>
      ) : selected ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            {selected.nutritionist?.full_name && <span>{a.withNutritionist.replace('{name}', selected.nutritionist.full_name)}</span>}
            <AnamnesisStatusBadge anamnesis={selected} />
          </div>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{a.intro}</p>
          {!activeNutritionists.has(selected.nutritionist_id) && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{a.ended}</p>
          )}
          <AnamnesisForm anamnesis={selected} onChanged={(reload) => reload && load()} />
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setSearchParams({ id: item.id })}
                className="flex w-full flex-wrap items-center gap-3 rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-900"
              >
                <span className="min-w-0 flex-1 font-semibold text-slate-900 dark:text-white">
                  {a.withNutritionist.replace('{name}', item.nutritionist?.full_name ?? '—')}
                </span>
                <AnamnesisStatusBadge anamnesis={item} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
