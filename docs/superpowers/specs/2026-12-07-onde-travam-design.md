# MET, parte 2: onde os usuários travam por erro (desenho)

Data: 07/12/2026. Segunda metade da MET (`docs/plano-implementacao-2026-10-23.pdf`, seção 13: "medir também erros,
conflitos, falhas de leitura e operações cujo resultado ficou indeterminado").

## Por quê

O Pedro quer **saber onde os usuários estão travando por erro**. Hoje `client_errors` só guarda erro não tratado
(JavaScript quebrou, promessa sem `catch`). Quase toda falha que a pessoa vê é tratada e vira um aviso (71 avisos de
erro em 46 telas) e não fica registrada: horário ocupado, limite de pacientes, salvar com a rede caindo, "não foi
possível verificar", pagamento que não abre.

## Objetivos

- Registrar toda chamada ao servidor que falha (banco, funções, Edge Functions, arquivos, login), com tela, operação
  e tipo de falha.
- No `/admin`, um bloco "Onde travam": tela × operação × tipo, com falhas e pessoas atingidas em 7 ou 30 dias.
- Funcionar sem conexão: o que falhou offline é enviado quando a rede volta.

## Fora do escopo

- Falha que não passa pelo servidor (já cai em `client_errors`).
- Ver falhas de uma pessoa específica; alerta automático; tabela `domain_events`.

## Anti-objetivos (regras do plano, MET 03, 05, 06)

- Nada de texto de erro, nome, e-mail, valor, id ou corpo de requisição no registro. Só campos de lista fechada.
- Só o administrador lê, e só agregado (sem `user_id` na resposta).
- O registro nunca atrasa nem quebra o app: falha do coletor é engolida em silêncio.
- Demonstração e administradores fora da leitura.

## Abordagens

| | Como | |
|---|---|---|
| **A** | Camada de rede: `fetch` próprio no cliente do Supabase anota toda chamada que falha | **Escolhida pelo Pedro**: cobre tudo de uma vez, inclusive o que for criado depois |
| B | Cada um dos 71 avisos de erro manda um código | Trabalhoso, fácil de esquecer um, aviso novo precisa lembrar |
| C | Dentro de cada função do banco | Não vê rede nem carregamento; dezenas de funções |

## Como (decidido)

1. **Coletor no navegador** (`src/lib/failure-log.ts`): `createClient(url, key, { global: { fetch: trackedFetch } })`.
   `trackedFetch` chama o `fetch` original, devolve a resposta intacta e, quando falha, anota um evento:
   - **Falha** = exceção do `fetch` (rede) ou resposta com status ≥ 400. Fora: `AbortError` (navegação cancelada),
     chamadas ao próprio coletor, e `HEAD`.
   - **Operação** (lista fechada de formatos, do endereço): `rpc:<nome>` (`/rest/v1/rpc/<nome>`),
     `<metodo> <tabela>` (`/rest/v1/<tabela>`, método GET/POST/PATCH/DELETE), `fn:<nome>` (`/functions/v1/<nome>`),
     `storage:<bucket>` (`/storage/v1/object/.../<bucket>/...`), `auth:<ação>` (`/auth/v1/<ação>`: token, signup,
     recover, user…). Nada da query string.
   - **Tipo**: `network` (sem resposta), código conhecido de `APP_ERROR_CODES` (`src/lib/app-errors.ts`) lido do
     corpo da resposta (`message` ou `code` do PostgREST/Edge Function, só se bater exato na lista), senão
     `http_<status>` (ex.: `http_500`, `http_401`). O corpo é lido de um `clone()` só nas falhas e descartado.
   - **Tela**: `location.pathname` com segmentos de id trocados por `:id` (uuid, número, slug de receita) + só os
     parâmetros `tab`, `ver` e `secao` da query (os que dizem qual tela é), ex.: `/perfil?tab=patients&ver=plan`.
   - **Papel**: `client`, `nutritionist`, `visitor` (sem sessão).
   - Eventos iguais (tela + operação + tipo) na mesma visita somam num contador. Envio em lote a cada 15 s e em
     `pagehide`; no máximo 50 eventos distintos por visita. Sem conexão (ou envio falhou), o lote vai para
     `localStorage` (até 50) e sai no evento `online` ou na próxima visita. Só em produção (`import.meta.env.PROD`),
     como o `reportError` atual.
2. **Banco** (migration nova):
   - Tabela `operation_failures` (`user_id` default `auth.uid()` com `ON DELETE SET NULL`, `role`, `screen`,
     `operation`, `kind`, `status` smallint, `count` int, `created_at`), RLS ligada, sem política de leitura ou
     escrita direta.
   - `log_operation_failures(p_events jsonb)` `SECURITY DEFINER`, para `anon` e `authenticated`: valida cada evento
     (formatos por expressão regular, tamanhos, `count` 1–100, no máximo 50 por chamada) e descarta o inválido em
     silêncio; teto de 200 linhas por usuário por hora (visitante: 2000 por hora no total). Nunca levanta erro.
   - `admin_operation_failures(p_days int)` (`assert_admin`, 7 ou 30): agrupa por tela, operação e tipo; devolve
     `failures` (soma de `count`), `people` (usuários distintos; visitantes contam como 0), `last_at`; sem demo nem
     admin; ordenado por pessoas e depois por falhas; até 100 linhas.
   - Limpeza: linhas com mais de 90 dias apagadas por job diário no `pg_cron` (como os outros jobs).
   - Exportar meus dados (LGPD): fica de fora com o motivo, como `client_errors` (registro técnico sem conteúdo, apagado
     em 90 dias; lista `NOT_EXPORTED`). Excluir a conta tira o vínculo (`SET NULL` deixa a contagem
     anônima).
3. **Tela no `/admin`**, aba Erros: bloco "Onde travam" acima da lista atual, com 7/30 dias, uma linha por tela ×
   operação × tipo: tela e operação em nome legível quando conhecido (mapa pequeno no front; senão o técnico), tipo em
   frase ("Sem conexão", "Horário já ocupado", "Erro do servidor (500)"), pessoas e falhas. Visual 09/12.

## Calls minhas (da conferência de quem constrói)

- **Tipo pelo código do Postgres também:** reaproveita o mapeamento do `errorCode()` (`23P01` → `slot_taken`, `42501`
  → `not_allowed`, `40001`, `23514`…), aplicado só ao corpo da falha, sem guardar texto. Sem isso "horário já
  ocupado" sairia como `http_409`.
- **Login e cadastro:** o Auth manda `error_code` próprio; uma lista fechada vira tipo (`invalid_credentials`,
  `email_exists`, `email_not_confirmed`, `weak_password`, `over_email_send_rate_limit`, `user_already_exists`).
  Esses e os códigos de regra (`slot_taken`, `patient_limit`, `request_limit`, `premium_required`…) aparecem no bloco
  como "regra ou dado digitado", separados de "defeito ou rede" (`http_5xx`, `network`, `http_4xx` sem código), para
  senha errada não se misturar com defeito real.
- **Fora do registro:** renovação automática de sessão (`auth:token` de refresh) e `406` com `PGRST116` (`.single()`
  sem linha, que o app trata como "não existe").
- **Falhas de fundo entram** (contagens do "Comece por aqui", carregamento ao voltar à aba, fontes das "Próximas
  ações"): elas viram "não foi possível verificar" ou tela incompleta, que também é travar. O nome da operação mostra
  o que é; sem coluna nova.

## Testes

- Vitest: classificação do endereço em operação; tela sem ids e só com `tab`/`ver`/`secao`; tipo pelo corpo só em
  código da lista; `AbortError` ignorado; lote soma iguais e respeita 50; fila offline; `trackedFetch` devolve a mesma
  resposta e não lança quando o coletor falha.
- Banco: inválido descartado sem erro; teto por hora; não admin recebe `not_allowed`; demo e admin fora; resposta sem
  `user_id`; tabela listada em `NOT_EXPORTED`.
- E2E: o app segue funcionando com o coletor recusando (rota do coletor simulada com 500). A leitura no `/admin`
  não tem e2e (a demonstração não é admin): captura com a resposta simulada.

## Deixado para quem constrói

Nomes legíveis do mapa de telas/operações, desenho fino do bloco, intervalo exato do lote.
