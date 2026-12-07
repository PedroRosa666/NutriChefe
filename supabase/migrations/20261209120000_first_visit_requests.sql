/*
  Frente 6: primeira consulta sem vínculo (desenho em docs/superpowers/specs/2026-12-06-primeira-consulta-design.md).

  Hoje só paciente com vínculo ativo pede consulta. Agora um paciente sem vínculo pede a primeira consulta a um
  nutricionista que aparece em Encontrar nutricionistas (CRN aprovado, perfil público, aceitando pacientes novos,
  Premium, pedidos abertos e com horários). O aceite cria o vínculo e a consulta na mesma transação.

  1. appointment_requests ganha first_visit (decidido pelo banco no pedido) e client_name (o nutricionista ainda
     não lê o perfil de quem não é paciente); resolution ganha 'unavailable' (CRN revogado com pedido aberto).
  2. accepts_first_visits(): a regra de quem recebe, num lugar só.
  3. available_slots e request_appointment aceitam paciente sem vínculo; limites contra spam (erro request_limit):
     1 pedido de primeira consulta aberto por paciente, 5 em 7 dias, 7 dias de espera depois de uma recusa do
     mesmo nutricionista (pedido expirado não conta).
  4. first_visit_options(): com quem da página aberta dá para marcar primeira consulta (também para visitante, que
     só vê "Entre para agendar" em quem recebe).
  5. Leitura: o nutricionista lê os pedidos de primeira consulta endereçados a ele; o paciente, os próprios.
  6. Aceite cria/reativa o vínculo (como o convite) e a consulta; CRN revogado encerra os pedidos abertos.
*/

-- 1) Colunas -------------------------------------------------------------------------------------------
ALTER TABLE appointment_requests ADD COLUMN IF NOT EXISTS first_visit boolean NOT NULL DEFAULT false;
ALTER TABLE appointment_requests ADD COLUMN IF NOT EXISTS client_name text NOT NULL DEFAULT '' CHECK (char_length(client_name) <= 200);
UPDATE appointment_requests SET client_name = coalesce(public.profile_name(client_id), '') WHERE client_name = '';

ALTER TABLE appointment_requests DROP CONSTRAINT IF EXISTS appointment_requests_resolution_check;
ALTER TABLE appointment_requests ADD CONSTRAINT appointment_requests_resolution_check
  CHECK (resolution IN ('accepted', 'declined', 'withdrawn', 'link_ended', 'expired', 'unavailable'));

CREATE INDEX IF NOT EXISTS idx_appointment_requests_first_visit
  ON appointment_requests(client_id, created_at DESC) WHERE first_visit;

-- 2) Quem recebe primeira consulta (conta de demonstração nunca alcança conta real: regra de 10/11) ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accepts_first_visits(p_nutritionist uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM profiles p
    JOIN availability_settings s ON s.nutritionist_id = p.id
    WHERE p.id = p_nutritionist
      AND p.user_type = 'Nutritionist'
      AND NOT coalesce(p.is_demo, false)
      AND p.crn_status = 'approved'
      AND coalesce(p.profile_visibility, 'public') = 'public'
      AND coalesce(p.accepting_new_clients, true)
      AND s.accepting_requests
      AND public.has_feature(p.id, 'nutritionist_pro')
      AND EXISTS (SELECT 1 FROM availability_rules r WHERE r.nutritionist_id = p.id)
  );
