import { describe, expect, it } from 'vitest';
import { bookAction } from '../book-action';
import type { BookingOption } from '../../services/availability';

const opt: BookingOption = { nutritionist_id: 'n', full_name: 'Dra. Ana', duration_min: 60, mode: 'online', timezone: 'America/Sao_Paulo' };
const base = { loggedIn: true, isClient: true, acceptingNewClients: true, pending: false };

describe('botão de agendar no cartão do nutricionista', () => {
  it('visitante vê "Entre para agendar" em quem aceita pacientes novos', () => {
    expect(bookAction({ ...base, loggedIn: false, isClient: false })).toBe('login');
    expect(bookAction({ ...base, loggedIn: false, isClient: false, acceptingNewClients: false })).toBe('none');
  });

  it('nutricionista logado não vê botão', () => {
    expect(bookAction({ ...base, isClient: false, firstVisit: opt })).toBe('none');
  });

  it('paciente vinculado com pedidos abertos agenda como sempre', () => {
    expect(bookAction({ ...base, linked: opt })).toBe('book');
  });

  it('paciente sem vínculo com nutricionista elegível marca primeira consulta', () => {
    expect(bookAction({ ...base, firstVisit: opt })).toBe('firstVisit');
  });

  it('pedido aberto vence as outras opções', () => {
    expect(bookAction({ ...base, firstVisit: opt, pending: true })).toBe('pending');
    expect(bookAction({ ...base, linked: opt, pending: true })).toBe('pending');
  });

  it('paciente sem opção não vê botão', () => {
    expect(bookAction(base)).toBe('none');
  });
});
