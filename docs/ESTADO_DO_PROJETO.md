# NutriChef: estado do projeto e próximos passos

> **Este arquivo precisa ser mantido em dia.** Ele é o contexto do projeto para qualquer chat novo
> (o `CLAUDE.md` da raiz o carrega sozinho). **Ao terminar qualquer tarefa que mude o sistema**
> (função nova, correção, migration, deploy, decisão do Pedro), atualize as seções
> "O que já existe", "Últimas entregas" e "Próximos passos" **no mesmo trabalho**, antes de dar a
> tarefa por encerrada. Item feito sai de "Próximos passos" e entra em "Últimas entregas".
> Mantenha curto: detalhe técnico fica no código, nos commits e no README.

Última atualização: 14/12/2026 (conferências do lote de 30/11 feitas; demonstração sem "Enviar foto"; testes que oscilavam corrigidos na causa, menores do "Onde travam", `pg_temp` nas funções, catálogo com dieta paginado depois da conferência, migration `20261215120000`; "Algo deu errado" logo após publicar: até 4 recargas com espera; cartão do Perfil sem a capa verde decorativa e sem "Paciente Premium" repetido; onde travam: falhas de rede e do servidor no `/admin` → Erros, migration `20261214120000` aplicada; 13/12: ajustes do Premium, migration `20261213120000` aplicada; Premium Nutricionista no momento certo: página `/premium`, migration `20261212120000` aplicada; MET: funil de ativação no `/admin`, migration `20261211120000` aplicada; achados menores da frente 6 corrigidos, migration `20261210120000` aplicada; frente 6: primeira consulta sem vínculo, migration `20261209120000` aplicada, `send-push` v20, publicada em `1315edc`; acabamento e acessibilidade publicados em `d4769f8`, e2e no site 27/27; cores "Creme solar", filtros e formulários coloridos, páginas numeradas no catálogo, publicados em `4384b39`, e2e no site 24/24; animações: acabamento e comemorações do paciente, publicada em `a7f1f29`, e2e no site 24/24; agente `auditor-cores` criado; 12/12: celular: Meu dia, plano, receita, horários e cabeçalho de visitante; publicada em `b50fb46`; filtro translúcido corrigido em `e9e456d`; 11/12: animações: hover do cartão de receita, janelas, barras; telas grandes enxutas: Resumo da ficha com quadro "Desde a última consulta" e blocos recolhidos, editor de plano sem caixas, metas do diário em uma linha; sem migration, publicada em `6fb444a` (e2e no site 24/24); 10/12: descoberta de recursos: "Comece por aqui", dicas no momento certo, telas vazias com ação; sem migration, publicada em `0160b2e` com a repaginação; 09/12: repaginação visual e agenda: fontes próprias, superfícies sem borda, Agenda em abas, horários em faixas com prévia, calendário de semana para pedir consulta, "Agendar consulta" em Encontrar nutricionistas; sem migration; 08/12: 8 melhorias de usabilidade, migration `20261208120000`; skill `testar-nutrichef` instalada em `.claude/skills/`; 07/12: MOD publicada: migration `20261207120000` aplicada; 06/12: achados da varredura com Playwright corrigidos; AGEN B publicada: migration `20261206120000` aplicada, job `appointment-request-expiry` no pg_cron, `send-push` v19; 05/12: AGEN A e check-ins na fila publicados, migrations `20261204120000` e `20261205120000` aplicadas, job `reschedule-expiry` no pg_cron; 04/12: DIA publicada, sem migration; 03/12: CHECK publicada, migration `20261203120000` aplicada, job `checkins` no pg_cron; 02/12: EVO publicada, migration `20261202120000` aplicada; `db.mjs` não põe mais a senha na linha de comando; 01/12: ANA publicada; lock restaurado em `14fcb7f`; antes: lote de segurança publicado e migration `20261130120000` aplicada, contrato 7; todas as imagens do catálogo funcionando; 55 receitas, 22 de café da manhã; antes, em 12/11: 47 receitas no catálogo; migrations `20261118120000` e `20261119120000` aplicadas e função `ai-chat`
publicada: só o servidor grava em `ai_messages`, receita e perfil público só com CRN aprovado; lote de segurança:
migrations `20261116120000` e `20261117120000` aplicadas, funções `demo`, `send-push`, `admin` e
`ai-chat` publicadas, "Serve para" marcado nas 24 receitas).

---

## 1. O que é

App web (PWA instalável) de receitas saudáveis e acompanhamento nutricional, em português e inglês.
Dois públicos: **paciente** (diário, plano, metas) e **nutricionista** (pacientes, planos, mensagens).
O nutricionista é o usuário principal. Tem Premium para os dois e um painel de administrador.

- Site: https://nutrichef.app.br (o antigo `app.nutrichefe.workers.dev` e o `www` redirecionam).
- Demo sem cadastro para recrutadores: https://nutrichef.app.br/demo (par paciente+nutricionista
  descartável, 24 h, IA limitada a 5 mensagens).
- Repositório **privado**: github.com/PedroRosa666/NutriChefe (branch `main`).

## 2. Como funciona por dentro

| Parte | Onde |
|---|---|
| Front | React + TypeScript + Vite + Tailwind + Zustand (`src/`) |
| Hospedagem | Cloudflare Workers (Worker "app"). **Push na `main` publica sozinho** (Workers Builds) |
| Worker | `worker/index.ts`: só em `/`, `/receita/*`, `/sitemap.xml`, `/robots.txt` (SEO e 301); o resto são arquivos estáticos |
| Banco/Auth/Storage | Supabase, projeto `ptmfcodrlfufrzkxrtxg` (RLS em todas as tabelas) |
| Edge Functions | `ai-chat`, `admin`, `demo`, `send-push`, `create-checkout-session`, `create-portal-session`, `stripe-webhook`, `delete-account` |
| IA | Gemini, via `ai-chat` (cota por usuário no servidor) |
| Pagamento | Stripe (web). Google Play Billing só no lançamento na Play Store |
| Testes | `npx vitest run` (lógica + banco em PGlite), `npx playwright test` (tela, headless; o servidor local usa os cabeçalhos de `worker/security-headers.ts`, então o CSP vale nos testes), `npm run test:e2e:prod` (os mesmos contra o site no ar), skill local `testar-nutrichef` |

## 3. O que já existe

**Visual (09/12):** títulos em Young Serif (um peso só, sem negrito) e texto em Figtree (arquivos em `public/fonts`, guardados offline
pelo service worker); superfície única `.surface` (sem borda, sombra quente) e destaque tangerina, também nos pedidos de consulta (antes violeta)
(`accent`, `accent-soft`, `accent-ink` no Tailwind) para "hoje", disponibilidade e pendências; cartões
antigos com borda e caixas internas neutras são redesenhados pelo CSS (`src/index.css`); entrada `.rise-in`
que respeita "menos movimento".

**Descoberta de recursos (10/12):** cartão "Comece por aqui" no Meu dia (6 recursos) e no Painel (6 passos;
substituiu "Primeiros passos"), para contas novas e antigas, por 30 dias a partir da primeira exibição;
"feito" pelo uso registrado (`src/lib/feature-usage.ts`, localStorage) ou por contagens leves no banco
(`src/services/start-here.ts`); 7 dicas no momento certo (`FeatureTip`, regra em `src/lib/feature-tips.ts`);
telas vazias com o próximo passo. Desenho e plano em `docs/superpowers/`.

**Telas enxutas (11/12):** Resumo da ficha abre com o quadro "Desde a última consulta" (peso, dias com registro,
média de calorias, adesão, próxima consulta; sem consulta passada, últimos 7 dias; cálculo em
`src/lib/patient-snapshot.ts`) e alimentação da semana numa linha + gráfico; registros, adesão, perfil de saúde e
peso ficam recolhidos (`Collapsible`, `<details>`). Editor de plano (ficha e paciente) com refeições separadas por
linha fina; "Pedidos de troca" só aparece com pedido. Diário: metas em uma linha com "Ajustar" e metas para
acompanhar como botões; no computador, metas numa coluna estreita ao lado do diário.

