// Descoberta de recursos: o que cada pessoa já usou e quais dicas já dispensou, neste aparelho.
// Alimenta o cartão "Comece por aqui" e as dicas no momento certo. Sem armazenamento (modo privado),
// tudo continua funcionando como "nada usado".
import { useEffect, useState } from 'react';

export type FeatureId =
  | 'plan_view'
  | 'shopping_from_plan'
  | 'nutribot'
  | 'photo_calories'
  | 'pantry'
  | 'cooking_mode'
  | 'pro_profile'
  | 'invite'
  | 'plan_builder'
  | 'office_hours'
  | 'checkins'
  | 'report'
  | 'portions';

const usedKey = (userId: string) => `nc-features-used:${userId}`;
const tipsKey = (userId: string) => `nc-tips-dismissed:${userId}`;

/** Avisa as partes da tela abertas que um recurso foi usado (o cartão e as dicas se atualizam). */
export const featureEvents = new EventTarget();

function readList(key: string): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function addToList(key: string, value: string) {
  const list = readList(key);
  if (list.includes(value)) return false;
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify([...list, value]));
  } catch {
    // Sem armazenamento: a marca vale só até recarregar.
  }
  return true;
}

export function usedFeatures(userId: string): Set<FeatureId> {
  return new Set(readList(usedKey(userId)) as FeatureId[]);
}

export function markFeatureUsed(userId: string | undefined, id: FeatureId) {
  if (!userId) return;
  addToList(usedKey(userId), id);
  featureEvents.dispatchEvent(new CustomEvent('nc-feature-used', { detail: { userId, id } }));
}

export function isTipDismissed(userId: string, tip: string) {
  return readList(tipsKey(userId)).includes(tip);
}

export function dismissTip(userId: string, tip: string) {
  addToList(tipsKey(userId), tip);
  featureEvents.dispatchEvent(new CustomEvent('nc-tip-dismissed', { detail: { userId, tip } }));
}

/** Recursos usados, atualizados quando algo é usado nesta aba ou em outra. */
export function useUsedFeatures(userId: string | undefined): Set<FeatureId> {
  const [used, setUsed] = useState<Set<FeatureId>>(() => (userId ? usedFeatures(userId) : new Set()));
  useEffect(() => {
    if (!userId) {
      setUsed(new Set());
      return;
    }
    const refresh = () => setUsed(usedFeatures(userId));
    refresh();
    featureEvents.addEventListener('nc-feature-used', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      featureEvents.removeEventListener('nc-feature-used', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [userId]);
  return used;
}
