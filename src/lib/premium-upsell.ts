// Premium Nutricionista no momento certo (docs/superpowers/specs/2026-12-07-premium-nutricionista-design.md):
// quem vê o convite, em que ordem a página /premium mostra os recursos e para onde vai cada tipo de conta.

export type PremiumFeature =
  | 'pacientes'
  | 'agenda'
  | 'primeira-consulta'
  | 'checkins'
  | 'ia-plano'
  | 'assistente'
  | 'pdf'
  | 'fila'
  | 'destaque';

export const DEFAULT_PREMIUM_ORDER: PremiumFeature[] = [
  'pacientes',
  'agenda',
  'primeira-consulta',
  'checkins',
  'ia-plano',
  'assistente',
  'pdf',
  'fila',
  'destaque',
];

/**
 * Convite ao Premium Nutricionista: só para nutricionista sem o plano, depois que o plano carregou (para não
 * piscar), e nunca na demonstração nem para o administrador (os dois já têm tudo liberado).
 */
export function showNutritionistUpsell(s: {
  isNutritionist: boolean;
  loaded: boolean;
  nutritionistPro: boolean;
  isDemo: boolean;
  isAdmin: boolean;
}): boolean {
  return s.isNutritionist && s.loaded && !s.nutritionistPro && !s.isDemo && !s.isAdmin;
}

const isFeature = (de: string | null): de is PremiumFeature =>
  de !== null && (DEFAULT_PREMIUM_ORDER as string[]).includes(de);

/** `?de=` da página: o recurso que trouxe a pessoa vai para o topo; valor desconhecido = ordem padrão. */
export function premiumFeatureOrder(de: string | null): { order: PremiumFeature[]; from: PremiumFeature | null } {
  if (!isFeature(de)) return { order: DEFAULT_PREMIUM_ORDER, from: null };
  return { order: [de, ...DEFAULT_PREMIUM_ORDER.filter((f) => f !== de)], from: de };
}

export const premiumLink = (de?: PremiumFeature): string => (de ? `/premium?de=${de}` : '/premium');

/** /premium: visitante entra antes; paciente vai à venda dele (/mentoria-ia); nutricionista fica. */
export function premiumRoute(s: { loggedIn: boolean; isNutritionist: boolean }): 'login' | 'patient' | 'page' {
  if (!s.loggedIn) return 'login';
  return s.isNutritionist ? 'page' : 'patient';
}

/** /mentoria-ia: com IA liberada é o chat; sem IA, o nutricionista vai a /premium e o paciente vê a venda dele. */
export function mentoringRoute(s: { isNutritionist: boolean; hasAIAccess: boolean }): 'chat' | 'premium' | 'patient-upgrade' {
  if (s.hasAIAccess) return 'chat';
  return s.isNutritionist ? 'premium' : 'patient-upgrade';
}

/** Botão de assinar: "carregando" enquanto os planos vêm (nunca "Em breve" de passagem) ou indo ao pagamento. */
export function subscribeButton(s: { plansLoading: boolean; available: boolean; checkingOut: boolean }): 'loading' | 'subscribe' | 'soon' {
  if (s.plansLoading || s.checkingOut) return 'loading';
  return s.available ? 'subscribe' : 'soon';
}
