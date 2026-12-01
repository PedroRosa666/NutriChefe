// AGEN B: horários de atendimento (nutricionista), pedidos de consulta (nutricionista responde) e
// pedir consulta (paciente). Regras e conflitos ficam no banco; aqui é só a tela.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CalendarPlus, Check, Crown, Loader2, Plus, Trash2, X } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { usePremiumStore } from '../../store/premium';
import { useToastStore } from '../../store/toast';
import { useSettingsStore } from '../../store/settings';
import { useNotificationSignal } from '../../store/notifications';
import { confirmDialog } from '../../store/confirm';
import { useTranslation } from '../../hooks/useTranslation';
import { errorCode, errorText } from '../../lib/app-errors';
import { cn } from '../../lib/utils';
import { PushPrompt } from '../common/PushPrompt';
import type { AppointmentMode } from '../../services/appointments';
import {
  answerAppointmentRequest,
  availableSlots,
  bookingOptions,
  browserTimezone,
  DEFAULT_SETTINGS,
  groupSlotsByDay,
  loadMyAvailability,
  myLatestAppointmentRequests,
  pendingAppointmentRequests,
  requestAppointment,
  rulesProblem,
  saveAvailability,
  withdrawAppointmentRequest,
  type AppointmentRequest,
  type AvailabilityException,
  type AvailabilityRule,
  type AvailabilitySettings,
  type BookingOption,
} from '../../services/availability';

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:[color-scheme:dark]';
const cardClass = 'space-y-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900';
const smallButton =
  'tap-target inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';

/** Segunda a domingo (0 = domingo no banco, como no JavaScript). */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DURATIONS = [30, 45, 50, 60, 90, 120];
const BUFFERS = [0, 5, 10, 15, 30];
const NOTICES = [0, 2, 12, 24, 48, 72];
const HORIZONS = [7, 14, 30, 60];

const pad = (n: number) => String(n).padStart(2, '0');
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function useLocale() {
  return useSettingsStore((s) => (s.language === 'pt' ? 'pt-BR' : 'en-US'));
}

