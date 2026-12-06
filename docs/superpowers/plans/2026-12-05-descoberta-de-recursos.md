# Descoberta de recursos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cartão "Comece por aqui" (paciente e nutricionista), dicas no momento certo (uma por tela) e telas vazias com ação, para as pessoas descobrirem os recursos do NutriChef.

**Architecture:** Um registro local de "recurso usado" (`feature-usage.ts`, localStorage) alimenta duas peças: o cartão `StartHere` (itens calculados por função pura `start-here.ts`, mais contagens leves no banco) e a dica `FeatureTip` (regra pura em `feature-tips.ts`). Os recursos chamam `markFeatureUsed` no ponto de sucesso.

**Tech Stack:** React 18 + TypeScript + Tailwind + Zustand; Supabase JS; Vitest; Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-descoberta-de-recursos-design.md`

## Global Constraints

- Sem migration; nada novo no CSP.
- Textos em `src/lib/i18n/pt.ts` e `en.ts` (mesma chave nos dois).
- Visual: `.surface`, `accent`/`accent-soft`/`accent-ink`, sem caixa dentro de caixa, sem rótulo em caixa alta; cabe em 320 px.
- localStorage sempre em `try/catch`: sem armazenamento, nada quebra.
- Chaves: `nc-features-used:{id}`, `nc-tips-dismissed:{id}`, `nc-start-here-hidden:{id}`, `nc-start-here-first:{id}`. A antiga `nc-getting-started-hidden:{id}` não muda de papel (lida em `NextActions.tsx:42`).
- Cartão some 30 dias depois da **primeira exibição** neste aparelho; vale para contas novas e antigas.
- Commit só com autorização do Pedro (regra do projeto): os passos "Commit" abaixo ficam como "deixar pronto para commit".

## Review Focus

1. localStorage indisponível ou com JSON corrompido em `nc-features-used` → tudo funciona como "nada usado", sem erro (teste em Task 1).
2. Contagens no banco falham (rede/RLS) → cartão aparece só com o uso local, sem mensagem de erro (teste em Task 2: sinais `undefined` não marcam nada).
3. Nutricionista sem nenhum paciente → itens "plano" e "check-ins" levam ao convite, não a uma ficha inexistente (teste em Task 2).
4. Recurso usado em outra aba → cartão aberto atualiza (evento `nc-feature-used`; teste em Task 1).
5. Cartão e dica do mesmo recurso na mesma tela → dica não aparece (teste em Task 5).

---

### Task 1: Registro de uso

**Files:**
- Create: `src/lib/feature-usage.ts`
- Test: `src/lib/__tests__/feature-usage.test.ts`

**Interfaces:**
- Produces:
  - `type FeatureId = 'plan_view' | 'shopping_from_plan' | 'nutribot' | 'photo_calories' | 'pantry' | 'cooking_mode' | 'pro_profile' | 'invite' | 'plan_builder' | 'office_hours' | 'checkins' | 'report' | 'portions'`
  - `markFeatureUsed(userId: string | undefined, id: FeatureId): void` — grava e dispara `window` event `nc-feature-used`
  - `usedFeatures(userId: string): Set<FeatureId>`
  - `useUsedFeatures(userId: string | undefined): Set<FeatureId>` — hook que relê no evento e no `storage`
  - `isTipDismissed(userId: string, tip: string): boolean`, `dismissTip(userId: string, tip: string): void`

- [ ] **Step 1: Testes que falham**
  - `marca e lê`: `markFeatureUsed('u1','pantry')` → `usedFeatures('u1').has('pantry') === true`; `usedFeatures('u2').size === 0`.
  - `sem userId não faz nada`: `markFeatureUsed(undefined,'pantry')` não lança.
  - `JSON corrompido`: `localStorage.setItem('nc-features-used:u1','{x')` → `usedFeatures('u1').size === 0`.
  - `sem localStorage`: com `getItem/setItem` lançando, `markFeatureUsed` e `usedFeatures` não lançam.
  - `evento`: listener em `nc-feature-used` recebe `detail === { userId:'u1', id:'pantry' }`.
  - `dica dispensada`: `dismissTip('u1','diary_photo')` → `isTipDismissed('u1','diary_photo') === true`.
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/feature-usage.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar em `src/lib/feature-usage.ts`.
- [ ] **Step 4:** Mesmo comando → PASS.

### Task 2: Itens do "Comece por aqui" (função pura) e contagens

**Files:**
- Create: `src/lib/start-here.ts`, `src/services/start-here.ts`
- Test: `src/lib/__tests__/start-here.test.ts`

**Interfaces:**
- Consumes: `FeatureId` (Task 1).
- Produces:
  - `interface StartHereSignals { crnApproved?: boolean; profileComplete?: boolean; patients?: number; firstPatientId?: string | null; hasNutritionistPlan?: boolean; hasOfficeHours?: boolean; hasCheckins?: boolean; hasAiChat?: boolean }`
  - `interface StartHereItem { id: FeatureId | 'crn'; to: string; done: boolean; premium: boolean }`
  - `startHereItems(role: 'client' | 'nutritionist', signals: StartHereSignals, used: Set<FeatureId>, opts: { premium: boolean }): StartHereItem[]`
  - `startHereVisible(now: number, firstShown: number | null, hidden: boolean, items: StartHereItem[]): boolean` — `false` se escondido, se tudo `done`, ou se `firstShown` existe e `now - firstShown > 30 dias`.
  - `loadStartHereSignals(role, userId): Promise<StartHereSignals>` em `src/services/start-here.ts`: só `select('id', { count: 'exact', head: true })` — paciente: `ai_conversations` (user); nutricionista: `meal_plans` (`created_by`), `availability_settings` (`nutritionist_id`), `checkin_schedules` (`nutritionist_id`). Cada contagem falha sozinha → campo `undefined`.
- Itens e destinos (ordem fixa):
  - client: `plan_view` → `/perfil?tab=plan` (done: só pelo uso) · `shopping_from_plan` → `/perfil?tab=plan` · `nutribot` → `/mentoria-ia` (done: used ou `hasAiChat`; premium) · `photo_calories` → `/perfil?tab=nutrition&adicionar=1` (premium) · `pantry` → `/#o-que-tem-em-casa` (âncora `id="o-que-tem-em-casa"` posta em `PantrySearch` na Task 4) · `cooking_mode` → `/` .
  - nutritionist: `crn` → `/perfil?tab=account` (done: `crnApproved`) · `pro_profile` → `/perfil?tab=professional` (done: `profileComplete`) · `invite` → `/perfil?tab=patients&convidar=1` (done: used ou `patients > 0`) · `plan_builder` → `firstPatientId ? /perfil?tab=patients&paciente=<id>&ver=plan : /perfil?tab=patients&convidar=1` (done: used ou `hasNutritionistPlan`) · `office_hours` → `/perfil?tab=agenda&secao=horarios` (done: used ou `hasOfficeHours`; premium) · `checkins` → igual a `plan_builder` com `ver=checkins` (done: used ou `hasCheckins`; premium).
  - `premium` do item = recurso pago **e** `opts.premium === false`.

