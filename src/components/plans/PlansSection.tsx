import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, CalendarRange, CheckCircle2, Clock, FileDown, ListChecks, Pencil, Plus, Send, ShoppingCart, Sparkles, Trash2 } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useRecipeIndex } from '../../hooks/useRecipeIndex';
import { useToastStore } from '../../store/toast';
import { toTotals, useNutritionTrackingStore } from '../../store/nutrition-tracking';
import { useShoppingListStore } from '../../store/shopping-list';
import { useNotificationSignal } from '../../store/notifications';
import { useTranslation } from '../../hooks/useTranslation';
import { planDayOf, type MealPlan, type MealPlanItem, type PlanMeal } from '../../services/care';
import { mealGuidanceOn, mealItems, mealTimeOn, mealsOnDay } from '../../lib/plan-meals';
import {
  deletePlan,
  getPlanDraft,
  listPlanVersions,
  listPlanViews,
  newOperationId,
  publishPlan,
  selectActivePlan,
  versionAsPlan,
  versionOn,
  withSnapshotRecipes,
  type PlanVersion,
  type PlanView,
} from '../../services/plans';
import { errorCode, errorText } from '../../lib/app-errors';
import { itemsCalories, mealBlocks } from '../../lib/plan-items';
import { foodLogValues } from '../../lib/food-math';
import { PlanItemRow } from './PlanItemRow';
import { MealCheckBar } from './MealCheckBar';
import { dateForPlanDay, type CheckStatus, type MealCheck } from '../../lib/adherence';
import { deleteCheck, listChecks, saveCheckWithDiary, type CheckDiaryEntry } from '../../services/adherence';
import { toISODate } from '../../store/nutrition-tracking';
import { listSwapsForClient, pendingFor, type SwapRequest } from '../../services/swaps';
import { SwapRequestDialog } from '../swaps/SwapRequestDialog';
import { SwapRequestsList } from '../swaps/SwapRequestsList';
import { MealPlanEditor } from './MealPlanEditor';
import type { NutritionGoals } from '../../store/nutrition-goals';
import { PlanPrintView } from './PlanPrintView';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { cn } from '../../lib/utils';
import { fmtNum, appLocale } from '../../lib/format';
import { confirmDialog } from '../../store/confirm';
import { useToday } from '../../hooks/useToday';
import { ingredientFactor } from '../../lib/recipe-nutrition';
import { markFeatureUsed } from '../../lib/feature-usage';
import { FeatureTip } from '../common/FeatureTip';

interface PlansSectionProps {
  clientId: string;
  /** 'client': o próprio cliente; 'nutritionist': visto pelo nutricionista do paciente. */
  mode: 'client' | 'nutritionist';
  /** Metas diárias do paciente (o plano mira nelas e o editor avisa quando passam). */
  goals: NutritionGoals;
  allergies: string[];
  preferences: string[];
  /** Muda para recarregar os planos (ex.: depois de o nutricionista responder uma troca). */
  reloadKey?: number;
  /** Nome do paciente no PDF (no modo cliente usa o nome do próprio usuário). */
  patientName?: string;
}

