// Onde os usuários travam: anota toda chamada ao servidor que falha (tela, operação, tipo, papel) e envia em
// lote. Nunca altera nem atrasa a resposta: qualquer erro do coletor é engolido. Sem texto, id ou valor.
import { isRefresh, kindOf, operationOf, screenOf } from './failure-classify';

export type FailureRole = 'client' | 'nutritionist' | 'visitor';
export type FailureEvent = {
  screen: string;
  operation: string;
  kind: string;
  status: number | null;
  role: FailureRole;
  count: number;
};
type Recorded = { operation: string; kind: string; status: number | null };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const MAX_EVENTS = 50;
const MAX_COUNT = 100;
const QUEUE_KEY = 'nc_failure_queue';

export function createFailureLog(deps: {
  send: (events: FailureEvent[]) => Promise<boolean>;
  storage: Store;
  screen: () => string;
  role: () => FailureRole;
}) {
  const pending = new Map<string, FailureEvent>();
  // Chaves vistas na visita: no máximo 50; repetição de uma já vista continua contando depois do teto.
  const seen = new Set<string>();

  const readQueue = (): FailureEvent[] => {
    try {
      const parsed = JSON.parse(deps.storage.getItem(QUEUE_KEY) ?? '[]');
      return Array.isArray(parsed) ? parsed.slice(0, MAX_EVENTS) : [];
    } catch {
      return [];
    }
  };

  const writeQueue = (events: FailureEvent[]): void => {
    try {
      if (events.length === 0) deps.storage.removeItem(QUEUE_KEY);
      else deps.storage.setItem(QUEUE_KEY, JSON.stringify(events));
    } catch {
      // Armazenamento cheio ou bloqueado: perde o lote, o app segue.
    }
  };
  let inFlight = false;

  return {
    record(e: Recorded): void {
      const screen = deps.screen();
      const key = `${screen}|${e.operation}|${e.kind}`;
      const found = pending.get(key);
      if (found) {
        found.count = Math.min(MAX_COUNT, found.count + 1);
        return;
      }
      if (!seen.has(key)) {
        if (seen.size >= MAX_EVENTS) return;
        seen.add(key);
      }
      pending.set(key, { screen, operation: e.operation, kind: e.kind, status: e.status, role: deps.role(), count: 1 });
    },

    // O lote vai para a fila guardada antes do envio (a página pode fechar no meio) e só sai dela quando o
    // servidor confirma. Um envio por vez: quem chama durante o envio só guarda o que tem.
    async flush(): Promise<void> {
      const queue = [...readQueue(), ...pending.values()].slice(0, MAX_EVENTS);
      pending.clear();
      if (queue.length === 0) return;
      writeQueue(queue);
      if (inFlight) return;
      inFlight = true;
      let ok = false;
      try {
        ok = await deps.send(queue);
      } catch {
        ok = false;
      }
      inFlight = false;
      // Sucesso: tira da fila só o que foi enviado (o que chegou durante o envio fica no fim dela).
      if (ok) writeQueue(readQueue().slice(queue.length));
    },

    size: () => pending.size,
  };
}

const urlAndMethod = (input: RequestInfo | URL, init?: RequestInit) => {
  if (input instanceof Request) return { url: input.url, method: init?.method ?? input.method };
  return { url: String(input), method: init?.method ?? 'GET' };
};

/** fetch que anota as falhas em `log`; a resposta (ou o erro) volta exatamente como veio. */
export function makeTrackedFetch(base: typeof fetch, log: { record: (e: Recorded) => void }, enabled: () => boolean): typeof fetch {
  const safeRecord = (e: Recorded) => {
    try {
      log.record(e);
    } catch {
      // coletor nunca atrapalha
    }
  };

  return async (input, init) => {
    let operation: string | null = null;
    try {
      if (enabled()) {
        const { url, method } = urlAndMethod(input, init);
        const body = typeof init?.body === 'string' ? init.body : null;
        operation = isRefresh(url, body) ? null : operationOf(url, method);
      }
    } catch {
      operation = null;
    }

    let res: Response;
    try {
      res = await base(input, init);
    } catch (error) {
      // Cancelado por quem chamou (saiu da tela), com ou sem motivo próprio: não é travamento.
      const aborted = (error instanceof DOMException && error.name === 'AbortError') || !!init?.signal?.aborted;
      if (operation && !aborted) {
        safeRecord({ operation, kind: 'network', status: null });
      }
      throw error;
    }

    if (operation && !res.ok) {
      const op = operation;
      // Lê de uma cópia, fora do caminho da resposta: quem chamou recebe o corpo intacto.
      let copy: Response | null = null;
      try {
        copy = res.clone();
      } catch {
        copy = null;
      }
      copy
        ?.text()
        .then((text) => {
          let body: unknown = text;
          try {
            body = JSON.parse(text);
          } catch {
            // página de erro em HTML: fica só o status
          }
          const kind = kindOf(res.status, body);
          if (kind) safeRecord({ operation: op, kind, status: res.status });
        })
        .catch(() => undefined);
    }
    return res;
  };
}

// --- instância do app -------------------------------------------------------------------------

let sender: ((events: FailureEvent[]) => Promise<boolean>) | null = null;
let roleOf: () => FailureRole = () => 'visitor';

const browserStorage: Store = {
  getItem: (k) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k, v) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      // sem armazenamento
    }
  },
  removeItem: (k) => {
    try {
      window.localStorage.removeItem(k);
    } catch {
      // sem armazenamento
    }
  },
};

const appLog = createFailureLog({
  send: (events) => (sender ? sender(events) : Promise.resolve(false)),
  storage: browserStorage,
  screen: () => (typeof window === 'undefined' ? '/' : screenOf(window.location.pathname, window.location.search)),
  role: () => roleOf(),
});

const enabled = () => import.meta.env.PROD || import.meta.env.VITE_FAILURE_LOG === '1';

/** fetch do cliente do Supabase (src/lib/supabase.ts). */
export const trackedFetch: typeof fetch = makeTrackedFetch((...args) => fetch(...args), appLog, enabled);

/** Liga o envio: a cada 15 s, ao sair da página, ao voltar a conexão e já na abertura (fila guardada). */
export function installFailureLog(opts: { send: (events: FailureEvent[]) => Promise<boolean>; role: () => FailureRole }): void {
  if (!enabled()) return;
  sender = opts.send;
  roleOf = opts.role;
  const flush = () => void appLog.flush();
  window.setInterval(flush, 15_000);
  window.addEventListener('pagehide', flush);
  window.addEventListener('online', flush);
  flush();
}
