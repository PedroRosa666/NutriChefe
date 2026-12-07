/*
  Onde travam: menores da revisão final (14/12) e search_path com pg_temp.

  1. log_operation_failures valida cada evento sem depender da ordem de avaliação do Postgres (um count
     forjado como "1.5" caía no EXCEPTION geral e zerava o lote inteiro) e grava cada linha no seu próprio bloco
     (uma linha ruim não leva as outras). Conta logada que ainda não tem perfil (logo depois do cadastro) grava
     como visitante, em vez de perder o lote pela chave estrangeira. Operação com formato de uuid é recusada
     (seria um id, não um nome).
  2. Funções SECURITY DEFINER do schema public que fixavam search_path = public passam a ter pg_temp no fim:
     sem pg_temp na lista, o Postgres procura tabelas temporárias da sessão antes de public (recomendação da
     documentação do Postgres). Hoje não é explorável pela API (PostgREST não cria tabela temporária); é
     endurecimento.
*/

CREATE OR REPLACE FUNCTION public.log_operation_failures(p_events jsonb)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room int;
  v_written int := 0;
  v_count int;
  v_status smallint;
  e jsonb;
BEGIN
  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RETURN 0;
  END IF;

  -- Demonstração e administrador ficam fora já na gravação (a demo é apagada em 24 h).
  IF v_uid IS NOT NULL AND (
    EXISTS (SELECT 1 FROM profiles WHERE id = v_uid AND is_demo)
    OR EXISTS (SELECT 1 FROM app_admins WHERE user_id = v_uid)
  ) THEN
    RETURN 0;
  END IF;

  -- Sem perfil ainda (logo depois do cadastro): grava como visitante.
  IF v_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_uid) THEN
    v_uid := NULL;
  END IF;

  -- Teto por hora: 200 linhas por pessoa; sem sessão, 2000 no total.
  IF v_uid IS NULL THEN
    v_room := 2000 - (SELECT count(*) FROM operation_failures WHERE user_id IS NULL AND created_at > now() - interval '1 hour');
  ELSE
    v_room := 200 - (SELECT count(*) FROM operation_failures WHERE user_id = v_uid AND created_at > now() - interval '1 hour');
  END IF;

  FOR e IN SELECT value FROM jsonb_array_elements(p_events) WITH ORDINALITY AS x(value, n) WHERE n <= 50 LOOP
    EXIT WHEN v_written >= v_room;
    CONTINUE WHEN jsonb_typeof(e) <> 'object';
    CONTINUE WHEN NOT coalesce(e->>'screen' ~ '^/[A-Za-z0-9/:_.?=&-]{0,99}$', false);
    CONTINUE WHEN NOT coalesce(e->>'operation' ~ '^((rpc|fn|storage|auth):[a-z0-9_-]{1,60}|(get|post|patch|delete) [a-z0-9_]{1,60})$', false);
    CONTINUE WHEN coalesce(e->>'operation' ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', false);
    CONTINUE WHEN NOT coalesce(e->>'kind' ~ '^[a-z0-9_]{1,40}$', false);
    CONTINUE WHEN NOT coalesce(e->>'role' IN ('client', 'nutritionist', 'visitor'), false);

    -- Converte só depois de conferir o formato (CASE garante a ordem; OR não garante).
    v_count := CASE WHEN coalesce(e->>'count' ~ '^[0-9]{1,3}$', false) THEN (e->>'count')::int END;
    CONTINUE WHEN v_count IS NULL OR v_count NOT BETWEEN 1 AND 100;
    v_status := NULL;
    IF e ? 'status' AND jsonb_typeof(e->'status') <> 'null' THEN
      v_status := CASE WHEN coalesce(e->>'status' ~ '^[0-9]{3}$', false) THEN (e->>'status')::smallint END;
      CONTINUE WHEN v_status IS NULL OR v_status NOT BETWEEN 100 AND 599;
    END IF;

    BEGIN
      INSERT INTO operation_failures (user_id, role, screen, operation, kind, status, count)
      VALUES (v_uid, e->>'role', e->>'screen', e->>'operation', e->>'kind', v_status, v_count);
      v_written := v_written + 1;
    EXCEPTION WHEN OTHERS THEN
      -- Linha recusada pelo banco: só ela fica de fora.
      NULL;
    END;
  END LOOP;
  RETURN v_written;
EXCEPTION WHEN OTHERS THEN
  -- O registro nunca devolve erro ao app.
  RETURN v_written;
END;
$$;

REVOKE ALL ON FUNCTION public.log_operation_failures(jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.log_operation_failures(jsonb) TO anon, authenticated;

-- pg_temp no fim do search_path de toda função SECURITY DEFINER de public que fixava só "public".
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND pg_get_userbyid(p.proowner) = current_user
      AND p.proconfig IS NOT NULL
      AND 'search_path=public' = ANY (p.proconfig)
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', f.sig);
  END LOOP;
END;
$$;
