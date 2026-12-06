// Páginas numeradas (13/12, catálogo de receitas): quantas páginas e quais números mostrar.
// Páginas contadas a partir de 1. No máximo 7 posições: primeira, última, as vizinhas da atual e
// reticências ('gap') onde há páginas escondidas, para caber no celular.

export type PageItem = number | 'gap';

export function pageCount(total: number, perPage: number): number {
  return total > 0 && perPage > 0 ? Math.ceil(total / perPage) : 0;
}

export function pageItems(current: number, totalPages: number): PageItem[] {
  if (totalPages <= 0) return [];
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const page = Math.min(Math.max(1, current), totalPages);
  if (page <= 4) return [1, 2, 3, 4, 5, 'gap', totalPages];
  if (page >= totalPages - 3) return [1, 'gap', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  return [1, 'gap', page - 1, page, page + 1, 'gap', totalPages];
}
