// Horários de atendimento e pedido de consulta (AGEN B, supabase/migrations/20261206120000_availability.sql).
// O nutricionista configura; o paciente vê só horários livres e pede; o pedido não reserva o horário.
import { supabase } from '../lib/supabase';
import type { AppointmentMode } from './appointments';

export interface AvailabilitySettings {
  accepting_requests: boolean;
  duration_min: number;
  buffer_min: number;
  min_notice_hours: number;
  horizon_days: number;
  timezone: string;
  mode: AppointmentMode;
  location: string;
}

export interface AvailabilityRule {
  weekday: number;
  start_time: string;
  end_time: string;
}

export interface AvailabilityException {
  starts_on: string;
  ends_on: string;
  note: string;
}

export interface MyAvailability {
  /** null: ainda não configurou. */
  settings: AvailabilitySettings | null;
  rules: AvailabilityRule[];
  exceptions: AvailabilityException[];
  /** Duração que o perfil público mostra (Configurações de consulta). */
  profileDuration: number | null;
}

export const browserTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  } catch {
    return 'America/Sao_Paulo';
  }
};

export const DEFAULT_SETTINGS: AvailabilitySettings = {
  accepting_requests: false,
  duration_min: 60,
  buffer_min: 0,
  min_notice_hours: 24,
  horizon_days: 30,
  timezone: 'America/Sao_Paulo',
  mode: 'in_person',
  location: '',
};

const hhmm = (t: string) => t.slice(0, 5);

export async function loadMyAvailability(userId: string): Promise<MyAvailability> {
  const [settings, rules, exceptions, profile] = await Promise.all([
    supabase.from('availability_settings').select('*').eq('nutritionist_id', userId).maybeSingle(),
    supabase.from('availability_rules').select('weekday, start_time, end_time').eq('nutritionist_id', userId).order('weekday').order('start_time'),
    supabase.from('availability_exceptions').select('starts_on, ends_on, note').eq('nutritionist_id', userId).order('starts_on'),
    supabase.from('profiles').select('consultation_duration').eq('id', userId).maybeSingle(),
  ]);
  for (const r of [settings, rules, exceptions]) if (r.error) throw r.error;
  // Perfil é só o valor inicial: se falhar, segue com o padrão.
  const duration = Number(profile.data?.consultation_duration);
  const s = settings.data;
  return {
    settings: s
      ? {
          accepting_requests: s.accepting_requests,
          duration_min: s.duration_min,
          buffer_min: s.buffer_min,
          min_notice_hours: s.min_notice_hours,
          horizon_days: s.horizon_days,
          timezone: s.timezone,
          mode: s.mode as AppointmentMode,
          location: s.location,
        }
      : null,
    rules: (rules.data ?? []).map((r) => ({ weekday: r.weekday, start_time: hhmm(r.start_time), end_time: hhmm(r.end_time) })),
    exceptions: exceptions.data ?? [],
    profileDuration: duration >= 15 && duration <= 240 ? duration : null,
  };
}

export async function saveAvailability(input: { settings: AvailabilitySettings; rules: AvailabilityRule[]; exceptions: AvailabilityException[] }) {
  const { error } = await supabase.rpc('save_availability', {
    p_settings: { ...input.settings, location: input.settings.location.trim() },
    p_rules: input.rules.map((r) => ({ ...r })),
    p_exceptions: input.exceptions.map((e) => ({ ...e, note: e.note.trim() })),
  });
  if (error) throw error;
}

/** Horários livres (instantes ISO), em ordem. O nutricionista vê a própria prévia; o paciente, os do nutricionista dele. */
export async function availableSlots(nutritionistId: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('available_slots', { p_nutritionist: nutritionistId });
  if (error) throw error;
  return ((data ?? []) as unknown as string[]).map((s) => new Date(s).toISOString());
}

export interface BookingOption {
  nutritionist_id: string;
  full_name: string;
  duration_min: number;
  mode: AppointmentMode;
  timezone: string;
}

/** Paciente sem vínculo: com quem da página aberta dá para marcar a primeira consulta (regra no banco). */
export async function firstVisitOptions(nutritionistIds: string[]): Promise<BookingOption[]> {
  if (nutritionistIds.length === 0) return [];
  const { data, error } = await supabase.rpc('first_visit_options', { p_nutritionists: nutritionistIds.slice(0, 100) });
  if (error) throw error;
  return (data ?? []) as BookingOption[];
}

