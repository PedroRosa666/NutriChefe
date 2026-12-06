# Enxugar telas grandes: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resumo da ficha vira quadro do agora com o resto recolhido; editor de plano sem caixa dentro de caixa; metas do diário em uma linha com "Ajustar".

**Architecture:** Cálculo do quadro numa função pura (`src/lib/patient-snapshot.ts`); recolhidos num componente `Collapsible` (`<details>`); `PatientDetail` carrega consultas e adesão uma vez e passa adiante. Editor e diário mudam só marcação/classes.

**Tech Stack:** React 18 + TS + Tailwind 3, Vitest (Node, sem window), Playwright (Edge headless).

**Spec:** `docs/superpowers/specs/2026-12-06-enxugar-telas-grandes-design.md`

## Global Constraints

- Sem migration; sem mudar regra de negócio do editor, das metas ou da adesão.
- Visual de 09/12: `.surface`, sem cartão dentro de cartão (dentro: espaço, linha fina, `.tint`); sem rótulo em caixa alta acima de título; laranja `accent` só em marca/fundo, texto em `accent-ink`.
- Textos em `src/lib/i18n/pt.ts` e `en.ts` (mesmas chaves).
- Selos do topo da ficha (`PatientStatusChips`) não mudam.
- Botão pequeno de linha: classe `tap-target`.

## Review Focus

1. Paciente sem nada (sem registro, peso, consulta, plano): quadro não quebra e diz o mínimo.
2. Consulta antiga (>30 dias): período limitado a 30 dias e dito no título.
3. Falha ao listar consultas: "Não foi possível verificar", nunca "Nenhuma marcada".
4. Dia escolhido no gráfico abre "Registros recentes" e não fecha o que a pessoa abriu.
5. Paciente que monta o próprio plano: editor continua funcionando igual (opções "escolha 1", limites).

---

### Task 1: Cálculo do quadro (`patient-snapshot`)

**Files:**
- Create: `src/lib/patient-snapshot.ts`
- Test: `src/lib/__tests__/patient-snapshot.test.ts`

**Interfaces:**
- Produces:
```ts
export interface SnapshotInput {
  today: string;                                  // YYYY-MM-DD local
  now: number;                                    // ms
  appointments: { starts_at: string; status: 'scheduled' | 'canceled' }[] | null; // null = falhou
  entries: { date: string; servings: number; perServing: { calories: number } }[];
  weights: { logged_on: string; weight_kg: number }[]; // crescente
  targetWeight: number | null;
  calorieGoal: number | null;
  adherence: { current: { planned: number; percent: number | null; ate: number; other: number; skipped: number }; previous: { percent: number | null; ate: number; other: number; skipped: number } } | null;
}
export interface PatientSnapshot {
  since: string | null;        // data local da última consulta passada
  capped: boolean;             // período cortado em 30 dias
  periodStart: string; periodDays: number;
  weight: { current: number; delta: number | null; toTarget: number | null; newInPeriod: boolean } | null;
  logging: { days: number; of: number };
  calories: { avg: number; pct: number | null } | null;
  adherence: { percent: number | null; fewData: boolean; planned: number; delta: number | null } | null;
  next: { starts_at: string } | null | 'unknown';
}
export function patientSnapshot(input: SnapshotInput): PatientSnapshot
```
Regras: última consulta = maior `starts_at` < now com status scheduled; `since` = sua data local (`toISODate`). Sem ela: `periodStart = today-6`. Com ela: `periodStart = max(since, today-29)`, `capped = since < today-29`. `periodDays` inclusivo. Peso: base = último peso com `logged_on <= periodStart`, senão o primeiro depois; `delta = atual - base` (null se base for o próprio atual); `newInPeriod` = algum peso com `logged_on >= periodStart`; `toTarget = atual - targetWeight`. Calorias: média só dos dias com registro no período; `pct` com meta > 0. Adesão: null sem resultado; `fewData = planned < MIN_PLANNED_FOR_PERCENT`; delta como `AdherencePanel` (só se a anterior teve marcações). `next` = menor `starts_at` >= now scheduled; `'unknown'` quando `appointments === null`.

