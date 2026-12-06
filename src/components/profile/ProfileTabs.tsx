import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { lazyNamed } from '../../lib/stale-build';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutDashboard, NotebookPen, HeartPulse, Heart, Settings, BookOpen, Briefcase, Users, CalendarRange, CalendarClock, ShoppingCart, Carrot, MessageCircle, Plus, Library } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { usePremiumStore } from '../../store/premium';
import { useRecipesStore } from '../../store/recipes';
import { useFavoriteRecipes } from '../../hooks/useFavoriteRecipes';
import { RecipeCard } from '../RecipeCard';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { useNutritionGoalsStore } from '../../store/nutrition-goals';
import { useHealthProfileStore } from '../../store/health-profile';
import { useTranslation } from '../../hooks/useTranslation';
import { cn } from '../../lib/utils';
import { SMOOTH, tabContent } from '../../lib/motion';
import { sectionOfTab, tabsFor, type TabKey } from '../../lib/app-sections';
import { useAppRole } from '../../hooks/useAppNav';

// Cada aba é carregada só quando aberta: o celular baixa menos código ao entrar no perfil.

const NutritionGoalsForm = lazyNamed(() => import('../nutrition/NutritionGoalsForm'), 'NutritionGoalsForm');
const ActiveGoalsSelector = lazyNamed(() => import('../nutrition/ActiveGoalsSelector'), 'ActiveGoalsSelector');
const NutritionDiary = lazyNamed(() => import('../nutrition/NutritionDiary'), 'NutritionDiary');
const EditProfessionalProfile = lazyNamed(() => import('./EditProfessionalProfile'), 'EditProfessionalProfile');
const AIAssistantSettings = lazyNamed(() => import('./AIAssistantSettings'), 'AIAssistantSettings');
const AgendaView = lazyNamed(() => import('../care/Agenda'), 'AgendaView');
const ClientDashboard = lazyNamed(() => import('./ClientDashboard'), 'ClientDashboard');
const NutritionistDashboard = lazyNamed(() => import('./NutritionistDashboard'), 'NutritionistDashboard');
const ProfileStrengthCard = lazyNamed(() => import('./NutritionistInsights'), 'ProfileStrengthCard');
const RecipeFeedback = lazyNamed(() => import('./NutritionistInsights'), 'RecipeFeedback');
const HealthProfileForm = lazyNamed(() => import('./HealthProfileForm'), 'HealthProfileForm');
const AccountSettings = lazyNamed(() => import('./AccountSettings'), 'AccountSettings');
const PatientsPanel = lazyNamed(() => import('../care/PatientsPanel'), 'PatientsPanel');
const ShoppingListPanel = lazyNamed(() => import('../plans/ShoppingListPanel'), 'ShoppingListPanel');
const MyFoodsPanel = lazyNamed(() => import('../foods/MyFoodsPanel'), 'MyFoodsPanel');
const MessagesPanel = lazyNamed(() => import('../care/MessagesPanel'), 'MessagesPanel');
const NutritionistInbox = lazyNamed(() => import('../care/NutritionistInbox'), 'NutritionistInbox');
const CreateRecipeForm = lazyNamed(() => import('../CreateRecipeForm'), 'CreateRecipeForm');
const PlansSection = lazyNamed(() => import('../plans/PlansSection'), 'PlansSection');

const ICONS: Record<TabKey, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  plan: CalendarRange,
  nutrition: NotebookPen,
  shopping: ShoppingCart,
  messages: MessageCircle,
  patients: Users,
  health: HeartPulse,
  recipes: BookOpen,
  foods: Carrot,
  professional: Briefcase,
  agenda: CalendarClock,
  favorites: Heart,
  account: Settings,
};

/** Largura máxima do esmaecimento nas bordas da faixa de abas. */
const FADE_PX = 44;

