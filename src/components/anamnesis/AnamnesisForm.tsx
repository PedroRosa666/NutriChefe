import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartPulse, Loader2, Send, Save } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useToastStore } from '../../store/toast';
import { errorCode } from '../../lib/app-errors';
import { cn } from '../../lib/utils';
import {
  ANAMNESIS_FORMS,
  ANAMNESIS_SECTIONS,
  TEXT_ANSWER_MAX,
  answeredCount,
  cleanAnswers,
  type AnamnesisQuestion,
  type Answer,
  type Answers,
} from '../../lib/anamnesis-form';
import { saveAnamnesis, type Anamnesis } from '../../services/anamnesis';

interface AnamnesisFormProps {
  anamnesis: Anamnesis;
  /** Depois de salvar ou quando outra aba mudou a anamnese (a tela recarrega do servidor). */
  onChanged: (reload: boolean) => void;
}

const chip =
  'tap-target rounded-full border px-3 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';

export function AnamnesisForm({ anamnesis, onChanged }: AnamnesisFormProps) {
  const t = useTranslation();
  const a = t.anamnesis;
  const { showToast } = useToastStore();
  const form = useMemo(() => ANAMNESIS_FORMS[anamnesis.form_version] ?? [], [anamnesis.form_version]);
  // Começa do rascunho, se houver; senão, do último envio.
  const baseline = anamnesis.draft ?? anamnesis.answers ?? {};
  const [answers, setAnswers] = useState<Answers>(baseline);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);

  // Outra versão chegou do servidor (salvou, recarregou): a tela passa a mostrar ela. Pelo conteúdo, não pela
  // identidade do objeto: a página relê a anamnese quando a sessão atualiza o usuário, e uma releitura igual
  // apagava o que a pessoa tinha acabado de marcar.
  const serverKey = JSON.stringify(baseline);
  useEffect(() => {
    setAnswers(JSON.parse(serverKey) as Answers);
  }, [anamnesis.id, anamnesis.revision, serverKey]);

  const cleaned = useMemo(() => cleanAnswers(answers, form), [answers, form]);
  const dirty = JSON.stringify(cleaned) !== JSON.stringify(cleanAnswers(baseline, form));
  const done = answeredCount(cleaned, form);

  const setAnswer = (key: string, answer: Answer | null) =>
    setAnswers((prev) => {
      const next = { ...prev };
      if (answer) next[key] = answer;
      else delete next[key];
      return next;
    });

  const save = async (submit: boolean) => {
    setSaving(submit ? 'submit' : 'draft');
    try {
      await saveAnamnesis(anamnesis.id, cleaned, anamnesis.revision, submit);
      showToast(submit ? a.submitted : a.saved, 'success');
      onChanged(true);
    } catch (error) {
      if (errorCode(error) === 'version_conflict') {
        showToast(a.conflict, 'warning');
        onChanged(true);
      } else {
        console.error('Error saving anamnesis:', error);
        showToast(a.saveFailed, 'error');
      }
    } finally {
      setSaving(null);
    }
  };

  // Enviar faz sentido quando há algo novo para o nutricionista: rascunho ou respostas mudadas.
  const canSubmit = dirty || anamnesis.status === 'draft' || !!anamnesis.draft;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3 rounded-xl bg-emerald-50/70 p-4 text-sm text-slate-700 dark:bg-emerald-900/10 dark:text-slate-200">
        <HeartPulse className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" aria-hidden="true" />
        <p className="min-w-0 flex-1">{a.profileHint}</p>
        <Link to="/perfil?tab=health" className="text-sm font-semibold text-emerald-700 underline dark:text-emerald-300">
          {a.openProfile}
        </Link>
      </div>

      {ANAMNESIS_SECTIONS.map((section) => {
        const questions = form.filter((q) => q.section === section);
        if (!questions.length) return null;
        return (
          <fieldset key={section} className="space-y-5 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <legend className="px-1 text-base font-semibold text-slate-900 dark:text-white">{a.sections[section]}</legend>
            {questions.map((q) => (
              <QuestionField key={q.key} question={q} answer={answers[q.key]} onChange={(next) => setAnswer(q.key, next)} />
            ))}
          </fieldset>
        );
      })}

      {/* Barra de ações fixa no rodapé: o progresso e os botões ficam sempre à mão. */}
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 sm:mx-0 sm:rounded-xl sm:border">
        <p className="min-w-0 flex-1 text-sm text-slate-600 dark:text-slate-300" aria-live="polite">
          {a.progress.replace('{n}', String(done)).replace('{total}', String(form.length))}
          {dirty && <span className="ml-2 font-medium text-amber-700 dark:text-amber-400">· {a.unsaved}</span>}
        </p>
        <button
          type="button"
          onClick={() => save(false)}
          disabled={!!saving || !dirty}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {saving === 'draft' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {a.saveDraft}
        </button>
        <button
          type="button"
          onClick={() => save(true)}
          disabled={!!saving || !canSubmit}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {saving === 'submit' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {anamnesis.submitted_at ? a.resubmit : a.submit}
        </button>
      </div>
    </div>
  );
}

function QuestionField({ question, answer, onChange }: { question: AnamnesisQuestion; answer?: Answer; onChange: (a: Answer | null) => void }) {
  const t = useTranslation();
  const a = t.anamnesis;
  const id = `anamnesis-${question.key}`;
  const notApplicable = answer?.state === 'not_applicable';
  const value = answer?.state === 'answered' ? answer.value ?? '' : '';

  return (
    <div className="space-y-2">
      <label htmlFor={question.type === 'text' ? id : undefined} id={`${id}-label`} className="block text-sm font-medium text-slate-800 dark:text-slate-100">
        {a.questions[question.key]}
      </label>
      {question.type === 'choice' ? (
        <div role="radiogroup" aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2">
          {question.options?.map((option) => {
            const selected = !notApplicable && value === option;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(selected ? null : { state: 'answered', value: option })}
                className={cn(
                  chip,
                  selected
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                )}
              >
                {a.options[question.key]?.[option] ?? option}
              </button>
            );
          })}
        </div>
      ) : (
        <textarea
          id={id}
          value={value}
          disabled={notApplicable}
          maxLength={TEXT_ANSWER_MAX}
          rows={2}
          onChange={(e) => onChange(e.target.value ? { state: 'answered', value: e.target.value } : null)}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
      )}
      <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
        <input
          type="checkbox"
          checked={notApplicable}
          onChange={(e) => onChange(e.target.checked ? { state: 'not_applicable' } : null)}
          className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
        />
        {a.notApplicable}
      </label>
    </div>
  );
}
