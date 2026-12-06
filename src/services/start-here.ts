// Cartão "Comece por aqui": contagens leves para não mostrar como pendente o que a pessoa já fez em
// outro aparelho. Só contagem (head: true, sem trazer linhas). Cada uma falha sozinha: o campo fica
// sem valor e o item segue só pelo uso registrado neste aparelho.
import { supabase } from '../lib/supabase';
import type { StartHereSignals } from '../lib/start-here';

async function exists(query: PromiseLike<{ count: number | null; error: unknown }>): Promise<boolean | undefined> {
  try {
    const { count, error } = await query;
    return error ? undefined : (count ?? 0) > 0;
  } catch {
    return undefined;
  }
}

export async function loadStartHereSignals(role: 'client' | 'nutritionist', userId: string): Promise<StartHereSignals> {
  if (role === 'client') {
    const hasAiChat = await exists(
      supabase.from('ai_conversations').select('id', { count: 'exact', head: true }).eq('client_id', userId).not('last_message_at', 'is', null),
    );
    return { hasAiChat };
  }
  // Primeiro paciente ativo: destino de "montar um plano" e "ligar check-ins" (uma linha só).
  const firstPatient = Promise.resolve(
    supabase.from('nutritionist_clients').select('client_id').eq('nutritionist_id', userId).eq('status', 'active').order('created_at').limit(1).maybeSingle(),
  )
    .then(({ data, error }) => (error ? undefined : ((data?.client_id as string | undefined) ?? null)))
    .catch(() => undefined);
  const [hasNutritionistPlan, hasOfficeHours, hasCheckins, firstPatientId] = await Promise.all([
    exists(supabase.from('meal_plans').select('id', { count: 'exact', head: true }).eq('created_by', userId).neq('client_id', userId)),
    exists(supabase.from('availability_settings').select('nutritionist_id', { count: 'exact', head: true }).eq('nutritionist_id', userId)),
    exists(supabase.from('checkin_schedules').select('id', { count: 'exact', head: true }).eq('nutritionist_id', userId).eq('active', true)),
    firstPatient,
  ]);
  return { hasNutritionistPlan, hasOfficeHours, hasCheckins, firstPatientId };
}
