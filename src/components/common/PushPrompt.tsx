import { useEffect, useState } from 'react';
import { BellRing, Loader2 } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useToastStore } from '../../store/toast';
import { useTranslation } from '../../hooks/useTranslation';
import { enablePush, getPushState } from '../../lib/push';

const KEY = (userId: string) => `nc-push-prompt-dismissed:${userId}`;
/** "Agora não" vale por 30 dias; depois a pergunta pode voltar num momento em que faça sentido. */
const QUIET_MS = 30 * 86400000;

function dismissedRecently(userId: string): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(KEY(userId)) || 0) < QUIET_MS;
  } catch {
    return false;
  }
}

/**
 * Oferece as notificações no celular na hora em que elas fazem sentido (pediu consulta, pediu
 * remarcação, tem check-ins), em vez de só no fim da aba Conta. Só aparece se o aparelho aceita
 * notificações e elas ainda estão desligadas; some com "Agora não" (30 dias) ou ao ativar.
 */
export function PushPrompt({ text }: { text: string }) {
  const user = useAuthStore((s) => s.user);
  const t = useTranslation();
  const p = t.pushPrompt;
  const { showToast } = useToastStore();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user || dismissedRecently(user.id)) return;
    let cancelled = false;
    getPushState()
      .then((state) => !cancelled && setVisible(state === 'off'))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!visible || !user) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(KEY(user.id), String(Date.now()));
    } catch {
      // Sem armazenamento: some só nesta visita.
    }
    setVisible(false);
  };

  const enable = async () => {
    setBusy(true);
    try {
      const state = await enablePush();
      if (state === 'on') {
        showToast(p.enabled, 'success');
        setVisible(false);
      } else {
        showToast(state === 'denied' ? p.denied : p.notNowToast, 'info');
        dismiss();
      }
    } catch (error) {
      console.error('Error enabling push from prompt:', error);
      showToast(t.appErrors.unknown, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-800/40 dark:bg-sky-900/20 dark:text-sky-100">
      <p className="flex items-start gap-2">
        <BellRing className="mt-0.5 h-4 w-4 flex-shrink-0 text-sky-600 dark:text-sky-300" aria-hidden="true" />
        <span className="min-w-0">{text}</span>
      </p>
      <div className="flex flex-wrap gap-1.5 pl-6">
        <button
          type="button"
          onClick={enable}
          disabled={busy}
          className="tap-target inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          {p.enable}
        </button>
        <button type="button" onClick={dismiss} className="tap-target rounded-lg px-2 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:text-sky-200 dark:hover:bg-sky-900/40">
          {p.notNow}
        </button>
      </div>
    </div>
  );
}
