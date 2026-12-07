import { useState } from 'react';
import { CalendarClock, Check, Info, Loader2, Plus, Send, X } from 'lucide-react';
import { useToastStore } from '../../store/toast';
import { useSettingsStore } from '../../store/settings';
import { useTranslation } from '../../hooks/useTranslation';
import { errorCode } from '../../lib/app-errors';
import { PushPrompt } from '../common/PushPrompt';
import { cn } from '../../lib/utils';
import type { Appointment } from '../../services/appointments';
import {
  RESCHEDULE_REASONS,
  answerReschedule,
  awaitingClient,
  awaitingNutritionist,
  recentlyResolved,
  requestReschedule,
  respondReschedule,
  type RescheduleReason,
} from '../../services/reschedule';

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:[color-scheme:dark]';
const smallButton =
  'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60';
const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function useWhen() {
  const locale = useSettingsStore((s) => (s.language === 'pt' ? 'pt-BR' : 'en-US'));
  return (iso: string) =>
    new Date(iso).toLocaleString(locale, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Data + hora digitadas: instante local, ou null se faltar algo. */
const toDate = (slot: { date: string; time: string }) => {
  if (!slot.date || !slot.time) return null;
  const d = new Date(`${slot.date}T${slot.time}`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Pedido de remarcação de uma consulta, nas duas pontas. O paciente pede (a consulta original
 * continua valendo), desiste ou responde a uma proposta; o nutricionista aceita um horário pedido,
 * recusa ou propõe outro. Pedido que perdeu o efeito aparece com o motivo por alguns dias.
 */
export function RescheduleBox({
  a,
  isNutritionist,
  otherName,
  onChanged,
}: {
  a: Appointment;
  isNutritionist: boolean;
  otherName: string;
  onChanged: () => void;
}) {
  const t = useTranslation();
  const r = t.reschedule;
  const when = useWhen();
  const { showToast } = useToastStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [proposing, setProposing] = useState(false);
  const req = a.request ?? null;
  const name = otherName || (isNutritionist ? r.thePatient : r.theNutritionist);

  const run = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    try {
      await fn();
      showToast(success, 'success');
      setAsking(false);
      setProposing(false);
      onChanged();
    } catch (error) {
      const code = errorCode(error);
      if (code === 'version_conflict' || code === 'resource_archived' || code === 'operation_conflict') {
        showToast(r.changed, 'warning');
        onChanged();
      } else if (code === 'validation_failed') {
        showToast(r.invalid, 'warning');
      } else if (code === 'slot_taken') {
        showToast(t.appErrors.slot_taken, 'warning');
      } else {
        console.error('Reschedule failed:', error);
        showToast(t.appointments.error, 'error');
      }
    } finally {
      setBusy(null);
    }
  };

  // Pedido resolvido há pouco: diz o que houve (recusado, desistiu, consulta mudou...).
  const resolvedNote = recentlyResolved(req) && req?.resolution && (
    <p className="flex items-start gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
      <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
      {r.resolution[req.resolution].replace('{name}', name)}
    </p>
  );

  if (isNutritionist) {
    if (awaitingNutritionist(req) && req) {
      return (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-800/40 dark:bg-amber-900/10">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            {r.requestTitle.replace('{name}', name)}
          </p>
          {req.reason && <p className="text-sm text-slate-700 dark:text-slate-200">{r.reasons[req.reason]}</p>}
          {req.note && <p className="whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{req.note}</p>}
          <p className="text-xs text-slate-600 dark:text-slate-300">{r.originalStays.replace('{when}', when(a.starts_at))}</p>
          {req.preferred_times.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{r.preferredLabel}</p>
              <div className="flex flex-wrap gap-1.5">
                {req.preferred_times.map((iso) => (
                  <button
                    key={iso}
                    type="button"
                    disabled={busy !== null || new Date(iso).getTime() <= Date.now()}
                    onClick={() => run(`accept:${iso}`, () => answerReschedule(req.id, 'accept', iso, req.revision), r.acceptedToast)}
                    className={cn(smallButton, 'bg-emerald-600 text-white hover:bg-emerald-700')}
                  >
                    {busy === `accept:${iso}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    {r.acceptAt.replace('{when}', when(iso))}
                  </button>
                ))}
              </div>
            </div>
          )}
          {proposing ? (
            <SlotForm
              submitLabel={r.sendProposal}
              busy={busy === 'propose'}
              onCancel={() => setProposing(false)}
              onSubmit={(d) => run('propose', () => answerReschedule(req.id, 'propose', d.toISOString(), req.revision), r.proposedToast)}
            />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setProposing(true)}
                className={cn(smallButton, 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200')}
              >
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                {r.propose}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => run('decline', () => answerReschedule(req.id, 'decline', null, req.revision), r.declinedToast)}
                className={cn(smallButton, 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-900/20')}
              >
                {busy === 'decline' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" aria-hidden="true" />}
                {r.decline}
              </button>
            </div>
          )}
        </div>
      );
    }
    if (awaitingClient(req) && req?.proposed_starts_at) {
      return (
        <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-sm dark:border-sky-800/40 dark:bg-sky-900/10">
          <p className="text-slate-700 dark:text-slate-200">{r.youProposed.replace('{when}', when(req.proposed_starts_at)).replace('{name}', name)}</p>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => run('decline', () => answerReschedule(req.id, 'decline', null, req.revision), r.declinedToast)}
            className={cn(smallButton, 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-900/20')}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            {r.withdrawProposal}
          </button>
        </div>
      );
    }
    return resolvedNote || null;
  }

  // Paciente.
  if (awaitingClient(req) && req?.proposed_starts_at) {
    return (
      <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-sm dark:border-sky-800/40 dark:bg-sky-900/10">
        <p className="font-semibold text-slate-900 dark:text-white">{r.proposalTitle.replace('{name}', name).replace('{when}', when(req.proposed_starts_at))}</p>
        <p className="text-xs text-slate-600 dark:text-slate-300">{r.originalStays.replace('{when}', when(a.starts_at))}</p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => run('accept', () => respondReschedule(req.id, 'accept', req.revision), r.proposalAcceptedToast)}
            className={cn(smallButton, 'bg-emerald-600 text-white hover:bg-emerald-700')}
          >
            {busy === 'accept' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            {r.acceptProposal}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => run('decline', () => respondReschedule(req.id, 'decline', req.revision), r.keptToast)}
            className={cn(smallButton, 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200')}
          >
            {r.keepOriginal}
          </button>
        </div>
      </div>
    );
  }
  if (awaitingNutritionist(req) && req) {
    return (
      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-sm dark:border-amber-800/40 dark:bg-amber-900/10">
        <p className="text-slate-700 dark:text-slate-200">{r.pendingPatient.replace('{when}', when(a.starts_at)).replace('{name}', name)}</p>
        <PushPrompt text={t.pushPrompt.reply.replace('{name}', name)} />
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => run('withdraw', () => respondReschedule(req.id, 'withdraw', req.revision), r.withdrawnToast)}
          className={cn(smallButton, 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800')}
        >
          {busy === 'withdraw' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" aria-hidden="true" />}
          {r.withdraw}
        </button>
      </div>
    );
  }
  return (
    <>
      {resolvedNote}
      {asking ? (
        <RequestForm
          busy={busy === 'request'}
          onCancel={() => setAsking(false)}
          onSubmit={(reason, note, preferred) =>
            run('request', () => requestReschedule(a.id, reason, note, preferred), r.requestedToast.replace('{when}', when(a.starts_at)).replace('{name}', name))
          }
        />
      ) : (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="tap-target inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
          {t.appointments.askReschedule}
        </button>
      )}
    </>
  );
}

function SlotInputs({ value, onChange, label }: { value: { date: string; time: string }; onChange: (v: { date: string; time: string }) => void; label: string }) {
  const t = useTranslation();
  return (
    <fieldset className="grid grid-cols-2 gap-2">
      <legend className="sr-only">{label}</legend>
      <label className="space-y-1">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t.appointments.date}</span>
        <input type="date" value={value.date} min={localDate(new Date())} onChange={(e) => onChange({ ...value, date: e.target.value })} className={inputClass} />
      </label>
      <label className="space-y-1">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t.appointments.time}</span>
        <input type="time" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} className={inputClass} />
      </label>
    </fieldset>
  );
}

function SlotForm({ submitLabel, busy, onSubmit, onCancel }: { submitLabel: string; busy: boolean; onSubmit: (d: Date) => void; onCancel: () => void }) {
  const t = useTranslation();
  const { showToast } = useToastStore();
  const [slot, setSlot] = useState({ date: '', time: '' });
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const d = toDate(slot);
        if (!d || d.getTime() <= Date.now()) {
          showToast(t.appointments.pastError, 'warning');
          return;
        }
        onSubmit(d);
      }}
    >
      <SlotInputs value={slot} onChange={setSlot} label={submitLabel} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800">
          {t.common.cancel}
        </button>
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" aria-hidden="true" />}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function RequestForm({
  busy,
  onSubmit,
  onCancel,
}: {
  busy: boolean;
  onSubmit: (reason: RescheduleReason | null, note: string, preferred: Date[]) => void;
  onCancel: () => void;
}) {
  const t = useTranslation();
  const r = t.reschedule;
  const { showToast } = useToastStore();
  const [reason, setReason] = useState<RescheduleReason | ''>('');
  const [note, setNote] = useState('');
  const [slots, setSlots] = useState([{ date: '', time: '' }]);

  return (
    <form
      className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-800/40 dark:bg-emerald-900/10"
      onSubmit={(e) => {
        e.preventDefault();
        const filled = slots.filter((s) => s.date || s.time);
        const dates = filled.map(toDate);
        if (dates.some((d) => !d || d.getTime() <= Date.now())) {
          showToast(t.appointments.pastError, 'warning');
          return;
        }
        onSubmit(reason || null, note, dates as Date[]);
      }}
    >
      <p className="text-sm font-semibold text-slate-900 dark:text-white">{r.formTitle}</p>
      <p className="text-xs text-slate-600 dark:text-slate-300">{r.formHint}</p>
      <label className="block space-y-1">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{r.reasonLabel}</span>
        <select value={reason} onChange={(e) => setReason(e.target.value as RescheduleReason | '')} className={inputClass}>
          <option value="">{r.noReason}</option>
          {RESCHEDULE_REASONS.map((key) => (
            <option key={key} value={key}>
              {r.reasons[key]}
            </option>
          ))}
        </select>
      </label>
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{r.preferredOptional}</p>
        {slots.map((slot, i) => (
          <SlotInputs
            key={i}
            value={slot}
            label={`${r.preferredLabel} ${i + 1}`}
            onChange={(v) => setSlots((prev) => prev.map((s, j) => (j === i ? v : s)))}
          />
        ))}
        {slots.length < 3 && (
          <button type="button" onClick={() => setSlots((prev) => [...prev, { date: '', time: '' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-300">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {r.addSlot}
          </button>
        )}
      </div>
      <label className="block space-y-1">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{r.noteLabel}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className={inputClass} />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800">
          {t.common.cancel}
        </button>
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" aria-hidden="true" />}
          {r.send}
        </button>
      </div>
    </form>
  );
}
