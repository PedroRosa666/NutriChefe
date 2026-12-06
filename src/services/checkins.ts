// Check-ins periódicos (CHECK, supabase/migrations/20261203120000_checkins.sql). O nutricionista
// programa (Premium); o job do banco abre uma tarefa por período; o paciente salva rascunho (só ele lê)
// e envia; o nutricionista marca como lido e revisa. Tudo que grava passa pelas funções do banco.
import { supabase } from '../lib/supabase';
import type { CheckinAnswers, CheckinQuestion } from '../lib/checkin-questions';
import type { Json } from '../types/database';

export type CheckinFrequency = 'weekly' | 'biweekly' | 'monthly';
export type CheckinStatus = 'available' | 'submitted' | 'reviewed' | 'expired' | 'canceled';
/** Estado mostrado na tela (o rascunho e o "atualizado após revisão" vêm de outros campos). */
export type CheckinDisplayStatus = CheckinStatus | 'draft' | 'updatedAfterReview';

export interface CheckinSchedule {
  id: string;
  client_id: string;
  nutritionist_id: string;
  frequency: CheckinFrequency;
  questions: CheckinQuestion[];
  timezone: string;
  next_period_start: string;
  active: boolean;
}

export interface Checkin {
  id: string;
  client_id: string;
  nutritionist_id: string;
  period_start: string;
  period_end: string;
  questions: CheckinQuestion[];
  status: CheckinStatus;
  answers: CheckinAnswers;
  revision: number;
  submitted_at: string | null;
  read_revision: number | null;
  reviewed_revision: number | null;
  reviewed_at: string | null;
  guidance: string | null;
  /** Rascunho do paciente (só no lado do paciente). */
  draft?: CheckinAnswers | null;
  nutritionist?: { full_name: string | null } | null;
}

const COLUMNS =
  'id, client_id, nutritionist_id, period_start, period_end, questions, status, answers, revision, submitted_at, read_revision, reviewed_revision, reviewed_at, guidance';

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

const toCheckin = (row: Record<string, unknown>): Checkin => ({
  ...(row as unknown as Checkin),
  answers: (row.answers ?? {}) as CheckinAnswers,
  nutritionist: one(row.nutritionist as Checkin['nutritionist'] | Checkin['nutritionist'][]),
});

export function displayStatus(c: Checkin): CheckinDisplayStatus {
  if (c.status === 'available' && c.draft && Object.keys(c.draft).length > 0) return 'draft';
  if (c.status === 'submitted' && c.reviewed_revision != null) return 'updatedAfterReview';
  return c.status;
}

/** Data civil de hoje no aparelho (o banco confere o prazo no fuso do paciente). */
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const plusDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Ainda aceita resposta ou correção: até o fim do período mais 1 dia de tolerância. */
export function canAnswer(c: Checkin): boolean {
  return ['available', 'submitted', 'reviewed'].includes(c.status) && localToday() <= plusDays(c.period_end, 1);
}

/** Paciente: os check-ins dele (de todos os nutricionistas), mais novos primeiro, com o rascunho. */
export async function listMyCheckins(clientId: string): Promise<Checkin[]> {
  const [{ data, error }, drafts] = await Promise.all([
    supabase
      .from('checkin_occurrences')
      .select(`${COLUMNS}, nutritionist:profiles!checkin_occurrences_nutritionist_id_fkey(full_name)`)
      .eq('client_id', clientId)
      .order('period_start', { ascending: false })
      .limit(60),
    supabase.from('checkin_drafts').select('occurrence_id, answers').eq('client_id', clientId),
  ]);
  if (error) throw error;
  if (drafts.error) throw drafts.error;
  const byId = new Map((drafts.data ?? []).map((d) => [d.occurrence_id, d.answers as unknown as CheckinAnswers]));
  return (data ?? []).map((row) => ({ ...toCheckin(row as Record<string, unknown>), draft: byId.get(row.id) ?? null }));
}

/** Nutricionista: os check-ins deste paciente estão ligados? (dica da ficha; falha = não sabe, null). */
export async function hasActiveCheckins(clientId: string, nutritionistId: string): Promise<boolean | null> {
  const { count, error } = await supabase
    .from('checkin_schedules')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', clientId)
    .eq('nutritionist_id', nutritionistId)
    .eq('active', true);
  return error ? null : (count ?? 0) > 0;
}

/** Nutricionista: programação e check-ins de um paciente (a política exige vínculo ativo). */
export async function getPatientCheckins(clientId: string, nutritionistId: string) {
  const [schedule, list] = await Promise.all([
    supabase.from('checkin_schedules').select('*').eq('client_id', clientId).eq('nutritionist_id', nutritionistId).maybeSingle(),
    supabase
      .from('checkin_occurrences')
      .select(COLUMNS)
      .eq('client_id', clientId)
      .eq('nutritionist_id', nutritionistId)
      .order('period_start', { ascending: false })
      .limit(60),
  ]);
  if (schedule.error) throw schedule.error;
  if (list.error) throw list.error;
  return {
    schedule: (schedule.data as unknown as CheckinSchedule | null) ?? null,
    checkins: (list.data ?? []).map((row) => toCheckin(row as Record<string, unknown>)),
  };
}

/** Quantos check-ins pedem ação do nutricionista (enviados e ainda não revisados nesta versão). */
export async function countCheckinsToReview(clientId: string, nutritionistId: string): Promise<number> {
  const { count, error } = await supabase
    .from('checkin_occurrences')
    .select('id', { count: 'exact', head: true })
    .eq('client_id', clientId)
    .eq('nutritionist_id', nutritionistId)
    .eq('status', 'submitted');
  if (error) throw error;
  return count ?? 0;
}

export async function saveCheckin(id: string, answers: CheckinAnswers, expectedRevision: number, submit: boolean) {
  const { data, error } = await supabase.rpc('save_checkin', {
    p_occurrence: id,
    p_answers: answers as unknown as Json,
    p_expected_revision: expectedRevision,
    p_submit: submit,
  });
  if (error) throw error;
  return data as unknown as { revision: number; status: CheckinStatus };
}

export async function saveCheckinSchedule(clientId: string, frequency: CheckinFrequency, questions: CheckinQuestion[], active: boolean) {
  const { data, error } = await supabase.rpc('save_checkin_schedule', {
    p_client: clientId,
    p_frequency: frequency,
    p_questions: questions,
    p_active: active,
  });
  if (error) throw error;
  return data as unknown as CheckinSchedule;
}

export async function markCheckinRead(id: string) {
  const { error } = await supabase.rpc('mark_checkin_read', { p_occurrence: id });
  if (error) throw error;
}

export async function reviewCheckin(id: string, expectedRevision: number, guidance: string) {
  const { error } = await supabase.rpc('review_checkin', {
    p_occurrence: id,
    p_expected_revision: expectedRevision,
    p_guidance: guidance.trim() || null,
  });
  if (error) throw error;
}
