import { describe, expect, it } from 'vitest';
import { isPastAppointment } from '../appointment-time';

const now = new Date('2026-12-13T15:00:00Z');
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

describe('isPastAppointment', () => {
  it('consulta em andamento não é passada', () => {
    expect(isPastAppointment({ starts_at: minutesAgo(10), duration_min: 60 }, now)).toBe(false);
  });
  it('consulta que terminou é passada', () => {
    expect(isPastAppointment({ starts_at: minutesAgo(61), duration_min: 60 }, now)).toBe(true);
  });
  it('sem duração vale 60 minutos', () => {
    expect(isPastAppointment({ starts_at: minutesAgo(59) }, now)).toBe(false);
    expect(isPastAppointment({ starts_at: minutesAgo(61), duration_min: null }, now)).toBe(true);
  });
  it('consulta futura não é passada', () => {
    expect(isPastAppointment({ starts_at: minutesAgo(-30), duration_min: 30 }, now)).toBe(false);
  });
});