const fmtWhen = (iso: string, locale: string) =>
  new Date(iso).toLocaleString(locale, {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Avisos de consulta e de pedido mudam as listas. */
const useBookingSignal = () => useNotificationSignal((n) => n.kind.startsWith('appointment_'));

// --- Nutricionista: horários de atendimento -----------------------------------------------------------

export function AvailabilitySettingsCard() {
  const user = useAuthStore((s) => s.user);
  const nutritionistPro = usePremiumStore((s) => s.nutritionistPro);
  const t = useTranslation();
  const b = t.booking;
  const { showToast } = useToastStore();
  const [loaded, setLoaded] = useState<'loading' | 'error' | 'ready'>('loading');
  const [settings, setSettings] = useState<AvailabilitySettings>({
    ...DEFAULT_SETTINGS,
    timezone: browserTimezone(),
  });
  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [exceptions, setExceptions] = useState<AvailabilityException[]>([]);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [wasAccepting, setWasAccepting] = useState(false);

  const load = useCallback(() => {
    if (!user) return;
    setLoaded('loading');
    loadMyAvailability(user.id)
      .then((data) => {
        if (data.settings) setSettings(data.settings);
        // Ainda não configurou: começa com a duração que o perfil público já mostra.
        else if (data.profileDuration) setSettings((s) => ({ ...s, duration_min: data.profileDuration! }));
        setWasAccepting(data.settings?.accepting_requests ?? false);
        setRules(data.rules);
        setExceptions(data.exceptions);
        setLoaded('ready');
      })
      .catch((error) => {
        console.error('Error loading availability:', error);
        setLoaded('error');
      });
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  if (!user) return null;

  const set = <K extends keyof AvailabilitySettings>(key: K, value: AvailabilitySettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const dayName = (d: number) => b.weekdays[d];

  const addWindow = (weekday: number) => {
    const existing = rules.filter((r) => r.weekday === weekday);
    const next = existing.length === 0 ? { start_time: '09:00', end_time: '12:00' } : { start_time: '14:00', end_time: '18:00' };
    setRules([...rules, { weekday, ...next }]);
  };
  const updateRule = (index: number, patch: Partial<AvailabilityRule>) => setRules(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const updateException = (index: number, patch: Partial<AvailabilityException>) =>
    setExceptions(exceptions.map((e, i) => (i === index ? { ...e, ...patch } : e)));

  const save = async () => {
    const problem = rulesProblem(rules);
    if (problem) {
      showToast(problem === 'order' ? b.errorOrder : b.errorOverlap, 'warning');
      return;
    }
    if (exceptions.some((e) => !e.starts_on || !e.ends_on || e.ends_on < e.starts_on)) {
      showToast(b.errorBlocked, 'warning');
      return;
    }
    if (settings.accepting_requests && rules.length === 0) {
      showToast(b.needWindows, 'warning');
      return;
    }
    setSaving(true);
    try {
      await saveAvailability({ settings, rules, exceptions });
      setWasAccepting(settings.accepting_requests);
      showToast(b.saved, 'success');
      setPreview(settings.accepting_requests ? ((await availableSlots(user.id).catch(() => null))?.length ?? null) : null);
    } catch (error) {
      const code = errorCode(error);
      if (code !== 'premium_required' && code !== 'validation_failed') console.error('Error saving availability:', error);
      showToast(code === 'premium_required' ? b.premiumOnly : errorText(error, t.appErrors), 'error');
    } finally {
      setSaving(false);
    }
  };

  const premiumLocked = !nutritionistPro && !wasAccepting;

  return (
    <section id="horarios-atendimento" aria-labelledby="availability-title" className={cn(cardClass, 'scroll-mt-24')}>
      <div>
        <h2 id="availability-title" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
          <CalendarClock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          {b.settingsTitle}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{b.settingsHint}</p>
      </div>

      {loaded === 'loading' ? (
        <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={t.common.loading} />
      ) : loaded === 'error' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-rose-700 dark:text-rose-300">
          <p>{b.loadError}</p>
          <button type="button" onClick={load} className="tap-target font-semibold underline">
            {t.common.retry}
          </button>
        </div>
      ) : premiumLocked ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
          <Crown className="h-5 w-5 flex-shrink-0 text-amber-600" aria-hidden="true" />
          <p className="min-w-0 flex-1">{b.premiumOnly}</p>
          <Link to="/mentoria-ia" className="font-semibold text-amber-800 underline dark:text-amber-200">
            {b.seePremium}
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          <label className="flex items-start gap-3 rounded-xl border border-slate-100 p-3 dark:border-slate-800">
            <input
              type="checkbox"
              checked={settings.accepting_requests}
              onChange={(e) => set('accepting_requests', e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>
              <span className="block text-sm font-semibold text-slate-900 dark:text-white">{b.accepting}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{b.acceptingHint}</span>
            </span>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.duration}</span>
              <select
                value={settings.duration_min}
                onChange={(e) => set('duration_min', Number(e.target.value))}
                aria-describedby="availability-duration-hint"
                className={inputClass}
              >
                {/* Duração vinda do perfil fora da lista (ex.: 75 min) continua escolhível. */}
                {[...new Set([...DURATIONS, settings.duration_min])]
                  .sort((x, y) => x - y)
                  .map((n) => (
                    <option key={n} value={n}>
                      {t.appointments.minutes.replace('{n}', String(n))}
                    </option>
                  ))}
              </select>
              <span id="availability-duration-hint" className="block text-xs text-slate-500 dark:text-slate-400">
                {b.durationHint}
              </span>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.buffer}</span>
              <select value={settings.buffer_min} onChange={(e) => set('buffer_min', Number(e.target.value))} className={inputClass}>
                {BUFFERS.map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? b.noBuffer : t.appointments.minutes.replace('{n}', String(n))}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.notice}</span>
              <select value={settings.min_notice_hours} onChange={(e) => set('min_notice_hours', Number(e.target.value))} className={inputClass}>
                {NOTICES.map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? b.noNotice : b.hours.replace('{n}', String(n))}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.horizon}</span>
              <select value={settings.horizon_days} onChange={(e) => set('horizon_days', Number(e.target.value))} className={inputClass}>
                {HORIZONS.map((n) => (
                  <option key={n} value={n}>
                    {b.days.replace('{n}', String(n))}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.mode}</span>
              <select value={settings.mode} onChange={(e) => set('mode', e.target.value as AppointmentMode)} className={inputClass}>
                <option value="in_person">{t.appointments.inPerson}</option>
                <option value="online">{t.appointments.online}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {settings.mode === 'online' ? t.appointments.linkLabel : t.appointments.addressLabel}
              </span>
              <input
                value={settings.location}
                maxLength={300}
                onChange={(e) => set('location', e.target.value)}
                placeholder={settings.mode === 'online' ? t.appointments.linkPlaceholder : t.appointments.addressPlaceholder}
                className={inputClass}
              />
            </label>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-900 dark:text-white">{b.weekTitle}</legend>
            <p className="text-xs text-slate-500 dark:text-slate-400">{b.timezoneNote.replace('{tz}', settings.timezone)}</p>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {WEEK_ORDER.map((weekday) => {
                const windows = rules.map((r, index) => ({ r, index })).filter(({ r }) => r.weekday === weekday);
                return (
                  <li key={weekday} className="flex flex-wrap items-start gap-2 py-2">
                    <span className="w-24 flex-shrink-0 pt-2 text-sm font-medium text-slate-800 dark:text-slate-100">{dayName(weekday)}</span>
                    <div className="min-w-0 flex-1 space-y-2">
                      {windows.length === 0 && <p className="pt-2 text-sm text-slate-400">{b.closed}</p>}
                      {windows.map(({ r, index }) => (
                        <div key={index} className="flex flex-wrap items-center gap-2">
                          <input
                            type="time"
                            value={r.start_time}
                            aria-label={`${dayName(weekday)}: ${b.from}`}
                            onChange={(e) => updateRule(index, { start_time: e.target.value })}
                            className={cn(inputClass, 'w-28')}
                          />
                          <span className="text-sm text-slate-500" aria-hidden="true">
                            –
                          </span>
                          <input
                            type="time"
                            value={r.end_time}
                            aria-label={`${dayName(weekday)}: ${b.to}`}
                            onChange={(e) => updateRule(index, { end_time: e.target.value })}
                            className={cn(inputClass, 'w-28')}
                          />
                          <button
                            type="button"
                            onClick={() => setRules(rules.filter((_, i) => i !== index))}
                            aria-label={b.removeWindow.replace('{day}', dayName(weekday))}
                            className="tap-target rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/20"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => addWindow(weekday)}
                      className={smallButton}
                      aria-label={`${b.addWindow}: ${dayName(weekday)}`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {b.addWindow}
                    </button>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-900 dark:text-white">{b.blockedTitle}</legend>
            <p className="text-xs text-slate-500 dark:text-slate-400">{b.blockedHint}</p>
            {exceptions.map((e, index) => (
              <div
                key={index}
                className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 p-2 sm:grid-cols-[auto_auto_1fr_auto] dark:border-slate-800"
              >
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.blockedFrom}</span>
                  <input
                    type="date"
                    value={e.starts_on}
                    onChange={(ev) => updateException(index, { starts_on: ev.target.value })}
                    className={inputClass}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.blockedTo}</span>
                  <input
                    type="date"
                    value={e.ends_on}
                    min={e.starts_on}
                    onChange={(ev) => updateException(index, { ends_on: ev.target.value })}
                    className={inputClass}
                  />
                </label>
                <label className="col-span-2 space-y-1 sm:col-span-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.blockedNote}</span>
                  <input value={e.note} maxLength={120} onChange={(ev) => updateException(index, { note: ev.target.value })} className={inputClass} />
                </label>
                <button
                  type="button"
                  onClick={() => setExceptions(exceptions.filter((_, i) => i !== index))}
                  aria-label={b.removeBlocked}
                  className="tap-target self-end rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/20"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setExceptions([...exceptions, { starts_on: todayIso(), ends_on: todayIso(), note: '' }])}
              className={smallButton}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {b.addBlocked}
            </button>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {b.save}
            </button>
            {preview !== null && (
              <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
                {preview > 0 ? b.preview.replace('{n}', String(preview)) : b.previewNone}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// --- Nutricionista: pedidos de consulta -----------------------------------------------------------------

/** Pedidos abertos (todos, no Painel; de um paciente, na ficha). Não aparece se não houver nenhum. */
export function AppointmentRequestsPanel({ clientId, onChanged }: { clientId?: string; onChanged?: () => void }) {
  const t = useTranslation();
  const b = t.booking;
  const locale = useLocale();
  const signal = useBookingSignal();
  const { showToast } = useToastStore();
  const [list, setList] = useState<AppointmentRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    pendingAppointmentRequests(clientId)
      .then((rows) => {
        setList(rows);
        setFailed(false);
      })
      .catch((error) => {
        console.error('Error loading appointment requests:', error);
        setFailed(true);
      });
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load, signal]);

  const act = async (r: AppointmentRequest, action: 'accept' | 'decline') => {
    if (action === 'decline' && !(await confirmDialog(b.declineConfirm))) return;
    setBusy(r.id);
    try {
      await answerAppointmentRequest(r, action);
      showToast(action === 'accept' ? b.accepted : b.declined, 'success');
      onChanged?.();
    } catch (error) {
      const code = errorCode(error);
      if (code === 'slot_taken') showToast(t.appErrors.slot_taken, 'warning');
      else if (code === 'version_conflict' || code === 'resource_archived') showToast(b.changed, 'warning');
      else {
        console.error('Error answering appointment request:', error);
        showToast(errorText(error, t.appErrors), 'error');
      }
    } finally {
      setBusy(null);
      load();
    }
  };

  if (failed) {
    return (
      <p className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
        {b.requestsError}
        <button type="button" onClick={load} className="tap-target font-semibold underline">
          {t.common.retry}
        </button>
      </p>
    );
  }
  if (!list?.length) return null;

  return (
    <section
      aria-labelledby={`requests-title-${clientId ?? 'all'}`}
      className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3 dark:border-violet-800/40 dark:bg-violet-900/10"
    >
      <h4 id={`requests-title-${clientId ?? 'all'}`} className="text-sm font-semibold text-violet-900 dark:text-violet-100">
        {b.requestsTitle} ({list.length})
      </h4>
      <ul className="space-y-2">
        {list.map((r) => (
          <li key={r.id} className="space-y-1.5 rounded-lg bg-white p-3 text-sm dark:bg-slate-900">
            <p className="font-semibold text-slate-900 dark:text-white">
              {!clientId && (
                <Link
                  to={`/perfil?tab=patients&paciente=${r.client_id}&ver=appointments`}
                  className="text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  {r.clientName}
                </Link>
              )}
              {!clientId && ' • '}
              <span className="first-letter:uppercase">{b.requestedAt.replace('{when}', fmtWhen(r.starts_at, locale))}</span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.appointments.minutes.replace('{n}', String(r.duration_min))}</p>
            {r.note && <p className="whitespace-pre-line text-slate-600 dark:text-slate-300">{r.note}</p>}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => act(r, 'accept')}
                disabled={busy !== null}
                className="tap-target inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {busy === r.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {b.accept}
              </button>
              <button type="button" onClick={() => act(r, 'decline')} disabled={busy !== null} className={smallButton}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {b.decline}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// --- Paciente: pedir consulta ---------------------------------------------------------------------------

function SlotPicker({ option, onDone, onCancel }: { option: BookingOption; onDone: () => void; onCancel: () => void }) {
  const t = useTranslation();
  const b = t.booking;
  const locale = useLocale();
  const { showToast } = useToastStore();
  const [slots, setSlots] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const name = option.full_name;

  const load = useCallback(() => {
    setFailed(false);
    availableSlots(option.nutritionist_id)
      .then((list) => {
        setSlots(list);
        setDay((d) => d ?? groupSlotsByDay(list)[0]?.day ?? null);
      })
      .catch((error) => {
        console.error('Error loading free times:', error);
        setFailed(true);
      });
  }, [option.nutritionist_id]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async () => {
    if (!slot) return;
    setSending(true);
    try {
      await requestAppointment(option.nutritionist_id, slot, note);
      showToast(b.sent.replace('{name}', name), 'success');
      onDone();
    } catch (error) {
      const code = errorCode(error);
      if (code === 'slot_taken') {
        showToast(t.appErrors.slot_taken, 'warning');
        setSlot(null);
        load();
      } else if (code === 'operation_conflict') {
        onDone();
      } else {
        console.error('Error requesting appointment:', error);
        showToast(errorText(error, t.appErrors), 'error');
      }
    } finally {
      setSending(false);
    }
  };

  if (failed) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm text-rose-700 dark:text-rose-300">
        {b.slotsError}
        <button type="button" onClick={load} className="tap-target font-semibold underline">
          {t.common.retry}
        </button>
      </p>
    );
  }
  if (slots === null) return <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={t.common.loading} />;

  const groups = groupSlotsByDay(slots);
  const current = groups.find((g) => g.day === day) ?? groups[0];
  const otherZone = browserTimezone() !== option.timezone;

  return (
    <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-800/40 dark:bg-emerald-900/10">
      <p className="text-sm text-slate-700 dark:text-slate-200">{b.bookHint.replace('{name}', name)}</p>
      {groups.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">{b.noSlots.replace('{name}', name)}</p>
      ) : (
        <>
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">{b.chooseDay}</legend>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {groups.map((g) => {
                const label = new Date(`${g.day}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: '2-digit' });
                return (
                  <button
                    key={g.day}
                    type="button"
                    aria-pressed={g.day === current.day}
                    onClick={() => {
                      setDay(g.day);
                      setSlot(null);
                    }}
                    className={cn(
                      'tap-target flex-shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold first-letter:uppercase',
                      g.day === current.day
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">{b.chooseTime}</legend>
            <div className="flex flex-wrap gap-1.5">
              {current.slots.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={s === slot}
                  onClick={() => setSlot(s)}
                  className={cn(
                    'tap-target rounded-lg border px-3 py-1.5 text-sm font-semibold',
                    s === slot
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
                  )}
                >
                  {new Date(s).toLocaleTimeString(locale, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </button>
              ))}
            </div>
            {otherZone && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{b.timezoneNote.replace('{tz}', browserTimezone())}</p>}
          </fieldset>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{b.note}</span>
            <textarea
              value={note}
              maxLength={500}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
              placeholder={b.notePlaceholder}
              className={inputClass}
            />
          </label>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {groups.length > 0 && (
          <button
            type="button"
            onClick={send}
            disabled={!slot || sending}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {b.send}
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {b.cancel}
        </button>
      </div>
    </div>
  );
}

/** Meu dia do paciente: pedir consulta com o nutricionista que aceita pedidos. Some se não houver. */
export function BookAppointment() {
  const user = useAuthStore((s) => s.user);
  const t = useTranslation();
  const b = t.booking;
  const locale = useLocale();
  const signal = useBookingSignal();
  const { showToast } = useToastStore();
  const [options, setOptions] = useState<BookingOption[] | null>(null);
  const [requests, setRequests] = useState<Map<string, AppointmentRequest>>(new Map());
  const [picking, setPicking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!user) return;
    Promise.all([bookingOptions(), myLatestAppointmentRequests(user.id)])
      .then(([opts, reqs]) => {
        setOptions(opts);
        setRequests(reqs);
      })
      .catch((error) => {
        // Complemento do painel: sem os dados, o cartão não aparece (as consultas continuam abaixo).
        console.error('Error loading booking options:', error);
        setOptions([]);
      });
  }, [user]);

  useEffect(() => {
    load();
  }, [load, signal]);

  if (!user || options === null) return null;

  // Nutricionistas com pedido aberto aparecem mesmo se pararam de aceitar novos pedidos.
  const pending = [...requests.values()].filter((r) => r.status === 'pending');
  const ids = [...new Set([...options.map((o) => o.nutritionist_id), ...pending.map((r) => r.nutritionist_id)])];
  if (!ids.length) return null;

  const withdraw = async (r: AppointmentRequest) => {
    if (!(await confirmDialog(b.withdrawConfirm))) return;
    setBusy(true);
    try {
      await withdrawAppointmentRequest(r);
      showToast(b.withdrawn, 'info');
    } catch (error) {
      if (errorCode(error) !== 'resource_archived' && errorCode(error) !== 'version_conflict') console.error('Error withdrawing request:', error);
      showToast(errorText(error, t.appErrors), 'warning');
    } finally {
      setBusy(false);
      load();
    }
  };

  return (
    <section id="pedir-consulta" aria-label={b.requestsTitle} className={cn(cardClass, 'scroll-mt-24')}>
      {ids.map((id) => {
        const option = options.find((o) => o.nutritionist_id === id);
        const r = requests.get(id);
        const name = option?.full_name || r?.nutritionistName || '';
        const when = r ? fmtWhen(r.starts_at, locale) : '';
        return (
          <div key={id} className="space-y-3">
            {r?.status === 'pending' ? (
              <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3 text-sm dark:border-violet-800/40 dark:bg-violet-900/10">
                <p className="font-semibold text-slate-900 dark:text-white">{b.pending.replace('{when}', when).replace('{name}', name)}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">{b.pendingNote}</p>
                <PushPrompt text={t.pushPrompt.reply.replace('{name}', name)} />
                <button type="button" onClick={() => withdraw(r)} disabled={busy} className={smallButton}>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  {b.withdraw}
                </button>
              </div>
            ) : (
              option && (
                <>
                  {(r?.status === 'declined' || r?.status === 'expired') && (
                    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
                      {(r.status === 'declined' ? b.resultDeclined : b.resultExpired).replace('{name}', name).replace('{when}', when)}
                    </p>
                  )}
                  {picking === id ? (
                    <SlotPicker
                      option={option}
                      onCancel={() => setPicking(null)}
                      onDone={() => {
                        setPicking(null);
                        load();
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPicking(id)}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                    >
                      <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                      {b.bookWith.replace('{name}', name)}
                    </button>
                  )}
                </>
              )
            )}
          </div>
        );
      })}
    </section>
  );
}
