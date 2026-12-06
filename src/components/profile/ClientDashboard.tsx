import { useEffect, useMemo, useState } from 'react';
import { isGoalReached, readCelebrations, writeCelebrations } from '../../lib/celebrations';
import { Link } from 'react-router-dom';
import { Scale, Crown, Bot, Stethoscope, UtensilsCrossed, Heart, ShoppingCart } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useFavoriteRecipes } from '../../hooks/useFavoriteRecipes';
import { useNutritionGoalsStore } from '../../store/nutrition-goals';
import { toISODate, sumEntries, useNutritionTrackingStore } from '../../store/nutrition-tracking';
import { useToday } from '../../hooks/useToday';
import { useHealthProfileStore } from '../../store/health-profile';
import { useTranslation } from '../../hooks/useTranslation';
import { bmi } from '../../lib/nutrition-calculator';
import { useOwnPremium } from '../../store/premium';
import { DashboardHero, ProgressRing } from './DashboardHero';
import { useGreeting } from '../../hooks/useGreeting';
import { firstNameOf } from '../../lib/format';
import { MyNutritionistCard } from '../care/MyNutritionistCard';
import { WeeklyReport } from './WeeklyReport';
import { UpcomingAppointments } from '../care/Appointments';
import { BookAppointment } from '../care/Booking';
import { ProgressPanel } from './ProgressPanel';
import { SelfReportCard } from './SelfReportCard';
import { NextActions } from './NextActions';
import { appLocale } from '../../lib/format';
import { StartHere } from './StartHere';

