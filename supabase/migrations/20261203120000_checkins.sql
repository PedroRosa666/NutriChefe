/*
  # CHECK: check-ins periódicos do paciente (plano de implementação, seção 9)

  - checkin_schedules: uma programação por acompanhamento (nutricionista + paciente): periodicidade
    (semanal, quinzenal, mensal), perguntas habilitadas, fuso do paciente e início do próximo período.
    Ligar exige Premium Nutricionista (recurso nutritionist_pro); desligar, não.
  - checkin_occurrences: uma tarefa por programação e período (UNIQUE): o job repetido ou simultâneo
    não cria duas. Guarda as perguntas daquele período (versão), o último envio, leitura e revisão.
    Estados: available, submitted, reviewed, expired, canceled. O rascunho fica em checkin_drafts
    (só o paciente lê); para o paciente, "rascunho" = tarefa disponível com rascunho salvo.
  - Prazo de resposta: até o fim do período, mais 1 dia de tolerância (data civil no fuso do paciente).
    Depois disso a tarefa disponível vira expired. Não responder não é marcado como nada além disso.
  - Envio repetido com as mesmas respostas não faz nada (envio que deu timeout pode ser repetido).
    Corrigir um envio cria versão nova (checkin_versions) e volta para submitted: se já tinha sido
    revisado, a tela mostra "Atualizado após revisão" (reviewed_revision < revision).
  - Peso dentro do check-in grava em weight_logs e no perfil de saúde, a mesma série do perfil.
  - Fim do vínculo: programação desligada e tarefas disponíveis canceladas. Lembrete só para tarefa
    disponível com vínculo ativo: um aviso ao abrir e um lembrete no último dia, nunca com texto livre.
  - care_events: check-in enviado e revisado (só datas do período, sem as respostas).
*/

-- Perguntas (conjunto inicial; o mesmo de src/lib/checkin-questions.ts) -----------------------------

CREATE OR REPLACE FUNCTION public.checkin_question_type(p_key text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
  SELECT CASE p_key
    WHEN 'adherence' THEN 'scale'
    WHEN 'hunger' THEN 'scale'
    WHEN 'energy' THEN 'scale'
    WHEN 'routine' THEN 'text'
    WHEN 'difficulties' THEN 'text'
    WHEN 'wins' THEN 'text'
    WHEN 'weight' THEN 'weight'
  END;
$$;

CREATE OR REPLACE FUNCTION public.checkin_answers_valid(p_questions text[], p_answers jsonb)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = public
AS $$
DECLARE
  v_key text;
  v_value jsonb;
  v_type text;
  v_num numeric;
BEGIN
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' THEN
    RETURN false;
  END IF;
  FOR v_key, v_value IN SELECT key, value FROM jsonb_each(p_answers) LOOP
    IF NOT v_key = ANY (p_questions) THEN
      RETURN false;
    END IF;
    v_type := public.checkin_question_type(v_key);
    IF v_type = 'text' THEN
      IF jsonb_typeof(v_value) IS DISTINCT FROM 'string' OR char_length(btrim(v_value #>> '{}')) NOT BETWEEN 1 AND 1000 THEN
        RETURN false;
      END IF;
    ELSIF v_type IN ('scale', 'weight') THEN
      IF jsonb_typeof(v_value) IS DISTINCT FROM 'number' THEN
        RETURN false;
      END IF;
      v_num := (v_value #>> '{}')::numeric;
      IF v_type = 'scale' AND (v_num NOT BETWEEN 1 AND 5 OR v_num <> trunc(v_num)) THEN
        RETURN false;
      END IF;
      IF v_type = 'weight' AND v_num NOT BETWEEN 20 AND 400 THEN
        RETURN false;
      END IF;
    ELSE
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkin_questions_valid(p_questions text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
  SELECT p_questions IS NOT NULL
     AND cardinality(p_questions) BETWEEN 1 AND 7
     AND (SELECT count(DISTINCT q) FROM unnest(p_questions) q) = cardinality(p_questions)
     AND NOT EXISTS (SELECT 1 FROM unnest(p_questions) q WHERE public.checkin_question_type(q) IS NULL);
$$;

-- Tabelas -------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS checkin_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  frequency text NOT NULL CHECK (frequency IN ('weekly', 'biweekly', 'monthly')),
  questions text[] NOT NULL CHECK (public.checkin_questions_valid(questions)),
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  next_period_start date NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, nutritionist_id)
);
CREATE INDEX IF NOT EXISTS idx_checkin_schedules_due ON checkin_schedules(next_period_start) WHERE active;

CREATE TABLE IF NOT EXISTS checkin_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES checkin_schedules(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  questions text[] NOT NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'submitted', 'reviewed', 'expired', 'canceled')),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Quantos envios (0 = nada enviado). É a versão que o nutricionista lê e revisa.
  revision int NOT NULL DEFAULT 0,
  submitted_at timestamptz,
  read_revision int,
  read_at timestamptz,
  reviewed_revision int,
  reviewed_at timestamptz,
  guidance text CHECK (char_length(guidance) <= 2000),
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, period_start)
);
CREATE INDEX IF NOT EXISTS idx_checkin_occurrences_client ON checkin_occurrences(client_id, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_checkin_occurrences_nutritionist ON checkin_occurrences(nutritionist_id, status);

CREATE TABLE IF NOT EXISTS checkin_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurrence_id uuid NOT NULL REFERENCES checkin_occurrences(id) ON DELETE CASCADE,
  revision int NOT NULL,
  answers jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (occurrence_id, revision)
);

