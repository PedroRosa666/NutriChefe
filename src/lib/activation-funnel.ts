// Funil de ativação do painel do administrador: percentuais e a etapa com a maior queda.
// Os números vêm de admin_activation_funnel (banco); aqui só a conta da tela.

export type FunnelDays = 30 | 90 | 365;
export type FunnelStep = { key: string; count: number };
export type ActivationFunnel = {
  days: FunnelDays;
  client: { steps: FunnelStep[]; too_recent: number };
  nutritionist: { steps: FunnelStep[]; premium_new: number; premium_active: number };
};

export type FunnelRow = FunnelStep & {
  /** Percentual sobre a primeira etapa, inteiro (0 quando ninguém começou). */
  pctOfStart: number;
  /** Quantos chegaram à etapa anterior e não a esta. */
  dropped: number;
  /** A maior queda em taxa (dropped / anterior); empate fica com a primeira. */
  isBiggestDrop: boolean;
};

/**
 * `pendingLast`: contas que chegaram à penúltima etapa e ainda estão no prazo da última
 * (paciente com menos de 7 dias). Não contam como desistência nem na taxa de queda.
 */
export function funnelRows(steps: FunnelStep[], pendingLast = 0): FunnelRow[] {
  const start = steps[0]?.count ?? 0;
  const last = steps.length - 1;
  // Quem podia ter chegado à etapa i (a anterior, sem os que ainda estão no prazo da última).
  const base = (i: number) => Math.max(0, steps[i - 1].count - (i === last ? pendingLast : 0));
  const dropped = (i: number) => (i > 0 ? Math.max(0, base(i) - steps[i].count) : 0);
  let biggest = -1;
  let biggestRate = 0;
  steps.forEach((_, i) => {
    if (i === 0 || base(i) <= 0) return;
    const rate = dropped(i) / base(i);
    if (rate > biggestRate) {
      biggestRate = rate;
      biggest = i;
    }
  });
  return steps.map((step, i) => ({
    ...step,
    pctOfStart: start > 0 ? Math.round((step.count / start) * 100) : 0,
    dropped: dropped(i),
    isBiggestDrop: i === biggest,
  }));
}