- [ ] **Step 1: Testes** (nomes e asserções):
  - `sem consulta passada usa os últimos 7 dias` → `since null`, `periodDays 7`.
  - `com consulta passada conta desde o dia dela` (consulta há 3 dias) → `periodDays 4`, `since` = essa data.
  - `consulta cancelada não conta`.
  - `consulta há 45 dias corta em 30` → `capped true`, `periodDays 30`.
  - `peso: base antes do período, delta e quanto falta` (80 antes, 78 depois, alvo 70 → `delta -2`, `toTarget 8`, `newInPeriod true`).
  - `peso só depois do início: base é o primeiro do período`; `sem peso → null`; `só peso antigo → newInPeriod false, delta null`.
  - `média de calorias só dos dias com registro` (2 dias: 1000 e 2000 → 1500; meta 2000 → pct 75).
  - `adesão: null sem plano; fewData com 5 planejadas; delta só com marcações anteriores`.
  - `próxima consulta: a mais cedo no futuro; unknown quando a lista falhou` (e `since null` nesse caso).
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/patient-snapshot.test.ts` → Expected: FAIL (módulo não existe).
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mesmo comando → Expected: PASS.

### Task 2: `Collapsible` e textos

**Files:**
- Create: `src/components/common/Collapsible.tsx`
- Modify: `src/lib/i18n/pt.ts`, `src/lib/i18n/en.ts` (bloco `care.snapshot`, `care.collapsed*`, `profileUi.goalsSummary`/`adjust`)

**Interfaces:**
- Produces: `Collapsible({ title, summary, open?, onToggle?, children, id? })`: `<details>` controlado quando `open` é passado (sincroniza via `onToggle` do elemento), `<summary>` com título, resumo à direita/abaixo e `ChevronDown` que gira (`group-open:rotate-180`, respeita reduced-motion); sem fundo próprio (vive dentro de uma `.surface` com `divide-y`).
- [ ] **Step 1:** Criar componente e chaves pt/en. Verificação: `npx tsc -b` → Expected: 0 erros.

### Task 3: Ficha → Resumo

**Files:**
- Create: `src/components/care/PatientSnapshotCard.tsx`
- Modify: `src/components/care/PatientDetail.tsx` (bloco `tab === 'summary'`), `src/components/care/AdherencePanel.tsx`

**Interfaces:**
- Consumes: `patientSnapshot` (Task 1), `Collapsible` (Task 2).
- `AdherencePanel` ganha `result?: AdherenceResult | null` (quando passado, não carrega) e `bare?: boolean` (sem `<section>`/título). `PatientDetail` carrega `loadAdherence` (com `plansKey`) e `listAppointments({ clientId, fromDays: 120, onlyScheduled: true })` (catch → null) uma vez.
- [ ] **Step 1:** `PatientSnapshotCard({ snapshot, onOpen })`: título "Desde a última consulta (dd/mm)" / "…, últimos 30 dias" / "Nos últimos 7 dias"; linhas Peso, Registro, Calorias, Adesão, Próxima consulta (com "Marcar" → `onOpen('appointments')`; `'unknown'` → "Não foi possível verificar"). Só linhas com dado; Registro sempre.
- [ ] **Step 2:** Bloco Alimentação: médias numa linha (cor pela % como hoje + `sr-only` com a %), gráfico, `Collapsible` "Registros recentes (N)" aberto sozinho quando `selectedDay` é escolhido (estado `openEntries`, `selectedDay` força aberto).
- [ ] **Step 3:** Pilha de recolhidos numa `.surface divide-y`: Adesão (some com `result === null`), Perfil de saúde (resumo em uma linha; sem perfil: "Ainda não preenchido" + "Enviar mensagem" fora do recolhido), Histórico de peso (resumo "72 kg, −2,7 kg desde o primeiro registro").
- [ ] **Step 4:** Layout lg: quadro (lg:col-span-2) e Alimentação (lg:col-span-3) num `lg:grid-cols-5`; recolhidos embaixo.
- [ ] **Step 5:** `npx tsc -b`, `npx eslint src/components/care` → 0 erros; `npx vitest run` → tudo verde.

### Task 4: Editor de plano (os dois lados)

**Files:**
- Modify: `src/components/swaps/SwapRequestsList.tsx:70`, `src/components/plans/MealPlanEditor.tsx:864-982`

- [ ] **Step 1:** `SwapRequestsList`: sem pedidos, `return null` também para o nutricionista (comentário atualizado).
- [ ] **Step 2:** Refeições: a grade `md:grid-cols-2` de caixas vira lista de seções com `divide-y` (sem `border`/`bg` na refeição; item único sem `bg-white p-2`, separados por `divide-y` leve); grupo "escolha 1" mantém a borda tracejada âmbar (é significado, não caixa) mas sem fundo branco nos itens internos; o rótulo "Escolha 1" deixa de ser caixa alta (regra de 09/12).
- [ ] **Step 3:** `npx tsc -b` → 0; `npx playwright test e2e/nutricionista.e2e.ts e2e/modelos.e2e.ts e2e/paciente.e2e.ts e2e/tempo-real.e2e.ts` → Expected: todos passam.

### Task 5: Diário: metas em uma linha

**Files:**
- Modify: `src/components/nutrition/NutritionGoalsForm.tsx`, `src/components/nutrition/ActiveGoalsSelector.tsx`, `src/components/profile/ProfileTabs.tsx:238-247`

- [ ] **Step 1:** `NutritionGoalsForm`: fechado mostra a linha "1.800 kcal · 110 g proteína · …" (+ "Definidas pelo seu nutricionista" com `setBy`) e botão "Ajustar"; aberto = formulário atual (com "Calcular" e a confirmação de substituir) + "Cancelar".
- [ ] **Step 2:** `ActiveGoalsSelector`: chips `aria-pressed` numa linha (mesma regra de salvar de hoje), sem cartões coloridos.
- [ ] **Step 3:** `ProfileTabs`: metas + chips numa `.surface` em largura total acima do diário; diário em largura total.
- [ ] **Step 4:** `npx tsc -b` → 0; `npx playwright test e2e/paciente.e2e.ts e2e/descoberta.e2e.ts e2e/meu-dia.e2e.ts` → passam.

### Task 6: E2E novos, conferência visual, ESTADO

**Files:**
- Modify: `e2e/nutricionista.e2e.ts`, `e2e/paciente.e2e.ts`, `docs/ESTADO_DO_PROJETO.md`

- [ ] **Step 1:** E2E nutricionista: Resumo mostra `/Desde a última consulta|Nos últimos 7 dias/`; "Registros recentes" abre e mostra registros; tocar num dia do gráfico continua mostrando o dia; ficha → Plano sem pedidos não mostra "Pedidos de troca" (só quando a demo não tem pedido aberto: pular a asserção se houver).
- [ ] **Step 2:** E2E paciente: "Ajustar" abre as metas; um chip de metas para acompanhar muda `aria-pressed` e volta.
- [ ] **Step 3:** `npx vitest run`, `npx tsc -b`, `npx eslint .`, `npx playwright test` → tudo verde.
- [ ] **Step 4:** Capturas 390/1280, claro/escuro (ficha Resumo, Plano, diário); medir altura do Resumo no celular (meta ≤ ~1.300 px com tudo fechado).
- [ ] **Step 5:** ESTADO: linha 11/12 em Últimas entregas, seção 3, seção 5 (frente 2 feita), data no topo. Sem commit (só com autorização do Pedro).
