import React, { useEffect, useState } from 'react';
import { countText } from '../../lib/format';
import { Link } from 'react-router-dom';
import { Bot, Check, Crown, CreditCard, Download, KeyRound, Loader2, LogOut, ShieldCheck, Trash2, UserCog } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useSubscriptionStore } from '../../store/subscription';
import { useToastStore } from '../../store/toast';
import { useSettingsStore } from '../../store/settings';
import { useTranslation } from '../../hooks/useTranslation';
import { openBillingPortal } from '../../services/subscription';
import { updatePassword } from '../../services/database';
import { isPasswordLongEnough } from '../../lib/password';
import { countArchivedPlans, deleteArchivedPlans, DeleteAccountError, deleteMyAccount, downloadMyData } from '../../services/privacy';
import { confirmDialog } from '../../store/confirm';
import { AppDeviceCard } from './AppDeviceCard';
import { AppearanceSettings } from '../common/ThemeSwitch';
import { getMyCrnStatus, isAdmin } from '../../services/verification';
import { useOwnPremium, usePremiumStore } from '../../store/premium';
import { premiumLink } from '../../lib/premium-upsell';

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const cardClass = 'space-y-4 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';

export function AccountSettings() {
  const { user, updateName, signOut } = useAuthStore();
  const { userSubscription } = useSubscriptionStore();
  // Premium pago (Stripe) ou liberado pelo servidor (demonstração, cortesia): os dois contam.
  const ownPremium = useOwnPremium();
  const nutritionistPro = usePremiumStore((s) => s.nutritionistPro);
  const { showToast } = useToastStore();
  const { language } = useSettingsStore();
  const t = useTranslation();
  const a = t.account;

  const [name, setName] = useState(user?.name ?? '');
  const [savingName, setSavingName] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [admin, setAdmin] = useState(false);
  // Nome de nutricionista com CRN aprovado só muda pelo administrador (gatilho no banco).
  const [nameLocked, setNameLocked] = useState(false);

  const [archivedPlans, setArchivedPlans] = useState(0);

  const userId = user?.id;
  const userIsClient = user?.type === 'Client';
  const userIsNutritionist = user?.type === 'Nutritionist';
  useEffect(() => {
    if (userId) isAdmin().then(setAdmin);
  }, [userId]);
  useEffect(() => {
    if (userId && userIsNutritionist) {
      getMyCrnStatus(userId).then((r) => setNameLocked(r.status === 'approved')).catch(() => setNameLocked(false));
    }
  }, [userId, userIsNutritionist]);
  useEffect(() => {
    if (userId && userIsClient) countArchivedPlans().then(setArchivedPlans).catch(() => setArchivedPlans(0));
  }, [userId, userIsClient]);

  if (!user) return null;

  const isNutritionist = user.type === 'Nutritionist';
  const premium = isNutritionist ? nutritionistPro : ownPremium;
  const paid = Boolean(userSubscription?.stripe_subscription_id);
  const locale = language === 'pt' ? 'pt-BR' : 'en-US';
  const formatDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(locale) : '—');

  const handleName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      showToast(a.nameTooShort, 'warning');
      return;
    }
    setSavingName(true);
    try {
      await updateName(name);
      showToast(a.nameSaved, 'success');
    } catch (error) {
      console.error('Error updating name:', error);
      const locked = String((error as { message?: unknown })?.message ?? '').includes('name_locked');
      if (locked) setNameLocked(true);
      showToast(locked ? a.nameLocked : a.saveError, 'error');
    } finally {
      setSavingName(false);
    }
  };

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPasswordLongEnough(password)) {
      showToast(a.passwordTooShort, 'warning');
      return;
    }
    if (password !== confirm) {
      showToast(a.passwordMismatch, 'warning');
      return;
    }
    setSavingPassword(true);
    try {
      await updatePassword(password);
      setPassword('');
      setConfirm('');
      showToast(a.passwordSaved, 'success');
    } catch (error) {
      console.error('Error updating password:', error);
      showToast(error instanceof Error && error.message ? error.message : a.saveError, 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handlePortal = async () => {
    setOpeningPortal(true);
    try {
      await openBillingPortal();
    } catch (error) {
      showToast(error instanceof Error ? error.message : a.saveError, 'error');
      setOpeningPortal(false);
    }
  };

  const status = userSubscription?.status;
  const subscriptionLabel = status ? a.status[status] : a.status.none;
  // Premium sem assinatura no Stripe não tem linha de status própria: aparece como ativo.
  const statusLabel = premium && !paid ? a.status.active : subscriptionLabel;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* No celular, fora da home, tema e idioma ficam aqui (o cabeçalho é compacto). */}
      <div className="md:hidden">
        <AppearanceSettings />
      </div>
      {admin && (
        <Link to="/admin" className={`${cardClass} flex items-center gap-3 border-emerald-300 hover:border-emerald-500 lg:col-span-2`}>
          <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
          <span className="text-sm font-semibold text-slate-900 dark:text-white">{t.admin.title}</span>
        </Link>
      )}
      <form onSubmit={handleName} className={cardClass}>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <UserCog className="h-4 w-4 text-emerald-500" /> {t.profile.personalInfo}
        </h3>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300" htmlFor="acc-name">{t.profile.name}</label>
          <input id="acc-name" className={inputClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)}
            autoComplete="name" disabled={nameLocked} aria-describedby={nameLocked ? 'acc-name-locked' : undefined} />
          {nameLocked && (
            <p id="acc-name-locked" className="mt-1 text-xs text-slate-500 dark:text-slate-400">{a.nameLocked}</p>
          )}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300" htmlFor="acc-email">{t.profile.email}</label>
          <input id="acc-email" className={inputClass} value={user.email} disabled />
        </div>
        <button type="submit" disabled={savingName || nameLocked || name.trim() === user.name}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
          {savingName && <Loader2 className="h-4 w-4 animate-spin" />}
          {t.common.save}
        </button>
      </form>

      <form onSubmit={handlePassword} className={cardClass}>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <KeyRound className="h-4 w-4 text-emerald-500" /> {a.changePassword}
        </h3>
        <input aria-label={a.newPassword} type="password" className={inputClass} placeholder={a.newPassword} value={password}
          onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <input aria-label={a.confirmPassword} type="password" className={inputClass} placeholder={a.confirmPassword} value={confirm}
          onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        <p className="text-xs text-slate-500 dark:text-slate-400">{a.passwordHint}</p>
        <button type="submit" disabled={savingPassword || !password}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
          {savingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
          {a.updatePassword}
        </button>
      </form>

      {/* A conta de administrador já tem tudo liberado: sem cartão de assinatura nem convite ao Premium. */}
      {!admin && (
      <section className={cardClass}>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <CreditCard className="h-4 w-4 text-amber-500" /> {a.subscription}
        </h3>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">{a.plan}</dt>
            <dd className="font-semibold text-slate-900 dark:text-white">{userSubscription?.plan?.name ?? (premium ? a.premiumPlanName : a.freePlan)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">{a.statusLabel}</dt>
            <dd className={`font-semibold ${premium ? 'text-emerald-600' : status === 'pending' ? 'text-amber-600' : 'text-slate-700 dark:text-slate-200'}`}>
              {statusLabel}
            </dd>
          </div>
          {userSubscription?.stripe_subscription_id && (
            <>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{a.since}</dt>
                <dd className="text-slate-700 dark:text-slate-200">{formatDate(userSubscription.started_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">
                  {userSubscription.auto_renew ? a.renewsOn : a.endsOn}
                </dt>
                <dd className="text-slate-700 dark:text-slate-200">{formatDate(userSubscription.expires_at)}</dd>
              </div>
            </>
          )}
        </dl>
        {status === 'pending' && <p className="text-xs text-amber-600">{a.pendingHint}</p>}

        {paid ? (
          <button type="button" onClick={handlePortal} disabled={openingPortal}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            {openingPortal ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
            {a.manageSubscription}
          </button>
        ) : premium ? (
          // Já é Premium sem cobrança: mostra o que está liberado em vez de convidar a assinar.
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-800/40 dark:bg-amber-900/15">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-100">
              <Crown className="h-4 w-4 text-amber-600 dark:text-amber-400" /> {a.premiumActive}
            </p>
            <div>
              <p className="text-xs font-medium text-amber-900/80 dark:text-amber-200/80">{a.premiumIncludes}</p>
              <ul className="mt-1.5 space-y-1">
                {(isNutritionist ? a.perksNutritionist : a.perksClient).map((perk) => (
                  <li key={perk} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
                    <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    {perk}
                  </li>
                ))}
              </ul>
            </div>
            <Link to="/mentoria-ia"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">
              <Bot className="h-4 w-4" /> {a.openNutriBot}
            </Link>
            <p className="text-xs text-slate-500 dark:text-slate-400">{a.premiumGranted}</p>
          </div>
        ) : (
          <Link to={isNutritionist ? premiumLink() : '/mentoria-ia'}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-300">
            <Crown className="h-4 w-4" /> {t.profile.upgradePremium}
          </Link>
        )}
        {paid && <p className="text-xs text-slate-500 dark:text-slate-400">{a.portalHint}</p>}
      </section>
      )}

      <AppDeviceCard className={cardClass} />

      <section className={cardClass}>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          {t.privacy.dataTitle}
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {t.privacy.dataHint}{' '}
          <Link to="/privacidade" className="font-semibold text-emerald-700 underline dark:text-emerald-400">
            {t.privacy.policyLink}
          </Link>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              setExporting(true);
              try {
                const missing = await downloadMyData(user.id, user.email);
                // Parte que não pôde ser lida: avisa em vez de dizer que a cópia está completa.
                if (missing.length) showToast(t.privacy.exportedPartial, 'warning');
                else showToast(t.privacy.exported, 'success');
              } catch (error) {
                console.error('Error exporting data:', error);
                showToast(a.saveError, 'error');
              } finally {
                setExporting(false);
              }
            }}
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {t.privacy.download}
          </button>
          <button
            type="button"
            onClick={() => setDeleteOpen((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:hover:bg-rose-900/20"
          >
            <Trash2 className="h-4 w-4" />
            {t.privacy.delete}
          </button>
        </div>
        {archivedPlans > 0 && (
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{t.privacy.archivedTitle}</p>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{countText(t.privacy.archivedHint, archivedPlans)}</p>
            <button
              type="button"
              onClick={async () => {
                if (!(await confirmDialog(countText(t.privacy.archivedConfirm, archivedPlans)))) return;
                try {
                  await deleteArchivedPlans();
                  setArchivedPlans(0);
                  showToast(t.privacy.archivedDone, 'success');
                } catch (error) {
                  console.error('Error deleting archived plans:', error);
                  showToast(a.saveError, 'error');
                }
              }}
              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-rose-200 px-3 py-1.5 text-sm font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:hover:bg-rose-900/20"
            >
              <Trash2 className="h-4 w-4" />
              {t.privacy.archivedDelete}
            </button>
          </div>
        )}
        {deleteOpen && (
          <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-900/50 dark:bg-rose-900/10">
            <p className="text-sm font-semibold text-rose-800 dark:text-rose-200">{t.privacy.deleteWarningTitle}</p>
            <p className="text-sm text-rose-800/90 dark:text-rose-200/90">{isNutritionist ? t.privacy.deleteWarningNutritionist : t.privacy.deleteWarningClient}</p>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">{t.privacy.deleteTypeLabel.replace('{word}', t.privacy.deleteWord)}</span>
              <input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} className={inputClass} autoComplete="off" />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteOpen(false);
                  setDeleteText('');
                }}
                className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={deleting || deleteText.trim().toUpperCase() !== t.privacy.deleteWord}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await deleteMyAccount();
                    showToast(t.privacy.deleted, 'success');
                    await signOut();
                  } catch (error) {
                    console.error('Error deleting account:', error);
                    const code = error instanceof DeleteAccountError ? error.code : 'unknown';
                    showToast(code === 'active_subscription' ? t.privacy.deleteActiveSubscription : a.saveError, 'error');
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {t.privacy.deleteConfirm}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className={cardClass}>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{a.session}</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">{a.sessionHint}</p>
        <button type="button" onClick={() => signOut()}
          className="inline-flex items-center gap-2 rounded-lg border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:hover:bg-rose-900/20">
          <LogOut className="h-4 w-4" /> {t.common.signOut}
        </button>
      </section>
    </div>
  );
}