CREATE TABLE IF NOT EXISTS checkin_drafts (
  occurrence_id uuid PRIMARY KEY REFERENCES checkin_occurrences(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  answers jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE checkin_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkin_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkin_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE checkin_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON checkin_schedules, checkin_occurrences, checkin_versions, checkin_drafts FROM anon, authenticated;
GRANT SELECT ON checkin_schedules, checkin_occurrences, checkin_versions, checkin_drafts TO authenticated;

DROP POLICY IF EXISTS "Patient or linked nutritionist reads checkin schedule" ON checkin_schedules;
CREATE POLICY "Patient or linked nutritionist reads checkin schedule" ON checkin_schedules FOR SELECT TO authenticated
  USING (client_id = auth.uid() OR (nutritionist_id = auth.uid() AND public.is_my_patient(client_id)));

DROP POLICY IF EXISTS "Patient or linked nutritionist reads checkins" ON checkin_occurrences;
CREATE POLICY "Patient or linked nutritionist reads checkins" ON checkin_occurrences FOR SELECT TO authenticated
  USING (client_id = auth.uid() OR (nutritionist_id = auth.uid() AND public.is_my_patient(client_id)));

DROP POLICY IF EXISTS "Patient or linked nutritionist reads checkin versions" ON checkin_versions;
CREATE POLICY "Patient or linked nutritionist reads checkin versions" ON checkin_versions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM checkin_occurrences o WHERE o.id = occurrence_id
    AND (o.client_id = auth.uid() OR (o.nutritionist_id = auth.uid() AND public.is_my_patient(o.client_id)))));

DROP POLICY IF EXISTS "Patient reads own checkin draft" ON checkin_drafts;
CREATE POLICY "Patient reads own checkin draft" ON checkin_drafts FOR SELECT TO authenticated
  USING (client_id = auth.uid());

-- Avisos e eventos novos ----------------------------------------------------------------------------

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'swap_requested', 'swap_answered', 'patient_joined', 'link_ended', 'plan_updated', 'goals_updated', 'message',
  'appointment_scheduled', 'appointment_canceled', 'appointment_reminder',
  'verification_requested', 'verification_reviewed', 'announcement', 'plan_item_removed',
  'anamnesis_submitted', 'anamnesis_reviewed', 'care_note_shared',
  'checkin_available', 'checkin_reminder', 'checkin_submitted', 'checkin_reviewed'
));

ALTER TABLE care_events DROP CONSTRAINT IF EXISTS care_events_kind_check;
ALTER TABLE care_events ADD CONSTRAINT care_events_kind_check CHECK (kind IN (
  'plan_published', 'goals_changed', 'link_started', 'link_ended',
  'appointment_scheduled', 'appointment_rescheduled', 'appointment_canceled',
  'anamnesis_submitted', 'anamnesis_reviewed',
  'checkin_submitted', 'checkin_reviewed'
));

CREATE OR REPLACE FUNCTION public.event_checkin_changed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_period jsonb := jsonb_build_object('period_start', NEW.period_start, 'period_end', NEW.period_end);
BEGIN
  IF NEW.revision > OLD.revision THEN
    PERFORM public.record_care_event(NEW.client_id, NEW.nutritionist_id, 'checkin_submitted', NEW.id, NEW.revision,
      v_period || jsonb_build_object('updated', NEW.revision > 1), 'checkin:' || NEW.id || ':submitted:' || NEW.revision);
  END IF;
  IF NEW.reviewed_revision IS NOT NULL AND NEW.reviewed_revision IS DISTINCT FROM OLD.reviewed_revision THEN
    PERFORM public.record_care_event(NEW.client_id, NEW.nutritionist_id, 'checkin_reviewed', NEW.id, NEW.reviewed_revision,
      v_period, 'checkin:' || NEW.id || ':reviewed:' || NEW.reviewed_revision);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.event_checkin_changed() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_event_checkin ON checkin_occurrences;
