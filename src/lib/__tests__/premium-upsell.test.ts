import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREMIUM_ORDER,
  mentoringRoute,
  premiumFeatureOrder,
  premiumLink,
  premiumRoute,
  showNutritionistUpsell,
  subscribeButton,
} from '../premium-upsell';

const base = { isNutritionist: true, loaded: true, nutritionistPro: false, isDemo: false, isAdmin: false };

describe('showNutritionistUpsell', () => {
  it('nutricionista grátis, com o plano carregado, vê o convite', () => {
    expect(showNutritionistUpsell(base)).toBe(true);
  });

  it.each([
    ['paciente', { isNutritionist: false }],
    ['plano ainda carregando', { loaded: false }],
    ['já tem o Premium', { nutritionistPro: true }],
    ['demonstração', { isDemo: true }],
    ['administrador', { isAdmin: true }],
  ])('%s não vê', (_, patch) => {
    expect(showNutritionistUpsell({ ...base, ...patch })).toBe(false);
  });
});

describe('premiumFeatureOrder', () => {
  it('o recurso de origem vai para o topo, sem repetir nenhum', () => {
    const { order, from } = premiumFeatureOrder('checkins');
    expect(from).toBe('checkins');
    expect(order[0]).toBe('checkins');
    expect(order).toHaveLength(9);
    expect(new Set(order).size).toBe(9);
  });

  it('valor desconhecido ou ausente: ordem padrão e sem origem', () => {
    for (const de of ['xyz', '', null, '__proto__']) {
      expect(premiumFeatureOrder(de)).toEqual({ order: DEFAULT_PREMIUM_ORDER, from: null });
    }
  });

  it('ordem padrão', () => {
    expect(DEFAULT_PREMIUM_ORDER).toEqual([
      'pacientes', 'agenda', 'primeira-consulta', 'checkins', 'ia-plano', 'assistente', 'pdf', 'fila', 'destaque',
    ]);
  });
});

describe('links e rotas', () => {
  it('premiumLink', () => {
    expect(premiumLink()).toBe('/premium');
    expect(premiumLink('pdf')).toBe('/premium?de=pdf');
  });

  it('premiumRoute: visitante entra, paciente vai à venda dele, nutricionista fica', () => {
    expect(premiumRoute({ loggedIn: false, isNutritionist: false })).toBe('login');
    expect(premiumRoute({ loggedIn: true, isNutritionist: false })).toBe('patient');
    expect(premiumRoute({ loggedIn: true, isNutritionist: true })).toBe('page');
  });

  it('mentoringRoute: com IA é o chat; nutricionista sem IA vai a /premium; paciente sem IA vê a venda dele', () => {
    expect(mentoringRoute({ isNutritionist: true, hasAIAccess: true })).toBe('chat');
    expect(mentoringRoute({ isNutritionist: false, hasAIAccess: true })).toBe('chat');
    expect(mentoringRoute({ isNutritionist: true, hasAIAccess: false })).toBe('premium');
    expect(mentoringRoute({ isNutritionist: false, hasAIAccess: false })).toBe('patient-upgrade');
  });
});

describe('subscribeButton', () => {
  it('enquanto os planos carregam, diz carregando (nunca "Em breve")', () => {
    expect(subscribeButton({ plansLoading: true, available: false, checkingOut: false })).toBe('loading');
  });
  it('planos carregados: assinar quando há preço, em breve quando não há', () => {
    expect(subscribeButton({ plansLoading: false, available: true, checkingOut: false })).toBe('subscribe');
    expect(subscribeButton({ plansLoading: false, available: false, checkingOut: false })).toBe('soon');
  });
  it('indo para o pagamento: carregando', () => {
    expect(subscribeButton({ plansLoading: false, available: true, checkingOut: true })).toBe('loading');
  });
});
