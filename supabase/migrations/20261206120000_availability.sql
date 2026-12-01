/*
  # AGEN B: horários de atendimento e pedido de consulta (plano de implementação, seção 11)

  - availability_settings: duração, intervalo entre consultas, antecedência mínima, até quantos dias
    à frente, fuso usado para ler os horários e se aceita pedidos (Premium Nutricionista).
  - availability_rules: janelas semanais (dia da semana, início e fim, no fuso da configuração).
  - availability_exceptions: datas bloqueadas (férias, feriados). Só o nutricionista lê.
  - available_slots(): horários livres para o paciente pedir. Devolve só instantes: nunca quem ocupou
    um horário nem por quê.
  - appointment_requests: o paciente pede um horário livre; o pedido não reserva nada. O nutricionista
    aceita (a consulta nasce na mesma transação) ou recusa. 1 pedido aberto por paciente e
    nutricionista; o pedido expira quando o horário passa e fecha quando o vínculo termina.
  - appointments ganha intervalo (buffer_min), fuso (timezone) e revision (SEQUENCE do .ics).
  - O banco impede consultas sobrepostas: do mesmo nutricionista (duração + intervalo) e do mesmo
    paciente (duração), por restrição de exclusão. Conflito vira o erro estável 'slot_taken'.
*/

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- Consultas: intervalo, fuso e revisão ----------------------------------------------------------------

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS buffer_min smallint NOT NULL DEFAULT 0 CHECK (buffer_min BETWEEN 0 AND 120);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Sao_Paulo' CHECK (char_length(timezone) <= 64);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS revision int NOT NULL DEFAULT 1;

-- Intervalo ocupado por uma consulta. Só soma minutos (não depende de fuso), por isso é IMMUTABLE.
CREATE OR REPLACE FUNCTION public.appointment_span(p_starts_at timestamptz, p_minutes int)
RETURNS tstzrange
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public
AS $$
  SELECT tstzrange(p_starts_at, p_starts_at + p_minutes * interval '1 minute', '[)');
$$;

ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_no_overlap_nutritionist;
ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap_nutritionist
  EXCLUDE USING gist (nutritionist_id WITH =, public.appointment_span(starts_at, duration_min + buffer_min) WITH &&)
  WHERE (status = 'scheduled');
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS appointments_no_overlap_client;
ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap_client
  EXCLUDE USING gist (client_id WITH =, public.appointment_span(starts_at, duration_min) WITH &&)
  WHERE (status = 'scheduled');

-- Mudou horário, duração, formato, local ou estado: nova revisão (o .ics usa como SEQUENCE).
CREATE OR REPLACE FUNCTION public.bump_appointment_revision()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF (NEW.starts_at, NEW.duration_min, NEW.mode, NEW.location, NEW.status)
     IS DISTINCT FROM (OLD.starts_at, OLD.duration_min, OLD.mode, OLD.location, OLD.status) THEN
    NEW.revision := OLD.revision + 1;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.bump_appointment_revision() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_bump_appointment_revision ON appointments;
CREATE TRIGGER trg_bump_appointment_revision BEFORE UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION public.bump_appointment_revision();