**Comemorações do paciente (13/12):** meta do dia (90% a 110% das kcal) faz o anel do Meu dia brilhar uma vez
por dia; "Comi" marcado desenha o ✓; sequência que sobe conta até o número novo; conquista nova abre o bloco
de conquistas com destaque. Regra e memória em `src/lib/celebrations.ts` (`localStorage` por usuário; a primeira
visita só guarda o que já existe). Nutricionista não tem comemoração, só acabamento.

**Primeira consulta sem vínculo (13/12):** paciente sem nutricionista agenda a primeira consulta em Encontrar nutricionistas
ou no perfil público (visitante vê "Entre para agendar" só em quem recebe); antes de enviar, a frase de consentimento diz que o
aceite dá acesso a diário, plano e perfil de saúde. O nutricionista vê o pedido com o selo "Primeira consulta" (só nome, horário
e observação); aceitar cria o vínculo e a consulta juntos (anamnese abre como no convite). Regra no banco
(`accepts_first_visits`, `first_visit_options`, `appointment_requests.first_visit`).

**Para todos:** conta com confirmação de e-mail; catálogo com páginas numeradas (12 por página) e filtros e busca sem acento;
dietas conferidas pelos ingredientes; avaliações e favoritos; "O que tem em casa?"; receita com
porções ½x–3x, lista de compras e modo cozinha; lista de nutricionistas com CRN verificado; PWA
offline com notificações; claro/escuro; pt/en.

**Paciente:** Meu dia (metas, sequência, peso); diário por refeição (receitas, Tabela TACO, valores
digitados); plano semanal (próprio ou do nutricionista, botão "Comi", pedido de troca); lista de
compras; perfil de saúde com histórico; metas por Mifflin-St Jeor × atividade ou definidas pelo
nutricionista; vínculo por convite com mensagens e consultas; LGPD (baixar dados, excluir conta,
que agora também apaga os arquivos).

**Nutricionista:** verificação do CRN (carteira + selfie, aprovação do admin); Painel com pacientes
que precisam de atenção; lista de pacientes ordenada por necessidade, nome ou tempo sem registrar,
com os mesmos selos do topo da ficha (alergias, mensagens, trocas, calorias acima ou abaixo da meta); ficha com gráfico de 7 dias
clicável; planos (à mão, modelo, gerador automático, IA Premium) com versões publicadas e histórico;
blocos de refeição próprios; receitas com rendimento e nutrição calculada pelos ingredientes;
alimentos próprios; perfil profissional público; horários de atendimento (Premium) com pedidos de consulta dos pacientes. Grátis: até 5 pacientes ativos.

**Gerador de plano (sem IA):** mira todas as metas (kcal, proteína, carboidrato, gordura, fibra);
completa com até 4 acompanhamentos TACO por dia com regras de "cara de prato" (`src/lib/plan-sides.ts`)
e mostra o motivo de cada um; proteína magra entre os acompanhamentos (clara de ovo, merluza, tofu,
bebida de soja, ricota) e troca de meia porção do prato por acompanhamento; avisa quando um
nutriente fica abaixo do piso; opções "escolha 1" no almoço/jantar; evita receitas que o paciente
pediu para trocar e penaliza as que ele pulou; usa o campo "Serve para" das receitas
(`recipes.meal_types`) quando marcado.

**Premium do paciente:** Mentoria IA (NutriBot), calorias por foto, cardápio pela IA, receitas
exclusivas, relatório PDF, desafios. Paciente de nutricionista Premium usa a IA sem assinar.
**Premium Nutricionista** (R$ 49,90): pacientes ilimitados, agenda com pedidos de consulta, primeira consulta por Encontrar
nutricionistas, check-ins, IA para planos, assistente com o nome dele, relatório em PDF, fila de atenção completa,
destaque na lista (modelos de plano são grátis). Venda em `/premium` (só nutricionista; `?de=<recurso>` põe o recurso de
origem no topo); todo aviso de recurso Premium leva para lá; coroa no cabeçalho e ação no Painel só para quem não tem
(regra única em `src/lib/premium-upsell.ts`: nunca demo nem admin); `/mentoria-ia` leva o nutricionista sem IA para `/premium`.

**Administrador** (`/admin`, tabela `app_admins`): visão geral, CRN, usuários (cortesia, suspender),
planos/preços Stripe, erros do app, moderação, comunicados, Laboratório com contas demo.
**Funil de ativação** (Visão geral, 13/12): contas criadas em 30/90/365 dias, sem demo nem admin; paciente (conta → e-mail
→ perfil de saúde → primeiro registro → registros em 3 dias na 1ª semana) e nutricionista (conta → e-mail → CRN enviado →
aprovado → primeiro paciente → primeiro plano → paciente registrou depois do plano); maior queda em destaque, quem ainda
está nos 7 dias não conta como desistência. Calculado na hora por `admin_activation_funnel()` (só contagens). Linha
"Premium Nutricionista: N assinaram no período · M ativas hoje" (assinaturas pagas de qualquer conta, sem demo nem admin).
**Onde travam** (Erros, 14/12): toda chamada ao servidor que falha (rede, erro do servidor, regra recusada) é anotada pelo
`fetch` do cliente Supabase (`src/lib/failure-log.ts`, classificação em `src/lib/failure-classify.ts`) só com tela (sem ids),
operação, tipo e papel; envio em lote a cada 15 s e ao sair da página, guardado offline. Tabela `operation_failures` (90 dias,
fora da exportação LGPD, sem acesso direto), gravação por `log_operation_failures` (teto por hora; demo e admin não gravam),
leitura `admin_operation_failures` (7/30 dias, só contagens) em dois grupos: "Defeito ou rede" e "Regra ou dado digitado".

**Segurança e SEO (out–nov/2026):** perfil privado de nutricionista não é mais lido por visitantes
(autor de receita aparece só com nome/foto via `author_card`); log de erros sem tokens; páginas de
receita com título, canonical, JSON-LD `Recipe`, 404 real, sitemap e robots.

**Lote de 11/11 (no ar):** senha nova com mínimo de 8 em todas as telas
(`src/lib/password.ts`); CSP completo ativo em todas as páginas, com o Web Analytics da Cloudflare
liberado; imagem de prévia 1200×630 (`public/og-image.png`);
CRN que perde a aprovação encerra vínculos e convites; limite da demo contado no banco
(`claim_demo_start`); `send-push` confere um segredo que fica só no Vault do banco (lido por
`push_webhook_secret()`; gravado em 12/11, chamada sem o cabeçalho dá 403); erros internos do
Gemini e do painel não vão mais ao navegador; CLI do Supabase em `3.1.0` e Actions por SHA.

## 4. Últimas entregas

