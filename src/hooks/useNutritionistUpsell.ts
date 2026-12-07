import { useAuthStore } from '../store/auth';
import { usePremiumStore } from '../store/premium';
import { premiumLink, showNutritionistUpsell } from '../lib/premium-upsell';

/** Convite ao Premium Nutricionista nesta conta? (regra em src/lib/premium-upsell.ts) */
export function useNutritionistUpsell(): boolean {
  const isNutritionist = useAuthStore((s) => s.user?.type === 'Nutritionist');
  const loaded = usePremiumStore((s) => s.loaded);
  const nutritionistPro = usePremiumStore((s) => s.nutritionistPro);
  const isDemo = usePremiumStore((s) => s.isDemo);
  const isAdmin = usePremiumStore((s) => s.isAdmin);
  return showNutritionistUpsell({ isNutritionist, loaded, nutritionistPro, isDemo, isAdmin });
}

/** Para onde vai o "Conhecer o Premium" compartilhado: nutricionista à venda dele, paciente à Mentoria IA. */
export function useUpgradeLink(): string {
  const isNutritionist = useAuthStore((s) => s.user?.type === 'Nutritionist');
  return isNutritionist ? premiumLink() : '/mentoria-ia';
}
