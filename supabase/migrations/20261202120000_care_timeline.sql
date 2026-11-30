/*
  # EVO: linha do tempo e evolução do atendimento (plano de implementação, seção 8)

  - care_events ganha eventos de consulta (marcada, remarcada, cancelada) e de anamnese (enviada,
    revisada), gravados por gatilho depois da gravação de origem (rollback = sem evento). Consultas
    que já existiam entram com a data em que foram criadas (origem e data conhecidas).
  - care_notes: notas de evolução do nutricionista. Rascunho editável; finalizada não muda mais.
    Corrigir uma nota finalizada = adendo (nota nova ligada à original, já finalizada). Visibilidade:
    internal (só o autor) ou shared (o paciente lê depois de finalizada e recebe aviso).
  - Quem lê nota: o autor (registro profissional dele, mesmo depois do fim do vínculo) e o paciente,
    só as compartilhadas e finalizadas. Nota interna nunca vira evento em care_events (o paciente lê
    todos os eventos dele): a linha do tempo busca as notas direto em care_notes, com a política.
  - care_timeline(): eventos e notas juntos, mais novos primeiro, paginados por (occurred_at, id).
    SECURITY INVOKER: cada linha passa pela política da própria tabela.
*/

-- Eventos novos ------------------------------------------------------------------------------------

ALTER TABLE care_events DROP CONSTRAINT IF EXISTS care_events_kind_check;
ALTER TABLE care_events ADD CONSTRAINT care_events_kind_check CHECK (kind IN (
  'plan_published', 'goals_changed', 'link_started', 'link_ended',
  'appointment_scheduled', 'appointment_rescheduled', 'appointment_canceled',
  'anamnesis_submitted', 'anamnesis_reviewed'
));

-- Consultas: só data, duração e formato (as observações da consulta não entram no histórico).
CREATE OR REPLACE FUNCTION public.event_appointment_changed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_kind text;
  v_summary jsonb := jsonb_build_object('starts_at', NEW.starts_at, 'duration_min', NEW.duration_min, 'mode', NEW.mode);
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_kind := 'appointment_scheduled';
  ELSIF NEW.status = 'canceled' AND OLD.status IS DISTINCT FROM 'canceled' THEN
    v_kind := 'appointment_canceled';
  ELSIF NEW.status = 'scheduled' AND NEW.starts_at IS DISTINCT FROM OLD.starts_at THEN
    v_kind := 'appointment_rescheduled';
    v_summary := v_summary || jsonb_build_object('previous_starts_at', OLD.starts_at);
  ELSE
    RETURN NULL;
  END IF;
  PERFORM public.record_care_event(NEW.client_id, NEW.nutritionist_id, v_kind, NEW.id, NULL, v_summary,
    'appointment:' || NEW.id || ':' || v_kind || ':' || txid_current());
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.event_appointment_changed() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_event_appointment ON appointments;
CREATE TRIGGER trg_event_appointment AFTER INSERT OR UPDATE OF starts_at, status ON appointments
  FOR EACH ROW EXECUTE FUNCTION public.event_appointment_changed();

INSERT INTO care_events (client_id, nutritionist_id, actor_id, kind, entity_id, summary, occurred_at, dedupe_key)
SELECT client_id, nutritionist_id, nutritionist_id, 'appointment_scheduled', id,
       jsonb_build_object('starts_at', starts_at, 'duration_min', duration_min, 'mode', mode), created_at,
       'appointment:' || id || ':backfill'
FROM appointments
ON CONFLICT (dedupe_key) DO NOTHING;

-- Anamnese: envio e revisão (sem o conteúdo das respostas).
CREATE OR REPLACE FUNCTION public.event_anamnesis_changed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.submitted_revision IS NOT NULL AND NEW.submitted_revision IS DISTINCT FROM OLD.submitted_revision THEN
    PERFORM public.record_care_event(NEW.client_id, NEW.nutritionist_id, 'anamnesis_submitted', NEW.id, NEW.submitted_revision,
      '{}'::jsonb, 'anamnesis:' || NEW.id || ':submitted:' || NEW.submitted_revision);
  END IF;
  IF NEW.reviewed_revision IS NOT NULL AND NEW.reviewed_revision IS DISTINCT FROM OLD.reviewed_revision THEN
    PERFORM public.record_care_event(NEW.client_id, NEW.nutritionist_id, 'anamnesis_reviewed', NEW.id, NEW.reviewed_revision,
      '{}'::jsonb, 'anamnesis:' || NEW.id || ':reviewed:' || NEW.reviewed_revision);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.event_anamnesis_changed() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_event_anamnesis ON anamnesis_responses;
