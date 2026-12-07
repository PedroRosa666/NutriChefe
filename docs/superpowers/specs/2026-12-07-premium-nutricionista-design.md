# Premium Nutricionista: mostrar no momento certo (desenho)

Data: 07/12/2026. Item 12 de "Próximos passos" do ESTADO.

## Por quê

O Pedro quer **mais nutricionistas assinando o Premium** (R$ 49,90). Ele não sabe por que não assinam hoje; a
decisão foi começar por "não chegam a ver o Premium" (mais barato, e mostra depois se o problema era o valor).

Hoje (mapa de 07/12):
- 8 pontos de contato (check-ins, horários de atendimento, IA no editor, assistente, PDF, fila de atenção,
  limite de 5 pacientes, Conta) levam todos a `/mentoria-ia`, tela com o nome "Mentoria IA"; nutricionista
  grátis não tem entrada no menu (o ícone só aparece com IA liberada).
- Nutricionista com IA liberada por outro caminho (Premium de paciente, cortesia de IA) cai no chat em
  `/mentoria-ia` e nunca vê a página de venda.
- Pontos mudos: primeira consulta e destaque na lista são só do banco (nada avisa o grátis); o botão de PDF
  leva à página sem dizer por quê.
- A página (`NutritionistPremium`) vende a fila de atenção (grátis, só mostra 3 em vez de 5), diz "PDF com a sua
  marca" (só tem nome e CRN) e não cita check-ins, agenda nem primeira consulta.

## Objetivos

- Uma página de venda própria do nutricionista, certa sobre o que o Premium dá hoje.
- Todo ponto de contato leva a ela dizendo qual recurso trouxe a pessoa.
- Entrada fixa para o nutricionista grátis.
- Os pontos mudos passam a avisar.
- Saber se funcionou: o funil do `/admin` mostra quantos nutricionistas assinaram.

## Fora do escopo

- Preço, teste grátis, cupom (opção C, decisão de preço do Pedro, depois se A não bastar).
- Recursos novos; mudar o que é grátis (modelos de plano continuam grátis).
- Página do Premium do paciente (`PremiumUpgrade`) e `/mentoria-ia` do paciente continuam iguais.

## Anti-objetivos

- Insistir: nada de janela que abre sozinha, contagem regressiva ou aviso em toda tela. Um aviso por ponto de
  contato, no lugar onde o recurso estaria, e uma entrada fixa discreta.
- Prometer o que não existe (regra: o texto descreve o app de hoje).
- Mostrar convite ao Premium para quem já tem (Premium pago, cortesia, demonstração, admin).

## Abordagens

| | Como | |
|---|---|---|
| **A** | Página própria `/premium` + pontos de contato com contexto + entrada fixa + avisos nos pontos mudos + "Assinou o Premium" no funil | **Escolhida pelo Pedro** |
| B | Só corrigir o texto da página atual em `/mentoria-ia` | Continua escondida e com o nome errado |
| C | A + teste grátis de 14 dias | Decisão de preço; misturar impede saber o que funcionou |

## Como (decidido)

1. **Rota `/premium`** (privada no `worker/index.ts`, como `/mentoria-ia`), página nova com o conteúdo do
   `NutritionistPremium` refeito:
   - Nutricionista sem Premium: página de venda. Botão "Assinar o Premium" usa o checkout atual
     (`startCheckout`, plano com `nutritionist_pro`; sem preço no Stripe continua "Em breve").
   - Nutricionista com Premium: "Você já tem o Premium Nutricionista" com a lista do que está liberado e link para
     a Conta (gerenciar assinatura).
   - Paciente: redireciona para `/mentoria-ia` (a venda dele continua lá).
   - Visitante: redireciona para `/login?next=/premium` (decisão minha: a página é para quem já usa o app).
2. **Contexto:** `/premium?de=<recurso>` com `de` ∈ `checkins`, `agenda`, `primeira-consulta`, `ia-plano`,
   `assistente`, `pdf`, `pacientes`, `fila`, `destaque`. A página abre com esse recurso no topo, com uma frase
   "Você chegou aqui por: …" (texto por recurso). `de` desconhecido ou ausente = ordem padrão.
