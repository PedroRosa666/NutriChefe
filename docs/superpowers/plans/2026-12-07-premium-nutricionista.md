# Premium Nutricionista no momento certo, plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** página `/premium` própria do nutricionista, pontos de contato levando a ela com contexto, entrada fixa, avisos nos pontos mudos e assinaturas no funil do `/admin`.

**Architecture:** uma função pura decide quem vê convite e em que ordem a página mostra os recursos; a página nova substitui `NutritionistPremium`; os links existentes ganham `?de=`; o banco só muda a função do funil.

**Tech Stack:** React + TS + Tailwind + Zustand, Postgres/Supabase (PGlite), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-premium-nutricionista-design.md`

## Global Constraints

- Convite ao Premium só para nutricionista com `showNutritionistUpsell` verdadeiro: `isNutritionist && loaded && !nutritionistPro && !isDemo && !isAdmin` (`usePremiumStore`).
- Sem janela automática, contagem regressiva ou aviso repetido: um aviso por ponto de contato.
- Texto descreve o app de hoje: PDF "com seu nome e CRN" (não "sua marca"); fila de atenção "completa (grátis mostra 3)"; modelos de plano não aparecem (são grátis).
- `de` ∈ `checkins`, `agenda`, `primeira-consulta`, `ia-plano`, `assistente`, `pdf`, `pacientes`, `fila`, `destaque`; outro valor = ordem padrão.
- Ordem padrão: `pacientes`, `agenda`, `primeira-consulta`, `checkins`, `ia-plano`, `assistente`, `pdf`, `fila`, `destaque`.
- Checkout: `startCheckout({ planId })` atual, plano com `nutritionist_pro`; sem `stripe_price_id` = "Em breve"; volta do Stripe inalterada.
- Visual 09/12: `.surface`, sem caixa dentro de caixa, `accent` só em marca, texto `accent-ink`; título `font-display`; um `h1` por tela; pt e en.
- Migration aplicada só com OK do Pedro; app vai ao ar depois dela.

## Review Focus

1. Nutricionista da demonstração (cortesia) não vê pílula, coroa, aviso do PDF nem linha do perfil → e2e na Task 6.
2. Nutricionista com IA de paciente e sem `nutritionist_pro` em `/mentoria-ia` continua no chat, e a coroa aparece → teste de `mentoringRoute` (Task 2).
3. Assinatura cancelada, de cortesia (sem `stripe_subscription_id`), de demo ou de admin não conta no funil → teste de banco (Task 1).
4. `?de=` com valor inventado ou repetido não quebra a página → teste de `premiumFeatureOrder` (Task 2).
5. Store ainda carregando (`loaded` falso) não mostra convite piscando → teste de `showNutritionistUpsell` (Task 2).

---

### Task 1: assinaturas no funil (banco)

**Files:** Create `supabase/migrations/20261212120000_funnel_premium.sql`; Modify `supabase/tests/harness.ts` (lista), `supabase/tests/activation-funnel.test.ts`.

**Interfaces:** Produces `admin_activation_funnel(p_days int)` com `nutritionist.premium_new` e `nutritionist.premium_active` (inteiros) além do que já devolve.
- `premium_new`: `user_subscriptions` com `stripe_subscription_id IS NOT NULL`, plano cujo `features` contém `nutritionist_pro`, `(started_at AT TIME ZONE 'America/Sao_Paulo')::date > v_today - p_days`, dono `NOT is_demo` e fora de `app_admins`; conta usuários distintos.
- `premium_active`: mesmo filtro de plano/dono, `status = 'active'`, `stripe_subscription_id IS NOT NULL`, `expires_at IS NULL OR expires_at > now()`; usuários distintos; independe do período.

- [ ] Step 1: testes que falham: `assinatura paga no período conta em premium_new (conta antiga também)`; `cortesia sem stripe não conta`; `cancelada conta em premium_new mas não em premium_active`; `assinatura fora do período só conta em premium_active`; `demo e admin não contam`; `plano sem nutritionist_pro não conta`.
- [ ] Step 2: `npx vitest run supabase/tests/activation-funnel.test.ts` → FAIL (`premium_new` undefined).
- [ ] Step 3: migration (`CREATE OR REPLACE` da função inteira, com os dois números; o resto idêntico).
- [ ] Step 4: `npx vitest run supabase/tests` → todos passam.
- [ ] Step 5: commit `Premium: subscriptions in the activation funnel`.

### Task 2: regras puras

**Files:** Create `src/lib/premium-upsell.ts`, `src/lib/__tests__/premium-upsell.test.ts`.

**Interfaces (Produces):**
- `type PremiumFeature = 'pacientes' | 'agenda' | 'primeira-consulta' | 'checkins' | 'ia-plano' | 'assistente' | 'pdf' | 'fila' | 'destaque'`
- `showNutritionistUpsell(s: { isNutritionist: boolean; loaded: boolean; nutritionistPro: boolean; isDemo: boolean; isAdmin: boolean }): boolean`
- `premiumFeatureOrder(de: string | null): { order: PremiumFeature[]; from: PremiumFeature | null }` — `de` válido vai para o topo e vira `from`; inválido = ordem padrão e `from` nulo.
- `premiumLink(de?: PremiumFeature): string` → `/premium` ou `/premium?de=<de>`.
- `premiumRoute(s: { loggedIn: boolean; isNutritionist: boolean }): 'login' | 'patient' | 'page'` (visitante → login; paciente → `/mentoria-ia`; nutricionista → página).
- `mentoringRoute(s: { isNutritionist: boolean; hasAIAccess: boolean }): 'chat' | 'premium' | 'patient-upgrade'` (nutricionista sem IA → `/premium`).

- [ ] Step 1: testes: as 5 regras de `showNutritionistUpsell` (cada condição falsa esconde); `premiumFeatureOrder('checkins')` com `checkins` primeiro e 9 itens sem repetir; `'xyz'` e `null` = ordem padrão; `premiumLink()`; `premiumRoute` três casos; `mentoringRoute` três casos (nutricionista com IA = chat).
- [ ] Step 2: rodar → FAIL (módulo não existe). Step 3: implementar. Step 4: rodar → PASS.
- [ ] Step 5: commit `Premium: upsell rules`.

### Task 3: página `/premium`

**Files:** Create `src/pages/PremiumPage.tsx`, `src/components/premium/NutritionistPremiumPage.tsx`; Modify `src/routes/index.tsx` (rota `premium`), `src/components/ai/AIMentoringPage.tsx` (usa `mentoringRoute`; nutricionista sem IA → `<Navigate to="/premium" replace />`), `worker/index.ts` (`'/premium'` em `privatePaths`), `src/lib/i18n/pt.ts`/`en.ts` (`nutritionistPremium` refeito: 9 recursos com `title`/`text` por chave de `PremiumFeature`, `fromLabel` "Você chegou aqui por: {feature}", `haveTitle` "Você já tem o Premium Nutricionista", `manage` "Gerenciar assinatura", textos atuais de assinar/em breve/grátis); Delete `src/components/ai/NutritionistPremium.tsx`.

- [ ] Step 1: `PremiumPage` decide por `premiumRoute` (`<Navigate to="/login?next=/premium">` / `<Navigate to="/mentoria-ia">`) e, para nutricionista, mostra venda (`showNutritionistUpsell`) ou "Você já tem" (lista dos 9 e link `/perfil?tab=account`). Venda: `h1` com o título, frase `fromLabel` quando `from`, recurso `from` em destaque (primeiro, maior), demais em grade `md:grid-cols-2`, botão assinar com a lógica atual do `NutritionistPremium` (plano, "Em breve", erro), nota do grátis e "Também incluído".
- [ ] Step 2: `npx tsc --noEmit -p tsconfig.app.json`, `npx eslint src`, `npx vitest run src` → limpos.
- [ ] Step 3: commit `Premium: own page for nutritionists at /premium`.

### Task 4: pontos de contato, entrada fixa e pontos mudos

**Files:** Modify `CheckinsSection.tsx` (`premiumLink('checkins')`), `Booking.tsx` (`'agenda'`), `MealPlanEditor.tsx` (`'ia-plano'`, mantém nova aba), `AIAssistantSettings.tsx` (`'assistente'`), `AttentionPanel.tsx` (`'fila'`), `PatientsPanel.tsx` (os dois, `'pacientes'`), `AccountSettings.tsx` e `ProfileCard.tsx` (nutricionista → `premiumLink()`; paciente continua `/mentoria-ia`), `PatientDetail.tsx` (PDF), `EditProfessionalProfile.tsx` (linha), `NutritionistDashboard.tsx` (pílula), `AppHeader.tsx` (coroa), i18n.

- [ ] Step 1: links com `premiumLink(...)`.
- [ ] Step 2: PDF: sem Premium, `PatientDetail` abre janela (`role="dialog"`, padrão `.dialog-in` das outras) com o texto "O relatório em PDF faz parte do Premium Nutricionista.", "Conhecer o Premium" (`premiumLink('pdf')`) e "Agora não"; com Premium segue igual.
- [ ] Step 3: `EditProfessionalProfile`: com `showNutritionistUpsell` e perfil público, linha "Com o Premium, pacientes novos agendam a primeira consulta direto com você e seu perfil aparece no topo de Encontrar nutricionistas." + link `premiumLink('primeira-consulta')`.
- [ ] Step 4: `NutritionistDashboard`: pílula "Premium Nutricionista" (`tap-target`, `bg-accent-soft text-accent-ink`, ícone `Crown`) ao lado do contador de pacientes, `premiumLink()`. `AppHeader`: ícone `Crown` com `aria-label` "Premium Nutricionista" para `showNutritionistUpsell`, link `/premium`, ao lado do ícone da IA (que segue a regra atual).
- [ ] Step 5: tsc, eslint, vitest → limpos. Commit `Premium: touchpoints lead to /premium with context`.

### Task 5: assinaturas na tela do funil

**Files:** Modify `src/lib/activation-funnel.ts` (tipo `nutritionist: { steps; premium_new: number; premium_active: number }`), `src/components/admin/ActivationFunnel.tsx`, i18n (`funnel.premium` "Assinaram o Premium no período: {n} · Ativas hoje: {m}").

- [ ] Step 1: linha abaixo do funil do nutricionista (como `tooRecent`, mas `text-sm` e cor normal). Mesmo no estado `empty` de contas novas, a linha aparece (não depende da turma): `empty` passa a esconder só os funis.
- [ ] Step 2: tsc/eslint/vitest; captura do bloco com dados simulados (claro e escuro). Commit `Premium: subscriptions line in admin funnel`.

### Task 6: testes de tela e capturas

**Files:** Modify `e2e/acessibilidade.e2e.ts` (`/premium` em `SCREENS`, nutricionista), um e2e do nutricionista existente ou novo `e2e/premium.e2e.ts`.

- [ ] Step 1: `e2e/premium.e2e.ts`: nutricionista da demonstração (cortesia Premium) em `/premium` vê "Você já tem o Premium Nutricionista"; no Painel não há pílula nem coroa (`getByRole('link', { name: 'Premium Nutricionista' })` com contagem 0); paciente da demonstração em `/premium` vai para `/mentoria-ia`.
- [ ] Step 2: captura headless com `my_premium` simulado como grátis (`page.route`): `/premium?de=checkins` (claro/escuro, celular/computador), Painel com pílula, cabeçalho com coroa, janela do PDF, linha do perfil profissional. Olhar e corrigir.
- [ ] Step 3: `npx playwright test` local → todos passam (o local usa o banco do site: rodar depois da migration, Task 7). Commit `Premium: e2e and accessibility`.

### Task 7: publicar (cada passo com OK do Pedro)

- [ ] `npm run db:status` → só `20261212120000`; `npm run db:push`; conferir `pg_proc`.
- [ ] ESTADO (seções 3, 4, 5, data; item 12 sai dos próximos passos; opção C fica registrada).
- [ ] Commit, push (`gh auth switch` para `PedroRosa666`), check "Workers Builds: app", `npm run test:e2e:prod`.
