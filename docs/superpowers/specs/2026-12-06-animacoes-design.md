# Frente 4: animações (acabamento + momentos do paciente)

Pedido do Pedro (05/12, rodada de melhorias). Decisão de 06/12: opção B, acabamento em todo o app e
alguns momentos de comemoração, só no lado do paciente.

## Por quê

O agente de 11/12 cobriu hover, cartões, janelas, barras e entradas. Faltam as trocas de estado que
ainda "pulam" e um retorno quando o paciente faz algo que importa para o hábito (bater a meta,
manter a sequência, ganhar conquista). Comemorar pequenas vitórias ajuda a manter o hábito, que é o
centro do Meu dia.

## Abordagens

- A. Só acabamento: fluido, ninguém repara. Descartada pelo Pedro: pouca personalidade.
- **B. Acabamento + momentos curtos do paciente (escolhida).** Personalidade onde ajuda o hábito; o
  nutricionista (ferramenta de trabalho) recebe só acabamento.
- C. Comemoração em todo o app (confete, sons): descartada, infantil para o nutricionista e cansativa.

## Acabamento (todo o app)

1. `Collapsible`: corpo entra com `rise-in` curto ao abrir (Resumo da ficha, conquistas, desafios).
2. Janela de pedido de troca (`SwapRequestDialog`) com `.dialog-in`/`.backdrop-in`, como as outras.
3. Botão "Comi" do editor de plano com `.press`.
4. `WeeklyCaloriesChart`: `transition-all` vira transição só de altura/cor.
5. Troca de dia do plano e de aba (perfil, ficha): conteúdo novo entra com `nc-fade` curto.

## Momentos do paciente (uma vez por evento)

1. **Meta do dia:** quando as kcal de hoje entram na faixa de 90% a 110% da meta, o anel do Meu dia
   dá um brilho (anel externo que expande e some, ~600 ms) e o rótulo vira "Meta de hoje batida".
   Uma vez por dia e por usuário. Acima de 110% não comemora (o anel já fica âmbar).
2. **"Comi":** ao marcar, o ✓ se desenha (traço SVG, ~250 ms) e o botão dá o `nc-pop`.
3. **Sequência:** quando a sequência sobe em relação à última vista, o número sobe com contagem curta
   e a chama dá um pulso. Uma vez por valor novo.
4. **Conquista nova:** conquista desbloqueada desde a última visita entra com destaque (fundo
   tangerina que esmaece) e o bloco de conquistas abre sozinho naquela visita. Na primeira visita
   depois da publicação nada é comemorado: só se guarda o que já existe.

Memória dos eventos: `localStorage` por usuário (como `feature-usage`). Trocar de aparelho pode repetir
uma comemoração; aceitável.

## Regras

- Só `transform`/`opacity` (exceção: traço do ✓ via `stroke-dashoffset`), curva `ease-out-expo`, sem
  bounce, nada passa de 700 ms.
- "Menos movimento": nada se mexe; o texto ("Meta de hoje batida", destaque da conquista) continua.
- Leitor de tela: meta batida e conquista nova anunciadas uma vez em região `aria-live="polite"`.
- Lógica (faixa da meta, conquistas novas, sequência subiu, "já comemorado") em
  `src/lib/celebrations.ts`, função pura com teste antes.
- Nada muda no banco.
- Conferência: capturas 390 e 1280 px, claro e escuro; `tsc`, `eslint`, `vitest`, `playwright`.

## Fica com quem constrói

Duração exata de cada efeito dentro dos limites acima; texto em inglês das frases novas.