export function ClientDashboard() {
  const { user } = useAuthStore();
  const { recipes: favoriteRecipesList } = useFavoriteRecipes();
  const { goals, activeGoals, setBy, loaded: goalsLoaded } = useNutritionGoalsStore();
  const { entries } = useNutritionTrackingStore();
  const { profile: health } = useHealthProfileStore();
  const t = useTranslation();
  const greeting = useGreeting();
  // Premium pago ou liberado pelo servidor (ex.: demonstração): nos dois casos, sem convite a assinar.
  const isPremiumUser = useOwnPremium();
  const today = useToday();
  const todayTotals = useMemo(() => sumEntries(entries.filter((e) => e.date === today)), [entries, today]);
  const daysLogged30 = useMemo(() => {
    const since = new Date(`${today}T12:00:00`);
    since.setDate(since.getDate() - 29);
    const min = toISODate(since);
    return new Set(entries.filter((e) => e.date >= min).map((e) => e.date)).size;
  }, [entries, today]);

  // Meta do dia batida (90% a 110%): o anel comemora uma vez por dia e por usuário (frente 4).
  // Sem timer: o brilho termina invisível sozinho, e o texto "batida" fica enquanto a meta vale.
  const goalReached = isGoalReached(todayTotals.calories, goals.calories);
  const userId = user?.id;
  const [celebrating, setCelebrating] = useState(false);
  useEffect(() => {
    // Só com a meta real carregada: antes dela vale a meta padrão (2000 kcal), e comemorar com ela
    // gastaria a comemoração do dia com um número que não é o do paciente.
    if (!goalsLoaded || !goalReached || !userId) return;
    if (readCelebrations(userId).goalDay === today) return;
    writeCelebrations(userId, { goalDay: today });
    setCelebrating(true);
  }, [goalsLoaded, goalReached, userId, today]);

  if (!user || user.type !== 'Client') return null;

  const currentBmi = health.height_cm && health.weight_kg ? bmi(health.height_cm, health.weight_kg) : null;
  const goalLabels = t.profile.nutritionGoalsnames;
  const categoryLabel = (key: string) => t.categories[key as keyof typeof t.categories] ?? key;
  const caloriePct = goals.calories > 0 ? Math.round((todayTotals.calories / goals.calories) * 100) : 0;
  const kcalLeft = Math.round(goals.calories - todayTotals.calories);
  const firstName = firstNameOf(user.name, t.recipe.authorFallbackName);

  return (
    <div className="space-y-6">
      <DashboardHero
        title={`${greeting}, ${firstName}!`}
        subtitle={t.profileUi.todayHint}
        aside={
          <ProgressRing value={todayTotals.calories} max={goals.calories} celebrate={celebrating}>
            <span className="text-xl font-bold leading-none">{Math.round(todayTotals.calories)}</span>
            <span className="mt-0.5 text-[10px] uppercase tracking-wide text-emerald-50">kcal</span>
          </ProgressRing>
        }
        stats={[
          // O anel já mostra as kcal de hoje: aqui, quanto falta (ou passou) e a % da meta.
          {
            label: goals.calories <= 0 ? t.profileUi.caloriesToday : kcalLeft >= 0 ? t.profileUi.kcalLeftLabel : t.profileUi.kcalOverLabel,
            value: goals.calories > 0 ? `${Math.abs(kcalLeft).toLocaleString(appLocale())} kcal` : '—',
            hint: goals.calories <= 0
              ? t.profileUi.noGoal
              : goalReached
                ? t.profileUi.goalReachedToday
                : t.profileUi.pctOfGoal.replace('{pct}', String(caloriePct)),
          },
          {
            label: t.health.currentWeight,
            value: health.weight_kg ? `${health.weight_kg} kg` : '—',
            hint: currentBmi ? `${t.health.bmi}: ${currentBmi}` : t.health.notInformed,
          },
          {
            label: t.profileUi.daysLogged,
            value: `${daysLogged30}/30`,
            hint: t.profileUi.last30Days,
          },
        ]}
        actions={[
          // Plano e receitas já estão na barra de navegação: aqui ficam as ações e o resto.
          { to: '/perfil?tab=nutrition&adicionar=1', label: t.profileUi.logMeal, icon: UtensilsCrossed },
          { to: '/perfil?tab=health&peso=1', label: t.profileUi.logWeight, icon: Scale },
          { to: '/perfil?tab=shopping', label: t.profileUi.shopping, icon: ShoppingCart },
          { to: '/perfil?tab=favorites', label: t.profile.favorites, icon: Heart },
        ]}
      />

      {/* Anúncio único para leitor de tela quando a meta é batida agora. */}
      <p className="sr-only" aria-live="polite">{celebrating && goalReached ? t.profileUi.goalReachedToday : ''}</p>

      {/* O que fazer agora (check-in, pedidos do nutricionista, rotina) vem antes da lista de descoberta. */}
      <NextActions userId={user.id} />
      <StartHere role="client" />

      {/* Logo no topo: quem ainda não tem nutricionista vê onde pôr o código do convite. */}
      <MyNutritionistCard />

      <UpcomingAppointments />

      {/* Pedir consulta num horário livre (só com nutricionista que aceita pedidos). */}
      <BookAppointment />

      {/* Progresso do dia */}
      {activeGoals.length > 0 && (
        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-xl text-slate-900 dark:text-white">
                {t.profile.todayProgress}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t.profile.todayResets}</p>
              {setBy && (
                <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <Stethoscope className="h-3.5 w-3.5" />
                  {t.care.setBy}
                </p>
              )}
            </div>
            <Link
              to="/perfil?tab=nutrition"
              className="whitespace-nowrap text-sm font-medium text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              {t.profile.viewDiaryAndGoals}
            </Link>
          </div>

          {/* Uma linha por meta: nome, quanto já foi e a barra (vermelha se passou de 110%). */}
          <ul className="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
            {(['calories', 'protein', 'carbs', 'fat', 'fiber'] as const).map((key) => {
              if (!activeGoals.includes(key)) return null;
              const goal = goals[key] ?? 0;
              const value = todayTotals[key] ?? 0;
              const pct = goal > 0 ? value / goal : 0;
              const unit = key === 'calories' ? 'kcal' : 'g';
              return (
                <li key={key}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-semibold text-slate-900 dark:text-white">{goalLabels[key]}</span>
                    <span className="text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-900 dark:text-white">{value.toFixed(0)}</span> / {goal.toFixed(0)} {unit}
                      <span className={`ml-2 text-xs font-semibold ${pct > 1.1 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {Math.round(pct * 100)}%
                      </span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-[width,background-color] duration-500 ease-out-expo motion-reduce:transition-none ${pct > 1.1 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.min(100, Math.round(pct * 100))}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ProgressPanel />

      <WeeklyReport />

      <SelfReportCard />

      {!isPremiumUser && (
        <Link
          to="/mentoria-ia"
          className="flex items-center gap-4 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 p-4 transition hover:from-amber-100 dark:border-amber-800/40 dark:from-amber-900/20 dark:to-orange-900/20"
        >
          <Bot className="h-6 w-6 flex-shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">{t.profile.premiumCtaTitle}</p>
            <p className="text-sm text-amber-800/80 dark:text-amber-300/80">{t.profile.premiumCtaDescription}</p>
          </div>
          <Crown className="h-5 w-5 text-amber-500" />
        </Link>
      )}

      {/* Favoritos recentes */}
      {favoriteRecipesList.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              {t.profile.recentFavorites}
            </h3>
            <Link
              to="/perfil?tab=favorites"
              className="text-sm font-medium text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
            >
              {t.profile.viewAll}
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {favoriteRecipesList.slice(0, 3).map((recipe) => (
              <Link
                key={recipe.id}
                to={`/receita/${recipe.id}`}
                className="flex items-center gap-4 rounded-xl border border-slate-100 bg-white p-4 shadow-sm transition hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-900/60"
              >
                <img
                  src={recipe.image}
                  alt=""
                  className="h-16 w-16 flex-shrink-0 rounded-lg object-cover bg-gray-100 dark:bg-gray-700"
                  loading="lazy"
                  onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                />
                <div className="min-w-0">
                  <h4 className="truncate text-sm font-medium text-slate-900 dark:text-slate-50">{recipe.title}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{categoryLabel(recipe.category)}</p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    {recipe.rating > 0 && <span>★ {recipe.rating.toFixed(1)}</span>}
                    <span>{recipe.prepTime} min</span>
                    <span>{Math.round(recipe.nutritionFacts.calories)} kcal</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
