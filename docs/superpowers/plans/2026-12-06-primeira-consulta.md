# Primeira consulta sem vínculo: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** paciente sem vínculo pede a primeira consulta pelo Encontrar nutricionistas / perfil público; o aceite cria vínculo + consulta numa transação.

**Architecture:** alarga o pedido de consulta de AGEN B (`appointment_requests`, `request_appointment`, `available_slots`, `answer_appointment_request`) com a marca `first_visit` e regras no banco; uma função nova diz à tela com quem dá para marcar; telas reaproveitam `SlotPicker`, `BookButton` e `AppointmentRequestsPanel`.

**Tech Stack:** Postgres/Supabase (RLS, SECURITY DEFINER), testes de banco em PGlite (`supabase/tests/harness.ts`), React + TS, Edge Function Deno (`send-push`).

**Spec:** `docs/superpowers/specs/2026-12-06-primeira-consulta-design.md`

## Global Constraints

- Toda regra no banco; nunca abrir leitura de `profiles` para quem não é paciente.
- Antes do aceite o nutricionista vê só nome, horário e observação.
- Erros: `request_limit` (novo), `slot_taken`, `not_allowed`, `patient_limit`, `operation_conflict` (já existem).
- Limites: 1 pedido `first_visit` aberto por paciente (todos os nutricionistas); 5 `first_visit` criados em 7 dias; 7 dias após recusa do mesmo nutricionista (expirado não conta).
- Regra 1 (recebe primeira consulta): `user_type='Nutritionist'`, `crn_status='approved'`, `coalesce(profile_visibility,'public')='public'`, `coalesce(accepting_new_clients,true)`, `has_feature(id,'nutritionist_pro')`, `availability_settings.accepting_requests`, existe `availability_rules`.
- Frase de consentimento (pt): "Se {name} aceitar, vocês ficam vinculados e {name} passa a ver seu diário, plano e perfil de saúde. Você pode encerrar o vínculo quando quiser."
- Push nunca leva a observação. Publicar `send-push` e `db:push`: autorizado pelo Pedro só o `send-push` (06/12); `db:push`, commit e push pedem autorização.
- Migration nova: `supabase/migrations/20261209120000_first_visit_requests.sql` (uma só, construída nas Tasks 2 e 3).
- Visual: selo em `accent`/`accent-ink`, botão pequeno com `tap-target`; acessibilidade sem violação grave.

## Review Focus

1. Dois pedidos simultâneos do mesmo paciente a nutricionistas diferentes: só um passa (trava por paciente) → teste na Task 2.
2. Aceite cujo INSERT da consulta dá `slot_taken`: nenhum vínculo sobra → teste na Task 3.
3. Nutricionista que já foi vinculado e encerrou: pedido é `first_visit` e o aceite reativa a linha → teste na Task 3.
4. Paciente com vínculo ativo usando o fluxo de sempre: pedido continua `first_visit=false` e a leitura de sempre vale → teste na Task 2.
5. Visitante (sem login) ou nutricionista logado em Encontrar nutricionistas: nenhuma chamada à função nova; visitante vê "Agendar consulta" que abre entrar/cadastrar, nutricionista não vê botão → teste na Task 5.

---

### Task 1: `send-push` com primeira consulta e encerramento (e publicar)

**Files:**
- Modify: `supabase/functions/send-push/index.ts:131-134`

**Interfaces:**
- Produces: conteúdo do aviso lido: `appointment_requested` com `d.first_visit === true`; `appointment_request_answered` com `d.status === 'unavailable'`.

- [ ] **Step 1:** em `appointment_requested`, quando `d.first_visit`: `{ title: "Pedido de primeira consulta", body: \`${name} pediu uma primeira consulta: ${when(d.starts_at)}\`, url: "/perfil?tab=agenda" }`; sem a marca, igual a hoje.
- [ ] **Step 2:** em `appointment_request_answered`, quando `d.status === 'unavailable'`: `{ title: "Pedido de consulta encerrado", body: \`${name} não está recebendo consultas agora. Procure outro nutricionista.\`, url: "/nutricionistas" }` (conferir a rota real da página em `src/App.tsx`); sem a marca, igual a hoje.
- [ ] **Step 3:** conferir tipos: `npx deno check supabase/functions/send-push/index.ts` se houver deno; senão `npx tsc --noEmit` do projeto não cobre a função, então revisar o diff. Expected: sem erro.
- [ ] **Step 4:** publicar (autorizado): `npx supabase functions deploy send-push --project-ref ptmfcodrlfufrzkxrtxg`. Expected: "Deployed Functions ... send-push". Anotar a versão.
- [ ] **Step 5:** commit local (sem push): `send-push: first-visit request and unavailable texts`.

