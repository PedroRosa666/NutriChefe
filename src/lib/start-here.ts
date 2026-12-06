// Cartão "Comece por aqui" (descoberta de recursos, 05/12): quais recursos mostrar a cada perfil,
// quando cada um conta como feito e quando o cartão aparece. Função pura, sem tela nem banco.
import type { FeatureId } from './feature-usage';

/** O que já se sabe do banco ou da tela (campo ausente = não se sabe; só o uso local decide). */
export interface StartHereSignals {
  /** CRN enviado ou aprovado. */
  crnApproved?: boolean;
  profileComplete?: boolean;
  patients?: number;
  firstPatientId?: string | null;
  hasNutritionistPlan?: boolean;
  hasOfficeHours?: boolean;
  hasCheckins?: boolean;
  hasAiChat?: boolean;
}

export type StartHereId = FeatureId | 'crn';

export interface StartHereItem {
  id: StartHereId;
  to: string;
  done: boolean;
  /** Recurso pago para quem ainda não tem Premium (mostra a coroa). */
  premium: boolean;
}

const DAYS_VISIBLE = 30;
const DAY = 24 * 60 * 60 * 1000;

/** Recursos pagos de cada perfil. */
const PAID = new Set<StartHereId>(['nutribot', 'photo_calories', 'office_hours', 'checkins']);

export function startHereItems(
  role: 'client' | 'nutritionist',
  s: StartHereSignals,
  used: Set<FeatureId>,
  opts: { premium: boolean },
): StartHereItem[] {
  const usedOr = (id: FeatureId, signal?: boolean) => used.has(id) || signal === true;
  const raw: Omit<StartHereItem, 'premium'>[] =
    role === 'client'
      ? [
          { id: 'plan_view', to: '/perfil?tab=plan', done: usedOr('plan_view') },
          { id: 'shopping_from_plan', to: '/perfil?tab=plan', done: usedOr('shopping_from_plan') },
          { id: 'nutribot', to: '/mentoria-ia', done: usedOr('nutribot', s.hasAiChat) },
          { id: 'photo_calories', to: '/perfil?tab=nutrition&adicionar=1', done: usedOr('photo_calories') },
          { id: 'pantry', to: '/#o-que-tem-em-casa', done: usedOr('pantry') },
          { id: 'cooking_mode', to: '/', done: usedOr('cooking_mode') },
        ]
      : (() => {
          // Plano e check-ins são por paciente: sem paciente (sabido), convidar primeiro; paciente ainda
          // desconhecido (carregando ou a busca falhou), a lista, nunca o atalho que já cria um convite.
          const ficha = (tab: string) =>
            s.firstPatientId
              ? `/perfil?tab=patients&paciente=${s.firstPatientId}&ver=${tab}`
              : startHereNeedsPatient(s)
                ? '/perfil?tab=patients&convidar=1'
                : '/perfil?tab=patients';
          return [
            { id: 'crn', to: '/perfil', done: s.crnApproved === true },
            { id: 'pro_profile', to: '/perfil?tab=professional', done: usedOr('pro_profile', s.profileComplete) },
            { id: 'invite', to: '/perfil?tab=patients&convidar=1', done: used.has('invite') || (s.patients ?? 0) > 0 },
            { id: 'plan_builder', to: ficha('plan'), done: usedOr('plan_builder', s.hasNutritionistPlan) },
            { id: 'office_hours', to: '/perfil?tab=agenda&secao=horarios', done: usedOr('office_hours', s.hasOfficeHours) },
            { id: 'checkins', to: ficha('checkins'), done: usedOr('checkins', s.hasCheckins) },
          ];
        })();
  return raw.map((i) => ({ ...i, premium: !opts.premium && PAID.has(i.id) }));
}

/** Sabe-se que o nutricionista não tem paciente (não confundir com "ainda não carregou"). */
export function startHereNeedsPatient(s: StartHereSignals): boolean {
  return s.patients === 0 || s.firstPatientId === null;
}

/** O cartão aparece até a pessoa esconder, terminar tudo ou passarem 30 dias da primeira vez que apareceu. */
export function startHereVisible(now: number, firstShown: number | null, hidden: boolean, items: StartHereItem[]): boolean {
  if (hidden || items.every((i) => i.done)) return false;
  return firstShown === null || now - firstShown <= DAYS_VISIBLE * DAY;
}
