import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, CheckCircle2, Circle, Crown, Flame, Lock, Target } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useHealthProfileStore } from '../../store/health-profile';
import { useNutritionTrackingStore } from '../../store/nutrition-tracking';
import { useOwnPremium } from '../../store/premium';
import { achievementsFor, weeklyChallenges, type Progress } from '../../lib/achievements';
import { newlyUnlocked, readCelebrations, streakGrew, writeCelebrations } from '../../lib/celebrations';
import { CountUp } from '../common/CountUp';
import { getMyProgress } from '../../services/progress';
import { listPlanViews } from '../../services/plans';
import { useAuthStore } from '../../store/auth';
import { cn } from '../../lib/utils';
import { appLocale } from '../../lib/format';
import { useToday } from '../../hooks/useToday';
import { Collapsible } from '../common/Collapsible';

/** Sequência, conquistas (todos) e desafios da semana (Premium) no painel do cliente. */
export function ProgressPanel() {
  const t = useTranslation();
  const c = t.clientPremium;
  const userId = useAuthStore((s) => s.user?.id);
  const goal = useHealthProfileStore((s) => s.profile.goal);
  // Recalcula quando o diário muda (novo registro no mesmo dia).
  const entriesCount = useNutritionTrackingStore((s) => s.entries.length);
  // Na virada do dia (e da semana, na segunda) a sequência e os desafios mudam.
  const today = useToday();
  const premium = useOwnPremium();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [hasPlan, setHasPlan] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // Comemorações (frente 4): conquistas novas desde a última visita e sequência que subiu.
  const healthLoaded = useHealthProfileStore((s) => s.loaded);
  const [fresh, setFresh] = useState<string[]>([]);
  const [streakFrom, setStreakFrom] = useState<number | null>(null);
  const [achOpen, setAchOpen] = useState(false);

  useEffect(() => {
    // Espera o perfil de saúde: conquistas de perda de peso dependem do objetivo, e sem ele
    // apareceriam "novas" assim que o perfil chegasse.
    if (!progress || !userId || !healthLoaded) return;
    const keys = achievementsFor(progress, goal).filter((a) => a.unlocked).map((a) => a.key);
    const seen = readCelebrations(userId);
    const news = newlyUnlocked(seen.achievements ?? null, keys);
    const grew = streakGrew(seen.streak ?? null, progress.streak);
    // Guarda a união: uma conquista que some (objetivo trocado) e volta não comemora de novo.
    writeCelebrations(userId, { achievements: Array.from(new Set([...(seen.achievements ?? []), ...keys])), streak: progress.streak });
    if (news.length) {
      setFresh(news);
      setAchOpen(true);
    }
    if (grew) setStreakFrom(seen.streak ?? 0);
  }, [progress, userId, goal, healthLoaded]);

  useEffect(() => {
    getMyProgress()
      .then(setProgress)
      .catch((error) => console.error('Error loading progress:', error));
  }, [entriesCount, today]);

  useEffect(() => {
    if (!userId) return;
    listPlanViews(userId)
      .then((plans) => setHasPlan(plans.some((p) => p.current)))
      .catch(() => setHasPlan(false));
  }, [userId]);

  if (!progress) return null;

  const achievements = achievementsFor(progress, goal);
  const unlocked = achievements.filter((a) => a.unlocked).length;
  // Primeiro as conquistadas; das que faltam, as mais perto de sair.
  // Conquista nova vem antes de todas: o bloco abre sozinho por causa dela, então ela tem de estar nas 6 primeiras.
  const isFresh = (key: string) => Number(fresh.includes(key));
  const ordered = [...achievements].sort(
    (a, b) => isFresh(b.key) - isFresh(a.key) || Number(b.unlocked) - Number(a.unlocked) || b.value / b.target - a.value / a.target,
  );
  const visible = showAll ? ordered : ordered.slice(0, 6);
  const challenges = weeklyChallenges(progress, hasPlan);
  const allDone = challenges.every((ch) => ch.done);
  // Período dos desafios (segunda a domingo), para não parecerem metas do dia.
  const weekStart = progress.week.start ? new Date(`${progress.week.start}T12:00:00`) : null;
  const weekEnd = weekStart ? new Date(weekStart.getTime() + 6 * 86400000) : null;
  const short = (d: Date) => d.toLocaleDateString(appLocale(), { day: '2-digit', month: '2-digit' });
  // Dias que ainda contam, com hoje (domingo = 1: último dia).
  const daysLeft = weekEnd ? Math.round((weekEnd.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86400000) + 1 : null;

  const doneCount = challenges.filter((ch) => ch.done).length;

  // Celular (frente 3): conquistas e desafios num bloco só, recolhidos, com o resumo na linha fechada.
  return (
    <section aria-label={c.progressTitle} className="surface divide-y divide-slate-200/70 px-5 dark:divide-slate-700/60">
      {/* Anúncio único das conquistas novas para leitor de tela. */}
      <p className="sr-only" aria-live="polite">
        {fresh.map((k) => c.newAchievement.replace('{name}', c.achievements[k as keyof typeof c.achievements]?.title ?? k)).join('. ')}
      </p>
      <Collapsible
        open={achOpen}
        onToggle={setAchOpen}
        icon={<Award className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />}
        title={c.progressTitle}
        summary={
          <>
            {c.unlocked.replace('{n}', String(unlocked)).replace('{total}', String(achievements.length))}
            {/* Sequência que subiu conta também aqui: o bloco só abre sozinho com conquista nova. */}
            {progress.streak > 0 && (
              <>
                {' · '}
                {c.streak.split('{n}')[0]}
                <CountUp from={streakFrom} to={progress.streak} />
                {c.streak.split('{n}')[1]}
              </>
            )}
          </>
        }
      >
        <div className="flex items-center gap-3 py-1">
          {/* `key` com o valor de partida: se a sequência subir de novo na mesma visita, pulsa outra vez. */}
          <Flame
            key={streakFrom ?? 'still'}
            className={cn('h-7 w-7 flex-shrink-0', progress.streak ? 'text-orange-500' : 'text-slate-300 dark:text-slate-600', streakFrom !== null && 'nc-pulse')}
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">
              {progress.streak ? (
                <>
                  {c.streak.split('{n}')[0]}
                  <CountUp from={streakFrom} to={progress.streak} />
                  {c.streak.split('{n}')[1]}
                </>
              ) : (
                c.streakZero
              )}
            </p>
            {progress.best_streak > 0 && <p className="text-xs text-slate-500 dark:text-slate-400">{c.best.replace('{n}', String(progress.best_streak))}</p>}
          </div>
        </div>

        <ul className="mt-2 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          {visible.map((a) => {
            const label = c.achievements[a.key];
            return (
              <li
                key={a.key}
                className={cn(
                  'flex gap-2.5 border-t border-slate-200/70 py-2.5 dark:border-slate-700/60',
                  fresh.includes(a.key) && 'nc-highlight -mx-2 px-2',
                )}
              >
                {a.unlocked ? (
                  <Award className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <Lock className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm font-semibold', a.unlocked ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300')}>{label.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{label.text}</p>
                  {!a.unlocked && a.target > 1 && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500 ease-out-expo motion-reduce:transition-none" style={{ width: `${Math.round((a.value / a.target) * 100)}%` }} />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {achievements.length > 6 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="tap-target mt-1 rounded-full px-3 py-1.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/30">
            {showAll ? c.showLess : t.profile.viewAll}
          </button>
        )}
      </Collapsible>

      <Collapsible
        icon={<Target className="h-5 w-5 text-amber-500" />}
        title={c.challengesTitle}
        summary={
          premium
            ? [
                c.challengesSummary.replace('{done}', String(doneCount)).replace('{total}', String(challenges.length)),
                daysLeft !== null && daysLeft >= 1 ? (daysLeft === 1 ? c.challengesLastDay : c.challengesDaysLeft.replace('{n}', String(daysLeft))) : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : c.challengesLocked
        }
      >
        {weekStart && weekEnd && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {c.challengesHint.replace('{from}', short(weekStart)).replace('{to}', short(weekEnd))}
          </p>
        )}

        <div className="relative mt-3">
          <ul className={cn('space-y-2.5', !premium && 'pointer-events-none select-none blur-[3px]')} aria-hidden={!premium}>
            {challenges.map((ch) => (
              <li key={ch.key}>
                <div className="flex items-center gap-2 text-sm">
                  {ch.done ? <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" /> : <Circle className="h-4 w-4 flex-shrink-0 text-slate-300 dark:text-slate-600" />}
                  {/* Feito: o check verde já diz; texto riscado era difícil de ler. */}
                  <span className={cn('flex-1', ch.done ? 'text-slate-600 dark:text-slate-300' : 'text-slate-800 dark:text-slate-100')}>
                    {c.challenges[ch.key].replace('{t}', String(ch.target))}
                  </span>
                  <span className="tabular text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {ch.value}/{ch.target}
                  </span>
                </div>
                <div className="ml-6 mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div className={cn('h-full rounded-full transition-[width,background-color] duration-500 ease-out-expo motion-reduce:transition-none', ch.done ? 'bg-emerald-500' : 'bg-amber-400')} style={{ width: `${Math.round((ch.value / ch.target) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
          {premium && allDone && <p className="mt-3 text-sm font-semibold text-emerald-700 dark:text-emerald-400">{c.allDone}</p>}
          {!premium && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-white/70 p-4 text-center dark:bg-slate-900/70">
              <p className="text-sm text-slate-700 dark:text-slate-200">{c.challengesLocked}</p>
              <Link to="/mentoria-ia" className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-amber-950 hover:bg-amber-400">
                <Crown className="h-4 w-4" />
                {c.seePremium}
              </Link>
            </div>
          )}
        </div>
      </Collapsible>
    </section>
  );
}
