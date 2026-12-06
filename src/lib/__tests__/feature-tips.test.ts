// Dicas no momento certo: quando aparecem (descoberta de recursos, 05/12).
import { describe, expect, it } from 'vitest';
import { bookingTipTarget, tipVisible } from '../feature-tips';
import type { FeatureId } from '../feature-usage';

const none = new Set<FeatureId>();

describe('dica de consulta nas Mensagens', () => {
  it('com vários nutricionistas que aceitam pedidos, só a primeira conversa ganha a dica', () => {
    expect(bookingTipTarget(['a', 'b', 'c'], new Set(['b', 'c']), new Set())).toBe('b');
  });
  it('pula quem já tem pedido aberto e devolve null sem ninguém', () => {
    expect(bookingTipTarget(['a', 'b'], new Set(['a', 'b']), new Set(['a']))).toBe('b');
    expect(bookingTipTarget(['a'], new Set(), new Set())).toBeNull();
  });
});

describe('dica no momento certo', () => {
  it('some quando o recurso já foi usado', () => {
    expect(tipVisible('diary_photo', new Set<FeatureId>(['photo_calories']), false, none)).toBe(false);
  });

  it('some depois de "Entendi"', () => {
    expect(tipVisible('diary_photo', none, true, none)).toBe(false);
  });

  it('não repete o que o cartão "Comece por aqui" está mostrando', () => {
    expect(tipVisible('recipe_cooking', none, false, new Set<FeatureId>(['cooking_mode']))).toBe(false);
  });

  it('aparece quando nada disso aconteceu', () => {
    expect(tipVisible('editor_generator', none, false, none)).toBe(true);
  });

  it('dica sem recurso ligado só some com "Entendi"', () => {
    expect(tipVisible('chat_booking', new Set<FeatureId>(['nutribot']), false, none)).toBe(true);
    expect(tipVisible('chat_booking', none, true, none)).toBe(false);
  });
});
