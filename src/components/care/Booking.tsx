// AGEN B: horários de atendimento (nutricionista), pedidos de consulta (nutricionista responde) e
// pedir consulta (paciente). Regras e conflitos ficam no banco; aqui é só a tela.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, Check, ChevronLeft, ChevronRight, Copy, Crown, Loader2, MapPin, Plus, Trash2, Video, X } from 'lucide-react';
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
import { Switch } from '../common/Switch';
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
  windowSlotTimes,
  withdrawAppointmentRequest,
  type AppointmentRequest,
  type AvailabilityException,
  type AvailabilityRule,
  type AvailabilitySettings,
  type BookingOption,
} from '../../services/availability';
import { markFeatureUsed } from '../../lib/feature-usage';
import { premiumLink } from '../../lib/premium-upsell';

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition-shadow focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:[color-scheme:dark]';
const ghostButton =
  'tap-target inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:opacity-60 dark:text-emerald-300 dark:hover:bg-emerald-900/30';
const quietButton =
  'tap-target inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';
const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-[background-color,transform] hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100';
const sectionTitle = 'text-base font-semibold text-slate-900 dark:text-white';

/** Segunda a domingo (0 = domingo no banco, como no JavaScript). */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = [1, 2, 3, 4, 5];
const DURATIONS = [30, 45, 50, 60, 90, 120];
const BUFFERS = [0, 5, 10, 15, 30];
const NOTICES = [0, 2, 12, 24, 48, 72];
const HORIZONS = [7, 14, 30, 60];

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => isoDay(new Date());
const hhmm = (s: string) => s.slice(0, 5);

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

