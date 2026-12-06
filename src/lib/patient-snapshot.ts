// Quadro "Desde a última consulta" da ficha do paciente (frente 2, 06/12): o que mudou desde a
// última consulta (ou nos últimos 7 dias) e a próxima consulta. Função pura, sem tela nem banco.
import { MIN_PLANNED_FOR_PERCENT } from './adherence';

interface AdherenceLike {
  planned?: number;
  percent: number | null;
  ate: number;
  other: number;
  skipped: number;
}

export interface SnapshotInput {
  /** Hoje, YYYY-MM-DD no fuso do navegador. */
  today: string;
  now: number;
  /** Consultas do paciente; null = a busca falhou. */
  appointments: { starts_at: string; status: 'scheduled' | 'canceled' }[] | null;
  entries: { date: string; servings: number; perServing: { calories: number } }[];
  /** Em ordem crescente de data. */
  weights: { logged_on: string; weight_kg: number }[];
  targetWeight: number | null;
  calorieGoal: number | null;
  /** Adesão ao plano do nutricionista; null = sem plano; 'error' = não carregou. */
  adherence: { current: AdherenceLike & { planned: number }; previous: AdherenceLike } | null | 'error';
}

export interface PatientSnapshot {
  /** Data da última consulta passada (null = sem consulta: últimos 7 dias). */
  since: string | null;
  /** Período cortado nos 30 dias que a ficha carrega. */
  capped: boolean;
  periodStart: string;
  periodDays: number;
  weight: { current: number; delta: number | null; toTarget: number | null; target: number | null; newInPeriod: boolean } | null;
  logging: { days: number; of: number };
  calories: { avg: number; pct: number | null } | null;
  adherence: { percent: number | null; fewData: boolean; planned: number; delta: number | null } | null | 'unknown';
  next: { starts_at: string } | null | 'unknown';
}

/** Dias que a ficha carrega do diário (`getPatientData(..., 30)`). */
const MAX_DAYS = 30;
const DEFAULT_DAYS = 7;

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + n));
};
const daysBetween = (from: string, to: string) => {
  const [a, b] = [from, to].map((iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  });
  return Math.round((b - a) / 86400000);
};
const round1 = (n: number) => Math.round(n * 10) / 10;

export function patientSnapshot(input: SnapshotInput): PatientSnapshot {
  const { today, now } = input;
  const scheduled = (input.appointments ?? []).filter((a) => a.status === 'scheduled');
  const past = scheduled.filter((a) => Date.parse(a.starts_at) < now).sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
  const upcoming = scheduled.filter((a) => Date.parse(a.starts_at) >= now).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));

  const since = past.length ? localDate(new Date(past[0].starts_at)) : null;
  const oldest = addDays(today, -(MAX_DAYS - 1));
  const capped = since !== null && since < oldest;
  const periodStart = since === null ? addDays(today, -(DEFAULT_DAYS - 1)) : capped ? oldest : since;
  const periodDays = daysBetween(periodStart, today) + 1;

  // Peso: o último contra o registrado mais perto do início do período (antes dele ou no dia; senão o primeiro depois).
  let weight: PatientSnapshot['weight'] = null;
  if (input.weights.length) {
    const last = input.weights[input.weights.length - 1];
    const before = input.weights.filter((w) => w.logged_on <= periodStart);
    const baseLog = before.length ? before[before.length - 1] : input.weights.find((w) => w.logged_on > periodStart)!;
    weight = {
      current: last.weight_kg,
      delta: baseLog === last ? null : round1(last.weight_kg - baseLog.weight_kg),
      toTarget: input.targetWeight == null ? null : round1(last.weight_kg - input.targetWeight),
      target: input.targetWeight ?? null,
      newInPeriod: input.weights.some((w) => w.logged_on >= periodStart),
    };
  }

  // Total de cada dia arredondado a 0,1 antes da média: o mesmo número do gráfico de 7 dias.
  const perDay = new Map<string, number>();
  for (const e of input.entries) {
    if (e.date < periodStart || e.date > today) continue;
    perDay.set(e.date, (perDay.get(e.date) ?? 0) + e.perServing.calories * e.servings);
  }
  const days = perDay.size;
  const total = [...perDay.values()].reduce((sum, kcal) => sum + Math.round(kcal * 10) / 10, 0);
  const avg = days ? Math.round(total / days) : 0;
  const calories = days ? { avg, pct: input.calorieGoal ? Math.round((avg / input.calorieGoal) * 100) : null } : null;

  let adherence: PatientSnapshot['adherence'] = null;
  if (input.adherence === 'error') {
    adherence = 'unknown';
  } else if (input.adherence) {
    const { current, previous } = input.adherence;
    // Mesma regra do bloco de adesão: só compara se a semana anterior teve marcações.
    const previousMarked = previous.ate + previous.other + previous.skipped > 0;
    adherence = {
      percent: current.percent,
      fewData: current.planned < MIN_PLANNED_FOR_PERCENT,
      planned: current.planned,
      delta: current.percent === null || previous.percent === null || !previousMarked ? null : current.percent - previous.percent,
    };
  }

  return {
    since,
    capped,
    periodStart,
    periodDays,
    weight,
    logging: { days, of: periodDays },
    calories,
    adherence,
    next: input.appointments === null ? 'unknown' : upcoming.length ? { starts_at: upcoming[0].starts_at } : null,
  };
}