### Task 2: migration, parte 1: pedir sem vínculo

**Files:**
- Create: `supabase/migrations/20261209120000_first_visit_requests.sql`
- Test: `supabase/tests/first-visit.test.ts` (padrão de `supabase/tests/availability.test.ts`: `createTestDb`, `asUser`, `save_availability`)

**Interfaces:**
- Produces (SQL):
  - `appointment_requests.first_visit boolean NOT NULL DEFAULT false`, `appointment_requests.client_name text NOT NULL DEFAULT ''`; `resolution` CHECK ganha `'unavailable'`.
  - `public.accepts_first_visits(p_nutritionist uuid) RETURNS boolean` (regra 1; STABLE SECURITY DEFINER; sem EXECUTE para anon/authenticated).
  - `public.first_visit_options(p_nutritionists uuid[]) RETURNS TABLE (nutritionist_id uuid, full_name text, duration_min smallint, mode text, timezone text)`: só autenticado; devolve os ids que passam em `accepts_first_visits` e com quem o usuário (Client) não tem vínculo ativo; no máximo 100 ids.
  - `request_appointment(uuid, timestamptz, text)` mesma assinatura: sem vínculo ativo exige `user_type='Client'` + `accepts_first_visits`, aplica os limites, grava `first_visit=true`; sempre grava `client_name = profile_name(uid)`; aviso leva `first_visit`.
  - `available_slots(uuid)`: terceiro ramo `ELSIF accepts_first_visits(p) AND caller é Client`.
  - Política de SELECT: acrescenta `(first_visit AND nutritionist_id = auth.uid())` e `(first_visit AND client_id = auth.uid())`.

- [ ] **Step 1: testes que falham**, em `describe('primeira consulta: pedir')`:
  - `it('paciente sem vínculo vê horários e pede; pedido nasce first_visit com client_name')` → `first_visit === true`, `client_name` igual ao nome do perfil.
  - `it('recusa quem não passa na regra 1')`: cada caso troca um campo (CRN `pending`, perfil `private`, `accepting_new_clients=false`, sem Premium, `accepting_requests=false`) → `request_appointment` rejeita com `not_allowed` e `available_slots` também.
  - `it('nutricionista não pede primeira consulta')` → `not_allowed`.
  - `it('um first_visit aberto por paciente')`: segundo pedido a outro nutricionista → `request_limit`.
  - `it('cinco first_visit em 7 dias')`: 5 criados (desistindo entre um e outro) → sexto `request_limit`.
  - `it('espera de 7 dias só depois de recusa')`: recusado → novo pedido ao mesmo `request_limit`; outro pedido expirado (`status='expired'` via UPDATE como superusuário) → novo pedido passa.
  - `it('com vínculo ativo o pedido segue normal')` → `first_visit === false`.
  - `it('nutricionista lê o pedido first_visit mas não lê o perfil do paciente')`: `SELECT ... FROM appointment_requests` devolve 1; `SELECT FROM profiles WHERE id = paciente` devolve 0; `health_profiles`/diário 0.
  - `it('first_visit_options devolve só os elegíveis sem vínculo')` → lista com o elegível, sem o de vínculo ativo e sem o inelegível; chamada como anon falha.
- [ ] **Step 2:** `npx vitest run supabase/tests/first-visit.test.ts` → Expected: FAIL (coluna/funções não existem).
- [ ] **Step 3:** escrever a migration. Ordem de travas em `request_appointment`: primeiro `pg_advisory_xact_lock(hashtextextended('first_visit:' || v_uid, 0))` (só quando `first_visit`), depois a trava por par que já existe. Comentário de cabeçalho no estilo das migrations anteriores (o que muda e por quê).
- [ ] **Step 4:** `npx vitest run supabase/tests/first-visit.test.ts supabase/tests/availability.test.ts` → Expected: PASS (AGEN B continua verde).
- [ ] **Step 5:** commit local: `db: first-visit appointment requests (request side)`.