export function ProfileTabs() {
  const { user } = useAuthStore();
  const userRecipes = useRecipesStore((s) => s.mine);
  const { recipes: userFavorites } = useFavoriteRecipes();
  const nutritionGoals = useNutritionGoalsStore((s) => s.goals);
  const health = useHealthProfileStore((s) => s.profile);
  const t = useTranslation();
  // A aba fica na URL (?tab=...): links do painel e o botão voltar funcionam.
  const [searchParams, setSearchParams] = useSearchParams();

  const isNutritionist = user?.type === 'Nutritionist';
  const role = useAppRole();
  const tabs = tabsFor(role);
  const requested = searchParams.get('tab') as TabKey | null;
  const activeTab: TabKey = requested && tabs.includes(requested) ? requested : tabs[0];
  // A navegação principal escolhe a seção; aqui ficam só as abas dentro dela.
  const section = sectionOfTab(role, activeTab);
  const activeItem = section.items.find((i) => i.tabs.includes(activeTab)) ?? section.items[0];
  const [creatingRecipe, setCreatingRecipe] = useState(false);
  // Atalho "Nova receita" do painel (?nova=1): abre o formulário e tira o parâmetro da URL.
  // Visitante da demonstração não publica receitas (o banco recusa).
  const isVisitor = usePremiumStore((s) => s.isVisitor);
  const wantsNewRecipe = isNutritionist && !isVisitor && searchParams.has('nova');
  useEffect(() => {
    if (!wantsNewRecipe) return;
    setCreatingRecipe(true);
    const next = new URLSearchParams(searchParams);
    next.delete('nova');
    setSearchParams(next, { replace: true });
  }, [wantsNewRecipe, searchParams, setSearchParams]);

  // Faixa de abas que rola para o lado: as bordas esmaecem para mostrar que há mais abas.
  // O esmaecimento cresce junto com o que falta rolar, então aparece e some aos poucos.
  const stripRef = useRef<HTMLDivElement>(null);
  const updateEdges = useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const left = Math.min(el.scrollLeft, FADE_PX);
    const right = Math.min(Math.max(el.scrollWidth - el.clientWidth - el.scrollLeft, 0), FADE_PX);
    el.style.setProperty('--fade-l', `${left}px`);
    el.style.setProperty('--fade-r', `${right}px`);
  }, []);
  useEffect(() => {
    updateEdges();
    window.addEventListener('resize', updateEdges);
    return () => window.removeEventListener('resize', updateEdges);
  }, [updateEdges, section.key]);
  // A aba aberta (por link ou pelo botão voltar) sempre fica à vista.
  useEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [activeTab]);

  const selectTab = (tab: TabKey) => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'overview') next.delete('tab');
    else next.set('tab', tab);
    setSearchParams(next);
  };


  // Tela vazia: o texto e, quando houver, o próximo passo.
  const empty = (text: string, action?: { label: string; to: string }) => (
    <div className="col-span-full rounded-2xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
      <p>{text}</p>
      {action && (
        <Link to={action.to} className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30">
          {action.label}
        </Link>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {section.items.length > 1 ? (
        <div className="-mx-4 sm:mx-0">
          <div ref={stripRef} onScroll={updateEdges} className="scroll-fade-x overflow-x-auto px-4 sm:px-0">
            {/* As abas trocam o endereço (?tab=): são navegação, não um widget de abas. */}
            <nav aria-label={t.profile.tabs[activeTab]} className="inline-flex min-w-max gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
              {section.items.map((item) => {
                const Icon = item.key === 'content' ? Library : ICONS[item.tabs[0]];
                const active = item === activeItem;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => selectTab(item.tabs[0])}
                    className={cn(
                      'relative inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors duration-200',
                      active
                        ? 'text-white'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    )}
                  >
                    {/* A pílula verde desliza da aba anterior para a nova. */}
                    {active && (
                      <motion.span
                        layoutId="profile-tab-pill"
                        className="absolute inset-0 rounded-lg bg-emerald-600 shadow-sm"
                        transition={SMOOTH}
                      />
                    )}
                    <Icon className="relative h-4 w-4" />
                    <span className="relative">{item.key === 'content' ? t.profileUi.content : t.profile.tabs[item.tabs[0]]}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      ) : (
        // Seção de uma aba só: um título no lugar da faixa (o Início já tem a saudação).
        // Pacientes já tem o próprio cabeçalho (com o botão de convite).
        activeTab !== 'overview' && activeTab !== 'patients' && (
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{t.profile.tabs[activeTab]}</h1>
        )
      )}
      {/* Título da tela para leitores de tela quando não há um h1 visível. */}
      {(section.items.length > 1 || activeTab === 'overview' || activeTab === 'patients') && (
        <h1 className="sr-only">{t.profile.tabs[activeTab]}</h1>
      )}

      {/* Conteúdo do nutricionista: receitas, alimentos e favoritos num seletor só. */}
      {activeItem.tabs.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800">
            {activeItem.tabs.map((tab) => (
              <button
                key={tab}
                type="button"
                aria-current={tab === activeTab ? 'page' : undefined}
                onClick={() => selectTab(tab)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                  tab === activeTab
                    ? 'bg-white text-emerald-700 shadow-sm dark:bg-slate-700 dark:text-emerald-300'
                    : 'text-slate-600 dark:text-slate-300'
                )}
              >
                {t.profile.tabs[tab]}
              </button>
            ))}
          </div>
          {/* Sem receitas, o botão fica só no aviso de lista vazia. */}
          {activeTab === 'recipes' && userRecipes.length > 0 && !isVisitor && (
            <button
              type="button"
              onClick={() => setCreatingRecipe(true)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              {t.profileUi.newRecipe}
            </button>
          )}
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={activeTab}
        variants={tabContent}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <Suspense
          fallback={
            <div className="flex justify-center py-12">
              <LoadingSpinner />
            </div>
          }
        >
        {activeTab === 'overview' && (isNutritionist ? <NutritionistDashboard /> : <ClientDashboard />)}

        {activeTab === 'nutrition' && (
          // Metas num bloco compacto (resumo + metas para acompanhar): em cima no celular, coluna estreita
          // à direita no computador; o diário fica com o espaço maior.
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
            <section className="surface divide-y divide-slate-200/70 p-5 dark:divide-slate-700/60 lg:order-2 [&>*+*]:pt-4 [&>*:not(:last-child)]:pb-4">
              <NutritionGoalsForm />
              <ActiveGoalsSelector />
            </section>
            <div className="min-w-0 lg:order-1">
              <NutritionDiary />
            </div>
          </div>
        )}

        {activeTab === 'health' && <HealthProfileForm />}

        {activeTab === 'plan' && user && (
          <PlansSection
            clientId={user.id}
            mode="client"
            goals={nutritionGoals}
            allergies={health.allergies}
            preferences={health.dietary_preferences}
          />
        )}

        {activeTab === 'shopping' && <ShoppingListPanel />}

        {activeTab === 'messages' && (isNutritionist ? <NutritionistInbox /> : <MessagesPanel />)}

        {activeTab === 'patients' && <PatientsPanel />}

        {activeTab === 'foods' && <MyFoodsPanel />}

        {activeTab === 'recipes' && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {userRecipes.map((recipe) => (
              <RecipeCard key={recipe.id} recipe={recipe} />
            ))}
            {userRecipes.length === 0 && (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-200 py-10 text-center dark:border-slate-700">
                <p className="text-sm text-slate-500 dark:text-slate-400">{t.profile.noRecipesYet}</p>
                {!isVisitor && (
                <button
                  type="button"
                  onClick={() => setCreatingRecipe(true)}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" />
                  {t.profileUi.newRecipe}
                </button>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'recipes' && isNutritionist && (
          <div className="mt-8">
            <RecipeFeedback />
          </div>
        )}

        {activeTab === 'professional' && (
          <div className="mb-6 max-w-4xl">
            <ProfileStrengthCard />
          </div>
        )}
        {activeTab === 'professional' && (
          <div className="max-w-4xl rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-6">
              <h2 className="mb-2 text-2xl font-bold text-gray-900 dark:text-white">{t.nutritionists.editProfile.title}</h2>
              <p className="text-gray-600 dark:text-gray-400">{t.nutritionists.editProfile.subtitle}</p>
            </div>
            <EditProfessionalProfile />
          </div>
        )}
        {activeTab === 'professional' && (
          <div className="mt-6">
            <AIAssistantSettings />
          </div>
        )}
        {activeTab === 'agenda' && isNutritionist && (
          <div className="max-w-6xl">
            <AgendaView />
          </div>
        )}

        {activeTab === 'favorites' && (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {userFavorites.map((recipe) => (
              <RecipeCard key={recipe.id} recipe={recipe} />
            ))}
            {userFavorites.length === 0 && empty(t.profile.noFavorites, { label: t.emptyActions.seeRecipes, to: '/' })}
          </div>
        )}

        {activeTab === 'account' && <AccountSettings />}
        </Suspense>
      </motion.div>
      </AnimatePresence>

      {creatingRecipe && (
        <Suspense fallback={null}>
          <CreateRecipeForm isOpen onClose={() => setCreatingRecipe(false)} />
        </Suspense>
      )}
    </div>
  );
}
