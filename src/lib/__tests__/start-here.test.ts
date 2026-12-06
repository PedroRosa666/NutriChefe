// Cartão "Comece por aqui": itens por perfil, quando contam como feitos e quando o cartão aparece.
import { describe, expect, it } from 'vitest';
import { startHereItems, startHereNeedsPatient, startHereVisible } from '../start-here';
import type { FeatureId } from '../feature-usage';

const none = new Set<FeatureId>();
const ids = (role: 'client' | 'nutritionist') => startHereItems(role, {}, none, { premium: true }).map((i) => i.id);
const item = (list: ReturnType<typeof startHereItems>, id: string) => list.find((i) => i.id === id)!;
const DAY = 24 * 60 * 60 * 1000;

describe('itens do "Comece por aqui"', () => {
  it('paciente tem 6 recursos, nesta ordem', () => {
    expect(ids('client')).toEqual(['plan_view', 'shopping_from_plan', 'nutribot', 'photo_calories', 'pantry', 'cooking_mode']);
  });

  it('nutricionista tem 6 passos, nesta ordem', () => {
    expect(ids('nutritionist')).toEqual(['crn', 'pro_profile', 'invite', 'plan_builder', 'office_hours', 'checkins']);
  });

  it('uso neste aparelho marca como feito', () => {
    const list = startHereItems('client', {}, new Set<FeatureId>(['pantry']), { premium: true });
    expect(item(list, 'pantry').done).toBe(true);
    expect(item(list, 'cooking_mode').done).toBe(false);
  });

  it('dado do banco marca como feito (uso em outro aparelho)', () => {
    expect(item(startHereItems('client', { hasAiChat: true }, none, { premium: true }), 'nutribot').done).toBe(true);
    expect(item(startHereItems('nutritionist', { patients: 2 }, none, { premium: true }), 'invite').done).toBe(true);
    expect(item(startHereItems('nutritionist', { crnApproved: true }, none, { premium: true }), 'crn').done).toBe(true);
  });

  it('sem sinal e sem uso, nada está feito', () => {
    expect(startHereItems('nutritionist', {}, none, { premium: true }).some((i) => i.done)).toBe(false);
  });

  it('sem paciente, plano e check-ins levam ao convite', () => {
    const list = startHereItems('nutritionist', { patients: 0, firstPatientId: null }, none, { premium: true });
    expect(item(list, 'plan_builder').to).toBe('/perfil?tab=patients&convidar=1');
    expect(item(list, 'checkins').to).toBe('/perfil?tab=patients&convidar=1');
  });

  it('paciente ainda desconhecido (carregando ou falhou): lista de pacientes, nunca o convite automático', () => {
    const list = startHereItems('nutritionist', { patients: 3 }, none, { premium: true });
    expect(item(list, 'plan_builder').to).toBe('/perfil?tab=patients');
    expect(item(list, 'checkins').to).toBe('/perfil?tab=patients');
    expect(startHereNeedsPatient({ patients: 3 })).toBe(false);
    expect(startHereNeedsPatient({})).toBe(false);
    expect(startHereNeedsPatient({ patients: 0 })).toBe(true);
    expect(startHereNeedsPatient({ firstPatientId: null })).toBe(true);
  });

  it('com paciente, abre a ficha do primeiro na aba certa', () => {
    const list = startHereItems('nutritionist', { patients: 1, firstPatientId: 'p1' }, none, { premium: true });
    expect(item(list, 'plan_builder').to).toBe('/perfil?tab=patients&paciente=p1&ver=plan');
    expect(item(list, 'checkins').to).toBe('/perfil?tab=patients&paciente=p1&ver=checkins');
  });

  it('coroa só para recurso pago de quem não tem Premium', () => {
    expect(item(startHereItems('client', {}, none, { premium: false }), 'nutribot').premium).toBe(true);
    expect(item(startHereItems('client', {}, none, { premium: true }), 'nutribot').premium).toBe(false);
    expect(item(startHereItems('client', {}, none, { premium: false }), 'pantry').premium).toBe(false);
  });
});

describe('quando o cartão aparece', () => {
  const now = 100 * DAY;
  const pending = startHereItems('client', {}, none, { premium: true });
  const allDone = pending.map((i) => ({ ...i, done: true }));

  it('aparece na primeira vez e nos primeiros 30 dias', () => {
    expect(startHereVisible(now, null, false, pending)).toBe(true);
    expect(startHereVisible(now, now - 5 * DAY, false, pending)).toBe(true);
  });

  it('some depois de 30 dias da primeira exibição', () => {
    expect(startHereVisible(now, now - 31 * DAY, false, pending)).toBe(false);
  });

  it('some quando a pessoa esconde ou termina tudo', () => {
    expect(startHereVisible(now, null, true, pending)).toBe(false);
    expect(startHereVisible(now, null, false, allDone)).toBe(false);
  });
});
