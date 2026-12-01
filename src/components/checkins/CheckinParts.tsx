import { useTranslation } from '../../hooks/useTranslation';
import { cn } from '../../lib/utils';
import { useAnswerText } from './checkin-text';
import { displayStatus, type Checkin, type CheckinDisplayStatus } from '../../services/checkins';

const TONE: Record<CheckinDisplayStatus, string> = {
  available: 'bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-200',
  draft: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  submitted: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
  updatedAfterReview: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
  reviewed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200',
  expired: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  canceled: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

export function CheckinStatusBadge({ checkin, className }: { checkin: Checkin; className?: string }) {
  const c = useTranslation().checkin;
  const status = displayStatus(checkin);
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', TONE[status], className)}>
      {c.status[status]}
    </span>
  );
}

/** Respostas enviadas, pergunta por pergunta ("Sem resposta" no que ficou em branco). */
export function CheckinAnswersView({ checkin }: { checkin: Checkin }) {
  const c = useTranslation().checkin;
  const answerText = useAnswerText();
  return (
    <dl className="space-y-3">
      {checkin.questions.map((key) => {
        const text = answerText(key, checkin.answers[key]);
        return (
          <div key={key}>
            <dt className="text-sm font-medium text-slate-600 dark:text-slate-300">{c.questions[key]}</dt>
            <dd className={cn('mt-0.5 whitespace-pre-wrap text-sm', text ? 'text-slate-900 dark:text-slate-100' : 'italic text-slate-500 dark:text-slate-400')}>
              {text ?? c.notAnswered}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
