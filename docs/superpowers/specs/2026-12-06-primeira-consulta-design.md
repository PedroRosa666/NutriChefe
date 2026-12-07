# Frente 6: primeira consulta sem vínculo (desenho)

Data: 06/12/2026 (rodada de melhorias de 05/12, frente 6 de 6). Decisões do Pedro: aceite cria o vínculo completo
na hora (A); construir sobre o pedido de consulta que já existe (caminho 1); regras contra spam e de visibilidade
propostas abaixo, aprovadas junto com o caminho.

## Por quê

Hoje um paciente sem nutricionista encontra alguém em "Encontrar nutricionistas", mas só consegue pedir consulta
depois de receber e usar um código de convite. Isso trava o caminho natural (achar → marcar a primeira consulta)
e faz o nutricionista Premium perder paciente novo. Em 09/12 o Pedro já tinha decidido que a primeira consulta
seria um pedido sem vínculo, com limite contra spam, e o vínculo nasceria no aceite.

## Objetivos

- Paciente logado, sem vínculo com aquele nutricionista, pede o primeiro horário pelo Encontrar nutricionistas e
  pelo perfil público, com o mesmo calendário de semana que já existe (`SlotPicker`).
- O nutricionista recebe o pedido nos mesmos lugares dos pedidos de hoje (Agenda e Painel), com o selo
  "Primeira consulta", e aceita ou recusa.
- Aceitar cria, na mesma transação, o vínculo ativo (como `redeem_nutritionist_invite`) e a consulta. A anamnese
  abre sozinha pelo gatilho que já existe (`trg_create_anamnesis_on_link`).

## Fora do escopo

- Pagamento da consulta, videochamada, cadastro de visitante dentro da janela de horários.
- Mensagens antes do aceite (o chat continua exigindo vínculo).
- Mudar o fluxo de convite, que continua igual.

## O que não pode acontecer (anti-objetivos)

- Nutricionista ver diário, perfil de saúde, peso ou qualquer dado do paciente antes de aceitar. Antes do aceite
  ele vê só o nome, o horário e a observação do pedido.
- Paciente marcar sem saber que o aceite dá acesso aos dados dele.
- Um usuário inundar nutricionistas de pedidos.
- Regra só na tela: toda regra (quem pode pedir, limites, quem pode ler) fica no banco (regra de 12/11).

## Regras

1. **Quem recebe:** nutricionista com CRN aprovado e perfil público (o mesmo filtro de quem aparece em Encontrar
   nutricionistas), Premium Nutricionista (`has_feature(..., 'nutritionist_pro')`), pedidos abertos
   (`accepting_requests`), aceitando pacientes novos (`profiles.accepting_new_clients`, campo que já existe no
   perfil profissional; minha decisão: "não aceito pacientes novos" fecha a primeira consulta) e pelo menos uma
   faixa de horário. Sem isso, o botão não aparece e o banco recusa.
2. **Quem pede:** usuário logado do tipo paciente (`user_type = 'Client'`). Nutricionista não pede. Visitante que
   toca em "Agendar consulta" vai para entrar/cadastrar (a janela de entrar que já existe) e, depois de entrar,
   volta à mesma tela; não precisa reabrir o calendário sozinho.
3. **Paciente com outro nutricionista:** pode pedir (como já pode com convite; o banco aceita vários vínculos).
4. **Limites contra spam** (no banco, erro novo `request_limit`, recuperável na tela com frase própria):
   - no máximo 1 pedido de primeira consulta aberto por paciente, somando todos os nutricionistas;
   - no máximo 5 pedidos de primeira consulta criados por paciente em 7 dias;
   - depois de uma recusa, o mesmo paciente só pede de novo ao mesmo nutricionista 7 dias depois. Pedido que expirou
     sem resposta não conta para essa espera (minha decisão: o silêncio é do nutricionista; o limite de 1 aberto e o
     de 5 por semana já seguram a repetição).
   O limite que já existe (1 pedido aberto por par paciente+nutricionista) continua.
5. **Horário:** o mesmo conferido hoje (`availability_slots_for`, com o paciente para não sobrepor consultas dele);
   conflito = `slot_taken`.
6. **Aceite:** se o nutricionista perdeu o Premium e está no limite grátis de 5 pacientes, o aceite recusa com
   `patient_limit` (mesma regra do convite) e o pedido fica aberto. Vínculo que existia e terminou é reativado
   (`ON CONFLICT ... DO UPDATE`, como no convite), com `consent_at = now()`. O aceite confere de novo CRN aprovado
   (sem CRN não nasce vínculo: regra de 11/11); se não estiver, recusa com `not_allowed`.
6a. **Nutricionista deixou de valer a regra 1 com pedido aberto** (minha decisão): CRN que perde a aprovação encerra
   os pedidos de primeira consulta abertos dele no mesmo caminho que hoje encerra os vínculos, com `resolution`
   nova `unavailable` e aviso ao paciente. Perfil que vira privado, pedidos fechados ou "não aceito pacientes novos"
   não encerram o que já foi pedido: o nutricionista ainda responde (foi ele quem mudou, e o pedido expira sozinho).
7. **Recusa e expiração:** recusa encerra sem vínculo e avisa o paciente (`appointment_request_answered`, já existe).
   Expira quando o horário passa (job que já existe). Desistir funciona igual.
