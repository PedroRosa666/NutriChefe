// Quadro "Desde a última consulta" da ficha do paciente (frente 2, 06/12).
import { describe, expect, it } from 'vitest';
import { patientSnapshot, type SnapshotInput } from '../patient-snapshot';

const TODAY = '2026-12-10';
const NOW = new Date(2026, 11, 10, 15, 0).getTime();
/** Consulta em data/hora local, a `daysAgo` dias de hoje (negativo = no futuro). */
const appt = (daysAgo: number, status: 'scheduled' | 'canceled' = 'scheduled', hour = 10) => ({
  starts_at: new Date(2026, 11, 10 - daysAgo, hour, 0).toISOString(),
  status,
});
const entry = (date: string, calories: number) => ({ date, servings: 1, perServing: { calories } });
const base: SnapshotInput = {
  today: TODAY,
  now: NOW,
  appointments: [],
  entries: [],
  weights: [],
  targetWeight: null,
  calorieGoal: null,
  adherence: null,
};
const snap = (over: Partial<SnapshotInput>) => patientSnapshot({ ...base, ...over });
const summary = (planned: number, percent: number | null, marked = 1) => ({ planned, percent, ate: marked, other: 0, skipped: 0 });

describe('período do quadro', () => {
  it('sem consulta passada usa os últimos 7 dias', () => {
    const s = snap({});
    expect(s.since).toBeNull();
    expect(s.periodStart).toBe('2026-12-04');
    expect(s.periodDays).toBe(7);
    expect(s.capped).toBe(false);
  });

  it('com consulta passada conta desde o dia dela', () => {
    const s = snap({ appointments: [appt(10), appt(3)] });
    expect(s.since).toBe('2026-12-07');
    expect(s.periodStart).toBe('2026-12-07');
    expect(s.periodDays).toBe(4);
  });

  it('consulta cancelada não conta', () => {
    expect(snap({ appointments: [appt(3, 'canceled')] }).since).toBeNull();
  });

  it('consulta há 45 dias corta em 30', () => {
    const s = snap({ appointments: [appt(45)] });
    expect(s.since).toBe('2026-10-26');
    expect(s.capped).toBe(true);
    expect(s.periodStart).toBe('2026-11-11');
    expect(s.periodDays).toBe(30);
  });
});

describe('peso', () => {
  it('base antes do período, variação e quanto falta', () => {
    const s = snap({
      weights: [
        { logged_on: '2026-11-20', weight_kg: 80 },
        { logged_on: '2026-12-08', weight_kg: 78 },
      ],
      targetWeight: 70,
    });
    expect(s.weight).toEqual({ current: 78, delta: -2, toTarget: 8, target: 70, newInPeriod: true });
  });

  it('só peso depois do início: base é o primeiro do período', () => {
    const s = snap({
      weights: [
        { logged_on: '2026-12-05', weight_kg: 81 },
        { logged_on: '2026-12-09', weight_kg: 80 },
      ],
    });
    expect(s.weight?.delta).toBe(-1);
    expect(s.weight?.toTarget).toBeNull();
  });

  it('sem peso nenhum: null', () => {
    expect(snap({}).weight).toBeNull();
  });

  it('só peso antigo: sem peso novo e sem variação', () => {
    const s = snap({ weights: [{ logged_on: '2026-11-01', weight_kg: 75 }] });
    expect(s.weight).toEqual({ current: 75, delta: null, toTarget: null, target: null, newInPeriod: false });
  });
});

describe('registro e calorias', () => {
  it('conta os dias com registro e faz a média só deles', () => {
    const s = snap({
      entries: [entry('2026-12-09', 600), entry('2026-12-09', 400), entry('2026-12-10', 2000), entry('2026-11-01', 9999)],
      calorieGoal: 2000,
    });
    expect(s.logging).toEqual({ days: 2, of: 7 });
    expect(s.calories).toEqual({ avg: 1500, pct: 75 });
  });

  it('sem registro: calorias null e registro 0 de 7', () => {
    const s = snap({});
    expect(s.calories).toBeNull();
    expect(s.logging).toEqual({ days: 0, of: 7 });
  });

  it('sem meta: média sem porcentagem', () => {
    expect(snap({ entries: [entry('2026-12-10', 1000)] }).calories).toEqual({ avg: 1000, pct: null });
  });
});

describe('adesão', () => {
  it('falha ao carregar: unknown (nunca some como se não houvesse plano)', () => {
    expect(snap({ adherence: 'error' }).adherence).toBe('unknown');
  });

  it('null sem plano', () => {
    expect(snap({ adherence: null }).adherence).toBeNull();
  });

  it('poucos dados com menos de 6 refeições previstas', () => {
    const s = snap({ adherence: { current: summary(5, 40), previous: summary(0, null, 0) } });
    expect(s.adherence).toEqual({ percent: 40, fewData: true, planned: 5, delta: null });
  });

  it('variação só quando a semana anterior teve marcações', () => {
    expect((snap({ adherence: { current: summary(14, 60), previous: summary(14, 50) } }).adherence as { delta: number | null }).delta).toBe(10);
    expect((snap({ adherence: { current: summary(14, 60), previous: summary(14, 0, 0) } }).adherence as { delta: number | null }).delta).toBeNull();
  });
});

describe('próxima consulta', () => {
  it('a mais cedo no futuro, ignorando canceladas', () => {
    const later = appt(-5);
    const sooner = appt(-2);
    const s = snap({ appointments: [appt(3), later, appt(-1, 'canceled'), sooner] });
    expect(s.next).toEqual({ starts_at: sooner.starts_at });
  });

  it('nenhuma marcada: null', () => {
    expect(snap({ appointments: [appt(3)] }).next).toBeNull();
  });

  it('lista de consultas falhou: unknown e últimos 7 dias', () => {
    const s = snap({ appointments: null });
    expect(s.next).toBe('unknown');
    expect(s.since).toBeNull();
    expect(s.periodDays).toBe(7);
  });
});