export function PlansSection({ clientId, mode, goals, allergies, preferences, reloadKey = 0, patientName }: PlansSectionProps) {
  const user = useAuthStore((s) => s.user);
  const { recipes } = useRecipeIndex();
  const { showToast } = useToastStore();
  const t = useTranslation();

  const [views, setViews] = useState<PlanView[]>([]);
  // Paciente abriu o plano e há plano para ver: conta como "ver o plano da semana".
  useEffect(() => {
    if (mode === 'client' && views.length > 0) markFeatureUsed(user?.id, 'plan_view');
  }, [mode, views.length, user?.id]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Versões do plano escolhido: cada dia da semana mostra a que valia naquela data.
  const [versions, setVersions] = useState<PlanVersion[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [editing, setEditingState] = useState<{ plan: MealPlan | null; generated: boolean } | null>(null);
  // O editor aberto fica na URL (?editar=1): o voltar do celular fecha o editor em vez de sair da tela,
  // e pergunta antes se há alterações não salvas.
  const [searchParams, setSearchParams] = useSearchParams();
  const editorInUrl = searchParams.has('editar');
  const editorDirty = useRef(false);
  const setDirty = useCallback((dirty: boolean) => {
    editorDirty.current = dirty;
  }, []);
  const setEditing = (next: { plan: MealPlan | null; generated: boolean } | null) => {
    setEditingState(next);
    editorDirty.current = false;
    const params = new URLSearchParams(searchParams);
    if (next) params.set('editar', '1');
    else params.delete('editar');
    setSearchParams(params, { replace: !next });
  };
  useEffect(() => {
    if (editing && !editorInUrl) {
      // Voltou pelo navegador com o editor aberto.
      if (!editorDirty.current) {
        setEditingState(null);
        return;
      }
      confirmDialog(t.plan.discardConfirm).then((discard) => {
        if (discard) setEditingState(null);
        else {
          const params = new URLSearchParams(window.location.search);
          params.set('editar', '1');
          setSearchParams(params);
        }
      });
    } else if (!editing && editorInUrl) {
      // Link com ?editar=1 sem editor aberto (ex.: recarregou a página): tira da URL.
      const params = new URLSearchParams(searchParams);
      params.delete('editar');
      setSearchParams(params, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorInUrl]);
  const today = useToday();
  const todayIndex = planDayOf(new Date(`${today}T12:00:00`));
  const [day, setDay] = useState(todayIndex);
  // Celular (frente 3): o dia escolhido fica visível na faixa de dias (domingo ficava fora da tela).
  const activeDayRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeDayRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [day, loading]);
  // Virou o dia com o plano aberto em "hoje": acompanha o novo dia.
  const [shownToday, setShownToday] = useState(todayIndex);
  if (shownToday !== todayIndex) {
    setShownToday(todayIndex);
    if (day === shownToday) setDay(todayIndex);
  }
  const [swaps, setSwaps] = useState<SwapRequest[]>([]);
  const [swapsKey, setSwapsKey] = useState(0);
  const [swapping, setSwapping] = useState<{ item: MealPlanItem; label: string } | null>(null);
  const [checks, setChecks] = useState<MealCheck[]>([]);
  const [checkingMeal, setCheckingMeal] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const pendingCheck = useRef<{ op: string; key: string } | null>(null);
  const stopPrinting = useCallback(() => setPrinting(false), []);
  // O paciente recebe aviso quando o nutricionista muda o plano, responde uma troca ou encerra o
  // acompanhamento (os planos dele somem): recarrega na hora.
  const planSignal = useNotificationSignal((n) => mode === 'client' && (n.kind === 'plan_updated' || n.kind === 'swap_answered' || n.kind === 'link_ended'));

  const load = useCallback(async () => {
    try {
      const all = await listPlanViews(clientId);
      // Plano de outra pessoa só aparece depois de publicado; o próprio rascunho aparece para quem o fez.
      const list = all
        .filter((p) => p.current || p.next || p.createdBy === user?.id)
        .sort((a, b) => Number(b.active) - Number(a.active));
      setViews(list);
      setSelectedId((current) => (current && list.some((p) => p.id === current) ? current : list[0]?.id ?? null));
    } catch (error) {
      console.error('Error loading plans:', error);
    } finally {
      setLoading(false);
    }
  }, [clientId, user?.id]);

  useEffect(() => {
    load();
  }, [load, reloadKey, planSignal]);

  // Pedidos de troca do paciente: marcam os itens com pedido aberto.
  useEffect(() => {
    if (mode !== 'client') return;
    listSwapsForClient(clientId)
      .then(setSwaps)
      .catch((error) => console.error('Error loading swaps:', error));
  }, [clientId, mode, swapsKey, planSignal]);

  // Marcações de adesão da última semana (só o próprio paciente marca).
  useEffect(() => {
    if (mode !== 'client') return;
    const since = new Date();
    since.setDate(since.getDate() - 7);
    listChecks(clientId, toISODate(since))
      .then(setChecks)
      .catch((error) => console.error('Error loading meal checks:', error));
  }, [clientId, mode, planSignal, today]);

  // Link de uma ação do Meu dia (?refeicao=<bloco>): mostra hoje e leva o foco ao bloco daquela refeição.
  const focusMeal = mode === 'client' ? searchParams.get('refeicao') : null;
  useEffect(() => {
    if (!focusMeal || loading) return;
    setDay(todayIndex);
    // Espera o dia de hoje aparecer na tela antes de procurar o bloco.
    const timer = setTimeout(() => {
      const el = document.getElementById(`refeicao-${focusMeal}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      }
      const params = new URLSearchParams(window.location.search);
      params.delete('refeicao');
      setSearchParams(params, { replace: true });
    }, 100);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMeal, loading]);

  const view = views.find((p) => p.id === selectedId) ?? null;
  const viewId = view?.id;
  const currentVersionId = view?.current?.id;
  const nextVersionId = view?.next?.id;
  useEffect(() => {
    if (!viewId) {
      setVersions([]);
      return;
    }
    let alive = true;
    listPlanVersions(viewId)
      .then((list) => {
        if (alive) setVersions(list);
      })
      .catch((error) => console.error('Error loading plan versions:', error));
    return () => {
      alive = false;
    };
  }, [viewId, currentVersionId, nextVersionId]);

  // A data real do dia escolhido: hoje ou um dia passado desta semana (nunca futuro).
  const dayDate = dateForPlanDay(day, new Date(`${today}T12:00:00`));
  // Versão que valia na data do dia escolhido (as da lista carregada são deste plano).
  const loaded = versions.length && view && versions.some((v) => v.id === view.current?.id) ? versions : view?.current ? [view.current] : [];
  const shownVersion = (view && (versionOn(loaded, dayDate) ?? view.current)) || null;
  const plan: MealPlan | null = view && shownVersion ? versionAsPlan(view, shownVersion) : null;
  const catalog = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const byId = useMemo(() => withSnapshotRecipes(catalog, shownVersion), [catalog, shownVersion]);
  const canEdit = !!view && view.createdBy === user?.id;
  // O paciente que segue o plano do nutricionista não precisa de "Novo plano" no topo (ficava competindo).
  const followsNutritionist = mode === 'client' && views.some((p) => p.createdBy !== user?.id);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }

  if (editing) {
    return (
      <MealPlanEditor
        clientId={clientId}
        recipes={recipes}
        plan={editing.plan}
        goals={goals}
        allergies={allergies}
        preferences={preferences}
        startGenerated={editing.generated}
        onDirtyChange={setDirty}
        onCancel={() => setEditing(null)}
        onSaved={(planId) => {
          setSelectedId(planId);
          setEditing(null);
          load();
        }}
      />
    );
  }

  const remove = async () => {
    if (!view || !(await confirmDialog(t.plan.deleteConfirm))) return;
    try {
      await deletePlan(view.id);
      showToast(t.plan.deleted, 'info');
      load();
    } catch (error) {
      console.error('Error deleting plan:', error);
      showToast(t.plan.saveError, 'error');
    }
  };

  const addWeekToShopping = async () => {
    if (!plan) return;
    // Itens fixos + a 1ª opção de cada grupo (as opções são alternativas: compra-se uma delas).
    const counted = new Set<string>();
    const weekItems = plan.items.filter((item) => {
      if (item.option_group === null) return true;
      const key = `${item.day}-${item.meal_id}-${item.option_group}`;
      if (counted.has(key)) return false;
      counted.add(key);
      return true;
    });
    // Cada receita entra uma vez, com a soma das porções da semana; cada alimento, com a soma dos gramas.
    const servingsByRecipe = new Map<string, number>();
    const gramsByFood = new Map<string, { name: string; grams: number }>();
    for (const item of weekItems) {
      if (item.food_id && item.food && item.grams) {
        const current = gramsByFood.get(item.food_id);
        gramsByFood.set(item.food_id, { name: item.food.name, grams: (current?.grams ?? 0) + item.grams });
      } else if (item.recipe_id) {
        servingsByRecipe.set(item.recipe_id, (servingsByRecipe.get(item.recipe_id) ?? 0) + item.servings);
      }
    }
    const sources = [
      ...[...servingsByRecipe.entries()]
        .map(([id, servings]) => {
          const recipe = byId.get(id);
          // O mesmo fator da tela da receita (porções ÷ rendimento; receita antiga: a regra de antes).
          return recipe ? { title: recipe.title, ingredients: recipe.ingredients, factor: ingredientFactor(recipe, servings) } : null;
        })
        .filter((s): s is NonNullable<typeof s> => !!s),
      ...[...gramsByFood.values()].map(({ name, grams }) => ({
        title: name,
        ingredients: [`${Math.round(grams)} g de ${name}`],
        factor: 1,
      })),
    ];
    try {
      const count = await useShoppingListStore.getState().addSources(sources);
      markFeatureUsed(user?.id, 'shopping_from_plan');
      showToast(t.plan.shoppingAdded.replace('{count}', String(count)), 'success');
    } catch (error) {
      console.error('Error adding to shopping list:', error);
      showToast(t.shopping.error, 'error');
    }
  };

  /** O item do plano como entra no diário (mesmos valores do botão de lançar no diário). */
  const diaryEntryOf = (item: MealPlanItem): CheckDiaryEntry | null => {
    if (!item.id) return null;
    if (item.food_id && item.food && item.grams) {
      const { totals, extra } = foodLogValues(item.food, item.grams);
      return { item_id: item.id, title: `${item.food.name} — ${item.measure_label ?? `${item.grams} g`}`.slice(0, 200), servings: 1, per_serving: { ...extra, ...totals } };
    }
    const recipe = item.recipe_id ? byId.get(item.recipe_id) : undefined;
    return recipe ? { item_id: item.id, title: recipe.title, servings: item.servings, per_serving: { ...toTotals(recipe.nutritionFacts) } } : null;
  };

  const createButtons = (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => setEditing({ plan: null, generated: true })}
        className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
      >
        <Sparkles className="h-4 w-4" />
        {t.plan.generate}
      </button>
      <button
        type="button"
        onClick={() => setEditing({ plan: null, generated: false })}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <Plus className="h-4 w-4" />
        {mode === 'client' ? t.plan.create : t.plan.newPlan}
      </button>
    </div>
  );

  // Abre o editor com o rascunho atual (pode ter alterações que o paciente ainda não vê).
  const editDraft = async () => {
    if (!view) return;
    try {
      setEditing({ plan: await getPlanDraft(view.id), generated: false });
    } catch (error) {
      console.error('Error loading plan draft:', error);
      showToast(errorText(error, t.appErrors), 'error');
    }
  };

  const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit' });

  const publish = async () => {
    if (!view) return;
    setPublishing(true);
    try {
      const version = await publishPlan(view.id, view.revision, newOperationId());
      if (version) {
        showToast(version.validFrom > today ? t.plan.publishedFrom.replace('{date}', shortDate(version.validFrom)) : t.plan.publishedToday, 'success');
      }
      load();
    } catch (error) {
      console.error('Error publishing plan:', error);
      showToast(errorText(error, t.appErrors), 'error');
      load();
    } finally {
      setPublishing(false);
    }
  };

  const useThisPlan = async () => {
    if (!view) return;
    try {
      await selectActivePlan(view.id);
      showToast(t.plan.nowInUse, 'success');
      load();
    } catch (error) {
      console.error('Error selecting plan:', error);
      showToast(errorText(error, t.appErrors), 'error');
    }
  };

  // Plano ainda sem versão publicada: só quem o fez vê, como rascunho.
  if (view && !plan && !view.next) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-amber-300 px-6 py-10 text-center dark:border-amber-700/50">
        <CalendarRange className="h-10 w-10 text-amber-500" />
        <div>
          <p className="font-semibold text-slate-900 dark:text-white">{view.title}</p>
          <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{t.plan.draftNotPublished}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={publish} disabled={publishing} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
            <Send className="h-4 w-4" />
            {t.plan.publish}
          </button>
          <button type="button" onClick={editDraft} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <Pencil className="h-4 w-4" />
            {t.plan.edit}
          </button>
          <button type="button" onClick={remove} className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20">
            <Trash2 className="h-4 w-4" />
            {t.plan.delete}
          </button>
        </div>
      </div>
    );
  }

  // A primeira versão começa depois (o paciente já tinha marcado refeições hoje).
  if (view && !plan && view.next) {
    return (
      <div className="rounded-2xl border border-dashed border-emerald-300 px-6 py-10 text-center text-sm text-slate-600 dark:border-emerald-700/50 dark:text-slate-300">
        <p className="font-semibold text-slate-900 dark:text-white">{view.title}</p>
        <p className="mt-1">{t.plan.startsOn.replace('{date}', shortDate(view.next.validFrom))}</p>
      </div>
    );
  }

  if (!plan || !view) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-slate-200 px-6 py-12 text-center dark:border-slate-700">
        <CalendarRange className="h-10 w-10 text-emerald-500" />
        <div>
          <p className="font-semibold text-slate-900 dark:text-white">
            {mode === 'nutritionist' ? t.plan.emptyPatient.replace('{name}', patientName || t.recipe.authorFallbackName) : t.plan.empty}
          </p>
          <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
            {mode === 'nutritionist' ? t.plan.emptyPatientHint : t.plan.emptyHint}
          </p>
          {/* O paciente pode estar esperando o plano do nutricionista: diz que ele chega aqui. */}
          {mode === 'client' && (
            <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
              {t.plan.nutritionistSendsHere}{' '}
              <Link to="/perfil?conectar=1" className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
                {t.messages.connectHint}
              </Link>
            </p>
          )}
        </div>
        {createButtons}
        {mode === 'nutritionist' && (
          <FeatureTip
            tip="editor_generator"
            className="max-w-xl text-left"
            text={t.tips.editorGenerator}
            action={{ label: t.tips.editorGeneratorAction, onClick: () => setEditing({ plan: null, generated: true }) }}
          />
        )}
      </div>
    );
  }

  const dayItems = plan.items.filter((i) => i.day === day);
  const dayMeals = mealsOnDay(plan.meals, day).filter((m) => mealItems(dayItems, m.id, day).length > 0);

  const itemName = (item: MealPlanItem) =>
    item.food_id ? item.food?.name ?? '' : (item.recipe_id && byId.get(item.recipe_id)?.title) || '';

  const saveMealCheck = async (meal: PlanMeal, status: CheckStatus, eaten: MealPlanItem[], note: string) => {
    setCheckingMeal(meal.id);
    // Marcação e diário numa operação só: "Comi" de novo substitui (não duplica) e uma falha no
    // meio não deixa a refeição marcada sem ter ido para o diário. Mesmo conteúdo depois de uma
    // falha de conexão: o mesmo id de operação (o banco devolve o resultado em vez de gravar de novo).
    const entries = eaten.map(diaryEntryOf).filter((e): e is CheckDiaryEntry => e !== null);
    const key = JSON.stringify([plan.id, dayDate, meal.id, status, note, entries.map((e) => e.item_id)]);
    const op = pendingCheck.current?.key === key ? pendingCheck.current.op : newOperationId();
    pendingCheck.current = { op, key };
    try {
      const saved = await saveCheckWithDiary({ planId: plan.id, date: dayDate, mealId: meal.id, status, note, entries, operationId: op });
      pendingCheck.current = null;
      setChecks((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
      if (user) await useNutritionTrackingStore.getState().fetchEntries(user.id);
      showToast(status === 'ate' ? t.adherence.savedAte : t.adherence.saved, 'success');
    } catch (error) {
      console.error('Error saving meal check:', error);
      if (errorCode(error) !== 'temporarily_unavailable') pendingCheck.current = null;
      showToast(errorCode(error) === 'unknown' ? t.adherence.error : errorText(error, t.appErrors), 'error');
    } finally {
      setCheckingMeal(null);
    }
  };

  const clearMealCheck = async (check: MealCheck) => {
    setCheckingMeal(check.meal_id);
    try {
      await deleteCheck(check.id);
      setChecks((prev) => prev.filter((c) => c.id !== check.id));
      // O que essa marcação lançou no diário sai junto (no banco); atualiza a tela do diário.
      if (check.status === 'ate' && user) await useNutritionTrackingStore.getState().fetchEntries(user.id);
      if (check.status === 'ate') showToast(t.adherence.clearedAte, 'info');
    } catch (error) {
      console.error('Error clearing meal check:', error);
      showToast(t.adherence.error, 'error');
    } finally {
      setCheckingMeal(null);
    }
  };
  const dayKcal = itemsCalories(dayItems, byId);
  const dayHasOptions = dayItems.some((i) => i.option_group !== null);

  // O paciente pede troca só em planos feitos pelo nutricionista (no próprio plano ele edita direto).
  const canRequestSwap = mode === 'client' && plan.created_by !== user?.id;

  const itemLabel = (item: MealPlanItem) => {
    if (item.food_id) return `${item.food?.name ?? ''} — ${item.measure_label ?? `${item.grams} g`}`;
    const recipe = item.recipe_id ? byId.get(item.recipe_id) : undefined;
    return `${recipe?.title ?? ''} — ${fmtNum(item.servings)} ${t.plan.servingsShort}`;
  };

  const swapControl = (item: MealPlanItem) => {
    if (!canRequestSwap) return null;
    if (pendingFor(swaps, plan.id, item)) {
      return (
        <span className="flex-shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
          {t.swaps.pendingBadge}
        </span>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setSwapping({ item, label: itemLabel(item) })}
        className="tap-target inline-flex flex-shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        {/* Com o texto sempre à vista: só o ícone passava despercebido no celular. */}
        <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
        {t.swaps.swapButton}
      </button>
    );
  };

  const itemActions = (item: MealPlanItem) => swapControl(item);

  return (
    <div className="space-y-5">
      {/* Sem dica de lista de compras aqui (frente 3): o botão "Lista de compras da semana" fica logo abaixo. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {views.length > 1 ? (
            <select
              value={view.id}
              onChange={(e) => setSelectedId(e.target.value)}
              className="max-w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-base font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              aria-label={t.plan.choosePlan}
            >
              {views.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                  {mode === 'client' && p.active ? ` · ${t.plan.inUse}` : ''}
                </option>
              ))}
            </select>
          ) : (
            <h3 className="font-display text-xl text-slate-900 dark:text-white">{plan.title}</h3>
          )}
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {plan.created_by === user?.id ? t.plan.byYou : t.plan.byNutritionist.replace('{name}', plan.authorName ?? '')}
            {' • '}
            {t.plan.versionSince.replace('{n}', String(shownVersion?.number ?? 1)).replace('{date}', shortDate(shownVersion?.validFrom ?? today))}
            {mode === 'client' && view.active && views.length > 1 && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                {t.plan.inUse}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {mode === 'client' && (
            <button
              type="button"
              onClick={addWeekToShopping}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/50 dark:bg-emerald-900/20 dark:text-emerald-300"
            >
              <ShoppingCart className="h-4 w-4" />
              {t.plan.shoppingWeek}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPrinting(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            title={t.plan.pdfTitle}
          >
            <FileDown className="h-4 w-4" />
            {t.plan.pdf}
          </button>
          {mode === 'client' && !view.active && (
            <button
              type="button"
              onClick={useThisPlan}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              {t.plan.useThisPlan}
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={editDraft}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Pencil className="h-4 w-4" />
              {t.plan.edit}
            </button>
          )}
          {!followsNutritionist && (
            <button
              type="button"
              onClick={() => setEditing({ plan: null, generated: false })}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              {t.plan.newPlan}
            </button>
          )}
          {/* Só quem fez o plano apaga (o paciente não apaga o plano do nutricionista). */}
          {canEdit && (
            <button
              type="button"
              onClick={remove}
              className="tap-target rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/20"
              aria-label={t.plan.delete}
              title={t.plan.delete}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {view.next && (
        <p className="rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:border-sky-900/40 dark:bg-sky-900/10 dark:text-sky-200">
          {t.plan.nextVersion.replace('{n}', String(view.next.number)).replace('{date}', shortDate(view.next.validFrom))}
        </p>
      )}
      {canEdit && view.hasUnpublished && view.createdBy !== view.clientId && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800/50 dark:bg-amber-900/10">
          <p className="text-sm text-amber-900 dark:text-amber-200">{t.plan.unpublishedChanges}</p>
          <button type="button" onClick={publish} disabled={publishing} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
            <Send className="h-4 w-4" />
            {t.plan.publish}
          </button>
        </div>
      )}

      {plan.notes && (
        // Orientação do plano como citação (antes, mais uma caixa colorida no topo).
        <p className="border-l-4 border-accent pl-3 text-sm text-slate-700 dark:text-slate-200">
          {plan.notes}
        </p>
      )}

      <div className="scroll-fade-x -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {t.plan.days.map((label, d) => (
          <button
            key={label}
            type="button"
            ref={d === day ? activeDayRef : undefined}
            onClick={() => setDay(d)}
            aria-pressed={d === day}
            className={cn(
              'min-h-[44px] min-w-[56px] flex-shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors',
              d === day
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            )}
          >
            {d === todayIndex ? t.plan.today : label}
          </button>
        ))}
      </div>

      <div className="flex items-baseline justify-between">
        {/* Com a data: dias depois de hoje na faixa são os da semana passada (o diário só aceita passado). */}
        <p className="text-sm font-semibold text-slate-900 dark:text-white">
          {t.plan.daysLong[day]}
          {mode === 'client' && (
            <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
              {new Date(`${dayDate}T12:00:00`).toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit' })}
              {day > todayIndex && ` · ${t.plan.lastWeek}`}
            </span>
          )}
        </p>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {t.plan.dayTotal}: <span className="font-semibold text-slate-900 dark:text-white">{Math.round(dayKcal)} kcal</span>
        </p>
      </div>
      {dayHasOptions && <p className="-mt-3 text-xs text-slate-500 dark:text-slate-400">{t.plan.firstOptionNote}</p>}

      {/* `key` com o dia: ao trocar de dia, as refeições novas esmaecem (frente 4). */}
      <div key={day} className="nc-fade-in grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Os blocos na ordem prescrita, com o nome escrito pelo profissional; bloco sem itens no dia não aparece. */}
        {dayMeals.map((meal) => {
          const blockItems = mealItems(dayItems, meal.id, day);
          const time = mealTimeOn(meal, day);
          const guidance = mealGuidanceOn(meal, day);
          const check = checks.find((c) => c.plan_id === plan.id && c.check_date === dayDate && c.meal_id === meal.id);
          return (
            <div
              key={meal.id}
              id={`refeicao-${meal.id}`}
              tabIndex={-1}
              className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="mb-3">
                <p className="flex items-baseline justify-between gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <span className="min-w-0 break-words">{meal.name}</span>
                  {time && (
                    <span className="inline-flex flex-shrink-0 items-center gap-1 font-medium normal-case">
                      <Clock className="h-3 w-3" />
                      {time}
                    </span>
                  )}
                </p>
                {guidance && <p className="mt-1 whitespace-pre-line text-xs text-slate-500 dark:text-slate-400">{guidance}</p>}
              </div>
              <div className="space-y-3">
                {mealBlocks(blockItems).map((block, blockIndex) => {
                  if (block.kind === 'single') {
                    const key = `${meal.id}-${blockIndex}`;
                    return <PlanItemRow key={key} item={block.item} recipesById={byId} actions={itemActions(block.item)} />;
                  }
                  // Lista de substituição: o paciente escolhe uma das opções e registra a que comeu.
                  return (
                    <div key={`${meal.id}-g${block.group}`} className="space-y-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/50 p-3 dark:border-amber-700/50 dark:bg-amber-900/10">
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                        <ListChecks className="h-3.5 w-3.5" />
                        {t.plan.chooseOne}
                      </p>
                      {block.items.map((item, index) => {
                        const key = `${meal.id}-g${block.group}-${index}`;
                        return (
                          <div key={key}>
                            {index > 0 && <p className="pb-1 text-center text-xs font-semibold uppercase text-amber-600 dark:text-amber-400">{t.plan.or}</p>}
                            <PlanItemRow item={item} recipesById={byId} actions={itemActions(item)} />
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              {mode === 'client' && (
                <MealCheckBar
                  key={`${dayDate}-${meal.id}`}
                  items={blockItems}
                  check={check}
                  busy={checkingMeal === meal.id}
                  itemName={itemName}
                  onSave={(status, eaten, note) => saveMealCheck(meal, status, eaten, note)}
                  onClear={() => {
                    if (check) clearMealCheck(check);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {mode === 'client' && <SwapRequestsList clientId={clientId} role="client" refreshKey={swapsKey} onCanceled={() => setSwapsKey((k) => k + 1)} />}

      {printing && (
        <PlanPrintView
          plan={plan}
          recipesById={byId}
          patientName={patientName ?? (mode === 'client' ? user?.name ?? '' : '')}
          onDone={stopPrinting}
        />
      )}

      {swapping && (
        <SwapRequestDialog
          planId={plan.id}
          item={swapping.item}
          itemLabel={swapping.label}
          onClose={() => setSwapping(null)}
          onSent={() => {
            setSwapping(null);
            setSwapsKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
