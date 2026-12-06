# Frente 4: animações Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Acabamento de movimento em todo o app e quatro momentos curtos de comemoração no lado do paciente.

**Architecture:** Decisões de "comemorar ou não" numa função pura (`src/lib/celebrations.ts`) com memória
em `localStorage` por usuário; efeitos em CSS (`src/index.css`, keyframes + utilitários), aplicados por
classe nos componentes. Nada no banco.

**Tech Stack:** React 18 + TS, Tailwind 3.4, CSS keyframes, Vitest (Node), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-animacoes-design.md`

## Global Constraints

- Só `transform`/`opacity` (exceção: traço do ✓ via `stroke-dashoffset`), curva `ease-out-expo` (`--nc-ease`), sem bounce, nada passa de 700 ms.
- "Menos movimento": nada se mexe; textos ("Meta de hoje batida", destaque da conquista) continuam.
- Meta batida e conquista nova anunciadas uma vez em `aria-live="polite"`.
- Momentos só no lado do paciente; nutricionista recebe só acabamento.
- Faixa da meta: kcal de hoje entre 90% e 110% da meta (inclusive), meta > 0.
- Primeira visita depois da publicação: nada comemorado, só se guarda o estado.
- Arquivos com CRLF: preservar a quebra de linha ao editar.

## Review Focus

1. Meta batida, depois o paciente apaga um registro e cai abaixo de 90%, e volta: não comemora de novo no mesmo dia (teste em `celebrations`).
2. Paciente que já tinha conquistas antes da publicação abre o Meu dia: nenhuma comemoração (teste `newlyUnlocked(null, …)`).
3. `localStorage` indisponível ou com JSON inválido: nada quebra, nada comemora (teste com storage que lança).
4. Dois usuários no mesmo aparelho (demo): memória separada por usuário (teste).
5. Sequência que caiu (dia sem registro) e voltou a 1: não comemora queda; comemora só ao subir acima do último valor visto (teste).

---

### Task 1: Lógica de comemoração

**Files:**
- Create: `src/lib/celebrations.ts`
- Test: `src/lib/__tests__/celebrations.test.ts`

**Interfaces:**
- Produces:
  - `isGoalReached(kcal: number, goal: number): boolean`
  - `newlyUnlocked(seen: string[] | null, unlocked: string[]): string[]`
  - `streakGrew(seen: number | null, now: number): boolean`
  - `interface CelebrationState { goalDay?: string; achievements?: string[]; streak?: number }`
  - `readCelebrations(userId: string, storage?: Storage | null): CelebrationState` (chave `nc:celebrations:<userId>`; erro ou JSON inválido → `{}`)
  - `writeCelebrations(userId: string, patch: Partial<CelebrationState>, storage?: Storage | null): void` (mescla; erro engolido)
  - `storage` padrão: `globalThis.localStorage` quando existir.

- [ ] **Step 1: testes**

```ts
isGoalReached(1800, 2000) === true; isGoalReached(2200, 2000) === true; isGoalReached(1799, 2000) === false;
isGoalReached(2201, 2000) === false; isGoalReached(500, 0) === false
newlyUnlocked(null, ['firstLog']) → []                      // primeira visita
newlyUnlocked(['firstLog'], ['firstLog', 'week']) → ['week']
newlyUnlocked(['firstLog', 'week'], ['firstLog']) → []      // perdeu: nada
streakGrew(null, 3) === false; streakGrew(2, 3) === true; streakGrew(3, 3) === false; streakGrew(3, 1) === false
// storage em memória (Map) com getItem/setItem
writeCelebrations('a', { streak: 2 }, mem); writeCelebrations('a', { goalDay: '2026-12-06' }, mem)
readCelebrations('a', mem) → { streak: 2, goalDay: '2026-12-06' }; readCelebrations('b', mem) → {}
mem com 'nc:celebrations:a' = '{' → readCelebrations('a', mem) → {}
storage cujo getItem/setItem lançam → read {} e write não lança
```

- [ ] **Step 2:** `npx vitest run src/lib/__tests__/celebrations.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS.

### Task 2: Efeitos em CSS

**Files:** Modify: `src/index.css` (junto dos keyframes `nc-*` existentes, ~linha 576)

**Interfaces:**
- Produces classes: `.nc-glow` (anel: pseudo-elemento/irmão que vai de `scale(1) opacity .6` a `scale(1.25) opacity 0`, 600 ms), `.nc-draw` (path com `stroke-dasharray`, `stroke-dashoffset` de 24 a 0, 250 ms), `.nc-pulse` (`scale 1 → 1.15 → 1`, 400 ms), `.nc-highlight` (fundo `accent-soft` que esmaece em 700 ms; versão parada = fundo fixo), `.nc-fade-in` (`nc-fade`, 180 ms). Todas desligadas em `prefers-reduced-motion: reduce` (exceto `.nc-highlight`, que fica com o fundo fixo).

