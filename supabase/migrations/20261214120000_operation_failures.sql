/*
  Onde os usuários travam (docs/superpowers/specs/2026-12-07-onde-travam-design.md).

  O app anota no navegador toda chamada ao servidor que falha (src/lib/failure-log.ts) e envia em lote por
  log_operation_failures. Só campos de lista fechada: tela sem ids, operação, tipo, status, papel e quantas vezes.
  Nenhum texto de erro, nome, valor ou id. A função confere cada campo (inválido é descartado em silêncio), limita o
  volume e nunca levanta erro: o registro não pode atrapalhar o app. Só o administrador lê, agregado, sem
  demonstração, sem administradores e sem user_id. Linhas com mais de 90 dias são apagadas todo dia.
*/

CREATE TABLE IF NOT EXISTS operation_failures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE SET NULL,
  role text NOT NULL CHECK (role IN ('client', 'nutritionist', 'visitor')),
  screen text NOT NULL CHECK (char_length(screen) <= 100),
  operation text NOT NULL CHECK (char_length(operation) <= 80),
  kind text NOT NULL CHECK (char_length(kind) <= 40),
  status smallint CHECK (status IS NULL OR status BETWEEN 100 AND 599),
  count int NOT NULL CHECK (count BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_operation_failures_created ON operation_failures(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operation_failures_user_created ON operation_failures(user_id, created_at DESC);

-- Sem políticas: ninguém lê nem grava direto, só pelas funções abaixo.
ALTER TABLE operation_failures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE operation_failures FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_operation_failures(p_events jsonb)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room int;
  v_written int := 0;
  e jsonb;
BEGIN
  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RETURN 0;
  END IF;

  -- Demonstração e administrador ficam fora já na gravação: a demo é apagada em 24 h e as linhas dela
  -- (user_id vira NULL) passariam a contar como visitante.
  IF v_uid IS NOT NULL AND (
    EXISTS (SELECT 1 FROM profiles WHERE id = v_uid AND is_demo)
    OR EXISTS (SELECT 1 FROM app_admins WHERE user_id = v_uid)
  ) THEN
    RETURN 0;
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
    CONTINUE WHEN NOT coalesce(e->>'kind' ~ '^[a-z0-9_]{1,40}$', false);
    CONTINUE WHEN NOT coalesce(e->>'role' IN ('client', 'nutritionist', 'visitor'), false);
    CONTINUE WHEN NOT coalesce(e->>'count' ~ '^[0-9]{1,3}$', false) OR (e->>'count')::int NOT BETWEEN 1 AND 100;
    CONTINUE WHEN e ? 'status' AND jsonb_typeof(e->'status') <> 'null'
      AND NOT (coalesce(e->>'status' ~ '^[0-9]{3}$', false) AND (e->>'status')::int BETWEEN 100 AND 599);

    INSERT INTO operation_failures (user_id, role, screen, operation, kind, status, count)
    VALUES (
      v_uid, e->>'role', e->>'screen', e->>'operation', e->>'kind',
      CASE WHEN jsonb_typeof(e->'status') = 'number' THEN (e->>'status')::smallint END,
      (e->>'count')::int
    );
    v_written := v_written + 1;
  END LOOP;
  RETURN v_written;
EXCEPTION WHEN OTHERS THEN
  -- O registro nunca devolve erro ao app.
  RETURN 0;
END;
$$;

REVOKE ALL ON FUNCTION public.log_operation_failures(jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.log_operation_failures(jsonb) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_operation_failures(p_days int)
RETURNS TABLE (screen text, operation text, kind text, failures bigint, people bigint, last_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public.assert_admin();
  IF p_days IS NULL OR p_days NOT IN (7, 30) THEN
    RAISE EXCEPTION 'invalid_period';
  END IF;
  RETURN QUERY
  SELECT f.screen, f.operation, f.kind, sum(f.count)::bigint, count(DISTINCT f.user_id)::bigint, max(f.created_at)
  FROM operation_failures f
  LEFT JOIN profiles p ON p.id = f.user_id
  WHERE f.created_at > now() - make_interval(days => p_days)
    AND NOT coalesce(p.is_demo, false)
    AND (f.user_id IS NULL OR NOT EXISTS (SELECT 1 FROM app_admins a WHERE a.user_id = f.user_id))
  GROUP BY f.screen, f.operation, f.kind
  ORDER BY 5 DESC, 4 DESC
  LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_operation_failures(int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_operation_failures(int) TO authenticated;

CREATE OR REPLACE FUNCTION public.cleanup_operation_failures()
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  DELETE FROM operation_failures WHERE created_at < now() - interval '90 days';
$$;
REVOKE ALL ON FUNCTION public.cleanup_operation_failures() FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'operation-failures-cleanup';
    PERFORM cron.schedule('operation-failures-cleanup', '0 4 * * *', 'SELECT public.cleanup_operation_failures()');
  END IF;
END;
$$;
