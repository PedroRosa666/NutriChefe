import { lazy, type ComponentType } from 'react';

// Depois de uma publicação, quem estava com o app aberto ainda tem a versão antiga, que pede
// arquivos que não existem mais (ao abrir uma aba ou um modal). Em vez da tela de erro,
// recarrega uma vez para pegar a versão nova.

// Logo depois de uma publicação, por alguns segundos, a página nova pede arquivos que ainda não chegaram a
// todos os servidores (07/12: falhas ~2 min depois de cada push). Uma recarga só caía na mesma janela.
const KEY = 'nc-stale-reload';
const DELAYS_MS = [0, 3_000, 8_000, 20_000];
const WINDOW_MS = 120_000;

/** Erro de "arquivo da versão antiga não encontrado" (Chrome, Safari e Firefox). */
export function isStaleBuildError(error: unknown): boolean {
  const message = String((error as { message?: string } | null)?.message ?? error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk/i.test(
    message
  );
}

type Tries = { first: number; n: number };

/**
 * Próxima recarga: até 4 em 2 minutos, com espera crescente (cobre a janela da publicação); depois disso,
 * `null` e a tela de erro aparece (evita ficar em loop se o problema for outro).
 */
export function nextReload(saved: string | null, now: number): { delay: number; save: Tries } | null {
  let tries: Tries = { first: now, n: 0 };
  try {
    const parsed = JSON.parse(saved ?? 'null');
    if (typeof parsed?.first === 'number' && typeof parsed?.n === 'number' && now - parsed.first < WINDOW_MS) tries = parsed;
  } catch {
    /* valor estragado: primeira tentativa */
  }
  if (tries.n >= DELAYS_MS.length) return null;
  return { delay: DELAYS_MS[tries.n], save: { first: tries.first, n: tries.n + 1 } };
}

let pending = false;

/** Agenda a recarga (true) ou desiste (false). Chamar de novo com uma já agendada não agenda outra. */
export function reloadForNewBuild(): boolean {
  if (pending) return true;
  let saved: string | null = null;
  try {
    saved = sessionStorage.getItem(KEY);
  } catch {
    /* sem sessionStorage: conta como primeira tentativa */
  }
  const next = nextReload(saved, Date.now());
  if (!next) return false;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next.save));
  } catch {
    /* sem sessionStorage: recarrega mesmo assim */
  }
  pending = true;
  window.setTimeout(() => window.location.reload(), next.delay);
  return true;
}

export function installStaleBuildRecovery() {
  // O Vite avisa quando não consegue carregar um pedaço do app.
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewBuild()) event.preventDefault();
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (isStaleBuildError(event.reason) && reloadForNewBuild()) event.preventDefault();
  });
}

/**
 * Componente carregado sob demanda pelo nome exportado. Se o arquivo é de uma versão que não existe
 * mais, o aviso acima recarrega a página e o import termina sem módulo: aqui fica carregando até o
 * recarregamento, em vez de quebrar e mostrar a tela de erro por um instante.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as props vêm do componente exportado
export function lazyNamed<K extends string, C extends ComponentType<any>>(load: () => Promise<{ [P in K]: C }>, name: K) {
  return lazy<C>(() => load().then((m) => (m ? { default: m[name] as C } : new Promise<{ default: C }>(() => undefined))));
}