| Data | Commit | O quê |
|---|---|---|
| 14/12 | (seguinte ao `5911d61`) | **Conferências do lote de 30/11** (pedido do Pedro: fazer com Playwright). Convite errado: o paciente vê "Código inválido, expirado ou já usado." (resgate real no banco; só a marca de demonstração é simulada para o campo aparecer). Foto de receita: no banco, numa transação desfeita, usuário comum grava na própria pasta do `recipe-images`, é barrado na pasta alheia, e a demonstração é barrada (política "Demo visitors do not upload"). Achado: o nutricionista da demonstração via "Enviar foto" e recebia o texto do banco em inglês ("new row violates row-level security policy"): o botão some na demonstração e qualquer erro de envio (receita e foto de perfil) mostra a frase traduzida. E2E novo `e2e/conferencias.e2e.ts` |
| 14/12 | (banco) | Fotos erradas (pedido do Pedro): Tremoço Temperado com Tomate e Limão com foto de tremoços de verdade (Pexels, licença livre sem crédito; antes grão-de-bico do Unsplash); Cuscuz Nordestino com Ovo e Queijo com a ilustração padrão (antes polenta com ovo; nenhuma foto correta livre de crédito). Conferido no site. Também: `e2e/tempo-real.e2e.ts` cancelava nada e cada rodada deixava um pedido de troca na demonstração reaproveitada (no site, 6 pendentes ocuparam todos os itens e o teste falhou); agora cancela os pendentes antes e o próprio depois (2/2 no site, duas vezes) |
| 14/12 | (seguinte ao `56e36d8`) + migration | **Testes que oscilavam e pendências de código** (pedido do Pedro: resolver tudo o que não depende dele). Os dois testes que falhavam de vez em quando eram defeitos do app: (1) metas do diário: tocar em "Metas para acompanhar" antes de as metas chegarem dava erro (o store já recusava) e "Ajustar" → salvar antes disso gravaria os padrões e todas as metas ligadas por cima das do banco (e das do nutricionista, sem a pergunta): botões desligados até carregar e `saveGoals` recusa como o `toggleGoal`; (2) anamnese: a página relia a anamnese 3 vezes ao abrir (o objeto `user` era trocado a cada confirmação da sessão) e uma releitura atrasada apagava a resposta recém-marcada: o formulário só troca as respostas quando o conteúdo do servidor muda, e o `initializeAuth` mantém o mesmo `user` quando nada mudou (vale para as 12 telas que releem dados quando ele muda). Testes de tela deterministas (leitura atrasada de propósito; `openAs(..., 'block')` desliga o service worker para a rota valer). Menores do "Onde travam": evento inválido cai sozinho (o resto do lote fica), conta sem perfil grava como visitante, nome com formato de uuid recusado, upload assinado com o bucket, valor de `tab`/`ver`/`secao` fora do formato sai da tela, cancelamento com motivo próprio não conta, chave já vista conta depois do teto de 50, cópia da resposta protegida. `search_path = public, pg_temp` em todas as funções SECURITY DEFINER de `public` (endurecimento; não era explorável pela API). Teste de admin que também é nutricionista fora do funil. Catálogo com filtro de dieta confere os ingredientes antes de paginar (páginas de 12 e total certo; `dietPage` em `src/lib/recipe-diet.ts`). Migration `20261215120000` |
| 14/12 | (seguinte ao `7626e97`) | **"Algo deu errado" depois de publicar** (pedido do Pedro). Causa: por alguns segundos depois de cada publicação a página nova pede arquivos que ainda não chegaram a todos os servidores (falhas em `client_errors` ~2 min depois dos pushes de 07/12, 13:39 e 16:08; os mesmos arquivos davam 200 segundos depois); a recuperação recarregava uma vez e a segunda falha em 30 s mostrava o erro. Agora até 4 recargas em 2 min (0, 3, 8 e 20 s; `nextReload` em `src/lib/stale-build.ts`) com "carregando" na tela enquanto espera; só depois a tela de erro. Também: `useAIStore` lido de import vazio no `RootLayout`. E2E novo `e2e/recarga.e2e.ts` (arquivo da receita indisponível por 6 s: antes caía no erro, agora abre) |
| 14/12 | (seguinte ao `1529c44`) | Cartão do Perfil (pedido do Pedro): sai a capa verde decorativa (degradê com círculos, sem função), a foto fica ao lado do nome; o paciente Premium não vê mais "Paciente Premium" duas vezes (fica só o selo ao lado do nome). A capa do perfil público continua (leva o selo "Destaque") |
| 14/12 | `fb9b325`..`b3d23f0` + migration | **Onde travam (métricas de falha)** (objetivo do Pedro: saber onde os usuários travam por erro; opção A, camada de rede: `fetch` próprio no cliente Supabase; desenho em `docs/superpowers/specs/2026-12-07-onde-travam-design.md`). O coletor devolve a resposta intacta, só lê o corpo de uma cópia quando a resposta falha, ignora cancelamento e a renovação de sessão; código Postgres conhecido (`42501`, `23514`, `22P02`...) e códigos do Auth viram tipo; tela sem uuid, número ou slug. Bloco no topo de `/admin` → Erros, com período 7/30 dias. Revisão final (Opus): lote perdido ao fechar a página, dois envios ao mesmo tempo contando em dobro e demo apagada em 24 h virando visitante: corrigidos com teste. E2E novo `e2e/coletor.e2e.ts` (coletor recusado não quebra o app; nada do paciente vai no envio). Migration `20261214120000`, job `operation-failures-cleanup` (4h). vitest 580/580 (banco incluído) |
| 13/12 | `8001dfe` + migration | Ajustes da revisão do Premium (pedido do Pedro): vitrine de receitas exclusivas e "Tentar de novo" da assinatura cancelada levam o nutricionista a `/premium` (`useUpgradeLink`; paciente segue na Mentoria IA); admin que também é nutricionista gera o PDF sem a janela de venda; "assinaram no período" não conta pagamento que nunca se confirmou (`pending`; limite: incompleta que expirou vira `expired` e ainda conta). Migration `20261213120000` (só a função do funil). vitest 233 + banco 308 |
| 13/12 | `16090f7`..`256665a` + migration | **Premium Nutricionista no momento certo** (item 12; objetivo do Pedro: mais nutricionistas assinando; ele não sabe por que não assinam e decidiu começar por "não chegam a ver", opção A; desenho em `docs/superpowers/specs/2026-12-07-premium-nutricionista-design.md`). Mapa antes: 8 avisos levavam a `/mentoria-ia` (tela "Mentoria IA"), nutricionista com IA de outro plano caía no chat, primeira consulta e destaque não avisavam nada, a página vendia a fila de atenção (grátis) e "PDF com a sua marca" e não citava agenda, check-ins nem primeira consulta. Agora: página `/premium` com 9 recursos descritos como são hoje e "Você já tem" para quem tem; avisos de check-ins, agenda, IA no editor, assistente, fila, limite de pacientes e Conta levam a `/premium?de=…`; janela antes do PDF; linha no perfil profissional (perfil público) sobre primeira consulta e destaque; coroa no cabeçalho e ação "Premium Nutricionista" no Painel. Funil do `/admin` ganhou assinaturas no período e ativas hoje (decisão do Pedro: opção A, de qualquer conta). Revisão final (Opus): sem achado grave; o botão de assinar mostrava "Em breve" de passagem enquanto os planos carregavam (corrigido com teste). E2E novo `e2e/premium.e2e.ts`, `/premium` na varredura de acessibilidade. Migration `20261212120000` (substitui a função do funil). vitest 541 (banco 308), e2e premium + acessibilidade 6/6 |
| 13/12 | `91f06ee`..`8226a8d` + migration | **MET (funil de ativação)**, última parte do plano de implementação (decisões do Pedro: o objetivo é ver onde os usuários desistem antes de usar de verdade; "uso de verdade" = paciente registrar em 3 dias na 1ª semana, nutricionista ter um paciente registrando depois do plano; opção A, calculado na hora a partir das tabelas atuais, sem `domain_events`; desenho em `docs/superpowers/specs/2026-12-07-funil-ativacao-design.md`). Bloco "Funil de ativação" na Visão geral do `/admin` com período 30/90/365 dias. Registro = diário ou "Comi"/"Outra coisa" ("Pulei" não), um por dia. Revisão final (Opus): quem ainda está no prazo de 7 dias aparecia como "pararam aqui", e "30 dias" contava 31: corrigidos com teste. Migration `20261211120000` (só cria a função). vitest 524/524 (banco 306) |
| 13/12 | migration `20261210120000` | Achados menores da revisão da frente 6 (pedido do Pedro): o nutricionista não lê mais o pedido de primeira consulta aceito depois que o vínculo termina (como o pedido normal); aceite de primeira consulta e convite tomam a mesma trava por nutricionista antes de contar o limite grátis (dois aceites ao mesmo tempo não passam juntos de 5). Teste de banco novo; 293/293 |
| 13/12 | `b424cd2`..`1315edc` + migration + `send-push` | **Primeira consulta sem vínculo** (frente 6 de 6; decisões do Pedro: aceite cria o vínculo completo na hora (A), construir sobre o pedido de consulta que já existe; desenho em `docs/superpowers/specs/2026-12-06-primeira-consulta-design.md`). Recebe primeira consulta: CRN aprovado, perfil público, "aceitando pacientes novos", Premium, pedidos abertos, com horários, e nunca conta de demonstração (nem paciente demo pede a nutricionista real). Limites (erro `request_limit`): 1 pedido de primeira consulta aberto por paciente, 5 em 7 dias, 7 dias depois de uma recusa do mesmo nutricionista (expirado não conta). Antes do aceite o nutricionista lê só o pedido (nome gravado em `client_name`, sem abrir `profiles`). Aceite cria/reativa o vínculo e a consulta na mesma transação (`slot_taken` desfaz os dois; `patient_limit` no plano grátis; sem o aviso "aceitou seu convite"); CRN revogado encerra os pedidos abertos (`unavailable`, aviso ao paciente). Telas: "Agendar consulta" com frase de consentimento, "Entre para agendar" para visitante, selo "Primeira consulta" na Agenda/Painel sem link de ficha, pedido aberto tira "conectar com nutricionista" do Meu dia. `send-push` v20: "Pedido de primeira consulta" leva à Agenda. Também: botão vermelho da remarcação com contraste no escuro (achado da varredura axe). Revisão final (Opus) achou a conta demo alcançando conta real e o botão de visitante em quem não recebe: corrigidos com teste. Migration `20261209120000`. vitest 502/502, banco 292/292, e2e 27/27 local |
| 13/12 | `d4769f8` | **Acabamento e acessibilidade** (frente 5, parte 2). Painel e fila: "Tudo em dia" virou "Nenhuma pendência" (a fila conta pendências; adesão baixa e calorias seguem como selos na lista). "Última consulta" do quadro da ficha ignora a que está acontecendo (`src/lib/appointment-time.ts`, teste). Um título principal por tela: o logo do cabeçalho era um `h1` clicável sem teclado e começava invisível (virou botão), receita com `h1`, Home logada com `h1`, Mentoria IA com `h1` para leitor de tela. Encontrar nutricionistas com o nome inteiro; "Pedir remarcação" em pílula com `tap-target`; dias passados da Agenda apagados pela cor (a opacidade derrubava o contraste). 47 textos sem uso removidos do pt e do en. Varredura permanente `e2e/acessibilidade.e2e.ts` (axe, WCAG 2 A/AA, 10 telas, claro e escuro: zero violações graves) e teclado: foco visível em 89 passos de Tab na Home e no Meu dia. Agenda no computador mantida (já segue o contêiner das outras telas). vitest 469/469, e2e 27/27 (anamnese falhou uma vez e passou ao repetir; site 27/27) |
| 13/12 | `e61e165` | **Rapidez** (frente 5 de 6, parte 1; decisões do Pedro: rapidez e depois acabamento (C), caminho A, sem montar a Home no servidor; desenho em `docs/superpowers/specs/2026-12-06-auditoria-tecnica-design.md`). Linha de base no site (Lighthouse mobile, mediana de 3): desempenho 67, LCP 5,1 s, o elemento LCP é o título do topo do visitante (4,6 s de "atraso de desenho"). Topo do visitante sem entrada animada (começava invisível esperando o JavaScript); janela de entrar/cadastrar e formulário de criar receita fora do arquivo principal (`lazyNamed`, baixam no ócio com `whenIdle` de `src/lib/idle.ts`; arquivo principal 353 → 318 KB); `preconnect` com o Supabase gerado no build (`vite.config.ts`, só com `VITE_SUPABASE_URL`); primeira foto da grade com prioridade alta. Teste `descoberta.e2e.ts` espera o topo do Meu dia (as "Próximas ações" somem quando a demonstração reaproveitada não tem pendência). vitest 465/465, e2e 24/24 (site 24/24). **Resultado: sem ganho medível.** No mesmo computador, build anterior e novo ficam iguais dentro da oscilação (50–67, conteúdo principal em 4,6–4,9 s); no site, 55 depois (as medidas na máquina oscilam até 20 pontos). O conteúdo principal só aparece quando o React termina de iniciar (React + Supabase + framer-motion + arquivo principal, ~0,9 MB): o caminho A não chega a 85 |
| 13/12 | `4384b39` | **Cores mais vivas** (pedido do Pedro; agente `.claude/agents/auditor-cores.md` auditou e propôs 3 paletas com prévia; escolha: "Creme solar" (A) no claro e no escuro). Claro: fundo creme de verdade (antes linho acinzentado), cartões em branco quente, dois brilhos no alto (verde e tangerina), tangerina mais vivo. Escuro: azul-noite mais vivo e mais fundo. Cartões mais evidentes nos dois temas (`--nc-card-shadow`: contorno quase invisível + sombra mais presente, em `.surface` e nos cartões antigos convertidos). Home: painel de categorias virou `.surface`, chips sem borda (selecionado no escuro em emerald-600: o 500 dava 2,5:1), topo do visitante de menta a pêssego. Texto terciário do escuro com 4,5:1 sobre os blocos slate-800 (dava 4,05). Faixa da demonstração em emerald-900 (era violeta); `theme-color` e manifesto em #047857. **Filtros avançados** com cor por significado (fácil/rápido verde, médio âmbar, difícil/longo vermelho, avaliação amarela com 5 estrelas desenhadas e frase por nível) e `aria-pressed`. **Formulários de criar e editar receita** com partes comuns (`src/components/recipe/RecipeFormParts.tsx`): janela com fundo sólido (o degradê translúcido mostrava a página atrás), cabeçalho com faixa menta → pêssego, seções com ícone colorido (verde, âmbar, vermelho, azul, tangerina), sem o rótulo em caixa alta, topo suave; "Título" com acento. **Paginação numerada no catálogo** (decisão do Pedro: formato A): 12 receitas por página, "‹ 1 2 3 … ›" (`src/components/common/Pagination.tsx`, regra dos números em `src/lib/pagination.ts`, no máximo 7 posições) e "13–24 de 55 receitas"; total pelo servidor (`count: 'exact'` em `search_recipes`); trocar de página sobe até a lista; busca ou filtro novo volta à página 1; abrir uma receita e voltar mantém a página; página que deixou de existir vai para a última. Substitui a rolagem infinita e o "Ver mais receitas". vitest 465/465, e2e 24/24 (site 24/24) |
| 13/12 | `a7f1f29` | **Animações** (frente 4 de 6; decisão do Pedro: opção B, acabamento em todo o app e momentos de comemoração só no lado do paciente; desenho em `docs/superpowers/specs/2026-12-06-animacoes-design.md`). Acabamento: blocos recolhidos abrem com entrada curta (`details[open] > .nc-open-in`), janela de pedido de troca entra como as outras, barras do gráfico de 7 dias animam só altura e cor, abas da ficha e dia do plano esmaecem ao trocar. Comemorações: anel com brilho na meta do dia, ✓ desenhado no "Comi" (só depois do toque), sequência que conta (`CountUp`) e chama que pulsa, conquista nova com destaque e anúncio para leitor de tela. Tudo parado com "menos movimento" (os textos ficam). vitest 457/457, e2e 24/24 (site 24/24) |
| 12/12 | `b50fb46`, `38a1fc6` | **Celular** (frente 3 de 6; decisão do Pedro: paciente primeiro, depois nutricionista; desenho em `docs/superpowers/specs/2026-12-06-celular-design.md`). Base: cabeçalho de visitante (marca, busca, tema, Entrar e Cadastrar) em nutricionistas, privacidade e 404; 404 no padrão; alvos de toque (remover alergia, botões da consulta); "= 1 porção"; títulos de seção em Young Serif sem ícone solto; `glass-card` virou `.surface`. **Meu dia** (4.361 → 3.456 px no celular): Próximas ações antes de "Comece por aqui" (3 passos e "Ver todos"), um "Escolher horário" só, topo com "Faltam hoje" no lugar do % repetido, conquistas e desafios recolhidos num bloco, resumo da semana sem caixinhas. **Plano**: dia escolhido visível na faixa, sem a dica que repetia o botão de lista de compras, orientação como citação, "Comi / Outra coisa / Pulei" mais leves. **Receita**: tempo, nível e nota numa linha; descrição logo após o título (também no celular); autor numa linha; nutrição em colunas com divisória; um selo só. **Nutricionista**: horários com "09:00 até 12:00" numa linha e "Adicionar faixa" ao lado do dia (3.364 → 2.963 px); Agenda com "Ver a próxima semana" quando a semana está vazia. vitest 443/443, e2e 24/24; no site 24/24 depois de ajustar o teste do Resumo (`38a1fc6`: procura cada bloco pelo título, os dados do site tinham dois blocos citando "Perfil de saúde") |
| 12/12 | `e9e456d` | Painel "Filtros avançados" translúcido sobre os cartões (claro e escuro): a regra que transforma caixa com borda dentro de cartão em bloco de tom (`src/index.css`) pegava painéis flutuantes; agora ignora janela, menu, lista e caixa com sombra forte |
| 11/12 | `6fb444a` | **Animações** (pedido do Pedro; agente `.claude/agents/auditor-animacoes.md`: audita e implementa): curva única `--nc-ease`/`ease-out-expo`; utilitários `.lift`, `.press`, `.media-zoom`, `.link-reveal`, `.dialog-in`/`.backdrop-in` (`src/index.css`); cartão de receita com hover novo (sobe, foto amplia, véu, título sublinhado em tangerina, coração com "pop" ao favoritar), sem "Sem avaliações" e com imagem padrão neutra; janelas entram com transição; barras de progresso animadas; 6 primeiras receitas entram em sequência; hover só onde existe mouse (`hoverOnlyWhenSupported`); tudo parado com "menos movimento" |
| 11/12 | `6fb444a` | **Enxugar telas grandes** (frente 2 de 6; Superpowers: brainstorming → desenho → plano → execução; decisões do Pedro: Resumo como quadro do agora (A), visual novo do editor nos dois lados). Resumo da ficha no celular caiu de ~3.000 px para ~1.400 px; testes: `patient-snapshot` (17), e2e novos no Resumo e nas metas do diário; vitest 442/442, e2e 24/24 |
| 10/12 | `0160b2e` | **Descoberta de recursos** (frente 1 de 6; Superpowers: brainstorming → desenho → plano → execução; decisões do Pedro: lista + dicas (A + C), cartão para todos uma vez). "Comece por aqui": paciente (ver o plano, lista de compras, NutriBot, foto do prato, "O que tem em casa?", modo cozinha) e nutricionista (CRN, perfil, convite, plano, horários, check-ins), com "Experimentar"; 13 pontos marcam o uso; dicas no diário, plano, receita, mensagens, editor vazio, ficha e Agenda (uma por tela, some ao usar ou com "Entendi"); telas vazias com ação (diário, favoritos, ficha, chat, consultas). Testes: 3 arquivos novos de lógica (22 testes) e `e2e/descoberta.e2e.ts`; vitest 422/422, e2e 22/22 |
| 09/12 | `0160b2e` | **Repaginação visual e agenda** (pedido do Pedro; decisões: evoluir o visual atual, tom "fresco e vivo", horários em faixas, "Agendar consulta" só com o próprio nutricionista): fontes Young Serif/Figtree hospedadas no site (Fraunces descartada: fonte batida, alerta do Impeccable); cartões sem borda e sem caixa dentro de caixa; títulos de seção em caixa alta viraram títulos normais; topo do Painel/Meu dia com números em linha (sem caixinhas); cartão de receita com uma linha de informações e o número de avaliações ("2.7 (3 avaliações)"); cartão "Relatório de evolução" refeito (no celular, períodos lado a lado embaixo). **Agenda** com abas Semana / Horários de atendimento (`?secao=horarios`), semana em 7 colunas no computador e lista no celular, aviso "pedidos fechados" com botão. **Horários de atendimento**: estado "Pedidos abertos/fechados" com interruptor no topo, faixas por dia ("08:00 até 12:00") com a prévia do que viram ("3 consultas: 09:00 · 10:00 · 11:00", `windowSlotTimes`, mesma regra do banco), copiar para os dias úteis, total da semana, barra de salvar fixa com "Alterações não salvas". **Pedir consulta**: calendário de uma semana com setas (o vazamento era o `<fieldset>` sem `min-w-0`), horários por manhã/tarde/noite. **Encontrar nutricionistas** e perfil público: selo "Seu nutricionista" e "Agendar consulta" numa janela (`BookButton`, `useBookable`). E2E 19 de 19 local; `sw.js` v5 |
| 08/12 | usabilidade + migration | **8 itens da análise de usabilidade (decisão do Pedro: todos, com tela de Agenda)**: (1) **Agenda** do nutricionista em Painel → Agenda (semana com setas, pedidos abertos, remarcação pedida, link para a ficha) e os **Horários de atendimento** passam a ficar nela (saíram de Perfil profissional); "Ver agenda" no cartão Próximas consultas; (2) fila "Precisa de atenção", lista e ficha contam **anamnese para revisar** e **pedidos de agenda** (consulta pedida + remarcação esperando o nutricionista), com selos anil/verde-azulado que levam à aba; números das abas Anamnese e Consultas atualizados ao vivo; (3) **Próximas consultas** mostram inteira só a próxima (e as que esperam resposta do paciente), as outras viram linha que abre ao tocar; (4) **convite para ativar avisos** no momento certo (pedido de consulta e de remarcação enviados, página de check-ins), "Agora não" vale 30 dias; (5) botão **"Trocar"** escrito no plano do paciente; (6) painel de modelos em **dois passos** (Usar / Salvar) com dica de modelo de dia; (7) "Evolução" com o mesmo nome dos dois lados ("Sua evolução" para o paciente); (8) **selo de alergênico** nos registros do diário (paciente) e nos registros recentes da ficha, conferindo nome e ingredientes da receita. Migration `20261208120000` (acrescenta `anamnesis_to_review` e `scheduling_requests` a `patients_attention`/`patients_overview`) |
| 07/12 | MOD + migration | **MOD (modelos e variantes de plano)**: no editor (Preencher plano → Modelos) salvar a semana inteira ou só o dia aberto como **modelo de dia** ("Dia de treino"); **montar a semana com modelos de dia** (um por dia; cada dia recebe só os itens do modelo escolhido); rascunho com cardápio pergunta **substituir ou acrescentar** com o resumo do que existe (acrescentar o mesmo modelo de novo pede confirmação; passar do limite de refeições é recusado); observações do plano, orientações das refeições e notas dos itens ficam **fora do modelo por padrão** (marcar só depois de ver a lista); **pendências antes de publicar** em qualquer plano: item com receita/alimento que não existe mais (sai ao publicar) e item que bate com alergia ou restrição do paciente (fica, com aviso), publicar com pendência pede confirmação. Modelo antigo continua aplicável (adaptador), cópia sempre com ids novos. Banco: `format_version` (preenchida pelo próprio banco a partir do conteúdo) e `kind` (week/day; modelo de dia só no dia 0). Regras em `src/lib/plan-templates.ts`. E2E `e2e/modelos.e2e.ts`; `e2e/tempo-real.e2e.ts` procura um dia com refeição para trocar (a demonstração é reaproveitada). Migration `20261207120000` |
| 06/12 | (seguinte ao `60428ba`) | Achados da varredura com Playwright no site (77 telas e 13 interações, celular e computador, claro/escuro, pt/en; 0 erros de console e de rede): abas da ficha em 2 linhas de 4 até telas largas (no celular os nomes eram cortados e no tablet "Mensagens" sumia); a duração dos horários de atendimento começa com a do perfil público e cada campo diz onde está o outro; painel do sino com nome para leitor de tela |
| 06/12 | AGEN B + migration + `send-push` | **AGEN B (horários de atendimento e pedido de consulta, Premium Nutricionista)**: em Perfil → Profissional o nutricionista liga os pedidos, escolhe duração, intervalo entre consultas, antecedência mínima, até quantos dias à frente, formato/local, janelas por dia da semana (no fuso dele) e datas bloqueadas (motivo só dele); `available_slots()` devolve só instantes livres (nunca quem ocupou). O paciente pede no Meu dia ("Pedir consulta com…"): o pedido não reserva o horário, 1 aberto por paciente e nutricionista, "Desistir do pedido"; o nutricionista aceita (a consulta nasce na mesma transação, com o formato e o local da configuração) ou recusa, no Painel e na ficha. O banco impede consultas sobrepostas (restrição de exclusão com `btree_gist`: nutricionista com duração + intervalo, paciente com a duração, também entre nutricionistas diferentes) em todos os caminhos (agendar à mão, aceitar remarcação, aceitar pedido); conflito = erro `slot_taken`, recuperável. Consultas ganharam `buffer_min`, `timezone` e `revision` (o .ics usa como SEQUENCE, com o mesmo UID, e marca cancelada). Pedido expira quando o horário passa (job `appointment-request-expiry`, 10 min) e fecha no fim do vínculo. Avisos `appointment_requested`/`appointment_request_answered`. E2E `e2e/agendamento.e2e.ts`. Migration `20261206120000` |
| 05/12 | AGEN A + migrations + `send-push` | **AGEN A (pedido de remarcação)**: o paciente pede pela consulta (motivo opcional, até 3 horários, observação); a consulta original vale até o aceite; o nutricionista aceita um horário pedido (consulta e pedido mudam juntos), recusa ou propõe outro, e a proposta só vale com a confirmação do paciente (aparece também nas próximas ações do Meu dia); 1 pedido aberto por consulta; consulta cancelada ou remarcada por outro caminho, fim do vínculo e horário passado encerram o pedido com o motivo na tela; job `reschedule-expiry` a cada 10 min. Avisos `reschedule_requested`/`reschedule_answered`. O link "Conversar" continua. Migration `20261205120000` |
| 05/12 | AGEN A + migrations + `send-push` | Fila "Precisa de atenção", lista de pacientes e topo da ficha contam check-ins enviados e não revisados (selo violeta, leva à aba Check-in). Migration `20261204120000` (acrescenta `checkins_to_review` a `patients_attention` e `patients_overview`) |
| 04/12 | DIA | **DIA (próximas ações no Meu dia)**: lista curta "Próximas ações" (`src/lib/next-actions.ts`, função pura testada; fontes em `src/hooks/useNextActions.ts`): check-in com prazo, anamnese pendente, plano novo e orientação não vistos (o aviso não lido é a marca; abrir marca como lido), perfil de saúde incompleto (diz o que falta), sem nutricionista, refeição do plano com horário que já passou e sem marcação (abre o bloco certo: `/perfil?tab=plan&refeicao=<id>`), primeira refeição e diário vazio depois das 11h. Cada fonte falha sozinha e aparece como "não foi possível verificar", nunca como "nada pendente"; recarrega ao voltar para a aba e quando chega aviso; configuração e rotina têm "Agora não". Substitui no Meu dia do paciente os Primeiros passos, o cartão de check-in, o lembrete do diário e o cartão de perfil incompleto. Link antigo de check-in mostra aviso informativo. Sem migration |
| 03/12 | CHECK + migration + `send-push` | **CHECK (check-ins periódicos, Premium Nutricionista)**: aba Check-in na ficha (ligar/desligar, semanal/quinzenal/mensal, perguntas: plano, fome, disposição, rotina, dificuldades, o que deu certo, peso desligado por padrão; respostas, "Lido", revisão com orientação opcional e número de pendentes na aba); job `run_checkins()` no pg_cron a cada 15 min abre 1 tarefa por período (`checkin_occurrences`, UNIQUE por período), expira as não respondidas e manda 1 lembrete no último dia; paciente vê a tarefa no Meu dia e responde em `/checkin` (rascunho só dele, envio parcial, correção = nova versão e "Atualizado após revisão"); peso do check-in grava na mesma série do perfil; fim do vínculo cancela as tarefas abertas; eventos na linha do tempo. Migration `20261203120000` |
| 02/12 | EVO + migration + `send-push` | **EVO (evolução)**: aba Evolução na ficha com linha do tempo (`care_timeline()`: eventos + notas, filtros, "carregar mais" por (occurred_at, id)); eventos novos de consulta (marcada, remarcada, cancelada; sem as observações) e de anamnese (enviada, revisada); notas de evolução (`care_notes`): rascunho → finalizada (imutável), correção = adendo, interna (só o autor) ou compartilhada (paciente vê finalizada e recebe aviso `care_note_shared`); página `/evolucao` do paciente. Migration `20261202120000` |
| 01/12 | `14fcb7f` | `package-lock.json` restaurado de `b929b31`: os commits de 30/11 tinham rebaixado sem querer o supabase-js (2.118 → 2.49) e o React (18.3.1 → 18.2.0), e a mensagem do paciente não chegava ao vivo para o nutricionista. E2E no site: 12 de 12 |
| 01/12 | `c178c87` + migration + `send-push` | **ANA (anamnese)**: formulário fixo v1 (21 perguntas em 6 seções, `src/lib/anamnesis-form.ts` = `anamnesis_forms`), criada ao aceitar o convite; paciente salva rascunho (`anamnesis_drafts`, só ele lê) e envia (versão fixa em `anamnesis_versions`); nutricionista com vínculo ativo vê só o enviado na aba Anamnese da ficha, marca como revisada e escreve nota interna (`anamnesis_notes`); fim do vínculo tira o acesso do nutricionista e o paciente fica com tudo. Grátis. Avisos `anamnesis_submitted`/`anamnesis_reviewed`. Página `/anamnese`. Migration `20261201120000` |
| 30/11 | `b539a53` + migration | Achados baixos da auditoria: convite com limite de 10 códigos errados por hora (código errado volta NULL, contrato 7), nome travado com CRN aprovado (só o admin troca; tela de conta mostra o motivo), buckets públicos sem listagem e políticas de envio do `recipe-images` restauradas (tinham sumido do banco: o envio de foto de receita pelo app falhava), teto no `client_errors` (substitui o limite por navegador). Migration `20261130120000` |
| 30/11 | (banco) | 8 receitas de café da manhã com nutrição calculada (ovos mexidos, tapioca, cuscuz, iogurte com mamão, vitamina de mamão, torrada de abacate, sanduíche de frango, mingau de maçã); 22 das 55 servem para café da manhã. Depois: fotos na tapioca, no cuscuz (polenta com ovo, ilustrativa) e no Escondidinho e na Torta Barozzi (links antigos quebrados: site fora do ar e bloqueio 403); 0 imagens quebradas nas 55 |
| 30/11 | (Pedro) | Senha mínima 8 no Supabase; página do Stripe abre ao assinar (pagamento não testado) |
| 30/11 | (banco) | Fotos do Unsplash nos 6 lanches veganos que estavam sem; foto do Tofu Mexido trocada (mostrava ovo). Nenhuma receita sem foto. Tremoço usa foto de grão-de-bico (o Unsplash não tem tremoço) |
| 12/11 | (seguinte ao `31cf149`) | Auditoria `standard`, pontos médios: criar receita exige nutricionista com CRN aprovado ou admin (gatilho em `recipes`); visitante só lê perfil público com CRN aprovado, e o sitemap filtra igual (migration `20261119120000`) |
| 12/11 | `31cf149` | Auditoria `standard`: a `ai-chat` confere a cota antes de gravar e lê histórico e alergias do banco (não do navegador). Conferido no site |
| 12/11 | `65488b2` | `ai_messages`: a função `ai-chat` grava a pergunta e a resposta e o app só lê (contrato 6); migration `20261118120000` tirou o INSERT do usuário. Conferido no site: a função grava as duas mensagens e a inserção direta dá 403 |
| 12/11 | (banco) | 6 lanches veganos (tremoço, torrada com pasta de amendoim, cookie de aveia, patê de tofu, grão-de-bico crocante, smoothie de morango); catálogo com 47, 9 lanches veganos |
| 12/11 | (banco) | 17 receitas novas com nutrição calculada pelos ingredientes (10 veganas ricas em proteína, 7 de café da manhã, lanche e pratos magros); catálogo com 41. Comando `npm run db:query -- arquivo.sql` |
| 12/11 | `7b7a331` | Gerador: proteína (ovo para vegetariano, proteínas magras, jogada combinada, aviso abaixo do piso). Impeccable: selos e alergias no topo da ficha, selo de kcal abaixo da meta, ordenação da lista, avisos em região fixa, alvos de toque |
| 12/11 | (seguinte ao `fd50fe4`) | Segredo do push gravado e conferido (403 sem cabeçalho); teste de tela do login (CSP); kcal da receita Cookie corrigida (5 → 263) |
| 11/11 | `3cfd7d1`..`fd50fe4` | Segurança e SEO: CSP completo (fonte única de cabeçalhos), CRN revogado encerra vínculos, limite atômico da demo, segredo no push, senha mínima 8, imagem de prévia, versões fixadas, "Serve para" nas 24 receitas |
| 03/11 | (Supabase) | Função `delete-account` publicada: excluir conta apaga também os arquivos |
| 30/10 | `8681b5b` | Perfil privado protegido, Worker de SEO, links com nome nas receitas, log sem token |
| 30/10 | `198fcef` | Gerador mira todas as metas, acompanhamentos com motivo, "escolha 1", campo "Serve para" |
| 30/10 | `084d636` | Gerador fecha carboidrato com TACO; suíte e2e; simplificações |
| 30/10 | `3fc1937`, `409bb95` | Gráfico de 7 dias clicável; avisos de meta no plano; telas largas; tela de visitante no perfil |
| 30/10 | `f4432c6`..`88e8bd4` | Rodadas de acessibilidade e contraste (Impeccable: critique 23→26/40) |
| 29/10 | `f057c20` e antes | Etapas 1–5 do plano de implementação (BASE, HIST, REF, REC A, REC B); demo pública; domínio próprio |

