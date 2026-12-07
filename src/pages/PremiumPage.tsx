import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { usePremiumStore } from '../store/premium';
import { premiumRoute, showNutritionistUpsell } from '../lib/premium-upsell';
import { NutritionistPremiumPage } from '../components/premium/NutritionistPremiumPage';
import { LoadingSpinner } from '../components/common/LoadingSpinner';

/** /premium: venda do Premium Nutricionista (o paciente tem a dele em /mentoria-ia). */
export function PremiumPage() {
  const user = useAuthStore((s) => s.user);
  const premium = usePremiumStore();
  const [params] = useSearchParams();

  const route = premiumRoute({ loggedIn: Boolean(user), isNutritionist: user?.type === 'Nutritionist' });
  if (route === 'login') {
    const next = encodeURIComponent(`/premium${params.toString() ? `?${params}` : ''}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (route === 'patient') return <Navigate to="/mentoria-ia" replace />;

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        {!premium.loaded ? (
          <div className="flex justify-center py-24"><LoadingSpinner /></div>
        ) : (
          <NutritionistPremiumPage
            upsell={showNutritionistUpsell({ isNutritionist: true, ...premium })}
            de={params.get('de')}
          />
        )}
      </div>
    </div>
  );
}
