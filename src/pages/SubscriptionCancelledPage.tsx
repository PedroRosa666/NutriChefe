import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useTranslation } from '../hooks/useTranslation';
import { useUpgradeLink } from '../hooks/useNutritionistUpsell';

export function SubscriptionCancelledPage() {
  const navigate = useNavigate();
  const t = useTranslation();
  // Tentar de novo: o nutricionista volta à venda dele (em /mentoria-ia, com IA própria, cairia no chat).
  const upgradeTo = useUpgradeLink();

  return (
    <div className="min-h-screen bg-gradient-to-br from-red-50 to-orange-50 dark:from-gray-900 dark:to-gray-800 flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        <div className="mb-6 flex justify-center">
          <div className="bg-red-100 dark:bg-red-900 p-4 rounded-full">
            <X className="w-12 h-12 text-red-600 dark:text-red-400" />
          </div>
        </div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-4">
          {t.pages.canceledTitle}
        </h1>
        <p className="text-gray-600 dark:text-gray-400 mb-6">
          {t.pages.canceledText}
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          {t.pages.canceledHint}
        </p>
        <div className="space-y-3">
          <button
            onClick={() => navigate(upgradeTo)}
            className="w-full px-6 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
          >
            {t.pages.tryAgain}
          </button>
          <button
            onClick={() => navigate('/')}
            className="w-full px-6 py-2 bg-gray-300 dark:bg-gray-600 text-gray-900 dark:text-white rounded-lg hover:bg-gray-400 dark:hover:bg-gray-700 transition-colors"
          >
            {t.pages.home}
          </button>
        </div>
      </div>
    </div>
  );
}