8. **Consentimento:** antes de enviar um pedido de primeira consulta, a janela mostra a frase "Se [nome] aceitar,
   vocês ficam vinculados e [nome] passa a ver seu diário, plano e perfil de saúde. Você pode encerrar o vínculo
   quando quiser." O envio já é o consentimento; `consent_at` grava no aceite.
9. **Marca no pedido:** coluna `first_visit boolean` em `appointment_requests`, decidida pelo banco no momento do
   pedido (verdadeira quando não havia vínculo ativo). Pedido normal continua igual.

## Banco (uma migration)

- `appointment_requests.first_visit boolean NOT NULL DEFAULT false` e `client_name text` com o nome do paciente
  gravado no pedido: o nutricionista ainda não lê o perfil de quem não é paciente, e a tela de hoje busca o nome
  por junção com `profiles`. (Alternativa aceitável: função que devolve os pedidos com o nome. Escolha do builder;
  o importante é não abrir a leitura de `profiles`.)
- Leitura (política de SELECT): o nutricionista lê também os pedidos `first_visit` endereçados a ele (qualquer
  status); o paciente lê os próprios pedidos `first_visit`. O resto continua exigindo vínculo.
- `request_appointment`: aceita quem não é paciente ativo quando a regra 1 vale para o nutricionista e a 2 para o
  usuário; aplica os limites da regra 4 (com o mesmo `pg_advisory_xact_lock`, mais um travamento por paciente para
  o limite global); grava `first_visit` e `client_name`.
- `available_slots`: devolve os horários também a paciente sem vínculo quando a regra 1 vale.
- Função nova para a tela saber com quem dá para marcar primeira consulta: recebe uma lista de ids de
  nutricionistas (os da página aberta) e devolve, só para os que passam na regra 1, os mesmos campos de
  `booking_options` (`nutritionist_id, full_name, duration_min, mode, timezone`). Só autenticado.
- `answer_appointment_request` no aceite de pedido `first_visit`: confere a regra 6, cria/reativa o vínculo e depois
  a consulta, tudo na transação (se a consulta der `slot_taken`, o vínculo também volta). A conferência de hoje
  `is_my_patient(client_id)` vale só para pedido normal.
- Aviso para o nutricionista (`appointment_requested`) leva `first_visit: true` no conteúdo, para o texto do push e
  do sino dizerem "pediu uma primeira consulta". Push nunca leva a observação.
- `send-push` (Edge Function, publicação com autorização do Pedro): com `first_visit`, título "Pedido de primeira
  consulta" e link para a Agenda (`/painel?ver=agenda` ou o caminho que a Agenda usa), porque o link de hoje abre a
  ficha do paciente, que o nutricionista ainda não pode ver. Para `unavailable`, texto próprio ao paciente. A função
  nova só lê campos novos do conteúdo, então pode ser publicada antes da migration.
- `CLIENT_CONTRACT` sobe para 8 com `app_min_client()` só se uma tela antiga quebrar com a coluna nova; colunas novas
  em SELECT explícito não quebram, então a decisão é do builder depois de conferir.

## Telas

- **Encontrar nutricionistas e perfil público:** "Agendar consulta" aparece também para quem pode marcar primeira
  consulta (hoje só para o próprio nutricionista). Mesma janela e calendário; acima do botão de enviar, a frase da
  regra 8. Pedido aberto mostra "Pedido enviado" como hoje. Erro `request_limit` com frase que diz o que fazer
  ("Você já tem um pedido de primeira consulta esperando resposta" / "Você fez muitos pedidos esta semana").
- **Meu dia do paciente:** o pedido de primeira consulta aberto aparece onde os pedidos aparecem hoje, com
  "Desistir do pedido". Paciente sem nutricionista continua vendo a ação "sem nutricionista", mas com o pedido
  aberto ela dá lugar ao pedido.
- **Nutricionista (Agenda e Painel, `AppointmentRequestsPanel`):** o pedido mostra o selo "Primeira consulta"
  (`accent`), o nome, o horário e a observação; sem link para a ficha (não existe ainda). O botão "Aceitar"
  explica numa linha que a pessoa vira paciente. Depois do aceite, o link para a ficha passa a existir.
- Primeiras consultas não entram na fila "Precisa de atenção" (ela é por paciente; regra de 06/12: pedidos não
  entram na fila).

## Testes

- Banco (`supabase/tests`, PGlite): pedir sem vínculo (permitido/recusado pela regra 1 e 2), os três limites,
  leitura antes do aceite (nutricionista não lê perfil/diário; lê o pedido), aceite cria vínculo + consulta +
  anamnese, aceite com `slot_taken` não deixa vínculo, `patient_limit` no aceite, recusa sem vínculo, vínculo
  antigo reativado.
- Lógica e tela: o que der em vitest; a janela de agendamento não tem e2e (o nutricionista da demo não é público,
  já registrado no ESTADO); conferir por captura com lista simulada, como em 09/12. Acessibilidade: a varredura
  `e2e/acessibilidade.e2e.ts` continua sem violação grave.

## Deixado para o builder

- Formato exato da função de opções e se o nome vai em coluna ou em função.
- Textos finais em pt e en (seguindo o tom das frases de agendamento que já existem).
- Ordem das tarefas e como dividir a migration em passos testáveis.

## Ordem de publicação

1. `send-push` (autorização do Pedro): só reconhece campos novos, não muda nada enquanto eles não existem.
2. Migration (`npm run db:status`, depois `npm run db:push`, com autorização): só alarga o que já existe, então o app
   antigo continua funcionando com ela aplicada.
3. App (commit e push com autorização).