/** Paciente: tem pedido de primeira consulta esperando resposta? */
export async function hasPendingFirstVisit(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('appointment_requests')
    .select('id')
    .eq('client_id', userId)
    .eq('first_visit', true)
    .eq('status', 'pending')
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Paciente: nutricionistas com quem dá para pedir consulta agora. */
export async function bookingOptions(): Promise<BookingOption[]> {
  const { data, error } = await supabase.rpc('booking_options');
  if (error) throw error;
  return (data ?? []) as BookingOption[];
}

export type AppointmentRequestStatus = 'pending' | 'accepted' | 'declined' | 'canceled' | 'expired';

export interface AppointmentRequest {
  id: string;
  nutritionist_id: string;
  client_id: string;
  starts_at: string;
  duration_min: number;
  note: string;
  status: AppointmentRequestStatus;
  resolution: string | null;
  revision: number;
  resolved_at: string | null;
  /** Primeira consulta: a pessoa ainda não é paciente (o aceite cria o vínculo). */
  firstVisit: boolean;
  clientName: string;
  nutritionistName: string;
}

type Named = { full_name: string | null } | { full_name: string | null }[] | null;
const nameOf = (v: Named) => (Array.isArray(v) ? v[0]?.full_name : v?.full_name) ?? '';
const COLUMNS =
  'id, nutritionist_id, client_id, starts_at, duration_min, note, status, resolution, revision, resolved_at, first_visit, client_name, ' +
  // O nome do paciente vem gravado no pedido: o nutricionista não lê o perfil de quem ainda não é paciente.
  'nutritionist:profiles!appointment_requests_nutritionist_id_fkey(full_name)';

export type AppointmentRequestRow = Omit<AppointmentRequest, 'clientName' | 'nutritionistName' | 'firstVisit'> & {
  first_visit: boolean;
  client_name: string;
  nutritionist: Named;
};
type Row = AppointmentRequestRow;
export const toRequest = ({ first_visit, client_name, nutritionist, ...row }: Row): AppointmentRequest => ({
  ...row,
  firstVisit: first_visit,
  clientName: client_name,
  nutritionistName: nameOf(nutritionist),
});

/** Nutricionista: pedidos abertos (todos ou de um paciente), do mais próximo ao mais distante. */
export async function pendingAppointmentRequests(clientId?: string): Promise<AppointmentRequest[]> {
  let query = supabase.from('appointment_requests').select(COLUMNS).eq('status', 'pending').order('starts_at').limit(50);
  if (clientId) query = query.eq('client_id', clientId);
  const { data, error } = await query;
  if (error) throw error;
  return ((data ?? []) as unknown as Row[]).map(toRequest);
}

/** Paciente: último pedido com cada nutricionista (aberto ou resolvido nos últimos 7 dias). */
export async function myLatestAppointmentRequests(userId: string): Promise<Map<string, AppointmentRequest>> {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data, error } = await supabase
    .from('appointment_requests')
    .select(COLUMNS)
    .eq('client_id', userId)
    .or(`status.eq.pending,resolved_at.gte.${since}`)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw error;
  const latest = new Map<string, AppointmentRequest>();
  for (const row of (data ?? []) as unknown as Row[]) {
    if (!latest.has(row.nutritionist_id)) latest.set(row.nutritionist_id, toRequest(row));
  }
  return latest;
}

export async function requestAppointment(nutritionistId: string, startsAt: string, note: string): Promise<string> {
  const { data, error } = await supabase.rpc('request_appointment', { p_nutritionist: nutritionistId, p_starts_at: startsAt, p_note: note.trim() });
  if (error) throw error;
  return data as string;
}

export async function answerAppointmentRequest(r: AppointmentRequest, action: 'accept' | 'decline') {
  const { error } = await supabase.rpc('answer_appointment_request', { p_request: r.id, p_action: action, p_expected_revision: r.revision });
  if (error) throw error;
}

export async function withdrawAppointmentRequest(r: AppointmentRequest) {
  const { error } = await supabase.rpc('withdraw_appointment_request', { p_request: r.id, p_expected_revision: r.revision });
  if (error) throw error;
}

/** Agrupa instantes pelo dia local (YYYY-MM-DD no fuso do navegador), mantendo a ordem. */
export function groupSlotsByDay(slots: string[]): { day: string; slots: string[] }[] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const groups: { day: string; slots: string[] }[] = [];
  for (const s of slots) {
    const d = new Date(s);
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const last = groups[groups.length - 1];
    if (last?.day === day) last.slots.push(s);
    else groups.push({ day, slots: [s] });
  }
  return groups;
}

/**
 * Horários de início que uma faixa vira (prévia da tela de horários). Mesma regra do banco
 * (availability_slots_for): começa no início da faixa, passo = duração + intervalo, e a consulta
 * inteira precisa terminar até o fim da faixa. Faixa inválida = nenhum horário.
 */
export function windowSlotTimes(start: string, end: string, durationMin: number, bufferMin: number): string[] {
  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN;
  };
  const from = toMin(start);
  const to = toMin(end);
  const step = durationMin + bufferMin;
  if (!Number.isFinite(from) || !Number.isFinite(to) || durationMin <= 0 || step <= 0) return [];
  const pad = (n: number) => String(n).padStart(2, '0');
  const out: string[] = [];
  for (let t = from; t + durationMin <= to; t += step) out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  return out;
}

/** Janelas da semana válidas: fim depois do início e sem cruzar outra janela do mesmo dia. */
export function rulesProblem(rules: AvailabilityRule[]): 'order' | 'overlap' | null {
  if (rules.some((r) => !r.start_time || !r.end_time || r.end_time <= r.start_time)) return 'order';
  for (let day = 0; day < 7; day++) {
    const list = rules.filter((r) => r.weekday === day).sort((a, b) => a.start_time.localeCompare(b.start_time));
    for (let i = 1; i < list.length; i++) if (list[i].start_time < list[i - 1].end_time) return 'overlap';
  }
  return null;
}