CREATE TRIGGER trg_event_checkin AFTER UPDATE OF revision, reviewed_revision ON checkin_occurrences
  FOR EACH ROW EXECUTE FUNCTION public.event_checkin_changed();

-- Períodos ------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.checkin_next_start(p_start date, p_frequency text)
RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
  SELECT CASE p_frequency
    WHEN 'weekly' THEN p_start + 7
    WHEN 'biweekly' THEN p_start + 14
    ELSE (p_start + interval '1 month')::date
  END;
$$;

CREATE OR REPLACE FUNCTION public.checkin_local_today(p_timezone text)
RETURNS date
LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT (now() AT TIME ZONE p_timezone)::date;
$$;

-- Abre a tarefa do período atual de uma programação (chamada pelo job e ao ligar). Períodos perdidos
-- (Premium vencido, job parado) não viram tarefas atrasadas: abre só o período que contém hoje.
CREATE OR REPLACE FUNCTION public.checkin_open_period(p_schedule uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s checkin_schedules;
  v_today date;
  v_start date;
  v_next date;
  v_id uuid;
BEGIN
  SELECT * INTO s FROM checkin_schedules WHERE id = p_schedule AND active FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM nutritionist_clients WHERE nutritionist_id = s.nutritionist_id
                 AND client_id = s.client_id AND status = 'active') THEN
    UPDATE checkin_schedules SET active = false, updated_at = now() WHERE id = s.id;
    RETURN NULL;
  END IF;
  -- Sem Premium: fica parada até voltar (não perde a programação).
  IF NOT public.has_feature(s.nutritionist_id, 'nutritionist_pro') THEN
    RETURN NULL;
  END IF;
  v_today := public.checkin_local_today(s.timezone);
  IF s.next_period_start > v_today THEN
    RETURN NULL;
  END IF;
  v_start := s.next_period_start;
  LOOP
    v_next := public.checkin_next_start(v_start, s.frequency);
    EXIT WHEN v_next > v_today;
    v_start := v_next;
  END LOOP;

  INSERT INTO checkin_occurrences (schedule_id, client_id, nutritionist_id, period_start, period_end, questions)
  VALUES (s.id, s.client_id, s.nutritionist_id, v_start, v_next - 1, s.questions)
  ON CONFLICT (schedule_id, period_start) DO NOTHING
  RETURNING id INTO v_id;
  UPDATE checkin_schedules SET next_period_start = v_next, updated_at = now() WHERE id = s.id;

  IF v_id IS NOT NULL THEN
    PERFORM public.notify(s.client_id, 'checkin_available', v_id, jsonb_build_object(
      'name', (SELECT full_name FROM profiles WHERE id = s.nutritionist_id), 'period_end', v_next - 1));
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.checkin_open_period(uuid) FROM public, anon, authenticated;

-- Job: abre períodos, expira o que passou do prazo e manda o lembrete do último dia.
CREATE OR REPLACE FUNCTION public.run_checkins()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_row checkin_occurrences;
  v_opened integer := 0;
BEGIN
  FOR v_id IN
    SELECT id FROM checkin_schedules
    WHERE active AND next_period_start <= public.checkin_local_today(timezone)
    FOR UPDATE SKIP LOCKED
  LOOP
    IF public.checkin_open_period(v_id) IS NOT NULL THEN
      v_opened := v_opened + 1;
    END IF;
  END LOOP;

  UPDATE checkin_occurrences o SET status = 'expired', updated_at = now()
  FROM checkin_schedules s
  WHERE s.id = o.schedule_id AND o.status = 'available'
    AND public.checkin_local_today(s.timezone) > o.period_end + 1;

  -- Lembrete: uma vez, no último dia do período, a partir das 9h no fuso do paciente.
  FOR v_row IN
    SELECT o.* FROM checkin_occurrences o
    JOIN checkin_schedules s ON s.id = o.schedule_id
    WHERE o.status = 'available' AND o.reminded_at IS NULL
      AND public.checkin_local_today(s.timezone) >= o.period_end
      AND extract(hour FROM now() AT TIME ZONE s.timezone) >= 9
      AND EXISTS (SELECT 1 FROM nutritionist_clients c WHERE c.nutritionist_id = o.nutritionist_id
                  AND c.client_id = o.client_id AND c.status = 'active')
    FOR UPDATE OF o SKIP LOCKED
  LOOP
    PERFORM public.notify(v_row.client_id, 'checkin_reminder', v_row.id, jsonb_build_object(
      'name', (SELECT full_name FROM profiles WHERE id = v_row.nutritionist_id), 'period_end', v_row.period_end));
    UPDATE checkin_occurrences SET reminded_at = now() WHERE id = v_row.id;
  END LOOP;
  RETURN v_opened;
