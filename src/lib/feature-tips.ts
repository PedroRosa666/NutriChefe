// Dicas no momento certo (descoberta de recursos, 05/12): uma por tela, só enquanto o recurso não foi
// usado, até a pessoa dizer "Entendi" e sem repetir o que o cartão "Comece por aqui" já mostra.
import type { FeatureId } from './feature-usage';

export type TipId =
  | 'diary_photo'
  | 'plan_shopping'
  | 'recipe_cooking'
  | 'chat_booking'
  | 'editor_generator'
  | 'patient_checkins'
  | 'agenda_requests';

/** Recurso que cada dica ensina (null = dica de orientação, some só com "Entendi"). */
export const TIPS: Record<TipId, { feature: FeatureId | null }> = {
  diary_photo: { feature: 'photo_calories' },
  plan_shopping: { feature: 'shopping_from_plan' },
  recipe_cooking: { feature: 'cooking_mode' },
  chat_booking: { feature: null },
  editor_generator: { feature: 'plan_builder' },
  patient_checkins: { feature: 'checkins' },
  agenda_requests: { feature: null },
};

/** Mensagens do paciente: a conversa que ganha a dica de consulta (uma por tela: só a primeira que pode pedir). */
export function bookingTipTarget(nutritionistIds: string[], bookable: Set<string>, pending: Set<string>): string | null {
  return nutritionistIds.find((id) => bookable.has(id) && !pending.has(id)) ?? null;
}

export function tipVisible(tip: TipId, used: Set<FeatureId>, dismissed: boolean, startHereShowing: Set<FeatureId>): boolean {
  if (dismissed) return false;
  const feature = TIPS[tip].feature;
  if (feature === null) return true;
  return !used.has(feature) && !startHereShowing.has(feature);
}
