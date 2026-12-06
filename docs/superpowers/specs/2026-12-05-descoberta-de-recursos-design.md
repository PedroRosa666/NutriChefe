# Descoberta de recursos: "Comece por aqui" + dicas no momento certo

Data: 05/12/2026 · Frente 1 de 6 da rodada de melhorias pedida pelo Pedro.

## Por que

O NutriChef tem muitos recursos, e vários ficam escondidos: atrás de um menu, de um link solto ou de
uma oferta Premium. O Pedro não tem um caso concreto de alguém que se perdeu. O objetivo é
**prevenir**: que uma pessoa nova (paciente ou nutricionista) descubra o que o app faz nos primeiros
dias, e que quem já usa continue descobrindo o resto na hora em que ele é útil.

Sucesso: um usuário novo consegue dizer, depois de alguns minutos, o que dá para fazer no app; nenhum
recurso importante depende de a pessoa abrir um menu por acaso; nenhuma tela vazia é beco sem saída.

## O que existe hoje (levantado no código)

- Paciente: "Próximas ações" no Meu dia (`src/lib/next-actions.ts`, `NextActions.tsx`) lista
  **tarefas** (check-in, anamnese, plano novo, primeiro registro, conectar nutricionista). Não
  apresenta recursos.
- Nutricionista: "Primeiros passos" (`GettingStarted.tsx`, usado em `NutritionistDashboard.tsx`) com 4
  itens: CRN, perfil ≥75%, primeiro paciente, primeira receita. Fecha com X (localStorage
  `nc-getting-started-hidden:{id}`).
- Nenhum tour, nenhuma marca de "primeiro acesso" no banco. Toda memória de "já vi" é localStorage.
- Recursos difíceis de achar: NutriBot (para quem não é Premium, só via cartão de oferta), calorias
  por foto (invisível sem IA), gerador automático e modelos de plano (dentro do menu "Preencher" do
  editor), evolução/check-in/anamnese do paciente (só links no cartão do nutricionista), modo cozinha
  (dentro da receita), lista de compras a partir do plano.
- Telas vazias só com texto: diário, favoritos, consultas (paciente e ficha), dia da Agenda, ficha
  (diário/saúde), adesão, respostas de check-in, linha do tempo, resumo semanal, chat, avisos.

## Abordagens consideradas

| | Abordagem | Troca |
|---|---|---|
| **A** | Lista "Comece por aqui" por perfil, com "Experimentar" levando à tela certa | Clara e mostra progresso; vale nos primeiros dias |
| B | Tour com balões apontando a tela | Barato de montar, mas quebra quando a tela muda, ruim no celular, quase todos pulam |
| **C** | Dica no momento certo, uma por tela, onde o recurso é útil | Ensina quem já usa também; mais trabalho de mapear |

**Escolhida pelo Pedro: A + C** (05/12). B descartada. Em todas: tela vazia ganha botão de ação.

## Objetivos

1. Cartão **"Comece por aqui"** no Meu dia (paciente) e no Painel (nutricionista), substituindo o
   "Primeiros passos" atual do nutricionista.
2. **Dicas no momento certo** (`FeatureTip`): no máximo uma por tela, só quando o recurso ainda não foi
   usado e a dica não foi dispensada.
3. **Telas vazias com ação**: cada tela vazia da lista acima ganha o botão do próximo passo.
4. Uma fonte única de "recurso já usado" que alimenta o cartão e as dicas.

## Não objetivos

- Tour com sobreposição (B).
- Guardar no banco (sem migration nesta frente). Trocar de aparelho mostra as dicas de novo; se
  incomodar, vira uma frente própria.
- Medir uso (métricas ficam com a MET).
- Mudar regras de Premium.

## Anti-objetivos (falha mesmo funcionando)

- Chatear: mais de uma dica na mesma tela, dica que volta depois de "Entendi", janela que bloqueia.
- Repetir o que "Próximas ações" já diz (tarefa ≠ recurso).
- Empurrar Premium em toda tela: dica de recurso pago só onde ele é útil, sempre com "Entendi".

## Restrições

- Regras do projeto: textos pt/en em `src/lib/i18n`; visual novo (`.surface`, `accent`, sem caixa
  dentro de caixa, sem rótulo em caixa alta); nada de serviço externo; sem migration.
- Celular primeiro: cartão e dicas cabem em 320 px.
- Funciona sem localStorage (modo privado): sem armazenamento, nada quebra; a dica pode reaparecer.

## Como (decidido)

### Registro de uso — `src/lib/feature-usage.ts`

- `markFeatureUsed(userId, featureId)` e `isFeatureUsed(userId, featureId)`, guardados em
  localStorage `nc-features-used:{id}` (lista JSON). Evento no `window` para telas abertas atualizarem.
- Cada recurso chama `markFeatureUsed` no ponto em que é **usado de verdade** (não ao abrir a tela),
  por exemplo: refeição salva no diário, mensagem enviada ao NutriBot, foto analisada, busca "O que tem
  em casa?" feita, modo cozinha aberto, lista de compras gerada, gerador automático rodado, modelo
  aplicado, horários salvos, check-in ligado, convite criado, relatório gerado.
