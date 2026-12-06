// Consulta já terminada (frente 5, 13/12): a que está acontecendo agora não é a "última consulta".
const DEFAULT_DURATION_MIN = 60;

export function isPastAppointment(a: { starts_at: string; duration_min?: number | null }, now: Date): boolean {
  const minutes = a.duration_min && a.duration_min > 0 ? a.duration_min : DEFAULT_DURATION_MIN;
  return new Date(a.starts_at).getTime() + minutes * 60_000 <= now.getTime();
}