CREATE TRIGGER trg_event_anamnesis AFTER UPDATE OF submitted_revision, reviewed_revision ON anamnesis_responses
  FOR EACH ROW EXECUTE FUNCTION public.event_anamnesis_changed();

-- Notas de evolução --------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS care_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
  visibility text NOT NULL DEFAULT 'internal' CHECK (visibility IN ('internal', 'shared')),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 8000),
  appointment_id uuid REFERENCES appointments(id) ON DELETE SET NULL,
  amends_note_id uuid REFERENCES care_notes(id) ON DELETE CASCADE,
  revision int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finalized_at timestamptz,
  CHECK ((status = 'final') = (finalized_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_care_notes_client ON care_notes(client_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_care_notes_amends ON care_notes(amends_note_id);

ALTER TABLE care_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON care_notes FROM anon, authenticated;
GRANT SELECT ON care_notes TO authenticated;
DROP POLICY IF EXISTS "Author or patient reads care notes" ON care_notes;
CREATE POLICY "Author or patient reads care notes" ON care_notes FOR SELECT TO authenticated
  USING (
    nutritionist_id = auth.uid()
    OR (client_id = auth.uid() AND visibility = 'shared' AND status = 'final')
  );

-- Criar ou editar rascunho (p_id NULL = nova). Só com vínculo ativo.
CREATE OR REPLACE FUNCTION public.save_care_note(
  p_id uuid, p_client uuid, p_body text, p_visibility text, p_appointment uuid, p_expected_revision int
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row care_notes;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF NOT public.is_my_patient(p_client) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF p_visibility NOT IN ('internal', 'shared') OR char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 8000 THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;
  IF p_appointment IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM appointments WHERE id = p_appointment AND client_id = p_client AND nutritionist_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO care_notes (client_id, nutritionist_id, body, visibility, appointment_id)
    VALUES (p_client, auth.uid(), btrim(p_body), p_visibility, p_appointment)
    RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_row FROM care_notes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR v_row.nutritionist_id <> auth.uid() OR v_row.client_id <> p_client THEN
      RAISE EXCEPTION 'not_allowed';
    END IF;
    IF v_row.status = 'final' THEN
      RAISE EXCEPTION 'resource_archived';
    END IF;
    IF v_row.revision <> p_expected_revision THEN
      RAISE EXCEPTION 'version_conflict';
    END IF;
    UPDATE care_notes SET body = btrim(p_body), visibility = p_visibility, appointment_id = p_appointment,
      revision = revision + 1, updated_at = now()
    WHERE id = p_id RETURNING * INTO v_row;
  END IF;
  RETURN jsonb_build_object('id', v_row.id, 'revision', v_row.revision);
END;
$$;
REVOKE ALL ON FUNCTION public.save_care_note(uuid, uuid, text, text, uuid, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_care_note(uuid, uuid, text, text, uuid, int) TO authenticated;

CREATE OR REPLACE FUNCTION public.notify_shared_note(p_note care_notes)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF p_note.visibility = 'shared' THEN
    PERFORM public.notify(p_note.client_id, 'care_note_shared', p_note.id, jsonb_build_object(
      'name', (SELECT full_name FROM profiles WHERE id = p_note.nutritionist_id)));
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_shared_note(care_notes) FROM public, anon, authenticated;

-- Finalizar: a nota não muda mais. A compartilhada passa a aparecer para o paciente, com aviso.
CREATE OR REPLACE FUNCTION public.finalize_care_note(p_id uuid, p_expected_revision int)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row care_notes;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_row FROM care_notes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_row.nutritionist_id <> auth.uid() OR NOT public.is_my_patient(v_row.client_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  -- Repetir o pedido (outra aba, retry) devolve o mesmo resultado.
  IF v_row.status = 'final' THEN
    RETURN jsonb_build_object('id', v_row.id, 'revision', v_row.revision);
  END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  UPDATE care_notes SET status = 'final', finalized_at = now(), updated_at = now() WHERE id = p_id RETURNING * INTO v_row;
  PERFORM public.notify_shared_note(v_row);
  RETURN jsonb_build_object('id', v_row.id, 'revision', v_row.revision);
END;
$$;
REVOKE ALL ON FUNCTION public.finalize_care_note(uuid, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.finalize_care_note(uuid, int) TO authenticated;

-- Adendo: corrige uma nota finalizada sem apagar o texto original. Mesma visibilidade da original.
CREATE OR REPLACE FUNCTION public.add_care_note_addendum(p_note uuid, p_body text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_original care_notes;
  v_row care_notes;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_original FROM care_notes WHERE id = p_note;
  IF NOT FOUND OR v_original.nutritionist_id <> auth.uid() OR NOT public.is_my_patient(v_original.client_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF v_original.status <> 'final' OR char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 8000 THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;
  INSERT INTO care_notes (client_id, nutritionist_id, body, visibility, appointment_id, amends_note_id, status, finalized_at)
  VALUES (v_original.client_id, auth.uid(), btrim(p_body), v_original.visibility, v_original.appointment_id, p_note, 'final', now())
  RETURNING * INTO v_row;
  PERFORM public.notify_shared_note(v_row);
  RETURN jsonb_build_object('id', v_row.id, 'revision', v_row.revision);
END;
$$;
REVOKE ALL ON FUNCTION public.add_care_note_addendum(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.add_care_note_addendum(uuid, text) TO authenticated;

-- Apagar só rascunho.
CREATE OR REPLACE FUNCTION public.delete_care_note(p_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  DELETE FROM care_notes WHERE id = p_id AND nutritionist_id = auth.uid() AND status = 'draft';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_care_note(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_care_note(uuid) TO authenticated;

-- Aviso novo para o paciente.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'swap_requested', 'swap_answered', 'patient_joined', 'link_ended', 'plan_updated', 'goals_updated', 'message',
  'appointment_scheduled', 'appointment_canceled', 'appointment_reminder',
  'verification_requested', 'verification_reviewed', 'announcement', 'plan_item_removed',
  'anamnesis_submitted', 'anamnesis_reviewed', 'care_note_shared'
));

-- Linha do tempo ----------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.care_timeline(
  p_client uuid, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL, p_limit int DEFAULT 30, p_kinds text[] DEFAULT NULL
)
RETURNS TABLE (
  id uuid, kind text, occurred_at timestamptz, actor_id uuid, nutritionist_id uuid,
  entity_id uuid, entity_version int, summary jsonb
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  SELECT t.* FROM (
    SELECT e.id, e.kind, e.occurred_at, e.actor_id, e.nutritionist_id, e.entity_id, e.entity_version, e.summary
    FROM care_events e
    WHERE e.client_id = p_client
    UNION ALL
    SELECT n.id, 'note', coalesce(n.finalized_at, n.updated_at), n.nutritionist_id, n.nutritionist_id, n.amends_note_id, n.revision,
           jsonb_build_object('status', n.status, 'visibility', n.visibility, 'body', n.body,
                              'amends_note_id', n.amends_note_id, 'appointment_id', n.appointment_id)
    FROM care_notes n
    WHERE n.client_id = p_client
  ) t
  WHERE (p_kinds IS NULL OR t.kind = ANY (p_kinds))
    AND (p_before IS NULL OR (t.occurred_at, t.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  ORDER BY t.occurred_at DESC, t.id DESC
  LIMIT least(greatest(coalesce(p_limit, 30), 1), 100);
$$;
REVOKE ALL ON FUNCTION public.care_timeline(uuid, timestamptz, uuid, int, text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.care_timeline(uuid, timestamptz, uuid, int, text[]) TO authenticated;