- Quando o dado já está carregado na tela, ele também conta como "usado" (ex.: já tem paciente, já
  tem registro no diário, CRN aprovado).
- *Decisão do construtor (05/12):* o cartão "Comece por aqui" pode fazer **contagens leves** no banco
  (só `count`, uma vez quando o cartão aparece) para os itens que não têm dado carregado: conversa com o
  NutriBot (`ai_messages`), plano montado pelo nutricionista, check-in ligado, horários salvos. Assim o
  que a pessoa fez em outro aparelho não aparece como pendente. Falha da contagem = item segue pelo uso local.

### A. "Comece por aqui" — `src/components/profile/StartHere.tsx`

- Substitui `GettingStarted` (o nutricionista perde o cartão antigo; os 4 passos dele entram no novo).
- Itens em `src/lib/start-here.ts` (função pura, testada): recebe papel + sinais + usados e devolve a
  lista com `done`.
- **Paciente** (6): ver o plano da semana · gerar a lista de compras do plano · conversar com o
  NutriBot · registrar pela foto do prato · "O que tem em casa?" · cozinhar no modo cozinha.
  *Decisão do construtor:* "primeira refeição" e "conectar nutricionista" ficam só em "Próximas ações"
  (são tarefas, não recursos); nada repete o que aquele cartão diz.
- **Nutricionista** (6): verificar o CRN · completar o perfil profissional · convidar o primeiro
  paciente · montar um plano com o gerador automático ou um modelo · abrir os horários de atendimento ·
  ligar os check-ins de um paciente.
- Recurso Premium para quem não tem: o item aparece com a coroa, e "Experimentar" leva à tela do
  recurso, onde a oferta já existe.
- Cada item: título curto, uma frase do que ganha com ele, botão "Experimentar" (link para a tela
  certa, com o parâmetro que já abre a ação quando existir: `?adicionar=1`, `?convidar=1` etc.).
- Barra de progresso "3 de 6". Some quando tudo está feito ou com X ("Esconder", marca **nova**
  `nc-start-here-hidden:{id}`; a antiga `nc-getting-started-hidden` continua só com o papel que tem hoje
  em "Próximas ações").
- **Quem vê (decisão do Pedro, 05/12): todos, uma vez.** Contas novas e antigas. O prazo de 30 dias conta
  a partir da **primeira vez que o cartão aparece** neste aparelho (`nc-start-here-first:{id}`), não da
  criação da conta.
- *Decisão do construtor:* itens do nutricionista que dependem de paciente (plano, check-ins): sem
  paciente, "Experimentar" leva à lista de pacientes com o convite aberto e a frase "convide primeiro";
  com paciente, abre a ficha do primeiro da lista já na aba certa (`ver=plan` / `ver=checkins`).
- Lugar: no Meu dia, logo abaixo do topo e acima de "Próximas ações"; no Painel, no mesmo lugar do
  "Primeiros passos" atual.

### C. Dicas — `src/components/common/FeatureTip.tsx` + `src/lib/feature-tips.ts`

- Dica em linha (não flutuante): faixa `accent-soft` com ícone de lâmpada, texto de uma frase, botão de
  ação (quando houver) e "Entendi". Entrada `.rise-in`.
- Aparece só se: o recurso não foi usado, a dica não foi dispensada (`nc-tips-dismissed:{id}`) e o
  cartão "Comece por aqui" não está mostrando o mesmo recurso na mesma tela.
- Uma por tela (cada tela coloca no máximo um `FeatureTip`).
- Lugares (7):
  - Paciente: diário (foto do prato) · plano (gerar lista de compras) · receita aberta (modo cozinha
    e porções) · conversa com o nutricionista (pedir consulta, se o nutricionista aceita pedidos).
  - Nutricionista: editor de plano vazio (gerador automático / modelos) · ficha do paciente (check-ins,
    se desligados) · Agenda sem consultas (como os pacientes pedem horário).

### Telas vazias com ação

Diário → "Registrar refeição" · Favoritos → "Ver receitas" · Consultas (paciente) → "Escolher horário"
(se o nutricionista aceita pedidos) ou "Conversar" · Dia da Agenda: fica só "Livre" (a semana vazia já
tem mensagem; ganha "Abrir horários" se fechados) · Ficha (diário/saúde) → "Enviar mensagem" ·
Linha do tempo → "Escrever nota" · Chat → sugestão de primeira mensagem · Avisos: texto basta.

### Testes

- Vitest: `start-here.ts` (itens por papel, `done` por sinal ou por uso, some 30 dias depois da primeira exibição),
  `feature-usage.ts` (marca, lê, sem localStorage), regra de visibilidade das dicas.
- Playwright: paciente da demo vê "Comece por aqui", esconde e continua escondido ao recarregar;
  nutricionista vê o cartão no Painel; uma dica aparece no editor de plano vazio e some com "Entendi".

## Fica com quem constrói

Textos exatos (curtos, verbo de ação), ícones, ordem visual fina, quais sinais carregados contam como
"usado" em cada tela, e o desenho exato das telas vazias dentro do visual atual.
