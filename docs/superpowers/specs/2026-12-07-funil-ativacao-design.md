# MET: funil de ativação (desenho)

Data: 07/12/2026. Parte MET do plano de implementação (`docs/plano-implementacao-2026-10-23.pdf`, seção 13).

## Por quê

O Pedro quer saber **onde os usuários desistem antes de usar de verdade**. Os totais da Visão geral do `/admin`
(`admin_stats()`) dizem quantos entraram, não em que etapa pararam.

## Objetivos

- Um funil por tipo de conta, para as contas criadas num período, mostrando quantas chegaram a cada etapa e
  quantas pararam em cada uma, com a maior queda em destaque.
- Funciona já com os usuários que existem hoje.

## Fora do escopo (decisão do Pedro: opção A)

- Tabela `domain_events` e gatilhos de evento. O funil é calculado na hora a partir do que o banco já guarda.
- Métricas de falha (erros, conflitos, resultado indeterminado): a outra metade da MET, para quando for prioridade.
- Cliques e navegação; ver cada usuário individualmente.

## Anti-objetivos

- Mostrar qualquer dado de uma pessoa (nome, e-mail, id). Só contagens (MET 03 e 05).
- Contar demonstração, administrador ou conta de teste (MET 04).
- Mexer no app do paciente ou do nutricionista: nada novo é gravado, nada fica mais lento (MET 06).

## Abordagens consideradas

| | Como | Escolha |
|---|---|---|
| **A** | Função de banco só para admin calcula o funil na hora a partir das tabelas atuais | **Escolhida**: responde hoje, com os usuários atuais, sem gravar nada |
| B | `domain_events` com gatilhos em cada marco | Começa vazia; ~3x o trabalho; só ganha histórico de conta excluída e data exata |
| C | A agora, B para falhas depois | É a A; a parte de falhas fica registrada como próximo passo |

## Etapas (aprovadas pelo Pedro)

**Paciente** (`profiles.user_type = 'Client'`)
1. Criou a conta (`profiles.created_at` no período)
2. Confirmou o e-mail (`auth.users.email_confirmed_at` preenchido)
3. Preencheu o perfil de saúde (linha em `client_health_profiles` com peso, altura e data de nascimento)
4. Fez o primeiro registro
5. **Uso de verdade:** registros em 3 dias diferentes dentro dos 7 primeiros dias da conta

**Nutricionista** (`profiles.user_type = 'Nutritionist'`)
1. Criou a conta
2. Confirmou o e-mail
3. Enviou o CRN (linha em `nutritionist_verifications`)
4. CRN aprovado (`status = 'approved'`)
5. Primeiro paciente (linha em `nutritionist_clients`, qualquer status: convite ou primeira consulta aceita)
6. Publicou o primeiro plano (`meal_plan_versions` com `published_by` = ele)
7. **Uso de verdade:** um paciente dele registrou depois de receber um plano dele (registro com data igual ou
   posterior ao primeiro `published_at` de um plano publicado por ele para esse paciente)

## Regras de contagem (calls minhas, para o Pedro conferir)

- **Registro** = linha em `nutrition_log_entries` (diário) **ou** marcação "Comi"/"Outra coisa" em
  `meal_plan_checks` (status `ate` ou `other`). "Pulei" não conta. O dia é `entry_date` / `check_date`.
- **Funil em sequência:** cada etapa conta quem chegou nela **e** em todas as anteriores, para a queda ser lida
  como "parou aqui". Quem fez uma etapa fora de ordem (registrou sem perfil de saúde) fica na etapa em que parou.
- **Conta nova demais:** a etapa 5 do paciente só tem como denominador contas com 7 dias ou mais; as mais novas
  aparecem como "ainda no prazo" e não contam como desistência.
- **Fora do funil:** `profiles.is_demo`, contas em `app_admins`, e qualquer conta ligada a um nutricionista demo
  não entra (o demo nunca alcança conta real, regra de 10/11). Conta de teste do e2e é demonstração.
- **Período:** contas criadas nos últimos 30, 90 (padrão) ou 365 dias, no fuso `America/Sao_Paulo`.
- Conta excluída some do funil (limite conhecido da opção A).

## Como (decidido)

- Migration nova com `admin_activation_funnel(p_days int) RETURNS jsonb`, `SECURITY DEFINER`, começa com
  `assert_admin()` (MET 05); `p_days` só aceita 30, 90 ou 365. Devolve por tipo de conta a lista de etapas com
  `key` e `count`, mais `too_recent` do paciente. Nada de id ou nome.
- No `/admin`, aba Visão geral: bloco "Funil de ativação" abaixo dos totais, com seletor de período (30 / 90 /
  365 dias), dois funis lado a lado no computador e empilhados no celular. Cada etapa numa linha: nome, número,
  barra proporcional à etapa 1 e "−N parou aqui"; a etapa com a maior queda em percentual ganha destaque
  (`accent`). Visual do 09/12: `.surface`, sem caixa dentro de caixa.
- Lógica pura da maior queda e dos percentuais em `src/lib/activation-funnel.ts` (vitest).
- Textos em pt e en.

## Testes

- Banco (PGlite, `supabase/tests/activation-funnel.test.ts`; o `auth.users` do harness ganha
  `email_confirmed_at`): não admin recebe erro (MET 05); demo e admin não contam (MET 04); conta sem confirmação
  para na etapa 1 (MET 02); 3 registros no mesmo dia não são "uso de verdade"; "Comi" conta e "Pulei" não; conta
  com menos de 7 dias entra em `too_recent`; etapa 7 do nutricionista só com registro depois do plano; período
  fora de 30/90/365 é recusado.
- Vitest da lógica; o bloco entra na varredura de acessibilidade se o admin já estiver nela (senão, captura).

## Deixado para quem constrói

Forma exata do JSON, nomes das chaves das etapas, desenho fino das barras.
