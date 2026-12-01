import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { textHasBlocked } from '../../supabase/functions/_shared/recipe-search';

interface EntryLike {
  id: string;
  recipeId: string | null;
  recipeTitle: string;
}

/** Primeira alergia que aparece no texto (mesma regra de alergia do gerador e da busca), ou null. */
export function allergenIn(text: string, allergies: string[]): string | null {
  return allergies.find((a) => a.trim() && textHasBlocked(text, [a])) ?? null;
}

const ingredientText = (value: unknown): string =>
  Array.isArray(value)
    ? value.map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' && 'name' in x ? String((x as { name: unknown }).name) : '')).join('; ')
    : '';

/**
 * Registros do diário que batem com uma alergia do paciente: id do registro → alergia. Confere o
 * nome do registro e, nas receitas, os ingredientes (o nome sozinho pode não dizer o que vai dentro).
 * Se os ingredientes não carregarem, confere só o nome.
 */
export function useEntryAllergens(entries: EntryLike[], allergies: string[] | null | undefined): Map<string, string> {
  const list = useMemo(() => (allergies ?? []).filter((a) => a.trim()), [allergies]);
  const recipeIds = useMemo(
    () => [...new Set(entries.map((e) => e.recipeId).filter((id): id is string => !!id))].sort(),
    [entries],
  );
  const key = recipeIds.join(',');
  const [ingredients, setIngredients] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    if (!list.length || !key) return;
    let cancelled = false;
    supabase
      .from('recipes')
      .select('id, ingredients')
      .in('id', key.split(','))
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error('Error loading ingredients for allergy check:', error);
          return;
        }
        setIngredients(new Map((data ?? []).map((r) => [r.id, ingredientText(r.ingredients)])));
      });
    return () => {
      cancelled = true;
    };
  }, [key, list.length]);

  return useMemo(() => {
    const found = new Map<string, string>();
    if (!list.length) return found;
    for (const e of entries) {
      const text = `${e.recipeTitle}; ${(e.recipeId && ingredients.get(e.recipeId)) || ''}`;
      const hit = allergenIn(text, list);
      if (hit) found.set(e.id, hit);
    }
    return found;
  }, [entries, list, ingredients]);
}
