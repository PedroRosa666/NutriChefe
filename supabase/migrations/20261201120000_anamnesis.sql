/*
  # ANA: anamnese estruturada (plano de implementação, seção 7)

  - anamnesis_forms: versões do formulário. Cada pergunta tem chave estável, seção, tipo (texto ou
    escolha) e opções. Os textos ficam no app (src/lib/i18n), pela chave. Mudar perguntas já usadas =
    versão nova; a v1 nunca muda.
  - anamnesis_responses: uma por paciente e nutricionista, criada quando o paciente aceita o convite.
    answers = o último envio (o que o nutricionista vê). Estados: draft (nunca enviada), submitted
    (enviada), reviewed (revisada). revision sobe a cada gravação (rascunho ou envio) e serve para
    detectar outra aba; reviewed_revision diz qual envio foi revisado ("atualizada após revisão").
  - anamnesis_drafts: o rascunho em andamento. Só o paciente lê: o nutricionista nunca vê resposta
    que não foi enviada.
  - anamnesis_versions: cópia fixa de cada envio (histórico das respostas).
  - anamnesis_notes: observação interna do nutricionista. O paciente nunca lê (outra tabela, outra
    política).
  - Resposta: {"chave": {"state": "answered"|"not_informed"|"not_applicable", "value": "..."}}.
    Chave ausente = não informado. O servidor recusa chave, estado, opção ou tamanho fora do formulário.
  - Acesso: o paciente lê as próprias respostas sempre (inclusive depois de encerrar o vínculo); o
    nutricionista só com vínculo ativo (is_my_patient). Gravar só pelas funções.
  - Alergias, peso e altura continuam só no perfil de saúde (a tela da anamnese mostra e leva até lá).
*/

-- Formulário ---------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS anamnesis_forms (
  version int PRIMARY KEY,
  questions jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE anamnesis_forms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON anamnesis_forms FROM anon, authenticated;
GRANT SELECT ON anamnesis_forms TO authenticated;
DROP POLICY IF EXISTS "Anyone signed in reads forms" ON anamnesis_forms;
CREATE POLICY "Anyone signed in reads forms" ON anamnesis_forms FOR SELECT TO authenticated USING (true);

-- v1 (mesma lista de src/lib/anamnesis-form.ts; o teste confere as duas).
INSERT INTO anamnesis_forms (version, questions) VALUES (1, '[
  {"key": "meals_per_day", "section": "routine", "type": "choice", "options": ["1_2", "3", "4", "5", "6_plus"]},
  {"key": "meal_times", "section": "routine", "type": "text"},
  {"key": "eats_out", "section": "routine", "type": "choice", "options": ["rarely", "sometimes", "often"]},
  {"key": "water_intake", "section": "routine", "type": "choice", "options": ["lt_1l", "1_2l", "gt_2l"]},
  {"key": "who_cooks", "section": "routine", "type": "text"},
  {"key": "activity_frequency", "section": "activity", "type": "choice", "options": ["none", "1_2", "3_4", "5_plus"]},
  {"key": "activity_type", "section": "activity", "type": "text"},
  {"key": "training_time", "section": "activity", "type": "text"},
  {"key": "sleep_hours", "section": "sleep", "type": "choice", "options": ["lt_5", "5_6", "7_8", "gt_8"]},
  {"key": "sleep_quality", "section": "sleep", "type": "choice", "options": ["good", "fair", "poor"]},
  {"key": "hunger", "section": "difficulties", "type": "choice", "options": ["low", "normal", "high"]},
  {"key": "cravings", "section": "difficulties", "type": "text"},
  {"key": "difficulties", "section": "difficulties", "type": "text"},
  {"key": "conditions", "section": "health", "type": "text"},
  {"key": "medications", "section": "health", "type": "text"},
  {"key": "supplements", "section": "health", "type": "text"},
  {"key": "bowel", "section": "health", "type": "choice", "options": ["regular", "constipation", "diarrhea", "varies"]},
  {"key": "reported_restrictions", "section": "health", "type": "text"},
  {"key": "previous_diets", "section": "history", "type": "text"},
  {"key": "weight_history", "section": "history", "type": "text"},
  {"key": "expectations", "section": "history", "type": "text"}
]'::jsonb)
ON CONFLICT (version) DO NOTHING;

-- Respostas ---------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS anamnesis_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  form_version int NOT NULL REFERENCES anamnesis_forms(version),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'reviewed')),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  revision int NOT NULL DEFAULT 1,
  submitted_revision int,
  submitted_at timestamptz,
  reviewed_revision int,
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, nutritionist_id)
);
CREATE INDEX IF NOT EXISTS idx_anamnesis_responses_nutritionist ON anamnesis_responses(nutritionist_id, status);

