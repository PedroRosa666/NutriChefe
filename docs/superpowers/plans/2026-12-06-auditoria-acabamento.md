# Frente 5, parte 2: acabamento e acessibilidade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fechar as pendências das revisões do front e zerar as falhas de acessibilidade das telas principais.

**Architecture:** Correções pontuais nos componentes; regra de "última consulta" com teste; uma varredura
automática (axe + Playwright, headless) que vira teste de tela permanente.

**Tech Stack:** React 18 + TS + Tailwind; Vitest; Playwright + `@axe-core/playwright` (dependência de desenvolvimento nova).

**Spec:** `docs/superpowers/specs/2026-12-06-auditoria-tecnica-design.md` (parte 2)

## Global Constraints

- Visual de 09/12, cores de 13/12 e animação de 11/12 ficam como estão; nada no banco.
- Contraste mínimo 4,5:1 (texto) nos dois temas; botão pequeno de linha com `tap-target`.
- `tsc`, `eslint`, `vitest`, `playwright` verdes; navegador headless.

## Review Focus

1. Nutricionista com paciente só com adesão baixa: o Painel não pode dizer que está "tudo em dia" sobre isso (texto passa a falar de pendências).
2. Consulta marcada para agora (começou há 10 min, dura 60): não é "a última consulta" do quadro da ficha (teste).
3. Receita aberta como janela e como página: exatamente um `h1` por tela (teste de tela).
4. Nome longo de nutricionista (3 sobrenomes) no cartão de Encontrar nutricionistas: aparece inteiro em até 2 linhas, sem reticências no meio do sobrenome.
5. Tema escuro nas telas varridas: o axe roda nos dois temas.

---

### Task 1: "Tudo em dia" vira "nenhuma pendência"

Decisão minha (a corrigir se o Pedro preferir): a fila do Painel conta pendências (mensagem, troca, check-in,
anamnese, pedido de agenda, sem registrar há dias); adesão baixa e calorias são situação, não pendência, e
continuam como selos na lista. O texto passa a dizer isso.

**Files:** Modify: `src/lib/i18n/pt.ts:1628` (`profileUi.allCaughtUp`), `src/lib/i18n/pt.ts:1809` (`attention.allGood`), mesmas chaves em `en.ts`.
- [ ] `allCaughtUp`: "Nenhuma pendência" / "Nothing pending". `allGood`: "Nenhuma pendência: nenhuma mensagem, troca, check-in ou pedido esperando você." / "Nothing pending: no messages, swaps, check-ins or requests waiting for you."
- [ ] `grep` nos e2e por "Tudo em dia" e ajustar.

### Task 2: Consulta em andamento não é "última"

**Files:** Modify: `src/services/appointments.ts` (`lastPastAppointment`), `src/lib/patient-snapshot.ts` se a regra estiver lá; Test: `src/lib/__tests__/patient-snapshot.test.ts` ou teste novo da regra.
- [ ] Extrair `isPastAppointment(a: { starts_at: string; duration_min?: number | null }, now: Date): boolean` (termina antes de `now`; sem duração, 60 min) em `src/lib/appointment-time.ts`.
- [ ] Testes: começou há 10 min com 60 → false; terminou há 1 min → true; sem duração, começou há 59 min → false, há 61 → true.
- [ ] `lastPastAppointment` busca as últimas 3 com `starts_at < now` e devolve a primeira que `isPastAppointment` aceita (precisa de `duration_min` no select).

### Task 3: Um título principal (h1) por tela

**Files:** Modify: `src/components/RecipeDetails.tsx:495` (`h2#recipe-dialog-title` → `h1`, mesmas classes), `src/components/ai/AIMentoringPage.tsx` (título da página vira `h1`).
- [ ] Conferir que a Home continua com um `h1` só no visitante (o do topo) e nenhum duplicado com a receita aberta por cima (a receita aberta é a tela: o `h1` do topo fica atrás com `inert`/`aria-hidden`? conferir; se não, o teste aceita o da janela).
- [ ] Teste de tela novo em `e2e/acessibilidade.e2e.ts`: `/receita/<id>` tem 1 `h1` visível; `/mentoria-ia` tem 1 `h1`.

### Task 4: Ajustes de tela

**Files:** `src/pages/NutritionistsPage.tsx:297` (nome: `line-clamp-2` com `break-words`, sem cortar no meio; conferir em 390 px com nome longo simulado), `src/components/care/Reschedule.tsx` (botão "Pedir remarcação" vira pílula sem borda com `tap-target`, padrão de 12/12), `src/components/care/Agenda.tsx` (no computador, limitar a largura útil: `max-w-6xl mx-auto` ou o mesmo contêiner das outras telas do perfil, conferindo em 1280 e 1920 px).
- [ ] Capturas antes/depois de cada ponto (390 e 1280 px, claro e escuro).

### Task 5: Textos sem uso no i18n

- [ ] Script no scratchpad lista chaves de `pt.ts` cujo nome não aparece em `src/` (fora do i18n); revisar à mão (chaves montadas dinamicamente ficam).
- [ ] Remover as mortas de `pt.ts` e `en.ts` juntas; `tsc` confere que `en` continua com o mesmo formato.

### Task 6: Varredura de acessibilidade

**Files:** Create: `e2e/acessibilidade.e2e.ts`; Modify: `package.json` (devDependency `@axe-core/playwright`).
- [ ] Para cada tela (visitante: Home, receita, login, 404; paciente: Meu dia, diário, plano; nutricionista: Painel, lista, ficha, Agenda), nos temas claro e escuro: `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa']).analyze()`; o teste falha com violações `serious`/`critical` e lista `id` + seletor.
- [ ] Rodar; corrigir as violações reais (causa geral, não o exemplo); falso positivo justificado vira `.exclude(seletor)` com comentário.
- [ ] Navegação por teclado: Tab pela Home e pelo Meu dia até o rodapé, foco sempre visível (captura).

### Task 7: Conferência e registro

- [ ] `npx tsc -b`, `npx eslint src`, `npx vitest run`, `npx playwright test`: verdes.
- [ ] `docs/ESTADO_DO_PROJETO.md`: seções 3, 4, 5 e data.
