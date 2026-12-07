import { ArrowLeft } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuthStore } from '../../store/auth';
import { useSubscriptionStore } from '../../store/subscription';
import { AIChatInterface } from './AIChatInterface';
import { PremiumUpgrade } from './PremiumUpgrade';
import { useTranslation } from '../../hooks/useTranslation';
import { useCanUseAI, usePremiumStore } from '../../store/premium';
import { Navigate } from 'react-router-dom';
import { mentoringRoute } from '../../lib/premium-upsell';

interface AIMentoringPageProps {
  onBack: () => void;
}

export function AIMentoringPage({ onBack }: AIMentoringPageProps) {
  const { user } = useAuthStore();
  const { subscriptionLoaded } = useSubscriptionStore();
  const premiumLoaded = usePremiumStore((s) => s.loaded);
  const canUseAI = useCanUseAI();
  const t = useTranslation();

  const hasAIAccess = user && canUseAI;
  // Enquanto a assinatura carrega, não mostra a tela de venda para quem já é Premium.
  const checkingAccess = Boolean(user) && (!subscriptionLoaded || !premiumLoaded);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <motion.button
        onClick={onBack}
        initial={{ opacity: 0, x: -8 }}
        animate={{ opacity: 1, x: 0 }}
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors group"
      >
        <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
        {t.common.back}
      </motion.button>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
      >
        {checkingAccess ? (
          <div className="flex justify-center py-24">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          </div>
        ) : hasAIAccess ? (
          <>
          {/* Título principal da tela (o chat só tem título visível enquanto está vazio). */}
          <h1 className="sr-only">{t.labels.aiMentoring}</h1>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-xl shadow-gray-200/60 dark:shadow-none border border-gray-200 dark:border-gray-700/60 overflow-hidden">
            <AIChatInterface />
          </div>
          </>
        ) : mentoringRoute({ isNutritionist: user?.type === 'Nutritionist', hasAIAccess: false }) === 'premium' ? (
          // A venda do nutricionista fica em /premium (links antigos chegam aqui).
          <Navigate to="/premium" replace />
        ) : (
          <PremiumUpgrade />
        )}
      </motion.div>
    </div>
  );
}
