import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { blockedTerms } from '../../../supabase/functions/_shared/recipe-search';
import { ArrowLeft, Crown, FileText, HeartPulse, Loader2, Save, Sparkles, Target, UserMinus, Utensils, CalendarRange, CalendarClock, ClipboardList, NotebookPen, ListChecks, MessageCircle, LayoutDashboard, MoreVertical, X } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useToastStore } from '../../store/toast';
import { useDialog } from '../../hooks/useDialog';
import { useTranslation } from '../../hooks/useTranslation';
import { endLink, getPatientData, patientPendingCounts, setPatientGoals, type CareLink, type PatientData } from '../../services/care';
import { useNotificationSignal } from '../../store/notifications';
import { useEntryAllergens } from '../../hooks/useEntryAllergens';
import { AllergenFlag } from '../common/AllergenFlag';
import { sumEntries, toISODate } from '../../store/nutrition-tracking';
import { DEFAULT_GOALS, GOAL_KEYS, type NutritionGoals } from '../../store/nutrition-goals';
import { ageFromBirthDate, bmi, suggestGoals } from '../../lib/nutrition-calculator';
import { WeightChart } from '../profile/WeightChart';
import { WeeklyCaloriesChart } from '../nutrition/WeeklyCaloriesChart';
import { PlansSection } from '../plans/PlansSection';
import { SwapRequestsList } from '../swaps/SwapRequestsList';
import { AdherencePanel } from './AdherencePanel';
import { ChatThread } from './ChatThread';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { LoadError } from '../common/LoadError';
import { Avatar } from './Avatar';
import { fmtNum, appLocale } from '../../lib/format';
import { confirmDialog } from '../../store/confirm';
import { AppointmentsSection } from './Appointments';
import { AnamnesisReview } from '../anamnesis/AnamnesisReview';
import { CareTimeline } from '../timeline/CareTimeline';
import { CheckinsSection } from '../checkins/CheckinsSection';
import { countCheckinsToReview, hasActiveCheckins } from '../../services/checkins';
import { PatientReportView } from './PatientReportView';
import { usePremiumStore } from '../../store/premium';
import { loadAdherence, type AdherenceResult } from '../../services/adherence';
import { getMyCrnStatus } from '../../services/verification';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cn } from '../../lib/utils';
import { PatientStatusChips, StatusChip, type PatientStatus } from './AttentionPanel';
import { markFeatureUsed } from '../../lib/feature-usage';
import { FeatureTip } from '../common/FeatureTip';

interface PatientDetailProps {
  link: CareLink;
  onBack: () => void;
  /** Abre já com a conversa aberta (link de um aviso de mensagem). */
  openChat?: boolean;
  onEnded: () => void;
  /** O que pede atenção neste paciente: contadores nas abas e selos no topo da ficha. */
  status?: PatientStatus;
}

type DetailTab = 'summary' | 'anamnesis' | 'history' | 'checkins' | 'plan' | 'goals' | 'appointments' | 'messages';
const DETAIL_TABS: DetailTab[] = ['summary', 'anamnesis', 'history', 'checkins', 'plan', 'goals', 'appointments', 'messages'];

const card = 'rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';
const fmt = (n: number, digits = 0) => n.toLocaleString(appLocale(), { maximumFractionDigits: digits });

const NO_STATUS: PatientStatus = { unread: 0, swaps: 0, inactive: false };
const NO_ENTRIES: never[] = [];

