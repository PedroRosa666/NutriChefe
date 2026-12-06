import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useTranslation } from '../../hooks/useTranslation';
import { listMyNutritionists, type CareLink } from '../../services/care';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { ChatThread } from './ChatThread';
import { FeatureTip } from '../common/FeatureTip';
import { useBookable } from '../../hooks/useBookable';
import { bookingTipTarget } from '../../lib/feature-tips';

/** Aba Mensagens do paciente: uma conversa com cada nutricionista que o acompanha. */
export function MessagesPanel() {
  const user = useAuthStore((s) => s.user);
  const t = useTranslation();
  const [links, setLinks] = useState<CareLink[] | null>(null);
  const bookable = useBookable();

  useEffect(() => {
    if (!user) return;
    listMyNutritionists(user.id)
      .then(setLinks)
      .catch((error) => {
        console.error('Error loading nutritionists:', error);
        setLinks([]);
      });
  }, [user]);

  if (!user || links === null) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }

  if (!links.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 px-6 py-10 text-center dark:border-slate-700">
        <MessageCircle className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t.messages.noNutritionist}</p>
        <Link to="/perfil?conectar=1" className="mt-3 inline-block text-sm font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400">
          {t.messages.connectHint}
        </Link>
      </div>
    );
  }

  // Uma dica por tela: só a primeira conversa com quem aceita pedidos (e sem pedido aberto).
  const tipFor = bookingTipTarget(
    links.map((l) => l.person.id),
    new Set(bookable.options.map((o) => o.nutritionist_id)),
    bookable.pending,
  );

  return (
    <div className="space-y-6">
      {links.map((l) => (
        <div key={l.id} className="space-y-3">
          {/* Dica: o nutricionista aceita pedidos de consulta. */}
          {tipFor === l.person.id && (
            <FeatureTip
              tip="chat_booking"
              text={t.tips.chatBooking}
              action={{ label: t.tips.chatBookingAction, to: `/perfil?agendar=${l.person.id}#pedir-consulta` }}
            />
          )}
          <ChatThread nutritionistId={l.person.id} clientId={user.id} otherName={l.person.full_name ?? ''} tall={links.length === 1} />
        </div>
      ))}
    </div>
  );
}