## 5. Próximos passos

**Rodada de melhorias (pedido de 05/12, uma frente por vez, com Superpowers):** 1 descoberta de recursos
(feita em 10/12) · 2 enxugar telas grandes (feita em 11/12) · 3 celular (feita em 12/12) · 4 animações (feita em 13/12) ·
5 auditoria técnica (feita em 13/12; rapidez sem ganho medível: o que mudaria é montar a Home no servidor,
decidido deixar para uma frente própria se a velocidade da demo voltar a ser prioridade) ·
6 primeira consulta sem vínculo (feita em 13/12). Rodada encerrada.
- A demonstração não mostra a primeira consulta (conta demo nunca alcança conta real).

**Repaginação de 09/12 (publicada em `0160b2e`, e2e no site 22/22)**
- A janela de agendamento não tem teste de tela (o nutricionista da demo não é público); foi conferida
  só por captura com a lista simulada.
- Revisão do front (06/12, pedido do Pedro, agente de leitura) e auditoria de animações (agente
  `.claude/agents/auditor-animacoes.md`): achados guardados para as frentes 3 a 5 (tela de receita sem caixas,
  Meu dia, plano do paciente, cabeçalho de visitante e 404, alvos de toque, hover do cartão de receita).


**Receitas (conferir)**
- As receitas de 12/11 e 30/11 estão em nome da conta de nutricionista do Pedro, com fotos do Unsplash
  por link (ilustrativas). Cuscuz Nordestino com Ovo e Queijo está com a ilustração padrão (14/12): não há foto
  de cuscuz nordestino livre de crédito (Unsplash e Pexels não têm; as do Wikimedia pedem atribuição); o Pedro troca no app.
