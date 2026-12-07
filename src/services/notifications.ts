// Avisos dentro do app. São criados só por gatilhos do banco
// (supabase/migrations/20261023120000_notifications.sql); aqui o app lê, marca como lido e apaga.
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/auth';

export type NotificationKind =
  | 'swap_requested'
  | 'swap_answered'
  | 'patient_joined'
  | 'link_ended'
  | 'plan_updated'
  | 'goals_updated'
  | 'message'
  | 'appointment_scheduled'
  | 'appointment_canceled'
  | 'appointment_reminder'
  | 'verification_requested'
  | 'verification_reviewed'
  | 'announcement'
  | 'plan_item_removed'
  | 'anamnesis_submitted'
  | 'anamnesis_reviewed'
  | 'care_note_shared'
  | 'checkin_available'
  | 'checkin_reminder'
  | 'checkin_submitted'
  | 'checkin_reviewed'
  | 'reschedule_requested'
  | 'reschedule_answered'
  | 'appointment_requested'
  | 'appointment_request_answered';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  ref_id: string | null;
  data: {
    name?: string;
    client_id?: string;
    item?: string;
    status?: 'approved' | 'rejected' | 'accepted' | 'declined' | 'proposed' | 'unavailable';
    /** Pedido de primeira consulta: a pessoa ainda não é paciente (a ficha não abre). */
    first_visit?: boolean;
    offered?: boolean;
    title?: string;
    new?: boolean;
    preview?: string;
    from_nutritionist?: boolean;
    starts_at?: string;
    rescheduled?: boolean;
    /** Consulta nascida de um pedido do paciente (AGEN B). */
    from_request?: boolean;
    crn?: string;
    approved?: boolean;
    reason?: string;
    body?: string;
    updated?: boolean;
    guidance?: boolean;
    period_end?: string;
    proposed_starts_at?: string;
  };
  read_at: string | null;
  created_at: string;
}

const COLUMNS = 'id, kind, ref_id, data, read_at, created_at';

export async function listNotifications(limit = 30): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(COLUMNS)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as AppNotification[];
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
  if (error) throw error;
}

export async function deleteNotification(id: string): Promise<void> {
  const { error } = await supabase.from('notifications').delete().eq('id', id);
  if (error) throw error;
}

/** Escuta avisos novos ou atualizados do usuário. Devolve a função que para de escutar. */
export function subscribeNotifications(userId: string, onChange: (n: AppNotification) => void): () => void {
  const channel = supabase
    .channel(`notifications:${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        if (payload.eventType === 'DELETE') return;
        onChange(payload.new as AppNotification);
      }
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/** Para onde o aviso leva ao ser aberto. */
export function notificationTarget(n: AppNotification): string {
  switch (n.kind) {
    case 'swap_requested':
    case 'patient_joined':
      return n.data.client_id ? `/perfil?tab=patients&paciente=${n.data.client_id}` : '/perfil?tab=patients';
    case 'swap_answered':
    case 'plan_updated':
      return '/perfil?tab=plan';
    case 'plan_item_removed':
      // Para o nutricionista vem o paciente (client_id); para o paciente, o próprio plano.
      return n.data.client_id ? `/perfil?tab=patients&paciente=${n.data.client_id}` : '/perfil?tab=plan';
    case 'goals_updated':
      return '/perfil?tab=nutrition';
    case 'appointment_scheduled':
    case 'appointment_canceled':
    case 'appointment_reminder':
      // O paciente vê as consultas no painel; o nutricionista, no detalhe do paciente.
      return n.data.client_id && useAuthStore.getState().user?.type === 'Nutritionist'
        ? `/perfil?tab=patients&paciente=${n.data.client_id}`
        : '/perfil';
    case 'verification_requested':
      return '/admin?tab=crn';
    case 'anamnesis_submitted':
      return n.data.client_id ? `/perfil?tab=patients&paciente=${n.data.client_id}&ver=anamnesis` : '/perfil?tab=patients';
    case 'anamnesis_reviewed':
      return '/anamnese';
    case 'care_note_shared':
      return '/evolucao';
    case 'checkin_available':
    case 'checkin_reminder':
    case 'checkin_reviewed':
      return n.ref_id ? `/checkin?id=${n.ref_id}` : '/checkin';
    case 'appointment_requested':
      if (n.data.first_visit) return '/perfil?tab=agenda';
      return n.data.client_id ? `/perfil?tab=patients&paciente=${n.data.client_id}&ver=appointments` : '/perfil';
    case 'appointment_request_answered':
      return n.data.status === 'unavailable' ? '/nutricionistas' : '/perfil#pedir-consulta';
    case 'reschedule_requested':
      return n.data.client_id ? `/perfil?tab=patients&paciente=${n.data.client_id}&ver=appointments` : '/perfil?tab=patients';
    case 'reschedule_answered':
      return n.data.client_id && useAuthStore.getState().user?.type === 'Nutritionist'
        ? `/perfil?tab=patients&paciente=${n.data.client_id}&ver=appointments`
        : '/perfil';
    case 'checkin_submitted':
      return n.data.client_id ? `/perfil?tab=patients&paciente=${n.data.client_id}&ver=checkins` : '/perfil?tab=patients';
    case 'announcement':
      return '/';
    case 'message':
      // Mensagem do nutricionista: o paciente abre a aba Mensagens; do paciente: o nutricionista abre a conversa dele.
      return n.data.from_nutritionist ? '/perfil?tab=messages' : `/perfil?tab=messages&com=${n.data.client_id ?? ''}`;
    default:
      return '/perfil';
  }
}