- [ ] Step 1: acrescentar keyframes e classes. Step 2: `npx vite build` sem erro.

### Task 3: Acabamento

**Files:**
- Modify: `src/components/common/Collapsible.tsx` (corpo `<div className="pb-4 rise-in">`, sem animação fora de `group-open`)
- Modify: `src/components/swaps/SwapRequestDialog.tsx` (`.dialog-in` no painel, `.backdrop-in` no fundo, como as outras janelas)
- Modify: `src/components/nutrition/WeeklyCaloriesChart.tsx:85` (`transition-all` → `transition-[height,background-color] duration-300 ease-out-expo motion-reduce:transition-none`)
- Modify: botão "Comi" do editor de plano (achar com `grep -rn "markEaten\|ateLabel" src/components/plans`): acrescentar `.press`
- Modify: conteúdo das abas em `ProfileTabs`, `PatientDetail` e do dia em `PlansSection`: `key` = aba/dia + `.nc-fade-in` no contêiner do conteúdo

- [ ] Step 1: editar. Step 2: `npx tsc -b` 0 e `npx playwright test` verde (os e2e existentes cobrem abas, ficha e trocas).

### Task 4: Meta do dia no Meu dia

**Files:** Modify: `src/components/profile/DashboardHero.tsx` (`ProgressRing` ganha `celebrate?: boolean`: com ele, um anel irmão `.nc-glow`), `src/components/profile/ClientDashboard.tsx`, `src/lib/i18n/pt.ts`, `src/lib/i18n/en.ts`

**Interfaces:** Consumes `isGoalReached`, `readCelebrations`, `writeCelebrations` (Task 1).

- Em `ClientDashboard`: `reached = isGoalReached(todayTotals.calories, goals.calories)`; efeito: se `reached` e `state.goalDay !== today` → `celebrate=true` (some em 1,2 s) e grava `goalDay: today`. Texto `profileUi.goalReachedToday` = "Meta de hoje batida" / "Today's goal reached" como `hint` do primeiro número enquanto `reached` (sempre, não só no momento) e numa região `aria-live="polite"` `sr-only` só no momento.
- [ ] Step 1: editar. Step 2: `npx tsc -b` 0; captura 390 px do Meu dia com meta na faixa (`pat.cjs`).

### Task 5: "Comi" com ✓ desenhado

**Files:** Modify: `src/components/plans/MealCheckBar.tsx`

- Ao marcar "Comi" (estado passa a "ate" nesta sessão), o ícone vira um SVG de ✓ com `.nc-draw` e o botão recebe `nc-pop` uma vez. Estado já salvo ao abrir: ✓ parado.
- [ ] Step 1: editar. Step 2: `npx tsc -b` 0; `npx playwright test e2e/paciente.e2e.ts` verde.

### Task 6: Sequência e conquistas

**Files:** Modify: `src/components/profile/ProgressPanel.tsx`, `src/lib/i18n/pt.ts`, `src/lib/i18n/en.ts`

**Interfaces:** Consumes `newlyUnlocked`, `streakGrew`, `readCelebrations`, `writeCelebrations`.

- Com `progress` carregado: `fresh = newlyUnlocked(state.achievements ?? null, unlockedKeys)`; `grew = streakGrew(state.streak ?? null, progress.streak)`; grava `achievements: unlockedKeys, streak: progress.streak` logo depois.
- `grew`: chama com `.nc-pulse`; número conta de `state.streak` até o novo em ≤ 400 ms (com menos movimento: valor direto).
- `fresh.length > 0`: bloco Conquistas abre (`open` controlado) e cada conquista nova recebe `.nc-highlight`; `aria-live` com `clientPremium.newAchievement` = "Conquista nova: {name}" / "New achievement: {name}".
- [ ] Step 1: editar. Step 2: `npx tsc -b` 0; captura do Meu dia.

### Task 7: Conferência e registro

- [ ] `npx tsc -b`, `npx eslint src`, `npx vitest run`, `npx playwright test`: tudo verde.
- [ ] Capturas 390 e 1280 px, claro e escuro, e uma com `reducedMotion: 'reduce'`.
- [ ] `docs/ESTADO_DO_PROJETO.md`: data, seção 3 (animações), seção 4 (linha 12/12 "(não publicado) Animações"), seção 5 (frente 4 feita), regra de comemoração na seção 6.
