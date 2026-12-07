import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, CalendarClock, CheckCircle2, ChevronRight, ClipboardList, Crown, Flame, ListChecks, MessageCircle, MoonStar, ShieldAlert } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useTranslation } from '../../hooks/useTranslation';
import { usePremiumStore } from '../../store/premium';
import { daysSince, isInactive, lastActivity, type KcalStatus } from '../../lib/patient-activity';
import { premiumLink } from '../../lib/premium-upsell';

interface AttentionRow {
  client_id: string;
  full_name: string | null;
  last_log: string | null;
  last_check: string | null;
  pending_swaps: number;
  unread_messages: number;
  /** Check-ins enviados e ainda não revisados nesta versão. */
  checkins_to_review: number;
  /** Anamnese enviada e ainda não revisada. */
  anamnesis_to_review: number;
  /** Pedidos de consulta abertos + remarcações esperando o nutricionista. */
  scheduling_requests: number;
}

export interface FlaggedPatient extends AttentionRow {
  idle: number | null;
  inactive: boolean;
}

/** No plano grátis o nutricionista vê os primeiros da fila; o Premium mostra todos. */
const FREE_VISIBLE = 3;
/** Com muitos pacientes, o Painel mostra só o topo da fila e leva à lista filtrada. */
const MAX_VISIBLE = 5;

/**
 * Pacientes com trocas pendentes, mensagens não lidas ou sem registrar há dias, do mais urgente
 * ao menos. `flagged` é null enquanto carrega. Em erro, `failed`: a tela avisa em vez de
 * mostrar "tudo em dia" (um falso "ninguém precisa de você" é o pior estado desta fila).
 */
export function usePatientsAttention() {
  const [flagged, setFlagged] = useState<FlaggedPatient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc('patients_attention').then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        console.error('patients_attention failed', error);
        setFailed(true);
        setFlagged([]);
        return;
      }
      setFailed(false);
      const rows = ((data ?? []) as AttentionRow[])
        .map((r) => {
          const last = lastActivity(r.last_log, r.last_check);
          return { ...r, idle: daysSince(last), inactive: isInactive(last) };
        })
        .map((r) => ({
          ...r,
          checkins_to_review: Number(r.checkins_to_review) || 0,
          // App novo com banco antigo (coluna ainda não existe): conta zero.
          anamnesis_to_review: Number(r.anamnesis_to_review) || 0,
          scheduling_requests: Number(r.scheduling_requests) || 0,
        }))
        .filter((r) => needsAttention(rowStatus(r)))
        .sort((x, y) => pendingTotal(rowStatus(y)) - pendingTotal(rowStatus(x)) || (y.idle ?? 99) - (x.idle ?? 99));
      setFlagged(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return { flagged, failed, retry: () => setAttempt((n) => n + 1) };
}

/** Linha da fila no formato dos selos. */
const rowStatus = (r: FlaggedPatient): PatientStatus => ({
  unread: r.unread_messages,
  swaps: r.pending_swaps,
  checkins: r.checkins_to_review,
  anamnesis: r.anamnesis_to_review,
  scheduling: r.scheduling_requests,
  inactive: r.inactive,
});

const pendingTotal = (s: PatientStatus) => s.unread + s.swaps + (s.checkins ?? 0) + (s.anamnesis ?? 0) + (s.scheduling ?? 0);

/** Aba da ficha onde um assunto se resolve. */
export type StatusTab = 'messages' | 'plan' | 'checkins' | 'anamnesis' | 'appointments';

/**
 * Quem entra em "Precisa de atenção" — a mesma regra no Painel e no filtro da lista de
 * pacientes, para os números baterem: mensagem não lida, pedido de agenda, troca pendente,
 * check-in ou anamnese para revisar, ou sem registrar há dias.
 */
export function needsAttention(s: PatientStatus) {
  return pendingTotal(s) > 0 || s.inactive;
}

