// Modelos de plano alimentar (supabase/migrations/20261023130000_meal_plan_templates.sql,
// 20261106120000_custom_meals.sql e 20261207120000_plan_templates_v2.sql). Regras de salvar e
// aplicar em src/lib/plan-templates.ts.
import { supabase, toJson } from '../lib/supabase';
import { mealToJson, toPlanMeal, type MealRow } from '../lib/plan-meals';
import type { TemplateContent, TemplateItem, TemplateKind } from '../lib/plan-templates';
import type { PlanMeal } from './care';

export type { TemplateItem } from '../lib/plan-templates';

export interface PlanTemplate {
  id: string;
  title: string;
  notes: string;
  kind: TemplateKind;
  /** 1 = modelo antigo, sem blocos (aplicado por adaptador); 2 = com blocos próprios. */
  formatVersion: number;
  /** Blocos do modelo (modelos antigos não têm: os itens trazem só o código da refeição). */
  meals: PlanMeal[];
  items: TemplateItem[];
  updated_at: string;
}

const COLUMNS = 'id, title, notes, kind, format_version, meals, items, updated_at';

interface TemplateRow {
  id: string;
  title: string;
  notes: string;
  kind: string;
  format_version: number;
  meals: MealRow[] | null;
  items: TemplateItem[];
  updated_at: string;
}

const toTemplate = ({ meals, kind, format_version, ...row }: TemplateRow): PlanTemplate => ({
  ...row,
  kind: kind === 'day' ? 'day' : 'week',
  formatVersion: format_version,
  meals: (meals ?? []).map(toPlanMeal),
});

export async function listTemplates(ownerId: string): Promise<PlanTemplate[]> {
  const { data, error } = await supabase
    .from('meal_plan_templates')
    .select(COLUMNS)
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as TemplateRow[]).map(toTemplate);
}

/** Grava o conteúdo já preparado (templateContent): semana ou dia, com ou sem observações. */
export async function createTemplate(ownerId: string, title: string, content: TemplateContent): Promise<PlanTemplate> {
  const { data, error } = await supabase
    .from('meal_plan_templates')
    .insert({
      owner_id: ownerId,
      title: title.trim().slice(0, 120),
      notes: content.notes.slice(0, 2000),
      kind: content.kind,
      meals: toJson(content.meals.map(mealToJson)),
      items: toJson(content.items),
    })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return toTemplate(data as unknown as TemplateRow);
}

export async function deleteTemplate(id: string): Promise<void> {
  const { error } = await supabase.from('meal_plan_templates').delete().eq('id', id);
  if (error) throw error;
}
