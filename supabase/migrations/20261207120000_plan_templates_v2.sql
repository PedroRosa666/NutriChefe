/*
  # MOD: modelos de plano com versão de formato e modelos de dia (plano de implementação, seção 12)

  - format_version: 1 = modelo antigo (só itens com o código da refeição; o app cria os blocos ao
    aplicar, por adaptador); 2 = blocos de refeição próprios (nome, dias, horário, orientação,
    "escolha 1"). Modelos gravados com blocos passam a 2.
  - kind: 'week' = cardápio da semana; 'day' = cardápio de um dia (variante, ex.: "Dia de treino"),
    que o nutricionista distribui pelos dias da semana ao montar o plano. Num modelo de dia todos os
    itens estão no dia 0 e os blocos valem só nele.
  - O modelo continua só do dono (política existente). Aplicar cria cópia com ids novos no app.
*/

ALTER TABLE meal_plan_templates ADD COLUMN IF NOT EXISTS format_version smallint NOT NULL DEFAULT 1;
ALTER TABLE meal_plan_templates ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'week';

UPDATE meal_plan_templates SET format_version = 2 WHERE format_version = 1 AND jsonb_array_length(meals) > 0;

-- A versão sai do conteúdo, não do app (o app antigo, ainda aberto, grava sem ela e continua valendo).
CREATE OR REPLACE FUNCTION public.set_template_format_version()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  NEW.format_version := CASE WHEN jsonb_array_length(NEW.meals) > 0 THEN 2 ELSE 1 END;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.set_template_format_version() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_template_format_version ON meal_plan_templates;
CREATE TRIGGER trg_template_format_version BEFORE INSERT OR UPDATE ON meal_plan_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_template_format_version();

ALTER TABLE meal_plan_templates DROP CONSTRAINT IF EXISTS meal_plan_templates_format_check;
ALTER TABLE meal_plan_templates ADD CONSTRAINT meal_plan_templates_format_check CHECK (
  format_version IN (1, 2)
  -- Formato 2 sempre tem blocos; formato 1 nunca (é o legado).
  AND (format_version = 2) = (jsonb_array_length(meals) > 0)
);

ALTER TABLE meal_plan_templates DROP CONSTRAINT IF EXISTS meal_plan_templates_kind_check;
ALTER TABLE meal_plan_templates ADD CONSTRAINT meal_plan_templates_kind_check CHECK (
  kind IN ('week', 'day')
  AND (
    kind = 'week'
    OR (
      format_version = 2
      AND NOT jsonb_path_exists(items, '$[*] ? (@.day != 0)')
      AND NOT jsonb_path_exists(meals, '$[*].days[*] ? (@ != 0)')
    )
  )
);
