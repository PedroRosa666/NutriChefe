/*
  # Fila "Precisa de atenção" e ficha contam anamnese para revisar e pedidos de agenda
  (análise de usabilidade de 07/12, item 2)

  - patients_attention() e patients_overview() ganham, no fim:
    anamnesis_to_review: anamnese enviada e ainda não revisada;
    scheduling_requests: pedidos de consulta abertos + pedidos de remarcação esperando o nutricionista
    (com proposta dele em aberto, a vez é do paciente: não conta).
  - Só colunas novas no fim (o app antigo ignora). O tipo de retorno muda: funções recriadas com as
    mesmas permissões.
*/

DROP FUNCTION IF EXISTS public.patients_attention();
CREATE FUNCTION public.patients_attention()
RETURNS TABLE (
  client_id uuid,
  full_name text,
  last_log date,
  last_check date,
  pending_swaps integer,
  unread_messages integer,
  checkins_to_review integer,
  anamnesis_to_review integer,
  scheduling_requests integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT c.client_id,
         p.full_name,
         (SELECT max(e.entry_date) FROM nutrition_log_entries e WHERE e.user_id = c.client_id),
         (SELECT max(k.check_date) FROM meal_plan_checks k
           JOIN meal_plans mp ON mp.id = k.plan_id
           WHERE k.client_id = c.client_id AND mp.created_by = c.nutritionist_id),
         (SELECT count(*)::int FROM food_swap_requests s
           WHERE s.client_id = c.client_id AND s.nutritionist_id = c.nutritionist_id AND s.status = 'pending'),
         (SELECT count(*)::int FROM care_messages m
           WHERE m.client_id = c.client_id AND m.nutritionist_id = c.nutritionist_id
             AND m.sender_id = c.client_id AND m.read_at IS NULL),
         (SELECT count(*)::int FROM checkin_occurrences o
           WHERE o.client_id = c.client_id AND o.nutritionist_id = c.nutritionist_id AND o.status = 'submitted'),
         (SELECT count(*)::int FROM anamnesis_responses a
           WHERE a.client_id = c.client_id AND a.nutritionist_id = c.nutritionist_id AND a.status = 'submitted'),
         -- Pedido de consulta aberto + remarcação esperando o nutricionista (sem proposta dele em aberto).
         (SELECT count(*)::int FROM appointment_requests r
           WHERE r.client_id = c.client_id AND r.nutritionist_id = c.nutritionist_id AND r.status = 'pending')
         + (SELECT count(*)::int FROM reschedule_requests r
           WHERE r.client_id = c.client_id AND r.nutritionist_id = c.nutritionist_id AND r.status = 'pending'
             AND r.proposed_starts_at IS NULL)
  FROM nutritionist_clients c
  JOIN profiles p ON p.id = c.client_id
  WHERE c.nutritionist_id = auth.uid() AND c.status = 'active';
$$;
REVOKE ALL ON FUNCTION public.patients_attention() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.patients_attention() TO authenticated;

DROP FUNCTION IF EXISTS public.patients_overview();
CREATE FUNCTION public.patients_overview()
RETURNS TABLE (
  client_id uuid,
  last_log date,
  last_check date,
  days7 integer,
  kcal7 numeric,
  goal_kcal numeric,
  pending_swaps integer,
  unread_messages integer,
  checkins_to_review integer,
  anamnesis_to_review integer,
  scheduling_requests integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT c.client_id,
         (SELECT max(e.entry_date) FROM nutrition_log_entries e WHERE e.user_id = c.client_id),
         (SELECT max(k.check_date) FROM meal_plan_checks k
            JOIN meal_plans mp ON mp.id = k.plan_id
           WHERE k.client_id = c.client_id AND mp.created_by = c.nutritionist_id),
         w.days7,
         w.kcal7,
         (SELECT g.calories FROM nutrition_goals g WHERE g.user_id = c.client_id),
         (SELECT count(*)::int FROM food_swap_requests s
           WHERE s.client_id = c.client_id AND s.nutritionist_id = c.nutritionist_id AND s.status = 'pending'),
         (SELECT count(*)::int FROM care_messages m
           WHERE m.client_id = c.client_id AND m.nutritionist_id = c.nutritionist_id
             AND m.sender_id = c.client_id AND m.read_at IS NULL),
         (SELECT count(*)::int FROM checkin_occurrences o
           WHERE o.client_id = c.client_id AND o.nutritionist_id = c.nutritionist_id AND o.status = 'submitted'),
         (SELECT count(*)::int FROM anamnesis_responses a
           WHERE a.client_id = c.client_id AND a.nutritionist_id = c.nutritionist_id AND a.status = 'submitted'),
         -- Pedido de consulta aberto + remarcação esperando o nutricionista (sem proposta dele em aberto).
         (SELECT count(*)::int FROM appointment_requests r
           WHERE r.client_id = c.client_id AND r.nutritionist_id = c.nutritionist_id AND r.status = 'pending')
         + (SELECT count(*)::int FROM reschedule_requests r
           WHERE r.client_id = c.client_id AND r.nutritionist_id = c.nutritionist_id AND r.status = 'pending'
             AND r.proposed_starts_at IS NULL)
  FROM nutritionist_clients c
  CROSS JOIN LATERAL (
    SELECT count(DISTINCT e.entry_date)::int AS days7,
           coalesce(sum(
             CASE WHEN jsonb_typeof(e.per_serving -> 'calories') = 'number'
                  THEN (e.per_serving ->> 'calories')::numeric * coalesce(e.servings, 1) ELSE 0 END
           ), 0) AS kcal7
    FROM nutrition_log_entries e
    WHERE e.user_id = c.client_id AND e.entry_date BETWEEN public.app_today() - 6 AND public.app_today()
  ) w
  WHERE c.nutritionist_id = auth.uid() AND c.status = 'active';
$$;
REVOKE ALL ON FUNCTION public.patients_overview() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.patients_overview() TO authenticated;
