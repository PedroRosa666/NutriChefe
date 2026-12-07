# Onde travam (MET, parte 2), plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** registrar toda chamada ao servidor que falha (tela, operação, tipo, papel) e mostrar no `/admin` onde os usuários travam.

**Architecture:** `fetch` próprio no cliente do Supabase classifica as falhas com funções puras e envia em lote por uma RPC que valida e limita; o admin lê um agregado sem `user_id`.

**Tech Stack:** React + TS, supabase-js (`global.fetch`), Postgres (PGlite nos testes), pg_cron, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-onde-travam-design.md`

## Global Constraints

- Nenhum texto de erro, nome, e-mail, valor, id ou corpo no registro: só `screen`, `operation`, `kind`, `status`, `role`, `count`.
- O coletor nunca lança nem atrasa a resposta: `trackedFetch` devolve a resposta original; qualquer erro interno é engolido.
- Só em produção (`import.meta.env.PROD`), como `reportError`.
- Fora do registro: `AbortError`, `HEAD`, chamadas a `rpc/log_operation_failures`, `auth/v1/token` com `grant_type=refresh_token`, `406` com `code` `PGRST116`.
- `kind`: `network` | código de `APP_ERROR_CODES` (mesmo mapeamento de `errorCode()`, aplicado ao corpo) | código de Auth da lista `invalid_credentials`, `email_exists`, `email_not_confirmed`, `weak_password`, `over_email_send_rate_limit`, `user_already_exists` | `http_<status>`.
- Grupo na tela: "regra ou dado digitado" = códigos de app e de Auth; "defeito ou rede" = `network` e `http_*`.
- Tela: pathname com segmentos de id → `:id`, mais só `tab`, `ver`, `secao` da query.
- Leitura só admin, 7 ou 30 dias, sem demo nem admin, até 100 linhas, sem `user_id`.
- Limpeza: linhas com mais de 90 dias, job diário `operation-failures-cleanup` no pg_cron.
- Migration aplicada só com OK do Pedro, antes do app.

## Review Focus

1. Rede caída no celular: vários `network` na mesma tela somam num evento e chegam quando volta → teste da fila offline (Task 2).
2. Resposta de falha que não é JSON (HTML de 502 da Cloudflare) → `http_502`, sem lançar (Task 1).
3. Id dentro de rota de receita com slug (`/receita/<uuid>/bolo`) e query com token (`/reset-password?token=…`) → `/receita/:id/:id` e `/reset-password` (Task 1).
4. Evento malformado vindo de um navegador alterado (operação com espaço extra, `count` 10 000, 500 eventos) → descartado/limitado sem erro (Task 3).
5. Corpo da resposta consumido pelo app depois do coletor ler → o app ainda lê o corpo (Task 2: `clone()`).

---

### Task 1: classificação pura

**Files:** Create `src/lib/failure-classify.ts`, `src/lib/__tests__/failure-classify.test.ts`. Modify `src/lib/app-errors.ts` (exportar `codeFromBody(body: { message?: unknown; code?: unknown } | null, status: number): AppErrorCode` extraído do `errorCode()` atual, que passa a usá-lo; sem mudar o comportamento de `errorCode`).

**Interfaces (Produces):**
- `operationOf(url: string, method: string): string | null` — `rpc:<nome>`, `<get|post|patch|delete> <tabela>`, `fn:<nome>`, `storage:<bucket>`, `auth:<ação>`; `null` para endereço fora do Supabase, `HEAD`, `rpc:log_operation_failures`.
- `kindOf(status: number | null, body: unknown): string | null` — `null` = não registrar (PGRST116 em 406); `status === null` → `network`.
- `screenOf(pathname: string, search: string): string`.
- `isRefresh(url: string, bodyText: string | null): boolean` — `auth/v1/token` com `grant_type=refresh_token` na query ou no corpo.
- `AUTH_CODES`, `kindGroup(kind: string): 'rule' | 'defect'`.

- [ ] Step 1: testes: as 5 famílias de operação; `HEAD` e o próprio coletor → null; `kindOf(409, {code:'23P01', message:'conflicting key…'})` → `slot_taken`; `kindOf(400, {message:'patient_limit'})` → `patient_limit`; `kindOf(400, {error_code:'invalid_credentials'})` → `invalid_credentials`; `kindOf(406, {code:'PGRST116'})` → null; `kindOf(502, '<html>')` → `http_502`; `kindOf(null, null)` → `network`; texto do Postgres nunca aparece no retorno; `screenOf('/receita/2f1c…-…/bolo', '')` → `/receita/:id/:id`; `screenOf('/perfil', '?tab=patients&paciente=<uuid>&ver=plan')` → `/perfil?tab=patients&ver=plan`; `screenOf('/reset-password', '?token=abc')` → `/reset-password`; `kindGroup`.
- [ ] Step 2: `npx vitest run src/lib/__tests__/failure-classify.test.ts src/lib/__tests__/app-errors*` → FAIL (módulo não existe).
- [ ] Step 3: implementar. Segmento é id quando: uuid, só dígitos, ou qualquer segmento depois de `receita/:id`.
- [ ] Step 4: mesmo comando → PASS (inclusive os testes antigos de `errorCode`). Commit `Failures: classify operation, kind and screen`.

### Task 2: coletor (`trackedFetch` + lote + fila offline)

**Files:** Create `src/lib/failure-log.ts`, `src/lib/__tests__/failure-log.test.ts`; Modify `src/lib/supabase.ts` (`createClient(url, key, { global: { fetch: trackedFetch } })`), `src/main.tsx` ou onde `installGlobalErrorReporting` é chamado (`installFailureLog()`).

**Interfaces (Produces):**
- `createFailureLog(deps: { send: (events: FailureEvent[]) => Promise<boolean>; storage: Pick<Storage,'getItem'|'setItem'|'removeItem'>; now: () => number; screen: () => string; role: () => FailureRole })` → `{ record(e: { operation: string; kind: string; status: number | null }): void; flush(): Promise<void>; size(): number }`.
- `type FailureEvent = { screen: string; operation: string; kind: string; status: number | null; role: 'client'|'nutritionist'|'visitor'; count: number }`.
- `makeTrackedFetch(base: typeof fetch, log: { record }, enabled: () => boolean): typeof fetch`.
- `trackedFetch` (instância com `fetch` global e o log do app), `installFailureLog()` (lote a cada 15 s, `pagehide`, `online`, envio da fila guardada na abertura). Chave de armazenamento `nc_failure_queue`.
- `send` real: `supabase.rpc('log_operation_failures', { p_events })` usando o `fetch` **original** (cliente separado `createClient(..., { global: { fetch } })` ou `fetch` direto ao endpoint com a chave anon e o token atual), devolve `true` só sem erro.

- [ ] Step 1: testes: `record` igual soma `count`; 51º evento distinto é descartado; `flush` com `send` falso guarda na fila (≤ 50) e o próximo `flush` reenvia e limpa; `makeTrackedFetch` devolve a mesma resposta e o corpo ainda pode ser lido pelo chamador; `AbortError` relançado e não registrado; `base` que lança `TypeError` → registra `network` e relança o mesmo erro; `log.record` que lança não muda o resultado; `enabled()` falso não registra; refresh do Auth não registra.
- [ ] Step 2: rodar → FAIL. Step 3: implementar. Step 4: rodar → PASS; `npx tsc --noEmit -p tsconfig.app.json` limpo.
- [ ] Step 5: commit `Failures: tracked fetch with batched, offline-safe log`.

### Task 3: banco

**Files:** Create `supabase/migrations/20261214120000_operation_failures.sql`, `supabase/tests/operation-failures.test.ts`; Modify `supabase/tests/harness.ts` (lista), `src/types/database.ts` (tabela e 2 RPCs), `src/services/privacy.ts` (`NOT_EXPORTED.operation_failures`).

**Interfaces (Produces):**
- Tabela `operation_failures(id uuid pk, user_id uuid default auth.uid() references profiles on delete set null, role text, screen text, operation text, kind text, status smallint, count int, created_at timestamptz default now())`, RLS ligada, sem políticas; índices `(created_at)` e `(user_id, created_at)`.
- `log_operation_failures(p_events jsonb) RETURNS int` (quantos gravou), `SECURITY DEFINER`, `GRANT` a `anon, authenticated`. Validação por evento (descarta o inválido): `screen ~ '^/[A-Za-z0-9/:_.?=&-]{0,99}$'`, `operation ~ '^(rpc:|fn:|storage:|auth:)[a-z0-9_-]{1,60}$|^(get|post|patch|delete) [a-z0-9_]{1,60}$'`, `kind ~ '^[a-z0-9_]{1,40}$'`, `status` nulo ou 100–599, `role` em (`client`,`nutritionist`,`visitor`), `count` 1–100. No máximo 50 eventos por chamada (o resto ignorado). Teto: 200 linhas/hora por `user_id`; sem usuário, 2000/hora no total. Nunca levanta erro (entrada que não é array → 0).
- `admin_operation_failures(p_days int) RETURNS TABLE(screen text, operation text, kind text, failures bigint, people bigint, last_at timestamptz)`, `assert_admin()`, `p_days` em (7, 30) senão `invalid_period`; sem `is_demo` nem `app_admins`; `people` = distintos não nulos; ordem `people DESC, failures DESC`; `LIMIT 100`.
- Job `operation-failures-cleanup` diário (`0 4 * * *`): apaga > 90 dias (mesmo padrão `DO $$ … cron.schedule` das outras migrations, protegido para o PGlite).

- [ ] Step 1: testes: grava evento válido e devolve 1; cada campo inválido descartado sem erro; 60 eventos → grava 50; `count` 1000 descartado; entrada `'"x"'` → 0; teto de 200/hora; visitante (`anon`) grava; não admin → `not_allowed`; 45 dias → `invalid_period`; demo e admin fora; soma e pessoas certas; resposta sem coluna `user_id`; `operation_failures` não é legível nem gravável direto por `authenticated`.
- [ ] Step 2: rodar → FAIL. Step 3: migration + harness + tipos + `NOT_EXPORTED` ("registro técnico de falhas de rede e do servidor, sem conteúdo, apagado em 90 dias"). Step 4: `npx vitest run supabase/tests --maxWorkers=2` e `npx vitest run src/services` (teste de cobertura da exportação) → PASS.
- [ ] Step 5: commit `Failures: table, logging RPC and admin read`.

### Task 4: bloco "Onde travam" no `/admin`

**Files:** Create `src/components/admin/FailureHotspots.tsx`, `src/lib/failure-labels.ts` (+ teste); Modify `src/components/admin/AdminErrors.tsx` (bloco acima da lista), `src/services/admin.ts` (`adminOperationFailures(days: 7 | 30)`), i18n pt/en (`adminPanel.failures`).

**Interfaces:**
- Consumes: `kindGroup` (Task 1), RPC da Task 3.
- Produces: `labelScreen(screen: string, t)`, `labelOperation(op: string, t)`, `labelKind(kind: string, t)` — nome legível quando conhecido, senão o técnico; `labelKind` usa `appErrors.<code>` existente para códigos de app, frases para Auth, `network` = "Sem conexão", `http_5xx` = "Erro do servidor ({status})", `http_4xx` = "Recusado ({status})".

- [ ] Step 1: teste de `failure-labels`: desconhecido volta o técnico; `slot_taken` vira a frase de `appErrors`; `http_503` → "Erro do servidor (503)".
- [ ] Step 2: componente: `.surface`, título `font-display text-xl` "Onde travam", subtítulo "Chamadas ao servidor que falharam, sem demonstração nem administradores", pílulas 7/30 dias (`aria-pressed`, `tap-target`), duas listas "Defeito ou rede" (primeiro) e "Regra ou dado digitado", cada linha: tela · operação, tipo, "N pessoas · M falhas", tabela com cabeçalhos para leitor de tela; vazio = "Nenhuma falha no período".
- [ ] Step 3: tsc, eslint, vitest; captura headless com a RPC simulada (claro/escuro, celular/computador). Commit `Failures: where users get stuck, in admin`.

### Task 5: tela segue com coletor recusando, e publicar

- [ ] Step 1: e2e `e2e/coletor.e2e.ts`: paciente da demonstração com `**/rpc/log_operation_failures` respondendo 500 e uma RPC qualquer de leitura do Meu dia respondendo 500 → tela carrega, sem erro de página, aviso esperado aparece. (Em `PROD` o coletor está ligado no build do e2e: conferir; se o servidor de e2e for dev, ligar por `VITE_FAILURE_LOG=1` só no teste.)
- [ ] Step 2: `npx playwright test e2e/coletor.e2e.ts e2e/acessibilidade.e2e.ts --workers=1` → passa. Commit.
- [ ] Step 3 (com OK do Pedro): `npm run db:status` → só `20261214120000`; `npm run db:push`; conferir `pg_proc` e `cron.job`. ESTADO (3, 4, 5, data). Commit, push, "Workers Builds: app", `npm run test:e2e:prod -- --workers=1`.