$$;
REVOKE ALL ON FUNCTION public.accepts_first_visits(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_client(p_user uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  -- Paciente de verdade: a conta de demonstração não pede primeira consulta a nutricionista real.
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = p_user AND user_type = 'Client' AND NOT coalesce(is_demo, false));
$$;
REVOKE ALL ON FUNCTION public.is_client(uuid) FROM public, anon, authenticated;

-- 3) Horários e pedido ---------------------------------------------------------------------------------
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
  ELSIF public.is_my_nutritionist(p_nutritionist)
     OR (public.is_client(auth.uid()) AND public.accepts_first_visits(p_nutritionist)) THEN
    RETURN QUERY SELECT * FROM public.availability_slots_for(p_nutritionist, auth.uid());
  ELSE
    RAISE EXCEPTION 'not_allowed';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.available_slots(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.available_slots(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_appointment(p_nutritionist uuid, p_starts_at timestamptz, p_note text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_settings availability_settings;
  v_first boolean;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  v_first := NOT public.is_my_nutritionist(p_nutritionist);
  IF v_first AND NOT (public.is_client(v_uid) AND public.accepts_first_visits(p_nutritionist)) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF char_length(coalesce(p_note, '')) > 500 OR p_starts_at IS NULL THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  IF v_first THEN
    -- Limites contra spam, contados com o paciente travado (dois pedidos ao mesmo tempo não passam juntos).
    PERFORM pg_advisory_xact_lock(hashtextextended('first_visit:' || v_uid, 0));
    IF EXISTS (SELECT 1 FROM appointment_requests WHERE client_id = v_uid AND first_visit AND status = 'pending') THEN
      RAISE EXCEPTION 'request_limit';
    END IF;
    IF (SELECT count(*) FROM appointment_requests
        WHERE client_id = v_uid AND first_visit AND created_at > now() - interval '7 days') >= 5 THEN
      RAISE EXCEPTION 'request_limit';
    END IF;
    IF EXISTS (SELECT 1 FROM appointment_requests
               WHERE client_id = v_uid AND nutritionist_id = p_nutritionist AND first_visit
                 AND resolution = 'declined' AND resolved_at > now() - interval '7 days') THEN
      RAISE EXCEPTION 'request_limit';
    END IF;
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

  INSERT INTO appointment_requests (nutritionist_id, client_id, starts_at, duration_min, note, first_visit, client_name)
  VALUES (p_nutritionist, v_uid, p_starts_at, v_settings.duration_min, btrim(coalesce(p_note, '')), v_first,
          left(coalesce(public.profile_name(v_uid), ''), 200))
  RETURNING id INTO v_id;

  -- Primeira consulta: sem client_id no aviso (a ficha ainda não abre para o nutricionista).
  PERFORM public.notify(p_nutritionist, 'appointment_requested', v_id,
    CASE WHEN v_first
      THEN jsonb_build_object('name', public.profile_name(v_uid), 'starts_at', p_starts_at, 'first_visit', true)
      ELSE jsonb_build_object('name', public.profile_name(v_uid), 'starts_at', p_starts_at, 'client_id', v_uid)
    END);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.request_appointment(uuid, timestamptz, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.request_appointment(uuid, timestamptz, text) TO authenticated;

-- 4) Com quem dá para marcar primeira consulta (ids da página aberta) ---------------------------------
CREATE OR REPLACE FUNCTION public.first_visit_options(p_nutritionists uuid[])
RETURNS TABLE (nutritionist_id uuid, full_name text, duration_min smallint, mode text, timezone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF coalesce(array_length(p_nutritionists, 1), 0) > 100 THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;
  -- Logado e não paciente (nutricionista, conta de demonstração): nada a oferecer. Visitante vê os elegíveis.
  IF auth.uid() IS NOT NULL AND NOT public.is_client(auth.uid()) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT s.nutritionist_id, public.profile_name(s.nutritionist_id), s.duration_min, s.mode, s.timezone
    FROM availability_settings s
    WHERE s.nutritionist_id = ANY (p_nutritionists)
      AND public.accepts_first_visits(s.nutritionist_id)
      AND (auth.uid() IS NULL OR NOT public.is_my_nutritionist(s.nutritionist_id))
    ORDER BY s.nutritionist_id;
END;
$$;
REVOKE ALL ON FUNCTION public.first_visit_options(uuid[]) FROM public;
GRANT EXECUTE ON FUNCTION public.first_visit_options(uuid[]) TO anon, authenticated;

-- 5) Leitura -------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Members read appointment requests" ON appointment_requests;
CREATE POLICY "Members read appointment requests" ON appointment_requests FOR SELECT TO authenticated
  USING (
    (nutritionist_id = auth.uid() AND (first_visit OR public.is_my_patient(client_id)))
    OR (client_id = auth.uid() AND (first_visit OR public.is_my_nutritionist(nutritionist_id)))
  );

-- 6) Resposta: aceite de primeira consulta cria (ou reativa) o vínculo e a consulta juntos ---------------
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
  -- Pedido normal: só com o paciente ativo. Primeira consulta: o nutricionista do pedido.
  IF NOT FOUND OR v_req.nutritionist_id <> auth.uid()
     OR (NOT v_req.first_visit AND NOT public.is_my_patient(v_req.client_id)) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF v_req.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF v_req.status <> 'pending' OR v_req.starts_at <= now() THEN
    RAISE EXCEPTION 'resource_archived';
  END IF;

  IF p_action = 'accept' THEN
    IF v_req.first_visit AND NOT public.is_my_patient(v_req.client_id) THEN
      -- Sem CRN aprovado não nasce vínculo (regra de 11/11); limite do plano grátis igual ao do convite.
      IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_req.nutritionist_id AND crn_status = 'approved') THEN
        RAISE EXCEPTION 'not_allowed';
      END IF;
      IF public.patient_limit_reached(v_req.nutritionist_id) THEN
        RAISE EXCEPTION 'patient_limit';
      END IF;
    END IF;
    SELECT * INTO v_settings FROM availability_settings WHERE nutritionist_id = v_req.nutritionist_id;
    BEGIN
      IF v_req.first_visit THEN
        INSERT INTO nutritionist_clients (nutritionist_id, client_id, status, consent_at)
        VALUES (v_req.nutritionist_id, v_req.client_id, 'active', now())
        ON CONFLICT (nutritionist_id, client_id)
        DO UPDATE SET status = 'active', ended_at = NULL, consent_at = now();
        -- Quem aceitou foi o próprio nutricionista: o aviso "paciente aceitou seu convite" não faz sentido.
        DELETE FROM notifications
        WHERE user_id = v_req.nutritionist_id AND kind = 'patient_joined' AND ref_id = v_req.client_id AND created_at >= now();
      END IF;
      -- A consulta depois do vínculo, no mesmo bloco: slot_taken desfaz os dois.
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

-- 7) CRN que perde a aprovação também encerra os pedidos de primeira consulta abertos ------------------
CREATE OR REPLACE FUNCTION public.end_links_on_crn_revoked()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  r appointment_requests;
BEGIN
  IF OLD.crn_status = 'approved' AND NEW.crn_status <> 'approved' THEN
    UPDATE nutritionist_clients SET status = 'ended', ended_at = now()
    WHERE nutritionist_id = NEW.id AND status = 'active';
    UPDATE nutritionist_invites SET expires_at = now()
    WHERE nutritionist_id = NEW.id AND used_at IS NULL AND expires_at > now();
    FOR r IN
      UPDATE appointment_requests
      SET status = 'canceled', resolution = 'unavailable', resolved_at = now(), updated_at = now(), revision = revision + 1
      WHERE nutritionist_id = NEW.id AND first_visit AND status = 'pending'
      RETURNING *
    LOOP
      PERFORM public.notify(r.client_id, 'appointment_request_answered', r.id,
        jsonb_build_object('name', public.profile_name(NEW.id), 'starts_at', r.starts_at, 'status', 'unavailable'));
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.end_links_on_crn_revoked() FROM public, anon, authenticated;
