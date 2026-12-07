// Funil de ativação do painel do administrador: percentuais e a etapa com a maior queda.
// Os números vêm de admin_activation_funnel (banco); aqui só a conta da tela.

export type FunnelDays = 30 | 90 | 365;
export type FunnelStep = { key: string; count: number };
export type ActivationFunnel = {
  days: FunnelDays;
  client: { steps: FunnelStep[]; too_recent: number };
  nutritionist: { steps: FunnelStep[] };
};

export type FunnelRow = FunnelStep & {
  /** Percentual sobre a primeira etapa, inteiro (0 quando ninguém começou). */
  pctOfStart: number;
  /** Quantos chegaram à etapa anterior e não a esta. */
  dropped: number;
  /** A maior queda em taxa (dropped / anterior); empate fica com a primeira. */
  isBiggestDrop: boolean;
};

export function funnelRows(steps: FunnelStep[]): FunnelRow[] {
  const start = steps[0]?.count ?? 0;
  let biggest = -1;
  let biggestRate = 0;
  steps.forEach((step, i) => {
    const prev = i > 0 ? steps[i - 1].count : 0;
    if (prev <= 0) return;
    const rate = (prev - step.count) / prev;
    if (rate > biggestRate) {
      biggestRate = rate;
      biggest = i;
    }
  });
  return steps.map((step, i) => ({
    ...step,
    pctOfStart: start > 0 ? Math.round((step.count / start) * 100) : 0,
    dropped: i > 0 ? Math.max(0, steps[i - 1].count - step.count) : 0,
    isBiggestDrop: i === biggest,
  }));
}
