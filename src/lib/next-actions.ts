// DIA: próximas ações do Meu dia (plano de implementação, seção 10). Função pura: recebe o que cada
// fonte devolveu e monta a lista curta. Nada aqui é gravado: ação derivada ("perfil incompleto") vem
// da fonte principal; ação persistida (check-in, anamnese, aviso) usa o id de origem. Fonte que falhou
// chega como null e vira "indisponível" na tela, nunca "nada pendente".

export type NextActionKind =
  | 'checkin'
  | 'reschedule_proposal'
  | 'anamnesis'
  | 'plan_version'
  | 'guidance'
  | 'profile'
  | 'connect'
  | 'meal'
  | 'first_meal'
  | 'log_today';

/** Fontes consultadas; cada uma pode falhar sozinha. */
export type NextActionSource = 'appointments' | 'checkins' | 'anamnesis' | 'links' | 'plan' | 'profile' | 'diary';

/** 0 = prazo, 1 = pedido do nutricionista, 2 = configuração inicial, 3 = rotina (opcional). */
export type NextActionPriority = 0 | 1 | 2 | 3;

export interface NextAction {
  /** Estável por origem: a mesma ação não aparece duas vezes e "Agora não" lembra dela. */
  id: string;
  kind: NextActionKind;
  priority: NextActionPriority;
  /** Prazo (data civil AAAA-MM-DD), quando houver. */
  due: string | null;
  to: string;
  /** Valores para o texto (nome do nutricionista, nome e horário da refeição, campos que faltam). */
  params: Record<string, string>;
  /** Aviso de origem: abrir a ação marca como lido (conclui a ação). */
  notificationId?: string;
  /** Configuração e rotina podem ser dispensadas; prazo e pedido do nutricionista, não. */
  dismissible: boolean;
}

export interface NextActionsInput {
  /** Hora local "HH:MM" agora. */
  nowTime: string;
  /** Propostas de novo horário esperando o paciente (pedido de remarcação). */
  proposals: { id: string; whenLabel: string; date: string; nutritionistName: string | null }[] | null;
  checkins: { id: string; status: string; period_end: string; open: boolean; nutritionistName: string | null }[] | null;
  anamneses: { id: string; status: string; nutritionist_id: string; nutritionistName: string | null }[] | null;
  /** Ids dos nutricionistas com vínculo ativo. */
  activeNutritionists: string[] | null;
  /** Pedido de primeira consulta esperando resposta: já está a caminho de ter nutricionista. */
  firstVisitPending?: boolean;
  /**
   * Plano vigente hoje: blocos do dia com itens, horário (ou null) e os já marcados hoje.
   * 'none' = sem plano em vigor; null = não carregou.
   */
  plan: { meals: { id: string; name: string; time: string | null }[]; checkedMealIds: string[] } | 'none' | null;
  /** Campos do perfil de saúde que faltam; null = não carregou. */
  missingHealth: ('height' | 'weight' | 'goal' | 'activity')[] | null;
  /** Diário: há algum registro? há registro hoje? null = não carregou. */
  diary: { any: boolean; today: boolean } | null;
  notifications: { id: string; kind: string; read_at: string | null; created_at: string }[];
}

export interface NextActionsResult {
  actions: NextAction[];
  unavailable: NextActionSource[];
}

/** No máximo isto na tela: a lista não vira uma fila de cobranças. */
export const MAX_ACTIONS = 5;

