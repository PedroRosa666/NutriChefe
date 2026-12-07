import { useEffect, useMemo, useState } from 'react';
import { Crown, UserPlus } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useTranslation } from '../../hooks/useTranslation';
import { useProfessionalProfile, professionalChecklist } from '../../hooks/useProfessionalProfile';
import { DashboardHero } from './DashboardHero';
import { useGreeting } from '../../hooks/useGreeting';
import { firstNameOf } from '../../lib/format';
import { usePremiumStore } from '../../store/premium';
import { useUnreadMessagesStore } from '../../store/unread-messages';
import { UpcomingAppointments } from '../care/Appointments';
import { CrnVerificationCard } from '../care/CrnVerificationCard';
import { AttentionPanel, usePatientsAttention } from '../care/AttentionPanel';
import { StartHere } from './StartHere';
import { getMyCrnStatus, type CrnStatus } from '../../services/verification';
import { premiumLink } from '../../lib/premium-upsell';
import { useNutritionistUpsell } from '../../hooks/useNutritionistUpsell';

/**
 * Painel do nutricionista: quem precisa de você e o que vem a seguir. O perfil público e as
 * receitas ficam em Perfil (NutritionistInsights), não aqui.
 */
export function NutritionistDashboard() {
  const { user } = useAuthStore();
  const t = useTranslation();
  const userId = user?.id;
  const { profile, loading: profileLoading } = useProfessionalProfile(userId);
  // O perfil só aparece na lista de nutricionistas depois do CRN aprovado.
  const [crnStatus, setCrnStatus] = useState<CrnStatus | null>(null);
  useEffect(() => {
    if (!userId) return;
    getMyCrnStatus(userId)
      .then((r) => setCrnStatus(r.status))
      .catch((e) => console.error('Error loading CRN status:', e));
  }, [userId]);

  const { flagged, failed: attentionFailed, retry: retryAttention } = usePatientsAttention();
  const unread = useUnreadMessagesStore((s) => s.count);
  const greeting = useGreeting();
  const { nutritionistPro, activePatients, freePatientLimit, isVisitor, loaded: premiumLoaded } = usePremiumStore();
  const upsell = useNutritionistUpsell();
  const checklist = professionalChecklist(profile ? { ...profile, avatar_url: user?.avatar_url ?? profile.avatar_url } : null);
  const completeness = Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100);
  // Sinais do "Comece por aqui": objeto estável (o cartão não recalcula a cada render do Painel) e o
  // número de pacientes só depois de carregado (0 inicial não quer dizer "sem paciente").
  const startSignals = useMemo(
    () => ({
      crnApproved: crnStatus === 'approved' || crnStatus === 'pending',
      profileComplete: completeness >= 75,
      patients: premiumLoaded ? activePatients : undefined,
    }),
    [crnStatus, completeness, premiumLoaded, activePatients],
  );

  // Hooks acima precisam rodar sempre, antes de qualquer retorno antecipado.
  if (!user || user.type !== 'Nutritionist') return null;
  const firstName = firstNameOf(user.name, t.recipe.authorFallbackName);


  // Enquanto carrega, blocos cinzas no lugar de "0".
  if (profileLoading || flagged === null) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="h-44 animate-pulse rounded-3xl bg-slate-100 dark:bg-slate-800" />
        <div className="h-56 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <DashboardHero
        title={`${greeting}, ${firstName}!`}
        subtitle={t.profileUi.nutritionistHint}
        stats={[
          {
            label: t.profileUi.needAttention,
            value: attentionFailed ? '—' : String(flagged.length),
            hint: !attentionFailed && activePatients > 0 && flagged.length === 0 ? t.profileUi.allCaughtUp : undefined,
            to: '/perfil?tab=patients&filtro=atencao',
          },
          { label: t.profileUi.unreadMessages, value: String(unread), to: '/perfil?tab=messages' },
          {
            to: '/perfil?tab=patients',
            label: t.profileUi.activePatients,
            value: String(activePatients),
            hint: nutritionistPro
              ? t.profileUi.unlimitedPatients
              : t.profileUi.patientsOfLimit.replace('{n}', String(activePatients)).replace('{max}', String(freePatientLimit)),
          },
        ]}
        // Pacientes e Mensagens já estão na navegação e nos números acima; fica só o convite.
        // Visitante da demonstração não convida.
        // Sem o Premium (e fora da demonstração): entrada fixa para a página dele, ao lado do convite.
        actions={isVisitor ? [] : [
          { to: '/perfil?tab=patients&convidar=1', label: t.profileUi.invitePatient, icon: UserPlus },
          ...(upsell ? [{ to: premiumLink(), label: t.nutritionistPremium.crownLabel, icon: Crown }] : []),
        ]}
      />
      <CrnVerificationCard />
      {/* Em tela larga, fila e consultas lado a lado: uma lista só na largura toda ficava esticada. */}
      {activePatients > 0 ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
          <AttentionPanel flagged={flagged} failed={attentionFailed} onRetry={retryAttention} hasPatients />
          <UpcomingAppointments />
        </div>
      ) : (
        <UpcomingAppointments />
      )}
      {/* "Comece por aqui": também na demonstração (é a vitrine do que o app faz). */}
      {crnStatus !== null && (
        <StartHere
          role="nutritionist"
          signals={startSignals}
        />
      )}
    </div>
  );
}
