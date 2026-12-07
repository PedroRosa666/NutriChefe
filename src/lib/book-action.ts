// Qual botão o cartão de um nutricionista mostra (Encontrar nutricionistas e perfil público).
// Quem decide se pode marcar é o banco; aqui só se escolhe o que oferecer a quem está vendo.
import type { BookingOption } from '../services/availability';

export type BookAction = 'book' | 'firstVisit' | 'pending' | 'login' | 'none';

export function bookAction(params: {
  loggedIn: boolean;
  /** Conta de paciente (nutricionista não pede consulta). */
  isClient: boolean;
  /** "Aceitando pacientes novos" do perfil: o que o visitante consegue saber sem entrar. */
  acceptingNewClients: boolean;
  /** Vínculo ativo com pedidos abertos (booking_options). */
  linked?: BookingOption;
  /** Pode marcar primeira consulta (first_visit_options). */
  firstVisit?: BookingOption;
  /** Já tem um pedido esperando resposta desse nutricionista. */
  pending: boolean;
}): BookAction {
  if (!params.loggedIn) return params.acceptingNewClients ? 'login' : 'none';
  if (!params.isClient) return 'none';
  if (params.pending) return 'pending';
  if (params.linked) return 'book';
  if (params.firstVisit) return 'firstVisit';
  return 'none';
}