CREATE TABLE IF NOT EXISTS anamnesis_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  response_id uuid NOT NULL REFERENCES anamnesis_responses(id) ON DELETE CASCADE,
  revision int NOT NULL,
  form_version int NOT NULL REFERENCES anamnesis_forms(version),
  answers jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (response_id, revision)
);

CREATE TABLE IF NOT EXISTS anamnesis_drafts (
  response_id uuid PRIMARY KEY REFERENCES anamnesis_responses(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  answers jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS anamnesis_notes (
  response_id uuid PRIMARY KEY REFERENCES anamnesis_responses(id) ON DELETE CASCADE,
  nutritionist_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 4000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE anamnesis_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE anamnesis_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE anamnesis_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE anamnesis_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON anamnesis_responses, anamnesis_versions, anamnesis_notes, anamnesis_drafts FROM anon, authenticated;
GRANT SELECT ON anamnesis_responses, anamnesis_versions, anamnesis_notes, anamnesis_drafts TO authenticated;

DROP POLICY IF EXISTS "Patient reads own anamnesis draft" ON anamnesis_drafts;
CREATE POLICY "Patient reads own anamnesis draft" ON anamnesis_drafts FOR SELECT TO authenticated
  USING (client_id = auth.uid());

DROP POLICY IF EXISTS "Patient or linked nutritionist reads anamnesis" ON anamnesis_responses;
CREATE POLICY "Patient or linked nutritionist reads anamnesis" ON anamnesis_responses FOR SELECT TO authenticated
  USING (client_id = auth.uid() OR (nutritionist_id = auth.uid() AND public.is_my_patient(client_id)));

DROP POLICY IF EXISTS "Patient or linked nutritionist reads anamnesis versions" ON anamnesis_versions;
CREATE POLICY "Patient or linked nutritionist reads anamnesis versions" ON anamnesis_versions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM anamnesis_responses r WHERE r.id = response_id
    AND (r.client_id = auth.uid() OR (r.nutritionist_id = auth.uid() AND public.is_my_patient(r.client_id)))));

DROP POLICY IF EXISTS "Linked nutritionist reads own notes" ON anamnesis_notes;
CREATE POLICY "Linked nutritionist reads own notes" ON anamnesis_notes FOR SELECT TO authenticated
  USING (nutritionist_id = auth.uid() AND EXISTS (SELECT 1 FROM anamnesis_responses r WHERE r.id = response_id
    AND r.nutritionist_id = auth.uid() AND public.is_my_patient(r.client_id)));

-- Avisos novos: anamnese enviada (para o nutricionista) e revisada (para o paciente).
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'swap_requested', 'swap_answered', 'patient_joined', 'link_ended', 'plan_updated', 'goals_updated', 'message',
  'appointment_scheduled', 'appointment_canceled', 'appointment_reminder',
  'verification_requested', 'verification_reviewed', 'announcement', 'plan_item_removed',
  'anamnesis_submitted', 'anamnesis_reviewed'
));