export function PatientDetail({ link, onBack, onEnded, openChat = false, status = NO_STATUS }: PatientDetailProps) {
  const { swaps: pendingSwaps, unread } = status;
  const user = useAuthStore((s) => s.user);
  const { showToast } = useToastStore();
  const t = useTranslation();
  const patientId = link.person.id;
  // A parte aberta da ficha fica na URL (?ver=...): o voltar do celular passa por elas.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('ver') as DetailTab | null;
  const tab: DetailTab = requestedTab && DETAIL_TABS.includes(requestedTab) ? requestedTab : openChat ? 'messages' : 'summary';
  const selectTab = (next: DetailTab) => {
    const params = new URLSearchParams(searchParams);
    params.delete('chat');
    if (next === 'summary') params.delete('ver');
    else params.set('ver', next);
    setSearchParams(params);
  };
  const nutritionistPro = usePremiumStore((s) => s.nutritionistPro);
  const navigate = useNavigate();
  const [report, setReport] = useState<{ adherence: AdherenceResult | null; crn: string | null } | null>(null);
  const [preparingReport, setPreparingReport] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Menu ⋯: Esc fecha e o foco volta ao botão (mesmo comportamento das janelas).
  const menuRef = useRef<HTMLDivElement>(null);
  useDialog(menuRef, { onClose: () => setMenuOpen(false), active: menuOpen });
  const closeReport = useCallback(() => setReport(null), []);

  const openReport = async () => {
    if (!nutritionistPro) {
      navigate('/mentoria-ia');
      return;
    }
    if (!user || !data) return;
    setPreparingReport(true);
    try {
      const [adherence, crn] = await Promise.all([
        loadAdherence(patientId, user.id).catch(() => null),
        getMyCrnStatus(user.id).catch(() => null),
      ]);
      markFeatureUsed(user.id, 'report');
      setReport({ adherence, crn: crn?.number ? `CRN-${crn.region} ${crn.number}` : null });
    } finally {
      setPreparingReport(false);
    }
  };

  const [data, setData] = useState<PatientData | null>(null);
  const [failed, setFailed] = useState(false);
  const [goalsForm, setGoalsForm] = useState<NutritionGoals>(DEFAULT_GOALS);
  const [saving, setSaving] = useState(false);
  const [plansKey, setPlansKey] = useState(0);

  const load = useCallback(async () => {
    try {
      setFailed(false);
      const d = await getPatientData(patientId, 30);
      setData(d);
      if (d.goals) {
        const { calories, protein, carbs, fat, fiber } = d.goals;
        setGoalsForm({ calories, protein, carbs, fat, fiber });
      }
    } catch (error) {
      console.error('Error loading patient:', error);
      setFailed(true);
    }
  }, [patientId]);

  useEffect(() => {
    load();
  }, [load]);

  // Check-ins enviados que ainda pedem revisão (o número da aba).
  const [checkinsToReview, setCheckinsToReview] = useState(0);
  // Dica de check-ins só quando estão desligados para este paciente (null = ainda não sabe).
  const [checkinsOn, setCheckinsOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!user) return;
    hasActiveCheckins(patientId, user.id).then(setCheckinsOn).catch(() => setCheckinsOn(null));
  }, [patientId, user]);
  useEffect(() => {
    if (!user) return;
    countCheckinsToReview(patientId, user.id).then(setCheckinsToReview).catch(() => setCheckinsToReview(0));
  }, [patientId, user]);

  // Anamnese para revisar e pedidos de agenda: contados aqui (a lista pode estar velha) e de novo quando
  // chega aviso do paciente ou quando o nutricionista resolve algo nas abas.
  const [pendingLive, setPendingLive] = useState({ anamnesis: status.anamnesis ?? 0, scheduling: status.scheduling ?? 0 });
  const pendingSignal = useNotificationSignal((n) =>
    ['anamnesis_submitted', 'appointment_requested', 'reschedule_requested', 'reschedule_answered'].includes(n.kind),
  );
  const refreshPending = useCallback(() => {
    if (!user) return;
    patientPendingCounts(patientId, user.id)
      .then(setPendingLive)
      .catch((error) => console.error('Error counting patient pending items:', error));
  }, [patientId, user]);
  useEffect(() => {
    refreshPending();
  }, [refreshPending, pendingSignal]);
  const liveStatus: PatientStatus = { ...status, checkins: checkinsToReview, anamnesis: pendingLive.anamnesis, scheduling: pendingLive.scheduling };

  const week = useMemo(() => {
    if (!data) return null;
    const since = new Date();
    since.setDate(since.getDate() - 6);
    const min = toISODate(since);
    const recent = data.entries.filter((e) => e.date >= min);
    const days = new Set(recent.map((e) => e.date)).size;
    const totals = sumEntries(recent);
    const avg = (n: number) => (days ? n / days : 0);
    return {
      days,
      calories: avg(totals.calories),
      protein: avg(totals.protein),
      carbs: avg(totals.carbs),
      fat: avg(totals.fat),
      fiber: avg(totals.fiber),
    };
  }, [data]);

  const dayLabel = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(appLocale(), { weekday: 'long', day: '2-digit', month: '2-digit' });
  // Resumo: um dia escolhido no gráfico troca as médias da semana pelo total daquele dia e filtra
  // os registros. Tocar fora do bloco, no botão ou em Esc volta para os 7 dias.
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const intakeRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!selectedDay) return;
    const onPointer = (e: PointerEvent) => {
      if (intakeRef.current && !intakeRef.current.contains(e.target as Node)) setSelectedDay(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedDay(null);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [selectedDay]);
  const dayView = useMemo(() => {
    if (!data || !selectedDay) return null;
    const entries = data.entries.filter((e) => e.date === selectedDay);
    return { date: selectedDay, entries, totals: sumEntries(entries) };
  }, [data, selectedDay]);

  // Registros que batem com alergia do paciente (selo nos registros recentes).
  const entryAllergens = useEntryAllergens(data?.entries ?? NO_ENTRIES, data?.health?.allergies);

  if (failed && !data) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={onBack} className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
          ← {t.common.back}
        </button>
        <LoadError onRetry={load} />
      </div>
    );
  }

  if (!data || !week) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }

  const h = data.health;
  const age = ageFromBirthDate(h?.birth_date ?? null);
  const currentBmi = h?.height_cm && h?.weight_kg ? bmi(h.height_cm, h.weight_kg) : null;
  const body =
    h?.sex && age && h.height_cm && h.weight_kg && h.activity_level && h.goal
      ? { sex: h.sex, age, heightCm: h.height_cm, weightKg: h.weight_kg, activityLevel: h.activity_level, goal: h.goal }
      : null;
  const goalLabels = t.profile.nutritionGoalsnames;
  // Registros do resumo: os do dia escolhido ou os 12 mais recentes da semana.
  const shownEntries = dayView ? dayView.entries : data.entries.slice(0, 12);

  const end = async () => {
    if (!(await confirmDialog(t.care.endLinkConfirmNutritionist))) return;
    try {
      await endLink(link.id);
      showToast(t.care.linkEnded, 'info');
      onEnded();
    } catch (error) {
      console.error('Error ending link:', error);
      showToast(t.care.errors.unknown, 'error');
    }
  };

  const saveGoals = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await setPatientGoals(patientId, user.id, goalsForm, data.goals?.active_goals?.length ? data.goals.active_goals : GOAL_KEYS);
      showToast(t.care.goalsSaved, 'success');
      load();
    } catch (error) {
      console.error('Error saving patient goals:', error);
      showToast(t.care.errors.unknown, 'error');
    } finally {
      setSaving(false);
    }
  };

  const info = (label: string, value: ReactNode) => (
    <div>
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="text-sm font-semibold text-slate-900 dark:text-white">{value || '—'}</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-200"
      >
        <ArrowLeft className="h-4 w-4" />
        {t.care.back}
      </button>

      <div className="flex items-center gap-3">
        <Avatar name={link.person.full_name} url={link.person.avatar_url} className="h-14 w-14 text-lg" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold text-slate-900 dark:text-white">{link.person.full_name}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t.care.since} {new Date(link.created_at).toLocaleDateString(appLocale())}
          </p>
        </div>
        <button
          type="button"
          onClick={openReport}
          disabled={preparingReport || !data}
          title={t.patientReport.button}
          aria-label={t.patientReport.button}
          className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {preparingReport ? <Loader2 className="h-4 w-4 animate-spin" /> : nutritionistPro ? <FileText className="h-4 w-4" /> : <Crown className="h-4 w-4" />}
          <span className="hidden sm:inline">{t.patientReport.button}</span>
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={t.care.moreActions}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} aria-hidden="true" />
              <div ref={menuRef} role="menu" className="absolute right-0 z-40 mt-2 w-60 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    end();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-900/20"
                >
                  <UserMinus className="h-4 w-4" />
                  {t.care.endLink}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Antes de qualquer aba: por que este paciente pede atenção e o que ele não pode comer. */}
      {(h?.allergies?.length ||
        unread > 0 ||
        pendingSwaps > 0 ||
        checkinsToReview > 0 ||
        pendingLive.anamnesis > 0 ||
        pendingLive.scheduling > 0 ||
        status.inactive ||
        status.lowAdherence != null ||
        status.kcal) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {!!h?.allergies?.length && <StatusChip kind="allergy">{t.care.allergiesAlert.replace('{list}', h.allergies.join(', '))}</StatusChip>}
          <PatientStatusChips status={liveStatus} onOpen={selectTab} />
        </div>
      )}

      {/* Atalhos da ficha: o que o nutricionista faz com mais frequência fica a um toque.
          Até telas largas, 2 linhas de 4 (no celular, ícone sobre o nome): o nome cabe inteiro e nenhuma aba com aviso fica
          escondida (com 8 numa linha os nomes eram cortados). */}
      <div>
        <nav aria-label={t.care.detailTabsLabel} className="grid grid-cols-4 gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800 lg:inline-flex lg:min-w-max">
          {DETAIL_TABS.map((key) => {
            const Icon = { summary: LayoutDashboard, anamnesis: ClipboardList, history: NotebookPen, checkins: ListChecks, plan: CalendarRange, goals: Target, appointments: CalendarClock, messages: MessageCircle }[key];
            const count = {
              plan: pendingSwaps,
              messages: unread,
              checkins: checkinsToReview,
              anamnesis: pendingLive.anamnesis,
              appointments: pendingLive.scheduling,
            }[key as string] ?? 0;
            return (
              <button
                key={key}
                type="button"
                aria-current={tab === key ? 'page' : undefined}
                onClick={() => selectTab(key)}
                className={cn(
                  'relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-0 py-1.5 text-[11px] font-medium transition-colors sm:min-h-0 sm:flex-row sm:gap-1.5 sm:px-3 sm:text-sm',
                  tab === key ? 'bg-white text-emerald-700 shadow-sm dark:bg-slate-700 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-300'
                )}
              >
                <Icon className="h-4 w-4" />
                <span className="max-w-full truncate px-0.5">{t.care.detailTabs[key]}</span>
                {count > 0 && (
                  <span className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-rose-600 px-1 text-center text-[11px] font-bold leading-[18px] text-white sm:static">
                    <span aria-hidden="true">{count > 9 ? '9+' : count}</span>
                    <span className="sr-only">{t.care.pendingCount.replace('{n}', String(count))}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {report && data && user && (
        <PatientReportView
          patientName={link.person.full_name ?? ''}
          data={data}
          adherence={report.adherence}
          nutritionistName={user.name}
          crn={report.crn}
          contact={user.email}
          onDone={closeReport}
        />
      )}

      {tab === 'summary' && (
        <div className="space-y-6">
          {checkinsOn === false && (
            <FeatureTip tip="patient_checkins" text={t.tips.patientCheckins} action={{ label: t.tips.patientCheckinsAction, onClick: () => selectTab('checkins') }} />
          )}
          <section ref={intakeRef} className={card}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                <Utensils className="h-5 w-5 text-amber-500" />
                {dayView ? dayLabel(dayView.date) : t.care.intake7}
              </h3>
              {dayView ? (
                <button
                  type="button"
                  onClick={() => setSelectedDay(null)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  {t.care.showWeek}
                </button>
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {t.care.daysLogged7.replace('{n}', String(week.days))}
                </p>
              )}
            </div>
            <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400" aria-live="polite">
              {dayView ? t.care.dayTotal : t.care.avgPerDay}
            </p>
            <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {GOAL_KEYS.map((key) => {
                const goal = data.goals?.[key] ?? 0;
                const value = dayView ? dayView.totals[key] : week[key];
                const pct = goal ? Math.round((value / goal) * 100) : null;
                return (
                  <div key={key} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{goalLabels[key]}</p>
                    <p className="text-lg font-bold text-slate-900 dark:text-white">
                      {fmt(value, key === 'calories' ? 0 : 1)}
                      <span className="ml-1 text-xs font-medium text-slate-500">{key === 'calories' ? 'kcal' : 'g'}</span>
                    </p>
                    {pct !== null && (
                      <p className={`text-xs font-semibold ${pct > 110 ? 'text-rose-600 dark:text-rose-400' : pct >= 85 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {t.care.pctOfGoal.replace('{pct}', String(pct)).replace('{goal}', `${fmt(goal)} ${key === 'calories' ? 'kcal' : 'g'}`)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <WeeklyCaloriesChart
              entries={data.entries}
              goal={data.goals?.calories ?? DEFAULT_GOALS.calories}
              selectedDate={selectedDay ?? undefined}
              // Tocar de novo no mesmo dia volta para a semana.
              onSelectDate={(d) => setSelectedDay((cur) => (cur === d ? null : d))}
            />
            {!dayView && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t.care.tapBarHint}</p>}

            <h4 className="mb-2 mt-6 text-sm font-semibold text-slate-900 dark:text-white">
              {dayView ? t.care.dayEntries.replace('{day}', dayLabel(dayView.date)) : t.care.recentEntries}
            </h4>
            {!shownEntries.length ? (
              <div className="text-sm text-slate-500 dark:text-slate-400">
              <p>{dayView ? t.care.noEntriesDay : t.care.noEntries}</p>
              <button type="button" onClick={() => selectTab('messages')} className="tap-target mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30">
                {t.emptyActions.sendMessage}
              </button>
            </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {shownEntries.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-slate-800 dark:text-slate-100">
                      <span className="mr-2 text-xs text-slate-400">{new Date(`${e.date}T12:00:00`).toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit' })}</span>
                      {e.recipeTitle}
                      {e.servings !== 1 && <span className="text-slate-400"> ×{fmtNum(e.servings)}</span>}
                      {entryAllergens.has(e.id) && (
                        <span className="ml-2 align-middle">
                          <AllergenFlag allergen={entryAllergens.get(e.id)!} />
                        </span>
                      )}
                    </span>
                    <span className="flex-shrink-0 font-medium text-slate-600 dark:text-slate-300">
                      {fmt(e.perServing.calories * e.servings)} kcal
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <AdherencePanel clientId={patientId} reloadKey={plansKey} />
          {/* Dados fixos (saúde, peso) depois do que mudou na semana. */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className={card}>
              <h3 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                <HeartPulse className="h-5 w-5 text-sky-500" />
                {t.care.health}
              </h3>
              {!h ? (
                <div className="text-sm text-slate-500 dark:text-slate-400">
              <p>{t.care.noHealth}</p>
              <button type="button" onClick={() => selectTab('messages')} className="tap-target mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30">
                {t.emptyActions.sendMessage}
              </button>
            </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                    {info(t.care.age, age ? `${age} ${t.care.years}` : null)}
                    {info(t.health.sex, h.sex ? t.health[h.sex] : null)}
                    {info(t.health.height, h.height_cm ? `${h.height_cm} cm` : null)}
                    {info(t.health.currentWeight, h.weight_kg ? `${h.weight_kg} kg` : null)}
                    {info(t.health.targetWeight, h.target_weight_kg ? `${h.target_weight_kg} kg` : null)}
                    {info(t.health.bmi, currentBmi === null ? null : fmt(currentBmi, 1))}
                    {info(t.health.goal, h.goal ? t.health.goals[h.goal] : null)}
                    {info(t.health.activityLevel, h.activity_level ? t.health.activity[h.activity_level] : null)}
                  </div>
                  {info(t.care.allergies, h.allergies?.length ? h.allergies.join(', ') : t.care.none)}
                  {info(
                    t.care.preferences,
                    h.dietary_preferences?.length
                      ? h.dietary_preferences.map((p) => t.health.diets[p as keyof typeof t.health.diets] ?? p).join(', ')
                      : t.care.none
                  )}
                  {h.notes && info(t.health.notes, h.notes)}
                </div>
              )}
            </section>

            <section className={card}>
              <h3 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">{t.health.weightHistory}</h3>
              <WeightChart logs={data.weights} target={h?.target_weight_kg ?? null} />
            </section>
          </div>
        </div>
      )}

      {tab === 'plan' && (
        <div className="space-y-6">
          {/* Pedidos de troca: a resposta pode mudar o plano, que então recarrega. */}
          <SwapRequestsList
            clientId={patientId}
            role="nutritionist"
            allergies={blockedTerms(h?.allergies ?? [], h?.dietary_preferences ?? [])}
            onPlanChanged={() => setPlansKey((k) => k + 1)}
          />
          <section className="space-y-4">
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <CalendarRange className="h-5 w-5 text-emerald-500" />
              {t.care.plansTitle}
            </h3>
            <PlansSection
              clientId={patientId}
              mode="nutritionist"
              goals={data.goals ?? goalsForm}
              allergies={h?.allergies ?? []}
              preferences={h?.dietary_preferences ?? []}
              reloadKey={plansKey}
              patientName={link.person.full_name ?? ''}
            />
          </section>
        </div>
      )}

      {tab === 'goals' && (
        <section className={card}>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Target className="h-5 w-5 text-emerald-500" />
              {t.care.goalsTitle}
            </h3>
            <button
              type="button"
              onClick={() => {
                if (!body) {
                  showToast(t.care.needProfile, 'warning');
                  return;
                }
                setGoalsForm(suggestGoals(body));
                // Só preenche: salvar continua sendo um passo do nutricionista.
                showToast(t.care.suggestedFilled, 'info');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/50 dark:bg-emerald-900/20 dark:text-emerald-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t.care.calculate}
            </button>
          </div>
          <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">{t.care.goalsHint}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {GOAL_KEYS.map((key) => (
              <label key={key} className="space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {goalLabels[key]} ({key === 'calories' ? 'kcal' : 'g'})
                </span>
                <input
                  type="number"
                  min={0}
                  value={goalsForm[key]}
                  onChange={(e) => setGoalsForm((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value) || 0) }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={saveGoals}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {t.care.saveGoals}
            </button>
          </div>
        </section>
      )}

      {tab === 'anamnesis' && <AnamnesisReview clientId={patientId} onChanged={refreshPending} />}

      {tab === 'history' && user && (
        <CareTimeline
          clientId={patientId}
          mode="nutritionist"
          currentUserId={user.id}
          names={{ [patientId]: link.person.full_name ?? '' }}
          onOpen={(target) => selectTab(target)}
        />
      )}

      {tab === 'checkins' && <CheckinsSection clientId={patientId} onCountChange={setCheckinsToReview} />}

      {tab === 'appointments' && <AppointmentsSection clientId={patientId} onChanged={refreshPending} />}

      {tab === 'messages' && user && (
        <ChatThread nutritionistId={user.id} clientId={patientId} otherName={link.person.full_name ?? ''} tall />
      )}
    </div>
  );
}
