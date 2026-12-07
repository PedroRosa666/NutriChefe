/*
  Funil: premium_new não conta assinatura que nunca se confirmou (revisão de 13/12).

  O stripe-webhook grava como pending o pagamento incompleto, atrasado ou pausado (incomplete, past_due, unpaid,
  paused). Essas linhas não são "assinou o Premium". Se a assinatura se confirmar depois, a mesma linha vira
  active e passa a contar. Limite conhecido: uma assinatura incompleta que expirou vira expired, igual a uma
  assinatura antiga que venceu; as duas continuam contando em premium_new. O resto é igual a
  20261212120000_funnel_premium.sql.
*/

CREATE OR REPLACE FUNCTION public.admin_activation_funnel(p_days int)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_client jsonb;
  v_too_recent int;
  v_nutri jsonb;
  v_premium_new int;
  v_premium_active int;
BEGIN
  PERFORM public.assert_admin();
  IF p_days IS NULL OR p_days NOT IN (30, 90, 365) THEN
    RAISE EXCEPTION 'invalid_period';
  END IF;

  WITH cohort AS (
    SELECT p.id, p.user_type, (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day0,
           (u.email_confirmed_at IS NOT NULL) AS confirmed
    FROM profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.user_type IN ('Client', 'Nutritionist')
      AND NOT coalesce(p.is_demo, false)
      AND NOT EXISTS (SELECT 1 FROM app_admins a WHERE a.user_id = p.id)
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date > v_today - p_days
  ),
  -- Só os pacientes do período (o CTE é usado duas vezes e seria montado com a base inteira).
  log_days AS (
    SELECT user_id, entry_date AS day FROM nutrition_log_entries
    WHERE user_id IN (SELECT id FROM cohort WHERE user_type = 'Client')
    UNION
    SELECT client_id, check_date FROM meal_plan_checks
    WHERE status IN ('ate', 'other') AND client_id IN (SELECT id FROM cohort WHERE user_type = 'Client')
  ),
  c AS (
    SELECT k.id, k.day0, k.confirmed,
      EXISTS (SELECT 1 FROM client_health_profiles h WHERE h.user_id = k.id
              AND h.weight_kg IS NOT NULL AND h.height_cm IS NOT NULL AND h.birth_date IS NOT NULL) AS health,
      EXISTS (SELECT 1 FROM log_days l WHERE l.user_id = k.id) AS logged,
      (SELECT count(DISTINCT l.day) FROM log_days l
        WHERE l.user_id = k.id AND l.day BETWEEN k.day0 AND k.day0 + 6) >= 3 AS three_days,
      (v_today - k.day0) >= 7 AS old_enough
    FROM cohort k WHERE k.user_type = 'Client'
  ),
  cs AS (
    SELECT
      count(*) AS signed_up,
      count(*) FILTER (WHERE confirmed) AS confirmed,
      count(*) FILTER (WHERE confirmed AND health) AS health_profile,
      count(*) FILTER (WHERE confirmed AND health AND logged) AS first_log,
      count(*) FILTER (WHERE confirmed AND health AND logged AND old_enough AND three_days) AS active,
      count(*) FILTER (WHERE confirmed AND health AND logged AND NOT old_enough) AS too_recent
    FROM c
  )
  SELECT jsonb_build_array(
           jsonb_build_object('key', 'signed_up', 'count', signed_up),
           jsonb_build_object('key', 'confirmed', 'count', confirmed),
           jsonb_build_object('key', 'health_profile', 'count', health_profile),
           jsonb_build_object('key', 'first_log', 'count', first_log),
           jsonb_build_object('key', 'active', 'count', active)),
         too_recent
  INTO v_client, v_too_recent
  FROM cs;

  WITH cohort AS (
    SELECT p.id, (u.email_confirmed_at IS NOT NULL) AS confirmed
    FROM profiles p
    JOIN auth.users u ON u.id = p.id
    WHERE p.user_type = 'Nutritionist'
      AND NOT coalesce(p.is_demo, false)
      AND NOT EXISTS (SELECT 1 FROM app_admins a WHERE a.user_id = p.id)
      AND (p.created_at AT TIME ZONE 'America/Sao_Paulo')::date > v_today - p_days
  ),
  log_days AS (
    SELECT user_id, entry_date AS day FROM nutrition_log_entries
    UNION
    SELECT client_id, check_date FROM meal_plan_checks WHERE status IN ('ate', 'other')
  ),
  -- Primeiro plano publicado por cada nutricionista para cada paciente real.
  first_plans AS (
    SELECT v.published_by AS nutri, v.client_id,
           (min(v.published_at) AT TIME ZONE 'America/Sao_Paulo')::date AS day
    FROM meal_plan_versions v
    JOIN profiles cp ON cp.id = v.client_id AND NOT coalesce(cp.is_demo, false)
    WHERE v.published_by IN (SELECT id FROM cohort)
    GROUP BY v.published_by, v.client_id
  ),
  n AS (
    SELECT k.id, k.confirmed,
      EXISTS (SELECT 1 FROM nutritionist_verifications nv WHERE nv.user_id = k.id) AS crn_sent,
      EXISTS (SELECT 1 FROM nutritionist_verifications nv WHERE nv.user_id = k.id AND nv.status = 'approved') AS crn_ok,
      EXISTS (SELECT 1 FROM nutritionist_clients nc JOIN profiles cp ON cp.id = nc.client_id
              WHERE nc.nutritionist_id = k.id AND NOT coalesce(cp.is_demo, false)) AS patient,
      EXISTS (SELECT 1 FROM first_plans f WHERE f.nutri = k.id) AS planned,
      EXISTS (SELECT 1 FROM first_plans f JOIN log_days l ON l.user_id = f.client_id AND l.day >= f.day
              WHERE f.nutri = k.id) AS used
    FROM cohort k
  ),
  ns AS (
    SELECT
      count(*) AS signed_up,
      count(*) FILTER (WHERE confirmed) AS confirmed,
      count(*) FILTER (WHERE confirmed AND crn_sent) AS crn_sent,
      count(*) FILTER (WHERE confirmed AND crn_sent AND crn_ok) AS crn_approved,
      count(*) FILTER (WHERE confirmed AND crn_sent AND crn_ok AND patient) AS first_patient,
      count(*) FILTER (WHERE confirmed AND crn_sent AND crn_ok AND patient AND planned) AS first_plan,
      count(*) FILTER (WHERE confirmed AND crn_sent AND crn_ok AND patient AND planned AND used) AS active
    FROM n
  )
  SELECT jsonb_build_array(
           jsonb_build_object('key', 'signed_up', 'count', signed_up),
           jsonb_build_object('key', 'confirmed', 'count', confirmed),
           jsonb_build_object('key', 'crn_sent', 'count', crn_sent),
           jsonb_build_object('key', 'crn_approved', 'count', crn_approved),
           jsonb_build_object('key', 'first_patient', 'count', first_patient),
           jsonb_build_object('key', 'first_plan', 'count', first_plan),
           jsonb_build_object('key', 'active', 'count', active))
  INTO v_nutri
  FROM ns;

  -- Assinaturas pagas (com Stripe) do Premium Nutricionista; cortesia não tem stripe_subscription_id.
  WITH paid AS (
    SELECT s.user_id, s.status, s.expires_at, s.started_at
    FROM user_subscriptions s
    JOIN subscription_plans sp ON sp.id = s.plan_id
    JOIN profiles p ON p.id = s.user_id
    WHERE s.stripe_subscription_id IS NOT NULL
      AND coalesce(sp.features, '[]'::jsonb) ? 'nutritionist_pro'
      AND NOT coalesce(p.is_demo, false)
      AND NOT EXISTS (SELECT 1 FROM app_admins a WHERE a.user_id = s.user_id)
  )
  SELECT
    count(DISTINCT user_id) FILTER (WHERE status <> 'pending'
      AND (started_at AT TIME ZONE 'America/Sao_Paulo')::date > v_today - p_days),
    count(DISTINCT user_id) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > now()))
  INTO v_premium_new, v_premium_active
  FROM paid;

  RETURN jsonb_build_object(
    'days', p_days,
    'client', jsonb_build_object('steps', v_client, 'too_recent', v_too_recent),
    'nutritionist', jsonb_build_object('steps', v_nutri, 'premium_new', v_premium_new, 'premium_active', v_premium_active)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_activation_funnel(int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_activation_funnel(int) TO authenticated;
