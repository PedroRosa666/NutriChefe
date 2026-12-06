// Paciente: com quem dá para pedir consulta de outra tela (Encontrar nutricionistas, perfil público).
import { useCallback, useEffect, useState } from 'react';
import { useAuthStore } from '../store/auth';
import { useNotificationSignal } from '../store/notifications';
import { bookingOptions, myLatestAppointmentRequests, type BookingOption } from '../services/availability';

/**
 * Nutricionistas com quem o paciente pode pedir consulta agora (vínculo ativo + pedidos abertos) e os
 * que já têm um pedido dele esperando resposta. Sem login, listas vazias e nenhuma chamada.
 */
export function useBookable() {
  const user = useAuthStore((s) => s.user);
  const signal = useNotificationSignal((n) => n.kind.startsWith('appointment_'));
  const [options, setOptions] = useState<BookingOption[]>([]);
  const [pending, setPending] = useState<Set<string>>(new Set());

  const load = useCallback(() => {
    if (!user) {
      setOptions([]);
      setPending(new Set());
      return;
    }
    Promise.all([bookingOptions(), myLatestAppointmentRequests(user.id)])
      .then(([opts, reqs]) => {
        setOptions(opts);
        setPending(new Set([...reqs.values()].filter((r) => r.status === 'pending').map((r) => r.nutritionist_id)));
      })
      // Botão extra: se falhar, a tela segue sem ele (o Meu dia continua com o pedido).
      .catch((error) => console.error('Error loading booking options:', error));
  }, [user]);

  useEffect(() => {
    load();
  }, [load, signal]);

  return { options, pending, reload: load };
}
