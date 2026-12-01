// AGEN A: pedido de remarcação (supabase/migrations/20261205120000_reschedule_requests.sql).
// O paciente pede; o nutricionista aceita um horário pedido, recusa ou propõe outro; proposta só vale
// com a confirmação do paciente. A consulta original continua valendo até o aceite. Tudo pelas funções
// do banco, que conferem vínculo, versão do pedido e se a consulta ainda é a mesma.
import { supabase } from '../lib/supabase';

export type RescheduleReason = 'schedule_conflict' | 'health' | 'travel' | 'other';
export const RESCHEDULE_REASONS: RescheduleReason[] = ['schedule_conflict', 'health', 'travel', 'other'];
export type RescheduleStatus = 'pending' | 'accepted' | 'declined' | 'canceled' | 'expired';
export type RescheduleResolution =
  | 'accepted_request'
  | 'accepted_proposal'
  | 'declined_by_nutritionist'
  | 'declined_by_client'
  | 'withdrawn'
  | 'appointment_canceled'
  | 'appointment_rescheduled'
  | 'link_ended'
  | 'expired';

export interface RescheduleRequest {
  id: string;
  appointment_id: string;
  appointment_starts_at: string;
  reason: RescheduleReason | null;
  note: string;
  preferred_times: string[];
  proposed_starts_at: string | null;
  status: RescheduleStatus;
  resolution: RescheduleResolution | null;
  revision: number;
  created_at: string;
  resolved_at: string | null;
}

const COLUMNS =
  'id, appointment_id, appointment_starts_at, reason, note, preferred_times, proposed_starts_at, status, resolution, revision, created_at, resolved_at';

/** Pedido mais recente de cada consulta (aberto ou o último resolvido, para explicar o que houve). */
export async function latestRequests(appointmentIds: string[]): Promise<Map<string, RescheduleRequest>> {
  const map = new Map<string, RescheduleRequest>();
  if (!appointmentIds.length) return map;
  const { data, error } = await supabase
    .from('reschedule_requests')
    .select(COLUMNS)
    .in('appointment_id', appointmentIds)
    .order('created_at', { ascending: false });
  if (error) throw error;
  for (const row of (data ?? []) as unknown as RescheduleRequest[]) {
    if (!map.has(row.appointment_id)) map.set(row.appointment_id, row);
  }
  return map;
}

/** Pedido aberto esperando o paciente (o nutricionista propôs outro horário). */
export const awaitingClient = (r: RescheduleRequest | null | undefined) => r?.status === 'pending' && !!r.proposed_starts_at;
/** Pedido aberto esperando o nutricionista. */
export const awaitingNutritionist = (r: RescheduleRequest | null | undefined) => r?.status === 'pending' && !r.proposed_starts_at;

/** Resolvido há pouco (até 3 dias): a tela explica o que aconteceu com o pedido. */
export const recentlyResolved = (r: RescheduleRequest | null | undefined) =>
  !!r && r.status !== 'pending' && r.status !== 'accepted' && !!r.resolved_at && Date.now() - new Date(r.resolved_at).getTime() < 3 * 86400000;

export async function requestReschedule(appointmentId: string, reason: RescheduleReason | null, note: string, preferred: Date[]) {
  const { data, error } = await supabase.rpc('request_reschedule', {
    p_appointment: appointmentId,
    p_reason: reason,
    p_note: note.trim(),
    p_preferred: preferred.map((d) => d.toISOString()),
  });
  if (error) throw error;
  return data as string;
}

export async function answerReschedule(requestId: string, action: 'accept' | 'decline' | 'propose', startsAt: string | null, revision: number) {
  const { error } = await supabase.rpc('answer_reschedule', {
    p_request: requestId,
    p_action: action,
    p_starts_at: startsAt,
    p_expected_revision: revision,
  });
  if (error) throw error;
}

export async function respondReschedule(requestId: string, action: 'accept' | 'decline' | 'withdraw', revision: number) {
  const { error } = await supabase.rpc('respond_reschedule', {
    p_request: requestId,
    p_action: action,
    p_expected_revision: revision,
  });
  if (error) throw error;
}
