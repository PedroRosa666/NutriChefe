import React, { useState, useEffect, useId } from 'react';
import { useFocusField } from '../../hooks/useFocusField';
import { Link } from 'react-router-dom';
import { Save, ArrowLeft, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { confirmDialog } from '../../store/confirm';
import { PUBLIC_PROFILE_COLUMNS } from '../../lib/profile-columns';
import { useAuthStore } from '../../store/auth';
import { useToastStore } from '../../store/toast';
import { useTranslation } from '../../hooks/useTranslation';
import { cn } from '../../lib/utils';
import { premiumLink } from '../../lib/premium-upsell';
import { useNutritionistUpsell } from '../../hooks/useNutritionistUpsell';

const SPECIALIZATIONS_OPTIONS = [
  'sports',
  'clinical',
  'weightLoss',
  'womensHealth',
  'pediatric',
  'geriatric',
  'vegetarian',
  'diabetes',
  'cardiovascular',
  'gastrointestinal',
];

const normalizeSpecialization = (spec: string): string => {
  const specMap: Record<string, string> = {
    'sports': 'sports',
    'Sports Nutrition': 'sports',
    'Nutrição Esportiva': 'sports',
    'clinical': 'clinical',
    'Clinical Nutrition': 'clinical',
    'Nutrição Clínica': 'clinical',
    'weightLoss': 'weightLoss',
    'Weight Loss': 'weightLoss',
    'Emagrecimento': 'weightLoss',
    'womensHealth': 'womensHealth',
    'Women\'s Health': 'womensHealth',
    'Saúde da Mulher': 'womensHealth',
    'pediatric': 'pediatric',
    'Pediatric Nutrition': 'pediatric',
    'Nutrição Pediátrica': 'pediatric',
    'geriatric': 'geriatric',
    'Geriatric Nutrition': 'geriatric',
    'Nutrição Geriátrica': 'geriatric',
    'vegetarian': 'vegetarian',
    'Vegetarian/Vegan': 'vegetarian',
    'Vegetariano/Vegano': 'vegetarian',
    'diabetes': 'diabetes',
    'Diabetes Management': 'diabetes',
    'Controle de Diabetes': 'diabetes',
    'cardiovascular': 'cardiovascular',
    'Cardiovascular Health': 'cardiovascular',
    'Saúde Cardiovascular': 'cardiovascular',
    'gastrointestinal': 'gastrointestinal',
    'Gastrointestinal Health': 'gastrointestinal',
    'Saúde Gastrointestinal': 'gastrointestinal',
  };

  return specMap[spec] || spec;
};

export function EditProfessionalProfile() {
  const fid = useId();
  const { user } = useAuthStore();
  const { showToast } = useToastStore();
  const t = useTranslation();
  const upsell = useNutritionistUpsell();
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);
  // Item pendente da "Força do perfil" abre aqui, já no campo (?campo=bio).
  useFocusField(!initialLoading);
  const [formData, setFormData] = useState({
    professional_bio: '',
    specializations: [] as string[],
    education: '',
    certifications: '',
    years_of_experience: 0,
    approach: '',
    consultation_price: 0,
    consultation_duration: 60,
    accepts_health_insurance: false,
    health_insurances: '',
    phone: '',
    whatsapp: '',
    instagram: '',
    website: '',
    clinic_address: '',
    profile_visibility: 'public',
    accepting_new_clients: true,
  });

  const userId = user?.id;

  // Recarrega quando a sessão termina de carregar (antes, sem usuário no 1º render,
  // o carregamento nunca acontecia e o spinner ficava preso).
  useEffect(() => {
    if (userId) loadProfile(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const loadProfile = async (profileId: string) => {
    try {
      const { data } = await supabase
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq('id', profileId)
        .maybeSingle();

      if (data) {
        setFormData({
          professional_bio: data.professional_bio || '',
          specializations: (data.specializations || []).map(normalizeSpecialization),
          education: data.education || '',
          certifications: (data.certifications || []).join('\n'),
          years_of_experience: data.years_of_experience || 0,
          approach: data.approach || '',
          consultation_price: data.consultation_price || 0,
          consultation_duration: data.consultation_duration || 60,
          accepts_health_insurance: data.accepts_health_insurance || false,
          health_insurances: (data.health_insurances || []).join('\n'),
          phone: data.phone || '',
          whatsapp: data.whatsapp || '',
          instagram: data.instagram || '',
          website: data.website || '',
          clinic_address: data.clinic_address || '',
          profile_visibility: data.profile_visibility || 'public',
          accepting_new_clients: data.accepting_new_clients ?? true,
        });
      }
    } catch (error) {
      console.error('Error loading profile:', error);
      showToast(t.feedback.profile.loadError, 'error');
    } finally {
      setInitialLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setLoading(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          professional_bio: formData.professional_bio,
          specializations: formData.specializations,
          education: formData.education,
          certifications: formData.certifications
            .split('\n')
            .map(c => c.trim())
            .filter(c => c),
          years_of_experience: formData.years_of_experience,
          approach: formData.approach,
          consultation_price: formData.consultation_price,
          consultation_duration: formData.consultation_duration,
          accepts_health_insurance: formData.accepts_health_insurance,
          health_insurances: formData.health_insurances
            .split('\n')
            .map(i => i.trim())
            .filter(i => i),
          phone: formData.phone,
          whatsapp: formData.whatsapp,
          instagram: formData.instagram,
          website: formData.website,
          clinic_address: formData.clinic_address,
          profile_visibility: formData.profile_visibility,
          accepting_new_clients: formData.accepting_new_clients,
        })
        .eq('id', user.id);

      if (error) throw error;

      setHasChanges(false);
      showToast(t.nutritionists.editProfile.saved, 'success');
    } catch (error) {
      console.error('Error updating profile:', error);
      showToast(t.nutritionists.editProfile.error, 'error');
    } finally {
      setLoading(false);
    }
  };

  const toggleSpecialization = (spec: string) => {
    setFormData(prev => {
      const normalizedSpecs = prev.specializations.map(normalizeSpecialization);
      const hasSpec = normalizedSpecs.includes(spec);

      if (hasSpec) {
        return {
          ...prev,
          specializations: prev.specializations.filter(s => normalizeSpecialization(s) !== spec),
        };
      } else {
        return {
          ...prev,
          specializations: [...prev.specializations, spec],
        };
      }
    });

    setHasChanges(true);
  };

  const handleFieldChange = <K extends keyof typeof formData>(field: K, value: (typeof formData)[K]) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    setHasChanges(true);
  };

  if (initialLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600"></div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8 relative">

      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {t.nutritionists.editProfile.professionalInfo}
          </h3>
          {userId && (
            <Link to={`/nutricionista/${userId}`} className="rounded-lg px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-900/20">
              {t.profile.viewPublicProfile}
            </Link>
          )}
        </div>

        <div className="space-y-4">
          <div data-field="bio">
            <label htmlFor={`${fid}-1`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.bio}
            </label>
            <textarea id={`${fid}-1`}
              value={formData.professional_bio}
              onChange={(e) => handleFieldChange('professional_bio', e.target.value)}
              rows={4}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
              placeholder={t.nutritionists.editProfile.fields.bioPlaceholder}
            />
          </div>

          <div data-field="specializations">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.specializations}
            </label>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {SPECIALIZATIONS_OPTIONS.map((spec) => {
                const normalizedSpecs = formData.specializations.map(normalizeSpecialization);
                const isSelected = normalizedSpecs.includes(spec);

                return (
                  <button
                    key={spec}
                    type="button"
                    onClick={() => toggleSpecialization(spec)}
                    className={cn(
                      "px-3 py-2 rounded-lg text-sm font-medium transition-colors",
                      isSelected
                        ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border-2 border-emerald-500"
                        : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-2 border-transparent hover:border-gray-300"
                    )}
                  >
                    {t.nutritionists.specializations[spec as keyof typeof t.nutritionists.specializations]}
                  </button>
                );
              })}
            </div>
          </div>

          <div data-field="education">
            <label htmlFor={`${fid}-2`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.education}
            </label>
            <input id={`${fid}-2`}
              type="text"
              value={formData.education}
              onChange={(e) => handleFieldChange('education', e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
              placeholder={t.nutritionists.editProfile.fields.educationPlaceholder}
            />
          </div>

          <div>
            <label htmlFor={`${fid}-3`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.certifications}
            </label>
            <textarea id={`${fid}-3`}
              value={formData.certifications}
              onChange={(e) => handleFieldChange('certifications', e.target.value)}
              rows={3}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
              placeholder={t.nutritionists.editProfile.fields.certificationsPlaceholder}
            />
          </div>

          <div data-field="experience">
            <label htmlFor={`${fid}-4`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.yearsOfExperience}
            </label>
            <input id={`${fid}-4`}
              type="number"
              min="0"
              value={formData.years_of_experience}
              onChange={(e) => handleFieldChange('years_of_experience', parseInt(e.target.value) || 0)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label htmlFor={`${fid}-5`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.approach}
            </label>
            <textarea id={`${fid}-5`}
              value={formData.approach}
              onChange={(e) => handleFieldChange('approach', e.target.value)}
              rows={4}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
              placeholder={t.nutritionists.editProfile.fields.approachPlaceholder}
            />
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {t.nutritionists.editProfile.consultationSettings}
        </h3>

        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div data-field="price">
              <label htmlFor={`${fid}-6`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t.nutritionists.editProfile.fields.consultationPrice}
              </label>
              <input id={`${fid}-6`}
                type="number"
                min="0"
                step="0.01"
                value={formData.consultation_price}
                onChange={(e) => handleFieldChange('consultation_price', parseFloat(e.target.value) || 0)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label htmlFor={`${fid}-7`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t.nutritionists.editProfile.fields.consultationDuration}
              </label>
              <input id={`${fid}-7`}
                type="number"
                min="15"
                step="15"
                value={formData.consultation_duration}
                onChange={(e) => handleFieldChange('consultation_duration', parseInt(e.target.value) || 60)}
                aria-describedby={`${fid}-7-hint`}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
              />
              {/* Duas durações: esta é a do perfil público; a dos pedidos fica em Horários de atendimento. */}
              <p id={`${fid}-7-hint`} className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {t.nutritionists.editProfile.fields.consultationDurationHint}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="accepts_insurance"
              checked={formData.accepts_health_insurance}
              onChange={(e) => handleFieldChange('accepts_health_insurance', e.target.checked)}
              className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
            />
            <label htmlFor="accepts_insurance" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {t.nutritionists.editProfile.fields.acceptsInsurance}
            </label>
          </div>

          {formData.accepts_health_insurance && (
            <div>
              <label htmlFor={`${fid}-8`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                {t.nutritionists.editProfile.fields.insurances}
              </label>
              <textarea id={`${fid}-8`}
                value={formData.health_insurances}
                onChange={(e) => handleFieldChange('health_insurances', e.target.value)}
                rows={3}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
                placeholder={t.nutritionists.editProfile.fields.insurancesPlaceholder}
              />
            </div>
          )}
        </div>
      </div>

      <div>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {t.nutritionists.editProfile.contactInfo}
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${fid}-9`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.phone}
            </label>
            <input id={`${fid}-9`}
              type="tel"
              value={formData.phone}
              onChange={(e) => handleFieldChange('phone', e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div data-field="contact">
            <label htmlFor={`${fid}-10`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.whatsapp}
            </label>
            <input id={`${fid}-10`}
              type="tel"
              value={formData.whatsapp}
              onChange={(e) => handleFieldChange('whatsapp', e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label htmlFor={`${fid}-11`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.instagram}
            </label>
            <input id={`${fid}-11`}
              type="text"
              value={formData.instagram}
              onChange={(e) => handleFieldChange('instagram', e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
              placeholder="@seuusuario"
            />
          </div>

          <div>
            <label htmlFor={`${fid}-12`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.website}
            </label>
            <input id={`${fid}-12`}
              type="url"
              value={formData.website}
              onChange={(e) => handleFieldChange('website', e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div data-field="address" className="md:col-span-2">
            <label htmlFor={`${fid}-13`} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.fields.address}
            </label>
            <input id={`${fid}-13`}
              type="text"
              value={formData.clinic_address}
              onChange={(e) => handleFieldChange('clinic_address', e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {t.common.settings}
        </h3>

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="accepting_clients"
              checked={formData.accepting_new_clients}
              onChange={(e) => handleFieldChange('accepting_new_clients', e.target.checked)}
              className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
            />
            <label htmlFor="accepting_clients" className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {t.nutritionists.editProfile.fields.acceptingClients}
            </label>
          </div>
          {upsell && formData.profile_visibility === 'public' && (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t.nutritionistPremium.profileHint}{' '}
              <Link to={premiumLink('primeira-consulta')} className="font-semibold text-accent-ink underline">
                {t.nutritionistPremium.learnMore}
              </Link>
            </p>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t.nutritionists.editProfile.visibility}
            </label>
            <div className="flex gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="visibility"
                  value="public"
                  checked={formData.profile_visibility === 'public'}
                  onChange={(e) => handleFieldChange('profile_visibility', e.target.value)}
                  className="text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  {t.nutritionists.editProfile.public}
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="visibility"
                  value="private"
                  checked={formData.profile_visibility === 'private'}
                  onChange={(e) => handleFieldChange('profile_visibility', e.target.value)}
                  className="text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-sm text-gray-700 dark:text-gray-300">
                  {t.nutritionists.editProfile.private}
                </span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Salvar no fim do formulário. Com alterações por salvar, a barra fica presa embaixo (acima da
          barra de navegação no celular); sem alterações não cobre o formulário. Uma linha só no celular. */}
      <div
        className={cn(
          '-mx-4 -mb-4 flex items-center justify-between gap-2 rounded-b-2xl border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 dark:border-gray-700 dark:bg-slate-900/95',
          hasChanges && 'sticky bottom-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))] z-10 md:bottom-0'
        )}
      >
        {/* Desfaz o que não foi salvo (antes "Cancelar" voltava de página e perdia tudo sem aviso). */}
        <button
          type="button"
          disabled={!hasChanges}
          aria-label={t.profileUi.discardChanges}
          onClick={async () => {
            if (userId && (await confirmDialog(t.plan.discardConfirmGeneric))) loadProfile(userId);
          }}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40 dark:text-gray-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">{t.profileUi.discardChanges}</span>
        </button>

        <button
          type="submit"
          disabled={loading || !hasChanges}
          className={cn(
            "flex items-center gap-2 px-4 py-2.5 sm:px-6 sm:py-3 font-medium rounded-lg transition-colors",
            loading || !hasChanges
              ? "bg-gray-300 dark:bg-gray-700 text-gray-500 dark:text-gray-400 cursor-not-allowed"
              : "bg-emerald-600 hover:bg-emerald-700 text-white"
          )}
        >
          {loading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              {t.common.loading}
            </>
          ) : (
            <>
              <Save className="h-5 w-5" />
              {t.nutritionists.editProfile.save}
            </>
          )}
        </button>
      </div>
    </form>
  );
}
