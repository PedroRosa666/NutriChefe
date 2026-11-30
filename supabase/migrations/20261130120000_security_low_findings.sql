/*
  # Achados baixos da auditoria de 12/11

  1. Convite de nutricionista: no máximo 10 códigos errados por paciente por hora. Código errado
     deixa de ser exceção e passa a devolver NULL, porque a exceção desfaria o registro da tentativa
     (contrato 7: o app trata NULL como "código inválido").
  2. Nome de nutricionista com CRN aprovado só muda pelo administrador: o selo de verificado vale
     para o nome conferido nos documentos.
  3. Buckets públicos `avatars` e `recipe-images`: a foto continua abrindo pelo link público, mas
     ninguém lista as pastas dos outros (cada um lista só a própria). As políticas de envio do
     `recipe-images` tinham sumido do banco; voltam aqui (só na própria pasta).
  4. `client_errors`: teto por hora (200 sem login, 30 por usuário) e mensagem repetida em 10 minutos
     é descartada, para ninguém encher a tabela variando o navegador. O limite antigo (por navegador,
     com exceção) sai.
*/

-- 1. Convites ------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS invite_redeem_failures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invite_redeem_failures_user ON invite_redeem_failures(user_id, created_at DESC);
ALTER TABLE invite_redeem_failures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON invite_redeem_failures FROM anon, authenticated;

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

-- 2. Nome com CRN aprovado ------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.lock_verified_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- auth.uid() nulo: service role, migrations e funções do servidor (ficam livres).
  IF auth.uid() IS NOT NULL
     AND OLD.crn_status = 'approved'
     AND NEW.full_name IS DISTINCT FROM OLD.full_name
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'name_locked';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_verified_name() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS trg_lock_verified_name ON profiles;
CREATE TRIGGER trg_lock_verified_name
  BEFORE UPDATE OF full_name ON profiles
  FOR EACH ROW EXECUTE FUNCTION public.lock_verified_name();

-- 3. Buckets públicos sem listagem ----------------------------------------------------------------

DO $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RETURN; -- banco de teste (sem Storage)
  END IF;

  DROP POLICY IF EXISTS "Anyone can view avatars" ON storage.objects;
  DROP POLICY IF EXISTS "Anyone can view recipe images" ON storage.objects;
  DROP POLICY IF EXISTS "Users list their own public files" ON storage.objects;
  -- O link público (/object/public/...) não passa por estas políticas; esta só vale para listar e
  -- para o upsert do avatar, sempre na própria pasta.
  CREATE POLICY "Users list their own public files"
    ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id IN ('avatars', 'recipe-images') AND (storage.foldername(name))[1] = auth.uid()::text);

  DROP POLICY IF EXISTS "Users can upload their own recipe images" ON storage.objects;
  DROP POLICY IF EXISTS "Users can update their own recipe images" ON storage.objects;
  DROP POLICY IF EXISTS "Users can delete their own recipe images" ON storage.objects;
  CREATE POLICY "Users can upload their own recipe images"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'recipe-images' AND (storage.foldername(name))[1] = auth.uid()::text);
  CREATE POLICY "Users can update their own recipe images"
    ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'recipe-images' AND (storage.foldername(name))[1] = auth.uid()::text)
    WITH CHECK (bucket_id = 'recipe-images' AND (storage.foldername(name))[1] = auth.uid()::text);
  CREATE POLICY "Users can delete their own recipe images"
    ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'recipe-images' AND (storage.foldername(name))[1] = auth.uid()::text);
END;
$$;

-- 4. client_errors com teto ----------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_client_errors_user_created ON client_errors(user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.client_errors_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cap int := 30;
BEGIN
  IF NEW.user_id IS NULL THEN
    v_cap := 200;
  END IF;
  -- RETURN NULL descarta a linha em silêncio: o app nunca recebe erro por causa do registro.
  IF (SELECT count(*) FROM client_errors
      WHERE user_id IS NOT DISTINCT FROM NEW.user_id AND created_at > now() - interval '1 hour') >= v_cap THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM client_errors
             WHERE message = NEW.message AND user_id IS NOT DISTINCT FROM NEW.user_id
               AND created_at > now() - interval '10 minutes') THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.client_errors_rate_limit() FROM public, anon, authenticated;

-- Substitui o limite antigo (30 por minuto por navegador), que dava para driblar trocando o user_agent.
DROP TRIGGER IF EXISTS trg_limit_client_errors ON client_errors;
DROP FUNCTION IF EXISTS public.limit_client_errors();

DROP TRIGGER IF EXISTS trg_client_errors_rate_limit ON client_errors;
CREATE TRIGGER trg_client_errors_rate_limit
  BEFORE INSERT ON client_errors
  FOR EACH ROW EXECUTE FUNCTION public.client_errors_rate_limit();

-- Contrato 7: código de convite errado volta NULL em vez de exceção.
CREATE OR REPLACE FUNCTION public.app_min_client()
RETURNS integer
LANGUAGE sql IMMUTABLE
AS $$ SELECT 7 $$;