/** Aba da ficha onde o motivo mais urgente se resolve; sem motivo (só inatividade), o resumo. */
export function reasonTab(s: PatientStatus): StatusTab | null {
  if (s.unread > 0) return 'messages';
  if ((s.scheduling ?? 0) > 0) return 'appointments';
  if (s.swaps > 0) return 'plan';
  if ((s.checkins ?? 0) > 0) return 'checkins';
  if ((s.anamnesis ?? 0) > 0) return 'anamnesis';
  return null;
}

function patientLink(r: FlaggedPatient) {
  const tab = reasonTab(rowStatus(r));
  return `/perfil?tab=patients&paciente=${r.client_id}${tab ? `&ver=${tab}` : ''}`;
}

/** "Precisa de atenção": a fila do dia do nutricionista. */
export function AttentionPanel({ flagged, failed, onRetry, hasPatients }: { flagged: FlaggedPatient[] | null; failed: boolean; onRetry: () => void; hasPatients: boolean }) {
  const t = useTranslation();
  const a = t.attention;
  const nutritionistPro = usePremiumStore((s) => s.nutritionistPro);

  if (!flagged || !hasPatients) return null;
  if (failed) {
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-800/40 dark:bg-amber-900/20 dark:text-amber-100">
        <AlertTriangle className="h-5 w-5 flex-shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <p className="min-w-0 flex-1">{a.loadFailed}</p>
        <button type="button" onClick={onRetry} className="min-h-[40px] rounded-lg bg-amber-700 px-3 text-sm font-semibold text-white hover:bg-amber-800">
          {t.common.retry}
        </button>
      </section>
    );
  }

  const limit = nutritionistPro ? MAX_VISIBLE : FREE_VISIBLE;
  const visible = flagged.slice(0, limit);
  const hidden = flagged.length - visible.length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
        {flagged.length ? <AlertTriangle className="h-5 w-5 text-amber-500" /> : <CheckCircle2 className="h-5 w-5 text-emerald-500" />}
        {a.title}
        {/* Contador só quando há alguém: um "0" em destaque parecia alerta. */}
        {flagged.length > 0 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
            {flagged.length}
          </span>
        )}
      </h2>

      {flagged.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{a.allGood}</p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {visible.map((r) => (
              <li key={r.client_id}>
                <Link to={patientLink(r)} className="flex items-center gap-3 py-2.5 hover:text-emerald-700 dark:hover:text-emerald-300">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{r.full_name || a.noName}</span>
                    <PatientStatusChips
                      className="mt-1"
                      status={rowStatus(r)}
                      inactiveLabel={r.idle === null ? a.neverLogged : a.idleDays.replace('{n}', String(r.idle))}
                    />
                  </span>
                  <ChevronRight className="h-4 w-4 flex-shrink-0 text-slate-400" />
                </Link>
              </li>
            ))}
          </ul>
          {hidden > 0 &&
            (nutritionistPro ? (
              <Link to="/perfil?tab=patients&filtro=atencao" className="mt-2 inline-flex text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                {a.seeAll.replace('{n}', String(flagged.length))}
              </Link>
            ) : (
              <Link
                to={premiumLink('fila')}
                className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-200"
              >
                <Crown className="h-4 w-4 flex-shrink-0" />
                {(hidden === 1 ? a.lockedOne : a.lockedMany).replace('{n}', String(hidden))}
              </Link>
            ))}
        </>
      )}
    </section>
  );
}

