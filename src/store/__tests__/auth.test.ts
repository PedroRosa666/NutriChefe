// A sessão se confirma várias vezes ao abrir o app (initializeAuth roda no início e em eventos do Supabase).
// Usuário igual não pode virar objeto novo: as telas releem os dados a cada troca e uma releitura atrasada
// apagava o que a pessoa tinha acabado de marcar (anamnese, 07/12).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
});

const session = {
  access_token: 't1',
  user: { id: 'u1', email: 'a@b.c', created_at: '2026-12-01T00:00:00Z', user_metadata: {} },
};
let profile = { full_name: 'Ana', user_type: 'Client', avatar_url: null as string | null };

vi.mock('../../lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session } }) } },
}));
vi.mock('../../services/database', () => ({ getUserProfile: async () => profile }));

import { useAuthStore } from '../auth';

beforeEach(() => {
  profile = { full_name: 'Ana', user_type: 'Client', avatar_url: null };
  session.access_token = 't1';
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false });
});

describe('initializeAuth', () => {
  it('mesma pessoa com os mesmos dados: o objeto user não muda', async () => {
    await useAuthStore.getState().initializeAuth();
    const first = useAuthStore.getState().user;
    session.access_token = 't2';
    await useAuthStore.getState().initializeAuth();
    expect(useAuthStore.getState().user).toBe(first);
    expect(useAuthStore.getState().token).toBe('t2');
  });

  it('dado mudou (nome, foto): o objeto user é novo', async () => {
    await useAuthStore.getState().initializeAuth();
    const first = useAuthStore.getState().user;
    profile = { ...profile, avatar_url: 'https://x/a.png' };
    await useAuthStore.getState().initializeAuth();
    expect(useAuthStore.getState().user).not.toBe(first);
    expect(useAuthStore.getState().user?.avatar_url).toBe('https://x/a.png');
  });
});
