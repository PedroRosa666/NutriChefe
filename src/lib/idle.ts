/**
 * Roda `fn` quando o navegador fica ocioso (ou em 1,5 s onde não há requestIdleCallback).
 * Devolve a função que cancela: serve direto como retorno de useEffect.
 * Uso: pré-carregar código que a tela ainda não mostrou (frente 5, rapidez).
 */
export function whenIdle(fn: () => void): () => void {
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    const id = window.requestIdleCallback(fn);
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 1500);
  return () => clearTimeout(id);
}
