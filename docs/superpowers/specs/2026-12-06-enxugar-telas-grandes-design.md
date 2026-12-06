# Frente 2: enxugar telas grandes (ficha do paciente, editor de plano, diário)

Pedido do Pedro (05/12, rodada de melhorias): as telas grandes têm coisa demais empilhada e caixa dentro
de caixa. Objetivo: cada tela mostra primeiro o que a pessoa precisa para agir, o resto a um toque, sem
perder nenhuma função. Decisão do Pedro (06/12): **A**, o Resumo da ficha vira um quadro do que importa
agora, com o resto recolhido.

## Por quê

O nutricionista abre a ficha para decidir o que fazer com o paciente (responder, ajustar plano, marcar
consulta). Hoje o Resumo no celular tem ~3.000 px: médias em 5 caixas, gráfico, 12 registros, grade de
adesão quase vazia, perfil de saúde inteiro e gráfico de peso. Ele precisa rolar tudo para achar o que
mudou. O paciente, no diário, vê formulários de metas grandes mesmo quando quem define é o nutricionista.

## Metas

- Ficha → Resumo no celular com tudo recolhido: no máximo ~1.300 px (hoje ~3.000).
- Nenhuma informação ou ação some: o que sai da vista fica recolhido, a um toque.
- Nada de caixa dentro de caixa (regra de visual de 09/12): dentro de `.surface`, espaço, linha fina ou `.tint`.

## Fora do escopo

- Outras abas da ficha (Anamnese, Evolução, Check-in, Consultas, Mensagens) e o painel de modelos.
- Mudança no banco (sem migration) e nos dados que o app carrega, além de uma busca leve de consultas.
- Celular em geral (frente 3) e animações (frente 4), exceto o abrir/fechar dos recolhidos.

## Anti-metas

- Esconder pendência: os selos do topo da ficha (alergia, mensagens, trocas, check-ins, anamnese, agenda,
  adesão, calorias) continuam sempre visíveis e levando à aba.
- Número sem contexto: toda variação diz "desde quando" e a meta, quando houver.
- Recolhido que esquece o que a pessoa abriu ao trocar de dia no gráfico.

## Abordagens consideradas

- **A (escolhida):** Resumo como quadro do agora ("Desde a última consulta" + próxima consulta + médias
  numa linha + gráfico), o resto em blocos recolhidos.
- B: manter a ordem e só compactar (menos caixas, "ver mais"). Muda menos, mas a tela continua comprida.
- C (descartada): separar o Resumo em mais abas. A ficha já tem 8 abas.

## Desenho

### 1. Ficha → Resumo

Ordem nova, de cima para baixo (selos e abas continuam como hoje, acima):

1. **Dica de check-ins** (como hoje, quando aplicável).
2. **Quadro "Desde a última consulta"** (`.surface`), título com a data: "Desde a última consulta (28/11)".
   Sem consulta passada: "Nos últimos 7 dias". Linhas curtas, cada uma com valor e contexto:
   - **Peso:** "72 kg, −1,2 kg" (último peso contra o peso registrado mais perto da data da consulta,
     antes dela ou no mesmo dia; sem peso antes, o primeiro depois); "faltam 7 kg para 65 kg" quando há
     peso desejado. Sem peso no período: "Sem peso novo".
   - **Registro:** "6 de 7 dias com registro" (dias do período, limitado aos 30 dias que a ficha carrega;
     período maior que 30 dias diz "nos últimos 30 dias").
   - **Calorias:** "Média de 718 kcal, 40% da meta" (média dos dias com registro no período).
   - **Adesão ao plano:** "0% das refeições seguidas nos últimos 7 dias" (+ variação contra os 7 anteriores
     quando houver), vinda de `loadAdherence` (mesma conta do bloco de adesão). Sem plano do nutricionista:
     a linha não aparece.
   - **Próxima consulta:** "Qui, 11/12 às 10:00" ou "Nenhuma marcada" com o botão "Marcar" (abre a aba
     Consultas).
   O cálculo é função pura em `src/lib/patient-snapshot.ts` (testada); a última consulta passada e a próxima
   vêm de `listAppointments({ clientId, fromDays: 120, onlyScheduled: true })` (consulta passada = `starts_at`
   anterior a agora). Falha ao buscar consultas: o quadro usa "Nos últimos 7 dias" e a linha da próxima
   consulta diz "Não foi possível verificar" (nunca "Nenhuma marcada").
