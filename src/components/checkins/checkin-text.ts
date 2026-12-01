import { useTranslation } from '../../hooks/useTranslation';
import { appLocale } from '../../lib/format';
import { questionType, type CheckinQuestion } from '../../lib/checkin-questions';
import type { Checkin } from '../../services/checkins';

/** Data civil (AAAA-MM-DD) no idioma do app, sem o deslocamento de fuso do `new Date('AAAA-MM-DD')`. */
export const fmtCivilDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(appLocale());

export function usePeriodLabel() {
  const c = useTranslation().checkin;
  return (checkin: Pick<Checkin, 'period_start' | 'period_end'>) =>
    c.period.replace('{start}', fmtCivilDate(checkin.period_start)).replace('{end}', fmtCivilDate(checkin.period_end));
}

/** Texto de uma resposta para leitura (escala com o rótulo, peso com a unidade). */
export function useAnswerText() {
  const c = useTranslation().checkin;
  return (key: CheckinQuestion, value: number | string | undefined): string | null => {
    if (value === undefined || value === null || value === '') return null;
    const type = questionType(key);
    if (type === 'scale') {
      const labels = key === 'hunger' ? c.hungerScale : c.scale;
      return `${value} · ${labels[Number(value) as 1 | 2 | 3 | 4 | 5] ?? ''}`;
    }
    if (type === 'weight') return `${String(value).replace('.', appLocale().startsWith('pt') ? ',' : '.')} kg`;
    return String(value);
  };
}
