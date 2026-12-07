// Paciente: com quem dá para pedir consulta de outra tela (Encontrar nutricionistas, perfil público).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '../store/auth';
import { useNotificationSignal } from '../store/notifications';
import { bookingOptions, firstVisitOptions, myLatestAppointmentRequests, type BookingOption } from '../services/availability';

const EMPTY: string[] = [];

/**
 * Nutricionistas com quem o paciente pode pedir consulta agora (vínculo ativo + pedidos abertos), os que
 * aceitam primeira consulta entre `listedIds` (os da tela aberta) e os que já têm um pedido dele esperando
 * resposta. Sem login, ou logado como nutricionista, listas vazias e nenhuma chamada.
 */
export function useBookable(listedIds: string[] = EMPTY) {
  const user = useAuthStore((s) => s.user);
  const isClient = !!user && user.type === 'Client';
  const signal = useNotificationSignal((n) => n.kind.startsWith('appointment_'));
  const [options, setOptions] = useState<BookingOption[]>([]);
  const [firstVisit, setFirstVisit] = useState<BookingOption[]>([]);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [pendingFirstVisit, setPendingFirstVisit] = useState<Set<string>>(new Set());
  // Mesma lista com outra referência não recarrega.
  const idsKey = listedIds.join(',');

  const load = useCallback(() => {
    if (!user || !isClient) {
      setOptions([]);
      setFirstVisit([]);
      setPending(new Set());
      setPendingFirstVisit(new Set());
      return;
    }
    const ids = idsKey ? idsKey.split(',') : [];
    Promise.all([bookingOptions(), myLatestAppointmentRequests(user.id), firstVisitOptions(ids)])
      .then(([opts, reqs, first]) => {
        const open = [...reqs.values()].filter((r) => r.status === 'pending');
        setOptions(opts);
        setFirstVisit(first);
        setPending(new Set(open.map((r) => r.nutritionist_id)));
        setPendingFirstVisit(new Set(open.filter((r) => r.firstVisit).map((r) => r.nutritionist_id)));
      })
      // Botão extra: se falhar, a tela segue sem ele (o Meu dia continua com o pedido).
      .catch((error) => console.error('Error loading booking options:', error));
  }, [user, isClient, idsKey]);

  useEffect(() => {
    load();
  }, [load, signal]);

  const firstVisitMap = useMemo(() => new Map(firstVisit.map((o) => [o.nutritionist_id, o])), [firstVisit]);

  return { options, firstVisit: firstVisitMap, pending, pendingFirstVisit, isClient, reload: load };
}
