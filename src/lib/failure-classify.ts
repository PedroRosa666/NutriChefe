// Onde os usuários travam (docs/superpowers/specs/2026-12-07-onde-travam-design.md): classificação de uma chamada
// ao servidor que falhou. Só formatos de lista fechada saem daqui: nunca texto de erro, id, valor ou corpo.
import { codeFromBody } from './app-errors';

/** Códigos do Auth (login e cadastro) que viram tipo; os outros ficam como http_<status>. */
export const AUTH_CODES = [
  'invalid_credentials',
  'email_exists',
  'email_not_confirmed',
  'weak_password',
  'over_email_send_rate_limit',
  'user_already_exists',
] as const;

const NAME = /^[a-z0-9_-]{1,60}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** rpc:<nome>, "<método> <tabela>", fn:<nome>, storage:<bucket> ou auth:<ação>; null = não registrar. */
export function operationOf(url: string, method: string): string | null {
  const verb = method.toUpperCase();
  if (verb === 'HEAD') return null;
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const parts = path.split('/').filter(Boolean);
  const [area, version, first, second] = parts;
  if (version !== 'v1') return null;
  // Nome com formato de uuid é um id, não uma operação.
  const name = (s: string | undefined) => (s && NAME.test(s.toLowerCase()) && !UUID.test(s) ? s.toLowerCase() : null);
  if (area === 'rest') {
    if (first === 'rpc') {
      const fn = name(second);
      return fn && fn !== 'log_operation_failures' ? `rpc:${fn}` : null;
    }
    const table = name(first);
    if (!table || !['GET', 'POST', 'PATCH', 'DELETE'].includes(verb)) return null;
    return `${verb.toLowerCase()} ${table}`;
  }
  if (area === 'functions') return name(first) ? `fn:${name(first)}` : null;
  if (area === 'storage') {
    // /storage/v1/object/<bucket>/..., /storage/v1/object/<public|sign|authenticated>/<bucket>/... ou
    // /storage/v1/object/upload/sign/<bucket>/... (envio com link assinado)
    const rest = parts.slice(3);
    const bucket =
      rest[0] === 'upload' && rest[1] === 'sign'
        ? rest[2]
        : ['public', 'sign', 'authenticated', 'info', 'list'].includes(rest[0] ?? '')
          ? rest[1]
          : rest[0];
    return name(bucket) ? `storage:${name(bucket)}` : null;
  }
  if (area === 'auth') return name(first) ? `auth:${name(first)}` : null;
  return null;
}

/** Tipo da falha; null = não é falha (".single()" sem linha). status null = sem resposta (rede). */
export function kindOf(status: number | null, body: unknown): string | null {
  if (status === null) return 'network';
  const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  if (status === 406 && obj?.code === 'PGRST116') return null;
  const known = codeFromBody(obj as { message?: unknown; code?: unknown } | null);
  if (known) return known;
  const auth = obj?.error_code;
  if (typeof auth === 'string' && (AUTH_CODES as readonly string[]).includes(auth)) return auth;
  return `http_${status}`;
}

const KEEP_QUERY = ['tab', 'ver', 'secao'];
// Mesmo formato que o banco aceita: valor com acento, espaço ou % faria o evento inteiro ser descartado.
const QUERY_VALUE = /^[A-Za-z0-9_-]{1,40}$/;

/** Tela sem ids: uuid e números viram :id, o nome depois de /receita/:id também; da query, só tab, ver e secao. */
export function screenOf(pathname: string, search: string): string {
  const segments = pathname.split('/').filter(Boolean);
  const out = segments.map((seg, i) => {
    if (UUID.test(seg) || /^\d+$/.test(seg)) return ':id';
    if (i >= 2 && segments[0] === 'receita') return ':id';
    return seg;
  });
  const params = new URLSearchParams(search);
  const kept = KEEP_QUERY.filter((k) => QUERY_VALUE.test(params.get(k) ?? '')).map((k) => `${k}=${params.get(k)}`);
  const path = `/${out.join('/')}`;
  return (kept.length ? `${path}?${kept.join('&')}` : path).slice(0, 100);
}

/** Renovação automática da sessão (não é travamento): pela query ou pelo corpo do pedido. */
export function isRefresh(url: string, bodyText: string | null): boolean {
  if (!url.includes('/auth/v1/token')) return false;
  if (url.includes('grant_type=refresh_token')) return true;
  return Boolean(bodyText && bodyText.includes('"grant_type":"refresh_token"'));
}

/** "regra ou dado digitado" (código conhecido) × "defeito ou rede". */
export function kindGroup(kind: string): 'rule' | 'defect' {
  if (kind === 'network' || kind.startsWith('http_') || kind === 'temporarily_unavailable') return 'defect';
  return 'rule';
}
