// Comemorações do paciente (frente 4, 06/12): quando comemorar e o que já foi comemorado.
// Cada momento acontece uma vez por evento; a memória fica no aparelho, por usuário (trocar de
// aparelho pode repetir uma comemoração, aceito no desenho). Nada disso vai ao banco.

/** Meta do dia batida: kcal de hoje entre 90% e 110% da meta (inclusive). */
export function isGoalReached(kcal: number, goal: number): boolean {
  if (!(goal > 0)) return false;
  return kcal >= goal * 0.9 && kcal <= goal * 1.1;
}

/**
 * Conquistas desbloqueadas desde a última visita. Sem registro anterior (primeira visita depois da
 * publicação) não comemora nada: só se guarda o que já existe.
 */
export function newlyUnlocked(seen: string[] | null, unlocked: string[]): string[] {
  if (!seen) return [];
  const before = new Set(seen);
  return unlocked.filter((k) => !before.has(k));
}

/** A sequência subiu acima do último valor visto (queda ou valor igual não comemora). */
export function streakGrew(seen: number | null, now: number): boolean {
  return seen !== null && now > seen;
}

export interface CelebrationState {
  /** Dia (AAAA-MM-DD) em que a meta já foi comemorada. */
  goalDay?: string;
  achievements?: string[];
  streak?: number;
}

const keyFor = (userId: string) => `nc:celebrations:${userId}`;

function defaultStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function readCelebrations(userId: string, storage: Storage | null = defaultStorage()): CelebrationState {
  if (!storage) return {};
  try {
    const raw = storage.getItem(keyFor(userId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    // Confere cada campo: valor estragado vira "não visto", nunca erro na tela.
    const p = parsed as Record<string, unknown>;
    const state: CelebrationState = {};
    if (typeof p.goalDay === 'string') state.goalDay = p.goalDay;
    if (Array.isArray(p.achievements)) state.achievements = p.achievements.filter((k): k is string => typeof k === 'string');
    if (typeof p.streak === 'number' && Number.isFinite(p.streak)) state.streak = p.streak;
    return state;
  } catch {
    return {};
  }
}

export function writeCelebrations(
  userId: string,
  patch: Partial<CelebrationState>,
  storage: Storage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(keyFor(userId), JSON.stringify({ ...readCelebrations(userId, storage), ...patch }));
  } catch {
    // Sem espaço ou bloqueado: a comemoração pode repetir, nada quebra.
  }
}