export function AvailabilitySettingsCard({ onSaved }: { onSaved?: (accepting: boolean) => void } = {}) {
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
  // Última versão salva (ou carregada): mostra "Alterações não salvas" quando a tela difere dela.
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const snapshot = JSON.stringify({ settings, rules, exceptions });

  const load = useCallback(() => {
    if (!user) return;
    setLoaded('loading');
    loadMyAvailability(user.id)
      .then((data) => {
        let next: AvailabilitySettings = { ...DEFAULT_SETTINGS, timezone: browserTimezone() };
        if (data.settings) next = data.settings;
        // Ainda não configurou: começa com a duração que o perfil público já mostra.
        else if (data.profileDuration) next = { ...next, duration_min: data.profileDuration };
        const nextRules = data.rules.map((r) => ({ ...r, start_time: hhmm(r.start_time), end_time: hhmm(r.end_time) }));
        setSettings(next);
        setWasAccepting(data.settings?.accepting_requests ?? false);
        setRules(nextRules);
        setExceptions(data.exceptions);
        setSavedSnapshot(JSON.stringify({ settings: next, rules: nextRules, exceptions: data.exceptions }));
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

  const dirty = loaded === 'ready' && snapshot !== savedSnapshot;
  const set = <K extends keyof AvailabilitySettings>(key: K, value: AvailabilitySettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
  const dayName = (d: number) => b.weekdays[d];
  const minutes = (n: number) => t.appointments.minutes.replace('{n}', String(n));

  const addWindow = (weekday: number) => {
    const existing = rules.filter((r) => r.weekday === weekday);
    const next = existing.length === 0 ? { start_time: '08:00', end_time: '12:00' } : { start_time: '14:00', end_time: '18:00' };
    setRules([...rules, { weekday, ...next }]);
  };
  const toggleDay = (weekday: number) => {
    if (rules.some((r) => r.weekday === weekday)) setRules(rules.filter((r) => r.weekday !== weekday));
    else addWindow(weekday);
  };
  const copyToWeekdays = (weekday: number) => {
    const source = rules.filter((r) => r.weekday === weekday);
    const kept = rules.filter((r) => !WEEKDAYS.includes(r.weekday) || r.weekday === weekday);
    const copies = WEEKDAYS.filter((d) => d !== weekday).flatMap((d) => source.map((r) => ({ ...r, weekday: d })));
    setRules([...kept, ...copies]);
    showToast(b.copied.replace('{day}', dayName(weekday)), 'info');
  };
  const updateRule = (index: number, patch: Partial<AvailabilityRule>) => setRules(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const updateException = (index: number, patch: Partial<AvailabilityException>) =>
    setExceptions(exceptions.map((e, i) => (i === index ? { ...e, ...patch } : e)));

  // "Copiar para os dias úteis" só aparece quando os dias úteis ainda não estão iguais.
  const rangesKey = (weekday: number) =>
    rules
      .filter((r) => r.weekday === weekday)
      .map((r) => `${r.start_time}-${r.end_time}`)
      .sort()
      .join('|');
  const weekdaysDiffer = new Set(WEEKDAYS.map(rangesKey)).size > 1;
  const slotsOf = (r: AvailabilityRule) => windowSlotTimes(r.start_time, r.end_time, settings.duration_min, settings.buffer_min);
  const weekTotal = rules.reduce((sum, r) => sum + slotsOf(r).length, 0);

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
      setSavedSnapshot(snapshot);
      markFeatureUsed(user.id, 'office_hours');
      onSaved?.(settings.accepting_requests);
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
  const open = settings.accepting_requests;

  return (
    <section id="horarios-atendimento" aria-labelledby="availability-title" className="surface scroll-mt-24 p-5 sm:p-8">
      <header className="max-w-2xl">
        <h2 id="availability-title" className="text-2xl font-semibold text-slate-900 dark:text-white">
          {b.settingsTitle}
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">{b.settingsHint}</p>
      </header>

      {loaded === 'loading' ? (
        <Loader2 className="mt-6 h-5 w-5 animate-spin text-slate-400" aria-label={t.common.loading} />
      ) : loaded === 'error' ? (
        <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-rose-700 dark:text-rose-300">
          <p>{b.loadError}</p>
          <button type="button" onClick={load} className="tap-target font-semibold underline">
            {t.common.retry}
          </button>
        </div>
      ) : premiumLocked ? (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
          <Crown className="h-5 w-5 flex-shrink-0 text-amber-600" aria-hidden="true" />
          <p className="min-w-0 flex-1">{b.premiumOnly}</p>
          <Link to={premiumLink('agenda')} className="font-semibold text-amber-800 underline dark:text-amber-200">
            {b.seePremium}
          </Link>
        </div>
      ) : (
        <>
          {/* Estado dos pedidos: a primeira coisa da tela, com o interruptor ao lado. */}
          <div
            className={cn(
              'mt-6 flex items-center gap-4 rounded-2xl p-4 transition-colors duration-300 sm:p-5',
              open ? 'bg-emerald-50 dark:bg-emerald-900/25' : 'bg-accent-soft/70 dark:bg-accent-soft/40',
            )}
          >
            <span className="relative flex h-3 w-3 flex-shrink-0" aria-hidden="true">
              {open && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500/50 motion-reduce:animate-none" />}
              <span className={cn('relative h-3 w-3 rounded-full', open ? 'bg-emerald-500' : 'bg-accent')} />
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn('font-semibold', open ? 'text-emerald-900 dark:text-emerald-100' : 'text-accent-ink')}>
                {open ? b.statusOpen : b.statusClosed}
                {open !== wasAccepting && <span className="ml-2 text-xs font-medium opacity-80">{b.statusUnsaved}</span>}
              </p>
              <p id="availability-status-hint" className="mt-0.5 text-sm text-slate-700 dark:text-slate-200">
                {open ? b.statusOpenHint : b.statusClosedHint}
              </p>
            </div>
            <label className="flex flex-shrink-0 items-center gap-2">
              <span className="sr-only sm:not-sr-only sm:text-sm sm:font-medium sm:text-slate-700 sm:dark:text-slate-200">{b.accepting}</span>
              <Switch checked={open} onChange={(v) => set('accepting_requests', v)} label={b.accepting} describedBy="availability-status-hint" />
            </label>
          </div>

          {/* Quando atende: faixas por dia, com a prévia do que cada faixa vira. */}
          <fieldset className="mt-8 min-w-0">
            <legend className={sectionTitle}>{b.sectionWhen}</legend>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
              {b.weekHint
                .replace('{n}', String(settings.duration_min))
                .replace('{buffer}', settings.buffer_min ? b.weekHintBuffer.replace('{n}', String(settings.buffer_min)) : '')}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{b.timezoneNote.replace('{tz}', settings.timezone)}</p>

            <ul className="mt-4 divide-y divide-slate-200/70 dark:divide-slate-700/60">
              {WEEK_ORDER.map((weekday) => {
                const windows = rules.map((r, index) => ({ r, index })).filter(({ r }) => r.weekday === weekday);
                const on = windows.length > 0;
                const dayActions = (
                  <>
                    <button type="button" onClick={() => addWindow(weekday)} className={ghostButton} aria-label={`${b.addWindow}: ${dayName(weekday)}`}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      {on ? b.addRange : b.addWindow}
                    </button>
                    {on && weekdaysDiffer && WEEKDAYS.includes(weekday) && (
                      <button type="button" onClick={() => copyToWeekdays(weekday)} className={ghostButton}>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        {b.copyToWeekdays}
                      </button>
                    )}
                  </>
                );
                return (
                  <li key={weekday} className="grid grid-cols-1 items-start gap-2 py-3.5 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-3">
                    {/* Celular: o dia e "Adicionar faixa" na mesma linha (cada dia ocupava ~190 px). */}
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:block">
                    <button
                      type="button"
                      onClick={() => toggleDay(weekday)}
                      aria-pressed={on}
                      aria-label={(on ? b.dayToggleOn : b.dayToggleOff).replace('{day}', dayName(weekday))}
                      className={cn(
                        'tap-target inline-flex items-center gap-2 justify-self-start sm:mt-1 rounded-full px-3 py-1.5 text-sm font-semibold transition-colors',
                        on
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
                      )}
                    >
                      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-white' : 'bg-slate-400')} />
                      {dayName(weekday).slice(0, 3)}
                      <span className="sr-only">{dayName(weekday).slice(3)}</span>
                    </button>
                      <div className="flex flex-wrap gap-1 sm:hidden">{dayActions}</div>
                    </div>

                    <div className="min-w-0 space-y-3">
                      {!on && <p className="text-sm sm:pt-2 text-slate-500 dark:text-slate-400">{b.closed}</p>}
                      {windows.map(({ r, index }) => {
                        const slots = slotsOf(r);
                        const invalid = !r.start_time || !r.end_time || r.end_time <= r.start_time;
                        return (
                          <div key={index} className="rise-in">
                            {/* Celular (frente 3): "09:00 até 12:00" e a lixeira numa linha só. */}
                            <div className="flex items-center gap-2">
                              <input
                                type="time"
                                value={r.start_time}
                                aria-label={`${dayName(weekday)}: ${b.from}`}
                                onChange={(e) => updateRule(index, { start_time: e.target.value })}
                                className={cn(inputClass, 'tabular w-[6.75rem] sm:w-[7.5rem]')}
                              />
                              <span className="text-sm text-slate-500 dark:text-slate-400">{b.until}</span>
                              <input
                                type="time"
                                value={r.end_time}
                                aria-label={`${dayName(weekday)}: ${b.to}`}
                                onChange={(e) => updateRule(index, { end_time: e.target.value })}
                                className={cn(inputClass, 'tabular w-[6.75rem] sm:w-[7.5rem]')}
                              />
                              <button
                                type="button"
                                onClick={() => setRules(rules.filter((_, i) => i !== index))}
                                aria-label={b.removeWindow.replace('{day}', dayName(weekday))}
                                className="tap-target rounded-full p-2 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/20"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                            <p
                              className={cn(
                                'mt-1.5 text-xs',
                                invalid || slots.length === 0 ? 'font-medium text-accent-ink' : 'tabular text-slate-600 dark:text-slate-300',
                              )}
                            >
                              {invalid
                                ? b.errorOrder
                                : slots.length === 0
                                  ? b.rangeTooShort.replace('{n}', String(settings.duration_min))
                                  : (slots.length === 1 ? b.rangeSlotsOne : b.rangeSlotsMany)
                                      .replace('{n}', String(slots.length))
                                      .replace('{list}', slots.join(' · '))}
                            </p>
                          </div>
                        );
                      })}
                      <div className="hidden flex-wrap gap-1 sm:flex">{dayActions}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="tabular mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              {weekTotal > 0 ? b.weekTotal.replace('{n}', String(weekTotal)) : b.weekTotalNone}
            </p>
          </fieldset>

          <fieldset className="mt-10 min-w-0 border-t border-slate-200/70 pt-8 dark:border-slate-700/60">
            <legend className="sr-only">{b.sectionHow}</legend>
            <p aria-hidden="true" className={sectionTitle}>
              {b.sectionHow}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{b.duration}</span>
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
                        {minutes(n)}
                      </option>
                    ))}
                </select>
                <span id="availability-duration-hint" className="block text-xs text-slate-500 dark:text-slate-400">
                  {b.durationHint}
                </span>
              </label>
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{b.buffer}</span>
                <select value={settings.buffer_min} onChange={(e) => set('buffer_min', Number(e.target.value))} className={inputClass}>
                  {BUFFERS.map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? b.noBuffer : minutes(n)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{b.mode}</span>
                <select value={settings.mode} onChange={(e) => set('mode', e.target.value as AppointmentMode)} className={inputClass}>
                  <option value="in_person">{t.appointments.inPerson}</option>
                  <option value="online">{t.appointments.online}</option>
                </select>
              </label>
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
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
          </fieldset>

          <fieldset className="mt-10 min-w-0 border-t border-slate-200/70 pt-8 dark:border-slate-700/60">
            <legend className="sr-only">{b.sectionRules}</legend>
            <p aria-hidden="true" className={sectionTitle}>
              {b.sectionRules}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{b.notice}</span>
                <select value={settings.min_notice_hours} onChange={(e) => set('min_notice_hours', Number(e.target.value))} className={inputClass}>
                  {NOTICES.map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? b.noNotice : b.hours.replace('{n}', String(n))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{b.horizon}</span>
                <select value={settings.horizon_days} onChange={(e) => set('horizon_days', Number(e.target.value))} className={inputClass}>
                  {HORIZONS.map((n) => (
                    <option key={n} value={n}>
                      {b.days.replace('{n}', String(n))}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>

          <fieldset className="mt-10 min-w-0 border-t border-slate-200/70 pt-8 dark:border-slate-700/60">
            <legend className="sr-only">{b.blockedTitle}</legend>
            <p aria-hidden="true" className={sectionTitle}>
              {b.blockedTitle}
            </p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{b.blockedHint}</p>
            <ul className="mt-3 space-y-3">
              {exceptions.map((e, index) => (
                <li key={index} className="rise-in grid grid-cols-2 items-end gap-3 sm:grid-cols-[10rem_10rem_minmax(0,1fr)_auto]">
                  <label className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{b.blockedFrom}</span>
                    <input type="date" value={e.starts_on} onChange={(ev) => updateException(index, { starts_on: ev.target.value })} className={inputClass} />
                  </label>
                  <label className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{b.blockedTo}</span>
                    <input
                      type="date"
                      value={e.ends_on}
                      min={e.starts_on}
                      onChange={(ev) => updateException(index, { ends_on: ev.target.value })}
                      className={inputClass}
                    />
                  </label>
                  <label className="col-span-2 space-y-1.5 sm:col-span-1">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{b.blockedNote}</span>
                    <input value={e.note} maxLength={120} onChange={(ev) => updateException(index, { note: ev.target.value })} className={inputClass} />
                  </label>
                  <button
                    type="button"
                    onClick={() => setExceptions(exceptions.filter((_, i) => i !== index))}
                    aria-label={b.removeBlocked}
                    className="tap-target justify-self-start rounded-full p-2.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/20"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setExceptions([...exceptions, { starts_on: todayIso(), ends_on: todayIso(), note: '' }])}
              className={cn(quietButton, 'mt-3')}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {b.addBlocked}
            </button>
          </fieldset>

          {/* Barra de salvar: gruda no fim da tela enquanto houver mudança (acima da barra do celular). */}
          <div
            className={cn(
              'z-20 -mx-2 mt-8 flex flex-wrap items-center gap-3 rounded-2xl px-2 py-2 transition-[background-color,box-shadow] duration-300',
              dirty &&
                'sticky bottom-[calc(var(--mobile-nav-h)+0.75rem)] bg-white/90 shadow-[0_10px_30px_-12px_rgb(var(--nc-shadow)/0.35)] backdrop-blur md:bottom-4 dark:bg-slate-900/90',
            )}
          >
            <button type="button" onClick={save} disabled={saving} className={primaryButton}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {b.save}
            </button>
            <p className="text-sm text-slate-600 dark:text-slate-300" role="status">
              {dirty ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-accent-ink">
                  <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
                  {b.unsaved}
                </span>
              ) : preview !== null ? (
                preview > 0 ? (
                  b.preview.replace('{n}', String(preview))
                ) : (
                  b.previewNone
                )
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  {b.allSaved}
                </span>
              )}
            </p>
          </div>
        </>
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
      <p className="flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
        {b.requestsError}
        <button type="button" onClick={load} className="tap-target font-semibold underline">
          {t.common.retry}
        </button>
      </p>
    );
  }
  if (!list?.length) return null;

  return (
    <section aria-labelledby={`requests-title-${clientId ?? 'all'}`} className="rounded-2xl bg-accent-soft/70 px-4 py-3 dark:bg-accent-soft/30">
      <h3 id={`requests-title-${clientId ?? 'all'}`} className="flex items-center gap-2 text-sm font-semibold text-accent-ink">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="absolute inset-0 animate-ping rounded-full bg-accent/60 motion-reduce:animate-none" />
          <span className="relative h-2 w-2 rounded-full bg-accent" />
        </span>
        {b.requestsTitle} ({list.length})
      </h3>
      <ul className="mt-1 divide-y divide-accent/20 dark:divide-accent/20">
        {list.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900 dark:text-white">
                {/* Primeira consulta: ainda não é paciente, então não há ficha para abrir. */}
                {!clientId && r.firstVisit && <span>{r.clientName}</span>}
                {!clientId && !r.firstVisit && (
                  <Link to={`/perfil?tab=patients&paciente=${r.client_id}&ver=appointments`} className="text-emerald-700 hover:underline dark:text-emerald-400">
                    {r.clientName}
                  </Link>
                )}
                {!clientId && ' · '}
                <span className="first-letter:uppercase">{b.requestedAt.replace('{when}', fmtWhen(r.starts_at, locale))}</span>
                <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">{t.appointments.minutes.replace('{n}', String(r.duration_min))}</span>
              </p>
              {r.note && <p className="mt-0.5 whitespace-pre-line text-slate-600 dark:text-slate-300">{r.note}</p>}
              {r.firstVisit && (
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-accent-ink ring-1 ring-accent/30 dark:bg-slate-900">{b.firstVisitBadge}</span>
                  {b.firstVisitAcceptHint}
                </p>
              )}
            </div>
            <div className="flex flex-shrink-0 gap-1.5">
              <button
                type="button"
                onClick={() => act(r, 'accept')}
                disabled={busy !== null}
                className="tap-target inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
                {b.accept}
              </button>
              <button type="button" onClick={() => act(r, 'decline')} disabled={busy !== null} className={quietButton}>
                <X className="h-4 w-4" aria-hidden="true" />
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

/** Segunda-feira (data local) da semana de `iso` (AAAA-MM-DD). */
function mondayOf(iso: string): Date {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
const shiftDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);

/** Calendário de uma semana por vez (cabe em qualquer tela) + horários do dia separados por período. */
function SlotPicker({
  option,
  firstVisit = false,
  onDone,
  onCancel,
}: {
  option: BookingOption;
  /** Primeira consulta: avisa antes de enviar que o aceite dá acesso aos dados (o envio é o consentimento). */
  firstVisit?: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslation();
  const b = t.booking;
  const locale = useLocale();
  const { showToast } = useToastStore();
  const [slots, setSlots] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const [week, setWeek] = useState<Date | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const name = option.full_name;

  const load = useCallback(() => {
    setFailed(false);
    availableSlots(option.nutritionist_id)
      .then((list) => {
        setSlots(list);
        const first = groupSlotsByDay(list)[0]?.day ?? null;
        setDay((d) => d ?? first);
        setWeek((w) => w ?? (first ? mondayOf(first) : mondayOf(todayIso())));
      })
      .catch((error) => {
        console.error('Error loading free times:', error);
        setFailed(true);
      });
  }, [option.nutritionist_id]);

  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(() => groupSlotsByDay(slots ?? []), [slots]);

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
  if (slots === null || !week) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-label={t.common.loading} />;

  const otherZone = browserTimezone() !== option.timezone;
  const byDay = new Map(groups.map((g) => [g.day, g.slots]));
  const days = Array.from({ length: 7 }, (_, i) => shiftDays(week, i));
  const firstWeek = groups.length ? mondayOf(groups[0].day) : week;
  const lastWeek = groups.length ? mondayOf(groups[groups.length - 1].day) : week;
  const daySlots = (day && byDay.get(day)) || [];
  const hourOf = (s: string) => new Date(s).getHours();
  const periods = [
    { label: b.periodMorning, list: daySlots.filter((s) => hourOf(s) < 12) },
    { label: b.periodAfternoon, list: daySlots.filter((s) => hourOf(s) >= 12 && hourOf(s) < 18) },
    { label: b.periodEvening, list: daySlots.filter((s) => hourOf(s) >= 18) },
  ].filter((p) => p.list.length > 0);
  const monthLabel = days[3].toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="min-w-0 space-y-5">
      <p className="text-sm text-slate-600 dark:text-slate-300">{b.bookHint.replace('{name}', name)}</p>
      {groups.length === 0 ? (
        <p className="rounded-2xl bg-gray-100/70 p-4 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">{b.noSlots.replace('{name}', name)}</p>
      ) : (
        <>
          <fieldset className="min-w-0">
            <legend className="sr-only">{b.chooseDay}</legend>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900 first-letter:uppercase dark:text-white" aria-live="polite">
                {monthLabel}
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setWeek(shiftDays(week, -7))}
                  disabled={week <= firstWeek}
                  aria-label={t.agenda.previous}
                  className="tap-target rounded-full p-2 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setWeek(shiftDays(week, 7))}
                  disabled={week >= lastWeek}
                  aria-label={t.agenda.next}
                  className="tap-target rounded-full p-2 text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div key={isoDay(week)} className="rise-in mt-2 grid grid-cols-7 gap-1">
              {days.map((d) => {
                const iso = isoDay(d);
                const count = byDay.get(iso)?.length ?? 0;
                const selected = iso === day;
                const weekdayShort = d.toLocaleDateString(locale, { weekday: 'short' }).replace('.', '');
                const full = d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={count === 0}
                    aria-pressed={selected}
                    aria-label={(count ? b.daySlots : b.dayNoSlots).replace('{day}', full).replace('{n}', String(count))}
                    onClick={() => {
                      setDay(iso);
                      setSlot(null);
                    }}
                    className={cn(
                      'flex min-w-0 flex-col items-center rounded-2xl px-0.5 py-2 transition-[background-color,color,transform] duration-200',
                      selected
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : count
                          ? 'text-slate-900 hover:bg-emerald-50 active:scale-95 dark:text-white dark:hover:bg-emerald-900/30'
                          : 'text-slate-400 dark:text-slate-500',
                    )}
                  >
                    <span className={cn('text-[11px] font-medium uppercase', selected ? 'text-emerald-50' : 'text-slate-500 dark:text-slate-400')}>
                      {weekdayShort.slice(0, 3)}
                    </span>
                    <span className="tabular mt-0.5 text-lg font-semibold leading-none">{d.getDate()}</span>
                    <span
                      aria-hidden="true"
                      className={cn('mt-1.5 h-1.5 w-1.5 rounded-full', count ? (selected ? 'bg-white' : 'bg-accent') : 'bg-transparent')}
                    />
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="min-w-0" role="group" aria-label={b.chooseTime}>
            <legend className="text-sm font-semibold first-letter:uppercase text-slate-900 dark:text-white">
              {day && byDay.has(day) ? dayLabel(day) : b.chooseTime}
            </legend>
            {daySlots.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{b.noSlotsDay}</p>
            ) : (
              <div key={day} className="rise-in mt-2 space-y-3">
                {periods.map((p) => (
                  <div key={p.label}>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{p.label}</p>
                    <div className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {p.list.map((s) => (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={s === slot}
                          onClick={() => setSlot(s)}
                          className={cn(
                            'tap-target tabular rounded-xl border py-2.5 text-sm font-semibold transition-[background-color,border-color,color,transform] duration-200 active:scale-95',
                            s === slot
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-200 text-slate-800 hover:border-emerald-400 hover:bg-emerald-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-emerald-900/30',
                          )}
                        >
                          {new Date(s).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {otherZone && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{b.timezoneNote.replace('{tz}', browserTimezone())}</p>}
          </fieldset>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{b.note}</span>
            <textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} placeholder={b.notePlaceholder} className={inputClass} />
          </label>
        </>
      )}
      {firstVisit && groups.length > 0 && (
        <p className="rounded-2xl bg-accent-soft/60 p-3 text-sm text-slate-700 dark:bg-accent-soft/20 dark:text-slate-200">
          {b.firstVisitConsent.replaceAll('{name}', name)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
        {groups.length > 0 && (
          <button type="button" onClick={send} disabled={!slot || sending} className={primaryButton}>
            {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {b.send}
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full px-4 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {b.cancel}
        </button>
        {groups.length > 0 && (
          <p className="text-sm text-slate-600 sm:ml-auto dark:text-slate-300" aria-live="polite">
            {slot ? <span className="font-medium text-slate-900 first-letter:uppercase dark:text-white">{b.selected.replace('{when}', fmtWhen(slot, locale))}</span> : b.chooseFirst}
          </p>
        )}
      </div>
    </div>
  );
}

/** Formato e duração da consulta numa linha ("60 min · Online"). */
function OptionMeta({ option }: { option: BookingOption }) {
  const t = useTranslation();
  const Icon = option.mode === 'online' ? Video : MapPin;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
      <Icon className="h-4 w-4" aria-hidden="true" />
      {t.booking.pickMeta
        .replace('{duration}', t.appointments.minutes.replace('{n}', String(option.duration_min)))
        .replace('{mode}', option.mode === 'online' ? t.appointments.online : t.appointments.inPerson)}
    </span>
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

  // Link "Agendar consulta" de outra tela (/perfil?agendar=<id>): abre o calendário desse nutricionista.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('agendar');
    if (wanted && options?.some((o) => o.nutritionist_id === wanted)) {
      setPicking(wanted);
      document.getElementById('pedir-consulta')?.scrollIntoView({ block: 'start' });
    }
  }, [options]);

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
    <section id="pedir-consulta" aria-label={b.requestsTitle} className="surface scroll-mt-24 divide-y divide-slate-200/70 px-5 dark:divide-slate-700/60 sm:px-6">
      {ids.map((id) => {
        const option = options.find((o) => o.nutritionist_id === id);
        const r = requests.get(id);
        const name = option?.full_name || r?.nutritionistName || '';
        const when = r ? fmtWhen(r.starts_at, locale) : '';
        return (
          <div key={id} className="space-y-4 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{b.pickTitle.replace('{name}', name)}</h2>
                {option && <OptionMeta option={option} />}
              </div>
              {option && r?.status !== 'pending' && picking !== id && (
                <button type="button" onClick={() => setPicking(id)} className={primaryButton}>
                  <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                  {b.bookAgain}
                </button>
              )}
            </div>
            {r?.status === 'pending' ? (
              <div className="space-y-2 rounded-2xl bg-accent-soft/70 p-4 text-sm dark:bg-accent-soft/30">
                <p className="font-semibold text-slate-900 dark:text-white">{b.pending.replace('{when}', when).replace('{name}', name)}</p>
                <p className="text-slate-600 dark:text-slate-300">{b.pendingNote}</p>
                <PushPrompt text={t.pushPrompt.reply.replace('{name}', name)} />
                <button type="button" onClick={() => withdraw(r)} disabled={busy} className={quietButton}>
                  <X className="h-4 w-4" aria-hidden="true" />
                  {b.withdraw}
                </button>
              </div>
            ) : (
              option && (
                <>
                  {(r?.status === 'declined' || r?.status === 'expired') && (
                    <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
                      {(r.status === 'declined' ? b.resultDeclined : b.resultExpired).replace('{name}', name).replace('{when}', when)}
                    </p>
                  )}
                  {picking === id && (
                    <div className="rise-in">
                      <SlotPicker
                        option={option}
                        onCancel={() => setPicking(null)}
                        onDone={() => {
                          setPicking(null);
                          load();
                        }}
                      />
                    </div>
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

// --- Paciente: agendar a partir de outra tela (Encontrar nutricionistas, perfil público) -------------------

/** Botão "Agendar consulta" que abre o calendário numa janela, sem sair da tela. */
export function BookButton({
  option,
  pending,
  firstVisit = false,
  onBooked,
  className,
}: {
  option: BookingOption;
  pending: boolean;
  /** Paciente sem vínculo: primeira consulta (o aceite cria o vínculo). */
  firstVisit?: boolean;
  onBooked: () => void;
  className?: string;
}) {
  const t = useTranslation();
  const b = t.booking;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    setOpen(true);
    dialog.current?.showModal();
  };
  const close = () => {
    dialog.current?.close();
    setOpen(false);
  };

  if (pending) {
    return (
      <Link
        to="/perfil#pedir-consulta"
        className={cn('inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3.5 py-2 text-sm font-semibold text-accent-ink dark:bg-accent-soft/30', className)}
      >
        <Check className="h-4 w-4" aria-hidden="true" />
        {b.pendingShort}
      </Link>
    );
  }

  return (
    <>
      <button type="button" onClick={show} className={cn(primaryButton, className)}>
        <CalendarPlus className="h-4 w-4" aria-hidden="true" />
        {b.bookCta}
      </button>
      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
        aria-labelledby={`book-title-${option.nutritionist_id}`}
        className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-white p-0 text-left shadow-2xl backdrop:bg-slate-950/40 backdrop:backdrop-blur-[2px] sm:m-auto sm:max-w-lg sm:rounded-3xl dark:bg-slate-900"
      >
        {open && (
          <div className="rise-in p-5 sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id={`book-title-${option.nutritionist_id}`} className="text-xl font-semibold text-slate-900 dark:text-white">
                  {b.pickTitle.replace('{name}', option.full_name)}
                </h2>
                <OptionMeta option={option} />
              </div>
              <button
                type="button"
                onClick={close}
                aria-label={b.close}
                className="tap-target rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-5">
              <SlotPicker
                option={option}
                firstVisit={firstVisit}
                onCancel={close}
                onDone={() => {
                  close();
                  onBooked();
                }}
              />
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
