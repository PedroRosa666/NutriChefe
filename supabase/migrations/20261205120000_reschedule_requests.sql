/*
  # AGEN A: pedido de remarcação dentro do app (plano de implementação, seção 11)

  - reschedule_requests: o paciente pede para mudar uma consulta marcada, com motivo opcional e até
    3 horários de preferência. É um pedido: a consulta original continua valendo até o aceite.
  - Um pedido pendente por consulta (índice único parcial).
  - O nutricionista responde: aceita um dos horários pedidos (consulta e pedido mudam na mesma
    transação), recusa (a consulta não muda) ou propõe outro horário. Proposta não é aceite: fica
    esperando o paciente confirmar (proposed_starts_at preenchido).
  - O pedido fica sem efeito, com o motivo em resolution, quando a consulta é cancelada, remarcada
    por outro caminho, o acompanhamento termina ou o horário original passa (expired).
  - Estados: pending, accepted, declined, canceled, expired. revision protege contra resposta dada
    em cima de uma versão velha (outra aba).
*/

CREATE TABLE IF NOT EXISTS reschedule_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- Horário da consulta quando o pedido foi feito: se mudar por outro caminho, o pedido perde o sentido.
  appointment_starts_at timestamptz NOT NULL,
  reason text CHECK (reason IN ('schedule_conflict', 'health', 'travel', 'other')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  preferred_times timestamptz[] NOT NULL DEFAULT '{}' CHECK (cardinality(preferred_times) <= 3),
  proposed_starts_at timestamptz,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'canceled', 'expired')),
  resolution text CHECK (resolution IN (
    'accepted_request', 'accepted_proposal', 'declined_by_nutritionist', 'declined_by_client',
    'withdrawn', 'appointment_canceled', 'appointment_rescheduled', 'link_ended', 'expired'
  )),
  revision int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK ((status = 'pending') = (resolved_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_reschedule_pending ON reschedule_requests(appointment_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_reschedule_appointment ON reschedule_requests(appointment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reschedule_nutritionist ON reschedule_requests(nutritionist_id, status);

ALTER TABLE reschedule_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON reschedule_requests FROM anon, authenticated;
GRANT SELECT ON reschedule_requests TO authenticated;
DROP POLICY IF EXISTS "Members read reschedule requests" ON reschedule_requests;
CREATE POLICY "Members read reschedule requests" ON reschedule_requests FOR SELECT TO authenticated
  USING (
    (nutritionist_id = auth.uid() AND public.is_my_patient(client_id))
    OR (client_id = auth.uid() AND public.is_my_nutritionist(nutritionist_id))
  );

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'swap_requested', 'swap_answered', 'patient_joined', 'link_ended', 'plan_updated', 'goals_updated', 'message',
  'appointment_scheduled', 'appointment_canceled', 'appointment_reminder',
  'verification_requested', 'verification_reviewed', 'announcement', 'plan_item_removed',
  'anamnesis_submitted', 'anamnesis_reviewed', 'care_note_shared',
  'checkin_available', 'checkin_reminder', 'checkin_submitted', 'checkin_reviewed',
  'reschedule_requested', 'reschedule_answered'
));

-- Encerra um pedido pendente (uso interno).
CREATE OR REPLACE FUNCTION public.close_reschedule_request(p_id uuid, p_status text, p_resolution text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE reschedule_requests
  SET status = p_status, resolution = p_resolution, resolved_at = now(), updated_at = now(), revision = revision + 1
  WHERE id = p_id AND status = 'pending';
$$;
REVOKE ALL ON FUNCTION public.close_reschedule_request(uuid, text, text) FROM public, anon, authenticated;

-- Consulta cancelada ou remarcada por outro caminho: o pedido pendente perde o efeito, com o motivo.
-- (O aceite encerra o pedido antes de mudar a consulta, então não cai aqui.)
CREATE OR REPLACE FUNCTION public.invalidate_reschedule_on_appointment_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_req reschedule_requests;
  v_resolution text;
BEGIN
  IF NEW.status = 'canceled' AND OLD.status IS DISTINCT FROM 'canceled' THEN
    v_resolution := 'appointment_canceled';
  ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at THEN
    v_resolution := 'appointment_rescheduled';
  ELSE
    RETURN NULL;
  END IF;
  FOR v_req IN SELECT * FROM reschedule_requests WHERE appointment_id = NEW.id AND status = 'pending' FOR UPDATE LOOP
    PERFORM public.close_reschedule_request(v_req.id, 'canceled', v_resolution);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.invalidate_reschedule_on_appointment_change() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_invalidate_reschedule ON appointments;
CREATE TRIGGER trg_invalidate_reschedule AFTER UPDATE OF status, starts_at ON appointments
  FOR EACH ROW EXECUTE FUNCTION public.invalidate_reschedule_on_appointment_change();

-- Fim do vínculo: pedidos pendentes encerrados (as consultas futuras já são canceladas por outro gatilho).
CREATE OR REPLACE FUNCTION public.close_reschedule_on_link_end()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'active' AND NEW.status <> 'active' THEN
    UPDATE reschedule_requests
    SET status = 'canceled', resolution = 'link_ended', resolved_at = now(), updated_at = now(), revision = revision + 1
    WHERE nutritionist_id = NEW.nutritionist_id AND client_id = NEW.client_id AND status = 'pending';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.close_reschedule_on_link_end() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_close_reschedule_on_link_end ON nutritionist_clients;
CREATE TRIGGER trg_close_reschedule_on_link_end AFTER UPDATE OF status ON nutritionist_clients
  FOR EACH ROW EXECUTE FUNCTION public.close_reschedule_on_link_end();

-- Paciente: pedir ------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.request_reschedule(p_appointment uuid, p_reason text, p_note text, p_preferred timestamptz[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_appt appointments;
  v_id uuid;
  v_preferred timestamptz[] := coalesce(p_preferred, '{}');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF NOT FOUND OR v_appt.client_id <> auth.uid() OR NOT public.is_my_nutritionist(v_appt.nutritionist_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF v_appt.status <> 'scheduled' OR v_appt.starts_at <= now() THEN
    RAISE EXCEPTION 'resource_archived';
  END IF;
  IF (p_reason IS NOT NULL AND p_reason NOT IN ('schedule_conflict', 'health', 'travel', 'other'))
     OR char_length(coalesce(p_note, '')) > 500 OR cardinality(v_preferred) > 3
     OR EXISTS (SELECT 1 FROM unnest(v_preferred) t WHERE t <= now()) THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;
  -- Um pedido aberto por consulta (pedir de novo, por exemplo depois de um timeout, não duplica).
  IF EXISTS (SELECT 1 FROM reschedule_requests WHERE appointment_id = p_appointment AND status = 'pending') THEN
    RAISE EXCEPTION 'operation_conflict';
  END IF;

  INSERT INTO reschedule_requests (appointment_id, client_id, nutritionist_id, appointment_starts_at, reason, note, preferred_times)
  VALUES (p_appointment, v_appt.client_id, v_appt.nutritionist_id, v_appt.starts_at, p_reason, btrim(coalesce(p_note, '')),
          (SELECT coalesce(array_agg(DISTINCT t ORDER BY t), '{}') FROM unnest(v_preferred) t))
  RETURNING id INTO v_id;

  PERFORM public.notify(v_appt.nutritionist_id, 'reschedule_requested', v_appt.id,
    public.appointment_data(v_appt, v_appt.client_id));
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.request_reschedule(uuid, text, text, timestamptz[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.request_reschedule(uuid, text, text, timestamptz[]) TO authenticated;

-- Muda a consulta para o horário combinado (uso interno; o pedido já foi encerrado como aceito).
CREATE OR REPLACE FUNCTION public.move_appointment(p_appointment uuid, p_starts_at timestamptz)
RETURNS appointments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_row appointments;
BEGIN
  UPDATE appointments
  SET starts_at = p_starts_at, updated_at = now(), reminded_hour_at = NULL,
      reminded_day_at = CASE WHEN p_starts_at <= now() + interval '24 hours' THEN now() ELSE NULL END
  WHERE id = p_appointment
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.move_appointment(uuid, timestamptz) FROM public, anon, authenticated;

-- Confere se o pedido ainda vale para a consulta como ela está agora (outra aba pode ter mudado tudo).
CREATE OR REPLACE FUNCTION public.reschedule_still_valid(p_req reschedule_requests, p_appt appointments)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT p_req.status = 'pending' AND p_appt.status = 'scheduled'
     AND p_appt.starts_at = p_req.appointment_starts_at AND p_appt.starts_at > now();
$$;

-- Nutricionista: aceitar um horário pedido, recusar ou propor outro --------------------------------

CREATE OR REPLACE FUNCTION public.answer_reschedule(p_request uuid, p_action text, p_starts_at timestamptz, p_expected_revision int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req reschedule_requests;
  v_appt appointments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_req FROM reschedule_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR v_req.nutritionist_id <> auth.uid() OR NOT public.is_my_patient(v_req.client_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = v_req.appointment_id FOR UPDATE;
  IF v_req.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF NOT public.reschedule_still_valid(v_req, v_appt) THEN
    RAISE EXCEPTION 'resource_archived';
  END IF;
  -- Com proposta em aberto, a vez é do paciente.
  IF v_req.proposed_starts_at IS NOT NULL AND p_action <> 'decline' THEN
    RAISE EXCEPTION 'operation_conflict';
  END IF;

  IF p_action = 'accept' THEN
    IF p_starts_at IS NULL OR NOT p_starts_at = ANY (v_req.preferred_times) OR p_starts_at <= now() THEN
      RAISE EXCEPTION 'validation_failed';
    END IF;
    PERFORM public.close_reschedule_request(v_req.id, 'accepted', 'accepted_request');
    v_appt := public.move_appointment(v_appt.id, p_starts_at);
    PERFORM public.notify(v_req.client_id, 'appointment_scheduled', v_appt.id,
      public.appointment_data(v_appt, v_appt.nutritionist_id) || jsonb_build_object('rescheduled', true));
  ELSIF p_action = 'decline' THEN
    PERFORM public.close_reschedule_request(v_req.id, 'declined', 'declined_by_nutritionist');
    PERFORM public.notify(v_req.client_id, 'reschedule_answered', v_appt.id,
      public.appointment_data(v_appt, v_appt.nutritionist_id) || jsonb_build_object('status', 'declined'));
  ELSIF p_action = 'propose' THEN
    IF p_starts_at IS NULL OR p_starts_at <= now() OR p_starts_at = v_appt.starts_at THEN
      RAISE EXCEPTION 'validation_failed';
    END IF;
    UPDATE reschedule_requests SET proposed_starts_at = p_starts_at, revision = revision + 1, updated_at = now()
    WHERE id = v_req.id;
    PERFORM public.notify(v_req.client_id, 'reschedule_answered', v_appt.id,
      public.appointment_data(v_appt, v_appt.nutritionist_id) || jsonb_build_object('status', 'proposed', 'proposed_starts_at', p_starts_at));
  ELSE
    RAISE EXCEPTION 'validation_failed';
  END IF;
  RETURN (SELECT jsonb_build_object('status', status, 'revision', revision) FROM reschedule_requests WHERE id = v_req.id);
END;
$$;
REVOKE ALL ON FUNCTION public.answer_reschedule(uuid, text, timestamptz, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.answer_reschedule(uuid, text, timestamptz, int) TO authenticated;

-- Paciente: confirmar ou recusar a proposta, ou desistir do pedido ---------------------------------

CREATE OR REPLACE FUNCTION public.respond_reschedule(p_request uuid, p_action text, p_expected_revision int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req reschedule_requests;
  v_appt appointments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_req FROM reschedule_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR v_req.client_id <> auth.uid() OR NOT public.is_my_nutritionist(v_req.nutritionist_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = v_req.appointment_id FOR UPDATE;
  IF v_req.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF NOT public.reschedule_still_valid(v_req, v_appt) THEN
    RAISE EXCEPTION 'resource_archived';
  END IF;

  IF p_action = 'withdraw' THEN
    PERFORM public.close_reschedule_request(v_req.id, 'canceled', 'withdrawn');
  ELSIF p_action IN ('accept', 'decline') THEN
    IF v_req.proposed_starts_at IS NULL THEN
      RAISE EXCEPTION 'validation_failed';
    END IF;
    IF p_action = 'accept' THEN
      IF v_req.proposed_starts_at <= now() THEN
        RAISE EXCEPTION 'resource_archived';
      END IF;
      PERFORM public.close_reschedule_request(v_req.id, 'accepted', 'accepted_proposal');
      v_appt := public.move_appointment(v_appt.id, v_req.proposed_starts_at);
    ELSE
      PERFORM public.close_reschedule_request(v_req.id, 'declined', 'declined_by_client');
    END IF;
    PERFORM public.notify(v_req.nutritionist_id, 'reschedule_answered', v_appt.id,
      public.appointment_data(v_appt, v_appt.client_id) || jsonb_build_object('status', CASE WHEN p_action = 'accept' THEN 'accepted' ELSE 'declined' END));
  ELSE
    RAISE EXCEPTION 'validation_failed';
  END IF;
  RETURN (SELECT jsonb_build_object('status', status, 'revision', revision) FROM reschedule_requests WHERE id = v_req.id);
END;
$$;
REVOKE ALL ON FUNCTION public.respond_reschedule(uuid, text, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.respond_reschedule(uuid, text, int) TO authenticated;

-- Horário original passou sem resposta: o pedido expira (o job dos lembretes de consulta já roda
-- a cada 10 minutos; este roda junto).
CREATE OR REPLACE FUNCTION public.expire_reschedule_requests()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE reschedule_requests
  SET status = 'expired', resolution = 'expired', resolved_at = now(), updated_at = now(), revision = revision + 1
  WHERE status = 'pending' AND appointment_starts_at <= now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.expire_reschedule_requests() FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'reschedule-expiry';
    PERFORM cron.schedule('reschedule-expiry', '*/10 * * * *', 'SELECT public.expire_reschedule_requests()');
  END IF;
END;
$$;