const CHIP = {
  messages: { icon: MessageCircle, className: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200' },
  swaps: { icon: ArrowLeftRight, className: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
  checkins: { icon: ListChecks, className: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200' },
  anamnesis: { icon: ClipboardList, className: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200' },
  scheduling: { icon: CalendarClock, className: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200' },
  inactive: { icon: MoonStar, className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
  adherence: { icon: AlertTriangle, className: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200' },
  kcal: { icon: Flame, className: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200' },
  allergy: { icon: ShieldAlert, className: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' },
} as const;

/**
 * Selo de situação do paciente, com a mesma cor e ícone em todas as telas (Painel, lista de
 * pacientes, ficha): mensagens = azul, trocas = âmbar, check-ins = violeta, anamnese = anil, pedidos de
 * agenda = verde-azulado, sem registrar = cinza, adesão baixa = rosa,
 * calorias longe da meta = laranja, alergias = vermelho.
 */
export function StatusChip({ kind, children }: { kind: keyof typeof CHIP; children: ReactNode }) {
  const { icon: Icon, className } = CHIP[kind];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {children}
    </span>
  );
}

/** O que pede atenção num paciente. Campos ausentes = sem aquele alerta. */
export interface PatientStatus {
  unread: number;
  swaps: number;
  /** Check-ins para revisar. */
  checkins?: number;
  /** Anamnese enviada e não revisada. */
  anamnesis?: number;
  /** Pedidos de consulta e de remarcação esperando o nutricionista. */
  scheduling?: number;
  inactive: boolean;
  /** Adesão ao plano em %, só quando está baixa. */
  lowAdherence?: number | null;
  kcal?: KcalStatus;
}

/**
 * Os selos de um paciente, iguais no Painel, na lista e no topo da ficha. Com `onOpen`, os de
 * mensagem, agenda, troca, check-in e anamnese viram botões que levam à aba onde o assunto se resolve.
 */
export function PatientStatusChips({
  status,
  inactiveLabel,
  onOpen,
  className = '',
}: {
  status: PatientStatus;
  /** Texto do selo de inatividade (o Painel diz há quantos dias). */
  inactiveLabel?: string;
  onOpen?: (tab: StatusTab) => void;
  className?: string;
}) {
  const t = useTranslation();
  const { unread, swaps, checkins = 0, anamnesis = 0, scheduling = 0, inactive, lowAdherence = null, kcal = null } = status;
  // Calorias da semana não dizem nada de quem parou de registrar.
  const kcalShown = inactive ? null : kcal;
  if (!unread && !swaps && !checkins && !anamnesis && !scheduling && !inactive && lowAdherence === null && !kcalShown) return null;
  const link = (tab: StatusTab, chip: ReactNode) =>
    onOpen ? (
      <button type="button" onClick={() => onOpen(tab)} className="tap-target inline-flex min-h-[24px] items-center rounded-full underline-offset-2 hover:underline">
        {chip}
      </button>
    ) : (
      chip
    );
  return (
    <span className={`flex flex-wrap gap-1.5 ${className}`}>
      {unread > 0 &&
        link('messages', <StatusChip kind="messages">{(unread === 1 ? t.attention.messagesOne : t.attention.messagesMany).replace('{n}', String(unread))}</StatusChip>)}
      {scheduling > 0 &&
        link(
          'appointments',
          <StatusChip kind="scheduling">{(scheduling === 1 ? t.attention.schedulingOne : t.attention.schedulingMany).replace('{n}', String(scheduling))}</StatusChip>,
        )}
      {swaps > 0 &&
        link('plan', <StatusChip kind="swaps">{(swaps === 1 ? t.attention.swapsOne : t.attention.swapsMany).replace('{n}', String(swaps))}</StatusChip>)}
      {checkins > 0 &&
        link('checkins', <StatusChip kind="checkins">{(checkins === 1 ? t.attention.checkinsOne : t.attention.checkinsMany).replace('{n}', String(checkins))}</StatusChip>)}
      {anamnesis > 0 && link('anamnesis', <StatusChip kind="anamnesis">{t.attention.anamnesisToReview}</StatusChip>)}
      {inactive && <StatusChip kind="inactive">{inactiveLabel ?? t.care.inactiveAlert}</StatusChip>}
      {/* Adesão baixa: só com refeições suficientes para a % fazer sentido (quem chama decide). */}
      {lowAdherence !== null && <StatusChip kind="adherence">{t.adherence.lowAlert.replace('{percent}', String(lowAdherence))}</StatusChip>}
      {kcalShown && <StatusChip kind="kcal">{kcalShown === 'over' ? t.care.overGoalAlert : t.care.underGoalAlert}</StatusChip>}
    </span>
  );
}
