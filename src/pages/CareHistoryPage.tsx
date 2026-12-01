import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, NotebookPen } from 'lucide-react';
import { useAuthStore } from '../store/auth';
import { useTranslation } from '../hooks/useTranslation';
import { listMyNutritionists } from '../services/care';
import { CareTimeline, type TimelineTarget } from '../components/timeline/CareTimeline';

const PATIENT_TARGETS: Record<TimelineTarget, string> = {
  plan: '/perfil?tab=plan',
  goals: '/perfil?tab=nutrition',
  appointments: '/perfil',
  anamnesis: '/anamnese',
  checkins: '/checkin',
};

/** Histórico do acompanhamento do paciente (/evolucao): eventos e orientações compartilhadas. */
export function CareHistoryPage() {
  const user = useAuthStore((s) => s.user);
  const t = useTranslation();
  const tl = t.timeline;
  const navigate = useNavigate();
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!user) return;
    // Só para mostrar "por Dra. Ana": se falhar, a lista aparece sem o nome.
    listMyNutritionists(user.id)
      .then((links) => setNames(Object.fromEntries(links.map((l) => [l.person.id, l.person.full_name ?? '']))))
      .catch(() => setNames({}));
  }, [user]);

  if (!user) return <Navigate to="/login?next=%2Fevolucao" replace />;
  if (user.type !== 'Client') return <Navigate to="/perfil" replace />;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:py-10">
      <Link to="/perfil" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-emerald-700 dark:text-slate-300">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t.common.back}
      </Link>
      <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-emerald-600 dark:text-emerald-300">NutriChef</span>
      <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white">
        <NotebookPen className="h-6 w-6 text-emerald-600" aria-hidden="true" />
        {tl.patientTitle}
      </h1>
      <p className="mb-6 mt-2 text-sm text-slate-600 dark:text-slate-300">{tl.patientIntro}</p>
      <CareTimeline
        clientId={user.id}
        mode="patient"
        currentUserId={user.id}
        names={names}
        onOpen={(target) => navigate(PATIENT_TARGETS[target])}
      />
    </div>
  );
}
