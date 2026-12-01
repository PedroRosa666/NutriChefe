import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Stethoscope, Loader2, ShieldCheck, UserMinus, ArrowRight, ClipboardList, NotebookPen, ListChecks } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useToastStore } from '../../store/toast';
import { useNutritionGoalsStore } from '../../store/nutrition-goals';
import { useTranslation } from '../../hooks/useTranslation';
import { CareError, endLink, listMyNutritionists, redeemInvite, type CareLink } from '../../services/care';
import { usePremiumStore } from '../../store/premium';
import { Avatar } from './Avatar';
import { confirmDialog } from '../../store/confirm';
import { LoadError } from '../common/LoadError';
import { appLocale } from '../../lib/format';
import { listMyAnamneses, type Anamnesis } from '../../services/anamnesis';
import { AnamnesisStatusBadge } from '../anamnesis/AnamnesisStatusBadge';

export function MyNutritionistCard() {
  // Visitante da demonstração já tem o nutricionista do par e não usa códigos de convite.
  const isVisitor = usePremiumStore((s) => s.isVisitor);
  const freePatientLimit = usePremiumStore((s) => s.freePatientLimit);
  const user = useAuthStore((s) => s.user);
  const { showToast } = useToastStore();
  const t = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const inviteFromUrl = searchParams.get('convite');
  // Veio de um link (convite ou "Conectar a um nutricionista"): o cartão vem para a tela e fica em destaque.
  const highlight = !!inviteFromUrl || searchParams.has('conectar');

  const [links, setLinks] = useState<CareLink[]>([]);
  const [anamneses, setAnamneses] = useState<Anamnesis[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState(inviteFromUrl ?? '');
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setLinks(await listMyNutritionists(user.id));
      setFailed(false);
      // Anamnese é complemento: se falhar, o cartão continua sem o atalho.
      listMyAnamneses(user.id).then(setAnamneses).catch(() => setAnamneses([]));
    } catch (error) {
      console.error('Error loading nutritionists:', error);
      setFailed(true);
    } finally {
      setLoaded(true);
    }
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  // Link de convite (/perfil?convite=CODIGO): preenche o código.
  useEffect(() => {
    if (inviteFromUrl) setCode(inviteFromUrl);
  }, [inviteFromUrl]);
  // Leva o cartão para a tela depois que ele aparece (antes de carregar ele ainda não existe).
  useEffect(() => {
    if (highlight && loaded) cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlight, loaded]);

  const [consent, setConsent] = useState(false);

  const connect = async () => {
    if (!code.trim() || busy || !consent) return;
    setBusy(true);
    try {
      await redeemInvite(code);
      showToast(t.care.connected, 'success');
      setCode('');
      if (inviteFromUrl) {
        const next = new URLSearchParams(searchParams);
        next.delete('convite');
        setSearchParams(next, { replace: true });
      }
      await load();
    } catch (error) {
      const key = error instanceof CareError ? error.code : 'unknown';
      showToast((t.care.errors[key as keyof typeof t.care.errors] ?? t.care.errors.unknown).replace('{max}', String(freePatientLimit)), 'error');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async (link: CareLink) => {
    if (!(await confirmDialog(t.care.endLinkConfirmClient))) return;
    try {
      await endLink(link.id);
      setLinks((prev) => prev.filter((l) => l.id !== link.id));
      // Metas definidas por ele continuam valendo; só o rótulo some no próximo carregamento.
      if (user) useNutritionGoalsStore.getState().fetchGoals(user.id);
      showToast(t.care.linkEnded, 'info');
    } catch (error) {
      console.error('Error ending link:', error);
      showToast(t.care.errors.unknown, 'error');
    }
  };

  if (!user || user.type !== 'Client' || !loaded) return null;
  // Falhou: não mostra "você ainda não tem nutricionista" (pode não ser verdade).
  if (failed && !links.length) return <LoadError onRetry={load} className="py-6" />;

  return (
    <section
      ref={cardRef}
      className={`rounded-2xl border bg-white p-5 shadow-sm dark:bg-slate-900 ${
        highlight ? 'border-emerald-300 ring-2 ring-emerald-500/30 dark:border-emerald-600' : 'border-slate-100 dark:border-slate-800'
      }`}
    >
      <div className="mb-4 flex items-center gap-2">
        <Stethoscope className="h-5 w-5 text-emerald-500" />
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          {links.length ? t.care.myNutritionist : t.care.connectTitle}
        </h3>
      </div>

      {links.map((link) => {
        const anamnesis = anamneses.find((item) => item.nutritionist_id === link.person.id);
        return (
        <div key={link.id} className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50/60 p-3 dark:bg-emerald-900/10">
          <Avatar name={link.person.full_name} url={link.person.avatar_url} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{link.person.full_name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.care.connectedSince} {new Date(link.created_at).toLocaleDateString(appLocale())}
            </p>
          </div>
          <Link
            to={`/nutricionista/${link.person.id}`}
            className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
          >
            {t.care.viewProfile}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <button
            type="button"
            onClick={() => disconnect(link)}
            className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-900/20"
          >
            <UserMinus className="h-3.5 w-3.5" />
            {t.care.endLink}
          </button>
          {anamnesis && (
            <Link
              to={`/anamnese?id=${anamnesis.id}`}
              className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 hover:border-emerald-400 dark:border-emerald-800 dark:bg-slate-950 dark:text-emerald-200"
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              <span className="min-w-0 flex-1">{anamnesis.status === 'draft' ? t.anamnesis.fill : t.anamnesis.view}</span>
              <AnamnesisStatusBadge anamnesis={anamnesis} />
            </Link>
          )}
        </div>
        );
      })}

      {links.length > 0 && (
        <Link
          to="/evolucao"
          className="mb-3 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
        >
          <NotebookPen className="h-4 w-4" aria-hidden="true" />
          {t.timeline.historyLink}
        </Link>
      )}
      {links.length > 0 && (
        <Link
          to="/checkin"
          className="mb-3 ml-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
        >
          <ListChecks className="h-4 w-4" aria-hidden="true" />
          {t.checkin.pageTitle}
        </Link>
      )}

      {(!links.length || inviteFromUrl) && !isVisitor && (
        <div className="space-y-3">
          {inviteFromUrl ? (
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">{t.care.inviteFromLink}</p>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">{t.care.connectDescription}</p>
          )}
          {/* Consentimento específico para compartilhar dados de saúde (LGPD, art. 11). */}
          <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>
              <ShieldCheck className="mr-1 inline h-3.5 w-3.5 align-text-bottom text-emerald-600" />
              {t.care.consentCheckbox}{' '}
              <a href="/privacidade" target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-700 underline dark:text-emerald-400">
                {t.privacy.policyLink}
              </a>
            </span>
          </label>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              connect();
            }}
          >
            <input aria-label={t.care.codePlaceholder}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={t.care.codePlaceholder}
              maxLength={16}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase tracking-widest text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busy || !code.trim() || !consent}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t.care.connect}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