END;
$$;
REVOKE ALL ON FUNCTION public.run_checkins() FROM public, anon, authenticated;

-- Fim do vínculo: desliga a programação e cancela as tarefas ainda abertas.
CREATE OR REPLACE FUNCTION public.cancel_checkins_on_link_end()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'active' AND NEW.status <> 'active' THEN
    UPDATE checkin_schedules SET active = false, updated_at = now()
    WHERE nutritionist_id = NEW.nutritionist_id AND client_id = NEW.client_id AND active;
    UPDATE checkin_occurrences SET status = 'canceled', updated_at = now()
    WHERE nutritionist_id = NEW.nutritionist_id AND client_id = NEW.client_id AND status = 'available';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_checkins_on_link_end() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_cancel_checkins_on_link_end ON nutritionist_clients;
CREATE TRIGGER trg_cancel_checkins_on_link_end
  AFTER UPDATE OF status ON nutritionist_clients
  FOR EACH ROW EXECUTE FUNCTION public.cancel_checkins_on_link_end();

-- Nutricionista: programar --------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_checkin_schedule(p_client uuid, p_frequency text, p_questions text[], p_active boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old checkin_schedules;
  v_id uuid;
  v_tz text := 'America/Sao_Paulo';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF NOT public.is_my_patient(p_client) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF p_frequency NOT IN ('weekly', 'biweekly', 'monthly') OR NOT public.checkin_questions_valid(p_questions) THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;
  IF p_active AND NOT public.has_feature(auth.uid(), 'nutritionist_pro') THEN
    RAISE EXCEPTION 'premium_required';
  END IF;

  SELECT * INTO v_old FROM checkin_schedules WHERE client_id = p_client AND nutritionist_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO checkin_schedules (client_id, nutritionist_id, frequency, questions, timezone, next_period_start, active)
    VALUES (p_client, auth.uid(), p_frequency, p_questions, v_tz, public.checkin_local_today(v_tz), p_active)
    RETURNING id INTO v_id;
  ELSE
    v_id := v_old.id;
    UPDATE checkin_schedules SET
      frequency = p_frequency,
      questions = p_questions,
      active = p_active,
      -- Religar começa um período novo hoje (o que ficou parado não vira tarefa atrasada).
      next_period_start = CASE WHEN p_active AND NOT v_old.active THEN public.checkin_local_today(v_old.timezone) ELSE next_period_start END,
      updated_at = now()
    WHERE id = v_id;
  END IF;

  IF p_active THEN
    PERFORM public.checkin_open_period(v_id);
  END IF;
  RETURN (SELECT to_jsonb(s) FROM checkin_schedules s WHERE s.id = v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.save_checkin_schedule(uuid, text, text[], boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_checkin_schedule(uuid, text, text[], boolean) TO authenticated;

-- Paciente: rascunho e envio ------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_checkin(p_occurrence uuid, p_answers jsonb, p_expected_revision int, p_submit boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row checkin_occurrences;
  v_tz text;
  v_today date;
  v_revision int;
  v_weight numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_row FROM checkin_occurrences WHERE id = p_occurrence FOR UPDATE;
  IF NOT FOUND OR v_row.client_id <> auth.uid() THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  -- Mesmo envio de novo (resposta que se perdeu no caminho): devolve o que já está gravado.
  IF p_submit AND v_row.status IN ('submitted', 'reviewed') AND v_row.answers = p_answers THEN
    DELETE FROM checkin_drafts WHERE occurrence_id = p_occurrence;
    RETURN jsonb_build_object('revision', v_row.revision, 'status', v_row.status);
  END IF;

  SELECT timezone INTO v_tz FROM checkin_schedules WHERE id = v_row.schedule_id;
  v_today := public.checkin_local_today(v_tz);
  IF v_row.status IN ('expired', 'canceled') OR v_today > v_row.period_end + 1
     OR NOT EXISTS (SELECT 1 FROM nutritionist_clients WHERE nutritionist_id = v_row.nutritionist_id
                    AND client_id = v_row.client_id AND status = 'active') THEN
    RAISE EXCEPTION 'resource_archived';
  END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF NOT public.checkin_answers_valid(v_row.questions, p_answers) THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  IF NOT p_submit THEN
    INSERT INTO checkin_drafts (occurrence_id, client_id, answers, updated_at)
    VALUES (p_occurrence, v_row.client_id, p_answers, now())
    ON CONFLICT (occurrence_id) DO UPDATE SET answers = EXCLUDED.answers, updated_at = EXCLUDED.updated_at;
    RETURN jsonb_build_object('revision', v_row.revision, 'status', v_row.status);
  END IF;

  -- Envio parcial vale, mas vazio não.
  IF p_answers = '{}'::jsonb THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  v_revision := v_row.revision + 1;
  UPDATE checkin_occurrences SET
    answers = p_answers, revision = v_revision, status = 'submitted', submitted_at = now(), updated_at = now()
  WHERE id = p_occurrence;
  INSERT INTO checkin_versions (occurrence_id, revision, answers) VALUES (p_occurrence, v_revision, p_answers);
  DELETE FROM checkin_drafts WHERE occurrence_id = p_occurrence;

  -- Peso: a mesma série do perfil (um registro por dia).
  IF p_answers ? 'weight' THEN
    v_weight := round((p_answers ->> 'weight')::numeric, 1);
    INSERT INTO weight_logs (user_id, logged_on, weight_kg) VALUES (v_row.client_id, v_today, v_weight)
    ON CONFLICT (user_id, logged_on) DO UPDATE SET weight_kg = EXCLUDED.weight_kg;
    UPDATE client_health_profiles SET weight_kg = v_weight, updated_at = now() WHERE user_id = v_row.client_id;
  END IF;

  -- Aviso sem texto das respostas.
  PERFORM public.notify(v_row.nutritionist_id, 'checkin_submitted', p_occurrence, jsonb_build_object(
    'name', (SELECT full_name FROM profiles WHERE id = v_row.client_id), 'client_id', v_row.client_id,
    'updated', v_row.revision > 0));
  RETURN jsonb_build_object('revision', v_revision, 'status', 'submitted');
END;
$$;
REVOKE ALL ON FUNCTION public.save_checkin(uuid, jsonb, int, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_checkin(uuid, jsonb, int, boolean) TO authenticated;

-- Nutricionista: lido e revisado ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mark_checkin_read(p_occurrence uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  UPDATE checkin_occurrences SET read_revision = revision, read_at = now()
  WHERE id = p_occurrence AND nutritionist_id = auth.uid() AND public.is_my_patient(client_id)
    AND revision > 0 AND read_revision IS DISTINCT FROM revision;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_checkin_read(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mark_checkin_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_checkin(p_occurrence uuid, p_expected_revision int, p_guidance text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row checkin_occurrences;
  v_guidance text := nullif(btrim(coalesce(p_guidance, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_row FROM checkin_occurrences WHERE id = p_occurrence FOR UPDATE;
  IF NOT FOUND OR v_row.nutritionist_id <> auth.uid() OR NOT public.is_my_patient(v_row.client_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  -- Revisa a versão que está na tela; se o paciente corrigiu depois, a tela recarrega.
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF v_row.status <> 'submitted' OR char_length(coalesce(v_guidance, '')) > 2000 THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  UPDATE checkin_occurrences SET
    status = 'reviewed', reviewed_revision = v_row.revision, reviewed_at = now(),
    read_revision = v_row.revision, read_at = coalesce(read_at, now()),
    guidance = v_guidance, updated_at = now()
  WHERE id = p_occurrence;
  PERFORM public.notify(v_row.client_id, 'checkin_reviewed', p_occurrence, jsonb_build_object(
    'name', (SELECT full_name FROM profiles WHERE id = v_row.nutritionist_id), 'guidance', v_guidance IS NOT NULL));
  RETURN jsonb_build_object('revision', v_row.revision, 'status', 'reviewed');
END;
$$;
REVOKE ALL ON FUNCTION public.review_checkin(uuid, int, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.review_checkin(uuid, int, text) TO authenticated;

-- Job no pg_cron (a cada 15 minutos). Sem pg_cron disponível, pula.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'checkins';
    PERFORM cron.schedule('checkins', '*/15 * * * *', 'SELECT public.run_checkins()');
  END IF;
END;
$$;
