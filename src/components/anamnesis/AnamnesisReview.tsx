import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Lock, Save } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useToastStore } from '../../store/toast';
import { useTranslation } from '../../hooks/useTranslation';
import { errorCode } from '../../lib/app-errors';
import { appLocale } from '../../lib/format';
import { ANAMNESIS_FORMS, ANAMNESIS_SECTIONS, answeredCount } from '../../lib/anamnesis-form';
import { getPatientAnamnesis, reviewAnamnesis, saveAnamnesisNote, type Anamnesis } from '../../services/anamnesis';
import { AnamnesisStatusBadge } from './AnamnesisStatusBadge';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { LoadError } from '../common/LoadError';

const card = 'rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';
const NOTE_MAX = 4000;

/** Aba "Anamnese" da ficha: respostas do paciente (só leitura), revisão e nota interna. */
/** `onChanged`: revisou (o número da aba muda). */
export function AnamnesisReview({ clientId, onChanged }: { clientId: string; onChanged?: () => void }) {
  const user = useAuthStore((s) => s.user);
  const { showToast } = useToastStore();
  const t = useTranslation();
  const a = t.anamnesis;
  const [anamnesis, setAnamnesis] = useState<Anamnesis | null>(null);
  const [note, setNote] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<'review' | 'note' | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setFailed(false);
      const data = await getPatientAnamnesis(clientId, user.id);
      setAnamnesis(data.anamnesis);
      setNote(data.note?.body ?? '');
      setSavedNote(data.note?.body ?? '');
    } catch (error) {
      console.error('Error loading anamnesis:', error);
      setFailed(true);
    } finally {
      setLoaded(true);
    }
  }, [clientId, user]);

  useEffect(() => {
    load();
  }, [load]);

  if (!loaded) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }
  if (failed) return <LoadError onRetry={load} />;

  const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(appLocale()) : '');

  const review = async () => {
    if (!anamnesis) return;
    setBusy('review');
    try {
      await reviewAnamnesis(anamnesis.id, anamnesis.revision);
      showToast(a.reviewedToast, 'success');
      onChanged?.();
    } catch (error) {
      if (errorCode(error) === 'version_conflict') showToast(a.reviewConflict, 'warning');
      else showToast(t.account.saveError, 'error');
    } finally {
      setBusy(null);
      load();
    }
  };

  const saveNote = async () => {
    if (!anamnesis) return;
    setBusy('note');
    try {
      await saveAnamnesisNote(anamnesis.id, note);
      setSavedNote(note);
      showToast(a.noteSaved, 'success');
    } catch {
      // A nota continua na caixa para tentar de novo.
      showToast(a.saveFailed, 'error');
    } finally {
      setBusy(null);
    }
  };

  const form = anamnesis ? ANAMNESIS_FORMS[anamnesis.form_version] ?? [] : [];
  // O que o nutricionista vê é a última versão enviada; rascunho em andamento não aparece como resposta.
  const sent = anamnesis && anamnesis.submitted_at ? anamnesis : null;

  return (
    <div className="space-y-6">
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 flex-1 text-base font-semibold text-slate-900 dark:text-white">{a.reportedByPatient}</h3>
          {anamnesis && <AnamnesisStatusBadge anamnesis={anamnesis} />}
        </div>

        {!sent ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {anamnesis && Object.keys(anamnesis.answers ?? {}).length ? a.patientDraft : a.patientNotStarted}
          </p>
        ) : (
          <>
            <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
              {a.sentAt.replace('{date}', fmtDate(sent.submitted_at))}
              {sent.reviewed_at && ` · ${a.reviewedAt.replace('{date}', fmtDate(sent.reviewed_at))}`}
              {' · '}
              {a.progress.replace('{n}', String(answeredCount(sent.answers, form))).replace('{total}', String(form.length))}
            </p>
            <div className="space-y-5">
              {ANAMNESIS_SECTIONS.map((section) => {
                const questions = form.filter((q) => q.section === section);
                if (!questions.length) return null;
                return (
                  <div key={section}>
                    <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{a.sections[section]}</h4>
                    <dl className="space-y-2">
                      {questions.map((q) => {
                        const answer = sent.answers[q.key];
                        const text =
                          !answer || answer.state === 'not_informed'
                            ? a.notInformed
                            : answer.state === 'not_applicable'
                            ? a.notApplicable
                            : q.type === 'choice'
                            ? a.options[q.key]?.[answer.value ?? ''] ?? answer.value
                            : answer.value;
                        const muted = !answer || answer.state !== 'answered';
                        return (
                          <div key={q.key} className="grid gap-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:gap-4">
                            <dt className="text-sm text-slate-600 dark:text-slate-300">{a.questions[q.key]}</dt>
                            <dd className={muted ? 'text-sm italic text-slate-400 dark:text-slate-500' : 'whitespace-pre-line text-sm text-slate-900 dark:text-slate-100'}>
                              {text}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </div>
                );
              })}
            </div>
            {anamnesis?.status === 'submitted' && (
              <button
                type="button"
                onClick={review}
                disabled={!!busy}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {busy === 'review' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {a.markReviewed}
              </button>
            )}
          </>
        )}
      </section>

      {anamnesis && (
        <section className={card}>
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <Lock className="h-4 w-4 text-slate-500" aria-hidden="true" />
            {a.noteTitle}
          </h3>
          <p id="anamnesis-note-hint" className="mb-3 mt-1 text-xs text-slate-500 dark:text-slate-400">{a.noteHint}</p>
          <textarea
            aria-label={a.noteTitle}
            aria-describedby="anamnesis-note-hint"
            value={note}
            maxLength={NOTE_MAX}
            rows={4}
            placeholder={a.notePlaceholder}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={saveNote}
            disabled={!!busy || note === savedNote}
            className="mt-3 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {busy === 'note' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t.common.save}
          </button>
        </section>
      )}
    </div>
  );
}