- Stripe: falta só um pagamento de teste de ponta a ponta (a página abre).

**Curto prazo**
7. Google Search Console: cadastrar `https://nutrichef.app.br/sitemap.xml` (conta Google do Pedro).
8. Conferir no painel do Supabase: confirmação de e-mail ligada, URLs de redirecionamento,
   "secure password change" e limites dos buckets (senha mínima 8 feita em 30/11).

**Produto**
11. Plano de implementação (decidido seguir em 30/11): ANA publicada em 01/12 (teste de tela `e2e/anamnese.e2e.ts` passa no site); EVO publicada em 02/12 (`e2e/evolucao.e2e.ts`); CHECK publicada em 03/12 (`e2e/checkin.e2e.ts`); DIA publicada em 04/12 (`e2e/meu-dia.e2e.ts`); AGEN A publicada em 05/12 (`e2e/remarcacao.e2e.ts`); AGEN B publicada em 06/12
    (`e2e/agendamento.e2e.ts`); MOD publicada em 07/12 (`e2e/modelos.e2e.ts`); melhorias de usabilidade em 08/12; MET (funil de ativação) em 13/12. **Plano concluído.** Especificação em
    `docs/plano-implementacao-2026-10-23.pdf` (texto em `.txt` ao lado; seções 7 a 13). Métricas de falha feitas em 14/12
    ("Onde travam"). Ficou de fora, para quando for prioridade: a tabela `domain_events` (histórico que sobrevive à
    exclusão de conta). Limite aceito do "Onde travam": o teto de 2000/h dos visitantes pode ser esgotado por quem forja envios
    (só perde a contagem de visitantes naquela hora).