-- Configuração ---------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS availability_settings (
  nutritionist_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  accepting_requests boolean NOT NULL DEFAULT false,
  duration_min smallint NOT NULL DEFAULT 60 CHECK (duration_min BETWEEN 15 AND 240),
  buffer_min smallint NOT NULL DEFAULT 0 CHECK (buffer_min BETWEEN 0 AND 120),
  min_notice_hours smallint NOT NULL DEFAULT 24 CHECK (min_notice_hours BETWEEN 0 AND 720),
  horizon_days smallint NOT NULL DEFAULT 30 CHECK (horizon_days BETWEEN 1 AND 60),
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo' CHECK (char_length(timezone) <= 64),
  mode text NOT NULL DEFAULT 'in_person' CHECK (mode IN ('in_person', 'online')),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS availability_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS idx_availability_rules ON availability_rules(nutritionist_id, weekday);

CREATE TABLE IF NOT EXISTS availability_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 120),
  CHECK (ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS idx_availability_exceptions ON availability_exceptions(nutritionist_id, ends_on);

ALTER TABLE availability_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE availability_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE availability_exceptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON availability_settings, availability_rules, availability_exceptions FROM anon, authenticated;
GRANT SELECT ON availability_settings, availability_rules, availability_exceptions TO authenticated;

-- Só o próprio nutricionista lê a configuração (o paciente vê só os horários livres, pelas funções).
DROP POLICY IF EXISTS "Owner reads availability settings" ON availability_settings;
CREATE POLICY "Owner reads availability settings" ON availability_settings FOR SELECT TO authenticated
  USING (nutritionist_id = auth.uid());
DROP POLICY IF EXISTS "Owner reads availability rules" ON availability_rules;
CREATE POLICY "Owner reads availability rules" ON availability_rules FOR SELECT TO authenticated
  USING (nutritionist_id = auth.uid());
DROP POLICY IF EXISTS "Owner reads availability exceptions" ON availability_exceptions;
CREATE POLICY "Owner reads availability exceptions" ON availability_exceptions FOR SELECT TO authenticated
  USING (nutritionist_id = auth.uid());

-- Grava tudo de uma vez (configuração, janelas e bloqueios). Premium Nutricionista.
-- p_rules: [{weekday, start_time, end_time}]; p_exceptions: [{starts_on, ends_on, note}].
CREATE OR REPLACE FUNCTION public.save_availability(p_settings jsonb, p_rules jsonb, p_exceptions jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tz text := coalesce(p_settings->>'timezone', 'America/Sao_Paulo');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_uid AND user_type = 'Nutritionist') THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF NOT public.has_feature(v_uid, 'nutritionist_pro') THEN
    RAISE EXCEPTION 'premium_required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz)
     OR jsonb_typeof(coalesce(p_rules, '[]')) <> 'array' OR jsonb_typeof(coalesce(p_exceptions, '[]')) <> 'array'
     OR jsonb_array_length(coalesce(p_rules, '[]')) > 50 OR jsonb_array_length(coalesce(p_exceptions, '[]')) > 100 THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  BEGIN
    INSERT INTO availability_settings AS s (nutritionist_id, accepting_requests, duration_min, buffer_min, min_notice_hours,
                                            horizon_days, timezone, mode, location, updated_at)
    VALUES (v_uid, coalesce((p_settings->>'accepting_requests')::boolean, false), coalesce((p_settings->>'duration_min')::smallint, 60),
            coalesce((p_settings->>'buffer_min')::smallint, 0), coalesce((p_settings->>'min_notice_hours')::smallint, 24),
            coalesce((p_settings->>'horizon_days')::smallint, 30), v_tz, coalesce(p_settings->>'mode', 'in_person'),
            btrim(coalesce(p_settings->>'location', '')), now())
    ON CONFLICT (nutritionist_id) DO UPDATE
    SET accepting_requests = EXCLUDED.accepting_requests, duration_min = EXCLUDED.duration_min, buffer_min = EXCLUDED.buffer_min,
        min_notice_hours = EXCLUDED.min_notice_hours, horizon_days = EXCLUDED.horizon_days, timezone = EXCLUDED.timezone,
        mode = EXCLUDED.mode, location = EXCLUDED.location, updated_at = now();

    DELETE FROM availability_rules WHERE nutritionist_id = v_uid;
    INSERT INTO availability_rules (nutritionist_id, weekday, start_time, end_time)
    SELECT v_uid, (r->>'weekday')::smallint, (r->>'start_time')::time, (r->>'end_time')::time
    FROM jsonb_array_elements(coalesce(p_rules, '[]')) r;

    DELETE FROM availability_exceptions WHERE nutritionist_id = v_uid;
    INSERT INTO availability_exceptions (nutritionist_id, starts_on, ends_on, note)
    SELECT v_uid, (e->>'starts_on')::date, (e->>'ends_on')::date, left(btrim(coalesce(e->>'note', '')), 120)
    FROM jsonb_array_elements(coalesce(p_exceptions, '[]')) e;
  EXCEPTION
    WHEN check_violation OR not_null_violation OR invalid_text_representation OR invalid_datetime_format
         OR datetime_field_overflow OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'validation_failed';
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.save_availability(jsonb, jsonb, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_availability(jsonb, jsonb, jsonb) TO authenticated;

-- Horários livres (uso interno). Janela semanal no fuso da configuração, passo = duração + intervalo;
-- tira datas bloqueadas, o que fica antes da antecedência mínima ou depois do limite de dias, o que
-- cruza uma consulta marcada do nutricionista (com o intervalo) e, se p_client vier, do paciente.
CREATE OR REPLACE FUNCTION public.availability_slots_for(p_nutritionist uuid, p_client uuid)
RETURNS SETOF timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH s AS (
    SELECT * FROM availability_settings
    WHERE nutritionist_id = p_nutritionist AND accepting_requests AND public.has_feature(p_nutritionist, 'nutritionist_pro')
  ),
  days AS (
    SELECT d::date AS day, s.*
    FROM s, generate_series((now() AT TIME ZONE s.timezone)::date::timestamp,
                            ((now() AT TIME ZONE s.timezone)::date + s.horizon_days)::timestamp, interval '1 day') d
  ),
  candidates AS (
    -- Hora de parede no fuso da configuração (timestamp sem fuso) convertida para o instante.
    SELECT (t AT TIME ZONE days.timezone) AS starts_at, days.duration_min, days.buffer_min, days.min_notice_hours,
           days.horizon_days, days.day
    FROM days
    JOIN availability_rules r ON r.nutritionist_id = p_nutritionist AND r.weekday = extract(dow FROM days.day)::int
    CROSS JOIN LATERAL generate_series(
      days.day + r.start_time,
      days.day + r.end_time - days.duration_min * interval '1 minute',
      (days.duration_min + days.buffer_min) * interval '1 minute'
    ) t
  )
  SELECT DISTINCT c.starts_at
  FROM candidates c
  WHERE c.starts_at >= now() + c.min_notice_hours * interval '1 hour'
    AND c.starts_at <= now() + c.horizon_days * interval '1 day'
    AND NOT EXISTS (SELECT 1 FROM availability_exceptions e
                    WHERE e.nutritionist_id = p_nutritionist AND c.day BETWEEN e.starts_on AND e.ends_on)
    AND NOT EXISTS (SELECT 1 FROM appointments a
                    WHERE a.nutritionist_id = p_nutritionist AND a.status = 'scheduled'
                      AND public.appointment_span(a.starts_at, a.duration_min + a.buffer_min)
                          && public.appointment_span(c.starts_at, c.duration_min + c.buffer_min))
    AND (p_client IS NULL OR NOT EXISTS (SELECT 1 FROM appointments a
                    WHERE a.client_id = p_client AND a.status = 'scheduled'
                      AND public.appointment_span(a.starts_at, a.duration_min) && public.appointment_span(c.starts_at, c.duration_min)))
  ORDER BY c.starts_at
  LIMIT 500;
$$;
REVOKE ALL ON FUNCTION public.availability_slots_for(uuid, uuid) FROM public, anon, authenticated;

-- Para a tela: o próprio nutricionista (prévia) ou um paciente ativo dele. Só instantes.
CREATE OR REPLACE FUNCTION public.available_slots(p_nutritionist uuid)
RETURNS SETOF timestamptz
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF auth.uid() = p_nutritionist THEN
    RETURN QUERY SELECT * FROM public.availability_slots_for(p_nutritionist, NULL);
  ELSIF public.is_my_nutritionist(p_nutritionist) THEN
    RETURN QUERY SELECT * FROM public.availability_slots_for(p_nutritionist, auth.uid());
  ELSE
    RAISE EXCEPTION 'not_allowed';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.available_slots(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.available_slots(uuid) TO authenticated;

-- Paciente: com quem dá para pedir consulta (nutricionistas ativos que aceitam pedidos, com Premium).
CREATE OR REPLACE FUNCTION public.booking_options()
RETURNS TABLE (nutritionist_id uuid, full_name text, duration_min smallint, mode text, timezone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT s.nutritionist_id, public.profile_name(s.nutritionist_id), s.duration_min, s.mode, s.timezone
  FROM availability_settings s
  JOIN nutritionist_clients c ON c.nutritionist_id = s.nutritionist_id AND c.client_id = auth.uid() AND c.status = 'active'
  WHERE s.accepting_requests AND public.has_feature(s.nutritionist_id, 'nutritionist_pro')
    AND EXISTS (SELECT 1 FROM availability_rules r WHERE r.nutritionist_id = s.nutritionist_id);
$$;
REVOKE ALL ON FUNCTION public.booking_options() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.booking_options() TO authenticated;

-- Pedidos de consulta --------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS appointment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  duration_min smallint NOT NULL CHECK (duration_min BETWEEN 15 AND 240),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'canceled', 'expired')),
  resolution text CHECK (resolution IN ('accepted', 'declined', 'withdrawn', 'link_ended', 'expired')),
  appointment_id uuid REFERENCES appointments(id) ON DELETE SET NULL,
  revision int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK ((status = 'pending') = (resolved_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_appointment_request_pending ON appointment_requests(nutritionist_id, client_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_appointment_requests_nutritionist ON appointment_requests(nutritionist_id, status, starts_at);
CREATE INDEX IF NOT EXISTS idx_appointment_requests_client ON appointment_requests(client_id, created_at DESC);

ALTER TABLE appointment_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON appointment_requests FROM anon, authenticated;
GRANT SELECT ON appointment_requests TO authenticated;
DROP POLICY IF EXISTS "Members read appointment requests" ON appointment_requests;
CREATE POLICY "Members read appointment requests" ON appointment_requests FOR SELECT TO authenticated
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
  'reschedule_requested', 'reschedule_answered',
  'appointment_requested', 'appointment_request_answered'
));

-- Paciente pede um horário livre.
CREATE OR REPLACE FUNCTION public.request_appointment(p_nutritionist uuid, p_starts_at timestamptz, p_note text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_settings availability_settings;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF NOT public.is_my_nutritionist(p_nutritionist) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF char_length(coalesce(p_note, '')) > 500 OR p_starts_at IS NULL THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;
  -- Um pedido aberto por vez (pedir de novo depois de um timeout não duplica).
  PERFORM pg_advisory_xact_lock(hashtextextended('appointment_request:' || p_nutritionist || ':' || v_uid, 0));
  IF EXISTS (SELECT 1 FROM appointment_requests WHERE nutritionist_id = p_nutritionist AND client_id = v_uid AND status = 'pending') THEN
    RAISE EXCEPTION 'operation_conflict';
  END IF;
  -- O horário precisa estar livre agora (outra pessoa pode ter ficado com ele).
  IF NOT EXISTS (SELECT 1 FROM public.availability_slots_for(p_nutritionist, v_uid) s WHERE s = p_starts_at) THEN
    RAISE EXCEPTION 'slot_taken';
  END IF;
  SELECT * INTO v_settings FROM availability_settings WHERE nutritionist_id = p_nutritionist;

  INSERT INTO appointment_requests (nutritionist_id, client_id, starts_at, duration_min, note)
  VALUES (p_nutritionist, v_uid, p_starts_at, v_settings.duration_min, btrim(coalesce(p_note, '')))
  RETURNING id INTO v_id;

  PERFORM public.notify(p_nutritionist, 'appointment_requested', v_id,
    jsonb_build_object('name', public.profile_name(v_uid), 'starts_at', p_starts_at, 'client_id', v_uid));
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.request_appointment(uuid, timestamptz, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.request_appointment(uuid, timestamptz, text) TO authenticated;

-- Nutricionista aceita (a consulta nasce aqui, com o banco conferindo sobreposição) ou recusa.
CREATE OR REPLACE FUNCTION public.answer_appointment_request(p_request uuid, p_action text, p_expected_revision int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req appointment_requests;
  v_settings availability_settings;
  v_appt appointments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_req FROM appointment_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR v_req.nutritionist_id <> auth.uid() OR NOT public.is_my_patient(v_req.client_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF v_req.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF v_req.status <> 'pending' OR v_req.starts_at <= now() THEN
    RAISE EXCEPTION 'resource_archived';
  END IF;

  IF p_action = 'accept' THEN
    SELECT * INTO v_settings FROM availability_settings WHERE nutritionist_id = v_req.nutritionist_id;
    BEGIN
      INSERT INTO appointments (nutritionist_id, client_id, starts_at, duration_min, buffer_min, timezone, mode, location, notes)
      VALUES (v_req.nutritionist_id, v_req.client_id, v_req.starts_at, v_req.duration_min, coalesce(v_settings.buffer_min, 0),
              coalesce(v_settings.timezone, 'America/Sao_Paulo'), coalesce(v_settings.mode, 'in_person'),
              coalesce(v_settings.location, ''), '')
      RETURNING * INTO v_appt;
    EXCEPTION WHEN exclusion_violation THEN
      RAISE EXCEPTION 'slot_taken';
    END;
    IF v_appt.starts_at <= now() + interval '24 hours' THEN
      UPDATE appointments SET reminded_day_at = now() WHERE id = v_appt.id;
    END IF;
    UPDATE appointment_requests
    SET status = 'accepted', resolution = 'accepted', appointment_id = v_appt.id, resolved_at = now(), updated_at = now(), revision = revision + 1
    WHERE id = v_req.id;
    PERFORM public.notify(v_req.client_id, 'appointment_scheduled', v_appt.id,
      public.appointment_data(v_appt, v_appt.nutritionist_id) || jsonb_build_object('rescheduled', false, 'from_request', true));
  ELSIF p_action = 'decline' THEN
    UPDATE appointment_requests
    SET status = 'declined', resolution = 'declined', resolved_at = now(), updated_at = now(), revision = revision + 1
    WHERE id = v_req.id;
    PERFORM public.notify(v_req.client_id, 'appointment_request_answered', v_req.id,
      jsonb_build_object('name', public.profile_name(v_req.nutritionist_id), 'starts_at', v_req.starts_at, 'status', 'declined'));
  ELSE
    RAISE EXCEPTION 'validation_failed';
  END IF;
  RETURN (SELECT jsonb_build_object('status', status, 'revision', revision, 'appointment_id', appointment_id)
          FROM appointment_requests WHERE id = v_req.id);
END;
$$;
REVOKE ALL ON FUNCTION public.answer_appointment_request(uuid, text, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.answer_appointment_request(uuid, text, int) TO authenticated;

-- Paciente desiste do pedido.
CREATE OR REPLACE FUNCTION public.withdraw_appointment_request(p_request uuid, p_expected_revision int)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req appointment_requests;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_req FROM appointment_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR v_req.client_id <> auth.uid() THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF v_req.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'resource_archived';
  END IF;
  UPDATE appointment_requests
  SET status = 'canceled', resolution = 'withdrawn', resolved_at = now(), updated_at = now(), revision = revision + 1
  WHERE id = v_req.id;
END;
$$;
REVOKE ALL ON FUNCTION public.withdraw_appointment_request(uuid, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_appointment_request(uuid, int) TO authenticated;

-- Fim do vínculo: pedidos de consulta abertos são encerrados (nenhum job os reabre: só 'pending' muda).
CREATE OR REPLACE FUNCTION public.close_appointment_requests_on_link_end()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'active' AND NEW.status <> 'active' THEN
    UPDATE appointment_requests
    SET status = 'canceled', resolution = 'link_ended', resolved_at = now(), updated_at = now(), revision = revision + 1
    WHERE nutritionist_id = NEW.nutritionist_id AND client_id = NEW.client_id AND status = 'pending';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.close_appointment_requests_on_link_end() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_close_appointment_requests_on_link_end ON nutritionist_clients;
CREATE TRIGGER trg_close_appointment_requests_on_link_end AFTER UPDATE OF status ON nutritionist_clients
  FOR EACH ROW EXECUTE FUNCTION public.close_appointment_requests_on_link_end();

-- Horário pedido passou sem resposta: o pedido expira. Roda junto com a expiração das remarcações.
CREATE OR REPLACE FUNCTION public.expire_appointment_requests()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE appointment_requests
  SET status = 'expired', resolution = 'expired', resolved_at = now(), updated_at = now(), revision = revision + 1
  WHERE status = 'pending' AND starts_at <= now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.expire_appointment_requests() FROM public, anon, authenticated;

-- Caminhos que já existiam passam a respeitar a sobreposição e o intervalo ---------------------------

-- Nutricionista agenda ou remarca à mão: mesma assinatura; o intervalo e o fuso vêm da configuração.
CREATE OR REPLACE FUNCTION public.save_appointment(
  p_id uuid, p_client uuid, p_starts_at timestamptz, p_duration_min smallint,
  p_mode text, p_location text, p_notes text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row appointments;
  v_rescheduled boolean := false;
  v_settings availability_settings;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_my_patient(p_client) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF p_starts_at < now() - interval '5 minutes' THEN
    RAISE EXCEPTION 'in_the_past';
  END IF;
  SELECT * INTO v_settings FROM availability_settings WHERE nutritionist_id = auth.uid();

  BEGIN
    IF p_id IS NULL THEN
      INSERT INTO appointments (nutritionist_id, client_id, starts_at, duration_min, buffer_min, timezone, mode, location, notes)
      VALUES (auth.uid(), p_client, p_starts_at, coalesce(p_duration_min, 60), coalesce(v_settings.buffer_min, 0),
              coalesce(v_settings.timezone, 'America/Sao_Paulo'), coalesce(p_mode, 'in_person'),
              left(coalesce(p_location, ''), 300), left(coalesce(p_notes, ''), 1000))
      RETURNING * INTO v_row;
    ELSE
      SELECT * INTO v_row FROM appointments WHERE id = p_id FOR UPDATE;
      IF v_row.id IS NULL OR v_row.nutritionist_id <> auth.uid() OR v_row.client_id <> p_client OR v_row.status <> 'scheduled' THEN
        RAISE EXCEPTION 'not_allowed';
      END IF;
      v_rescheduled := v_row.starts_at <> p_starts_at;
      UPDATE appointments
      SET starts_at = p_starts_at, duration_min = coalesce(p_duration_min, duration_min), mode = coalesce(p_mode, mode),
          location = left(coalesce(p_location, ''), 300), notes = left(coalesce(p_notes, ''), 1000), updated_at = now(),
          -- Nova data: os lembretes valem de novo.
          reminded_day_at = CASE WHEN v_rescheduled THEN NULL ELSE reminded_day_at END,
          reminded_hour_at = CASE WHEN v_rescheduled THEN NULL ELSE reminded_hour_at END
      WHERE id = p_id
      RETURNING * INTO v_row;
    END IF;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'slot_taken';
  END;

  -- Marcada para daqui a menos de 1 dia: o aviso de agendamento já faz o papel do lembrete de 1 dia.
  IF v_row.reminded_day_at IS NULL AND v_row.starts_at <= now() + interval '24 hours' THEN
    UPDATE appointments SET reminded_day_at = now() WHERE id = v_row.id;
  END IF;

  IF p_id IS NULL OR v_rescheduled THEN
    PERFORM public.notify(v_row.client_id, 'appointment_scheduled', v_row.id,
      public.appointment_data(v_row, v_row.nutritionist_id) || jsonb_build_object('rescheduled', v_rescheduled));
  END IF;
  RETURN v_row.id;
END;
$$;

-- Remarcação aceita (AGEN A): o horário combinado também não pode cruzar outra consulta.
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
EXCEPTION WHEN exclusion_violation THEN
  RAISE EXCEPTION 'slot_taken';
END;
$$;
REVOKE ALL ON FUNCTION public.move_appointment(uuid, timestamptz) FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'appointment-request-expiry';
    PERFORM cron.schedule('appointment-request-expiry', '*/10 * * * *', 'SELECT public.expire_appointment_requests()');
  END IF;
END;
$$;
