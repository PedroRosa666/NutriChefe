// Agenda do nutricionista (Painel → Agenda): a semana de consultas, os pedidos abertos e os horários de
// atendimento num lugar só. As ações de cada consulta continuam na ficha do paciente (Consultas).
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Loader2, MapPin, Video } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useSettingsStore } from '../../store/settings';
import { useAuthStore } from '../../store/auth';
import { useNotificationSignal } from '../../store/notifications';
import { listAppointments, type Appointment } from '../../services/appointments';
import { loadMyAvailability } from '../../services/availability';
import { awaitingClient, awaitingNutritionist } from '../../services/reschedule';
import { AppointmentRequestsPanel, AvailabilitySettingsCard } from './Booking';
import { cn } from '../../lib/utils';
import { FeatureTip } from '../common/FeatureTip';

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Segunda-feira (00:00 local) da semana de `d`. */
function weekStartOf(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const navButton =
  'tap-target rounded-full p-2 text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800';

export function AgendaView() {
  const t = useTranslation();
  const g = t.agenda;
  const user = useAuthStore((s) => s.user);
  const locale = useSettingsStore((s) => (s.language === 'pt' ? 'pt-BR' : 'en-US'));
  const signal = useNotificationSignal((n) => n.kind.startsWith('appointment_') || n.kind.startsWith('reschedule_'));
  const [params, setParams] = useSearchParams();
  const section = params.get('secao') === 'horarios' ? 'hours' : 'week';
  const [start, setStart] = useState(() => weekStartOf(new Date()));
  const [list, setList] = useState<Appointment[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Pedidos abertos ou fechados (null = ainda não sabe / sem configuração carregada).
  const [accepting, setAccepting] = useState<boolean | null>(null);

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

  useEffect(() => {
    if (!user) return;
    loadMyAvailability(user.id)
      .then((data) => setAccepting(data.settings?.accepting_requests ?? false))
      .catch(() => setAccepting(null));
  }, [user]);

  const go = (next: 'week' | 'hours') => {
    const p = new URLSearchParams(params);
    if (next === 'hours') p.set('secao', 'horarios');
    else p.delete('secao');
    setParams(p, { replace: true });
  };

  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const today = dayKey(new Date());
  const thisWeek = dayKey(start) === dayKey(weekStartOf(new Date()));
  const range = `${days[0].toLocaleDateString(locale, { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`;
  const byDay = new Map<string, Appointment[]>();
  for (const a of list ?? []) {
    const k = dayKey(new Date(a.starts_at));
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  const tabs = [
    { id: 'week' as const, label: g.tabWeek },
    { id: 'hours' as const, label: g.tabHours },
  ];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 id="agenda-title" className="text-3xl font-semibold text-slate-900 dark:text-white">
            {g.title}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{g.subtitle}</p>
        </div>
        <div role="tablist" aria-label={g.title} className="inline-flex rounded-full bg-gray-100 p-1 dark:bg-slate-800">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={section === tab.id}
              onClick={() => go(tab.id)}
              className={cn(
                'relative rounded-full px-4 py-2 text-sm font-semibold transition-colors',
                section === tab.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
              )}
            >
              {tab.label}
              {tab.id === 'hours' && accepting !== null && (
                <span
                  aria-hidden="true"
                  className={cn('ml-2 inline-block h-2 w-2 rounded-full align-middle', accepting ? 'bg-emerald-500' : 'bg-accent')}
                />
              )}
            </button>
          ))}
        </div>
      </header>

      {/* Pedidos fechados: o motivo mais comum de "ninguém pede consulta". Fica visível nas duas abas. */}
      {accepting === false && section === 'week' && (
        <div className="rise-in flex flex-wrap items-center gap-3 rounded-2xl bg-accent-soft/70 px-4 py-3 dark:bg-accent-soft/40">
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full bg-accent" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm font-medium text-slate-800 dark:text-slate-100">{g.closedBanner}</p>
          <button
            type="button"
            onClick={() => go('hours')}
            className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
          >
            {g.closedAction}
          </button>
        </div>
      )}

      {section === 'hours' ? (
        <AvailabilitySettingsCard onSaved={setAccepting} />
      ) : (
        <section aria-labelledby="agenda-week-title" className="surface p-4 sm:p-6">
          {/* Sem pedidos o painel não desenha nada e o espaço some junto. */}
          <div className="[&:not(:empty)]:mb-5">
            <AppointmentRequestsPanel onChanged={load} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <h3 id="agenda-week-title" className="mr-1 font-display text-xl font-semibold text-slate-900 dark:text-white" aria-live="polite">
              {range}
            </h3>
            <button type="button" onClick={() => setStart(addDays(start, -7))} aria-label={g.previous} className={navButton}>
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setStart(addDays(start, 7))} aria-label={g.next} className={navButton}>
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            {!thisWeek && (
              <button
                type="button"
                onClick={() => setStart(weekStartOf(new Date()))}
                className="tap-target rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
              >
                {g.thisWeek}
              </button>
            )}
            {list && !failed && (
              <span className="tabular ml-auto rounded-full bg-gray-100 px-3 py-1 text-sm font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {(list.length === 1 ? g.countOne : g.countMany).replace('{n}', String(list.length))}
              </span>
            )}
          </div>

          {failed ? (
            <p className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
              {g.loadError}
              <button type="button" onClick={load} className="tap-target font-semibold underline">
                {t.common.retry}
              </button>
            </p>
          ) : list === null ? (
            <Loader2 className="mt-4 h-5 w-5 animate-spin text-slate-400" aria-label={t.common.loading} />
          ) : (
            // Celular: um dia por linha (data à esquerda). Computador: a semana em 7 colunas.
            <ol key={dayKey(start)} className="mt-4 divide-y divide-slate-200/70 lg:grid lg:grid-cols-7 lg:gap-2 lg:divide-y-0 dark:divide-slate-700/60">
              {days.map((d, i) => {
                const k = dayKey(d);
                const items = byDay.get(k) ?? [];
                const isToday = k === today;
                const past = k < today;
                return (
                  <li
                    key={k}
                    style={{ ['--i' as string]: i }}
                    className={cn(
                      'rise-in flex gap-4 py-3 lg:min-h-[12rem] lg:flex-col lg:gap-3 lg:rounded-2xl lg:px-2.5 lg:py-3',
                      isToday ? 'lg:bg-emerald-50/70 dark:lg:bg-emerald-900/15' : 'lg:bg-gray-100/50 dark:lg:bg-slate-800/40',
                    )}
                  >
                    <p className={cn('flex w-12 flex-shrink-0 flex-col items-center lg:w-auto lg:flex-row lg:items-baseline lg:gap-1.5')}>
                      {/* Dia passado mais apagado pela cor do número, não por opacidade: a opacidade derrubava
                          o contraste do nome do dia abaixo de 4,5:1 (axe, frente 5). */}
                      <span className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                        {d.toLocaleDateString(locale, { weekday: 'short' }).replace('.', '')}
                      </span>
                      <span
                        className={cn(
                          'tabular mt-0.5 flex h-9 w-9 items-center justify-center rounded-full text-lg font-semibold lg:mt-0 lg:h-8 lg:w-8',
                          isToday ? 'bg-accent text-white' : past ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white',
                        )}
                      >
                        {d.getDate()}
                      </span>
                      {isToday && <span className="sr-only">({g.today})</span>}
                    </p>
                    {items.length === 0 ? (
                      <p className="self-center text-sm text-slate-400 lg:self-start lg:px-1">{g.emptyDay}</p>
                    ) : (
                      <ul className="min-w-0 flex-1 space-y-1.5">
                        {items.map((a) => {
                          const asked = awaitingNutritionist(a.request);
                          const waiting = awaitingClient(a.request);
                          return (
                            <li key={a.id}>
                              <Link
                                to={`/perfil?tab=patients&paciente=${a.client_id}&ver=appointments`}
                                className={cn(
                                  'group block rounded-xl px-3 py-2 text-sm transition-[background-color,transform] duration-200 ease-out-expo motion-safe:hover:-translate-y-px',
                                  asked
                                    ? 'bg-teal-100/80 hover:bg-teal-100 dark:bg-teal-900/40'
                                    : 'bg-white shadow-[0_1px_2px_rgb(var(--nc-shadow)/0.08)] hover:bg-emerald-50 lg:bg-white dark:bg-slate-900 dark:hover:bg-slate-800',
                                )}
                              >
                                <span className="tabular block font-semibold text-slate-900 dark:text-white">
                                  {time(a.starts_at)}
                                  <span className="ml-1.5 inline-flex items-center gap-1 align-middle text-xs font-normal text-slate-500 dark:text-slate-400">
                                    {a.mode === 'online' ? <Video className="h-3.5 w-3.5" aria-hidden="true" /> : <MapPin className="h-3.5 w-3.5" aria-hidden="true" />}
                                    {t.appointments.minutes.replace('{n}', String(a.duration_min))}
                                  </span>
                                </span>
                                <span className="block truncate font-medium text-emerald-700 group-hover:underline dark:text-emerald-300">{a.clientName}</span>
                                {asked && <span className="mt-0.5 block text-xs font-medium text-teal-800 dark:text-teal-200">{g.rescheduleAsked}</span>}
                                {waiting && <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">{g.waitingPatient}</span>}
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
          {list && !failed && list.length === 0 && (
            // Semana vazia (no domingo, a que está acabando): um toque leva à próxima.
            <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-slate-500 dark:text-slate-400 lg:justify-center">
              {g.noneThisWeek}
              <button
                type="button"
                onClick={() => setStart(addDays(start, 7))}
                className="tap-target rounded-full px-2 py-1 font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
              >
                {g.seeNextWeek}
              </button>
            </p>
          )}
          {list && !failed && list.length === 0 && accepting === true && <FeatureTip tip="agenda_requests" className="mt-4" text={t.tips.agendaRequests} />}
        </section>
      )}
    </div>
  );
}