12. Premium Nutricionista: feito o "mostrar no momento certo" em 13/12. Acompanhar a linha de assinaturas no funil; se não
    subir, a próxima alavanca é preço/teste grátis (opção C, decisão de preço do Pedro) ou recursos novos. Minores da revisão
    corrigidos em 13/12.
13. Gerador: com as receitas de 12/11, a simulação antiga (meta de proteína moderada) dá ~88% para o
    vegano, ~89% para o vegetariano e ~101% para o onívoro. Com meta alta (120 g em 2000 kcal) o vegano
    fica em ~78%: o que falta é proteína vegetal magra **e com pouca fibra** (o vegano já passa de 130%
    da fibra; por isso o tremoço como acompanhamento foi testado e não muda nada). Proteína de soja
    texturizada e grão-de-bico cozido não estão na TACO: o catálogo global só aceita alimento da TACO
    (`foods.taco_id`), então incluir exige migration e escolher a fonte dos valores (decisão do Pedro).
14. LazyMotion: decidido não fazer em 12/11. Carregar a animação sob demanda deixaria conteúdo
    invisível se o arquivo extra falhasse (telas começam com opacidade 0); a versão sem esse risco
    economiza só ~10 KB.

**Quando o Pedro disser que vai lançar na Play Store** (não começar antes): TWA com Bubblewrap,
Google Play Billing (opção B), `assetlinks.json`, página pública de exclusão de conta, botão
"denunciar resposta da IA", imagens da loja, Segurança dos dados.

