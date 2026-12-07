/*
  Frente 6, achados menores da revisão (pedido do Pedro em 13/12).

  1. Leitura: o nutricionista lê o pedido de primeira consulta enquanto ele não foi aceito, ou enquanto a pessoa é
     paciente dele. Antes, o pedido aceito (nome e observação) continuava legível depois do fim do vínculo, ao
     contrário do pedido normal.
  2. Limite grátis de pacientes: aceite de primeira consulta e convite tomam a mesma trava por nutricionista antes
     de contar os pacientes ativos. Antes, dois aceites ao mesmo tempo podiam passar juntos do limite.
*/

-- 1) Leitura -------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Members read appointment requests" ON appointment_requests;
CREATE POLICY "Members read appointment requests" ON appointment_requests FOR SELECT TO authenticated
  USING (
    (nutritionist_id = auth.uid() AND (
      (first_visit AND status <> 'accepted')
      OR public.is_my_patient(client_id)
    ))
    OR (client_id = auth.uid() AND (first_visit OR public.is_my_nutritionist(nutritionist_id)))
  );

-- 2) Limite grátis com trava ---------------------------------------------------------------------------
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
      -- Mesma trava do convite: dois aceites ao mesmo tempo não passam juntos do limite grátis.
      PERFORM pg_advisory_xact_lock(hashtextextended('patient_limit:' || v_req.nutritionist_id, 0));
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


CREATE OR REPLACE FUNCTION public.redeem_nutritionist_invite(p_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_invite nutritionist_invites;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND user_type = 'Client') THEN
    RAISE EXCEPTION 'only_clients';
  END IF;

  IF (SELECT count(*) FROM invite_redeem_failures
      WHERE user_id = auth.uid() AND created_at > now() - interval '1 hour') >= 10 THEN
    RAISE EXCEPTION 'too_many_attempts';
  END IF;

  SELECT * INTO v_invite
  FROM nutritionist_invites
  WHERE code = upper(trim(p_code))
  FOR UPDATE;

  IF v_invite.code IS NULL OR v_invite.used_at IS NOT NULL OR v_invite.expires_at < now() THEN
    -- Sem exceção: ela desfaria este registro. NULL = código inválido, expirado ou já usado.
    INSERT INTO invite_redeem_failures (user_id) VALUES (auth.uid());
    DELETE FROM invite_redeem_failures WHERE created_at < now() - interval '1 day';
    RETURN NULL;
  END IF;

  -- Trava do limite grátis por nutricionista (a mesma do aceite de primeira consulta): dois aceites ao
  -- mesmo tempo não passam juntos de free_patient_limit().
  PERFORM pg_advisory_xact_lock(hashtextextended('patient_limit:' || v_invite.nutritionist_id, 0));

  -- Já é paciente ativo: não conta de novo no limite.
  IF NOT EXISTS (SELECT 1 FROM nutritionist_clients
                 WHERE nutritionist_id = v_invite.nutritionist_id AND client_id = auth.uid() AND status = 'active')
     AND public.patient_limit_reached(v_invite.nutritionist_id) THEN
    RAISE EXCEPTION 'patient_limit';
  END IF;

  INSERT INTO nutritionist_clients (nutritionist_id, client_id, status, consent_at)
  VALUES (v_invite.nutritionist_id, auth.uid(), 'active', now())
  ON CONFLICT (nutritionist_id, client_id)
  DO UPDATE SET status = 'active', ended_at = NULL, consent_at = now();

  UPDATE nutritionist_invites
  SET used_by = auth.uid(), used_at = now()
  WHERE code = v_invite.code;

  RETURN v_invite.nutritionist_id;
END;
$$;

