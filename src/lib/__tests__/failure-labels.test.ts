import { describe, expect, it } from 'vitest';
import { labelKind, labelScreen } from '../failure-labels';
import { pt } from '../i18n/pt';

const f = pt.adminPanel.failures;

describe('failure-labels', () => {
  it('tela conhecida ganha nome; desconhecida volta como está', () => {
    expect(labelScreen('/perfil?tab=patients', f)).toBe(f.screens['/perfil?tab=patients']);
    expect(labelScreen('/tela-nova?tab=x', f)).toBe('/tela-nova?tab=x');
  });

  it('tipo conhecido ganha nome; servidor e recusa dizem o status; desconhecido volta como está', () => {
    expect(labelKind('slot_taken', f)).toBe(f.kinds.slot_taken);
    expect(labelKind('network', f)).toBe(f.kinds.network);
    expect(labelKind('http_503', f)).toBe(f.serverError.replace('{status}', '503'));
    expect(labelKind('http_404', f)).toBe(f.refused.replace('{status}', '404'));
    expect(labelKind('codigo_novo', f)).toBe('codigo_novo');
  });
});
