// Formulário da anamnese (ANA). A mesma lista está no banco, em anamnesis_forms
// (supabase/migrations/20261201120000_anamnesis.sql); o teste supabase/tests/anamnesis.test.ts
// confere as duas. Chave de pergunta nunca muda nem é reaproveitada: pergunta nova = versão nova.
// Os textos de cada chave ficam em src/lib/i18n (anamnesis.questions / anamnesis.options).

export type AnamnesisSection = 'routine' | 'activity' | 'sleep' | 'difficulties' | 'health' | 'history';

export interface AnamnesisQuestion {
  key: string;
  section: AnamnesisSection;
  type: 'text' | 'choice';
  options?: string[];
}

export type AnswerState = 'answered' | 'not_informed' | 'not_applicable';

export interface Answer {
  state: AnswerState;
  value?: string;
}

/** Chave ausente = não informado. */
export type Answers = Record<string, Answer>;

export const ANAMNESIS_SECTIONS: AnamnesisSection[] = ['routine', 'activity', 'sleep', 'difficulties', 'health', 'history'];

export const ANAMNESIS_FORMS: Record<number, AnamnesisQuestion[]> = {
  1: [
    { key: 'meals_per_day', section: 'routine', type: 'choice', options: ['1_2', '3', '4', '5', '6_plus'] },
    { key: 'meal_times', section: 'routine', type: 'text' },
    { key: 'eats_out', section: 'routine', type: 'choice', options: ['rarely', 'sometimes', 'often'] },
    { key: 'water_intake', section: 'routine', type: 'choice', options: ['lt_1l', '1_2l', 'gt_2l'] },
    { key: 'who_cooks', section: 'routine', type: 'text' },
    { key: 'activity_frequency', section: 'activity', type: 'choice', options: ['none', '1_2', '3_4', '5_plus'] },
    { key: 'activity_type', section: 'activity', type: 'text' },
    { key: 'training_time', section: 'activity', type: 'text' },
    { key: 'sleep_hours', section: 'sleep', type: 'choice', options: ['lt_5', '5_6', '7_8', 'gt_8'] },
    { key: 'sleep_quality', section: 'sleep', type: 'choice', options: ['good', 'fair', 'poor'] },
    { key: 'hunger', section: 'difficulties', type: 'choice', options: ['low', 'normal', 'high'] },
    { key: 'cravings', section: 'difficulties', type: 'text' },
    { key: 'difficulties', section: 'difficulties', type: 'text' },
    { key: 'conditions', section: 'health', type: 'text' },
    { key: 'medications', section: 'health', type: 'text' },
    { key: 'supplements', section: 'health', type: 'text' },
    { key: 'bowel', section: 'health', type: 'choice', options: ['regular', 'constipation', 'diarrhea', 'varies'] },
    { key: 'reported_restrictions', section: 'health', type: 'text' },
    { key: 'previous_diets', section: 'history', type: 'text' },
    { key: 'weight_history', section: 'history', type: 'text' },
    { key: 'expectations', section: 'history', type: 'text' },
  ],
};

export const TEXT_ANSWER_MAX = 1000;

/**
 * Respostas prontas para gravar: texto vazio vira "não informado" (chave removida) e espaços nas
 * pontas saem. Mesma regra do servidor (anamnesis_answers_valid).
 */
export function cleanAnswers(answers: Answers, form: AnamnesisQuestion[]): Answers {
  const out: Answers = {};
  for (const q of form) {
    const a = answers[q.key];
    if (!a || a.state === 'not_informed') continue;
    if (a.state === 'not_applicable') {
      out[q.key] = { state: 'not_applicable' };
      continue;
    }
    const value = (a.value ?? '').trim().slice(0, TEXT_ANSWER_MAX);
    if (!value) continue;
    if (q.type === 'choice' && !q.options?.includes(value)) continue;
    out[q.key] = { state: 'answered', value };
  }
  return out;
}

/** Quantas perguntas têm resposta ou "não se aplica". */
export function answeredCount(answers: Answers, form: AnamnesisQuestion[]): number {
  return form.filter((q) => answers[q.key] && answers[q.key].state !== 'not_informed').length;
}