3. **Alimentação** (`.surface`): uma linha de médias por dia ("718 kcal · 62,5 g proteína · 125 g carb. ·
   37,5 g gordura · 15 g fibra"), cada número colorido pela % da meta como hoje (acima, perto, abaixo),
   com a % no texto acessível; embaixo o gráfico de 7 dias clicável (como hoje: tocar num dia troca as
   médias pelo total do dia). Abaixo, recolhido: **"Registros recentes (12)"**; com um dia escolhido, abre
   sozinho e mostra os registros do dia (selo de alergênico continua).
4. **Recolhidos** (uma pilha, separados por linha fina, cada um com resumo na própria linha fechada):
   - **Adesão ao plano**: o `AdherencePanel` atual dentro. Linha fechada: "0% nos últimos 7 dias".
   - **Perfil de saúde**: linha fechada "34 anos · Feminino · 165 cm · IMC 26,4 · Emagrecer"; aberto, o
     conteúdo de hoje. Sem perfil: a linha diz "Ainda não preenchido" e o botão "Enviar mensagem" fica
     visível.
   - **Histórico de peso**: o gráfico de hoje. Linha fechada: "72 kg, −2,7 kg desde o primeiro registro".
   Recolhidos usam `<details>/<summary>` (teclado e leitor de tela de graça), começam fechados, com a
   seta girando; o que a pessoa abriu fica aberto enquanto a ficha estiver aberta (estado do React,
   sem guardar).

No computador (lg): quadro e Alimentação lado a lado (quadro mais estreito); recolhidos embaixo em
largura total.

### 2. Ficha → Plano (editor)

- **Pedidos de troca** vazio não ocupa mais um cartão: some quando não há pedido (o número na aba Plano e
  o selo já avisam quando há). Com pedidos, continua no topo como hoje.
- **Refeições sem caixa dentro de caixa:** cada refeição vira seção separada por linha fina (título,
  horário e ajustes na mesma linha), itens como linhas com divisória, sem fundo próprio. Os botões
  Receita / Alimento / Opções ficam numa linha discreta no fim da refeição.
- "Nome do plano" e "Orientações" continuam iguais; só o espaço vertical em volta diminui.
- Nada muda na lógica do editor (`MealPlanEditor` e `PlansSection`): só a marcação e as classes.
- Vale para os dois lados (decisão do Pedro, 06/12): o mesmo editor aparece na ficha e na aba Plano do
  paciente que monta o próprio plano; um visual só. O `paciente.e2e.ts` e as capturas do paciente entram
  na conferência.

### 3. Diário do paciente (Meu dia → Diário alimentar)

- **Metas diárias**: vira uma linha de resumo ("1.800 kcal · 110 g proteína · 200 g carb. · 60 g gordura ·
  25 g fibra", com "Definidas pelo seu nutricionista" quando for o caso) e o botão "Ajustar", que abre o
  formulário de hoje (o aviso de substituir a meta do nutricionista continua). "Calcular" fica dentro
  do formulário aberto.
- **Metas para acompanhar**: os cartões coloridos grandes viram uma linha de chips de liga/desliga
  (botões com `aria-pressed`), dentro do mesmo bloco das metas, abaixo do resumo.
- O formulário de registro e o progresso do dia ficam como estão (são o motivo de abrir o diário).
- No computador (decisão do assistente): o bloco de metas (resumo + chips) sobe para cima do diário em
  largura total; o diário deixa de dividir a linha com uma coluna quase vazia.

### Adesão com poucos dados (decisão do assistente)

A linha de adesão do quadro e o resumo do bloco recolhido seguem a regra do `AdherencePanel`: com menos
refeições planejadas que `MIN_PLANNED_FOR_PERCENT`, mostram "poucos dados" no lugar da %. Sem plano do
nutricionista (`loadAdherence` devolve `null`), a linha do quadro some e o bloco recolhido também.

## Erros e casos

- Paciente sem nenhum registro, sem peso, sem consulta, sem plano: o quadro mostra só as linhas que têm
  o que dizer, e no mínimo "Registro: nenhum registro nos últimos 7 dias".
- Consulta passada há mais de 30 dias: período limitado aos 30 dias carregados, dito no título
  ("Desde a última consulta (02/09), últimos 30 dias").
- Datas comparadas no fuso do navegador, como o resto da ficha.

## Testes

- `src/lib/__tests__/patient-snapshot.test.ts`: período com e sem consulta passada; limite de 30 dias;
  variação de peso (peso antes, no dia, só depois, nenhum); média de calorias só dos dias com registro;
  linha de adesão ausente sem plano.
- E2E (`e2e/nutricionista.e2e.ts`): o Resumo mostra "Desde a última consulta" ou "Nos últimos 7 dias",
  "Registros recentes" abre e mostra registros, tocar num dia do gráfico continua mostrando o dia; a
  ficha → Plano sem pedido de troca não mostra "Pedidos de troca".
- E2E do diário: "Ajustar" abre as metas; chips de metas para acompanhar ligam e desligam.
- Os testes existentes que usam textos dessas telas (`nutricionista.e2e.ts`, `paciente.e2e.ts`,
  `descoberta.e2e.ts`) continuam passando.
- Conferência visual por captura (celular 390 px e computador 1280 px, claro e escuro).

## Deixado para quem constrói

- Ícones, espaçamentos exatos e o texto final das linhas (pt e en), dentro do visual de 09/12.
- Se a seta dos recolhidos usa `ChevronDown` do lucide (sugestão: sim).
