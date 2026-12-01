import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  CalendarRange,
  ClipboardList,
  Link2,
  ListChecks,
  Loader2,
  NotebookPen,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useToastStore } from '../../store/toast';
import { confirmDialog } from '../../store/confirm';
import { errorCode } from '../../lib/app-errors';
import { appLocale } from '../../lib/format';
import { cn } from '../../lib/utils';
import {
  addCareNoteAddendum,
  deleteCareNote,
  finalizeCareNote,
  loadTimeline,
  saveCareNote,
  TIMELINE_FILTERS,
  TIMELINE_PAGE,
  type TimelineFilter,
  type TimelineItem,
} from '../../services/timeline';
import { LoadError } from '../common/LoadError';
import { LoadingSpinner } from '../common/LoadingSpinner';

/** Para onde cada tipo de item leva (a ficha usa abas; o paciente, páginas). */
export type TimelineTarget = 'plan' | 'goals' | 'appointments' | 'anamnesis' | 'checkins';

interface CareTimelineProps {
  clientId: string;
  mode: 'nutritionist' | 'patient';
  /** Nome de quem fez cada coisa, por id (o próprio usuário aparece como "você"). */
  names: Record<string, string>;
  currentUserId: string;
  onOpen?: (target: TimelineTarget) => void;
}

const ICONS: Record<string, LucideIcon> = {
  plan_published: CalendarRange,
  goals_changed: Target,
  link_started: Link2,
  link_ended: Link2,
  appointment_scheduled: CalendarClock,
  appointment_rescheduled: CalendarClock,
  appointment_canceled: CalendarClock,
  anamnesis_submitted: ClipboardList,
  anamnesis_reviewed: ClipboardList,
  checkin_submitted: ListChecks,
  checkin_reviewed: ListChecks,
  note: NotebookPen,
};

const TARGETS: Partial<Record<string, TimelineTarget>> = {
  plan_published: 'plan',
  goals_changed: 'goals',
  appointment_scheduled: 'appointments',
  appointment_rescheduled: 'appointments',
  appointment_canceled: 'appointments',
  anamnesis_submitted: 'anamnesis',
  anamnesis_reviewed: 'anamnesis',
  checkin_submitted: 'checkins',
  checkin_reviewed: 'checkins',
};

const card = 'rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';
const textareaClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const smallButton =
  'tap-target inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-900/20';

