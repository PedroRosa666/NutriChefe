// Perguntas do check-in periódico (CHECK). O banco confere o mesmo conjunto em
// checkin_question_type() e checkin_answers_valid() (supabase/migrations/20261203120000_checkins.sql):
// mudou aqui, muda lá.

export type CheckinQuestion = 'adherence' | 'hunger' | 'energy' | 'routine' | 'difficulties' | 'wins' | 'weight';
export type CheckinQuestionType = 'scale' | 'text' | 'weight';

export const CHECKIN_QUESTIONS: { key: CheckinQuestion; type: CheckinQuestionType }[] = [
  { key: 'adherence', type: 'scale' },
  { key: 'hunger', type: 'scale' },
  { key: 'energy', type: 'scale' },
  { key: 'routine', type: 'text' },
  { key: 'difficulties', type: 'text' },
  { key: 'wins', type: 'text' },
  { key: 'weight', type: 'weight' },
];

/** Conjunto inicial ao ligar: peso fica de fora (não é obrigatório nem sugerido por padrão). */
export const DEFAULT_CHECKIN_QUESTIONS: CheckinQuestion[] = ['adherence', 'hunger', 'difficulties', 'wins'];

export const CHECKIN_TEXT_MAX = 1000;

export type CheckinAnswers = Partial<Record<CheckinQuestion, number | string>>;

export function questionType(key: string): CheckinQuestionType | null {
  return CHECKIN_QUESTIONS.find((q) => q.key === key)?.type ?? null;
}

/**
 * O que vai para o banco: só perguntas habilitadas, texto sem espaços nas pontas, sem respostas
 * vazias; peso com uma casa e dentro da faixa do perfil (20 a 400 kg).
 */
export function cleanCheckinAnswers(answers: CheckinAnswers, questions: string[]): CheckinAnswers {
  const out: CheckinAnswers = {};
  for (const key of questions) {
    const type = questionType(key);
    const value = answers[key as CheckinQuestion];
    if (value === undefined || value === null || value === '') continue;
    if (type === 'text' && typeof value === 'string') {
      const text = value.trim().slice(0, CHECKIN_TEXT_MAX);
      if (text) out[key as CheckinQuestion] = text;
    } else if (type === 'scale') {
      const n = Number(value);
      if (Number.isInteger(n) && n >= 1 && n <= 5) out[key as CheckinQuestion] = n;
    } else if (type === 'weight') {
      const n = Math.round(Number(String(value).replace(',', '.')) * 10) / 10;
      if (Number.isFinite(n) && n >= 20 && n <= 400) out[key as CheckinQuestion] = n;
    }
  }
  return out;
}