- [ ] **Step 1: Testes que falham**
  - `paciente tem 6 itens na ordem`: ids `['plan_view','shopping_from_plan','nutribot','photo_calories','pantry','cooking_mode']`.
  - `nutricionista tem 6 itens`: ids `['crn','pro_profile','invite','plan_builder','office_hours','checkins']`.
  - `uso local marca done`: `used = new Set(['pantry'])` → item `pantry.done === true`.
  - `sinal marca done`: `{ hasAiChat: true }` → `nutribot.done`; `{ patients: 2 }` → `invite.done`.
  - `sinal ausente não marca`: `{}` e `used` vazio → nenhum `done` exceto nada.
  - `sem paciente leva ao convite`: `plan_builder.to === '/perfil?tab=patients&convidar=1'`; com `firstPatientId:'p1'` → `'/perfil?tab=patients&paciente=p1&ver=plan'`.
  - `coroa só sem Premium`: `nutribot.premium === true` com `{premium:false}`, `false` com `{premium:true}`.
  - `startHereVisible`: escondido → false; tudo done → false; `firstShown = now - 31 dias` → false; `firstShown = null` → true; `now - 5 dias` → true.
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/start-here.test.ts` → FAIL.
- [ ] **Step 3:** Implementar `start-here.ts` e `services/start-here.ts` (o serviço sem teste unitário: só monta consultas).
- [ ] **Step 4:** Mesmo comando → PASS.

### Task 3: Cartão `StartHere` nos dois painéis

**Files:**
- Create: `src/components/profile/StartHere.tsx`
- Modify: `src/components/profile/NutritionistDashboard.tsx:96-102` (troca `GettingStarted` por `StartHere`), `src/components/profile/ClientDashboard.tsx:94` (acima de `NextActions`)
- Delete: `src/components/profile/GettingStarted.tsx` (fica `src/lib/getting-started.ts`, usado por `NextActions`)
- Modify: `src/lib/i18n/pt.ts`, `src/lib/i18n/en.ts` — bloco `startHere` (título "Comece por aqui", progresso "{n} de {total}", "Experimentar", "Esconder", e por item `title` + `hint` de uma frase; `inviteFirst` "Convide um paciente primeiro").

**Interfaces:**
- Consumes: `startHereItems`, `startHereVisible`, `loadStartHereSignals` (Task 2); `useUsedFeatures` (Task 1).
- Produces: `<StartHere role="client" | "nutritionist" signals={Partial<StartHereSignals>} />` — o painel passa o que já tem (nutricionista: `crnApproved`, `profileComplete`, `patients` e `firstPatientId` do que já carrega); o cartão completa com `loadStartHereSignals`.

- [ ] **Step 1:** Implementar: `.surface`, título h2, "3 de 6" com barra fina, lista com divisórias (`divide-y`), item feito riscado com ícone de check, item pendente com hint + botão "Experimentar" (`Link`), coroa nos `premium`, X "Esconder" grava `nc-start-here-hidden`. Na primeira renderização visível grava `nc-start-here-first` (se não existir). Entrada `.rise-in`.
- [ ] **Step 2:** `npx tsc -b` → 0 erros; `npx eslint src/components/profile` → 0 erros.
- [ ] **Step 3:** Captura no celular (390) e computador (1280), claro e escuro, nos dois papéis da demo: cartão cabe sem rolagem lateral.

### Task 4: Marcar uso nos 13 pontos

**Files (Modify), um `markFeatureUsed(...)` no ponto de sucesso:**
- `src/components/nutrition/DiaryFoodForms.tsx:152` → `photo_calories` (id via `useAuthStore`)
- `src/components/ai/AIChatInterface.tsx:113` → `nutribot` (só se a última mensagem do usuário foi gravada: `store/ai.ts:193` pode sair calado)
- `src/components/recipes/PantrySearch.tsx:51` → `pantry` (id via `useAuthStore`); a seção ganha `id="o-que-tem-em-casa"` e `scroll-mt-24`
- `src/components/RecipeDetails.tsx:723` → `cooking_mode`; troca de porção no mesmo arquivo → `portions`
- `src/components/plans/PlansSection.tsx:304` → `shopping_from_plan`; plano do paciente renderizado com plano carregado → `plan_view`
- `src/components/plans/MealPlanEditor.tsx:131,296,208` e `src/components/plans/PlanTemplatesPanel.tsx:95` → `plan_builder`
- `src/components/care/Booking.tsx:186` → `office_hours`
- `src/components/checkins/CheckinsSection.tsx:91` (só quando `nextActive === true`) → `checkins`
- `src/components/care/PatientsPanel.tsx:242` → `invite`
- `src/components/care/PatientDetail.tsx:97`, `src/components/profile/SelfReportCard.tsx:41` → `report`

- [ ] **Step 1:** Inserir as chamadas.
- [ ] **Step 2:** `npx tsc -b` e `npx vitest run` → tudo passa.

### Task 5: Dicas `FeatureTip`

**Files:**
- Create: `src/lib/feature-tips.ts`, `src/components/common/FeatureTip.tsx`
- Test: `src/lib/__tests__/feature-tips.test.ts`
- Modify (uma dica cada): `NutritionDiary.tsx` (formulário de adicionar: `diary_photo`), `PlansSection.tsx` (plano do paciente: `plan_shopping`), `RecipeDetails.tsx` (perto do modo cozinha: `recipe_cooking`), `ChatThread.tsx` do paciente (`chat_booking`, só se `useBookable().options` tem o nutricionista), `PlansSection.tsx:429` editor vazio do nutricionista (`editor_generator`), `PatientDetail.tsx` aba Resumo (`patient_checkins`, se check-ins desligados), `Agenda.tsx` semana sem consultas (`agenda_requests`).
- Modify: i18n bloco `tips` (texto de uma frase + rótulo da ação por dica; "Entendi").

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `type TipId = 'diary_photo' | 'plan_shopping' | 'recipe_cooking' | 'chat_booking' | 'editor_generator' | 'patient_checkins' | 'agenda_requests'`
  - `TIPS: Record<TipId, { feature: FeatureId | null }>` (`chat_booking`, `agenda_requests` sem feature → só "Entendi" esconde)
  - `tipVisible(tip: TipId, used: Set<FeatureId>, dismissed: boolean, startHereShowing: Set<FeatureId>): boolean`
  - `<FeatureTip tip={TipId} action?={{ label: string; onClick?: () => void; to?: string }} />`

- [ ] **Step 1: Testes que falham**
  - `some se usado`: `tipVisible('diary_photo', new Set(['photo_calories']), false, new Set()) === false`
  - `some se dispensada`: `tipVisible('diary_photo', new Set(), true, new Set()) === false`
  - `some se o cartão mostra o mesmo recurso`: `tipVisible('recipe_cooking', new Set(), false, new Set(['cooking_mode'])) === false`
  - `aparece no resto`: `tipVisible('editor_generator', new Set(), false, new Set()) === true`
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/feature-tips.test.ts` → FAIL.
- [ ] **Step 3:** Implementar regra + componente (faixa `bg-accent-soft/70`, ícone `Lightbulb`, texto, ação opcional, "Entendi" chama `dismissTip`; `.rise-in`; `role="note"`). `startHereShowing` vem de um store leve exportado por `StartHere` (Zustand `useStartHereStore`: ids pendentes enquanto o cartão está visível).
- [ ] **Step 4:** Mesmo comando → PASS; `npx tsc -b` → 0 erros.

