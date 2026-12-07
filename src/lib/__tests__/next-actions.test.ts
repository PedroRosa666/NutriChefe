import { describe, expect, it } from 'vitest';
import { buildNextActions, type NextActionsInput } from '../next-actions';

const base: NextActionsInput = {
  nowTime: '14:00',
  proposals: [],
  checkins: [],
  anamneses: [],
  activeNutritionists: ['n1'],
  plan: 'none',
  missingHealth: [],
  diary: { any: true, today: true },
  notifications: [],
};

const kinds = (input: Partial<NextActionsInput>) => buildNextActions({ ...base, ...input }).actions.map((a) => a.kind);

describe('próximas ações', () => {
  it('paciente novo, sem plano e sem nutricionista, recebe ações executáveis (DIA 01)', () => {
    const r = buildNextActions({ ...base, activeNutritionists: [], missingHealth: ['height', 'goal'], diary: { any: false, today: false } });
    expect(r.actions.map((a) => a.kind)).toEqual(['profile', 'connect', 'first_meal']);
    expect(r.actions.every((a) => a.to.startsWith('/'))).toBe(true);
    expect(r.actions[0].params.fields).toBe('height,goal');
    expect(r.unavailable).toEqual([]);
  });

  it('refeição do plano: só a que tinha horário e já passou, sem marcação, e abre o bloco certo (DIA 02)', () => {
    const plan = {
      meals: [
        { id: 'cafe', name: 'Café', time: '07:00' },
        { id: 'almoco', name: 'Almoço', time: '12:30' },
        { id: 'lanche', name: 'Lanche', time: null },
        { id: 'jantar', name: 'Jantar', time: '19:30' },
      ],
      checkedMealIds: ['cafe'],
    };
    const r = buildNextActions({ ...base, plan });
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0]).toMatchObject({ kind: 'meal', to: '/perfil?tab=plan&refeicao=almoco', params: { meal: 'Almoço', time: '12:30' } });
    // Tudo marcado ou nada no passado: nenhuma cobrança.
    expect(kinds({ plan: { ...plan, checkedMealIds: ['cafe', 'almoco'] } })).toEqual([]);
    expect(kinds({ plan, nowTime: '06:00' })).toEqual([]);
  });

  it('fonte que falhou vira indisponível, nunca lista vazia de sucesso (DIA 05)', () => {
    const r = buildNextActions({ ...base, checkins: null, plan: null, missingHealth: null });
    expect(r.unavailable.sort()).toEqual(['checkins', 'plan', 'profile']);
  });

  it('check-in com prazo vem antes do pedido do nutricionista, da configuração e da rotina', () => {
    const r = buildNextActions({
      ...base,
      activeNutritionists: [],
      missingHealth: ['weight'],
      checkins: [{ id: 'c1', status: 'available', period_end: '2026-12-07', open: true, nutritionistName: 'Ana' }],
      notifications: [{ id: 'x', kind: 'plan_updated', read_at: null, created_at: '2026-12-01T10:00:00Z' }],
    });
    expect(r.actions.map((a) => a.kind)).toEqual(['checkin', 'plan_version', 'profile', 'connect']);
    expect(r.actions[1].notificationId).toBe('x');
  });

  it('check-in fora do prazo ou já enviado e anamnese de vínculo encerrado não aparecem', () => {
    expect(kinds({
      checkins: [
        { id: 'a', status: 'available', period_end: '2026-11-01', open: false, nutritionistName: null },
        { id: 'b', status: 'submitted', period_end: '2026-12-07', open: true, nutritionistName: null },
      ],
      anamneses: [
        { id: 'x', status: 'draft', nutritionist_id: 'old', nutritionistName: null },
        { id: 'y', status: 'submitted', nutritionist_id: 'n1', nutritionistName: null },
      ],
    })).toEqual([]);
    expect(kinds({ anamneses: [{ id: 'z', status: 'draft', nutritionist_id: 'n1', nutritionistName: 'Ana' }] })).toEqual(['anamnesis']);
  });

  it('aviso já lido não vira ação; sem plano, lembrete do diário só depois das 11h e sem registro hoje', () => {
    expect(kinds({ notifications: [{ id: 'x', kind: 'plan_updated', read_at: '2026-12-01', created_at: '2026-12-01' }] })).toEqual([]);
    expect(kinds({ diary: { any: true, today: false }, nowTime: '10:00' })).toEqual([]);
    expect(kinds({ diary: { any: true, today: false }, nowTime: '11:30' })).toEqual(['log_today']);
  });
});

describe('primeira consulta pedida (frente 6)', () => {
  it('pedido de primeira consulta aberto tira a ação de conectar com nutricionista', () => {
    expect(kinds({ activeNutritionists: [] })).toContain('connect');
    expect(kinds({ activeNutritionists: [], firstVisitPending: true })).not.toContain('connect');
  });
});
