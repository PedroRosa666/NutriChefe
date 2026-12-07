import { createClient } from '@supabase/supabase-js';
import type { Database, Json } from '../types/database';
import { trackedFetch } from './failure-log';

// trim(): um valor colado com quebra de linha no painel do deploy vira %0A na conexão em tempo real
// (WebSocket), que recusa a chave; as consultas normais funcionam e o erro passa despercebido.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

if (!supabaseUrl) {
  throw new Error('Missing environment variable: VITE_SUPABASE_URL');
}

if (!supabaseAnonKey) {
  throw new Error('Missing environment variable: VITE_SUPABASE_ANON_KEY');
}

// Tipos gerados do banco real (npm run db:types): consulta a tabela ou coluna que não existe
// não compila.
// fetch próprio: anota as chamadas que falham para o administrador ver onde os usuários travam
// (src/lib/failure-log.ts); a resposta volta intacta.
export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, { global: { fetch: trackedFetch } });

/**
 * Argumento opcional de função do banco (RPC). O gerador de tipos marca todo argumento
 * como obrigatório e não nulo, mas as funções aceitam null.
 */
export const sqlArg = <T>(value: T | null | undefined): NonNullable<T> => value as NonNullable<T>;

/** Valor do app gravado numa coluna jsonb. */
export const toJson = (value: unknown): Json => value as Json;

/** Coluna jsonb (ou resposta jsonb de RPC) lida com o formato que o app grava nela. */
export const fromJson = <T>(value: Json | null | undefined): T => value as unknown as T;