3. **Recursos na página** (ordem padrão; texto descreve o app de hoje):
   pacientes ilimitados (grátis: 5 ativos) · agenda com horários de atendimento e pedidos de consulta ·
   primeira consulta: pacientes novos agendam direto com você em Encontrar nutricionistas · check-ins periódicos ·
   planos montados pela IA · assistente com o seu nome para os pacientes · relatório em PDF com seu nome e CRN ·
   fila de atenção completa (grátis mostra 3) · destaque no topo de Encontrar nutricionistas.
   Abaixo: "Também incluído: NutriBot e calorias por foto para você; tudo do plano grátis".
4. **Pontos de contato** passam a apontar para `/premium?de=…` (texto atual de cada um fica):
   check-ins (`CheckinsSection`), horários (`Booking`), IA no editor (`MealPlanEditor`), assistente
   (`AIAssistantSettings`), fila (`AttentionPanel`), limite de pacientes (`PatientsPanel`, os dois links), Conta e
   cartão do perfil (`AccountSettings`, `ProfileCard`, sem `de`), item do "Comece por aqui" que leva à venda.
   `/mentoria-ia` para nutricionista sem IA redireciona para `/premium` (links antigos e o `NutritionistPremium` somem).
5. **Pontos mudos:**
   - PDF (`PatientDetail`): sem Premium, o botão abre uma janela curta "O relatório em PDF faz parte do Premium
     Nutricionista" com "Conhecer o Premium" (`/premium?de=pdf`) e "Agora não".
   - Primeira consulta e destaque: no Perfil profissional do nutricionista grátis com perfil público, uma linha
     "Com o Premium, pacientes novos agendam a primeira consulta direto com você e seu perfil aparece no topo de
     Encontrar nutricionistas" com link (`/premium?de=primeira-consulta`). Some com Premium.
6. **Entrada fixa:** nutricionista sem Premium (e que não é demo nem admin) vê no Painel, perto do contador de
   pacientes, a pílula "Premium Nutricionista" (`/premium`); no cabeçalho, ícone de coroa no lugar do ícone da IA
   (que hoje não aparece para ele). Nada disso para quem já tem.
7. **Medir (decisão do Pedro: opção A):** `admin_activation_funnel` ganha, no bloco do nutricionista, dois números
   à parte (não são etapa da sequência nem dependem da turma de contas novas): `premium_new` = assinaturas pagas do
   plano com `nutritionist_pro` com `started_at` no período (qualquer idade de conta) e `premium_active` =
   assinaturas pagas ativas hoje (`status = 'active'`, `stripe_subscription_id` não nulo). Sem demo nem admin.
   Tela: "Assinaram o Premium no período: N · Ativas hoje: M". Migration nova (substitui a função; mesma assinatura).
8. Textos pt e en. Visual 09/12 (`.surface`, sem caixa dentro de caixa, `accent` só em marcas).

## Calls minhas (da conferência de quem constrói)

- **Quem já tem Premium** (some pílula, coroa e avisos; `/premium` mostra "Você já tem"): `nutritionistPro` do
  `usePremiumStore` (servidor: `has_feature(..., 'nutritionist_pro')`, inclui cortesia), ou demonstração, ou
  admin. Uma função só decide (`showNutritionistUpsell`), usada em todos os pontos.
- **Nutricionista com IA por outro caminho** (Premium de paciente, cortesia de IA) e sem `nutritionist_pro`: vê os
  dois ícones no cabeçalho, IA (vai ao chat) e coroa (vai a `/premium`). A coroa não substitui nada; aparece para
  todo nutricionista com `showNutritionistUpsell`.
- **Admin** em `/premium`: "Você já tem" (o admin tem tudo liberado).
- **Status da assinatura:** só `active` (os outros valores possíveis são `cancelled`, `expired`, `pending`).
- **Volta do Stripe:** continua na página de sucesso atual (`/assinatura/sucesso`); sem mudança na Edge Function.

## Testes

- Vitest: escolha da ordem pelo `de` (função pura); redirecionamentos por tipo de conta.
- Banco: `premium_paid` conta só pago e ativo, ignora cortesia, demo e admin.
- E2E: o nutricionista da demonstração é Premium (cortesia): conferir que **não** vê pílula, coroa nem aviso;
  `/premium` mostra "Você já tem". Nutricionista grátis: captura com o premium simulado (`my_premium`).
- `/premium` entra na varredura de acessibilidade (`SCREENS`).

## Deixado para quem constrói

Texto final de cada recurso e da frase "Você chegou aqui por", desenho da página, ícones.
