import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { blockedTerms } from '../../../supabase/functions/_shared/recipe-search';
import { ArrowLeft, Crown, FileText, HeartPulse, Loader2, Save, Sparkles, Target, UserMinus, Utensils, CalendarRange, CalendarClock, ClipboardList, NotebookPen, ListChecks, MessageCircle, LayoutDashboard, MoreVertical, X, ClipboardCheck, Scale } from 'lucide-react';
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
import { useSearchParams } from 'react-router-dom';
import { cn } from '../../lib/utils';
import { PatientStatusChips, StatusChip, type PatientStatus } from './AttentionPanel';
import { markFeatureUsed } from '../../lib/feature-usage';
import { FeatureTip } from '../common/FeatureTip';
import { Collapsible } from '../common/Collapsible';
import { PatientSnapshotCard } from './PatientSnapshotCard';
import { patientSnapshot } from '../../lib/patient-snapshot';
import { lastPastAppointment, listAppointments } from '../../services/appointments';
import { PremiumGateDialog } from '../premium/PremiumGateDialog';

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
  const isAdmin = usePremiumStore((s) => s.isAdmin);
  const [report, setReport] = useState<{ adherence: AdherenceResult | null; crn: string | null } | null>(null);
  const [preparingReport, setPreparingReport] = useState(false);
  // Sem o Premium: a janela diz que o PDF faz parte dele antes de levar à página.
  const [reportGate, setReportGate] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Menu ⋯: Esc fecha e o foco volta ao botão (mesmo comportamento das janelas).
  const menuRef = useRef<HTMLDivElement>(null);
  useDialog(menuRef, { onClose: () => setMenuOpen(false), active: menuOpen });
  const closeReport = useCallback(() => setReport(null), []);

  const openReport = async () => {
    // O administrador tem tudo liberado (a página /premium diz "Você já tem"): sem janela de venda.
    if (!nutritionistPro && !isAdmin) {
      setReportGate(true);
      return;
    }
    if (!user || !data) return;
    setPreparingReport(true);
    try {
      const [adherenceForReport, crn] = await Promise.all([
        // Reaproveita a adesão já carregada para o Resumo.
        adherence !== undefined && adherence !== 'error' ? Promise.resolve(adherence) : loadAdherence(patientId, user.id).catch(() => null),
        getMyCrnStatus(user.id).catch(() => null),
      ]);
      markFeatureUsed(user.id, 'report');
      setReport({ adherence: adherenceForReport, crn: crn?.number ? `CRN-${crn.region} ${crn.number}` : null });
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

  // Quadro do Resumo: adesão e consultas carregadas uma vez (o bloco de adesão recebe a mesma conta).
  // 'error' = não carregou (o quadro diz "não foi possível verificar"; não some como se não houvesse plano).
  const [adherence, setAdherence] = useState<AdherenceResult | null | 'error' | undefined>(undefined);
  useEffect(() => {
    if (!user) return;
    loadAdherence(patientId, user.id)
      .then(setAdherence)
      .catch((error) => {
        console.error('Error loading adherence:', error);
        setAdherence('error');
      });
  }, [patientId, user, plansKey]);
  // Consultas: a última passada (sem limite de data) e as próximas. null = a busca falhou (o quadro diz
  // "não foi possível verificar", nunca "nenhuma marcada"). Recarrega quando a aba Consultas muda algo.
  const [appointmentsKey, setAppointmentsKey] = useState(0);
  const [appointments, setAppointments] = useState<{ starts_at: string; status: 'scheduled' | 'canceled' }[] | null | undefined>(undefined);
  useEffect(() => {
    Promise.all([lastPastAppointment(patientId), listAppointments({ clientId: patientId, onlyScheduled: true })])
      .then(([last, upcoming]) => setAppointments([...(last ? [last] : []), ...upcoming]))
      .catch((error) => {
        console.error('Error loading appointments:', error);
        setAppointments(null);
      });
  }, [patientId, pendingSignal, appointmentsKey]);
  // Estável: a aba Consultas recarrega quando esta função muda (função nova a cada render = laço).
  const appointmentsChanged = useCallback(() => {
    refreshPending();
    setAppointmentsKey((k) => k + 1);
  }, [refreshPending]);
  const snapshot = useMemo(() => {
    if (!data || adherence === undefined || appointments === undefined) return null;
    return patientSnapshot({
      today: toISODate(new Date()),
      now: Date.now(),
      appointments,
      entries: data.entries,
      weights: data.weights,
      targetWeight: data.health?.target_weight_kg ?? null,
      calorieGoal: data.goals?.calories ?? null,
      adherence,
    });
  }, [data, adherence, appointments]);
  // Recolhidos do Resumo: o que a pessoa abriu fica aberto enquanto a ficha estiver aberta.
  const [openEntries, setOpenEntries] = useState(false);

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
          {preparingReport ? <Loader2 className="h-4 w-4 animate-spin" /> : nutritionistPro || isAdmin ? <FileText className="h-4 w-4" /> : <Crown className="h-4 w-4" />}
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

      {reportGate && (
        <PremiumGateDialog
          feature="pdf"
          title={t.nutritionistPremium.pdfLockedTitle}
          text={t.nutritionistPremium.pdfLockedText}
          onClose={() => setReportGate(false)}
        />
      )}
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

      {/* Conteúdo da aba: `key` troca com a aba e o conteúdo novo esmaece (frente 4). */}
      <div key={tab} className="nc-fade-in">
      {tab === 'summary' && (
        <div className="space-y-6">
          {checkinsOn === false && (
            <FeatureTip tip="patient_checkins" text={t.tips.patientCheckins} action={{ label: t.tips.patientCheckinsAction, onClick: () => selectTab('checkins') }} />
          )}
          {/* Primeiro o que mudou desde a última consulta e a semana; o resto recolhido, a um toque. */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5 lg:items-start">
            {snapshot ? (
              <PatientSnapshotCard snapshot={snapshot} onSchedule={() => selectTab('appointments')} className="lg:col-span-2" />
            ) : (
              <div className="surface flex justify-center p-8 lg:col-span-2">
                <LoadingSpinner />
              </div>
            )}
            <section ref={intakeRef} className="surface p-5 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-lg text-slate-900 dark:text-white font-display">
                  <Utensils className="h-5 w-5 text-amber-500" aria-hidden="true" />
                  {dayView ? <span className="first-letter:uppercase">{dayLabel(dayView.date)}</span> : t.care.foodTitle}
                </h3>
                {dayView ? (
                  <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    className="tap-target inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    {t.care.showWeek}
                  </button>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">{t.care.intake7}</p>
                )}
              </div>
              <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400" aria-live="polite">
                {dayView ? t.care.dayTotal : t.care.avgPerDay}
              </p>
              {/* Médias numa linha: valor, nome e % da meta (a cor repete o que o texto já diz). */}
              <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-2">
                {GOAL_KEYS.map((key) => {
                  const goal = data.goals?.[key] ?? 0;
                  const value = dayView ? dayView.totals[key] : week[key];
                  const pct = goal ? Math.round((value / goal) * 100) : null;
                  return (
                    <li key={key} className="min-w-0">
                      <span className="tabular text-base font-semibold text-slate-900 dark:text-white">
                        {fmt(value, key === 'calories' ? 0 : 1)}
                        <span className="ml-0.5 text-xs font-medium text-slate-500">{key === 'calories' ? 'kcal' : 'g'}</span>
                      </span>
                      <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">{goalLabels[key]}</span>
                      {pct !== null && (
                        <span
                          className={cn(
                            'tabular ml-1 text-xs font-semibold',
                            pct > 110 ? 'text-rose-700 dark:text-rose-300' : pct >= 85 ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
                          )}
                        >
                          {pct}%
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="mt-5">
                <WeeklyCaloriesChart
                  entries={data.entries}
                  goal={data.goals?.calories ?? DEFAULT_GOALS.calories}
                  selectedDate={selectedDay ?? undefined}
                  // Tocar de novo no mesmo dia volta para a semana.
                  onSelectDate={(d) => setSelectedDay((cur) => (cur === d ? null : d))}
                  hideHeader
                />
              </div>
              {!dayView && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t.care.tapBarHint}</p>}

              {/* Com um dia escolhido, os registros do dia aparecem abertos. */}
              <Collapsible
                className="mt-4 border-t border-slate-200/70 dark:border-slate-700/60"
                open={openEntries || !!dayView}
                onToggle={(next) => {
                  setOpenEntries(next);
                  if (!next) setSelectedDay(null);
                }}
                title={
                  dayView
                    ? t.care.dayEntries.replace('{day}', dayLabel(dayView.date))
                    : t.care.recentEntriesCount.replace('{n}', String(shownEntries.length))
                }
              >
                {!shownEntries.length ? (
                  <div className="text-sm text-slate-500 dark:text-slate-400">
                    <p>{dayView ? t.care.noEntriesDay : t.care.noEntries}</p>
                    <button type="button" onClick={() => selectTab('messages')} className="tap-target mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30">
                      {t.emptyActions.sendMessage}
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
                    {shownEntries.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0 truncate text-slate-800 dark:text-slate-100">
                          <span className="tabular mr-2 text-xs text-slate-500 dark:text-slate-400">{new Date(`${e.date}T12:00:00`).toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit' })}</span>
                          {e.recipeTitle}
                          {e.servings !== 1 && <span className="text-slate-500"> ×{fmtNum(e.servings)}</span>}
                          {entryAllergens.has(e.id) && (
                            <span className="ml-2 align-middle">
                              <AllergenFlag allergen={entryAllergens.get(e.id)!} />
                            </span>
                          )}
                        </span>
                        <span className="tabular flex-shrink-0 font-medium text-slate-600 dark:text-slate-300">
                          {fmt(e.perServing.calories * e.servings)} kcal
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Collapsible>
            </section>
          </div>

          {/* O que muda pouco ou é consulta de detalhe: recolhido, com o resumo na linha fechada. */}
          <section className="surface divide-y divide-slate-200/70 px-5 dark:divide-slate-700/60">
            {adherence === 'error' ? (
              <div className="flex items-center gap-3 py-3">
                <ClipboardCheck className="h-5 w-5 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t.adherence.title}</h3>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{t.care.snapshot.unknown}</p>
                </div>
              </div>
            ) : adherence && (
              <Collapsible
                icon={<ClipboardCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />}
                title={t.adherence.title}
                summary={
                  snapshot?.adherence && snapshot.adherence !== 'unknown'
                    ? snapshot.adherence.percent === null
                      ? t.care.snapshot.adherenceNoData
                      : snapshot.adherence.fewData
                        ? t.care.snapshot.adherenceFew.replace('{n}', String(snapshot.adherence.planned))
                        : t.care.adherenceSummary.replace('{pct}', String(snapshot.adherence.percent))
                    : undefined
                }
              >
                <AdherencePanel clientId={patientId} result={adherence} bare />
              </Collapsible>
            )}
            {h ? (
              <Collapsible
                icon={<HeartPulse className="h-5 w-5 text-sky-500" />}
                title={t.care.health}
                summary={[
                  age ? `${age} ${t.care.years}` : null,
                  h.sex ? t.health[h.sex] : null,
                  h.height_cm ? `${h.height_cm} cm` : null,
                  currentBmi === null ? null : `${t.health.bmi} ${fmt(currentBmi, 1)}`,
                  h.goal ? t.health.goals[h.goal] : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || t.care.healthEmpty}
              >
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
              </Collapsible>
            ) : (
              <div className="flex flex-wrap items-center gap-3 py-3">
                <HeartPulse className="h-5 w-5 flex-shrink-0 text-sky-500" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{t.care.health}</p>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{t.care.noHealth}</p>
                </div>
                <button type="button" onClick={() => selectTab('messages')} className="tap-target inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30">
                  {t.emptyActions.sendMessage}
                </button>
              </div>
            )}
            <Collapsible
              icon={<Scale className="h-5 w-5 text-slate-500 dark:text-slate-400" />}
              title={t.health.weightHistory}
              summary={
                !data.weights.length
                  ? t.care.noWeight
                  : data.weights.length === 1
                    ? t.care.weightSummaryOne.replace('{kg}', fmt(data.weights[0].weight_kg, 1))
                    : t.care.weightSummary
                        .replace('{kg}', fmt(data.weights[data.weights.length - 1].weight_kg, 1))
                        .replace('{delta}', (() => {
                          const d = data.weights[data.weights.length - 1].weight_kg - data.weights[0].weight_kg;
                          return `${d > 0 ? '+' : d < 0 ? '−' : ''}${fmt(Math.abs(d), 1)}`;
                        })())
              }
            >
              <WeightChart logs={data.weights} target={h?.target_weight_kg ?? null} />
            </Collapsible>
          </section>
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

      {tab === 'appointments' && <AppointmentsSection clientId={patientId} onChanged={appointmentsChanged} />}

      {tab === 'messages' && user && (
        <ChatThread nutritionistId={user.id} clientId={patientId} otherName={link.person.full_name ?? ''} tall />
      )}
      </div>
    </div>
  );
}
