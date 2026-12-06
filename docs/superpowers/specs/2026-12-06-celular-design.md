# Frente 3: celular (paciente primeiro, depois nutricionista)

Pedido do Pedro (05/12, rodada de melhorias; ordem decidida em 06/12: paciente primeiro, depois
nutricionista). Base: revisão do front de 06/12 (agente de leitura, 76 capturas). Aprovado em 06/12.

## Por quê

A maior parte do uso do paciente é no celular, na hora da refeição. As telas cresceram (Meu dia com
4.355 px), há coisas fora da tela (dia do plano), caixas dentro de caixas (receita) e alvos de toque de
12 a 30 px.

## Desenho aprovado

1. **Base do app:** cabeçalho de visitante em `/nutricionistas`, `/privacidade` e 404; 404 no padrão
   (creme, sem anel no título, botão centrado); `tap-target` nos alvos pequenos (remover alergia,
   botões da consulta, filtros e "Abrir" da evolução, "Experimentar"); "1 porção" no singular e número
   no idioma da tela; um padrão de título de seção (Young Serif, sem ícone colorido solto);
   `glass-card` vira `.surface`.
2. **Meu dia (paciente):** "Próximas ações" antes de "Comece por aqui"; um "Escolher horário" só; topo
   sem números repetidos.
3. **Plano (paciente):** dia escolhido visível ao abrir (rola até ele, `aria-pressed`); avisos do topo
   numa linha; "Comi / Outra coisa / Pulei" mais leves.
4. **Receita:** tempo, nível e nota numa linha; nutrição em colunas com divisórias; descrição logo
   abaixo do título; um selo só.
5. **Nutricionista:** horários de atendimento com uma linha por dia; Agenda; lista de pacientes, ficha
   e mensagens no celular.

## Regras

- Visual de 09/12 e animação de 11/12 (ESTADO, seção 6). Nada muda no banco nem nas regras.
- Cada parte: capturas 390 px e 1280 px, claro e escuro; `tsc`, `eslint`, `vitest`, `playwright` verdes.
- Lógica nova (ordenação, contas) com teste antes.
