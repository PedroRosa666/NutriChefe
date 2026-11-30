// Anamnese (ANA, supabase/migrations/20261201120000_anamnesis.sql). O paciente salva e envia; o
// nutricionista com vínculo ativo lê, revisa e escreve uma nota interna que o paciente nunca recebe.
// Tudo que grava passa pelas funções do banco, que conferem dono, vínculo, revisão e formato.
import { supabase } from '../lib/supabase';
import type { Answers } from '../lib/anamnesis-form';

export type AnamnesisStatus = 'draft' | 'submitted' | 'reviewed';

export interface Anamnesis {
  id: string;
  client_id: string;
  nutritionist_id: string;
  form_version: number;
  status: AnamnesisStatus;
  answers: Answers;
  revision: number;
  submitted_at: string | null;
  reviewed_revision: number | null;
  reviewed_at: string | null;
  updated_at: string;
  /** Rascunho em andamento do paciente (só o paciente lê; o nutricionista vê answers = último envio). */
  draft?: Answers | null;
  /** Nome e foto do nutricionista (lado do paciente). */
  nutritionist?: { full_name: string | null; avatar_url: string | null } | null;
}

const COLUMNS =
  'id, client_id, nutritionist_id, form_version, status, answers, revision, submitted_at, reviewed_revision, reviewed_at, updated_at';

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** Paciente: as anamneses dele, de cada nutricionista (inclusive de acompanhamentos encerrados), com o rascunho. */
export async function listMyAnamneses(clientId: string): Promise<Anamnesis[]> {
  const list = await listResponses(clientId);
  const { data: drafts, error } = await supabase.from('anamnesis_drafts').select('response_id, answers').eq('client_id', clientId);
  if (error) throw error;
  const byId = new Map((drafts ?? []).map((d) => [d.response_id, d.answers as unknown as Answers]));
  return list.map((item) => ({ ...item, draft: byId.get(item.id) ?? null }));
}

async function listResponses(clientId: string): Promise<Anamnesis[]> {
  const { data, error } = await supabase
    .from('anamnesis_responses')
    .select(`${COLUMNS}, nutritionist:profiles!anamnesis_responses_nutritionist_id_fkey(full_name, avatar_url)`)
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });
  if (error) {
    // Sem o cartão do autor (perfil privado, relação ausente): as respostas continuam valendo.
    const plain = await supabase.from('anamnesis_responses').select(COLUMNS).eq('client_id', clientId).order('created_at', { ascending: false });
    if (plain.error) throw plain.error;
    return (plain.data ?? []) as unknown as Anamnesis[];
  }
  return (data ?? []).map((row) => ({ ...row, nutritionist: one(row.nutritionist) })) as unknown as Anamnesis[];
}

/** Nutricionista: a anamnese de um paciente com vínculo ativo, com a nota interna (ou null). */
export async function getPatientAnamnesis(
  clientId: string,
  nutritionistId: string
): Promise<{ anamnesis: Anamnesis | null; note: { body: string; updated_at: string } | null }> {
  const { data, error } = await supabase
    .from('anamnesis_responses')
    .select(COLUMNS)
    .eq('client_id', clientId)
    .eq('nutritionist_id', nutritionistId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { anamnesis: null, note: null };
  const { data: note, error: noteError } = await supabase
    .from('anamnesis_notes')
    .select('body, updated_at')
    .eq('response_id', data.id)
    .maybeSingle();
  if (noteError) throw noteError;
  return { anamnesis: data as unknown as Anamnesis, note };
}

export async function saveAnamnesis(id: string, answers: Answers, expectedRevision: number, submit: boolean) {
  const { data, error } = await supabase.rpc('save_anamnesis', {
    p_response: id,
    p_answers: answers as never,
    p_expected_revision: expectedRevision,
    p_submit: submit,
  });
  if (error) throw error;
  return data as unknown as { revision: number; status: AnamnesisStatus };
}

export async function reviewAnamnesis(id: string, expectedRevision: number) {
  const { error } = await supabase.rpc('review_anamnesis', { p_response: id, p_expected_revision: expectedRevision });
  if (error) throw error;
}

export async function saveAnamnesisNote(id: string, body: string): Promise<string> {
  const { data, error } = await supabase.rpc('save_anamnesis_note', { p_response: id, p_body: body });
  if (error) throw error;
  return data as string;
}

/** Mudou depois da última revisão (a marca de revisado não vale mais para o que está na tela). */
export const changedSinceReview = (a: Pick<Anamnesis, 'reviewed_revision' | 'revision'>) =>
  a.reviewed_revision !== null && a.revision > a.reviewed_revision;
