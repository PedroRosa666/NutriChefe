# Frente 5, parte 1: rapidez Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Desempenho mobile da Home (visitante) no Lighthouse de 66 para ≥ 85, sem mudar a tela.

**Architecture:** O conteúdo principal (LCP) da Home do visitante é o título do topo, e 4,6 s dos 5,1 s são
"atraso de desenho": o tempo de baixar e iniciar o JavaScript, mais a entrada animada do topo (começa
invisível e só aparece depois que o React monta e a animação roda). O plano tira a entrada animada do
elemento LCP, tira do arquivo principal o que só abre por clique, abre cedo a conexão com o Supabase e dá
prioridade à primeira foto da grade (LCP de quem está logado).

**Tech Stack:** React 18 + Vite 5 (rollup), Lighthouse 12 com Edge headless.

**Spec:** `docs/superpowers/specs/2026-12-06-auditoria-tecnica-design.md` (parte 1)

## Global Constraints

- Nada muda na tela (além de o topo do visitante não "subir" ao entrar); nada no banco.
- Medida: Lighthouse mobile em `https://nutrichef.app.br/` sem login, 3 rodadas, mediana; meta ≥ 85.
- O que hoje abre na hora continua abrindo na hora (pré-carregar no `pointerenter`/`focus` do botão).
- CSP de `worker/security-headers.ts` vale; `tsc`, `eslint`, `vitest`, `playwright` verdes.

## Review Focus

1. Clicar em Entrar/Cadastrar antes do código da janela chegar (rede lenta): a janela abre quando chegar, sem erro e sem clique perdido (coberto por `e2e/visitante.e2e.ts`, que clica e espera o diálogo).
2. Falha ao baixar o código da janela (rede caiu): o erro vai para o `ErrorBoundary`/aviso já existente de versão nova, não tela branca silenciosa (o `lazyNamed` existente já trata; usar ele).
3. `VITE_SUPABASE_URL` ausente no build: nenhum `<link rel="preconnect">` quebrado é gerado.
4. Usuário logado (sem topo de visitante): a primeira foto da grade carrega com prioridade e as outras continuam preguiçosas.
5. "Menos movimento": nada muda (o topo já não anima).

---

### Task 1: Linha de base

- [ ] Script `lh.cjs` no scratchpad: roda `npx lighthouse@12 <url> --only-categories=performance --form-factor=mobile` 3× com `CHROME_PATH` do Edge e `--chrome-flags="--headless=new"`, imprime mediana de desempenho, FCP, LCP, TBT e o elemento LCP.
- [ ] Rodar contra o site no ar. Expected: ~66, LCP ~5 s, elemento = `h1` do `LandingHero`. Anotar no ledger.

### Task 2: Topo do visitante sem entrada animada

**Files:** Modify: `src/components/recipes/LandingHero.tsx:17-22`
- [ ] `motion.section` vira `section` comum (sem `initial`/`animate`); remover imports de `framer-motion` e `EASE_OUT` se ficarem sem uso. Comentário: elemento LCP não começa invisível.
- [ ] `npx tsc -b` 0.

### Task 3: Janelas carregadas só ao abrir

**Files:** Modify: `src/pages/HomePage.tsx` (import de `CreateRecipeForm`), `src/components/Header.tsx:8` (import de `AuthModal`); reaproveitar `lazyNamed` (já usado em `src/components/profile/ProfileTabs.tsx:39`).
- [ ] `CreateRecipeForm` e `AuthModal` via `lazyNamed(() => import(...), 'Nome')`, renderizados só quando abertos, dentro de `<Suspense fallback={null}>`.
- [ ] Pré-carregar: no botão "Criar receita" e nos botões Entrar/Cadastrar do cabeçalho, `onPointerEnter`/`onFocus` chamam o mesmo `import()`.
- [ ] Conferir no `dist` (`npx vite build`) que `CreateRecipeForm` e `AuthModal` viraram arquivos próprios e o `index-*.js` encolheu. Anotar os tamanhos.
- [ ] `npx playwright test e2e/visitante.e2e.ts` verde.

### Task 4: Conexão antecipada com o Supabase

**Files:** Modify: `vite.config.ts` (plugin com `transformIndexHtml`)
- [ ] Com `VITE_SUPABASE_URL` definido (via `loadEnv`), injetar no `<head>` `<link rel="preconnect" href="<origem>" crossorigin>`; sem a variável, nada.
- [ ] `npx vite build` e conferir a linha no `dist/index.html`.

### Task 5: Primeira foto da grade com prioridade

**Files:** Modify: `src/components/RecipeCard.tsx:99-102` (prop `priority?: boolean`), `src/pages/HomePage.tsx` (passa `priority` ao primeiro cartão)
- [ ] Com `priority`: `loading="eager"` e `fetchPriority="high"`; sem: como hoje (`lazy`).
- [ ] `npx tsc -b` 0.

### Task 6: Conferência, medida e registro

- [ ] `npx tsc -b`, `npx eslint src`, `npx vitest run`, `npx playwright test`: verdes.
- [ ] Medida local (`npx vite build && npx vite preview`, mesmo script) antes de publicar; depois do push, no site. Relatar antes × depois.
- [ ] Se a mediana ficar abaixo de 85: relatar o que o Lighthouse aponta como restante, sem ir além (regra do desenho).
- [ ] `docs/ESTADO_DO_PROJETO.md`: seções 3, 4, 5 e data.
