# MET: funil de ativação, plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** bloco "Funil de ativação" na Visão geral do `/admin`, mostrando onde pacientes e nutricionistas param antes de usar de verdade.

**Architecture:** uma função de banco só para admin (`admin_activation_funnel`) calcula o funil na hora a partir das tabelas atuais e devolve só contagens. Uma função pura no front calcula percentuais e a maior queda; um componente novo desenha os dois funis na aba Visão geral.

**Tech Stack:** Postgres/Supabase (migration, PGlite nos testes), React + TS + Tailwind, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-funil-ativacao-design.md`

## Global Constraints

- Só contagens: nenhum id, nome ou e-mail na resposta (MET 03, 05).
- Fora do funil: `profiles.is_demo`, contas em `app_admins` (MET 04).
- Nada novo é gravado; nenhum caminho do paciente ou do nutricionista muda (MET 06).
- `p_days` só 30, 90 ou 365; padrão da tela 90; datas no fuso `America/Sao_Paulo`.
- Registro = `nutrition_log_entries` ou `meal_plan_checks` com `status IN ('ate','other')`; dia = `entry_date` / `check_date`.
- Funil em sequência: etapa N conta quem chegou nela e em todas as anteriores.
- Paciente "uso de verdade": 3 dias diferentes com registro em `[created_at::date, created_at::date + 6]`; contas com menos de 7 dias vão para `too_recent` e saem do denominador dessa etapa.
- Visual 09/12: `.surface`, sem caixa dentro de caixa; destaque em `accent`, texto em `accent-ink`; textos pt e en.
- Migration aplicada só com autorização do Pedro (`npm run db:status`, `npm run db:push`); o app não vai ao ar antes dela.

## Review Focus

1. Paciente com registro no diário **e** "Comi" no mesmo dia conta 1 dia, não 2 → teste "mesmo dia em fontes diferentes conta uma vez" (Task 1).
2. Nutricionista com paciente demo vinculado não sobe de etapa por causa dele → teste "paciente demo não faz o nutricionista avançar" (Task 1).
3. Plano publicado por **outro** nutricionista ao mesmo paciente não conta para a etapa 7 → teste "registro depois do plano de outro nutricionista não conta" (Task 1).
4. Período sem nenhuma conta: tela mostra zeros, sem divisão por zero nem "maior queda" → teste de `funnelRows` com etapa 1 = 0 (Task 2).
5. Admin que também é paciente/nutricionista não entra → coberto em "admin não conta" (Task 1).

---

### Task 1: função de banco `admin_activation_funnel`

**Files:**
- Create: `supabase/migrations/20261211120000_activation_funnel.sql`
- Modify: `supabase/tests/harness.ts` (coluna `email_confirmed_at timestamptz` em `auth.users`; migration na lista `MIGRATIONS`)
- Create: `supabase/tests/activation-funnel.test.ts`

**Interfaces:**
- Produces: `admin_activation_funnel(p_days int) RETURNS jsonb`, `STABLE SECURITY DEFINER SET search_path = public`, `GRANT EXECUTE ... TO authenticated`, começa com `PERFORM public.assert_admin()`; `p_days NOT IN (30,90,365)` → `RAISE EXCEPTION 'invalid_period'`. Retorno:
  ```json
  { "days": 90,
    "client": { "steps": [{"key":"signed_up","count":0},{"key":"confirmed",...},{"key":"health_profile",...},{"key":"first_log",...},{"key":"active",...}], "too_recent": 0 },
    "nutritionist": { "steps": [{"key":"signed_up"},{"key":"confirmed"},{"key":"crn_sent"},{"key":"crn_approved"},{"key":"first_patient"},{"key":"first_plan"},{"key":"active"}] } }
  ```
- Regras por etapa (cada uma exige as anteriores):
  - `signed_up`: `profiles.created_at >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - p_days`, `user_type` certo, `NOT is_demo`, fora de `app_admins`.
  - `confirmed`: `auth.users.email_confirmed_at IS NOT NULL`.
  - `health_profile`: `client_health_profiles` com `weight_kg`, `height_cm` e `birth_date` não nulos.
  - `first_log`: existe registro (regra das Global Constraints).
  - `active` (paciente): conta com 7+ dias e 3+ dias distintos com registro na janela; conta com menos de 7 dias que chegou a `first_log` vai para `too_recent` (não entra em `active`).
  - `crn_sent`: linha em `nutritionist_verifications`; `crn_approved`: `status = 'approved'`.
  - `first_patient`: `nutritionist_clients` com paciente `NOT is_demo` (qualquer status).
  - `first_plan`: `meal_plan_versions.published_by` = nutricionista, `client_id` não demo.
  - `active` (nutricionista): existe registro de um paciente P com dia `>=` `(min(published_at) AT TIME ZONE 'America/Sao_Paulo')::date` das versões publicadas por ele para P.

- [ ] **Step 1: testes que falham** em `supabase/tests/activation-funnel.test.ts` (padrão de `admin.test.ts`: `createTestDb`, `asUser`; dados inseridos em `beforeAll`, `created_at` explícito em `profiles`). Um helper `funnel(days=90)` chama como ADMIN e devolve `{ client: Record<key,count>, too_recent, nutritionist: Record<key,count> }`. Casos:
  - `não administrador recebe not_allowed` (`asUser(USER, 'SELECT admin_activation_funnel(90)')` rejeita `/not_allowed/`).
  - `período fora de 30/90/365 é recusado` (`45` rejeita `/invalid_period/`).
  - `demo e admin não contam`: `signed_up` do paciente = número de pacientes reais criados.
  - `cadastro sem confirmação para na etapa 1`: paciente sem `email_confirmed_at` com perfil e registros → conta em `signed_up`, não em `confirmed` nem adiante.
  - `três registros no mesmo dia não são uso de verdade`; `três dias diferentes na primeira semana são`; `dia 8 não conta para a janela`.
  - `"Comi" conta e "Pulei" não`.
  - `mesmo dia em fontes diferentes conta uma vez` (diário + Comi no dia 1, diário no dia 2 → não `active`).
  - `conta com menos de 7 dias vai para too_recent`.
  - `conta fora do período não entra` (`created_at` há 100 dias com `funnel(90)`; entra com `funnel(365)`).
  - Nutricionista: `etapas até o primeiro plano`; `registro antes do plano não é uso de verdade`; `registro depois do plano é`; `registro depois do plano de outro nutricionista não conta`; `paciente demo não faz o nutricionista avançar`.
  - `a resposta não traz ids`: `JSON.stringify(resultado)` não contém nenhum dos UUIDs do teste.

- [ ] **Step 2:** `npx vitest run supabase/tests/activation-funnel.test.ts` → Expected: FAIL (`function admin_activation_funnel(integer) does not exist`).

- [ ] **Step 3:** escrever a migration e ajustar o harness (coluna + lista).

- [ ] **Step 4:** `npx vitest run supabase/tests` → Expected: todos passam (293 + novos).

- [ ] **Step 5: commit** `MET: activation funnel function (admin only, counts only)`.

### Task 2: lógica pura, serviço, tipos e textos

**Files:**
- Create: `src/lib/activation-funnel.ts`, `src/lib/__tests__/activation-funnel.test.ts`
- Modify: `src/services/admin.ts`, `src/types/database.ts` (RPC `admin_activation_funnel: { Args: { p_days: number }; Returns: Json }`), `src/lib/i18n/pt.ts`, `src/lib/i18n/en.ts`

**Interfaces:**
- Consumes: JSON da Task 1.
- Produces:
  - `type FunnelDays = 30 | 90 | 365`; `type FunnelStep = { key: string; count: number }`; `type ActivationFunnel = { days: FunnelDays; client: { steps: FunnelStep[]; too_recent: number }; nutritionist: { steps: FunnelStep[] } }`.
  - `adminActivationFunnel(days: FunnelDays): Promise<ActivationFunnel>` em `src/services/admin.ts` (via `rpc`).
  - `funnelRows(steps: FunnelStep[]): { key: string; count: number; pctOfStart: number; dropped: number; isBiggestDrop: boolean }[]` em `src/lib/activation-funnel.ts`. `pctOfStart` inteiro arredondado (0 quando a etapa 1 é 0); `dropped` = contagem da etapa anterior − desta (0 na primeira); maior queda = maior `dropped / anterior` entre etapas com anterior > 0; empate fica com a primeira; nenhuma queda > 0 → nenhuma marcada.
  - i18n `adminPanel.funnel`: `title` "Funil de ativação", `subtitle` "Contas criadas nos últimos {days} dias, sem demonstração nem administradores", `period30/90/365` "30 dias"/"90 dias"/"1 ano", `client` "Pacientes", `nutritionist` "Nutricionistas", `dropped` "{n} pararam aqui", `biggestDrop` "Maior queda", `tooRecent` "{n} ainda no prazo de 7 dias", `empty` "Nenhuma conta criada no período", `loadError`; `steps.client.*` ("Criou a conta", "Confirmou o e-mail", "Preencheu o perfil de saúde", "Primeiro registro", "Registrou em 3 dias na 1ª semana"), `steps.nutritionist.*` ("Criou a conta", "Confirmou o e-mail", "Enviou o CRN", "CRN aprovado", "Primeiro paciente", "Publicou o primeiro plano", "Paciente registrou depois do plano"). Inglês equivalente.

- [ ] **Step 1: testes que falham** em `activation-funnel.test.ts`: `[10,8,2,1]` → `pctOfStart [100,80,20,10]`, `dropped [0,2,6,1]`, maior queda na terceira; `[0,0,0]` → tudo 0 e nenhuma marcada; `[5,5,5]` → nenhuma marcada; empate `[10,5,5,...]` vs mesma taxa depois → a primeira.
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/activation-funnel.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** implementar `funnelRows`, serviço, tipo e textos.
- [ ] **Step 4:** mesmo comando → PASS; `npx tsc --noEmit -p .` sem erro (os dois idiomas com as mesmas chaves).
- [ ] **Step 5: commit** `MET: funnel rows logic, service and texts`.

### Task 3: bloco na Visão geral

**Files:**
- Create: `src/components/admin/ActivationFunnel.tsx`
- Modify: `src/components/admin/AdminOverview.tsx` (renderiza `<ActivationFunnel />` depois dos totais)

**Interfaces:**
- Consumes: `adminActivationFunnel`, `funnelRows`, textos da Task 2.
- Produces: `export function ActivationFunnel(): JSX.Element`.

- [ ] **Step 1:** componente: `.surface` com título `font-display text-xl`, subtítulo, seletor de período em 3 pílulas (`aria-pressed`, `tap-target`, padrão 90); carrega ao trocar; carregando = `LoadingSpinner`; erro = `loadError`; etapa 1 = 0 → `empty`. Dois funis (`md:grid-cols-2`, empilhados no celular), cada um com subtítulo e uma linha por etapa: nome, número, barra (largura = `pctOfStart%`, `bg-emerald-500`, animação só de largura com "menos movimento"), e quando `dropped > 0` o texto `dropped` em cinza; a linha com `isBiggestDrop` leva o selo "Maior queda" (`bg-accent-soft text-accent-ink`). Paciente mostra `tooRecent` abaixo quando > 0. Barra com `role="img"` e `aria-label` "{nome}: {n} ({pct}%)".
- [ ] **Step 2:** `npx tsc --noEmit -p .` e `npx eslint src/components/admin` sem erro; `npx vitest run` tudo passa.
- [ ] **Step 3:** conferir na tela: só depois da migration aplicada (Task 4). Antes disso, captura headless do `/admin` com a RPC simulada (`page.route` devolvendo um JSON de exemplo), claro e escuro, celular e computador; olhar a captura.
- [ ] **Step 4: commit** `MET: activation funnel block in admin overview`.

### Task 4: publicar (cada passo com autorização do Pedro)

- [ ] `npm run db:status` (simulação) → só `20261211120000_activation_funnel.sql` pendente; com o OK do Pedro, `npm run db:push`.
- [ ] Conferir que a função existe: `npm run db:query` com `SELECT proname FROM pg_proc WHERE proname = 'admin_activation_funnel'` (o usuário do script não é admin; números reais não são lidos nem repetidos na conversa). O Pedro olha o bloco no `/admin` dele.
- [ ] Atualizar `docs/ESTADO_DO_PROJETO.md` (seções 3, 4, 5, data; MET sai de "Próximos passos", falhas ficam como item).
- [ ] Commit e push com OK do Pedro; check "Workers Builds: app"; `npm run test:e2e:prod`.
