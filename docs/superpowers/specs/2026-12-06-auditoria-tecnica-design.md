# Frente 5: auditoria técnica (rapidez, depois acabamento e acessibilidade)

Pedido do Pedro (05/12, rodada de melhorias). Decisões de 13/12: as duas partes, em sequência (C), começando
pela rapidez; rapidez pelo caminho A (enxugar o que a tela inicial baixa, sem montar a Home no servidor).
Cada parte é publicada separada.

## Por quê

O link da demo é o primeiro contato de recrutadores e pacientes, quase sempre no celular. Hoje a Home no
celular tem desempenho 66 no Lighthouse (conteúdo principal em 5,1 s). Acessibilidade, boas práticas e
SEO dão 100 na Home, mas só ela foi medida.

## Parte 1: rapidez (caminho A)

Meta: desempenho mobile da Home (`https://nutrichef.app.br/`, visitante) **≥ 85**, sem mudar nada na tela.

O que o arquivo principal carrega hoje e não precisa na primeira tela (medido pelo mapa do build):
- formulário de criar receita e suas partes (`CreateRecipeForm`, `RecipeIngredientsField`, `RecipeNutritionField`,
  `recipe-nutrition`): só nutricionista, só ao abrir;
- janela de entrar/cadastrar (`AuthModal`): só ao abrir;
- busca de receitas compartilhada com a função de IA (`supabase/functions/_shared/recipe-search.ts`): só no
  "O que tem em casa?" e na IA;
- serviços que a Home de visitante não usa (admin, cuidado, avisos), se forem puxados por import direto.

Mudanças:
1. Carregar sob demanda (`React.lazy`/`import()`) o que está acima, com o mesmo comportamento: o que hoje abre na
   hora continua abrindo (pré-carregar ao passar o mouse/tocar no botão, como já se faz com a receita).
2. Conexão antecipada (`preconnect`) com o Supabase e pré-carregamento das fontes usadas no primeiro desenho
   (Figtree e Young Serif, as já hospedadas).
3. Primeira foto de receita da grade com prioridade alta (`fetchpriority="high"`, sem `loading="lazy"`); as demais
   continuam preguiçosas.
4. Medir antes e depois (Lighthouse mobile, 3 rodadas, mediana) e relatar.

Fora: montar a Home no servidor (caminho B, descartado); trocar bibliotecas (tailwind-merge, framer-motion);
mudar visual. Se a meta não for atingida só com isso, relatar o que falta antes de ir além.

## Parte 2: acabamento e acessibilidade (publicada depois)

1. Pendências da revisão: Painel dizendo "Tudo em dia" com paciente em "Adesão baixa" na lista (mesma regra
   nos dois lugares); título principal (h1) na receita e na Mentoria IA; nomes cortados em Encontrar
   nutricionistas; "Pedir remarcação" com borda antiga; Agenda larga demais no computador; consulta em
   andamento contando como "última"; textos sem uso no i18n.
2. Varredura de acessibilidade (Lighthouse + axe por Playwright, teclado) nas telas principais: Meu dia, plano,
   diário, receita, Painel, ficha do paciente, Agenda, login; corrigir o que aparecer.

## Regras

- Visual de 09/12, cores de 13/12 e animação de 11/12 ficam como estão. Nada no banco.
- Lógica nova com teste antes; `tsc`, `eslint`, `vitest`, `playwright` verdes; CSP de
  `worker/security-headers.ts` vale (preconnect só para origens já liberadas).
- Navegador de teste headless.