## 6. Regras de trabalho (valem sempre)

- Responder em **português do Brasil**.
- **Commit e push só com autorização do Pedro**; push na `main` publica o site. Depois do push,
  conferir o check "Workers Builds: app" (`gh api repos/PedroRosa666/NutriChefe/commits/<sha>/check-runs`).
- Migrations: `npm run db:status` (simulação) e `npm run db:push`; sem `supabase link` o script conecta direto em `db.<ref>.supabase.co` com a `SUPABASE_DB_PASSWORD` (passada só por `PGPASSWORD`: na URL ela saía no log do npm) (o `execute_sql`/`apply_migration` do conector são recusados para migration). Carga de dados ou conferência:
  `npm run db:query -- arquivo.sql` (estrutura nunca por aqui). Receita nova entra pela função
  `save_recipe` com os ingredientes ligados à TACO, para a nutrição sair calculada. **Nunca publicar código que
  dependa de migration não aplicada.** Mudança que remove acesso: primeiro o app novo no ar, depois
  a migration. Avisar em uma linha o que a migration muda.
- Publicar Edge Function é deploy em produção: pedir autorização.
- Nunca imprimir senhas, tokens ou a `SUPABASE_DB_PASSWORD` (mostrar só o tamanho).
- Dados de usuários vindos do banco ou da API não são repetidos na conversa.
- Navegador de teste sempre **headless** (nunca abrir janela na tela do Pedro).
- Corrigir a causa geral, não só o exemplo citado.
- Manter o fundo creme e o kicker "NutriChef"; Início = receitas.
- `PRODUCT.md`, `.impeccable/` e a skill `testar-nutrichef` ficam fora do Git.
- Serviço novo no navegador (script, fonte, API de outro domínio): incluir no CSP de
  `worker/security-headers.ts` (fonte única: Worker, `_headers` do build e preview). Depois do push,
  rodar `npm run test:e2e:prod`: o que a Cloudflare injeta (Web Analytics) só existe no site no ar.
  A rodada local e a do site reaproveitam a mesma demonstração por 45 min (`e2e/global-setup.ts` troca a origem da
  sessão): o site limita demonstrações por endereço e várias rodadas seguidas esgotavam o limite.
