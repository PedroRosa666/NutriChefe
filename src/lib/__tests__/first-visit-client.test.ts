// Frente 6: primeira consulta sem vínculo, lado do app (serviço, avisos e erros).
import { describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args), from: vi.fn() } }));

import { firstVisitOptions, toRequest } from '../../services/availability';
import { notificationTarget, type AppNotification } from '../../services/notifications';
import { notificationText } from '../../store/notifications';
import { errorCode, errorText } from '../app-errors';
import { en } from '../i18n/en';
import { pt } from '../i18n/pt';

const notif = (kind: AppNotification['kind'], data: AppNotification['data']): AppNotification => ({
  id: 'n1', kind, ref_id: 'r1', data, read_at: null, created_at: '2026-12-07T12:00:00Z',
});

describe('pedido de primeira consulta no app', () => {
  it('toRequest usa client_name gravado e marca firstVisit', () => {
    const r = toRequest({
      id: 'a', nutritionist_id: 'n', client_id: 'c', starts_at: '2026-12-10T12:00:00Z', duration_min: 60, note: '',
      status: 'pending', resolution: null, revision: 1, resolved_at: null, first_visit: true, client_name: 'Nina',
      nutritionist: { full_name: 'Dra. Ana' },
    });
    expect(r.clientName).toBe('Nina');
    expect(r.firstVisit).toBe(true);
    expect(r.nutritionistName).toBe('Dra. Ana');
  });

  it('firstVisitOptions com lista vazia não chama o banco', async () => {
    rpc.mockClear();
    await expect(firstVisitOptions([])).resolves.toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('firstVisitOptions chama first_visit_options com os ids', async () => {
    rpc.mockResolvedValueOnce({ data: [{ nutritionist_id: 'n', full_name: 'Dra. Ana', duration_min: 60, mode: 'online', timezone: 'America/Sao_Paulo' }], error: null });
    const list = await firstVisitOptions(['n', 'm']);
    expect(rpc).toHaveBeenCalledWith('first_visit_options', { p_nutritionists: ['n', 'm'] });
    expect(list.map((o) => o.nutritionist_id)).toEqual(['n']);
  });

  it('aviso de primeira consulta leva à Agenda e diz "primeira consulta"', () => {
    const n = notif('appointment_requested', { name: 'Nina', starts_at: '2026-12-10T12:00:00Z', first_visit: true });
    expect(notificationTarget(n)).toBe('/perfil?tab=agenda');
    expect(notificationText(n, pt)).toContain('primeira consulta');
    expect(notificationText(n, en)).toContain('first appointment');
  });

  it('pedido encerrado por indisponibilidade leva a Encontrar nutricionistas', () => {
    const n = notif('appointment_request_answered', { name: 'Dra. Ana', starts_at: '2026-12-10T12:00:00Z', status: 'unavailable' });
    expect(notificationTarget(n)).toBe('/nutricionistas');
    expect(notificationText(n, pt)).not.toBe(notificationText(notif('appointment_request_answered', { name: 'Dra. Ana', status: 'declined' }), pt));
  });

  it('erros request_limit e patient_limit têm frase própria', () => {
    expect(errorCode({ message: 'request_limit' })).toBe('request_limit');
    expect(errorCode({ message: 'patient_limit' })).toBe('patient_limit');
    for (const t of [pt, en]) {
      expect(errorText({ message: 'request_limit' }, t.appErrors)).not.toBe(t.appErrors.unknown);
      expect(errorText({ message: 'patient_limit' }, t.appErrors)).not.toBe(t.appErrors.unknown);
    }
  });

  it('textos de consentimento e selo existem nos dois idiomas', () => {
    for (const t of [pt, en]) {
      expect(t.booking.firstVisitConsent).toContain('{name}');
      expect(t.booking.firstVisitBadge.length).toBeGreaterThan(0);
      expect(t.booking.firstVisitAcceptHint.length).toBeGreaterThan(0);
      expect(t.booking.loginToBook.length).toBeGreaterThan(0);
    }
  });
});
