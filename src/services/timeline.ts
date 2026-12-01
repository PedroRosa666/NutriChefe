// EVO: linha do tempo do acompanhamento e notas de evolução
// (supabase/migrations/20261202120000_care_timeline.sql). A leitura passa pela função care_timeline,
// que junta eventos e notas com a política de cada tabela; a escrita das notas, pelas funções do banco.
import { supabase } from '../lib/supabase';

export type TimelineKind =
  | 'plan_published'
  | 'goals_changed'
  | 'link_started'
  | 'link_ended'
  | 'appointment_scheduled'
  | 'appointment_rescheduled'
  | 'appointment_canceled'
  | 'anamnesis_submitted'
  | 'anamnesis_reviewed'
  | 'checkin_submitted'
  | 'checkin_reviewed'
  | 'note';

export interface TimelineItem {
  id: string;
  kind: TimelineKind;
  occurred_at: string;
  actor_id: string | null;
  nutritionist_id: string | null;
  entity_id: string | null;
  entity_version: number | null;
  summary: {
    // plan_published
    title?: string;
    number?: number;
    valid_from?: string;
    // goals_changed
    calories?: number;
    // consultas
    starts_at?: string;
    previous_starts_at?: string;
    // check-ins
    period_start?: string;
    period_end?: string;
    updated?: boolean;
    // note
    status?: 'draft' | 'final';
    visibility?: 'internal' | 'shared';
    body?: string;
    amends_note_id?: string | null;
  };
}

/** Grupos do filtro da tela. */
export const TIMELINE_FILTERS = {
  all: null,
  notes: ['note'],
  plan: ['plan_published'],
  goals: ['goals_changed'],
  appointments: ['appointment_scheduled', 'appointment_rescheduled', 'appointment_canceled'],
  anamnesis: ['anamnesis_submitted', 'anamnesis_reviewed'],
  checkins: ['checkin_submitted', 'checkin_reviewed'],
  link: ['link_started', 'link_ended'],
} as const satisfies Record<string, readonly TimelineKind[] | null>;

export type TimelineFilter = keyof typeof TIMELINE_FILTERS;

export const TIMELINE_PAGE = 20;

/** Uma página, mais nova primeiro. `before`: o último item da página anterior. */
export async function loadTimeline(clientId: string, filter: TimelineFilter, before?: TimelineItem): Promise<TimelineItem[]> {
  const kinds = TIMELINE_FILTERS[filter];
  const { data, error } = await supabase.rpc('care_timeline', {
    p_client: clientId,
    p_before: before?.occurred_at,
    p_before_id: before?.id,
    p_limit: TIMELINE_PAGE,
    p_kinds: kinds ? [...kinds] : undefined,
  });
  if (error) throw error;
  return (data ?? []) as unknown as TimelineItem[];
}

export async function saveCareNote(input: {
  id: string | null;
  clientId: string;
  body: string;
  visibility: 'internal' | 'shared';
  revision: number;
}): Promise<{ id: string; revision: number }> {
  const { data, error } = await supabase.rpc('save_care_note', {
    p_id: input.id,
    p_client: input.clientId,
    p_body: input.body,
    p_visibility: input.visibility,
    p_appointment: null,
    p_expected_revision: input.revision,
  });
  if (error) throw error;
  return data as unknown as { id: string; revision: number };
}

export async function finalizeCareNote(id: string, revision: number): Promise<void> {
  const { error } = await supabase.rpc('finalize_care_note', { p_id: id, p_expected_revision: revision });
  if (error) throw error;
}

export async function addCareNoteAddendum(noteId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('add_care_note_addendum', { p_note: noteId, p_body: body });
  if (error) throw error;
}

export async function deleteCareNote(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_care_note', { p_id: id });
  if (error) throw error;
}