export function buildNextActions(input: NextActionsInput): NextActionsResult {
  const actions: NextAction[] = [];
  const unavailable: NextActionSource[] = [];

  // Prazo: nutricionista propôs outro horário; a consulta só muda com o aceite.
  if (input.proposals === null) unavailable.push('appointments');
  else {
    for (const p of input.proposals) {
      actions.push({
        id: `reschedule:${p.id}`, kind: 'reschedule_proposal', priority: 0, due: p.date,
        to: '/perfil#proximas-consultas', params: { name: p.nutritionistName ?? '', time: p.whenLabel }, dismissible: false,
      });
    }
  }

  // Prazo: check-in aberto.
  if (input.checkins === null) unavailable.push('checkins');
  else {
    for (const c of input.checkins) {
      if (c.status !== 'available' || !c.open) continue;
      actions.push({
        id: `checkin:${c.id}`, kind: 'checkin', priority: 0, due: c.period_end,
        to: `/checkin?id=${c.id}`, params: { name: c.nutritionistName ?? '' }, dismissible: false,
      });
    }
  }

  // Pedido do nutricionista: anamnese ainda não enviada (só de vínculo ativo).
  if (input.anamneses === null || input.activeNutritionists === null) {
    if (input.anamneses === null) unavailable.push('anamnesis');
    if (input.activeNutritionists === null) unavailable.push('links');
  }
  if (input.anamneses && input.activeNutritionists) {
    for (const a of input.anamneses) {
      if (a.status !== 'draft' || !input.activeNutritionists.includes(a.nutritionist_id)) continue;
      actions.push({
        id: `anamnesis:${a.id}`, kind: 'anamnesis', priority: 1, due: null,
        to: `/anamnese?id=${a.id}`, params: { name: a.nutritionistName ?? '' }, dismissible: false,
      });
    }
  }

  // Pedido do nutricionista: plano novo ou orientação ainda não vistos (o aviso não lido é a marca).
  const unread = (kind: string) =>
    input.notifications.filter((n) => n.kind === kind && !n.read_at).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
  const plan = unread('plan_updated');
  if (plan) {
    actions.push({ id: `notification:${plan.id}`, kind: 'plan_version', priority: 1, due: null, to: '/perfil?tab=plan', params: {}, notificationId: plan.id, dismissible: false });
  }
  const note = unread('care_note_shared');
  if (note) {
    actions.push({ id: `notification:${note.id}`, kind: 'guidance', priority: 1, due: null, to: '/evolucao', params: {}, notificationId: note.id, dismissible: false });
  }

  // Configuração inicial.
  if (input.missingHealth === null) unavailable.push('profile');
  else if (input.missingHealth.length > 0) {
    actions.push({
      id: 'profile', kind: 'profile', priority: 2, due: null, to: '/perfil?tab=health',
      params: { fields: input.missingHealth.join(',') }, dismissible: true,
    });
  }
  if (input.activeNutritionists && input.activeNutritionists.length === 0 && !input.firstVisitPending) {
    actions.push({ id: 'connect', kind: 'connect', priority: 2, due: null, to: '/perfil?conectar=1', params: {}, dismissible: true });
  }

  // Rotina. Sem registro não quer dizer que não comeu: o texto pede para marcar "se já comeu", e só
  // refeição com horário que já passou entra (sem horário, não se inventa atraso; futura, não aparece).
  if (input.plan === null) unavailable.push('plan');
  if (input.diary === null) unavailable.push('diary');
  if (input.plan && input.plan !== 'none') {
    const checked = new Set(input.plan.checkedMealIds);
    const past = input.plan.meals
      .filter((m) => m.time && m.time <= input.nowTime && !checked.has(m.id))
      .sort((x, y) => (y.time ?? '').localeCompare(x.time ?? ''))[0];
    if (past) {
      actions.push({
        id: `meal:${past.id}`, kind: 'meal', priority: 3, due: null,
        to: `/perfil?tab=plan&refeicao=${encodeURIComponent(past.id)}`,
        params: { meal: past.name, time: past.time ?? '' }, dismissible: true,
      });
    }
  } else if (input.plan === 'none' && input.diary) {
    if (!input.diary.any) {
      actions.push({ id: 'first_meal', kind: 'first_meal', priority: 2, due: null, to: '/perfil?tab=nutrition&adicionar=1', params: {}, dismissible: true });
    } else if (!input.diary.today && input.nowTime >= '11:00') {
      actions.push({ id: 'log_today', kind: 'log_today', priority: 3, due: null, to: '/perfil?tab=nutrition&adicionar=1', params: {}, dismissible: true });
    }
  }

  actions.sort((x, y) => x.priority - y.priority || (x.due ?? '9999').localeCompare(y.due ?? '9999'));
  return { actions, unavailable: [...new Set(unavailable)] };
}
