// Agenda do nutricionista (Painel → Agenda): a semana de consultas, os pedidos abertos e os horários de
// atendimento num lugar só. As ações de cada consulta continuam na ficha do paciente (Consultas).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ChevronRight, Loader2, MapPin, Settings2, Video } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useSettingsStore } from '../../store/settings';
import { useNotificationSignal } from '../../store/notifications';
import { listAppointments, type Appointment } from '../../services/appointments';
import { awaitingClient, awaitingNutritionist } from '../../services/reschedule';
import { AppointmentRequestsPanel, AvailabilitySettingsCard } from './Booking';
import { cn } from '../../lib/utils';

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Segunda-feira (00:00 local) da semana de `d`. */
function weekStartOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function AgendaView() {
  const t = useTranslation();
  const g = t.agenda;
  const locale = useSettingsStore((s) => (s.language === 'pt' ? 'pt-BR' : 'en-US'));
  const signal = useNotificationSignal((n) => n.kind.startsWith('appointment_') || n.kind.startsWith('reschedule_'));
  const [start, setStart] = useState(() => weekStartOf(new Date()));
  const [list, setList] = useState<Appointment[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    listAppointments({ from: start, to: addDays(start, 7), onlyScheduled: true })
      .then(setList)
      .catch((error) => {
        console.error('Error loading agenda:', error);
        setFailed(true);
        setList([]);
      });
  }, [start]);

  useEffect(() => {
    load();
  }, [load, signal]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const today = dayKey(new Date());
  const thisWeek = dayKey(start) === dayKey(weekStartOf(new Date()));
  const range = `${days[0].toLocaleDateString(locale, { day: '2-digit', month: 'short' })} – ${days[6].toLocaleDateString(locale, { day: '2-digit', month: 'short' })}`;
  const byDay = new Map<string, Appointment[]>();
  for (const a of list ?? []) {
    const k = dayKey(new Date(a.starts_at));
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="agenda-title" className="space-y-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="agenda-title" className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
              <CalendarClock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              {g.title}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">{g.subtitle}</p>
          </div>
          <a
            href="#horarios-atendimento"
            className="tap-target inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Settings2 className="h-4 w-4" aria-hidden="true" />
            {g.hoursLink}
          </a>
        </div>

        <AppointmentRequestsPanel onChanged={load} />

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setStart(addDays(start, -7))} aria-label={g.previous} className="tap-target rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <p className="min-w-[9rem] text-center text-sm font-semibold text-slate-900 dark:text-white" aria-live="polite">
            {range}
          </p>
          <button type="button" onClick={() => setStart(addDays(start, 7))} aria-label={g.next} className="tap-target rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          {!thisWeek && (
            <button type="button" onClick={() => setStart(weekStartOf(new Date()))} className="tap-target rounded-lg px-2 py-1 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300">
              {g.thisWeek}
            </button>
          )}
          {list && !failed && (
            <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">{(list.length === 1 ? g.countOne : g.countMany).replace('{n}', String(list.length))}</span>
          )}
        </div>

        {failed ? (
          <p className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
            {g.loadError}
            <button type="button" onClick={load} className="tap-target font-semibold underline">
              {t.common.retry}
            </button>
          </p>
        ) : list === null ? (
          <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label={t.common.loading} />
        ) : (
          <ol className="divide-y divide-slate-100 dark:divide-slate-800">
            {days.map((d) => {
              const k = dayKey(d);
              const items = byDay.get(k) ?? [];
              return (
                <li key={k} className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:gap-4">
                  <p className={cn('flex-shrink-0 text-sm font-semibold first-letter:uppercase sm:w-52', k === today ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-700 dark:text-slate-200')}>
                    {d.toLocaleDateString(locale, { weekday: 'long', day: '2-digit', month: '2-digit' })}
                    {k === today && <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">{g.today}</span>}
                  </p>
                  {items.length === 0 ? (
                    <p className="text-sm text-slate-400">{g.free}</p>
                  ) : (
                    <ul className="min-w-0 flex-1 space-y-1.5">
                      {items.map((a) => {
                        const s = new Date(a.starts_at);
                        return (
                          <li key={a.id}>
                            <Link
                              to={`/perfil?tab=patients&paciente=${a.client_id}&ver=appointments`}
                              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60"
                            >
                              <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                                {s.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              <span className="font-medium text-emerald-700 dark:text-emerald-300">{a.clientName}</span>
                              <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                                {a.mode === 'online' ? <Video className="h-3.5 w-3.5" aria-hidden="true" /> : <MapPin className="h-3.5 w-3.5" aria-hidden="true" />}
                                {t.appointments.minutes.replace('{n}', String(a.duration_min))}
                              </span>
                              {awaitingNutritionist(a.request) && (
                                <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-medium text-teal-800 dark:bg-teal-900/40 dark:text-teal-200">{g.rescheduleAsked}</span>
                              )}
                              {awaitingClient(a.request) && (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">{g.waitingPatient}</span>
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <AvailabilitySettingsCard />
    </div>
  );
}