### Task 6: Telas vazias com ação

**Files (Modify):** `NutritionDiary.tsx:497-501` ("Registrar refeição" abre o formulário) · `ProfileTabs.tsx:122,324` (`empty()` aceita ação; favoritos → "Ver receitas" `/`) · `Appointments.tsx:364` (paciente: "Escolher horário" `/perfil#pedir-consulta` se `useBookable` tem opção; senão "Conversar" `/perfil?tab=messages`) · `Agenda.tsx` (semana vazia + pedidos fechados: "Abrir horários") · `PatientDetail.tsx:455,487` ("Enviar mensagem" → `ver=messages`) · `CareTimeline.tsx:317` ("Escrever nota", foca o editor de nota) · `ChatThread.tsx:117` (frase de sugestão da primeira mensagem, sem botão).
- Modify: i18n das ações.

- [ ] **Step 1:** Implementar; ação como botão `ghost` verde abaixo do texto.
- [ ] **Step 2:** `npx tsc -b`, `npx eslint src` → 0 erros.

### Task 7: Teste de tela e registro

**Files:**
- Create: `e2e/descoberta.e2e.ts`
- Modify: `docs/ESTADO_DO_PROJETO.md` (seções 3, 4, 5 e data)

- [ ] **Step 1:** Teste:
  - paciente: `/perfil` mostra heading "Comece por aqui"; clicar "Esconder" → some; `reload()` → continua escondido (limpar `nc-start-here-hidden` antes, via `page.evaluate`).
  - nutricionista: `/perfil` mostra "Comece por aqui" e não mostra "Primeiros passos".
  - dica: nutricionista abre a ficha do paciente da demo na aba Plano; se houver editor vazio, `role=note` visível, "Entendi" → some e não volta no `reload()` (pular com `test.skip` quando a demo já tem plano).
- [ ] **Step 2:** `npx playwright test` → todos passam (19 + novos).
- [ ] **Step 3:** Atualizar o `ESTADO_DO_PROJETO.md`.