### Task 3: migration, parte 2: aceite cria vínculo; CRN revogado encerra

**Files:**
- Modify: `supabase/migrations/20261209120000_first_visit_requests.sql`
- Test: `supabase/tests/first-visit.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces: `answer_appointment_request(uuid, text, int)` mesma assinatura e retorno; `end_links_on_crn_revoked()` também encerra `first_visit` pendentes com `status='canceled', resolution='unavailable'` e avisa com `appointment_request_answered` `{name, starts_at, status:'unavailable'}`.

- [ ] **Step 1: testes que falham**, `describe('primeira consulta: responder')`:
  - `it('aceite cria vínculo ativo, consulta e anamnese')` → `nutritionist_clients.status='active'` com `consent_at` preenchido, `appointments` 1, anamnese existe, aviso `appointment_scheduled` ao paciente.
  - `it('aceite com slot_taken não deixa vínculo')` (consulta marcada à mão no mesmo horário antes do aceite) → erro `slot_taken`, `nutritionist_clients` 0 linhas, pedido segue `pending`.
  - `it('aceite reativa vínculo encerrado')` → mesma linha volta a `active`, `ended_at` nulo.
  - `it('aceite recusa sem CRN aprovado')` → `not_allowed`.
  - `it('aceite no limite grátis dá patient_limit e o pedido fica aberto')` (tirar Premium, 5 vínculos ativos).
  - `it('recusa não cria vínculo')`.
  - `it('CRN revogado encerra first_visit pendentes com unavailable')` → `status='canceled'`, `resolution='unavailable'`, aviso ao paciente.
  - `it('perfil privado não encerra pedido aberto e o nutricionista ainda responde')`.
- [ ] **Step 2:** rodar → Expected: FAIL.
- [ ] **Step 3:** implementar: no aceite, `first_visit` troca a conferência `is_my_patient` por `nutritionist_id = auth.uid()` + CRN aprovado + (`patient_limit_reached` → `patient_limit`); INSERT/UPSERT do vínculo como em `redeem_nutritionist_invite` (último em `20261130120000_security_low_findings.sql`), depois a consulta no mesmo bloco `BEGIN ... EXCEPTION WHEN exclusion_violation THEN RAISE EXCEPTION 'slot_taken'` envolvendo os dois (a exceção desfaz o vínculo). Recusar `first_visit`: mesma conferência sem o limite.
- [ ] **Step 4:** `npx vitest run supabase/tests` → Expected: todos PASS.
- [ ] **Step 5:** commit local: `db: accepting a first-visit request creates the care link`.

### Task 4: serviço, tipos e textos

**Files:**
- Modify: `src/services/availability.ts`, `src/types/database.ts`, `src/lib/i18n/pt.ts`, `src/lib/i18n/en.ts`, tradução de erros (onde `slot_taken` é traduzido; `grep -rn slot_taken src/lib`)
- Test: `src/services/__tests__/` ou `src/lib/__tests__/` conforme existir para `availability.ts`

**Interfaces:**
- Produces:
  - `AppointmentRequest` ganha `firstVisit: boolean`; `clientName` passa a vir de `client_name` (junção com `profiles` do cliente sai do `COLUMNS`; a do nutricionista fica).
  - `firstVisitOptions(nutritionistIds: string[]): Promise<BookingOption[]>` (vazio sem chamada quando a lista é vazia).
  - Chaves i18n: `booking.firstVisitConsent` (com `{name}`), `booking.firstVisitBadge` ("Primeira consulta"), `booking.firstVisitAcceptHint` ("Ao aceitar, a pessoa vira sua paciente."), `booking.loginToBook` ("Entre para agendar"), erros `request_limit` ("Você já tem um pedido de primeira consulta esperando resposta, ou fez muitos pedidos esta semana."), notificações `appointment_requested` com primeira consulta e `appointment_request_answered` `unavailable` no sino.
- [ ] **Step 1:** teste do mapeamento `toRequest` (linha com `client_name`, `first_visit`) → `clientName`, `firstVisit`; teste de `firstVisitOptions([])` sem chamada ao supabase.
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar. **Step 4:** `npx vitest run` e `npx tsc --noEmit` → PASS / 0 erros.
- [ ] **Step 5:** commit local: `first-visit requests: service, types and copy`.

### Task 5: telas do paciente

**Files:**
- Modify: `src/hooks/useBookable.ts`, `src/pages/NutritionistsPage.tsx`, `src/pages/NutritionistProfilePage.tsx`, `src/components/care/Booking.tsx` (`SlotPicker`, `BookButton`, `BookAppointment`), ação "sem nutricionista" em `src/lib/next-actions.ts` / `src/hooks/useNextActions.ts`
- Test: `src/lib/__tests__/next-actions.test.ts`; lógica nova de visibilidade do botão em função pura testável

**Interfaces:**
- Consumes: `firstVisitOptions`, `BookingOption`, `AppointmentRequest.firstVisit`.
- Produces: `useBookable(listedIds?: string[])` devolve também `firstVisit: Map<string, BookingOption>`; função pura `bookAction(params: { loggedIn: boolean; isClient: boolean; linked?: BookingOption; firstVisit?: BookingOption; pending: boolean }): 'book' | 'firstVisit' | 'pending' | 'login' | 'none'`.
- [ ] **Step 1:** testes de `bookAction`: visitante com nutricionista elegível → `'login'` (a página só sabe elegibilidade para logado: visitante vê o botão para todo nutricionista com `accepting_new_clients`, o banco decide depois de entrar); nutricionista logado → `'none'`; vínculo com pedidos abertos → `'book'`; elegível sem vínculo → `'firstVisit'`; pedido aberto → `'pending'`. Teste de next-actions: pedido `first_visit` aberto substitui a ação "sem nutricionista".
- [ ] **Step 2:** rodar → FAIL. **Step 3:** implementar: `SlotPicker` com `option` + `firstVisit` mostra `booking.firstVisitConsent` acima do enviar; `'login'` abre a janela de entrar que já existe (`AuthModal` via store do cabeçalho). **Step 4:** `npx vitest run`, `npx tsc --noEmit`, `npx eslint src` → PASS.
- [ ] **Step 5:** conferência por captura (headless) com lista simulada, claro e escuro, celular e computador; salvar em `.impeccable/` (fora do Git).
- [ ] **Step 6:** commit local: `patients can request a first appointment from Find nutritionists`.

### Task 6: tela do nutricionista

**Files:**
- Modify: `src/components/care/Booking.tsx` (`AppointmentRequestsPanel`)
- Test: `e2e/acessibilidade.e2e.ts` (já cobre Painel e Agenda)

- [ ] **Step 1:** pedido com `firstVisit`: selo `booking.firstVisitBadge` (`bg-accent-soft text-accent-ink`), sem link para a ficha, linha `booking.firstVisitAcceptHint` junto do "Aceitar"; erro `patient_limit` com a frase que o convite já usa. Após aceitar, recarregar a lista de pacientes (o `onChanged` existente).
- [ ] **Step 2:** `npx tsc --noEmit`, `npx vitest run`, `npx playwright test` → Expected: tudo PASS (27+).
- [ ] **Step 3:** commit local: `nutritionists see first-visit requests in Agenda and Panel`.

### Task 7: publicar e registrar

- [ ] **Step 1:** `npm run db:status` → Expected: só `20261209120000_first_visit_requests.sql` pendente. Mostrar ao Pedro em uma linha o que ela muda e **pedir autorização** para `npm run db:push`.
- [ ] **Step 2 (após autorização):** `npm run db:push` → aplicada.
- [ ] **Step 3:** atualizar `docs/ESTADO_DO_PROJETO.md` (seções 3, 4, 5, 6 e data): frente 6 feita; tirar de "Próximos passos" o item de 09/12 "Agendar consulta de paciente sem vínculo"; regra nova na seção 6 (limites, `first_visit`, CRN revogado encerra).
- [ ] **Step 4:** pedir autorização para commit e push; depois do push, check "Workers Builds: app" e `npm run test:e2e:prod`.