-- Validação ---------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.anamnesis_answers_valid(p_form int, p_answers jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_questions jsonb;
  v_key text;
  v_answer jsonb;
  v_question jsonb;
  v_state text;
BEGIN
  SELECT questions INTO v_questions FROM anamnesis_forms WHERE version = p_form;
  IF v_questions IS NULL OR jsonb_typeof(p_answers) IS DISTINCT FROM 'object' THEN
    RETURN false;
  END IF;
  FOR v_key, v_answer IN SELECT key, value FROM jsonb_each(p_answers) LOOP
    SELECT q INTO v_question FROM jsonb_array_elements(v_questions) q WHERE q ->> 'key' = v_key;
    IF v_question IS NULL OR jsonb_typeof(v_answer) IS DISTINCT FROM 'object' THEN
      RETURN false;
    END IF;
    -- Só "state" e "value".
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_answer) k WHERE k NOT IN ('state', 'value')) THEN
      RETURN false;
    END IF;
    v_state := v_answer ->> 'state';
    IF v_state IN ('not_informed', 'not_applicable') THEN
      IF v_answer ? 'value' THEN
        RETURN false;
      END IF;
    ELSIF v_state = 'answered' THEN
      IF jsonb_typeof(v_answer -> 'value') IS DISTINCT FROM 'string' THEN
        RETURN false;
      END IF;
      IF v_question ->> 'type' = 'choice' THEN
        IF NOT (v_question -> 'options') ? (v_answer ->> 'value') THEN
          RETURN false;
        END IF;
      ELSIF char_length(btrim(v_answer ->> 'value')) NOT BETWEEN 1 AND 1000 THEN
        RETURN false;
      END IF;
    ELSE
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

-- Criada quando o vínculo fica ativo ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_anamnesis_on_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'active' THEN
    INSERT INTO anamnesis_responses (client_id, nutritionist_id, form_version)
    VALUES (NEW.client_id, NEW.nutritionist_id, (SELECT max(version) FROM anamnesis_forms))
    ON CONFLICT (client_id, nutritionist_id) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.create_anamnesis_on_link() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS trg_create_anamnesis_on_link ON nutritionist_clients;
CREATE TRIGGER trg_create_anamnesis_on_link
  AFTER INSERT OR UPDATE OF status ON nutritionist_clients
  FOR EACH ROW EXECUTE FUNCTION public.create_anamnesis_on_link();

-- Vínculos ativos que já existiam.
INSERT INTO anamnesis_responses (client_id, nutritionist_id, form_version)
SELECT client_id, nutritionist_id, 1 FROM nutritionist_clients WHERE status = 'active'
ON CONFLICT (client_id, nutritionist_id) DO NOTHING;

