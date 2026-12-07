import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/auth';
import { useHealthProfileStore } from '../store/health-profile';
import { useNotificationsStore } from '../store/notifications';
import { useToday } from './useToday';
import { buildNextActions, type NextActionsInput, type NextActionsResult } from '../lib/next-actions';
import { mealItems, mealsOnDay, mealTimeOn } from '../lib/plan-meals';
import { canAnswer, listMyCheckins } from '../services/checkins';
import { listMyAnamneses } from '../services/anamnesis';
import { listMyNutritionists, planDayOf } from '../services/care';
import { hasPendingFirstVisit } from '../services/availability';
import { listPlanViews, versionAsPlan } from '../services/plans';
import { listChecks } from '../services/adherence';
import { listAppointments } from '../services/appointments';
import { awaitingClient } from '../services/reschedule';
import { useSettingsStore } from '../store/settings';

type Loaded = Omit<NextActionsInput, 'nowTime' | 'missingHealth' | 'notifications'>;

/** Valor da fonte ou null se ela falhou (cada fonte falha sozinha; o resto da lista continua). */
const settle = async <T,>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch (error) {
    console.error('Next actions source failed:', error);
    return null;
  }
};

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * Próximas ações do Meu dia. Recarrega ao voltar para a aba (concluiu em outra aba: a ação some) e
 * quando chega um aviso novo. `result` é null enquanto carrega pela primeira vez.
 */
export function useNextActions() {
  const user = useAuthStore((s) => s.user);
  const today = useToday();
  const health = useHealthProfileStore((s) => s.profile);
  const healthLoaded = useHealthProfileStore((s) => s.loaded);
  const healthFailed = useHealthProfileStore((s) => s.loadError);
  const notifications = useNotificationsStore((s) => s.items);
  const locale = useSettingsStore((s) => (s.language === 'pt' ? 'pt-BR' : 'en-US'));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const newestNotification = notifications[0]?.id ?? '';

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const userId = user.id;
    const todayIndex = planDayOf(new Date(`${today}T12:00:00`));

    const plan = async (): Promise<NextActionsInput['plan']> => {
      const views = await listPlanViews(userId);
      const view = views.find((v) => v.active && v.current) ?? null;
      if (!view?.current) return 'none';
      const current = versionAsPlan(view, view.current);
      const checks = await listChecks(userId, today);
      const meals = mealsOnDay(current.meals, todayIndex)
        .filter((m) => mealItems(current.items, m.id, todayIndex).length > 0)
        .map((m) => ({ id: m.id, name: m.name, time: mealTimeOn(m, todayIndex)?.slice(0, 5) ?? null }));
      return {
        meals,
        checkedMealIds: checks.filter((c) => c.plan_id === view.id && c.check_date === today).map((c) => c.meal_id ?? ''),
      };
    };

    const diary = async () => {
      const { data, error } = await supabase
        .from('nutrition_log_entries')
        .select('entry_date')
        .eq('user_id', userId)
        .order('entry_date', { ascending: false })
        .limit(1);
      if (error) throw error;
      const last = data?.[0]?.entry_date ?? null;
      return { any: last !== null, today: last !== null && last >= today };
    };

    const proposals = async () => {
      const list = await listAppointments({ onlyScheduled: true });
      // Pedido sem carregar (undefined): fonte indisponível, não "nada pendente".
      if (list.some((a) => a.request === undefined)) throw new Error('reschedule requests unavailable');
      return list
        .filter((a) => a.client_id === userId && awaitingClient(a.request))
        .map((a) => {
          const iso = a.request!.proposed_starts_at!;
          const d = new Date(iso);
          return {
            id: a.request!.id,
            date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
            whenLabel: d.toLocaleString(locale, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
            nutritionistName: a.nutritionistName || null,
          };
        });
    };

    Promise.all([
      settle(proposals()),
      settle(listMyCheckins(userId)),
      settle(listMyAnamneses(userId)),
      settle(listMyNutritionists(userId)),
      settle(plan()),
      settle(diary()),
      settle(hasPendingFirstVisit(userId)),
    ]).then(([proposalList, checkins, anamneses, links, planToday, diaryState, firstVisitPending]) => {
      if (cancelled) return;
      setLoaded({
        proposals: proposalList,
        checkins: checkins?.map((c) => ({
          id: c.id, status: c.status, period_end: c.period_end, open: canAnswer(c), nutritionistName: c.nutritionist?.full_name ?? null,
        })) ?? null,
        anamneses: anamneses?.map((a) => ({
          id: a.id, status: a.status, nutritionist_id: a.nutritionist_id, nutritionistName: a.nutritionist?.full_name ?? null,
        })) ?? null,
        activeNutritionists: links?.map((l) => l.person.id) ?? null,
        // Sem a resposta, segue como antes (a ação de conectar continua aparecendo).
        firstVisitPending: firstVisitPending ?? false,
        plan: planToday,
        diary: diaryState,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [user, today, attempt, newestNotification, locale]);

  // Voltou para esta aba (pode ter concluído algo em outra): recarrega.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  let result: NextActionsResult | null = null;
  if (loaded && (healthLoaded || healthFailed)) {
    const missingHealth = healthFailed
      ? null
      : ([
          !health.height_cm && 'height',
          !health.weight_kg && 'weight',
          !health.goal && 'goal',
          !health.activity_level && 'activity',
        ].filter(Boolean) as NonNullable<NextActionsInput['missingHealth']>);
    result = buildNextActions({ ...loaded, nowTime: hhmm(new Date()), missingHealth, notifications });
  }
  return { result, reload };
}