- Regra de senha: só em `src/lib/password.ts` (as frases em `src/lib/i18n` citam o número).
- Anamnese (decisão de 01/12): grátis; aparece ao aceitar o convite; quando o vínculo termina o nutricionista
  perde o acesso às respostas e o paciente continua com elas. Rascunho nunca chega ao nutricionista.
- Notas de evolução (02/12): o autor continua lendo as próprias notas depois do fim do vínculo (registro
  profissional; regra de 25/10 "o nutricionista fica com o que criou"), mas não cria nem finaliza nota nova.
  Nota interna nunca vira evento em `care_events` (o paciente lê todos os eventos dele).
- Check-ins (03/12, confirmado pelo Pedro em 04/12): Premium Nutricionista para ligar (sem Premium a
  programação para de abrir períodos, nada some); prazo = fim do período + 1 dia (data no fuso `America/Sao_Paulo`;
  o app não guarda fuso do paciente); lembrete: 1 aviso ao abrir e 1 no último dia, a partir das 9h; aviso e push nunca
  levam texto das respostas nem da orientação. A fila "Precisa de atenção" conta os check-ins enviados e não revisados (decisão de 04/12).
- Agenda (AGEN B, 06/12): pedido de consulta não reserva o horário (o nutricionista aprova); 1 pedido aberto por
  paciente e nutricionista; pedidos não entram na fila "Precisa de atenção"; padrões 60 min, sem intervalo,
  24 h de antecedência, 30 dias à frente. Sobreposição de consultas é regra do banco (erro `slot_taken`).
- Modelos de plano (MOD, 07/12): o modelo guarda só conteúdo alimentar; observações e orientações só vão se o
  nutricionista marcar depois de ver a lista; nada some calado ao aplicar ou publicar (pendência com confirmação).
- Tirar a aprovação de um CRN encerra os vínculos e não tem volta automática (decisão de 11/11: encerrar,
  em vez de bloquear, porque vale para todas as regras de uma vez).
- `git push` daqui autentica como `pedrorosa-jpg` (sem permissão): enviar com a conta `PedroRosa666` do
  `gh` (`gh auth switch`) e voltar a conta ativa depois.
- Foto de receita: o Unsplash bloqueia navegador automático (403); não contornar. O que funciona:
  achar a foto por busca na web e resolver o id pelo endpoint oficial `unsplash.com/photos/<slug>/download`
  (redireciona para `images.unsplash.com/photo-...`); conferir a miniatura antes de gravar. Sem foto
  adequada, a receita usa a imagem padrão e o Pedro troca no app.
- Só a função `ai-chat` grava em `ai_messages` (o app lê). Fluxo novo de conversa passa por ela; o que
  vira texto gravado (histórico, alergias) é lido do banco, nunca do que o navegador manda.
- Regra de quem pode gravar fica no banco (política ou gatilho), não só na tela: a auditoria de 12/11
  achou receita liberada pela API porque só o botão era escondido.
- O assistente não grava no Vault do Supabase (bloqueado no ambiente): SQL de segredo é o Pedro quem roda.
- Agenda (08/12): horários de atendimento ficam em Painel → Agenda; a fila "Precisa de atenção" conta também
  anamnese para revisar e pedidos de agenda (consulta e remarcação esperando o nutricionista).
- Selos de situação do paciente: só pelo `PatientStatusChips` (`src/components/care/AttentionPanel.tsx`);
  botão pequeno de linha ganha a classe `tap-target` (área de toque de 44 px).
- Acompanhamento novo do gerador cujo nome na TACO engana as regras de dieta (ovo é "de galinha"):
  declarar o que ele é no campo `as` de `SIDE_SPECS`.
- Celular (12/12): título de seção = `font-display text-xl`, sem ícone colorido ao lado; números em linha com divisória
  fina (`border-l pl-3`), nunca caixinhas; botão de texto = pílula com `tap-target`.
- Animação (11/12): só `transform`/`opacity` (barras de progresso: largura), 150–250 ms no hover, curva `ease-out-expo`,
  sem bounce; hover via `.lift`/`.press`; sempre com versão parada para "menos movimento".
- Comemoração (13/12): só no lado do paciente, uma vez por evento, decidida em `src/lib/celebrations.ts`; nunca ao
  carregar dados que já existiam (só depois de ação do paciente ou de mudança desde a última visita).
- Acessibilidade (13/12): `e2e/acessibilidade.e2e.ts` tem de continuar sem violação grave; tela nova entra na lista
  `SCREENS`; um `h1` por tela (o logo não é título); "apagado" se faz pela cor, nunca por opacidade sobre texto.
- Primeira consulta (13/12): quem recebe é decidido só por `accepts_first_visits` (banco); conta de demonstração nunca pede nem
  recebe; antes do aceite o nutricionista não lê nada do paciente além do pedido; aceite cria vínculo + consulta numa transação.
- Cores (13/12): paleta "Creme solar" nas variáveis `--nc-*` de `src/index.css` (claro e escuro); cor nova entra
  na variável, não solta no componente; sombra de cartão só por `--nc-card-shadow`.
- Visual (09/12): cartão novo usa `.surface` (nunca cartão dentro de cartão: dentro dele, espaço, linha fina
  ou `.tint`); nada de rótulo em caixa alta acima de título (o kicker "NutriChef" continua); laranja
  `accent` só em marcas e fundos, texto em `accent-ink`; fonte nova só hospedada em `public/fonts`.
- Ao mudar formato de dados: subir `CLIENT_CONTRACT` (`src/lib/client-contract.ts`, hoje 7) junto com `app_min_client()`.