-- Paciente: salvar e enviar -----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_anamnesis(p_response uuid, p_answers jsonb, p_expected_revision int, p_submit boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row anamnesis_responses;
  v_revision int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_row FROM anamnesis_responses WHERE id = p_response FOR UPDATE;
  IF NOT FOUND OR v_row.client_id <> auth.uid() THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF NOT public.anamnesis_answers_valid(v_row.form_version, p_answers) THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  -- Rascunho: fica em anamnesis_drafts (o nutricionista não lê). O envio anterior continua valendo.
  IF NOT p_submit THEN
    IF p_answers = coalesce((SELECT answers FROM anamnesis_drafts WHERE response_id = p_response), v_row.answers) THEN
      RETURN jsonb_build_object('revision', v_row.revision, 'status', v_row.status);
    END IF;
    v_revision := v_row.revision + 1;
    INSERT INTO anamnesis_drafts (response_id, client_id, answers, updated_at)
    VALUES (p_response, v_row.client_id, p_answers, now())
    ON CONFLICT (response_id) DO UPDATE SET answers = EXCLUDED.answers, updated_at = EXCLUDED.updated_at;
    UPDATE anamnesis_responses SET revision = v_revision, updated_at = now() WHERE id = p_response;
    RETURN jsonb_build_object('revision', v_revision, 'status', v_row.status);
  END IF;

  -- Enviar de novo exatamente o que já está enviado: nada a fazer (sem versão nem aviso repetidos).
  IF v_row.status <> 'draft' AND v_row.answers = p_answers THEN
    DELETE FROM anamnesis_drafts WHERE response_id = p_response;
    RETURN jsonb_build_object('revision', v_row.revision, 'status', v_row.status);
  END IF;

  v_revision := v_row.revision + 1;
  UPDATE anamnesis_responses SET
    answers = p_answers,
    revision = v_revision,
    status = 'submitted',
    submitted_revision = v_revision,
    submitted_at = now(),
    updated_at = now()
  WHERE id = p_response;
  DELETE FROM anamnesis_drafts WHERE response_id = p_response;

  IF p_submit THEN
    INSERT INTO anamnesis_versions (response_id, revision, form_version, answers)
    VALUES (p_response, v_revision, v_row.form_version, p_answers);
    -- Aviso só para nutricionista com vínculo ativo; sem texto das respostas.
    IF EXISTS (SELECT 1 FROM nutritionist_clients WHERE nutritionist_id = v_row.nutritionist_id
               AND client_id = v_row.client_id AND status = 'active') THEN
      PERFORM public.notify(v_row.nutritionist_id, 'anamnesis_submitted', p_response, jsonb_build_object(
        'name', (SELECT full_name FROM profiles WHERE id = v_row.client_id), 'client_id', v_row.client_id));
    END IF;
  END IF;

  RETURN jsonb_build_object('revision', v_revision, 'status', 'submitted');
END;
$$;
REVOKE ALL ON FUNCTION public.save_anamnesis(uuid, jsonb, int, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_anamnesis(uuid, jsonb, int, boolean) TO authenticated;

-- Nutricionista: revisar e anotar -----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.review_anamnesis(p_response uuid, p_expected_revision int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row anamnesis_responses;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_row FROM anamnesis_responses WHERE id = p_response FOR UPDATE;
  IF NOT FOUND OR v_row.nutritionist_id <> auth.uid() OR NOT public.is_my_patient(v_row.client_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  -- Revisa a versão que está na tela; se o paciente mudou depois, a tela precisa recarregar.
  IF v_row.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'version_conflict';
  END IF;
  IF v_row.status <> 'submitted' THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;

  UPDATE anamnesis_responses SET
    status = 'reviewed', reviewed_revision = v_row.revision, reviewed_at = now(), reviewed_by = auth.uid(), updated_at = now()
  WHERE id = p_response;
  PERFORM public.notify(v_row.client_id, 'anamnesis_reviewed', p_response, jsonb_build_object(
    'name', (SELECT full_name FROM profiles WHERE id = v_row.nutritionist_id)));
  RETURN jsonb_build_object('revision', v_row.revision, 'status', 'reviewed');
END;
$$;
REVOKE ALL ON FUNCTION public.review_anamnesis(uuid, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.review_anamnesis(uuid, int) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_anamnesis_note(p_response uuid, p_body text)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row anamnesis_responses;
  v_at timestamptz := now();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  SELECT * INTO v_row FROM anamnesis_responses WHERE id = p_response;
  IF NOT FOUND OR v_row.nutritionist_id <> auth.uid() OR NOT public.is_my_patient(v_row.client_id) THEN
    RAISE EXCEPTION 'not_allowed';
  END IF;
  IF char_length(coalesce(p_body, '')) > 4000 THEN
    RAISE EXCEPTION 'validation_failed';
  END IF;
  INSERT INTO anamnesis_notes (response_id, nutritionist_id, body, updated_at)
  VALUES (p_response, auth.uid(), coalesce(p_body, ''), v_at)
  ON CONFLICT (response_id) DO UPDATE SET body = EXCLUDED.body, updated_at = v_at;
  RETURN v_at;
END;
$$;
REVOKE ALL ON FUNCTION public.save_anamnesis_note(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_anamnesis_note(uuid, text) TO authenticated;