export function CareTimeline({ clientId, mode, names, currentUserId, onOpen }: CareTimelineProps) {
  const t = useTranslation();
  const tl = t.timeline;
  const { showToast } = useToastStore();
  const [filter, setFilter] = useState<TimelineFilter>('all');
  const [items, setItems] = useState<TimelineItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);

  // Composição de nota (só nutricionista): nova ou rascunho em edição.
  const [editing, setEditing] = useState<{ id: string | null; revision: number } | null>(null);
  const [body, setBody] = useState('');
  const [visibility, setVisibility] = useState<'internal' | 'shared'>('internal');
  const [busy, setBusy] = useState(false);
  const [addendumFor, setAddendumFor] = useState<string | null>(null);
  const [addendum, setAddendum] = useState('');

  const reload = useCallback(async () => {
    try {
      setFailed(false);
      const page = await loadTimeline(clientId, filter);
      setItems(page);
      setHasMore(page.length === TIMELINE_PAGE);
    } catch (error) {
      console.error('Error loading timeline:', error);
      setFailed(true);
    }
  }, [clientId, filter]);

  useEffect(() => {
    setItems(null);
    reload();
  }, [reload]);

  const loadMore = async () => {
    if (!items?.length) return;
    setLoadingMore(true);
    try {
      const page = await loadTimeline(clientId, filter, items[items.length - 1]);
      setItems([...items, ...page]);
      setHasMore(page.length === TIMELINE_PAGE);
    } catch {
      showToast(tl.loadFailed, 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const fmtDateTime = (iso?: string) =>
    iso ? new Date(iso).toLocaleString(appLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const fmtDate = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString(appLocale()) : '');

  const describe = (item: TimelineItem): string => {
    const s = item.summary;
    if (item.kind === 'note') return s.body ?? '';
    const template = tl.kinds[item.kind as keyof typeof tl.kinds] ?? '';
    return template
      .replace('{title}', s.title ?? '')
      .replace('{number}', String(s.number ?? ''))
      .replace('{date}', fmtDate(s.valid_from))
      .replace('{kcal}', String(s.calories ?? '—'))
      .replace('{when}', fmtDateTime(s.starts_at))
      .replace('{from}', fmtDateTime(s.previous_starts_at))
      .replace('{start}', fmtDate(s.period_start))
      .replace('{end}', fmtDate(s.period_end));
  };

  const actorName = (id: string | null) => (!id ? null : id === currentUserId ? tl.you : names[id] ?? null);

  const failedSave = (error: unknown) => {
    if (errorCode(error) === 'version_conflict' || errorCode(error) === 'resource_archived') {
      showToast(tl.conflict, 'warning');
      reload();
    } else {
      console.error('Error saving note:', error);
      showToast(tl.saveFailed, 'error');
    }
  };

  const resetComposer = () => {
    setEditing(null);
    setBody('');
    setVisibility('internal');
  };

  const save = async (finalize: boolean) => {
    if (!body.trim()) return;
    if (finalize && visibility === 'shared' && !(await confirmDialog(tl.finalizeSharedConfirm))) return;
    setBusy(true);
    try {
      const saved = await saveCareNote({ id: editing?.id ?? null, clientId, body, visibility, revision: editing?.revision ?? 1 });
      if (finalize) await finalizeCareNote(saved.id, saved.revision);
      showToast(finalize ? (visibility === 'shared' ? tl.finalizedShared : tl.finalized) : tl.saved, 'success');
      resetComposer();
      reload();
    } catch (error) {
      failedSave(error);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (item: TimelineItem) => {
    setEditing({ id: item.id, revision: item.entity_version ?? 1 });
    setBody(item.summary.body ?? '');
    setVisibility(item.summary.visibility ?? 'internal');
  };

  const remove = async (item: TimelineItem) => {
    if (!(await confirmDialog(tl.deleteConfirm))) return;
    try {
      await deleteCareNote(item.id);
      showToast(tl.deleted, 'success');
      if (editing?.id === item.id) resetComposer();
      reload();
    } catch (error) {
      failedSave(error);
    }
  };

  const finalizeDraft = async (item: TimelineItem) => {
    if (item.summary.visibility === 'shared' && !(await confirmDialog(tl.finalizeSharedConfirm))) return;
    try {
      await finalizeCareNote(item.id, item.entity_version ?? 1);
      showToast(item.summary.visibility === 'shared' ? tl.finalizedShared : tl.finalized, 'success');
      reload();
    } catch (error) {
      failedSave(error);
    }
  };

  const saveAddendum = async (noteId: string) => {
    if (!addendum.trim()) return;
    setBusy(true);
    try {
      await addCareNoteAddendum(noteId, addendum);
      showToast(tl.addendumSaved, 'success');
      setAddendumFor(null);
      setAddendum('');
      reload();
    } catch (error) {
      failedSave(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {mode === 'nutritionist' && (
        <section className={card}>
          <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <NotebookPen className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            {editing?.id ? tl.editNote : tl.newNote}
          </h3>
          <textarea
            aria-label={editing?.id ? tl.editNote : tl.newNote}
            value={body}
            maxLength={8000}
            rows={4}
            placeholder={tl.notePlaceholder}
            onChange={(e) => setBody(e.target.value)}
            className={cn(textareaClass, 'mt-3')}
          />
          <fieldset className="mt-3">
            <legend className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-300">{tl.visibilityLabel}</legend>
            <div className="flex flex-wrap gap-4 text-sm text-slate-700 dark:text-slate-200">
              {(['internal', 'shared'] as const).map((v) => (
                <label key={v} className="inline-flex items-center gap-2">
                  <input
                    type="radio"
                    name="note-visibility"
                    checked={visibility === v}
                    onChange={() => setVisibility(v)}
                    className="h-4 w-4 border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  {v === 'internal' ? tl.visibilityInternal : tl.visibilityShared}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">{tl.finalizeHint}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => save(false)}
              disabled={busy || !body.trim()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {tl.saveDraft}
            </button>
            <button
              type="button"
              onClick={() => save(true)}
              disabled={busy || !body.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {tl.finalize}
            </button>
            {editing?.id && (
              <button type="button" onClick={resetComposer} className="px-3 py-2 text-sm text-slate-600 hover:underline dark:text-slate-300">
                {tl.cancel}
              </button>
            )}
          </div>
        </section>
      )}

      <section className={card}>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={tl.filtersLabel}>
          {(Object.keys(TIMELINE_FILTERS) as TimelineFilter[])
            .filter((key) => mode === 'nutritionist' || key !== 'link')
            .map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={cn(
                  'tap-target rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                  filter === key
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 text-slate-600 hover:border-emerald-400 dark:border-slate-700 dark:text-slate-300'
                )}
              >
                {tl.filters[key]}
              </button>
            ))}
        </div>

        {failed ? (
          <LoadError onRetry={reload} />
        ) : !items ? (
          <div className="flex justify-center py-10">
            <LoadingSpinner />
          </div>
        ) : !items.length ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{tl.empty}</p>
        ) : (
          <ol className="relative space-y-4 border-l border-slate-200 pl-5 dark:border-slate-700">
            {items.map((item) => {
              const Icon = ICONS[item.kind] ?? NotebookPen;
              const isNote = item.kind === 'note';
              const draft = isNote && item.summary.status === 'draft';
              const target = TARGETS[item.kind];
              const who = actorName(item.actor_id);
              return (
                <li key={`${item.kind}:${item.id}`} className="relative">
                  <span className="absolute -left-[31px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                    <Icon className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                  </span>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <time dateTime={item.occurred_at}>{fmtDateTime(item.occurred_at)}</time>
                    {who && ` · ${tl.by.replace('{name}', who)}`}
                  </p>
                  {isNote && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <Tag>{item.summary.amends_note_id ? tl.addendumOf : mode === 'patient' ? tl.sharedPatient : tl.note}</Tag>
                      {draft && <Tag tone="amber">{tl.draft}</Tag>}
                      {mode === 'nutritionist' && <Tag tone={item.summary.visibility === 'shared' ? 'emerald' : 'slate'}>{item.summary.visibility === 'shared' ? tl.shared : tl.internal}</Tag>}
                    </div>
                  )}
                  <p className={cn('mt-1 text-sm text-slate-800 dark:text-slate-100', isNote && 'whitespace-pre-line')}>{describe(item)}</p>

                  <div className="mt-1 flex flex-wrap gap-1">
                    {target && onOpen && (
                      <button type="button" onClick={() => onOpen(target)} className={smallButton}>
                        {tl.open}
                      </button>
                    )}
                    {mode === 'nutritionist' && isNote && item.actor_id === currentUserId && (
                      draft ? (
                        <>
                          <button type="button" onClick={() => startEdit(item)} className={smallButton}>{tl.edit}</button>
                          <button type="button" onClick={() => finalizeDraft(item)} className={smallButton}>{tl.finalize}</button>
                          <button type="button" onClick={() => remove(item)} className={cn(smallButton, 'text-rose-700 dark:text-rose-300')}>{tl.delete}</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => { setAddendumFor(item.id); setAddendum(''); }} className={smallButton}>
                          {tl.addAddendum}
                        </button>
                      )
                    )}
                  </div>

                  {addendumFor === item.id && (
                    <div className="mt-2 space-y-2">
                      <textarea
                        aria-label={tl.addAddendum}
                        value={addendum}
                        maxLength={8000}
                        rows={3}
                        placeholder={tl.addendumPlaceholder}
                        onChange={(e) => setAddendum(e.target.value)}
                        className={textareaClass}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => saveAddendum(item.id)}
                          disabled={busy || !addendum.trim()}
                          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {tl.addAddendum}
                        </button>
                        <button type="button" onClick={() => setAddendumFor(null)} className="px-3 py-1.5 text-sm text-slate-600 hover:underline dark:text-slate-300">
                          {tl.cancel}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}

        {items && items.length > 0 && (
          <div className="mt-4 text-center">
            {hasMore ? (
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                {tl.loadMore}
              </button>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">{tl.end}</p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Tag({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'amber' | 'emerald' }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
    emerald: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200',
  };
  return <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', tones[tone])}>{children}</span>;
}
