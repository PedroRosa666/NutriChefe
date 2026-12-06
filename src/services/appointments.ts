// Agenda de consultas (supabase/migrations/20261026140000_appointments.sql).
// O nutricionista agenda e remarca; qualquer um dos dois cancela. Tudo pelas funções do banco.
import { sqlArg, supabase } from '../lib/supabase';
import { latestRequests, type RescheduleRequest } from './reschedule';
import { isPastAppointment } from '../lib/appointment-time';

export type AppointmentMode = 'in_person' | 'online';

export interface Appointment {
  id: string;
  nutritionist_id: string;
  client_id: string;
  starts_at: string;
  duration_min: number;
  mode: AppointmentMode;
  location: string;
  notes: string;
  status: 'scheduled' | 'canceled';
  canceled_by: string | null;
  /** Sobe a cada mudança de horário, duração, formato, local ou estado (SEQUENCE do .ics). */
  revision: number;
  /** Fuso em que a consulta foi combinada (o do nutricionista). */
  timezone: string;
  nutritionistName: string;
  clientName: string;
  /** Último pedido de remarcação (aberto ou resolvido há pouco); undefined se não carregou. */
  request?: RescheduleRequest | null;
}

const COLUMNS =
  'id, nutritionist_id, client_id, starts_at, duration_min, mode, location, notes, status, canceled_by, revision, timezone, ' +
  'nutritionist:profiles!appointments_nutritionist_id_fkey(full_name), client:profiles!appointments_client_id_fkey(full_name)';

type Named = { full_name: string | null } | { full_name: string | null }[] | null;
type Row = Omit<Appointment, 'nutritionistName' | 'clientName' | 'request'> & { nutritionist: Named; client: Named };
const nameOf = (v: Named) => (Array.isArray(v) ? v[0]?.full_name : v?.full_name) ?? '';

const toAppointment = ({ nutritionist, client, ...row }: Row): Appointment => ({
  ...row,
  nutritionistName: nameOf(nutritionist),
  clientName: nameOf(client),
});

/**
 * Consultas visíveis ao usuário (as regras do banco já filtram por acompanhamento ativo).
 * `clientId` restringe a um paciente; `fromDays` volta alguns dias para mostrar as recentes;
 * `from`/`to` pedem um intervalo (a semana da Agenda).
 */
export async function listAppointments(
  opts: { clientId?: string; fromDays?: number; onlyScheduled?: boolean; from?: Date; to?: Date } = {}
): Promise<Appointment[]> {
  const from = (opts.from ?? new Date(Date.now() - (opts.fromDays ?? 0) * 86400000)).toISOString();
  let query = supabase.from('appointments').select(COLUMNS).gte('starts_at', from).order('starts_at', { ascending: true }).limit(100);
  if (opts.to) query = query.lt('starts_at', opts.to.toISOString());
  if (opts.clientId) query = query.eq('client_id', opts.clientId);
  if (opts.onlyScheduled) query = query.eq('status', 'scheduled');
  const { data, error } = await query;
  if (error) throw error;
  const list = ((data ?? []) as unknown as Row[]).map(toAppointment);
  // Pedidos de remarcação: complemento. Se falharem, a agenda aparece sem eles (e sem o botão de pedir).
  try {
    const requests = await latestRequests(list.filter((a) => a.status === 'scheduled').map((a) => a.id));
    return list.map((a) => ({ ...a, request: requests.get(a.id) ?? null }));
  } catch (e) {
    console.error('Error loading reschedule requests:', e);
    return list;
  }
}

/**
 * Última consulta já terminada (marcada) do paciente, sem limite de data; null se nunca houve.
 * A que está acontecendo agora não conta (isPastAppointment): por isso busca as 3 mais recentes que já começaram.
 */
export async function lastPastAppointment(clientId: string, now = new Date()): Promise<{ starts_at: string; status: 'scheduled' } | null> {
  const { data, error } = await supabase
    .from('appointments')
    .select('starts_at, duration_min')
    .eq('client_id', clientId)
    .eq('status', 'scheduled')
    .lt('starts_at', now.toISOString())
    .order('starts_at', { ascending: false })
    .limit(3);
  if (error) throw error;
  const past = ((data ?? []) as { starts_at: string; duration_min: number | null }[]).find((a) => isPastAppointment(a, now));
  return past ? { starts_at: past.starts_at, status: 'scheduled' } : null;
}

export async function saveAppointment(input: {
  id?: string | null;
  clientId: string;
  startsAt: Date;
  durationMin: number;
  mode: AppointmentMode;
  location: string;
  notes: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('save_appointment', {
    p_id: sqlArg(input.id),
    p_client: input.clientId,
    p_starts_at: input.startsAt.toISOString(),
    p_duration_min: input.durationMin,
    p_mode: input.mode,
    p_location: input.location.trim(),
    p_notes: input.notes.trim(),
  });
  if (error) throw error;
  return data as string;
}

export async function cancelAppointment(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_appointment', { p_id: id });
  if (error) throw error;
}

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/**
 * Conteúdo do .ics. UID fixo por consulta e SEQUENCE pela revisão: baixar de novo depois de uma
 * remarcação atualiza o mesmo evento na agenda em vez de criar outro. Horários em UTC (Z): o mesmo
 * instante em qualquer fuso.
 */
export function buildIcs(a: Pick<Appointment, 'id' | 'starts_at' | 'duration_min' | 'location' | 'notes' | 'status' | 'revision'>, title: string, now = new Date()): string {
  const start = new Date(a.starts_at);
  const end = new Date(start.getTime() + a.duration_min * 60000);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NutriChef//Agenda//PT',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${a.id}@nutrichef`,
    `SEQUENCE:${Math.max(0, (a.revision ?? 1) - 1)}`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(title)}`,
    a.status === 'canceled' ? 'STATUS:CANCELLED' : 'STATUS:CONFIRMED',
    a.location ? `LOCATION:${icsText(a.location)}` : '',
    // Observações que o paciente já vê na consulta (o app não tem nota interna aqui).
    a.notes ? `DESCRIPTION:${icsText(a.notes)}` : '',
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

/** Baixa um arquivo .ics para a pessoa pôr a consulta na agenda do celular/computador. */
export function downloadIcs(a: Appointment, title: string): void {
  const blob = new Blob([buildIcs(a, title)], { type: 'text/calendar' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'consulta-nutrichef.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
