import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, FileDown, Loader2 } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useAuthStore } from '../../store/auth';
import { useHealthProfileStore } from '../../store/health-profile';
import { useOwnPremium } from '../../store/premium';
import { useToastStore } from '../../store/toast';
import { getPatientData, type PatientData } from '../../services/care';
import { listPlanViews } from '../../services/plans';
import { loadAdherence, type AdherenceResult } from '../../services/adherence';
import { PatientReportView } from '../care/PatientReportView';
import { markFeatureUsed } from '../../lib/feature-usage';

const PERIODS = [30, 90] as const;

/** Relatório de evolução do próprio cliente (Premium), no mesmo formato do relatório do nutricionista. */
export function SelfReportCard() {
  const t = useTranslation();
  const c = t.clientPremium;
  const user = useAuthStore((s) => s.user);
  const targetWeight = useHealthProfileStore((s) => s.profile.target_weight_kg);
  const premium = useOwnPremium();
  const navigate = useNavigate();
  const { showToast } = useToastStore();
  const [loading, setLoading] = useState<number | null>(null);
  const [report, setReport] = useState<{ days: number; data: PatientData; adherence: AdherenceResult | null } | null>(null);
  const close = useCallback(() => setReport(null), []);

  const open = async (days: number) => {
    if (!premium) {
      navigate('/mentoria-ia');
      return;
    }
    if (!user) return;
    setLoading(days);
    try {
      const [data, plans] = await Promise.all([getPatientData(user.id, days), listPlanViews(user.id).catch(() => [])]);
      // Adesão ao plano em uso (ou o mais recente), do nutricionista ou do próprio cliente.
      const plan = plans.find((p) => p.active && p.current) ?? plans.find((p) => p.current);
      const adherence = plan ? await loadAdherence(user.id, plan.createdBy).catch(() => null) : null;
      setReport({ days, data, adherence });
      markFeatureUsed(user.id, 'report');
    } catch (error) {
      console.error('Error preparing report:', error);
      showToast(t.adminPanel.loadError, 'error');
    } finally {
      setLoading(null);
    }
  };

  return (
    // Celular: título e texto na largura toda, períodos lado a lado embaixo. Tela larga: tudo numa linha.
    <section aria-labelledby="self-report-title" className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-5 sm:p-6">
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
          <FileDown className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="self-report-title" className="flex flex-wrap items-center gap-2 text-xl leading-tight text-slate-900 dark:text-white">
            {c.report.replace(' (PDF)', '')}
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">PDF</span>
            {!premium && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
                <Crown className="h-3 w-3" aria-hidden="true" />
                {c.badge}
              </span>
            )}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{c.reportHint}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-shrink-0">
        {PERIODS.map((days) => (
          <button
            key={days}
            type="button"
            onClick={() => open(days)}
            disabled={loading !== null}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-[background-color,transform] hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60 [&:nth-child(2)]:bg-emerald-50 [&:nth-child(2)]:text-emerald-800 [&:nth-child(2)]:hover:bg-emerald-100 dark:[&:nth-child(2)]:bg-emerald-900/30 dark:[&:nth-child(2)]:text-emerald-200"
          >
            {loading === days && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {c.reportDays.replace('{n}', String(days))}
          </button>
        ))}
      </div>

      {report && user && (
        <PatientReportView
          patientName={user.name}
          data={report.data}
          adherence={report.adherence}
          nutritionistName="NutriChef"
          crn={null}
          contact={null}
          days={report.days}
          targetWeight={targetWeight ?? null}
          title={c.report.replace(' (PDF)', '')}
          onDone={close}
        />
      )}
    </section>
  );
}
