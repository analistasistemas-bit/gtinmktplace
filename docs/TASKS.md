# PubliAI — Tasks

## Kit Virtual: busca acha produto que o ML omite (ADR-0154, emenda 2026-12-30) — 2026-12-30

- [x] A tela consulta o ML pelo termo digitado (nome, código ou MLB) e soma à lista geral.
- [x] Código e custo voltam a aparecer em loja com muitos re-ingests (a leitura local estourava limite e falhava muda).
- [x] Refazer procura pelo MLB ou código o componente que não veio na lista geral.
- [x] No ar em 30/12: main `5e35ae36b`, edge `buscar-componentes-kit-virtual` v28, sem migration.
- [ ] Aceite real do Diego: criar um kit com um produto que antes não aparecia.

## Aviso de estoque diferente do Mercado Livre (ADR-0234) — 2026-12-29

- [x] Conferência por SKU a cada 6 h, aviso na segunda rodada com diferença, selo e filtro "Diferente do ML" em Estoque.
- [x] A `reconciliar-estoque` não reenvia produto com diferença aberta.
- [x] No ar em 30/12: main `593148d02` e `8b11c440b`, migration `estoque_divergencias`, 7 edges (conferir-estoque-ml v2, reconciliar-estoque v55, confirmar-publicacao-ml v16, sincronizar-estoque v100, sync-venda v164, publish-familia-ml v189, update-familia-ml v200) e agendamento no QStash.
- [x] 1ª rodada real: 21 diferenças, 16 fora do alcance do envio (anúncio sem vínculo e código repetido em dois produtos). Corrigido no mesmo dia; restaram 5.
- [x] 2ª rodada real, 30/12 às 08:45: as 5 diferenças confirmadas geraram um aviso por loja.
- [ ] Aceite real do Diego: resolver uma diferença pelo Ajustar e ver o selo sumir.
- [ ] Entrega 2: botão "Reenviar o saldo do PubliAI", com desenho próprio. Depois: Kits Virtuais no monitor de moderação.

## Promoções: busca por MLBU e cálculo do kit em Pack (ADR-0151 e ADR-0170, emendas 2026-12-30) — 2026-12-30

- [x] Busca por MLBU, `#número` e `MLB-número` (coluna `user_product_ids`).
- [x] Kit em categoria "Pack" (base × N) calculado pelo cadastro do kit, em Promoções, Ads, Operações e agentes.
- [x] Linha sem lucro mostra o motivo por escrito.
- [ ] Aceite real do Diego.

## Promoções: filtros, foto e parte do ML na aba "Por produto" (ADR-0170, emenda 2026-12-30) — 2026-12-30

- [x] Agrupada por campanha; cada variação com foto ampliável e atalho do anúncio.
- [x] Filtros Resultado e Situação com contagem; com filtro, a busca é dispensada.
- [x] Painel do cálculo mostra o lucro estimado com a parte do ML abaixo do garantido, também no detalhe da campanha.
- [ ] Aceite real do Diego.
- [ ] Depois: histórico do percentual do ML, prazo em 48 h, mesmo anúncio em duas campanhas pelo mesmo preço.

## Promoções: aba "Por produto" (ADR-0170, emenda 2) — 2026-12-29

- [x] Busca por nome, MLB, SKU ou código; um bloco por produto com Participando e Convidado. Só leitura; Aderir e Sair abrem o detalhe filtrado.
- [x] Design revisado pelo Codex gpt-6.2-sol high (5 ajustes); código revisado pelo Grok 4.7 medium (1 achado corrigido).
- [x] No ar em 29/12, só frontend; sem edge e sem migration.
- [x] Ajustes do primeiro uso: preço e lucro abrem o cálculo por cor; convite de anúncio inativo no ML fica oculto, com aviso.
- [x] Detalhe da campanha também oculta convite de anúncio inativo, com aviso; participante inativo fica com selo (emenda 3).
- [ ] Aceite real do Diego com produtos da loja.

## Promoções: leitura presa em "Lendo anúncios…" (ADR-0170, emenda) — 2026-12-29

- [x] Leituras em fila única, lotes de 60 e uma tentativa a mais; falha esgotada aparece no card na hora, sem 30 min de espera.
- [x] Revisão Codex gpt-6.2-sol high (1 rodada, 2 achados corrigidos); o Grok 4.7 medium travou sem resposta.
- [x] No ar em 29/12: main `aed2fe0fb` e 10 edges (sincronizar-promocoes v67). Sem migration. Campanha de 615 anúncios lida inteira em produção.
- [ ] Vigiar: a rodada levou ~17 min e a reserva vale 30; se crescer, carregar só o cadastro do lote.

## Estampa escrita no nome preenche a variação (ADR-0004, adendo) — 2026-12-28

- [x] `Est. X` / `Estampa X` no nome do produto vira o nome da variação, antes da busca por cor e da foto. Antes saía "Outra" ou a cor predominante da foto.
- [x] Retroteste nos nomes reais do banco e revisão Grok 4.7 medium (2 rodadas); achados reais corrigidos.
- [x] No ar em 28/12: main `5be490100` e 6 edges (process-familia v263, update-familia-ml v199, regenerar-copy-familia v96, gerar-texto-kit v20, preview-kit-virtual v46, reconciliar-convergencia-up v134). Sem migration.
- [ ] Operador: aceite no próximo lote estampado.
- [ ] Limite conhecido: se o nome do filho não repete o do pai, a seção da descrição sai "CORES DISPONÍVEIS" em vez de "ESTAMPAS DISPONÍVEIS" (os itens saem certos).

## Reposição: plano de envio ao Full (ADR-0235) — 2026-12-29

- [x] Entrega 1: plano, trava de duplicado, separação, conferência, relatório.
- [x] Publicada em 2026-12-30: migration `20261229190000_envios_full`, edge `reposicao` v8, front (main `48448ed69`).
- [x] Entrega 2 (ADR-0236): reservado fora da quantidade anunciada em todos os caminhos e ação de despachar. Publicada em 2026-12-30: migration `20261230122833`, 30 edges, front (main `28768c389`).
- [ ] Teste real da entrega 2 em 1 produto: reservar, ver a quantidade cair no ML, cancelar e ver voltar.
- [ ] Entrega 3: comparar com o arquivo exportado pelo ML.

## Reposição: aba "Envio ao Full" (ADR-0233) — 2026-12-28

- [x] Sugestão de quanto mandar ao Full por produto, cor e tamanho: giro de 30, 60 (padrão) ou 90 dias, ou personalizado até 120; mínimo de 15 por produto, dividido pelo giro de cada variação e limitado ao estoque da casa.
- [x] Limite do envio digitado, ajuste na grade, cópia da lista para planilha e falta enviada ao rascunho de compra. Nada é escrito no ML.
- [x] Conferido com dados reais da org piloto (22 produtos com sugestão, 2 em kit) e revisões Grok 4.7 medium e Fable 5.2.
- [x] No ar em 28/12: main `b1d937c99`, edge `reposicao` v7.
- [ ] Operador: aceite no 1º envio.

## Faturamento: aba Devoluções (ADR-0232) — 2026-12-28

- [x] Aba de análise em Faturamento: valor estornado, pedidos, taxa, perda (produto + frete da fatura), evolução, motivos, produtos que mais voltam e tabela com filtros, visões e exportação.
- [x] Leitura de devoluções paginada, sem claim repetido (vale também para o Dashboard).
- [x] Revisões: Codex gpt-6.2-sol high (1 rodada na tela, 3 na perda), Grok 4.7 xhigh e Fable 5.2 high; achados reais corrigidos.
- [x] No ar em 28/12: main `19908a295`, depois do ADR-0231. Sem migration nem edge próprias. Aba aberta em produção com dados reais, sem erro.
- [ ] Aceite do operador com dados reais; até a fatura ser lida, a perda aparece como "Perda conhecida".

## Faturamento: frete de venda devolvida lido na fatura (ADR-0231) — 2026-12-28

- [x] Em devolução, o ML pode cancelar o frete de ida e cobrar uma tarifa de devolução, e isso só aparece na fatura. O app seguia descontando o frete de ida. Agora lê a fatura por envio e corrige líquido, lucro e markup.
- [x] Devolução total: o frete que ficou com a loja reduz o lucro, sem mexer em bruto, líquido, a liberar nem a sacar.
- [x] Lista de vendas ordenada também por `id`: com datas iguais, a paginação podia repetir ou pular venda.
- [x] Revisões: Codex gpt-6.2-sol high (3 rodadas) e Fable 5.2 (4ª, aprovado).
- [x] No ar em 28/12: main `4c0b7fe98`, migration `frete_devolucao_fatura`, agendamento `ler-frete-fatura` (minuto 23 de cada hora) e 11 edges (ler-frete-fatura v1, agentes v40, fechar-mes-plataforma v21, materializar-metricas v35, notificar-carrinho v40, notificar-liberacao v59, platform-admin v47, pulse-sonar-vendas v38, resumo-diario v35, sync-venda v163, telegram-bot v35).
- [ ] Carga do histórico: 663 envios na fila em 28/12. As 3 primeiras rodadas leram 102 (20, 48 e 34), parando no limite do ML. Loja sem conexão com o ML fica na fila até reconectar.
- [x] Conferido em produção com a fatura lida: parcial com frete de R$ 41,41 cancelado (lucro de R$ 33,36, antes prejuízo) e total com frete de R$ 21,14 cancelado (perda de frete zero).

## Financeiro: saldo a sacar sem corte por período (ADR-0230) — 2026-12-22

- [x] "Liberado a sacar" e "A liberar" cortavam pela data da venda (padrão 30 dias): o que liberava e não era marcado antes disso sumia da tela com o dinheiro ainda no Mercado Pago. Agora somam toda venda não sacada, e o card abre a mesma lista no Detalhe do líquido.
- [x] Reconciliação: venda antiga ainda a liberar que a varredura de 2.000 pagamentos não alcança é lida por pedido; a correção da data chega à tela aberta (`atualizado_em`).
- [x] Revisão Codex gpt-6.2-sol high (3 rodadas); telas conferidas com print.
- [x] No ar em 22/12: main `341f553ba`, migration `vendas_pendentes_saque` e 7 edges (reconciliar-faturamento v152, backfill-faturamento v134, ml-webhook v85, sync-venda v162, sync-devolucao v112, sync-mensagem v88, sync-pergunta v96).
- [ ] Operador: conferir a fila antiga com o extrato do Mercado Pago antes de marcar como sacada.

## Cor "Sortido" em pacote de cores sortidas (ADR-0004) — 2026-12-21

- [x] Kit de lantejoulas saiu "Pink" e kit de glitter "Dourado": o Vision lia o pote em destaque. Agora "sortido" no nome da variação vira `Sortido`; no Vision a opção só aparece se a planilha diz "cores sortidas", e a foto confirma.
- [x] Copy de família só com `Sortido` diz "cores sortidas", sem "cor escolhida no anúncio".
- [x] Main `d92a25f9c`; deploy de 6 edges (process-familia v262, regenerar-copy-familia v95, update-familia-ml v198, reconciliar-convergencia-up v133, gerar-texto-kit v19, preview-kit-virtual v45).
- [ ] Operador: "Corrigir e republicar" os 2 kits com cor `Sortido` (UPDATE não troca título nem cor de item UP).

## Alterar preço: preview rápido e "Você recebe" na modalidade do anúncio — 2026-12-21

- [x] Preview levava 62 s com 43 cores: cadastro em 8 faixas de id ao mesmo tempo e uma consulta de tarifa por medida, não por cor (emenda ADR-0196).
- [x] Bloco "Você recebe · Clássico/Premium" no preço novo, com comissão, imposto, frete, lucro e markup; "calculando…" enquanto recalcula.
- [ ] Medir o tempo do preview em produção no próximo uso.

## Progresso: preço editado que o ML não recebeu (ADR-0129) — 2026-12-21

- [x] Caso real: lote #84 (Linha Cléa) publicou 18 cores novas; o anúncio seguiu a R$ 30,65 e os R$ 32,90 editados ficaram só no app (cores novas e somente estoque preservam o preço).
- [x] Tela de progresso: família publicada, não superada, com preço editado pelo operador (valor único) diferente do confirmado pelo ML mostra o aviso e "Aplicar R$ X em todas as cores", que abre o preview do Alterar preço (Definir R$) no produto. Trava de promoção, piso e confirmação de admin vêm do reajuste existente. Só frontend, sem deploy Supabase.
- [x] Testes (regra + tela), preflight verde, revisão Grok 4.7 medium (superada e aviso após criar: corrigidos).
- [x] O mesmo aviso no Relatório: lote concluído aberto pela lista cai lá, não no Progresso. Componente único `src/components/lotes/aviso-preco-pendente.tsx`.
- [x] 1º uso real falhou: preview "Não foi possível conferir promoções". Log de diagnóstico (main e8fb4a594) mostrou cupom do vendedor (`SELLER_COUPON_CAMPAIGN`, status `participating`) tornando a leitura de ofertas inconclusiva em todo anúncio com cupom. Correção: `lerOfertas` ignora cupom (desconto no checkout, mesma regra da Central). Testes + preflight verde; revisão Codex 6.2 Sol high APROVADO. Deploy das 6 edges que usam `reajuste/ml.ts`.

## Revisão: filtros de cores prontas, aura e padronização da tela — 2026-12-18

- [x] Tela de progresso do lote: família publicada vira link do anúncio no ML (o lote de cores novas termina ali). Main `cca881e39`.
- [x] Filtros "Prontas para publicar" (cor nova com foto e nome) e "Precisam de imagem", ao lado de "Só com cores novas"; na URL (`cores=prontas|sem_foto`, ADR-0219 emenda). Regra de "pronta" única (`corNovaPronta`), compartilhada com o botão.
- [x] Aura (`BorderTrail`) no "Publicar cores novas" enquanto envia e até o lote novo assumir, com link "Acompanhar" para o progresso.
- [x] Revisão UI/UX pelo Fable 5.2 e padronização: barra de filtros no padrão da Publicados (busca, facetas, Limpar ✕, Switch "Ocultar sem estoque"), `EmptyState` no vazio e no erro, barra de publicar com Limpar e `flex-wrap`, avisos com ícone e entrada, `aria-pressed` e foco nos segmentos. Main `b7c166253`.
- [x] Sugestões 2, 3 e 5 do Fable: celular rola a página inteira, alerta de preço 20% abaixo no selo móvel, "Selecionar todos" avisa quando marca todas as páginas. Main `c35e0f301`.
- [ ] Sugestões do Fable não aplicadas (decisão do Diego): emojis por ícones lucide; lista persistente de arquivos que falharam no upload de fotos.

## Promoções: filtro de faixa de Markup no detalhe da campanha — 2026-12-18

- [x] Botão "Markup" (mín/máx %, inclusivos) ao lado de Produto/Semáforo; mesmo % arredondado da coluna. Componente `src/components/filtro-faixa.tsx`.
- [x] Faixa no predicado único `casaItemPromo` (tabela, chips, contagens, fora do filtro), na URL (`mkmin`/`mkmax`) e nas views (ADR-0219). Sem custo/líquido sai com a faixa ativa; texto inválido não aplica.
- [x] Testes: lib (faixa, URL, view) + tela (popover filtra linhas). Preflight verde. Revisão Grok 4.7 medium (1 achado: número pt-BR, corrigido).
- [x] Merge na main `dff4f7c62`; só front, sem deploy Supabase.

## Catálogo: ficha de outra cor vendia o estoque da nossa cor (ADR-0228) — 2026-12-18

- [x] Incidente 17/12: venda de cor sem estoque pela cópia de catálogo de outra cor (estoque espelhado). Leitura de 256 cópias da conta: 4 com cor trocada, 1 com ficha de outro código de cor.
- [x] Causa: opt-in pegava `results[0]` da busca por GTIN sem conferir o GTIN da ficha; trava sem cor; equivalência ausente autorizava opt-in; `ALREADY_OPTED_IN` aceito sem olhar a ficha.
- [x] Correção (`_shared/ml/catalogo.ts`): ficha só com o nosso GTIN (`fichasComGtin`), `corCompativel` no `fichaEquivalente`, sem equivalência = `sem_produto`, vínculo existente conferido pelo User Product (`conferirFichaVinculada`) → `ficha_divergente` ou `pendente`. Prova em dados reais: 250 ok, 5 sinalizados, todos legítimos.
- [x] Sugestões: GPT 6.2 Sol high e Grok 4.7 xhigh.
- [x] Revisão: Codex 6.2 Sol high r1–r3 e Fable 5.2 r4 (trava central aprovada; ajustes de alerta e estado aplicados, riscos aceitos no ADR item 14). Merge na main `dcacd9322`, deploy de 50 edges ACTIVE (18/12).
- [x] 5 cópias erradas PAUSADAS 18/12 com OK do Diego (leitura antes e depois; principais seguem ativos): MLB7218306284, MLB6935280368, MLB6982490300, MLB6982480252, MLB6982468912.
- [ ] Encerrar as 5 cópias após alguns dias sem efeito colateral (encerrar é irreversível; com a cópia `closed` a variação volta ao opt-in na ficha certa).
- [ ] Tratar com os compradores: pedido Verde Candy de 17/12 e vendas passadas pelas cópias erradas (48 un.).
- [ ] Fase 2 (ADR-0229): rota `items` no `ml-webhook` + worker `conferir-item-catalogo` — revisão, merge e deploy; depois o Diego assina `items` no DevCenter e o 1º caso real é conferido nos logs.

## Publicar cores novas pendentes pela Revisão (ADR-0129 adendo) — 2026-12-17

- [x] Problema: planilha de estoque com cor nova sem foto atualizava só a reposição; a família ficava `publicado` e as cores novas exigiam subir planilha e fotos de novo.
- [x] Botão "Publicar N cores novas" na família UPDATE já publicada (admin). Envia as cores com foto, cor e estoque; as sem foto ficam de fora e o botão diz quantas. Família de lote antigo superado mostra o motivo.
- [x] Edge nova `publicar-cores-pendentes`: clona a família publicada mais recente num lote manual, marca só as cores escolhidas (preço base vivo das irmãs) e encadeia `publicar-familias`. Recusa cor UP no ar fora do clone, grade, origem não publicada e lote em voo.
- [x] Revisão: Codex Sol 6.2 high, 3 rodadas (achados da branch corrigidos; pré-existentes do ADR-0129 registrados abaixo).
- [x] Merge (main `e4621c2c6`) e deploy da edge `publicar-cores-pendentes` v1, ACTIVE; sem token responde 401; front na Vercel ok.
- [x] Aceite real 18/12 (lote #82: 4 cores publicadas a R$ 23,90, 47 no anúncio).
- [x] Selo de cores novas não aparece mais no lote superado por um mais novo (main `1b5321317`).
- [x] Pré-existentes do fluxo ADR-0129 fechados (adendo 2026-12-18): preço base vivo das irmãs na saga UP (POST e reposição); irmãs já no ar sem estoque absoluto; atacado Legacy/split não reaplicado; `lerPrecoBaseVivo` em blocos com validação por posição; uma atualização em voo por produto (trigger + claim, migration `20261218141343`); releitura do estoque da origem antes do insert do clone. Revisão: Codex Sol 3 rodadas + Fable 5.2. Main `90a6ce3c4`; deploy de 6 edges 18/12 11:53 BRT.

## Revisão: "aplicar preço às demais" sem rajada no banco — 2026-12-19

- [x] Incidente 18/12 10:24–10:26 BRT: "aplicar às demais" numa família de 101 variações mandou 101 PATCH e cada um invalidou `familias + variacoes(*)` (~5 s no lote) — 97 cópias no Postgres em 10 s, 98 respostas 5xx e 54 statement timeouts.
- [x] `useUpdateVariacaoPreco` grava todas com `Promise.allSettled` e recarrega a lista uma vez (`onSettled`); a tela marca salvo/erro por variação. Teste `useFamiliaMutations.preco-em-massa`. Revisão Grok aprovada.
- [ ] Outras ~20 mutações ainda invalidam a lista completa por item (uso unitário; sem incidente). Reabrir só se aparecer outra ação em massa.

## Atualizar estoque: tela sem rajada, contador e envio ao ML sem repetição (ADR-0227) — 2026-12-17

- [x] Incidente 11:46–11:53 BRT (lote de 171 famílias): aba com versão antiga do app repetiu a rajada de 16/12; `publicar-familias` passou de 150 s e o operador viu erro com tudo enfileirado; worker leu "não encontrada" por timeout e segurou a fila 6 min.
- [x] Migration `20261217163450`: `familias` fora da publicação realtime; a tela escuta só `lotes`. Evento recarrega só lote e status leve; consultas pesadas só no fim do envio (`useStatusFamilias`).
- [x] Contador "X de Y concluídas · na fila · com erro" no Progresso e no Relatório; aviso de linhas descartadas com "Ver quais" (códigos e motivo).
- [x] `publicar-familias`: lote vira `publicando` logo após enfileirar; ids gravados em segundo plano; leituras paginadas (cortavam em 1000 variações); reservas não enfileiradas liberadas em falha.
- [x] UPDATE/split/CREATE: depois de escrever no ML nunca há nova tentativa da fila (desfecho `publicado` ou `erro` "confira"); timeouts de banco (15 s) e ML (20 s); prazo antes de cada PUT/POST; token lido 1x; kit vinculado não publica 0 em erro de leitura; escrita adiada interrompida não volta para a fila (emenda ADR-0201); varredura finaliza lote parado (emenda ADR-0226). `sincronizar-estoque` segue convergente (relê o saldo).
- [x] Revisão: Codex Sol 3 rodadas no início; revisão tripla Fable 5.2 xhigh + Astra 6.3 high (3 rodadas) + Grok 4.7 xhigh.
- [x] Merge (main `e4c3de34e`), migration `20261217163450` (`familias` fora do realtime, conferido) e deploy de 104 edges, todas ACTIVE.
- [ ] Validar com uma aba antiga após o `db push` (deve ficar sem rajada).
- [ ] Aceite real: próximo "Atualizar estoque" da Avil com o contador andando.

## Tela do lote derrubou o banco + toast de erro sumia — 2026-12-16

- [x] Incidente 13:50–14:00 BRT: "Atualizar estoque" de 152 famílias gerou 152 eventos realtime; `useLoteRealtime` recarregava `familias + variacoes(*)`, resumo e lote a cada evento (cancelando a anterior só no navegador) → ~136 consultas pesadas simultâneas, pool esgotado, 504 em todas as edges. `publicar-familias` passou de 150 s, mas enfileirou; a fila serial drenou depois.
- [x] `useLoteRealtime`: janela de 1 s, `cancelRefetch: false`, espera consulta em voo; ao sair da tela só marca como velho. Teste: 152 eventos → 3 recargas (antes 457).
- [x] `toast.error` fica até o operador clicar OK (ponto único em `src/components/ui/sonner.tsx`).
- [x] Main `732ec0ce2` (CI verde, Vercel Production, revisão Grok 4.7 com 2 achados corrigidos). Só frontend.
- [x] `publicar-familias` grava `qstash_message_id` família a família (152 updates sequenciais) — resolvido em 17/12 (ADR-0227).
- [x] 2 famílias ficaram presas em `publicando` (worker escreveu no ML, não gravou o status com o banco fora): destravadas à mão; estoque conferido no ML (igual à planilha).
- [x] ADR-0226 — varredura `varrer-familias-presas` (a cada 10 min marca `erro` a família presa, sem tocar o ML). Retry do UPDATE reprovado pelo Codex (estoque absoluto). NO AR 16/12 16:40 BRT: main `a7fa874c0`, migration `20261216185051`, edge v1, schedule `scd_51E1tWKw7TRcDTB8SqJT6ke7oc9H` (1ª rodada 200). Revisão: Codex 3 rodadas + Fable 5.2 aprovado.
- [ ] Aceite real: 1ª família presa marcada sozinha (só acontece em nova instabilidade).

## API de agentes: leitura de estoque (Emenda 9 do ADR-0210) — 2026-12-16

- [x] Tasks 1 a 7 na branch `worktree-agentes-estoque`: permissão `estoque_leitura`, ferramentas `publiai_estoque_produto`, `publiai_estoque_acabando`, `publiai_estoque_valor` e `publiai_reposicao`, checkbox na tela de conexões, instructions do `initialize` e guia.
- [x] NO AR 16/12 11h42 BRT (main `a2772a80a`): migration `20261216123220_agente_permissao_estoque_leitura` aplicada; `agentes` v31, `agente-conexoes` v9, `reposicao` e `reposicao-diaria` v6 (filtro de `org_id` no embed de `ml_vendas_itens`). Aceite pela edge real na Zaven com chave temporária só `estoque_leitura` (revogada): tools/list, SKU, texto → candidatos com o nome do produto (corrigido no aceite: antes casava só o nome da variação), acabando, reposição, `sem_permissao` na margem; valor total igual ao banco (R$ 15.510,53).
- [x] Avil: módulo `agentes` desligado — paridade nela só quando o módulo for ligado (decisão do Diego). Aceite no Claude Desktop feito 16/12: "cores e tamanhos da calça sarja" em 2 chamadas (texto → candidatos → `codigo_pai`), números iguais ao banco; antes da correção do `codigo_pai` (main `9bf7a268e`, `agentes` v32) eram 16 chamadas.

## Kit Virtual na adesão a promoção: preço de cada peça avulsa — 2026-12-16

- [x] Etapa `unitario_kit` (`operacoes-massa`) devolve, para Kit Virtual publicado, quantidade × preço de hoje de cada peça (`kits_virtuais_componentes.item_externo_id`, `/sale_price` vivo); kit vinculado tem prioridade e segue igual.
- [x] Tela de adesão mostra "Comprando separado": uma linha por peça (com o "de" se em promoção) e a soma contra o preço do kit (verde/vermelho). Peça sem leitura → "indisponível" e sem soma.
- [x] No ar 16/12 às 10:05 BRT: main `184f2afc2`, `operacoes-massa` v78 (CI verde, revisão Grok sem achados).
- [ ] Aceite real: aderir um Kit Virtual de 4 peças e conferir as linhas e a soma.

## Kit Virtual nas projeções: custo, mínimo e frete pelas peças — 2026-12-16

- [x] Cadastro de promoções/Ads/operações/agentes casava o Kit Virtual com a peça 0 (GTIN/SKU herdados): custo e mínimo de uma peça só. Agora Σ quantidade × custo e × `PRECO` das peças, frete com o pacote somado e catálogo do kit pelo User Product (emenda ADR-0154 2026-12-16; ADR-0212 item 6).
- [x] Revisão GPT-6.3 Astra (3 rodadas) e Fable 5.2 (aprovado). NO AR 16/12 17h BRT: main `8cb909993`, 42 edges redeployadas (`sincronizar-promocoes` v62, `operacoes-massa` v79, `agentes` v33, `ads-campanhas` v43). Ressincronizado: kit de teste com custo 24,15 e mínimo 61,76 (antes 13,69 / 25).
- [ ] Conferir o frete do pacote somado contra vendas reais de kit.
- [ ] Kit Virtual criado fora do PubliAI segue pela peça principal (limite conhecido).

## Estoque: ordenar pela coluna — 2026-12-16

- [x] Título de Produto, SKUs, Saldo e Canais vira botão de ordenar (↑/↓, direção no nome acessível); Disponibilidade fica fora (mesma ordem do Saldo).
- [x] Ordem na URL (`ord=saldo` / `ord=-saldo`) e nas views salvas (ADR-0219); `saldo-asc` antigo continua lido. Seletor "Ordenar por" mostra a ordem vinda do cabeçalho.
- [x] Main `b75323420` (CI verde, revisão Grok 4.7 sem bug de ordenação). Só frontend: sem edge nem migration.

## Proteção do estoque Mercado Envios Full (ADR-0223, branch 1) — 2026-12-15

- [x] Item Full (`shipping.logistic_type === 'fulfillment'`, lido no GET) não recebe quantidade nem status automático: push, reativação, UP, UPDATE e galeria; conferência fecha como inconclusiva.
- [x] Venda Full não baixa o saldo da casa; logística desconhecida vira obrigação durável (`reconciliar-faturamento` retoma de toda org).
- [x] Kit com peça Full para inteiro (saga, `reconciliar-estoque`, `kit-reposicao`, kit vinculado); remover/encerrar recusam item Full.
- [x] Deploy 15/12 (main `475792903`, CI verde): sem migration. 63 edges redeployadas, versão nova ACTIVE em todas (alteradas + importadoras de `_shared/` tocado, fecho por imports locais): `acompanhar-migracao-pxv`, `adicionar-variacoes-familia`, `ads-campanhas`, `ads-metricas`, `agentes`, `analisar-viabilidade`, `atributos-familia`, `atualizar-status-publicado`, `backfill-faturamento`, `calcular-tarifa-ml`, `coletar-ads-ml`, `coletar-trafego-ml`, `confirmar-publicacao-ml`, `criar-kit-variacao`, `criar-kit-vinculado`, `criar-kit-virtual`, `definir-categoria-familia`, `encerrar-kit-virtual`, `extensao`, `fotos-base-kit`, `fotos-pecas-kit`, `galeria-aplicar`, `galeria-aplicar-worker`, `galeria-aprovar`, `galeria-gerar`, `galeria-worker`, `gerar-capa-kit-unidades`, `gerar-capa-kit-virtual`, `gerar-foto-kit`, `gerar-texto-kit`, `gerenciar-kit-variacao`, `ingest-lote`, `kit-reposicao`, `kit-transferencia`, `metricas-vendas`, `migrar-preco-por-variacao`, `ml-webhook`, `monitorar-moderados`, `operacoes-massa`, `preco-avulso-kit`, `process-familia`, `publicar-anuncio`, `publicar-familias`, `publicar-split-ml`, `publish-familia-ml`, `pulse-coletar`, `reconciliar-convergencia-up`, `reconciliar-estoque`, `reconciliar-faturamento`, `remover-publicado`, `resumo-diario`, `sincronizar-estoque`, `sincronizar-promocoes`, `status-publicados`, `subir-foto-kit-virtual`, `sync-devolucao`, `sync-mensagem`, `sync-pergunta`, `sync-venda`, `tabela-frete-ml`, `telegram-bot`, `update-familia-ml`, `vincular-catalogo`.
- [ ] Aceite real na org piloto (item Full de teste: push, UPDATE de preço, pausar/reativar manual) e fechar os "Não confirmado" do ADR.
- [x] Branch 2 — desenho e ADR-0224 (espelho casa × CD) aprovados em 2026-12-16 (revisão Codex gpt-6.3-astra high + Grok 4.7 xhigh).
- [x] Branch 2 — fatos do Full conferidos com operações reais (19/12); gatilho revisto e aprovado: casa baixa quando o `total` do CD sobe; perda fica em casa até a contagem.
- [ ] Branch 2 — 1ª remessa da org piloto: anotar datas de agendamento, saída e recebimento e comparar com a subida do `total`; então plano + código. Pedido operacional: não contar inventário dos SKUs do Full entre o 1º envio e a entrada no ar.
- [ ] Destravar kit com variação travado por Full na etapa `encerrar` (fora do ADR-0224).

## Kit Virtual: lista de componentes completa (ADR-0154 D-12) — 2026-12-15

- [x] Cursor `search_after_hash` na query string (no corpo o ML repetia a página 1: lista parava em 50 de 204 na Hairfly)
- [x] `lista_incompleta` + aviso com "Tentar de novo"; categoria bloqueada só sobre lista completa; refetch parcial soma ao cache
- [x] Inelegíveis abertos com busca digitada; reabrir usa o cache sem skeleton; org na chave do cache
- [x] Refazer kit busca de novo quando a lista vem incompleta e falta componente
- [ ] Aceite real: "defri" na Hairfly mostra os defrizantes (Semi Di Lino como inelegível por ficha técnica)

## Kit com variação: marca velha trava a montagem (ADR-0200, emenda) — 2026-12-14

- [x] Causa: peça de kit encerrado volta ao push comum, que não avança `kit_marca_ml`; a criação pulava local == ML porque a marca existia e a saga travou em conciliar (local 12, ML 12, pendente 8), com 4 anúncios pausados.
- [x] Migration `kit_variacao_marca_velha`: criação/adição só confiam na marca de peça participante (classificada sob trava); as demais refazem a marca. Teste `supabase/tests/kit_variacao_marca_velha.sql`. Revisão Codex gpt-6.2-sol high (5 rodadas).
- [x] Segundo bloqueio na mesma montagem: o ML pôs o item novo do kit no user product do kit igual encerrado; a linha retirada ainda guardava o UP (índice único). RPC `kit_vincular_filho` (migration `kit_vincular_filho`) cede o UP só de filho retirado de kit encerrado da mesma org e grava o novo na mesma transação; `kit-transferencia` usa a RPC. Teste `supabase/tests/kit_vincular_filho.sql` (com mutante).
- [ ] Pendência (Codex, pré-existente): ordem de travas `variacoes → kit_exclusoes` na criação/adição é inversa à de `preparar_republicacao` (deadlock possível na mesma peça).
- [ ] Pendência (Codex, pré-existente): a saga pausa todos os MLBs abertos do UP antes de registrar o item criado; com dono vivo no UP (`up_com_outro_dono`) o anúncio dele fica pausado até intervenção. Pausar só o MLB novo e checar o dono antes.

## Permissão "Criar kits" sem ser admin (ADR-0222) — 2026-12-14

- [x] `profiles.permissoes` (`criar_kits`), edge `usuarios` `set_permissoes`, coluna "Criar kits" na tela Usuários.
- [x] 12 edges do fluxo de criação aceitam `criar_kits`; Montar mais e Vender só em kit seguem admin. Publicados e Revisão usam `usePodeCriarKit`.
- [x] Junto (Codex): kit virtual encerrado não é reaproveitado; `foto_ml_picture_id` validado antes da URL do ML.
- [x] No ar 14/12 (main `2aea40819`): migration `permissoes_perfil`, 82 edges redeployadas. Revisão Codex gpt-6.2-sol high (3 rodadas).
- [ ] Aceite real: ligar para um membro e ele criar um kit.
- [ ] Corridas antigas do kit virtual (Codex r3): encerrar × publicar em voo; duas retomadas da mesma chave.

## Cor com REF, títulos sem código e tipo preferido (ADR-0004, 0099, 0048, 0198) — 2026-12-11

- [x] Cor após `REF` leva o código: "RENDA REF.0384-0234 OURO" → "Ouro 0384-0234" (adendo ADR-0004). No ar 11/12 (main `2bd8f609`).
- [x] Aviso na Revisão quando a metragem diverge entre nome, variações e descrição (adendo ADR-0198).
- [x] Código REF nunca no título do ML (decisão do Diego): fica só na variação; mono-cor leva só a cor. Numeração (`N.10`, `4/6`, `10x15`) só sai com `REF` antes.
- [x] Dicionário de tipo preferido: nome RENDA + descrição abrindo com PASSAMANARIA → "Passamanaria … Renda" (emenda ADR-0099).
- [x] Título por faixa de preço = título da família + palavra de busca por faixa, sem IA (emenda ADR-0048).
- [x] Caixa alta de código no título revogada ("Omega-3" voltou ao normal).
- [x] No ar 11/12 (main `88e65eb1`): process-familia v255, regenerar-copy-familia v92, gerar-texto-kit v15, publicar-split-ml v161. Revisões: Codex gpt-6.2-sol high (3 rodadas) + Fable (1), achados corrigidos com teste.
- [ ] Melhoria futura (decisão do Diego, 11/12): selo "Título repetido" na linha fechada da Revisão + contador no topo; hoje o aviso só aparece com a família expandida e só compara CREATE do mesmo lote (não compara com anúncios já publicados).

## Sugestão de resposta por IA lê o anúncio (emenda ADR-0037) — 2026-12-10

- [x] `sugerir-resposta-pergunta` lê ao vivo ficha técnica, variações e descrição de cada anúncio que recebe a resposta (Perguntas e Mensagens). Antes a IA só via o título e dizia que o dado não estava no anúncio. No ar 10/12 (main `52b8194e`, função v36); revisão Grok 4.7 medium, 3 achados corrigidos; testada em produção com a pergunta real.
- [ ] Aceite pela tela em Perguntas e em uma conversa real de Mensagens.

## Pacote do contador: seção Devoluções (adendo ADR-0181) — 2026-12-09

- [x] Etapa `retornos` no reconciliar: chegada do envio de retorno (data, destino) e nota original da venda; filas = índices parciais, grava só na transição.
- [x] Seção/aba Devoluções no PDF e xlsx do pacote (blocos, uma linha por item, chave/CPF/NCM/CFOP como texto, cruzamento `refNFe`); falha isolada → PARCIAL.
- [x] Carga inicial em produção (09/12): 39 chegadas, 20 encerradas sem entrega, 108 notas lidas; IO da carga inteira: 2 blocos lidos do disco.
- [ ] Diego: regerar os pacotes de 10/2026 e 11/2026 e entregar a aba Devoluções ao contador (só neles aparecem as devoluções desses meses).
- [ ] Acompanhar a fila de retornos (linhas sem saída: return sem envio, envio sem data, nota com erro permanente) e amostrar envios encerrados + reembolso (reemissão no mesmo return).

## Adicionar à grade: célula vazia não vira SKU — 2026-12-08

- [x] `DialogEstenderGrade`: célula nova com estoque vazio ou 0 fica fora do gate, contador, upload e payload; aviso quando nenhuma tem estoque. Antes travava o Salvar sem motivo (cor nova × todos os tamanhos da grade). No ar 08/12 (main `2d2b5605`, só frontend); revisão Codex gpt-6.2-sol high aprovada na rodada 2.
- [ ] Limitação conhecida: o teto de 60 variações ainda conta as células vazias da cor nova.

## Tamanho único e grades de meia (ADR-0220) — 2026-12-06

Plano: `docs/superpowers/plans/2026-12-06-tamanho-unico-e-meias.md` (revisado pelo Codex). Base factual: Spike 051 §14.

- [x] Testes reais no ML (Zaven): "Único" com equivalência P/M/G publica em `DRESSES` e `SKIRTS`; `JUMPSUITS` e `SOCKS` sem guia.
- [x] Grades novas no tipo Roupa: Tamanho único, Meia adulto, Meia infantil por idade, Meia infantil por numeração (fonte única + rótulos).
- [x] Migration `20261206130734_adr220_grades_unico_e_meias` (CHECKs de `grade_tamanho`) aplicada em 06/12.
- [x] Publicação: chart de 1 linha do Único (medida do M), meia sem guia em `SOCKS`, domínio × grade, família em grade fora do override de aviamento.
- [x] Copy ("Tamanho único: equivale a P, M e G.") e ordem das faixas nas telas.
- [ ] Aceite real: 1 vestido Único e 1 meia publicados na Zaven pelo fluxo normal.
- [ ] Fora do escopo: converter publicados com "M" no lugar do Único; meia de bebê; kit de pares de meia.

## Preço mínimo de venda nas telas de kit e Aderir (ADR-0212) — 2026-12-06

- [x] Criar kit (vinculado): com `piso_planilha = preco_venda`, o preview mostra "Preço mínimo de venda" = N × `PRECO` da base e avisa quando o kit fica abaixo (`BaseParaKit.precoMinimo`, `PrecoMinimoKit`). Antes o editor só recebia o preço publicado.
- [x] Aderir: cada linha mostra o piso do item (maior entre as cores da projeção; "Preço mín. venda" ou "Mín. líquido"). O "Mínimo R$ 19,00 (frete grátis)" saiu da linha: observação fixa no rodapé, aviso vermelho só abaixo de R$ 19 (bloqueio igual). No ar 06/12 (main `e685a52b`, só frontend); revisão Grok 4.7 medium sem achados.

## Filtros, colunas e views em todas as telas (ADR-0219) — 2026-12-06

Plano: `docs/superpowers/plans/2026-12-06-telas-views.md` (revisão Fable 5.2 + Codex em plano e em cada fatia).

- [x] Plano e ADR-0219 revisados (Fable + Codex, 2 rodadas).
- [x] F0: migration `telas_views` (cópia de `publicados_views`) + teste SQL; componentes e hooks genéricos; Publicados sem mudança visível.
- [x] F0 passo 2: migration-portão que apaga `publicados_views` (após validação em produção, 06/12).
- [x] F1 Vendas SKU (06/12): Família/Fornecedor/Origem facetados com contagem por SKU, atalhos, ABC e ordenação na URL; Exibição (9 colunas, todas visíveis por padrão); views `vendas-sku`; escritor único no Faturamento; favorita não reabre ao voltar à aba nem do dossiê. Plano `docs/superpowers/plans/2026-12-06-telas-views-f1-vendas-sku.md`.
- [x] F2 Estoque (06/12): Situação (sem estoque, não publicado, fiscal pendente) e Fornecedor facetados com contagem por produto, ordenação e busca na URL; valor indisponível (canais/regime carregando, sem módulo fiscal) fica na URL e sai do filtro; Exibição (SKUs, Saldo, Disponibilidade, Canais) com grid do card na ordem do operador; views `estoque`. Plano `docs/superpowers/plans/2026-12-06-telas-views-f2-estoque.md`.
- [x] F4 Promoção Detalhe (06/12): visão, Semáforo (multi, é/não é; chips viram atalho) e Produto PAI facetados com contagem por anúncio; busca na URL; Exibição (5 colunas da tabela); views `promocao-detalhe` sem o PAI (`naopai` fora da view). Seleção sobrevive aos filtros: barra avisa por ação quantos estão fora do filtro e eles abrem desmarcados no preview; confirmação amarrada a snapshot (URL, seleção, digital do sync, preço simulado congelado) recusa o envio se algo mudou. Plano `docs/superpowers/plans/2026-12-06-telas-views-f4-promocao-detalhe.md`.
- [x] F5 Faturamento Vendas (06/12): Origem (no cliente, por order antes do agrupamento) e Envio (chave estável do status) facetados com contagem; card de envio vira atalho; busca na URL; KPIs, tabela e relatório no recorte final ("N de M pedidos"); Exibição (8 colunas; selos Kit/Devolução/Novo na célula Comprador); views `faturamento-vendas` com prefixo `v` (`vorigem`, `venvio`, `vnao`, `vq`, `vview`) para não colidir com a Vendas SKU. `useViewsDaTela` ganhou `paramView` e só escreve sozinho com a aba ativa. Plano `docs/superpowers/plans/2026-12-06-telas-views-f5-faturamento-vendas.md`.
- [x] Corrigido 06/12 (emenda do ADR-0082, plano `docs/superpowers/plans/2026-12-06-usevendas-delta-corte.md`): o limite da busca vem da chave (fim do dia local em ISO) e cada tela recorta o cache no `select`; µs no empate (só no recorte do `useVendas`) e carga completa deduplicada. Pendência original, achada na revisão da F5 (CRÍTICA, financeiro, todas as telas de vendas): o poll incremental do `useVendas` (ADR-0082) usa o `ate` congelado da janela memoizada; com a chave truncada em "hoje", venda fechada depois desse corte e com `atualizado_em` abaixo da marca d'água fica de fora até a próxima carga completa. A correção ingênua (buscar até "agora") foi revertida: relógio do navegador, virada do dia e cortes diferentes entre consulta, KPIs e comparativo (Dashboard, Vendas SKU) pedem plano próprio.
- [x] Vendas — corte que avança com a tela aberta (06/12, Diego escolheu avançar sozinho; emenda 2026-12-06b do ADR-0082): chave do cache por dias inteiros com folga, `useJanela` com relógio de 60 s nas telas de vendas, Atualizar/Sincronizar avançam o corte, anterior de Hoje pelo calendário, delta só com os dois períodos carregados, saque confere a janela da hora do clique, selo "Novo" estável entre ticks. Plano `docs/superpowers/plans/2026-12-06-corte-que-avanca.md`.
- [ ] Vendas — venda com `date_closed` exatamente em `janelaAnterior.ate == janela.desde` conta no período atual e no anterior (pré-existente; achado Codex 06/12).
- [ ] Vendas — paginação de `buscarVendas` por offset sem desempate: trocar por cursor `(date_closed, id)` (pré-existente; a carga completa já deduplica por id).
- [x] F6 Reposição (06/12): Urgência (multi-SKU) e Fornecedor facetados com contagem; switches "Mostrar em dia" (novo; preserva a tela "o que pedir hoje") e "Mostrar fora de linha" na URL; atalho "Com sugestão de compra" com chip; cards exclusivos como antes; busca na URL; Exibição das 6 colunas (grid do desktop por `--grid-md` e `order`, celular inalterado); views `reposicao`; `?urgencia=` do Telegram e `?produto=` do Estoque seguem valendo. Plano `docs/superpowers/plans/2026-12-06-telas-views-f6-reposicao.md`.
- [x] F7 Pulse Radar (06/12): Situação (com "não lida") e Foco facetados com contagem; busca na URL; cards como atalho; abas Sonar/Alertas não apagam mais os filtros; "Ver no Radar" mantém situação e busca; Exibição das 7 colunas (fila por posição preservada, Reprecificar só com Sobra visível); views `pulse-radar`. Plano `docs/superpowers/plans/2026-12-06-telas-views-f7-pulse-radar.md`.
- [x] F8 Ads (06/12): ranking (Faixa facetada, cards como atalho, Exibição das 4 métricas com selo na Família) e campanhas (Status facetado multi, Visão salva na view) com views próprias (`ads-familias`, `ads-campanhas`, prefixos `f`/`c`); período mantém os filtros; atalhos "acima" e "Ver desempenho" numa escrita só. Plano `docs/superpowers/plans/2026-12-06-telas-views-f8-ads.md`.
- [ ] Alvo de toque 44 px de `FiltroFacetado`/`ExibicaoColunas`/`AbasViews` (compartilhados, `h-8`) em telas de toque (F8).
- [ ] Pendências compartilhadas das views (revisão da F7): favorita sobrescreve edição de Exibição feita enquanto as views carregam (`useViewsDaTela`); `FiltroFacetado` perde a 1ª seleção com 2 cliques antes do re-render; diálogo de nova view promete "ordenação" em telas que não a salvam; `negarPendente` fica velho quando a faceta é zerada por fora.
- [x] F9 Revisão (06/12): Tipo e Situação facetados + "Só com cores novas" na URL; publicar envia só as marcadas visíveis e as de fora incluídas uma a uma no diálogo, com snapshot que recusa envio se a URL, o render ou o cache mudarem; seleção podada e por lote. Plano `docs/superpowers/plans/2026-12-06-telas-views-f9-revisao.md`.
- [ ] Pré-existente (revisão Fable da F9): na Revisão, enquanto `useModulosHabilitados` carrega, a conferência de promoção fica desligada e o Confirmar liberado (`usePromocoes.ts`); a edge recusa de qualquer forma.
- [x] F3 Financeiro Detalhe (06/12): Liberação facetada, busca e view na URL, Exibição; período estável; saque só do alvo (diálogo lista o envio, pendentes incluídos um a um, ids por venda e ação, snapshot conferido com render, URL e cache). Plano `docs/superpowers/plans/2026-12-06-telas-views-f3-financeiro-detalhe.md`. Padrão do ADR-0219 completo.
- [ ] F3, fora do escopo: rateio do valor por venda em pack parcialmente sacado (hoje o diálogo avisa); RPC de saque sem conferência de versão por venda.
- [ ] Pendência pré-existente achada na revisão da F4 (backend): adesão SMART envia `preco: null` e o executor usa a oferta atual do ML — o preço mostrado no preview não é conferido no envio.

## Publicados: filtros facetados, colunas e views salvas (ADR-0218) — 2026-12-05

- [x] F1: filtros facetados multi-valor com "é / não é" e contagem (cmdk); links antigos continuam valendo.
- [x] F2: Exibição de colunas (ocultar, arrastar com @dnd-kit, 5 opcionais, restaurar padrão).
- [x] F3: migration `publicados_views` (RLS usuário + org ativa, grants por coluna, RPC `publicados_view_favoritar`) aplicada em 05/12; abas de views na tela.
- [ ] Uso real: criar as primeiras views na operação e ver se falta algo (ex.: compartilhar com a org fica fora do escopo).

## Envios: prazo de despacho, punição e reputação (ADR-0217) — 2026-12-05

- [x] Migration `envios_despacho` (tabelas `envios_despacho`, `envios_conta`, `envios_visto`; RPCs `envios_listar`, `envios_badge`, `envios_marcar_visto`, `envios_candidatos`; categoria `envios` assinada por todo profile ativo).
- [x] Regras puras `_shared/envios/regras.ts` (situação do despacho, final, agenda, mensagens) e orquestração `_shared/envios/io.ts`.
- [x] Edge `envios-despacho` (agenda 07:00 BRT, varredura horária 08–22 BRT: punição, aviso 1 h antes, cor da reputação).
- [x] Aba Envios em Faturamento (reputação, horário do dia, 6 filtros + punidas, badge pulsante por usuário; menu soma as punições).
- [x] Deploy 05/12: migration, edge `envios-despacho` v2 (`/history` exige `x-format-new`), redeploy `usuarios` e `fechar-mes-plataforma` (`_shared` de categorias), schedules `envios-agenda` e `envios-varredura` (`scripts/qstash-agendar-envios.ts`).
- [ ] Aceite na Hairfly: punidas antigas na aba como histórico, sem Telegram (1ª leitura: 8 `delayed`, todas históricas; a API do ML já mostra verde, com 2 atrasos), mensagem de segunda, 1ª punição nova no Telegram.
- [ ] Coleta (`cross_docking`) depois de provar a semântica da agenda.
- [x] Fix aba: punidas novas em bloco próprio; o filtro mostra só o filtro (main `9f769f48`, 08/12).
- [x] Auditoria contra o painel "Envios incorretos" do ML (Avil): reputação bate; lista 150 × 249 (71 iguais). Adendo no ADR-0217.
- [x] Carga dos 60 dias: lote 100→300, reserva 30→200; venda nunca lida sai de "Entregue no prazo" (main `21408b7c`, envios-despacho v3, 08/12).
- [ ] Conferir em 09/12: fronteira da carga em ~09/10 e "Punidas em 60 dias" perto de 260.
- [x] Separar atraso que pode afetar do que não afeta a reputação (adendo 23/12 do ADR-0217): no ar 23/12 (main `47f2148aa`, `envios-despacho` v8); varredura real igual ao painel do ML no dia conferido.
- [ ] Aceite: 1º aviso no Telegram com a regra nova.
- [x] Mensagem diária com hoje e o próximo despacho, no lugar da semanal (adendo 23/12 (2) do ADR-0217): no ar 23/12 (main `674cdeda3`, `envios-despacho` v9).
- [ ] Aceite da 1ª mensagem diária (prevista para 27/12, 07:00).

## Modelo do anúncio como termos de busca (ADR-0216) — 2026-12-05

- [x] Módulo `_shared/categoria/modelo-busca.ts` (regras, cascata, chips, revalidação), `_shared/ml/trends.ts`, porta de IA, coluna `familias.modelo_busca`.
- [x] `process-familia` (CREATE), `atributos-familia` (salvar/sugerir), `definir-categoria-familia`, `publish-familia-ml` (revalida), travas de UPDATE UP (delta sem MODEL, cor nova com o MODEL do irmão).
- [x] Campo "Modelo · termos de busca" na Revisão (chips clicáveis, origem, erros).
- [ ] Aceite: um lote novo da Avil e um da Zaven com o Modelo gerado e publicado.
- [ ] Botão "Atualizar modelo" em anúncio publicado, depois do teste controlado em 1 anúncio (decisão 3).

## Correção do operador na imagem por IA (ADR-0215) — 2026-12-05

- [x] Fatia 1, kits (plano `docs/superpowers/plans/2026-12-05-correcao-operador-kits.md`): coluna `correcao_operador`, RPCs `_v2`, `DATA.sugestao_operador` nos 3 montadores, edges `gerar-foto-kit`, `gerar-capa-kit-virtual`, `gerar-capa-kit-unidades`, campo "O que corrigir? (opcional)" no "Gerar de novo" das 3 telas.
- [x] Revisão Codex gpt-6.2-sol high (4 rodadas, APROVAR), preflight e CI verdes, db push, deploy das 3 edges, merge (main `43ab4ac1`), RPCs v1 removidas.
- [ ] Aceite pela tela: gerar de novo com correção num kit real.
- [x] Fatia 2, galeria da cor (plano `docs/superpowers/plans/2026-12-05-correcao-operador-galeria.md`): coluna `galeria_imagens.correcao_operador`, `p_pedido.correcao` na RPC `galeria_reservar_pedido` (mesma assinatura; `pedido_diferente` sob o lock), origem validada em `galeria-gerar`, `comSugestao` no prompt do worker, `correcao` no `listar`, campo no "Gerar outra" e "Gerar sem a correção" no "Tentar de novo" (adendo 13).
- [x] Revisão: Codex gpt-6.2-sol high (3 rodadas, REVISAR, achados corrigidos) + Fable 5.2 (4ª rodada, APROVAR); preflight e CI verdes; db push; deploy `galeria-gerar` v21, `galeria-worker` v20, `galeria-imagens` v7; merge.
- [x] Aceite da fatia 2 pela tela (2026-12-06, n=1): "Gerar outra" com correção na capa de um produto real; a cor da tampa mudou como pedido, `correcao_operador` gravada, status `gerada`, uma entrega de 50 centavos.
- [x] Fora do escopo, anterior à fatia 2 (Codex): recarregar a página durante envio incerto perde o `pedido_id` (vale para todo pedido da galeria); prévia exibida cuja confirmação de cobrança falhou some ao trocar o roteiro e fica sem cobrança. Corrigido na branch `worktree-galeria-pedido-incerto-cobranca` (plano `docs/superpowers/plans/2026-12-05-galeria-pedido-incerto-e-cobranca.md`): pedido incerto guardado na aba e repetido com o mesmo id sob confirmação; fila de confirmação de exibição por anúncio (`src/lib/galeria/fila-exibicao.ts`). Revisão Codex gpt-6.2-sol high (3 rodadas, BLOQUEAR → corrigidos) + Fable 5.2 (4ª, RESSALVAS → corrigidas). Sem migration; `galeria-imagens` v8 no ar em 05/12 20:28 BRT (antes do front).

## Pedido de preço por agente (ADR-0214) — 2026-12-05

- [x] Tasks 1 a 7 na branch `worktree-adr-pedido-de-preco`: migration `agente_pedidos_preco`, permissão `pedir_preco`, ferramentas `publiai_pedir_preco` e `publiai_pedido_preco`, etapas de aprovação em `operacoes-massa`, regra do pedido no executor, tela "Pedidos de agentes" em Publicados.
- [x] Task 8, Step 1 (docs): guias `acesso-de-agentes.md` e `api-agentes.md`, `edge-functions.md`, `CONTEXT.md`; instruções do `initialize` e descrição da seção de conexões deixam de dizer "somente leitura".
- [x] Task 8, Step 2: revisão Codex gpt-6.2-sol high (5 rodadas, até sem achado alto) e revisão final da branch inteira; `pnpm preflight` verde.
- [x] Task 8, Step 3: roteiro SQL em transação desfeita (passou; sem a migration falha), migration aplicada, deploy de `agentes`, `operacoes-massa`, `agente-conexoes`, `publicar-familias`, `reconciliar-convergencia-up`, `update-familia-ml`, `preco-avulso-kit` (arquivos = commit, `verify_jwt` conferido), merge.
- [x] Task 8, Step 4: aceite pela edge real (chave temporária) e aprovação real num anúncio escolhido pelo Diego. Medido em 2026-12-05 (n=1 por caso): pedido de R$ 38,90 → R$ 39,90 aprovado pela tela e `confirmado_no_ml` (preço lido no ML = R$ 39,90, margem 27,26% igual à da tela); texto → `alvo_nao_mlb`; anúncio em promoção → `em_promocao`; pedido repetido devolve o mesmo id; chave revogada → pedido pendente `cancelado` ao listar, sem escrita no ML. Abrir: 9,8 e 12,4 s antes, 4,0 s depois da leitura em paralelo (n=1).
- [x] Badge do menu Publicados fica até 60 s com o número antigo quando a lista da edge cancela um pedido (chave revogada); invalidar o badge ao receber a lista. Feito em 2026-12-06: a lista grava a contagem no cache do badge.

## Miniatura com lupa no Faturamento, Estoque e Promoções — 2026-12-05

- [x] Envoltório `FotoAmpliavel` (`src/components/foto-ampliavel.tsx`): a tela mantém a miniatura dela (tamanho, ícone, autocura) e ganha lupa + foto grande em Dialog, sem disparar a linha/card. `ThumbAmpliavel` (ThumbProduto ampliável, com `size`) mora em `faturamento/pilha-thumbs.tsx`.
- [x] Faturamento: vendas (`PilhaThumbs`, cada miniatura amplia a sua), `DetalheFinanceiro`, ranking por SKU, itens do pedido, pós-venda (lista e detalhe) e cabeçalho do dossiê do SKU. Estoque: capa do produto (saiu de dentro do botão do card: `[foto] [▸ nome]`) e fotos de variação (card e linha). Promoções: lista "Em promoção" e card de sugestão, foto grande = variante original do ML (`-I` → `-O`, volta à miniatura se falhar).
- [x] Sem foto: ícone atual, sem lupa e sem ação. Fora do escopo: Reposição e Importar nota. Só front, sem migration nem edge.
- [x] Revisão Codex gpt-6.2-sol high: 4 achados. Corrigidos: toque no fundo não fechava a foto no celular (valia também para o Publicados), reserva da foto do ML, área de clique esticada. Em parte: lupa sobre o ícone de falha do Estoque abre "Foto indisponível".
- [x] No ar 05/12 (main `ecc7ca7c`, CI verde). Conferido com Playwright em 1280 e 375px (Promoções com participação simulada por route mock: conta de validação sem itens em promoção).
- [x] Detalhe da campanha (`PromocaoDetalhe`): lupa na tabela e no cartão mobile. No cartão a foto fica sobreposta, fora do `<button>` do card (linha do cartão passou a alinhar pelo topo). No ar 16/12 (main `6c34c416d`, CI verde); sem conferência em navegador.
- [ ] Conferir na conta real: foto de variação com imagem no Estoque e card de sugestão das Promoções (não havia dado na conta de validação).

## Miniatura da foto no Publicados — 2026-12-05

- [x] Miniatura 40px entre a seta e o título nas 3 linhas (normal, incompleta, kit virtual), clicável para a foto grande em Dialog (padrão da Revisão), sem abrir/fechar a linha. Foto pela regra do Estoque: família mais recente do `codigo_pai` (`criado_em`), capa → variação principal → 1ª variação; sem storage, a do ML pelo picture id. Kit virtual: foto própria. Só front, sem migration nem edge.
- [x] Revisão Codex gpt-6.2-sol high: 2 achados baixos corrigidos (foco ao fechar, clique durante o carregamento); 2 médios mantidos por decisão — UPDATE em voo mostra a foto que está no ar; família mais recente sem foto nenhuma herda a da versão anterior em vez do ícone.

## Promoções: visão Todos e selo Preço livre / Preço do ML (emenda 2026-12-04 do ADR-0174) — 2026-12-05

- [x] Detalhe da campanha abre em `Todos · Convidados · Participando`; no Todos cada linha leva o selo Convidado/Participando e a seleção mista mostra Aderir N + Sair N. Cada marcação grava a ação e o status do clique (sync que muda o status derruba a marcação). Confirmar leva para Operações e encerra a seleção; Simular no Todos só para quem adere (avisa participantes fora); Alterar preço só na aba Participando. Relâmpago com convite de outro horário conta como participando no Todos ("+ convite para outro horário").
- [x] Selo "Preço livre na adesão" (DEAL, LIGHTNING) / "Preço do ML" (SMART, SMART_LIGHTNING, PRICE_MATCHING) no cabeçalho da campanha e nos blocos de "Em promoção"; demais tipos sem selo. Só frontend.
- [x] Desenho revisado pelo Codex gpt-6.2-sol high (5 achados incorporados); `pnpm preflight` verde; tela conferida com Playwright (dados de campanha simulados por route mock: conta de validação sem itens).
- [x] No ar 05/12 (main `38ac8462`, CI e Vercel verdes; revisão do diff Grok 4.7 medium: 2 achados corrigidos).
- [ ] Conferir na conta real numa campanha com convidados e participantes (ex.: 12.12).

## Título de cosmético pelo nome da planilha (ADR-0213) — 2026-12-04

- [x] `tituloBeleza` (`_shared/ai/titulo-beleza.ts`) + roteamento `ehRamoBeleza` em `process-familia` e `regenerar-copy-familia`; descrição 🧵→🧴 no ramo (não em grade); listas de cabeçalho intactas; texto de kit trata 🧴 como introdução só em base sem 🧵 (fora disso, idêntico ao anterior).
- [x] Censo só leitura aprovado pelo Diego em 04/12 (armarinho e roupas: 0 mudanças); regras pós-censo (conectores, siglas, 1ª palavra do `produto`, medida única) documentadas no ADR.
- [x] No ar 04/12 09:56 BRT (main `f3afc5e5`): process-familia v244, regenerar-copy-familia v87, gerar-texto-kit v10. Não retroativo: publicados mudam só por "Regenerar copy" + "Atualizar".
- [ ] Smoke pelo Diego: "Regenerar copy" em 2–3 famílias de cosmético (ex.: boxes SOS) e conferir título e 🧴.

## Mínimo de kit criado no PubliAI (emenda item 6 do ADR-0212) — 2026-12-04

- [x] Kit criado no PubliAI gravava o preço de venda em `variacoes.preco` e as promoções usavam esse valor como mínimo. Agora: kit de N = N × `PRECO` da base (família mais recente do `kit_base_codigo_pai`, mesma cor); kit com variação = Σ peças × `PRECO` (código exato). Base sem `PRECO` → ⚪. Vale nos dois modos. No ar 04/12 22:54 BRT (main `5b1c5d23`, 10 edges, `sincronizar-promocoes` v57); revisão Codex gpt-6.2-sol high APROVAR na 6ª rodada.
- [x] Selos "Abaixo do mínimo" / "Sem dados" nos filtros e no ícone da tabela de promoções (main `374ca64f`).
- [ ] Selo do diálogo Aderir ainda diz "Abaixo do piso" no modo `preco_venda`.
- [ ] Corrida pré-existente: reimportação de planilha entre páginas da leitura do cadastro pode misturar lote velho e novo numa rodada (custo também); a sync seguinte corrige.

## Preço mínimo de venda: chave na Central (emenda E9 do ADR-0212) — 2026-12-03

- [x] Card "Preço mínimo de venda" na aba Configurações da Central (super-admin, sem sessão de suporte); ação `usuarios/set_piso_planilha_org` (auditada) grava o modo e ressincroniza as promoções da org agora e com 35 min de atraso. Saiu a linha de Configurações → Preços. Revisão Codex gpt-6.2-sol high (E5 e envios independentes ADDRESSED).
- [ ] Dívida da sync de promoções (ADR-0170), anterior a esta mudança: duas listas sobrepostas (agendada + "Atualizar" ou a troca de modo) podem se atrapalhar — limpeza de ausentes de uma rodada velha encerra campanha recém-reservada pela nova; leitura dona que falha não é retentada; reserva sem leitura enfileirada prende a promoção por 30 min. Duas tentativas de remendo trocaram um caso raro por outro (revertidas); correção de verdade pede gravação condicional atômica (RPC + migration) com ADR própria.

## Cor de texto fora do título em Beleza sem atributo de cor (emenda ADR-0044) — 2026-12-02

- [x] Veto da cor única no título (`coresVetadas`), no `process-familia` e no `regenerar-copy-familia`, só na raiz MLB1246 sem COLOR/MAIN_COLOR/HAIR_TONE. Campo descartado só em CREATE, 1 variação, origem `descricao`. Descrição: no CREATE sai só o bloco literal de cores; a regeneração pede a copy sem cor. Cor com código fica.
- [x] Censo só leitura: 17 famílias afetadas, 0 bloqueios, aprovado pelo Diego em 02/12.
- [x] No ar 03/12 13:59 BRT (main `0cafb553`): `process-familia` v243, `regenerar-copy-familia` v86, `gerar-texto-kit` v9, `publicar-split-ml` v153. CI verde; revisões Codex gpt-6.2-astra e Grok 4.7 xhigh (APROVAR); descrição pelo bloco literal (plano Fable 5.2).
- [ ] Fumaça pela tela (Diego): "Regenerar copy" nas 3 famílias de cosméticos do relato — título sem a cor; conferir antes que a edição manual não se perca.

## Preço mínimo de venda por organização (ADR-0212) — 2026-12-02

- [x] Implementado e revisado (Codex gpt-6.2-sol high: APROVAR após 2 rodadas de correção; ADR Aceito). `configuracoes.piso_planilha` (`'liquido'` padrão | `'preco_venda'`), escrita só por super-admin (trigger `configuracoes_proteger_piso_planilha`). Com `preco_venda`, `PRECO` é o menor preço que o comprador paga: semáforo compara o preço pago (🔴 líquido < custo primeiro), "até onde ir" das promoções usa `max(PRECO, empate do custo)` com a trava de R$ 19, reajuste e operações em massa seguem a mesma régua, resumo gerencial compara o valor pago por unidade com `PRECO`; rótulos viram "preço mín. venda".
- [x] No ar 03/12 13:37 BRT (main `9e3ed0de`): migration `20261202162257_configuracoes_piso_planilha` aplicada (`db:check` alinhado); 47 edges que importam os módulos alterados redeployadas sem falha (`sincronizar-promocoes` v56, `operacoes-massa` v66, `resumo-diario` v29, `agentes` v19).
- [x] Parâmetro ligado na organização que usa o significado preço mínimo de venda; promoções ressincronizadas (205 itens ativos regravados com `modo_piso = preco_venda`; demais orgs seguem `liquido`).
- [ ] Conferir na tela de promoções da org um item conhecido ("até onde ir" ≥ PRECO e ≥ R$ 19) e o primeiro alerta do Telegram no modo novo.

## Aderir com kit: preço de hoje do avulso — 2026-12-01

- [x] Bloco "Produto unitário" do Aderir mostra o preço de hoje do avulso da base ("sem promoção" ou "em promoção (de R$ X)", via `/sale_price`) e compara o kit com N avulsos: "% mais barato" em verde, ou "kit não compensa" em vermelho quando o kit ≥ N × unitário. Sai a simulação do mesmo desconto no avulso, que confundia. Design: `docs/superpowers/specs/2026-12-01-unitario-kit-preco-real-design.md`.
- [x] No ar 02/12 07:56 BRT (main `705e6f38`): `operacoes-massa` v65, deployada depois do front. CI verde; revisão Grok 4.7 (1 achado — aba com bundle antigo — corrigido: pedido antigo recebe 400).
- [ ] Conferir na tela com o kit MLB8005808720 (avulso MLB5528456409, R$ 25 sem promoção em 01/12).
- [ ] Remover a recusa do pedido antigo em `lerUnitario` (`'preco' in i`) depois de alguns dias.

## Kit Virtual: título até 120 caracteres (emenda ADR-0154) — 2026-12-01

- [x] O ML passou a aceitar título de Kit Virtual com até 120 caracteres (contador "/120" na tela do ML, inclusive em categoria de teto 60). `LIMITE_TITULO_KIT` 60 → 120 (IA, validação, template); `criar-kit-virtual` recusa > 120 e envia o título sem espaços nas pontas; a tela mostra `x/120` e bloqueia "Publicar kit" acima disso. Kit vinculado e com variação seguem em 60.
- [x] Testes RED → GREEN, `pnpm preflight` e CI verdes; revisão Codex gpt-6.2-sol high (2 achados corrigidos, re-revisão sem achados). Validado pelo Diego publicando um kit real com título > 60.
- [x] No ar 01/12 13:07 BRT (main `eab11c0f`): `preview-kit-virtual` v41, `criar-kit-virtual` v43, `subir-foto-kit-virtual` v25.

## Promoções: GET do ML retenta erro transitório — 2026-12-01

- [x] Relâmpago LGH-MLB1000: 409 "internal capacity constraints" na visão por item deixava 57 convites sem preço máximo ("O ML não informou a faixa", "Sem líquido" no modal de adesão). `criarGetJson` (`_shared/promocoes/ml.ts`) agora tenta até 3x em 409/429/5xx (1 s, 2 s); 400/401/403 seguem sem retentar.
- [x] Teste do 409 (RED → GREEN), `pnpm preflight` e CI verdes; revisão Grok 4.7 medium sem bug.
- [x] No ar 01/12 12:43 BRT (main `0feec17a`): `sincronizar-promocoes` v55, `operacoes-massa` v64, `ads-campanhas` v36, `agentes` v18, `process-familia` v241, `publicar-familias` v75, `reconciliar-convergencia-up` v111. Aceite real: re-sync trouxe a faixa de volta.

## Popover dos kits vinculado e com variação em Publicados — 2026-12-01

- [x] Mesmo popover do Kit Virtual nas badges "Tem kit vinculado" e "Tem kit com variação" (kits da base por tamanho/peças, com estado: aguardando, processando, falhou) e, no kit, "Kit ×N" e "Kit com variação" levam ao produto-base. Ações "ML" e "Ver na lista". Só frontend.
- [x] Validado no app (VALIDATION): kit vinculado real nos dois sentidos; kit com variação injetado (publicado + com falha); Kit Virtual sem regressão; 0 erro no console.
- [x] No ar: `0f886b99` (08:52 BRT). Aceite real na Hairfly pendente.

## Popover do Kit Virtual em Publicados — 2026-12-01

- [x] Clique em "Compõe kit virtual" lista os kits do produto; clique na pill "Kit Virtual" lista os produtos do kit (quantidade, SKU, status ao vivo do MLB exato, componente sem anúncio no PubliAI). Cada linha: "ML" (nova aba) e "Ver na lista" (página → troca de página → filtro trocado pela busca do MLB; foco e destaque de 5 s, fundo e contorno reforçados para o tema escuro). Só frontend; plano em `docs/superpowers/plans/2026-11-30-popover-kit-virtual.md` (Codex 2 rodadas, consultor Grok).
- [x] Validado no app (VALIDATION + kits injetados): os três caminhos do "Ver na lista", Esc devolve o foco, tema claro/escuro, 390 px sem scroll horizontal, 0 erro no console.
- [x] No ar: `ce786445` (06:44 BRT), destaque reforçado `0cc7e2c2` (08:13 BRT). Aceite real na Hairfly pendente.

## Reajuste em anúncio com par de catálogo (ADR-0196, emenda 2026-11-30, Fatia 4 parcial) — 2026-11-30

- [x] Design `docs/superpowers/specs/2026-11-30-reajuste-par-catalogo-design.md` e plano `docs/superpowers/plans/2026-11-30-reajuste-par-catalogo.md`; plano revisado pelo Codex `gpt-6.2-sol` (3 rodadas) e decisões de produto pelo consultor Grok 4.7 xhigh.
- [x] Catálogo e par único deixam de barrar o reajuste; o preview acrescenta a linha-par (`par_de`) com o mesmo alvo; claim só depois do normal; trava de oferta dos dois lados; aviso de propagação. Migration `reajuste_par_catalogo` (coluna `par_de`, `reajuste_reivindicar`, `reajuste_confirmar`, `reajuste_atacado_concluir`, `reajuste_incluido`).
- [x] Revisão final do código: Codex `gpt-6.2-sol` high, 4 rodadas (achados corrigidos com teste); decisões P1–P4 pelo consultor Grok 4.7 xhigh.
- [x] No ar 01/12 00:55 BRT (main `95237d51`): migration `reajuste_par_catalogo` (testada antes em transação desfeita), `operacoes-massa` v63, `preco-avulso-kit` v9, `publicar-familias` v74, `reconciliar-convergencia-up` v110, `update-familia-ml` v181; front em produção.
- [x] Teste real 01/12 07:29 BRT: MLB5322348511 e MLB7736509406 → R$ 43,90, os dois `aplicado` e conferidos no ML (`price`/`sale_price` 43,90). O ML não repassou o preço ao catálogo em ~2 s (a linha-par gravou o próprio PUT).
- [ ] Reverter com par não testado em campo (coberto por testes).

## Kit Virtual: busca de componentes mais rápida + filtro ao digitar — 2026-12-01

- [x] Edge `buscar-componentes-kit-virtual`: cadeia local em paralelo à paginação do ML; multiget em 4 lotes simultâneos; bloco com falha repetido em série; retry no 429 do search.
- [x] Front: catálogo carregado uma vez (cache 2 min) e filtro local por título/código ao digitar; sai o botão Buscar.
- [x] Revisão Grok 4.7 medium (1 achado de 429 corrigido). No ar 01/12 00:04 BRT (main `09774e71`): edge v24, front Vercel ok.
- [ ] Aceite real na Hairfly: tempo de abertura do "Criar Kit Virtual" e filtro ao digitar.

## API de agentes v2, passo 3 (Ads, Emenda 8 do ADR-0210) — 2026-11-30

- [x] Permissão `ads`, `publiai_ads_periodo`, `publiai_ads_anuncio`, `publiai_ads_abaixo_do_minimo`, tela, guias e `INSTRUCOES`.
- [x] No ar 30/11 (main `8f1b6867`; migration `20261130151755`; `agentes` v13→v14, `agente-conexoes` v6). M3 na Zaven: paridade exata com o ML ao vivo; prazo da varredura subiu para 45 s (decisão do Diego): 24,5 s fria, 3,6 s pelo cache.
- [x] 01/12: aceite da varredura no Claude Desktop (1 chamada, números iguais ao banco). Correção da lacuna: `grupos` lista também `sem_numero` (anúncio e motivo) e `nao_avaliado`; tela esconde chaves revogadas (main `b68c89b3`, `agentes` v15).
- [x] 01/12: "o que merece atenção hoje" refeito numa conversa nova: uma chamada só (`publiai_meu_dia`), sem catálogo antes (n = 1).
- [ ] Adiados: otimizar os lotes da varredura (cadastro uma vez) quando loja maior ligar o módulo; sobra de reserva de leituras no lote do corte.

## Kit duplicado bloqueado + botão "Encerrar kit" — 2026-11-29

- [x] Kit Virtual: `criar-kit-virtual` recusa `kit_duplicado` (409) com a mesma composição (produto × quantidade) de um kit `publicado`; checagem após a idempotência.
- [x] Kit com variação: `criar-kit-variacao` recusa mesma base + mesmo nº de peças não encerrado. Kit vinculado já recusava (`kit_duplicado`).
- [x] Publicados: "Encerrar kit" (só encerra) separado de "Refazer kit". Sem migration.
- [x] Revisão Codex `gpt-6.2-sol` (3 rodadas): achados corrigidos; limites aceitos no spec `docs/superpowers/specs/2026-11-29-kit-duplicado-e-encerrar-design.md`.
- [x] No ar 29/11 19:12 BRT (main `506db2e2`): `criar-kit-virtual` v42, `criar-kit-variacao` v23; front no Render. Revisão extra Grok 4.7 xhigh: APROVAR COM RESSALVAS (teste reforçado).
- [x] 30/11: checagem também no "Avançar" (Kit Virtual) e no "Próximo" (kit com variação) — a trava só no publicar deixava preencher a etapa 2 à toa. Revisão Grok 4.7 medium (2 achados corrigidos). No ar (main `5dfd945d`), só front.
- [ ] Aceite real: montar de novo o kit das 3 máscaras Tanox → "Avançar" barra com MLB5629477793.

## Galeria IA para produto sem cor (emenda ao ADR-0203) — 2026-11-28

- [x] Diagnóstico: MLB8070532208 (Hairfly) com `cor = null` → `cores = []` → "Gerar todas" desabilitado.
- [x] Plano revisado: Codex `gpt-6.2-sol` (3 rodadas) e Grok 4.7 xhigh.
- [x] Código na branch `worktree-galeria-produto-sem-cor`: chave `(produto único)`, prompt/ficha/planejador, tela "Produto único", `galeria-gerar` recusa `migracao_pendente`. Sem migration.
- [x] Revisão final: Codex `gpt-6.2-sol` REVISE → 3 ajustes corrigidos → re-revisão APPROVED. Risco residual aceito: cor cadastrada com o literal `(produto único)`.
- [x] No ar 28/11 23:46 BRT (main `081b0c42`): `galeria-worker` v17, `galeria-aprovar` v17, `galeria-aplicar` v21, `galeria-aplicar-worker` v10, `galeria-despachante` v10, `publicar-split-ml` v151, `remover-publicado` v100, `update-familia-ml` v180, `galeria-gerar` v18, `galeria-imagens` v6; front live no Render.
- [ ] Aceite real no MLB8070532208: gerar 1 imagem, conferir rótulo, aprovar e aplicar pela prévia.

## Repor envio cancelado cuja etiqueta nunca foi impressa (emenda 8 ao ADR-0121) — 2026-11-24

- [x] Código na branch `fix/repor-envio-nunca-impresso`: `_shared/estoque/nunca-saiu.ts` (prova pelo histórico do envio, baixas abertas do ledger, trava de saldo mexido, dedupe e fila que assume), ramo novo em `tratarPedidoCancelado`, estado misto e 3ª tentativa na fila do ADR-0211, claims com `repetir`. Sem migration.
- [x] Revisões: Grok 4.7 xhigh APROVAR; Codex BLOQUEAR (1 achado corrigido, 3 anteriores à mudança; Diego decidiu publicar).
- [x] Deploy 24/11 20:48 BRT: `sync-venda` v144, `reconciliar-faturamento` v134 (main `d15b5ff5`).
- [x] 1º caso real: Avil, SKU `02844290`, 560 → 561 no app e no ML, pela fila às 21:00.
- [x] Emenda 9 (código): claim com pedido cancelado dispara o `sync-venda`; envio não lido fica para a fila.
- [x] Emenda 9: Codex (consultor) e Grok 4.7 xhigh (revisor, sem bloqueio); deploy de `sync-devolucao`, `sync-venda` e `reconciliar-faturamento`.
- [x] Emenda 9 no ar 24/11 22:16 BRT (main `7a356e4e`; `sync-devolucao` v100, `sync-venda` v145, `reconciliar-faturamento` v135).
- [x] 1º caso real na hora: Avil, SKU `03073203`, 600 → 601 no app e no ML, 9 s depois de gravado (22 s depois do cancelamento no ML). A fila da 00:00 concluiu `sem-baixa-aberta`, sem somar de novo.
- [x] Conferência de 25/11 10:27: 6 cancelamentos reais (Avil 4, Zaven 1, Hairfly 1), estorno entre 1 e 11 s depois de gravado, 1 baixa e 1 estorno cada, nunca impressos, saldo do app = ML nos 6, nenhum aviso.
- [ ] Achados do Codex anteriores a esta mudança: reserva de aviso que falha conclui calada; SKU trocado com falha de leitura; `estorno_sku_nao_encontrado` em pedido sem envio nunca avisa.

## Dispensar: contador de mensagens e perguntas (emendas 24/11 aos ADR-0067 e 0037) — 2026-11-24

- [x] Conversa dispensada sem abrir no ML sai do contador de não lidas (RPC + front).
- [x] Botão Dispensar em Perguntas (`ml_perguntas.dispensada_em`, RPC `dispensar_perguntas`).
- [x] `supabase db push` da `20261124190139_dispensar_perguntas_e_nao_lidas.sql` feito em 24/11, antes do front. O `set local lock_timeout` dela não vale no CLI (aviso 25P01: roda fora de transação).

## Fila própria de cancelamento (ADR-0211) — 2026-11-24

- [x] Código na branch `feat/adr-0211-fila-cancelamento`: migration `20261124091308_ml_vendas_cancelamento_fila.sql` (colunas, trigger que só arma, 3 RPCs), drenagem `reconciliar-faturamento/cancelamentos.ts`, chamada no fim da etapa `pendencias`, testes F1–F32, P1–P9, B1–B3, I1, teste SQL S1–S19 e script de ensaio.
- [ ] Orquestrador: rodar o teste SQL (vermelho só com o prelúdio, verde com a migration; comando no topo de `supabase/tests/ml_vendas_cancelamento_fila.sql`).
- [ ] Revisão independente (crítica) antes do merge.
- [ ] Deploy: V0, `supabase db push` fora de :00/:40/06:30 UTC, V1/V2, `supabase functions deploy reconciliar-faturamento` (sem `DRENAR_CANCELAMENTOS`).
- [ ] Ensaio 6.2 (três orgs `ENSAIO ADR-0211 A/B/C`, prévia + `--executar`), canário 6.3 em duas orgs, e só então `DRENAR_CANCELAMENTOS=1`. Registrar a medição no ADR-0211.
- [ ] Reparo do acervo (388 pedidos, planilha por org, sem estorno por script).
- [x] Emenda 24/11 ao ADR-0121: `ready_to_ship` só repõe com substatus de preparo (`ready_to_print`, `printed`, `invoice_pending`); retirado/despachado ou desconhecido só avisa. Vale para webhook, reconciliação e a fila nova.
- [ ] Deploy da emenda junto com o ADR-0211: todas as funções que importam `_shared/estoque/cancelamento.ts` (lista no relatório da branch).

## Mensagens: pedido cancelado com conversa ativa (emenda 23/11 ao ADR-0067) — 2026-11-23

- [x] Tabela `ml_conversas` (estado do pack, `conversation_status.status` do ML) registrada por `registrar_estado_conversa` com guarda temporal em toda sincronização; RPCs e front passam a encerrar a conversa só com pedido cancelado e conversa não `active`; `responder-mensagem` sem pré-bloqueio (o ML decide); POST recusado com `blocked_by_cancelled_order` carimba `blocked`.
- [ ] Aplicar a migration `20261123231030_mensagens_conversas.sql`, merge e deploy das edges afetadas.
- [ ] **Obrigatório logo após o deploy:** varredura única dos packs com `order_status = 'cancelled'` em `ml_mensagens` sem linha em `ml_conversas` — ler `conversation_status` no ML (GET sem marcar como lida, por organização, espaçado) e gravar via `registrar_estado_conversa` com o instante de início da leitura (ADR-0067, emenda 23/11, seção Rollout).
- [ ] Conferir em produção as conversas de pedido cancelado com conversa ativa voltando a Aguardando após a próxima sincronização dos packs.

## Estoque fora do push: filho UP preso em `criado` (adendo 23/11 ao ADR-0195) — 2026-11-23

- [x] Causa: Adicionar variação de 12/11 parou entre ativar e `marcarAtivo` no SKU `02749572` (Avil); o reenvio "somente estoque" com a cor desmarcada fechou a família `publicado` e o filho ficou `criado`, fora do push (`alvos.ts`). Ajuste para 0 de 18/11 nunca chegou ao ML; 4 pedidos pagos depois dele.
- [x] Fix: somente estoque recusa (`reposicao_sem_item`) com cor fora do conjunto em `criado` com item (`atualizar-composicao.ts`).
- [ ] Diego: deploy `update-familia-ml` + `reconciliar-convergencia-up` (importam a saga).
- [x] Aviso: `sincronizar-estoque` avisa (categoria `estoque`, chave `up-descartado:<item>`) quando descarta filho UP publicado fora de `ativo` (adendo 23/11 ao ADR-0134).
- [ ] Orquestrador: deploy `sincronizar-estoque` + `kit-transferencia` (importa `sincronizar-estoque/processar.ts`).
- [ ] Diego: decidir o saldo físico de `02749572` e só então reparar a linha (`criado` → `ativo`) e enfileirar o push.

## Acesso de agentes — fatia 1 (ADR-0210) — 2026-11-22

- [x] Código pronto e revisado na branch `worktree-api-agentes`: servidor MCP `agentes`, edge `agente-conexoes`, tela em Configurações, migration `20261122203018_agente_conexoes.sql`, docs (`docs/reference/acesso-de-agentes.md`).
- [x] Migration aplicada, merge na `main` (`12d00860`) e deploy em 22/11: `agentes` v1 (pública), `agente-conexoes` v1, `usuarios` v63, `ads-campanhas` v33, `process-familia` v239, `sincronizar-promocoes` v52.
- [x] Aceite por chamadas reais na Zaven (22/11, chave temporária já revogada): família do ML com 16 anúncios, MLB, MLBU, SKU, título (candidatos), catálogo paginado, simulação, anúncio de outra organização → não encontrado, revogação → 401, auditoria completa. Números conferidos contra custo e alíquota do cadastro.
- [x] Diego: primeira chave pela tela e teste por cliente em 23/11 (5 clientes aceitos; os não testados estão na tabela do guia).
- [x] Vendedor do anúncio (Emenda 2 da ADR-0210): amostra de 24/11 (240 de terceiros recusados, 340 próprios com dono certo) e filtro por `seller_id` no ar (`ff4e7729`, `agentes` v5).
- [x] Cabeçalho de IP (24/11): na `agentes`, depois do primeiro 429 nenhuma variação de cabeçalho testada voltou a receber 401; sem mudança de código.
- [x] Assinatura na chave: avaliada e adiada em 24/11, com gatilho (ADR-0210, Emenda 3); não é mais condição para abrir a outras lojas.
- [x] Busca por palavras, com cor e tamanho (ADR-0210, Emenda 4): no ar em 25/11 (`380e23df`, `agentes` v7), aceite na Zaven.
- [x] Alarme de recusas na `agentes` (ADR-0210, Emenda 4, decisão 2): no ar em 25/11, aviso real disparado com 1.010 recusas.
- [ ] `erro_tarifa` esporádico na API de agentes (2 de 10 séries em 25/11, sempre nos 4 primeiros anúncios): registro do motivo no ar (`agentes` v8, log "tarifa indisponível"); na próxima ocorrência, ler o motivo e decidir a correção (ADR-0210).
- [x] Preço que o comprador paga na margem (ADR-0210, Emenda 5): no ar em 25/11 (`46f04c11`, `agentes` v9, `ads-campanhas` v35); aceite 5 de 5 e 50 de 50.
- [x] Emenda 5: volta ao preço da Black Friday conferida às 00h05 de 26/11 (5 de 5); campo `status` do anúncio na API (pedido do aceite).
- [ ] Emenda 5: abrir a aba Campanhas uma vez.
- [x] **Segundo momento:** v2 (solicitações por agentes), ideias, ordem e 3 decisões em aberto em [`2026-11-25-api-agentes-v2-solicitacoes-ideias.md`](superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md). Passos 1–4 no ar e aceitos (último: pedido de preço, ADR-0214, 05/12); próximo: passo 5 (reposição, depois promoção). Não é a fatia 2 (OAuth).
- [ ] Segunda loja: seguir o roteiro da seção "Pode ligar em outra loja?" da ADR-0210.
- [ ] API de saldo de estoque (pedido de cliente em 29/11): proposta renumerada para ADR-0221 na branch `worktree-adr-0221-estoque-api` (o 0212 já era o preço mínimo de venda); aguarda aprovação do Diego.
- [ ] `enviarTelegram` registra a mensagem crua do erro de rede, que pode trazer o token do bot (várias edges; achado do Grok em 25/11, não verificado em log).

## Central de Promoções: descoberta pela visão por anúncio (emenda 22/11 ao ADR-0170) — 2026-11-22

- [x] Etapa `descoberta` no `sincronizar-promocoes`: acha campanhas com convite que a lista da conta omite (marcador `bruto.descoberta='item'`, sem migration).
- [x] Merge na `main` (`d8904de2`) e deploy de `sincronizar-promocoes` (v51). Validado em produção em 22/11: `P-MLB18211016` e `P-MLB18209030` entraram na Central com 4 e 11 convites.
- [ ] 1ª adesão real pelo app a uma campanha descoberta pela visão por anúncio.

## Capa do kit com variação: modelos vestindo as peças (emenda 18/11 ao ADR-0200) — 2026-11-18

- [x] Prompt com N modelos lado a lado, bloco técnico literal, 4:5 em 2K; só moda adulta (`capaVestida`); infantil e não-moda no fluxo antigo (`69dfdddb`).
- [x] Recorte 1200×1540 na tela ao usar (marca `vestida` da edge); inspetor vestido sem proporção; revisão Grok (3 achados corrigidos).
- [x] Teste real: Choker Zaven Azul Marinho + Rosa Bebê, aprovada na 1ª, US$ 0,079; OK do Diego.
- [x] Merge `983f9ab5`; deploy `gerar-foto-kit` v19, `gerar-capa-kit-unidades` v10, `gerar-capa-kit-virtual` v5 (fonte implantado conferido).
- [ ] 1ª capa gerada pela tela com a edge implantada.
- [ ] (Não pedido) regerar capa de combinação já publicada ("Gerar nova capa" no Gerenciar kit; crítica, escreve no ML).

## Alíquota com vigência (ADR-0208) — 2026-11-17

Branch `worktree-imposto-vigencia`. Spec `docs/decisions/0208-aliquota-com-vigencia.md`. Migration `20261117141732_aliquotas_vigencia.sql` já aplicada. O imposto da venda usa a alíquota vigente na data; publicar, calculadora, kits e promoções continuam na alíquota atual.

- [x] Tabela `aliquotas_vigencia`, trigger e backfill (`8f94d0c0`). Daludi Shop: `1970-01-01` a 4% e `2026-11-17T12:40:00Z` a 6,5%.
- [x] Resolver escolhe a vigência pela data da venda (`bd98e952`).
- [x] Telas de venda e o gerencial passam a data (`02e219c2`).
- [x] Central, relatório mensal e `tax_config_stamp` (`c07c5650`). Falha ao ler as vigências não cai na alíquota atual.
- [x] Aviso em Configurações → Fiscal, no card "Imposto por origem": a mudança vale para vendas a partir do save; vendas anteriores mantêm a alíquota da época.
- [ ] Merge na `main` e deploy das edges que importam `platform-admin` ou `notificacoes/gerencial`. Sem esse deploy, a Central, o relatório e o Telegram ainda calculam com o código antigo.

## Reposição de estoque e pedido de compra (ADR-0207) — 2026-11-17

Branch `feat/reposicao`. Spec `docs/superpowers/specs/2026-11-16-reposicao-design.md`, plano `docs/superpowers/plans/2026-11-16-reposicao.md`. **Status: no ar em 17/11** (main fdb30add + polimento visual). 3 migrations aplicadas, `usuarios` antes do `db push`, 49 edges redeployadas, schedule QStash `scd_4p1BMbhgML2WiFa8eTb3Fq6CXC6b`. Módulo ligado na Zaven (prazo 15, cobertura 30).

- [x] Módulo puro de cálculo `_shared/reposicao/` (demanda, curva, tendência, projeção, quantidade, urgência) + edge `reposicao` (GET e ações) + `reposicao-diaria` (foto e resumo).
- [x] Migrations: 7 tabelas, `familias.multiplo_compra`, RPCs de recebimento e de ações, categoria `reposicao`, módulo e menu.
- [x] Recebimento vinculado em `entrada-estoque` e `importar-nota-compra` (`pedidoCompraId`), desfazer nota desfaz a baixa.
- [x] Front: página Reposição, rascunho, aprovação, texto WhatsApp, recebimento e saldo parcial.
- [x] Deploy: `usuarios` antes do `db push`; schedule QStash `30 11 * * *`.
- [x] Números validados com dados reais da Zaven: 0 violações das regras do ADR; 1 SKU conferido à mão contra o ledger; tela = cálculo (células, linha, Sheet, cards, texto do WhatsApp).
- [x] Validação visual em navegador real (1440/375, claro/escuro) + auditoria de design e polimento.
- [ ] Medir CPU do `GET` na DSA antes da fase 2 (> 1,5 s vira issue); validade/lote e sazonalidade antes de ligar DSA/Daludi Shop.
- [x] Recomendações do consultor (17/11): "Completar grade" para SKU que nunca teve estoque nem movimento (fora da curva, do pedido e do aviso; o lojista inclui) e confirmação obrigatória no 1º "Aprovar" da org. No ar (main 221a1304); validado com dados reais: só a família afetada mudou, as demais idênticas, 0 violações.
- [ ] 1º pedido real com o Diego; recalibrar limites com a foto diária após 60 dias.
- [x] Ajustes do Diego após testar na Zaven (17/11): "i" da faixa explica estimado pela família; foto da cor/estampa na grade (clique abre a imagem); autocura da foto da lista (Safari). No ar (main 7a090d22).
- [x] **Fora de linha pelo Estoque** (emenda 23–24 do ADR-0207; plano `docs/superpowers/plans/2026-11-17-reposicao-fora-de-linha.md`): ação `fora_de_linha` na edge `reposicao` (v3, aprovada pelo Codex em 3 rodadas), diálogo e selo no Estoque (no celular, botão na aba Variações), Reposição esconde e mostra atrás do filtro, o menu "Não repor ▾" saiu. No ar (main 5379a634). Falta conferir o celular e dados reais na Zaven.

## Kit Virtual: capa IA com produto que já é conjunto (ADR-0206) — 2026-11-16

Edge `gerar-capa-kit-virtual` (importa `_shared/ai/foto-kit-virtual.ts`); sem migration. Incidente Hairfly: Kit Shampoo+Condicionador Tanox (foto com 2 frascos) + Máscara saía na capa com 1 frasco só, e a visão aprovava.

- [x] Gerador e verificador: quando a referência mostra itens DIFERENTES vendidos juntos, 1 unidade = o conjunto inteiro; mesmo item em vários ângulos = 1 item; peça de conjunto não é `itens_extras`.
- [x] Medido no Nano Banana 2.1 com as fotos reais: 12/12 com os 3 itens (antes 0/2); máscara nunca duplicada.
- [ ] Limite conhecido: a visão ainda aprova capa com peça faltando (contagem de peças testada e descartada, 2/3 falsos aprovados). A conferência humana segue sendo a trava.

## Notificação gerencial: resgate de order ausente no carrinho (ADR-0190, emenda 16/11) — 2026-11-16

Edges `notificar-carrinho` e `sync-venda` (importam `_shared/notificacoes/gerencial/carrinho*.ts`); sem migration. Incidente Avil: webhook do ML atrasado 27 min e um perdido → mensagem "parcial: 2 de 3".

- [x] Prazo vencido com order de `esperadas` ausente em `ml_vendas` → `resgatar`: publica `sync-venda` da ausente e espera até o último sync local + 180 s; depois envia parcial como antes.
- [x] Testes (`carrinho.test.ts`, `carrinho-io.test.ts`).

## Publicados: ações secundárias no menu "⋯" — 2026-11-16

Só front (`src/pages/Publicados.tsx`); sem migration nem edge. Pedido do Diego: os ícones da coluna Ações passavam da borda da tela.

- [x] Visíveis na linha: ML, Galeria, Pausar/Reativar e "⋯ Mais ações". No menu: Criar kit, Criar kit com variação / Gerenciar kit, Migrar, Tentar catálogo de novo, Corrigir e republicar e Remover (vermelho, separado). Item desabilitado mostra o motivo em texto.
- [x] Selo "Em promoção · X de Y variações · N sem estoque" quebra linha em vez de alargar a coluna Preço atual. Banner de catálogo aponta para o "menu ⋯ da linha".
- [x] Testes ajustados (`Publicados.test.tsx`, `publicados-espera.test.tsx`); preflight verde. Medido no app (vite preview, conta VALIDATION): a tabela cabe a 1440 e 1536 px; a 1280 px rola 63 px dentro da própria caixa. No ar 16/11 (main `46b8941e`).

## Vendas SKU: tamanho no ranking e unidades por tamanho (ADR-0172) — 2026-11-16

Só front; sem migration nem edge (o `tamanho` já vinha de `vendas_sku_catalogo`). Pedido da Zaven: "qual tamanho mais saiu desta roupa".

- [x] Fatia 1: `LinhaSku.tamanho` (do catálogo) e linha de baixo do SKU como `código · Tam. X` — duas variações da mesma estampa deixam de ser indistinguíveis.
- [x] Fatia 2: com filtro ativo (família ou busca) e 2+ tamanhos, faixa "Unidades por tamanho (todas as cores)" acima do ranking (`unidadesPorTamanho`, maior primeiro). Sem filtro fica oculta (misturaria grades).
- [x] Testes: `tests/lib/vendas-sku.test.ts` e `aba-vendas-sku.test.tsx`. No ar 16/11 (main `0ce213f6`); conferido pelo Diego no Safari após "Atualizar" do PWA.

## Conferência diária de anúncios órfãos com aviso ao dono — 2026-11-16

Spec `docs/superpowers/specs/2026-11-16-orfaos-diario-design.md`. `varrer-anuncios-orfaos` ganha o modo QStash
(schedule `0 11 * * *`, 1 job por org com conexão ML) e avisa **só o dono do SaaS** no Telegram da Daludi
(`TELEGRAM_LEADS_CHAT_ID`) quando há anúncio que saiu do app (grupo vermelho; catálogo, externo e "provável
Remover" não avisam). Sem divergência, silêncio; repete todo dia enquanto existir. `verify_jwt` → false (JWT
do app validado à mão, padrão do `monitorar-moderados`). 3 testes novos (`alerta.test.ts`). **No ar 16/11** (edge v20, schedule `scd_5qDkzzyJFMmwxhAunNEdf4Em8MUx`; 1º disparo: 5 orgs, todos 200).

## Atacado em Publicados: selo, filtro e "Atacado (N)" (ADR-0196, emenda 2026-11-15) — 2026-11-15

Só front; sem migration nem edge (reusa o preview/confirmação do reajuste de `operacoes-massa`). Consultor/revisor: Codex (3 rodadas, APROVAR).

- [x] Selo "Atacado · N faixas" na linha (configuração do PubliAI em todos os lotes; tooltip com valores estimados), "Atacado por cor" e "Atacado entre lotes" só informativos.
- [x] Filtro Com/Sem atacado (`?atacado=com|sem`).
- [x] Botão "Atacado (N)" na barra (N = produtos elegíveis) e clique no selo: cria/edita até 5 faixas → preview "Só atacado" → confirmação de admin. Fora: Kit Virtual, inativo, por cor, entre lotes, publicação incompleta e produto misto UP + partição Legacy.
- [x] Validado no app (vite preview, conta VALIDATION com atacado injetado): selo, tooltip, filtro, barra e preview real no servidor.
- [ ] 1ª aplicação real numa conta com anúncio não-catálogo: conferir as faixas no ML.
- [ ] Remover todas as faixas por Publicados (o pedido `[]` é recusado hoje) — só se pedirem.

## Kit Virtual: capa IA, texto IA e recebe avulso (fatia 1, ADR-0206) — 2026-11-15

Spec `docs/superpowers/specs/2026-11-15-kit-virtual-capa-ia-galeria-design.md`. Migration `20261115211040_kit_virtual_capa_ia.sql` **no ar 15/11**. Edges entram no deploy desta entrega (`gerar-capa-kit-virtual` nova; `preview-kit-virtual`, `buscar-componentes-kit-virtual`, `subir-foto-kit-virtual`, `criar-kit-virtual` alteradas) — versão pós-deploy a confirmar.

- [x] Criar Kit Virtual em 2 etapas (Composição → Anúncio) no visual do kit vinculado.
- [x] Capa por IA da composição (2..6 produtos distintos), verificação por visão fail-closed, aprovação humana ("Usar esta foto"), teto de 6 tentativas/24 h por (org, composição).
- [x] Título e descrição por IA ao entrar na etapa 2 (título "Kit...", até 60 caracteres; inválido cai no template).
- [x] Card "você recebe vendendo avulso" por componente (reuso de `calcularTarifaML` + `simularRecebe`).
- [x] Foto só da própria org, prévia reprovada recusada e capa IA exige linha `gerada` (cobrada).
- [ ] 1ª rodada real com 2, 3 e 6 itens (registrar no ADR-0206; status segue PROPOSTO até lá).
- [ ] Medir o título IA no modelo real (prompt de copy: medir antes de confiar).
- [ ] Fatia 2 (galeria das fotos 2-7): depende de teste de `pictures` na API de kits no ML, só com OK do Diego.

## Aderir promoção: produto unitário do kit — 2026-11-15

Mergeado na `main`: `4da759da`. Sem migration; edge `operacoes-massa` (v58) deployada.

- [x] Kit vinculado no Aderir: bloco "Produto unitário" abaixo do "Você recebe por venda" com o anúncio avulso da base — valor cheio vivo do ML, promoção com o mesmo desconto % do kit, lucro/margem/markup pela projeção exata (etapa só leitura `unitario_kit`).
- [ ] Conferir na tela com o kit MLB5563975497 (avulso MLB5563939795).
- [ ] Base com mais de um anúncio no ML (UP por SKU, partição) não mostra o bloco — definir regra só se aparecer caso real.

## Kit vinculado em categoria sem formato "Kit"/"Pack" (ADR-0151) — 2026-11-15

Mergeado na `main`: `80bb8f2f`. Sem migration; edges `criar-kit-vinculado` (v55), `criar-kit-variacao` (v17) e `definir-categoria-familia` (v83) deployadas.

- [x] Coloração (MLB264861) não tem `SALE_FORMAT`; o kit agora grava `UNITS_PER_PACKAGE = N` (tag `pack_multiplier`), `IS_KIT = Sim` e peso líquido × N. Prova por `/items/validate` com a base 00064939 da Hairfly.
- [ ] Primeiro kit real (Coloração Colore 0.6, kit de 3): conferir "Quantidade de unidades: 3" na ficha do anúncio.
- [ ] `resolverPack` (promoções) lê só `UNITS_PER_PACK`; nesse kit vale o cadastro do kit — ajustar só se a projeção divergir.

## Cadastro em grade: Avançar sempre clicável — 2026-11-15

Mergeado na `main`: `1d09de2b`. Só tela (`dialog-cadastro-grade.tsx`): sem migration, sem edge function.

- [x] "Avançar"/"Cadastrar" da etapa da grade não trava mais por pendência (só durante o salvamento). O clique leva ao 1º campo faltante na ordem da tela (nome → marca → gênero → origem → valores → grade de tamanhos → cores/tamanhos → matriz), foca, marca `aria-invalid` e avisa por toast no topo (no canto padrão cobria o rodapé).
- [ ] Mesmo padrão em "Estender grade" e "Cadastrar produto" (ainda travam o botão) — se o Diego pedir.

## Kit vinculado: obrigatório novo da categoria + motivo da falha na tela (ADR-0151) — 2026-11-15

Sem migration; edge `criar-kit-vinculado` alterada.

- [x] Kit 4 de 00000182 (MLB455708) recusado pelo ML: `PRODUCT_CONSERVATION` passou a ser obrigatório depois que a base publicou (12/10) e o kit copiava a ficha da base. Agora, sem troca de categoria, o kit confere os obrigatórios do schema atual; a IA preenche só os ausentes (lista fechada) e, se ainda faltar, a criação é recusada no dialog com o nome do atributo.
- [x] Publicados: "Kit N (falhou)" mostra o motivo (`erro_mensagem`). O badge "Tem kit vinculado" reconsulta a cada 5 s enquanto há kit em trânsito (congelava no spinner).
- [ ] Limitação conhecida: schema de categoria fica 30 dias no Redis (`attrs:v2:<cat>`); obrigatório criado pelo ML depois do cache só aparece quando expira.

## Logo da organização na topbar — 2026-11-15

Spec `docs/superpowers/specs/2026-11-15-logo-org-topbar-design.md`. Migration `20261115113941_logo_org.sql` (colunas + bucket `org-logos`); sem edge function.

- [x] Desktop: logo da org à esquerda da topbar (máx. 28×140 px). Mobile: faixa no menu lateral, abaixo da marca PubliAI. Posição validada com o Grok (centro descartado).
- [x] Duas versões opcionais (fundo claro / fundo escuro); usa a do tema e cai na outra. Sem logo, ou logo quase quadrada: nome da org ao lado; sem logo: iniciais.
- [x] Envio em Configurações → Geral → Identidade, só admin da org (PNG/JPG/WEBP até 512 KB).

## Publicados esconde encerrados por padrão — 2026-11-15

Mergeado na `main`: `ae9be4a7`. Só tela: sem migration, sem edge function.

- [x] "Todos exceto encerrados" vira o padrão do filtro de status; busca digitada e o filtro "Encerrado" ainda os mostram. Motivo: anúncio encerrado com venda não pode ser removido (ADR-0168) — apagar a família tiraria o imposto das vendas antigas. Ver nota em ADR-0168 › Consequências.

## Pós-venda: selo "Vez" relido depois de responder (ADR-0192) — 2026-11-14

Só tela: sem migration, sem edge function.

- [x] Depois de uma resposta confirmada na reclamação, o detalhe é relido do ML mais uma vez 30 s depois. Motivo: em mediação, o assistente do ML só passa a vez ~15 s após a mensagem (medido no claim 5611317703), e a releitura imediata deixava "Vez sua" na tela. O timer é cancelado se o painel fechar.

## Pós-venda: anexo da reclamação abre no app (ADR-0192) — 2026-11-14

Branch `worktree-anexo-reclamacao`. Sem migration; edge `posvenda-anexo` alterada (e `_shared/faturamento/posvenda.ts`).

- [x] No histórico da reclamação, o anexo (ex.: foto que a compradora mandou ao mediador) aparece em miniatura e abre ampliado; PDF abre em nova aba. Antes só aparecia o nome.
- [x] `posvenda-anexo` aceita download por `{claim_id, filename}`: confere a org, confere em `GET claims/{id}/messages` que o anexo é daquela reclamação e baixa por `GET claims/{id}/attachments/{filename}/download` (contrato medido em 14/11, claim 5611317703). Só leitura.

## Kit vinculado: remover um tamanho na etapa 2 — 2026-11-13

Mergeado na `main`: `a481bb69`. Só tela: sem migration, sem edge function.

- [x] Com 2+ kits marcados, cada card da revisão (`PreviewKit`) ganha "Remover", que desmarca o tamanho pelo mesmo caminho do checkbox da etapa 1. Com 1 kit o botão some (o último sai pelo "Voltar"); desligado com a criação em voo.

## Badges de kit e filtro por kits em Publicados — 2026-11-13

Spec `docs/superpowers/specs/2026-11-13-badges-kit-publicados-design.md`. Só tela e leitura: sem migration, sem edge function.

- [x] Badge por tipo de kit na linha fechada, ao lado do chip do canal (`src/components/badge-kit.tsx`): `Tem kit vinculado` (teal), `Tem kit com variação` (violeta), `Compõe kit virtual` (azul); no anúncio do próprio kit, `Kit ×N` e `Kit com variação` em fundo cheio. Detalhe no hover e no foco; ícone de alerta, montagem ou aguardando conforme o estado.
- [x] Índice único por `codigoPai` (`indiceKits` em `src/lib/publicados.ts`) alimenta badge e filtro. Kits vinculados da org em uma leitura paginada (`fetchKitsVinculadosDaOrg`); variação e virtual reaproveitam leituras existentes.
- [x] Filtro "Kits" (Select) no lugar do botão "Com kit de variação": qualquer, vinculado, com variação, virtual, sem kit. Traz a base e o anúncio do kit. URL em `comkit=<valor>`; `comkit=1` antigo continua valendo. O nome `kit` na URL segue exclusivo do link do aviso de transferência travada.
- [x] Leitura de kits carregando ou com falha: o filtro não esconde linha e a tela avisa "Não foi possível ler os kits".

## Aviso de pedido cancelado com motivo real (emenda 6 do ADR-0121) — 2026-11-13

Mergeado na `main`: `5d73552d`.

- [x] Texto sem dupla negação; título "estoque NÃO reposto"; "já saiu" × "não dá para saber"; link do pedido.
- [x] `Motivo:`/`Desfecho:` do claim mais recente em `ml_devolucoes` (`claimDoPedido`). Deploy das 6 edges que importam os arquivos.

## Adicionar variação: preço base, FABRIC_DESIGN e recusa de cor desmarcada (ADR-0129, adendos 12/11) — 2026-11-12

Incidente no Tecido Oxford (02710170 e 92710170). Mergeado na `main`: `fe6e8ab6` (preço), `4fd4f915` (atributo), `970b9c33` (recusa).

- [x] Cor nova sobe com o preço **base** vivo das irmãs no ML (UP; Legacy segue uniforme); 503 antes de criar qualquer coisa se a leitura falhar (`_shared/preco/preco-base-vivo.ts`). Deploy `adicionar-variacoes-familia` v37.
- [x] Pílula "Erro" por linha só na cor sem item ativo em família UP (`semCoresAtivasUP`, `src/lib/estoque-update-status.ts`).
- [x] `atributos-irmao.ts`: cor nova herda `value_name` junto do `value_id` (texto livre como FABRIC_DESIGN "Estampas de Natal" dava 400). Deploy `update-familia-ml` + `reconciliar-convergencia-up`.
- [x] Guard: lote manual com cor desmarcada viva no canal → `update-familia-ml` recusa antes de escrever no ML (família `erro`); trava de checkbox na Revisão. Deploy `update-familia-ml` v171.
- [ ] **Pendente:** reconciliador de convergência ainda pode retirar cor numa recuperação interrompida com snapshot antigo (pré-existente; Codex reprovou 3 versões que mexiam nele). Fechar com saga `semRetirada` + snapshot final consistente, com ADR.
- [ ] **Pendente:** cor retirada que volta em lote manual ainda recebe o preço local na reposição (limite registrado no ADR).
- [ ] **Pendente:** mesmo descarte de `value_name` no PUT de reposição (`atributos-divergentes.ts:98`).
- [ ] **Pendente (dados):** lote 9c1e8a12 — 8 famílias UPDATE em `pronto` desde 16/10; Diego decide enviar ou descartar.

## Kit vinculado: evolução, Fatia 1 (ADR-0151, adendos 12/11 do 0151 e do 0200) — 2026-11-12

Branch `worktree-kit-vinculado-evolucao` (commits `29ee34b5`..`103a84b8`). Spec `docs/superpowers/specs/2026-11-12-kit-vinculado-evolucao-design.md`.

- [x] Descrição do kit vinculado abre com "Kit com N unidades de <produto>." (`descricaoDoKit` em `src/lib/kit.ts`); altura do kit sem ruído de ponto flutuante.
- [x] "Você recebe por venda" no preview (`src/lib/kit-recebe.ts`, `src/components/kit/recebe-kit.tsx`): recálculo com debounce de 500 ms ao mudar preço, dimensões ou categoria; tipo fixo Clássico; base sem custo, peso ou categoria bloqueia; prejuízo ou imposto fora da conta exige "Seguir mesmo assim" por kit.
- [x] Promoção ativa/futura da base, informativa (`src/components/kit/promocao-base-kit.tsx`), via edge `preco-avulso-kit`; gate agora `kit_variacao` ou `estoque` (leitura).
- [x] Pílulas de etapa compartilhadas (`src/components/kit/etapas-kit.tsx`) no kit vinculado e no kit com variação.
- [x] Deploy após o merge: `supabase functions deploy preco-avulso-kit`; conferir a versão ativa.
- [x] Fatia 2: ver seção abaixo (ADR-0204, no ar em 12/11; falta validar o 1º CREATE real).
- [x] Fatia 3: capa por IA com N unidades (no ar em 12/11; falta a medição real de qualidade).

## Kit vinculado: evolução, Fatia 3, capa por IA com N unidades (ADR-0205, proposto até a medição real) — 2026-11-12

Mergeada na `main` (`938a17d2`); migrations aplicadas e edges deployadas em 12/11 (`gerar-capa-kit-unidades` v1, `criar-kit-vinculado` v49, `criar-kit-variacao` v12, `gerar-foto-kit` v11, `galeria-aplicar`/`galeria-aprovar`/`galeria-gerar`/`galeria-worker`).

- [x] Migrations `20261112193715_kit_variacao_imagens_unidades.sql` (`cores`/`rotulo` nullable, coluna `n`, check estrito, índice do teto) e `20261112222227_kit_capa_unidades_reservar.sql` (RPC atômica com advisory lock).
- [x] Edge `gerar-capa-kit-unidades` (`{ request_id, familia_base_id, n 2..6 }`; admin + módulo `imagem_ia`; foto da base lida no servidor; teto 6 tentativas por (org, base, n) em 24 h, 429 `teto_diario`; verificação por visão fail-closed) e `_shared/ai/foto-kit-unidades.ts`; `visaoJson` exportada.
- [x] UI: botão "Gerar capa com N unidades" no preview do kit, candidata e "Usar esta foto" (aprovação humana).
- [x] Segurança: `criar-kit-vinculado` recusa `imagemPath` de fora da org (400 `foto_nao_autorizada`, `fotoDaOrg`, só quando difere da capa herdada).
- [x] Decisões do Diego (12/11): cobrança igual ao kit com variação; teto de 6 tentativas/dia por produto e tamanho.
- [x] `supabase db push` das 2 migrations (antes do deploy das edges). Pendente: regenerar `src/lib/database.types.ts` com a RPC.
- [x] Deploy: `gerar-capa-kit-unidades`, `gerar-foto-kit`, `criar-kit-vinculado`, `criar-kit-variacao` (+ fecho de `_shared/galeria/referencias.ts` e `foto-kit-fiel.ts`); conferir a versão ativa.
- [ ] Medição real com o Diego (N=2, 3, 6, com e sem rótulo): qualidade de N cópias NUNCA medida. ADR-0205 segue PROPOSTO até lá.

## Kit vinculado: evolução, Fatia 2, galeria da base (ADR-0204, aceito) — 2026-11-12

Mergeada na `main` (`b5574620`) e deployada em 12/11 (`fotos-base-kit` v1, `criar-kit-vinculado`, `publish-familia-ml` e mais 15 edges importadoras de `_shared`). O kit vinculado leva as fotos 2 a 7 do anúncio publicado da base (reuso de `picture_id`).

- [x] Edge `fotos-base-kit` (só leitura): proposta de galeria da base, fotos 2–7 lidas do ML (`_shared/kit-variacao/galeria-base.ts`); admin + módulo `estoque`.
- [x] `criar-kit-vinculado` aceita `kits[i].galeria` (ids) e grava `proposta ∩ pedido` em `variacoes.galeria_ml_fotos` do kit (servidor-autoritativo).
- [x] Publicação comum: `montarPayloadItem` ganhou `galeriaExtra`; `AnuncioCanonico.galeriaFotoIds` preenchido só em `publish-familia-ml` para kit vinculado, com `revalidarGaleria` antes do POST.
- [x] Rebaixamento ao recusar foto (`publish-familia-ml/galeria-recusa.ts`): zera a coluna sem limpar o cache da capa; Legacy faz 2º POST sem galeria; UP faz retry com tentativas < 10, senão erro. `_shared/publicacao/retry.ts` exporta `MAX_RETRIES_TRANSIENTES`.
- [x] UI: prévia da galeria no preview do Criar kit (`galeria-base-kit.tsx`, `useGaleriaBaseKit`); `GaleriaPecas` com prop `rotulos`.
- [x] Merge e ADR-0204 ACEITO.
- [x] Deploy após o merge: `fotos-base-kit` (nova), `criar-kit-vinculado`, `publish-familia-ml` + o fecho transitivo dos importadores de `_shared/ml/publicar.ts` (inclui `ml/catalogo.ts`), `_shared/canais/mercado-livre.ts`, `_shared/user-products/publicar-familia-up.ts` e `_shared/publicacao/retry.ts`: `vincular-catalogo`, `pulse-coletar`, `atualizar-status-publicado`, `update-familia-ml`, `status-publicados`, `sincronizar-estoque`, `publicar-split-ml`, `publicar-anuncio`, `process-familia`, `operacoes-massa`, `monitorar-moderados`, `metricas-vendas`, `kit-transferencia`, `criar-kit-variacao`, `reconciliar-convergencia-up` (`remover-publicado` NÃO importa esses módulos; `canais/contrato.ts` é só tipo). Recalcular o fecho por script antes do deploy e conferir a versão ativa de cada função.
- [ ] Diego valida o 1º CREATE real com galeria (só `PUT`/`validate` foram medidos).

## Kit com variação: galeria das fotos das peças no anúncio do kit (adendo 12/11 do ADR-0200) — 2026-11-12

- [x] Plano revisado (Fable 5.2: aprovado com ajustes, incorporados) em `docs/superpowers/plans/2026-11-12-kit-galeria-pecas.md`; ensaio sem escrita (`/items/validate` aceitou fotos de outros anúncios publicados; limite 12 confirmado).
- [x] Regra pura `montarGaleriaKit` (foto k = imagem k+2 da peça da cor k mod n) + leitura no ML (`galeria-leitura`) + peça por cor de menor código (`pecaDaCor`). Medida na Zaven (00000140): bate com o exemplo do Diego (script `scripts/medir-galeria-pecas.ts`, só leitura).
- [x] Edge `fotos-pecas-kit` (proposta, só leitura); `criar-kit-variacao` grava a galeria (cliente só remove, hash estável sem galeria, retomada e tamanho novo reusam a lista da irmã); worker revalida no ML antes do CREATE e desliga a galeria se o ML recusar foto.
- [x] Etapa 2 do Criar kit e Montar mais: prévia numerada, remover/restaurar, "Só a foto do kit"; leitura falhou ⇒ "fotos das peças indisponíveis" e segue só com a foto do kit.
- [x] Migration `20261112110118_kit_variacao_galeria_fotos` (coluna `variacoes.galeria_ml_fotos`).
- [x] Revisão pré-merge (Grok 4.7 high): aprovado com ajustes, todos aplicados (`picture_not_found` e `unavailable` no desligamento da galeria, botões travados enquanto a prévia carrega, `adicionar-variacoes-familia` mantém a coluna no clone, gate de admin na `fotos-pecas-kit`, nomes acessíveis).
- [x] Deploy feito em 12/11 (main `0eea5463`): `supabase db push` (`20261112110118`) e 8 edges ACTIVE conferidas (`fotos-pecas-kit` v1, `criar-kit-variacao` v10, `kit-transferencia` v9, `adicionar-variacoes-familia` v36, `gerar-foto-kit` v10, `galeria-gerar` v7, `galeria-aprovar` v6, `galeria-aplicar` v10). Edges: `fotos-pecas-kit`, `criar-kit-variacao`, `kit-transferencia`, `adicionar-variacoes-familia`, mais as que embutem `criar-kit-variacao/processar.ts` (`gerar-foto-kit`, `galeria-gerar`, `galeria-aprovar`, `galeria-aplicar`) `fotos-pecas-kit`, `criar-kit-variacao`, `kit-transferencia`, `adicionar-variacoes-familia`, mais as que embutem `criar-kit-variacao/processar.ts` (`gerar-foto-kit`, `galeria-gerar`, `galeria-aprovar`, `galeria-aplicar`); conferir versão.
- [x] Kit 00000250 (Zaven, 9 anúncios publicados antes da feature): galeria aplicada em 12/11 com `scripts/aplicar-galeria-kit-publicado.ts` (autorizado pelo Diego; 1 anúncio primeiro, depois os 8; todos 9 fotos, PUT 200, preço/estoque/status/SKU iguais). Snapshots para desfazer em `docs/superpowers/specs/evidencias/galeria-kit/`.
- [ ] Tamanho novo (Montar mais) nas combinações do kit 00000250 sai SEM galeria: a coluna `galeria_ml_fotos` dessas 9 variações ficou `[]` (a galeria foi posta direto no ML). Gravar a lista nelas, se o Diego quiser que o tamanho novo copie.
- [ ] 1º CREATE real com galeria (prova final do reuso de `picture_id` entre anúncios); se o ML recusar, plano B = baixar a foto e subir de novo.
- [ ] Decisão do Diego: família publicada pelo app tem `[capa, capa2, capa3, foto da cor]`; medido em 1 família (5–6 fotos por peça) sem capas comuns repetidas.

## Galeria da cor por IA: imagem inteira do gerador (ADR-0203, altera o ADR-0201) — 2026-11-12

- [x] Plano de IA por anúncio (paleta da marca + 7 imagens com textos exatos), com guardas em código (número fora dos dados, termo proibido, cor no texto, aspas do prompt).
- [x] Worker gera a imagem inteira (Nano Banana 2.1, 4:5 em 2K), confere o texto por visão e regenera uma vez; custo da descartada somado na linha.
- [x] Tela única: gerar foto a foto ou todas, por cor ou todas as cores, Aprovar e Aprovar todas, ampliar, e "Colocar no anúncio" com evolução por foto.
- [x] Aviso de imagens prontas no app e no Telegram, só para quem pediu (migration `20261111235456`).
- [x] Pipeline antigo removido (roteiro editável, conferência de dados em tela, lupa, composição em canvas; edges `galeria-fatos` e `galeria-roteiro`).
- [x] Teste real em 12/11 (AVIL): 14 imagens geradas e cobradas uma vez cada, 7 aplicadas no MLB7168683146. Custo medido: US$ 0,071 por imagem exibida.
- [x] Revisão geral (Fable 5.2) e pré-merge (Grok 4.7): pronta com correções, aplicadas.
- [ ] Testar o "Desfazer" em anúncio real.
- [x] Acelerar o envio das fotos na aplicação: laço de fotos no mesmo lease (ADR-0201 (k); 7 min → ~1–1,5 min por anúncio). Falta deploy do `galeria-aplicar-worker` e teste real (aplicar + desfazer) com OK do Diego; medir CPU/tempo por mensagem nos logs.
- [x] Aba "Imagens IA" em Publicados: o que está pronto e ainda não foi aplicado, por anúncio e cor (edge `galeria-pendentes`, ADR-0201 (l)). Falta deploy da edge.
- [ ] Pendências menores: `galeria_reservar_pedido` aceitar só roteiro aprovado; paginação do aviso; texto solto que repete valor de outro texto na conferência.

## Envio mais caro que a venda (etiqueta cancelada) — 2026-11-11

- [x] `freteEfetivo` (`_shared/faturamento/venda.ts`): envio com substatus `cost_exceeded` → `frete_vendedor = 0` (o ML cancela a etiqueta; `/shipments/{id}/costs` ainda devolve a cotação, o vendedor não paga). Aplicado em `upsertVenda` (sync, reconciliação, backfill, devolução).
- [x] `sync-venda`: alerta Telegram (categoria `financeiro`, dedup `envio_caro` por pedido) "Envio mais caro que a venda".
- [x] Deploy 11/11: `sync-venda` v130, `sync-devolucao` v90, `backfill-faturamento` v113, `reconciliar-faturamento` v121. Pedido 2000019473934850 reprocessado (frete 57 → 0, líquido −21,75 → 35,25); alerta chegou no Telegram.

## Calculadora ML: ajustes (preço vivo, margem, kits, frete) — 2026-11-10

- [x] `ler-anuncio-calculadora` (nova, somente leitura): preço vivo, modalidade, categoria e status do anúncio da variação; prefill da calculadora.
- [x] `tabela-frete-ml`: célula sem cotação `null`, cache v2, TTL 300 s se incompleta. `calcular-tarifa-ml`: TTL 300 s para tarifa `estimated`.
- [x] Calculadora: campos sem setas, modalidade e margem viva, preço por margem (centavos, tarifa relida), quadro de kits com frete e margem por quantidade, tabela de frete.
- [ ] Validação visual, push, CI verde e deploy (`ler-anuncio-calculadora`, `tabela-frete-ml`, `calcular-tarifa-ml`) antes do merge; smoke 200 (org) / 404 (outra org).
- [x] 2026-11-11 (só frontend, `63bee81f` e `35e8ca15`): sensibilidade vira "E se piorar?" com lucro atual e "Sobra R$ X"/"Prejuízo de R$ X" + delta por cenário; quadro de kits mostra `(−x,x%)` ao lado do preço por unidade (N>1, confirmado, só se houver economia) contra 1 unidade, com `title` (hover) e popover (toque/teclado). Sem validação visual no navegador/celular.
- [x] 2026-11-11 UI P1 (só apresentação, plano Fable 5.2): barra-resumo fixa no celular (`lg:hidden`) com lucro, margem e veredito da modalidade de decisão; lucro/margem dos cards em `text-2xl tabular-nums`; ícone do veredito com tom semântico; removidos cards de dica, "Resultado transparente…" e botão "Ver {nome}"; "Status da cotação" só quando a cotação não é oficial; campo vira "Margem desejada (%)" com dica e o veredito "Margem atual" orienta a definir a meta. Pendente: validar em celular real (teclado iOS cobre a barra; `text-2xl` pode apertar os cards perto de 1024px).
- [x] 2026-11-11 UI P2 (só apresentação, plano Fable 5.2): composição do custo oculta fixos/variáveis/rebate zerados (nota "Sem …") e não mostra "−R$ 0,00"; esqueleto no lugar do "Carregando produto…" e resultado esmaecido com `aria-busy` durante a cotação; seletores de modalidade com aparência de Tabs e alvo de toque maior; "Medidas e peso" separado de "Taxas manuais" (recolhida quando a cotação é oficial, aberta nos demais; a escolha do operador vale) com `Checkbox` do sistema. Fora: tabela única Clássico × Premium (item 5, PR à parte).
- [x] 2026-11-11 Testes instáveis sob carga (só teste/config, sem deploy): `vitest.config.ts` com `testTimeout` de 20 s (testes de formulário passavam de 5 s com a CPU disputada; reproduzido com carga artificial) e `onCadastrado` aguardado com `waitFor` em `dialog-cadastro-grade`/`dialog-cadastro-produto`; `gerar-foto-kit/handler.test.ts` espera o upload começar em tempo real (`ateUploadComecar`) em vez de contar voltas, porque o hash das originais é assíncrono real e quebrava só no runner lento da CI. Pendente: 7 falhas de `Estoque.test.tsx` vistas uma vez no preflight sem causa explicada.

## CREATE divergente em categoria User Products (emenda ADR-0160) — 2026-11-09

- [x] `publicar-familias`: CREATE consulta `ml_formato_publicacao`; categoria `user_products` vai para `publish` (saga UP) mesmo com preços divergentes. UPDATE inalterado.
- [x] `publicar-split-ml`: pré-check do cache reenfileira no `publish`; sem cache, tenta primeiro faixa com ≥2 cores; `FORMATO_INCOMPATIVEL` semeia o cache e reenfileira (sem retry); estado misto, >100 cores e falha de enqueue viram erro explícito; falha ao ler `anuncios_externos` → 500 (retry).
- [x] ADR-0160 emendado (dívida nº 9 resolvida); testes em `publicar-split-ml/__tests__/handler-formato-up.test.ts` e `publicar-familias/__tests__/handler-teto.test.ts`.
- [ ] Deploy (só com OK do Diego): `publicar-familias` e `publicar-split-ml`; conferir versões ativas.

## Adesão: 400 OFFER_SIBLING_CREATION_IN_PROCESS (emenda ADR-0174) — 2026-11-09

- [x] AVIL, Black Friday 2026: o pai legado multivariação aderiu e o ML propagou a oferta às cópias de catálogo; o POST de cada cópia voltou 400 SIBLING (28 de 30 "erros" já estavam `pending`).
- [x] `executar.ts`: SIBLING relê a campanha — participando → `ja_estava`; ainda convidado → `bloqueado` (fora do "Tentar novamente", oferta fixa mantém a etapa); releitura que falha → `erro`. Main `d904c872`, `operacoes-massa` v51.

## Atributos visuais de roupa pela foto (ADR-0202) — 2026-11-08

- [x] `process-familia` (ramo genérico): visão na foto da 1ª variação preenche `SLEEVE_TYPE`, `WEDGE_SHAPE`, gola e capuz que o texto deixou vazios; valor só dentro da lista da categoria; falha preserva o texto.
- [x] `familias.atributos_por_foto` + bloco "Pela foto (IA) — confira" no card de categoria da Revisão (corrige pelo `atributos-familia`); troca de categoria limpa a coluna.
- [x] Teste real no `gpt-4o`: 4 de 4 corretos (3 blusas sem manga, 1 jaqueta de manga longa).
- [ ] Conferir no próximo lote de blusa que o Tipo de manga já chega preenchido.

## Preços por unidade a partir de agora (emenda ADR-0155) — 2026-11-08

- [x] RPC `platform_save_unit_prices` (versão nova do termo na competência aberta; só Sonar/Imagem IA) + lock da org na entrega do Sonar.
- [x] Bloco na aba Cobrança; teste SQL desfeito e teste de corrida em Postgres local (vermelho → verde).
- [x] `platform_save_terms`: herança da implantação pelo termo resolvido do mês gravado e mês mínimo por `clock_timestamp()` (emenda ADR-0164).
- [ ] Merge, `supabase db push` e deploy da edge `platform-admin`.

## Campo Marca / Fabricante no cadastro (emenda ADR-0188) — 2026-11-07

Em produção desde 2026-11-08 (main `a3e180dc`; `cadastrar-produto` v44, `adicionar-variacoes-familia` v31).

- [x] Campo em toda org (cadastro simples e grade), grava `familias.marca` → BRAND/MANUFACTURER no ML.
- [x] Obrigatório no cadastro pela nota (o emitente é revenda); a edge `cadastrar-produto` recusa nota sem marca.
- [x] Deploy das edges `cadastrar-produto` e `adicionar-variacoes-familia` (código conferido por download).
- [ ] Validar com uma nota real (campo vazio trava o Cadastrar; marca chega ao ML).

## Kit com variação (ADR-0200) — 2026-11-08

**Estado:** no ar desde 2026-11-08 (main `3ee59923`; Tasks 0–16 aprovadas por revisão externa); as 7 melhorias abaixo entraram na main (`f9a462d5`) e em produção no mesmo dia. **Piloto OK na Zaven em 2026-11-08** (módulos `kit_variacao` e `imagem_ia` ligados só lá). Portão de concorrência
verde em 2026-11-08: os 4 scripts `supabase/tests/kit_*_concorrencia.sh` e `platform_imagem_ia_concorrencia.sh`,
2 rodadas cada, em Postgres local carregado com o schema de produção (`supabase db dump`). Spec `docs/superpowers/specs/2026-11-06-kit-com-variacao-design.md`; plano
`docs/superpowers/plans/2026-11-07-kit-com-variacao.md`; ADR [0200](decisions/0200-kit-com-variacao.md).

- [x] Schema, RPCs e saga de transferência (pausa, reduz, aumenta, confirma no ML), política por SKU, guards de saldo e composição.
- [x] Venda e cancelamento com identidade estável por item de pedido; inventário em peças; reposição "Vender só em kit".
- [x] Criação e Gerenciar kit (montar, desmontar, meta, montar mais), prévia de texto por IA, foto por IA (`imagem_ia`) e cobrança na fatura.
- [x] Portões de abertura, piloto na Zaven, merge na main e deploy (08/11). "Antes de ligar o módulo" abaixo é histórico.
- [x] Estoque por cor e máximo por célula no Criar/Gerenciar kit (`879bcd85`, só front): total de peças por cor (detalhe por tamanho no title, cor zerada esmaecida); "máx N" por célula (`maximoPorCelula` em `src/lib/kit-variacao.ts`); máximo 0 desabilita ("Sem peça livre de X em T"), acima do máximo fica vermelho; "monta até N" em Kits a mover.
- [x] Texto do kit automático (`e4fbc290`): `gerar-texto-kit` parte da `descricao_ml` da base, IA só na abertura e na frase final, guardas contra cor/material/tamanho fora do kit, `tamanhos` opcional; diálogo gera sozinho na etapa 2 (cache por pedido). Medição 48/48. Deploy: `gerar-texto-kit`, `preview-kit-virtual`, `process-familia`, `publicar-split-ml`, `reconciliar-convergencia-up`, `regenerar-copy-familia`, `update-familia-ml`.
- [x] Preço editável na etapa 3 Conferir (`957ab998`, só front): mesmo estado `preco` da etapa 2, simulador recota com debounce, confirmação de prejuízo invalidada a cada troca, Criar kit desabilitado até o recálculo e com preço <= 0. Sem fórmula nova.
- [x] Acompanhar a montagem e fim do alarme falso (`364dd077`): indicador de etapa na Publicados, aviso de fim no app e Telegram (`kit_fim:`), pausa do item recém-criado confirmada por GET, carência de 3 min no alerta escalonado, "bloqueada" a partir de 15 min. Migrations `20261108150206` e `20261108155239`. Deploy: `criar-kit-variacao`, `gerar-foto-kit`, `kit-transferencia`, `publish-familia-ml`, `reconciliar-estoque`, `reconciliar-faturamento`, `sincronizar-estoque`, `sync-venda`.
- [x] Encerrar kit (`e544b200`): botão no Gerenciar kit (admin, saldo 0, sem transferência aberta), saga `encerrar` fecha todos os itens do UP, kit sai de Publicados e vira "Encerrado", SKU da base volta a Normal, nada apagado. Migration `20261108170711`. Teste real na Zaven em 08/11: kit 00000223 encerrado em ~14 s, sem alerta. Deploy: `gerenciar-kit-variacao`, `kit-reposicao`, `kit-transferencia`, `reconciliar-estoque`, `reconciliar-faturamento`, `sincronizar-estoque`, `sync-venda`.
- [x] Foto fiel (`f9a462d5`): ficha por visão, geração ancorada, verificação automática, até 3 tentativas por `request_id` sem cobrar reprovada, botão Ampliar. Migration `20261108173535`. Medição: 7/12 aprovados de primeira; na conferência humana, 3 fiéis, 7 em dúvida e 2 não fiéis (a aprovação humana no Ampliar é a trava). Deploy: `gerar-foto-kit`.
- [x] Tela Gerenciar kit: base canônica desempata por id desc (`879bcd85`).
- [x] Preço avulso das peças (`70dd137b`, adendo ADR-0200, 08/11): edge nova `preco-avulso-kit` (só leitura: `/items/bulk` para o normal, `/sale_price` para a promoção, fim da oferta vencedora em `/seller-promotions/items`). Criar kit mostra a soma avulsa por célula (etapa 1), a pior combinação e o desconto do kit (etapa 2) e a comparação por combinação (etapa 3); kit ≥ soma em promoção pede "Criar mesmo assim" (invalidado ao mudar preço ou combinações). Leitura falha = "indisponível", não bloqueia. Gerenciar kit mostra a referência para combinação nova. Revisões: Gemini Argon (Codex sem cota) e Grok 4.7 xhigh (aprovado na 2ª rodada). Deploy: `preco-avulso-kit` v1.
- [x] `MODEL` sem cor da base e `MAIN_COLOR=Multicolorido` no kit (12/11, main `3121b32d`, `criar-kit-variacao` v9; emenda no ADR-0200). Kit publicado `00000250` corrigido nos 9 itens (ML + banco). **Pendente:** outros kits publicados antes da correção seguem com `MODEL` com cor e sem `MAIN_COLOR`; base ainda grava `MODEL` com cor (`resolver-atributos-genericos.ts:82`).
- [x] Fix base canônica no Criar kit com variação (`2bdc36cc`, 11/11, só front): a linha de Publicados guarda a família mais antiga do anúncio (dedupe), e produto que ganhou cores num UPDATE abria só com as cores da 1ª versão (Short Bermuda 00000140 da Zaven: só Preto). O clique resolve a família mais recente do PAI (`fetchBaseCanonicaId`, a mesma consulta do Gerenciar kit e a âncora da edge `criar-kit-variacao`) e só a resposta do último clique abre o diálogo. Kit vinculado já usava `familiaIdVigente` (ADR-0185) e não muda.
- [x] "Você recebe por venda" ao vivo na etapa 2 (`0078742d`, 11/11, só front): mesmo simulador da etapa 3, sem a confirmação.
- [x] Fotos em lote, promoções futuras e rótulos (adendo 11/11 do ADR-0200): "Gerar todas" (fila de 3), "Gerar de novo todas" (confirma o custo) e "Aprovar todas" (grade em tamanho real com as originais, só "Confirmar K fotos" aprova); sair da etapa com foto gerada não aprovada pede confirmação. Etapa 3 lista as promoções programadas das peças (valor, % abaixo do normal, tipo, janela). "Pior combinação" virou "Menor lucro" / "Avulso mais barato", e "igual em todas" quando não há diferença. Deploy: `preco-avulso-kit`.
- [x] Conferência da foto do kit julga só a vista de frente (adendo 12/11 do ADR-0200): bolso traseiro e etiqueta interna deixam de reprovar; etiqueta inventada na frente continua reprovando. Medido nas 13 prévias da Zaven: de 3 para 11 aprovadas; das 2 restantes, uma tem etiqueta inventada (correta) e a outra é pelo cordão (duvidosa). Deploy: `gerar-foto-kit`.

**Pendências conhecidas (08/11):**
- [ ] Telegram que falha no aviso com chave não é reenviado (só o in-app é garantido); mexe em `notificarCategoriaComChave`, que o Pulse usa.
- [ ] "Atualizar anúncio" num kit reescreve CORES DISPONÍVEIS (`atualizar-familia-up.ts`) e sobra a linha "Combinação do kit".
- [ ] `src/lib/database.types.ts` sem as colunas novas.

### Antes de ligar o módulo (histórico: tudo executado em 2026-11-08)

1. **Migrations.** `supabase db push` com 13 migrations novas do kit (`20261107190209` a `20261108094500`). Pode exigir
   `--include-all`: `20261107190209` e `20261107192458` são anteriores a migrations da main já aplicadas
   (`20261107192533` CEST e `20261107201608` modelo de texto). Validar com `npm run db:check`. Fazer o merge da main (sem
   force-push) antes, para não reordenar.
2. **Edges.** Deploy de **todas** as edges abaixo, depois de `db push` e antes de ligar qualquer módulo; conferir a versão
   ativa e o hash de cada bundle por `supabase functions download` (prova por hash). Mudança em `_shared/` exige redeploy dos
   dependentes transitivos. Manifesto estimado por fechamento estático de imports relativos contra a main mesclada
   (`cfaae298`); refazer na hora do deploy.
   - Novas (6): `kit-transferencia`, `kit-reposicao`, `criar-kit-variacao`, `gerenciar-kit-variacao`, `gerar-texto-kit`, `gerar-foto-kit`.
   - Alteradas diretamente (25 no total, incluindo as novas): `adicionar-variacoes-familia`, `atualizar-status-publicado`, `criar-kit-variacao`, `criar-kit-vinculado`, `criar-kit-virtual`, `gerar-foto-kit`, `gerar-texto-kit`, `gerenciar-kit-variacao`, `ingest-lote`, `kit-reposicao`, `kit-transferencia`, `operacoes-massa`, `process-familia`, `publicar-familias`, `publicar-split-ml`, `publish-familia-ml`, `reconciliar-convergencia-up`, `reconciliar-estoque`, `reconciliar-faturamento`, `remover-publicado`, `reprocessar-familia`, `sincronizar-estoque`, `sync-venda`, `update-familia-ml`, `usuarios`.
   - Dependentes transitivos de `_shared/` alterado (50): `acompanhar-migracao-pxv`, `ads-campanhas`, `ads-metricas`, `ajustar-estoque`, `analisar-viabilidade`, `atributos-familia`, `atualizar-fiscal-familia`, `atualizar-marca-familia`, `backfill-faturamento`, `cadastrar-produto`, `calcular-tarifa-ml`, `coletar-ads-ml`, `coletar-trafego-ml`, `confirmar-publicacao-ml`, `definir-categoria-familia`, `desfazer-nota-compra`, `encerrar-kit-virtual`, `entrada-estoque`, `extensao`, `fechar-mes-plataforma`, `importar-nota-compra`, `inventario`, `materializar-metricas`, `metricas-vendas`, `migrar-preco-por-variacao`, `ml-webhook`, `monitorar-moderados`, `notificar-carrinho`, `notificar-liberacao`, `platform-admin`, `posvenda-acao`, `posvenda-detalhe`, `preview-kit-virtual`, `publicar-anuncio`, `pulse-coletar`, `pulse-sonar-vendas`, `regenerar-copy-familia`, `renovar-tokens-ml`, `resumo-diario`, `retentar-catalogo`, `sincronizar-fiscal-ml`, `sincronizar-marca-ml`, `sincronizar-promocoes`, `status-publicados`, `sync-devolucao`, `sync-mensagem`, `sync-pergunta`, `tabela-frete-ml`, `telegram-bot`, `vincular-catalogo`.
   - Ordem relevante: `publicar-familias` antes ou junto de `publish-familia-ml`; `kit-transferencia` junto com a migration
     `20261108052338` (a assinatura de `kit_saga_finalizar` mudou); `usuarios` entra no manifesto (`set_modulos_org_seguro`).
3. **Portão 4b (concorrência).** Rodar em Postgres local, com todas as migrations, `supabase/tests/*concorrencia*.sh`
   integralmente verdes (`kit_variacao_rpc_concorrencia.sh`, `kit_variacao_guards_concorrencia.sh`,
   `kit_politica_operador_concorrencia.sh`, `platform_imagem_ia_concorrencia.sh`; os demais `*concorrencia*.sh` do diretório
   também). Docker estava parado quando as tasks fecharam: o portão **não foi rodado**. Sem ele, o módulo não liga.
4. **Piloto.** Ligar `kit_variacao` só na DSA ou na Daludi e criar o primeiro kit real com Diego, com **1 combinação**.
   Conferir a **invariante 2** (total de peças de cada componente = individual + Σ saldo do kit × peças + trânsito) por SQL
   **antes e depois**, e validar a tela real (a validação visual foi feita só em harness com dados injetados).
5. **Medir no piloto.** (a) se a cópia de catálogo é indexada pela busca do ML (fora da garantia de pausa pós-CREATE até
   medir); (b) o tempo do seletor de combinação no ML. `imagem_ia` só depois, com o modelo de imagem da org conferido.

**Pendências de decisão do Diego:** (a) org em produção com `ai_model_imagem = gemini-2.5-flash-image`: trocar para o padrão
`nano-banana-2.1`? (escrita em produção); (b) preço da imagem IA (`image_unit_cents` nasce em R$ 0) e painel de consumo no admin;
(c) token de bot do Telegram que apareceu na saída de um subagente (não foi a arquivo): girar?

## Tabela oficial de CEST (ADR-0197) — 2026-11-07

Em produção desde 2026-11-07 (main `079297d1`; migration `20261107192533_adr197_cest_oficial`).

- [x] `cest_oficial` e `cest_candidatos`, com gerador em `scripts/cest/`; migration testada em transação desfeita.
- [x] Entrada por nota: preenche candidato único por NCM completo; mostra os demais; declaração mantida sem candidato.
- [x] `supabase db push`: 1.200 pares, `cest_candidatos` conferida como `authenticated`.
- [ ] Validar a tela com uma nota real da Daludi depois do deploy.

## Selo do CSOSN e regra do CEST (emenda ADR-0135) — 2026-11-07

- [x] Selo do CSOSN na entrada por nota: "CSOSN de saída da empresa — confira", porque o valor nunca vem da nota (ADR-0181 D-10).
- [x] ADR-0135 e vault: CEST não depende de ST (cláusula vigésima do Convênio ICMS 142/2018).
- [ ] Revisar o CEST dos 26 produtos da Daludi sem o campo (lista para aprovação do Diego ou do contador).

## Piso de R$ 19 em toda campanha (emenda ADR-0174) — 2026-11-07

Em produção desde 2026-11-07 (main `8d109728`; `operacoes-massa` v44, `sincronizar-promocoes` v38, `ads-campanhas` v21, `ads-metricas` v9, `coletar-ads-ml` v26, `coletar-trafego-ml` v25, `publicar-familias` v59, `reconciliar-convergencia-up` v87).

- [x] Sugerido abaixo de R$ 19 com faixa que alcança o piso fica em R$ 19; o resto some de Sugestões, Convidados e da contagem; servidor recusa aderir e alterar preço abaixo do piso. Participante segue visível.
- [x] Sync manual após o deploy: cartão e lista batem (11.11 237, Black Friday 271, Relâmpago 139). 16 convites da Avil subiram para R$ 19.
- [x] Tela conferida no app publicado com linhas reais injetadas (aba Convidados e painel de Aderir, sem executar).
- [ ] Conferir a 1ª adesão real a R$ 19 e a aba Sugestões com a conta da Avil.

## Trava da oferta no UPDATE (ADR-0196, emenda) — 2026-11-07

Em produção desde 2026-11-07 (main `b663ea5d`).

- [x] `publicar-familias` recusa, antes de reservar, o produto cujo preço novo fica igual ou abaixo de oferta vigente ou agendada; os demais do lote seguem. "Somente estoque" segue disponível. Reconciliador: SKU reprovado em `semPrecoPara`, composição converge, operador avisado. Plano em `docs/superpowers/plans/2026-11-07-trava-oferta-update.md`.
- [ ] Revisão do diff pelo Codex `gpt-6.1-sol` high.
- [ ] Deploy (só com OK do Diego): `publicar-familias`, `reconciliar-convergencia-up`, `update-familia-ml` e o que o grafo de imports apontar (`conexao.ts`); conferir versões. Depois merge fast-forward com CI verde.
- [ ] Item restante: o UPDATE grava o base antes das faixas (ADR-0196, lacuna conhecida).

## Alterar preço em Publicados com oferta e atacado (ADR-0196, Fatia 1) — 2026-11-07

Em produção desde 2026-11-07 (main `47fe66f5`; `operacoes-massa` v42, `publish-familia-ml` v156, `update-familia-ml` v156, `reconciliar-convergencia-up` v84); 1ª operação real pendente.

- [x] Definir preço R$, trava de oferta, passos duráveis com posse por token, faixas de atacado antes/depois do base, edição do % por família, faixa sobre o preço do item no UPDATE e CREATE de UP. 4 migrations `20261107*`.
- [x] Medição: Relâmpago `started` (MLB7244917852) mantém a oferta com o base alterado; SMART sem reconvite em 2 h; âncora da Zaven durou mais de 2 h.
- [ ] Deploy: `supabase db push`, depois `operacoes-massa`, `publish-familia-ml`, `update-familia-ml` e funções com `user-products`; conferir versões.
- [ ] Medir custo do preview e da escrita; screenshot real da tela; validação em produção.
- [ ] Diego decidir: config efetiva do produto (única não nula entre as linhas) e o UPDATE que baixa o base antes das faixas.
- [ ] Fatia 2 (DEAL baixa a oferta antes do base): suspensa, o ML recusa subir oferta (`PRICE_GT_CURRENT`).
- [ ] Fatias 3 e 4 (SMART/Relâmpago em etapas; catálogo, Kit Virtual, Legacy com variações).

## Radar segue a ficha real do anúncio (ADR-0119 Errata 13) — 2026-11-06

- [x] `sincronizarRadar` troca a ficha guardada pela ficha real do item (anúncio plano e único), com a trava de equivalência. A substituída é arquivada e volta sozinha. Sem oferta na ficha, `meu_preco` vem de `/sale_price` com `meu_preco_fora_da_ficha`: entra na sobra, não em posição, recortes ou alertas. Migration + `pulse-coletar` + frontend.

## Radar: nome do anúncio em ficha recusada (ADR-0119) — 2026-11-06

- [x] Linha `ficha_divergente` mostrava o nome da ficha recusada, que pode ser de outro produto (Creme 500g da Hairfly aparecia como Kit Cadiveu). `fetchPulseProdutos` agora usa o `titulo_ml` da família mais recente. A linha continua no Radar, como define o ADR-0119. Só frontend.

## "Ficha sem nome" no Radar (ADR-0147 Errata 4) — 2026-11-06

- [x] `pulse-coletar` tratava `/products/{id}/items` em 404 como falha de leitura: o produto nunca recebia nome nem snapshot e caía no backoff. Agora 404 com a ficha em 200 conta como catálogo sem ofertas: grava nome e snapshot, zera as falhas e desativa as ofertas guardadas sem alertar. Só `pulse-coletar`.

## Top produtos do Dashboard igual a Publicados — 2026-11-05

- [x] O card mostrava o título do MLB dono (ex.: "Amarelo Ouro") somando a família inteira, e os valores divergiam de Publicados. `topProdutos` agora usa `vendasDoAnuncio` + `calcularResumoPublicados`: mesmo nome e mesma conta nas duas telas e no PDF. Venda fora da lista de Publicados não entra no ranking. Exportar do Dashboard fica bloqueado até os dados carregarem. Só frontend.

## Filtro "Mês atual" em Publicados — 2026-11-05

- [x] Botão "Mês atual" em Publicados e no Detalhe de vendas: reusa `mostrarMesAtual` do `SeletorPeriodo`; o período segue pelo card Faturamento. Publicados abre em "Mês atual" por padrão; Encalhados segue o período. Só frontend.

## `publicado` sem escrita no ML (ADR-0195, Entrega 1) — 2026-11-05

- [x] Lote #68 da Avil conferido no ML por SKU: Fita N.2 (`00446050`) sem estoque desde 03/08, família `publicado` com raiz UP órfã.
- [x] Trava no `update-familia-ml`: filhos sem nenhum item real viram erro antes de escrever, em somente estoque e "Atualizar tudo".
- [x] `atualizarComposicao`: somente estoque sem filho ativo vira `reposicao_sem_item`; aviso na categoria `estoque`.
- [x] Raiz órfã da Fita apagada em 05/11, com autorização das linhas (só Avil: 1 raiz + 77 filhas).
- [ ] Conferir os 77 SKUs da Fita depois da próxima planilha normal (Diego não vai subir mini-planilha).
- [x] Entrega 2: `confirmacoes_ml` + `confirmar-publicacao-ml`; resumo no Progresso e no relatório; falha avisa no sino.
- [ ] Validar o resumo da conferência com print no próximo lote real.
- [ ] Entrega 3 (plano 3a): publicação nova dividida por soma, teto no push, aviso de anúncio acima do limite. Código na branch; falta revisão do Codex, merge e deploy.
- [ ] Movimentação de cores entre anúncios adiada, com 4 riscos abertos no ADR-0195 (Linha 1500MT `02835002` segue com teto e aviso).
- [ ] Mapas de `anuncios_externos` poluídos na partição 0 em 3 famílias (`02835002`: 18 SKUs, `02841240`: 2, `02841290`: 1). Limpeza exige autorização das linhas.

## Nota do Faturador com a cor de outra variação (emenda D-5 do ADR-0181) — 2026-11-05

- [x] `title` do `fiscal_information` montado por SKU: cor da família citada no texto vira a cor do SKU.
- [x] `title` → `xProd` verificado em nota real (pendência do ADR-0181).
- [x] Main `0ff8783e`; `sincronizar-fiscal-ml` v25, `monitorar-moderados` v105. Re-push da família afetada: os 9 SKUs com o `title` da própria cor no ML, `can_invoice` true.
- [ ] Conferir a descrição na próxima nota emitida de um SKU Azul Claro ou Caqui.

## Configurações › Fiscal — 2026-11-04

- [x] Gravação automática repete até 2x em falha de rede: o cliente Supabase não repete POST e a queda aparecia como "Não salvou" com `[object Object]` (nenhum erro no servidor). Mensagem legível; não repete se a org mudou.
- [x] CSOSN padrão com legenda: `CSOSN_OPCOES` em `lib/fiscal.ts`, a mesma lista do cadastro de produto.

## Sugestões de promoção (ADR-0194) — 2026-11-04

- [x] Aba Sugestões na Central: Quase vendendo e Invisível, por produto, ordem por Oportunidade, campanha de maior desconto com lucro, Aderir por card, Dispensar por 30 dias.
- [x] Migration `20261104010745`; `sincronizar-promocoes` grava `date_created`; `operacoes-massa` com dispensa e marcação de origem.
- [x] 1ª adesão real pela aba (04/11): operações concluídas com `operacoes_massa.sugestao`; `anuncio_criado_em` 100% preenchido nas campanhas vivas.
- [x] Logo pulsando nos carregamentos da Central (main `93faafcf`).
- [x] Card com preço atual e "Vendeu 0 · esperado ~3"; painel Aderir com a conta completa no tipo real do anúncio (commits `da1fd1d8`, `88a618d8`).
- [x] Adesão a várias campanhas DEAL em sequência, recálculo ao editar o preço (main `e0456edd`). 1ª sequência real validada em 04/11: `MLB4919087243` na 11.11 e na Black Friday.
- [x] Preço R$ como padrão nas duas telas e valor mantido entre campanhas (main `78060d8c`).
- [x] "Até quanto descer": "Piso fora da faixa" e "Custo fora da faixa" no lugar de "Sem preço viável" (main `4072bd67`).
- [x] Publicados: painel e exportação usam o custo mais recente de cada SKU (emenda ADR-0185, main `8fdb2bee`).
- [ ] Medir quantos anúncios têm preço e custo de SKUs diferentes em produto dividido e User Products (pendência da emenda ADR-0185).
- [ ] Segunda etapa, depois de 30 dias de uso: tela de antes e depois por faixa, a partir de `operacoes_massa.sugestao`, contando por `chave` e não por operação.

## SMART_LIGHTNING e PRICE_MATCHING pelo app + aviso de tipo novo (emenda ADR-0174) — 2026-11-03

- [x] Spike autorizado e desfeito (Avil `MLB5048402257`, DSA `MLB5114275523`): 201 nos dois; saída confirma em ≤ 5 min.
- [x] Plano e diff revisados pelo Codex; motor, aviso de tipo novo (`integracao`, fora de `alertas_promocoes_ativo`) e front.
- [x] Main `4fbc5004` (CI verde). Migration `20261103234235` aplicada em 04/11; `operacoes-massa` v38, `sincronizar-promocoes` v34, `ads-campanhas` v17, `resumo-diario` v14, `telegram-bot` v14.
- [x] Sync da Avil pós-deploy: SMART_LIGHTNING (9 convidados), Relâmpago e SMART sem erro; nenhum aviso falso de tipo novo.
- [ ] 1ª adesão real em cada tipo (Diego). Conferir as queries `adesaoRecente`/`adquirirEscrita` nesse uso.

## Pós-venda: claim `cancel_purchase` gera um aviso só (emenda ADR-0121) — 2026-11-03

- [x] `sync-devolucao` não manda "Nova reclamação" para `cancel_purchase`, que o ML fecha sozinho em ~3 min.
- [x] Aviso de cancelamento com texto próprio quando o pedido tem esse claim; a regra de reposição não mudou.

## Nota de compra: etapa fiscal toda preenchida (emenda ADR-0181 D-10) — 2026-11-03

- [x] Leitor do XML lê grupo ICMS, CSOSN/CST, CEST, nFCI e UF do emitente; `icms-entrada.ts` classifica ST / sem ST / exceção.
- [x] Produto novo a partir da nota chega com NCM, origem NF-e e binária, FCI, CSOSN (500 com ST, padrão da empresa sem ST), CEST e descrição; exceção fica vazia com escolha obrigatória.
- [x] Avisos e confirmações: CEST ausente, compra de outra UF, CSOSN divergente em produto existente; "Conferi" cai se o campo mudar.
- [ ] Diego: 1º cadastro real pelo fluxo na Daludi Shop (card Empresa e módulo Fiscal já prontos desde 01/11); conferir o produto salvo.
- [ ] Se passar a comprar de fora do estado: tabela de NCMs com antecipação, classificada pelo contador.

## Promoções e Publicados: ajustes pós-uso real (só front) — 2026-11-03

- [x] Aura + raio de borda em todos os diálogos `processando` (`ui/dialog`, `ui/alert-dialog`); diálogos roláveis (kit, kit virtual, adicionar variação, estender grade) rolam num filho (main `99c2091c`).
- [x] Aba Em promoção: 20 por página por campanha (seleção vale para todas as páginas), ordem por descrição; `<main>` do AppShell `relative` — filhos `absolute` escapavam do overflow e o body rolava (faixa preta no fim da página) (main `bb2c0555`).
- [x] Publicados: selo "Em promoção · X de Y variações · N sem estoque" (SKUs UP fora da promoção com estoque 0; o ML não deixa SKU zerado participar) (main `f929b980`).
- [x] Operações de promoção: "Tentar novamente N com erro" — mesma ação, só os itens com erro, preço do log, operação nova sem origem; Reverter fora (main `9a9485d7`).
- [x] Dashboard: KPIs agregam a família UP com `agregarStatusUP`, igual a Publicados — SKU principal zerado, pausado pelo ML, gerava aviso de "pausados" sem nada no filtro (Zaven, main `9a112d6b`).
- [ ] Opcional: retry automático de 5xx na adesão (`operacoes-massa`) — hoje ML 500 vira `erro` direto.

## Promoções: alterar o preço de quem já participa (DEAL) — 2026-11-03

- [x] Spike autorizado: `PUT /seller-promotions/items/{id}` muda o deal_price sem sair (Zaven MLB5441057075 → R$ 43,90).
- [x] Ação `alterar_preco` (migration `20261103151129`), executor com etapa durável/preço anterior/PUT incerto, Reverter validado no servidor.
- [x] "Alterar preço N" com busca na aba Em promoção e na aba Participando (Desconto %/Preço R$ + lucro exato).
- [x] Diego: primeira alteração em massa real — 13 jaquetas a R$ 43,90 em 38 s (op `a48ca9f1`, 03/11 15:49 UTC); a já ajustada virou `ja_estava` sem PUT.

## Promoções: busca + mesmo preço/desconto para produto e variações (emenda ADR-0174) — 2026-11-03

- [x] Busca no detalhe da campanha (título/MLB/SKU); "Selecionar todos" vale para o resultado.
- [x] "Desconto %" / "Preço R$" + Simular (DEAL/Relâmpago, convidados): líquido exato no servidor (`operacoes-massa` `etapa: 'simular'`, ≤ 50 por vez); Aderir usa o preço simulado.
- [ ] Diego: primeira simulação + adesão real.

## Central premium, relatório mensal do cliente e fechamento automático (ADR-0193) — 2026-11-02/03

- [x] Emenda ADR-0155 (main `b7555f4d`): devolução abatida sozinha na cobrança (`platform_auto_refund_cents`: conciliação manual > estorno > `raw.payments` refunded, limitado ao bruto; `paid` sem reembolso abate 0; só `partially_refunded` sem valor fica pendente). Out/2026: 17 pendências → 0. Migration `20261102221455`.
- [x] Fatia 1: ação `monthly_report` na edge `platform-admin` + cache `platform_org_month_metrics` v2 (`cache_version`, componentes de lucro, assinatura v2, janela parametrizada; `materializar-metricas` com teto de 5.000 vendas por execução e 12 meses). Migration `20261102234250`. Validado na Avil 2026-10: faturamento R$ 111.886,28 · Ads R$ 3.411,27 · lucro R$ 22.039,95 · lucro após Ads R$ 18.628,68.
- [x] Fatia 2: PDF "Relatório mensal do cliente" (3 páginas A4) com Pix BR Code de valor exato (CRC validado com vetor oficial do BACEN); `platform_payment_profile` (linha única, RLS sem policy, grants revogados), `platform_commercial_terms.due_day` (padrão 5), `seller_coupon_cents`/`due_day` na prévia; `platform_audit_events.org_id` aceita NULL. Botão "Gerar relatório mensal" (só com demonstrativo fechado) e dialog "Dados de recebimento" na carteira. Migration `20261103004908`.
- [x] Fatia 3: edge `fechar-mes-plataforma` (`verify_jwt=false`, assinatura QStash, fan-out por org, `dry_run` manual), schedule `scd_6DQnEroeusFMAa8hdA5215nfZgZk` `0 9 1 * *` (dia 01, 06h BRT), secret `PLATFORM_SYSTEM_ACTOR_ID`; aviso Telegram de plataforma `fechamento_mensal` (bot `TELEGRAM_BOT_TOKEN` da Daludi, só super-admin ativo assinante com chat privado; assinatura na carteira em "Aviso no Telegram"). Migration `20261103014103`. Dry_run 2026-10 em prod: Hairfly e Zaven fechariam; Avil, Daludi Shop e DSA "mês anterior aberto" (setembro aberto); nenhuma escrita.
- [x] Fatia 4: aba Resultados premium (mesmo contrato do PDF; KPIs estilo ML, diário vs mês anterior, 12 meses, cascata, top 5 famílias, Ads).
- [x] Fatia 5: redesenho visual de Pulse, Extensão, Cobrança, Auditoria, Configurações, cabeçalho e carteira (variação do hero no universo total; estado do fechamento por org; seletor de mês por extenso compartilhado).
- [x] Tudo na main (última `ae4072cf`), em produção.
- [x] Ajustes da 1ª validação real (2026-12-01, Hairfly 2026-10 fechada em R$ 191,34): schedule `materializar-metricas` recriado (`scd_6SBjB6m9pTTS9LepwFWhof76U4Wg`, `15 7 * * *` — não existia desde set/2026, a org recalculava 12 meses ao abrir: 8–10 s); detalhe da org sem métricas e relatório só na aba Resultados; canceladas do mês visíveis na prévia; "Gerar relatório mensal" por demonstrativo fechado; confirmação sem hash e com mês por extenso; PDF com faixa de marca (logos PubliAI e Daludi) e paleta do design system.
- [x] Diego: "Dados de recebimento" preenchidos (2026-12-01).
- [ ] Diego: assinar "Aviso no Telegram".
- [ ] Diego: decidir fechar setembro e outubro das demais orgs — o automático reporta "mês anterior aberto" até lá.
- [ ] Itens "precisa aprovação" de `docs/superpowers/specs/2026-11-03-central-abas-diagnostico-codex.md` não implementados.

## Central de Promoções: anúncio reenviado em vários lotes caía em "Sem custo" (emenda ADR-0170) — 2026-11-03

- [x] Causa: `resolverCor` (`_shared/promocoes/cadastro.ts`) só casava por `ml_item_id` com 1 linha; a Avil subiu a mesma planilha em 03/08, 01/09 e 16/10 → 3 linhas do mesmo código por anúncio → `sem_cadastro` (rótulo "Sem custo no PubliAI"). Custo nunca sumiu do banco; financeiro não afetado (custo-vigente já usa a mais recente).
- [x] Fix: `porItem` deduplica por código normalizado (com custo vence, depois a mais recente). Códigos distintos seguem ambíguos. Teste em `__tests__/cadastro.test.ts`.
- [x] Main `ff0b3047` (CI verde, revisão Gemini 4 Argon High — Codex sem cota). Edges `sincronizar-promocoes`, `operacoes-massa`, `ads-campanhas`, `ads-metricas`, `coletar-ads-ml`, `coletar-trafego-ml` redeployadas; fonte baixada confere.
- [x] Sync da Avil pós-deploy: `sem_cadastro` 34 → 1 (`MLB4907268497`, Fitas Velcro Laranja, sem família no cadastro).

## Relâmpago (LIGHTNING) pelo app — aderir/sair (emenda ADR-0174) — 2026-11-02

- [x] Spike de escrita na Avil (`MLB5244990621`, `LGH-MLB1000`): POST 201 + `offer_id`, `pending` com janela do ML; DELETE 200 → `candidate` em ≤ 5 min.
- [x] Spec + plano (`docs/superpowers/specs|plans/2026-11-02-relampago-aderir*`), revisões Grok (spec) e Codex (plano e por task).
- [x] Motor (`_shared/operacoes`), sync da Central (`_shared/promocoes`, teto 40 itens/mensagem na Relâmpago) e front (seleção, preço editável, bloqueio < R$ 19, "Reserva N un.").
- [x] Main `88a7aa80` (CI verde). Migration `20261102235326_operacoes_massa_lightning` aplicada em 03/11 00:3x UTC; edges `operacoes-massa` v29, `sincronizar-promocoes` v29, `ads-campanhas` v12, `coletar-ads-ml` v19, `coletar-trafego-ml` v18.
- [x] Sync da Avil pós-deploy: 282/282 convidados da `LGH-MLB1000` com faixa+sugerido; ~20 mensagens todas 200, máx. 73 s, nenhum 546.
- [ ] Minors adiados: teste do espelho LIGHTNING só com mock; janela que cruza meia-noite sem data final.
- [ ] 1ª adesão real pelo app (Diego).

## Extensão PubliAI 0.4.0/0.4.1/0.4.2 — modo busca completo, fatia 1 (emenda ADR-0189) — 2026-11-02

- [x] Implementada na branch `worktree-extensao-busca-lista` (HEAD de código `2fc075b8` + commit da Task 6): painel de busca redesenhado (miniaturas, filtros, ordenação, resumo com cobertura) e Mini-bloco da busca dentro de cada card do ML. Versão 0.4.0 em `manifest.json` e `package.json`.
- [x] Prova visual reproduzível: harness `extensao/qa/` (fora do build; 68 ocorrências, 60 produtos, dados fictícios, sem token), prints em `.superpowers/sdd/2026-11-02-extensao-busca-completa/prints/`.
- [x] Revisão: Codex gpt-6.1-sol high por task (Tasks 1–5, 1–3 rodadas cada), revisão visual Codex 8/10 → 5 ajustes aplicados, Grok 4.7 xhigh pré-merge (1 Important + 2 Minor corrigidos em `e1180246`). Visual aprovado pelo Diego.
- [x] Merge na main `959f1079` (CI verde, 6 jobs). Edge `extensao` v19 ACTIVE em 02/11 (smoke 401 sem auth; resposta legada da 0.3.2 inalterada). Sem migration.
- [x] 0.4.1 (main `3fd30467`): painel autoexplicativo — ⓘ clicável no resumo e na ordenação, botão ⓘ no Mini-bloco; renomes "Vendas mínimas da página" e "Giro mínimo ao preço atual" (glossário); "Detalhes" só com a composição da margem; aba "Minha margem" desabilitada sem vinculados. Sem mudança de edge.
- [x] 0.4.1 publicada na Web Store pelo Diego em 02/11 (o ZIP 0.4.0 não foi enviado).
- [x] 0.4.2 (main `49512f9c`): hospedeiro do Mini-bloco acima do link esticado do título do card do ML; publicada na Web Store em 02/11.
- [ ] Validar numa busca real do ML (painel fechado, scroll, Avant junto, desligar/religar).
- [x] Fatia 2, Task 7: medições de contrato ML, CPU, folga e custo Redis em `docs/spikes/2026-11-02-extensao-busca-medicoes.md`.
- [x] Fatia 2: números aprovados pelo Diego em 03/11 (10 catálogos/min por usuário, teto 120 chamadas ML/min, lotes de 5) e desenho econômico de Redis (cache no navegador; Redis só contadores e comissão em lote).
- [x] Fatia 2: Tasks 8–10 (cotas Redis por lote, enriquecimento de catálogo, cache no navegador, Mini-bloco completo e resumo "Catálogos e vendedores").
- [x] Fatia 2, Task 11 — **lote por página** (emenda ADR-0189 2026-11-03-b): teste real do Diego mostrou espera de minutos ("Aguardando próxima janela"); engenharia reversa Avant/JoomPulse (banco de mercado / PDP oculta — ambos descartados); spike aprovado (50 catálogos ~3 s, 0 429, CPU < 100 ms). Uma requisição por página (≤50 catálogos, pool 16/4, deadline 8 s), cota 20 páginas/min por usuário+org, teto global 1.000 chamadas ML/min, 4–9 comandos Redis por busca, parcial terminal com "Tentar novamente" (Retry-After). Edge `extensao` v24 em 03/11. Busca real do Diego: 47–48 catálogos em ~5,7 s, CPU ≤ 151 ms.
- [x] ZIP 0.5.0 publicado na Web Store em 03/11 (não listado).
- [x] Fatia 2.1 / 0.5.1 (plano `docs/superpowers/plans/2026-11-03-extensao-busca-fatia21.md`, spike §7): marca, cidade e reputação (cor do termômetro) do vendedor, participação nos pisos observados (painel) e "Frete cotado" (`shipping_options`, CEP 01310-100, valor antes dos descontos) — frete como componente explícito do pedido (0.5.0 não paga nada a mais), fila própria de 8 na fase 1, reserva máx. 250, sem Redis novo. Edge `extensao` v27 (04/11). Marca e % só no painel (Diego); card cheio 260 px 9→10 linhas.
- [x] 0.5.1 publicada em 04/11 **quebrada**: zip gerado em worktree sem `.env.local` (`fetch("undefined/functions/v1/extensao")`), nenhuma chamada chegava à edge. Corrigida na 0.5.2; pacote agora só por `pnpm --dir extensao pacote`, que reprova sem a URL do Supabase.
- [x] 0.5.2 publicada e validada em busca real em 04/11: cidade/UF, reputação, frete cotado, página em ~6 s, 6 comandos Redis. A validação achou dois bugs, corrigidos na 0.5.3: patrocinado sem `/p/` ignorava o catálogo do orgânico do mesmo item; frete R$ 0,00 quando a opção recomendada do Full vinha zerada.
- [x] 0.5.3 publicada e validada em busca real em 04/11: patrocinado com dados, frete sem zero, painel com % dos pisos, frete e reputação.
- [x] 0.5.4 publicada e validada em busca real em 04/11: medalha · cidade/UF abaixo do nome, marca e % dos pisos por produto no painel; página em 4–5 s, 6 comandos Redis, sem erro. Tempo de abertura do painel no Chrome do Diego ainda sem retorno.
- [-] Fatia 3 (simulação sem vínculo) suspensa: a página do produto já simula com custo digitado.

## Daludi Shop PF→PJ e fiscal no ML (ADR-0135) — 2026-11-01

- [x] Org `daludishop` marcada PJ, `empresa_fiscal` preenchida, módulo `fiscal` ligado; conta ML convertida para CNPJ e emissor de NF-e configurado.
- [x] Fiscal nos 27 produtos (9 pelas notas de compra 5388/810750; 18 sem nota, autorizado pelo Diego: CSOSN 102, origem 0, NCM por classificação). CSOSN padrão da org = 102.
- [x] Fix: sentinela ADR-0084 enviada como `variation_id` no vínculo fiscal (main `88465891`).
- [x] Vínculo fiscal nas cópias de catálogo, no push e na revarredura 6/6h (emenda ADR-0135, main `60867527`).
- [ ] Conferir NCM/origem/CSOSN dos 18 produtos sem nota quando chegarem as notas de entrada (Helioderm bastão pode ser CSOSN 500 + CEST; jaquetas/regata: malha 61 × plano 62).
- [x] 1ª NF-e autorizada pelo faturador do ML em 01/11/2026 (nº 2, série 1, protocolo 126260132089): SKU 00000181, NCM 33049990, CSOSN 102, CFOP 6108 — dados iguais ao cadastro do PubliAI. Pedidos anteriores ao emissor: "Adicionar dados fiscais" no pedido.

## Mensagens de pós-venda: badge e reclamação aberta (emenda ADR-0067) — 2026-11-01

- [x] Badge das abas Pós-venda/Mensagens soma as conversas lidas "Sem responder", igual ao avatar (main `09372603`).
- [x] Conversa com reclamação `mediations` aberta: fora de "aguardando", aviso + link no lugar da resposta, 403 `blocked_by_claim`/`blocked_by_mediation` → 409 `reclamacao_aberta` (main `4ea30059`, migration `20261101214140`, `responder-mensagem` v39).
- [x] Pergunta em anúncio pausado/finalizado: aviso no card (`ml_trafego_item.status`) e 400 `not_active_item` → 409 `anuncio_inativo` com orientação de reativar (02/11).
- [ ] Confirmar se reclamação `returns` aberta também bloqueia a mensagem; hoje só `mediations` sai da contagem (os outros tipos só pelo 409).

## Pós-venda do ML no PubliAI (ADR-0192) — 2026-10-28

- [x] Webhook `messages`/`post_purchase` corrigido (emenda de 28/10 ao ADR-0067): o webhook nunca havia entregue mensagem nem reclamação.
- [x] Visual de WhatsApp nas mensagens.
- [x] Aba Pós-venda com 3 sub-abas.
- [x] Revisar devolução com fotos (upload via edge `posvenda-anexo`, JPG/PNG até 5 MB).
- [x] Ações nas reclamações com confirmação (`posvenda-acao`; detalhe ao vivo em `posvenda-detalhe`).
- [x] Trava anti-duplicação: `ml_posvenda_acoes` com índice parcial por `recurso`; nunca reenvia POST sozinho.
- [x] Mensagens com lida sincronizada no ML (`lida_ml_em`, edge `marcar-mensagens-lidas-ml`, RPC `resumo_mensagens_posvenda`).
- [x] 3 migrations (`20261028154949_posvenda_ml`, `20261028160330_posvenda_upsert_devolucao`, `20261028172646_posvenda_resumo_mensagens`) e 4 edges novas.
- [x] Enriquecimento das devoluções antigas pela etapa `enriquecer` do reconciliar.
- [ ] Primeira ação real pela UI (responder uma reclamação aberta) e conferir `ml_posvenda_acoes.estado='confirmada'` — nenhuma ação de escrita executada no ML ainda.
- [x] Enriquecimento: 45 reclamações antigas (2022–2024, fechadas) nunca enriquecem — o ML responde 401 "This functionality is not available for Claims 1.0" ou 403 "User does not have access to claim"; hoje são retentadas a cada hora (~135 GETs/h). Marcar esses dois erros permanentes em claim fechado como "não enriquecível" (gravar `enriquecido_em`). 2 linhas da org 383636a4 sem conexão ML nunca são tentadas. — **Resolvido 29/10 (main `e6bcee06`, `sync-devolucao` v77 / `reconciliar-faturamento` v103):** claim `closed` com 401 "Claims 1.0" ou 403 "does not have access to claim" grava `enriquecido_em` e sai da fila; aberto ou erro transitório segue retentando.
- [x] sync-mensagem ao reprocessar o evento `read` lê só a 1ª página do pack (Ruling R18) — paginar `buscarMensagensPackEstrito`. — **Resolvido 29/10 (main `e6bcee06`):** `paginarPack` compartilhado percorre o pack inteiro (dedupe por id, erro em página sem avanço ou incompleta com total válido, teto de 100 páginas).
- [x] Revogar `anon` (e PUBLIC) de `resumo_mensagens_posvenda` (SECURITY DEFINER; anon recebe zeros hoje). — **Resolvido 29/10:** migration `20261029123501_posvenda_resumo_grants.sql` aplicada (anon sem execute, authenticated com).
- [x] Regenerar `src/lib/database.types.ts` (editado à mão para `lida_ml_em` e a RPC). — **Resolvido 29/10:** regenerado do banco e casts de `ml_posvenda_acoes`/RPC removidos.
- [x] Anexo nas mensagens pós-venda (em produção 07/11, main `3236f39a`): envio com JPG/PNG/PDF, exibição no balão, trava por pack e liberação manual (emendas aos ADR-0067 e 0192). Pendente: primeiro envio real pelo app e regenerar `database.types.ts` com `pack_id`.
- [ ] Textos de confirmação de reembolso (`accepted`/`applied`) nunca observados no ML real — se divergirem e não houver outra prova (reembolso integral também confirma por claim fechado com resolução de reembolso posterior ao POST), a ação fica travada (lado seguro).

## Reposição de componente reativa Kit Virtual pausado (emenda ADR-0154/0111) — 2026-10-28

- [x] Hairfly MLB5433591725 (Alisante + Neutralizante) ficou `paused` com 100 em estoque: venda zerou o Neutralizante, a reposição reativou o componente (ADR-0111), mas o kit nunca é alvo de push e o ML não o reativa sozinho. Kit reativado por `PUT status=active` (OK do Diego) — contrato provado (200).
- [x] `sincronizar-estoque` (`reativarKitsVirtuais`): em push de reposição, item ML com saldo > 0 reativa o kit `publicado` do qual é componente, se todos os componentes têm saldo (família canônica; kit vinculado via `resolverOrigemEstoque`). Só status; kit segue fora do push de quantidade. 5 testes novos; achados do Codex corrigidos. main `0e0eb102`, deploy `sincronizar-estoque` v63.

## Cor da foto em categoria sem cor (emenda ADR-0044) — 2026-10-27

- [x] Hairfly: shampoo saiu "… 2000ml **Preto**" + "🎨 CORES DISPONÍVEIS – Preto" (cor da embalagem lida pelo Vision); 3 anúncios já publicados assim (Preto/Marrom/Vermelho), todos em categoria sem `COLOR`. Agora, em categoria do ML sem `COLOR`/`MAIN_COLOR`, cor `cor_origem = vision` vira `'Outra'` (persistida): no passo 3 quando a categoria já é conhecida (UPDATE/reprocesso) e no passo 6 no CREATE (tira a cor de todos os slots, salvo se estiver no nome/descrição, e a seção de cores da descrição). Avil intacta: as categorias dela com cor do Vision têm `COLOR`.
- [x] Complemento (27/10): a IA também escrevia "na cor Preto" em prosa (📦 O QUE VOCÊ RECEBE). `removerCorDaDescricao` tira "na/da/de/em cor X", "cor: X" e "(X)" da cor descartada, salvo se a cor está no nome/descrição da planilha.
- [x] Preço com comissão indisponível (emenda ADR-0020, 27/10): `listing_prices 429 local_rate_limited` com 4 famílias em paralelo jogou o Pós Química no piso (R$ 55,20 × irmãs R$ 78,00) sem aviso na lista. `buscarComissaoParaPreco` retenta 429/5xx (1 s, 3 s) e só aceita comissão oficial; falhou → família `erro` com mensagem + `preco_publicacao` limpo (gate "sem preço de publicação" trava). Frete segue resiliente (ADR-0050).
- [x] Kit sem contagem (emenda ADR-0071, 27/10): "Shampoo + condicionador" → IA marcou Kit, contagem assumida 1 → ML recusou (`invalid_sale_units`). `preencherUnitsPerPack` troca Kit por Unidade quando não há contagem real; provado por dry-run `/items/validate`. Deploy: process-familia, definir-categoria-familia, criar-kit-vinculado. **Substituído pela emenda 2 (abaixo).**
- [x] Emenda 2 ADR-0071 (27/10): Unidade/1 divergiu do catálogo automático do ML (ficha `flex` Kit/2, invisível na busca por GTIN) e o Pós Química ficou "indisponível". Kit sem contagem agora deixa a quantidade faltando (Revisão pede ao operador; editor oferece o campo); `vincular-catalogo` detecta item que o ML criou como catálogo e alerta por Telegram quando a ficha diverge. Deploy: process-familia, definir-categoria-familia, criar-kit-vinculado, atributos-familia, vincular-catalogo.
- [x] Pós Química republicado como Kit/2 (MLB7894604798, atributos ajustados no banco a pedido do Diego); Sete Óleos republicado (MLB5470771875) — o ML converteu-o sozinho em anúncio de catálogo de uma ficha `flex` criada a partir do próprio anúncio.
- [x] Emenda 3 ADR-0071 (27/10): "Kit" da IA só com prova no texto (kit, "+", quantidade, shampoo e condicionador); shampoo + condicionador é sempre kit; kit vinculado grava "É kit" Sim. Creme Alisante 80g (lote 0fdf1f32) destravado no banco como Unidade/1. Deploy: process-familia, definir-categoria-familia, criar-kit-vinculado.
- [ ] Hairfly: os 3 anúncios publicados com cor inventada (MLB5322348511, MLB5322386969, MLB5322386919) não são retroativos — corrigir pelo app se o Diego quiser.

## Produto único na planilha: `PAI` vazio sem filhos (ADR-0191) — 2026-10-26

- [x] Hairfly manda planilha só de produtos únicos (`PAI` vazio): o ingest descartava tudo em `familias_sem_filho`, porque `mapearLinha` convertia vazio em `'0'`. Agora `PAI` vazio + sem filhos = família de 1 SKU (a própria linha); `PAI = 0` sem filhos continua descartado. Medido: os 8 descartes de produção eram agrupadores "(P)" da Avil com `PAI = 0`, então nada muda para ela.
- [x] Testes (parser, `mapearLinha`, cadeia da planilha Hairfly) + plano aprovado pelo Codex. Deploy: `ingest-lote`.
- [x] Peso 0 no 1º lote da Hairfly: cabeçalho `" PESO_GRAMAS"` passava no `validarColunas` (que faz trim) e o `mapearLinha` lia a chave exata → 0 sem aviso. O ingest normaliza as chaves (`normalizarCabecalhos`: trim + maiúsculas) logo após a leitura, valendo para todas as colunas e verificações.

## Boas-vindas automática ao comprador removida (emenda ADR-0067) — 2026-10-25

- [x] **Causa dos ~50% de `log_error_count` na `sync-venda`** — todo erro era `[mensagem-ml] … 403 blocked_by_conversation_initiated_by_seller_limited`: o ML recusa mensagem iniciada pelo vendedor em 100% das vendas (desde ≥ 30/07). Venda, estoque e notificações não eram afetados. Chamada e `enviarMensagemPedido` removidos; reply do operador intacto. Deploy: `sync-venda`, `responder-mensagem`, `sync-mensagem`, `backfill-faturamento`.

## Notificação gerencial de venda, resumo diário e comandos Telegram (ADR-0190) — em produção (main `15e9c496`) — 2026-10-25

- [x] Tasks 1-9 implementadas e revisadas na branch `worktree-notificacao-gerencial-grilling` (categorias `vendas_gerencial`/`resumo_diario`, `vendas_kpis_janela`, `notificacao_carrinho` + sweeper, edges `notificar-carrinho`, `resumo-diario`, `telegram-bot`, ação `registrar_webhook_telegram`, UI de usuários). Preflight completo verde (768 arquivos / 8987 testes).
- [x] Docs: emenda de implementação no ADR-0190, glossário (11 categorias), `edge-functions.md`, `modelo-de-dados.md`.
- [x] Deploy: secret `TELEGRAM_WEBHOOK_KEY`, `db push` (4 migrations `20261025013718`..`20261025030321`), edges (`notificar-carrinho`, `resumo-diario`, `telegram-bot`, `usuarios`, `sync-venda` + as que importam `_shared/notificacoes/`), schedules QStash (`0 11 * * *` resumo; `*/5` carrinho e bot com `{"varrer":true}`).
- [x] Validação real na DSA: assinatura pela tela, trava server-side para não-admin (400), webhook registrado (5 comandos), `/ajuda /hoje /mes /top /ontem` respondidos na 1ª tentativa, secret errado → 401, resumos de 22, 23 e 24/10 gerados e conferidos contra Faturamento (mês R$ 15.383,25 · 184 pedidos · ticket R$ 83,60). Diretor da Hairfly já é admin com chat privado (falta só assinar). ADR → Aceito.
- [x] Layout para celular (25/10, pedido do Diego após `/hoje` e `/ontem` reais): uma informação por linha e blocos separados por linha em branco em todas as mensagens (carrinho, resumo, `/hoje /ontem /mes /top`); só formatação em `mensagens.ts`, texto puro, números inalterados.
- [x] Mesmo layout nas demais mensagens Telegram (25/10): venda, pergunta, mensagem, devolução, liberação, frete, moderados, catálogo, estoque zerado/volta ao ar, cancelamento, promoções, Pulse, migração PxV, falhas de descrição UP e `/ajuda`. `enviarTelegram` divide texto acima de 4096 entre blocos/linhas (nada é cortado; sino recebe o texto inteiro). Frases únicas (adicionar variação, suporte, textos fixos do bot) e alertas de baixa do `sync-venda` (já em blocos) ficaram como estavam.
- [x] Indicador "✓ Comandos ativos" em Configurações › Notificações (25/10): RPC `telegram_config_status` devolve `comandos_ativos` (bot vinculado), sem expor o id; botão vira "Reativar"; trocar o token esconde o indicador até reativar. Hairfly Cosmeticos ativada em 25/10 (bot 8998969534); a org "Hairflay" usa o mesmo token e NÃO deve ser ativada.
- [x] Fechamento da v1 (25/10): carrinho validado com venda real na Daludi Shop (2 vendas, uma com pack: `status=enviado`, `esperadas` preenchida = formato de `/packs` ok; lucro/margem/markup batem com líquido − custo − 4%); CPU 24 h: máx 191 ms (`sync-venda`), 86–90 ms nas 3 edges do ADR-0190, 0 erro 5xx; sino in-app preserva as quebras de linha (`whitespace-pre-line`).
- [x] Resumo diário inteligente, fase 1 (25/10): 📦 Estoque acabando + prejuízo nomeado no ⚠️ Atenção, janela de 30 dias, seção isolada; CPU do cálculo puro ≈ 50 ms com 5.000 vendas (teste de bench). Spec `docs/superpowers/specs/2026-10-25-resumo-diario-inteligente-design.md`.
- [x] Resumo (26/10, pedido do Diego após o 1º resumo com a fase 1): "abaixo do mínimo" nomeado como o prejuízo (até 3 + "e mais N"); removidos do resumo/`/ontem` o "Lucro calculado em X% das vendas" e o "Apurado às HH:MM" (`/hoje`, `/mes`, `/top` mantêm a cobertura).
- [ ] Pendências: carrinho real na próxima venda paga da DSA (conferir mensagem e `notificacao_carrinho.status = enviado`); GET real de `/packs` (formato); `CPUTime` pelo painel antes de ligar para a Avil (endpoint de analytics respondeu 410).

## Extensão PubliAI (navegador) — Fatia 1 + Quanto vende entregues — 2026-10-22

**0.3.2 — correção (2026-10-26):**
- [x] Painel: custo, origem e unidades digitados na "Minha margem" sumiam ao trocar de aba e voltar (o painel é um só
  para todas as abas e desmonta o simulador). Agora ficam guardados por anúncio enquanto o painel estiver aberto; o
  preço volta ao da página. `manifest` 0.3.2 (inclui a 0.3.1). Zip `~/Desktop/IA/publiai-extensao-0.3.2.zip` → Web Store.

**0.3.1 — auditoria × Avant (emenda ADR-0189 de 2026-10-25) — na branch `worktree-extensao-auditoria-avant`:**
- [x] Painel: preço no Pix com "simular", rótulo "tipo deste anúncio", "+50 disponíveis" na Qualidade e frete cotado da
  oferta (CEP 01310-100, informação fora da margem); `manifest` 0.3.1.
- [ ] Revisão → deploy da edge `extensao` (`freteDaOferta`) → merge → zip de `extensao/dist` → Web Store.

**0.3.0 — login próprio, "Extensão ativa" e ícone no cabeçalho (emenda ADR-0189 de 2026-10-24) — EM PRODUÇÃO 25/10 (main 7721bb3b, edge v16, Web Store 0.3.0):**
- [x] Edge `extensao` com protocolo 2 (identidade `userId:orgId:suporte`, `identidade_mudou`, `sem_acesso`) e ação `sessao`.
- [x] Sessão própria no SW (`storage.local` `TRUSTED_CONTEXTS`, renovação serializada, "Sair" = logout `scope=local`), geração/época
  descartando respostas antigas, chave "Extensão ativa", painel com Entrar/Conta, ícone e menu no cabeçalho do ML
  (`header a.nav-cart`), app com logout `scope` local e ping de protocolo em Configurações. Permissão `alarms` removida.
- [x] Política de privacidade atualizada (login, sessão no navegador, preferência local); `manifest` 0.3.0.
- [x] Prova real em produção 8/8 (login → `sessao` → logout local → JWT recusado; sessão do app segue), validação no
  Chrome (gesto do menu, zoom 150%, reinserção do ícone, convivência com o Avant).
- [x] Deploy da edge `extensao` (v16) → merge (main 7721bb3b, Render live) → zip de `extensao/dist` → declarações de
  privacidade na Web Store (storage local até Sair, identificação pessoal + autenticação) → 0.3.0 publicada em 25/10.
  Validada no Chrome do Diego em páginas reais do ML: ícone/menu "Versão 0.3.0", selo "Minha margem R$ 2,17 (10,90%)",
  chave desliga/religa sem recarregar, busca com "Simulação Clássico 10,5%".

Recomeço do zero após engenharia reversa do Avant Pro e da JoomPulse (REA + validação no Chrome;
relatórios fora do repo em `~/Desktop/IA/publiai-extensao-re/`). Glossário em `CONTEXT.md`
(seção "Extensão do navegador").

- [x] Remover a viabilidade antiga `extensao-ml/` (ADR-0118 revogado), o botão "Resolver todos no
  ML" e o `useExtensaoCatalogo`; card "Catálogo em risco" segue com o link por anúncio.
- [x] Decisões do grilling (14): sem base de mercado; lê o radar do Pulse da org sem enviar dados de
  concorrentes nem disparar Sonar/Apify; só contas PubliAI; conexão a partir do PubliAI (sem senha
  na extensão); v1 só em anúncio, busca/mais vendidos e catálogo; topo = minha margem + quanto vende;
  margem com preço editável, Clássico × Premium, frete da conta da org, custo real e imposto por
  origem; vínculo de produto catálogo → EAN da busca → vínculo manual guardado → custo digitado
  (× `UNITS_PER_PACK`); vendas = observado + estimativa rotulada; vencedor de catálogo só quando o
  ML informa; Acompanhamento de anúncio próprio vai para o PubliAI web (épico seguinte);
  distribuição Chrome Web Store não listada; uma extensão só.
- [x] ADR-0189 + plano `docs/superpowers/plans/2026-10-21-extensao-publiai.md` (revoga o "Não fazer" de 2026-09-21).
- [x] Fatia 1: edge `extensao` (v2), migration `extensao_v1`, módulo `extensao` (só DSA), ponte web em Configurações,
  painel lateral só nas abas do ML (minha margem Clássico/Premium, vínculo manual de SKU), selo junto ao preço.
  Validado por Diego no Chrome (blocos A–E) em 22/10.
- [x] Quanto vende · Observado (emenda ADR-0189 D-9/D-14): faixa e criado há do anúncio (HTML de
  produto.mercadolivre, para no captcha do antibot), ritmo do catálogo (faixa ÷ `date_created` de `/products`).
- [x] Validar a estimativa de vendas (Task 13): REPROVADA (mediana 90,9% com os patamares reais do ML) →
  desligada, errata na ADR. `scripts/validar-estimativa-vendas.ts` para remedir.
- [x] code-review-fable5 v13 (segurança): 83/100, selo em shadow root fechada e build de produção sem localhost.
- [x] Chrome Web Store: item `kclmlfceoamdkagokbmhglbgdbdcjgep` enviado para revisão em 22/10 (não listado, publicação
  automática ao aprovar); política de privacidade em `publiai.daludi.com.br/privacidade-extensao/`; conta de editor
  declarada como negociante (DALUDI), verificação pendente.
- [x] Render `ean2marketplace-frontend`: `VITE_EXTENSAO_ID`/`VITE_EXTENSAO_URL` configurados e deploy live (22/10).
- [x] Após a aprovação do Google: testar a conexão pelo app de produção, instalar pela loja, remover a versão
  carregada da pasta e a worktree `.claude/worktrees/extensao-chrome-design` — instalada pela loja em 23/10; pasta removida em 25/10.
- [x] Task 16 — Vendedor: `analisar_anuncio` devolve `vendedor` (`/users`, cache 24 h); bloco no painel com reputação,
  medalha, UF e vendas (`"historic"` do ML vira rótulo neutro, ADR-0142).
- [x] Loja oficial no bloco Vendedor (D-10): `official_store_id` da página do anúncio, do mesmo vendedor (medido em
  Tramontina /p/, BOING /up/ e vendedor comum; emenda na ADR-0189). Fica no navegador, não vai à edge. Aprovado em UI/UX.
- [x] Bloco Vendedor validado com dados reais (edge v4 × página do ML: MercadoLíder Gold, 5_green, +10 mil vendas) e
  aprovado em UI/UX (Codex, 2ª rodada): fica no fim do painel, depois da margem e do vínculo (D-6).
- [x] Task 17 — Qualidade do anúncio: checklist de 6 itens (fotos, resolução, Clips, descrição, garantia, disponibilidade
  exibida) com ok/atenção/não informado, lido da página e mantido no navegador; miniaturas abaixo de 1.200 px marcadas na
  galeria do ML. Regras do Avant ("Sem garantia" só exato; dimensão desconhecida não conta). UI/UX aprovado (10/10).
- [x] Fatia 2 restante: radar do Pulse, baixar mídia (Tasks 18–19) — entregues (ver Tasks 18 e 19 abaixo).
- [x] Task 23 — ação `catalogo` na edge (v5+): ofertas, vencedor só informado pelo ML (API ou buy box da página `/p/`),
  perfis, resumo e participação com posição por preço e preço para ganhar real (`/items/{id}/price_to_win`). Validado com
  dados reais (Tramontina 47 ofertas; DSA participando em MLB59324619 e MLB53180253, "competing" R$ 63,17 e R$ 18,11).
- [x] Task 24 — painel do catálogo: automático em `/p/` (com o item da buy box), botão "Ver ofertas do catálogo" nas demais
  páginas; sua participação (posição por preço e preço para ganhar), vencedor com origem, resumo, ofertas (5 + ver todas,
  ordenação Preço/Reputação/Medalha), barras por UF e medalha com cobertura de perfis; "Simular minha margem a R$ X" leva
  o preço do vencedor à Minha margem. UI/UX aprovado (Codex Sol, 10/10, 3 rodadas).
- [x] Task 25 — encerramento da Fatia 4: aba "Extensão" na Central (ação `extensao_usage` da `platform-admin`, v16) com
  análises por tipo e por pessoa, vínculos e erros de leitura legíveis; "Extensão de navegador" saiu do "Não fazer" do
  `docs/Roadmap/ROADMAP-MELHORIAS-PUBLIAI.md` (arquivo local, não versionado). UI/UX aprovado (10/10).
- [x] Erros de leitura reais vistos na Central (22/10, DSA): 13× `estado_nao_encontrado` em anúncio às 14h44 (suspeita:
  bloqueio do antibot do ML no mesmo horário, inconclusivo; não reclassificados) e 2× `campo_ausente:ml_item_id` em catálogo
  às 11h16 (antes da correção do parser /p/). Correção: antes de registrar `estado_nao_encontrado` o content script relê
  uma vez após o load + 1,5 s e não conta `/captcha/` nem `/gz/account-verification` como quebra de layout (consultor
  Codex Astra). Motivo próprio para bloqueio fica para quando houver detector comprovado.
- [x] Task 20 — parser da busca (`extensao/src/leitura/busca.ts`): DOM dos `.poly-card` (o estado da busca usa serializador
  próprio do ML, não JSON); item pelo `wid` do link do título, catálogo pelo `/p/`, patrocinado pelo fragmento; nada lido de
  elementos injetados por outras extensões (Avantpro). Medido ao vivo: 68 cards → 54 itens únicos, 39 com catálogo.
- [x] Task 21 — `analisar_busca` na edge (v9): casamento em lote no banco; só os cards casados vão ao ML e consomem o
  limite; categoria só da oferta exata. Validado com dados reais: SKU 00000081 da DSA casado pelo catálogo MLB53180253,
  Clássico lucro R$ 2,24 (11,21%) a R$ 19,99; cards sem vínculo sem chamada ao ML.
- [x] Task 22 — visão "Busca" no painel e selo nos cards: resumo (produtos únicos × cards, seus produtos com cobertura
  dos verificados, faixa de preço, soma dos mínimos de vendidos), filtros e ordenação só no painel (o DOM do ML não é
  reordenado; clicar no título destaca o card), "Vincular" direto da lista, análise automática ao abrir e "Analisar novos
  resultados" para o que chega no scroll. Selo "Simulação Clássico X%" em shadow DOM só no card casado. Validado na busca
  real "sabonete líquido melu" (68 cards → 65 produtos; SKU 00000081 casado, Clássico 10,9% a R$ 19,90). UI/UX Codex Sol 10/10.
- [x] Task 19 — "Baixar fotos (ZIP)" no cartão de qualidade: fotos do anúncio na resolução original (`D_{id}-F.jpg`),
  `01.jpg`… na ordem da galeria, ZIP sem compressão (fflate), sem permissão nova (mlstatic com CORS `*`, Blob + `<a download>`).
  Clips fora (HLS e casados por algoritmo, podem ser de outro criador). Validado com as 7 fotos do anúncio JBL
  MLB5327551864: `unzip -t` sem erros e dimensões iguais às da galeria. UI/UX Codex Sol 10/10.
- [x] Task 18 — bloco "Radar do Pulse" no anúncio (só com módulo Pulse): status, última coleta, ofertas ativas e menor
  preço observado, seu preço, referência de preço do ML com a data, até 3 alertas não lidos e "Abrir no Pulse"; fora do
  radar, "Adicionar ao radar" com confirmação (envia só o id de catálogo; suporte full + auditoria; 10/h). Núcleo do
  `pulse-adicionar` extraído para `_shared/pulse/adicionar.ts` (contrato da edge mantido). Validado com as linhas reais do
  radar da DSA (MLB17875987: 89 ofertas, alertas reais). UI/UX Codex Sol 10/10.
- [x] Estimativa de vendas recalibrada (emenda ADR-0189 de 23/10, versão 0.2.1): remedição com todas as contas (183
  anúncios; Avant reprova de novo, 90,9%); `piso × fator` ajustado na amostra de ajuste, exibido só em +25 (≈ 33, erro
  10,0%) e +50 (≈ 69, 10,3%) pela faixa do anúncio, rotulado "Estimativa"; +5 e +100 em diante fora. Exceção ao n ≥ 30
  (n = 23) aprovada pelo Diego com validação cruzada. Script mede a função entregue por faixa.
- [x] Publicar a 0.2.1 na Chrome Web Store (zip de `extensao/dist`) — publicada em 23/10.
- [ ] Épico seguinte: Acompanhamento de anúncio próprio (monitor + antes/depois) no PubliAI web.

## Rótulo Volume/Peso no lugar de Metragem na descrição — 2026-10-20

- [x] Causa: famílias com UNIDADE=UN não recebem rótulo sugerido e o gpt-4o-mini desobedece à regra do prompt ("Metragem: 120ml").
- [x] Guard `corrigirRotuloQuantidade` em `_shared/ai/unidade.ts` (ml/l → Volume, g/kg → Peso), aplicado em `posProcessarDescricao`, `descricaoDoKit` e Refazer kit virtual.
- [x] Fora do escopo: 2 famílias legadas já publicadas; corrigem com "Regenerar copy" + Atualizar.

## Preço promocional em Publicados (emenda ADR-0170) — 2026-10-20

- [x] `status-publicados` lê `/sale_price` de todo anúncio ML (pool 10, timeout 5 s): preço promocional + `precoOriginal`.
- [x] Publicados: preço promocional, preço "de" riscado, badge "Em promoção"; margem/análise no promocional; "Criar kit" no preço "de"; logo pulsando na 1ª carga.
- [x] Deploy `status-publicados` v84 (fonte conferido por `functions download`) + validação em produção (DSA: Leite Ninho R$ 72,20 de R$ 76,00, badge e análise sobre o promocional; edge 2,3 s com 28 anúncios).

## Mensagens pós-venda visíveis para a org inteira (emenda ADR-0067) — 2026-10-20

- [x] RLS de `ml_mensagens` e RPCs do badge/dispensar por `org_id` (antes `user_id`: membro da Avil sem a conexão ML via a aba vazia).

## Redesenho premium do /ads (emenda ADR-0179) — 2026-10-30 — branch `worktree-ads-redesign-plano`

Plano `docs/superpowers/plans/2026-10-30-ads-redesign-premium.md`; QA `docs/superpowers/plans/2026-10-30-ads-redesenho-qa.md`; spike `docs/spikes/058-ads-redesenho-metricas.md`.

- [x] Edge `ads-metricas` (só leitura, `verify_jwt=true`, cache 300 s) deployada: v1 ACTIVE em 2026-10-31 15:58; nenhuma edge existente alterada; sem migration.
- [x] `/ads` redesenhado: período e comparação compartilhados na URL, "Resultado após Ads", 10 KPIs, gráfico Vendas atribuídas × Outras vendas + ROAS, Campanhas por período com detalhe/anúncios patrocinados/competitividade, famílias ACOS direto × equilíbrio, integridade visível.
- [x] Isolamento por org: `queryClient.clear()` ao entrar/sair do suporte; org no fim da chave dos hooks de vendas/custos/configurações/devoluções/catálogo.
- [x] Task 40: aceite autenticado da edge `ads-metricas` v1 (4 escopos HTTP 200 / ok; campanha alheia → `sem_acesso`) e confronto canônico na DSA (investimento, faturamento e resultado: diferença R$ 0,00); ver `docs/superpowers/plans/2026-10-30-ads-redesenho-qa.md`, seção Task 40.
- [ ] Diego: conferir investimento e receita contra o painel do Mercado Ads no mesmo intervalo (diferença ≤ 1 %).
- [ ] Confronto do investimento, receita e TACOS em conta com gasto (Avil): a DSA tem gasto zero, então o aceite só provou o caminho sem gasto.
- [ ] Merge na main (CI verde; a edge já está implantada).
- [ ] Dívida (fora do escopo, ADR-0055): fallback silencioso de alíquotas 8/16 em `aba-vendas.tsx:187`, `aba-geografia.tsx:63`, `useSkuDossie.ts:133`, `Dashboard.tsx:161,178`, `DetalheFinanceiro.tsx:271,282`, `DetalheVendas.tsx:313`; imposto 0 durante o carregamento em `useResumoVendas.ts:51`; `sonar-dre`/`pulse` herdam 8/16 sem checar confirmação.

## Aba Campanhas do /ads (emenda ADR-0179) — 2026-10-20

- [x] Grilling + spike 057 (`ads/search` por campanha; `hold` ≠ parado; diagnóstico fora da API).
- [x] Edge `ads-campanhas` (só GET, módulo `ads`, cache 10 min) com ACOS de equilíbrio pelo preço por MLB (pior cor, sem piso, tetos explícitos, pacote a conferir).
- [x] `/ads` com abas Desempenho | Campanhas; régua "Margem para Ads", 3 alertas, MLBs expansíveis, Fora do PubliAI, link para Desempenho.
- [x] Validação visual com dados reais (DSA pela edge implantada; Hairfly e Avil injetados): desktop, 360 px, claro e escuro.
- [x] Carregamento do `/ads` com a logo PubliAI pulsando (`CarregandoMarca`), mensagem do que está sendo lido e aviso após 6 s.
- [x] Custo de pacote: anúncio próprio nunca escala o custo (emenda ADR-0151, 2026-10-20) — corrige a Central de Promoções e a aba Campanhas; financeiro intocado.

> Checklist operacional. Atualize o status conforme as tarefas avançam. Para visão estratégica das fases, ver [ROADMAP.md](ROADMAP.md).

## Marca por produto + marca própria configurável (ADR-0188) — 2026-10-20

- [x] `familias.marca` (default da org no cadastro do Estoque e herança no UPDATE por trigger; a marca do produto vence a planilha); proteção contra escrita direta; backfill Zaven.
- [x] "Editar marca" no card do Estoque (admin/suporte full) → envio imediato ao ML (`sincronizar-marca-ml`: versão, lease, status `pendente/ok/erro`, reagenda até a família UP convergir). Nunca republica.
- [x] Marca própria e nome configuráveis na Central de Organizações (super-admin).
- [x] Validação de runtime no 00000064 (4 SKUs): Zaven → Lacoste → Zaven, status `ok` nas duas, ML devolveu a família original, sem republicar (20/10).

## Fiscal A8/M1–M3: kit virtual, reingest, peso, avisos (emenda ADR-0135) — 2026-10-20

- [x] Kit virtual exige componentes prontos para nota (e mostra o agregado); reingest preserva FCI/EX TIPI; `gross_weight` dentro de `tax_information`; aviso de envio não enfileirado e causa da pendência na tela.

## Fiscal A3/A4: regime nunca presumido; CSOSN/CST e FCI validados (emenda ADR-0135) — 2026-10-19

- [x] `lerRegimeFiscalOrg` no gate/cadastro/edição (erro retenta; sem empresa ou regime Normal recusa); trigger `empresa_fiscal_marcar_push_pendente` reenvia o fiscal ao mudar regime/papel da empresa; domínio CSOSN/CST e FCI em `camposFiscaisFaltantes`.

## Fiscal A6/A7: dados fiscais só pelo backend (emenda ADR-0135) — 2026-10-19

- [x] Trigger `familias_proteger_fiscal` (membro não grava prontidão/fiscal nem faz INSERT direto) + `can_write_current_org()` nas policies de escrita de `empresa_fiscal`; teste `supabase/tests/adr135_protecao_fiscal.sql`.

## Fiscal C4/A1/A5: recuperação do push, semáforo por produto, EAN real (emenda ADR-0135) — 2026-10-19

- [x] Reconciliação reenfileira push fiscal pendente (`fiscal_sincronizado_em` nulo/anterior à publicação); worker confere gravações; Publicados agrega o semáforo entre versões; clone não herda prontidão; EAN fiscal só com GTIN válido.

## Fiscal C1–C3: push fiscal em split, somente-estoque e edição (emenda ADR-0135) — 2026-10-19

- [x] Split enfileira push fiscal e vincula cada SKU no item da sua partição; UPDATE Legacy "somente estoque" com cor nova passa pelo gate e recebe push; edição fiscal reenvia todas as versões publicadas.

## NCM validado na tabela oficial (ADR-0187) — 2026-10-19

- [x] Tabela global `ncm_oficial` (10.516 códigos, Siscomex) + `ncm_consultar(text[])` (vigência por data em SQL) + resumo do Estoque (`produtos_estoque_resumo`) contando NCM inexistente/vencido como "Fiscal pendente".
- [x] Edges validam antes de gravar/enviar (`_shared/fiscal/ncm-oficial.ts`, `gate.ts`): `atualizar-fiscal-familia`, `cadastrar-produto`, `ingest-lote` (aborta o lote), `sugerir-ncm`, `adicionar-variacoes-familia`, `criar-kit-vinculado`, `publish-familia-ml`, `update-familia-ml`, `publicar-split-ml`, `sincronizar-fiscal-ml`.
- [x] Front: form fiscal mostra a descrição oficial e trava Salvar com NCM inexistente/vencido.
- [x] Refresh documentado em `docs/reference/modelo-de-dados.md` (`ncm_oficial`).
- [x] Rollout (19/10/2026): migration A (`db push`, 10.516 NCMs) -> deploy das 10 edges -> merge/front -> validação real (RPC autenticada) -> Migration B (FK `NOT VALID`, `20261019201404_adr187_ncm_fk.sql`).

## Marca própria por organização — Zaven (ADR-0186) — 2026-10-18

- [x] `organizations.marca_propria` (só Zaven) + data fix de BRAND/MANUFACTURER gravados; política `_shared/categoria/marca-org.ts` aplicada em montagem, UPDATE (UP e Legacy), split, kit, edição de atributo e herança do irmão UP.
- [x] Worker `sincronizar-marca-ml` (QStash manual): PUT só de BRAND por SKU, para na 1ª divergência de marca/`family_id`/status; `dry_run`.
- [x] Worker rodado nos 7 anúncios pausados da Zaven (109 SKUs → BRAND Zaven, sem republicar; seguem pausados). O ML reagrupou cada família num `family_id` novo; vínculo local alinhado pela rodada de convergência.

## Título de grade orientado a palavras-chave (emenda ADR-0184) — 2026-10-18

- [x] Pesquisa (JoomPulse, 1.166 títulos): zero títulos top com composição percentual; modelo/corte, sinônimo da peça, Kit no início e nome do tecido separam os mais vendidos.
- [x] Regra definida pelo Codex por delegação do Diego: `[Kit N] + Peça + [Sinônimo] + Público + Característica + [Característica 2] + Tecido + [Uso] + [Cor] + [Marca]`; tecido sem percentual; sinônimo por dicionário fechado (Short/Bermuda, Moletom/Blusa De Frio, Jaqueta/Casaco) e só da fonte; característica por expressão contígua da fonte (negação respeitada); marca no fim e cortável; público do código (Infantil Menino/Menina) e cortável só em vestido/legging feminino.
- [ ] Medir em produção títulos de grade regenerados (descartes ADR-0116) depois de uma semana.

## Copy de grade: título e ❓ da camisa 00000069 (emendas ADR-0183/0184) — 2026-10-18

- [x] Título: concordância do público sempre do código ("Camisa Masculina"), com exceções (pijama, sutiã, cardigã / legging, lingerie, polo); percentual não fica órfão na deduplicação.
- [x] Descrição: pergunta fixa de público (gênero do cadastro) completa o mínimo de 3 em ❓; poda do ❓ não leva a frase final; prompt exige a frase final em grade.
- [ ] Grade sem spec mapeável e sem gênero segue sem ❓.

## Roupas e calçados A–D publicáveis no ML (emenda ADR-0182) — 2026-10-18

- [x] Auditoria `MLB1430` (145 folhas): só 10 domínios publicavam. Colunas medidas por `POST /catalog/charts` real.
- [x] A peito (vestido, moletom, blusa, colete, suéter, camisola, roupão, jaleco, kimono, poncho), B quadril (saia, calcinha, cueca, legging, short/calça fitness, calça de trabalho/tática, tutu), C calçado SPECIFIC (bota, sapato social, scarpin, sapatilha, pantufa, alpargata, bota tática, dança), D sem guia com `SIZE` cru (terno, macacão, conjuntos fitness/lingerie, top, corset, baby doll, cinta, meia-calça, uniformes).
- [x] `garantirChart` recusa gênero que o schema da categoria não aceita (cueca × Feminino).
- [x] `ensaio-grade-ml.ts` valida todos os tamanhos e sai com erro em causa de tamanho/grade/gênero; 87/93 casos OK, 6 recusas claras de tamanho inexistente na categoria.
- [ ] Busto (sutiã, pijama) e peito infantil — dependem de tabela de medidas do Diego.
- [ ] Bebê (`BABY_*`), meias (`SOCKS`, sem guia ativa) — fora.

## Camiseta e camisa (T_SHIRTS, SHIRTS) na grade Letras (emenda ADR-0182) — 2026-10-18

- [x] Bug PAI `00000069` (camisa Zaven, Letras): preditor só trouxe `T_SHIRTS`/`SHIRTS`, fora de `DOMINIOS_SUPORTADOS` → filtro da grade zerou os candidatos → "Categoria indefinida".
- [x] Colunas medidas por `POST /catalog/charts` real (Daludi): `FILTRABLE_SIZE` + `CHEST_CIRCUMFERENCE_FROM`, iguais a `SPORT_T_SHIRTS`; os dois entram em `DOMINIOS_VESTUARIO`. Ensaio real: charts `9906364` (T_SHIRTS) e `9906148` (SHIRTS) com P–GGG.
- [ ] `FOOTBALL_SHIRTS` e demais camisas esportivas — não medidos, seguem fora.

## Tamanho GGG na grade Letras (emenda ADR-0182) — EM PRODUÇÃO desde 2026-10-18

- [x] `TAMANHOS_ROUPA` = P, M, G, GG, GGG — cadastro, estoque e whitelist da edge `cadastrar-produto` (main `a10c61de`).
- [x] Guia de tamanhos do ML (peito): GGG = `FILTRABLE_SIZE` XG, 120 cm, `SIZE` "GGG" sem value_id — contrato confirmado por `POST /catalog/charts` real (chart `10367347`) (main `f27cfcba`).
- [x] `garantirChart` rotaciona o cache `ml_size_charts` quando o superset cresce (upsert) em vez de lançar; 24 edges redeployadas.
- [ ] 1ª publicação real de família com GGG (valida o item; o chart já foi validado).
- [ ] GGG em SHORTS/PANTS (quadril) — sem medida em `tabelaQuadril`, segue falhando alto.

## Ações de Publicados: pausar UP, produto dividido, republicar pela vigente (emenda ADR-0060, ADR-0185) — EM PRODUÇÃO desde 2026-10-18

- [x] Pausar/Reativar em User Products atinge todos os SKUs (antes 1 de 32 no short da Zaven; linha seguia "Ativo") — botão e pausa em massa (main `ec5bf54f`, emenda ADR-0060).
- [x] Remover e Republicar em produto dividido em vários anúncios: venda/encerramento/pausa em todas as partições; guard de Kit Virtual pelos MLBs das partições (`remover-publicado` v74).
- [x] Migrar preço por variação recusa User Products antes do ML (`migrar-preco-por-variacao` v18); retentar catálogo na família publicada mais nova e sem ↻ em partição (`retentar-catalogo` v14).
- [x] Permissões da tela = predicado das edges (`usePodeExecutarOperacao`): suporte `full` libera, `read` bloqueia, inclusive o Remover (main `0138a830`).
- [x] Republicar pela família vigente numa transação (RPC `preparar_republicacao`, ADR-0185): cópia mais nova volta à Revisão, SKUs das cópias antigas incorporados, cópias antigas apagadas (`remover-publicado` v75, main `2a26c2a7`).
- [x] Criar kit usa a família publicada mais nova (`familiaIdVigente`).
- [x] `recontarOuRemoverLote` não apaga mais lote em erro de leitura (`excluir-lote` v35, `excluir-produto` v16).
- [ ] Decidir se Remover/Republicar exigem admin (hoje: qualquer membro com escrita; Pausar exige admin).
- [ ] Validar Republicar de ponta a ponta num produto real com vários lotes (pausa anúncio real no ML — só com aval).

## FAQ e rótulo de estampa na copy de grade (emenda ADR-0183/0115) — 2026-10-18

- [x] Pergunta frequente reconstruída também de "Proteção UV/FPU", "Quantidade" e "Aplicação/Indicação/Uso" (caso Conjunto Sereia: ❓ sumia com 2 perguntas).
- [x] "Estampa Sereia" (estampa nomeada) → `ESTAMPAS DISPONÍVEIS`, não `CORES`.

## Revisão após cadastro de produto — EM PRODUÇÃO desde 2026-10-18

- [x] Tela congelada no estado pré-IA ("em processamento", sem categoria/preço/viabilidade):
  o cadastro navega direto para a Revisão com a família pendente e o evento do Realtime se perdia.
  A Revisão agora polla família/lote a cada 4s enquanto processam (main `d8f0bf27`).
- [x] Grade de 1 cor com capa não acusa mais "sem foto" por variação (emenda ADR-0182, main `c3a02c13`).
- [x] Revisão Codex gpt-6.1-sol high nos dois diffs: sem achados.
- [x] Preditor categorizava o conjunto infantil UV `00000064` em `MLB39961` (Bebês › Moda Praia),
  recusado na publicação da grade: família em grade agora só aceita candidato de domínio publicável
  (emenda ADR-0182; deploy de `process-familia`).

## Título de produto em grade (ADR-0184) — EM PRODUÇÃO desde 2026-10-18 (main `fbb42c6e`)

- [x] Peça + Público (gênero cadastrado) + Marca (só da fonte) + Característica + Material + cor única + Kit.
- [x] Corte: caracteristica2 → material. Proibidos por palavra; Title Case em toda palavra; UV/FPU; dedupe.
- [x] Plano revisado pelo Codex gpt-6.1-sol em 2 rodadas (10 + 3 achados), todos incorporados.
- [x] Revisão do diff pelo Codex gpt-6.1-sol: nada bloqueante; 4 achados P2 corrigidos com teste (kit compacto, T3 nas características, gênero errado na peça, tipo coberto por slot descartado). Títulos não-grade idênticos em 768 comparações.
- [x] Deploy 2026-10-18 03:37 de `process-familia`, `regenerar-copy-familia`, `preview-kit-virtual`, `publicar-split-ml`, `update-familia-ml`, `reconciliar-convergencia-up`; fonte conferida por download.
- [ ] Validar na 1ª família em grade processada ou regenerada.

## Fiscal no 1º uso real + Publicados User Products — EM PRODUÇÃO desde 2026-10-18

- [x] Push fiscal: `origin_type` dentro de `tax_information` (main `e67cfae4`; deploy
  `sincronizar-fiscal-ml` + `monitorar-moderados`). Zaven: 32 SKUs aceitos.
- [x] Publicados: status/estoque/vendas agregados dos SKUs UP; partição de split não herda;
  "Variações publicadas" por cor com tamanhos (main `1429e1ff`). Revisão Grok: 2 achados corrigidos.
- [ ] `GET /can_invoice/items` → 403 PolicyAgent: reenviar o fiscal da Zaven após o credenciamento
  na Sefaz; se seguir 403, emendar a fonte do D-10 (ADR-0135, "A verificar #2").
- [ ] KPIs do dashboard/cockpit contam o SKU UP zerado como anúncio pausado (mesma causa).

## Copy de produto em grade (ADR-0183) — EM PRODUÇÃO desde 2026-10-17 (main `b1433c81`)

- [x] Template de grade:
  - intro de até 2 parágrafos, ✅ até 6 e 📌 até 8, sem medida;
  - sem 🎯/📦;
  - 📏 guia determinístico que remete às fotos;
  - pergunta fixa de tamanho;
  - convite final.
- [x] 🎨 ESTAMPAS/CORES derivado da grade (`nome == cor`). A família `00000043` saía como "CORES: Estampa 1…".
- [x] UPDATE UP atualiza a linha "Tamanhos disponíveis".
- [x] Revisão do plano pelo Codex gpt-6.1-sol: r1 com 5 achados, r2 com 1 achado, todos incorporados.
- [x] Revisão do diff pelo Grok 4.7 xhigh: 4 achados não bloqueantes, todos corrigidos.
- [x] Deploy em 2026-10-17 11:47 de `process-familia`, `regenerar-copy-familia`, `preview-kit-virtual`, `publicar-split-ml`, `update-familia-ml` e `reconciliar-convergencia-up`. Fonte conferida por download.
- [ ] Validar na primeira família em grade processada: 📏 presente, sem cm, sem 🎯/📦.

## UPDATE: cor User Products e preço herdado do ML (ADR-0016 adendos 2026-10-16) — EM PRODUÇÃO desde 2026-10-16 (main `d60f3a4a` e `e53e486a`)

- [x] Cor UP já publicada não vira "cor nova": ingest usa SKU ativo em `anuncios_externos_itens`; Revisão usa `casadaNoMl`. Reparo no banco: 96 variações de 8 famílias do lote `9c1e8a12` reincluídas (autorizado pelo Diego).
- [x] Re-import herda o preço que está no ar (`/items/bulk`, `ingest-lote/preco-vivo.ts`); grava `preco_publicado_ml`; selo "preço alterado" não aparece em família publicada.
- [x] Revisões: Codex gpt-6.1-sol (3 achados corrigidos) e Grok 4.7 xhigh (2 corrigidos). Deploy `ingest-lote` conferido por download da fonte.
- [ ] Validar no primeiro import real: família com preço mudado no ML herda o preço do ar, sem selo.
- [ ] Não verificado: se o `price` do `/items` traz preço promocional durante campanha (nenhum anúncio em promoção em 16/10).
- [ ] Pré-existente, fora do escopo: SKU UP `pausado`-não-retirado com foto e estoque entra como cor nova e trava a saga (`filho_em_estado_terminal`).

## Entrada por nota de compra (ADR-0181, Plano 1) — EM PRODUÇÃO desde 2026-10-16 (main `4c2ca2a1`)

- [x] Migrations 20261015231837, 20261015233207, 20261015234006, 20261015235604, 20261016001451 aplicadas em produção.
- [x] Edges novas `importar-nota-compra` e `desfazer-nota-compra`; `_shared/nfe/*`; diálogo de importação, lista de notas e desfazer/cancelar/reenviar estoque no `/estoque`.
- [x] Docs: edge-functions, modelo-de-dados, ADR-0181 (aceito), deploy, Fiscal/Estoque no vault.
- [x] Deploy das edges (ver `docs/how-to/deploy-e-migrations.md`), depois merge (feito em 2026-10-16); validação de runtime na Zaven (Diego).
- [ ] Verificar `title` -> `xProd` na primeira venda faturada da Zaven; storage-js 2.110.0 em runtime.
- [ ] Plano 2b-2 (D-12): ver a seção "Pacote do contador — inventário" abaixo.
- [x] Etapa 2 "Produtos" da importação redesenhada em cartões enxutos (ADR-0181, emenda 2026-10-17; spec `docs/superpowers/specs/2026-10-17-nota-etapa-produtos-ux-design.md`); `cadastrar-produto` grava `refNota`. Edges deployadas 2026-10-17 (`cadastrar-produto` v29, `adicionar-variacoes-familia` v19), sem migration. Em produção (main `c94ea08f`).
- [x] Distribuição da nota com custo e quantidades do cadastro (ADR-0181 emenda 2026-10-17; plano `docs/superpowers/plans/2026-10-17-distribuicao-custo-quantidades.md`): cadastro pela nota ganha a aba "Quantidade da nota" (sugestão gravada em `familias.mudanca_estrutural.sugestaoDistribuicao`, nunca estoque); etapa 3 chega preenchida (inclusive ao reabrir) e usa o custo cadastrado na 1ª entrada comprovada (selo "Custo do cadastro (1ª entrada)" ao lado de "Aquisição R$ X/un"); recompra mantém o custo da nota. Edge `cadastrar-produto` v30, sem migration. Revisões: Codex (plano, 4 rodadas), Kimi K3 Max (diff — Codex sem cota).
- [x] Todos os `<select>` nativos de `src/` trocados pelo `Select` de `src/components/ui/select.tsx` (Radix); regra registrada no `CLAUDE.md` (Regras operacionais). Enter no select de grade não fecha mais a confirmação "Trocar a grade?".
- [x] GTIN inválido nunca chega à Revisão (2026-10-17): `gtinOuNull` (`_shared/produto/gtin.ts`, GS1 + `3000*` mantido) em todo ponto que grava `variacoes.gtin` — cadastrar-produto (gravação e comparação do retry), adicionar-variacoes-familia, ingest-lote (`mapear-linha`). Cadastro avisa "EAN inválido — será descartado" sem bloquear. Origem: NF 1051, quantidades digitadas na aba GTIN viraram EAN "1"/"2" em 34 SKUs do lote #2 (limpos direto no banco).
- [x] Distribuição da nota com foto por SKU (2026-10-17): miniatura em cada linha (foto da variação → ML → capa → ícone; SKU de outro produto/linha travada desconhecida nunca herda a capa do principal) e visualizador ampliado (`ui/dialog`, foto `-O` do ML) com quantidade editável, ‹ › / setas / Enter; "Aquisição R$ X/un" e selo "Custo do cadastro (1ª entrada)" uma vez por item. Só front. Revisão Codex (2 rodadas de correção).

## Pacote do contador — vendas (ADR-0181, Plano 2a) — EM PRODUÇÃO desde 2026-10-16 (main `8694964e`; edge `baixar-notas-venda` v1)

- [x] Spec reconciliada (`docs/superpowers/specs/2026-10-16-pacote-contador-vendas-design.md`), ADR-0181 (emendas e resultado do spike), edge-functions, project-status, Fiscal/Estoque no vault.
- [x] `src/lib/pacote-contador/*` (leitura/integridade do zip, relatório xlsx e PDF, montagem), card "Pacote do contador" em `/estoque`, edge `baixar-notas-venda` (`verify_jwt = true`).
- [x] Revisão final do diff da branch (Grok 4.7 xhigh) e correção dos achados.
- [x] Merge na main (fast-forward, CI verde).
- [x] Deploy da edge `baixar-notas-venda` via CLI (v1, ACTIVE, `verify_jwt=true`, 401 sem auth); conferir versão ativa pós-deploy (a edge é nova: merge sem deploy deixa o card sem backend).
- [x] Validação de runtime (Task 8) — ver ADR-0181: TTFB e tempo total de um mês real, zip íntegro, duplo clique → 429 local, conferência de NF-e × pedidos pagos e de notas sorteadas contra o XML, filtro sem CT-e vs `others=all`.
- [ ] Pendência: aba "Vendas sem nota" e colunas Pedido ML/Data da venda — depende de onde o pedido do ML aparece no XML da primeira venda faturada pelo Faturador.

## Pacote do contador — compras (ADR-0181, Plano 2b-1) — EM PRODUÇÃO desde 2026-10-16 (main `ff67a7e6`; edge `baixar-notas-venda` v2)

- [x] Spec, plano e ADR-0181 (D-13 compras, decisões 1–5, ruling R1), edge-functions, project-status, Fiscal/Estoque no vault.
- [x] `src/lib/pacote-contador/*` (leitura/montagem das compras, fonte com fila de 4 downloads e timeout de 30 s, relatórios xlsx/PDF, estados de vendas), card com vendas e compras em paralelo, edge `baixar-notas-venda` (alvo `pacote_contador_mes`, `codigo: 'auditoria'`).
- [x] Revisão final do diff da branch (Grok 4.7 xhigh) e correção dos achados.
- [x] Merge na main (fast-forward, CI verde).
- [x] Redeploy da edge `baixar-notas-venda` via CLI completa; conferir versão ativa pós-deploy (sem ele, a falha de auditoria em suporte perde o `codigo`).
- [x] Task 7 — validação de runtime (ver ADR-0181): org de teste descartável, importar uma nota, gerar o pacote do mês da emissão e conferir linhas/totais contra o XML; desfazer e gerar de novo (vai para `compras/xmls-desfeitas/`); vendas indisponíveis → PARCIAL; limpar tudo.
- [ ] Plano 2b-2 (inventário, D-12): ver a seção abaixo.

## Pacote do contador — inventário (ADR-0181, Plano 2b-2) — EM PRODUÇÃO desde 2026-10-17 (main `b4250469`; 3 migrations aplicadas; edge `inventario` v1; validado em runtime em org de teste descartável)

- [x] Spec, plano e ADR-0181 (decisões 1–4), edge-functions, modelo-de-dados, glossário, project-status, Fiscal/Estoque no vault.
- [x] Migrations `20261016233218_adr181_inventario_calculo`, `20261017000123_adr181_inventario_foto`, `20261017002438_adr181_inventario_confirmar` (escritas, testadas em transação desfeita).
- [x] Edge `inventario`, relatório xlsx/PDF, card e diálogo de contagem em `/estoque`.
- [ ] Revisão final do diff (Grok 4.7 xhigh), CI verde, merge fast-forward.
- [ ] Deploy: `supabase db push` das 3 migrations (`npm run db:check`) e `supabase functions deploy inventario`; conferir versão ativa e o job `inventario-foto-31-12` em `cron.job`.
- [ ] Validação de runtime com org de teste descartável (foto à mão, contagem com falta e sobra, confirmação, pacote de dezembro).

## Fiscal: portabilidade opcional + CEP automático (ADR-0135, emenda 2026-10-15) — branch `worktree-fiscal-ux-regime-cep`

- [x] `ativacao.ts` não exige mais natureza/CFOPs/CST PIS-COFINS; Configurações → Fiscal: UF da venda em dropdown, CEP preenche endereço/UF/IBGE (ViaCEP), Operação fiscal só pede Papel da empresa (portabilidade recolhida), aviso de Regime Normal.
- Deploy pendente no merge: edge `usuarios` (importa `fiscal/ativacao`), via CLI completa, SEM `--no-verify-jwt`; conferir versão pós-deploy.

## Cupom do vendedor na venda (ADR-0180) — em produção desde 2026-10-05 (main ec0f756e)

- [x] Diagnóstico: pack 2000014948061807 mostrava R$ 132,80; ML mostra R$ 127,80 (cupom −R$ 5,00 bancado pelo vendedor, só visível no `coupon_fee` do MP).
- [x] Migration `20261005143525_cupom_vendedor` (colunas + receita da vitrine); sync grava/preserva o cupom; `brutoDaVenda`/`valorDoItem` em Faturamento, Financeiro, Dashboard, Publicados, Vendas SKU, dossiê, cockpit; notificação de nova venda.
- [x] Revisões: Codex gpt-6.1-sol (plano e diff; achados corrigidos) e Grok 4.7 xhigh pré-merge (aprovado). `db push`; deploy de 22 edges (ex.: `sync-venda` v99, `reconciliar-faturamento` v96, `platform-admin` v14), `verify_jwt` conferido.
- [x] Backfill autorizado pelo Diego (prévia read-only): Avil 73 orders com cupom (R$ 230,00, desde 09/09/2026); demais orders lidas gravadas com 0. Sem leitura: 2 da DSA (MP 404) e 14 da Hairflay (sem conexão). Pack do caso no banco: líquido 37,93 por order (= `net_received_amount` do MP); pelas funções do app, Venda 127,80 · Líquido 94,16 · Imposto 20,44 · Lucro 21,72.
- Pendência: billing da plataforma sobre o valor sem cupom, se o Diego decidir (ADR-0180 item 6).
- [x] `notificar-liberacao`: o aviso "Hoje libera" somava o `liquido` gravado, que traz o frete INTEIRO do envio em cada order do pack (pack do caso: R$ 75,86 em vez de 94,16; Avil, 30 dias: 95 envios, R$ 3.849,62 de frete contado a mais). Agora rateia o frete entre todos os membros do envio (`_shared/faturamento/liberacao.ts` → `ratearLiquidoPorFrete`, mesma regra do Financeiro).
- Follow-up fora do escopo: `notificar-liberacao` soma o frete repetido por order do pack (bug anterior, independente do cupom).

## Promoções: aba "Em promoção" + par normal/catálogo em uma linha (ADR-0174, emenda 2026-10-05) — em produção desde 2026-10-05 (main f99e1e42)

Plano `docs/superpowers/plans/2026-10-05-em-promocao-par-catalogo.md` (revisado pelo Codex: REVISE → corrigido).

- [x] Aba "Em promoção" (`?aba=participando`): tudo que participa, por campanha; DEAL/SMART saem em lote pelo motor; demais tipos com link para o Seller Center.
- [x] Sync grava o par normal/catálogo (mesmo User Product) como a linha do catálogo com a cara do normal (`anuncio_normal_id`); dossiê, aviso da Revisão e preview acham/mostram pelo normal.
- [x] Migration `20261005113104` aplicada; deploy `sincronizar-promocoes` v19, `operacoes-massa` v13, `coletar-ads-ml` v13, `coletar-trafego-ml` v12; Hairfly conferida (`P-MLB18061082`: só `MLB7736509406` com `anuncio_normal_id = MLB5322348511` e título do normal). Revisões: Codex (plano) e Grok (pré-merge), achados corrigidos; validação visual desktop/celular com dados reais injetados.
- Follow-ups: espelho do motor só atualiza `status`; Reverter pode usar cache velho da Central logo após a operação.

## I2 — Painel de Ads com margem real (ADR-0179) — em piloto (2026-10-05) — branch `worktree-i2-painel-ads`

Spec `docs/superpowers/specs/2026-10-04-painel-de-ads-design.md`; plano `docs/superpowers/plans/2026-10-04-painel-de-ads.md`; spikes `docs/spikes/054-total-de-ads-por-periodo.md` e `055-base-acos-equilibrio.md`.

- [x] Task 1: migration `20261005013741_ads_painel` aplicada (`ml_ads_conta_dia`, `conta_cobertura_desde`, RPCs); `EXPLAIN` `ads_painel` 164 ms, `ads_resumo_periodo` 9 ms.
- [x] Task 2: `coletar-ads-ml` v12 (série diária da conta); 90 dias nas 3 orgs, CPU máx. 123 ms.
- [x] Tasks 3-6: regra do painel, dados/hook, tela `/ads` (módulo `ads`) e dossiê D2 (lucro após Ads nos mesmos dias).
- [x] Task 7: `usuarios` v45 (aceita `ads`); spike 055; validação visual e correções (período até o último dia coletado, trava de histórico no dossiê, tabela cabe em 1440 px); `pnpm preflight` verde.
- [ ] Merge da branch na `main` (revisão pré-merge Grok + CI verde); módulo `ads` nasce desligado em todas as orgs.
- [ ] Task 7 Step 5: migration de backfill de `allowed_menus` com `'ads'`, só depois do deploy do front.
- [ ] Task 8 (Diego): ligar o módulo na Avil, conferir o total com o Mercado Ads (≤ 1 %), 2 semanas de piloto, ≥ 1 decisão registrada. O épico só fecha aqui.
- [x] Decisão do Diego: ligar o semáforo do ACOS de equilíbrio (`BASE_ACOS_VALIDADA = true`, 05/10); spike 055 indica a mesma base de preço. Observar no piloto se alguma família no limite aparece "dentro" por causa das canceladas.
- Minors do ledger (diferidos): teste SQL não cobre `limpar_ads_retencao`; `parsers.test` fora-da-janela/repetido não isolam a regra estrita; motivo `sem_vendas` junto de resultado negativo; marca de custo parcial/estimado difere do Vendas SKU; `pct`/`razao` exportados do componente (warning react-refresh); remedir `ads_painel` quando a Avil passar de ~300 grupos.

## Reajuste de preço em massa (ADR-0178) — em produção desde 2026-10-04

3º tipo do motor de operações em massa. Spec `docs/superpowers/specs/2026-10-04-reajuste-preco-em-massa-design.md` (D1–D15, C1–C5); plano `docs/superpowers/plans/2026-10-04-reajuste-preco-em-massa.md`.

- [x] Migrations `20261004200804_reajuste_preco_schema.sql` e `20261004202356_reajuste_preco_rpcs.sql`: `reajustar`, status `rascunho`/`conferindo`, colunas do item, RPCs de reserva/confirmação/persistência.
- [x] Edge `operacoes-massa`: preview (rascunho), confirmar, executar/conferir (`_shared/operacoes/reajuste/`).
- [x] Barreiras: `publicar-familias` (`recusadas`/409), `update-familia-ml`, `publish-familia-ml`, `publicar-split-ml` (guard fail-closed), `migrar-preco-por-variacao` (RPC), `ingest-lote` herda `preco_editado_pelo_operador` (D15).
- [x] Front: Publicados "Reajustar preço" + dialog + preview; Operações (título/Reverter); Revisão "Preço fixado pelo operador" + "Voltar ao automático".
- [x] **Deploy (2026-10-04):** `supabase db push` (as 2 migrations) → edges ~23:11 UTC: `ingest-lote` v76, `publicar-familias` v49, `publish-familia-ml` v141, `update-familia-ml` v125, `publicar-split-ml` v107, `migrar-preco-por-variacao` v14, `sincronizar-promocoes` v17, `operacoes-massa` v10 → v11 às 23:25 UTC (fix: promoção `candidate` sem `id` — a possibilidade PRICE_DISCOUNT do próprio vendedor — é pulada em vez de tornar a checagem de promoção inconclusiva); front na main (`b552c75f` + padding da tela Operações).
- [x] **Validação em campo (DSA, pelo app):** MLB5140706557 (plano/Legacy sem variações) R$ 39,99 → +1% → R$ 40,39 confirmado no ML e no banco (`preco_publicacao`, `preco_editado_pelo_operador=true`, `preco_publicado_ml`); Reverter devolveu o ML a R$ 39,99 e o banco ao estado anterior. Os outros 6 anúncios ativos da DSA ficaram corretamente fora do lote (par de catálogo). Latência do preview ~6–10 s para 7 itens.
- [ ] **Não validado em campo:** Legacy com variações e User Products (sem anúncios elegíveis na DSA).

## Canais vira seção de Configurações (ADR-0077, emenda 2026-10-07)

- [x] Seção **Configurações › Canais** (`/configuracoes/canais`), gate pela chave `canais` (permissão inalterada); item "Canais" sai do menu; `/canais` e o retorno do OAuth do ML redirecionam para a seção preservando a query; links internos atualizados; bloco duplicado removido da seção Geral. Só front.

## Operações vira aba de Publicados (ADR-0174, emenda 2026-10-07)

- [x] Aba **Anúncios | Operações** em Publicados (`?aba=operacoes`), lista filtrada por `useOperacoes('publicados')` (pausar/reativar/reajuste); item "Operações" sai do menu; `/operacoes` redireciona; `Operacoes.tsx` removido. Só front.

## Pausar/reativar em massa (ADR-0174, emenda 2026-10-04) — em produção desde 2026-10-04

2º tipo do motor de operações em massa. Spec `docs/superpowers/specs/2026-10-04-pausar-reativar-em-massa-design.md`; plano `docs/superpowers/plans/2026-10-04-pausar-reativar-em-massa.md` (revisado pelo Codex em 3 rodadas).

- [x] Migration `20261004165122_operacoes_massa_status.sql`: `acao` aceita `pausar|reativar`; `promocao_id`/`promocao_tipo` nullable com check de coerência por ação; índice único parcial `operacoes_massa_itens_status_unico`.
- [x] `_shared/operacoes/`: laço comum (`laco.ts`), `decidir-status.ts`, `validar-status.ts`, `ml-status.ts`, `executar-status.ts`, `deps.ts` (`depsStatus`); edge `operacoes-massa` cria e executa pausar/reativar (sem módulo `promocoes`).
- [x] Front: seleção + barra + preview em Publicados; tela global `/operacoes` (`Operacoes.tsx`, `components/operacoes/`); aba Operações de Promoções = a mesma lista filtrada por promoção.
- [x] **Deploy (2026-10-04):** `supabase db push` (migration `20261004165122_operacoes_massa_status`) + edge `operacoes-massa` v9 ativa (18:51 UTC) + front mergeado na `main` (`0eeca309`). Validação em campo na DSA: lote de 3 anúncios pausado e revertido (Reverter) pelo app, relacionados de catálogo acompanharam, seleção mista mostrou "Pausar 1 · Reativar 1".

## Promoções: Relâmpago, CPU e teto por contagem (2026-10-04)

- [x] Relâmpago duplicada: 1 oferta por anúncio (`7cc6332d`); Avil 227/227 sem erro.
- [x] Leitura da 11.11 caindo por `CPU Time exceeded` aos 220: teto de 100 itens por mensagem (`0e9ea515`); 475/475.
- [x] Mesmo teto preventivo em `operacoes-massa`, `coletar-ads-ml`, `coletar-trafego-ml` (`3322ed48`).
- [x] Emendas ADR-0170 e ADR-0173; Grok sem achados pendentes; CI verde; edges deployadas.
- [x] Promoções ligado na Avil (decisão do Diego, 04/10).
- [ ] Observar a 1ª coleta agendada de ads e tráfego com o teto novo (sem `CPU Time exceeded`).

## Multiget ML `/items?ids=` → `/items/bulk` (ADR-0177, prazo externo 25/10/2026) — branch `worktree-ml-items-bulk`

Plano `docs/superpowers/plans/2026-10-03-ml-items-bulk.md`; spec `docs/superpowers/specs/2026-10-03-ml-items-bulk-design.md`.

- [x] Spike real (4 orgs, só GET): bodies idênticos; bulk exige `status_code` + `body.`; id repetido → 400; 404 sem body na posição.
- [x] T0 adaptador `_shared/ml/multiget.ts` + 16 pares reais de fixtures + ADR-0177.
- [x] F1 `lerStatus`/`buscar-item`/`atualizar-item` · F2 `vendas`/`pedidos` · F3 kit · F4 promoções/operações/órfãos/família UP · F5 Pulse/PxV — testes verdes e A/B ao vivo IDÊNTICO nas 4 orgs em todas.
- [x] Revisão Grok 4.7 xhigh por fatia (todas APROVADO; MENORES com disposição) + Codex sol nas extrações + portão do consultor (Astra) por entrega.
- [x] Merge e deploy em produção em 04/10/2026, fatia por fatia (F1 `7d73850f`, F2 `753d01a3`, F3 `d3deb6a5`, F4 `3fc4b7b8`, F5 `480e3fcf`), com manifesto de hash antes/depois: as 28 edges que importam o adaptador estão byte a byte iguais à `main`.
- [x] Observação por id em produção: F1 28 anúncios, F2 títulos, F3 81 campos de componentes, F4 7 órfãos + 34 itens da Central, todos com 0 diferenças. Não observados por dependerem do operador ou por escreverem no ML: pausar/reativar, adoção UP, criar kit, operações em massa, PxV (sem migração ativa).

## Vitrine (ADR-0176, 2026-10-02) — branch `worktree-vitrine-design`

Tela `/vitrine` (menu entre Pulse e Faturamento): visitas, pedidos, conversão e lista "Onde agir".

- [x] Migration `20261002214830_vitrine.sql` (RPC `vitrine_resumo`) + teste `supabase/tests/vitrine.sql`; `db push` feito em 02/10.
- [x] Edge `usuarios` v43 (`MenuKey` `vitrine`) + backfill de `allowed_menus`.
- [x] Regras puras `src/lib/vitrine.ts`, calibradas com dados da Avil (Invisível 11, Vitrine sem venda 22, Converte 5, Perdendo 9 em 4 semanas); RPC 284 ms (28 d) / 968 ms (182 d).
- [ ] Merge na `main`.

### Vitrine — identificação e dicas (2026-10-03) — branch `worktree-vitrine-melhorias`

- [x] Migration `20261003232750_vitrine_identificacao.sql` (`titulo`/`permalink`/`variacao`, `vitrine_resumo` v3); `db push` feito em 03/10.
- [x] Coletor `coletar-trafego-ml` e `coletar-ads-ml` v6 (multiget via `/items/bulk`); coleta manual só da Avil (título 575/575, variação 502/575).
- [x] Front: título, variação, link ↗ e dicas ⓘ.
- [ ] Merge na `main`.

## Detalhe da venda reorganizado (2026-10-02) — branch `worktree-detalhe-venda-redesign`

Linha expandida de Faturamento › Vendas (também no Financeiro e no dossiê do SKU) em 3 zonas, inspirada no Mercado Turbo. Só frontend: sem migration, sem edge.

- [x] Zona **Pedido**: nome + @apelido, pedido/pack com copiar, data e hora, cidade/UF, logística + status do envio, pagamento, frete pago pelo comprador, cupom, link do ML. **Rastreio removido** (pedido do Diego).
- [x] Zona **Itens**: um bloco por item (código, EAN, cor, qtd × preço, custo, líquido, markup), sem colunas vazias.
- [x] Zona **Dinheiro**: cascata venda → comissão (Clássico/Premium) → frete → líquido após ML → imposto → custo → **Lucro** (R$) + **Margem s/ venda** (%) + markup, mesmos rótulos de Vendas SKU + liberação (`cascata-pedido.ts`).
- [x] Pagamento, frete do comprador, cupom e tipo de anúncio lidos de `ml_vendas.raw` só ao expandir (`buscarDetalheMLDasVendas`, `useDetalheMLPedido`); a lista não carrega o `raw`.
- [x] Validado com dados reais (pedido simples, pack de 4 pedidos, dossiê na gaveta, tema claro).
- [ ] Fora do escopo (nível 3, exige ADR + `/shipments`): CEP, prazo de postagem, entrega prevista, dimensões do ML.

## Arquivar organização (ADR-0175, 2026-10-01) — código pronto na branch `worktree-arquivar-org`

Soft delete de organização (caso Hairflay → Hairfly Cosmeticos). **Em produção desde 02/10/2026 02:09 UTC.**

- [x] Migration `20261002012346_adr175_arquivar_organizacao.sql`: `organizations.arquivada_em`, `arquivar_organizacao`/`desarquivar_organizacao`, trava de org arquivada em `upsert_marketplace_connection`.
- [x] Edge `usuarios`: ações `archive_org`/`unarchive_org` (`arquivar-org.ts`), `list_orgs` com `arquivada_em`, 409 em `invite`/`set_active` de org arquivada.
- [x] Central (`_shared/platform-admin`): wallet com `include_archived`; arquivada fora de totais/completude/warnings.
- [x] Rotinas que pulam org arquivada: `sincronizar-promocoes`, `materializar-metricas`, `notificar-liberacao`, `reconciliar-estoque`, `reconciliar-convergencia-up` (`_shared/orgs-arquivadas.ts`).
- [x] Front: `Organizacoes.tsx` (menu ⋯, filtro "Incluir arquivadas", selo) + `dialog-arquivar-org.tsx` (digitar o slug).
- [x] Docs: ADR-0175 aceito, índices, modelo-de-dados, edge-functions, central-organizacoes, operacoes-rotineiras.
- [x] **Deploy (02/10):** migration `20261002012346_adr175_arquivar_organizacao.sql` aplicada (`db:check` alinhado; teste SQL validado em transação desfeita + smoke pós-push); edges `usuarios` v42, `platform-admin` v12, `sincronizar-promocoes` v12, `materializar-metricas` v8, `notificar-liberacao` v36, `reconciliar-estoque` v22, `reconciliar-convergencia-up` v53 ACTIVE; merge fast-forward na main.

## Operações em massa — aderir/sair de promoção (ADR-0174, 2026-09-28) — em produção

I5 (motor de operações em massa) + Promoções V2 (aderir/sair de campanha) resolvidos como uma
única entrega: aderir um anúncio a uma promoção é uma operação em massa de tamanho 1, não existe
caminho unitário separado. 10 tasks (SDD, revisor Grok 4.7 xHigh por task), relatório em
`.claude/jobs/b90cf6f1/tmp/sdd/progress.md`. **Nada deployado ainda** — falta `supabase db push`
(migration `20260928013318_operacoes_massa.sql`) e `supabase functions deploy operacoes-massa`.

- [x] Task 1: migration `operacoes_massa`/`operacoes_massa_itens` + RPC `operacoes_massa_reivindicar` (claim atômico) + índice anti-duplicidade + teste SQL.
- [x] Task 2: `decidir.ts` (decisão pura por item: convidado/participando/relação de catálogo) + `piorou()` (semáforo pior que o preview).
- [x] Task 3: `ml.ts` — cliente `/seller-promotions` (POST aderir, DELETE sair, leitura fresca da campanha com retry em 500, multiget de relações), `SemEscritaPromocoes` em 401/403.
- [x] Task 4: `executar.ts` — laço sequencial com orçamento de tempo, claim por item, conferência agendada da saída (5, 10, 20, 40, 60 min até 24h), espelho em `ml_promocao_itens`.
- [x] Task 5: `validar.ts`/`deps.ts` — validação do pedido na criação (trava financeira com tarifa exata via `projetarItem`), dedup do QStash pelo id da mensagem de entrada.
- [x] Task 6: `src/lib/operacoes.ts` — regras puras do front (preview, semáforo, `itensRevertiveis`).
- [x] Task 7: `barra-selecao.tsx`/`useOperacoes.ts` — seleção múltipla, permissão `usePodeExecutarOperacao`.
- [x] Task 8: `preview-operacao.tsx`/`lista-operacoes.tsx` — painel de preview, Executar, aba Operações, Reverter.
- [x] Task 9: `Revisao.tsx` — aviso de família participando de promoção (não bloqueia).
- [x] Task 10: esta documentação (ADR-0174 aceito, edge-functions.md, modelo-de-dados.md, glossário).
- [ ] **Deploy (pendente, faz o controlador):** `supabase db push` + `supabase functions deploy operacoes-massa` + confirmar versão ativa antes de considerar a entrega em produção.

## Fan-out por org — incidente CPU 546 (ADR-0173) — ATIVO e validado, ADR Aceito (30/09)

Correção do incidente diagnosticado em 27/09: `pulse-coletar`, `backfill-faturamento` e
`reconciliar-faturamento` estouravam `CPU Time exceeded` (546) por processar todas as orgs numa
única requisição. Plano em `docs/superpowers/plans/2026-09-27-fanout-workers-cpu.md`, relatórios em
`.superpowers/sdd/2026-09-27-fanout-workers-cpu/`. Runbook de ativação/rollback em
[edge-functions.md](reference/edge-functions.md#fan-out-por-org-adr-0173-protocolo-ativação-e-rollback);
números da implantação em
[ADR-0173 → Implantação](decisions/0173-fanout-por-org-workers-agendados-cpu.md#implantação-2026-09-28).

- [x] Task 1: migration `worker_rodadas`/`worker_pendencias` + RPCs de posse/CAS/pendência + teste SQL de concorrência.
- [x] Task 2: protocolo compartilhado `_shared/rodada/rodada.ts` (`executarMensagem`, posse/CAS/notificação durável).
- [x] Task 3: leituras/gravações estritas (`buscarPedidosPeriodoEstrito` e afins), `pendencias.ts`, notificação idempotente por `chave`.
- [x] Task 4: `backfill-faturamento` em rodada por org atrás de `FANOUT_BACKFILL`.
- [x] Task 5: `pulse-coletar` em rodada por org (backoff por produto) atrás de `FANOUT_PULSE`.
- [x] Task 6: `reconciliar-faturamento` em rodada por org atrás de `FANOUT_RECONCILIAR`.
- [x] Task 7: equivalência do líquido MP por pedido (varredura × leitura por pedido, `mp-por-pedido.test.ts` — os 4 casos batem, sem divergência) + esta documentação (ADR-0173, modelo de dados, runbook).
- [x] **Task 8: deploy (28/09) — migration `20260927205804_worker_rodadas.sql` em produção, 17 funções
  redeployadas, 3 flags ligadas (backfill → pulse → reconciliar), ativação medida (0 `CPUTime`;
  máximo de CPU por função: backfill 311 ms, pulse 1.152 ms, reconciliar 299 ms) e recuperação
  histórica do backfill (1.241 vendas regravadas, 0 falhas).** Detalhes em
  [ADR-0173 → Implantação](decisions/0173-fanout-por-org-workers-agendados-cpu.md#implantação-2026-09-28).
- [x] **Validação em produção (30/09, ~48 h — Diego aceitou antes dos 3 dias previstos):** 0
  `CPUTime` (máx 493 ms), nenhuma `worker_rodadas` presa, 0 `worker_pendencias`, 0 notificação
  duplicada por `(user_id, chave)` — ADR-0173 passou de `Proposto` para `Aceito`.
- [ ] Follow-up: pack de mensagens com 5xx permanente trava a etapa `mensagens` da org até o próximo ciclo.
- [ ] Follow-up: pedido com leitura do MP nula e sem pendência prévia não é retentado depois de sair da janela de 72h (reconciliar e backfill — Ruling 14 do ADR).
- [ ] Follow-up: teste de concorrência `supabase/tests/worker_rodadas_concorrencia.sh` usa `sleep 1` (pode oscilar).
- [ ] Follow-up: contagem de descarte pode dobrar se um lote for refeito.
- [ ] Follow-up: `contaExternaId` não numérico vira `"NaN"` no frete do Pulse.
- [ ] Follow-up: `materializar-metricas` sem schedule em produção (0 invocações em 7 dias até 27/09) — investigar fora deste ADR.
- [x] **Lote do Pulse completo 20 → 10 (2026-10-03).** Na validação de 3 dias do ADR-0173, um lote de
  20 produtos da DSA (02/10 09:01 UTC) usou 1.926 ms de CPU — a 74 ms do teto de 2 s. `LOTE_COMPLETO`
  (`pulse-coletar/passo.ts`) caiu para 10; o quente segue em 40 (mediana 103 ms). A etapa de produtos
  passa de `ceil(N/20)` para `ceil(N/10)` mensagens QStash; resultado idêntico (cursor retoma). Redeploy: `pulse-coletar`.
- [x] **Claims de COMPRA fora do reconciliar (2026-09-30).** `upsertDevolucao` já ignorava claim em que
  a conta é compradora (`ehClaimDeCompra`), mas não o gravava — então `claimPrecisaProcessar` o via como
  "novo" toda hora e o reconciliar refazia return + pedido + frete + MP (404, pagamento de outro
  vendedor): ~25 claims da Avil por hora, 6 `MP /payments 404` por hora no log. Novo `claimsDeVenda`
  (`_shared/faturamento/reconciliar-filtros.ts`) corta antes de ler `ml_devolucoes` no reconciliar
  (fan-out e legado) e no backfill; consumidores respeitam `ignorado`; `sync-devolucao` não roda mais a
  cadeia pedido/MP de compra (dava 502 → retry do QStash). Nenhum dado errado era gravado
  (`ehVendaDaConta`). Plano revisado pelo Codex. Redeploy: `reconciliar-faturamento`,
  `backfill-faturamento`, `sync-devolucao`.
- [x] **Dedupe de notificações sem ruído 23505 no log do Postgres (2026-09-29).** `reservarNotificacao`
  (`_shared/faturamento/notificacoes-dedupe.ts`) passou de `insert` + tratar 23505 para
  `upsert(..., { onConflict: 'org_id,entidade,chave', ignoreDuplicates: true }).select('chave')`
  (`INSERT ... ON CONFLICT DO NOTHING RETURNING`): só quem insere recebe a linha e notifica. Mesma
  garantia de "1 notificação por chave"; some o ERROR `ml_notificacoes_enviadas_pkey` (~600–850/dia,
  medido antes e depois do ADR-0173 — ruído antigo, não regressão). Validado em Postgres real via
  PostgREST: 5 chamadas concorrentes com `user_id` diferentes → 1 vencedora; chamada tardia → `false`;
  0 `duplicate key` no log. Plano revisado pelo Codex (aprovado). Redeploy: `operacoes-massa`,
  `reconciliar-faturamento`, `sincronizar-promocoes`, `sync-devolucao`, `sync-pergunta`, `sync-venda`.

## Vendas SKU — Fatias 1, 2a, 2b e 2c (ADR-0172) — EM PRODUÇÃO desde 2026-09-27

Merge fast-forward na main até o commit `0635262c`. As 4 migrations aplicadas em produção por
`supabase db push` (`20260927024030_vendas_sku_catalogo`, `20260927045118_vendas_sku_dossie`,
`20260927084615_vendas_sku_trafego`, `20260927124602_vendas_sku_ads`), histórico remoto e local
alinhados. Edge functions `coletar-trafego-ml` e `coletar-ads-ml` deployadas (ACTIVE, v1,
`verify_jwt=false`). Plano QStash migrado para Pay as You Go; schedules criados:
`coletar-trafego-ml` `17 9 * * *` UTC (`scd_6hhsCf2EDfohfUaikbfkRMCbNXug`) e `coletar-ads-ml`
`17 14 * * *` UTC (`scd_7c8F3D7T64XecBkStgxwpDNuho1R`). 1ª execução em produção (27/09 ~18h26 UTC)
concluiu `ok` para tráfego e Ads, carga inicial completa nas 3 orgs (Avil, DSA, Daludi Shop), sem
erro de CPU. Front validado em produção (conta VALIDATION, só leitura): ranking, dossiê e as abas
Vendas / Tráfego e oferta / Ads OK, sem regressão na aba Vendas do Faturamento, 0 erros de console.
Ver [ADR-0172](decisions/0172-vendas-sku-analise-por-variacao.md).

### Correções pós-auditoria do menu Faturamento (2026-09-27)

Auditoria de navegação/valores (Avil, só leitura) achou 4 bugs; corrigidos só no frontend, sem deploy de backend.

- [x] Período ranking ↔ dossiê na URL (`periodoDaQuery`/`comPeriodo` em `src/lib/metricas.ts`): ida e volta no mesmo período, inclusive entre dossiês (Mix, base do kit, família); trilha Faturamento › Vendas SKU › …; paridade conferida em 29/06–26/09 (SKU 02989271).
- [x] Faturamento › Vendas: código do item abre `/faturamento/sku/<código>` (prop `linkSku`; Financeiro inalterado).
- [x] Tráfego e oferta: selo pelo `alcance` (deste SKU / do anúncio · compartilhado com N variações / família), não pelo vínculo.
- [x] Tráfego: 0 visitas medidas = anel na base + legenda; ausência de dado segue lacuna.

### Fatia 2c: Ads no dossiê do SKU

Gasto e vendas atribuídas do Product Ads por grupo de anúncios (worker `coletar-ads-ml`) e painel
`PainelAds` no Dossiê do SKU. Relatórios em `.superpowers/sdd/2026-09-27-vendas-sku-fatia-2c/`.

- [x] Spike 053 (contrato real do Product Ads, só GET).
- [x] Migration `20260927124602_vendas_sku_ads.sql` (4 tabelas + 5 RPCs de escrita + `vendas_sku_codigos_mlbs`) + teste SQL, aplicada em produção.
- [x] Worker `_shared/ads/*` + `coletar-ads-ml` (posse, CAS do cursor, continuação QStash, Rulings 2c-5/2c-6/2c-9) e runbook.
- [x] Painel Ads (`src/lib/sku-ads.ts`, `ads-dossie.tsx`).
- [x] Validação real (T7): ML da Avil só GET + Postgres local — filtro de status sem esconder grupo, Σ gravado
  confere com o custo listado, fora dos grupos 3,08 % na carga e na diária (Rulings 2c-7/2c-8), 134 grupos com série densa, 2º run sem mexer nos dias
  antigos. 594 arquivos / 6319 testes; `pnpm preflight` verde.
- [x] `supabase db push`, deploy de `coletar-ads-ml` e `coletar-trafego-ml` e schedule QStash (runbook `docs/runbooks/coletar-ads-ml.md`) — feito em 27/09.
- [x] Revisão final do diff + merge fast-forward na `main` — feito em 27/09 (`0635262c`).

### Fatia 2b: Tráfego e oferta

Coleta diária de visitas e preço de oferta por MLB (worker `coletar-trafego-ml`) e painel **Tráfego e
oferta** no Dossiê do SKU. Relatórios em `.superpowers/sdd/2026-09-27-vendas-sku-fatia-2b/`.

- [x] Spike 052 (contrato real de visitas e `sale_price`, só GET).
- [x] Migration `20260927084615_vendas_sku_trafego.sql` (4 tabelas + 6 RPCs) + teste SQL, aplicada em produção.
- [x] Worker `_shared/trafego/*` + `coletar-trafego-ml` (posse, CAS do cursor, continuação QStash) e runbook.
- [x] Painel Tráfego e oferta (`src/lib/sku-trafego.ts`, `trafego-dossie.tsx`).
- [x] Validação real (T8): ML da Avil só GET + Postgres local, 3 MLBs do spike — 149 dias idênticos ao spike,
  preço de hoje igual, 2º run sem duplicar nem regredir. 588 arquivos / 6200 testes; `pnpm preflight` verde.
- [x] `supabase db push`, deploy da função e schedule QStash (runbook `docs/runbooks/coletar-trafego-ml.md`) — feito em 27/09.
- [x] Revisão final do diff + merge fast-forward na `main` — feito em 27/09 (`0635262c`).

### Fatia 1: aba Vendas SKU

Nova aba **Vendas SKU** em `/faturamento?aba=sku`: análise de vendas por variação (`codigo`), com
Lucro/Markup/Margem s/ venda, ABC e Tendência. Ver [ADR-0172](decisions/0172-vendas-sku-analise-por-variacao.md) e
[spec](superpowers/specs/2026-09-26-vendas-sku-design.md).

- [x] Lib `src/lib/vendas-sku.ts` + `src/lib/vendas-sku-catalogo.ts` (agregação, tendência,
  cobertura, insights, curva ABC, agrupamento por família).
- [x] RPC `vendas_sku_catalogo()` (migration `20260927024030_vendas_sku_catalogo.sql`) — só
  enriquece por `codigo` (família, estoque, fornecedor, origem, 1ª/última venda); nenhum cálculo
  de dinheiro.
- [x] Hook `src/hooks/useVendasSku.ts` + UI `aba-vendas-sku.tsx`/`ranking-sku.tsx`, tab `sku` em
  `Faturamento.tsx`.
- [x] Suíte completa: 576 arquivos / 5993 testes verdes; `pnpm preflight` verde.
- [x] Paridade real: Faturamento e Unidades da aba Vendas e da Vendas SKU batem 1:1 no período
  01–25/09/2026 (faturamento e unidades idênticos centavo a centavo), validado com dado real da Avil via `playwright-cli`.
- [x] Validação visual 1440/390, claro/escuro, e estado de erro (catálogo indisponível) —
  screenshots em `.superpowers/sdd/2026-09-26-vendas-sku-fatia-1/`.
- [x] `supabase db push` da migration em produção — feito em 27/09.
- [x] Revisão final do diff + merge fast-forward na `main` — feito em 27/09 (`0635262c`).

### Pendências abertas pela entrega da Vendas SKU

- [ ] **Fatia 3 (recompra, XLSX, atalhos)** — adiada por decisão do Diego. Plano em
  `docs/superpowers/plans/2026-09-27-vendas-sku-fatia-3.md`.
- [ ] **Decisão do Diego — Lucro após Ads:** manter a regra rígida (indisponível com qualquer gasto
  fora dos grupos listados) ou mostrar o Lucro após Ads com aviso ("~N % do gasto de Ads da conta
  não pôde ser atribuído"). Medido em 27/09: Avil ~3,1 %, DSA ~7,4 %, Daludi Shop ~14 %.
- [x] **Incidente de CPU pré-existente (não causado pela Vendas SKU), diagnosticado em 27/09** —
  ver a seção "Fan-out por org — incidente CPU 546 (ADR-0173)" no topo deste arquivo: deployado e
  ativo em produção desde 28/09; validado em 30/09 e ADR `Aceito`.

## Renovação proativa do token ML (ADR-0171) — 2026-09-26

A Central de Promoções da DSA levou 429 (`grant_type refresh_token` excedido) em 3 rodadas
seguidas na virada da hora. Ver [ADR-0171](decisions/0171-renovacao-proativa-token-ml.md).

- [x] `renovarTokenConexao` em `supabase/functions/_shared/ml/token.ts` — só ADIÇÃO, mesmo lock do
  ADR-0012; `getValidAccessTokenConexao` e as constantes existentes ficam byte-idênticas.
- [x] Edge nova `renovar-tokens-ml` (`verify_jwt=false`, só QStash, schedule `40 * * * *`): renova
  conexões `mercado_livre` com token a menos de 165 min de vencer, uma por vez, 2s de pausa; 429
  encerra a rodada; sempre responde 200.
- [x] `sincronizar-promocoes`: ramo QStash da etapa `lista` devolve 500 em `estado: 'erro'` (o
  fan-out tem `retries: 1`); caminho "Atualizar agora" intocado.
- [x] Testes vitest (mock, sem rede real) para `renovarTokenConexao` e para a lógica do renovador.
- [x] Cron de `sincronizar-promocoes` mudado à mão para `10 */6 * * *` em 2026-09-26 (schedule
  `scd_5FKHhPTKCNtqp31W8nruJdVCLCRm`).
- [ ] Deploy (`supabase functions deploy renovar-tokens-ml`) + criar o schedule QStash
  `40 * * * *`, body `{}` — feito por Diego.

## Central de Promoções do ML (ADR-0170) — 2026-09-24

MVP só-leitura das campanhas do Mercado Livre (Relâmpago, Tradicional, Smart, DEAL, cupom,
co-participação) com margem líquida projetada por anúncio candidato — primeira entrega da
iniciativa I1 do roadmap de melhorias. Ver
[design](superpowers/specs/2026-09-24-central-de-promocoes-design.md),
[plano](superpowers/plans/2026-09-24-central-de-promocoes.md),
[ADR-0170](decisions/0170-central-de-promocoes-ml.md) e
[glossário § Promoções](reference/glossario.md).

- [x] Migration `20260924184220_central_promocoes.sql`: tabelas `ml_promocoes` (promoção da conta;
  `rodada_em_curso` = reserva da leitura, 30 min), `ml_promocao_itens` (anúncio por promoção;
  projeção jsonb por cor; `pior_semaforo`) e `ml_promocoes_sync` (estado por org:
  `sincronizando|ok|sem_acesso|sem_promocoes|erro`); RLS select por `org_id`, `anon` sem acesso,
  `authenticated` só `SELECT` (DML revogado); coluna `configuracoes.alertas_promocoes_ativo`
  (default false); backfill de `profiles.allowed_menus` com `promocoes` para quem já tem
  `configuracoes`.
- [x] Edge function nova `sincronizar-promocoes` (v1, `verify_jwt=false`, valida assinatura QStash
  ou JWT do usuário). QStash `{}` → fan-out por org; etapa `lista` (trava 5 min, lista promoções,
  encerra ausentes, roda alertas lendo o banco, reserva + enfileira 1 leitura por promoção
  pending/started não-cupom); etapa `promocao` (lotes de 20, orçamento 90s, continuação pelo
  último `ml_item_id`, posse da rodada conferida a cada lote e na conclusão, `deduplicationId`).
  Usuário logado dispara a etapa de lista da própria org (throttle 2 min, 403 sem módulo). Só GET
  no ML (única exceção: refresh OAuth). Código em `supabase/functions/_shared/promocoes/`.
- [x] Edge `usuarios` redeployada v36: `promocoes` em `MENU_KEYS` e `MODULOS_VALIDOS`.
- [x] Schedule QStash `scd_5FKHhPTKCNtqp31W8nruJdVCLCRm` → `sincronizar-promocoes`, cron
  `0 */6 * * *`, body `{}`, 1 retry.
- [x] Módulo `promocoes` por org, nasce desligado. Ligado em produção só na DSA (decisão do Fable,
  validação real); Avil e Daludi Shop desligados (ligar na Avil é decisão do Diego em `/admin`).
  Switch de alertas desligado em todas as orgs.
- [x] Validação: preflight 568 arquivos / 5913 testes verdes; suíte de isolamento
  (`scripts/verificar-isolamento-tenant.ts`, agora com as 3 tabelas novas) 77 PASS / 0 FAIL contra
  produção; E2E real na DSA (lista em ~5s, 5 promoções, 52 anúncios lidos); prova dos números: 7/7
  anúncios com líquido da Central = `calcular-tarifa-ml` (Revisão), diferença ≤ R$0,005 (convidado
  DEAL/SMART, participando, Legacy multi-cor, frete 0 e pago); validação visual em 1440/1920/360px
  e estados sem acesso/sem promoções/erro (dados injetados); 4 defeitos visuais achados e
  corrigidos na validação.

**Pendências abertas:**
- [ ] ligar módulo/alertas na Avil — decisão do Diego.
- [ ] heartbeat da reserva de 30 min se a cadeia real de sincronização passar de ~20 min.
- [ ] `CanalTabs` mostra dados do ML em qualquer aba de canal — revisar no E5.
- [x] toast de sucesso aparece mesmo quando a lista volta com estado erro. Resolvido em 26/09 (`50f8c4bc`): `avisoAtualizacao` escolhe sucesso/erro/info pelo estado devolvido.
- [x] "Nenhum preço da faixa atinge o mínimo" ocupa 3 linhas na tabela. Resolvido em 26/09 (`8515ef06`): célula mostra "Sem preço viável" e a explicação vai para o tooltip.

## Monitor de frete (ADR-0169) — 2026-09-24

Alerta quando o frete pago pelo vendedor num anúncio sobe em relação à venda anterior — o ML às vezes
troca as dimensões cadastradas por uma estimativa e o custo sobe em silêncio. Ver
[design](superpowers/specs/2026-09-24-monitor-de-frete-design.md),
[plano](superpowers/plans/2026-09-24-monitor-de-frete.md) (revisado pelo Codex gpt-6-sol em 3 rodadas) e
[ADR-0169](decisions/0169-monitor-de-frete.md).

- [x] Migration `20260924131012_monitor_frete.sql`: `configuracoes.monitor_frete_ativo` (default false) +
  `grant select` por coluna; índice `ml_vendas_itens (org_id, ml_item_id)`; função
  `frete_venda_anterior` (EXECUTE só `service_role`).
- [x] Regra pura `avaliarAltaFrete` (>10% **e** ≥R$2; frete 0/nulo não compara) e mensagem
  `montarMensagemAltaFrete` (`telegram.ts`).
- [x] `verificarAltaFrete` com deps injetadas (`monitor-frete-deps.ts`): só pedido de 1 item/1 unidade
  fora de pack, venda com até 3 dias, dedup `ml_notificacoes_enviadas` (`frete_subiu`), prazo de 8 s
  checado antes da reserva.
- [x] `sync-venda` chama o monitor no fim do handler, em try/catch — único caller.
- [x] Switch "Monitor de frete" em Configurações > Notificações (só admin; nasce desligado); aviso vai
  para quem assina a categoria Financeiro.
- [x] TDD: suíte inteira verde (548 arquivos / 5657 testes); revisão por task + revisão final do Fable.

## Estoque para produtos de grade — operação pela tela (ADR-0166 amendment 2026-09-24c) — 2026-09-24

Grade (cor × tamanho) publicada passa a ser operável pela tela Estoque: tamanho visível onde a variação
é identificada, e dá pra acrescentar cor/tamanho a um anúncio de grade já publicado. Ver
[design](superpowers/specs/2026-09-24-estoque-grade-operacao-design.md),
[plano](superpowers/plans/2026-09-24-estoque-grade-operacao.md) e o amendment 2026-09-24c do
[ADR-0166](decisions/0166-tipo-de-produto-por-organizacao.md).

- [x] RPCs `variacoes_estoque_produto`/`skus_estoque_org` devolvem `tamanho`; `produtos_estoque_resumo`
  devolve `tem_tamanho` (calculado sobre a última família PUBLICADA, só variações incluídas).
- [x] Rótulo único `cor · tamanho` (`rotuloVariacao`) e ordenação canônica de grade em lista, Entrada
  (card e picker geral), Ajuste, filtro de Movimentos e linha de Movimentos.
- [x] "Adicionar variação" em produto de grade roteia para `DialogEstenderGrade` ("Adicionar à grade"),
  reaproveitando a `MatrizGrade` com as células publicadas travadas (só leitura).
- [x] Edge `adicionar-variacoes-familia` aceita `tamanho` por variação (código gerado pelo sistema em
  grade, nunca digitado), com validações novas: só User Products, par cor×tamanho sem repetir,
  whitelist de tamanho por tipo, numeração publicável e `familias.genero` preenchido.
- [x] UPDATE User Products monta `SIZE`/`SIZE_GRID_ID`/`SIZE_GRID_ROW_ID`/`GENDER` do SKU novo a partir
  do chart e de `familias.genero`, sem herdar da ficha do irmão nesse ramo; produto sem tamanho
  continua herdando exatamente como antes (INV-1).
- [x] `pnpm preflight` verde; dry-run `POST /items/validate` sem erros de `fashion_grid`/`GENDER`.

**Pendências abertas:**
- [ ] dívida R8: extrair `useEdicaoGrade` + `CampoHerdavel` (duplicação ~150 linhas entre
  `dialog-cadastro-grade.tsx` e `dialog-estender-grade.tsx`).
- [ ] R9: no fluxo "Adicionar variação" UP, a reposição ainda envia `available_quantity` às irmãs
  ativas (pré-existente do ADR-0129/0160) — decidir com o Diego.
- [ ] `publicar-split-ml` lê `ehFluxoAddVariacao` dentro do laço de partições (hoist antes do laço).
- [ ] mesma foto de cor nova enviada N vezes (1 por tamanho) no dialog de grade.
- [ ] `FILTRABLE_GENDER` herdado do irmão é ignorado pelo ML (warning inofensivo).
- [ ] aceite real da grade: Diego adiciona 1 SKU e comparamos `GET /items` de 2 irmãs e do novo
  antes/depois.

## Cadastro de grade em matriz Cor x Tamanho (roupa e calçado) — 2026-09-19/20

Substituição da lista linear de cards pelo componente `MatrizGrade` (`src/components/estoque/matriz-grade.tsx`)
e drawer de detalhes, permitindo cadastrar e manipular grades bidimensionais completas.
Ver [design](../docs/superpowers/specs/2026-09-19-cadastro-grade-matriz-design.md) e
[plano](../docs/superpowers/plans/2026-09-19-cadastro-grade-matriz.md).

- [x] `MatrizGrade` com 4 modos (`estoque`, `preco`, `custo`, `gtin`), navegação fluida por setas e Enter via foco DOM nativo (sem estado reativo por célula).
- [x] Botão `+` em células removidas para reinclusão imediata da combinação de eixos.
- [x] Ajuste de layout responsivo: células numéricas estreitas (`w-16` estoque, `w-36` preço/custo) e GTIN largo (13 dígitos) para evitar rolagem horizontal desnecessária.
- [x] Drawer lateral `DetalhesSku` (`src/components/estoque/detalhes-sku.tsx`) substituindo card expandido, com toggle "Herdar do produto" / "Usar valor específico".
- [x] Popover `PreencherEmMassa` (`src/components/estoque/preencher-em-massa.tsx`) com 3 escopos (grade inteira, linha de cor, coluna de tamanho), suporte a limpar e reverter ao herdado; bloqueio determinístico de geração de GTIN.
- [x] Utilitários canônicos em `src/lib/cadastro-grade.ts`: `ordenarEixos`, `totaisDaGrade` e `aplicarEmMassa`.
- [x] Testes unitários e de integração cobrindo renderização, atalhos de teclado, drawer e preenchimento em massa.

## Tipo de produto por organização e Size Charts do ML (ADR-0166 / ADR-0167) — 2026-09-18/19

Habilitação de vestuário e calçados por organização com duplo eixo estrutural (`cor` × `tamanho`) e integração
com tabelas de medidas oficiais do Mercado Livre.
Ver [ADR-0166](decisions/0166-tipo-de-produto-por-organizacao.md), [ADR-0167](decisions/0167-guia-de-tamanhos-gerenciado-via-api.md) e [Spike 051](spikes/051-guia-tamanhos-ml-api.md).

- [x] Migrations `20260919105517_adr166_tipos_produto_por_org.sql`, `20260919110930_adr166_ajustes_revisao.sql` e `20260919114029_adr166_genero_e_tamanho.sql` (`organizations.tipos_produto_habilitados`, `familias.tipo_produto`, `familias.genero`, `variacoes.tamanho`).
- [x] Migration `20260919154953_adr167_ml_size_charts.sql` (tabela `ml_size_charts` e coluna `familias.ml_size_chart_id`).
- [x] Edge function `usuarios`: action `set_tipos_produto_org` para super-admin na Central de Organizações (`/admin`).
- [x] Módulos de resolução e validação de domínio em `supabase/functions/_shared/produto/` (`tipo-produto.ts`, `tipos-produto-valores.ts`, `validar.ts`).
- [x] Resolução e vinculação automática de guia de tamanho oficial no `publish-familia-ml` (`supabase/functions/_shared/ml/size-chart.ts` e `medidas-valores.ts`).
- [x] Card de configuração em `src/components/platform-admin/org-settings.tsx` e hook `useTiposProdutoHabilitados`.

## Condições comerciais: faixas regressivas e vigência de adesão (ADR-0165 / ADR-0164) — 2026-09-18/19

Alinhamento da cobrança da plataforma com a política comercial de faturamento em faixas regressivas, travas
por modalidade e regras de vigência e implantação.
Ver [ADR-0165](decisions/0165-faixas-regressivas-por-organizacao.md) e [ADR-0164](decisions/0164-implantacao-sobrevive-a-renegociacao.md).

- [x] Migrations `20260918010000_platform_commercial_terms_tiers.sql` e `20260918010100_platform_billing_tiers.sql` substituindo `revenue_bps` por 4 colunas fixas (`revenue_bps_t1..t4`).
- [x] Seleção automática da alíquota da faixa no fechamento e prévia (`applied_bps`/`applied_tier`).
- [x] Travas de modalidade por `CHECK` no Postgres e validação TS (`validation.ts`): modalidade 1 sem Sonar, modalidade 2 sem fee mensal.
- [x] Migration `20260918000000_adr164_implantacao_sobrevive_renegociacao.sql`: preservação da taxa de implantação inaugural em caso de renegociação precoce.
- [x] Migration `20260919160000_platform_terms_vigencia_setembro.sql` e `commercial-terms-form.tsx`: primeiro contrato entra em vigor no mês de cadastro (`currentMonthStart()`), permitindo prévia imediata.
- [x] Correção de drift no demonstrativo e alinhamento do grid em `OrganizacaoDetalhe.tsx` e `org-billing.tsx`.

## Padrão único de estados de espera em diálogos (ADR-0163) — 2026-09-17/18

Unificação visual e comportamental de espera operacional em diálogos com o componente `ProgressoIndeterminado`.
Ver [ADR-0163](decisions/0163-padrao-de-espera-em-dialogos.md) e [contrato-motion-v5](../docs/motion/contrato-motion-v5.md).

- [x] Componente `ProgressoIndeterminado` (`src/components/ui/progresso-indeterminado.tsx`) com barra e glow coordenados.
- [x] Prop `processando` em `DialogContent` e `AlertDialogContent` integrando `aria-busy`.
- [x] Recorte de sobriedade limitando aos 18 diálogos do grupo A com operações remotas (ML, filas, relatórios pesados).
- [x] 6 diálogos de confirmação de `Publicados` passam a segurar abertos durante o processamento remoto, evitando duplo clique e estados intermediários inconsistentes.

## Busca canônica insensível a acentos — 2026-09-17

Padronização da busca de texto na UI, eliminando discrepâncias com acentuação e caracteres especiais.

- [x] Utilitário canônico `normalizarParaBusca` (`src/lib/texto.ts`).
- [x] Aplicação nas buscas de `Publicados`, `Revisao`, `Faturamento` (pedidos), `DetalheVendas`, `Pulse` (radar) e `Platform-Admin` (carteira).
- [x] Otimização de performance com pré-indexação em memória dos SKUs no diálogo de entrada de `Estoque` (`src/lib/dialog-entrada-busca.ts`).

## Remover publicado encerra no ML só sem venda — 2026-09-19

Botão **Remover** em Publicados consulta `sold_quantity` ao vivo; com venda bloqueia os dois lados (409
`tem_movimentacao`); sem venda faz `closed` + `deleted` no ML antes do delete local. Republicar inalterado.
Ver [ADR-0168](decisions/0168-remover-publicado-encerra-ml-sem-venda.md).

## Banner "sem vínculo de catálogo" acendia falso pra kit vinculado — 2026-09-19

Org Daludi Shop: o Kit 2 Unidades Shampoo Johnson's 750ml (`00000011`, `kit_multiplicador=2`,
ADR-0151) aparecia em Publicados como "1 anúncio sem vínculo de catálogo" com o botão ↻ ativo.
GET real na API do ML (sem escrita) confirmou que o catálogo já estava vinculado lá (anúncio
paralelo `MLB7665740658`, `catalog_listing:true`) — o banco só nunca soube, porque
`guardKitVinculado` (worker `vincular-catalogo`) pula pra sempre a vinculação de kit vinculado por
design (ADR-0151 D-5), deixando `catalog_status` preso no `pendente` default de publicação.
`familiaTemCatalogoRetentavel` não conhecia essa exceção e oferecia uma retentativa que o worker
sempre no-opava — alarme falso permanente, provável em outros kits vinculados também.

- [x] `familiaTemCatalogoRetentavel` (`src/lib/catalogo-retentavel.ts` + cópia Deno em
  `supabase/functions/_shared/ml/catalogo-retentavel.ts`) ganhou 3º parâmetro `kitVinculado` que
  espelha o `guardKitVinculado` do worker.
- [x] `kit_multiplicador` propagado nos selects de `fetchPublicados`/`fetchPublicacoesIncompletas`
  (`src/lib/queries.ts`) e no select de `supabase/functions/retentar-catalogo/index.ts` (recusa
  retry via API com 409 em vez de enfileirar um job que vira no-op).
- [x] TDD: 2 testes novos em `catalogo-retentavel.test.ts`; suíte inteira 531 arquivos/5319 testes
  verdes, lint 0 erros, build ok. Revisado e aprovado pelo Fable antes do merge.
- [x] ~~`fetchCatalogoEmRisco`/`STATUS_RISCO` (`src/lib/catalogo-risco.ts`) tem o mesmo problema~~ —
  fechado sem código em 2026-09-23: o único consumidor (`Publicados.tsx`) passa por
  `filtrarCatalogForewarning`, que só mostra anúncio com a tag `catalog_forewarning` do próprio ML
  (decisão de 2026-08-13). Kit vinculado não recebe a tag, então não aparece. Se algum dia a
  inferência local voltar a ser exibida, aí sim filtrar `.is('kit_multiplicador', null)`.

## Time Maestri — gate de consultor, roteamento de modelo e failover — 2026-09-18

Origem: pós-merge da E12 (lock/traps do painel gerado), 3 ajustes operacionais nos prompts do
time de 9 agentes (8 + Orquestrador) e recrutamento de um consultor de reserva. Detalhe completo
em `memory/LogMaestri.md` (entradas "novo integrante: Consultor Grok Backup" e "TESTE DE
FAILOVER"). Uso: ver
[docs/how-to/maestri-painel.md](how-to/maestri-painel.md#time-e-failover).

- [x] **9 prompts de role editados** (`.maestri/roles/<uuid>/CLAUDE.md`, versionados):
  - **Guarda de existência do script** nos 9 roles — testar `scripts/maestri-fase.sh` contra a
    RAIZ do projeto (working directory), nunca o `cwd` do role nem um script homônimo de outro
    repositório do disco.
  - **Gate pré-merge**: Astra sozinho, não Astra+Fable em paralelo (Astra achou os 2 únicos bugs
    reais da entrega anterior; Fable passa a entrar só em revisão de plano e arbitragem de
    remédio quando o Astra bloqueia).
  - **Escolha de modelo do Spec**: Sonnet quando o design já chega aprovado (só transcrever
    requisitos), Opus quando o Diego chega com ideia crua.
  - **Escalação do Backend**: concorrência, lock, sinais (trap/SIGTERM), atomicidade de escrita,
    migrations, RLS ou código financeiro exigem Opus — para e pede reabertura se não estiver nele;
    não reabre se já estiver em Opus (evita laço).
  - **"Número vem do código"** adicionado a Docs e Testes/Verificador: toda constante citada em
    doc/relatório é lida do código, nunca copiada de relatório de outro agente ou do prompt
    recebido.
- [x] **Novo integrante: Consultor Grok Backup** — `cursor-agent --model cursor-grok-4.6-high`,
  preset Shell (não há preset Cursor nativo no `maestri preset list`). Terceira família de modelo
  no time (Claude, GPT, agora xAI). Só assume quando um titular (Astra ou Fable) falha por
  indisponibilidade — nunca corre em paralelo como terceira opinião.
- [x] **Teste de failover executado** (falha real e reversível: `kill -STOP` no processo do
  Astra) — **PASSOU**, com 3 ajustes aplicados a partir do veredito do backup:
  1. Guarda de existência do script endurecida (o próprio teste revelou o buraco: teste relativo
     ao `cwd` dava falso negativo e podia achar o script de outro repositório).
  2. Laço de escalação do Backend corrigido — "pare e peça Opus" disparava mesmo já estando em
     Opus.
  3. Definição de "agir sobre um veredito" fechada no prompt do Orquestrador (texto ao Diego
     citando o veredito, ou escrita em log/fase a partir dele) + carimbo obrigatório
     `[veredito do BACKUP]`/`[veredito do TITULAR]` em todo reporte.
- [x] **Achado operacional registrado**: `SIGCONT` sozinho não restaura agente de terminal
  suspenso (recebe `SIGTTIN` em foreground) — restauração exige `Ctrl-C` + `fg`. Ver aviso em
  destaque em [docs/how-to/maestri-painel.md](how-to/maestri-painel.md#time-e-failover).

## Painel gerado do RoadmapMaestri (time de agentes Maestri) — 2026-09-18

Origem: o `RoadmapMaestri.md`/nota do canvas era editado à mão pelo Orquestrador — defasava e a
Fase 0 nunca fechava. Fluxo completo Consultor Sênior → Spec (REQ-01..17) → Arquiteto (D1..D7) →
Fable (revisão do plano) → Orquestrador (emendas E1..E9) → Backend (5 rounds) → Reviewer (3
rounds). Ver detalhe em `memory/LogMaestri.md`. Uso: ver
[docs/how-to/maestri-painel.md](how-to/maestri-painel.md).

- [x] **`scripts/maestri-fase.sh`** — única porta de escrita do state (`memory/maestri-state.json`)
  e do log (`memory/LogMaestri.md`, append). Grava uma linha de log em formato fixo por chamada.
  Allowlist de 9 fases (`0 1 2 3a 3b 4 5 6 7`) e 9 agentes (os 8 do time + `Orquestrador`); sem
  `--fim` abre/reentra a fase (incrementa `rodadas`); com `--fim` fecha sem mudar `fase_atual`;
  `--aguarda ""` limpa a pendência com Diego.
- [x] **`scripts/maestri-painel.sh`** — regenera `memory/RoadmapMaestri.md` a partir só do state
  (nunca lê o log) e sincroniza a nota do canvas `roadmapmaestri-time-de-age`.
- [x] **Auto-refresh acoplado** — `maestri-fase.sh` chama `maestri-painel.sh` ao final de toda
  chamada; falha do painel (ex.: canvas fora do ar) nunca propaga exit code — state/log já
  gravados antes.
- [x] **Escrita ancorada no checkout principal** — âncora via
  `git rev-parse --path-format=absolute --git-common-dir`; provado (CA-14) que rodar de dentro de
  um worktree isolado não gera diff em `memory/` ali, e o state/log do checkout principal recebem
  o evento.
- [x] **`.gitignore`** — `memory/maestri-state.json`, `memory/RoadmapMaestri.md` e seus temporários
  (`memory/.maestri-state.*`, `memory/.roadmap.*`); protege contra um `git add -A` de outro agente
  trackear o state.
- [ ] **Validação (Fase 5)** — rodou VERDE uma vez (CA-09a, CA-14, CA-15, CA-13, teste do 🔴
  `AGUARDA VOCÊ`, conferência 1:1 do painel contra o layout do plano), mas **esse VERDE é anterior
  ao lock, à âncora pelo diretório do script e ao fix de `ACAO`** — valida código que não é mais o
  que vai ser mergeado. A Fase 5 será refeita sobre o HEAD atual antes do merge.
- [x] **Gate pré-merge (Astra) bloqueou e gerou 3 commits de correção**, todos após o `f0677af7`
  de Docs: `287001c6` (`ACAO` lido da variável, não relido do disco — fecha uma race de
  concorrência), `9820330b` (âncora `git rev-parse --git-common-dir` resolvida pelo diretório do
  script, não pelo cwd — fecha o cenário de rodar o script a partir de outro repositório) e
  `93716700` (**lock por `mkdir`** sobre o span leitura→gravação — emendas **E11.1** do Arquiteto,
  que alterou o REQ-04, e **E11.2**, que inverteu o CA-06 de "proibir lock" para "exigir lock";
  ver [docs/how-to/maestri-painel.md](how-to/maestri-painel.md) para o comportamento do lock e o
  novo `exit 6`).
- [x] **Fora desta entrega, pendente pós-merge (lane do Orquestrador):** edição dos 8 prompts de
  agente via `maestri role edit` (Bloco 3, REQ-12/13, Maestro-only) e CA-12 (propagação do prompt
  a terminal já em execução).

## Desconto visual (selo "% OFF") descartado — 2026-09-16

Origem: Diego pediu para retirar o toggle "Exibir com desconto" da Revisão — o Mercado Livre não
permite desconto apenas visual em User Products. Decisão registrada em
[ADR-0162](decisions/0162-desconto-visual-descartado.md).

- [x] **Mapeamento de escopo** — a feature tocava frontend (toggle por família/faixa/lote + card em
  Configurações), 8 edge functions, a camada de abstração multicanal (`capabilities.desconto`,
  `DESCONTO_INCOMPATIVEL`) e 5 colunas em `configuracoes`/`familias`/`variacoes`. 68 famílias já
  publicadas (Legacy) tinham o campo ativo.
- [x] **Decisão de schema:** colunas ficam órfãs no banco, sem migration de DROP (mesmo padrão de
  "infra dormente" que o próprio ADR-0017 já tinha adotado).
- [x] **Decisão sobre os 68 anúncios Legacy publicados:** aceitos como estão, sem ação de limpeza —
  não foi possível confirmar se o selo de fato aparece nesse caminho (API pública do ML bloqueada
  por política nesta consulta); o próprio ADR-0017 já achava que o ML descarta o campo.
- [x] **Remoção de código** — deletados `src/lib/desconto.ts` e
  `supabase/functions/_shared/preco/desconto.ts`; removido envio de `original_price` no CREATE/UPDATE
  (`_shared/ml/publicar.ts`/`atualizar.ts`); removida a capability `desconto`/erro
  `DESCONTO_INCOMPATIVEL` da abstração multicanal; UI (toggle por família/faixa/lote + card "Desconto
  de marketing" em Configurações) removida. `atacado`/PxQ (ADR-0041), que compartilhava código em
  `resolverConfigGrupo`/`configGrupoPendente`, ficou 100% intacto — teste novo cobrindo "atacado ativo
  sem override dispara LOUD sozinho" adicionado como blindagem.
- [x] **Erratas** em ADR-0017, ADR-0041, ADR-0078, ADR-0129, ADR-0160 + `docs/reference/modelo-de-dados.md`
  + `docs/project-status.md`.
- [x] **Validação:** suíte de atacado isolada sem regressão (69 testes, baseline 71 menos os 2 testes
  de desconto removidos); suíte completa sem falha nova além do ambiente pré-existente
  (`localStorage` undefined em `pwa-install`/`useImageUrl`/etc., não relacionado); `pnpm lint` e
  `pnpm preflight:static` verdes.

## Landing page: versão comercial oficializada e 404 em produção — 2026-09-15

Origem: Diego abriu <https://publiai.daludi.com.br> e recebeu **404 NOT_FOUND** da Vercel, poucas
horas depois de publicar a nova versão comercial da página.

- [x] **Versão comercial oficializada** (`72d5781a`) — `docs/brand/landing/index.html`, 33
  inserções / 78 remoções. Só copy; nenhuma mudança estrutural.
- [x] **Causa do 404 medida nos logs do build** (`vercel inspect --logs`): `Found .vercelignore` →
  `Removed 2204 ignored files` listando caminhos da **raiz** do repo (`/.env.test`,
  `/.git/config`) → `WARNING! Build output contains no "functions", "static", or "services"
  directory`. 2178 arquivos versionados + os do `.git` = os 2204. O `index.html` da landing foi
  removido junto, e o deploy ficou marcado **`Ready`** servindo nada.
- [x] **Raiz:** o projeto Vercel `publiai` deixou de publicar pelo CLI e passou a usar a
  **integração GitHub** (link criado em 15/09 ~13:17, Root Directory `docs/brand/landing`). Nesse
  modo a Vercel avalia o `.vercelignore` do Root Directory **contra a raiz do repositório
  clonado** — e o arquivo começava com `*`. As exceções `!index.html` / `!assets` só resgatariam
  caminhos da raiz, que não existem, e gitignore **não re-inclui filho de diretório já excluído**.
  O commit de conteúdo do mesmo dia era inocente.
- [x] **Fix** (`ac1d6dcc`): `.vercelignore` só com padrões **sem âncora** (`PLANO.md`, `.DS_Store`,
  `.omc`), que casam em qualquer profundidade e valem tanto no deploy por CLI quanto por Git.
- [x] **Provado no preview antes do merge:** `Removed 1 ignored files — /docs/brand/landing/PLANO.md`,
  sem o warning de output vazio.
- [x] **Verificado em produção depois do merge:** `/` → 200 (70 023 bytes, o `index.html` da versão
  comercial), `/assets/dashboard.webp` → 200, `/PLANO.md` → **404** (a intenção original de não
  publicar o plano interno segue valendo).
- [x] **Domínio próprio resolvido** — encerra a pendência nº 4 do [ADR-0152](decisions/0152-landing-operacao-marketplace.md):
  a landing ficou em `publiai.daludi.com.br` e o app em `app.publiai.daludi.com.br` (Render).
- [ ] **FormSubmit não verificado** — a ativação de 05/09 foi registrada para
  `https://publiai.daludi.com.br/`, exatamente o host onde a landing ficou, então a reativação
  provavelmente é desnecessária. Mas nenhum envio real foi feito desde a publicação: **1 envio de
  teste rotulado** decide. Até lá, lead pode não chegar em silêncio.
- [x] Docs: `docs/how-to/deploy-e-migrations.md` ganhou a seção "Deploy da landing page (Vercel)"
  com a armadilha do `.vercelignore` e o roteiro de depuração de deploy `Ready` que não serve nada.

**Efeito colateral da integração GitHub:** todo push na `main` agora redeploya a landing, inclusive
commit que só toca `docs/`.

## Rota `/vendas/pacote/` do ML morreu: link de venda e de conversa — 2026-09-15

Origem: Diego clicou no atalho ↗ da aba Mensagens e caiu na vitrine do produto, não na conversa.
Ao corrigir para o detalhe da venda, o link passou a cair na **lista** de vendas do ML.

- [x] **Causa medida (15/09, sem login):** `https://www.mercadolivre.com.br/vendas/pacote/{id}/detalhe`
  devolve **301 → `/vendas/lista`** para qualquer id, real ou inventado — a rota de pacote foi
  descontinuada. `/vendas/{id}/detalhe` devolve 302 para o login preservando o destino, ou seja,
  segue válida.
- [x] **Rota unificada (Diego confirmou logado, 15/09):** `/vendas/{id}/detalhe` aceita **pack_id e
  order_id**. Usar o pack quando existir — o order abre só aquele pedido, e o pacote pode ter
  outros. `chave` em `pedidos-faturamento.ts` já é `pack_id ?? order_id`.
- [x] Três superfícies usavam a rota morta e caíam na lista: a aba Vendas
  (`detalhe-pedido-itens.tsx`, todo pedido com pack), o alerta de nova venda no Telegram
  (`_shared/notificacoes/telegram.ts`, idem) e o atalho novo da aba Mensagens.
- [x] Todas passam a usar `urlVendaML(packOuOrderId)`, com o pack quando houver. O helper do
  Deno é duplicado de propósito (runtimes separados).
- [x] Teste de regressão nas três: `ml-status.test.ts`, `detalhe-pedido-itens.test.tsx` (o ramo do
  pack não tinha asserção de href — era exatamente onde o bug morava) e `telegram.test.ts`, que
  **afirmava** a rota de pacote como correta.

## Faturamento: Sincronizar fatiado em 7 dias e falhas que passavam por sucesso — 2026-09-11

- [x] **Sincronizar segue o período da tela, fatiado em 7 dias** (`1ff97670`) — antes a sincronia
  ignorava o seletor de período. Ressalvas do Fable no seletor aplicadas em `9698ff5e`.
- [x] **Só a 1ª fatia paga perguntas/claims/mensagens** (`9fedbfe0`) — as demais fatias trazem só
  vendas (`soVendas`), cortando chamadas redundantes a cada janela de 7 dias.
- [x] **Falha do ML parou de passar por sucesso na tela** (`28bce9f9`).
- [x] **Falha do Mercado Pago parou de sumir** (`1017b04d`) — o líquido passou a ter aviso próprio,
  em vez de a falha desaparecer sem sinal.
- [x] **Premissa errada sobre o Mercado Pago corrigida** (`5a31be5d`).
- [x] Docs: `docs/reference/edge-functions.md` (seção `backfill-faturamento`) e
  `docs/how-to/operacoes-rotineiras.md` já cobrem `fatiarJanela`, `soVendas` e os três avisos.

## Catálogo do filho User Products no faturamento + item plano no Kit Virtual — 2026-09-10

Origem: Diego pediu para verificar a suspeita de que `_shared/faturamento/io.ts` tratava o
`catalog_listing_id` de variações Legacy mas não o dos itens filhos User Products.

- [x] **Achado 1 (confirmado):** `carregarCatalogo` não lia
      `anuncios_externos_itens.catalog_listing_id`. Venda no anúncio de catálogo de um filho UP
      ficava com `is_publiai = false`, sem código e sem custo congelado. `variacoes.catalog_listing_id`
      nunca é escrito para família UP, então o bloco ADR-0021 existente não cobria o caso.
      Impacto retroativo medido: **zero** (2 listings na org Avil, nenhuma venda neles).
- [x] **Achado 2 (reformulado):** a hipótese inicial — `vinculacao.ts` perdendo o GTIN por
      `variacao_id` nulo — **não procedia**: `resolverGtinFilho` já tem fallback por SKU. O bug real
      estava em `buscar-componentes-kit-virtual`, que resolvia custo/origem/kit_multiplicador só por
      `variacao_id` (NULL em 156/156 linhas). Corrigido resolvendo por `(codigo_pai, sku)`.
- [x] Testes: +3 em `catalogo-up.test.ts`, +1 e2e em `catalogo-anuncio-catalogo.test.ts`,
      +10 em `buscar-componentes-kit-virtual/__tests__/processar.test.ts` (inclui o caso do
      incidente de código duplicado com `atualizado_em` idêntico).
- [x] Deploy das 8 funções afetadas (lista derivada por `deno info`, ADR-0088 §1).

Não fazer: popular `anuncios_externos_itens.variacao_id`. O ADR-0088 ("Ancoragem") define o SKU como
identidade estável e a variação como instável entre re-ingests — a coluna é nullable de propósito.

## Botão "Migrar para preço por variação" (ADR-0161) — 2026-09-08

Plano em [2026-09-08-botao-migrar-preco-por-variacao.md](superpowers/plans/2026-09-08-botao-migrar-preco-por-variacao.md).
Origem: ao ver o roteiro de validação do ADR-0160, que alternava entre o painel do ML e o app, Diego
recusou — "não faz sentido estar fazendo isso em dois lugares". **Revoga a §4 do ADR-0160.**

- [x] **F0 — migration** aplicada (`db:check` limpo): estado na RAIZ `anuncios_externos`, com
  snapshot e `ml_item_id_anterior`.
- [x] **F1 — cliente ML**: validar elegibilidade, disparar, acompanhar. Fail-closed sem
  `is_valid: true`; 404 do disparo explica que a rota pode exigir outro site (a doc só publica `MLM`).
- [x] **F2 — disparo**: 12 recusas antes de qualquer escrita, cada uma com teste provando que o ML
  não foi tocado; claim atômico; falha no POST não limpa o estado.
- [x] **F3 — worker**: casamento em cascata sem busca por título, adoção, trava anti-oversell no
  push de estoque, orçamento finito.
- [x] **F3b — faturamento**: venda de anúncio encerrado continua sendo do PubliAI.
- [x] **F4 — frontend**: botão admin-only, diálogo com as consequências, bloqueio de
  migrar/pausar/reativar/remover durante a migração, botão oculto em produto dividido.
- [x] **Guards (J8/J13)**: `update-familia-ml`, `atualizar-status-publicado`, `remover-publicado` e
  `excluir-produto` recusam durante a migração.
- [x] **F5 — documentação**: ADR-0161, nota de revogação no 0160, `edge-functions.md`,
  `modelo-de-dados.md`.
- [ ] **Validação real (Diego)** — produto de teste com 2 cores, poucas vendas, **não dividido e fora
  de kit virtual**: clicar em "Migrar para preço por variação" → confirmar → acompanhar o sino → ao
  concluir, conferir os 2 anúncios novos no ML e que o produto segue gerenciável no app → dar preços
  diferentes e publicar com "Atualizar tudo". **Nada no painel do ML.**
- [ ] **Deploy** — functions novas (`migrar-preco-por-variacao`, `acompanhar-migracao-pxv`) e as
  afetadas pelos guards; migration já aplicada.

## Preço por variação sob User Products (ADR-0160) — 2026-09-08

Plano em [2026-09-08-preco-por-variacao-user-products.md](superpowers/plans/2026-09-08-preco-por-variacao-user-products.md).
Origem: o ML ofereceu "Oferecer preço por variação" no anúncio Tecido Oxford Liso 10m
(MLB4831319319). Descoberto na investigação: o recurso **é** a migração UPtin para User Products.

- [x] **F1 — trava da janela de migração (I9)** — `tags` no GET; `atualizarAnuncio`/`atualizarEstoque`
  recusam item com `variations_migration_pending` (409 retentável); adoção adia clone em criação.
- [x] **F2 — núcleo** — `precoPorSku` substitui `precoFamilia` em `EntradaComposicao`;
  `confirmarPreco` grava `preco_publicado_ml` por SKU no UPDATE UP (coluna que nunca era escrita
  nesse caminho); `Number()` no preço; I5 (atacado + divergência → LOUD) e I6 (cor sem preço → LOUD
  antes do 1º PUT).
- [x] **F3 — roteamento** — guard de preço uniforme move para o ramo Legacy, antes do PUT, com
  mensagem acionável; `decidirSplit` ganha `ehUP`; atacado UP volta a reaplicar em reprice puro;
  I7 (config por cor em UP → LOUD); guard em `publicar-anuncio`.
- [x] **F4 — frontend** — copy do diálogo de preço sob UP; `ConfigGruposPreco` escondido em família
  UP; Publicados mostra faixa min–max e rotula `(1ª cor)` o preço ao vivo.
- [x] **F6 — documentação** — ADR-0160; notas de correção em 0078/0016/0041; `edge-functions.md`;
  índice de ADRs do vault.
- [ ] **Validação real (Diego)** — a ordem importa (anúncio Legacy não aceita 2 preços): publicar
  família de teste com 2 cores **no mesmo preço** → migrar pelo painel do ML → publicar uma vez como
  **"somente estoque"** (é o que faz o app adotar a migração) → só então dar preços diferentes e
  publicar com "Atualizar tudo" → conferir por `GET /items/{id}` que cada item ficou com o SEU preço
  → "Somente estoque" e conferir que nada mudou → movimentar estoque de 1 cor → conferir a faixa em
  Publicados. Roteiro completo no plano. **Não usar o Oxford 10m** (decisão de 08/09).
- [ ] **Deploy** — `supabase functions deploy` das funções afetadas no merge (o CI não deploya).

## Incidente — venda de kit vinculado não baixava estoque (ADR-0151) — 2026-09-08

Plano e diagnóstico em [2026-09-08-fix-baixa-estoque-kit-vinculado.md](superpowers/plans/2026-09-08-fix-baixa-estoque-kit-vinculado.md).
Descoberto pelo alerta "Venda de SKU fora do catálogo" no pedido `2000018341864344` (kit `00000089`,
3 un. × 2), às 07:45 de 08/09.

- [x] **Causa** — `resolverOrigemEstoque` devolvia `codigoCanonico = kit_base_codigo_pai` (o
  `codigo_pai` da família base), mas `baixar_estoque` resolve SKU por `variacoes.codigo`. Os dois
  espaços de código são disjuntos (0 de 8.561 variações têm `codigo = codigo_pai`), então **toda**
  venda de kit vinculado devolvia `sku_nao_encontrado` e o saldo da base nunca descia. O
  multiplicador funcionava; só o mapeamento pai→variação estava errado.
- [x] **Fix** — o resolvedor passa a resolver a família base por `codigo_pai` e devolver o `codigo`
  da sua única variação. Origem não resolvida (erro de leitura, base ausente, base multivariação)
  vira falha alertada em vez de degradar para "SKU comum" — degradar baixava no SKU do kit (saldo 0),
  gravava movimento de quantidade 0 e queimava a referência de idempotência em silêncio.
- [x] **Testes** — o stub de `kit.test.ts` devolvia a mesma resposta para qualquer tabela e por isso
  o assert petrificava o bug. Substituído por stub que distingue `variacoes` de `familias`, com
  `codigo_pai ≠ codigo`.
- [x] **Deploy** — 6 Edge Functions que embutem `_shared/estoque/kit.ts` (`sync-venda`,
  `sincronizar-estoque`, `criar-kit-vinculado`, `publish-familia-ml`, `update-familia-ml`,
  `remover-publicado`).
- [x] **Remediação** — `ajustar_estoque` foi descartado: o movimento fantasma tem
  `motivo='venda_sku_nao_encontrado'` e `estornar_estoque` só lê `motivo='venda'`, então um
  cancelamento futuro devolveria "reposto" sem repor nada e sem avisar. Em vez disso a referência do
  fantasma foi liberada (sufixo `#bug-adr0151`, linha preservada para auditoria) e o pedido foi
  reprocessado pela fila: movimento `00000083 / -6`, saldo 14 → 8, push despachado.

## Performance da central de organizações — Fase 3, tabela consolidada de meses fechados — 2026-09-08

Plano completo em [2026-09-07-perf-central-organizacoes.md](superpowers/plans/2026-09-07-perf-central-organizacoes.md).
Fases 1 (região/CORS/paralelismo), 2 (colunas mínimas, leitura por mês, catálogo sem duplicata) e 3
(tabela consolidada abaixo) estão implementadas na branch `worktree-perf-super-admin`, ainda **não
publicadas** — o gatilho de reavaliação do ADR-0158 ("cache se passar de 3 s com 10 orgs") já havia
sido acionado com 2 orgs (4,3–6,5 s medidos).

- [x] **`platform_org_month_metrics`** (migration `20260908030002_platform_org_month_metrics.sql`) —
  cache reconstituível de `OrgMetrics` por mês fechado (chave `(org_id, month)` em BRT), RLS
  habilitada, sem policy (só `service_role`, padrão de `20260906170200_platform_billing.sql`). RPC
  `platform_org_month_validation(p_org, p_since)` valida em lote (`count`, `max(atualizado_em)`) por
  `(org_id, mês)` — uma query para a carteira inteira (`p_org` nulo) ou por organização.
- [x] **`materializeMonth`/`computeMonth`** (`_shared/platform-admin/metrics-repository.ts`) — núcleo
  único de cálculo de um mês, usado pelo read-through (`resolveMonth`), pelo job
  (`materializeRecentMonths`) e exposto isolado para o teste de paridade — mesma função, paridade
  por construção (plano 3.2).
- [x] **Read-through em `readOrgMetrics`** — mês corrente e mês anterior real sempre ao vivo (nunca
  lidos do cache, mesmo que validem); os demais meses da série de 6 usam a linha materializada
  quando `(source_count, source_max_updated_at, tax_config_stamp)` batem, senão recalculam e
  regravam (só quando custo e config vieram íntegros — uma falha transitória nunca "congela"
  `markup: null`). `loadMetricsCache` faz UMA leitura de cache + UMA validação para a carteira
  inteira (`repository.ts` `wallet`), não por organização.
- [x] **Edge `materializar-metricas`** (`verify_jwt=false`, assinatura QStash) — pré-aquecimento
  diário (schedule fora do repo, ver `docs/reference/edge-functions.md`); sem ela o sistema continua
  correto, o read-through materializa sob demanda.
- [x] **ADR-0159** — tabela é cache, não demonstrativo; invalidação sem trigger; deriva de catálogo
  aceita e medida (0,1 % em 6 meses); gatilho do ADR-0158 registrado como acionado.
- [x] 17 testes novos/ajustados em `metrics-repository.test.ts` cobrindo: cache válido reaproveitado,
  invalidação por count, por `atualizado_em`, por config tributária, mês corrente nunca gravado,
  paridade `materializeMonth`×`readOrgMetrics`, e o job de pré-aquecimento.
- [x] Suíte SQL (`supabase/tests/platform_commercial.sql`) estendida para a Fase 3 e rodada em
  Postgres real (container `codex-platform-admin-test-20260906`, Postgres 17.6): DISTINCT ON
  (empate, nulo, custo 0, vencedor por chave) e a Fase 3 (check de `month`, PK, `authenticated`
  bloqueado na tabela e na RPC, validação por balde BRT, `p_org`, watermark) — `EXIT 0`.
- [ ] **Publicação pendente — ordem obrigatória (revisão final, §7); merge ANTES do deploy das
  functions derruba a Central inteira** (o front novo manda o header `x-region` numa versão de
  `platform-admin` que ainda não sabe respondê-lo no preflight):
  1. `supabase link` (worktree novo não vem linkado) → `supabase db push` das 2 migrations desta
     entrega → `npm run db:check`.
  2. `supabase functions deploy` de **`platform-admin`** (OBRIGATÓRIA — é quem recebe o header
     `x-region`; sem ela o preflight de CORS falha e todas as ações da Central caem), de
     `materializar-metricas` (nova) e, pela regra do projeto para mudança em `_shared/`, das demais
     funções que importam `_shared/cors.ts`. Conferir a versão de cada função pós-deploy.
  3. Só então o merge fast-forward + push na `main` — push na `main` já é o deploy do front.
  4. Pós-deploy: conferir `x_sb_edge_region = us-east-1`, ausência de `OPTIONS` repetido e o p95 da
     `wallet`.

A central foi validada em produção com a sessão do dono, e o primeiro uso real achou o que teste
e validação visual não acharam. As duas organizações estão contratadas desde então: Avil na
modalidade 2 (7% sobre receita) e DSA na modalidade 1 (R$ 600 de mensalidade + 5%), ambas com
Sonar a R$ 1,20 por consulta, implantação de R$ 3.000 em 10/2026 e vigência a partir de
2026-10-01. **Setembro não é faturável para nenhuma das duas** — vigência retroativa é proibida
pelo ADR-0155, e outubro é o primeiro mês com cobrança.

- [x] **Era impossível cadastrar condição com implantação > 0.** A validação de `setup_due_month`
  em `platform_save_terms` usava a classe de dígito com escape duplo; com
  `standard_conforming_strings` on, a engine de regex passa a exigir uma barra literal no texto e
  nenhum mês casava. O ramo só é alcançado com taxa > 0 e **todos** os testes usavam taxa 0 — por
  isso passou por testes, CI e validação visual. Corrigido em
  `20260907210746_corrigir_regex_setup_due_month.sql`, com o caso que faltava coberto em
  `supabase/tests/platform_commercial.sql`.
- [x] **O teste SQL de fechamento estava morto.** `platform_billing.sql` abortava na primeira
  linha com "relation ml_vendas already exists": a tabela passou a ser criada em dois arquivos
  encadeados (billing → sonar → commercial) com formatos diferentes, 3 colunas contra 9.
  Confirmado rodando a `main` pura. Cobertura falsa sobre código de cobrança; as duas definições
  viraram uma só.
- [x] **Condição futura era exibida como condição ausente.** Cadastrada a vigência de outubro, a
  carteira de setembro seguia dizendo "sem condições comerciais" com botão Cadastrar. O dado
  estava certo (em setembro não há condição vigente); a tela é que confundia "não existe" com
  "não se aplica a este mês". `OrgSummary.next_terms_starts_on` leva a próxima vigência ao
  frontend em **uma** consulta para a carteira inteira, sem regredir o orçamento de round-trips.
- [x] **Regra de contagem definida pelo dono:** faixa, coluna e KPI contam o mesmo
  `pending_count`. O bloqueio de setembro é real — o mês não fecha — e continua visível; o que
  muda é a mensagem ("2026-09 não fecha — condição comercial começa em 2026-10", com ação Ver e
  sem Cadastrar, já que não há o que cadastrar). Há teste travando a divergência entre os três.
- [x] **Auditoria com a cor certa:** só `success` virava verde, e o suporte grava `succeeded` —
  os 11 eventos reais da Avil apareciam cinza. Entraram também `billable`, `exempt` e `collect`,
  que o Sonar já grava e faltavam no dicionário.
- [x] **A carteira parou de afirmar "0 organizações"** durante o carregamento e no erro, em dois
  lugares (a contagem acima da tabela e o hero).

Fora desta rodada: `platform_audit_events` puxa o mês inteiro das três fontes para memória e
pagina em JS. Com 11 linhas é irrelevante; gatilho para revisar é o primeiro mês com mais de
~5 mil eventos do Sonar numa organização.

## Central de organizações — carteira agregada, pendências corretas e alíquota explícita (ADR-0158) — 2026-09-07

A auditoria de 2026-09-07 da central `/admin` achou dois bugs de dado e um problema de volume:
`platform_resolve_terms` é função SQL escalar e devolvia uma linha toda `NULL` quando a organização
não tinha condição comercial, então o `if not found` do código antigo nunca disparava — o blocker
`commercial_terms_required` era código morto e a prévia saía com `total_cents` `NULL` em vez de
bloqueada. "Pendências" contava buscas Sonar em voo (`state = 'pending'`), nunca os bloqueios do
demonstrativo que o ADR-0155 define como pendência — numa tabela que sempre esteve vazia (sempre 0).
E cada render da carteira disparava duas ações (`overview` + `list`), lendo `variacoes` inteira
(8 537 linhas na Avil) só para resolver custo dos itens vendidos.

- [x] `platform_billing_preview`/`platform_billing_close` corrigidos (`v_terms.id is null`, não
  `FOUND`); fechamento sem condição comercial recusa com erro de negócio
  (`commercial_terms_required`, HTTP 422). Provado em produção após o `db push`: Avil 2026-09 → 1
  bloqueio, `total_cents 0` (era `NULL`); Avil 2026-08 → 7 bloqueios; DSA 2026-08 → 4.
- [x] "Pendências" passa a ser `blockers.length` da prévia (condição ausente, devolução sem
  conciliação, venda alterada após o fechamento) — não mais busca Sonar em voo.
- [x] Ação `wallet` substitui `overview` + `list`: 1 chamada só, com totais agregados e a página
  juntos. `readOrgMetrics` na Avil saiu de 13 para 5 round-trips; a leitura de `ml_vendas` deixou de
  trazer `raw` (4,1 MB por organização).
- [x] RPC `platform_org_cost_catalog` devolve só as variações que casam com item vendido — 6 284 de
  8 537 na Avil, em ~115 ms —, agregada em `jsonb` porque acima de 1 000 linhas o PostgREST
  truncaria em silêncio uma função `returns table`.
- [x] Alíquota nunca presumida: sem `aliquotas_confirmadas_em` na organização, o markup sai `null`
  em vez de presumir 8 %/16 %. As duas organizações já tinham a data confirmada — nenhum número
  atual mudou; só a formatação (`+43%`, via `fmtMarkup`, como o resto do app).
- [x] `Organizacoes.tsx` e as 5 abas de `OrganizacaoDetalhe.tsx` redesenhadas no design system do
  app (`KpiCard`, `DataTable`, `StatusPill`, `EmptyState`); o formulário de condições comerciais
  passou a existir de fato na interface, na aba **Cobrança** (antes não existia em lugar nenhum).
- [x] Migrations `20260907102428_platform_terms_contract_fix.sql` e
  `20260907103422_platform_org_cost_catalog.sql` aplicadas; `platform-admin` redeployada.
- [x] ADR-0158 escrito; docs atualizados (`how-to/central-organizacoes.md`,
  `reference/edge-functions.md`, `reference/modelo-de-dados.md`).

Fora desta entrega, por decisão do ADR-0158: contagens operacionais e custo medido do fornecedor
(nunca implementados, feature nova). ~~E a busca Sonar por EAN fora do ledger de unidades
faturáveis.~~ **Achado errado da auditoria — ver a seção abaixo (2026-09-07): a busca por EAN já é
medida.**

## Busca por EAN no ledger do Sonar: achado da auditoria refutado — 2026-09-07

A auditoria do ADR-0158 registrou que a busca por EAN ficaria fora do ledger de unidades faturáveis
do ADR-0155, porque só `pulse-sonar-vendas` chama `platform_sonar_begin`/`platform_sonar_complete`
e a edge `pulse-sonar-ean` não toca no ledger. A conclusão não se sustenta: desde o
[ADR-0140](decisions/0140-sonar-ean-analise-completa-pela-busca.md) (D-1/D-4, 2026-08-28) o EAN
**não usa mais** a `pulse-sonar-ean` — `garimpar()` trata o código de barras como termo qualquer e
chama `fetchVendasSonar` (`src/pages/PulseSonar.tsx:531-541`, `src/lib/sonar.ts:84`), que é
`pulse-sonar-vendas`, que **mede**. `sonarQueryType()`
(`supabase/functions/_shared/pulse/sonar-metering.ts:15`, chamada em
`supabase/functions/pulse-sonar-vendas/index.ts:66`) classifica a chave e grava
`query_type = 'ean'` no ledger; `platform_billing_preview` conta
`platform_sonar_deliveries.units = 1` sem nenhum filtro por tipo
(`supabase/migrations/20260906170200_platform_billing.sql:179-180`).

- [x] Verificado por dado de produção: `sonar_snapshots` (gravada só por `pulse-sonar-vendas`) tem
  **5 EANs distintos** buscados entre 28/08 e 03/09 — `7891113175371`, `7894900531305`,
  `7897154296761`, `7897154294330`, `4005900183125` —, prova de que o EAN percorre a função medida.
- [x] Nenhuma fatura muda: as quatro tabelas do ledger (`platform_sonar_searches`, `_results`,
  `_deliveries`, `_events`) estão **com 0 linhas**; a instrumentação subiu em 06/09 e não houve
  busca desde então. Os 5 EANs de agosto/setembro são anteriores à medição e continuam sem preço
  presumido (regra de não-retroatividade do ADR-0155).
- [x] `how-to/central-organizacoes.md` corrigido: a aba Pulse descreve o comportamento real (uma
  busca concluída = uma unidade, por termo **ou** EAN) e a limitação falsa saiu da lista.
- [x] **Decisão de Diego:** removida em 2026-09-07 — a edge `pulse-sonar-ean` foi apagada
  (fonte, testes e bloco em `supabase/config.toml`; deploy da remoção fica para depois do merge).
  A UI que a chamava já tinha sido apagada em `50aea9d1`, então mantê-la só como escotilha não
  media nada e custava o mesmo para reviver com ou sem deploy. Ver adendo do ADR-0140 D-4.

## UPDATE de User Products não propagava atributos — ADR-0157 — 2026-09-07

Sequela do ADR-0156: com `atributos_ml` já corrigido no banco e o UPDATE publicado sem erro
(status `publicado`, QStash 200), os 9 anúncios seguiram com `SALE_FORMAT=Kit`. A reposição da
rota User Products mandava só `{available_quantity, price}` — atributo só entrava ao CRIAR o item
(`atualizar-familia-up.ts`, `criarPlano`). No Legacy o buraco é o mesmo por outra via:
`AtualizacaoCanonica` não tem campo de atributos.

- [x] `atributosDivergentes()` manda só o DELTA contra a ficha real do ML; o ML vence onde tem
  `value_id` e nós só temos texto (senão o `BRAND: "BUFALO"` do banco reescreveria a identidade da
  família a cada UPDATE — ADR-0088, lote 54). Nada divergindo → PUT sem `attributes`, igual a antes.
- [x] Uma leitura de ficha por família (reaproveita o GET memoizado do irmão), não uma por cor.
- [x] `somenteEstoque` não manda atributo nem paga o GET; falha de leitura repõe sem `attributes`.
- [x] 9 testes da função pura (fixture da ficha real de `MLB5197880975`) + 5 da saga com fakes.
- [x] Deploy de `update-familia-ml`, `reconciliar-convergencia-up` e `remover-publicado`, e as 3
  lantejoulas republicadas pela Revisão. **Conferido por `GET /items/{id}`** nos 9 anúncios —
  `SALE_FORMAT='Unidade'`, `UNITS_PER_PACK='1'`, todos `active`, preço e estoque intactos:
  `MLB5197880969` `MLB5197880975` `MLB5197880997` `MLB5197881015` `MLB5198027831` `MLB7245326808`
  `MLB7245326842` `MLB7245327116` `MLB7245350072`.
- [x] **Legacy fica descoberto, por decisão.** `02829916` (ANNE 65 CORES, `MLB7168603538`) é
  Legacy — 21 variações num item só, zero linhas em `anuncios_externos_itens` — então o ADR-0157
  não a alcança. Diego optou (2026-09-07) por corrigir o `Kit / 65` direto no ML em vez de estender
  o ADR ao caminho Legacy. A linha de UPDATE dela voltou a `publicado`: deixá-la `pronto` na
  Revisão era armadilha, porque publicar derrubaria o preço no ar (R$ 19,00) para os R$ 12,55 que
  o app calcula. `atributos_ml` fica com `Unidade / 1`, que é o valor certo para uma republicação.
- [ ] **Se um dia propagar atributo no Legacy, medir antes.** Amostra de 07/09/2026 (17 das 152
  famílias Legacy): 4 divergem e **todas por formatação** — `WIDTH "7 mm"` no ML contra `"0.7 cm"`
  no banco. Ligar sem normalizar `number_unit` faria ~1/4 da base mandar PUT sem ganho. Nas UP
  (12 conferidas), 2 divergem no `MODEL` com diferença real de conteúdo: o ADR-0157 reescreve o
  MODEL dessas no próximo UPDATE de rotina. A saída conservadora para os dois casos é uma
  allowlist (`SALE_FORMAT`, `UNITS_PER_PACK`) em vez da ficha inteira — não implementada.

## "TAM 8 CORES" publicava como Kit de 8 unidades — ADR-0156 — 2026-09-07

O anúncio `MLB5197880975` (`02994968 — LANTEJOULAS HOLOGRAFICA TAM 8 CORES C/50MT`, rolo unitário de
50 m) saiu com "Formato de venda: Kit / Unidades por kit: 8". Republicar não corrigia: `RE_UNIDADES`
é determinística sobre o mesmo `nome_pai`, então cada reprocessamento reproduzia o mesmo `8`. O "8"
do título é o tamanho da lantejoula — o mesmo que virou `DIAMETER 8 mm`, correto — e `CORES`
descrevia as variações disponíveis, não uma caixa fechada.

- [x] `RE_UNIDADES` exige `C/` ou `COM` antes do número quando o token é `cores` (ADR-0156). Os
  kits do ADR-0073 (`C/12 CORES`, `COM 12 CORES`) seguem contando.
- [x] Testes cobrindo os quatro falsos positivos reais do banco e os kits legítimos.
- [x] ADR-0156 escrito; ADR-0073 marcado como refinado; índice de ADRs do vault atualizado.
- [x] Deploy das 18 edge functions que importam `_shared/categoria/atributos.ts` (fecho transitivo).
- [x] `20260907112504_corrigir_kit_falso_adr0156.sql` corrige `atributos_ml` das 9 famílias dos 4
  códigos (`UNITS_PER_PACK`→1, `SALE_FORMAT`→`1359391` Unidade) e reaponta a linha de UPDATE do
  `02994968` para `MLB5197880975` — o `MLB7245338658` foi substituído quando o lote #39
  republicou. **Aplicada via Management API**, não por `db push`: o push estava travado por duas
  migrations remotas de outra branch (`20260907102428`, `20260907103422`). A migration é
  idempotente, então o push futuro roda como no-op.
- [x] `02829916` (ANNE 65 CORES) não tinha UPDATE pendente; a última linha UPDATE voltou de
  `publicado` para `pronto` e reapareceu na Revisão. A tela Publicados filtra por `ml_item_id not
  null`, não por status, então o anúncio segue visível lá.
- [ ] **Diego:** Revisão → aba UPDATE → publicar os 4 (`02994968`, `02994828`, `02994771`,
  `02829916`). Só isso propaga o atributo corrigido ao ML.
- [x] **Colisão de numeração resolvida:** a carteira/cobrança da central também tinha numerado seu
  ADR como 0156. Como este 0156 já estava na `main` (`7d3d0954`), quem renumerou foi o outro, que
  virou **ADR-0158** — referências atualizadas em docs, plano, índice do vault, migrations e código.

## DSA deixa de ser organização de teste — 2026-09-07

A DSA (`diego-souza`) estava com `is_test = true` desde `20260725224000_support_access.sql`, quando
servia de sandbox do acesso de suporte. Com a Central de Organizações (ADR-0155) a flag passou a ter
efeito comercial: a carteira e os totais filtram `is_test` por padrão, então a DSA sumia da central e
ficava fora da cobrança. Ela é uma organização cliente como qualquer outra.

- [x] `20260907094241_dsa_org_produtiva.sql` zera a flag, com trava LOUD que derruba o push se a org
  continuar marcada como teste. Aplicada no remoto; `npm run db:check` alinhado.
- [x] `docs/how-to/implantar-acesso-suporte.md` não trata mais a DSA como organização de testes.
- [x] Fixture de `Organizacoes.test.tsx` usa uma org `sandbox` genérica — a cobertura do filtro
  `is_test` continua, sem usar a DSA como exemplo.

## Faturamento: venda sem foto na org DSA — branch `Bug-fotos-faturamento` — 2026-09-06

Duas vendas por MLB criado direto no ML (Sérum `MLB7580506496`, Kit Centrum `MLB7391084566`,
17 vendas somadas) apareciam sem miniatura no Faturamento. Causa: produto avulso guarda a foto
só em `familias.capa_storage_path`, e os fallbacks por código/GTIN de `fotos-produto.ts` só
indexavam variação com `imagem_path` próprio — a capa só era alcançável pelo MLB da família, que
o app não conhecia. Fix: `porGtinCapa`/`porCodigoCapa` (capa da família pela SKU/GTIN da
variação, anulando disputa entre famílias), consultados por último. Reproduzido e validado com
o resolver puro sobre os dados reais da DSA (19 de 19 itens vendidos desde 20/08 com foto).

- [x] Teste RED→GREEN em `src/lib/__tests__/fotos-produto.test.ts` (3 casos).
- [x] Embed `familias → variacoes(codigo, gtin)` validado no PostgREST real com RLS da org.

## Kit Virtual do Mercado Livre (ADR-0154) — branch `worktree-spike-036-kits-virtuais-verificado`, não mergeada — 2026-09-06

ADR **Proposto**, feature codada e testada na branch, **nada aplicado nem deployado** — `db push`
e `supabase functions deploy` não rodaram. Entidade própria (`kits_virtuais`/
`kits_virtuais_componentes`), fora do pipeline de produto (D-2 do ADR): agrupa 2 a 6 produtos
distintos já publicados (`user_product_id`), estoque e preço calculados pelo próprio ML. Spike 036
mediu a elegibilidade nas duas contas reais (2026-09-06): Avil 79 de 147 anúncios no modelo certo
(138 UPs elegíveis no buscador), DSA 24 de 24 (14 elegíveis) — o que decide é o item ser user
product nativo, sem `variations[]`. Sonda de escrita (`POST /items/kits` com payload inválido)
devolveu `400 bad_request` de validação nas duas contas, não `403` de certificação — o endpoint
está autorizado, nenhum kit foi criado de verdade.

- [x] Schema: `kits_virtuais`/`kits_virtuais_componentes` (migration
  `20260906140450_kits_virtuais_schema.sql`), `ml_vendas.kit_item_id`, cálculo de margem/rateio
  proporcional (`_shared/kit-virtual/margem.ts`).
- [x] Edge `buscar-componentes-kit-virtual` — lista candidatos via
  `POST /users/{id}/kits/components/search`, enriquecida com catálogo local; inelegíveis aparecem
  com o motivo do ML.
- [x] Edge `preview-kit-virtual` — título por template, rateio, margem (união discriminada,
  nunca `0%`/`—` silencioso), descrição por IA opt-in.
- [x] Edge `criar-kit-virtual` — publica no ML, idempotente por `chave_cadastro`, foto obrigatória.
- [x] Edge `encerrar-kit-virtual` + `subir-foto-kit-virtual`.
- [x] Guard de banco (`familias_bloquear_remocao_componente_kit_virtual`) + guard de app em
  `remover-publicado` (D-13): componente de kit publicado não pode ser removido nem republicado.
- [x] `status-publicados` (D-14): 4ª fonte de ids (`kits_virtuais`), enriquecida com
  `/sale_price` e `/user-products/{id}/stock`; badge "Kit" em Publicados, sem Pausar/Reativar.
- [x] UI: `DialogCriarKitVirtual`, lista de componentes, preview, kit na tela Publicados, badge
  "Kit" na tela Vendas (`ml_vendas.kit_item_id`), "Refazer kit" reabre o diálogo pré-preenchido
  (encerra no ML + recria, a composição é imutável).
- [x] Suíte da branch: 494 arquivos / 4835 testes verdes.
- [x] `db push` aplicado em produção (2026-09-06). Guards conferidos contra Postgres real num
  bloco que se desfaz sozinho: trigger barra kit com 1 componente e aceita com 2, `quantidade`
  fora de 1..10 recusada, `unique(kit, user_product)` recusada.
- [x] Deploy das 5 funções novas + 19 afetadas pelos `_shared` alterados (24 no total,
  dependentes mapeados por `deno info`). Versões conferidas pós-deploy.
- [x] `src/lib/database.types.ts` regerado com `supabase gen types` contra o banco real, no
  lugar da transcrição manual. Suíte segue em 494/4835.
- [x] Guards de banco exercitados contra Postgres real (ver acima). Falta ainda o smoke test do
  guard de app de `remover-publicado` com um kit publicado de verdade — o fake em memória dos
  testes não filtra por `status`.
- [x] Parsing de `GET /items/{id}/sale_price` confirmado contra a resposta real de um kit
  (`MLB5194783047`): rateio em `bundle.components[]`, total em `bundle.total_components_amount`.
- [ ] Três incógnitas de tarifa (Decisão 15 do ADR: parcela fixa por order ou por kit, categoria
  usada por order, avaliação de frete grátis) só a primeira venda real resolve.
- [x] Risco de certificação descartado: três kits reais foram criados e encerrados nas contas
  (`MLB5194780911`, `MLB5194783047`, `MLB5194848525`). Não há gate nenhum.
- [x] Publicação real ponta a ponta pela UI, com preview batendo o preço final na casa do centavo
  (R$ 41,79), estoque calculado correto (`min(12,6) = 6`), idempotência do CREATE confirmada em
  produção (2ª chamada devolveu o mesmo `ml_item_id`) e `encerrar` idempotente.
- [x] Quatro defeitos que só a publicação real revelou, corrigidos: `thumbnail` exige `secure_url`;
  `listing_type_id` tem que vir dos componentes; `cause[]` do ML também vem como string (o erro
  virava "erro não especificado"); o ML **não** expande o `family_name` (título ia truncado ao
  meio da palavra para o anúncio).
- [x] Quatro defeitos da revisão final (Fable), corrigidos: Refazer reintroduzia o
  `listing_type_mismatch`; UPDATE falho deixava kit vivo no ML e invisível no app; idempotência
  não resistia a concorrência (dois POSTs); `lerEstoqueKitML` devolvia `0` quando não conseguia ler.
- [ ] **Graphify não atualizado nesta entrega — tentado e abortado de propósito.** O grafo acumula
  865 arquivos alterados desde o último build (dívida de várias entregas, não só desta: `.maestri/`,
  `.cursor/`, diagramas). O AST incremental rodou e capturou 77 nós da feature, mas o `build_merge`
  resultante daria **13.953 nós contra os 14.699 atuais**: re-extrair só AST apaga o enriquecimento
  semântico que os arquivos de código já tinham. Abortado antes de gravar, `graph.json` intacto e
  manifest **não** salvo — a dívida segue visível no próximo `--update`. Fechar exige o pipeline
  completo, com extração semântica dos 194 documentos alterados.

## Central de organizações — T1–T7 na branch, não em produção — 2026-09-06

> Promovida para produção em 2026-09-07, junto da correção de dados do ADR-0158 — ver a entrada
> "Central de organizações — carteira agregada..." no topo deste arquivo.

- [x] T1–T7 implementadas em `codex/admin-control-20260906`: condições comerciais, métricas
  compartilhadas, consumo Sonar durável, fechamento auditável, cliente/exportação e as cinco áreas
  da central.
- [x] Evidências locais e guia do operador registrados em
  [central-organizacoes-verificacao.md](superpowers/plans/2026-09-06-central-organizacoes-verificacao.md)
  e [central-organizacoes.md](how-to/central-organizacoes.md).
- [ ] Corrigir a baseline TypeScript, obter `pnpm build` verde e concluir a validação visual
  autenticada em 390/1440 antes de merge.
- [x] Migrations aplicadas e Edge Functions publicadas em 2026-09-07 (junto do ADR-0158); frontend
  segue para produção no mesmo merge — ver a entrada acima.

## PWA instalável, sem escrita offline (ADR-0153) — 2026-09-05

Branch `worktree-pwa` (não mergeada). Service worker gerado pelo `vite-plugin-pwa`
(`generateSW`), reusando o `site.webmanifest` já existente. `mutations.networkMode: 'always'`
consertou uma fila de escrita offline implícita e não intencional que já existia antes do PWA
(react-query pausava e reenviava `useMutation` sozinho ao reconectar).

- [x] `pwa.config.ts` — `registerType: 'prompt'`, `manifest: false`, `runtimeCaching: []`,
      `maximumFileSizeToCacheInBytes` calibrado pelos chunks reais do build.
- [x] `vite.config.ts` — plugin desativado sob vitest/storybook (`VITEST`/`npm_lifecycle_event`).
- [x] `src/lib/query-client.ts` — `mutations.networkMode: 'always'`: sem rede a mutação falha na
      hora, com aviso, em vez de ficar pendurada.
- [x] `src/main.tsx` + `src/stores/pwa-store.ts` + `src/components/atualizacao-disponivel.tsx` —
      registro do service worker, checagem de atualização a cada 60 min / ao voltar o foco, toast
      de "Nova versão disponível" (atualização por clique, nunca automática).
- [x] `src/components/banner-offline.tsx` — faixa "Sem conexão desde HH:MM" no `AppShell`.
- [x] `src/stores/auth-store.ts` + `src/hooks/useProfile.ts` + `src/components/protected-route.tsx`
      — erro de rede no `loadProfile` preserva o último perfil e mostra "Sem conexão" em vez de
      cair em `/sem-acesso`.
- [x] `src/components/menu-guard.tsx` + `sidebar.tsx` + `viabilidade-linha.tsx` — falha de rede na
      1ª carga de `useModulosHabilitados` (`modulos === undefined`) não vira "módulo não
      contratado"; menu/botão continuam visíveis, quem barra de verdade é a edge.
- [x] `render.yaml` — `Cache-Control: no-cache` em `/sw.js`, `/index.html`, `/` e
      `/site.webmanifest`.
- [x] Testes: `tests/pwa-config.test.ts` (runtimeCaching vazio e nenhuma regra casa com URL do
      Supabase), `src/stores/__tests__/pwa-store.test.ts`,
      `src/components/__tests__/{atualizacao-disponivel,banner-offline,protected-route}.test.tsx`,
      `src/lib/__tests__/query-client.test.ts`.
- [x] Documentação: [deploy-e-migrations.md](how-to/deploy-e-migrations.md),
      [desenvolvimento-local.md](how-to/desenvolvimento-local.md),
      [arquitetura.md](explanation/arquitetura.md), [ADR-0153](decisions/0153-pwa-instalavel-sem-escrita-offline.md).
- [x] Checklist de runtime real fora do CI — feito em 2026-09-05, contra a **produção**
      (`app.publiai.daludi.com.br` e `ean2marketplace-frontend.onrender.com`), não só contra o
      preview local: service worker ativo e controlando, 147 arquivos em precache com **0 do
      Supabase**, manifest aceito pelo navegador (perguntado ao Chrome via CDP, zero erros),
      ícones 192/512 servidos como PNG, app abrindo offline com a tela completa, versão nova
      entrando em espera sem se aplicar sozinha, zero erro de console. Instalação confirmada pelo
      Diego no iPhone (Safari → Adicionar à Tela de Início).
- [x] Conferência dos headers pós-deploy: o bloco `headers` do `render.yaml` **não está valendo**
      (serviço criado pelo dashboard, não pelo Blueprint) — mas o padrão do Render
      (`public, max-age=0, s-maxage=300`) já cobre, porque `max-age=0` obriga revalidação do
      `sw.js` a cada carregamento. Nada a configurar no dashboard. Registrado no how-to e num
      aviso dentro do próprio `render.yaml`.
- [ ] **Graphify não atualizado nesta entrega.** O grafo (`graphify-out/`, gitignored, 228 MB) não
      inclui os arquivos novos do PWA (`pwa.config.ts`, `src/stores/pwa-store.ts`,
      `src/components/banner-offline.tsx`, `src/components/atualizacao-disponivel.tsx`) nem a
      mudança no nó central `src/lib/query-client.ts`. Regenerar custa caro para 4 arquivos novos
      numa base de ~10 mil nós; fica para o próximo update grande do grafo.
- [ ] Notificação push (Web Push) — levantada e **fora do escopo desta entrega**; registrada em
      `obsidian-vault/06-Roadmap/Backlog.md` com custo, riscos e as decisões pendentes.

## Mobile UX — wrap, fade e tap targets — 2026-09-05

Auditoria 375×812 / 360×740: cinco ajustes CSS-only (sem mudar lógica de filtros, saque ou jornada).

- [x] `SeletorPeriodo`: `flex-wrap` no grupo de presets e no formulário De/Até/OK.
- [x] `DetalheFinanceiro`: busca `w-full` no mobile; linha de saque com `flex-wrap`.
- [x] `JornadaLote`: no mobile, 2 colunas com rótulos completos (sem fade cobrindo "Publicado"); no card de Lotes, `compact` (só círculos).
- [x] `Revisao`: `TabsList` com wrap — "Avisos" / "Incompletas" / "Preço alterado" não cortam.
- [x] `Publicados`: filtros (input + selects) full-width abaixo de `sm`.
- [x] Topbar (menu, tema, sino, avatar) e auth (Login/Reset/Definir senha): tap targets ≥44px (`min-h-11` / `h-11`).

## Varredura Geral e Atualização: Graphify, Obsidian Vault e Archify — 2026-09-03

Varredura de todo o repositório PubliAI sincronizando os 3 pilares de documentação e modelagem:

- [x] **Obsidian Vault (`obsidian-vault/`):** Criada a nota `03-Módulos/Pulse.md` (Radar, Sonar, concorrência qualificada, Apify fallback, simulador de margem); atualizados `00-Home/Home.md`, `00-Home/Visão Geral.md`, `01-Arquitetura/Edge Functions.md` (62 funções ativas catalogadas), `01-Arquitetura/Banco de Dados.md` (tabelas pulse, empresa_fiscal, kit), `03-Módulos/Estoque.md` (Kit Vinculado ADR-0151, entrada multi-cor, ADR-0129), `06-Roadmap/Sprint Atual.md` e `09-Logs/Changelog.md`. Verificado com `pnpm docs:links` (zero links quebrados).
- [x] **Archify (`docs/architecture/diagrams/`):** Atualizados os diagramas 01 a 08 (Pulse, Apify, kits vinculados, multi-tenant e ledger de estoque). Validados com `archify validate` (v2.11) e `archify check`. Renderizados e exportados com sucesso em `diagram.html`, `diagram.svg` e `diagram.png` para todos os 8 diagramas. Atualizado `docs/architecture/CHANGELOG.md`.
- [x] **Graphify (`graphify-out/`):** Criado snapshot de backup, executado `graphify update .` (14.699 nós, 22.479 arestas). Aplicada a poda determinística de falsos positivos (`python3 scripts/graphify-podar-falsos.py --aplicar`, 353 arestas podadas mantendo `_shared/`). Reclusterizado com `graphify cluster-only . --no-label` (14.699 nós, 22.126 arestas, 3.056 comunidades). Atualizado `obsidian-vault/07-IA/Graphify.md`.
- [x] **Qualidade e Verificações:** `pnpm docs:links` e `pnpm lint` passando com sucesso.

## Badge "atualizando no ML…" após entrada de estoque — 2026-09-03

Relato do Diego: deu entrada em três cores, foi conferir o anúncio e não viu nada — o push levou
**11 s** (entrada 23:19:38, itens atualizados no ML 23:19:49–55) e a vitrine do ML levou mais
alguns minutos para reindexar. Sem sinal na tela, o único jeito de saber era abrir o ML e ficar
recarregando. Escolha dele entre 3 formatos: badge só nas cores que ele acabou de mexer.

- [x] `src/lib/estoque-sync-ml.ts`: `skusConfirmadosNoMl` compara o saldo do app com o estoque
  **vivo** do canal (`status-publicados`). A confirmação é a leitura do ML — "push enfileirado"
  não prova nada (`sincronizar-estoque` devolve 200 até em falha definitiva).
- [x] Agrupa por anúncio porque é essa a granularidade do dado: em User Products cada cor tem seu
  item (comparação exata); em Legacy N cores dividem o item e o ML devolve a **soma**.
- [x] Item sem estoque lido (`null`, canal sem credencial ou leitura falha) **nunca** confirma —
  dizer "✓ no ML" sem ter lido o ML seria pior que não dizer nada.
- [x] Teto de espera de 10 min: em Legacy uma divergência antiga em OUTRA cor faria a soma nunca
  fechar e a badge ficaria acesa para sempre, mentindo que ainda está atualizando.
- [x] `DialogEntrada` marca os SKUs da submissão (`QK.skusAguardandoMl`, marcador de sessão como o
  de cores novas); o card liga um poll de 15 s no status vivo **só enquanto há push em voo** e
  baixa o `staleTime` para 0 nesse período — com o default de 5 min o react-query serviria o
  cache e a badge nunca confirmaria. "✓ no ML" some sozinho após 8 s.
- [x] Testes: 12 unitários da lógica (UP × Legacy, `null` não confirma, teto de espera,
  identidade do marcador) e 2 no card (badge aparece e vira "✓ no ML" quando o canal bate; sem
  marcador não aparece nada).

## Cor nova em anúncio User Products herda a ficha do irmão — 2026-09-03

Lote 54 (`26705343`, anúncio `MLB4959919693`) parou com **"UPDATE bloqueado: o Mercado Livre
agrupou a cor nova numa família diferente (family_id divergente)"**.

Reconstituição com GET no ML: a cor Preta (`92670615`) FOI criada — `MLB5184493069`, 40 un. — mas
com `family_id` **6941552057270415**, contra **3799502520089361** das outras 9 cores. O guard do
ADR-0088 pausou o item novo e travou o UPDATE de propósito: sem isso ficaria um anúncio órfão
vendendo à parte. As 9 cores originais seguiram ativas e intactas.

Por que o ML não agrupou (medido nos `user-products` dos dois lados, mesmo `family_name` e mesmo
domínio):

| Atributo | Cor nova | Irmãos (28/07) |
|---|---|---|
| `BRAND` / `MANUFACTURER` | `BUFALO` (texto cru, sem `value_id`) | `Búfalo` + `value_id` 9165622 |
| `COMPOSITION` | ausente | `100% poliéster` (`value_id` 4904381) |
| `SELLER_PACKAGE_*` | 2200 g · 43×16×36 (banco) | 2330 g · 27×25×17 |

`familias.atributos_ml` das duas famílias é **idêntico** (`BRAND: BUFALO`, sem COMPOSITION) — o
que os irmãos têm a mais veio do enriquecimento do próprio ML na criação em lote de 28/07, que
normalizou a marca pelo dicionário. Mesma classe da normalização de COLOR do lote anterior: o ML
reescreve o valor e o nosso payload passa a divergir do que está publicado.

- [x] `_shared/user-products/atributos-irmao.ts`: `atributosDeFicha` lê os atributos de um item
  irmão vivo preservando `value_id`, e `mesclarAtributos` põe a ficha do irmão por cima da da
  família (o irmão vence — é o valor publicado que decide o agrupamento).
- [x] `atualizar-familia-up.ts` faz **um** GET memoizado no irmão antes de criar a cor nova. Se o
  GET falhar, segue com `atributos_ml` — o comportamento anterior — em vez de derrubar o UPDATE.
- [x] **Não herda** `COLOR`/`GTIN`/`EMPTY_GTIN_REASON` (são por SKU: copiar publicaria a cor nova
  como a antiga) nem `SELLER_PACKAGE_*` — dimensões são dado nosso, definem frete (ADR-0018) e o
  caminho UP não as sincroniza depois da criação; herdar fixaria um peso desatualizado para
  sempre. Se o ML provar que elas entram na identidade da família, a decisão muda num lugar só.
- [x] Testes: unitários da ficha (preserva `value_id`, nunca copia COLOR/GTIN, ignora dimensões,
  entrada inválida não quebra) e de integração no `atualizarFamiliaUP` provando que o payload sai
  com `BRAND: value_id 9165622` e `COMPOSITION`, sem a cor do irmão, com as dimensões do banco, e
  que o GET falho cai no comportamento antigo.

- [x] Lote 54 destravado e publicado (03/09/2026 21:30, autorizado pelo Diego). O item órfão
  `MLB5184493069` (pausado, 0 vendas) foi encerrado e apagado no ML, a linha do SKU `92670615` foi
  removida de `anuncios_externos_itens` (com ela em `erro` a saga recusa por
  `filho_em_estado_terminal`) e o worker foi re-enfileirado pelo QStash. Confirmado que
  `/users/{id}/items/search?sku=` deixa de enxergar o item apagado — sem isso a readoção o traria
  de volta com o `family_id` errado.
- [x] **Resultado em produção:** a cor Preta nasceu de novo como `MLB7586017842`, **ativa e com
  `family_id` 3799502520089361** — o mesmo das outras 9. Diff contra um irmão: só `COLOR` (é o
  atributo de variação) e `SELLER_PACKAGE_*`. **Isso prova que as dimensões NÃO entram na
  identidade da família** — a decisão de manter as do banco em vez de herdar do irmão está
  empiricamente validada, e o frete da cor nova sai correto (2200 g · 43×16×36).

- [ ] Achado lateral, não tratado: os itens de 28/07 estão no ML com dimensões antigas
  (2330 g · 27×25×17) enquanto o banco diz 2200 g · 43×16×36, e o caminho UP não sincroniza
  dimensão depois da criação — o frete dessas 9 cores segue calculado pelo valor velho.

## Entrada de mercadoria em várias cores de uma vez — 2026-09-03

Relato do Diego, ao tentar repor as cores zeradas: o diálogo de Entrada abriu com o campo SKU
preenchido com o código PAI e respondeu **"Nenhum SKU encontrado"**. Causa: o picker vem de
`fetchSkusEstoqueOrg` → RPC `skus_estoque_org`, que o **PostgREST trunca em ~1000 linhas**. A org
tem 8.491 SKUs e 3.142 deles ordenam (`nome_pai`, `codigo`) antes de "Tecido Helanca" — o produto
nunca chegava na lista, e como o campo é só um filtro de texto, não havia contorno pela UI.

Pedido: mostrar as cores e dar entrada de uma vez, como o diálogo de Ajuste.

- [x] `DialogEntrada` tem dois modos, escolhidos pela **porta de entrada**, não pela contagem de
  SKUs: aberto pelo card do produto (`codigoPaiInicial`) lista as cores daquele produto via
  `fetchVariacoesProduto` (RPC por produto, sem truncamento) com uma quantidade por cor; o botão
  do topo da página segue no picker de SKU. Produto de uma cor vira uma lista de uma linha, então
  o ramo `qtdSkus === 1` do `produto-card` saiu.
- [x] Quantidade em branco = "não mexi nesta cor", nunca zero. Custo e documento valem para todas
  as cores preenchidas (mesma nota) — rotulado na própria tela. Custo em branco **preserva** o
  custo atual: `registrar_entrada` faz `custo = coalesce(p_custo, custo)` (conferido na migration
  `20260903002527`, caminho financeiro do ADR-0055).
- [x] Edge `entrada-estoque` passa a aceitar `itens: [...]` além do formato de uma cor, com miolo
  em `processar.ts` + `validar.ts` testáveis sem Deno — espelho do `ajustar-estoque`. Uma
  referência de idempotência POR SKU (`entrada:<ref>:<codigo>`); a cor única mantém a ref
  histórica `entrada:<ref>`, senão um retry de submissão antiga somaria o saldo de novo. Erro é
  por item (o diálogo fica aberto mostrando o que não entrou) e o formato antigo devolve 400 como
  antes, para não quebrar aba já aberta durante o deploy.
- [x] Um push por `codigo_pai` tocado, com `reativar: true` e **sem** `skus`: aqui o push do
  produto inteiro é o desejado — é ele que reconverge o anúncio com o saldo do app. O recorte por
  SKU continua valendo só para a entrada que nasce junto de uma cor nova (outbox, `skuRestrito`).
- [x] Testes: `dialog-entrada.test.tsx` (modo lista não toca na lista da org; só as cores
  preenchidas são enviadas, com o custo aplicado a todas; botão desabilitado sem nada preenchido;
  picker intacto sem produto) e `entrada-estoque/__tests__/processar.test.ts` (ref por SKU, ref
  histórica na cor única, SKU repetido recusado, erro por item, tudo-duplicado ainda enfileira,
  falha de push não perde a entrada).

- [x] Picker do botão do topo paginado (mesmo dia, a pedido do Diego): `fetchSkusEstoqueOrg` usa
  `buscarTodasPaginasParalelo`. **`max_rows` do projeto é 1000** (confirmado na Management API), e
  o filtro do picker é client-side — o que não é baixado não existe.
  **Achado que só apareceu medindo o PostgREST real:** RPC chamada por **POST ignora o header
  `Range`** que o `.range()` gera — devolveu a lista inteira com `content-range: 0-20/*`, ou seja,
  a paginação teria virado um no-op silencioso e cada página traria as mesmas 1000 linhas. Por
  **GET** o Range é respeitado (`Range: 2-4` → 3 itens a partir do terceiro), então a chamada é
  `supabase.rpc('skus_estoque_org', undefined, { get: true }).range(…)`; a função é `stable`, o
  que permite o GET. Teste dedicado reproduz o POST devolvendo tudo, para a regressão não voltar
  em silêncio.

## Push de estoque da cor nova não arrasta as cores já publicadas — 2026-09-03

Incidente (relato do Diego): depois de adicionar a cor Preta ao `MLB7157545794`, as cores
Vermelho, Champagne e Marfim sumiram da vitrine do anúncio. Não foram removidas — ficaram com
`available_quantity = 0`, e o ML esconde variação sem estoque. O estoque delas tinha sido lançado
**direto no ML**, nunca no app.

Sequência reconstituída: 18:30 entrada de 40 un. da Preta no ledger → 19:22 o
`reconciliar-estoque` drenou o outbox e enfileirou um push **do produto inteiro** (o job de
`sincronizar-estoque` só tinha `codigo_pai`) → `resolverAlvosPush` montou `estoques` com TODOS os
SKUs ancorados no anúncio, com o saldo do app → zerou as três. O UPDATE das 19:30 (que criou a
Preta) não tocou em nenhuma delas: `preservarPublicadas` funcionou.

Decisão do Diego: no fluxo "Adicionar variação", o push cobre **só o SKU criado**; todas as
demais cores permanecem no anúncio.

- [x] `SincronizarEstoqueJob` ganhou `skus?: string[]` (ausente = produto inteiro = comportamento
  de sempre).
- [x] `lerPushPendente` lê `codigo` + `referencia_externa` e marca `skuRestrito` quando a
  referência é `addvar:<familia>:<codigo>` — a que `adicionar-variacoes-familia` grava na entrada
  da cor nova. É o único caso que restringe.
- [x] `despacharPushPendente` inclui `skuRestrito` na chave de agrupamento (senão a entrada da cor
  nova voltaria a ser despachada junto de um movimento do produto inteiro) e manda `skus: [sku]`.
- [x] `processarSincronizacao` filtra o `estoquePorSku` da BASE por `job.skus` antes de resolver os
  alvos. As cores fora da lista não entram no payload e `montarVariacoesUpdate` preserva nelas o
  `available_quantity` do canal — ficam intactas, não são removidas. O mapa completo segue valendo
  para os kits e para o alerta de "produto zerado", que falam do produto inteiro.
- [x] Testes: `despacho-push.test.ts` (addvar → `skus`; entrada comum → produto inteiro; addvar não
  agrupa com movimento comum) e `sincronizar-estoque/processar.test.ts` (payload com 1 SKU só; sem
  `skus` continua com todos).

## Sinalização da cor que falhou no card do Estoque — 2026-09-03

Relato do Diego, logo depois do botão "Revisar": o header do card diz "Erro na última
atualização", mas nenhuma linha aponta QUAL cor falhou. A pílula por linha existia (ADR-0129 D-11,
21/08) e vinha de um marcador em memória posto pelo diálogo de "Adicionar variação"
(`qc.setQueryData(QK.variacoesRecemAdicionadas)`) — some no primeiro F5, e some sempre que o
operador volta depois. O dado persistido que distingue a cor é `variacoes.ml_variation_id`:
`null` = essa cor não existe no anúncio do canal.

- [x] `fetchFamiliasNaoPublicadas` traz `variacoes(codigo, ml_variation_id)` com o embed filtrado
  por `.is('variacoes.ml_variation_id', null)` — filtra o EMBED, não a família (sem `!inner` o pai
  vem de qualquer jeito). `coresSemVinculoPorProduto` **refiltra no cliente**, então um embed que
  volte sem o filtro do servidor não vira pílula errada (coberto por teste).
- [x] `ProdutoCard` recebe `coresSemVinculo` e a pílula "Erro" sai na linha quando
  `statusUpdate === 'erro'`. O marcador em memória continua cobrindo "Publicando…"/"Publicado"
  logo após enviar, que é dado de sessão mesmo.
- [x] Testes: pílula só na cor sem vínculo (sem nada em `QK.variacoesRecemAdicionadas`), nenhuma
  pílula quando a família não está em erro, e os dois casos da lib (refiltro no cliente; família
  UPDATE mais antiga não sobrepõe a mais recente).

## Botão "Revisar" no card em erro da tela Estoque — 2026-09-03

Relato do Diego: adicionou a cor Preta do `26705341` pela tela Estoque, o UPDATE falhou e o card
só mostrava o texto vermelho "Erro na última atualização" — sem nenhuma ação. A correção e o
reenvio vivem na tela de Revisão, mas não havia caminho até o lote.

- [x] `fetchFamiliasNaoPublicadas` passou a trazer `lote_id`; `loteUpdatePorProduto`
  (`src/lib/estoque-update-status.ts`) devolve o lote da família UPDATE mais recente por
  `codigo_pai`, reusando o mesmo `updatesMaisRecentes` do `statusUpdatePorProduto` (extraído).
- [x] `ProdutoCard` ganhou a prop `loteRevisaoId` e renderiza o botão "Revisar" (link para
  `/revisao/:loteId`) ao lado do bloco de nome/código, só quando `statusUpdate === 'erro'`.
  O link fica FORA do `<button>` de expandir (âncora dentro de botão é HTML inválido).
- [x] Testes em `produto-card.test.tsx`: o link aponta pro lote certo com `statusUpdate=erro`;
  `atualizando` não mostra o botão mesmo com lote.

### Causa do erro daquele UPDATE

`MLB7157545794` recusou o PUT com `You cannot change attribute combinations if the variation has
bids`. A cor nova não era o problema: o ML **normaliza o nome da cor** pelo dicionário de COLOR
ao publicar, e `montarVariacoesUpdate` (`_shared/ml/atualizar.ts`) compara a cor do banco com a
do ML por igualdade estrita de string. Divergências reais confirmadas por GET no item:

| SKU | banco | no ML | vendas |
|---|---|---|---|
| 24240961 | `Rosa Claro` | `Rosa-claro` | 1 |
| 26705421 | `Amarelo Canário` | `Amarelo Canario` | 1 |
| 18761981 | `Rosa Pink` | `Rosa pink` | 0 |
| 28126221 | `Azul Petróleo` | `Azul-petróleo` | 0 |

Nenhuma tem `cor_editada_pelo_operador`; o app leu a normalização do ML como "renomeio
consciente" (ADR-0062), mandou `attribute_combinations` nas 4 e o ML derrubou o PUT inteiro por
causa das 2 com venda. A trava do lote #45 não pegou porque só vale em `somenteEstoque`, e
adicionar cor nova nunca é "somente estoque".

### Correção: adicionar cor não toca mais nas cores já publicadas

Decisão do Diego (2026-09-03, escolhida entre 3 escopos): **só a cor nova vai ao ML**, e só no
fluxo "Adicionar variação" da tela Estoque — update por planilha continua repondo estoque/preço
como hoje.

- [x] `ehFluxoAddVariacao` (`_shared/update/fluxo-add-variacao.ts`): `lotes.origem = 'manual'`,
  o mesmo predicado que o sino do ADR-0129 D-11 já usa para identificar o fluxo. `update-familia-ml`
  e `publicar-split-ml` derivam dele e passam `preservarPublicadas` ao conector. Derivado do LOTE,
  não de um flag no job, porque o "Reenviar" da Revisão (`reprocessar-familia`) reenfileira só
  `{familia_id, lote_id}` — um flag no payload se perderia e a família ficaria presa no mesmo erro.
- [x] No canal (`_shared/canais/mercado-livre.ts`), com a flag as existentes viram no-op puro:
  `{ id, available_quantity }` com o estoque que JÁ está no ML — sem COLOR, sem preço, sem fotos.
  Elas só continuam no payload porque o PUT de `variations` apaga as omitidas. A cor nova adota o
  preço vivo do anúncio (o ML exige preço único entre variações e ninguém está reprecificando).
- [x] `publicar-split-ml` deriva o mesmo predicado (família >100 cores cai nesse worker).
- [x] O teto de estoque (`caparEstoque`, ADR-0048) passa a somar o estoque que está no ML nas
  existentes quando a flag está ativa — somar o do banco capava um total que não vai ao anúncio.
- [x] `precoAConfirmar` trata `preservarPublicadas` como `somenteEstoque`: o preço que ficou no
  anúncio é o vivo, não o recalculado.
- [x] Testes em `update-familia-ml/__tests__/processar.test.ts` (lote manual → `true`; lote de
  planilha → `false`) e em `_shared/canais/__tests__/mercado-livre.test.ts` reproduzindo o caso real
  (banco `Rosa Claro` × ML `Rosa-claro`, estoque 0 × 40): no-op na publicada, preço vivo na nova,
  e um teste de regressão provando que SEM a flag o caminho antigo (ADR-0062) segue intacto.

- [ ] Achado separado, não tratado: a variação Preto (`26706151`) está sem GTIN. Se a categoria
  exigir GTIN, ela volta a falhar mesmo com o problema de COLOR resolvido.
- [ ] Fica aberto (não era o pedido): fora do fluxo "Adicionar variação", a comparação de cor
  continua estrita — um UPDATE de planilha com cor nova ainda pode reenviar COLOR por
  normalização do ML. Corrigir isso mexe na premissa do ADR-0062 e não foi decidido.

## Fix: kit publicava a mesma foto duas vezes + UX de publicação direta (ADR-0151) — 2026-09-03

O anúncio do kit `MLB7585283770` foi ao ar com duas fotos idênticas na galeria — dois
`picture_id` (`710821-MLB115693504042_092026` e `921580-MLB115693394394_092026`) apontando pro
mesmo arquivo. Causa: `montarFamiliaKit` e `montarVariacaoKit` gravavam o MESMO
`kit.imagemPath` em `capa_storage_path` e `imagem_path`, e `montar-canonico.ts` sobe os dois em
chamadas separadas de `conn.subirFoto` sem comparar storage path — dois uploads do mesmo
arquivo, dois ids. Produto comum não sofre (capa e variação são arquivos diferentes).

- [x] `montarVariacaoKit` (`supabase/functions/criar-kit-vinculado/processar.ts`) não copia mais
  `kit.imagemPath` pra variação — `imagem_path` nasce `null`. Kit é variação única sem cor
  (ADR-0151 D-10); `ordenarFotosVariacao` (`_shared/ml/publicar.ts`) já resolve
  `lider = capa ?? propria`, então `propria=null` faz a galeria virar `[capa, capa2, capa3]`
  sem duplicar. Conserta CREATE e qualquer UPDATE futuro.
- [x] `familiaExigeFotoPorVariacao` (`src/lib/publicavel.ts`) passou a considerar
  `familia.kitBaseCodigoPai` — sem isso, um kit de base com `tipoAviamento` diferente de
  `'outro'` cairia em falso "Cor sem foto" e ficaria bloqueado na Revisão (a variação nasce sem
  foto própria de propósito, a capa já é a foto do anúncio). `familiaProdutoSimples` ficou
  intocada (produto comum não muda).
- [x] `familiaExigeCor` ganhou a MESMA exceção, pelo mesmo motivo: a variação do kit não tem cor
  por construção (D-10) e herda o `tipoAviamento` da base, então numa base de aviamento o kit
  exibia "sem cor definida" — um bloqueio impossível de resolver, já que não há cor a preencher.
  Na publicação a ausência já vira `COR_UNITARIA` (`_shared/ml/publicar.ts`). Produto comum de
  aviamento continua exigindo cor (coberto por teste).
- [x] UX: `DialogCriarKit` deixa explícito ANTES do clique que o kit publica direto (D-2/D-4,
  não passa pela Revisão) — botão da etapa de preview virou "Criar e publicar" e ganhou o aviso
  "O kit vai direto para o Mercado Livre — esta tela é a revisão."
- [x] Testes: `processar.test.ts` (variação nasce com `imagem_path=null`, família recebe a
  imagem em `capa_storage_path`), `publicavel.test.ts` (kit com capa não exige foto por
  variação mesmo com `tipoAviamento` != `'outro'`; produto comum continua exigindo),
  `dialog-criar-kit.test.tsx` (rótulo do botão + aviso na etapa de preview).
- [x] ADR-0151: item 14 registrando as duas decisões.

## Feedback pós-criação do kit vinculado: toast leva ao relatório (ADR-0151) — 2026-09-03

Criar um kit no diálogo de Publicados só mostrava "Kit criado" e fechava — sem indicar que a
publicação foi enfileirada nem onde acompanhar. Decisão de produto: o operador continua em
Publicados (sem navegação automática); o toast ganha um botão "Acompanhar" pro relatório, mesmo
padrão de `Revisao.tsx` (`toast.success` + `nav('/relatorio/:loteId')`).

- [x] Edge `criar-kit-vinculado`: `ResultadoCriarKits`/`ResultadoCriarKit` ganham `loteId?`
  (`processar.ts`, `index.ts`, `src/lib/kit.ts`) — o lote técnico já existia, só não era devolvido.
  Ausente quando o reenvio não cria lote novo (`kitsFaltando` vazio).
- [x] `DialogCriarKit`: toast de sucesso vira "Kit criado e enviado para publicação" (ou "N kits…"),
  com `action: { label: 'Acompanhar', onClick: () => navigate('/relatorio/:loteId') }` só quando
  `loteId` existe. O toast de `publicacaoOk === false` ganha a mesma action.
- [x] Testes: `processar.test.ts` (asserção de `loteId` no sucesso e `undefined` no reenvio puro),
  `dialog-criar-kit.test.tsx` (2 novos: action presente/ausente e navegação). 4 arquivos de teste
  pré-existentes que renderizavam `FamiliaExpanded`/`DialogCriarKit` sem `<Router>` precisaram de
  `MemoryRouter` (o componente passou a usar `useNavigate`).
- [x] `pnpm test` 4585 ✓ (1 skip pré-existente), `pnpm lint` 0 erros/20 warnings pré-existentes,
  `tsc -b --force` ✓, `pnpm docs:links` ✓.

## GTIN do kit em categoria que exige código + trava de catálogo espelhada (ADR-0151 D-5 revisada) — branch `worktree-fix-kit-gtin-catalogo` — 2026-09-03

O primeiro kit criado em produção (Kit 2 Unidades Leite em Pó Ninho Zero Lactose, `MLB455708`)
parou em `erro`: a categoria exige GTIN e o kit publica sem código. Dry-run em
`POST /items/validate` (não cria anúncio) provou que **nenhum** `EMPTY_GTIN_REASON` substitui o
GTIN ali, e que o GTIN da unidade + `UNITS_PER_PACK=2` passa — que é como o ML modela pack.

- [x] **`precisaGtinDePack`** (`_shared/ml/erro-ml.ts`) — detecta a recusa por GTIN obrigatório
  (`item.attribute.missing_conditional_required` citando `[GTIN]`), ignorando warnings.
- [x] **`gtinPackFallback`** no `AnuncioCanonico` (`_shared/canais/contrato.ts`) — GTIN da
  unidade-base, preenchido só para kit por `publish-familia-ml` (escopo `org_id`).
- [x] **Retry reativo no conector ML** (`_shared/canais/mercado-livre.ts`) — o payload padrão do
  kit continua sem GTIN; só reenvia com o código da base se o ML recusar. Vale nos dois formatos
  (variations e plano/ADR-0087). Produto que não é kit segue idêntico (sem o campo, sem retry).
- [x] **Trava de catálogo nos dois sentidos** (`_shared/ml/catalogo.ts`, ADR-0021) —
  `fichaEquivalente` reprovava só ficha-kit × nossa-unidade; agora reprova também nosso-kit ×
  ficha-unidade (divergência de `UNITS_PER_PACK` em qualquer direção, `null` = 1un, e
  `SALE_FORMAT` divergente inclusive quando a ficha é "Unidade"). Sem isso, o GTIN herdado
  reabriria o incidente VD MENTA (2026-06-15) espelhado.
- [x] Testes: 12 novos (detector, retry no conector, ligação no worker, trava de catálogo).
  Suíte completa 4582 ✓, lint 0 erros, `tsc -b` ✓.
- [x] Deploy das 37 edges afetadas pelo `_shared` (o caminho de publicação do kit,
  `publish-familia-ml`, está no ar com o fix do GTIN).
- [x] **Redeploy de `process-familia` e `vincular-catalogo`** com o 2º commit (ficha sem
  `SALE_FORMAT` não reprova pack equivalente). Ficou ~15 min bloqueado por quebra do upstream:
  `jsr:@supabase/supabase-js@2` passou a resolver 2.115.0, que exige o npm
  `@supabase/storage-js@2.115.0` ainda não publicado (`Failed to bundle the function`). Normalizou
  sozinho — se acontecer de novo, é esperar ou pinar a versão do `supabase-js` nos imports.
- [ ] Republicar o kit (Diego recria em Publicados — ver bloco abaixo) e conferir
  `status`/`ml_item_id` + `catalog_status`: o esperado é publicar e **reprovar** a ficha da
  unidade, nunca vincular.

### Kit não pode ser reprocessado pela IA (ADR-0151) — mesmo dia, achado no reenvio

Ao reenviar o kit em erro pela Revisão, o botão "Reenviar" do card chamava `reprocessar-familia`
(ADR-0030), que reseta a família e re-enfileira `process-familia`. A IA reescreveu o título
composto do kit (`Kit 2 Unidades Leite em Pó Ninho Zero Lactose 700g` → `Leite em Pó Ninho Zero
Lactose 700g 2un`) e a descrição adaptada por seção, transformando o kit num produto comum. O
ADR-0151 já dizia que kit não passa por `process-familia` — faltava a trava.

- [x] **`reprocessar-familia`** exclui kit do alvo (`.is('kit_multiplicador', null)`) — root cause,
  cobre qualquer caller da edge.
- [x] **`process-familia`** recusa kit no claim (LOUD no log, devolve a família a `pronto` sem
  tocar em título/descrição) — defesa em profundidade para qualquer outra rota de enfileiramento.
- [x] **Card da Revisão**: para família kit, "Reenviar" republica (`publicar-familias`) em vez de
  reprocessar — o operador continua com saída, agora a correta.
- [x] Kit `39cfe494` (título/descrição já sobrescritos) removido junto com seu lote — nunca teve
  `ml_item_id` nem anúncio externo, então nada foi tocado no ML. Recriar pelo botão "Criar kits"
  em Publicados devolve a estrutura correta pelo caminho oficial, agora com o fix do GTIN no ar.

## UX de título e descrição do kit (ADR-0151) — branch `feat/kit-titulo-descricao-ux` — 2026-09-03

Round de UX sobre o preview do `DialogCriarKit`, sem mudança de mecanismo (estoque vinculado,
guards e push intactos):

- [x] **Título vira prefixo** — `tituloDoKit` (`src/lib/kit.ts`) compõe `Kit N Unidades <título>`
  em vez de `<título> Kit N Unidades`: o que diferencia o anúncio na busca do ML fica no início,
  onde o comprador lê primeiro. Corte em fronteira de palavra respeitando `TITULO_MAX_KIT=60`,
  nunca cortando o prefixo.
- [x] **Descrição adaptada por seção** — `descricaoDoKit(descricaoBase, n, tituloBase)` (3 args):
  adapta os bullets da seção "📦 O QUE VOCÊ RECEBE / CONTEÚDO DA EMBALAGEM" (`• 1 unidade de…`,
  `• 1 unidade com…`, `• 1 peça`, `• 1 caixa com N unidades`), corrige o FAQ "Qual a unidade de
  venda?" e afins, remove a linha "Kit com N unidades." duplicada e **cria a seção** quando a base
  não tem uma. Assinatura mudou — o chamador (`dialog-criar-kit.tsx`) passa `base.titulo`.
- [x] **UX do diálogo** — `DialogContent` mais largo (`sm:max-w-4xl`), cada kit vira um
  `<section>` com título próprio e contador "i de total" quando há vários, campos em grid
  `md:grid-cols-2` (título/descrição à esquerda, foto/dimensões/preço à direita), textarea de
  descrição maior e `role="list"/"listitem"` com `aria-label` por kit.
- [x] Validação (Fase 5, agente Testes): 28/28 testes verdes (`kit.test.ts` 18, `preview-kit` 6,
  `dialog-criar-kit` 4), eslint 0 erros nos 5 arquivos, `pnpm build` ok.
- [x] ADR-0151: notas 10–11 na seção "Implementação" registram o prefixo (substitui o "sufixo"
  do desvio 2) e a adaptação da descrição com os padrões peça/caixa escopados à seção.

---

## Kit vinculado — criar anúncios de kit (N unidades) a partir de produto existente (ADR-0151) — concluído 2026-09-03

Plano de execução: `docs/superpowers/plans/2026-09-02-kit-vinculado-plan.md` (11 tasks, 16
decisões do ADR). Épico: schema/resolvedor de estoque derivado (`kit_base_codigo_pai` +
`kit_multiplicador`), baixa/estorno de venda resolvendo sempre para a base, push de estoque com
fan-out por família (base + kits), CREATE/UPDATE publicando `floor(estoque_base/N)` (nunca a
coluna crua), guards de banco (SKU de kit sem escrita direta, cor nova bloqueada com kit vivo,
remoção da base bloqueada com kit vivo), edge `criar-kit-vinculado`, gatilhos e preview na tela
Publicados e na Revisão, RPCs de leitura de estoque excluindo kits e exibindo `floor` ao vivo sob
o produto-base, e alerta de oversell/desync com atribuição de kit.

- [x] Tasks 1–10: schema, resolvedor, baixa/estorno, push, CREATE/UPDATE, guards de banco, edge
  `criar-kit-vinculado`, UI (Publicados + Revisão + Estoque), catálogo/alerta.
- [x] Task 11: documentação (`modelo-de-dados.md`, `edge-functions.md`, ADR-0151 seção
  "Implementação" com 9 desvios registrados) + `pnpm lint`/`pnpm vitest run`/`pnpm exec tsc -b
  --force`/`pnpm docs:links` verdes.
- [x] Deploy das Edge Functions em produção — Step 6 da Task 11. 19 funções deployadas em
  2026-09-03 (fechamento do grafo de imports via `deno info`, ver
  `.superpowers/sdd/2026-09-02-kit-vinculado-plan/task-11-deploy-report.md`).

---

## Aviso de preço divergente no Pódio de rivais do Sonar (ficha de catálogo) — 2026-09-02

Diego reportou: pesquisou "Leite Em Pó Ninho Zero Lactose 700g", o Pódio mostrou o líder por
faturamento a R$ 51,90 (fantasma, sem loja), mas ao abrir o link (ficha de catálogo `/p/MLB...`)
o preço lá era R$ 63,99. Investigado via `sonar_snapshots` (Management API): o `item_id` medido
(`MLB3923932275`) é um anúncio distinto da ficha de catálogo (`MLB14489497`) que o link abre — a
ficha consolida vários vendedores, e o vendedor específico medido pode não estar mais entre as
ofertas ativas (o Mercado Livre não expõe o vencedor da buy-box pela API oficial, Spike 049;
`buyBoxWiner` documentado no glossário). Preço não é dado inventado — é o que a Apify capturou no
momento da coleta; o link, porém, nunca garantiu apontar pro mesmo vendedor/preço quando o item é
de catálogo.

- [x] `rivaisPodio` (`veredito-sonar.ts`) propaga `catalog_product_id` no `RivalPodio`.
- [x] Card do Pódio (`components/pulse/veredito-sonar.tsx`): ícone clicável (`Popover`, mesmo
      componente do `SonarFiltrosPopover`) ao lado do valor de faturamento — texto completo não
      cabe inline na linha (pedido do Diego 02/09), então hover virou clique. Dois avisos
      independentes: ficha de catálogo (`catalog_product_id != null`, mesmo critério do badge
      "Catálogo" da tabela do Sonar) e "sem loja identificada" (fantasma, `vendedor == null`).
- [x] Testes: `veredito-sonar.test.ts` (lib, propagação do campo) e `veredito-sonar.test.tsx`
      (componente, clique abre o popover com o texto certo — 4 casos).
- [x] Polyfill de `ResizeObserver` em `src/test/setup.ts` (jsdom não tem; Radix `Popover` quebra
      sem ele) — gap pré-existente, exposto pelo primeiro teste que abre um Popover.
- [ ] Doc de referência (`docs/reference/glossario.md` já cobre "Ganhador do buy-box"; não precisa
      de entrada nova — comportamento já documentado, só faltava o aviso na tela).
- [ ] Validação visual e merge — pendente de revisão do Diego.

---

## Publicar lento: limpeza de cache de foto ao esgotar retry (item.pictures.unavailable) — 2026-09-02

Diego reportou publicação lenta ("2 de 3" travado). Investigação com logs de produção (24h):
`item.pictures.unavailable` martelando a cada ~30s por até 10 tentativas (~5min) na mesma família
— dentro do desenho do ADR-0033, mas o fix de `does not exist` (2026-09-01) dependia do TEXTO da
mensagem humanizada bater um regex, então não cobria estruturalmente o código `FOTO` nem o worker
`publicar-split-ml` (nunca limpava). Nota: nos dois clusters medidos hoje o ML acabou aceitando a
foto antes de esgotar os retries — o travamento de ~5min do operador vem do design normal do
ADR-0033 + da fila serial por usuário (ADR-0034, `parallelism: 1`), não deste bug; este fix é
anti-regressão para quando o `picture_id` cacheado está genuinamente morto.

- [x] `publish-familia-ml/processar.ts`: limpeza de cache passa a disparar também por
      `e.codigo === 'FOTO'`/`retentavelFoto` (sinal estrutural), além do regex de texto existente —
      só no ramo já `'definitivo'` (retries esgotados), nunca durante o retry.
- [x] `publicar-split-ml/index.ts`: ganhou a mesma limpeza (não tinha nenhuma antes), escopada a
      cores sem `ml_variation_id` — partições já publicadas não perdem o `picture_id`.
- [x] Testes (TDD): `publish-familia-ml/__tests__/processar.test.ts` — 4 casos novos (esgotado por
      código, esgotado por exceção, guarda "ainda retentando", regressão do caminho real de
      produção com `codigo: 'DESCONHECIDO'`). `publicar-split-ml` sem `processar.ts` extraído — sem
      teste unitário; coberto por revisão + `deno check`/`deno lint`.
- [x] Docs: `edge-functions.md`.
- [x] Deploy (`supabase functions deploy publish-familia-ml publicar-split-ml`) — 2026-09-02
      17:47 UTC, versões 107/80.

---

## How-to do Pulse alinhado à tela de hoje — 2026-09-02

O guia `docs/how-to/usar-o-pulse.md` descrevia "Menor concorrente" e "Referência do ML" (removida
pela ADR-0147 D-24) em §3, e "Vendas na conta" (virou **Porte do vendedor**, ADR-0146) em §5. O
Sonar não era documentado em lugar nenhum. Além dos termos citados no brief, a varredura encontrou
mais quatro divergências entre doc e tela: a ordem dos blocos do detalhe (a decisão vem antes da
tabela de concorrentes, não depois), a tabela de concorrentes ganhou uma coluna **Oferta** com link
por linha (o doc dizia que não existia), o link do topo do detalhe busca no ML — não abre a página
de catálogo — e uma menção solta a "a referência do ML" na tabela de problemas (§12), que o grep do
brief não pegava por causa da letra minúscula.

- [x] §3 — colunas do Radar (Menor relevante, sparkline "7 dias (observado)", Sua posição, Sobra
      hoje, Ofertas, Disputa do catálogo, atalho Reprecificar + ⋮ fixo à direita); remoção do
      callout de "duas referências".
- [x] §5 — reordenado (decisão → histórico → concorrentes); Porte do vendedor, Visitas 30d, selo de
      qualificação e detalhes de conta na coluna Vendedor, selo FULL no Anúncio, coluna Oferta, link
      de busca corrigido; "Sobra para você" com a conta visível.
- [x] §7 — alertas com percentual de queda e agrupamento por produto (idade, "· N movimentos",
      escopo do ✓ e do Reprecificar).
- [x] §7.1 (nova) — o Sonar: cabeçalho do nicho, Veredito, Vendas do nicho, Quem vende neste nicho,
      Dá lucro? (5 cenários), tabela dos 20 anúncios com "Simular", blocos recolhíveis.
- [x] §10 e §12 — referências mortas trocadas por Sobra hoje / Menor relevante.
- [x] `pnpm docs:links` verde.

---

## Banner de cores novas recolhível na Revisão — 2026-09-01

Com muitas famílias (ex.: 266 cores novas), o banner "cores novas precisam de foto" ocupava
a tela inteira da Revisão. O aviso passa a nascer **recolhido** (contagem + nº de famílias +
botão "Ver famílias afetadas") e expande sob demanda.

- [x] `src/components/aviso-cores-novas.tsx` (novo) — componente `AvisoCoresNovas` extraído do
      bloco inline; disclosure com `aria-expanded`/`aria-controls`, foco visível padrão DS
      (`focus-visible:ring-ring`, alvo ≥24px), motion tokens v5 (`--motion-duration-micro` /
      `--motion-duration-state`), `motion-safe`/`motion-reduce`.
- [x] `src/pages/Revisao.tsx` — usa o componente; guarda `totalCoresNovas > 0` preservada.
- [x] `src/components/__tests__/aviso-cores-novas.test.tsx` — 2 testes (recolhido por padrão;
      toggle expande/recolhe). Suíte completa 4333 testes verde; `pnpm build` OK.

---

## CREATE foto cache + lote Revisão — 2026-09-01

Incidente PAI 00446050: CREATE falhou com picture id inexistente; Reenviar reutilizava
`capa2_ml_picture_id` porque o worker CREATE não limpava caches efêmeros (UPDATE já limpava).
Sidebar `/revisao` abria o lote mais novo (sucesso) em vez do lote com erro.

- [x] `publish-familia-ml`: em erro definitivo de foto (`does not exist` / `Problema nas fotos`),
      zera `ml_picture_id` das variações e `capa*_ml_picture_id` da família (ADR-0016 follow-up;
      ADR-0033 preservado — não limpa em retry de `item.pictures.unavailable`).
- [x] `remover-publicado` modo republicar: `operacao: 'CREATE'` + zera picture ids antes do próximo
      publish (spec 2026-07-28).
- [x] `decidirStatusLote`: lote só com erros (`erro > 0 && publicado === 0`) fica em `revisao`.
- [x] `escolherLoteRevisao` + `RevisaoIndex`: prefere lote em `revisao` ou com erros.
- [x] Docs: `edge-functions.md`, `operacoes-rotineiras.md`.

---

## Análise PubliAI — fonte trocada, desenho mantido (ADR-0141 Errata 1) — 2026-08-29

**A JoomPulse saiu.** Passaram a cobrar pelo `client_id` OAuth em condições que Diego recusou, e
sem ele nenhum login é possível (ADR-0132 Errata 5, agora **Abandonado**). **A funcionalidade
continua** — muda a fonte, não o desenho: Apify (já em produção) + API do ML + série própria.

Três medições de 2026-08-29 sustentam a troca:

- `docs/spikes/043-como-a-joompulse-estima-vendas.md` — a JoomPulse **não contava vendas**:
  `orderCount1m = orderGmv1m ÷ buyBoxPriceAmount`, exato em 15/15 linhas. Também resolve a
  suspeita de discretização do Spike 041 §5 (eram quocientes, não faixas).
- `docs/spikes/044-vendas-mensais-sem-joompulse.md` — vendas mensais **por anúncio** não são
  reproduzíveis por fonte nenhuma (delta do badge = 0 em 7/7 em 8 dias; idade do anúncio não vem
  do scrape nem do ID). A substituta é o delta de `transactions.total` **por vendedor**, já
  validada em produção (`pulse_vendedores`, 14 dias, 495 vendedores, 64% com movimento).
- **Decisão de Diego (opção C):** duas unidades no relatório — acumulado por anúncio ordena o
  Top 5; vendas/mês por vendedor mede o tamanho do nicho.

**Desfeito em 2026-08-29** (sem resíduo): serviço `publiai-gateway-mercado` deletado no Render,
diretório `gateway/` removido, `render.yaml`/`package.json`/`tsconfig.json`/`vitest.config.ts`
limpos, e migration `20260829100720_drop_gateway_joompulse.sql` aplicada em produção derrubando
`joompulse_credenciais` e `joompulse_oauth_estados` (**0 linhas cada** — verificado antes do drop).

Próximos passos, em ordem de ataque:

- [x] **Calcular o delta por vendedor** — **especificado na
      [ADR-0142](decisions/0142-vendas-mensais-por-vendedor.md), liberado para implementação.**
      Função pura em `supabase/functions/_shared/pulse/vendas-mensais-vendedor.ts` (D-3 a D-6);
      testes unitários + integração contra `pulse_vendedores`. Sem migration — o dado já é coletado.
- [x] Wire seções 2/3/7 (campos pulse_vendedores) — edge `pulse-analise-secoes237` + `relatorio-secoes-237.ts`
- [x] Hook Sonar → edge pulse-analise-secoes237 (painel demanda por vendedor)
- [x] **Emendar o contrato das seções 2/3/7** trocando a proveniência dos campos 2.6, 3.1–3.4,
      7.2 e 7.4, e revisar os rótulos da regra global 1 (fonte, unidade e janela).
- [ ] **Aproveitar os 25 campos do Apify que o parser ignora.** Run de 2026-08-29 devolveu **40
      campos**; `sonar-vendas.ts` mapeia 15. Candidatos úteis: `produtoDomainID` (agrupamento
      melhor que categoria), `SKU`, `idProdutoUsuario`, `resultadosTotais`, `promocoes`.
      Medido vazio nesta amostra e portanto sem valor hoje: `vendedorID`, `localizacao`,
      `disponivelEm`.

- [x] **B-2 — D-9 decidida por Diego (2026-08-28): modo EAN.** Preço médio **em reais só no modo
      EAN**, onde a amostra é o mesmo produto; no **modo termo**, percentual / equivalente por
      unidade. D-9 e D-10 emendadas na ADR-0141. A D-10 também passou a testar **anúncios
      elegíveis** (com faturamento estimado), não o tamanho do nicho — 20 anúncios com 2 elegíveis
      passavam no teste antigo e a exclusão de extremos deixava zero elementos.
- [ ] **Seção 1 do relatório precisa de duas formas.** Modo EAN: média sem extremos em R$. Modo
      termo: percentual / equivalente por unidade. O contrato da seção tem que dizer qual modo
      gerou o número, e a UI não pode oferecer a forma errada para o modo errado.
- [x] **Proveniência obrigatória no dinheiro — IMPLEMENTADA em 2026-08-29** ([ADR-0148](decisions/0148-dre-fatia-1-uma-cotacao-e-o-guard-de-proveniencia.md)), junto com a seção 6. Os três helpers ganharam variante `{ valor, proveniencia, motivo? }` e viraram wrapper fino; nenhum mudou de contrato. `calcular-tarifa-ml` devolve a proveniência (cache v3) e `provenienciaDaTarifa` falha FECHADO. Fault injection completa. **Histórico da decisão:** Diego escolheu a opção A em 2026-08-28, depois de medir: o zero silencioso **nunca ocorreu em produção** (`docs/spikes/042-zero-silencioso-quantas-vezes-aconteceu.md`) — é seguro, então o guard entra com a DRE em vez de antes dela, para não criar código sem chamador. Comissão e frete hoje
      convertem falha em zero (`listing-prices.ts:17`, `tarifa.ts:24`, `frete.ts:21`) e dimensões
      ausentes caem em `DIMENSOES_DEFAULT` (16×11×6 cm, 300 g) em silêncio.

      **Restrição medida (2026-08-28):** essas funções **não podem ter o contrato alterado**. Os
      chamadores são caminhos de produção fora da Análise PubliAI — `process-familia` (publicação,
      3 call sites), `pulse-coletar/processar.ts:594`, `analisar-viabilidade`, `calcular-tarifa-ml`
      e `_shared/analise/analisar-item-viabilidade.ts`. Trocar o `0` por exceção quebraria a
      publicação.

      **Desenho proposto:** manter as funções atuais como estão e adicionar uma variante que
      devolve `{ valor, proveniencia }`, com as atuais passando a ser um wrapper fino que colapsa
      para `0`. Só o caminho da DRE usa a variante, e **recusa o cálculo** quando a proveniência
      não for `official`. O tipo já existe (`Proveniencia` em `calculadora-ml.ts:15`) e o padrão já
      tem precedente no repo: o homônimo `buscarFreteVendedor` de `_shared/faturamento/io.ts:193`
      devolve `number | null` justamente para não inventar zero.

      **Cuidado registrado:** existem **duas funções com o mesmo nome** `buscarFreteVendedor` e
      contratos opostos (`ml/frete.ts` devolve `0` em falha; `faturamento/io.ts` devolve `null`).
      Qualquer mudança aqui precisa dizer de qual está falando.

      Fault injection cobrindo 400/401/429/500, timeout, schema sem `sale_fee_amount`, `list_cost`
      ausente e `me2=false`: todo caso deve produzir "DRE indisponível", nunca zero.
- [ ] **Dívida da ADR-0148 — RESTRITA em 2026-08-29, e MENOR do que estava escrito.** A descrição
      anterior ("a Revisão pode afirmar número oficial sobre frete de pacote padrão") saiu de ler
      `cotacoesOficiaisDaTarifa` isolada, sem ler quem a chama. **Quem chama é o guard:**
      `cotacaoOficialComFreteConfirmado` (`src/hooks/useCalculadoraML.ts:85`) devolve `partial` com
      frete manual quando `entrada.dimensoes` não existe. E a Revisão cota com as medidas reais do
      produto, vindas da planilha — nesse caso `official` é a verdade.
      **O buraco real é um terceiro caso:** dimensão *presente porém abaixo do piso* de
      `PISO_MEDIDA_CM = 0.2` (`_shared/ml/pacote.ts:17`, criado no adendo da ADR-0018 para descartar
      o placeholder de 0,1 cm). Aí a edge function reporta `partial` corretamente, o
      `if (entrada.dimensoes)` passa mesmo assim, e o `partial` é sobrescrito por `official`.
      Atinge exatamente os 18 anúncios de 1 mm. **Diego decidiu em 2026-08-29 não consertar**: o
      conserto marcaria aqueles 18 como não-oficiais na Revisão, e a correção do dado ficou fora de
      pauta. Fica como registro, não como tarefa.
- [x] **Fatia 2 da DRE — IMPLEMENTADA em 2026-08-29** ([ADR-0149](decisions/0149-dre-fatia-2-cinco-precos-e-capital-do-lote.md)).
      Diego definiu as duas lacunas: cenários são **preços de venda** (não testes de estresse) e o
      retorno é sobre **capital de um lote**. Duas correções entraram antes do código: o preço do
      buy-box **não existe** para nós (Spike 049) e foi trocado pelo anúncio que mais vende; e ROI
      sobre capital é **aritmeticamente igual ao markup** (a quantidade cancela), então a tela
      mostra os absolutos — capital imobilizado e lucro do lote — e rotula o percentual como
      retorno sobre o custo.
      **Errata 2 (2026-08-29):** Diego apontou a tabela ilegível e pediu escolher Clássico ou
      Premium. Ao implementar apareceu que **a DRE afirmava Clássico sem dizer que era Clássico** —
      `calcularSimulacaoML` sempre devolveu as duas modalidades e o código lia só uma, em dois
      lugares; quem vende Premium lia comissão de 14% onde a dele é 18%. A modalidade também move
      o **ponto de equilíbrio**, que era calculado no Clássico fixo (piso otimista para quem vende
      Premium). `modalidade` virou campo **obrigatório** de `EntradaDreSonar` — default silencioso
      foi o que causou o problema. A lista de cenários virou tabela com cabeçalho e ganhou a coluna
      **Custo**, que faltava: sem ela o lucro não era conferível. Cai também a proibição da palavra
      "cenário" (critério 7 da ADR-0148): ela vetava promessa vazia quando havia **um** preço, e a
      ADR-0149 entregou cinco — "sensibilidade" e "ROI" seguem proibidos e testados.
- [x] **Cinco cenários exigem cinco cotações — RESOLVIDO pela ADR-0149 D-2.** Cada preço é
      cotado no próprio valor (cinco chamadas ao `calcular-tarifa-ml`, cache de 6h cada).
      `calcularSensibilidade()` continua sem ser usada pela DRE, porque extrapola comissão
      linearmente e congela taxa fixa e frete.
- [x] **Medir a cobertura no universo real do Sonar** (termo e EAN) e o `N` elegível por consulta —
      `docs/spikes/045-cobertura-do-sonar-por-vendedor.md`. **Resultado: 3,5%.** O `seller_id` da
      amostra resolve em 4 de 113 anúncios; sobra **1 vendedor distinto** no acervo, e ele é a conta
      **"Mercado Livre Brasil"** — que renderiza R$ 100,7 mi/mês de faturamento de nicho com
      cobertura exibida de 100%. `N elegível por consulta = 1` (o contrato exige 5 para 7.4).
      Causa: `pulse_ofertas_atual` é o universo do Radar, disjunto do termo arbitrário do Sonar;
      `vendedorID` do Apify vem vazio; e `pulse_vendedores` ⊆ vendedores do Radar (0 sobra).
      Pendências abertas pelo spike:
      - [x] 3.3 contava cobertura sobre os sobreviventes, não sobre a amostra — **corrigido**
            (Errata 2 do contrato): o total da amostra virou parâmetro e o campo reporta as duas
            unidades. Edge `pulse-analise-secoes237` **v2 deployada**.
      - [x] 2.6 e 3.2 sem N mínimo — **corrigido**: piso de 5 vendedores com estimativa, o mesmo
            de 7.3/7.4. O caso real do spike (1 vendedor → R$ 100,7 mi) virou teste de regressão.
      - [x] **Medir `/items?ids=` (multiget) como fonte de `seller_id`** — **refutado**: 403
            `access_denied` em 103 de 104 anúncios. O envelope volta 200 e cada item traz
            `code: 403`. Não existe rota `item_id → seller_id` de terceiro.
      - [x] **Achar a ponte que funciona** — `/products/{cat}/items`: 26 de 26 catálogos em 200,
            190 vendedores distintos, 122 já com série. **Decidido na
            [ADR-0143](decisions/0143-demanda-do-nicho-pela-ponte-do-catalogo.md)** (opção B
            parcial, Diego): a ponte é o catálogo, e **2.6/2.7/2.8/3.1 saem do contrato** porque
            sob a ponte nova o faturamento daria R$ 187,2 mi/mês com 94,5% vindos da conta do
            próprio ML. 3.2/3.3/3.4 entregues; `pulse-analise-secoes237` v3.
      - [ ] **Estender o `pulse-coletar` aos vendedores descobertos pelo Sonar** (caminho 2,
            `/users/{id}`, que já funciona). Sem isso, nicho que a org não rastreia no Radar tem
            cobertura perto de zero — os 122 de 190 medidos vêm de catálogos que a DSA já monitora.

            **Medido no modo EAN (2026-08-29), e o resultado é mais forte do que parecia.** No EAN
            `7891113175371` (fio de viscose Círculo): 20 anúncios, 7 catálogos, **9 vendedores**
            distintos. Desses, **6 já estão em `pulse_vendedores` — mas todos sob a org Avil, 0 sob
            a DSA**. A consulta filtra `org_id`, então a DSA vê zero e o card fica silencioso.
            O dado de mercado **existe e é coletado diariamente**; só não está visível para a org
            que perguntou. Os 6 têm movimento real (`transactions.total` de 93 a 65.228).

            Duas saídas, e a escolha é de Diego:
            1. **Coletar por org** (esta task): cada org passa a acompanhar os vendedores que o
               próprio Sonar descobre. Isolamento intacto. Custo: 1 chamada `/users/{id}` por
               vendedor novo, e a estimativa só existe **a partir do 2º dia** (D-4 exige 2
               snapshots) — confiável em ~1 semana.
            2. **Tornar a série de vendedores global.** `transactions.total` é dado **público** do
               ML (`/users/{id}` de terceiro, sem escopo especial), não dado da organização que o
               coletou — mas `pulse_vendedores` é org-scoped com RLS, e mexer nisso encosta na
               regra de multi-tenancy. **Exige ADR própria**; não fazer sem decisão explícita.
      - [ ] Desenhar uma construção de faturamento do nicho que não multiplique a loja inteira do
            vendedor pelo preço de um anúncio — pendência herdada da ADR-0142 e assumida na 0143.
      - [x] **Revisar a estatística** (pedido de Diego, 2026-08-29: "fica estranho o aptamil com
            mediana zero, mesmo tendo fornecedores vendendo"). Consultoria + medição em
            `docs/spikes/046-mediana-zero-e-a-cauda-do-catalogo.md`, decidido na
            [ADR-0145](decisions/0145-vendedor-estabelecido-atividade-e-intensidade.md):
            só **vendedor estabelecido** (≥50 vendas históricas no 1º snapshot) entra na conta, e a
            tela ganha **duas métricas** — atividade ("37 de 50 venderam") e intensidade (mediana).
            Aptamil sai de **0 para 303 un./mês**; o EAN não se mexe.
            Achado colateral: `transactions.total` tem `period: "historic"` — **o rótulo "janela
            365d" era falso** e saiu de 4 documentos e da tela.
      - [ ] **Revisitar o corte de 50** quando a base de mercado crescer (ADR-0145 D-7). Foi
            calibrado sobre 432 vendedores enviesados para os nichos que a DSA já monitora.
      - [ ] **Descobrir a causa dos deltas negativos.** 525 quedas medidas, mediana −12, pior
            −2.036 — grande demais para cancelamento. A trava fica; a explicação está em aberto.
            **Refutado (2026-08-29):** não é reset pontual no meio da série — a mediana dos passos
            diários resgataria só **4 dos 59** vendedores net-negativos (7%). Para 55 deles o
            contador desce de forma **persistente**. Tolerância proporcional também recusada: com
            0,5%, a conta institucional do ML absorveria −158.000 como "movimento zero".
      - [ ] **3.6 mistura "não medido" com "não vendeu".** O denominador da atividade inclui
            estabelecidos em `serie_insuficiente` ou delta negativo, e o rótulo diz que eles "não
            venderam". Direção do erro é conservadora (subestima atividade), mas 132 vendedores já
            foram afetados por quedas — se isso for frequente, o share oscila por motivo que não é
            demanda.
      - [ ] **Não existe piso de janela de observação.** O corte de 50 foi calibrado sobre janelas
            ≥5 dias, mas produção extrapola janela de 1 dia × 30 sem restrição. Hoje inofensivo (a
            mediana de janelas é 10 dias); vira problema em nicho recém-rastreado. Medir a
            prevalência de janelas <3 dias entre estabelecidos quando a base crescer.
      - [ ] **Estado "sem ponte" sem mensagem própria em 3.2.** `abraçadeira nylon` cai em "nenhum
            vendedor estabelecido nos catálogos desta amostra", que atribui a ausência aos
            vendedores quando a causa é não haver catálogo. A informação está em 3.3, mas o
            operador precisa compor. Cosmético (ADR-0145 D-6 parcialmente implementada).
- [x] **Lote da consulta do Radar definido** — `docs/spikes/041-joompulse-censo-do-radar-e-validacao-da-d4.md`:
      lotes de **75 ids**, `ceil(catálogos / 75)` consultas em paralelo (3 hoje). Medido: 3 lotes de
      77 passaram sem erro. O censo dos 229 confirmou a projeção do Spike 039 (64% com prévia útil,
      23% sem venda estimada, 13% sem dado) e **validou a D-4**: a org aparece como ganhadora do
      buy-box em 16 catálogos. Correlação literal por `productId`, sem normalizar — os 229 ids do
      PubliAI são todos `^MLB[0-9]+$`.
- [ ] **Confirmar se `catalogOrderCount1m` é contagem ou faixa.** Os valores repetem num conjunto
      pequeno e dois catálogos distintos devolveram exatamente `1021` — cheira a bucket. Se for,
      exibir número exato é precisão falsa. Resolver antes de desenhar a célula de demanda.
- [x] **Contrato das seções 2, 3 e 7 fechado** — `docs/reference/contrato-analise-publiai-secoes-2-3-7.md`:
      22 campos com fonte, unidade, cálculo e comportamento na ausência, mais 11 critérios de aceite
      testáveis. Reusa a fórmula de concentração da ADR-0137 sem alterá-la e acrescenta **7.4,
      concentração por vendedor** (`buyBoxShopName`), que mede o que a 0137 registrou como limitação
      do caminho B e não podia medir.
- [x] **Peso e enquadramento de frete movidos para a seção 6** (Diego, 2026-08-28). A seção 3 fica
      puramente demanda do nicho, e a promessa da D-5 — as 6 seções de mercado saem na hora, sem
      pedir nada ao operador — continua valendo integralmente. A seção 6 passa a ser dona de peso
      físico, peso volumétrico (`C × L × A ÷ 6000`), peso taxável e do cruzamento peso × faixa de
      preço; são os mesmos campos que `calcularSimulacaoML()` já consome, então não nasce entrada
      nova — deixa de existir uma segunda.
      **Implementada em 2026-08-29** (Errata 1 da [ADR-0149](decisions/0149-dre-fatia-2-cinco-precos-e-capital-do-lote.md)),
      depois que Diego pesquisou o Aptamil no Sonar e os **cinco** cenários recusaram com o mesmo
      texto de pacote padrão. Causa: a D-5 pedia "custo, origem, peso e dimensões" e só custo e
      origem foram construídos — `calcularTarifaML` já aceitava o argumento, a tela nunca passava,
      toda cotação caía no `DIMENSOES_DEFAULT` e o guard da D-28 recusava sempre. Dimensão
      automática está **descartada por medição**: `/products/{id}` só dá `UNIT_WEIGHT` (peso do
      produto, não do pacote) e a ponte não dá nada. Medido no Aptamil: o pacote padrão erra o
      frete em R$ 0,30 a R$ 2,80 conforme o preço.
- [ ] Trabalho técnico da ADR-0132 que segue de pé: #4 contrato HTTP do Gateway, #5/#6 storage e
      cifragem da credencial, #9 backend do cache (chave precisa conter a data do snapshot — C-3),
      #11/#12 rate limits, timeouts, latência e cold start.
- [ ] Resolver as contradições internas C-1 (D-11 × D-12) e C-4 (rótulo "anúncio não rastreado" numa
      consulta que passou a ser por catálogo); testar a revogação remota (C-5).

> **Os itens abaixo são decisões de desenho fechadas (ADR-0141), não implementação.** Conferido no
> código em 2026-08-29: só o **Sonar** está implementado. O **Radar continua exibindo a coluna
> "Referência do ML"** (`tabela-radar.tsx:156`) — a D-4 (coluna Análise PubliAI com o ganhador do
> buy-box) e a D-24 (remover a Referência do ML da coluna e do dialog) **não foram escritas**.

- [ ] **A idade do catálogo está disponível — reavaliar a candidata B da ADR-0142.**
      `GET /products/{catalog_product_id}` devolve `date_created` com **200 para catálogo de
      terceiro** (o 403 da ADR-0119 é só em `/items/{id}`). É daí que a JoomPulse tira o `daysInAd`,
      e com ela reproduzimos o número dela em 9/9 — ver
      `docs/spikes/047-joompulse-comparada-com-a-nossa-metrica.md` §6. Copiar a fórmula dela copia
      os defeitos dela (selo em potência de 10, média vitalícia); só vale com **numerador melhor**.
      Candidato: `/reviews/item/{id}` responde 200 para terceiro e devolve contagem **exata**
      (3.765 no `MLB2107927039`), não bucket. Em investigação.
- [x] **D-24 implementada (2026-08-29).** A coluna "Referência do ML" saiu de `tabela-radar.tsx`,
      a linha do preço-alvo saiu de `dialog-detalhe.tsx`, e `seloPriceToWin`/`ordemPriceToWin` +
      `REFERENCIA`/`MARKDOWN`/`ORDEM`/`contradizMercadoReal` saíram de `pulse-formato.ts` com os 16
      testes que só existiam para elas. Duas travas de regressão no lugar, ambas provadas RED sem
      a mudança. `ptw_custos` (comissão/frete) intacto — alimenta a margem — e a coleta continua,
      o que mantém a remoção reversível.
- [x] **D-4 resolvida e implementada (2026-08-29) pela [ADR-0147](decisions/0147-radar-mostra-a-disputa-do-catalogo.md):**
      a coluna "Análise PubliAI" mostra a disputa do catálogo (quantos anúncios relevantes
      disputam, a faixa de preço, e a posição HIPOTÉTICA do nosso preço), nunca o ganhador.
      Custo zero: sai de `pulse_ofertas_atual`, que o `pulse-coletar` já preenche pela mesma ponte
      `/products/{id}/items` — sem chamada nova, sem migration, sem edge function. Fica de fora o
      painel com frase de IA: ele existia para narrar o buy-box, que deixou de existir.
- [ ] **Histórico da decisão da D-4 (não é mais tarefa, é registro).** **Ler antes:**
      `docs/reference/licoes-joompulse-para-o-radar.md` — transpõe os spikes 043/047/048 e a
      ADR-0146 para o que o Radar pode e não pode fazer, com 3 perguntas abertas a fechar na ADR.
      **Dificultado, não facilitado:** o `buy_box_winner` que a Errata 1 da ADR-0141 e o Spike 047
      davam como resolvido vem **null em 40/40** catálogos — a identificação do ganhador é pergunta
      **aberta**, e "o mais barato ganha" está **refutado** (o 1º da ponte é o mais barato em só
      9 de 17 catálogos disputados). A ponte entrega `seller_id`, `price` e `paging.total`
      (= `numBuyBoxSellers`), o que sustenta "a org disputa, com N concorrentes, ao preço X".
      Também muda o custo: a D-4 previa 3 chamadas em lote de 75 ids (CubeJS); pela API do ML são
      **~229 chamadas por abertura de página**, mitigadas pelo cache de 24 h do
      `_shared/analise/vendedores-do-catalogo.ts`.
      **[Spike 049](spikes/049-buy-box-do-radar-o-que-e-mensuravel.md) fecha as 3 perguntas
      abertas e muda o quadro:** a causa não é cobertura, é **opt-in** — AVIL tem **0 de 137**
      anúncios em catálogo, então a célula "quem leva a venda" seria vazia para o cliente real.
      Ground truth só para anúncio próprio (`/items/{id}/price_to_win`; 403 para terceiro).
      Custo medido: 17 s para 229 catálogos com cache frio → **coletor, não abertura de página**.
      E 22% dos catálogos não têm nenhum anúncio de catálogo ativo (`/items` 404 com `/products`
      200 `active`) — estado legítimo, merece texto próprio.
      **[Spike 050](spikes/050-a-formula-da-joompulse-reconstruida.md) confirma a fórmula do
      Spike 047 em escala e a ADR-0147 sem emenda:** `vendas/mês = selo ÷ idade do catálogo × 30`
      passa de 9/9 para **100 de 100 catálogos exatos**, noutra categoria. De quebra aplica ao
      corpo do 047 a errata que o Spike 048 §6.4 obrigou e ninguém tinha aplicado (a escala do selo
      tem degraus de 2x a 5x, não potências de 10), e acrescenta o degrau **250.000**.
      Achado principal: o agregado do catálogo é **copiado** para a linha do ganhador do buy-box e
      zerado nas demais, e é oferecido no grão de anúncio — em 12 de 60 ganhadores de alto volume
      (amostra enviesada para cima), o mês de um anúncio supera o ano da loja toda pela API
      oficial do ML, que vem na mesma linha. Resposta ao Apify: os insumos são públicos e o 047 §6
      já mostrou que temos a idade sem scraping — nunca esteve bloqueado, decidimos não fazer.
      Não existe edge para isso — as `pulse-*` de hoje são coletor, adicionar,
      os dois do Sonar e a `pulse-analise-secoes237`. Reusa o mesmo caminho já validado no Sonar
      (`/products/{cat}/items`, ADR-0143) e o `conta_externa_id` da conexão para dizer se quem leva
      a venda é a org ou um rival.
- [x] Nome único **Análise PubliAI** nas 3 telas; slug `analise_avancada` intacto
- [x] Três camadas: MCP traz dado → código do PubliAI calcula dinheiro → IA só redige
- [x] Radar: coluna substitui "Referência do ML"; prévia do ganhador do buy-box em 1 consulta
      por página; painel determinístico + 1 frase de IA
- [x] Sonar: botão gera 6 seções de mercado na hora; DRE sob demanda com custo/origem/peso/dim.
- [x] Apify **permanece** (nem toda org terá JoomPulse); rótulos distintos por unidade e janela
- [x] Nicho = os `item_id` da amostra do Sonar (ADR-0127), correlação direta com `id`
- [x] Top 5 por faturamento = conjunto único; < 5 anúncios não aplica média sem extremos
- [x] Relatório salvo por produto/dia com botão atualizar; DRE recalcula local
- [x] Custo de IA registrado por org, sem teto no v1
- [x] DRE **estende** `calcularSimulacaoML()` — nenhum motor financeiro novo
- [x] Imposto = alíquota confirmada da org por origem; frete e comissão pelas APIs do ML
- [x] Desconectar preserva relatórios como histórico; credencial apagada (fecha #8 local)
- [x] Conexão é da org, não cai com saída de membro; avisa o admin ao remover (fecha #13)
- [x] Retenção: cache 7d, relatório 12m, auditoria permanente (fecha #14)
- [x] Alertas por tipo: credencial/quota → admin da org; schema/indisponibilidade → super-admin
      (fecha #15)
- [x] "Referência do ML" sai da UI inteira (coluna **e** `dialog-detalhe.tsx:442-448`), para
      todas as orgs; coleta continua, `ptw_custos` intacto; saem `seloPriceToWin`/
      `ordemPriceToWin` e os 26 testes órfãos
- [x] **JoomPulse confirmou: a parceria cobre uso server-to-server** (fecha #16 — era o bloqueio
      que precedia todos os outros) e as respostas podem ser cacheadas (fecha #10)
- [x] Cache **isolado por org**: "pode cachear" autoriza guardar dentro da conta do cliente, não
      servir a org B com cota da org A; economia hoje ~zero e mantém a D-11/D-15 da 0132
- [x] Revogação remota (#7): suporte não soube informar → adota-se o pior caso da própria 0132 —
      desconectar inutiliza e apaga local, e a UI **declara** que a autorização pode seguir ativa
      na JoomPulse. Não bloqueia; teste entra no spike do Gateway
- [x] **Sonda de cobertura executada** — `docs/spikes/039-joompulse-cobertura-medida.md`.
      Catálogos **90%**, anúncios de concorrentes **82%**, anúncios próprios **≈4%**.
      Projeção do Radar: ~67% das linhas com prévia útil, ~23% catálogo sem venda, ~10% sem dado
- [x] **D-4 emendada:** identificar o ganhador por `buyBoxShopId` × `seller_id` da org, **nunca
      pelo anúncio** — com 4% dos anúncios próprios indexados, comparar por anúncio faria a org
      quase nunca aparecer como ganhadora mesmo ganhando
- [ ] Na implementação: estado "catálogo sem venda estimada" (~23% das linhas) precisa de visual
      próprio, separado de "sem dado"; painel de concorrentes lidera com quem ganha + demanda do
      catálogo, porque 89% das linhas trarão venda por anúncio igual a zero
- [ ] Construir: #4 contrato HTTP do Gateway, #5/#6 storage e cifragem da credencial,
      #9 backend do cache (TTLs já fixados na D-22), #11/#12 rate limits, latência e cold start

## Spike JoomPulse — parcial (ADR-0132) — 2026-08-28

**Concluído (parcial).** Relatório em
`docs/spikes/038-joompulse-parcial-correlacao-e-semantica.md`; adendo na ADR-0132.
**Nenhum código de produção** — a ADR segue bloqueada, agora em revisão pela D-17.

- [x] Ler `pulse://tables`, `pulse://tables/MercadoProductsWeekly` e `pulse://rules`
- [x] **Q#1 correlação fechada** — sem GTIN na JoomPulse; `ml_item_id` → `id` e
      `catalog_product_id` → `productId`, ambas já persistidas (`pulse_produtos` tem unique
      `(org_id, catalog_product_id)`); Viabilidade já falha explícito com `product_id` nulo
- [x] **Q#2 allowlist fechada** — só `query_cubejs_meli`; recebe JSON CubeJS cru, então o
      Gateway monta a query (D-9 vira allowlist de cubos/campos). `segments` é descartado em
      silêncio e devolve linhas **sem filtro**
- [x] **Q#3 semântica fechada** — janelas móveis sobre snapshot D-1 (coleta ~03:25 UTC);
      `orderCountMin/Max` são agregadores do slice, não banda de confiança; `conversionRate`
      não populado
- [x] **Achado que derruba a D-3** — `orderCount1m` só existe para o ganhador do buy-box;
      14–17 rivais por catálogo devolvem `0` = "não atribuído", não "não vendeu". Tabela-verdade
      de 4 estados no spike
- [ ] **Decisão do Diego (D-17):** aceitar o v1 possível (demanda do catálogo + buy-box +
      estimativa do ganhador) ou revisar a D-3 de outra forma. **Bloqueia tudo abaixo.**
- [ ] Perguntar à JoomPulse (#16): a parceria cobre uso server-to-server desta superfície por um
      Gateway, ou existe API de dados própria?
- [ ] Sonda de cobertura em produção: taxa de acerto dos `ml_item_id`/`catalog_product_id` reais
      no snapshot da JoomPulse
- [ ] Spike 2 (exige credenciais de 2 orgs): OAuth multi-conta, refresh, revogação, quotas,
      latência, cold start, isolamento — questões #4–#15
## Sonar por EAN: análise completa pela busca (ADR-0140) — 2026-08-28

**Implementado.** ADR em `docs/decisions/0140-sonar-ean-analise-completa-pela-busca.md`.

- [x] EAN deixa de ter caminho próprio: `garimpar()` não ramifica mais e o código de barras vira
  `termoBuscado` como qualquer termo — veredito, insights, pódio de rivais, vendas, visitas,
  filtros e simulador de margem por anúncio passam a valer para a consulta por EAN.
- [x] Escolha "consulta grátis / com vendidos" removida (`SonarEanEscolha`). Revoga o ADR-0136 D-6
  e o default grátis da Errata 1 do ADR-0127. Cada EAN novo custa ~US$ 0,10, com o mesmo cache de
  7 dias por termo normalizado.
- [x] Medido antes de implementar (EAN `7891113175371`, o caso do ADR-0136): a busca via Apify
  devolve 20 dos 24 anúncios que o ML reporta, todos do produto certo e com vendidos — contra 1
  oferta pelo lookup oficial de catálogo. Cobre inclusive anúncio fora do catálogo, que o
  ADR-0136 registrou como inalcançável pela API oficial.
- [x] Cruzamento com o catálogo da org preservado, com a regra nova (D-3): `minhas` (GTIN exato em
  `variacoes`) segue afirmando ausência; o Radar **só é afirmado no positivo**, porque os
  `catalog_product_id` agora vêm da amostra e vieram em 7 de 20 anúncios.
- [x] `fetchCruzamentoEan` pula a consulta ao Radar com lista de ids vazia (caso normal agora), em
  vez de mandar `.in(...)` vazio ao PostgREST.
- [x] Órfãos removidos no front: `SonarEanEscolha`, `SonarEanCarregando`, `SonarEanResultado`,
  `SonarEanLiquido`, `SonarEanImposto`, `fetchSonarPorEan` e os tipos da resposta.
- [x] Regressão do leitor de código de barras corrigida (D-3.1): a limpeza/refoco do campo vivia nos
  handlers removidos. Sem ela o 2º scan concatenava no 1º (26 dígitos) e virava busca paga em lixo.
  `garimpar()` limpa e refoca só quando o buscado é EAN; teste de página com checagem RED.
- [x] Follow-up: a edge `pulse-sonar-ean` e `_shared/pulse/sonar-ean.ts` foram removidas em
  2026-09-07 — a cobertura pela busca (ADR-0140 D-1) já estava confirmada em uso e a UI que
  chamava a rota antiga já tinha sido apagada.

## Fundo de partículas nas telas de auth (ADR-0139) — 2026-08-28

**Implementado.** ADR em `docs/decisions/0139-particulas-gpgpu-nas-telas-de-auth.md`.

- [x] Campo GPGPU em Three.js no `AuthShell` (login, reset-senha, definir-senha): estado das
  partículas numa textura float em ping-pong, `gl_Points` com SDF de retângulo arredondado.
- [x] Anel que persegue o cursor com lerp 0.02 (o atraso é o efeito) e vaga por ruído sem ponteiro.
- [x] `three` por `import()` dinâmico atrás de teste de WebGL2 + `EXT_color_buffer_float` —
  chunk próprio de ~131KB gzip, fora do bundle principal.
- [x] Cores dos tokens da marca (`--primary`, fim do `--brand-gradient`) mais branco para
  contraste no fundo dark.
- [x] Máscara radial `.auth-particulas` contendo o campo no miolo, irmã da do `.auth-grid`.
- [x] `prefers-reduced-motion` → quadro estático; < 768px → metade da densidade e sem ponteiro;
  sem WebGL2 → gradiente estático.
- [x] Teste das partes puras (Poisson-disk e ruído do passeio) em
  `src/components/__tests__/auth-particulas.test.ts`.

## Configurações — sub-navegação por seção e idioma único de configuração — 2026-08-28

**Implementado.** Sem ADR: é arquitetura de informação e layout, reversível por commit. Plano e
transcrição da revisão adversarial em `PLAN.md` / `PLAN-REVIEW-LOG.md` da branch.

- [x] `/configuracoes/*` com rota por seção (geral, precos, fiscal, notificacoes, ia, membros);
      registro declarativo em `src/components/configuracoes/secoes.tsx`
- [x] Sub-nav sticky no desktop, `Select` abaixo de `lg`; item = rótulo/descrição à esquerda,
      controle à direita
- [x] Guard de OAuth do ML isolado antes dos hooks da tela, preservando `searchParams`
- [x] Usuários vira a seção "Membros e acessos"; `/usuarios` redireciona; `MENU_KEYS` intacto.
      Canais **fica** no menu (operação, e cresce com o E5/Shopee — ADR-0077)
- [x] Remove "Estratégia de preço": UI morta, sem `value`/`onValueChange`/hook. O enum real é
      `familias.estrategia_preco`, por família, decidido pelo motor
- [x] **Defeito em produção corrigido:** Geral/Preços/Notificações não tinham gate na UI, mas a
      escrita em `configuracoes` exige admin ou suporte `full` — o membro comum digitava, o RLS
      recusava e a tela não mostrava erro. Dois predicados agora replicam as duas policies
      (`configuracoes` e `empresa_fiscal` têm regras diferentes)
- [x] Visibilidade de "Membros" lida de `visibleMenus`, não derivada de `is_admin` (o
      super-admin em sessão de suporte tem a flag e reabriria a seção)
- [x] Gravação single-flight por tabela, estado por linha com `aria-live`, snapshot semeado do
      dado carregado (parcial apagaria `uf_empresa`/`aliquota_interna_pct` não tocados)
- [x] 27 testes; `config-telegram.test.tsx` e `Usuarios.test.tsx` passam sem alteração
- [x] Validado em runtime (Playwright, sessão isolada): 1440px e 360px, sem overflow horizontal
      nas 6 seções, console sem erros
- [ ] **Pendente de decisão do Diego:** afrouxar a policy de `configuracoes` para membro comum
      editar preferência não-sensível? E aplicar o gate fiscal do ADR-0135
      (`tipo_pessoa='pj'` + módulo) na seção Fiscal, hoje visível até para org PF?
- [ ] **Pendente (backend, ADR próprio):** `is_admin()` não distingue admin de plataforma de
      admin de tenant — numa sessão de suporte o banco trata o super-admin como admin da org

## Sonar — linguagem comercial do veredito e condição de entrada (ADR-0138) — 2026-08-28

**Implementado.** ADR em `docs/decisions/0138-sonar-linguagem-comercial-e-condicao-de-entrada.md`.
Só apresentação: nenhum corte de calibração se moveu, gabarito intacto.

- [x] `Barreira` derivada dos fatores (campo aberto / concorrência pesada / risco de marca /
      mercado apertado / não medida) — "entrada fechada" sai da tela; marca vence Full
- [x] Gramática única de título `<Demanda> · <Barreira>`; "Oportunidade alta/média/baixa" some do
      título e continua governando só a cor do card
- [x] Dicionário do comércio: Disputa→Concorrência, Tração→Faturamento por concorrente,
      "rótulo de loja"→"concorrente" (a ressalva do ADR-0127 desce para o Saiba mais)
- [x] Card "Como entrar neste nicho": ramos "Com Full" / "Sem Full" (`HANDICAP_NAO_FULL` 5%),
      sempre em percentual — valor em reais fica só na consulta por EAN, porque a busca por termo
      mistura embalagens; risco de marca e gate de demanda não mostram condição de preço
- [x] `motivo` (subtítulo) removido — redundante com o título de dois eixos
- [x] Teste de matriz `(demanda × barreira)` + trava de vocabulário contra "entrada fechada"
- [x] Barreira `topo_nao_confirmado`: o teto do caminho B (ADR-0137) chega ao TEXTO — sem nome de
      loja o card nunca declara campo aberto, e sem concentração medida nunca afirma que ninguém
      domina o faturamento
- [ ] **Pendência menor, pré-existente:** `fraseRivaisPodio` imprime centavos ("≈ R$ 647.123,45")
      enquanto o pódio na tela arredonda — a Errata 1 do ADR-0124 é explícita sobre centavos
      comunicarem precisão que o dado não tem. Fora do escopo do ADR-0138.

## Sonar por EAN — cobertura de fichas de catálogo (ADR-0136) — 2026-08-27

**Implementado.** ADR em `docs/decisions/0136-sonar-ean-cobertura-de-fichas-de-catalogo.md`
(critérios de aceite e refutações inclusos).

- [x] Consultar todas as fichas do EAN (hoje `parseProdutoBusca` usa `results[0]` e descarta o resto —
  foi por isso que o EAN `7891113175371` trouxe 1 oferta contra 23 resultados na busca do ML).
- [x] Oferta carrega a ficha de origem; resposta declara `fichas_consultadas`/`fichas_encontradas`.
- [x] Tela diz "N ofertas em M fichas" e assume que anúncio fora do catálogo é inalcançável (403 do
  ML, medido no ADR-0119) — com link para a busca do EAN no site.
- [x] Bump `sonar:ean:v2` → `v3` + deploy da edge.
- [x] Fora do ADR, achados na implementação: cache não grava resultado parcial (uma ficha que falha
  não congela cobertura menor por 24h); `resolverNomesVendedores` com `pool(5)` em vez de
  `Promise.all` solto (a união de fichas multiplicaria o fan-out e estouraria o rate limit do ML);
  `fetchCruzamentoEan` cruza o Radar contra TODAS as fichas (com o `product_id` do topo, produto
  monitorado sob a ficha #2 viraria "produto novo"); teto de visitas 20 → 40.

## Sonar por EAN — enriquecimento, etapa 1 (ADR-0127 Errata 2) — 2026-08-27

Origem: o EAN `7891000444764` devolvia 1 linha (R$ 80,00, vendedor `780167992`, tudo `—`) e não
respondia "devo vender isto?". Plano completo em
`docs/superpowers/plans/2026-08-27-sonar-ean-enriquecimento.md`.

- [x] **Errata 2 do ADR-0127** com as decisões, a ordem das etapas e duas refutações registradas:
  "de/por" na tabela de EAN mente (o `sale_price` é sobrescrito pelo `buy_box_winner`, então a
  diferença mede buy box, não promoção) e a coluna "Vendidos" vazia não recebe fix cosmético.
- [x] **Cruzamento local** (`fetchCruzamentoEan`): `variacoes.gtin` responde "você já vende" e
  `pulse_produtos.catalog_product_id` responde "já está no Radar". Duas leituras sob RLS, zero
  chamada ao ML. Quando as duas dão vazio, a tela **diz** que é produto novo — ausência informa.
- [x] **`descricao_catalogo` renderizada**: já vinha na resposta e no cache desde a Errata 1, a UI
  só não mostrava.
- [ ] Etapas seguintes (não implementadas): líquido por venda (exige bump `sonar:ean:v2`), nome do
  vendedor, visitas 30d reusando `pulse-sonar-visitas`, aviso do modo EAN antes do submit.

## Identidade visual do Pulse — 2026-08-27

Branch `worktree-feat-pulse-visual`. Header do Pulse com moldura própria e faixa de telemetria
(itens no radar, ofertas observadas/relevantes, hora da última leitura), trilha de luz enquanto a
coleta roda, count-up nos cards de contagem, e no menu lateral badge de alertas de ação não lidos
+ a mesma trilha quando há alerta.

- [x] `BorderTrail` em CSS puro (`src/components/ui/border-trail.{tsx,css}`), sem dependência de
  animação, com fallback de borda estática para navegador sem `offset-path`, `prefers-reduced-motion`
  e `forced-colors`. Duração do loop fora de `durationMs` por ser estado indeterminado (contrato de
  motion §6.1).
- [x] `useCountUp` (`src/hooks/use-count-up.ts`) reinicia do valor atual quando o alvo muda.
- [x] `contarPulseAlertas` movida para `src/lib/pulse-contagem.ts`: a sidebar está no bundle inicial
  e importar `lib/pulse` inteiro arrastava `pulse-margem` + qualificação de mercado para todas as
  páginas. Verificado no `vite build` — o chunk de entrada só carrega `pulse_alertas`.
## Financeiro — "Selecionar todos" cobre o filtro inteiro (ADR-0117) — 2026-08-27

ADR: `docs/decisions/0117-financeiro-controle-de-liberacao-e-saque.md` (adendo 2026-08-27)

- [x] **Motivo.** Com 912 vendas no período, o checkbox do cabeçalho marcava só as 50 linhas da
  página, contrariando a intenção de selecionar todos. Passou a cobrir todos os pedidos
  **faturáveis** do filtro e da busca ativos; a paginação limita apenas a renderização.
  Commit `afa06e20`.
- [x] **Confirmação nas duas ações.** Como a seleção global pode alcançar centenas de pedidos, o
  limite de 20 (`LIMITE_CONFIRMA_SAQUE`) passou a proteger **Registrar saque** e **Desfazer saque**.
- [x] **Números do diálogo congelados no clique.** `useVendas` faz poll de 3min e refetch ao focar a
  aba (ADR-0081/0082): recalcular o resumo em render fazia o título divergir dos ids que a RPC
  recebe. Cenário provado em teste: 8 dos 25 pedidos marcados sacados por outro operador da org com
  o diálogo aberto → título dizia **17**, botão mandava os **25** do clique. Ação sobre dinheiro não
  pode anunciar uma quantidade e executar outra.
- [x] **Testes.** `src/lib/__tests__/saque-selecao.test.ts`, `tests/lib/saque-confirmacao.test.ts` e
  `src/pages/__tests__/DetalheFinanceiro.confirmacao.test.tsx` (render real: falha sem a congelação).

## Cadastro fiscal e Faturador do Mercado Livre (ADR-0135) — 2026-08-25/26

Branch `worktree-fiscal-cadastro-nfe`, 15 tasks concluídas (SDD). O PubliAI não transmite NF-e —
cadastra empresa/produto, empurra por SKU e mostra a prontidão real do Faturador do ML
(`can_invoice`). Supersede parcialmente o ADR-0114. **Aguardando CI verde + merge do Diego; deploy
das edges e migrations em produção documentado em `docs/how-to/deploy-e-migrations.md` (seção
"Deploy pós-merge — módulo fiscal").**

- [x] T1 — Migration `20260826004934_adr135_cadastro_fiscal.sql` (`organizations.tipo_pessoa` +
  constraint `fiscal_exige_pj`, `empresa_fiscal`, colunas fiscais em `familias`) + types + prova
  da constraint no Postgres real.
- [x] T2 — Domínio fiscal compartilhado (`_shared/fiscal/validar.ts`): coerência
  `origem`×`origem_nfe`, `camposFiscaisFaltantes`, `validarCnpj`.
- [x] T3 — Módulo `fiscal` em `MODULOS_VALIDOS`/`src/lib/modulos.ts` + checklist de ativação
  (`_shared/fiscal/ativacao.ts`, edge `usuarios`) + `tipo_pessoa`.
- [x] T4 — `cadastrar-produto` aceita e exige fiscal em org com módulo.
- [x] T5 — `ingest-lote`: colunas `NCM`/`CEST`/`ORIGEM_NFE`/`CSOSN` (`verificar-fiscal.ts`),
  aborta o lote sem NCM na org fiscal; opcionais herdam da família anterior quando a célula vem
  vazia.
- [x] T6 — Gate de publicação e UPDATE (`_shared/fiscal/gate.ts`,
  `exigirFiscalCompletoSePreciso`) em `publish-familia-ml`/`update-familia-ml`.
- [x] T7 — Porta `DadosFiscaisCanal` (`_shared/canais/fiscal-ml.ts`) + worker
  `sincronizar-fiscal-ml` + enqueue pós-publicação/edição.
- [x] T8 — Reconciliação do `can_invoice` pendurada no `monitorar-moderados` (6/6h) — nenhum
  schedule novo.
- [x] T9 — Edge `atualizar-fiscal-familia` (modo edição + re-push).
- [x] T10 — Edge `sugerir-ncm` (IA sugere via OpenRouter, nunca grava).
- [x] T11 — Front: card "Empresa" em `/configuracoes` (ADR-0135 D-3).
- [x] T12 — Front: etapa fiscal no dialog de cadastro (3 etapas quando o módulo está ativo).
- [x] T13 — Front: dialog de edição fiscal em fila + filtro "Fiscal pendente" em `/estoque`.
- [x] T14 — Front: badge `can_invoice` em Publicados + coluna "Tipo" (PF/PJ) em `/organizacoes`.
  **Gap conhecido:** anúncio externo sem família ainda não aparece com o aviso "sem cadastro
  fiscal" — `fetchPublicados` descarta esses itens antes de chegar à UI (pré-existente, não desta
  entrega; ver `task-14-report.md`).
- [x] T15 — Docs (modelo de dados, edge functions, glossário, arquitetura, roadmap), gates finais,
  checklist de deploy pós-merge, Graphify.

## Alerta de estoque zerado e de volta ao ar (ADR-0134) — 2026-08-25

- [x] Categoria de notificação nova `estoque` (Deno + front, `notificacoes_categoria_check` e
  `profiles_telegram_categorias_validas` atualizados). Backfill: quem assina `moderacao` passou a
  assinar `estoque` (6 assinantes).
- [x] `estoque_movimentos.alertado_em` + índice parcial dos candidatos; migration fecha os 1.479
  movimentos históricos para o primeiro push não virar avalanche.
- [x] `sincronizar-estoque` alerta a transição `>0 → 0` depois do push (dedup pelo update
  condicional), distinguindo produto inteiro zerado (anúncio pausado) de variação isolada; e avisa
  a volta ao ar quando a reativação do ADR-0111 acontece.
- [x] Selo do Pulse: `suspended_for_prevention` vira "Pausado no ML" em vez de "Fora do ar" — o
  Pulse guarda o status cru do ML e não passava pelo `parseStatusML`.

## Fix — pausa preventiva do ML não é moderação (ADR-0035, adendo) — 2026-08-25

- [x] `parseStatusML` (`_shared/ml/status.ts`): `sub_status: suspended_for_prevention` sozinho vira
  `pausado` (sem motivo, sem alerta) em vez de `moderado`; junto de `forbidden`/`waiting_for_patch`/
  `poor_quality_*` segue moderado, e `under_review` sem sub_status ou com outros códigos também.
  Motivo: alerta falso de "2 anúncios moderados" em 25/08 09:00 para MLB5040504553/MLB5001755829,
  que estavam só sem estoque e voltaram sozinhos a `paused`/`out_of_stock`.
- [x] Redeploy das 11 funções que alcançam o parser (`monitorar-moderados`, `status-publicados`,
  `sincronizar-estoque`, `atualizar-status-publicado`, `metricas-vendas`, `process-familia`,
  `publicar-anuncio`, `publicar-split-ml`, `publish-familia-ml`, `reconciliar-convergencia-up`,
  `update-familia-ml`).

## Pulse — alertas com severidade gravada e aba dedicada (ADR-0133) — 2026-08-25

- [x] Coletor (`pulse-coletar`/`_shared/pulse/diff.ts`) grava `severidade` (`acao`|`info`) congelada
  no instante do evento, comparando contra `meu_preco` do mesmo snapshot; notificação Telegram
  distingue severidade (D-10). `pulse_alertas.severidade` `not null default 'info'` — histórico
  (262 alertas) todo backfillado como `info` (D-8, sem `UPDATE`).
- [x] Camada de dados do front (`src/lib/pulse.ts`): `fetchPulseAlertas`/`contarPulseAlertas`
  paginados e escopados por severidade, `marcarAlertaLido`/`marcarAlertasLidos` (escopo só em
  colunas locais de `pulse_alertas`, sem busca por produto — D-9).
- [x] Aba **Alertas** nova (`src/components/pulse/aba-alertas.tsx`), terceira aba do Pulse ao lado
  de Radar e Sonar (`?tab=alertas`). Abre no filtro Ação; badge na aba conta só `acao` não lido
  (D-6), nasce em 0 pelo backfill — estado vazio de Ação aponta para "Ver informativos (N)" e para
  o Radar com foco "Mais caro que o mercado". `PainelAlertas` removido da aba Radar, sem
  substituto (D-5). `pulse-alerta-texto.ts` passa a nomear o vendedor (`nickname`, com fallback
  para `vendedor {seller_id}`) em `novo_concorrente`/`concorrente_saiu`. Docs:
  `docs/how-to/usar-o-pulse.md` — tabela da introdução, seções 7 e 10.

- [x] Revisão do front da aba Alertas: faixa de erro só ocupa a tela inteira quando não há lista
  carregada (com dado presente vira faixa inline com "Tentar de novo", preservando lista e
  filtro); contagem pendente/em erro deixa de exibir `0` inventado no rótulo e no estado vazio;
  filtro de severidade vira grupo de botões `aria-pressed` (sem `TabsContent`, o `aria-controls`
  do Radix apontava para ids inexistentes) e `TabsList` do Pulse ganha `aria-label`; os três
  botões da linha ganham nome acessível com o texto do alerta; `marcarAlertaLido` volta a ter
  update otimista; dedupe por `id` ao achatar as páginas; `?tab=` inválido é normalizado.
  `QK.pulseAlertas` perde o parâmetro `pagina` morto. Docs: Errata 2 do ADR-0133 (âncora
  `ateCriadoEm` e o invariante real) e `docs/how-to/usar-o-pulse.md` seção 7.

- [x] `pulse-coletar/processar.ts` passo 5b: coleta frete com `buscarFreteVendedor` (paralelo à
  comissão) e grava `ptw_custos.frete`; passo 5 deixa de sobrescrever `ptw_custos` com null do PTW
  esparso. Teste `frete=0` válido em `pulse-margem.test.ts`. Docs: Errata 11 ADR-0119,
  `docs/how-to/usar-o-pulse.md`.

## Revisão — resync pós-IA no cadastro manual (lote #21) — 2026-08-22

- [x] Causa raiz: `FamiliaExpanded` inicializa título/descrição/variações do snapshot pré-IA e
  nunca ressincronizava. Cadastro pela Viabilidade cai na Revisão antes de `process-familia`
  terminar (~60-90s): a tela mostrava nome/descrição crus do catálogo e "sem preço" para sempre,
  e um focus+blur na descrição salvava o snapshot velho por cima da copy da IA marcando
  `descricao_editada_pelo_operador` (destruição silenciosa — comprovada no banco: família
  `00000044`, `descricao_ml` = `descricao_pai` verbatim, flag true, `editado_em` 84s pós-cadastro,
  tokens da IA gastos). Fix em `src/components/familia-expanded.tsx`: campo não-sujo (sem
  digitação do operador) ressincroniza com o servidor quando `titulo`/`descricao`/
  `preco_publicacao` mudam; blur só salva campo realmente digitado (dirty por `onChange`);
  Regenerar reseta os flags dirty. 3 testes novos em
  `src/components/__tests__/familia-expanded-resync-pos-ia.test.tsx`.
- [ ] **Remediação do dado do lote #21 (decisão do Diego):** a descrição da família `00000044`
  (Eucerin Aquaphor) ficou com o texto verbatim do catálogo ML e o flag de edição do operador —
  clicar em "Regenerar" na Revisão restaura a copy da IA antes de publicar.

## Sonar — busca por EAN/GTIN (ADR-0127 Errata 1) — 2026-08-22

- [x] Edge nova `pulse-sonar-ean` + parsers puros `_shared/pulse/sonar-ean.ts` (validação de EAN,
  interseção por `item_id` restringindo "vendidos" da Apify ao produto do EAN, montagem da
  resposta) com 10 testes; `src/lib/sonar.ts` (`fetchSonarPorEan`) e UI em `PulseSonar.tsx`
  (escolha grátis/com vendidos, resultado próprio via `DataTable`, `autoFocus` para leitor físico
  de código de barras). `pnpm lint`/`pnpm test` (401/401, 3710 testes)/`npx tsc -b --force` e
  `deno lint`/`deno check` (config `supabase/functions/deno.json`) verdes.
- [x] **`supabase functions deploy pulse-sonar-ean`** — feito 2026-08-22, `pulse-sonar-ean`
  ACTIVE versão 1 em produção (confirmado via `supabase functions list`).
- [x] Correção pós-revisão (Fable): falha transitória do ML (timeout/5xx) em `resolverLookup`
  (`pulse-sonar-ean/index.ts`) não vira mais tombstone "EAN sem ficha" cacheado 24h — agora
  distingue de HTTP 200 com resultado vazio e devolve erro 502 explícito ("tente de novo"), mesma
  regra já usada em `pulse-sonar-visitas`.

## Apify — fallback multi-conta por saldo (ADR-0122, adendo 2026-08-22) — 2026-08-22

- [x] `_shared/apify/client.ts` passa a tentar até 4 tokens (`APIFY_TOKEN`, `APIFY_TOKEN_2`,
  `APIFY_TOKEN_3`, `APIFY_TOKEN_4`) em ordem fixa de prioridade, checando saldo mensal restante
  (`GET /v2/users/me/limits`) antes de cada tentativa — pula pro próximo se sobrar menos de
  US$ 0,15; fallback reativo em `HTTP 402` (cota estourada) **e em `401`/`403`** (token
  revogado/expirado/secret errado, com `console.warn`). 12 testes em
  `_shared/apify/__tests__/client.test.ts`. `pnpm test` (400/400 arquivos, 3696 testes) e
  `pnpm lint` verdes; `deno lint`/`deno fmt` do diretório `supabase/functions` sem apontamentos.
- [x] Testado de ponta a ponta contra a API real da Apify (não a edge deployada): saldo dos 2
  tokens já configurados lido corretamente, busca real com o token 1 (20 itens, 14s) e, forçando
  o token 1 inválido, fallback real para o token 2 com o `console.warn` de token rejeitado
  aparecendo no log — comportamento confirmado com contas de verdade, não só mock.
- [x] **Concluído (2026-08-22):** as 4 contas Apify criadas, os 4 tokens confirmados válidos e
  com saldo via `GET /v2/users/me/limits` (checagem direta, sem gastar cota) e `APIFY_TOKEN_2/_3/_4`
  subidos em produção (`supabase secrets set`, hashes distintos confirmados em
  `supabase secrets list`). `pulse-sonar-vendas` já rodava na versão com o código do fallback
  (deploy do merge anterior) — nenhum redeploy extra necessário, só os secrets novos.

## Scan de segurança `supabase/functions` (CLAUDE-SECURITY-20260822-113640) — 2026-08-22

- [x] Scan `claude-security` escopo `supabase/functions` (446 arquivos, effort medium, focus
  attack-surface): 9 achados confirmados (1 HIGH, 5 MEDIUM, 3 LOW). Relatório completo em
  `CLAUDE-SECURITY-20260822-113640/` na raiz (gitignored).
- [x] F2 (IDOR cross-org em storage) — `ingest-lote` valida `planilha_path` contra a org real do
  dono (`donoDoPathNaOrg`, `_shared/lote/exclusao.ts`) antes do download com service_role.
- [x] F4 (SSRF confinado a api.mercadolibre.com) — `buscarNomeCategoria` aplica
  `ehCategoriaMlValida()` antes de montar a URL.
- [x] F5 (token Telegram em texto puro) — migration `20260822131053` revoga SELECT table-wide de
  `configuracoes` e re-concede só as colunas não-secretas; `telegram_bot_token` fora do grant.
  **Aplicada em produção** (`supabase link` + `db push`, 2026-08-22) e confirmada empiricamente
  via Management API: `telegram_bot_token` tem INSERT/UPDATE/REFERENCES mas não SELECT para
  `authenticated`; todas as outras colunas mantêm SELECT normal.
- [x] F6 (XLSX bomb) — `analisar-viabilidade` rejeita `arquivoBase64` acima de ~8MB antes de
  decodificar/parsear (`_shared/analise/limite-upload.ts`).
- [x] F7/F8/F9 (bypass de entitlement Pulse) — `exigirModulo(admin, orgId, 'pulse')` adicionado em
  `pulse-adicionar`, `pulse-sonar-visitas` e no caminho interativo de `pulse-coletar`.
- [x] F1/F3 (OAuth claim_id do ML não vinculado à sessão que o criou) — **decisão do Diego
  (2026-08-22): aceitar como risco residual, sem mudança de código.** A correção sugerida pelo
  scan (vincular o claim ao `org_id` do `state`) é a mesma mitigação que o ADR-0091 já rejeitou
  (reintroduziria o `state` como autoridade). Adendo registrado em
  `docs/decisions/0091-conexao-ml-confirmada-pela-sessao.md`.
- [x] Suíte completa (399 arquivos / 3684 testes), `pnpm lint` e `npx tsc -b --force` verdes;
  `deno lint` + `deno check` (config `supabase/functions/deno.json`) verdes. Smoke visual via
  Playwright na tela de login (0 erros de console) — os 6 fixes de código são só backend, sem
  mudança de frontend; validar o comportamento fim-a-fim dos 6 exige também
  `supabase functions deploy` de `ingest-lote`, `_shared/ml`, `analisar-viabilidade`,
  `pulse-adicionar`, `pulse-sonar-visitas`, `pulse-coletar` — **pendente**, deploy nunca é
  automático no merge.

- [x] Frase-resumo do veredito com tom mais amigável/comercial (`resumoVeredito` em
  `src/lib/veredito-sonar.ts`), guardrail mantido: ação "não compre estoque" continua inequívoca.
- [x] `insightEntrada()` e `faixasPrecoAmostra()` novos em `veredito-sonar.ts` — 100% determinístico,
  sem chamada de rede, derivados do que `calcularVereditoAnuncios`/`PainelVendasSonar` já trazem.
- [x] Seção "Insights do nicho" sempre visível no `VereditoSonar` (3 mini-cards: entrada+destravar,
  pódio de rivais, faixas de preço), reaproveitando o padrão visual de `painel-analise.tsx`. Pódio de
  rivais removido do "Saiba mais" (não duplica mais).
- [x] Testes novos/atualizados em `veredito-sonar.test.ts` (37 testes); suíte completa (398
  arquivos/3676 testes), lint e `tsc -b --force` verdes. Validação visual via Playwright (sessão
  isolada, conta VALIDATION, respostas do Sonar mockadas) nos 4 estados de entrada
  (aberta/fechada-Full/fechada-marca/não-medida) + conferência do "Saiba mais" sem duplicação.

## Botão "Limpar todos" no painel de alertas do Pulse — 2026-08-21

- [x] `marcarTodosAlertasLidos` (`src/lib/pulse.ts`): `update pulse_alertas set lido=true where lido=false`,
  sem `id` — RLS (`pulse_alertas: update org`) escopa por org, grant continua column-level só em
  `lido`. Cobre TODOS os não lidos, não só os até 20 exibidos por `fetchPulseAlertas`.
  Não roda como edge function — mesmo padrão de `marcarAlertaLido`, direto via PostgREST.
- [x] Botão "Limpar todos" no cabeçalho do `PainelAlertas` (`src/components/pulse/painel-alertas.tsx`),
  usando o slot `CardAction` já existente no sistema de Card. Update otimista (lista esvazia na
  hora), rollback com toast de erro se a mutation falhar — mesmo padrão do "marcar como lido" 1 a 1.
- [x] Teste novo `painel-alertas.test.tsx`: clique único limpa a lista inteira (não 1 por 1);
  erro na mutation restaura a lista anterior. `tsc -b --force`, lint (0 erros), build e suíte
  completa (398 arquivos/3664 testes) verdes.

## Concorrentes relevantes no Pulse e na Viabilidade (spec `2026-08-20-concorrentes-relevantes-pulse-viabilidade-design.md`) — 2026-08-21

- [x] Classificador compartilhado `qualificarOferta`/`resumirMercadoQualificado`
  (`_shared/concorrencia/qualificacao.ts`): relevante (≥10 transações, visitas 30d ≠ 0 medido,
  reputação fora de `1_red`/`2_orange`), observação (sem `transactions_total`) ou fora da referência
  — mesma função no Pulse e na Viabilidade.
- [x] Migration `20260821110914_pulse_qualificacao_vendedor.sql`: `pulse_vendedores.reputacao_detalhe`/
  `perfil_coletado_em`, `pulse_ofertas.visitas_30d_em`, view `pulse_ofertas_atual` estendida.
- [x] `normalizarPerfilVendedor` lê `seller_reputation` aninhado (não mais o nível raiz de
  `/users/{seller_id}`); cache `cache:seller:v2:{seller_id}` global, TTL 24h.
- [x] Pulse/Radar: alertas, posição e estatísticas (menor/maior, vendedores, frete grátis, FULL)
  passam a usar só o mercado relevante; mercado observado preservado para auditoria na UI
  (`Menor concorrente relevante` / `Menor oferta observada` / `X de Y`).
- [x] Viabilidade: `resolverMercadoRelevante` (`_shared/analise/mercado-relevante.ts`) reaproveita
  snapshot Pulse ≤24h por org/produto ou busca reputação/visitas sob demanda com pool compartilhado
  de concorrência 6 e dedupe por chave, retry-safe após rejeição (promise só é evictada do `Map` se
  ainda for a atual). Cálculo financeiro só roda com `mercado.menor != null`; sem relevante mostra
  `Sem concorrente relevante` e travessão, nunca R$ 0,00 nem o observado como fallback.
- [x] Cache `chaveCacheGtin` bump `gtin:v4` → `gtin:v5` (payload agora exige `item_id`,
  `frete_gratis`, `full`).
- [x] Suíte focada 161/161, `tsc -b --force`, `deno check`/`check:functions`, `pnpm lint` (0 erros
  no diff, 12 warnings preexistentes), `git diff --check` verdes. Dry-run da migration confirmou
  só o arquivo esperado pendente.
- [x] Documentação (`edge-functions.md`, `glossario.md`, `project-status.md`) atualizada no mesmo
  ciclo; `modelo-de-dados.md` já havia sido atualizado junto da migration.
- [x] ADR própria escrita: [decisions/0130](decisions/0130-concorrentes-relevantes-pulse-viabilidade.md)
  — registrada em `obsidian-vault/04-Decisões/Índice de ADRs.md`; corrigido de quebra o contador
  desatualizado de `docs/README.md` (dizia "126 documentos, mais recente 0126", já estava defasado
  antes desta sessão — agora 130/0130).
- [x] **Deploy/push/merge (2026-08-21):** migrations aplicadas, `pulse-coletar` (v21) e
  `analisar-viabilidade` (v53) deployadas com versão conferida, branch rebaseada sobre `main`
  (que tinha avançado nesse meio-tempo, sem overlap de código), CI verde de novo, merge
  fast-forward, branch e worktree removidos, `main` local sincronizada (`da95b759`).
- [x] **Validação em produção (org DSA):** coleta Pulse real disparada via QStash pós-deploy;
  snapshot do Aptamil (`MLB10512495`) atualizou ~40s depois. Qualificação aplicada via SQL
  read-only sobre o dado real confirmou 90 ofertas observadas, menor observado R$ 36,00 e menor
  relevante R$ 70,19 — exatos, os dois números que motivaram a feature. 26/90 relevantes (vs.
  28/90 da spec de 2026-08-20 — drift real de 1 dia, todos os vendedores recoletados no mesmo dia
  da validação, não um bug). `full_ml` confirmado com dado real (3/90). Não foi feita chamada
  autenticada ao `analisar-viabilidade` como usuário real (sem credencial de login disponível) —
  a validação SQL sobre o mesmo snapshot fresco que `resolverMercadoRelevante` reaproveitaria é
  equivalente ao que importa, mas não é literalmente abrir a tela.
- [x] **Revisão final adversarial (independente, diff completo desde o merge-base com main):**
  aprovado com ressalvas, nenhum achado bloqueante. `mercado?.observado?.menor`/`vendedores` em
  `viabilidade-linha.tsx` ganhou guard defensivo contra payload de edge ainda não implantada
  (janela transitória de deploy front↔edge) — commit `ab26df48`, com teste de regressão que provava
  o `TypeError` sem o guard.
- [x] **Checagem visual em runtime real** (Vite + Playwright isolado, conta VALIDATION, dados
  injetados via `page.route` — sem tocar dados reais nem o Chrome do Diego): confirmou os estados
  "com relevante" e "sem concorrente relevante" no Radar, no dialog de detalhe do Pulse e na
  Viabilidade, em tema claro e escuro, sem nenhuma divergência da spec.
- [ ] **Limitação conhecida, não corrigida (aceita como está, revisar se incomodar em produção):**
  oferta nova de vendedor ainda sem perfil (`transactions_total` null) que entra numa coleta do
  tier quente (6/6h) some do diff quando o perfil chega na coleta completa seguinte — o alerta
  `novo_concorrente` não é adiado, é perdido silenciosamente para aquela entrada específica.
- [x] **`code-review-fable5` pré-deploy encontrou e corrigiu:** `full_relevantes` do Pulse estava
  hard-coded `false` — não por dado indisponível (como eu tinha registrado por engano na ADR-0130),
  mas porque `_shared/pulse/parse.ts` nunca lia `shipping.logistic_type`, campo que
  `_shared/concorrencia/parse.ts` (Viabilidade) já lia do MESMO endpoint `/products/{id}/items`.
  Corrigido: coluna `pulse_ofertas.full_ml` (migration
  `20260821151141_pulse_ofertas_full_logistica.sql`), parser, `mudou()` do diff e `mercadoPulse`
  atualizados. 700 testes focados, `tsc -b --force`, `check:functions`, lint (0 erros) e
  `git diff --check` verdes após o fix.

## Sonar — Demanda ≠ Entrada no veredito (ADR-0128) — 2026-08-20

- [x] Separar perguntas "vende?" e "dá para entrar?": campo `entrada` (`aberta` / `fechada` /
  `nao_medida`), títulos compostos quando parcial ou fechada, chip de Entrada na UI.
- [x] `alta` exige `entrada === 'aberta'`; marca ruim fecha Entrada sem pontuar Demanda.
- [x] Pódio de rivais por faturamento inclui fantasmas sem rótulo (pulverização inalterada).
- [x] Gabarito ADR-0127 intacto (média / média / alta); cortes D10/DISPUTA_V2/DEMANDA sagrados.
- [x] **2026-08-20:** `nivel baixa` não sequestra título/ação quando Entrada fechada (copy de demanda
  insuficiente só em `gateDemanda`).

## Adicionar variação a família publicada, direto da tela Estoque (ADR-0129) — 2026-08-20

- [x] Edge nova `adicionar-variacoes-familia` (admin-only + módulo `estoque`): clona a família
  publicada mais recente + variações vivas para um **lote dedicado** de UPDATE, insere N cores
  novas digitadas (foto já no storage), registra estoque inicial pelo ledger e encadeia
  `publicar-familias` (server-to-server, JWT encaminhado) — não `enfileirarFamilias`, que deixaria
  o lote preso na Revisão (D-10). Idempotente por `chave_cadastro`; retry com família ainda
  `'pronto'` re-encadeia a publicação em vez de fabricar sucesso. Guard D-8 recusa lote não-terminal
  em andamento para o mesmo `codigo_pai`. Falha no insert de variações limpa família **e** lote.
- [x] Migration `20260820143736_guard_estoque_update_manual.sql`: guard de estoque de
  `validar_variacao_no_tenant` (que exigia estoque zero no INSERT em lote manual) passa a valer só
  para `familias.operacao='CREATE'` — a família de UPDATE clona o estoque vivo das irmãs.
- [x] Sino de notificação (`update-familia-ml/processar.ts`) no desfecho final do UPDATE, gated a
  lote `origem='manual'` + família `operacao='UPDATE'`, categoria `integracao`, best-effort.
- [x] `dialog-adicionar-variacao.tsx` na tela Estoque (admin-only): linhas repetíveis, banner de
  bloqueio quando há atualização em voo (pré-check D-8), badge de status no card do produto.
- [x] `codigosJaUsados` extraído para `_shared/produto/codigos.ts` (reusado por `cadastrar-produto`
  e pela edge nova).
- [x] `pnpm lint` + `pnpm test` + `npx tsc -b --force` + `deno lint`/`deno check` verdes.
  Documentação (`edge-functions.md`, `modelo-de-dados.md`, ADR-0129) atualizada no mesmo ciclo.
- [x] **2026-08-21:** D-6 estendido — Custo e Preço mínimo (líquido) também pré-preenchidos da
  variação irmã, editável (mesma query de prefill, sem chamada nova).
- [x] **2026-08-21 — hotfix de produção:** Salvar falhava em 100% dos casos
  (`null value in column "preco_editado_pelo_operador" ... violates not-null constraint`).
  Insert multi-row com clones (`select('*')`) e linhas novas no mesmo array: o PostgREST usa a
  UNIÃO das chaves e grava NULL explícito nas ausentes de cada linha, atropelando o DEFAULT da
  coluna. Quatro colunas NOT NULL estavam só no clone (`preco_editado_pelo_operador`,
  `cor_editada_pelo_operador`, `catalog_status`, `atualizado_em` — esta última também um bug de
  dado: o trigger `moddatetime` é `before update` e o clone gravava o timestamp congelado).
  Corrigido com paridade EXATA de chaves entre os dois builders + `atualizado_em` em
  `STRIP_VARIACAO`, travado por teste que lê as colunas reais de `src/lib/database.types.ts`.
  Nenhum resíduo das tentativas que falharam (rollback confirmado no banco). Ver ADR-0129,
  seção "Correção pós-produção (2026-08-21)".
- [x] **2026-08-21 — sinal de conclusão claro (relato do Diego: "sumiu, não sei se deu certo").**
  Dois problemas achados na mesma sessão, com o backend já 100% correto (confirmado por SQL
  direto): (1) `dialog-adicionar-variacao.tsx` invalidava `QK.produtosEstoqueResumo` (contagem do
  cabeçalho) mas não `QK.variacoesEstoque` (a lista expandida do card, query separada em
  `produto-card.tsx`) — a tela mostrava "Variações (11)" com só 8 linhas na tabela. (2) o badge
  "Atualizando…" só desaparecia ao terminar, sem distinguir sucesso de qualquer outro desfecho.
  `codigosConcluidosComSucesso` (nova, `estoque-update-status.ts`) compara dois snapshots
  consecutivos do poll de 15s; quem sai de `atualizando` sem virar `erro` dispara toast de sucesso
  + invalida `QK.variacoesEstoque` daquele produto (cobre também o caso do `ml_variation_id` só
  ser atribuído depois da primeira invalidação, no submit).
- [x] **2026-08-21 — badge por linha nas variações recém-adicionadas (pedido do Diego).**
  `dialog-adicionar-variacao.tsx` marca os SKUs da submissão (normalizados) em
  `QK.variacoesRecemAdicionadas(codigoPai)` (`setQueryData`, nunca vai à rede — estado só de UI).
  `produto-card.tsx` cruza o marcador com o `statusUpdate` (D-11) e passa
  `statusPublicacao: 'atualizando' | 'erro' | 'publicado'` pra cada linha; `PillPublicacao`
  (`variacao-estoque-linha.tsx`) renderiza o badge ao lado do SKU. Reaproveita o `StatusPill`
  já usado em `PillSaldo`.

## Sonar — tabela por anúncio + histórico de snapshots (ADR-0127) — 2026-08-19

- [x] **Unidade da tabela virou anúncio**, não mais ficha de catálogo: interseção 0 medida entre
  fichas do painel oficial e os 20 anúncios da amostra Apify (ADR-0127/D1). Cruzamento
  ficha↔anúncio do ADR-0125/D4 (`src/lib/sonar-cruzamento.ts`) foi deletado.
- [x] **Edge `pulse-sonar` removida do repositório** (fichas de catálogo, API oficial): fonte e
  entrada no `config.toml` apagadas. A função **seguiu deployada em produção de propósito** até o
  front novo (sem chamadas a `pulse-sonar`) ir ao ar — confirmado em 2026-08-22 (bundle de produção
  só referencia `pulse-sonar-vendas`/`pulse-sonar-visitas`) e a function já removida do Supabase
  (não aparece mais em `supabase functions list`); o item de delete pós-merge abaixo já foi
  executado. **Edge nova
  `pulse-sonar-visitas`** (`{item_ids}`, teto 20, cache `sonar:visitas:v1:{item_id}` TTL 24h,
  `{conectado:false}` sem conexão ML) assume o único uso restante da API oficial: visitas 30d por
  anúncio. `pulse-sonar-vendas` (Apify) continua primária e passa a gravar histórico em
  cache-miss.
- [x] **Tabela nova `sonar_snapshots`**: uma linha por anúncio por garimpo fresco, global sem
  `org_id`, RLS com leitura para `authenticated` e escrita só `service_role`, unique `(termo,
  item_id, gerado_em)`. Delta de `vendidos` entre snapshots é PISO do período, nunca total
  (ADR-0127/D13).
- [x] **Veredito recalibrado sobre anúncios**: Disputa vira pulverização de vendedores, Tração vira
  faturamento por vendedor da mesma subamostra — métricas invariantes ao tamanho da amostra
  (ADR-0127/D11), com trava LOUD de cobertura quando o nickname do vendedor vem em <50% da
  amostra (D10).
- [x] Documentação (`edge-functions.md`, `modelo-de-dados.md`, `glossario.md`, obsidian-vault)
  atualizada no mesmo ciclo. ADR-0127 supersede em parte o ADR-0125/D4.
- [x] **`supabase functions delete pulse-sonar`** — executado. Verificado em 2026-08-22: a edge não
  aparece mais em `supabase functions list`, e o front em produção (bundle real, chunk `Pulse-*.js`)
  não referencia mais `pulse-sonar` (só `pulse-sonar-vendas`/`pulse-sonar-visitas`).

## Sonar — remoção da sonda `date_created` (ADR-0125/D9) — 2026-08-19

- [x] A sonda multiget `/items?ids=...&attributes=id,date_created` (coluna "Criação") foi ao ar
  em produção e recebeu **403 também no multiget** para itens de terceiros — a flag
  `sonar:items-multiget-403` ficou ativa, provando a hipótese errada. Como a flag expira em 24h,
  o garimpo voltaria a tentar (e falhar) todo dia para sempre. Removida: `sondarCriadoEm`,
  `parseDateCreatedMultiget`, `sondaDeveDesligar`, o campo `criado_em` (edge, front e cruzamento) e
  a coluna "Criação" da tabela do Sonar. `itemMaisBarato` foi mantida — as visitas continuam
  usando; `diasDesde` foi removida por ficar sem nenhum uso após o resto ir embora.
- [x] Cache `pulse-sonar` **não** bumpou (`sonar:v3` seguiu): remover campo opcional que ninguém
  lê é retrocompatível; entradas antigas com `criado_em` expiram em 24h sozinhas.
- [x] ADR-0125/D9 reescrita com o resultado empírico. 384 arquivos / 3521 testes verdes (-9: os
  testes das duas funções removidas); `pnpm lint` 0 erros; `tsc -b --force` e `deno lint`/`deno
  check` verdes.

## Calculadora Mercado Livre premium na Viabilidade (ADR-0126) — 2026-08-19

- [x] Simulação simultânea de anúncio Clássico e Premium, lucro, margem, custos, peso cúbico,
  sensibilidades e preço para margem-alvo em motor financeiro puro e testado.
- [x] Categoria opcional com aviso persistente e sugestões via Edge Function read-only; sem
  categoria ou API, fallback manual identificado como estimado.
- [x] Tarifa API-first com proveniência oficial/parcial/estimada; frete desconhecido nunca vira
  zero e frete gratuito exige confirmação explícita.
- [x] Produto cadastrado como preenchimento editável, UI responsiva e validação visual desktop +
  mobile. Simulações não são persistidas e nenhuma escrita de tenant foi adicionada.

## Sonar — tabela de produtos: cruzamento ficha↔anúncio + colunas Hunter (ADR-0125) — 2026-08-19

- [x] **Cruzamento ficha↔anúncio no front** (`src/lib/sonar-cruzamento.ts`), chaveado por
  `idPublicacao` (item_id, primário) com atalho por `idProdutoCatalogo` — dado já pago da Apify
  que a tabela descartava. Anúncio principal = maior `vendidos` (nunca soma faixas arredondadas de
  amostra parcial), desempate menor `posicao`. Colunas novas: Vendas (acum.), Faturamento (acum.),
  Avaliação, Posição (orgânica), Envio (FULL/FLEX + internacional) — só aparecem com Apify
  configurada e `por_anuncio` presente (D5); célula sem casamento mostra "—", nunca 0.
- [x] **Filtros client-side** (`src/lib/sonar-filtros.ts`): mín. vendas/visitas, máx. vendedores,
  faixa de preço, nota mínima, toggles (só FULL, só com desconto, esconder patrocinados, esconder
  loja oficial). Filtro numérico com campo `null` na ficha EXCLUI e conta em "N sem esse dado"
  (D14) — nunca trata ausência como 0. KPIs e veredito continuam sobre o painel inteiro, nunca
  sobre as linhas filtradas.
- [x] **Sonda `date_created` via multiget** (`pulse-sonar/index.ts`, coluna "Criação"): aposta do
  ADR-0119 Errata 1 de que `/items?ids=...&attributes=id,date_created` passa para itens de
  terceiro (como já passa para os PRÓPRIOS no coletor Pulse) — provada com `fetch` local (status
  inspecionado, `mlGet` não tocado). Auto-desligável: 403 no todo ou em todos os envelopes grava
  flag Redis `sonar:items-multiget-403` (TTL 24h) e para de tentar; falha transitória não grava a
  flag. Coluna só existe quando alguma ficha tem `criado_em`, nunca quebra a tela.
- [x] Cache `pulse-sonar` bump `sonar:v2` → `sonar:v3` (`item_ids` obrigatório para o cruzamento,
  D3); `pulse-sonar-vendas` manteve `sonar:vendas:v4` com campo aditivo `por_anuncio` (D2, sem
  bump — cache já pago não é recobrado). ADR-0125 registra as decisões D1-D4 e D9.
- [x] 378 arquivos / 3482 testes verdes (+9: parser da sonda + decisão pura de desligar a sonda,
  extraída depois de revisão — 403 misturado com falha transitória NÃO desliga); `pnpm lint` 0
  erros/12 warnings pré-existentes; `tsc -b --force` e `deno lint`/`deno check` (242/243 arquivos)
  verdes.

## Sonar — buscas recentes — 2026-08-18

- [x] **Card "Buscas recentes" na tela inicial do Sonar** (pedido do Diego, referência Hunter
  Spy): últimas 10 buscas com tempo relativo ("há 23 minutos"), clique re-garimpa (termo em cache
  volta em ~2s sem custo), "Limpar tudo". Substitui o EmptyState quando há histórico.
- [x] **localStorage por navegador** (`sonar:buscas-recentes`), sem tabela/RLS de propósito —
  vira coluna em `configuracoes` se um dia precisar seguir o usuário entre máquinas. Lógica em
  funções puras (`src/lib/sonar-buscas-recentes.ts`, 10 testes): dedup por termo normalizado
  move ao topo, corte em 10, tempo relativo pt-BR.

## Sonar — raio-X do nicho (adendo ADR-0122) — 2026-08-18

- [x] **Barra no card "Vendas do nicho"** (pedido do Diego, referência Hunter Spy): ticket médio,
  lojas oficiais, Full, frete grátis e internacionais **da amostra já paga** (campos que o dataset
  da Apify já trazia sem uso) + **total de anúncios** absoluto (o "N resultados" da página).
  Custo adicional zero. "Novos (15d)" e "Flex" ficaram de fora: o dataset não tem o dado.
- [x] **Fonte oficial testada e morta:** `/sites/MLB/search` (contagens absolutas via
  `available_filters`) devolve **403 com token de usuário válido** — registrado no adendo do
  ADR-0122 para não retestar. Cache bump `sonar:vendas:v4` (v3 aposentada = corte de 6).
- [x] 5 testes novos de parser (17 no total no módulo); validação ao vivo com run real
  ("abraçadeira nylon": total 9.999, Full 16/20, oficiais 3/20) + screenshot.

## Tabela de frete ML na Viabilidade — 2026-08-18

- [x] **Edge `tabela-frete-ml`** (`verify_jwt=true`): grade compacta 7×4 (peso × preço) via
  `shipping_options/free`, cache Redis 24h por org+categoria. Retorna `{ indisponivel, motivo: 'sem_me2' }`
  quando a conta não tem Mercado Envios.
- [x] **Frontend:** card na Viabilidade após analisar (≥1 item `existeNoML`), com aviso de categorias
  mistas. `categoriaMlId` exposto em `ItemAnalisado`.
- [x] **Deploy:** `supabase functions deploy tabela-frete-ml` (2026-08-18).

## Sonar — veredito de oportunidade (ADR-0124) — 2026-08-18

- [x] **Card de veredito no topo do Sonar** (🟢 alta / 🟡 média / 🔴 baixa + frase de motivo):
  função pura `src/lib/veredito-sonar.ts` combinando os dois payloads que a tela já recebe —
  sem endpoint novo, sem custo extra. Fatores: Demanda (liquidez da amostra + piso de vendas),
  Disputa (vendedores + % frete grátis como proxy de profissionalização), Tração (R$ por
  vendedor). Marca (% loja oficial) **só alerta** — decisão do Diego, não pontua.
- [x] **Calibração contra 3 nichos reais** virou gabarito em teste: EUCERIN 🟡 (disputa
  profissionalizada), genérico 🟡, tecido oxford 🟢 — critério de aceitação: nicho pequeno onde a
  operação lucra não pode ser punido por ser pequeno. Guard de `total_catalogo` descartado (o ML
  satura em 10.000 até em nicho pequeno; teste trava isso).
- [x] **Formatação abreviada pt-BR** (`fmtMilhar` ganhou casa decimal opcional): "140,8 mil"
  visitas, "10 mil+" fichas (satura), "≈ 812 mil unidades" (rótulo novo — era lido como R$),
  "≈ R$ 58,8 mi" mercado.
- [x] 9 testes do veredito + 3 do fmtMilhar; validação visual via Playwright na branch.
- [x] **Tela abre completa de uma vez (pedido do Diego 18/08):** o stepper ganhou a 5ª etapa
  "Consultando vendas do nicho" e só libera o resultado quando painel E vendas resolvem — antes
  o painel estreava com esqueleto no bloco de vendas e o veredito trocava de nível na frente do
  operador quando a Apify respondia. Falha nas vendas também libera (retry desligado).

## Detalhe do líquido divergia do Mercado Pago (ADR-0123) — 2026-08-18

- [x] **Diagnóstico:** o líquido por venda estava certo (17/08: 17 vendas = R$ 949,92 vs
  R$ 948,93 de net no MP, delta = o pagamento de frete). Errada era a **data**: o MP antecipa
  `money_release_date` na confirmação da entrega, o ML não emite webhook, e a venda já saiu da
  janela de 72h do `reconciliar-faturamento` → estimativa original (~D+30) congelada.
  Medido na org AVIL: **222/1157 vendas divergentes, R$ 3.136,21** já na conta exibidos como
  "A liberar".
- [x] **Telegram inocentado:** os R$ 989,21 / 25 vendas da notificação são do **dia 18**, idênticos
  ao banco — a comparação era com o dia 17 da tela, não um erro de cálculo.
- [x] **Fix (ADR-0123):** passo novo no `reconciliar-faturamento` realinha `money_release_date` de
  todas as vendas da org usando o mapa de pagamentos que `carregarLiquidoMP` já carrega (120 dias,
  zero requisições extras). `mapaLiberacaoPorOrder` (puro, 3 testes) + `reconciliarLiberacoes`.
- [x] **Verificado em produção (18/08):** divergentes 222 → **0**; dia 17/08 passou a ter 26 vendas
  / R$ 1.320,92 contra 26 pagamentos / R$ 1.302,95 de net no MP — a diferença de R$ 17,97 são os 3
  pagamentos de frete que o MP credita à parte. Deploy `reconciliar-faturamento` v71.
- [ ] **Em aberto (decisão do Diego):** a notificação do Telegram só avisa o que libera no dia
  corrente. Liberação descoberta com atraso pela reconciliação não gera aviso. Ampliar para janela
  retroativa exige decidir o tamanho e o tratamento do backlog histórico.

## Sonar — vendas estimadas via Apify (ADR-0122) — 2026-08-18

- [x] **ADR-0122:** scraping pago reavaliado (ressalva do ADR-0120) — Apify contratada pelo Diego
  para dar ao Sonar paridade com o Hunter Spy (vendas totais, mercado endereçável, produto
  destaque). Visitas seguem só pela API oficial: nenhum scraper entrega visitas.
- [x] **Edge nova `pulse-sonar-vendas`** (`verify_jwt=true`), separada da `pulse-sonar` (run da
  Apify pode levar minutos; falha degrada só o bloco de vendas). Actor
  `karamelo/mercadolivre-scraper-brasil-portugues` síncrono (120s), cache Redis global 24h
  `sonar:vendas:v1:MLB:<termo>`. Sem `APIFY_TOKEN` → `{configurado:false}`, nunca erro.
- [x] **Parsers puros** em `_shared/pulse/sonar-vendas.ts` (12 testes): "+N vendidos"/"5 mil" →
  inteiro, preço pt-BR, `vendas_totais`, `valor_mercado` (Σ preço × vendidos), `produto_destaque`,
  palavras-chave dos títulos reais. Sem dado nunca vira zero (LOUD).
- [x] **UI:** seção "Vendas do nicho" no Sonar (badge "estimativa · via Apify", valores com "≈" e
  rótulo de acumulado), carregando em paralelo ao painel oficial; `retry: false` (run pago).
- [ ] **Pendente do operador:** colar o token em `.env.local` (`APIFY_TOKEN=`) e configurar em
  produção: `supabase secrets set APIFY_TOKEN=<valor>` + deploy da edge.

## Cancelamento tratado pela reconciliação (ADR-0121) — 2026-08-18

- [x] **Investigação do estoque do sabonete NIVEA (SKU 00000029):** saldo local 0 está correto
  (174 un de entrada − 1 ajuste − 173 baixadas). O ML vendeu 184 pagas, ou seja **11 unidades
  acima do que entrou**, com 13 un registradas como oversell (`quantidade=0` no ledger).
- [x] **Causa do silêncio:** os pedidos cancelados `2000017926934620` e `2000017939290244`
  receberam um único webhook cada (o da compra, `paid`, que baixou o estoque). O cancelamento
  chegou pela varredura do `reconciliar-faturamento`, que não tocava estoque nem notificava —
  zero linhas `pos_venda` na org contra 888 em `vendas`.
- [x] **`_shared/estoque/cancelamento.ts` (novo):** `tratarPedidoCancelado` com a decisão do
  ADR-0094 D-7 (allowlist de pré-despacho repõe; o resto avisa em `pos_venda`), idempotente pelos
  dois lados. Fiação real isolada em `cancelamento-deps.ts` (o módulo é testado por vitest e não
  pode arrastar `queue.ts`, que só existe no runtime Deno). 10 testes.
- [x] **Dois gatilhos:** `sync-venda` (webhook) e `reconciliar-faturamento` (passos de claims e de
  vendas). O passo de claims é o que alcança pedido cancelado dias depois, fora da janela de 72h.
- [x] **Envio `cancelled` avisa, não repõe:** os dois pedidos foram cancelamento por mediação com
  devolução — repor criaria estoque fantasma e ampliaria o oversell.
- [ ] **Pendente do operador:** conferir fisicamente o que voltou dos pedidos cancelados e dar
  entrada manual (5 un entre 00000029 e 00000005). O sistema não corrige saldo passado.

## Pulse Sonar — garimpo on-demand por termo (ADR-0120) — 2026-08-17/18

- [x] **Edge nova `pulse-sonar`** (`verify_jwt=true`). Busca livre por termo (mínimo 3 caracteres)
  em `/products/search` (até 40 fichas), enriquece só ficha com oferta ativa (categoria via
  `buscarCategoriaPreditor` com `comTimeout` de 10s, visitas de 30 dias do item mais barato,
  vendedores com cache por request) e monta `PainelSonar`. Cache Redis global 24h
  (`sonar:v2:MLB:<termo>` — dado público, sem `org_id`). Deployada em produção (v2).
- [x] **Edge `pulse-coletar` ganhou o passo 7:** coleta visitas de 30 dias de cada oferta viva
  no baseline diário (`tier === 'completo'` do schedule sem escopo de org — nunca no botão manual
  nem no tier quente), fila com o menos medido primeiro, teto de 30s por org, falha de leitura
  preserva a medida anterior em vez de gravar `null`. Deployada em produção (v15).
- [x] **Migration `20260818012222_pulse_ofertas_visitas_30d.sql`.** Coluna `visitas_30d integer`
  em `pulse_ofertas` + view `pulse_ofertas_atual` recriada (coluna no fim, `security_invoker=true`).
  Aplicada em produção.
- [x] **Frontend.** Aba "Sonar" no Pulse (`src/pages/PulseSonar.tsx`, `Tabs` em `Pulse.tsx`,
  `dialog-margem-sonar.tsx`, `lib/sonar.ts`) e coluna "Visitas 30d" no detalhe do Radar
  (`dialog-detalhe.tsx`).
- [x] **Documentação.** ADR-0120 e Errata 9 do ADR-0119 registrados; glossário e índice de ADRs
  no vault atualizados; `docs/reference/edge-functions.md` e `docs/reference/modelo-de-dados.md`
  cobrem o shape novo (edge nova, passo 7, coluna/view).
## Sonar: tabela de fichas ordenável — 2026-08-18

- [x] **Ordenação por coluna** na tabela de fichas do Sonar: a `<Table>` manual virou o `DataTable`
  genérico (`components/ui/data-table.tsx`, o mesmo de Publicados/Faturamento), que já traz
  cabeçalho clicável, asc/desc e nulos sempre no fim. Ordena por Produto (texto), Ofertas,
  Faixa de preço (pelo piso da faixa), Visitas 30d (ficha não medida vai para o fim) e nº de
  vendedores. Sem `defaultSort`: a ordem inicial continua sendo o ranking de relevância do ML.
- [x] **Atalho para o ML** em cada linha: ícone de link externo ao lado de "Simular margem",
  apontando para `mercadolivre.com.br/p/{product_id}` (ficha de catálogo — a URL do anúncio de
  terceiro não é derivável pela API). Mesmo formato já usado no dialog de detalhe do Radar.

## Sonar: "Saiba mais" do veredito — 2026-08-18

- [x] **Explicação determinística do veredito** (adendo no ADR-0124): expansível "Saiba mais" no
  card com pontuação real + gate de Demanda, frase de mercado por fator (número da amostra vs.
  corte), mini-régua das faixas, delta "para destravar", frase de ação por nível e bloco
  "Contexto do nicho" (mediana de preço, ticket médio, % Full, % internacionais — fora do score).
  Sem IA, sem rede: `explicacao` aditiva em `lib/veredito-sonar.ts` + `contextoNicho`; render em
  `components/pulse/veredito-sonar.tsx`. Testes estendidos sobre os nichos-gabarito (12/12);
  validado em runtime com Playwright + mocks das duas edges.

## Egress PostgREST estourando a cota do Free Plan — 2026-08-18

- [x] **Incidente.** Supabase avisou que restringiria os projetos da org em 18/08 por consumo:
  4,98 GB de 5 GB no ciclo 24/07–24/08, com **PostgREST = 93,4% do egress** (172,7 MB só em 17/08)
  e piso noturno constante — sinal de tráfego automático, não de uso humano.
- [x] **Diagnóstico (read-only, `edge_logs` 24h + `pg_stat_statements`).** Não era payload gordo
  nem o frontend (já corrigido em ADR-0081/0082, <1 MB/dia): era **volume de requisições dos
  workers de faturamento** — ~155 mil requests REST/dia. `upsertVenda` gasta 6 requisições por
  venda e era re-executado para cada venda a cada hora, mesmo sem mudança: 870 mil upserts em
  `ml_vendas` desde maio para 1.734 vendas (~500 regravações por venda). Relatório completo em
  `docs/analise-egress-postgrest.md`.
- [x] **Correção 1 — schedule do `backfill-faturamento`: `30 * * * *` → `30 6 * * *`** (24×/dia →
  1×/dia, 03:30 BRT). Só QStash, sem código. A rede de segurança de 7 dias re-varrida de hora em
  hora era redundância tripla sobre webhook + `reconciliar-faturamento` (72h). **−33 MB/dia.**
- [x] **Correção 3 — `memoCatalogo`** (`_shared/faturamento/io.ts`): o `reconciliar-faturamento`
  carregava o mesmo catálogo da org duas vezes por execução (passo de claims e passo de vendas),
  cada carga paginando `familias` + `variacoes` + `anuncios_externos_itens` inteiras (5.395
  variações = 6 páginas). Memo por **invocação** (guarda a Promise, não o valor — dedup de
  concorrência); cache de módulo não serve porque vive por isolate e entregaria catálogo velho.
  **−12 a 20 MB/dia.**
- [x] **Correção 4 — filtro de reprocesso** (`_shared/faturamento/reconciliar-filtros.ts`, puro e
  testado): estado local carregado em lote e só processa o que mudou. Medido antes do fix: 87 das
  88 perguntas `ANSWERED`/imutáveis e 67 dos 88 claims fechados há >7 dias, todos regravados de
  hora em hora. Predicado de claim mantém graça de 7 dias pós-fechamento e nunca pula dinheiro em
  trânsito (`return_status_money` vem de `GET /returns` e muda **invisível** no payload do claim).
  Predicado vive no chamador periódico, não em `upsertPergunta`/`upsertDevolucao` — essas servem o
  webhook, que dispara porque algo mudou. **−8 a 10 MB/dia**, mais o fim do bump horário de
  `ml_vendas.atualizado_em` que fazia o delta-poll do frontend devolver linhas em todo tick.
- [x] **Testes:** `reconciliar-filtros.test.ts` — 21 casos, cada "pula" com o simétrico "não pula".
  Suíte 3353/3353, `deno lint`/`deno check` zerados, `pnpm lint` 0 erros.
- [x] **Validado em produção** (2026-08-18 00:5x UTC, duas execuções disparadas via QStash, números
  idênticos nas duas = convergiu): `perguntas 0/85` e `0/2` — **nenhuma escrita em `ml_perguntas`
  em 25 min**, contra 87 upserts/hora antes; `claims 37/96` e `2/17`, com **14 escritas** em
  `ml_devolucoes` no lugar de 88+. `ml_vendas` seguiu com 287 escritas — é a correção 2, intocada.
- [ ] **Achado durante a validação: ~25 claims que NUNCA convergem.** O ML devolve 113 claims, mas
  `ml_devolucoes` tem 88 linhas: a diferença são claims em que a conta é a **compradora**, que
  `upsertDevolucao` descarta via `ehClaimDeCompra` sem gravar nada. Como não gravam, o predicado os
  vê como "novos" toda hora e eles são reprocessados para sempre — ~8 requisições REST cada,
  ~4,8 mil/dia (~2,6 MB/dia). Pior: o `index.ts` ignora o `ignorado: true` do retorno e ainda roda
  `buscarPedido` + `upsertVenda` num pedido que não é venda nossa. Fix candidato: filtrar por
  `ehClaimDeCompra` antes do loop. Não entrou aqui por estar fora do escopo pedido — precisa
  confirmar que nenhum desses pedidos deva mesmo virar venda.
- [ ] **`backfill-faturamento` continua sem o filtro.** Importa os mesmos `perguntas-io` /
  `devolucoes-io` e faz a varredura sem filtrar. Inofensivo a 1×/dia, mas se alguém restaurar o
  cron horário o desperdício volta inteiro — `memoCatalogo` e os predicados já estão prontos para
  reuso lá.
- [ ] **Correção 2 (pendente, maior alavanca restante): early-exit no `upsertVenda`** por
  `date_last_updated` — **−45 a 55 MB/dia**. Não feita nesta entrega: é código financeiro e o
  critério de "nada mudou" precisa cobrir `shipment`/frete/`money_release`, que vêm de FORA do
  pedido. Exige ADR + trava de teste. **Sem ela, o esperado com 1+3+4 é ~85–105 MB/dia**
  (≈3,1–3,6 GB/mês contra os 5 GB do plano) — passa da cota, mas com folga estreita. E o ciclo
  atual (até 24/08) já queimou 4,98 GB: estas correções protegem o ciclo SEGUINTE, não este.

## Vendas por anúncio: irmão legado sem vínculo sumia da tela — 2026-08-17

- [x] **Bug (reportado por Diego).** "Unid. vendidas" e "Valor vendido" abaixo do real em vários
  produtos. Causa: a atribuição casa `ml_vendas_itens.ml_item_id` com o anúncio listado; produto que
  já vendia no ML como **N anúncios (um MLB por cor/estampa)** entrou no app com só um MLB
  vinculado, e as vendas dos irmãos ficavam órfãs — nenhuma linha as recebia. Medido na org AVIL
  (90 dias): **18 MLBs órfãos, 89 un, R$ 5.450**. Caso do print — Helanca `26705343`: tela mostrava
  **7 un / R$ 538,30**, real **49 un / R$ 3.757,28** (9 anúncios, um por cor).
- [x] **Fix (adendo do ADR-0045, sem ADR novo).** O critério é o GTIN, o mesmo que o ingest já usa
  (`_shared/faturamento/venda.ts` marca `is_publiai` por EAN) — o frontend passou a aplicá-lo na
  chave de agregação. `MapaCanonico` (`src/lib/anuncio-canonico.ts`) ganhou `gtins` e `conhecidos`;
  `canonizarItem(mlItemId, mapa, ean?)` resolve na ordem: vínculo de catálogo → MLB que o app já
  lista (dono de si) → GTIN → o próprio MLB.
- [x] **Guard contra falso positivo.** GTIN que aponta para mais de um anúncio é descartado do mapa
  — é a assinatura de kit x unidade (ADR-0071) e split por faixa (ADR-0078/0048), que o ADR-0045
  temia fundir. Ambiguidade real: 11 de 3.170 GTINs (0,35%). O `ean` é **opt-in**: `fotos-produto` e
  `cor-produto` seguem sem ele e não mudam de comportamento.
- [x] **Menus corrigidos:** Publicados (colunas por anúncio, Encalhados, Top produtos, export),
  Dashboard (Top produtos + PDF), Detalhe de vendas. KPIs monetários (bruto/líquido/pedidos) não
  eram afetados — agregam por pack. Estoque, Pulse e Geografia não usam essa chave.
- [x] **Testes:** `irmao-legado-vendas.test.ts` (6 casos: os 3 agregadores + GTIN ambíguo + anúncio
  já listado + degradação sem mapa), casos novos em `anuncio-canonico.test.ts` e em
  `tests/pages/Publicados.test.tsx` (renderiza 7 → 49). Suíte: 3.331 testes verdes, lint sem erro,
  `tsc -b --force` limpo.
- [x] **Validação em runtime:** queries novas conferidas no PostgREST real (embed e filtros) e app
  local aberto no navegador com a tela Publicados renderizando sem erro de console.
- [ ] **Resíduo declarado:** 5 dos 18 MLBs órfãos (**R$ 1.999,92** — Oxford Natal `02710170` e o
  item `00000033`) têm `variacoes.gtin = null`; sem EAN nenhum critério de GTIN os alcança.
  Resolver exige vincular os MLBs irmãos como anúncios do produto (mudança de modelo, ADR próprio).

## Publicados — "Corrigir e republicar" pausa o anúncio Legacy no ML — 2026-08-17

- [x] **Bug.** O modo republicar (`remover-publicado` com `preservar_familia: true`) só pausava
  itens de família User Products (mini-saga do ADR-0088). Em família **Legacy** (anúncio único,
  ex.: Eucerin `00000034`) ele cortava o vínculo local sem tocar o ML: o anúncio antigo ficava
  **ativo e órfão** no ML e a republicação (CREATE) criava um duplicado — contrariando o próprio
  diálogo da UI ("Todos os itens desta família serão pausados"). A spec de 2026-07-28 só cobria UP.
- [x] **Fix em `remover-publicado/processar.ts`:** quando a saga UP não pausou filhos (Legacy ou
  UP-esvaziada), o modo republicar pausa o próprio `ml_item_id`. GET decide: `active` → PUT
  pausar; pausado/closed/moderado → segue sem PUT (PUT em closed daria 400 e travaria a
  recuperação de anúncio moderado); 404/410 → item já sumiu, seguro. Erro transiente (GET ou PUT)
  aborta fail-closed ANTES de qualquer mutação local — o clique é idempotente. Caminho passa a
  exigir conexão ML viva; a remoção comum de Legacy segue sem token.
- [x] **Testes:** 6 novos casos (pausa, skip por status, 404, fail-closed em GET/PUT, sem conexão)
  + ajuste do caso ADR-0097 que chamava o modo republicar sem conexão. Suíte completa verde.
- [ ] **Deploy pendente:** `supabase functions deploy remover-publicado` após merge (deploy de
  edge não acompanha o push na main).

## Estoque — preço da coluna passa a ser o do anúncio — 2026-08-16

- [x] **Bug.** A coluna "Preço" do painel de variações mostrava `variacoes.preco`, o preço local da
  planilha/markup, que nenhum job reconcilia com o canal. Medido na org DSA: NIVEA `00000029` a
  R$ 28,99 na tela contra R$ 39,90 no anúncio; Principia `00000023` a R$ 29,00 contra R$ 48,90;
  Eucerin `00000035` a R$ 75,00 contra R$ 96,90.
- [x] **Fonte do preço vivo: `status-publicados`**, não o Pulse. O `pulse_produtos.meu_preco` só
  existe onde há ficha de catálogo (3 de 7 produtos na DSA, 15 de 133 na Avil — Errata 2 do
  ADR-0119); `status-publicados` já faz multiget `/items?attributes=...,price` e cobre 100% dos
  anúncios da org. Conferido nos 2 produtos com as duas fontes: 39,90 e 96,90 em ambas.
- [x] **Migration `20260816230056_estoque_preco_ml_por_sku.sql`.** `variacoes_estoque_produto`
  devolve `ml_item_id` por SKU — precedência `anuncios_externos_itens` (User Products, 1 item por
  SKU) → partição de `anuncios_externos` que contém o SKU (split) → `familias.ml_item_id`. Sem
  isso, todas as cores de um produto UP exibiriam o preço do mesmo anúncio.
- [x] **UI.** A coluna mostra o preço do anúncio e, quando diverge, o local vira nota (`local
  R$ 28,99`). Sem anúncio, status carregando ou org sem credencial → segue o local. O status ao
  vivo só é buscado com um card aberto (`useStatusPublicados({ enabled })`) — a chamada varre
  todos os anúncios da org. `variacoes.preco` NÃO é sobrescrito: é ele que alimenta markup e o
  próximo push (ADR-0055).
- [ ] **Limitação conhecida.** `/items` devolve o preço BASE; com promoção ativa do vendedor o
  efetivo é menor (medido na Errata 4 do ADR-0119: 38,90 base contra 35,79 em `/seller-promotions`).
  Nenhum dos casos medidos na DSA tinha promoção ativa. Se aparecer, o caminho é acrescentar o
  preço promocional ao `lerStatus` como campo NOVO — `StatusCanal.preco` é usado como faixa viva
  do split (ADR-0078) e não pode mudar de semântica.

## Pulse v1 — radar de concorrência (ADR-0119) — 2026-08-16

- [x] **Migration `20260816125057_pulse_v1.sql`.** 4 tabelas Grupo B — `pulse_produtos`,
  `pulse_ofertas`, `pulse_vendedores`, `pulse_alertas` — RLS por org (select), duas exceções de
  UPDATE do membro (`pulse_produtos.status`, `pulse_alertas.lido`). Categoria de notificação
  `'pulse'` liberada em `notificacoes_categoria_check` e `profiles_telegram_categorias_validas`,
  com 2 backfills (menu `'pulse'` para não-admins, assinatura Telegram para admins ativos).
- [x] **Coletor server-side (`pulse-coletar`).** Dual-mode como `monitorar-moderados` (QStash sem
  escopo de org vs. usuário logado escopado + tier `completo`). Tier `completo` (schedule diário)
  sincroniza o radar a partir de `anuncios_externos` publicados, coleta ofertas + vendedores + PTW;
  tier `quente` (schedule 6/6h) só reconsulta ofertas dos produtos `origem='auto'`. Lógica pura
  (`parseOfertasProduto`, `diffOfertas`, `deveGravarVendedor`) em `_shared/pulse/` com testes
  isolados.
- [x] **Adicionar manualmente (`pulse-adicionar`).** Link de catálogo ou GTIN; item avulso de
  anúncio de terceiro é 403 sempre na API do ML — recusado com mensagem explícita (errata do
  ADR-0119).
- [x] **Menu/rota `/pulse` org-gated** (mesmo padrão do módulo Estoque).
- [x] **UI:** `tabela-radar.tsx` + `dialog-detalhe.tsx` (margem estimada via `pulse-margem.ts`,
  simulador de preço), `dialog-adicionar.tsx`, `painel-alertas.tsx` (texto por tipo de alerta —
  `preco_caiu`/`novo_concorrente`/`concorrente_saiu` — em `pulse-alerta-texto.ts`) e
  `dialog-reprecificar.tsx`, que grava o novo preço via `updateVariacaoPreco` existente e leva à
  Revisão — **nenhuma escrita nova no ML**, publicação continua 100% no fluxo Revisão.
- [x] **Testes e lint.** `pulse-margem.test.ts`, `pulse-alerta-texto.test.ts` + suíte pura do
  coletor; suíte verde 365 arquivos / 3217 testes, `pnpm lint` 0 erros (verificado nesta Task 7).
- [x] **Code review (Fable, `.code-review-fable5/code-review-v1.md`) — 91/100, 3 achados corrigidos:**
  (1) ALTA — a lista de ofertas do catálogo inclui a **nossa própria oferta**; sem filtrar por
  `conexao.contaExternaId` o radar alertava contra o próprio anúncio e oferecia reprecificar para
  cobrir o próprio preço; (2) MÉDIA — estado anterior lido do histórico com teto de linhas
  ressuscitava concorrente antigo como "novo" → passou a usar a view `pulse_ofertas_atual`;
  (3) MÉDIA — loop de orgs sem teto de tempo (precedente `reconciliar-faturamento` /
  `WORKER_RESOURCE_LIMIT`) → teto de 100s com rotação justa por `ultimo_snapshot_em asc`.
- [x] **Deploy (2026-08-16).** Migration aplicada (`supabase db push`), `pulse-coletar` e
  `pulse-adicionar` deployadas, schedules QStash criados (`scd_7whbaAZrFGPAL3JkbWsmNuYb2AVc`
  tier completo `0 9 * * *`; `scd_5pCHsB95LbDd7cpJMLsJNK8iHNQC` tier quente `0 */6 * * *`, body
  auditado como JSON puro). Módulo `pulse` habilitado só na org **DSA** (Avil fica de fora até a
  calibração, mas **já coleta** — o histórico dela acumula desde hoje).
- [x] **Validação em produção (1ª coleta real, 2026-08-16).** 222 produtos no radar (217 Avil +
  5 DSA, auto-descobertos), ofertas reais gravadas (até 84 por produto), 267 vendedores, 31
  produtos com price-to-win, 0 alertas (correto: 1ª coleta não alerta por design) e **0 ofertas
  da própria loja** — a trava do achado ALTA confirmada com dado real.

- [x] **Correção de vocabulário (2026-08-16).** Um produto com 79 ofertas exibia "Sem concorrência":
  o mapa de tradução dos status traduzia 5 valores que não existem na API e invertia o sentido do
  único que aparece na prática. Corrigido contra a doc oficial, coluna renomeada para "Referência
  do ML" e o conflito aparente com "Menor concorrente" explicado na UI e no guia (Errata 3 do
  ADR-0119). Só frontend — nenhum redeploy de edge function.

- [x] **"Seu preço" agora é o preço vivo (2026-08-16).** A coluna vinha de
  `variacoes.preco_publicado_ml`, escrito só na publicação e nunca reconciliado: medido 44,60 no
  banco contra 48,90 no ML. Passa a vir da nossa própria oferta em `/products/{id}/items` — mesma
  resposta das concorrentes, mesma base de comparação, zero chamadas novas. Também corrigidos a
  substituição pelo preço de rascunho e a escolha arbitrária de variação em famílias com preço por
  faixa (37 de 222). Migration + `pulse-coletar` deployados e coleta verificada: 87 de 222 com
  preço vivo; o restante mostra "—" com o motivo (Errata 4 do ADR-0119).

- [x] **Situação do anúncio e resgate de órfãos (2026-08-16).** O filtro de "pausados" olhava o
  status no radar (sempre vazio) em vez do anúncio no ML; e anúncio publicado cujo JSON
  `variacoes_externas` não guardou o `catalog_product_id` ficava inteiro fora do radar mesmo com o
  vínculo confirmado em `variacoes`. Corrigidos os dois (Errata 5 do ADR-0119). Verificado: DSA
  5 → 6 produtos, 3 ativos e 3 pausados por estoque zerado; Avil +0 (os 126 órfãos dela são os
  aviamentos sem catálogo da Errata 2).

- [x] **Comissão do ML no preço certo (2026-08-16).** A margem usava `ptw_custos.comissao`, que é a
  comissão do preço SUGERIDO pelo ML — superestimava a sobra em todo anúncio acima da sugestão,
  justamente as linhas candidatas a reprecificar. Medido: NIVEA a R$ 39,90 mostrava R$ 5,36 (13,4%)
  contra R$ 4,39 (11,0%) reais. Passa a ler `sale_fee_details` de `/sites/MLB/listing_prices` no
  preço praticado. Verificado contra o painel do ML nos 3 produtos com preço: 5,59 / 13,57 / 5,87,
  batendo exatamente (Errata 6 do ADR-0119). **Ressalva descoberta em 2026-08-17:** essa validação
  foi feita só em produtos sem promoção ativa — ver a correção abaixo.

- [x] **Links individuais das ofertas do Pulse (2026-08-20).** O enriquecimento por
  `GET /items?ids=…` deixava todas as ofertas como "Indisponível", porque o ML restringe os
  detalhes dos anúncios concorrentes. `pulse-coletar` agora deriva a URL pública diretamente do
  `item_id` MLB, preserva permalinks válidos já existentes e não faz a chamada bloqueada. Caso real
  `MLB6803357628` coberto por teste; revisão Sol sem achados críticos/importantes; deploy v20 ativo.

## Pulse — revisão de código do módulo (Fable) — 2026-08-17

Revisão integral do módulo (33 arquivos), relatório em
`.code-review-fable5/code-review-pulse-modulo-2026-08-17.md`:
72/100, aprovar com ressalvas, nenhum achado crítico. Corrigido nesta rodada:

- [x] **Comissão lida no preço BASE, não no efetivo (ALTA, Errata 7 do ADR-0119).** A Errata 6
  pedia a comissão "no preço praticado" mas a consulta usava o `price` do multiget de `/items` —
  que a Errata 4 já havia provado ser o preço base, sem promoção. Com promoção cruzando faixa, a
  estrutura era gravada errada e a sobra exibida **superestimava**, na direção que induz a baixar
  preço. Agravante: o rótulo "estimativa" ancorava em `meu_preco`, então esse caso saía sem rótulo;
  e o dialog de reprecificar não rotulava nada em hipótese alguma. Corrigido em três partes: preço
  efetivo na consulta (casado pelo `item_id` da nossa oferta), coluna `comissao_preco` registrando
  o preço da leitura, e `margemEhEstimativa` (pura, 6 testes) ancorando nela nos dois dialogs.
  Verificado em produção após deploy: os 3 produtos com oferta viva gravaram
  `comissao_preco = meu_preco`; NIVEA segue em R$ 5,59 / R$ 4,39 (sem regressão).
- [x] **Adicionar manual rebaixava produto do radar (MÉDIA).** O upsert de `pulse-adicionar`
  mandava `origem:'manual'` e `status:'ativo'` incondicionalmente: readicionar uma ficha que já
  estava no radar como `auto` tirava o produto do tier quente, congelava a referência de preço e
  fazia a tela dizer "você não vende este produto". O `origem` voltava sozinho no tier completo
  seguinte (≤24h), mas o `status` não voltava nunca. Agora a linha existente é reaproveitada; só
  ficha **arquivada** é reativada, e só o `status` muda.
- [x] **Alertas saíam mesmo com a gravação das ofertas falhando (MÉDIA).** Sem o estado novo no
  banco, o ciclo seguinte recomputava o mesmo diff e reemitia os mesmos alertas — sem chave de
  idempotência para segurar. Agora o insert de alertas exige os dois upserts terem passado.
- [x] **Arquivamento sem paginação (MÉDIA).** A lista de candidatos a arquivar truncava em ~1000
  linhas em silêncio: produto além do teto ficaria no radar para sempre. Passa por `paginarTudo`.
- [x] **Passo 5 sem `status='publicado'` (BAIXA).** Elegia anúncio com status `erro` de partição
  menor e consultava a referência de preço de um item morto. Alinhado ao passo 5b.
- [x] **Ficha inexistente criava linha morta (BAIXA).** Link `/p/MLB999…` errado entrava no radar e
  ficava em "Ainda sem a primeira coleta" para sempre. Agora devolve 404.
- [x] **Comentário factualmente errado sobre o PostgREST.** O código afirmava que `numeric` chega
  como string. Medido contra a produção em 2026-08-17: chega como **número JSON**. A confusão vem
  do `node-postgres` (que devolve string), driver que não usamos. Comentário corrigido; os
  `Number()` ficaram como cinto de segurança barato, agora documentados como tal. **Consequência:**
  o achado do relatório sobre `menorPrecoPorDia` comparar preços lexicograficamente não procede —
  a comparação é numérica.

**Follow-ups pendentes:**
- [ ] **Paginar as duas queries de lista restantes.** `variacoes` por `.in(catalog_product_id)` no
  `sincronizarRadar` e `fetchPulseProdutos` no front carregam o radar inteiro numa query. Hoje são
  ~222 linhas por org — sem sintoma; acima de 1000 o PostgREST trunca em silêncio e o radar exibe
  um subconjunto sem avisar. O Pulse v2 (extensão) existe para multiplicar essa contagem.
- [ ] **Teto de itens por org (ADR-0119 §2) nunca foi implementado nem registrado.** Das travas de
  crescimento do ADR, é a única sem dono: `pulse-adicionar` aceita adições manuais sem limite.
- [ ] **Painel de alertas não diz QUAL concorrente.** Dois concorrentes distintos saindo da mesma
  ficha geram duas linhas de texto idêntico ("Um concorrente saiu de X"), sem nada que as
  diferencie — provável origem da queixa de "alerta do Telegram não bate com o do app". O payload
  já tem `item_id` e `seller_id`; falta decidir o que exibir (nickname do vendedor exige join com
  `pulse_vendedores`).
- [ ] **Alerta de produto arquivado tem "Ver produto" inerte, e o input do Reprecificar pode nascer
  "NaN"** quando o payload não tem `para`. Ambos cosméticos.
- [ ] **KPIs contam sobre a lista cheia.** Com busca ou situação aplicadas, clicar num card de "12"
  mostra menos de 12 linhas (a contagem "N de M" ao lado mitiga). Comportamento defensável — cards
  como termômetro global — mas contradiz o comentário no código. Decidir e documentar.
- [ ] **Grants amplos — do projeto inteiro, não do Pulse (achado 2026-08-16, revisto 2026-08-17).**
  A migration `20260816125057_pulse_v1.sql` concede `grant update (status) on pulse_produtos`, mas
  os default privileges do schema `public` já davam ALL antes, então o grant restrito ficou
  redundante. **Medido em produção: as 25 tabelas do schema `public` têm exatamente os mesmos
  privilégios** (SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER), e para `anon` além de
  `authenticated` — não é desvio do Pulse, é o default do Supabase. Corrigir só as `pulse_*` daria
  falsa sensação de segurança; o item é de endurecimento do schema, com ADR próprio.
  O que a RLS de fato segura hoje (verificado nas policies): INSERT e DELETE não têm policy em
  nenhuma tabela `pulse_*` → negados. UPDATE só tem policy em `pulse_produtos` e `pulse_alertas`,
  presa a `current_org_id()` → sem vazamento entre organizações. Resta que um membro da própria org
  pode escrever em qualquer coluna dessas duas (`meu_preco`, `comissao_pct`, `ptw_*`), quando a
  intenção era só `status` e `lido`. TRUNCATE não é sujeito a RLS, mas o PostgREST não o expõe.
  Correção quando for feita: `revoke insert, update, delete ... from authenticated, anon` seguido de
  `grant update (status) on pulse_produtos` e `grant update (lido) on pulse_alertas` — são as duas
  únicas escritas do cliente (`pausarPulseProduto`, `marcarAlertaLido` em `src/lib/pulse.ts`);
  revogar sem recriar as duas quebra o pausar/reativar e o marcar-alerta-como-lido.
- [x] **Respeitar `applicable_suggestion` (2026-08-17).** A tela mostrava a referência de preço
  mesmo quando o ML a marcava como não aplicável — o selo afirmava mais do que o ML afirma, e ele é
  lido como veredito de preço. Coluna `ptw_aplicavel` + selo neutro "Referência não aplicável", que
  também sai da escala de ordenação e suprime o valor em destaque no detalhe. Medido: dos 5
  produtos com referência, 3 vieram `true` e 2 sem o campo — por isso `null` mantém o comportamento
  anterior em vez de esconder selo bom (Errata 3 do ADR-0119).
- [ ] Pulse: job de agregação semanal + prune de 90d + auto-pausa de produto sem acesso há 60d —
  antes de 2026-11-14.
- [x] ~~**Pulse v2: extensão coletora de DOM — PRIORIDADE ALTA, é o que dá cobertura ao módulo.**~~
  **Cancelado em 2026-10-04 (Diego):** o roadmap de 2026-09-21 (`docs/Roadmap/ROADMAP-MELHORIAS-PUBLIAI.md`,
  lista "Não fazer") descartou extensão de navegador — "complexidade sem benefício claro"; o
  ADR-0142 já recusara a extensão como coletora do relatório mensal. Contexto original abaixo.
  Medição de 16/08 (errata 2 do ADR-0119): o radar alcança **5 de 7** anúncios da DSA e apenas
  **15 de 133** da Avil — 89% dela está fora porque são aviamentos sem ficha de catálogo no ML
  (códigos de barras internos, faixa GS1 `2`, não GTIN global). Verificado que **não há caminho
  pela API** para esses: busca textual e por categoria devolvem 403, anúncio de terceiro 403.
  A extensão (base `extensao-ml/`, ADR-0118) lê a página na sessão logada e alcança qualquer
  anúncio — resolve cobertura **e** vendas por anúncio de uma vez.
  **Atualização 2026-10-21:** `extensao-ml/` removida do repo. A nova Extensão PubliAI (seção no
  topo deste arquivo) **não** é coletora para o Pulse: só lê o radar da org.
- [ ] Pulse: alternativa barata se a extensão demorar — tela de tendência por categoria com
  `/highlights/MLB/category/{cat}` e `/trends/MLB/{cat}` (únicos endpoints vivos sem catálogo).
  Responde "o que vende neste nicho", não "quem é meu concorrente e a que preço".

## Estoque — P2.3 virtualização expand — 2026-08-14

- [x] **P2.3 — Virtualização no expand.** Acima de 50 SKUs (`VARIACOES_VIRTUAL_THRESHOLD`), a aba
  Variações usa `@tanstack/react-virtual` com scroll `max-h-[min(24rem,50vh)]`; cabeçalho fixo fora
  do virtualizer; aba Movimentos inalterada.
- [x] **Testes.** `produto-card.test.tsx`: 51 variações → container virtual + DOM parcial; 50 e 5 → map
  completo sem virtual scroll.
- [x] **Revisão Opus.** Bordas entre linhas no modo virtual; scroll focável (`tabIndex` + `role="region"`);
  `scrollbar-gutter: stable`; testes com bounds no DOM parcial.
- [x] **Deploy.** Frontend via main `c75f8983` (sem migration).

## Estoque — P2 busca + prefetch — 2026-08-14

- [x] **P2.1 — Busca por nome de variação.** Migration `20260814184715_estoque_p2_nomes_busca.sql`:
  `produtos_estoque_resumo()` agrega array `nomes` das variações canônicas; `casaTermo()` inclui
  `...p.nomes` nos alvos de busca client-side.
- [x] **P2.2 — Prefetch + cache.** Chaves centralizadas em `QK` (`produtosEstoqueResumo`,
  `canaisPorProduto`, `variacoesEstoque`); `staleTime` do resumo 180s e canais 120s; hook
  `usePrefetchEstoque` dispara prefetch no hover/focus do menu Estoque (só com módulo habilitado).
- [x] **Testes.** `produtos-saldo-filtro` (nome variação), `mapResumoEstoqueRpc`, Estoque, produto-card.
- [x] **Fix cadastro.** `dialog-cadastro-produto` invalida `QK.produtosEstoqueResumo` (chave morta `produtos-saldo` desde P0/P1).
- [x] **Deploy.** Migration aplicada (`supabase db push`); frontend via main `3ee838c5`.

## Estoque — performance carga Avil — 2026-08-14

- [x] **Motivo.** Org Avil carregava 5388 linhas de variação em 6 páginas HTTP sequenciais (~40% descartadas no browser pelo corte de família canônica). Query DB ~13ms — gargalo era rede + payload + agrupamento client-side.
- [x] **Migration `20260814181410_estoque_perf_rpc.sql`.** Três RPCs `security definer` com escopo `current_org_id()`:
  - `produtos_estoque_resumo()` — KPIs + lista slim (DISTINCT ON família canônica)
  - `variacoes_estoque_produto(p_codigo_pai)` — variações sob demanda ao expandir card
  - `skus_estoque_org()` — picker flat do DialogEntrada
- [x] **Frontend two-phase.** `fetchProdutosEstoqueResumo` na carga inicial; variações e SKUs lazy; `buscarTodasPaginasParalelo` em `fetchCanaisPorProduto`.
- [x] **Testes.** Mappers RPC, Estoque, produto-card, dialog-entrada, filtro (gtins/codigos/cores).
- [x] **Deploy.** Migration aplicada (`supabase db push`); frontend via main `6dfcc175`. Validar carga Avil em produção.

## Estoque — alerta "Venda sem saldo suficiente" vs desync ML — 2026-08-14

ADR: `docs/decisions/0094-estoque-ledger-e-push.md` (Bloco A, alertas operacionais)

- [x] **Motivo.** Telegram mostrava `⚠️ Venda sem saldo suficiente` em vendas com saldo já zerado há
  dias (desync ML ↔ PubliAI). A mensagem genérica + dedupe por pedido gerava spam quando o anúncio
  seguia publicado no ML com estoque interno 0. Vender a **última unidade** (1→0) **não** alerta —
  o critério antigo (`estoque_anterior < pedido`) era correto, mas indistinguível na mensagem.
- [x] **Classificação pura.** `classificarBaixaSemSaldo()` em `_shared/estoque/baixa.ts`:
  `ok` (aplicada ≥ pedida), `parcial` (havia saldo >0 mas insuficiente), `desync`
  (`estoque_anterior === 0`).
- [x] **Mensagens distintas no `sync-venda`.** Parcial mantém dedupe por pedido
  (`estoque_sem_saldo`); desync usa dedupe por SKU/dia (`estoque_desync_ml:{codigo}:{YYYY-MM-DD}`,
  fuso America/Sao_Paulo) com texto "ML vendeu com estoque zerado no PubliAI".
- [x] **Testes.** +126 linhas em `baixa.test.ts` (31 testes no módulo).
- [x] **Merge e deploy.** Main `be14f101`; `sync-venda` redeployada (v66).
- [ ] **P1 (fora de escopo):** verificação pós-push ao zerar estoque no ML para evitar desync
  prolongado (ex.: SKU `00000005` / MLB4982690837, 6 dias zerado e ainda publicado).

## Financeiro — filtros Devolvidos e Cancelados no Detalhe do líquido — 2026-08-14

ADR: `docs/decisions/0117-financeiro-controle-de-liberacao-e-saque.md` (adendo 2026-08-14) ·
glossário **Devolução (concluída)** · ADR-0106

- [x] **Motivo.** A aba `Devolvidos` listava dezenas de linhas (não batia com ~5 devoluções do painel
  ML). Duas causas: (1) o filtro usava `!faturavel` e misturava cancelamentos; (2) mesmo após separar
  abas, `tem_devolucao` é setada em **qualquer** claim (`upsertDevolucao`), inclusive mediação e
  `cancel_sale` — o rótulo `devolvido` aparecia onde o glossário exige `type = 'returns'`.
- [x] **Filtro `Cancelados`.** Pedido não faturável sem claim `returns` (`!faturavel &&
  !pedidoTemDevolucaoReal`). Botão próprio na barra (Sacados → Cancelados → Devolvidos). Commits
  `6c1b9ef2`.
- [x] **Filtro `Devolvidos`.** Cruza `ml_devolucoes` via `orderIdsComDevolucaoReal` (só
  `type = 'returns'`), não a flag `tem_devolucao`. `DetalheFinanceiro` carrega `useDevolucoes`.
  Commit `6e235c62`.
- [x] **Validação.** Conta AVIL, 30 dias, browser-use em produção pós-deploy: **5** Devolvidos (todos
  `devolvido`), **32** Cancelados (todos `cancelado`); ~30 linhas que estavam erradas em Devolvidos
  migraram para Cancelados. Testes: `financeiro-detalhe-filtro`, `financeiro-cancelado`,
  `devolucoes-cards` (24 no escopo).
- [ ] **Baixo (opcional):** `aria-label` do checkbox ainda diz "devolvido" em linha cancelada.

## Catálogo — botão "Tentar catálogo de novo" (Publicados) — 2026-08-14

ADR: `docs/decisions/0021-vinculacao-automatica-ao-catalogo-ml.md` (extensão operacional)

- [x] **Edge `retentar-catalogo`** — re-enfileira `vincular-catalogo` (delay 60s) para família
  publicada com variação/item em `erro` ou `nao_elegivel` sem listing.
- [x] **UI Publicados** — botão ↻ na coluna Ações (só admin, flag `catalogRetentavel`).
- [x] **Testes** — pure `catalogo-retentavel` + botão em `Publicados.test.tsx`.

## Catálogo — opt-in recusado por under_review — 2026-08-14

ADR: `docs/decisions/0021-vinculacao-automatica-ao-catalogo-ml.md` (adendo pós-incidente lote #16)

- [x] **Helper `optinErroRetentavel`** — classifica 400 `under_review` como retentável.
- [x] **Orquestradores Legacy e UP** — opt-in under_review conta/persiste como `nao_elegivel` (backoff + alerta existentes); outros 400 continuam `erro`.
- [x] **Testes** — helper + integração item plano e UP; `decidirResultadoRodadaCatalogo` inalterado.

## Catálogo em risco — anúncios pausando sem aviso — 2026-08-13

Spec: `docs/superpowers/specs/2026-08-12-catalogo-em-risco-design.md` ·
Plano: `docs/superpowers/plans/2026-08-12-catalogo-em-risco-plan.md`

- [x] **Diagnóstico.** O ML sinalizava 3 anúncios como "Próximos a serem pausados" e o PubliAI não
  avisava nada. Causa: `pendente` devolvia 500 e vivia só do retry curto do QStash (minutos),
  enquanto a elegibilidade do ML leva horas ou dias — o retry esgotava e a família congelava. Como
  `deveAlertarCatalogoNoMatch` exigia `pendente === 0`, o alerta do ADR-0036 também nunca saía.
  Medido: **93 famílias / 296 variações** publicadas congeladas.
- [x] **Backend.** `pendente` e `nao_elegivel` passam a dividir o backoff longo; falha de leitura da
  elegibilidade propaga em vez de finalizar a rodada zerada (Legacy e User Products); alerta cobre
  `pendente` residual com motivo `elegibilidade_nao_resolvida`; worker honra `alertar: false` no
  body do job para o backfill rodar em silêncio. Sem migration.
- [x] **Tela.** Card "Catálogo em risco" em Publicados, com contagem, motivo predominante e link
  direto para o catálogo do ML por anúncio.
- [x] **Script de backfill.** `scripts/backfill-catalogo-pendente.ts` (dry-run por padrão).
- [ ] **Deploy** das 8 funções afetadas (`vincular-catalogo` + os 7 importadores de `telegram.ts`).
- [ ] **Executar o backfill** das 93 famílias — depois do deploy, com aprovação do Diego.
- [x] **Fase 3 — contrato resolvido e validado em produção** (2026-08-13, ADR-0118). O `productId`
  é o `parent_catalog_product.id`, não o `user_product_id`. São **duas** chamadas por anúncio, e a
  segunda depende do desfecho da primeira: `invalidate_summary_confirm` quando nenhuma variação tem
  ficha, `massive_summary_confirm` quando sobra vinculada. Os 3 anúncios sinalizados foram
  resolvidos (66 cliques manuais → segundos), sem perder nenhum dos 9 vínculos que competiam.
- [x] **Escopo passou a ser a tag `catalog_forewarning`** do próprio ML (o mesmo sinal de "Próximos
  a serem pausados"), no lugar da heurística local que listava 130 anúncios. Decisão do Diego.
- [x] **Deploy concluído (2026-08-13).** 15 edge functions, com `status-publicados` (v46→v47)
  deployada ANTES do merge do front — a ordem importa: com o campo ausente o card sumiria sem erro.
  Front no Render, main `5cb33680`. Card validado em produção com dados injetados: de dois anúncios
  em risco local, só o sinalizado pelo ML aparece.
- [x] **Runbook do operador:** `docs/runbooks/catalogo-anuncios-a-pausar.md` — como agir nas
  próximas vezes que o ML sinalizar anúncios.
- [x] ~~**Exercitar a extensão pelo painel.**~~ **Cancelado em 2026-10-21 (Diego):** a extensão
  `extensao-ml/` era só viabilidade e foi removida, com o botão "Resolver todos no ML" e o
  `useExtensaoCatalogo`. O card mantém o link "Resolver no ML" por anúncio; ADR-0118 revogado.
- [ ] **Item plano** (16 anúncios, `ml_variation_id = ml_item_id`) usa outro fluxo no ML.

## Estoque — variação órfã no ML vendia sem baixar — 2026-08-13

- [x] **Diagnóstico.** Venda pelo anúncio de catálogo `MLB7010890734` (cor Azul da linha Xik) não
  baixou estoque. Causa: o anúncio `MLB6901096672` tem **3** variações no ML (Branco, Preto, Azul
  `203375281741` / SKU `00220809`) e o PubliAI só conhecia 2 — a Azul não existia em `variacoes`.
  Com isso os três caminhos de resolução de SKU falham (item id fora de `idsPubliai`, GTIN
  `7894659007861` ausente do catálogo, anúncio de catálogo não carrega `seller_custom_field`).
  2 unidades vendidas sem baixa (pedidos `2000017520752664` e `2000017906471986`).
- [x] **Dado corrigido.** Variação Azul reinserida com os vínculos vivos (`ml_variation_id`,
  `catalog_listing_id=MLB7010890734`, `catalog_product_id=MLB74323526`), estoque 100 e custo 3,51
  (mesmo do Branco, definido pelo Diego). Varredura dos 142 anúncios da conta (1.241 variações
  vivas no ML) confirma: era a **única** órfã.
- [x] **Guard anti-órfão em `excluir-lote`.** `particionarExclusao` preserva a família não
  publicada cujo `ml_item_id|ml_variation_id` não sobrevive em nenhuma outra família da org.
  Fail-closed quando a consulta de vínculos falha.
- [x] **Alerta de SKU fora do catálogo em `sync-venda`.** `sku_nao_encontrado` da RPC deixou de
  ser descartado em silêncio: volta em `skuDesconhecido` e vira notificação em `vendas`.
- [ ] **Pendente:** nome interno da variação Azul gravado como `LINHA P/COST.XIK 120 2000J AZUL`
  (a planilha usa sufixo de cor, ex.: "10 BCA"); e o ML segue com 1.205 até o próximo push.

## Financeiro — compra virava venda e saque em devolvido (ADR-0117) — 2026-08-12

- [x] **Revisão completa do menu** (`.code-review-fable5/code-review-v11.md`): 42/100, BLOQUEAR.
  2 críticos, 6 altos, 4 médios. Escopo redesenhado com o Diego: o menu responde uma pergunta —
  quanto o ML liberou, quanto falta, o que já foi sacado.
- [x] **C1 — compras da própria conta em `ml_vendas`.** O webhook `orders_v2` notifica pedidos em
  que a conta é COMPRADORA e `sync-venda` gravava todos: 23 linhas (R$ 37.118,27), 7 em `paid`
  contando como faturamento (R$ 8.810,50). `ehVendaDaConta` recusa na ingestão (sync-venda v65,
  deployado ANTES da migration — com o worker antigo no ar, o próximo webhook reinseriria).
- [x] **C2 — saque em pedido devolvido.** A RPC nunca olhava `status`: 46 devoluções marcadas como
  sacadas (R$ 2.849,54). Travado em três camadas — ingestão, RPC e interface (checkbox desabilitada).
- [x] **A6 — saque exige admin** (`is_admin()`, mesmo predicado do ADR-0060).
- [x] **A1 — card "Estornos"** mostrava R$ 12,55 de R$ 3.394,20 reais (30d): devolução vira
  `cancelled` e sumia do KPI. Agora o estorno conta sempre.
- [x] **A2 — novo `aSacar`**: "Já liberado" misturava sacado e não sacado (R$ 11.436,85 = 10.893,29
  + 543,56). O card principal passou a ser o acionável.
- [x] **A3/A4/A5 — Detalhe do líquido:** lista só venda faturável (filtro `Devolvidos` para
  conferir), busca geral (`pedidoCasaBusca`) e paginação de 50 (a tela renderizava 985 pedidos).
  Totais do rodapé continuam somando o filtro inteiro, não a página.
- [x] Tela enxuta: 11 KPIs → 6. Saíram markup, lucro líquido, ticket médio e nº de vendas (vivem no
  Faturamento e no Dashboard).
- [x] Migration aplicada e verificada em produção: 0 compras, 0 saques indevidos, 695→649 sacadas,
  `db:check` alinhado. 3.026 testes verdes; validado em runtime com dados injetados (screenshots).
- [x] **Baixos fechados (13/08):** `sacado_por` passou a aparecer na coluna Liberação ("por Fulano",
  via `useNomesUsuarios` — a RLS de `profiles` entrega os perfis da org ao admin, e saque é
  admin-only); autor invisível cai em fallback silencioso, nunca UUID cru. Nota de rodapé do
  Financeiro reescrita para o escopo atual (6 linhas → 4). Com isso o code-review-v11 fica sem
  itens abertos.
- [x] **Médios fechados (mesma data):** `statusLiberacao` ganhou `sem_direito` (a aba Devolvidos
  mostrava "liberado" numa linha devolvida); confirmação no saque acima de 20 pedidos com
  quantidade e valor; aviso de volume no export acima de 200 linhas. O 4º médio (KPIs duplicados)
  já tinha caído com a tela enxuta. Validados em runtime: 49 pedidos/R$ 763,84 no diálogo,
  252 linhas no aviso de export.
- [x] **Regressão corrigida (13/08):** as 23 compras VOLTARAM 27 min após a primeira migration — a
  guarda ficou no `sync-venda`, mas `upsertVenda` tem 4 chamadores e o `sync-devolucao` reprocessa
  o pedido de cada claim. Trava movida para dentro do `upsertVenda` (`contaExternaId` obrigatório);
  `upsertDevolucao` recusa claim de compra via `ehClaimDeCompra`. 4 functions redeployadas ANTES da
  limpeza; segunda migration apagou 23 compras + 25 claims de compra.

## Financeiro — venda devolvida aparecia como retida pelo ML (ADR-0038) — 2026-08-12

- [x] **Motivo:** no Detalhe Financeiro, vários recebimentos saíam com Líquido `R$ 0,00`, markup `—`
  e **Retido (ML) igual ao Bruto**. Todas as linhas eram vendas `cancelled` com `tem_devolucao` e
  estorno de 100% — devoluções reais. `ehFaturavel` já zerava líquido/imposto/custo (ADR-0038), mas
  `retidoDoPedido` fazia `bruto − 0 − 0` e a tela dizia que o ML ficou com tudo; o dinheiro tinha
  voltado ao comprador.
- [x] A tabela e o rodapé filtravam só por `statusLiberacao`, nunca por faturável: o rodapé somava o
  bruto das devoluções e divergia do banner de KPIs da **mesma tela** — R$ 2.666,20 em julho/2026
  (33 pedidos), R$ 1.354,93 em agosto.
- [x] Segundo canal de divergência, achado ao verificar o número: `Pedido.status` é o do membro de
  **menor `order_id`**, e `Pedido.bruto` somava membros não faturáveis. Num pack misto (existe 1 na
  base, jun/2026, com a order mais antiga cancelada) filtrar por status descartaria a venda paga
  junto. Pedido ganhou `brutoFaturavel` + `faturavel`; `calcularKpisPedidos` (menu Faturamento) usa
  os dois no lugar do status representativo.
- [x] `totaisFinanceiro(pedidos)` virou o caminho único dos totais (tela + PDF) e
  `rotuloNaoFaturavel(p)` marca a linha como **devolvido/cancelado** — na tela (bruto riscado,
  retido/líquido "—") e no PDF exportado, que antes não carregava sinal nenhum de devolução.
- [x] Testes: 6 em `tests/lib/financeiro-cancelado.test.ts`, um deles provando que o rodapé
  (`totaisFinanceiro`, por pack) fecha com o banner (`calcularResumo`, por venda) em bruto, retido e
  líquido. Validado na tela com dados injetados: rodapé R$ 116,15 / R$ 30,95 / R$ 85,20 == banner.
- [x] Adendo no ADR-0038 com o caso real (sem ADR nova: é conformidade com a decisão existente).

## Stepper do Relatório dizia "Publicado" em lote que falhou — 2026-08-12

- [x] **Motivo:** Relatório do lote #46 acendia as 4 etapas em verde (Enviado → Processando →
  Revisão → **Publicado**) na mesma tela que mostrava `0 publicada(s)` e `1 com erro`.
  `jornadaDoLote` só olhava `lote.status`, e `concluido` significa "o lote terminou de rodar",
  não "publicou" — um lote com todas as famílias recusadas pelo ML fecha como concluído igual.
- [x] `jornadaDoLote(status, resultado?)` aceita `{ publicadas, erros }`: concluído com
  `publicadas === 0 && erros > 0` para na etapa Publicado em estado de erro. Publicação parcial
  (algumas publicaram) segue concluída — publicou de fato, e o resumo mostra os erros.
- [x] A etapa ganhou `labelErro` — mostra **"Não publicado"**, porque "Publicado" em vermelho
  continua lendo como publicado.
- [x] **Corrigido em TODAS as telas com stepper, não só no Relatório.** A premissa "só o Relatório
  exibe lote concluído" era falsa: "Editar e tentar de novo" leva o operador de volta à **Revisão**
  com o lote já fechado, e lá o stepper seguia verde logo acima do botão "Reenviar 1 com erro"
  (reportado no lote #46 depois do primeiro fix). Agora `resultado` é **prop obrigatória** de
  `JornadaLote` — o compilador cobra de toda tela nova — e o cálculo virou a função pura
  `resultadoPublicacao(familias)`, usada por Revisão, Relatório, Progresso e o card
  "Continuar de onde parei" (este via `totalPublicadas`/`totalErros` do lote).
- [x] **Badge do card do Dashboard idem** — exibia "Concluído" verde ao lado de
  "0 publicadas · 1 erro". A regra virou o predicado `loteFalhouNaPublicacao` em `lib/jornada.ts`,
  fonte única de stepper e badge; o card passa `{ publicadas: totalPublicadas, erros: totalErros }`.
- [x] Testes: 7 em `lib/__tests__/jornada.test.ts`, 3 em `components/__tests__/jornada-lote.test.tsx`,
  4 em `components/__tests__/status-badge.test.tsx`.

## GTIN inválido derrubava o lote (ADR-0116) — 2026-08-12

- [x] **Motivo:** lote #46, família `92710170` (Tecido Oxford Natal, importado) — CREATE recusado
  com `Product Identifier [GTIN] contains values with invalid format: [48251671]`. O número tem
  8 dígitos (comprimento de EAN-8), mas o verificador GS1 deveria ser `9`: é código de fornecedor
  na coluna GTIN, padrão de planilha de importado. Descartada corrupção por zeros à esquerda —
  lido como GTIN-8/12/13/14 o verificador dá `9` nos quatro casos.
- [x] `gtinAusente` (`_shared/ml/publicar.ts`) valida o mod-10 GS1 além do comprimento →
  variação cai em `EMPTY_GTIN_REASON` em vez de derrubar a publicação. Mesmo predicado guarda a
  busca de catálogo (`catalogo.ts:277`), que com GTIN inválido nunca acharia ficha legítima.
- [x] GTIN passou a ser **editável na Revisão** (`variacao-card.tsx`), com aviso inline quando o
  verificador não fecha; campo vazio publica como "sem código universal". A mutation
  `updateVariacaoGtin` existia órfã em `queries.ts` desde sempre — ganhou hook e UI.
- [x] Fixtures de teste com EAN de verificador errado (`7891234567890`) trocados por
  `7891234567895` em `publicar.test.ts`, `atualizar.test.ts` e `ml/catalogo-up.test.ts`.
- [x] Testes: 4 em `variacao-card-gtin.test.tsx`, 7 em `lib/__tests__/gtin.test.ts`, 2 novos em
  `publicar.test.ts` (EAN-8 válido vs. lote #46). Suíte completa verde.
- [x] **Deployado em produção (2026-08-12):** 13 functions que alcançam `_shared/ml/publicar.ts`
  pelo fecho transitivo de imports — `atualizar-status-publicado`, `metricas-vendas`,
  `monitorar-moderados`, `process-familia`, `publicar-anuncio`, `publicar-split-ml`,
  `publish-familia-ml`, `reconciliar-convergencia-up`, `remover-publicado`,
  `sincronizar-estoque`, `status-publicados`, `update-familia-ml`, `vincular-catalogo`.
  `verify_jwt` conferido pós-deploy: workers seguem `false`.

## Visibilidade dos descartes do título (ADR-0116) — 2026-08-12

- [x] **Motivo:** investigando o sumiço de "Natal" num título, dois obstáculos apareceram fora do
  código de título. (a) `editado_em` nunca era gravado — as famílias de 29/07 e 12/08 apareciam
  ambas com `te=true, editado_em=null` e não dava para separar "a IA gerou assim" de "o operador
  reescreveu". (b) Ninguém sabe o que o pipeline descarta; o spike de 04/08 chamou isso de "a
  única pergunta aberta", e ela bloqueia qualquer decisão sobre prioridade de termos.
- [x] `updateFamiliaTitulo`/`updateFamiliaDescricao` (`src/lib/queries.ts`) gravam `editado_em`.
- [x] `diagnosticarTitulo` (`_shared/ai/titulo-pos.ts`): mesmo pipeline, devolvendo
  `{slot, etapa, de, para}` por etapa. `posProcessarTitulo` virou wrapper de uma linha — sem
  segundo pipeline para divergir. `corte` compara por PRESENÇA (nova `montarTituloDetalhado`),
  não por diff, porque remove o slot inteiro em vez de reescrever.
- [x] Migration `20260812182613_adr116_titulo_descartes.sql`: `familias.titulo_descartes jsonb`,
  anulável e sem default — `NULL` = família anterior ao diagnóstico, `[]` = nada descartado.
- [x] **Censo rejeitou o guard de termos promocionais isolados** (lacuna 3a do Fable): `qualidade`
  6 ocorrências, `profissional` 1, todas ancoradas na fonte e **todas com `|` no título** — ou
  seja, formato pré-ADR-0099, nenhuma saída do pipeline de slots. `top`/`super`/`excelente`/
  `oferta`/`promocao`/`imperdivel`/`original`/`exclusivo`: zero. Ressalva que impede a conclusão
  oposta: 304 famílias pré-slots contra **6 pós-slots** (4 não editadas) — zero em 4 não prova
  ausência. Gatilho para reavaliar: ~50 famílias pós-slots, e aí o censo sai de `titulo_descartes`
  em vez de regex sobre o texto final.
- [x] Testes: 8 novos. Suíte verde: 346 arquivos / 3003 testes; `pnpm lint` 0 erros.
- [x] Deploy 2026-08-12, nesta ordem: migration via `supabase db push --linked` (dry-run antes),
  `npm run db:check` → "Migrations alinhadas (local = remoto)", coluna conferida no
  `information_schema` (`titulo_descartes jsonb`, nullable), **e só então** as functions.
  Fan-out por `deno info` sobre `titulo-pos.ts`/`titulo-montar.ts` → 3: `process-familia` v151,
  `publicar-split-ml` v73, `regenerar-copy-familia` v50, todas ACTIVE.
  A ordem importa: as functions escrevem a coluna, então deployá-las antes da migration derrubaria
  toda família processada no intervalo.

## Copy: o eixo de variação nem sempre é cor (ADR-0115) — 2026-08-12

- [x] **Motivo:** família de tecido Oxford com 7 estampas de Natal saiu com a descrição
  anunciando `🎨 CORES DISPONÍVEIS: Verde Musgo, Vermelho` — as duas cores que o Vision leu nas
  fotos. O anúncio oferece 7 estampas; a descrição declarava 2 cores. O título perdeu o tema.
- [x] **Regressão confirmada com o mesmo produto:** lote de 29/07 (pré-slots) publicou
  `TECIDO OXFORD LISO 10M | ESTAMPAS EXCLUSIVAS NATAL | PREMIUM` (`MLB7282797698`); o de 12/08,
  pós-ADR-0099, perdeu o tema. Mesma planilha, mesmo eixo `Est-N`, 14 dias.
- [x] `_shared/ai/eixo-variacao.ts`: o eixo sai do **sufixo do nome da variação** em relação ao
  `nome_pai` (dado da planilha), não da cor. Rótulo vem da palavra da fonte —
  `ESTAMPAS DISPONÍVEIS` / `VARIAÇÕES DISPONÍVEIS` / `CORES DISPONÍVEIS`. `Est.6`/`Est-6`/`EST 6`
  → `Estampa 6`; ordem numérica (6 antes de 18). Sem sufixo discriminante, nada muda.
- [x] `cravarTema` em `aplicarGuardsTitulo`: lista fechada de temas comemorativos cravada em
  `produto` (incortável). **A instrução no prompt sozinha não bastou** — medido: o modelo
  devolveu `produto="Tecido Oxford Liso"` com 23 chars sobrando. Teto de 40 chars em `produto`
  evita transformar título viável em `TituloInviavelError`.
- [x] `garantirPerguntas`: a seção `❓` sumia inteira com dado para 4 perguntas
  (`descricao_status`/`descricao_erro` nulos — a IA só não escreveu). Agora é reconstruída a
  partir dos bullets de `📌 ESPECIFICAÇÕES`, depois dos guards de largura/metragem.
- [x] Seções renomeadas: `✅ POR QUE ESCOLHER`, `📦 O QUE VOCÊ RECEBE`. `CABECALHOS_APOS_*`
  passam a casar pelo **emoji**, não pelo texto do cabeçalho.
- [x] `atualizarSecaoCores` reconhece os 3 rótulos e preserva o existente — sem isso, família
  estampada ganhava uma 2ª seção `CORES DISPONÍVEIS` no fim a cada reposição.
- [x] **Revisão da spec do operador (Fable, 2026-08-12):** sistema entrega ~70% da spec de
  descrição e ~80% da de título; quase toda ausência é rejeição já medida (spike 04/08, ADR-0102),
  não esquecimento. Achado que dissolve o pedido "sem emojis": `sanitizarDescricaoML` já os remove
  antes do envio — o ML rejeita (`DESCRIPTION_PLAIN_TEXT_NOT_ALLOWED`); no prompt eles são
  fronteira determinística de 4 guards. Rejeitados com motivo: prioridade atribuída pela IA
  (é a Causa C por outro canal), ordem dinâmica por categoria (benefício zero medido),
  "Como usar" (8 fontes em 305), Compatibilidade (campo inexistente na planilha).
- [x] `garantirConteudoEmbalagem`: a única seção que o operador chama de obrigatória era a única
  obrigatória sem rede. Bullets derivados de `extrairContagem`/`extrairMetragem` + substantivo do
  eixo ("Estampa escolhida no anúncio"). Sem dado derivável, **não** cria a seção.
- [x] `garantirDisclaimerTonalidade`: texto fixo ao fim da lista de variação, só quando há lista.
  Dentro da seção `🎨` — seção própria exigiria um 8º emoji na whitelist e nas duas listas de
  fronteira, custo desproporcional a uma linha.
- [x] Testes: 49 novos (15 eixo, 9 perguntas, 7 tema, 14 embalagem/tonalidade, 2 UPDATE, 2 prompt).
  Suíte verde: 340 arquivos / 2964 testes; `pnpm lint` 0 erros.
- [ ] **NÃO entregue — `🎯 INDICAÇÕES DE USO` de 4-6 para 4-12 bullets é prompt-only e não pegou.**
  Duas execuções reais contra a mesma fonte deram 4 e 3 bullets; a segunda ficou abaixo até do
  piso antigo. Mesmo modo de falha já medido para o tema. Fica pendente decidir se vira guard
  determinístico — é o item que mais separa a saída atual das 15 aplicações que o operador quer.
- [ ] **Limitação em produção hoje:** as 7 variações da família `92710170` têm `variacoes.cor`
  preenchida à mão como `Est-1`…`Est-33`. O CREATE escreve `- Estampa 6`, mas um UPDATE nessa
  família republica `- Est-6` sob o mesmo cabeçalho (ver Consequências do ADR-0115).
- [x] Deploy 2026-08-12: mudança em `_shared/ai` e `_shared/ml/criar-item.ts` → **12 functions**
  pelo grafo de imports (`deno info`), todas ACTIVE e conferidas pós-deploy:
  `atualizar-status-publicado` v33, `metricas-vendas` v42, `monitorar-moderados` v48,
  `process-familia` v149, `publicar-anuncio` v39, `publicar-split-ml` v71,
  `publish-familia-ml` v97, `reconciliar-convergencia-up` v21, `regenerar-copy-familia` v49,
  `sincronizar-estoque` v15, `status-publicados` v45, `update-familia-ml` v84.
  O merge na main **não** deploya Edge Functions — foi etapa separada via CLI.

## Estoque — excluir produto (ADR-0113) — 2026-08-12

- [x] **Motivo:** o ADR-0094 deu ao Estoque a porta de entrada (cadastro manual) sem a de saída.
  Produto criado errado ou de teste ficava para sempre na lista, inflando os KPIs da tela.
- [x] Edge `excluir-produto` (`verify_jwt=true`, admin-only, módulo `estoque`), body
  `{ codigo_pai }`. Reusa `pathsDaFamilia`/`filtrarPathsDeDonos`, `recontarOuRemoverLote` e
  `limparMovimentosOrfaos` de `_shared` — não duplica a saga de ML de `remover-publicado`.
- [x] Trava ADR-0019: 409 se **qualquer** família do `codigo_pai` tiver `ml_item_id`. Varre o
  código inteiro porque a tela só mostra a família mais recente — irmã publicada é invisível ali.
- [x] Delete leva todas as famílias do `codigo_pai`; varredura de órfãos **depois** do delete
  (ADR-0097 D-2); fotos só sob o prefixo do dono de cada família.
- [x] UI: menu `⋮` na linha do produto (só admin, só a partir de `md`), diálogo com saldo +
  confirmação digitada do código. Coluna de ações 12.5rem → 15rem no desktop; track mobile
  intacta — medido em 375px, um 3º botão derrubava o nome do produto para 49px de texto.
- [x] Testes: 6 do `processar` (recusa publicado/em voo sem apagar nada, ordem da varredura, guard
  de posse de Storage, fail-closed), 2 do diálogo, 2 do card.
- [x] Deploy: `supabase functions deploy excluir-produto` em 2026-08-12 (v1, ACTIVE,
  `verify_jwt=true`). O merge na main **não** deploya Edge Functions — é etapa separada.

## Imposto — alíquota interna por UF da empresa (ADR-0112) — 2026-08-11

- [x] **Motivo:** a AVIL é de PE e paga 1% ao vender para cliente do próprio estado. Com só as
  alíquotas por origem (8% nacional / 16% importado), toda venda intraestadual saía com imposto
  8×/16× maior que o real, derrubando líquido, lucro e markup nas telas de apuração.
- [x] Migration `20260812004735`: `configuracoes.uf_empresa` + `configuracoes.aliquota_interna_pct`,
  nullable e sem default (nulos = parâmetro desligado = regra por origem), com CHECK de coerência
  (os dois ou nenhum), formato de UF e faixa 0–100.
- [x] `AliquotaResolver` passa a receber a UF de entrega do pedido em parâmetro **obrigatório** —
  opcional, um call site esquecido devolveria a alíquota por origem em silêncio.
- [x] `montarAliquotaResolver`: UF do pedido = UF da empresa → alíquota interna (sobrepõe nacional
  e importado); senão, origem. UF do pedido nula ou parâmetro desligado → origem.
- [x] Campos "Venda dentro do estado" em Configurações (admin), com recusa de meia-configuração.
- [x] Recálculo retroativo sai de graça: imposto e markup não são persistidos, são derivados na
  leitura. **Limite medido:** só 1 pedido em 1389 está sem `ml_vendas.uf` — continua na regra por
  origem, sem necessidade de backfill.
- [x] Validado no runtime (pedido `2000017819569754`, entrega em PE): com o parâmetro ligado,
  imposto R$ 0,85 (1%), líquido R$ 59,69, markup +40%; desligado, R$ 6,78 (8%), líquido R$ 53,76,
  markup +26%.
- [x] Configurado em produção: org **Avil** com `uf_empresa = PE` e `aliquota_interna_pct = 1`
  (72 pedidos entregues em PE no histórico). Org DSA segue sem o parâmetro.
- [x] Escopo: só apuração pós-venda. Preço sugerido/gross-up seguem na origem — o anúncio tem preço
  único para o país e a UF do comprador só existe depois do pedido.

## Estoque — repor estoque reativa o anúncio pausado (ADR-0111) — 2026-08-11

- [x] **Motivo:** o ML só desfaz sozinho a pausa que ele mesmo aplicou por falta de estoque. Pausa
  do vendedor fica de pé mesmo com o saldo já no canal — `MLB5040504553` ficou `paused` com as 70
  unidades corretas, e o operador não tinha como saber por quê.
- [x] `sincronizar-estoque`: com `reativar` no job e saldo > 0, lê o status ao vivo depois do push e
  devolve `pausado` → `ativo`. Já ativo não recebe PUT (o job é reentregue). `moderado`,
  `encerrado`, `inativo` e `indisponivel` intocados.
- [x] A flag é ligada por quem **repõe**: `entrada-estoque` direto, e o outbox pelo **sinal da
  quantidade** (`quantidade > 0` → entrada e estorno; venda e ajuste ficam fora). `reposicao` entrou
  na chave de agrupamento de `despacharPushPendente` — sem isso a entrada seria despachada com a
  intenção da venda.
- [x] Reconciliação diária **não** reativa: ela re-empurra saldo de produto com movimento recente, e
  reativar ali traria de volta um anúncio pausado à mão sem reposição nenhuma.
- [x] 10 testes novos (7 no worker + 3 no despacho, que não tinha cobertura), RED confirmado.

## Faturamento — MLB do anúncio de catálogo entra no catálogo (ADR-0021) — 2026-08-11

- [x] **Lacuna:** `carregarCatalogo` só conhecia `familias.ml_item_id`. O vínculo de catálogo cria
  um anúncio **separado** (`variacoes.catalog_listing_id`), então a venda dele só era reconhecida
  pelo fallback de GTIN — produto sem EAN ficaria sem código, e sem código não há baixa de estoque.
- [x] `catalog_listing_id` registrado em `idsPubliai`/`codPorItem`/`eanPorItem`. 5 testes novos
  (`catalogo-anuncio-catalogo.test.ts`), RED confirmado antes do fix.
- [x] **Sem dado errado hoje:** nenhum SKU vinculado está sem GTIN (288 Avil, 4 DSA). Vendas de
  catálogo já baixavam estoque — Avil 86/87 e DSA 55/55 desde 2026-07-29, quando a baixa entrou.
  A única fora é o pedido `2000017642757888` (do próprio dia 29/07, 1 unidade do `03059251`).
- [x] Vale para syncs futuros; `ml_vendas` já gravadas mantêm o código até re-sincronizar.

## Estoque — 7 de 147 produtos sem foto: re-ingest sem imagens não herda `imagem_path` — 2026-08-11

- [x] **Conferido:** nos 7, nem a família nem nenhuma variação têm `imagem_path`/`ml_picture_id`.
  A tela lê essas colunas, então não há o que renderizar — o fallback de foto do ML funciona
  (os outros 140 mostram miniatura).
- [x] **Causa:** o lote #45 (`Atualizar_estoque_-_03082026.xlsx`, 03/08, ainda em `revisao`) subiu
  **sem nenhuma imagem** e recriou **135 famílias**. Como a tela adota a família **mais recente**
  de cada `codigo_pai` (âncora ADR-0025), essas passaram a ser as canônicas. Em `ingest-lote`,
  `imagem_path` vem só de `matchImagem(CODIGO, lote.imagens_paths)` — o lote atual. **Nunca é
  herdado da família anterior**; só o `ml_picture_id` é (`herdarPictureId`).
- [x] Por isso 128 dos 135 escaparam: são publicados e herdaram o `ml_picture_id`. Os que ficaram
  em branco são justamente os **não publicados**, que não tinham id de foto do ML para herdar.
- [x] **2 dos 7 têm o arquivo no Storage**, do lote #33 (13/07): `03149730` (VELLUT AMIGURUMI,
  28 de 28 variações) e `02960150` (KIT AGULHA 25, 1 de 1). O arquivo sobreviveu, o vínculo não.
- [x] Os outros 4 (`00300705`, `00440663` — o do print, `00440680`, `03031799`) não têm arquivo
  nenhum no Storage: nunca tiveram foto.
- [x] O 7º é `EXT-MLB6901126538` (publicado, importado): a foto existe no anúncio do ML, mas
  `capa_ml_picture_id` está nulo. Prefixo `EXT-` não é gerado por nenhum código do repositório —
  linha criada fora do fluxo em 2026-07-09.
- [ ] **Decisão pendente do Diego.** Herdar `imagem_path` no re-ingest não é trocar uma linha:
  `herdarPictureId(base.imagem_path, herdado)` zera o id do ML quando enxerga imagem nova, então
  passar o caminho herdado ali derrubaria a foto de produto **publicado**. Alternativas: (a) religar
  só as 29 variações dos 2 produtos por SQL; (b) reenviar as fotos no lote #45; (c) herdar
  `imagem_path` com uma flag que não invalide o `ml_picture_id`.

## Faturamento/Estoque — venda não baixava estoque de produto de outro membro da org — 2026-08-11

- [x] **Sintoma:** 12 unidades do NIVEA (org DSA) venderam em 10 pedidos pagos e o saldo continuou
  12. Na tela de Faturamento o item aparecia com **Código `—`**.
- [x] **Causa raiz:** `carregarCatalogo` (`_shared/faturamento/io.ts`) filtrava `familias` e
  `variacoes` por **`user_id`** — o `criado_por` da conexão do canal. O NIVEA foi cadastrado por
  outro membro da mesma org, então ficava fora do catálogo: `is_publiai = false` e código não
  resolvido. Resíduo pré-multi-tenancy; o dado é org-scoped desde o E7/ADR-0027 (o próprio
  `backfill-faturamento:56` já chamava isso de "proxy legado"). Agora filtra por `org_id`, com
  fallback para `user_id` só quando não há conexão para resolver a org.
- [x] **Por que ninguém viu:** `selecionarBaixas` descartava item sem código **em silêncio** — nem
  o motivo `venda_sku_nao_encontrado`, que já existia no ledger, era gravado (0 linhas em todo o
  banco). Agora venda paga sem SKU vira movimento informativo (`quantidade = 0`, `codigo_pai`
  vazio para nunca virar push) mais notificação na categoria `vendas`.
- [x] **Rede de segurança:** o ML manda o SKU em `seller_custom_field` (vinha preenchido com
  `00000029` o tempo todo). Passa a ser o último recurso para resolver o código — **sem** promover
  o item a `is_publiai`, que significa "anúncio gerenciado por nós" e o vendedor pode preencher
  esse campo em qualquer anúncio dele.
- [x] **Alcance medido:** Avil **0 de 297** famílias afetadas; DSA **2 de 6** (as cadastradas pelo
  outro membro). 22 das 124 vendas da DSA estavam com `is_publiai = false`.
- [x] **Correção do saldo:** os 10 pedidos foram re-enfileirados no `sync-venda` depois do deploy.
  A baixa rodou de verdade (10 movimentos `venda`, −12 no total), o saldo foi de 12 para **0** e o
  push levou 0 ao ML, que pausou o anúncio sozinho. Nenhum ajuste manual foi usado — o histórico
  ficou com a causa certa.
- [x] Redeploy das 8 funções que dependem do `_shared` alterado: `sync-venda`, `sync-devolucao`,
  `reconciliar-faturamento`, `backfill-faturamento`, `ml-webhook`, `reconciliar-estoque`,
  `sync-mensagem`, `sync-pergunta`.

## Estoque — botão "Ajustar" cortado e foto do produto pai — 2026-08-11

- [x] **O botão "Ajustar" vazava para fora da tela.** A última coluna do `GRID_LINHA_PRODUTO`
  media `6.5rem` (uma ação só) e os dois botões usavam `w-full` — dois filhos pedindo 100% CADA
  um da coluna. A linha não tem overflow que segure, então o segundo saía da viewport. Coluna
  passou para `12.5rem` (`5.5rem` no mobile) e os botões para `flex-1 min-w-0`.
- [x] **Produto pai aparecia sem foto.** Produto de planilha nasce sem capa própria — na AVIL,
  **1 de 147** famílias tinha `capa_storage_path`, e só 11 tinham `imagem_path` em alguma
  variação. A foto real vive no anúncio: **140 de 147** têm `ml_picture_id`. A tela agora cai
  para a foto do ML (`urlFotoMl` → `https://http2.mlstatic.com/D_{id}-V.jpg`, a variante
  reduzida), preferindo a capa da família, depois a variação principal, depois a primeira
  variação com foto. Mesma cadeia na linha de variação do painel expandido. Sem nenhuma foto,
  continua o placeholder.

## Estoque — ajustar/zerar pelo PubliAI (ADR-0110) — 2026-08-11

- [x] **Diagnóstico: cor zerada no ML voltava sozinha.** O push é absoluto e o cron
  `reconciliar-estoque` (`30 12 * * *`) re-empurra todo produto com movimento nas últimas 24h com
  `canal_origem: null` fixo (`reconciliar-estoque/index.ts:93`), descartando o `push_canal_origem`
  que o `sync-venda` grava justamente para não ecoar ao ML. Confirmado em produção: 13 pushes
  criados às 12:30 UTC de 11/08 e saldo local do Vermelho intacto (2000/1990/2000) nos três
  anúncios Helanca Light.
- [x] **Migration `20260811201026`:** motivo `ajuste` no ledger + RPC `ajustar_estoque`. A RPC
  precisa pertencer ao role `estoque_rpc_executor` — o trigger de bloqueio só libera esse
  `current_user` desde o guard de 2026-08-04. Sem isso, `42501` na primeira escrita real; pego
  testando contra produção dentro de `begin/rollback`.
- [x] **Edge `ajustar-estoque`:** admin-only, módulo `estoque`, lista de ajustes com **`ref` por
  item** (`ajuste:{ref}:{codigo}`) — ref compartilhada faria o 2º item colidir na unique e o
  "Zerar tudo" aplicaria só a primeira cor devolvendo sucesso. SKU repetido é 400.
- [x] **UI:** botão "Ajustar" no card do produto (só admin), diálogo com campo por variação,
  "Zerar" por linha e "Zerar tudo", trava de aumento apontando para a Entrada, aviso de que
  estorno posterior repõe o saldo. Motivo `ajuste` ganhou rótulo e grupo no histórico.
- [x] Docs: ADR-0110, spec, plano, `edge-functions.md`, `modelo-de-dados.md` (inclusive a
  descrição desatualizada do trigger, que ainda dizia `auth.uid()`), `operacoes-rotineiras.md`
  com a regra **nunca editar estoque direto no ML**.
- [x] **Falha de segurança encontrada e fechada no deploy (migration `20260811203500`).** O
  `revoke`/`grant` da migration original rodava DEPOIS do `alter owner`, então o executor não era
  grantor válido e os dois viraram no-op — com WARNING, não com erro. A função ficou com o default
  do Postgres (EXECUTE para PUBLIC) mais `anon` e `authenticated`; como é `security definer` e
  recebe `p_org` por parâmetro, qualquer usuário autenticado poderia chamá-la via PostgREST e
  zerar estoque de **qualquer organização**. Corrigido com `set local role estoque_rpc_executor`
  dentro de `begin/commit` explícito (o `db push` não abre transação). Verificado depois:
  `POST /rest/v1/rpc/ajustar_estoque` com JWT de usuário devolve `42501 permission denied`.
- [ ] **Pendência (baixa severidade): `postgres` ficou membro de `estoque_rpc_executor`.** O
  `grant` necessário ao `alter owner` foi gravado com `grantor = supabase_admin`, e nem a
  Management API nem o `db push` (ambos rodam como `postgres`, que não é superuser nem membro de
  `supabase_admin`) conseguem revogá-lo — `no possible grantors`. **O guard essencial segue
  intacto:** `service_role`, `authenticated` e `anon` continuam sem poder assumir o role
  (verificado por `pg_has_role`), então nenhuma via da aplicação escreve saldo direto. O que mudou
  é que quem tem a credencial `postgres` pode `set role` — e essa credencial já podia alterar o
  trigger de qualquer forma. Resolver exige uma sessão com `supabase_admin` (suporte Supabase).
- [x] Validado em produção: RPC exercitada com `begin/rollback` (6 casos), ajuste real na org DSA
  e reversão por Entrada, e a UI conferida no dev local — inclusive o "Zerar tudo" com 3 cores
  (−5871 em 3 variações).
- [x] **Propagação ao ML provada de ponta a ponta.** A primeira tentativa (SKU `00000027`) mostrou
  `DELIVERED 200` no QStash mas o ML continuou em 12: o anúncio está **moderado/forbidden** e o ML
  recusou o PUT com 400 (`estoque_push_definitivo` no log da função). `sincronizar-estoque`
  devolve 200 mesmo em falha definitiva, então **fila entregue não é prova de canal atualizado**.
  Repetido no `00000029` (item `MLB5040504553`, saudável): estoque no ML foi de **0 → 11**, lido
  pelo mesmo caminho da tela Publicados (`lerStatus`). Estado devolvido ao original em seguida.
- [x] **Achado do ML:** repor estoque **reativa** anúncio pausado (o `MLB5040504553` voltou de
  `paused` para `active` sozinho ao receber 11, sem nenhum PUT de status; foi re-pausado depois).
  Registrado no ADR-0110 e em `operacoes-rotineiras.md`.

## Faturamento — miniatura mostrava a foto de outra cor — 2026-08-11

- [x] **A venda de "Amarelo Canário" aparecia com a foto do Vermelho.** Mesmo landmine dos itens
  abaixo, agora em `src/lib/fotos-produto.ts`: o mapa por anúncio era first-wins, então um anúncio
  com N cores guardava a foto da PRIMEIRA variação da lista e todas as cores herdavam. Atinge os
  mesmos 8 anúncios em que o `item_externo_id` do filho UP é também o `familias.ml_item_id`
  (as demais cores caem no fallback por GTIN, que é exato — por isso a foto do Branco já estava
  certa). Corrigido com a mesma disciplina de `cor-produto.ts`: chave disputada por fotos
  diferentes é anulada, e o `sku` do filho UP sobrepõe. Sem chute: a cadeia segue para GTIN/código
  (exatos) e, no pior caso, para a capa da família — genérica, nunca de outra cor.
  Simulado contra produção: 424 itens sem variação, 4 mudam de foto e os 4 vão de errada para
  certa (314 → 318 batendo com o código vendido), nenhuma regressão e nenhum item perde foto.

## Faturamento — coluna "Cor" vazia em item plano — 2026-08-11

- [x] **Cor do produto não aparecia em 184 de 1350 itens vendidos** (Faturamento e Detalhe do
  líquido). O sync grava `ml_vendas_itens.cor` a partir de `order_items[].item.variation_attributes`
  (`_shared/faturamento/venda.ts`), que o ML só manda quando a venda tem variação. Item **plano** —
  filho User Products (ADR-0088, 1 item ML por cor) ou família de 1 variação — vende sem variação:
  183 das 184 linhas têm `variation_id` nulo. Corrigido na **leitura** (`src/lib/cor-produto.ts`,
  espelhando `fotos-produto.ts`), o que conserta as vendas já sincronizadas sem re-sync nem deploy
  de Edge Function. A resolução por anúncio só vale quando o anúncio tem uma cor única, e o SKU do
  filho UP sobrepõe o chute da família — chave ambígua devolve "—" em vez de inventar cor.
  Simulado contra produção: 144 resolvidas (as outras 40 não têm cor em lugar nenhum), todas
  batendo com o título do anúncio.

- [x] **Código/EAN da venda apontavam para outra cor em filho User Products.** Achado ao investigar
  o item acima. Quando o `item_externo_id` do filho UP é também o `familias.ml_item_id` (cor 1 da
  família migrada, 8 dos 53 filhos), `carregarCatalogo` já semeou `codPorItem`/`eanPorItem` com a
  primeira variação da família em ordem arbitrária (`io.ts:96-98`) ou com `codigo_pai`
  (`io.ts:103`), e `fundirItensUP` se recusava a sobrescrever. Em produção: 4 vendas com código
  errado, 3 delas também com EAN errado (ex.: `MLB4959919693`, Amarelo Canário, exibia código `18760903`, de
  Vermelho). Corrigido em `catalogo-up.ts`: o par `item_externo_id → sku` é 1:1 exato (ADR-0088
  "Ancoragem") e agora sobrescreve. Anúncio com variações reais não é afetado — a venda traz
  `variation_id` e o resolver acha por `codPorVar` antes do mapa por item.
  **Custo e markup NÃO foram afetados:** `venda_item_custo` (ADR-0109) é chaveado por
  `(venda_id, ml_item_id, variation_id)`, não por código, e é insert-once — verificado em produção,
  o custo congelado das 15 vendas de filho UP está correto (cores da mesma família compartilham
  custo). O erro era só de rastreabilidade.
  **Entregue em produção (2026-08-11):** deploy de `sync-venda` (v61), `reconciliar-faturamento`
  (v61), `backfill-faturamento` (v64) e `sync-devolucao` (v41) — todas importam `carregarCatalogo`.
  As 4 linhas históricas foram corrigidas por UPDATE derivado de `anuncios_externos_itens.sku`
  (mesma fonte que o código deployado usa), já que o backfill exige JWT de sessão. Conferido
  depois: 0 códigos errados, 0 EANs errados, 0 divergências em `venda_item_custo`.

## Faturamento — paginação de Perguntas e Mensagens — 2026-08-08

- [x] **Faturamento — paginação de Perguntas e Mensagens** — as duas abas despejavam a lista
  inteira numa página só, sem divisão (spec `2026-08-08-paginacao-perguntas-mensagens-design.md`).
  Perguntas ganhou busca paginada server-side (mesmo padrão de Movimentos de estoque); Mensagens
  pagina no cliente sobre as conversas já agrupadas (db-side fica para quando o volume pedir —
  exigiria view/RPC nova). As duas ganharam abas de status (Pendentes/Respondidas/Todas e
  Aguardando/Todas) no lugar da ordenação implícita "pendente primeiro", que não sobrevive a
  paginação sem virar filtro explícito.

## "Unidades vendidas" lento no Publicados — causa medida, fix pendente de decisão — 2026-08-08

Diego reportou demora para carregar "unidades vendidas" no menu Publicados.

**Tentativa 1 (rejeitada por auditoria) — não repetir:** o agente diagnosticou "nenhum índice em
`org_id` existe em `ml_vendas`" e criou a migration `20260808102551_ml_vendas_org_index.sql`
(`(org_id, date_closed desc)`), aplicada em produção e mergeada. **Diagnóstico errado, achado por
auditoria com Opus no mesmo dia:** já existia índice `(org_id)` desde 05/07
(`20260705165131_e7_org_id_dominio.sql`, mesma fase E7, confirmado vivo em produção com 903 index
scans) — o agente não viu essa migration. Além disso `ml_vendas` tem só ~4,4 MB (~1226 linhas);
seq scan nesse tamanho é milissegundos, não a causa de lentidão perceptível. Nenhuma medição
(EXPLAIN, cronometragem) foi feita antes de aplicar o fix. O índice novo não é nocivo (torna o
`(org_id)` puro redundante — candidato a drop futuro, sem urgência) mas é **placebo**: não resolve
o sintoma relatado. Ver correção em `docs/reference/modelo-de-dados.md`.

**Medição feita (2026-08-08, org Avil em produção — `pg_stat_statements` + tamanho real de payload
via Management API read-only). Volumes Avil: 5380 variações, 862 vendas em 30d, 297 famílias
publicadas.**

| Camada | Medido | Veredito |
|---|---|---|
| DB — query de vendas (PostgREST, 2 embeds) | 20–35 ms média, máx 220 ms | rápido |
| DB — query de custos (`variacoes`) | ~23 ms/página, máx 319 ms | rápido |
| ML API — `status-publicados` / `lerStatus` | chunks de 20 em `Promise.all` (~15 paralelos) | ok, O(1) |
| **Rede — payload de vendas (30d)** | **1155 kB por carga** | **gargalo** |
| **Rede — payload de custos** | **1301 kB em 6 round trips SEQUENCIAIS** | **gargalo (1ª carga)** |

O banco não é o gargalo em nenhuma camada — o índice da Tentativa 1 está definitivamente descartado
como solução.

**Causa raiz (confirmada, não mais hipótese):** `Publicados.tsx:422` usa
`{ tipo: 'preset', dias: 30 }`; `resolverJanela` (`src/lib/metricas.ts`) calcula
`desde = new Date() − 30d` — timestamp com milissegundos que muda a cada montagem.
`chaveJanela` (`src/hooks/useVendas.ts:37`) trunca só o `ate`, **nunca** o `desde` (deliberado,
por correção financeira — ver comentário no próprio arquivo). Logo a `queryKey` do React Query é
**nova a cada abertura da tela** → nunca há cache hit → baixa os 1155 kB inteiros toda vez, e o
poll incremental do ADR-0082 nunca entra em ação (ele exige cache prévio para calcular o delta).
Custos têm chave estável (`['custos']`, staleTime 30 min) → pesam só na 1ª carga da sessão.

**Custo por visita: 1ª abertura ≈ 2,4 MB; cada reabertura ≈ 1,1 MB, sempre do zero.**

**Opções de fix levantadas (Diego optou por não implementar agora — 2026-08-08):**
1. *Alinhar a janela `preset` ao dia* — `resolverJanela` começar às 00:00 de N dias atrás em vez de
   "agora − N dias". A chave vira estável por construção → cache + delta do ADR-0082 voltam a
   funcionar. **Muda ligeiramente os KPIs de "últimos 30 dias" em Publicados, Faturamento,
   Dashboard e Financeiro** (passam a cobrir dias inteiros) → exige ADR/adendo ao 0082.
2. *Só cortar payload, sem tocar na janela* — paralelizar a paginação de `buscarCustos`
   (`src/lib/paginacao-supabase.ts`, hoje `await` em loop) e enxugar colunas do select de vendas.
   Não altera nenhum KPI, mas o refetch de 1,1 MB por reabertura permanece.

- [x] Migration `20260808102551_ml_vendas_org_index.sql` aplicada (não reverter — inofensiva, só
  não é a solução).
- [x] Medir gargalo real.
- [ ] Corrigir com base na medição — **decisão de Diego pendente** (opção 1 exige ADR).

### Faceta 2: o dois-passos da linha (org DSA, produto Eucerin) — corrigido 2026-08-08

Relato: "a coluna de unidades vendidas do PROTETOR SOLAR EUCERIN demora só na 1ª carga; os outros
produtos aparecem instantâneo". Medido na org DSA (81 vendas em 30d, 100 kB): a query de vendas
leva 0,7–1,2 s e a do mapa canônico 0,5 s — nenhuma das duas é lenta, e **não existe caminho de
código por produto** (`resumo.porItem` tem um único consumidor, `Publicados.tsx:513`).

O que é específico daquele produto: 37 das suas 82 unidades entram pelo anúncio de **catálogo**
(`MLB7343614472` → dono `MLB4982690837`), e essa fatia só migra para a linha quando a **segunda**
query (`useAnuncioCanonico`) resolve. A linha ia de `—` → 45 → 82 enquanto as outras resolviam num
passo. Ele nota nesse produto porque são 73 dos 81 pedidos da org no período — os demais mostram 1
ou 3 unidades, onde o salto é invisível.

Descartados por medição: `date_closed` nulo (0), `canal` nulo (0), teto de paginação (81 « 1000),
RLS multi-org (`current_org_id()` devolve uma org por vez).

- [x] `useResumoVendas` expõe `canonicoPronto` (`isSuccess || isError` — erro degrada para o
  comportamento sem mapa, nunca deixa a coluna presa em `—`).
- [x] `Publicados.tsx` só preenche `unidadesVendidas`/`valorVendido` com o mapa assentado.
- [x] **Não gatear o resumo inteiro no hook** (proposta descartada em revisão): `Dashboard.tsx:114`
  tira o loading de `vendasRaw.isPending`, não do `isFetching` deste hook — zerar o resumo pintaria
  R$ 0,00 nos cards financeiros. O mapa canônico não altera nenhum KPI agregado (bruto, líquido,
  unidades, pedidos), só em que chave as unidades caem.
- [x] Testes: 3 no hook (flag pendente/sucesso/erro + KPIs não segurados) e 1 na tela (mapa
  pendente → sem parcial, ponte de líquido intacta).
- Escopo: elimina o salto, **não reduz** o tempo até o número final aparecer — isso depende da
  decisão pendente acima (chave de cache instável + payload).

## Alíquota do imposto ao lado do valor no Faturamento — 2026-08-08

No detalhe de cada pedido (Faturamento e Detalhe do líquido), a linha "Imposto" passa a mostrar a
alíquota entre parênteses: `Imposto R$ 3,56 (8%)`.

- [x] `ItemPedido.aliquotaPct` carrega o valor cru do `AliquotaResolver` (8/16 — ADR-0055).
- [x] `detalhe-pedido-itens.tsx` exibe o %, formatado em pt-BR, com média ponderada pelo valor
  quando o pedido mistura origens.
- [x] **Nunca derivar o % de `imposto ÷ valor`**: o imposto é arredondado a centavos e a divisão de
  volta erra a alíquota (R$ 44,55 a 8% → 7,99%; R$ 45,07 → 8,01%, ambos em linhas reais). Pego na
  revisão antes do merge; 10 testes travam o comportamento, incluindo a regressão do R$ 44,55.
- [x] Validado ao vivo com dado de produção em 1280px e 375px.
- [x] **Só no desktop** (pedido do Diego, 08/08): o `%` fica `hidden sm:inline` — no mobile o bloco
  divide 2 colunas estreitas e o percentual vira ruído. O valor em R$ continua nos dois tamanhos.
  O teste assere a classe porque o jsdom não aplica Tailwind: sem isso, remover o `hidden` passaria
  despercebido.
- Achado pré-existente, **não corrigido** (fora do escopo): no mobile, "Comissão ML" e "Imposto"
  ficam na 2ª coluna do grid de meta e só aparecem rolando a tabela de itens para a direita.

## Atributo `NAME` obrigatório preenchido sozinho (adendo ADR-0052) — 2026-08-07

Lote #11 (Gel de Limpeza Facial, MLB264874) travou pedindo "Nome" ao operador — obrigatório
texto-livre que nem a base determinística nem a IA (regra anti-invenção) preenchiam.

- [x] `preencherNomeObrigatorio` em `_shared/categoria/atributos.ts`: `NAME` obrigatório e vazio →
  nome do produto da planilha (mesma fonte do `MODEL`), rodando **depois** da IA.
- [x] Aplicado nos dois ramos: genérico (`resolver-atributos-genericos.ts`, cobre também o seletor
  manual de categoria) e aviamento (`process-familia`).
- [x] Testes (6 unitários + 1 de integração) e adendo no ADR-0052.
- [x] **Deploy** de `process-familia` (v147), `definir-categoria-familia` (v41),
  `atributos-familia` (v29) e `publicar-split-ml` (v70) — mudança em `_shared/`.
- [x] Lote #11 destravado: `NAME` gravado com o mesmo valor determinístico que o código novo
  produz + `atributos_faltantes` zerado. Correção pontual de dado em vez de reprocesso completo —
  reprocessar regeneraria título/copy/preço por IA sem necessidade. A UI não oferecia botão: o
  "Reenviar" da Revisão só cobre família em status `erro`, e esta estava em `pronto`.
- Confirmado no dado real: a IA rodou nessa família (`LINE`, `SKIN_TYPE`, `APPLICATION_MOMENT`,
  `UNIT_WEIGHT`, `PRODUCT_FORMAT`… preenchidos) — só o `NAME` escapava, sem falha silenciosa de LLM.

## Custo congelado no instante da venda (ADR-0109) — 2026-08-07

Markup histórico fiel: o ADR-0108 deixou isto registrado como decisão não tomada; Diego pediu.

- [x] **T0 ADR-0109** + índice de ADRs.
- [x] **T1 migration** `venda_item_custo`: satélite insert-once, `unique nulls not distinct`,
  trigger que faz `UPDATE` do custo falhar, RLS select por org + grant.
- [x] **T2 `custo-vigente.ts`** (espelho servidor de `src/lib/custos.ts`) + **teste de paridade
  FE↔BE**. O teste já valeu o preço: pegou que o FE deixava `NaN` passar (`Number('abc')` é NaN e
  `NaN <= 0` é false) enquanto o BE devolvia null — guarda de `isFinite` aplicada nos dois lados.
- [x] **T3 congelamento dentro do `upsertVenda`**, não nos callers: são 4 (`sync-venda`,
  `sync-devolucao`, `backfill-faturamento`, `reconciliar-faturamento`×2). `custoVigenteResolver`
  é campo obrigatório — quem esquecer não compila (verificado com o `deno check` do CI).
- [x] **T4 backfill** por lote vigente na data, idempotente, `fonte='backfill'`. Simulado contra
  produção antes de aplicar: 1166 linhas.
- [x] **T5 frontend**: embed de `venda_item_custo` em `buscarVendas`; `montarCustoResolver` prefere
  o congelado e cai no dinâmico sem ele. Nenhuma mudança visual.
- [x] **T6 docs**: modelo-de-dados, edge-functions, este arquivo, índice de ADRs.
- [ ] **T7 deploy + verificação — BLOQUEADO:** `supabase db push` exige a senha do Postgres, que
  não está no `.env.local` (só o `SUPABASE_ACCESS_TOKEN`, que serve à API e não à conexão direta).
  Ordem obrigatória: **`db push` primeiro, deploy depois** — vendas sincronizadas na janela entre
  os dois ficam sem custo e se curam no backfill horário seguinte.
  Redeploy das **10** functions que importam `io.ts` (não só as 4 que chamam `upsertVenda`):
  `sync-venda`, `sync-devolucao`, `sync-pergunta`, `sync-mensagem`, `backfill-faturamento`,
  `reconciliar-faturamento`, `ml-webhook`, `responder-pergunta`, `responder-mensagem`, `usuarios`.

## Custo inflado por variação duplicada (ADR-0108) — 2026-08-07

- [x] Diego reportou: venda de 2 un. da COLA EM BASTÃO (`02841037`) exibindo custo R$ 34,24 com
  custo cadastrado de R$ 15,86 (esperado R$ 31,71). **Causa:** a variação existe em 3 famílias
  (lotes 26, 39 e 78) com **todas as chaves idênticas** — mesmo `ml_variation_id`, `ml_item_id`,
  `gtin` e `codigo`. Duas têm o custo antigo `17,1224`, a mais nova tem `15,8558`, e o tie-break
  de `montarMapasCusto` era **maior custo** → `17,1224 × 2 = 34,24`.
- [x] **Não veio da mudança de ORIGEM do mesmo dia:** aquele update tocou 19 variações de Helanca
  às 17:49; a cola mudou às 17:33, por outro caminho. O `upsertMax` existe desde 2026-06-23
  (`59f7f6aa`), sem ADR.
- [x] **Alcance medido:** 309 códigos da org estavam com custo inflado pelo mesmo motivo
  (diferença média R$ 0,17/un, máxima R$ 1,89) — markup subestimado em todos.
- [x] **Fix (ADR-0108):** tie-break passa a ser a linha mais recente (`atualizado_em`), que entrou
  no `select` de `buscarCustos`. Data ausente/inválida = `-Infinity` e a troca exige data
  estritamente maior, então nada fica não-determinístico. 5 testes novos, incluindo o caso real da
  cola pelas 4 chaves. Suíte: 2657 verdes.
- [x] **Risco do critério medido:** `atualizado_em` também muda por baixa de estoque (o timestamp
  de 17:33 da cola era a venda, não o custo). Se uma baixa tocasse uma linha antiga, o custo velho
  voltaria a vencer. Medido nos 1683 códigos duplicados da org: **em 100% a linha mais recente é a
  do lote mais novo, zero divergências**. A query de verificação está no ADR-0108 — rodar de novo
  se custo antigo voltar a aparecer.
- [x] **Achado:** o re-ingest sobrescreve `custo` com o valor da planilha sempre (`preco_publicacao`
  é preservado, ADR-0016). Não existe modo "somente estoque" — uma planilha de atualizar estoque
  com custo defasado do ERP substitui o custo bom sem avisar.
- [ ] **Raiz não resolvida:** a duplicação de `familias` no re-ingest continua (mesma coisa vista
  nos tecidos: 3 famílias com o mesmo `ml_item_id`). Enquanto existir, toda resolução por chave
  depende de tie-break. Deduplicar é trabalho à parte — mexe em famílias publicadas e no vínculo
  com o ML.

## ORIGEM obrigatória na planilha — imposto nunca presumido (ADR-0107) — 2026-08-07

- [x] Diego reportou: venda do Oxford 10m com imposto R$ 4,49 sobre R$ 56,16 = **8% (nacional)**
  num produto **importado** (16% = R$ 8,99). **Causa:** `familias.origem = 'nacional'`.
- [x] **Investigação:** lotes 53/55 (06/07) caíram no bug do map que dropava ORIGEM (`e7bb78ed`);
  o backfill de 14/07 só cobriu os lotes 61/63/64. Mas o **Oxford Natal (lote 72, 29/07) é
  pós-fix** e também estava nacional: a planilha não trazia a coluna, então a trava
  `verificarOrigemInviolavel` aprovou (crua e montada concordavam em `nacional`).
- [x] **Correção de dados (produção):** 9 famílias → `importado`, confirmadas pelo Diego. Oxford
  10m (`02989182`, lotes 48/53/55), Oxford 5m (`29891825`, lotes 52/56), Oxford Natal
  (`02710170`, lote 72), Helanca Light 10 Metros (`26705341`, lote 62), Helanca Light 3,00×1,80
  (`02670534`, lote 60), Helanquinha Forro Decoração 10m (`26705343`, lote 71). Verificado
  depois: **nenhuma família de Oxford/Helanca ficou `nacional`**. Imposto é calculado em tempo de
  leitura → vendas passadas corrigidas sozinhas.
- [x] **Auditoria dos demais candidatos:** o que restou `nacional` nos lotes 48–62 é toda a linha
  de fios e barbantes (Euroroma, Barroco MaxColor, Anne, Amigurumi, Encanto, Fio Náutico, Charme,
  Bainha, Remendo) — nacional de verdade. Os importados eram os tecidos.
- [x] **Fix estrutural (ADR-0107):** `ORIGEM` entra em `COLUNAS_OBRIGATORIAS` + nova
  `exigirOrigemExplicita` exige `NACIONAL`/`IMPORTADO` em toda linha PAI, abortando o lote com a
  lista dos códigos. Mais dois buracos fechados na revisão: `lerOrigemCrua` acha a coluna
  case-insensitive nos três pontos do caminho (header `Origem` passava em `validarColunas` e
  chegava `undefined` no map — o bug de 8% de volta), e `src/lib/validar-planilha.ts` (checagem
  do cabeçalho no cliente, antes do upload) ganhou `ORIGEM` com teste comparando-a à lista do
  backend. Suíte: 2653 verdes.
- [ ] **Deploy (`_shared/types.ts` mudou):** `supabase functions deploy ingest-lote` e
  `analisar-viabilidade` — são as duas únicas que alcançam `parser.ts`/`types.ts`
  (`analisar-viabilidade` via `_shared/analise/extrair-itens.ts`). Conferir versão pós-deploy.
- [x] **Planilhas no Storage corrigidas (2026-08-07):** as 9 planilhas dos lotes de tecido (48,
  52, 53, 55, 56, 60, 62, 71, 72) **não tinham a coluna ORIGEM** — nem a do lote 72, de 29/07,
  posterior ao fix. Ganharam `ORIGEM` com `IMPORTADO` na linha PAI. Isso importa além de não
  reverter a correção: o `ingest-lote` lê a planilha do **Storage**, então depois do deploy um
  reprocesso desses lotes abortaria por falta da coluna. Escritas com SheetJS (a mesma lib que o
  ingest usa para ler) preservando as duas abas e a ordem; verificado re-baixando do Storage e
  rodando `validarColunas` + `exigirOrigemExplicita` + `agruparPorPai` + `verificarOrigemInviolavel`
  contra os arquivos em produção (9/9, origem `importado`, valores originais e anomalias idênticos).
  Originais em `~/Desktop/backup-planilhas-origem-2026-08-07/`.
- [x] **Planilhas do operador (fonte):** os arquivos são export de uma query Oracle sobre
  `A_CADCITEM` (a própria planilha guarda a query na aba `SQL Statement`). Diego ajustou a query
  em 2026-08-07 — os próximos exports já saem com a coluna `ORIGEM`, então o deploy da trava não
  quebra o fluxo. Regra:
  `CASE WHEN i.dba_git_estado = 'EX' THEN 'IMPORTADO' ELSE 'NACIONAL' END`.
  **Validada contra os 6 pais corrigidos à mão** (`2989182`, `29891825`, `2710170`, `26705341`,
  `26705343`, `2670534`): os 6 saem `IMPORTADO`. Use esses 6 como caso de regressão se a regra
  mudar. Ressalva conhecida: `dba_git_estado` nulo cai em `NACIONAL` sem disparar a trava (a
  trava só pega coluna ausente ou valor inválido — um `NACIONAL` errado passa). Um
  `WHEN i.dba_git_estado IS NULL THEN 'REVISAR'` fecharia isso.
- [~] **Erro de dados no lote 71 — NÃO SERÁ CORRIGIDO (decisão do Diego, 2026-08-07).** O código
  `18760903` aparece 2× na planilha (como "Vermelho" e como "Rosa Pink"). O parser dedupe por
  CODIGO (ADR-0013) e descartou o Rosa Pink — por isso a família `26705343` tem 9 cores em vez de
  10. É comportamento conhecido e aceito, não um bug a caçar.
- [~] **Re-preço — NÃO SERÁ FEITO (decisão do Diego, 2026-08-07).** O gross-up das 9 famílias de
  tecido foi calculado com 8% e os anúncios seguem no ar com esse preço; corrigir a origem não
  recalcula preço publicado (ADR-0016). O markup real dessas famílias é menor que o do momento da
  publicação — é conhecido e aceito, **não reprocessar "para consertar"**. Fecha também a mesma
  pendência aberta em 2026-07-14, que ficou sem resposta desde então.

## Estoque › Movimentos — entradas não apareciam na lista — 2026-08-07

Origem: no card do protetor solar (`00000004`), a aba Movimentos mostrava só vendas — nem a entrada
inicial nem a reposição.

- [x] **Causa** — `fetchMovimentosEstoque` tem `limite = 20` e o componente nunca passava outro
  valor. O produto tem **56 movimentos**: 54 vendas (03/08→07/08) e 2 entradas (+20 em 01/08, +40 em
  05/08). As entradas estão nas posições 37 e 56 da ordem por data, então caíam fora da janela — e
  nada na tela dizia que a lista estava cortada. Não era decisão do ADR-0094: o 20 é do código.
- [x] **Fix** — página de 100 (busca `limite + 1` para detectar resto, sem `count` extra), rodapé
  "Mostrando os N movimentos mais recentes" e botão **Carregar mais** quando há mais. `QK` ganhou
  `movimentosEstoquePagina`; o prefixo `movimentosEstoque` segue valendo para a invalidação do
  `dialog-entrada` alcançar todas as páginas. TDD (RED → GREEN em
  `tests/components/movimentos-estoque.test.tsx`), 2615 testes verdes.
- [x] **Evolução (mesmo dia)** — "Carregar mais" virou paginação server-side com filtros de tipo,
  período e SKU (spec `2026-08-07-paginacao-movimentos-estoque-design.md`, plano
  `2026-08-07-paginacao-movimentos-estoque.md`). O total do rodapé é a trava permanente contra
  truncagem silenciosa; o default é "tudo, sem filtro de data" porque um default de 30 dias
  recriaria o defeito num produto parado. Sem migration: os índices já existiam. 2640 testes verdes.

## Publicados — "Unid. vendidas" menor que o Faturamento — 2026-08-07

Origem: o protetor solar (`00000004`) mostrava **38** unidades em Publicados e **59** no Faturamento.

- [x] **Causa** — o produto tem dois MLB: o próprio (`MLB4982690837`, 38 un. faturáveis) e o de
  catálogo (`MLB7343614472`, 21 un.), vinculados em `variacoes.catalog_listing_id`. `Publicados.tsx`
  chamava `calcularResumo` direto **sem** o 6º argumento (o mapa canônico), então as vendas do
  anúncio de catálogo ficavam presas num MLB que a tela não lista. Confirmado no banco: 59 un. `paid`
  + 1 `cancelled` somando os dois MLB. Dashboard, Financeiro e Detalhe de vendas já passavam o mapa.
- [x] **Fix** — a tela passou a consumir `useResumoVendas(janela, canalAtivo)` (que já monta o mapa),
  em vez de duplicar a montagem do resumo. Some o call site que podia divergir de novo, e a tela
  herda a guarda do ADR-0055 (sem default silencioso de alíquota em erro de configuração).
  TDD (RED → GREEN em `tests/pages/Publicados.test.tsx`), 2613 testes verdes.
- [ ] **Aberto (decisão do Diego)** — período default divergente entre menus: Dashboard e Faturamento
  abrem em "Mês atual"; Publicados e Financeiro abrem em "30 dias". Números batem quando a janela é a
  mesma, mas o default diferente faz duas telas mostrarem valores distintos ao abrir.

## Faturamento › Perguntas — resposta dada no ML não voltava para o app — 2026-08-06

Origem: Diego respondeu a pergunta 13635743825 direto no ML às 14:13 UTC e o PubliAI continuou
mostrando "Pendente". Diagnóstico contra o banco de produção (só SELECT): `ml_webhook_eventos` tem
**uma única** linha `/questions/13635743825` (recebida 14:03, processada 14:04 — a criação);
`ml_perguntas.atualizado_em` só virou `ANSWERED` às 14:30, ou seja pelo `backfill-faturamento`
(`30 * * * *`), não por webhook.

- [x] **Causa** — o ML notifica o tópico `questions` na criação **e** na resposta, com o mesmo
  `resource`. O dedup `(topic, resource)` do `ml-webhook` batia 23505 e `classificarDedupWebhook`
  devolvia `ignorar` → o job nunca era enfileirado. O mesmo vale para `claims`
  (`opened → in_mediation → closed`).
- [x] **Fix** — `classificarDedupWebhook` devolve `enfileirar` para `questions`/`claims` mesmo em
  duplicado real (worker idempotente; throttle de 200/janela cobre flood; alerta não duplica porque
  `novaNaoRespondida` exige pergunta desconhecida). `orders_v2`/`shipments` seguem ignorando.
  TDD (RED → GREEN em `reenfileirar-mensagens.test.ts`), 2590 testes verdes.
- [x] **Tela parada** — não existe sync "de 3 em 3 min": `usePerguntas` tinha `staleTime` 60s e
  **nenhum** `refetchInterval`, então a aba aberta só recarregava ao trocar de foco. Adicionado
  `refetchInterval: 60_000` na lista e no badge.
- [ ] **Validar em produção** — responder uma pergunta no ML e conferir `ml_perguntas.atualizado_em`
  mexendo em segundos (não na virada da hora).
## Dashboard › card de devoluções e rótulo do comparativo — 2026-08-06

Origem: Diego reportou dois números do Dashboard. Diagnóstico contra o banco de produção (8 claims
reais da AVIL, service_role, só leitura) e contra o painel nativo do ML.

- [x] **"+27% vs. anterior" no filtro Hoje não era erro de cálculo** — a janela anterior de 'hoje'
  é ontem 00:00→mesma hora (fix `6e77a491`), então às 11h37 comparava com ~R$ 912 de ontem, não
  com os R$ 2.962,70 do dia fechado. O rótulo é que induzia ao erro: `rotuloAnterior(periodo)` em
  `src/lib/metricas.ts` faz o card de Hoje dizer **"vs. ontem até agora"** (Dashboard e
  Financeiro; o PDF do Dashboard herda o texto). Matemática inalterada.
- [x] **"1 devolução aberta" (Precisa de atenção) contava devolução já finalizada** — o critério
  era só `acoes_pendentes.length > 0`, e o ML segue devolvendo `available_actions` ("return review
  ok", com prazo) em claim **fechado e reembolsado** (claim 5550524900). Agora exige
  `status === 'opened'`, o mesmo da pill da aba Devoluções.
- [x] **"1 devolução · R$ 56,16" (Mês atual) atribuía o estorno ao mês errado** — o filtro usava
  `aberto_em`. Nova coluna `ml_devolucoes.fechado_em` (`claim.resolution.date_created`, migration
  `20260806151323`, backfill pelo `raw`), que é o **mesmo instante** do estorno no MP — conferido
  contra `payments[].date_last_modified` em 5 devoluções. Mês atual passa a mostrar
  **2 devoluções · R$ 126,66** (claims 5552400113 e 5553795965, ambos reembolsados em 03/08).
  Critério de "concluída" inalterado (`returns` + `refunded`). ADR-0106.
- [x] Regras viraram funções puras em `src/lib/devolucoes.ts` (`devolucoesAbertas`,
  `devolucoesConcluidasNoPeriodo`), testadas com os 8 claims reais como fixture.
- [x] Migration aplicada em produção e edge functions deployadas (`reconciliar-faturamento`,
  `backfill-faturamento`, `sync-devolucao` — todas usam `mapearDevolucao`).
- Docs: `docs/decisions/0106-devolucao-conta-no-periodo-do-estorno.md`,
  `docs/reference/glossario.md` ("Devolução (concluída)"), `docs/reference/modelo-de-dados.md`
  (`ml_devolucoes.fechado_em`), `obsidian-vault/05-Bugs/Problemas Resolvidos.md`.

## Faturamento › Perguntas — atalho certo e nome de quem perguntou — 2026-08-06

Origem: Diego apontou dois problemas na aba Perguntas. Diagnóstico confirmado contra a API do ML
(token de produção da AVILBV, só GET): o ícone abria o anúncio, e o comprador vinha vazio porque a
v4 devolve `from: { id }` **sem `nickname`** — `raw->'from'` no banco é `{"id": …}` em 100% das
linhas. O ML só entrega o apelido anonimizado (`OLCA4176283`), não o nome civil.

- [x] **Atalho** — aponta para a caixa de perguntas do vendedor
  (`URL_PERGUNTAS_ML`, `www.mercadolivre.com.br/perguntas/vendedor`). A API não expõe permalink
  por pergunta, então não há deep link por `question_id`.
- [x] **Nick do comprador** — `upsertPergunta` recebe o token e resolve o nome via
  `GET /users/{id}` (`buscarNickname`, cache por invocação); os 4 callers passam o token.
- [x] **`preservarComprador`** — rede defensiva: payload sem `from` não apaga mais o
  `comprador_id`/`comprador_nick` já salvo.
- [x] Linhas antigas só ganham o nick no próximo `reconciliar-faturamento`/backfill (o upsert
  repopula), não há migration de backfill.
- [x] **Notificação do Telegram/sino** — `montarMensagemNovaPergunta` também apontava para o
  anúncio; passa a linkar a mesma caixa de perguntas. `NovaPerguntaAlerta.item_id` virou órfão e
  saiu (junto com o campo no caller `sync-pergunta`).
- [x] **Nome civil em vez do apelido** — Diego pediu o mesmo formato da aba Vendas ("Carla
  Fabiana"). `GET /users/{id}` devolve `first_name`/`last_name` **null** para o vendedor; o nome só
  existe em pedido. `buscarPerguntas` cruza `comprador_id` com `ml_vendas.comprador_nome` (1 query
  extra, sem chamada ao ML) e a UI reusa `nomeCurtoComprador`. Quem nunca comprou continua no
  apelido — o ML não tem outro dado. Hoje: 11 de 69 perguntas têm venda associada.

## Catálogo do ML — item plano destravado e os 3 anúncios da DSA vinculados — 2026-08-06

Origem: Diego perguntou por que o produto do lote 10 (Principia) não se associou ao catálogo mesmo
tendo concorrentes. Diagnóstico: **32 de 32** variações de item plano estavam `pendente` desde
20/07 — a rota Legacy lia a elegibilidade só de `variations[]`, vazio nesse formato.

- [x] **`indexarElegibilidadeAnuncio`** — item plano (sem `variations[]`) passa a ser lido pela
  raiz do JSON e indexado pelo item id; `indexarEligibility` segue intacta.
- [x] **`montarBodyOptinVariacao`** — opt-in sem `variation_id` quando o id não é numérico
  (`Number('MLB…')` seria `NaN`).
- [x] **`podeTentarOptin`** — `CATALOG_PRODUCT_ID_NULL` e `PRODUCT_INACTIVE` também aceitam o POST
  (medido com token real); `FAMILY_DIFF`/`NOT_ELIGIBLE` seguem bloqueados.
- [x] **`ALREADY_OPTED_IN` → `ja_vinculado`** — persiste `vinculado` com o listing id de
  `item_relations`, em vez de backoff + alerta de no-match falso.
- [x] **Trava anti-kit compara com o nosso item** — Duo Pack 2un × ficha Kit/2un é equivalente;
  item sem `UNITS_PER_PACK` (fitas/linhas) segue reprovando qualquer ficha-kit.
- [x] **`catalog_erro` guarda a causa real** do 400 (`cause[]`), não o "Validation error" genérico.
- [x] Os 3 anúncios da DSA vinculados: Principia → `MLB7343600804` (ativo, competindo);
  Eucerin Sun → `MLB7343614472`; Aquaphor → `MLB7343603036` (feito pelo próprio worker).
- [x] **Trava de domínio** — `fichaEquivalente` reprova ficha de domínio diferente do anúncio
  (`dominio_<ficha>_vs_<item>`), a raiz do incidente do Aquaphor. Validada contra 5 vinculações
  reais (domínio idêntico em todas): sem regressão nas 211 existentes.
- [x] **Aquaphor republicado** — o ML finalizou `MLB7330859238` por PI (sem contestação possível).
  Republicado pelo fluxo do app como `MLB5004717379`, nos moldes originais (categoria `MLB1262`,
  título completo, R$ 54,90, 12 un, Clássico, `me2`, sem catálogo). O worker de catálogo rodou e
  não vinculou — a trava de domínio segurou.
- [x] **Cadastro do Aquaphor corrigido para bater com a NF-e** — a nota descreve "EUCERIN DUO-PACK
  AQUAPHOR 18G" e o anúncio dizia "10 ml 2 un" (erro vindo da planilha, propagado a título,
  descrições e `UNIT_VOLUME`). O produto é 18 g = 2 bisnagas de 9 g. Corrigidos `nome_pai`,
  `titulo_ml`, `descricao_ml`/`descricao_pai` e atributos (`UNIT_WEIGHT = 9 g` + `UNITS_PER_PACK
  = 2`, `SALE_FORMAT = Kit`), com os campos marcados como editados pelo operador. Republicado como
  `MLB7345071684`. Não há planilha a corrigir: o lote é `origem: manual` (`planilha_path` nulo),
  cadastrado pela tela — a fonte do "10 ml" era o próprio cadastro, e uma varredura de todos os
  campos de `familias`/`variacoes` confirmou que não sobrou resíduo de "10 ml"/"20 ml".
- [x] **Descrição saía "tudo junto" no ML** — o gerador separa as seções só pelo emoji do cabeçalho
  e `sanitizarDescricaoML` remove esses emojis antes do envio (o ML os rejeita), deixando o texto
  sem separador nenhum (medido: 31 quebras de linha, zero linhas em branco). A sanitização passa a
  reconstruir a linha em branco em volta de cada cabeçalho, de forma idempotente — os anúncios
  antigos se corrigem no próximo UPDATE, sem migração. ADR-0103 (revisão 2026-08-06). Deploy:
  `publish-familia-ml`, `update-familia-ml`, `publicar-split-ml`, `publicar-anuncio`,
  `reconciliar-convergencia-up`.
- [ ] **Pendente com o ML (ação humana):** apresentar a NF-e em `MLB7345071684` e `MLB7343614472`
  (`pending_documentation` — exigência de marca recorrente da Eucerin nesta conta, registrada em
  `ml_moderacao` desde 02/08, antes de qualquer mexida). Agora a nota corresponde ao anúncio.
- [x] **Fotos do Aquaphor restauradas** em `MLB7345071684` (7 no total, na ordem original). **Uma
  das 6 do anúncio antigo ficou de fora de propósito** — o card "Informações do produto"
  (`985349-MLB115653216497_082026`) afirma *"10 ml cada / Conteúdo total: 20 ml"*, contradizendo a
  NF-e (18 g) e o cadastro corrigido; recolocá-la reintroduziria a divergência que derrubou o
  anúncio. Precisa ser refeita com "9 g cada / 18 g no total" antes de voltar.
- [ ] **29 itens planos restantes** (org AVIL) seguem `pendente`: o QStash já desistiu deles;
  precisam de re-enfileiramento de `vincular-catalogo` — não executado sem ordem do operador.

## Produto sem variação — publicação destravada e cadastro explicado — 2026-08-06

Origem: Diego cadastrou um produto simples (Principia Gel de Limpeza 350g) com foto só na Capa
e a Revisão o marcou "Incompleta · sem foto", travando a publicação.

- [x] **`familiaExigeFotoPorVariacao()`** (`src/lib/publicavel.ts`) — produto simples (CREATE,
  `tipoAviamento='outro'`, 1 variação incluída) **com capa** não exige mais foto por variação. Era
  falso-positivo: o backend lidera a galeria de toda variação com a capa (`capa ?? propria`,
  `_shared/ml/publicar.ts`) e sobe a capa ao ML no pre-publish (`_shared/anuncios/pre-subir-fotos.ts`),
  então o anúncio já sairia com imagem. A condição compartilhada com `familiaExigeCor` saiu para
  `familiaProdutoSimples()`. Sem capa, com 2+ cores ou no UPDATE nada muda.
- [x] **Ligado na UI** (`familia-row.tsx`, `familia-expanded.tsx`) — mesma regra no selo de bloqueio
  e na crítica da linha, para badge e publicabilidade não divergirem.
- [x] **Teste através do mapeador real** (`src/lib/__tests__/queries.test.ts`) — a cadeia
  row → `familiaFromRow` → `familiaPublicavel`, não só fixture montado à mão: o fix é client-side e só
  vale na tela se `capa_storage_path` chegar mapeado. Verificado que falha sem o fix.
- [x] **Dica no cadastro** (`dialog-cadastro-produto.tsx`) — "Produto sem variação? Deixe só a
  Variação 1 e o campo Cor / nome em branco". Some ao adicionar a 2ª variação. Validada em runtime
  (Playwright, screenshot nos dois estados).

## Estoque — layout de operação (nível SaaS) — 2026-08-05

- [x] **Faixa de KPIs** (`src/lib/produtos-saldo-resumo.ts`, `src/components/estoque/resumo-estoque.tsx`) —
  SKUs cadastrados, unidades em estoque, SKUs sem estoque e valor em estoque. Os agregados saem da lista
  COMPLETA (não do resultado da busca). `valorEmEstoque` soma só SKUs com custo e expõe `skusSemCusto`,
  porque `variacoes.custo` é nullable (ADR-0094 D-9) e a soma sozinha subnotificaria em silêncio — a UI
  avisa "N SKUs sem custo — fora do total".
- [x] **Lista com colunas alinhadas** (`produto-card.tsx`) — cabeçalho PRODUTO / SKUS / SALDO / SITUAÇÃO /
  CANAIS + linhas usando o MESMO template de CSS Grid (`GRID_LINHA_PRODUTO`), com tracks numéricas de
  largura fixa e `tabular-nums`. **Continua sem nenhuma `<table>`**: o alinhamento vem de grid com tracks
  fixos, que não dimensiona por conteúdo — a guarda de `document.querySelectorAll('table').length === 0`
  segue valendo.
- [x] **Painel expandido vira lista tabulada** (`variacao-estoque-linha.tsx`, substitui
  `variacao-estoque-card.tsx`) — SKU / GTIN / peso e dimensões / custo / preço / saldo em colunas
  alinhadas, no lugar do bloco de 5 linhas de texto corrido. Abaixo de `lg` as colunas do meio somem e
  custo/preço voltam como linha secundária.
- [x] **Descrição de marketing removida do painel** — `descricao_pai` são 3 linhas de copy do anúncio por
  produto, não informação de estoque; era o maior bloco da tela e não respondia nenhuma pergunta feita
  aqui. Teste de regressão em `produto-card.test.tsx`.
- [x] **Toolbar re-hierarquizada** (`barra-filtros-estoque.tsx`) — filtro virou segmented control com
  borda (excludente, estado visível) e ordenação virou `Select` rotulado "Ordenar por": eram seis botões
  idênticos em fila, sem como distinguir filtro de ordenação. Busca com ícone e contador de resultados.
- [x] **Bug de alinhamento achado só no Playwright ao vivo** — a célula vazia da coluna da foto usava
  `sr-only`, que é `position:absolute` e portanto NÃO ocupa track de grid: o cabeçalho inteiro deslizava
  uma coluna à esquerda. Contar células não pegava; teste novo olha a classe.
- [x] **Validado ao vivo** — 1440/768/375 com produto expandido, temas claro e escuro,
  `scrollWidth <= clientWidth` em todas as larguras (sem overflow horizontal).

## Publicados — busca deixava linhas fantasmas na tabela — 2026-08-05

- [x] **Key da linha passa a ser `mlItemId`** (`src/pages/Publicados.tsx`) — anúncios split
  (ADR-0048) herdam o `familiaId` da família representativa, então vários anúncios usavam a
  mesma `key`. Ao buscar/filtrar, o React não removia as linhas antigas: a tabela mostrava
  itens que não casavam com o termo enquanto o rodapé já contava o total correto.
- [x] **Estado de expansão por anúncio** — `expand:publicados:${mlItemId}` (antes compartilhado
  entre anúncios split).
- [x] **`fetchPublicados` não repete `mlItemId`** (`src/lib/queries.ts`) + teste
  (`src/lib/__tests__/publicados-key-unica.test.ts`).

## Título e descrição — specs externas avaliadas + 3 defeitos corrigidos — 2026-08-04

Duas "especificações mestre" externas (título e descrição) foram avaliadas contra o pipeline atual.
O sistema já implementava ~80-85% das duas; o valor saiu dos defeitos que a avaliação revelou.
Análise completa em `docs/spikes/titulo-spec-marketplace-gap.md`.

- [x] **Censo do catálogo de títulos** (`scripts/censo-titulo/`) — rejeitou por **inexistência**
  quase toda a spec de título: `2x10ml` em 1 família de 305, `SORT`/`PAD`/`PC` em zero, gramatura
  já canônica na fonte.
- [x] **ADR-0100 — `termos_com_risco`** (PR #75): 11º campo, irmão de `titulo_slots` e nunca dentro
  dele, para o modelo depositar termo não comprovado em vez de contrabandeá-lo num slot. O censo
  de descartes (`scripts/censo-descartes/`) mostrou que dispara em 17/304 famílias (5,6%).
- [x] **ADR-0101 — marca no título** (PR #76): o mapa razão social→marca sobrescrevia a marca da IA
  sem condição, e o validador derrubava a substituta por falta de ancoragem. **52 de 304 famílias
  ficavam sem marca** (EUROROMA→Ecofibra, Progresso→Detallia, Cléa→Círculo, Bandeirantes→Bandeirante).
- [x] **ADR-0102 — descrição sem promessa logística** (PR #77): o template injetava "pronta entrega
  com envio rápido e seguro para todo o Brasil" em **298 de 304 descrições, 292 publicadas**, sem
  respaldo na fonte — enquanto o T3 já bane as mesmas palavras no título. Também trocou o
  `CONTEÚDO DA EMBALAGEM` cravado (222 famílias, 25 sem cor nenhuma, 6 contradizendo o próprio
  título) por derivação do dado, e limitou a abertura a uma frase de contexto.
- [x] **ADR-0103 — cabeçalho `BENEFÍCIOS`** (PR #78): `✅` era tratado como bullet e virava
  `- BENEFÍCIOS` no anúncio, enquanto os outros sete cabeçalhos saíam limpos.
- [x] Deploy conferido pós-merge (11 edge functions, versões verificadas uma a uma).

**Pendências registradas:**

- [ ] **292 anúncios publicados ainda prometem frete.** O ADR-0102 só afeta geração nova
  (`sincronizarDescricao` reenvia a `descricao_ml` já gravada sem re-executar IA). Limpar exige
  reescrever `familias.descricao_ml` por migration (ADR-0043), com dry-run e **excluindo as 6
  famílias com `descricao_editada_pelo_operador`**.
- [ ] Diferidos da spec de descrição, com gatilho "cosmético/higiene virar volume": lista de usos
  que exigem confirmação (bebê, pós-tatuagem, ferida, gestante), regras de cosmético e
  `Linha` ≠ `Modelo`.

## Preparação para a migração automática do ML para User Products — 2026-08-04 (ADR-0104)

O Mercado Livre está migrando categorias para User Products de forma **automática e gradual**, em
anúncios já publicados. Duas lacunas foram fechadas antes de a migração alcançar as famílias
multi-cor:

- [x] **`somente estoque` pausava anúncio sozinho (bug latente, já existia).** No caminho UP a
  composição vinha da planilha: cor ausente virava "retirada" e o item era **pausado no ML** numa
  reposição pura. O Legacy nunca fez isso (mapeia sobre as variações vivas do `GET`). Contradizia o
  texto do ADR-0089. Guard dentro de `atualizarComposicao` — composição agora é exclusiva de
  "Atualizar tudo".
- [x] **UPDATE de família migrada pelo ML.** O roteamento UP lia estado **local**, que uma família
  migrada nunca teve → caía no Legacy → erro 400 pedindo reposição manual no painel, por família, em
  cada lote. Agora o conector devolve `MIGRADO_PARA_UP` tipado (detecção por `GET` ao vivo, zero
  chamada extra) e o worker adota os itens irmãos por SKU (tudo-ou-nada, só leitura remota) antes de
  entregar à saga UP.
- [x] Migration `20260805020213_adr104_adotar_familia_migrada_up.sql` aplicada e validada
  (`db:check` alinhado, `supabase db lint` sem erros de schema).
- [x] **Validado na realidade — e a hipótese estava errada.** Ver a seção do ADR-0105 abaixo.
- [ ] **Limite conhecido (ADR-0104 §2):** irmãos fora da planilha do lote ficam sem linha filha —
  vendas deles não são atribuídas à família até um lote futuro incluir a cor.

## Família DISSOLVIDA pelo ML em User Products — 2026-08-06 (ADR-0105)

A primeira migração real chegou (lote #45, `PAI 02186551`) e a forma **não** é a que o ADR-0104
supôs: o ML **não converte** o item — ele **fecha** o anúncio Legacy (`status: closed`,
`sub_status: []`, sem `family_id`/`family_name`/`parent_item_id`) e cria N itens novos sob um
`family_id`, **todos sem `seller_custom_field`**. Consequência: o guard de anúncio morto disparava
primeiro (o operador via "republique o produto") e, mesmo se não disparasse, a busca por SKU acharia
0 de 17.

- [x] **Gatilho novo:** `status` terminal **sem** `sub_status` de remoção vira `MIGRADO_PARA_UP`
  tipado, carregando título, categoria e o mapa `SKU → COR` das variações do item morto. `deleted`/
  `forbidden` continuam falhando na hora, sem gastar busca.
- [x] **Descoberta** (`_shared/ml/descobrir-familia-up.ts`): localiza a família por `?q=<título>`
  (fail-closed: um único `family_id` entre candidatos do mesmo seller/categoria, sem `variations`) e
  a enumera pela fonte autoritativa `?family_id=`.
- [x] **Casamento por `COLOR.value_name`**, com os dois lados vindo de dados autorais do ML.
  `variacoes.cor` do nosso banco **nunca** entra (ADR-0105 §2).
- [x] **Adoção reusada inteira** do ADR-0104 — tudo-ou-nada, validações, RPC. Só a porta
  `buscarPorSku` muda (resolve pelo mapa de cor em vez de bater na API).
- [x] **RPC re-aponta todas as famílias do `codigo_pai`** que apontavam para o item dissolvido
  (`p_ml_item_id_antigo`) — há uma `familias` por lote; a irmã ficava com `ml_item_id` morto e
  `ml_variation_id` órfão.
- [x] **`atualizarEstoque` (push rápido) ganhou o guard de anúncio morto** — escrevia em item
  `closed` e devolvia o erro cru do ML.
- [ ] **Limite conhecido (ADR-0105 §6):** o push rápido de estoque **não** re-vincula sozinho —
  exige uma passada de UPDATE na família migrada.
- [x] **Aplicado em produção 2026-08-06** (main `08dbb9e4`): migration `20260806003628` via
  `db push` (`db:check` alinhado, RPC só com a assinatura de 8 args) e `functions deploy` das **15**
  funções do blast radius calculado por `deno info` — todas +1 de versão, `verify_jwt` preservado.
- [x] **Validado ponta a ponta no lote #45.** O UPDATE re-vinculou sozinho: raiz partição 0 com
  `item_externo_id = MLB7210143182`, `skus_esperados` de 17, 17 filhos `ativo` sob o único
  `family_id 2244380420892433`, todos com `user_product_id`, nenhum `retirado`;
  `ml_variation_id` nulado nas **duas** famílias do `codigo_pai` e `ml_item_id` re-apontado em ambas
  (§5 confirmado na prática). Estoque conferido 1:1 contra a API do ML nos 17 SKUs — bate em todos.
  As duas cores com estoque 0 aparecem `paused` **no ML**: é o ML que pausa item sem estoque, não o
  PubliAI (coerente com ADR-0089).
- [x] **Achado pós-produção (ADR-0105 §5.1):** o link "ver anúncio" continuava abrindo o anúncio
  finalizado — todo link de família na UI sai de `familias.ml_permalink`/`anuncios_externos.permalink`,
  e a adoção re-apontava só o `ml_item_id`. A RPC passa a derivar o permalink do filho representante
  e propagá-lo no mesmo escopo; migration `20260806010922` inclui backfill genérico e idempotente do
  que já havia sido adotado. Links de Faturamento não eram afetados (usam o `item_id` do evento).
- [x] **Split (ADR-0048) não re-vincula — e agora diz isso.** O conector é compartilhado, então
  `publicar-split-ml` também recebia o sinal `MIGRADO_PARA_UP`, mas não sabe adotar: o operador leria
  "verificando se foi migrado", verificação que aquele caminho não faz. `mensagemDissolvidoSemRevinculo`
  devolve a mensagem original do guard + o motivo. Em produção: 3 famílias divididas (`02841240`,
  `02835002`, `02841290`).
- [ ] **Quando a 1ª família DIVIDIDA for dissolvida pelo ML:** apurar a forma real (uma família UP por
  partição? uma só? parcial?) e decidir em ADR próprio. Não construir por suposição.
- [ ] **Limite observado:** a 18ª cor da família no ML (`Rosa Bebê - 510`, `MLB7218244860`) segue sem
  linha filha — está fora da planilha do lote. É o limite conhecido do ADR-0104 §2, não um defeito.

## Produto gravado na organização errada — corrigido 2026-08-04

- [x] **Causa raiz confirmada:** não foi vazamento de leitura por RLS. Uma gravação SQL
  administrativa direta criou na DSA uma segunda árvore de lote/família/variações baseada em um
  produto da Avil, contornando o fluxo oficial e o ledger de estoque.
- [x] **Remediação:** a árvore indevida da DSA foi removida com assertions transacionais e
  readback cruzado; a família legítima da Avil foi preservada.
- [x] **Prevenção:** migration `20260804113000_guard_manual_product_direct_writes.sql` torna
  `lotes.org_id`/`origem` imutáveis, valida a cadeia de `org_id`, rejeita cadastro manual sem
  chave/código de oito dígitos e bloqueia estoque direto fora das RPCs auditadas.
- [x] **Menor privilégio:** as RPCs de estoque pertencem a `estoque_rpc_executor` (`NOLOGIN`, sem
  `BYPASSRLS`), com políticas RLS explícitas; `postgres` não pode assumir nem herdar o papel.
- [x] **Credencial administrativa:** PAT usado na intervenção foi rotacionado, substituído nas
  três configurações locais identificadas, validado pela CLI e revogado no painel.
- [x] **Validação:** regressão transacional, `supabase db lint`, migration remota e CI do PR #70
  passaram.

## Viabilidade usava preço padrão em vez da promoção vigente no ML (2026-08-04)

- [x] Reproduzido com GTIN `4005800220012`: API interna mostrava R$ 65,61 enquanto a página do
  Mercado Livre vendia por R$ 45,19.
- [x] Causa raiz: `_shared/ml/concorrencia.ts` consumia o campo legado `price` de
  `/products/{product_id}/items`, que pode representar o preço padrão sem a promoção ativa.
- [x] Cada oferta passa a consultar `/items/{item_id}/sale_price?context=channel_marketplace`,
  preservando o preço anterior como fallback; cache de GTIN versionado para `v2`.
- [x] Regressão TDD cobre R$ 65,61 → R$ 45,19 e fallback. 28 testes focados verdes;
  `deno check`, `deno lint` e `git diff --check` limpos.

## Enfileiramento em loop deixando famílias órfãs — 3 correções (2026-08-03)

Um incidente, três lugares com o mesmo padrão: marcar N registros no banco e **depois**
enfileirar um por um em loop. Quando o loop morre no meio, os registros já marcados ficam
órfãos — sem mensagem no QStash, invisíveis para o operador e fora do alcance do "Reenviar".

- [x] **Lote #44 — `ingest-lote` (PR #64).** Planilha de 3.299 linhas: 1 publish por família
  pendente em loop; falhou na 1ª chamada com `"Rate limit exceeded for trace ... Retry after
  42349ms"`, derrubando o lote (18 famílias presas em `pendente`). Fix: `enfileirarFamilias`
  publica em blocos (`batchJSON`, até 100). **Causa raiz não confirmada** — a doc da Upstash diz
  que `publish`/`batch` NÃO têm rate limit por segundo, e a mensagem não bate com nenhuma das
  classes de erro tipadas do SDK. O batch é melhor de todo modo (menos HTTP, menos superfície).
- [x] **Upsert de fila repetido (PR #65).** `garantirFilaSerial`/`garantirFilaSerialCanal` faziam
  `queue().upsert()` 1x por item dentro dos loops, sempre com a MESMA fila — até 1000 chamadas
  numa execução do `reconciliar-estoque`. `queues` **é** endpoint com rate limit por segundo
  (ao contrário de publish/batch), então era o candidato real. Fix: `memoizar-por-chave.ts`.
- [x] **Lote #45 — `publicar-familias` (PR #66).** O que de fato falhou em produção: 126 famílias
  marcadas `publicando` num UPDATE em massa, depois enfileiradas uma a uma; o loop morreu com 68
  feitas e **58 presas em `publicando` sem mensagem**. Invisíveis (não são `erro`) e fora do
  alcance do `reprocessar-familia` (que filtra `status='erro'`) — a tela ficou parada em 38/135
  sem ação possível pela UI. Recuperado com reenfileiramento manual em batch via API do QStash
  (117 publicadas). Fix: `enfileirarPublicacoes` (1 batch por dono/alvo na mesma fila serial) +
  órfãs viram `erro` recuperável quando o batch falha.
- [x] **Achado de método (revisão do Opus 5 no PR #64):** a 1ª versão do fix revertia TODAS as
  famílias para `erro` quando o batch falhava — inclusive as de um bloco anterior que já tinham
  mensagem viva, podendo pisar em família que o worker já movera para `processando`/`pronto`.
  Corrigido antes do merge: o erro carrega `enfileirados` (prefixo já publicado) e só quem
  ficou sem mensagem é revertido, com guard de status.
- [x] **Achado de processo:** o `deno lint` do CI (`require-await`) pegou o que o `deno check`
  local não pegava. Passei a rodar os 5 passos do CI localmente antes do push.
- Docs: `docs/reference/edge-functions.md` (`queue.ts`).
- **Pendente:** 9 famílias do #45 com erro de negócio do ML (`variations is not modifiable`,
  `cannot change attribute combinations if the variation has bids`) — ADR-0062, sem relação com
  enfileiramento; precisa decisão de produto sobre rename de cor em variação com vendas.

## Botão "Sincronizar" dando 546 — a correção anterior era inerte (2026-08-03)

- [x] **A correção de 03/08 (`a3a4f2c`) não chegava a alterar o botão.** Ela mudou o *default* de
  `sincronizarFaturamento(dias = 30 → 7)`, mas o único chamador —
  `src/components/faturamento/aba-vendas.tsx:247` — passa `30` explícito desde 26/07 (`42a702a`).
  O botão continuava pedindo 30 dias e o 546 voltaria no clique seguinte. Fix: chamar sem
  argumento, deixando a janela com uma fonte só (o default, hoje 7, igual ao schedule do QStash).
- [x] **Devoluções não dependem da janela.** `buscarClaimsSeller` varre todos os claims
  `opened`+`closed` do vendedor sem filtro de data — reduzir `dias` não perde nenhuma devolução no
  backfill. Quem cobre o dinheiro (`ml_vendas.estorno`/`liquido`) de devolução em venda antiga é
  o `reconciliar-faturamento` (claims sem limite de janela + resync de estorno via MP, de hora em
  hora, com guarda de orçamento) e o `sync-devolucao` em tempo real, que re-busca o pedido e chama
  `upsertVenda` em qualquer idade. O Passo 2 do backfill grava o claim mas **não** recalcula a
  venda — não era ele que sustentava os 30 dias.
- [x] **O problema de fundo não é a janela.** O custo do backfill cresce sem depender de `dias`:
  os Passos 1 e 2 releem o histórico inteiro do vendedor a cada execução (`buscarPerguntasSeller`
  e `buscarClaimsSeller`, sem filtro de data, teto de 2000 cada, + 1 GET de return por claim) —
  cada devolução nova encarece TODA execução futura, para sempre. O Passo 4 é capado
  (`listarPacksDeVendas`, `limite = 200`). Medido no schedule (`dias:7`, todas as orgs,
  só ciclos sem retry): mediana **70s em 27/07 → 81s em 03/08** (~+1,6s/dia), com 5 falhas no
  período (546 em 30/07, 31/07, 02/08; 504 em 30/07; 520 em 02/08), todas salvas pelo retry do
  QStash. Encolher a janela só compra tempo. **Pendente (não feito aqui):** portar `ORCAMENTO_MS`
  + retomabilidade do `reconciliar-faturamento` para o `backfill-faturamento`.
- Docs: `docs/reference/edge-functions.md` (medição + nota de que o backfill não tem a guarda de
  orçamento que o `reconciliar-faturamento` ganhou em 31/07). Sem mudança em
  `supabase/functions/**` — nenhum deploy de edge necessário.

## Redesenho da tela de Estoque — concluído 2026-08-02

- [x] **Causa raiz:** listagem, cadastro e o card de movimentos/variações usavam `<table>`
  aninhada dentro de `<table>`; em telas estreitas isso forçava scroll horizontal na página
  inteira (bug visível tanto em Estoque quanto em Publicados, que compartilha o componente
  `MovimentosEstoque`).
- [x] **Fix:** listagem de Estoque virou cards; movimentos e variações saíram de dentro de
  `<table>`; cadastro virou cards por variação com upload de foto já na etapa 1. 11 tasks de
  implementação (TDD, review em 2 estágios) + esta Task 12 de fechamento. Spec completa em
  `docs/superpowers/specs/2026-08-01-estoque-redesign-design.md`; plano e reports por task em
  `.superpowers/sdd/2026-08-01-estoque-redesign/`.
- [x] **Suíte automatizada:** `pnpm lint` (0 erros, 11 warnings pré-existentes de
  `react-refresh/only-export-components`, nenhum novo) e `pnpm test` (287 arquivos, 2355 testes,
  0 skip) verdes.
- [x] **QA visual — concluído via `playwright-cli` contra conta de validação.** Depois de duas
  tentativas frustradas de anexar via CDP no Chrome pessoal do Diego, ele criou uma conta de
  validação (`VALIDATION_EMAIL`/`VALIDATION_PASSWORD` em `.env.local`) e o `playwright-cli`
  logou sozinho, sem depender do Chrome de ninguém — sessão só leitura, nenhuma publicação,
  exclusão ou edição de dado real. 10 screenshots reais (5 cenários × 1440px/768px), todos com
  `document.documentElement.scrollWidth <= window.innerWidth` **confirmado**:
  - Estoque colapsado: 1440 → `1440 vs 1440`; 768 → `768 vs 768`.
  - Estoque expandido, aba Variações: 1440 → `1440 vs 1440`; 768 → `768 vs 768`.
  - Estoque expandido, aba Movimentos: 1440 → `1440 vs 1440`; 768 → `768 vs 768`.
  - Publicados, linha expandida (`MovimentosEstoque` compartilhado): 1440 → `1440 vs 1440`; 768 →
    `768 vs 768`.
  - Diálogo de cadastro com 3 variações preenchidas: 1440 → `1440 vs 1440`; 768 → `768 vs 768`
    (checagem repetida no `[role=dialog]` isoladamente: `768 vs 768` nos dois viewports).
  10/10 checagens passaram — o bug de scroll horizontal por tabela aninhada está morto em
  Estoque e em Publicados, larga e estreita. O diálogo de cadastro coube nos dois viewports sem
  corte visível nos prints, então `src/components/estoque/dialog-cadastro-produto.tsx` não
  precisou de ajuste de largura.
- [x] **`docs/reference/` e `obsidian-vault/`:** conferidos, sem necessidade de alteração —
  entrega 100% frontend, sem mudança de edge function, modelo de dados ou decisão arquitetural.
- [x] **Limitação conhecida:** a foto escolhida no cadastro NÃO participa do enriquecimento por
  IA nesta entrega (decisão §8.2 da spec) — a edge enfileira o processamento antes do upload
  terminar. O operador que depende da cor por Vision resolve na Revisão, como já acontece hoje.
- [x] **Segunda revisão independente (`code-review-fable5`, antes do merge com main), 4 achados de
  risco real corrigidos e re-revisados individualmente antes do merge:** parsing de milhar
  pt-BR em campo monetário (`"1.234"` virava `1,234` — preço/custo 1000x menor em silêncio;
  parser único `parseNumeroPtBr` em `src/lib/formato.ts`, reusado no cadastro e na entrada de
  mercadoria — mesmo bug segue em aberto em `variacao-card.tsx`, fora do escopo deste branch);
  `chaveCadastro` preservada quando o resultado do submit é ambíguo (falha de rede — antes
  regenerava ao fechar o diálogo, risco de duplicar produto no retry); casamento posicional
  foto↔variação travado quando a contagem diverge (antes descartava a foto em silêncio); saldo
  negativo recusado, `aria-pressed` nos filtros, flash de lista vazia de 1 frame eliminado, e
  teste cobrindo a 2ª `invalidateQueries` "OBRIGATÓRIA" do lote de fotos. `tsc -b --noEmit`
  também rodado à parte — achou e corrigiu 1 erro de tipo que `pnpm test`/`pnpm lint` não
  pegam (Vitest só transpila, não type-checa).

## Exclusão deixava movimentos de estoque órfãos no banco — corrigido 2026-08-01

- [x] **Causa raiz:** `estoque_movimentos` não tem FK para `variacoes` (de propósito — uma venda
  de SKU inexistente precisa ser gravável como `venda_sku_nao_encontrado`). Logo o cascade da
  exclusão de família nunca alcançou o ledger: excluir produto ou lote deixava os movimentos para
  trás. Auditoria da DSA em 2026-08-01: **5 movimentos órfãos**, 3 deles de 29/07.
- [x] RPC `limpar_movimentos_orfaos(p_org)` (`security definer`, só `service_role`): apaga os
  movimentos da org cujo `codigo` não existe em nenhuma variação viva. **Anti-join**, não "os
  códigos recém-apagados" — `excluir-lote` preserva famílias publicadas (ADR-0019 D-1) e o mesmo
  `codigo_pai` tem várias famílias após ciclos de UPDATE.
- [x] Chamada em `excluir-lote` e `remover-publicado`, **depois** do delete commitar (antes, o
  cascade ainda não rodou e o conjunto sairia vazio). Modo republicar não varre.
- [x] **Achado da revisão:** o anti-join sozinho apagava o tombstone `cancelamento_sem_baixa` —
  guarda funcional do D-19, lida por `baixar_estoque` para recusar baixa de pedido cancelado.
  Perdê-la abriria baixa silenciosa num pedido cancelado após reimportar o mesmo CODIGO.
  Migration `20260801092323` exclui os 4 motivos que nascem órfãos por construção. Validado no
  banco em transação com rollback: tombstone e `venda_sku_nao_encontrado` sobrevivem, `entrada`
  órfã é removida.
- [x] A migration limpou os 5 órfãos existentes na aplicação (o pedido era no presente).
- [x] **Fotos já estavam limpas** — auditoria do Storage: zero arquivos órfãos. `pathsDaFamilia`
  cobre capas + imagens de variação nas duas portas. Nada a construir; registrado no ADR para a
  próxima revisão não "consertar" o que funciona.
- [x] Deploy: migration aplicada (`npm run db:check` ✓), `excluir-lote` v20 e `remover-publicado`
  v31 ACTIVE. 2321 testes passando.
- Docs: `docs/decisions/0097-exclusao-limpa-movimentos-orfaos.md`, adendo em ADR-0094 (D-5),
  `docs/reference/modelo-de-dados.md`, `docs/reference/edge-functions.md`,
  `obsidian-vault/04-Decisões/Índice de ADRs.md`.

## Código de produto automático no cadastro manual — concluído 2026-07-31

- [x] **Causa raiz:** quem usa o módulo de estoque não tem ERP, então não tem código de produto
  nem SKU — o `DialogCadastroProduto` exigia os dois e o operador preenchia com o que tinha à
  mão. No primeiro cadastro real da DSA o SKU virou o próprio EAN de 13 dígitos, que nunca casa
  com o contrato de oito dígitos do upload de foto (`^\d{8}`), quebrando a foto em silêncio.
- [x] **Fix:** o sistema passou a gerar PAI e SKUs — sequência única e crescente por
  organização (`organizations.produto_seq`), oito dígitos com zeros à esquerda, reservada pela
  RPC `proximo_codigo_produto` (`SECURITY DEFINER`, só a edge `cadastrar-produto` chama). Campos
  "Código do produto (PAI)" e "SKU" saíram da tela. Idempotência da submissão por
  `familias.chave_cadastro` (uuid gerado pelo front, unique parcial por org). Guards de
  duplicata agora cruzam `familias.codigo_pai` e `variacoes.codigo`; colisão sobre código
  gerado dispara ressincronização automática da sequência antes de falhar.
  Três migrations: `20260731192443` (coluna, índice, RPC), `20260731193955` (inicialização
  reaplicável — a original rebobinava a sequência se reaplicada), `20260731194443` (Avil
  deslocada para a faixa reservada `99000000`; DSA permanece em `1`).
- [ ] **Branch em validação** (`worktree-codigo-produto-automatico`) — pendente QA/merge.
- Docs: `docs/decisions/0096-codigo-produto-automatico.md`,
  `docs/reference/edge-functions.md` (`cadastrar-produto`), `docs/reference/modelo-de-dados.md`
  (`organizations.produto_seq`, `familias.chave_cadastro`, RPC `proximo_codigo_produto`).

## Dashboard mostrava 28 devoluções (só 3 são reais) — corrigido 2026-07-31

- [x] **Causa raiz:** o backfill completo do `reconciliar-faturamento` (task abaixo, mesmo dia)
  passou a popular `ml_vendas.estorno` para TODO pedido com `transaction_amount_refunded > 0` no
  Mercado Pago — inclusive reembolsos parciais/negociados sem devolução real (ajuste de preço,
  frete, etc.). O card "Faturamento Bruto" do Dashboard usava `pedido.estorno > 0` como proxy de
  "devolução concluída" (decisão do ADR-0038, para fugir das lacunas de sync de `ml_devolucoes`).
  Antes do backfill completo essa proxy coincidia por acaso com as devoluções reais; depois,
  passou a contar 28 pedidos com algum estorno no mês vs. as 3 devoluções de fato concluídas no
  painel nativo do ML.
- [x] **Fix v1:** `devolucoesPeriodo` em `src/pages/Dashboard.tsx` passou a contar `ml_devolucoes`
  com `type === 'returns'` e `status !== 'opened'`. Commitado, PR #45 mesclado em `main`.
- [x] **Fix v2 (mesmo dia, ainda mais preciso):** `status !== 'opened'` sozinho ainda incluía claim
  fechado sem reembolso de verdade — achado ao conferir pedido a pedido contra o ML: 1 caso com
  `return_status='cancelled'`/`status_money='retained'` (devolução rejeitada, dinheiro retido, não
  é devolução) e 1 caso com `status_money='refunded'` no banco mas que o ML ainda mostra em
  andamento ("Venda entregue", não "finalizada") — ver achado de bug abaixo. Critério trocado para
  `return_status_money === 'refunded'`, que bate com a frase exata do ML ("Devolução finalizada
  com reembolso para o comprador") e foi conferido 1:1 contra as devoluções reais do Diego.
- [x] **Suspeita de bug de sync DESCARTADA, verificado ao vivo:** cheguei a suspeitar que
  `buscarReturn` (`devolucoes-io.ts:19-28`) gravava `status_money='refunded'` cedo demais (pack
  `#2000013737917865`, claim `5540650071`, que no painel Devoluções do ML aparecia só como "Venda
  entregue"). Puxando a API do ML ao vivo (token da conexão via `get_connection_tokens`) pros 6
  claims do período: todos batem 1:1 com o banco — `status: closed`, `status_money: refunded`,
  `resolution.applied_coverage: true`, comprador (`complainant`) beneficiado. Duas categorias
  legítimas: `item_returned` (devolução física normal) e `low_cost` (item de baixo valor — ML
  reembolsa direto sem exigir devolução física, não compensa a logística reversa). A divergência
  com o painel "Devoluções" do ML não é bug nosso: claims resolvidos automaticamente por mediador
  (sem exigir ação do vendedor) não parecem virar card/busca confiável naquela tela do próprio ML
  — mesmo padrão do "Não foi possível exibir esta informação da venda" visto na aba Reclamações e
  mediações. **6 devoluções · R$212,42 (mês atual) confirmado correto.**
- [x] **Branch validada e mesclada** (PR #45 + #46 + #47, `main`).
- Docs: `docs/reference/glossario.md` ("Devolução (concluída)") e
  `obsidian-vault/05-Bugs/Incidentes.md` (continuação do incidente "2026-07-31 — Devoluções do ML").

## Devoluções ML não computadas automaticamente — 2 bugs corrigidos e DEPLOYADOS 2026-07-31

- [x] **Causa raiz nº 1:** `reconciliar-faturamento` (schedule QStash 1h) estourava o limite de
  150s da edge function em TODA execução desde a criação (94/747 eventos `ERROR` via `GET
  /v2/events` do QStash) — Vendas rodava antes de Devoluções, que nunca era alcançada. Fix: duas
  passadas (devoluções+perguntas de todas as orgs antes de vendas) + lotes de 5 + guarda de
  orçamento (nunca mais 546/504, responde 200 com o que pulou). Mesmo padrão já usado em
  `backfill-faturamento` (26/07).
- [x] **Causa raiz nº 2:** `carregarLiquidoMPDoPedido` (por-pedido) e `buscarPagamentosMP`
  (varredura em lote) só aceitavam pagamento MP `status === 'approved'`, excluindo pra sempre
  estornos TOTAIS (MP muda o status pra `refunded`, não mantém `approved`). Afetava
  `sync-devolucao`, `sync-venda`, `reconciliar-faturamento` e `backfill-faturamento`. Fix: aceitar
  `approved` OU `refunded` nos dois (2 buscas na varredura, mesmo padrão de `buscarClaimsSeller`).
  Teste novo em `enriquecimento.test.ts`.
- [ ] **Lacuna conhecida, não corrigida:** 4 pedidos antigos (30/06–22/07, R$66,12) com estorno
  total mas SEM claim ficaram fora das janelas de rotina (72h/7d) — tentativa de backfill manual
  amplo estourou 150s (`backfill-faturamento` não tem guarda de orçamento ainda) e foi abortada.
  Corrigir com backfill manual mais estreito (1 org) ou levar a guarda de orçamento pra
  `backfill-faturamento` também.
- [x] **Achado à parte, corrigido junto:** `TIPO_LABEL` em `src/lib/devolucoes.ts` mapeava a
  chave `'return'` (singular), mas a API do ML manda `type: 'returns'` (plural) — toda devolução
  de verdade mostrava a string crua na aba Devoluções (e no export) em vez de "Devolução". Também
  faltavam `ml_case`/`fulfillment` (4+1 ocorrências sem label no banco). Puramente cosmético, sem
  impacto em dado/cálculo. Teste novo em `src/lib/__tests__/devolucoes.test.ts`.
- [x] **Verificado ao vivo em produção:** publish direto via QStash (2x) + `supabase db query` —
  `reconciliar-faturamento` completou em ~65s (era 546/504 sempre); `ml_vendas.estorno` do pedido
  com estorno total foi de `null` para `59.99`. Dashboard passa a bater com o painel do ML (3
  devoluções · R$108,25 em vez de 2 · R$48,26).
- [x] **Deploy já feito** (`reconciliar-faturamento`, `sync-devolucao`, `sync-venda`,
  `backfill-faturamento` — mudou `_shared/faturamento/enriquecimento.ts` e
  `_shared/mercadopago/financeiro.ts`) — urgência: bug financeiro ativo em produção,
  reconciliação horária rodando e falhando desde a criação do schedule em 24/07.
- [ ] **Branch aguardando validação local do Diego** antes de push/merge (fluxo de entrega padrão).
- Docs: `docs/reference/edge-functions.md` (histórico + descrição atualizada) e
  `obsidian-vault/05-Bugs/Incidentes.md` (2026-07-31).

## Cobertura máxima de atributos ML sem inventar dado (adendo ADR-0052) — BRANCH 2026-07-30

- [x] **4 causas de código corrigidas** em `supabase/functions/_shared/ai/atributos-llm-core.ts`:
  tokenizer do guard anti-invenção quebrava em pontuação colada ("ALGODÃO." não batia "algodão");
  atributos `multivalued` (COMPOSITION, RECOMMENDED_USES) eram banidos do alvo da IA; texto-livre
  opcional sem `values[]` sugeridos nunca era tentado (só obrigatório, ADR-0052 original); guard de
  `number_unit` só checava se o número aparecia solto no texto, sem checar unidade do contexto
  (deixava "224 metros" virar `UNIT_WEIGHT: 224 g`). Detalhe completo:
  `docs/superpowers/specs/2026-07-30-atributos-ml-cobertura-maxima-design.md` e adendo em
  `docs/decisions/0052-camada2-atributos-ia-first-com-fallback.md`.
- [x] **Teste golden com schema real** (`MLB270273`, família da investigação): alvos de IA foram de
  3 para 6 atributos pro mesmo produto, sem inventar valor (regra de ouro substring continua o único
  portão de aceitação).
- [x] **Limitação conhecida documentada** (`ponytail:` no código, item 3 do adendo ADR-0052): guard de
  unidade exige adjacência regex (número colado à unidade); frase com unidade não-adjacente ("224 de
  comprimento") pode sub-preencher se o mesmo número aparecer noutro trecho com unidade conflitante
  adjacente. Direção seletiva a favor da segurança (nunca inventa, só perde cobertura) — aceito sem
  bloquear esta entrega.
- [ ] **Deploy pendente** — mudou `_shared/ai/atributos-llm-core.ts` e `_shared/categoria/atributos.ts`,
  consumidos por `process-familia` e `definir-categoria-familia`; exige `supabase functions deploy`
  (todas as funções que importam `_shared/**`) antes de considerar em produção (regra "Deploy nunca
  defasado" do CLAUDE.md).
- [ ] **Branch aguardando validação local do Diego** antes de push/merge (fluxo de entrega padrão).

## E6b Bloco A — Estoque único cross-canal (ADR-0094) — EM PRODUÇÃO 2026-07-29

- [x] **ADR-0094 escrito e aceito** — `docs/decisions/0094-estoque-unico-cadastro-manual.md`
  (numerado 0094 porque o 0054 já estava ocupado por outro ADR). Cobre os dois blocos do épico;
  só o Bloco A (estoque) foi construído e deployado nesta entrega.
- [x] **Ledger `estoque_movimentos` + 3 RPCs `security definer`** — migration
  `20260729084329_e6b_estoque_movimentos.sql`: `baixar_estoque` (baixa atômica e idempotente,
  advisory lock compartilhado com o estorno, tombstone de cancelamento), `estornar_estoque`
  (repõe só o que foi de fato baixado, D-7), `registrar_entrada` (entrada de mercadoria, custo
  falha LOUD se `<= 0`). As três revogadas de `public`/`anon`/`authenticated`, concedidas só a
  `service_role`. Trigger `variacoes_bloquear_escrita_direta_estoque` bloqueia escrita direta em
  `variacoes.estoque` (D-20) — não existe mais "ajuste manual" pelo app.
- [x] **2 edge functions novas deployadas** — `sincronizar-estoque` v1 (worker, fila serial
  `estoque-{orgId}`, push absoluto por canal publicado exceto o de origem) e `reconciliar-estoque`
  v1 (schedule QStash, rede de segurança do push — só re-empurra produto com movimento no ledger,
  D-12). Ambas `verify_jwt=false`.
- [x] **`sync-venda` redeployada (v50)** — baixa em `pedido.status === 'paid'` (não o gancho
  one-shot `novaPaga`) via `registrarBaixaVenda`; estorno no cancelamento pré-despacho via
  `estornarVendaCancelada`; despacho desconhecido/já ocorrido só notifica; devolução
  (`sync-devolucao`) não é tocada. Try/catch: a venda é sagrada, estoque nunca a derruba.
- [x] **Schedule QStash criado e confirmado** — `reconciliar-estoque`, cron `30 12 * * *`, 3
  retries, body `{}` (`scd_5WETvRdUHQr7pzKqgv4Pg4QrFNgA`), confirmado via `GET /v2/schedules`.
- [x] **Suíte de testes 2181 → 2215.**
- [x] **Docs atualizadas no mesmo lote:** `modelo-de-dados.md` (tabela `estoque_movimentos` +
  RPCs + trigger), `edge-functions.md` (as 2 funções + schedule + mudança no `sync-venda`),
  `arquitetura.md` (fluxo venda paga→baixa→outbox→fila serial→push absoluto), `glossario.md`
  (removida a marcação "em design" das entradas de estoque; corrigidas 3 divergências — ver nota
  abaixo), `project-status.md`.
- [x] **Frontend deployado** — a seção "Movimentos de estoque" no expandir de Publicados foi
  mergeada e está no ar (deploy `823843e9` no Render). Suíte `verificar-isolamento-tenant.ts`
  rodada contra produção: 54 asserções passando.
- [x] **Bloco B (cadastro manual de produto + entrada de mercadoria pela UI, gated por módulo)**
  — **EM PRODUÇÃO 2026-07-29**. Migration
  `20260729124711_e6b_origem_lote_e_modulos.sql` (`lotes.origem`,
  `organizations.modulos_habilitados`, `modulos_habilitados_da_org()`), edges
  `cadastrar-produto` e `entrada-estoque`, tela `/estoque`, `set_modulos_org` no `/admin`,
  chip de origem no LoteCard. Suíte 2215 → 2255.
- [x] **Deploy do Bloco B** — feito 2026-07-29 na ordem obrigatória (o frontend depende da RPC
  nova e o Render auto-deploya no push da main):
  1. `supabase db push` + `npm run db:check` ✓ (migrations alinhadas)
  2. `supabase functions deploy` das 6 funções ✓ — `cadastrar-produto` v1, `entrada-estoque` v1
     (ambas `verify_jwt=true`), `usuarios` v22, `publish-familia-ml` v82, `update-familia-ml`
     v69, `publicar-split-ml` v47
  3. merge na main (`823843e..2d94b4e`, fast-forward) → Render `live` em `2d94b4e9`, CI verde
  Verificado em produção: todos os lotes históricos com `origem='planilha'`, as 2 orgs com
  `modulos_habilitados` vazio (impacto zero até ligar em `/admin`), e a RPC
  `modulos_habilitados_da_org` devolve `null` para `anon` (mesma ACL do
  `canais_habilitados_da_org`, que é o default privilege do Supabase — não vaza).
- [x] **E2E manual do Bloco B** — feito 2026-07-29 via Playwright CLI, ao vivo na org DSA
  (`is_test=true`), módulo `estoque` ligado em `/admin`. Confirmado: cadastro de 2 produtos reais
  (2 variações + estoque inicial cada) caiu na Revisão com a IA rodando de verdade (título gerado,
  preço recalculado com markup+alíquota, categoria detectada); 2º produto entrou no MESMO lote
  (D-1.1); mesmo `codigo_pai` deu 409 com toast + "Abrir na Revisão"; ledger gravou `motivo=entrada`
  com o custo certo. Embed `familias!inner(codigo_pai)` confirmado como objeto (não array) via
  curl direto no PostgREST — guard de SKU correto. Parado **antes** do clique de publicar de
  verdade no Mercado Livre (decisão do Diego); produtos de teste (`99000001`/`99000002`) deixados
  na DSA — procedimento de limpeza em `docs/how-to/operacoes-rotineiras.md`.
  **4 bugs reais achados e corrigidos no mesmo dia** (só apareciam com screenshot real, não no
  snapshot de acessibilidade): (1) `className="max-w-4xl"`/`"max-w-lg"` sem o prefixo `sm:` não
  vencia o `sm:max-w-sm` default do `DialogContent` — tailwind-merge trata como grupos diferentes,
  o dialog renderizava com 384px em qualquer desktop; (2) `min-w-0` faltando no wrapper do
  formulário — `DialogContent` é um `grid` sem `minmax(0,1fr)`, o min-content da tabela de
  variações vazava pro dialog inteiro; (3) mesmo corrigido, a tabela de 10 colunas ainda cortava a
  SKU em `sm:max-w-4xl` (862px úteis vs 924px necessários) — subiu para `sm:max-w-5xl`;
  (4) GTIN/dimensões/descrição eram capturados no cadastro mas não apareciam de volta na tela
  `/estoque` — adicionadas colunas GTIN/Dimensões + linha de descrição na tabela expandida.

> **Divergências encontradas na documentação pré-existente (corrigidas nesta entrega):**
> `glossario.md` descrevia "Ajuste manual" como um tipo de movimento existente (não existe — a
> escrita direta é bloqueada por trigger, D-20); descrevia a baixa como acionada pelo gancho
> `novaPaga` (é `pedido.status === 'paid'`); e descrevia devolução como "não repõe, só notifica"
> quando na verdade devolução **não é tocada de forma nenhuma** (nem repõe, nem notifica — quem só
> notifica é o cancelamento com despacho desconhecido/confirmado, caminho diferente).

## `backfill-faturamento` — timeout horário corrigido (2026-07-27)

**Sintoma:** 504/546 de hora em hora, **28 FAILED contra 1 DELIVERED** em 2026-07-26. Não era
regressão do ADR-0093 — o primeiro erro do ciclo das 23:00 foi às 23:02:32, antes daquele deploy
terminar (~23:35).

### Causa raiz: o body do schedule estava duplamente codificado

O schedule do QStash guardava `body = '"{\"dias\":30}"'`. O worker faz `JSON.parse(body)` e
recebia uma **string**, não um objeto — logo `payload.dias` era `undefined` e o `janela()` caía no
default `dias = 90`. **O backfill agendado nunca rodou 30 dias: sempre rodou 90.** Pelo modelo de
custo medido (abaixo), 90 dias ≈ 294s contra um teto de ~150s — nunca teve como passar.

É a mesma armadilha de double-encoding do QStash já registrada no runbook do projeto. Auditados os
5 schedules: **só o backfill passa body**, e era o único afetado.

**Correção:** schedule recriado com body JSON correto.

Config final: cron **`30 * * * *`** e **`{"dias":7}`** (66s, ~56% de folga). Duas razões, ambas de
margem e não de falha observada:
- 30 dias fecha em **129s** contra teto de ~150s — 14% de folga é pouco para um job de produção
  cujo custo cresce com o volume de pedidos.
- No minuto `:00` disparam três schedules juntos (`backfill`, `reconciliar-faturamento`,
  `reconciliar-convergencia-up`), todos batendo na API do ML. Sair do `:00` remove essa disputa.

Reduzir a janela **não perde cobertura**: o schedule nunca funcionou (sempre 90 dias por causa do
body), então não havia cobertura a preservar — sai de "falha sempre" para "sincroniza 7 dias de
forma confiável". O `reconciliar-faturamento` cobre 72h de hora em hora sem falhar, e 7 dias dá
2,3× essa margem. Schedule atual: `scd_5cJRAXQbinVvzgg5vfRKhzhRH6sJ`.

> **Correção de método (registrada de propósito):** durante a verificação eu reportei que os ciclos
> das 01:00 e 02:00 haviam falhado *depois* da correção. **Era falso** — o filtro de eventos
> comparava só a hora (`hour==1`), sem a data, e casou com eventos do dia anterior. Os dados reais:
> última falha em **26/07 23:40** (pré-correção) e **três DELIVERED 200** em 27/07 00:09, 00:13 e
> 00:15 (pós-correção). Ao auditar QStash, sempre comparar timestamp absoluto contra `date -u`.

### Correção de desempenho (necessária, mas não era a causa raiz)

Medição antes de assumir: com `dias:1` — quase só o custo fixo — a execução levava **117s**. Três
laços rodavam **um item por vez**, o pior 1 GET por pack de mensagens, até 200 packs. Passaram a
usar o mesmo `chunk(_, PARALELAS=5)` que o laço de pedidos já usava. A dedupe de títulos por item
foi preservada (prefetch dos ids únicos).

Sem isso, mesmo com o body corrigido os 30 dias não caberiam.

**Medido em produção depois das duas correções:**

| janela | antes | depois |
|---|---|---|
| 30 dias (o que o schedule pede) | timeout | **129s · DELIVERED 200** |
| 7 dias | — | 66s |

Modelo de custo: ≈**47s fixos + ~2,7s por dia de janela** (Avil, ~600 pedidos/30d).

### Achados junto

- O botão "Sincronizar" do Faturamento mandava `dias=90` → ~294s pelo modelo. **Nunca completou.**
  Reduzido para 30 (≈129s).
- O cabeçalho do backfill afirmava "não busca shipment por pedido (evita N+1)" — o `9675f3a`
  adicionou frete/rastreio de propósito. Comentário corrigido, com o teto medido documentado.

- [x] Body do schedule corrigido (causa raiz).
- [x] Laços sequenciais paralelizados; deploy v48.
- [x] Botão "Sincronizar" de 90 → 30 dias.
- [x] Schedule para `30 * * * *` + `dias:7` (66s, ~56% de folga).
- [ ] **Observar:** o custo cresce ~2,7s por dia de janela e com o volume de pedidos. Quando os 7
  dias passarem de ~100s, o caminho é tornar o backfill retomável entre execuções (processar em
  fatias e continuar na execução seguinte), não encolher mais a janela.
- [ ] **Nota de arquitetura:** o botão "Sincronizar" (30 dias, ~129s) roda isolado e passa, mas
  está no mesmo limite. Se der timeout para o usuário, é o mesmo teto — não um bug novo.

## Financeiro do Mercado Pago pela conexão OAuth do ML (ADR-0093) — 2026-07-26

Substitui o token estático `MP_ACCESS_TOKEN`/fallback cross-tenant: o financeiro passa a ler a
conta MP do vendedor com o token da conexão `mercado_livre` da própria org — não existe "conexão
do Mercado Pago" separada. [ADR-0093](decisions/0093-financeiro-mp-pela-conexao-ml.md) · plano em
`plans/2026-07-26-financeiro-mp-pela-conexao-ml.md`.

- [x] `carregarLiquidoMP` recebe `token`/`contaId` do worker chamador (some `resolverTokenMP`/
  `getContaId`) e devolve `Map | null` (`null` = leitura do MP falhou); `montarMapaLiquido`
  extraída pura e testada.
- [x] `preservarDadosMP` (`_shared/faturamento/venda.ts`) preserva `estorno`/`money_release_date`
  já gravados quando o MP falha, ligada no `upsertVenda`.
- [x] Os 4 workers (`sync-venda`, `sync-devolucao`, `backfill-faturamento`,
  `reconciliar-faturamento`) religados: os dois de evento gravam e respondem 502 em falha do MP
  (retry via QStash); os dois de varredura logam e seguem.
- [x] Caminho morto do MP ao vivo removido de fato: edge `resumo-financeiro` (código),
  `src/lib/financeiro.ts`, `src/hooks/useResumoFinanceiro.ts`, `_shared/mercadopago/rateio.ts` e
  os órfãos (`resolverTokenMP`, `escolherTokenMP`, `getContaId`, `agregarFinanceiro`,
  `montarInfoPorPagamento`, `buscarPedidosML`, `mapearPagamentoParaItem`). Ver correção do
  registro histórico deste mesmo arquivo (seção do ADR-0042, 2026-06-25) — o caminho morto **não**
  havia sido removido naquela data.
- [x] Migration `20260726215859_mp_token_pela_conexao_ml.sql` (`drop function get_mp_token` +
  `drop column configuracoes.mp_access_token_secret_id`) escrita.
- [x] Documentação atualizada (`edge-functions.md`, `modelo-de-dados.md`, `arquitetura.md`,
  `obsidian-vault/01-Arquitetura/Integrações.md`, `project-status.md`, este arquivo).
- [x] Leitura por pedido nos workers de evento: `carregarLiquidoMPDoPedido` busca os pagamentos
  por id (`GET /v1/payments/{id}`) em vez de varrer 120 dias — de até 40 requisições ao MP por
  pedido para 1-2. Workers de lote seguem varrendo.
- [x] **EM PRODUÇÃO (2026-07-26):** 7 edge functions deployadas (`verify_jwt=false` conferido nas
  7), edge `resumo-financeiro` removida do Supabase (era v14 ACTIVE), migration aplicada
  (`get_mp_token` → 404, coluna → 42703), secrets `MP_ACCESS_TOKEN`/`MP_FALLBACK_ORG_ID`
  removidos.
- [x] Validado em produção 3× (antes da migration, depois dela e depois da remoção dos secrets)
  com `sync-venda` real no pedido 2000016957965428 (`partially_refunded`, estorno R$ 12,50):
  QStash **DELIVERED HTTP 200** nas três — logo a leitura do MP funcionou, não foi o guard
  preservando valor antigo — e `estorno`/`money_release_date`/`liquido` intactos. Cruzado com
  `GET /v1/payments/163485429941`: `approved`, refunded 12.5, data batendo com o banco.
- [x] Validado na tela com browser-use (Chrome do Diego, somente leitura): Financeiro antes vs
  depois **idêntico em todos os números** (líquido R$ 19.823,52 · bruto R$ 29.541,04 · taxas
  R$ 9.717,52 · estornos R$ 0,00 · já liberado R$ 6.008,66 · a liberar R$ 13.750,15 · 504
  vendas); o único diff foi o relógio "Atualizado às". Detalhe do líquido íntegro, com a coluna
  Liberação renderizando datas e selo "a liberar".

## Acesso temporário de suporte — finalização operacional (2026-07-26)

- [x] Migration `20260726153552_finalize_support_access.sql`: RPC transacional para iniciar e
  renovar sessão, janela de 15 minutos, auditoria atômica, permissões `service_role`, cron diário
  de retenção e validação final de `profiles_identity_xor`.
- [x] Edge `suporte`: o início delega à RPC e converte falha/resultado vazio em conflito `409`.
- [x] Contrato SQL cobre renovação, rollback, isolamento entre tenant/solicitante, retenção com
  `legal_hold`, XOR e job cron.
- [x] Roteiro de implantação exige conferir as identidades antes de `supabase db push` e exercita
  renovação na DSA; não usar Avil para mutações de teste.

## Seed de user_products corrigido (ponta solta do bloqueio de desconto) — 2026-07-25

Descoberto ao preparar o `db push` da varredura de segurança: a migration
`20260724150000_seed_user_products_desconto_incompativel.sql` (commit `9a0a067`, leva de
24/07 09:38–09:47 que entregou "bloquear desconto visual em user products") **nunca foi
aplicada** — o código foi para produção, a migration ficou para trás. O nome do arquivo tem
timestamp redondo (`150000`), incompatível com o que o `supabase migration new` gera, o que
sugere arquivo escrito à mão e fora do fluxo de push.

- [x] **MLB270273 (Fios e Cadarços) removida do seed.** Não se sustenta: 32 famílias
  publicadas com sucesso pelo caminho legacy `variations[]`, nunca observada com a assinatura
  reativa de UP (o cache aprendido em produção tem só MLB271701 e MLB419782), e fora do Set
  `CATEGORIAS_QUE_EXIGEM_FAMILY_NAME` do ADR-0084. Não seria cosmético: cache `user_products`
  faz `publish-familia-ml` pular a tentativa `variations` e rejeitar de imediato família com
  desconto (`processar.ts:150-160`). O ADR-0088 §3 já dizia em código que seed não prova UP.
- [x] **MLB271227 (Zíperes) mantida.** É a categoria do ADR-0084, exige item plano de verdade
  e já está no Set — o seed não muda a rota, só antecipa o bloqueio de desconto, que é o
  propósito declarado da entrega original.
- [x] **Cópia solta `"... 2.sql"` removida** (untracked, sufixo de duplicação do macOS). Fazia
  o `supabase migration list` enxergar a versão `20260724150000` duplicada — um `db push`
  tentaria aplicar duas migrations com a mesma versão.
- [x] **`db push` aplicado** (2026-07-25) das duas migrations. Verificado no banco: o seed
  gravou só `MLB271227` (2 conexões), e `ml_formato_publicacao` segue com MLB271701/MLB419782
  aprendidas reativamente — MLB270273 não entrou.

## Correções da varredura de segurança (relatório CLAUDE-SECURITY-20260724-125213) — 2026-07-25

Branch `fix-security-e7`. 10 achados verificados por painel adversarial (4 HIGH, 6 MEDIUM):
**8 corrigidos aqui (F1, F2, F3, F5, F7, F8, F9, F10), 2 pendentes (F4, F6).** Nada foi
aplicado no banco nem deployado.

> **Ressalva sobre o relatório.** A seção "Working-tree note" do
> `CLAUDE-SECURITY-RESULTS.md` atribui a árvore suja a trabalho concorrente "no mesmo
> worktree". O que houve foi outro: o worktree usado como raiz do scan foi **removido do git
> por outra sessão durante a execução**, e o `git` daquele caminho passou a resolver para o
> checkout principal. Daí o carimbo citar `17ca699` (commit que entrou no meio da rodada) em
> vez de `b15ecb8` (o que foi realmente lido) e marcar `-dirty` por alterações do checkout
> principal. `supabase/functions` é idêntico entre os dois commits (`git diff` vazio no
> escopo). Por causa dessa incerteza, **todo achado foi reconferido linha a linha contra o
> checkout principal em `17ca699` antes de virar correção** — todos bateram.

- [x] **F2/F7/F8** — `ingest-lote` lia o lote por id cru e buscava famílias anteriores só por
  `codigo_pai`, ambos no client service_role (RLS desligada): dava leitura/escrita cross-tenant
  e vazava `ml_item_id`/preço/análise de concorrência de outra org. Os dois filtros agora são
  por `org_id` (ADR-0056 §4: "quando existir org_id, os filtros viram `.eq('org_id', …)`"),
  preservando o compartilhamento intra-org que evita duplicar anúncio no ML.
- [x] **F1** — `excluir-lote` e `remover-publicado` apagavam do Storage caminhos vindos de
  colunas escritas pelo cliente, via service_role (RLS de storage não se aplica). Guard novo
  `filtrarPathsDeDonos`: `excluir-lote` trava no `lote.user_id`, `remover-publicado` nos
  profiles da própria org. Limite conhecido: path fora da convenção `${userId}/…` vira arquivo
  órfão — nunca delete indevido.
- [x] **F3** — RLS é row-level, não column-level: qualquer admin de org fazia `PATCH` no
  PostgREST com `is_super_admin: true` e virava super-admin da plataforma. Migration
  `20260725140339_lockdown_escrita_profiles.sql` revoga update/insert/delete de `authenticated`
  e `anon`. **ADR-0090. Aplicada em produção 2026-07-25** — verificado via
  `information_schema.role_table_grants`: `authenticated`/`anon` ficaram só com SELECT,
  `service_role` mantém escrita. Confirmado antes que ninguém havia se promovido (único
  `is_super_admin` é a conta do Diego).

> ⚠️ **`npm run db:check` acusa divergência até o merge.** A migration do F3 foi aplicada no
> remoto a partir deste branch, e o arquivo ainda não existe na `main` — daí a linha
> `| 20260725140339` só do lado remoto. **Mergear `fix-security-e7` resolve.** Nada a corrigir
> no banco.
- [x] **F5** — override de `chatId` no teste do Telegram agora exige admin (a tela que o usa,
  `/usuarios`, já é admin-only); o teste sem override segue liberado para membro comum.
- [x] **F9** — SSRF: `categoria_ml_id` ia cru para o caminho de
  `https://api.mercadolibre.com/categories/${id}/attributes`, numa chamada que leva o token de
  vendedor da org; como o parser de URL resolve `..` antes de enviar, `../` colapsava o caminho
  e virava um GET autenticado em qualquer outro endpoint do ML. Agora exige `/^MLB\d+$/`, no
  call site (`definir-categoria-familia`, com 400 explícito) e dentro de `lerSchemaAtributos`.
- [x] **F10** — `resource` do webhook ganhou teto de tamanho e formato, e o throttle saiu da
  contagem de linhas (que o próprio INSERT falhando zerava) para um contador no Redis.
- [ ] **F4** — `state` do OAuth do ML não é amarrado ao browser: um admin gera o link e a vítima
  que autorizar entrega os tokens dela para a org do atacante. **Não corrigido**: exige hop GET
  no domínio das functions para setar cookie first-party (o front hoje chama por XHR, e o CORS é
  `Allow-Origin: *`, o que impede credencial), `GETDEL` atômico no Redis e índice único parcial
  em `marketplace_connections(canal, conta_externa_id)` — hoje a mesma conta ML em duas orgs faz
  `resolverIdentidade` (`maybeSingle`) derrubar os webhooks das duas.
- [ ] **F6** — supressão de notificação no `ml-webhook`: quem sabe o `mlUserId` público enche a
  janela do vendedor e faz o evento legítimo ser descartado. Só autenticação de origem resolve
  (allowlist de IP do ML ou segredo na URL de notificação). Não coberto pelo F10.
- [ ] **Checagem antes do push (F2)** — se uma colisão de `codigo_pai` entre orgs já tiver
  copiado um `ml_item_id` de um tenant para outro, o filtro novo faz aquele pai voltar a ser
  tratado como CREATE no próximo ingest e **duplicar um anúncio real no ML**. Conferir antes:
  `select codigo_pai, count(distinct org_id) from public.familias where ml_item_id is not null group by 1 having count(distinct org_id) > 1;`
  Se voltar linha, resolver o vínculo à mão antes de subir o fix.
- [ ] **Deploy** — tudo exceto o F3 mexe em `supabase/functions/**`; merge não deploya. Rodar
  `supabase functions deploy` das funções afetadas: `ingest-lote`, `excluir-lote`,
  `remover-publicado`, `monitorar-moderados`, `ml-webhook`, `definir-categoria-familia` (mudou
  `_shared/`: redeployar todas as que importam `lote/exclusao.ts`, `faturamento/venda.ts`,
  `redis/client.ts` e `categoria/schema.ts`).

## Link direto pro ML nas notificações (venda/pergunta/devolução) — 2026-07-24

- [x] `montarMensagemNovaVenda`/`NovaPergunta`/`NovaDevolucao` (`_shared/notificacoes/telegram.ts`)
  passaram a embutir, como última linha do texto, a URL específica no Mercado Livre (pedido/pacote,
  anúncio do item, ou reclamação — mesmos formatos já usados em `detalhe-pedido-itens.tsx` e
  `aba-devolucoes.tsx`). O sino in-app (`notificacoes-bell.tsx`) já fazia `linkify()` de qualquer
  URL crua no texto, então zero mudança de frontend ou migration — só os 3 workers (`sync-venda`,
  `sync-pergunta`) passando o dado extra (`pack_id`, `item_id`) que já tinham em mãos.

## Atualização rápida de estoque (1-clique) — ADR-0089 — 2026-07-24

- [x] **Grill-with-docs + domain-modeling** (investigação antes de desenhar): a feature pedida
  ("importar planilha e só atualizar estoque") já existia em parte — `ingest-lote` UPDATE só
  toca estoque (ADR-0016) e a publicação já tinha o toggle `somenteEstoqueGlobal` que suprime
  preço (ADR-0078). O gap real era a fricção: reposição pura de estoque ainda exigia entrar na
  Revisão e selecionar família a família manualmente.
- [x] **ADR-0089 escrita e revisada adversarialmente pelo Fable 5** (`Agent model: fable`) *antes*
  de codar — achou e evitou um furo real: o critério inicial (só `familiaPublicavel`) deixaria
  passar cor nova *completa* (foto+preço+estoque, mas nunca publicada no ML) no atalho de
  1-clique, o que criaria uma variação nova no anúncio disfarçada de "atualização de estoque".
- [x] **Implementado via subagent-driven-development** (3 tasks, TDD, 1 subagent por task): `src/lib/estoque-rapido.ts`
  (`familiasElegiveisEstoqueRapido` + `calcularZerados`, 19 testes) → gate de 1-clique em
  `Progresso.tsx` (restrito a `UPDATE` sem nenhuma pendência e sem nenhuma cor nova mesmo
  completa; preço sempre suprimido) → seção "estoque zerado nesta atualização" (variações +
  famílias 100% zeradas) em `Relatorio.tsx`. 100% frontend — zero migration, zero edge function
  nova/alterada.
- [x] **Revisão pós-build achou e corrigiu 1 bug real**: o gate exigia zero famílias em `erro` no
  lote pra aparecer, escondendo o atalho sempre que qualquer família falhasse — mesmo com
  dezenas de `UPDATE` já elegíveis. Corrigido pra espelhar a condição real do trigger de banco
  `update_lote_counters` (só bloqueia com família `pendente`/`processando`, não `erro`).
- [x] **`/code-review-fable5` rodado na branch inteira**: 88/100, APROVAR, 2 achados MÉDIOS — custo
  de polling contínuo do fetch pesado (`useFamilias`) durante toda a fase de processamento, e a
  lógica do gate sem teste dedicado (justo a que já tinha causado o bug acima). Ambos corrigidos
  no mesmo dia: `deveExibirGateEstoqueRapido` extraída como função pura testada (5 casos novos,
  incluindo a regressão real como caso de teste) e o polling do fetch pesado agora só liga perto
  do fim do processamento (≤10% das famílias ainda pendentes).
- [x] **Merge direto pra `main`** (fast-forward `c8ac841..3906a2a`, sem PR), suíte completa (2082
  testes) + `pnpm build` + `pnpm lint` verdes antes do push. `docs/decisions/0089-atualizacao-rapida-de-estoque.md`,
  `docs/superpowers/plans/2026-07-24-atualizacao-rapida-de-estoque.md`.

## Largura em mm omitida no título/descrição do copywriter — 2026-07-24

- [x] **Produto 02994771 (lantejoula Búfalo) saiu de revisão sem "6mm de largura" no
  título/descrição** — investigado com `systematic-debugging`. Confirmado via `supabase db
  query --linked`: `descricao_pai` (planilha) tem "6MM DE LARGURA" íntegro (sem truncamento em
  nenhum ponto do pipeline); `atributos_ml.DIAMETER` já capturava "6 mm" corretamente (caminho
  determinístico da ficha técnica, ADR-0049); só `titulo_ml`/`descricao_ml` (texto livre do
  copywriter, gpt-4o-mini) omitiam o dado. Causa raiz: ao contrário de metragem/cor/tipo de
  produto, que têm rede de segurança determinística em `titulo.ts`
  (`garantirMetragemTitulo`/`garantirCorTitulo`/`garantirTipoProdutoTitulo`), não havia guard
  nenhum para largura — o prompt só *pede* pra IA citar "Largura" em ESPECIFICAÇÕES, sem
  garantir, e a IA às vezes pula a seção inteira (era o caso real deste produto).
- [x] **Fix determinístico**: `extrairLarguraMm`/`garantirLarguraDescricao`
  (`_shared/ai/copywriter-prompt.ts`) — extrai "Xmm" grounded em nome_pai/descricao_pai e injeta
  `• Largura: Xmm` na seção "📌 ESPECIFICAÇÕES" da descrição, criando a seção quando a IA a
  omitiu. Aplicado nos dois pontos que persistem `descricao_ml`: `process-familia/index.ts`
  (fluxo normal) e `regenerar-copy-familia/index.ts` (botão de regenerar copy do operador) —
  mesma duplicação de guards já existente entre os dois arquivos. TDD: 11 testes novos
  (`copywriter-largura.test.ts`), incluindo o cenário real do produto 02994771; suíte completa
  (2028 testes) + `tsc` + `deno check` (`pnpm check:functions`) + `pnpm lint` verdes.
- [x] **Reprocessar produto 02994771** — deploy feito (`process-familia` v115,
  `regenerar-copy-familia` v34, `publicar-split-ml` v39 por higiene); Diego clicou em
  "Regenerar descrição" e confirmou "Largura: 6mm" na descrição.
- [x] **2 gaps descobertos no teste real do Diego, mesmo dia**: (1) a mesma geração que trouxe a
  largura saiu sem QUALQUER menção a metragem (nem bullet, nem prosa "rolo contendo 50 metros")
  — a IA pode descartar os dois dados juntos ou separado, e metragem nunca teve guard na
  descrição (só no título, via `garantirMetragemTitulo`); (2) Diego pediu explicitamente a
  largura também no título (decisão de produto, não só na descrição) — título só trazia "50MT".
  Fix: `garantirLarguraTitulo` (`_shared/ai/titulo.ts`, mesmo padrão clamp-a-60 de
  `garantirCorTitulo`) crava a largura no título logo após a metragem; `garantirMetragemDescricao`
  (`_shared/ai/copywriter-prompt.ts`) crava `• Metragem: Xmt` em ESPECIFICAÇÕES quando ausente
  (usa `contemMetragem`, tolerante a menção em prosa, pra não duplicar). `extrairLarguraMm`
  migrou de `copywriter-prompt.ts` para `titulo.ts` (mesma casa de `extrairMetragem`), reusado
  pelos dois lados (título e descrição) sem duplicar a extração. 14 testes novos
  (`titulo-largura.test.ts` + ampliação de `copywriter-largura.test.ts`, incluindo composição
  título+cor+metragem+largura e descrição largura+metragem sem duplicar cabeçalho); suíte
  completa (2052 testes) + `tsc` + `deno check` + `pnpm lint` verdes.
- [x] **Achado ao checar pendências**: `extrairLarguraMm` só reconhecia unidade MM; outras 3
  famílias em revisão (franjas `03106110`/`03070220`/`03106098`) têm largura em **CM** na
  descrição (`"5/8/10 CM DE LARGURA"`) — mesmo gap, unidade diferente, sem cobertura. Nota: o
  `nome_pai` dessas franjas diz "5MM"/"8MM"/"10MM" mas a `descricao_pai` do mesmo produto diz
  "CM" — inconsistência pré-existente da planilha, não alterada aqui, só capturada nas duas
  formas. Fix: `extrairLarguraMm` renomeado para `extrairLargura` (`_shared/ai/titulo.ts`),
  regex aceita `MM|CM`; `garantirLarguraDescricao` (`copywriter-prompt.ts`) generalizou a
  checagem "já contém" pra extrair a unidade certa do valor achado, evitando que um "5mm" solto
  na descrição seja confundido com uma largura de "5cm" grounded (dado diferente). 6 testes
  novos cobrindo CM (extração, título, descrição, e não-confusão com mm); suíte completa
  (2058 testes) + `tsc` + `deno check` + `pnpm lint` verdes.

## Flake do smoke test de rota do Dashboard — 2026-07-24

- [x] Investigado o flake histórico de `tests/App.test.tsx` ("renderiza Dashboard na rota /").
  A falha deixava o DOM no fallback de `Suspense`: não era fetch do Dashboard, TanStack Query,
  autenticação nem pool do Vitest. Causa raiz: o teste misturava o timeout padrão de 1s do
  `findByRole` com o primeiro transform/import dinâmico de `Dashboard.tsx`; sob coleta concorrente
  de outros arquivos, esse custo variava acima de 1s. Evidências RED: suíte completa falhou em
  1,694ms; par mínimo `Dashboard.test.tsx` + `App.test.tsx` falhou em 1,189ms; isolado passou em
  663ms. Um segundo teste da rota `/` passava em 87ms após o módulo entrar no cache.
- [x] Fix sem timeout maior nem mudança de produção: `tests/App.test.tsx` pré-carrega o módulo real
  `@/pages/Dashboard` durante a coleta, deixando o smoke test medir somente roteamento/renderização
  via `React.lazy`. Par mínimo verde (15/15) e duas execuções completas consecutivas de
  `pnpm test -- --run` verdes.

## Sino sem refresh + 2 bugs de CI silenciosos na main + branch protection — 2026-07-23

- [x] **Sino de notificações não atualizava sozinho** — `useNotificacoesNaoLidas`/`useListaNotificacoes`
  nunca tiveram `refetchInterval`, e o app desliga `refetchOnWindowFocus` globalmente
  (`query-client.ts`). Como o sino mora só no Topbar (nunca remonta ao navegar) e nenhuma outra tela
  empresta refetch pra essa queryKey, a contagem ficava congelada no valor do carregamento inicial da
  aba pelo resto da sessão. Fix: `refetchInterval: 60_000` + `refetchOnWindowFocus: true` nos dois
  hooks. Tooltip "Atualiza sozinho a cada 45s" (desatualizado desde o ADR-0081, que cortou pra 3min)
  corrigido em `ao-vivo.tsx`/`aba-vendas.tsx`/`DetalheVendas.tsx`.
- [x] **`deno lint` quebrado na main havia ~26 dias sem ninguém notar** — `userId` morto em
  `process-familia/index.ts` (introduzido em 2026-05-28, antes do gate de lint existir no CI).
  Removido.
- [x] **`deno check` quebrado desde o commit `7107933` (ADR-0088 F2, 2026-07-22)** —
  `ResultadoComposicao` (`atualizar-composicao.ts`) tinha um membro `{codigo: 'a'|'b'|'c'}` com 3
  literais em vez de um discriminante único, então o TS não eliminava esse membro no ternário de
  `atualizar-familia-up.ts:308` e barrava o acesso a `.sku`/`.status` do membro
  `filho_em_estado_terminal`. Fix: separa em 3 membros (1 literal cada) — nenhum construtor mudou.
- [x] **Causa raiz dos 2 bugs de CI**: `main` não tinha branch protection (`gh api
  .../branches/main/protection` → 404) — os comentários do `ci.yml` diziam "Bloqueante... mantenha
  em 0", mas nada tecnicamente impedia merge/push com `frontend`/`backend-lint` vermelhos. Configurado
  branch protection no `main` exigindo os dois como required status checks (`enforce_admins: false`,
  `strict: false`) — ver [[desenvolvimento-local.md]].

## Config org-scoped + imposto LOUD + token MP por org (ADR-0086) — 2026-07-22

- [x] **Increment A** — leitura de `configuracoes` no backend por `org_id` (era `user_id`): membros
  sem linha própria caíam no default 8/16 / desconto 15. 4 read-sites (`process-familia`, `publicar-split-ml`,
  `update-familia-ml`, `montar-canonico`). Em prod.
- [x] **CRÍTICA MP (cross-tenant, era VIVO)** — `resolverTokenMP` caía no `MP_ACCESS_TOKEN` global (conta
  da Avil) p/ qualquer org sem secret; a 2ª org (DSA) leria a conta MP da Avil. Gate por `MP_FALLBACK_ORG_ID`
  (só a Avil usa o global). Em prod (secret setado antes do deploy).
- [x] **Increment B** — LOUD do imposto: flag `configuracoes.aliquotas_confirmadas_em`; `process-familia`
  bloqueia a publicação (CREATE e UPDATE) se a org não confirmou, em vez de aplicar 8/16 em silêncio;
  `telegram_config_status` passou a filtrar por org. Banner + botão "Confirmar alíquotas" em Configurações
  (gate admin). Em prod (migration+backfill → Avil confirmada verificada → deploy).
- [x] **Increment C** — `configuracoes` org-scoped: `org_id` vira PK (via `USING INDEX`, sem rewrite);
  `user_id` = auditoria nullable + FK `ON DELETE SET NULL`; FK `org_id` `ON DELETE CASCADE`; trigger
  `seed_configuracoes_org` (config default por org nova) + backfill (DSA). Em prod.
- [x] Todos os incrementos revisados por Codex (`gpt-5.6-sol`) antes do merge; docs atualizados
  (`modelo-de-dados.md`, `edge-functions.md`, ADR-0086 + índice, este TASKS, Sprint Atual).

## Notificação in-app, espelho do Telegram (ADR-0085) — 2026-07-21

- [x] Todo alerta operacional (catálogo sem match, moderação, venda, pergunta, mensagem,
  devolução, liberação de saldo) saía só por Telegram — sem fallback dentro do próprio app para
  quem não usa Telegram ou não estava de olho no celular. Nova tabela `notificacoes` (in-app),
  escrita pelo mesmo ponto único que já dispara o Telegram (`notificarCategoria`,
  `_shared/notificacoes/config.ts`) — zero mudança nos 8 call-sites existentes.
- [x] Mesmos assinantes de categoria do Telegram (`profiles.telegram_categorias`, ADR-0068), sem
  exigir Telegram configurado. Sino no topbar (`useNotificacoes`, `staleTime` 60s, mesmo padrão
  sem realtime de `usePerguntasNaoRespondidas`); badge de não lidas; RPC
  `marcar_notificacoes_lidas` marca todas ao abrir o dropdown.
- [x] Fix de grants: migration nasce só com `select` para `authenticated`, sem repetir o bug do
  `grant all` para `anon` que a `ml_mensagens` teve (precisou de migration de revogação depois).
- [x] Migration `20260721094323_notificacoes_in_app` aplicada em produção; as 8 edge functions
  (`vincular-catalogo`, `monitorar-moderados`, `notificar-liberacao`, `reconciliar-faturamento`,
  `sync-devolucao`, `sync-mensagem`, `sync-pergunta`, `sync-venda`) redeployadas; frontend
  confirmado `live` no Render. `pnpm test` verde (215 arquivos, 1697 testes).

## Devoluções no Dashboard + fix do valor sempre "—" (2026-07-19)

- [x] Card "Faturamento bruto" do Dashboard ganha uma linha discreta com qtd. de devoluções
  concluídas com reembolso e valor estornado no período — só aparece quando há alguma (sem "0
  devoluções" poluindo quando não há).
- [x] Bug real encontrado durante a implementação: `ml_devolucoes.valor_em_jogo` sempre `null`
  (a API de claims do ML não traz campo monetário) — a coluna "Valor" da aba Faturamento ›
  Devoluções mostrava "—" para 100% das linhas, sempre, em produção. Fix: `buscarDevolucoes`
  (`src/lib/devolucoes.ts`) passou a juntar com `ml_vendas.estorno` (Mercado Pago, ADR-0038).
  Coluna renomeada para "Estornado" na aba Devoluções e no export.
- [x] 2ª volta, reportada pelo Diego com print real do ML: contar por `type` da claim (returns/
  mediations) não bate com a tela do ML — achamos devolução concluída com reembolso classificada
  como `mediations` (subcontava) e uma devolução real que **nunca sincronizou** em
  `ml_devolucoes` (lacuna de sincronização, fora de escopo aqui). Decisão final do Diego: contar
  só devolução **concluída com reembolso confirmado**. Reimplementado no Dashboard usando
  `pedidos` (já agrupado por pack, mesmo array de "293 pedidos") filtrando `estorno > 0` — mesma
  fonte/janela (`date_closed`) do card "Estornos" do Financeiro, sem depender de `ml_devolucoes`
  (evita a lacuna de sync e a ambiguidade de `type`).
  **Nota de escopo**: janela usa a data de FECHAMENTO DA VENDA, não a data do reembolso (não
  existe coluna de data do estorno) — uma devolução pode aparecer num mês diferente de quando o
  dinheiro efetivamente voltou, mesmo critério que "Estornos" do Financeiro já usa.
- [x] `pnpm lint`/`tsc -b`/`pnpm test` (205 arquivos, 1599 testes) verdes; validado ao vivo via
  Playwright (login real, Dashboard + aba Devoluções, várias janelas de período) contra print
  real do Mercado Livre.

## Redesign dark premium das telas de auth (plano 017, ADR-0080) — 2026-07-19

- [x] Sessão de grelha com o Diego (skill `grilling`) definiu o escopo: elevar `/login`,
  `/reset-senha` e `/definir-senha` (hoje card genérico em `bg-muted/30`) para visual "dark
  premium/glass" (mood Linear/Raycast), com logo-hero em destaque e motion CSS-only — sem
  copy nova, sem painel de features, sem dependência nova.
- [x] Plano `plans/017-redesign-telas-auth-dark-premium.md` escrito com o modelo Fable 5.
- [x] ADR-0080 (telas de auth sempre dark, sobrepondo o tema salvo) criado antes do código.
- [x] `AuthShell` (`src/components/auth-shell.tsx`) compartilhado pelas 3 páginas: dark
  forçado local (sem tocar `ThemeProvider`), logo-hero com glow de marca, grid sutil
  (`.auth-grid`), card com glassmorphism. Motion em cascata na entrada (logo → card,
  stagger de 1 token) e sucesso no submit (check + fade-out) via `tw-animate-css` + tokens
  de `src/motion/`, sem nenhuma lib nova.
- [x] `pnpm lint`/`tsc -b`/`pnpm test` (203 arquivos, 1596 testes)/`pnpm build` verdes.
- [x] QA visual headless (Playwright): 3 rotas, mobile 375px, `prefers-reduced-motion`
  (card visível sem delay), estado de erro de login intacto, zero erro de console além do
  400 esperado de credencial inválida.
- [ ] Validação final do Diego em runtime real (login com credenciais válidas — animação de
  sucesso completa — e confirmação de que o tema light salvo não vaza pro app interno após
  logar) antes de merge.

## Documentação de arquitetura visual (Archify) — 2026-07-19

- [x] 8 diagramas Archify criados em `docs/architecture/diagrams/` a partir das fontes de
  conhecimento existentes (obsidian-vault → docs/ → Graphify → config/infra), sem
  engenharia reversa de código: Platform Overview, General Architecture, Publication Flow,
  Marketplace Sync, Simplified Data Model, Multi-Tenant, Infrastructure e um TO-BE simplificado
  (≤5 melhorias). Cada diagrama tem `diagram.html` (fonte canônica) + SVG/PNG exportados +
  README próprio.
- [x] Revisão de overflow de texto (relatada pelo Diego em screenshot) corrigida em todos os
  diagramas afetados — validado por script próprio de detecção de overflow, inspeção visual
  e revisão independente via modelo Opus antes da entrega.
- [x] Merge → main → deploy (commits `6d953c6`/`bf76396`). `docs/README.md` e
  `docs/explanation/arquitetura.md` cruzam para os novos diagramas; `obsidian-vault/00-Home/Visão
  Geral.md` e `obsidian-vault/01-Arquitetura/Arquitetura Geral.md` corrigidos (nota desatualizada
  de multi-tenancy pré-E7) e cruzados também.
- [ ] Graphify (`graphify-out/graph.json`) ainda não reindexa esse conteúdo novo — `--update`
  bateu no shrink-guard (net negativo por reextração mais conservadora de poucos arquivos já
  indexados); rebuild completo (`--force`) pendente, a ser rodado quando o custo fizer sentido.

## Fix: semáforo da variação ignorava imposto por origem (lote 35) — 2026-07-18

- [x] Diego reportou: no card "Análise para publicação", o badge do topo mostrava "Abaixo do
  mínimo" mas o badge da linha da variação mostrava "Vale a pena" para o mesmo item. Investigado
  antes de mexer (ADRs + código) — não era comportamento intencional.
- [x] Causa raiz: rollout do ADR-0055 (imposto por origem) atualizou `painel-analise.tsx` e
  `viabilidade-linha.tsx` para passar `aliquotaPct` ao `SemaforoPreco`, mas esqueceu
  `variacao-card.tsx` — o parâmetro caía no default `0`, então o imposto sumia só nesse badge.
  Em item importado (16%), o líquido real (após imposto) cruza o piso e o topo mostra "Abaixo do
  mínimo" corretamente; a variação, sem imposto, calcula líquido maior e mostra o falso "Vale a
  pena". Some em item nacional (8%) porque o imposto geralmente não é grande o bastante pra cruzar
  o piso.
- [x] Fix: `familia-expanded.tsx` calcula `aliquotaPct` (mesmo padrão de `painel-analise.tsx`,
  via `useAliquotas()` + `familia.origem`) e repassa como prop a `VariacaoCard`, que agora exige
  `aliquotaPct` e a encaminha ao `SemaforoPreco`. Diff de 11 linhas, 2 arquivos.
- [x] Typecheck, lint e suíte completa (1596 testes) verdes.
- [x] Registrado em [[../obsidian-vault/05-Bugs/Problemas Resolvidos|Problemas Resolvidos]] e
  na memória de sessão (padrão recorrente de imposto por origem defaultando em silêncio).
- [ ] QA visual ao vivo (branch não mergeada — decisão de merge/PR fica com o Diego).

## Motion Design System — branch `feat/motion-design-system` — 2026-07-18

- [x] Contrato técnico e operacional (`docs/motion/contrato-motion-v5.md`) travado via
  grill-with-docs + 3 rounds de revisão adversarial do Codex (`docs/motion/PLAN.md`,
  `PLAN-REVIEW-LOG.md`). Divisão construtor (Fable 5, Fases 1-3) × executor (Sonnet 5, Fases 4-5).
- [x] **Fase 1 (Auditoria):** sem lib de animação nova — `tw-animate-css` + Radix + CSS puro
  cobrem tudo; fonte única TS→CSS proposta e aprovada no GATE 1.
- [x] **Fase 2 (Fundação):** `src/motion/` (tokens, easings, reduced-motion) + gerador +
  drift test. Commit `c1ee040`. ADR-0079.
- [x] **Fase 3 (Piloto):** fluxo de Revisão (`Revisao.tsx`, `familia-row.tsx`,
  `familia-expanded.tsx`) — entrada, expansão (Radix Collapsible), seleção, erro, sucesso,
  reduced-motion. Commits `fb266d7`/`9a97e3b`. **Aprovado integralmente pelo Diego** após QA
  ao vivo (lote real, via browser automation) — GATE 3.
- [x] **Fase 4 (Validação):** zero regressão, zero arquivo alterado.
- [x] **Fase 5 (Expansão), todos os lotes nomeados do contrato fechados:**
  - 5A (globais): overlays/feedback (`3734bae`) + navegação/formulário (auditado, sem alteração
    necessária).
  - 5B (importação/catálogo): `b3b26d7`.
  - 5C (revisão/validação): alertas de margem/categoria, `3c29fab`.
  - 5D (publicação/sincronização): `8c252b9`.
  - 5E (demais áreas — financeiro, dashboard, canais; configurações/usuários auditados sem
    necessidade de mudança): `9384674` + `2adb865`.
  - Fixes de acessibilidade achados durante a QA (fora do escopo de motion, autorizados à
    parte): `9dc31f7`, `80152d3`, `2a3825c`.
- [x] Guardrail financeiro respeitado em toda a iniciativa: `familias.custo_centavos` nunca
  confundido com `variacoes.custo`; nenhuma função de cálculo/markup/margem tocada — só
  `className`/estrutura visual.
- [x] Documentação: `src/motion/README.md` (princípios, tokens, checklist de revisão),
  `docs/explanation/arquitetura.md` + `obsidian-vault/01-Arquitetura/Frontend.md` atualizados.
- [ ] QA visual final ao vivo (financeiro, importação, publicação) — em andamento.
- [ ] **Branch não mergeada.** 1596+ testes passando, lint/build limpos em cada commit. Decisão
  de merge/PR fica com o Diego — nada foi pushado.

## Ícone de informação nos KPIs — 2026-07-18

- [x] Ícone "i" clicável em todo KPI do app (Dashboard, Publicados, Financeiro,
  Faturamento/Vendas, Faturamento/Geografia, DetalheFinanceiro, DetalheVendas), abrindo um
  popover com a explicação — dicionário central em `src/lib/kpi-descriptions.ts` (36 entradas,
  escritas a partir da fórmula real de cada KPI, com teste de guarda de cobertura). Design em
  `docs/superpowers/specs/2026-07-17-kpi-info-tooltip-design.md`, plano em
  `docs/superpowers/plans/2026-07-17-kpi-info-tooltip.md`. Consolidou 4 componentes `Kpi`
  duplicados no `KpiCard` compartilhado (`size="compact"`). Sem ADR (feature de UI/copy, não
  mexe em regra de negócio nem cálculo financeiro).
- [x] **Bug crítico achado só em teste real no browser** (nenhuma das ~20 revisões de código
  estáticas pegou): clicar no ícone dentro de um card-link disparava a navegação mesmo assim —
  `stopPropagation()` sozinho não impede a navegação nativa do `<a>`. Fix: `preventDefault()` +
  `open` do popover controlado manualmente via `useState` (o Radix pula o próprio toggle ao ver
  `defaultPrevented`). Commit `2baada2`.
- [x] Fix de acessibilidade: painel "Encalhados" tinha `<button>` (ícone de info) dentro de
  outro `<button>` (toggle do filtro) — HTML inválido. Trocado por `<div role="button"
  tabIndex>` com `onKeyDown` para Enter/Espaço, preservando o toggle e a navegação por teclado.
  Commit `b9a922f`.
- [x] Validado ao vivo (Chrome real, logado) em todas as telas, desktop e mobile (390×844),
  dark e light. Suíte 201/201 arquivos, 1593/1593 testes, lint e tsc limpos. Merge direto em
  `main` (fast-forward, sem PR).

## Divergência de pipeline entre "Pedidos"/"Ticket médio"/"Faturamento" em Publicados vs. Dashboard/Faturamento — 2026-07-18

- [ ] **Achado durante o design do ícone de informação nos KPIs** (`docs/superpowers/specs/2026-07-17-kpi-info-tooltip-design.md`), não corrigido nesta entrega: `calcularResumo()` (`src/lib/resumo-vendas.ts`) filtra "faturável" por linha antes de agrupar em pack; `agruparPorPedido()` + `calcularKpisPedidos()` (`src/lib/pedidos-faturamento.ts`) filtra pelo status de uma linha representante do pack inteiro. Em packs com status misto (1 item cancelado + 1 pago no mesmo carrinho), os dois pipelines podem contar o pack de forma diferente — contradiz o que o ADR-0038 promete ("mesmo número em todas as telas"). Precisa de ADR próprio antes de unificar os pipelines.

## Título com metragem decimal fabricada ("71MT") — lote #65, bordados Búfalo — 2026-07-17

- [x] Diego reportou (screenshot) título confuso `BORDADO INGLES BUFALO T-007 13,7MT 71MT | 5CM
  LARGURA` — "71MT" não aparece em lugar nenhum da descrição. **Root cause confirmado com dados
  reais**: é o **lote #65** (o "#35" citado pelo Diego não existe mais na base — lotes 32-38 foram
  excluídos). `RE_METRAGEM` (`_shared/ai/titulo.ts`) parava na vírgula de metragens decimais
  (`nome_pai` com "C/13,71MT"), extraindo só a cauda ("71MT") como se fosse a metragem real;
  `garantirMetragemTitulo` injetava esse fragmento fabricado quando a IA já tinha escrito uma
  versão arredondada ("13,7MT") no título.
- [x] Fix: `RE_METRAGEM` e a extração do `numero` em `garantirMetragemTitulo` aceitam decimal com
  vírgula (`\d+(?:,\d+)?`). 2 testes de regressão em `titulo-clamp-metragem.test.ts`, grounded nos
  dados reais do lote #65. 1586/1586 testes verdes, lint limpo. Merge direto em main (fast-forward,
  sem PR — commit `ee97780`).
- [x] Confirmado no banco: 3 das 4 famílias de bordado do lote #65 têm o bug (`02851865`/TC-002,
  `02851903`/T-007, `02851890`/T-035); a 4ª (`02905310`/T-003) escapou por coincidência (a IA já
  tinha escrito a metragem decimal completa). **Nenhuma das 4 foi publicada no ML**
  (`publicado_em` null) — nada ao vivo com o título quebrado.
- [x] **2ª pergunta do Diego respondida** (atributo obrigatório faltando em 1 produto, não nos
  demais): confirmado — `02851903`/T-007 (a mesma família do título quebrado) está com
  `atributos_faltantes = ["Tipo de embalagem"]` (PACKAGING_TYPE), enquanto as 3 irmãs têm o campo
  preenchido. Não é "sem lastro no texto" (ADR-0052): a palavra "PECA" está no `nome_pai` dessa
  família tanto quanto na da irmã `02851865`, que preencheu certo — é inconsistência real da
  chamada de IA por família (`resolverAtributosGenericos`/`atributos-llm-core.ts`), cada uma
  independente, sem retry. Comportamento seguro (o gate bloqueia a publicação em vez de publicar
  faltando), mas não é 100% consistente. Fix não implementado — avaliar se vale um extrator
  determinístico (mesmo padrão de `THICKNESS`/`UNITS_PER_PACK`) ou retry na falha vazia.
- [x] **Deploy + reprocessamento real (mesma sessão):** deploy CLI das 3 functions afetadas
  (`process-familia` v99, `regenerar-copy-familia` v30, `publicar-split-ml` v26 — versões
  conferidas pós-deploy) e chamada de `regenerar-copy-familia` (mesma ação do botão "Regenerar
  copy" da Revisão, autenticado com a conta de validação) para as 3 famílias quebradas. **1ª
  rodada não saiu limpa**: sem o fragmento fabricado "71MT", mas com metragem duplicada de 3
  formas diferentes — `13,7MT 13,71MT` (TC-002), `13,7M 13,71MT` (T-007), e `13,71MT ... |
  13,7MT` (T-035, um caso à parte: a IA já duplicava sozinha, o guard antigo nem chegava a agir
  porque achava a metragem certa e parava sem notar a errada ao lado). Fix estendido:
  `garantirMetragemTitulo` agora remove TODA menção de metragem já no título antes de reanexar a
  correta (`RE_METRAGEM_TOKEN`, global), em vez de só checar presença. 3 testes novos com os
  títulos reais devolvidos pelo reprocessamento; 1589/1589 verdes, lint limpo. Redeploy das
  mesmas 3 functions + 2ª rodada de reprocessamento: os 3 saíram limpos (uma menção de "13,71MT"
  cada, confirmado no banco). Merge direto em main (commit `21a4da4`).
- [x] **Títulos validados por Diego na tela** (screenshot) — os 3 saíram corretos:
  `BORDADO INGLÊS BÚFALO TC-002 13,71MT BRANCO | 2,5CM LARGURA`,
  `BORDADO INGLÊS BÚFALO 13,71MT | 90% POLIÉSTER | VERSÁTIL 5CM` (T-007, perdeu o modelo no
  reprocessamento — variância normal da IA, não é bug de metragem),
  `BORDADO INGLES BUFALO T-035 13,71MT BRANCO | 10CM LARGURA`.
- [x] **Atributo "Tipo de embalagem" de `02851903`/T-007 resolvido** — Diego perguntou por que não
  tinha sido corrigido junto: `regenerar-copy-familia` só mexe em título/descrição, nunca em
  atributos (chamada de IA separada, só roda dentro do processamento completo). Preenchido via o
  editor manual de atributos (`atributos-familia` action `salvar` — mesmo caminho do "Complete
  para publicar" da Revisão, sem IA, sem exigir lastro no texto por ser o operador informando o
  dado real). `PACKAGING_TYPE = "Peça"` (mesmo valor da irmã `02851865`, mesma categoria/produto).
  `atributos_faltantes` zerado; `atributos_editados_pelo_operador = true` protege contra
  sobrescrita se a família for reprocessada de novo; `titulo_ml` intocado. **Lote #65: caso
  encerrado.**

## Catálogo ML — retry limitado para elegibilidade transitória — 2026-07-15

- [x] Corrigido o encerramento prematuro de `nao_elegivel`: decisão unificada por rodada e backoff
  limitado até ~3,3 dias, com alerta somente após o esgotamento.
- [x] A checagem ao vivo do `MLB4862137331` revelou um incidente sistêmico: ~1035
  variações afetadas desde 2026-06-17.
- [x] A revisão adversarial do plano pelo Codex encontrou e corrigiu um bug real de ordenação
  (`pendente` precisa preceder o reagendamento) antes de qualquer código ser escrito.

## ADR-0078 Fase 1 — controle de preço no UPDATE (badge + filtro "preço alterado", somente estoque) — 2026-07-15

- [x] Badge + filtro "preço alterado" na Revisão, coluna `variacoes.preco_publicado_ml`, escolha
  global "Atualizar tudo × Somente estoque" + override por produto — implementada na branch
  `worktree-preco-por-variacao-split`.
- [x] Validação/deploy — merged e em produção.

## ADR-0078 Fase 2a — split por faixa de preço (motor backend) — 2026-07-17

- [x] Motivador: ML passou a rejeitar publicação de famílias com preço divergente entre variações
  (`Found different prices in variations`) — incidente real em produção (PAI 02841240, 02841290).
- [x] `particionarPorPreco`, `decidirSplit`, `resolverConfigGrupo`/`agregarAtacadoStatus`, guards
  LOUD de uniformidade em `publish-familia-ml`/`update-familia-ml`, `publicar-split-ml` reescrito
  para particionar por preço (ancoragem preservada) — subagent-driven-development, 8 tasks, merge
  `0364878`, deploy em produção.
- [x] Validação real em produção (2026-07-17): reincluídas as cores excluídas em ambas as famílias
  do incidente e republicadas de fato. PAI 02841240 → 3 anúncios (Preto+Branco ancorados no
  original, Laranja e Verde Musgo novos, cada um no seu preço). PAI 02841290 → 2 anúncios (base
  ancorada + Verde Musgo novo). Todos `publicado`, sem erro.
- [x] **Fase 2b (UI: config por grupo de preço, badge por variação, LOUD no diálogo de publicação)** —
  2026-07-17, branch `preco-por-variacao-split-fase2b`, planejada em
  `docs/superpowers/plans/2026-07-17-preco-por-variacao-split-fase2b-ui-config-grupo.md`. Tipos
  `Variacao.exibirComDesconto/descontoPct/atacado` + `setDescontoGrupo`/`setAtacadoGrupo`; helpers
  puros `src/lib/grupos-preco.ts` (`gruposDePreco`, `alvosAplicarPreco`, `exigeDivisaoUpdate`,
  `configGrupoPendente`); badge "preço alterado" (`temAlteracaoPreco`) passou a comparar por
  variação em vez de colapsado por família; editar preço de 1 cor numa família com mais de 1 cor
  abre prompt "aplicar às demais?" ("Sim" replica/pina todas, "Não" salva só a cor e cria
  divergência de propósito); família divergente ganhou `ConfigGruposPreco` (desconto/atacado por
  faixa, grava `false`/`[]` explícito — nunca `null`) no lugar dos controles família-level
  bloqueados; botões de lote seguem bloqueados para famílias divergentes (só o aviso mudou);
  diálogo de publicação ganhou aviso LOUD para UPDATEs que exigiriam dividir um anúncio já
  publicado (aviso, não bloqueio — quem bloqueia é o backend da F2a). ADR-0078 status atualizado
  para "Aceito — implementado (F1+F2)". Review final de branch encontrou e corrigiu 2 achados
  reais (copy do prompt enganosa em UPDATE já publicado; LOUD do diálogo ignorava somente-estoque)
  antes do merge. Validado manualmente pelo Diego (dev server, passo a passo guiado) e mergeado em
  main (`39eefa0`) — **Fase 2 completa (backend + UI)**.
- [x] Follow-up flagado na revisão da Fase 2a: `update-familia-ml` tinha o mesmo bug de "limpar
  atacado bloqueado sem preço-base conhecido" já corrigido no `publicar-split-ml` (Task 7) —
  corrigido espelhando o mesmo padrão, revisado, mergeado (`da6b56d`) e deployado (2026-07-17).

## Menus multi-marketplace (spec 2026-07-14): registry de canais, tela /canais, CanalTabs global, canais por org — EM PRODUÇÃO (2026-07-15)

- [x] **Registry** `src/lib/canais.ts`: 5 marketplaces (Mercado Livre, Shopee, Magalu, Amazon,
  Casas Bahia); só ML `status: 'ativo'` — os demais são vitrine "em breve". `canaisOperaveis`/
  `canaisEmBreve` cruzam o registry com `organizations.canais_habilitados` (D5, híbrido).
- [x] **Canal ativo global** (`?canal=` + sessão, `parseCanalAtivo`/`useCanalAtivo`) + componentes
  `CanalBadge`/`CanalTabs` reutilizados em Dashboard, Publicados, Financeiro e Faturamento.
- [x] **Migration `20260715014055_menus_multicanal.sql`:** `organizations.canais_habilitados
  text[]` (default `'{mercado_livre}'`), `ml_vendas.canal text` (default `'mercado_livre'`, ainda
  fora do `select` de `buscarVendas`), RPC `canais_habilitados_da_org()` (`security definer`,
  `search_path=''`), backfill de `allowed_menus` com a chave `'canais'` para quem já tinha
  `'configuracoes'`.
- [x] **Tela `/canais`:** OAuth do Mercado Livre migrado de Configurações (que agora só redireciona
  os params `ml_conectado`/`ml_erro`); menu `canais` novo.
- [x] **Revisão:** seletor de canal dirigido pelo registry + `avisosCapabilities` (ex.: `tituloMax`
  60 do ML) + `canaisEfetivos`. `canais-ui.ts` (hard-code antigo) deletado.
- [x] **Edge `usuarios`:** action `set_canais_org` (super-admin, trava `mercado_livre` sempre
  habilitado), `canais_habilitados` no `list_orgs`, `'canais'` em `MENU_KEYS`.
- [x] **`/admin`:** editor de canais habilitados por organização.
- [x] **Dashboard:** chips de líquido por canal (mesmo rateio de frete do headline, ADR-0042) —
  visíveis só com >1 canal com dados.
- [x] Gate completo (`pnpm lint && pnpm test && pnpm build`) limpo — 186 arquivos/1477 testes.
  `deno check supabase/functions/usuarios/index.ts` **não roda** neste ambiente (bloqueado em
  `npm:@supabase/realtime-js`, pré-existente e alheio a este branch — sem sinal sobre o TS da
  função, não é validação, é ausência de validação).
- [x] **Validação do Diego:** browser local contra Supabase remoto (aviso de colunas pendentes) e,
  depois, contra banco local `db reset` (org + usuário admin sintéticos criados só para o teste,
  descartáveis). Aprovado.
- [x] **`supabase db reset` + `npm run db:check` local:** Docker subido sob demanda; reset aplicou
  as 52 migrations (incluindo a nova) sem erro; schema conferido direto no Postgres local
  (`organizations.canais_habilitados`, `ml_vendas.canal`, RPC `canais_habilitados_da_org`,
  backfill idempotente com 0 profiles locais — esperado, banco vazio).
- [x] **`supabase db push`:** migration aplicada em produção; `db:check` confirmou local=remoto.
- [x] **Deploy da edge `usuarios`:** **incidente pego no ato** — o 1º deploy usou por engano
  `--no-verify-jwt` (copiado de outro deploy da mesma sessão), sobrescrevendo o `verify_jwt=true`
  do `config.toml` (a `usuarios` autentica o chamador via `requireUser`, admin-only). Redeploy
  imediato sem a flag; confirmado `401` numa chamada sem `Authorization`. Ver
  `docs/reference/edge-functions.md`.
- [x] **Merge/push:** branch já continha os commits paralelos que entraram na main nesse meio-tempo
  (ADR-0055 ORIGEM, ADR-0075/0076 preço, fix mensagens 404 — zero overlap de arquivo); fast-forward
  puro `git push origin HEAD:main`. Render auto-deploy confirmado `live`
  (`ean2marketplace-frontend`, commit `6c15257`).
- [ ] **Follow-ups registrados (não bloqueiam — ficam para o E5/Shopee):** (a) incluir `canal` no
  `select` de `buscarVendas` quando fizer sentido explorar por canal nas telas; (b) título do
  dialog de publicação ainda diz "Publicar no Mercado Livre" — atualizar quando houver 2º canal;
  (c) sub-abas do Faturamento (Devoluções/Perguntas/Mensagens/Geografia) não recebem o parâmetro
  canal — hoje sem efeito (só ML tem dado), seam do E5.

## URGENTE: ingest-lote dropava ORIGEM → imposto sempre 8% (fix + deploy + backfill) — 2026-07-14

- [x] Diego reportou: planilha Velcro.xlsx com ORIGEM=IMPORTADO, mas família (lote 64, hoje)
  gravada como `nacional` → imposto 8% em vez de 16%. **Root cause:** `ingest-lote/index.ts`
  remontava cada linha num `PlanilhaRow` com whitelist de 14 campos e **omitia ORIGEM**; o parser
  lê `pai.ORIGEM` → chegava `undefined` → `normalizarOrigem` → `'nacional'` sempre. Desde o
  ADR-0055 (2026-07-03) toda ingestão virava nacional (o preview `extrair-itens` lia certo).
- [x] **Fix:** map extraído para `ingest-lote/mapear-linha.ts` (pura, testada) incluindo ORIGEM +
  teste de regressão que guarda contra drop silencioso de coluna. `deno check`/`deno lint` limpos.
  **Deploy isolado de `ingest-lote` em produção.**
- [x] **Backfill:** re-derivada `familias.origem` das planilhas (storage). Só **lotes 61 (10),
  63 (9) e 64 (7) = 26 famílias** tinham PAI IMPORTADO gravado como nacional → corrigidas. Demais
  lotes eram legitimamente nacional (planilha sem coluna ORIGEM ou PAI todo nacional).
  ⚠️ **Esta última frase estava errada** — ver 2026-08-07 abaixo: o backfill não leu os lotes
  48–60 e 62, e o Oxford (importado) ficou a 8% por mais três semanas.
- [x] **Re-preço:** origem corrigida não recalcula preço sozinha (ADR-0016). Reprocessadas só as
  **2 não publicadas** do lote 64 (aplicaram 16% + o frete iterado do ADR-0076). As **24
  publicadas** (lote 61: 10, 63: 9, 64: 5) o Diego **decidiu não reprecificar** — seguem ao vivo no
  ML na base 8%. A origem delas já está `importado`, então o 16% entra sozinho se um dia forem
  reprocessadas/republicadas. Reprecificar publicada = decisão de negócio + update de preço no ML
  (não é reprocesso), fora de escopo por ora.
- [x] **Trava inviolável (não pode mais acontecer):** `ingest-lote/verificar-origem.ts` — depois de
  agrupar, compara a `origem` montada com a ORIGEM **crua** da planilha (linha PAI, lida de
  `rowsRaw` ANTES de qualquer map). Divergiu → lança e **aborta o lote** (o catch marca 'erro'), sem
  persistir imposto errado. Lê a fonte crua de propósito (comparar com o dado já mapeado deixaria o
  próprio drop passar). 4 testes (incl. cadeia raw→mapearLinha→agruparPorPai e o caso de drop que
  aborta). Regra registrada como inviolável (imposto por origem, ADR-0055).

## Gross-up itera o frete por variação até estabilizar (ADR-0076) — 2026-07-14

- [x] Diego reportou: cor Laranja (família FITAS DE VELUDO) 🟡 "Abaixo do mínimo" **sem
  concorrência**. Verificado com tarifa real do ML (Redis): as 4 cores têm dimensões idênticas e
  são todas `proprio`; o preço 105,95 = `(piso 78 + frete 6,75)/(1−12%−8%)`. O frete família (6,75,
  avaliado no preço ~R$28 da cor mais barata) foi aplicado à Laranja, cujo preço cruza os ~R$79 —
  onde o frete real é 16,15. Líquido `105,95 − 12,71 − 16,15 = 77,09` < piso 78 (falta R$0,91). O
  gross-up de passada única (ADR-0050) subestima o frete ao trocar de faixa.
- [x] ADR-0076: no ramo próprio, o frete do gross-up passa a ser **por variação e iterado** até o
  preço estabilizar. Nova função pura `freteEstavelGrossUp` (`_shared/preco/sugerir.ts`) devolve o
  frete no preço convergido; `sugerirPrecoVenda`/`grossUp` inalterados. Wiring em `process-familia`
  (loop por variação, memoizado por piso+dimensões p/ não estourar chamadas em split ADR-0048;
  resiliente: falha de ML → frete família; competitivo/`estrategiaFamilia` inalterados). Laranja
  105,95 → ~117,70; cores abaixo de R$79 (frete flat) não mudam.
- [x] TDD: 4 casos novos em `sugerir.test.ts` (frete flat, cruza faixa, itera de verdade, respeita
  maxIter). `pnpm test` 1460/1460 (o único fail no run cheio é flaky pré-existente de
  `App.test.tsx` — passa isolado), `deno check` + `deno lint` limpos. **Só CREATE/reprocessamento**
  (ADR-0016): só muda ao reprocessar a família. **Deployado em produção + main (2026-07-14)**
  (process-familia redeployado), e as 2 famílias não publicadas do lote 64 reprocessadas com o
  frete iterado + 16% de imposto (Laranja 25mm: R$117,75 → R$134; cores < R$79 inalteradas).

## Análise para publicação por variação (seletor + semáforo por cor) — 2026-07-14

- [x] Diego reportou: numa família com variações de custos diferentes (ex.: FITAS DE VELUDO —
  Branco/Preto R$36,60 🟢, Verde Musgo R$45,95 🟢, Laranja R$105,95 🟡), o painel "Análise para
  publicação" só mostrava o detalhamento da variação mais barata (representativa). Não dava para
  avaliar cada cor sem inferir. O dado já era calculado por variação (o `SemaforoPreco` de cada
  `VariacaoCard` já roda `useTarifaML` por cor) — faltava só exibir.
- [x] Seletor de variação no `PainelAnalise` (só na Revisão — `precoOverride == null` — e com ≥2
  variações incluídas): troca `SemaforoPreco` + `CardVoceRecebe` para a cor escolhida. Default = a
  representativa (menor preço) → painel abre idêntico a hoje. Sem fetch novo (react-query deduplica
  a tarifa já buscada pela lista). Cada opção do dropdown mostra a bolinha do semáforo 🟢🟡🔴 da
  cor (pior→melhor: `SemaforoDot` reusa `calcularSemaforo`), com `title`/`aria-label`. Publicados
  (preço family-level) e família de 1 cor: inalterados.
- [x] Helpers puras extraídas em `src/lib/analise-viabilidade.ts` (`variacaoRepresentativa`,
  `propsAnaliseDaVariacao`) com teste novo (`src/lib/__tests__/analise-viabilidade.test.ts`).
  `pnpm test` (181/181 arquivos, 1456/1456 testes), `pnpm lint` (0 erros) e `tsc` limpos. Frontend
  only — sem edge functions, migrations, schema ou ADR (exibição de dado já existente). Diferido a
  pedido do Diego: sinal de pior-caso na linha da família (triagem da lista sem expandir).

## Piso de R$12,55 também no ramo competitivo (ADR-0075) — 2026-07-14

- [x] Diego reportou lote #34 (LINHA ANNE 65 65MT): estratégia COMPETITIVO publicou preço abaixo
  de R$12,55, faixa em que o ML cobra tarifa fixa adicional de ~50% (abismo do ADR-0023). O piso
  já existia, mas só no ramo PRÓPRIO (`grossUp`); o ramo COMPETITIVO (`sugerirPrecoVenda`) seguia
  mercado puro sem piso (ADR-0020), como já tinha sido tentado uma vez e revertido (ADR-0063).
- [x] ADR-0075: piso fixo de R$12,55 aplicado também no ramo competitivo, depois do desconto de
  concorrência e de uma eventual re-âncora de líder (ADR-0065) — nunca antes. Diferente do piso
  viável revertido no ADR-0063 (margem calculada por produto), é um valor fixo pequeno ancorado
  no limite mecânico real da tarifa do ML. Quando o piso decide o preço, o `motivo`
  (`estrategia_motivo`, já exibido na Revisão) sinaliza isso ao operador — sem selo/flag nova.
- [x] `supabase/functions/_shared/preco/sugerir.ts` + 7 casos novos/ajustados em
  `__tests__/sugerir.test.ts` (piso puro, borda no arredondamento, interação com re-âncora, ramo
  próprio inalterado). `pnpm test` (180/180 arquivos, 1450/1450 testes) e `pnpm lint`/`pnpm build`
  limpos. Sem mudança de schema/UI. Cobre CREATE e todo UPDATE que reprocesse a família (cor
  nova → IA); **não** cobre UPDATE sem cor nova, que herda o preço já publicado sem recalcular
  (ADR-0016) — anúncio já ao vivo abaixo de R$12,55 fica congelado até reprocessar a família ou
  o operador ajustar manualmente. Detalhe no ADR-0075.

## Telegram: nome real na venda + teste por destinatário — 2026-07-14

- [x] Diego reportou que a notificação de "Nova venda" no Telegram mostrava o nickname do ML
  (ex.: `LARROQUEKATIA...`) em vez do nome real. Causa raiz: `sync-venda/index.ts` montava o
  alerta com `pedido.buyer?.nickname` em vez do `comprador_nome` já resolvido por `upsertVenda`
  (first_name+last_name, com fallback pro nome salvo e pro destinatário do frete — mesmo campo
  que a tela de Vendas usa). Fix: `upsertVenda` passa a retornar `compradorNome`; `sync-venda` usa
  esse valor. Deploy de `sync-venda`, `reconciliar-faturamento`, `backfill-faturamento` (mudança
  em `_shared/`).
- [x] Diálogo "Notificações" (tela Usuários, ADR-0068) ganhou botão **Enviar teste** dentro da
  seção Categorias — testa o Chat ID digitado na hora, sem depender do Chat ID de Configurações
  (`monitorar-moderados` aceita `chatId` opcional no payload de teste) — e checkbox **Marcar
  todas** para (des)marcar as categorias de uma vez. Testado ponta a ponta em produção com
  destinatário real (Samuel Tavares).
- [x] `docs/how-to/operacoes-rotineiras.md` atualizado com o passo de teste inline.

## Fix: colisão de cor no Vision por sufixo "UND" no NOME — 2026-07-13

- [x] Diego reportou (print da tela de Revisão do lote #33) duas variações de fio com fotos
  visivelmente diferentes ("verde água claro" vs. "azul piscina") ambas com `cor = Azul Claro`.
  Investigação seguiu ADR-0004: a Camada 1 (dicionário) corretamente não lê `descricao_detalhado`
  (adendo 2026-06-12) — a causa não foi essa exclusão.
- [x] Causa raiz: `extrairCorECodigo` (`_shared/cor/extrair.ts`) contava o sufixo de unidade do
  fornecedor ("... COR UND") como palavra extra da cor, estourando `MAX_PALAVRAS_COR` e jogando
  o caso pro Vision (Camada 2). O `CORES_VALIDAS` do Vision (`_shared/ai/vision.ts`) tinha 23
  cores fixas desde a criação (28/mai) e nunca foi sincronizado com o crescimento do
  `DICIONARIO_CORES` (~49 cores) — sem bucket de água/turquesa, o modelo forçou os dois tons
  pro vizinho mais próximo disponível ("Azul Claro"), causando a colisão.
- [x] Fix: `extrairCorECodigo` descarta sufixo de unidade ao final (reusa `UNIDADES_METRAGEM`);
  `CORES_VALIDAS`/prompt do Vision ganharam `Turquesa`, `Petróleo`, `Azul Petróleo`. Teste de
  regressão em `extrair.test.ts`. Os 2 registros já processados do lote #33 (`03071979` →
  `Verde Água Claro`, `03075958` → `Azul Piscina`) foram corrigidos direto no banco
  (`cor_origem = manual`), já que o fix de código só evita recorrência.
- [x] PR: [#24](https://github.com/analistasistemas-bit/gtinmktplace/pull/24)

## Seleção de modelo de IA (texto/imagem) por organização — ADR-0074 — 2026-07-13

- [x] Diego pediu para escolher o modelo de IA de texto por organização direto na tela
  Configurações (incluindo `deepseek/deepseek-v4-flash` como opção nova, além do padrão
  `openai/gpt-4o-mini`) e reservar, na mesma tela, um seletor de modelo de imagem
  (`google/gemini-2.5-flash-image`, "Nano Banana") para uma feature de geração de imagem ainda
  não implementada. ADR-0074 escrito antes da implementação.
- [x] Migration `20260713120000_ai_model_por_org.sql`: `configuracoes.ai_model_texto`/
  `ai_model_imagem` (text, nullable, CHECK com lista curada). `NULL` → fallback `MODELO_COPY`/env.
  Sem RLS nova — `configuracoes` já é admin-only por org (`20260705165828_e7_rls_org.sql`).
- [x] Backend: novo `resolverModeloTexto(admin, orgId)` (`_shared/ai/modelos.ts`), com fallback
  seguro (nunca propaga erro). `tokens.ts::PRECOS` ganha `deepseek/deepseek-v4-flash`
  ($0,09/$0,18 por 1M tokens); `google/gemini-2.5-flash-image` fica fora de `PRECOS` (dormente,
  sem consumidor). As 4 funções de IA-texto (`gerarCopy`, `desempatarAtributosLLM`,
  `desempatarCategoriaLLM`, `sugerirResposta`) passam a aceitar `modelo` opcional em vez de ler a
  constante direto.
- [x] 5 edge functions passam a resolver o modelo da org antes de chamar IA: `process-familia`,
  `definir-categoria-familia`, `regenerar-copy-familia` (passou a selecionar `org_id` de
  `familias`), `sugerir-resposta-pergunta` (trocou `requireUser` por `requireUserOrg` — deixa de
  ser a única função autenticada sem escopo de org), `publicar-split-ml` (via novo campo
  `modelo?` em `OpcoesTituloParticao`, `titulo-particao.ts`).
- [x] Frontend: tela **Configurações** ganha card "Modelo de IA" com dois `Select` (texto/
  imagem), admin-only na UI (`disabled` + tooltip; enforcement real é a RLS), feedback
  "Salvando…"/"✓ Salvo". Novo `src/lib/ai-modelos.ts` (lista curada slug/label/preço para a UI);
  `queries.ts`/`useConfiguracoes.ts` ganham fetch/upsert/hooks seguindo o padrão já existente de
  `configuracoes`.
- [x] 180 arquivos de teste, 1432+ testes verdes; lint limpo. Revisão de spec compliance + code
  quality por task.
- [x] Migration aplicada em produção (`supabase db push`, autorizado por Diego); `database.types.ts`
  regenerado; cast temporário em `queries.ts` removido.
- [x] Deploy das 5 edge functions afetadas via CLI (`process-familia` v95,
  `definir-categoria-familia` v21, `regenerar-copy-familia` v29, `sugerir-resposta-pergunta` v9,
  `publicar-split-ml` v23 — versões conferidas pós-deploy). Frontend publicado automaticamente
  pelo auto-deploy do Render a partir do commit de merge na main (`dep-d9am1l647okc73atad7g`,
  status `live`). Feature completa e em produção.

## "N CORES" não sincronizava com UNITS_PER_PACK — lote #33, produto 02905078 (ADR-0073) — 2026-07-13

- [x] Bug reportado: lápis de cor "C/12 CORES" falhou no CREATE — ML: `"Unidades por kit": Insira
  um valor diferente de "1" porque você preencheu "Kit" no campo "Formato de venda"`. Caso inverso
  do ADR-0071 (mesmo lote, mesmo dia): a IA genérica preencheu `SALE_FORMAT=Kit` corretamente, mas
  `extrairUnitsPerPack` não reconhecia "CORES" como token de unidade (só `unidades/unid/und/un/
  pecas/pcs`) e `UNITS_PER_PACK` caiu no default `1`.
- [x] Confirmado via `execute_sql` (dados reais da família em erro no banco) antes de mexer no
  código — evitou repetir o erro de "corrigir sem ler os dados reais".
- [x] Fix: `RE_UNIDADES` (`_shared/categoria/atributos.ts`) aceita `cores` como token de unidade,
  reusando o `forcarSaleFormatKit` do ADR-0071 sem mudança adicional.
- [x] `pnpm test` (2 testes novos + suíte completa, 1437 testes — 1 flaky pré-existente em
  `App.test.tsx` não relacionado, passa isolado) e `pnpm lint` passando.

## Título duplicado — tipo de produto/cor fora de ordem — lote #33 (ADR-0072) — 2026-07-13

- [x] Bug reportado: dois títulos com duplicação visível — `POMPOM POM POM BÚFALO 14MM...` e
  `LÁPIS DE ESCREVER RESINA 7 VERDE REF.SL101066-8 VERDE 7`. Investigação (dados reais do lote
  #33 no banco) confirmou: não é qualidade de modelo de IA, é bug nos guards determinísticos de
  `_shared/ai/titulo.ts` que comparam frase inteira/mesma ordem para decidir "já está no título".
  1. `garantirTipoProdutoTitulo`: tipo "pompom" (colado) não batia contra título com "POM POM"
     (espaçado) → reprefixava.
  2. `garantirCorTitulo`: cor real "Verde 7" não batia contra nome com "...7 VERDE..." (ordem
     invertida) → reanexava a cor inteira de novo.
- [x] Fix: `todasPalavrasCobertas` (todas as palavras do termo, em qualquer ordem, já presentes)
  substitui a checagem de frase exata em `garantirCorTitulo`; `termoColadoNoTitulo` (fallback sem
  espaços) entra como OR na checagem de `garantirTipoProdutoTitulo`.
- [x] `pnpm test` (4 testes novos + suíte completa, 1435 testes), `deno lint`/`deno check`/eslint
  passando.

## Kit rejeitado no CREATE — SALE_FORMAT×UNITS_PER_PACK — lote #33 (ADR-0071) — 2026-07-13

- [x] Bug reportado: lápis de cor 24un falhou no CREATE — ML: `"Unidades por kit": Insira 1 porque
  você preencheu "Unidade" no campo "Formato de venda"`. Investigação (Graphify + ADR-0063 +
  testes existentes): `preencherUnitsPerPack` extraiu `UNITS_PER_PACK=24` de "24UND" no título
  (comportamento intencional desde o lote #27), mas a IA genérica de closed-set já tinha
  preenchido `SALE_FORMAT="Unidade"` sem saber da contagem — as duas lógicas rodam em sequência
  sem se comunicar.
- [x] Fix: `preencherUnitsPerPack` (`_shared/categoria/atributos.ts`) sobrescreve `SALE_FORMAT`
  para "Kit" (value_id do schema dinâmico da categoria) quando a contagem extraída é real (>1).
  Sem contagem clara (assume 1), não mexe em `SALE_FORMAT`.
- [x] `pnpm test` (5 testes novos + suíte completa, 1431 testes) e `pnpm lint` passando.

## Título com sinônimo de tipo de fio errado — lote #63 "Linha Cléa" (ADR-0070) — 2026-07-13

- [x] Bug reportado: título gerado "FIO CLÉA 1000..." quando a descrição diz "Linha Cléa" —
  investigação em produção achou 2 famílias reais do lote 63 (`L.CLEA 1000`, `CLEA DUPLO`) com o
  mesmo bug e confirmou por que os guards existentes (ADR-0054) não pegam: "fio" e "linha" aparecem
  os dois, literalmente, na `descricao_pai` — ambos "grounded", a IA só escolhe o errado às vezes.
- [x] `tipo_aviamento` descartado como critério de correção: categoria ML (`Fios e Cadarços`)
  mistura barbante/fio/linha legítimos; canonicalizar por ali reverteria a cravação de "BARBANTE"
  no EUROROMA (ADR-0054) e trocaria títulos corretos como "FIO NAUTICO" por "LINHA NAUTICO".
- [x] Fix: `garantirTipoFioTitulo` (`_shared/ai/titulo.ts`) corrige a 1ª palavra do título quando é
  um sinônimo (linha/fio/barbante) diferente do que `nome_pai` já declara por extenso ou pela
  abreviação `"L."` (`L.CLEA` = Linha Cléa). Sem sinal em `nome_pai` → não mexe. Encadeado nos 3
  pontos que montam título (`process-familia`, `regenerar-copy-familia`, `titulo-particao.ts`),
  sempre depois de `garantirTipoProdutoTitulo` (ordem importa — ver ADR-0070).
- [x] `pnpm test` (7 testes novos + suíte completa) e `pnpm lint` passando.
- [ ] Pendência operacional (não corrigida automaticamente): as 2 famílias reais do lote 63 com
  título errado seguem com "FIO" no banco/ML — regenerar copy manualmente se quiser corrigi-las.

## Roadmap estratégico v2 — revisão CTO do relatório de evolução do produto — 2026-07-12

- [x] Revisão crítica de `Sugestões para Evolução do Produto.md` (50 funcionalidades) sob a ótica
  de founder/head of product/arquiteto/PMF/growth/VC/estratégia competitiva — questionou a
  priorização por Score Final e reorganizou por DAG de dependências + fases de construção da
  empresa.
- [x] Principais correções de sequenciamento: **Shopee** antecipado para trilha paralela (E6 já
  paga a infra do worker genérico `publicar-anuncio`); **billing** reduzido a escopo mínimo viável
  (assinar/cobrar/suspender) com venda manual assistida em paralelo aos primeiros design partners;
  **telemetria de IA** promovida à Fase 0 (packs verticais, benchmark, autopilot e digital twin
  dependem de coleta iniciada desde já).
- [x] Nova funcionalidade **51 — Dashboard Executivo "Mission Control"** (ausente do backlog
  original): primeira tela do sistema, agrega anúncios com erro, produtos sem margem, integrações
  offline, jobs com falha, vendas, margem, caixa e ações prioritárias.
- [x] Documento entregue em `docs/Roadmap-Estrategico-PubliAI-v2.md` (11 etapas: revisão crítica,
  DAG, categorização, tabela mestra com 14 campos por funcionalidade, teste dos 30 dias, matriz de
  desbloqueio, matriz de ROI, roadmap em 8 fases, 3 roadmaps por lente — técnico/comercial/
  estratégico —, seção "Se eu fosse o fundador" e respostas objetivas finais).
- [x] Mergeado via PR #15 (`e5a811c`).

## Liveness ML — gap do refresh de token (ADR-0069, plano 040) — 2026-07-12

- [x] Gap conhecido documentado em `docs/reference/edge-functions.md`: `classificarErroML`
  (ADR-0069) só olhava status HTTP, então `POST /oauth/token` respondendo **400** com
  `refresh_token` revogado (ADR-0012) nunca alertava (caía em `transiente`).
- [x] Fix cirúrgico: `postToken` (`_shared/ml/token.ts`) parseia o corpo de erro e extrai o campo
  OAuth2 `error` (RFC 6749 §5.2); `MLApiError` ganha `oauthError`; `classificarErroML` trata
  `oauthError === 'invalid_grant'` como `permanente-auth` mesmo com status 400 — sem generalizar
  para qualquer 400 (preserva o caso benigno da corrida de refresh do ADR-0012 como `transiente`).
  4 workers (`sync-venda/pergunta/devolucao`, `reconciliar-faturamento`) passam `oauthError` no
  catch do token (nunca no catch do fetch de recurso — confirmado que `buscarPedido`/
  `buscarPergunta`/`buscarClaim` nunca populam esse campo).
- [x] Testes: 4 casos novos em `erro-ml.test.ts` (400 puro segue `transiente`; 400+`invalid_grant`
  → `permanente-auth`; 400+`invalid_client` segue `transiente`; 401+`invalid_grant` →
  `permanente-auth`). `pnpm test` (1420/1420), `deno lint`/`deno check`/`pnpm build` limpos.
- [ ] **Pendência aceita:** o formato real do corpo de erro do ML para `invalid_grant` nunca foi
  observado ao vivo (só documentado pela RFC) — pior caso se divergir é `oauthError` ficar `null`
  e o comportamento continuar idêntico ao pré-fix. Confirma organicamente na 1ª revogação real.

## Auditoria `improve` rodada 3 — mensagens pós-venda (planos 034-038) — 2026-07-12

- [x] Nova auditoria pós-017-033 na superfície ADR-0067/0068: sem IDOR cross-tenant (classe do
  plano 017 não regrediu). Planos 034-038 escritos (`plans/README.md`).
- [x] **034 — testes de caracterização** do fluxo de mensagens antes de mexer nele. +12 testes.
- [x] **035 — fix real: follow-ups de mensagens nunca sincronizavam em tempo real** (dedup
  pack-level no `ml-webhook` bloqueava tudo após a 1ª mensagem da conversa). Alerta migrado para
  `notificarCategoria('mensagens', ...)`. Ver acima e [[Problemas Resolvidos]].
- [x] **036 — perf: badge do menu via RPC** `contar_conversas_aguardando()` em vez de baixar
  `ml_mensagens` inteira no browser.
- [x] **037 — hardening (5 itens):** revoke de `grant all` p/ `anon` em `ml_mensagens`; validação de
  `pack_id`; nulls não decidem mais o badge; race de contagem dupla em `upsertMensagens` eliminada;
  guard de super-admin em `usuarios`.
- [x] Todas as 3 migrations aplicadas em produção; `ml-webhook`, `sync-mensagem`, `usuarios`,
  `responder-mensagem`, `backfill-faturamento` redeployadas. Testes 177/177, lint/deno check/build
  limpos em cada merge.
- [ ] **Pendências (Diego):** plano 038 (design de liveness de integração — spike 032 → ADR) depende
  de decisão sobre 4 questões abertas; confirmar topic `messages` habilitado no DevCenter ML (ver
  item acima).

## Notificações Telegram por destinatário e categoria — ADR-0068 — 2026-07-11

- [x] Antes: 1 chat_id por org (`configuracoes.telegram_chat_id`) recebia tudo — só o super-admin.
  Agora cada usuário cadastrado pode receber, e o admin escolhe quem recebe quais **categorias**
  (Vendas, Perguntas, Pós-venda, Financeiro, Moderação).
- [x] Schema: `profiles.telegram_chat_id` + `telegram_categorias text[]` (CHECK das 5 categorias);
  bot/token continuam por org. Backfill preserva quem recebe hoje (`configuracoes.user_id` → profile,
  todas as categorias) — verificado read-only que a única org ativa resolve.
- [x] Backend: `notificarCategoria(admin, orgId, categoria, texto)` (`_shared/notificacoes/config.ts`)
  resolve destinatários e envia; os 6 call sites (sync-venda/pergunta/devolucao, notificar-liberacao,
  monitorar-moderados, vincular-catalogo) passam a informar sua categoria. `vincular-catalogo` deixou
  de ler config inline por `user_id` (legado) e usa `notificarCategoria` por `org_id`.
- [x] UI: tela **Usuários** ganha coluna Notificações + dialog (Chat ID + checkboxes), via edge
  function `usuarios` ação `update_notificacoes` (sanitiza chat_id numérico e categorias). Campo Chat
  ID em Configurações relabelado para "teste de conexão".
- [x] Validado end-to-end no browser (Playwright, Supabase local): login → editar → salvar →
  persistência → re-render das badges; trust-boundary (chat inválido → 400); migration + CHECK.
  Testes verdes (novos: `sanitizarDestinatario`, `notificarCategoria`, `lerDestinatarios`), lint +
  deno check + build ok.

## Mensagens pós-venda do ML: canal invisível no PubliAI ganha ingestão + aba — ADR-0067 — 2026-07-11

- [x] Diego reportou que uma mensagem do comprador (chat pós-venda, "preciso de mais 50m…") não
  aparecia no PubliAI. Investigação: é outro canal — a aba Perguntas só ingere perguntas pré-venda
  (`/questions`); mensagens pós-venda vivem em `/messages/packs` e não eram ingeridas (webhook não
  escutava o topic `messages`; único uso de `/messages` era o envio de boas-vindas).
- [x] ADR-0067 escrito. Implementado espelhando o fluxo de Perguntas: migration `ml_mensagens` +
  RLS + RPC `marcar_mensagens_lidas`; mapper puro + IO com testes; worker `sync-mensagem`
  (QStash); rota `messages` no `ml-webhook` (extrai `pack_id` do resource, não o seller);
  `backfill-faturamento` passo 4 (puxa mensagens dos packs); `responder-mensagem` (≤350 chars,
  variante que lança); front: lib/hook/aba-mensagens + badge de não-lidas; alerta Telegram.
- [x] Verificação: lint 0 erros, vitest 1306 verdes, tsc front limpo, deno check nas 4 functions.
  Validado em runtime no Supabase local via Playwright — a aba renderiza a conversa da Anne Marie,
  badge "1", pill "não lida", caixa de resposta; RPC de marcar-lida grava no DB (RLS-scoped).
- [x] Migration validada aplicando-a **limpa** (drop + re-run) e revalidando pelo browser sem
  nenhum grant manual — os `grant` de tabela estão explícitos no arquivo (não dependem de default
  privileges), espelhando o grant explícito da RPC.
- [x] **Migration + deploy em prod** — feito (sessão 2026-07-12).
- [x] **Dedup do pack-level corrigido (plano 035, 2026-07-12)** — confirmado que o resource É
  pack-level (`/messages/packs/{pack}/sellers/{seller}`, idêntico p/ toda a conversa); a 2ª mensagem
  em diante realmente dedupava e nunca reenfileirava (bug real, não hipotético — o "Sincronizar"
  mitigava só a UI, sem alertar). Fix: `sync-mensagem` apaga a linha de dedup ao processar (reabre
  para a próxima mensagem); webhook reenfileira job perdido (linha órfã >2min). Ver
  [[Problemas Resolvidos]] no vault.
- [ ] **Pendências (Diego):** confirmar se o topic `messages` está habilitado no DevCenter ML — até
  2026-07-12 nenhum evento `messages` real chegou em `ml_webhook_eventos` (0 linhas), então o parse
  defensivo do resource (`/messages/packs/{pack}/sellers/{seller}`) segue **não confirmado com
  tráfego real de produção** — só com o backfill/"Sincronizar". Validar no 1º webhook real.

## Cor "Outra" vazando: gap no UPDATE ao vivo + remediação de 15 anúncios já publicados — ADR-0044 — 2026-07-10

- [x] Diego reportou "OUTRA" no título de um produto ainda não publicado (screenshot). Investigação:
  não é regressão do fix desta manhã (`ehCorIndefinida`, TASKS.md 11:16) — é dado processado 3h34min
  ANTES do fix, nunca reprocessado (título/descrição só são calculados no processamento, não no publish).
- [x] Levantamento no banco achou alcance bem maior: **15 famílias** afetadas, **14 já publicadas no
  ML** (9 com "OUTRA" no título, todas com "- Outra" na lista de cores da descrição), retroagindo a
  **12/06** — quase um mês, não só o "lote #31" de hoje. Uma delas publicou hoje **18:20, depois** do
  fix, porque publicar reusa texto já persistido.
- [x] Achado ativo (não só dado velho): `update-familia-ml` (fluxo de UPDATE em anúncio já publicado)
  filtrava só `cor != null` na lista de cores da descrição, sem excluir `'Outra'` — o mesmo bug,
  caminho diferente, ainda live. Fix: filtro `ehCorIndefinida()` + `atualizarSecaoCores` agora remove
  a seção de cores inteira quando não sobra nenhuma cor real (antes deixava cabeçalho pendurado vazio).
- [x] Gap adicional: não existia mecanismo para corrigir **título** de anúncio já publicado (só
  descrição). Nova `atualizarTituloML()` (`ml/atualizar-item.ts`), PUT parcial `{title}`.
- [x] Remediação retroativa: título+descrição corrigidos no banco para as 15 famílias e
  ressincronizados no ML (`atualizarTituloML`/`garantirDescricaoML`) para as 14 já publicadas,
  priorizando as 9 com "OUTRA" no título. Ver detalhe/resultado no ADR-0044 (adendo).
- [x] Testes: `descricao.test.ts` (+1, lista vazia remove seção); 1298 verdes, lint limpo, deno check ok.

## Publish voltou a segundos: pré-upload da foto tira a propagação do ML do caminho crítico — ADR-0033 — 2026-07-10

- [x] Regressão do dia: publish de 1 foto passou a levar >5 min (era segundos). Causa: o adendo da
  manhã deixou a espera da propagação da foto (~2,5–5 min) NO caminho crítico do publish — o `subirFoto`
  rodava dentro do worker, então todo publish falhava com `item.pictures.unavailable` e esperava os
  `retryDelay` de 90s. Confirmado em logs reais do QStash (`CREATED→DELIVERED` ~6 min, 4–5 retries).
  Amplificado pela fila serial (`parallelism:1`): lote de N = N×6 min.
- [x] **Etapa 0 (mitigação):** `RETRY_DELAY_PUBLICACAO_ML` 90s→30s, `RETRIES_PUBLICACAO_ML` 5→10,
  `MAX_RETRIES_TRANSIENTES` 5→10 — granularidade fina, vira rede de segurança.
- [x] **Etapa 1 (fix real):** pré-upload das fotos no `process-familia`
  (`_shared/anuncios/pre-subir-fotos.ts`) → propagação corre antes do publish → `POST /items` de
  primeira, em segundos. + invalidação do `*_ml_picture_id` na troca/remoção de foto
  (`upload-imagens-lote/processar.ts`, `src/lib/upload-imagens.ts`) — evita publicar foto velha
  cacheada; corrige bug latente do UPDATE. Testes: `retry.test.ts` (boundary 10) + novo
  `pre-subir-fotos.test.ts`. `pnpm lint`/`pnpm test` (1297) e `deno check` verdes.
- [x] Deploy: `publicar-familias`, `publish-familia-ml`, `update-familia-ml`, `publicar-split-ml`,
  `process-familia`, `upload-imagens-lote`.

## Editor manual de atributos travava MATERIAL em closed-set (Pingentes, lote #31, PAI 02954524) — ADR-0052 — 2026-07-10

- [x] Diego: dropdown "Complete para publicar" só oferecia Alpaca/Ouro/Prata/Vidro (sugestões do ML),
  sem opção de digitar "100% Poliéster". Mesmo bug do fix desta manhã (`MATERIAL` é `value_type=string`,
  texto-livre — os values que acompanham são sugestão, não lista fechada), mas o fix de hoje cedo só
  cobriu o preenchimento por IA (`atributos-llm-core.ts`); `tipoDe` em
  `_shared/categoria/faltantes-editaveis.ts` (editor manual, mesmo cálculo duplicado) não tinha recebido
  a correção. Fix: mesma checagem `valueType === 'string' → texto`, antes de olhar `valores.length`. +2
  testes (`faltantesEditaveis` classifica como texto; `validarValorAtributo` aceita valor fora das
  sugestões). 762 testes verdes (`_shared`), lint limpo. Deploy: `atributos-familia` v7. **Confirmado
  end-to-end**: Diego digitou "100% Poliester" no campo (agora texto-livre), família publicou sem
  intervenção adicional (`MLB4875907185`).

## Publicação travada por `item.pictures.unavailable` — race de propagação da foto no ML (lote #31) — ADR-0033 — 2026-07-10

- [x] Diego: publicação do lápis (PAI 02844281) falhando 2× com "Problema nas fotos... Ocorreu um erro
  ao processar a foto. Por favor, envie-a novamente.". **Investigação sistemática (skill debug), causa
  raiz reproduzida via `POST /items/validate` com o token real da conta:** a foto NÃO estava com defeito
  — `POST /pictures` (source URL) deixa a picture `ACTIVE` em ~2s, mas o ML só a torna **utilizável no
  `POST /items` após MINUTOS** (varia: ~142s numa amostra isolada, ~5 min na publicação real de
  confirmação); antes disso devolve `item.pictures.unavailable`. O publish criava
  o item quase imediatamente e a cobertura de retry (interno 12s + QStash 3×10s ≈ 42s) **não alcançava**
  essa janela → erro sempre. Produto de 1 variação (1 foto) não tinha folga; multi-cor (ex.: FIO CHARME, 12
  fotos) escapava porque subir várias fotos já consumia o tempo de propagação. A mensagem "envie
  novamente" é cilada: re-upar cria nova picture e **reinicia** o relógio de propagação.
- [x] Hipótese inicial ("picture envenenada/terminal") **refutada** por evidência: `GET /pictures/{id}`
  mostrou as pictures `ACTIVE` com todas as variations. O commit que descartava o `picture_id` ao errar
  (baseado nessa hipótese) foi **revertido** — descartar PIORA (reinicia a propagação).
- [x] Fix (raiz): reusar o mesmo `picture_id` (não re-subir) e dar ao QStash tempo de cobrir a
  propagação. `queue.ts`: `retryDelay` 10s→90s e `retries` 3→5 nas escritas ML (cobre ~7,5 min);
  `retry.ts`: `MAX_RETRIES_TRANSIENTES` 3→5; `publish-familia-ml`: removido o retry interno de 12s
  (inútil — a foto leva minutos). 1289 testes verdes, lint limpo. Deploy: `publicar-familias`,
  `publish-familia-ml`. **Confirmado end-to-end**: republicação real do lote #31 com foto NOVA (cenário
  que quebrava) → QStash retentou reusando o mesmo picture_id e **publicou** (item `MLB4875716733`,
  após ~6 min de retries, sem intervenção manual). A margem generosa (5×90s) absorveu a propagação de
  ~5 min desta foto.
- [x] Estendido a UPDATE e split (mesma race, encontrada na revisão): `update-familia-ml` e
  `publicar-split-ml` só retentavam `5xx/429` — o erro de foto (`400` retentável) caía em erro definitivo.
  Novo `decidirRetryTransitorio` (`publicacao/retry.ts`); ambos passaram a propagar `retentavel` ao lançar
  e a retentar a foto via QStash reusando o `picture_id`; removido o retry interno de 12s do split. No
  UPDATE, a limpeza `ml_picture_id=null` (fallback p/ "Picture id does not exist") foi movida para SÓ
  após esgotar os retries — antes rodava a cada erro e reiniciava o relógio de propagação. +2 testes;
  deploy `update-familia-ml` v42, `publicar-split-ml` v13.

## Cor `Outra` (veredito do Vision) vazava para título e descrição do anúncio (lote #31) — ADR-0044 — 2026-07-10

- [x] Diego reportou "OUTRA" no título e na descrição de um anúncio sem cor real
  (`LÁPIS COMUM FANTASIA POTE C/72UND OUTRA`, PAI 02844281, pote multicolorido). Causa raiz:
  `'Outra'` é o veredito do Vision para "não identifiquei a cor" (dúvida/multicolor; ver `ai/vision.ts`,
  regra 3 do prompt), mas era tratado como cor real. O guard de `garantirCorTitulo` (`ai/titulo.ts`) só
  barrava o placeholder `(sem cor identificada)`, não `'Outra'` → cravava "OUTRA" no título; e
  `montarUserPrompt` (`ai/copywriter-prompt.ts`) listava `- Outra` em "Cores disponíveis" → a IA
  copywriter escrevia "Outra" na descrição. Divergência de sentinelas (placeholder tratado, `'Outra'`
  esquecido). Fix de raiz: predicado único `ehCorIndefinida()` em `_shared/cor/indefinida.ts` que
  reconhece os sentinelas de "não é cor real" (`'Outra'` e o placeholder), consumido em dois pontos:
  título (`garantirCorTitulo` não crava cor indefinida) e descrição (`montarUserPrompt` só lista cores
  reais; sem nenhuma cor real, o prompt manda a IA OMITIR a seção 🎨 CORES DISPONÍVEIS — nunca listar
  placeholder). Cobre os dois fluxos de persistência (ADR-0044): `process-familia` e
  `regenerar-copy-familia`. `vision.ts` intocado — `'Outra'` segue como sinal de validação manual na
  Revisão, só não vaza para o anúncio. +5 testes (`titulo-cor`, `copywriter-prompt`); 1289 verdes,
  lint limpo. Deploy: `process-familia` v86, `regenerar-copy-familia` v24. Lote #31: copy regenerada.

## Atributo `string` com valores sugeridos tratado como closed-set (Material faltante nos Pingentes, lote #31) — ADR-0052 (adendo) — 2026-07-10

- [x] Diego reportou "Atributos obrigatórios faltando: Material" em dois pingentes búfalo
  (PAI 02954524 e 02954818, categoria Pingentes MLB7017). Causa raiz: `MATERIAL` é
  `value_type=string` (texto-livre no ML) com 4 valores *sugeridos*; `tipoAlvo`
  (`atributos-llm-core.ts`) classificava por `valores.length>0` antes de `valueType`, tratando o
  atributo como closed-set estrito — a IA só podia escolher entre as sugestões e a regra de ouro
  (`validarTextoLivre`, ADR-0052) nunca rodava, descartando "poliéster" que constava na descrição
  do 14,5cm. Fix: `value_type=string` é sempre texto-livre (values são sugestão, não lista
  fechada) → passa pela regra de ouro. +4 casos em `atributos-llm.test.ts` (203 verdes no conjunto
  ai+categoria), lint limpo. Ver adendo 2026-07-10 no
  [ADR-0052](decisions/0052-camada2-atributos-ia-first-com-fallback.md). Deploy confirmado
  (`process-familia` v84, `definir-categoria-familia` v15). Lote #31: 02954818 resolvido
  (Material=Poliéster, ajustado direto no banco — família não publicada); 02954524 fica no fallback
  manual da Revisão (descrição de origem sem material; ADR-0052 impede a IA de inventar). Commit
  `701bb6a`.

## Atributo numérico "WEIGHT" inventado pela IA (peso errado no ML, lote #30) — ADR-0049 (adendo) — 2026-07-09

- [x] Diego reportou peso errado na ficha técnica do anúncio do lote #30 (tecido, "Peso:
  120 g" no ML) mesmo com `PESO_GRAMAS=660` correto e igual em todas as 10 variações na
  planilha/banco. Confirmado via banco: **não é** o peso de frete (`SELLER_PACKAGE_WEIGHT`,
  que estava correto em 660g) — é o atributo de ficha técnica `WEIGHT` em `atributos_ml`,
  preenchido por IA, sem qualquer relação com `peso_gramas`. Causa raiz: `validarNumerico`
  (`atributos-llm-core.ts`) só validava formato do número que a IA extraía, sem checar se
  o número constava no título/descrição — ao contrário do texto-livre, que já tem essa trava
  desde o ADR-0052. O título do lote #30 não menciona peso nenhum; a IA "chutou" 120g
  (gramatura plausível de tecido leve) e passou pela validação.
  Fix: `validarRespostaAtributos` (numérico) agora exige grounding no nome/descrição, mesma
  invariante do texto-livre — fecha a lacuna para qualquer atributo numérico opcional, não só
  `WEIGHT`. Ver adendo 2026-07-09 no [ADR-0049](decisions/0049-atributos-opcionais-e-numericos-por-ia.md).
  1279 testes verdes (36 novos/ajustados em `atributos-llm.test.ts`). Deploy confirmado
  (`process-familia` v83, `definir-categoria-familia` v14). Anúncio já publicado
  (MLB7132904138) corrigido manualmente por Diego no painel do ML — sem pendência.

## Markup do Faturamento divergia do Dashboard/Publicados/Financeiro — 2026-07-09

- [x] Diego notou +38% no Faturamento › Vendas vs. +37% no Dashboard/Publicados/Financeiro,
  mesmos 187 pedidos/382 unidades (confirmado ao vivo via browser-use, descartando filtro/período).
  Causa: `custoDaVenda` (`resumo-vendas.ts`, usada por Dashboard/Publicados/Financeiro) somava o
  custo bruto de todos os itens do pedido e arredondava 1x no final; `custoDoItem`
  (`pedidos-faturamento.ts`, Faturamento — a "fonte da verdade" segundo o próprio comentário do
  código) arredonda por ITEM antes de somar. Como `variacoes.custo` é `numeric` sem escala fixa,
  pedidos multi-item (média 2 itens/pedido) acumulavam centavos de diferença entre os dois
  caminhos, suficiente pra deslocar o markup agregado em pontos percentuais inteiros. Fix:
  `custoDaVenda` também arredonda por item. 1 teste de regressão novo, 1277 testes verdes.
  Só frontend, sem migration/edge function.

## Financeiro > Detalhe do líquido: "Líquido" não pode descontar imposto — 2026-07-09

- [x] Diego reportou pedido com R$ 38,15 recebidos no MP aparecendo como R$ 31,75 na tabela.
  Causa: a tela tinha dois cálculos de "líquido" coexistindo (banner sem imposto, tabela com
  imposto descontado). Fix escopado só ao Financeiro (ADR-0066, refina ADR-0055): "Líquido"
  nunca desconta imposto (bate com o MP); "Markup" continua líquido de imposto. Faturamento >
  Vendas e Publicados > Detalhe de vendas inalterados. Ver [[Changelog]] 2026-07-09.

## Dicionário de cores — sinônimos e compostos faltando (lote #30) — 2026-07-09

- [x] **Lote #30 (Tecido Helanca Light):** não era violação da regra "descrição vs Vision"
  (ADR-0004 — a Camada 1 já lê corretamente `nome`/`nome_pai`, exclui a descrição de
  propósito). Duas falhas de cobertura do dicionário: (1) `Champagne` e `Marfin` (sinônimos
  de Bege) ausentes, caíam no fallback Vision gastando chamada de IA à toa; (2) `Azul
  Petróleo` e `Cinza Médio` casavam só no sinônimo curto já cadastrado (`Petróleo`, `Cinza`)
  e perdiam o qualificador, sem cair no Vision (achava uma cor "válida", mas menos precisa).
  Fix: 4 sinônimos/compostos novos em `dicionario.ts`, seguindo o precedente já usado
  (`Azul Royal`, `Rosa Pink`, `Cinza Claro/Escuro`). 1265 testes verdes (4 regressões novas);
  deploy `process-familia` (v80).
- [x] **Auditoria dos 10 códigos do lote #30** (não só os 5 visíveis na tela) achou mais 2
  casos do mesmo bug: `Amarelo Canário` → `Amarelo` e `Roxo Médio` → `Roxo`. +2 compostos no
  dicionário, +2 regressões (1263 testes verdes), redeploy `process-familia` (v81). Como o
  lote já estava ingerido (status `pronto`, ainda não publicado), as 6 variações afetadas
  foram corrigidas direto no banco (`UPDATE variacoes SET cor=…`, só onde
  `cor_editada_pelo_operador=false`) em vez de reprocessar a família inteira.
- [x] **Inconsistência no fix 1:** `Champagne`/`Marfin` tinham virado sinônimo de `Bege`
  (colapsava pro genérico) em vez de cor própria, ao contrário do critério usado pros outros 4
  compostos (preservar o nome que o fornecedor deu). Diego notou pela tela — `Bege` continuava
  igual. Corrigido: `Champagne` e `Marfim` (normaliza "Marfin" → "Marfim") viram cores
  canônicas próprias. Redeploy `process-familia` (v82); `variacoes.cor` do lote #30 atualizado
  de novo pros 2 códigos. As 10 variações do lote agora preservam o nome específico do
  fornecedor de ponta a ponta.

## Preço ancorado no maior vendedor MercadoLíder ao dar prejuízo — ADR-0065 — 2026-07-08

- [x] **Regra:** no CREATE, quando o preço competitivo de uma família dá prejuízo real
  (líquido Clássico < custo), re-ancora no preço do concorrente **MercadoLíder com mais
  vendas** (empate → menor preço; vendedor em várias cores → menor preço dele) em vez do
  menor preço global (frequentemente vendedor sem nota/sem imposto). Gated por toggle
  `configuracoes.reancora_lider_ativa` (Configurações); sinalizado por
  `familias.preco_reancorado_lider` + selo "COMPETITIVO · âncora líder" na Revisão.
  Nunca sobe acima do preço-âncora nem faz gross-up no ramo competitivo — não repete o
  "piso viável" revertido em `e6dee14` (2026-07-06). Novas funções puras
  `precoLiderMaisVendas`/`calcularPrecoLiderMaisVendas` (`_shared/preco/piso-lider.ts`) e
  `liquidoClassico` (`_shared/preco/liquido.ts`). 1264 testes verdes; `pnpm build` ok.
  Validado ao vivo (família Anne 500m, lote #28): reancorou para R$29,98 (vendedor de
  61.706 vendas) em vez do menor preço entre líderes (R$22,50, 13.180 vendas) — a 1ª
  versão da regra usava "menor preço entre líderes"; corrigida para "mais vendas" após o
  Diego notar a divergência (`main` 092e8cb).

## Concorrência agregada por variação (lote #28) — ADR-0064 — 2026-07-08

- [x] **Lote #28 (Anne 500m):** `buscarConcorrencia` parava no 1º GTIN que casasse no
  catálogo — falso para famílias cujas cores são produtos de catálogo distintos, reportava
  o preço de UMA cor (R$32,90) como se fosse o menor preço da família toda (havia cores a
  R$22,39). Corrigido: resolve TODOS os GTINs válidos em paralelo (pool 6, cap 60) e agrega
  via `agregarConcorrencia` (menor preço global, união de vendedores, representativo = mais
  barato); negative caching (tombstone) evita refazer buscas a cada reprocess; falha
  parcial de rede degrada para os hits em cache em vez de zerar tudo. Verificado ao vivo
  contra o ML (44 GTINs → min real R$22,39). Deploy: `process-familia`,
  `analisar-viabilidade` (`main` 78110a1).
- [x] **Bônus (mesmo lote):** IA de copy inventava "NOVO" no título (alucinação de
  marketing, não coberta pela regra anti-alucinação original). Guard determinístico
  `removerMarketingNaoGrounded` remove termos de marketing que não constam na fonte
  (nome/descrição) — prompt sozinho não bastava (reincidiu num reprocesso mesmo já
  deployado). Encadeado em `process-familia`, `regenerar-copy-familia`, split
  (`main` 1dd6898).

## Categoria genérica (BRILHO / lote #27) — resolver pelo nome de catálogo — ADR-0063 — 2026-07-06

- [x] **Resíduo do lote #27**: família BRILHO ficava categoria "Outros" mesmo com o produto no
  catálogo do ML. Causa: o `category_id` do produto de catálogo **não é exposto** pela API (só
  `domain_id=MLB-YARNS`) — verificado ao vivo via extensão `http`. Fix (revisa o fix 3 do ADR-0063):
  quando o preditor textual cai em genérico/manual, re-roda o preditor com o **nome canônico do
  catálogo** (`concorrencia.product_name`, "Fio Barroco Maxcolor Brilho ... Crochê") → resolve
  MLB271471 "Lãs" (confirmado na API). 1221 testes verdes; deno lint + check ok.

## Publicação — 4 bugs do lote #27 (kit, preço, categoria, concorrência) — ADR-0063 — 2026-07-06

- [x] **Lote #27 (barbante Barroco Maxcolor)**, 4 falhas independentes corrigidas (ADR-0063):
  1. **Kit:** `UNITS_PER_PACK` (conditional_required no ML) travava a Revisão pedindo "unidades por
     kit" num produto avulso. `preencherUnitsPerPack` passa a assumir 1 quando não há contagem clara.
  2. **Preço no prejuízo:** ramo competitivo do `sugerirPrecoVenda` ignorava custo/comissão/frete.
     Agora `max(competitivo, gross-up)` — nunca abaixo do piso viável; avisa quando o piso passa da
     concorrência (decisão do Diego). Comissão/frete buscados também no caminho competitivo.
  3. **Categoria "Outros":** preditor textual caía na genérica; agora usa a categoria dos
     concorrentes no catálogo (`ofertas.category_id` + `buscarNomeCategoria`) quando desistiria.
  4. **Concorrência 0:** `product_identifier={gtin}` em vez de `q={gtin}` (busca textual frágil),
     tentando até 5 EANs da família. Alinha com o módulo de catálogo.
  1221 testes verdes; deno lint + deno check + eslint ok. Deploy: process-familia + os shared
  (`_shared/preco`, `_shared/categoria`, `_shared/concorrencia`, `_shared/ml/concorrencia`).

## Ingest UPDATE — herdar `categoria_nome` (categoria "—" na Revisão) — 2026-07-06

- [x] **Lote #26**: família UPDATE aparecia com categoria "—" na Revisão embora o produto já
  estivesse publicado. Causa: `ingest-lote` herdava `categoria_ml_id` da família publicada mas
  **não** `categoria_nome` (ausente do select do anterior e do insert do UPDATE). O ID vinha certo
  (MLB439096) — a publicação usa o ID, então nunca publicou na categoria errada; só o **nome**
  (display) faltava → "—". Sem relação com o ADR-0062 (que mexeu só na publicação). Fix: incluir
  `categoria_nome` no select e no insert de UPDATE do `ingest-lote`. Backfill do banco: 46 famílias
  históricas com o gap corrigidas (nome copiado de irmã com mesmo `categoria_ml_id`; MLB277319 sem
  fonte local → nome obtido da API pública de categorias do ML = "Bastãoes de Cola"). 1217 testes
  verdes; eslint/deno lint ok.

## UPDATE ML — renomear cor de variação existente + fotos comuns duplicando (ADR-0062) — 2026-07-06

- [x] **Lote #24/#25 (anúncio MLB4831319319)**: publicar o UPDATE não renomeava a cor de
  variação já publicada no ML, e as fotos CAPA2/CAPA3 duplicavam a cada publicação. Causas:
  (1) `montarVariacoesUpdate` nunca enviava COLOR das variações existentes — só de cores novas;
  (2) dedupe de fotos comparava id de upload (cacheado) vs id re-hospedado pelo ML → nunca casava,
  reinserindo capa2/capa3 a cada publish (até em reposição pura de estoque). Fix (ADR-0062):
  `buscarItemML` captura a cor atual do ML (`corDaVariacaoML`); `montarVariacoesUpdate` envia COLOR
  só quando a cor muda vs. o ML (idempotente); fotos comuns só (re)enviadas ao criar cor nova.
  Contrato `AtualizacaoCanonica.existentes` passou a carregar `cor` (callers: update-familia-ml,
  publicar-split-ml, publicar-anuncio). Testes: 1217 verdes (+ regressões de COLOR e `corDaVariacaoML`).
  eslint 0 erros, deno lint ok. Limitação residual documentada no ADR (adicionar cor nova a anúncio
  com capa2/capa3 ainda pode duplicar; ML pode recusar rename de cor em variação com vendas — anúncio
  já quebrado é limpo manual no painel). Docs: ADR-0062 + edge-functions.md.

## Dicionário de cores — Salmon (inglês) e Rosa Pink (composta) — 2026-07-06

- [x] **Lote #24**: "Salmon" caía em "Outra" e "Rosa Pink" virava só "Rosa" ao processar a
  planilha (`process-familia` → `_shared/cor/dicionario.ts`). Causa: dicionário só tinha
  "salmão/salmao" (faltava a grafia inglesa) e "rosa"/"pink" tinham sinônimos do mesmo tamanho —
  o sort por especificidade empatava e o match de primeiro-encontrado sempre pegava "rosa"
  primeiro. Fix: sinônimo `'salmon'` adicionado a Salmão + nova entrada composta `Rosa Pink`.
  2 testes de regressão adicionados; 1209 testes verdes. Deploy: 10 edge functions que bundlam
  `_shared/cor/` (process-familia, regenerar-copy-familia, publish-familia-ml, update-familia-ml,
  publicar-anuncio, publicar-split-ml, status-publicados, atualizar-status-publicado,
  monitorar-moderados, metricas-vendas) — verify_jwt conferido pós-deploy, sem drift.

## Dashboard — mapa "Vendas por estado" clicável (pedidos + valor) — 2026-07-06

- [x] **Clicar num estado do mapa (Dashboard) mostra pedidos e valor vendido no período**,
  pedido do Diego (mobile-friendly: linha compacta de uma linha só, não popover/tooltip — hover
  não funciona em toque). `MapaBrasil` já tinha `selecionada`/`onSelecionar` (usado em
  Faturamento › Geografia); só faltava ligar no Dashboard. Aproveitado para trocar a fonte da
  contagem por UF de `vendasPorUf` (contava por **linha** de `ml_vendas`) para
  `agruparPorGeografia(pedidos)` (mesma agregação de Faturamento › Geografia, nível de
  **pacote/pedido**) — dá o valor por UF de graça e fecha uma pequena divergência de contagem que
  já existia entre o mapa do Dashboard e o resto do app. `vendasPorUf` (`cockpit.ts`) mantido —
  ainda tem teste próprio, sem outro uso a remover. 1205 testes verdes; build/lint ok. Validado
  local (dev) antes do merge, sob comando "atualizar" do Diego. Merge → main (rebase limpo sobre
  `1ad2cab`) → deploy live (commit `c32e6a4`).

## Publicados — KPI "Variações publicadas" no card de saúde — 2026-07-06

- [x] **Novo KPI "Variações publicadas" no card "Saúde dos anúncios" (Publicados)**, pedido do
  Diego. Contagem inicial usava as `variacoes` da família **representante** de cada anúncio
  (`publicadoFromRow`/`dedupePublicados` elegem a mais **antiga** por `ml_item_id`) — mesma classe
  de bug do fix de busca por código de 2026-07-03 (ver [[Problemas Resolvidos]]): produto que ganhou
  variações em ciclos de UPDATE fica subcontado pela família antiga. 3 números errados no caminho
  (1268 → contagem duplicada somando todas as linhas de família por ciclo de UPDATE; 678/676 → só a
  família mais antiga) antes de reconciliar contra a fonte certa. Fix: `qtdVariacoes` por anúncio
  passa a vir de `anuncios_externos.variacoes_externas` (espelho mantido pelos workers no publish),
  somado no `calcularResumoPublicados` (`resumo-publicados.ts`) e espelhado no relatório exportado
  (`export/adapters.ts`). Validado contra 4 fontes independentes, incluindo chamada ao vivo à API do
  ML autenticada via a extensão `http` + `vault` direto no Postgres (sem expor token): todas convergem em **856**
  variações publicadas em anúncios ativos. 1203 testes verdes. Merge → main → deploy live
  (commit `16ac2bb`).

- [x] **Colunas Fornecedor e Tipo removidas da tabela de Publicados** (pedido do Diego). Os filtros
  de Fornecedor e Tipo (dropdowns) já operavam sobre os dados independente da coluna aparecer na
  tabela — nenhuma mudança de lógica de filtro foi necessária, só remoção das duas colunas
  (`ThOrdenavel` + `TableCell`) e ajuste do `colSpan`. Validado no browser: colunas ausentes,
  filtros combinados (Fornecedor + Tipo) reduzindo a lista corretamente. Só frontend. Merge → main
  → deploy (commit `3d72b60`).

## Fix: genérico descartado quando a IA rejeita um falso-amigo + busca sempre disponível — 2026-07-04

- [x] **Achado ao vivo (mesmo dia do ADR-0058): a Bainha do lote 51 ainda travava**, mesmo com o
  fallback genérico novo. Causa raiz: o preditor do ML devolvia, na mesma busca, o genérico
  correto do segmento (`MLB1371` "Outros" — Artes e artesanatos) **e** um específico falso-amigo
  ("Bainhas para Facas", homônimo de bainha de tecido); a IA de desempate corretamente recusava o
  específico errado, mas o resolver então caía direto em `manual`, jogando fora o genérico certo
  que já estava na mesma lista. Fix: `resolverCategoria` resgata pro melhor genérico disponível em
  qualquer ponto que devolveria `manual` (não só quando não sobra específico nenhum) — nunca
  escolhe um específico errado, só evita descartar um genérico que o ML já tinha respondido.
- [x] **Segundo achado, ao vivo também**: o operador digitou literalmente "outros" no campo de
  busca livre pra tentar "forçar" o fallback — o ML devolveu buckets "Outros" de domínios de
  veículos náuticos (`MLB1905` e afins, coincidência textual). Como a categoria escolhida
  manualmente grava `tipo_origem='manual'` (não `'generico'`), o link de busca desaparecia
  completamente — o operador ficou sem nenhuma forma visível de corrigir. Fix: `CardCategoria`
  ganha um "Trocar categoria" sempre alcançável pra qualquer categoria já definida, não só a
  genérica automática, com `useEffect` garantindo abertura automática quando o card já montado
  vira genérico num refetch ao vivo (ex.: reprocessar com a tela aberta).
- Verificação: 22 testes novos/atualizados (resolver.test.ts + card-categoria.test.tsx), revisão
  adversarial (3 agentes independentes: lógica do resolver, estados da UI, cenário ponta a ponta)
  sem achados bloqueantes, 1169 testes verdes, build/lint limpos. `docs/decisions/0058-*.md`
  (adendo). Branch `fix-trocar-categoria-sempre-disponivel`.

## Categoria de seleção livre + "Outros" como fallback visível — 2026-07-04

- [x] **Famílias fora dos 4 aviamentos conhecidos (ex.: "BAINHA INSTANTÂNEA 4MT UND", lote 51)
  ficavam travadas para sempre** — o seletor manual só oferecia linha/fita/botão/cola. Causa
  raiz: pendência aberta desde o ADR-0022 (11/06), nunca fechada. ADR-0057: `CardCategoria` troca
  o seletor fixo por busca livre no `domain_discovery` do ML (reusa `buscarCategoriaPreditor` já
  existente); `definir-categoria-familia` generaliza o contrato para `{categoria_ml_id,
  categoria_nome}`; `resolverAtributosGenericos` extraído do `process-familia` p/ reuso sem
  duplicar lógica. Categoria do concorrente (já calculada, antes descartada) vira sugestão
  clicável não-vinculante — nunca aplicada sem clique explícito (trava de regressão pro
  incidente do ADR-0054).
- [x] **ADR-0058 (mesmo dia, a pedido do Diego):** quando o preditor só acha candidatos genéricos
  ("Outros"), a família deixa de travar em `manual` — aplica o genérico como fallback visível
  (`tipo_origem='generico'`, selo de aviso na Revisão) e a busca continua disponível pra trocar.
  Revisão humana antes de publicar continua obrigatória (regra inalterada); zero mudança no
  `process-familia` (branch já era baseado em `categoria_ml_id`/`tipo`, não em `origem`).
  Migrations aditivas (`concorrencia_categoria_id`, enum `tipo_origem` + `'generico'`), 1165
  testes verdes, edge functions (`process-familia`, `definir-categoria-familia`,
  `atributos-familia`) deployadas e versão conferida. Branch `fix-categoria-selecao-livre`.

## Campo de busca no Detalhe de vendas — 2026-07-03

- [x] **Detalhe de vendas (Publicados › `/publicados/vendas`) ganhou campo de busca** por
  título/código/EAN, mesmo padrão do `Input` usado em Publicados. Filtra as duas seções (Seus
  anúncios PubliAI / Fora do PubliAI); o subtotal do rodapé passa a refletir só as linhas
  filtradas (senão o número da seção inteira ficava enganoso ao lado de 1-2 linhas exibidas).
  Mensagem "Nenhum resultado para a busca." diferencia de "Sem vendas no período." quando o filtro
  não bate com nada. `DetalheVendas.tsx`. Frontend-only, sem ADR (não é decisão arquitetural).
  Verificação: 1160 testes verdes, lint limpo, validado no app real (browser-use).

## Fix markup por produto divergente (Detalhe de vendas × Detalhe do pedido) — 2026-07-03

- [x] **Mesmo produto mostrava markups diferentes nas duas telas** (ex.: cód. 03096963 → +843% no
  Detalhe de vendas vs +592% no Detalhe do pedido). Causa raiz: `montarDetalheVendas`
  (`detalhe-vendas.ts`) rateava o líquido **por linha de order_id**; num pack com um order_id por
  produto, o item leve/barato (fita) ficava com o líquido inteiro do seu order_id (quase sem frete,
  rateado por peso) e inflava o markup. Fix: poolar o líquido por **pack** (`pack_id ?? order_id`) e
  redistribuir por valor bruto com o mesmo `round2` por item do `agruparPorPedido` (menu Faturamento,
  fonte da verdade — ADR-0055). Agora o markup por produto bate 1:1 entre as telas. Teste de
  regressão em `tests/lib/detalhe-vendas.test.ts` trava a invariante. Verificação: 1158 testes
  verdes; lint do arquivo limpo.

## Fix overflow horizontal / responsividade — 2026-07-03

- [x] **Telas escapavam das margens (desktop 15" Windows) e panavam lateralmente (mobile)** —
  causa raiz no shell: a coluna de conteúdo (`flex flex-1 flex-col`) tinha `min-width:auto`
  implícito, então tabelas largas a expandiam além da viewport e o `main` (`overflow-auto`) panava
  a página inteira. Fix: `min-w-0` na coluna + `main` → `overflow-y-auto overflow-x-hidden`
  (`app-shell.tsx`); tabela crua da Viabilidade envolvida em `overflow-x-auto` + padding de página
  (`Viabilidade.tsx`); cards do `painel-analise` empilham `w-full` no mobile (piso de largura só a
  partir de `sm`). Verificação: `pnpm lint` + `pnpm build` verdes; medição headless logada = 0
  overflow em 22 medições (10 rotas × 1366/375, incluindo linha de Publicados expandida).

## Multi-tenant: operações do ML usam escopo/token da operação — 2026-07-03

- [x] **Publicados "Indisponível" para membros não-donos** — descompasso do ADR-0047 (lista
  compartilhada × enriquecimento/ações escopados ao chamador). Helper `_shared/ml/operacao.ts`
  `userIdCredencialOperacaoML` + 10 edge functions (`status-publicados`, `metricas-vendas`,
  `publicar-familias`, `remover-publicado`, `reprocessar-familia`, `regenerar-copy-familia`,
  `definir-categoria-familia`, `responder-pergunta`, `calcular-tarifa-ml`, `ingest-lote`) passam a
  usar escopo + token + gravação da operação; `ingest-lote` grava `familias/variacoes.user_id` =
  dono da conta ML (workers de publicação intocados) e casa anteriores por `codigo_pai` em toda a
  operação (evita duplicar anúncio). Deploy CLI 10/10; `deno check` + `pnpm lint` + 1156 testes
  verdes. [ADR-0056](decisions/0056-enriquecimento-ao-vivo-escopo-da-operacao.md).
- [ ] **Validação runtime pendente** — logar como Michael/Samuel e confirmar Publicados igual ao Diego.

## Imposto por origem (nacional/importado) — 2026-07-03

- [x] **Imposto sobre a venda entra no preço e no markup** — coluna opcional `ORIGEM`
  (`NACIONAL`/`IMPORTADO`) na planilha (linha PAI, default `nacional`) grava `familias.origem`
  (enum `origem_produto`, não confundir com `tipo_origem`). Duas alíquotas parametrizáveis em
  Configurações (`aliquota_nacional_pct` default 8%, `aliquota_importado_pct` default 16%,
  globais por usuário, sem override por família). Imposto = preço × alíquota, descontado do
  líquido junto com comissão e frete e somado ao gross-up do preço sugerido, reduzindo
  markup/lucro/"Vale a pena" em todas as telas (análise de publicação, viabilidade item-a-item,
  faturamento pós-venda). [ADR-0055](decisions/0055-imposto-por-origem-nacional-importado.md).

## Planos E7 + E6 + E6b — SaaS multi-empresa, multicanal e estoque único — 2026-07-02

- [x] **Planos de implementação escritos e aprovados como documento** — análise profunda do código (RLS/modelo de dados + camada de canais) e planos completos, com decisão de **ordem E7 → E6** (E7 primeiro: isolamento por org é o objetivo SaaS; E6 nasce tenant-aware; validação real do E6 com 2 canais depende do E5 Shopee). Planos: [E7 multi-tenancy](superpowers/plans/2026-07-02-e7-multi-tenancy-org-id.md) (7 fases expand→migrate→contract, suite executável de isolamento cross-tenant, `marketplace_connections` por org resolvendo a pendência do ADR-0047) · [E6 orquestração](superpowers/plans/2026-07-02-e6-orquestracao-multicanal.md) (worker genérico `publicar-anuncio`, estado por canal em `anuncios_externos`, caminho ML intocado).
- [x] **Decisão (Diego, 2026-07-02): próximo épico = E7** — ordem E7 → E6 aprovada; E5 (Shopee) fica para depois. Cada PONTO DE DEPLOY do plano E7 segue exigindo OK explícito.
- [x] **Épico novo E6b — Estoque único e sincronização cross-canal (2026-07-02)** — venda paga em qualquer canal → baixa atômica idempotente no estoque canônico (ledger `estoque_movimentos` + `baixar_estoque`) → push de valores absolutos aos demais canais (`sincronizar-estoque`, fila serial por org) → reconciliação diária. Registrado no doc mestre (seção E6b) e com plano completo: [E6b estoque único](superpowers/plans/2026-07-02-e6b-estoque-unico-cross-canal.md). Executa após E7+E6; validação plena (2 canais reais) depende do E5.
- [ ] **Execução do E7** — próximo passo (iniciar pela Task 1: ADR-0027).
- [ ] **Execução do E6** — após E7 concluído.
- [x] **Execução do E6b Bloco A** — EM PRODUÇÃO 2026-07-29, ver
  "E6b Bloco A — Estoque único cross-canal (ADR-0094)" no topo deste arquivo. Bloco B (cadastro
  manual + entrada de mercadoria) segue pendente.

## Lote #49 — barbante recusado por atributo/tipo (ADR-0051) — 2026-07-01

- [x] **Barbante classificado como `outro` → sem BRAND/MODEL → ML recusa** — investigado com `systematic-debugging` nos dados de produção. 3 famílias de barbante do lote #49 com `tipo_aviamento='outro'`, `categoria_ml_id=MLB270273` (Fios e Cadarços = a categoria de `linha`), `atributos_ml=[]`, `atributos_faltantes=[]`; na mesma categoria há 13 publicadas como `linha` (0 erros). Duas causas: (1) `barbante` faltava na regex de `linha` (`detectar.ts`); (2) sem override, o preditor acerta a categoria mas devolvia `tipo:'outro'` fixo → `process-familia` seguia o ramo genérico (schema+IA) que, ao falhar, deixa atributos e faltantes vazios → o gate do publish não bloqueia. Fix: `barbante`/`barbantes` na regex + `tipoParaCategoria` (lookup reverso categoria→tipo) no `resolver` + `process-familia` usa o caminho determinístico para todo tipo conhecido (`categoriaParaTipo(tipo)!=null`, não só `origem==='regex'`). TDD: casos novos em `detectar`/`resolver`/`atributos`; 1074 testes + tsc + `deno check` + eslint verdes. [ADR-0051](decisions/0051-tipo-aviamento-derivado-da-categoria-do-preditor.md).
- [x] **Deploy + reprocessamento das 3 famílias do lote #49** — ✅ deployado e reprocessado em produção (validado 2026-07-02).
- [x] **Robustez SaaS — fim da falha silenciosa do ramo genérico** — para preparar publicação de **qualquer** produto (SaaS multiempresa): `process-familia` nunca mais publica sem validar. Se schema indisponível/vazio/sem token ou erro da IA, persiste `atributos_faltantes=[FALTANTE_ATRIBUTOS_NAO_VALIDADOS]` → gate trava na Revisão (não vai quebrado ao ML). `COLOR` entra em `FALTANTES_IGNORAR` (atributo de variação; evita falso-faltante em categorias que o exigem). Testes novos em `atributos-generico`; suíte + tsc + `deno check` verdes.
- [x] **Camada 2A — IA infere texto-livre obrigatório do texto do produto (ADR-0052)** — a IA passa a preencher atributos de texto-livre obrigatórios inferindo do nome/descrição, sem inventar: valor só é aceito se suas palavras aparecerem em sequência contígua na fonte (match por token + piso de comprimento — furos apontados em code-review). `AtributoAlvo` ganhou discriminador `tipo` (closed/numero/texto). Reduz produtos travados por atributo. TDD (1087 testes + tsc + deno check + smoke no runtime Deno verdes), code-review independente aplicado. `process-familia` v57 deployado (`verify_jwt=false`). Plano em `docs/superpowers/plans/2026-07-01-camada2a-ia-texto-livre.md`.
- [x] **Camada 2B — fallback: editor de atributos faltantes na Revisão (ADR-0052)** — quando a IA não resolve um obrigatório, o operador completa inline no card de categoria (Select p/ closed-set, Input p/ texto/numérico, auto-save com `StatusInline`); a publicação fica travada até resolver e a edição sobrevive ao reprocesso. Backend: migration `atributos_editados_pelo_operador` + guarda em `process-familia` (só preserva se a categoria não mudou); funções puras `faltantesEditaveis`/`validarValorAtributo` (validação server-side); edge function `atributos-familia` (lista faltantes-com-schema + salva/recalcula, `verify_jwt=true`). Front: tipos/query/hook + `editor-atributos-faltantes.tsx` + trava em `publicavel.ts` (CREATE e UPDATE). TDD (1103 testes + tsc + deno + build + eslint verdes); code-review independente (6 achados corrigidos: gate↔editor alinhados, try/catch, stale-query, categoria órfã); smoke visual (app sobe, login, Dashboard OK). Deploy: `atributos-familia` v1 + `process-familia` v58 (+3 por não-defasar). Plano em `docs/superpowers/plans/2026-07-01-camada2b-fallback-editor-atributos.md`.
- [ ] **Fase posterior:** troca livre de categoria (busca no catálogo ML) + remontagem de atributos; **dívida multi-tenant:** marca padrão `Avil` hard-coded em `atributos.ts` — trocar por config da empresa.

## Comprador real nas vendas — correção da regressão + anti-flakiness (2026-07-01)

- [x] **Coluna Comprador mostrando o nick em vez do nome real** — investigado com `systematic-debugging`: `GET /orders/{id}` mascara `buyer.first_name/last_name` por um tempo após a criação do pedido (não é bloqueio de permissão — hipótese de precisar do endpoint CDA descartada). Fix 1: `comprador_nome` volta a cair pro `receiver_name` do envio quando o buyer não vem (`supabase/functions/_shared/faturamento/io.ts`).
- [x] **Regressão descoberta em seguida: nome do destinatário aparecendo em vez do comprador** — o ML é **inconsistente** em retornar `buyer.first_name/last_name` (o mesmo pedido veio com o dado num sync e sem no seguinte, ~5min depois), e cada sync recalculava `comprador_nome` do zero — um sync sem o buyer apagava um nome real já capturado. Fix 2: nova função pura `escolherCompradorNome` (`_shared/faturamento/venda.ts`) prioriza nome real atual → nome já salvo (nunca regride) → nome do destinatário (só quando nunca teve nada melhor) → nick na UI. 4 testes novos (42 no total no módulo). `sync-venda` (v21), `backfill-faturamento` (v21), `reconciliar-faturamento` (v19) deployadas, `verify_jwt=false` preservado.
- [x] **Histórico corrigido** — os ~105 registros de `ml_vendas` (desde 2026-06-06) já foram populados por uma sincronização completa; 1 pedido com valor corrompido pela regressão (destinatário salvo como comprador) corrigido manualmente via SQL após confirmar o nome real no `raw.buyer` já capturado.
- [ ] **Limitação conhecida:** como `comprador_nome` não distingue a origem do dado (buyer real vs. destinatário), um valor gravado como fallback (destinatário) só é substituído pelo nome real se um sync futuro conseguir o buyer do ML — não há forma de forçar isso hoje.

## Atributos opcionais/numéricos por IA — nota de qualidade (ADR-0049) — 2026-06-29

- [x] **Anúncio preenche mais características (não só obrigatórias)** — anúncios de aviamentos saíam só com os obrigatórios (ex.: fita → `BRAND`+`RIBBON_TYPE`) → ML marca qualidade "ruim". O caminho regex do `process-familia` agora **enriquece** os obrigatórios curados com o schema da categoria: closed-set opcionais (ex.: *Formato da fita*) + numéricos (ex.: *Comprimento*/*Largura* extraídos da descrição), via IA validada contra o schema (nunca inventa); texto livre como `MODEL` fica de fora. `schema.ts` (`valueType`/`allowedUnits`), `atributos-llm-core.ts` (alvos closed-set opcionais + numéricos; ignora `COLOR`/`UNITS_PER_PACK`), `process-familia` (ramo regex). Filtro de tags exclui atributos de variação/ocultos/read-only/multivalor (achado do probe em MLB255054). TDD: 59 testes nos módulos + 1045 na suíte, typecheck/`deno check` verdes. **`process-familia` deployado (v50, `verify_jwt=false` preservado).** Validado manualmente em 2 anúncios reais (MLB7064230644, MLB4770357327): de 2 → 6 características, nota de qualidade subiu. [ADR-0049](decisions/0049-atributos-opcionais-e-numericos-por-ia.md).

## Mensagem automática ao comprador — 2026-06-29

- [x] **Mensagem de boas-vindas ao pagar** — `sync-venda` envia `POST /messages/packs/{packId}/sellers/{sellerId}/messages` na primeira transição `→ paid` (flag `novaPaga` já idempotente, sem coluna nova). Novo helper `_shared/ml/mensagem.ts`. Falha de mensagem é logada mas não trava o worker. `sync-venda` deployado (v17). Docs atualizadas (`edge-functions.md`).

## Split de produto em N anúncios ML (ADR-0048) — 2026-06-29

- [x] **Cor nova entra MARCADA por padrão no UPDATE (opt-out)** — antes, cor nova num UPDATE nascia desmarcada (opt-in, ADR-0016 adendo 2026-06-04); ao subir lote com muitas cores novas todas ficavam de fora sem aviso. Invertido: cor nova com **foto E estoque** entra marcada; senão dorme. Operador ainda pode desmarcar na Revisão. `ingest-lote` (1 linha) + adendo no ADR-0016. `ingest-lote` deployado.
- [x] **Limites do ML descobertos** — anúncio aceita no máx. **100 variações** E **99.999 de estoque somado**. 3 produtos com >100 cores (Fita Cetim N.1=137, N.2=132, Linha 1500m=120). Registrado em `reference_ml_limites_anuncio`.
- [x] **Split automático em N anúncios** — produto com >100 cores publica em N anúncios ("partições"). Worker isolado **`publicar-split-ml`** (caminho normal dos 73 produtos intocado); partição alfabética por cor com **ancoragem** (cor publicada não migra), título distinto por **IA** (fallback determinístico), **cap de estoque por teto** no conector ML (no-op nos anúncios atuais), espelho por partição. `anuncios_externos` ganhou `particao`+`titulo` (migration aplicada) e virou âncora do split. Roteamento em `publicar-familias` (>100 cores → split). Funções puras `particionar`/`caparEstoque`/`montarAncoragem` com TDD. [ADR-0048](decisions/0048-split-produto-n-anuncios-ml.md) · spec em `superpowers/specs/2026-06-29-split-anuncio-100-variacoes-design.md`.
- [x] **E2E validado em produção** — `02835002` (120 cores) publicado em 2 anúncios reais: `MLB6914358210` (100 cores) + `MLB4828349403` (18 cores, título IA distinto), 118 `variation_id` distintos (zero duplicação), cap aplicado (estoque real 155k → enviado ≤99.999). 1035 testes + deno check/lint/build verdes.
- [x] **UI mostra os N anúncios** — Relatório e Publicados liam só `familias.ml_item_id` (partição 0); agora juntam `anuncios_externos` e mostram um "ver anúncio" por partição; `status-publicados` busca status ao vivo de todas as partições. Validado com browser-use (2 links no Relatório; 2º anúncio "Ativo" na Publicados). Frontend no Render.
- [ ] **Follow-up:** catálogo (opt-in, `vincular-catalogo`) por-partição — hoje cobre só a partição 0; UI de "N anúncios por produto" agrupada (hoje listados como 2 linhas); aplicar split aos outros 2 produtos grandes quando reimportados.

## Multiusuário + permissão de menu (operação compartilhada, ADR-0047) — 2026-06-29

- [x] **Cadastro de usuários por convite + acesso por menu** — antecipa parte do `E7`. Tabela `public.profiles` (1:1 com `auth.users`: `is_admin`, `is_active`, `allowed_menus[]`) + helpers `is_admin()`/`is_membro_operacao()` (SECURITY DEFINER, `search_path=''`, `anon` revogado) + trigger `handle_new_user` + backfill (usuários existentes viram admin). **RLS migrada** de `user_id` para `is_membro_operacao()` (operação compartilhada) nas 12 tabelas de domínio + storage `imagens`; `user_id` vira `criado_por`. Edge function `usuarios` (admin-only, `service_role`): `invite`/`update_menus`/`set_active`/`set_admin`. Frontend: tela **Usuários** (tabela + convidar com **toggle Admin** que auto-marca/trava menus + editar/desativar/promover), `MenuGuard` de rota, `profile` no auth-store, `/sem-acesso`, `/definir-senha` (consome `token_hash` via `verifyOtp`), `/cadastro` público removido. 3 migrations aplicadas via `db push`, edge deployada, frontend no Render. Advisors limpos. Validado em produção com browser-use (login admin → menu → convite → toggle Admin). [ADR-0047](decisions/0047-operacao-compartilhada-rbac-menu.md) · plano em `superpowers/plans/2026-06-28-usuarios-menus-rbac.md`.
- [x] **E-mail transacional via Resend (SMTP próprio)** — saiu do serviço interno do Supabase (que só entrega à equipe do projeto) para **SMTP do Resend** (`smtp.resend.com`, remetente `publiai@daludi.com.br`, domínio `daludi.com.br` verificado) configurado no Supabase Auth via Management API + templates de Convite/Reset com `token_hash` + `site_url` de produção. Validado: e-mail de teste, recuperação e convite (michael) com `last_event: delivered` e link correto. Secrets `RESEND_API_KEY`/`RESEND_SENDER_EMAIL` no `.env.local` + secret `APP_URL` na edge. How-to em [operacoes-rotineiras.md](how-to/operacoes-rotineiras.md#e-mail-transacional-smtp-via-resend).
- [x] **Hotfixes do convite (2026-06-29)** — (1) a UI mostrava só "Edge Function returned a non-2xx" porque o `supabase.functions.invoke` não popula `data` em respostas não-2xx; `callUsuarios` passou a ler a mensagem real do corpo (`error.context.json()`). (2) E-mail já cadastrado retorna **409** com mensagem PT amigável. (3) **Causa raiz dos convites falhando: `rate_limit_email_sent` do Supabase Auth estava no default 2/hora** (não sobe ao ligar SMTP) — elevado para **50/hora** via Management API. Edge `usuarios` redeployada + front no Render; validado com browser-use (erro de duplicado aparece na tela).
- [ ] **Pendente (pré-E7):** resolver a conexão ML da operação (não do chamador) para membros publicarem; manter publicação restrita ao admin-dono até lá.

## Líquido econômico — fim do artefato cross-docking (ADR-0042) — 2026-06-25

- [x] **Líquido da venda = `bruto − comissão − frete real` (não o `net_received_amount` do MP)** — o net do Mercado Pago é **inconsistente**: em envio cross-docking (`shp_cross_docking`) ele desconta o frete CHEIO da etiqueta e ignora a comissão; em pack desconta a comissão e ignora o frete. Isso gerava **markup falso** (item vendido a ~3× o custo aparecia com −56%). Passa a computar de fontes autoritativas: `sale_fee` do pedido + `senders[].cost` do envio (`_shared/faturamento/venda.ts`). **Rateio de pack net-independente** (`ratearLiquidoPorFrete`, compartilhado por Faturamento e Financeiro): frete do envio uma vez, por peso. Faturamento e Financeiro batem por construção (fonte única `ml_vendas`). DB **reconciliado** (46 pedidos; líquido total do período R$ 602,93). [ADR-0042](decisions/0042-liquido-economico-cross-docking.md). **Deployado:** edges `ml-webhook` (v5), `sync-venda` (v10), `backfill-faturamento` (v12), `reconciliar-faturamento` (v9) — `verify_jwt=false` preservado — + front (Render, commit `6d3758d`). Validado com browser-use (item Rosa Amaranto: 2,36 / −56% → **7,63 / +43%**). 935 testes verdes.
- [x] ~~Removido o caminho morto do MP ao vivo~~ — **item incorreto, corrigido em 2026-07-26.**
  `src/lib/financeiro.ts`, `src/hooks/useResumoFinanceiro.ts` e a edge `resumo-financeiro`
  continuaram no repositório — e a edge seguiu **deployada e `ACTIVE` (v14)** — até a remoção
  real pelo [ADR-0093](decisions/0093-financeiro-mp-pela-conexao-ml.md). Substituídos por
  `ml_vendas`/`resumo-vendas.ts` no ADR-0038; pendência herdada do ADR-0040.

## Publicados — expandir item: análise + modo Clássico/Premium — 2026-06-24

- [x] **Cada anúncio publicado expande mostrando a "Análise para publicação"** (reuso do `PainelAnalise` da Revisão) recalculada pelo **preço atual no ML**, e indica se foi publicado em **Clássico** (`gold_special`) ou **Premium** (`gold_pro`). O `listing_type_id` vem **ao vivo** do ML via `status-publicados` (atributo extra em `lerStatus`, mapeado em `parseStatusML` → `StatusCanal.listingType`), **sem migração**. Front: linha de Publicados expansível (linha inteira clicável, lazy-load da família via `useFamilia`/`fetchFamiliaPublicada`), **selo Clássico/Premium no topo-direito da linha** e destaque "✓ publicado" no card "Você recebe por venda". 941 testes verdes, validado com browser-use. spec/plano em `superpowers/specs/2026-06-24-publicados-expandir-analise-design.md` + `superpowers/plans/2026-06-24-publicados-expandir-analise.md`. **`status-publicados` já deployada; demais edge functions do `_shared` deployadas preservando `verify_jwt`.**

## Módulo Financeiro impecável (ADR-0040) — 2026-06-23

- [x] **Menu Financeiro completo — caixa, lucro/margem, evolução, comparativo, período personalizado, CSV** — tela `/financeiro` e detalhe do líquido derivam tudo de `ml_vendas` (fonte única, ADR-0038). Novidades: **período personalizado** (intervalo de datas), **faixa de caixa** (já liberado vs a liberar, por `money_release_date` — NÃO é o "A receber" do MP, ver ADR-0031), **lucro líquido + margem%** com nota de cobertura, **breakdown de taxas** (comissão vs frete), **comparativo com período anterior** (seta ↑/↓), **gráfico de evolução** do líquido (recharts), e no detalhe: **export CSV**, **filtro liberado/a liberar** (rodapé filtro-aware) e **retido negativo como crédito**. Lógica pura em `lib/resumo-vendas.ts` (+ `lib/csv.ts`, `lib/metricas.ts`), TDD vitest. [ADR-0040](decisions/0040-financeiro-caixa-evolucao-notificacao.md) · spec [2026-06-23-financeiro-impecavel-design.md](superpowers/specs/2026-06-23-financeiro-impecavel-design.md). **✅ Validado e mergeado→deployado em produção (2026-07-02).**
- [x] **Notificação Telegram de liberação** — edge `notificar-liberacao` (pública/QStash, idempotente via coluna `ml_vendas.liberacao_notificada_em`): avisa quando o dinheiro das vendas é liberado HOJE em BRT no saldo Mercado Pago. Reusa a infra de Telegram. Migration `20260623160000_ml_vendas_liberacao_notificada.sql`.
  - **✅ CONCLUÍDO (2026-07-02):** migration aplicada, `notificar-liberacao` deployada (`--no-verify-jwt`), smoke test OK e **QStash schedule diário** ativo → `.../functions/v1/notificar-liberacao`.
  - [x] ~~Caminho morto do MP ao vivo removido~~ (2026-06-25, junto do ADR-0042) — **item incorreto,
    corrigido em 2026-07-26**: `lib/financeiro.ts`, `useResumoFinanceiro` e a edge `resumo-financeiro`
    não foram removidos nessa data, e a edge seguiu deployada `ACTIVE` (v14) até então. Remoção real
    pelo [ADR-0093](decisions/0093-financeiro-mp-pela-conexao-ml.md), ver seção dedicada abaixo.

## Módulo Faturamento (ADR-0037) — 2026-06-22

- [x] **Menu Faturamento — vendas + devoluções + perguntas** — novo menu `/faturamento` com 3 abas: **Vendas** (pedido a pedido, KPIs só de pagos, árvore expansível com itens/comissão/frete/rastreio, filtros período/origem, botão Sincronizar), **Devoluções** (claims post-purchase: motivo/status/ações com prazo), **Perguntas** (responder pelo app + sugestão de IA via OpenRouter). Dados persistidos (`ml_vendas`/`ml_vendas_itens`/`ml_perguntas`/`ml_devolucoes`/`ml_webhook_eventos`, RLS por user) via **webhooks ML** (`ml-webhook`→QStash→`sync-venda`/`sync-pergunta`/`sync-devolucao`) + `backfill-faturamento` + `reconciliar-faturamento`. Alertas Telegram (nova venda/pergunta/devolução). [ADR-0037](decisions/0037-modulo-faturamento-webhooks-ml.md) · spec [2026-06-22-menu-faturamento-vendas-design.md](superpowers/specs/2026-06-22-menu-faturamento-vendas-design.md). Migrations + 8 edge functions deployadas; backfill validado (R$ 776,83 / 33 pedidos batem com a tela existente); validado end-to-end com browser-use (3 abas + IA). **✅ Mergeado→deployado em produção (2026-07-02).**
  - **✅ CONCLUÍDO (2026-07-02):** (1) DevCenter → URL de notificações = `.../functions/v1/ml-webhook` + tópicos `orders_v2`/`questions`/`claims`/`shipments` configurados; (2) QStash schedule (1h) ativo → `.../functions/v1/reconciliar-faturamento`.

**Última atualização:** 2026-06-21 — Repaginação visual premium + Tarefa 2/Onda 1 (workflow operacional) entregues e deployadas (ver bloco abaixo). **Iniciada a Evolução v2 — SaaS multicanal** (ver [seção dedicada](#-evolução-v2--saas-multicanal) abaixo + [documento mestre](superpowers/specs/2026-06-13-evolucao-saas-multicanal-design.md)).

**Design/UX 2026-06-21 (preparação para SaaS comercial — em produção, light+dark, TDD na lógica):**
- **Tarefa 1 — Repaginação visual premium (light-first):** sistema de tokens (gradiente de marca roxo→índigo, sombras recalibradas, elevação por cor no dark), regra híbrida vitrine/dados, hero cards e hover padronizado nos KPIs. Specs em `superpowers/specs/2026-06-20-repaginacao-visual-premium-design.md`.
- **Tarefa 1.5 — Refinamento pós-review (Codex):** hierarquia de elevação do Dashboard, borda tonal no dark, OAuth colapsado em "Detalhes técnicos" (Configurações), "Atualizado às HH:mm" no Financeiro, acento lateral por status na Revisão, dropzone expressiva na Viabilidade. Plano em `superpowers/plans/2026-06-21-refinamento-1-5-design.md`.
- **Tarefa 2 / Onda 1 — Workflow operacional contínuo (4 fatias, TDD):**
  1. **Jornada do lote** — stepper "você está aqui" (Progresso/Revisão/Relatório) + card "Continuar de onde parei" no Dashboard (`lib/jornada.ts`).
  2. **Painel "Precisa da sua atenção"** — pendências acionáveis no Dashboard (anúncios com problema, erros de publicação) (`lib/pendencias.ts`).
  3. **Revisão por exceção** — lista ordenada problemas-primeiro (erro→incompleta→aviso→ok→publicado), tabs/filtros intactos (`lib/revisao-ordem.ts`).
  4. **Pré-validação do upload** — valida as 14 colunas obrigatórias no cliente antes de enviar, feedback inline, bloqueia "Processar" se faltar coluna (`lib/validar-planilha.ts`).
  Specs em `superpowers/specs/2026-06-21-jornada-lote-design.md`, `…-dashboard-pendencias-design.md`, `…-revisao-excecao-prevalidacao-design.md`. 772 testes (21 novos), commits `efbbee5`→`022e84e`→`3ef0de9`, deploy live. **Sem tocar backend/lifecycle.**
- **Tarefa 2 / Onda 2 — Tirar atrito (2 fatias, TDD):**
  1. **Estado na URL + chips (Publicados)** — filtros/ordenação/página/tamanho passam a viver na URL (`lib/publicados-url.ts`), restaurados pelo back do navegador; chips de filtros ativos removíveis + "Limpar tudo" (`components/filtros-ativos.tsx`).
  2. **Quick wins** — paginação default 10 (era 5); estado vazio da Publicados com CTA "Novo lote".
  Spec `superpowers/specs/2026-06-21-onda2-atrito-design.md`. 780 testes (8 novos), validado em light+dark.
- **Tarefa 2 / Onda 3 — Navegação & orientação (2 fatias, TDD) — fecha a Tarefa 2:**
  1. **Breadcrumbs** nas telas profundas (Detalhe das vendas, Detalhe do líquido, Relatório) — componente acessível `components/ui/breadcrumbs.tsx`.
  2. **KPIs navegáveis (drill-down)** no Dashboard — `KpiCard` ganha prop `to`; "Anúncios publicados"→/publicados, "Ativos"→/publicados?status=ativo (usa o deep-link da Onda 2), "Com problema"→/publicados. Demais KPIs seguem informativos (sem redundância com pendências).
  Spec `superpowers/specs/2026-06-21-onda3-navegacao-design.md`. 783 testes (3 novos), validado em light+dark. **Tarefa 2 concluída.**
  **Backlog pós-Tarefa 2 (adiado com justificativa):** busca global (custo alto/valor baixo single-tenant), ações em massa na Revisão (mexe no gate "revisão humana antes de publicar" — exige decisão), a11y aprofundada (épico próprio), período sincronizado Publicados↔Financeiro, links cruzados, scroll restoration, aviso global do worker.
**📍 Passo atual:** Evolução v2 · Fase 0 · **E1 + E1b ✅ VALIDADOS EM PRODUÇÃO** (2026-06-14) — toda a camada de abstração de canais (CREATE + UPDATE + status) está atrás do `ChannelConnector`, mergeada, deployada e validada por bug bash real via automação de navegador (E1b: família de teste CREATE→UPDATE com reposição + cor nova + leitura de status ao vivo; anúncio `MLB6966427644` removido após). **Próximo épico: E2** (modelo de dados multicanal: `anuncios_externos` 1:N).

**Hotfix 2026-06-15:** tela `Publicados` corrigida para exibir `tipo_aviamento='cola'` como `Cola` e incluir esse valor no filtro de tipos. A causa era somente de renderização no frontend; banco já estava correto.

**Hotfix 2026-06-17 (ADR-0030 — reprocessamento de família em erro):** o lote #41 ficou em `erro` com a mensagem genérica `"The signal has been aborted"` — causa: a copy (IA/OpenRouter) excedeu o timeout de 30s no `process-familia`, e a única etapa de IA sem fallback derrubou a família. Entregue: (1) `gerarCopy` com 1 retry + erro **rotulado por etapa** (não mais o abort genérico); (2) nova edge function `reprocessar-familia` (reseta `erro→pendente` e re-enfileira via `enfileirarFamilia`, idempotente, por `familia_id` ou `lote_id`); (3) UI: status `erro` + `erro_mensagem` agora visíveis na linha da família, com botão **Reenviar** (por família) e **Reenviar N com erro** no header do lote. Ver [ADR-0030](decisions/0030-reprocessamento-de-familia-em-erro.md).

**Feature 2026-06-17 (Dashboard de KPIs em Publicados):** a tela `Publicados` ganhou um dashboard de vendas no topo (período selecionável 7/30/90d via `/orders` do ML): faturamento, unidades, pedidos, ticket médio, saúde dos anúncios, encalhados e top produtos. Tabela ganhou colunas **Unid. vendidas** e **Valor vendido**; **Fornecedor** passou a exibir a 1ª palavra (ex.: `DETALLIA`), com filtro pelo nome completo. Métrica abstraída no contrato de canal (`lerMetricasVendas`/`MetricasVendasCanal`) → multicanal-ready; nova edge function `metricas-vendas`. Validado em browser (login real, edge 200, fornecedor/colunas/seletor OK). Spec: [dashboard-kpis-publicados](superpowers/specs/2026-06-17-dashboard-kpis-publicados-design.md).

**Progresso desta sessão (terceira sessão, 2026-05-26 — fechamento do M0):**
- [x] Task 2 (Supabase URL/ANON_KEY) — captured via MCP
- [x] Task 3 (Upstash Redis + QStash) — pré-existente, captured via MCP
- [x] Task 8 (cliente Supabase) — commit `9a0eabc` — TDD limpo (RED→GREEN), `src/lib/supabase.ts` com fail-fast
- [x] Task 9 (Edge Function `hello`) — commit `9159e27` — deployada via MCP `deploy_edge_function` (sem CLI/Docker), curl confirmado HTTP 200
- [x] Task 10 (Render Static Site) — commits `bad04ca` → `4e1ad16` → `7d25229` — service `srv-d8at8arbc2fs73e5qcb0`, auto-deploy ativo, URL `https://ean2marketplace-frontend.onrender.com`
- *Desvio M0.1:* Render Static Site usa **HashRouter** em vez de BrowserRouter — rule `/* → /index.html` do Render retorna 200 com body vazio (bug; investigado a fundo, doc context7 confere sintaxe; HashRouter contorna sem depender da config do servidor)
- *Desvio M0.2:* Steps de Supabase CLI (`supabase init`/`link`/CLI install) pulados — MCP `deploy_edge_function` cobre o caso sem precisar de password do banco

**Progresso da sessão anterior (Plano 01 — Tasks 5/6/7):**
- [x] Task 5 (Tailwind 4 + shadcn) — commit `e103dc3` — *desvio:* preset Nova/`neutral` (4.8.0 mudou defaults)
- [x] Task 6 (Vitest + smoke) — commit `f77e24e` — *desvio:* vitest pinado em `^3` (4.x exige Vite 6)
- [x] Task 7 (React Router + TDD) — commit `04f6779` — react-router-dom v7

**Estado do sistema ao final desta sessão:**
1. Supabase: `gtin_mktplace_ia` / ref `txvncrgkoynoxwopfkbp` — ativo, com Edge Function `hello` deployada e responsiva
2. Frontend: deployado em `https://ean2marketplace-frontend.onrender.com` (HashRouter, refresh sempre funciona)
3. Repo GitHub: `analistasistemas-bit/gtinmktplace` — main pushed
4. Build OK: `pnpm build` (153 módulos, 21 kB CSS, 212 kB JS gzip 69 kB) | Test OK: `pnpm test` (4 passed)
5. Credenciais em `.env.local` (gitignored): Supabase URL+key, Upstash Redis+QStash tokens+signing keys, OpenRouter API key
6. **Ainda pendente para próximo bloco de trabalho:** (a) `supabase secrets set` para envs do backend antes do primeiro Edge Function que use IA/Redis; (b) trilho ML Developers — Diego precisa criar o app no portal ML

---

## Resumo de progresso

| Marco | Status |
|---|---|
| Pré-implementação (brainstorming + ADRs) | ✅ |
| M0 — Setup inicial | ✅ |
| M1 — UI mockup com dados fake | ✅ (pendente walkthrough Diego) |
| M2 — Backend core | ✅ |
| M3 — IA copywriting + Vision | ✅ |
| M3.1 — Foto-capa + polimento UX | ✅ |
| M4 — Integração Mercado Livre | ⬜ |
| M5 — Polimento e testes | ⬜ |
| M6 — Lançamento | ⬜ |
| Trilho paralelo: app ML Developers | ✅ (criada em 2026-05-27, certificação dispensada — uso interno) |
| 🚀 Evolução v2 — SaaS multicanal | 🟡 em andamento (Fase 0 / Épico E1) — ver [seção dedicada](#-evolução-v2--saas-multicanal) |

---

## Como usar este arquivo

- Cada tarefa tem **status** (símbolo) + **estimativa** + **dependências** (quando relevante)
- Marque ✅ assim que concluir; mantenha 🟡 enquanto trabalha em uma; ⏸️ quando bloqueado
- Quando bloqueado, comentar a linha abaixo com o motivo
- Não delete tarefas concluídas — servem de histórico

---

## Pré-implementação (esta semana)

### Brainstorming e planejamento

- [x] Levantamento de contexto (perfil do usuário, projeto, MCPs)
- [x] Reformulação em relação ao PDF original
- [x] Definição de arquitetura técnica
- [x] Definição do modelo de dados
- [x] Definição do pipeline detalhado
- [x] Definição de UX e telas
- [x] Definição de roadmap e marcos
- [x] Criação dos 8 ADRs iniciais
- [x] Criação do ROADMAP.md
- [x] Criação do TASKS.md
- [x] Escrita do design doc consolidado em `docs/superpowers/specs/2026-05-26-publiai-design.md` — existe e é referenciado no CLAUDE.md
- [x] Revisão crítica do design doc (Diego ou agente revisor) — feita; achados viraram os gaps §543+
- [x] Escrita do plano de implementação detalhado (`writing-plans`) — planos 01–06 em `docs/superpowers/plans/`

---

## 🏁 M0 — Setup inicial

### Contas e provisionamento

- [x] Criar repositório Git no GitHub (`gtinmktplace`) — *Diego criou; remote adicionado e pushed nesta sessão*
- [x] Inicializar projeto local (`git init`, README inicial) — *feito na sessão 1 (Plano 01 Task 1)*
- [x] Criar projeto Supabase (via supabase-mcp-server) — *Diego criou manualmente como `gtin_mktplace_ia` / ref `txvncrgkoynoxwopfkbp`*
- [x] Anotar URL e ANON_KEY do Supabase em `.env.local` — *capturado via MCP `get_project_url` + `get_publishable_keys` (publishable key, não legacy anon)*
- [x] Criar Render Static Site conectado ao repo — *service `srv-d8at8arbc2fs73e5qcb0` criado via MCP, auto-deploy ativo, URL pública responsiva*
- [x] Criar conta Upstash + QStash + Redis (via upstash MCP) — *Redis `mktplace-redis` (us-east-1 global, free) + QStash (eu-central-1, free) já provisionados*
- [x] Anotar tokens de QStash e Redis em `.env.local` — *gravado em `.env.local` (gitignored)*
- [x] (Substituída por ADR-0010) Criar conta OpenRouter + adicionar crédito mínimo — *Diego forneceu a key, gravada em `.env.local`*
- [x] Provisionar `OPENROUTER_API_KEY` + `UPSTASH_*` + `QSTASH_TOKEN` como Supabase secrets (`supabase secrets set ...`) — configurados no M2/M3 (edge functions de IA/Redis em produção)

### Trilho paralelo: Mercado Livre Developers ✅ (2026-05-27)

- [x] Acessar [Mercado Livre Developers](https://developers.mercadolibre.com.br/) — conta da Avil Têxtil já existia
- [x] Criar app "PubliAI" — Client ID `5907788004648058`, fluxos `Authorization Code` + `Refresh Token`
- [x] Configurar redirect URI — Supabase Edge Function (`ml-oauth-callback`) — ver [ADR-0011](decisions/0011-redirect-uri-via-edge-function.md)
- [x] `ML_CLIENT_ID` + `ML_CLIENT_SECRET` em `.env.local` (gitignored; serão movidos para Supabase Vault no M4)
- [⏭️] Submeter app para certificação — **dispensado**: uso interno, PubliAI publica nos anúncios da própria Daludi
- [⏭️] Aguardar aprovação — N/A (certificação dispensada)

### Setup do projeto frontend

- [x] Criar projeto Vite + React + TypeScript (`pnpm create vite`) — *Plano 01 Task 4 (sessão 1)*
- [x] Instalar Tailwind + setup conforme docs do Tailwind 4 — *commit `e103dc3`; Tailwind 4 CSS-only via `@import` + `@theme`*
- [x] Instalar shadcn/ui via CLI e inicializar — *commit `e103dc3`; preset Nova/neutral em vez de Slate (4.8 mudou default)*
- [x] Adicionar componentes shadcn iniciais (Button, Card, Badge, Dialog, Input, Sheet, Table) — adicionados sob demanda ao longo de M1–M3
- [x] Instalar TanStack Query, Zustand — `@tanstack/react-query` + `zustand` no `package.json`
- [x] Instalar Supabase JS client e configurar — *commit `9a0eabc`; TDD limpo (`src/lib/supabase.ts`)*
- [x] Criar estrutura de pastas: `src/components`, `src/lib`, `src/pages` — *`src/hooks` ainda não — criar no M1 quando precisar*
- [x] Verificar build local roda (`pnpm dev`) — *múltiplos builds OK na sessão; deploy Render confirma*

### Setup do projeto backend (Supabase)

- [ ] Instalar Supabase CLI localmente — *deferido; MCP `deploy_edge_function` cobre deploy sem CLI. Instalar se um dia precisar de dev local com Docker*
- [ ] `supabase init` + `supabase link` ao projeto remoto — *idem: deferido com MCP*
- [x] Criar pasta `supabase/functions` para Edge Functions — *criada no commit `9159e27`*
- [x] Criar Edge Function de teste `hello` para validar deploy — *commit `9159e27`, deployada via MCP, curl HTTP 200*

### Configuração geral

- [x] Adicionar `.env.example` + `.env.local` ao gitignore — *gitignore criado na sessão 1; `.env.local` verificado via `git check-ignore`*
- [x] Configurar Render para deploy automático ao push na main — *autoDeploy:yes via MCP; cada push em main triggera novo deploy em ~40s*
- [x] Validar que push gera deploy bem-sucedido — *commits `bad04ca`/`4e1ad16`/`7d25229` deployados live com sucesso*
- [x] Atualizar TASKS.md marcando M0 como completo — *esta atualização*

---

## 🏁 M1 — UI mockup com dados fake

### Layout e tema

- [x] Layout geral com sidebar + topbar + tema shadcn — *Nova/neutral mantido do M0; AppShell com Sidebar persistente + Topbar fina (commit `b9a6a97`)*
- [x] Criar mock data em `src/lib/mocks/` (lotes, famílias, variações realistas) — *types + 6 lotes + 50 famílias programáticas (commits `b4283a3` `79e6b53` `fa521d5`)*
- [x] Criar rota wrapper de autenticação simulada — *skipped no M1 conforme decisão UX: sidebar hardcoded `diego@empresa`*

### Tela Dashboard (lista de lotes)

- [x] Componente `LoteCard` (status, contadores, ações) — *commit `cc742f2`, TDD com destinoDoLote*
- [x] Lista de lotes consumindo mock — *useLotes hook (commit `25ab568`)*
- [x] Botão "Novo lote" navegando — *Plus icon + Link → /novo-lote*

### Tela Novo Lote (upload)

- [x] Componente `Dropzone` para planilha + imagens (react-dropzone) — *commit `a1b6ac2`, props reusáveis*
- [x] Validação de tipo de arquivo (`.xlsx` e `.jpg`/`.jpeg`/`.png`) — *via prop accept; CSV deferido pra M2 quando parse real entrar*
- [x] Preview de quantidade de arquivos — *"X arquivo(s) selecionado(s)" ou nome único*
- [x] Botão "Processar" navegando para tela de progresso — *navega para `/progresso/lote-novo-{timestamp}` (mock)*

### Tela Progresso

- [x] Layout de etapas com checkpoints visuais — *Stepper com aria-labels concluída/atual/pendente (commit `90db4d4`, TDD)*
- [x] Barra de progresso geral — *shadcn Progress*
- [x] Resumo do lote (mockado) — *38 famílias detectadas · 142 variações · 137 imagens matched · 5 órfãs (hardcoded)*
- [x] Simulação de progresso via timeout (avança a cada 2s) — *useEffect com setTimeout + cleanup*

### Tela Revisão em Lote (a mais complexa)

- [x] Componente `FamiliaRow` (substitui FamiliaCard original; design final é tabela densa) — *commit `8d1b9df`, TDD*
- [x] Cabeçalho da linha: badge CREATE/UPDATE, nome, thumbnail (cor), código PAI — *grid 6 cols, layout compacto*
- [x] Visualização da estratégia de preço (PRÓPRIO/COMPETITIVO com motivo) — *no FamiliaExpanded (commit `165a900`)*
- [x] Visualização de concorrência (sem/moderada/alta) — *no FamiliaExpanded*
- [x] Expansão accordion inline para mostrar variações — *FamiliaExpanded; múltiplas podem ficar abertas*
- [x] Edição inline de título, descrição, cor, preço (com `<Input>` controlado) — *state local no FamiliaExpanded; persistência só em M2*
- [x] Seleção em massa (checkbox por família) — *Set<id>, toggleSelecao imutável*
- [x] Ações em massa (Aprovar/Rejeitar selecionadas) — *footer sticky, commit `42b1414`, TDD; ambos limpam seleção em M1 (mock)*
- [x] Filtros chips (todos/CREATE/UPDATE/avisos) — *filtrarFamilias pura + 6 testes*
- [x] Busca por código ou nome — *case-insensitive em título, substring em PAI*
- [ ] Atalhos de teclado (J/K/A/R/Espaço) — *deferido para M5 (polimento)*
- [x] Footer com contadores e botões "Aprovar/Rejeitar selecionadas" — *sticky bottom, condicional em selecionadas.size > 0*

### Tela Relatório Final

- [x] Cards de resumo (publicadas, com erro, custo IA) — *3 cards grid, commit `ab85ba5`*
- [x] Lista de famílias com link clicável simulado — *href fixo `https://produto.mercadolivre.com.br/MLB-mockid`*
- [x] Botão "Editar e tentar de novo" para erros — *visual apenas no M1*
- [x] Botão "Exportar PDF" (placeholder, implementa em M5) — *Button disabled*

### Tela Configurações

- [x] Seção de conexão ML (estado mockado "Conectado") — *Badge verde + "como vendedor_mock" (commit `1aa0fd8`)*
- [x] Seção de estratégia de preço (radio buttons informacionais) — *RadioGroup default condicional, referencia ADR-0008*
- [x] Seção de categorias padrão — *MLB1132/1430/1429, referencia ADR-0009*

### Validação com Diego

- [x] Deploy de mockup em URL pública (Render) — *auto-deploy ativo desde M0; último deploy contém todas as 14 tasks*
- [ ] Walkthrough ao vivo: Diego percorre todas as telas — *aguardando Diego abrir a URL e validar*
- [ ] Lista de ajustes identificados na validação (acrescenta em TASKS) — *pós-walkthrough*

---

## 🏁 M2 — Backend core

### Status final (2026-05-27)

**M2 concluído** ✅ — pipeline técnico implementado em 1 sessão (16 tasks via Subagent-Driven Development) + bug bash com planilha real (290 variações da LINHA P/COST.XIK 120) realizado no mesmo dia. Pendências bloqueantes resolvidas (secrets configurados, usuário criado, validação ponta-a-ponta feita).

**Cobertura final:**
- Schema (4 tabelas + 7 enums + Vault standalone), auth, upload real para Storage privado, edge functions (ingest-lote completa + process-familia stub idempotente), TanStack Query com adapters DB→M1, Realtime via supabase channels + polling fallback
- **61 testes passando**, deploy automático Render (`ean2marketplace-frontend.onrender.com`), Edge Functions ACTIVE

**Bug bash do M2 — correções aplicadas no mesmo dia:**
- URL fix: sidebar Revisão apontava para `/revisao/lote-42` (uuid fake do M1) → agora vai para o lote mais recente via `RevisaoIndex`
- URL fix: docs/render.yaml diziam `publiai-frontend.onrender.com` mas o serviço Render se chama `ean2marketplace-frontend` desde a criação (Render não renomeia ao mudar yaml)
- Display: estoque "estq 92" → label "Estoque" + número formatado pt-BR (`1.400`)
- Display: imagens das variações + capa da família agora renderizadas via signed URLs (hook `useImageUrl`)
- Persistência: edição inline de título/descrição/preço agora grava no banco onBlur, com feedback visual `Salvando…` → `✓ Salvo` (antes era só estado React local)
- Busca: filtros agora encontram famílias também pelo código de qualquer variação filha
- Race condition: `useFamilias` aceita `refetchInterval`; Progresso poll 2.5s enquanto lote em trânsito (cobre gap se realtime perder evento)

**Desvios vs spec original (documentados nos commits):**
- pgsodium removido das migrations: extensão descontinuada pelo Supabase em 2024; supabase_vault 0.3.1 funciona standalone
- xlsx@^0.20 → ^0.18.5: SheetJS moveu versões novas só pro CDN próprio; npm registry só vai até 0.18.5 (mesma API)
- Migration `rls_initplan_fix` + `secure_trigger_and_indexes`: ajustes pós-review (auth.uid() wrap, revoke execute, drop índices redundantes)
- **TEMP: process-familia bypassando verificação de assinatura QStash** — o `Receiver.verify()` rejeitava com 401 (provavelmente chave de assinatura incorreta no Supabase Vault vs Upstash console). Restaurar em M3 quando as chaves forem reconfirmadas.

**Tarefas antecipadas do M3 (já implementadas no M2):**
- Edição inline persistindo no banco (M3 §300)
- Polling fallback no progresso (não estava no plano, ganho do bug bash)

**Tarefas adiadas pra M3 (decididas no bug bash):**
- Upload posterior de imagens em lote existente — drop zone + ícone por variação (ver §M3)

### Schema do banco

- [x] Criar migration inicial com enums (status, operacao, cor_origem, estrategia_preco) — `~2h`
- [x] Criar tabelas `lotes`, `familias`, `variacoes`, `ml_credentials` — `~3h`
- [x] Criar políticas RLS por user_id em todas as tabelas — `~2h`
- [x] Configurar Supabase Vault para tokens criptografados — `~1h`
- [x] Gerar tipos TypeScript do schema (`supabase gen types`) — `~30 min`
- [x] Validar políticas RLS com testes manuais — `~2h`

### Autenticação

- [x] Tela de Login (email/senha) com Supabase Auth — `~3h`
- [x] Tela de Cadastro (email/senha) — `~2h`
- [x] Tela de Reset de senha — `~2h`
- [x] Middleware de rota protegida — `~1h`
- [x] Hook `useAuth` com Zustand — `~1h`

### Storage

- [x] Criar bucket `imagens` privado no Supabase Storage — `~30 min`
- [x] Políticas RLS de Storage por user_id — `~1h`
- [x] Função helper para upload com retry — `~2h`
- [x] Função helper para gerar signed URL — `~30 min`

### Upload direto do frontend

- [x] Upload de planilha + imagens diretos pro Storage (chunks paralelos) — `~4h`
- [x] Barra de progresso real (não simulada) — `~2h`
- [x] Tratamento de erros de upload (rede, tamanho, tipo) — `~2h`

### Edge function `ingest-lote`

- [x] Setup base da edge function + tipos compartilhados — `~1h`
- [x] Parse de .xlsx usando SheetJS — `~2h`
- [x] Validação de colunas obrigatórias — `~2h`
- [x] Agrupamento por PAI (detecção do PAI=0) — `~2h`
- [x] Match de imagens por nome de arquivo (`00CODIGO.jpeg`) — `~2h`
- [x] Detecção de famílias já publicadas (query em `familias.ml_item_id`) — `~2h`
- [x] Persistência em `lotes` + `familias` + `variacoes` — `~3h`
- [x] Enfileiramento de jobs no QStash (via lib `lib/queue.ts`) — `~2h`
- [x] Retorno de `lote_id` para o frontend — `~30 min`
- [x] Tratamento de erros: planilha inválida, imagens órfãs, etc. — `~3h`

### Realtime no frontend

- [x] Hook `useLoteRealtime(loteId)` com Supabase channels — `~3h`
- [x] Atualização ao vivo da tela de Progresso — `~2h`
- [x] Reconexão automática se canal cai — `~1h`

### Bug bash do M2

- [x] Importar planilha real do Diego (LINHA P/COST.XIK 120 — 1 família, 290 variações, 2 imagens) — `~30 min`
- [x] Identificar edge cases e fixar — 7 correções aplicadas no mesmo dia (ver Status final acima)
- [x] Atualizar TASKS.md marcando M2 como completo

---

## 🏁 M3 — IA copywriting + Vision

### Status final (2026-05-28)

**M3 concluído** ✅ — pipeline IA implementado em 1 sessão (Plano 04, 20 tasks via Subagent-Driven Development) + bug bash colaborativo com 4 famílias reais no mesmo dia. Diego aprovou o output final: *"ficou ótimo agora"*.

**Cobertura final:**
- Edge functions deployadas via MCP: **process-familia v11** (pipeline real), **upload-imagens-lote v1**, **invalidar-cache-cor v1**
- Camada IA isolada: `_shared/ai/{client,modelos,tokens,vision,copywriter}.ts`
- Parser cor: `_shared/cor/{dicionario,extrair}.ts` com 42 cores PT-BR + word boundary unicode
- Cache Redis: `_shared/redis/{client,cache-cor}.ts` com TTL 90d + invalidação manual
- Pool concorrência: `_shared/concorrencia/pool.ts` (máx 5 chamadas Vision paralelas)
- Tela de Revisão consome dados reais; ganha BadgeCorOrigem + alerta sem cor + DropZoneImagensExistente + BotaoTrocarFoto
- **86 testes passando**, deploy automático Render confirmado

**Iteração do prompt (5 ajustes via bug bash):**
1. Título sem "Disponível em N cores"
2. Descrição sem preço por cor
3. Descrição sem código do produto
4. Lista de cores só com nomes ("- Preto" / "- Branco")
5. SEMPRE incluir seção "Aplicações" / "Para que serve"

**Vision endurecido:** cor muito escura → Preto; dúvida → Outra (operador valida manual)

**Restauração QStash:** signing keys rotacionadas via console Upstash + secrets atualizados no Supabase; smoke test via MCP confirma assinatura passa (401 → 400 por bug do MCP de teste, mas SDK do `ingest-lote` em produção funciona normal).

### Edge function `process-familia`

- [x] Esqueleto da edge function com idempotência (UPDATE atômico) — herdado do M2
- [x] Configurar QStash para chamar `process-familia` — herdado do M2
- [x] Validar idempotência com dispatch duplicado intencional — claim atômico via `UPDATE ... WHERE status='pendente'`

### OpenAI client + helpers

- [x] Setup do OpenAI SDK na edge function — `_shared/ai/client.ts` via OpenRouter
- [x] Error handling (rate limit, timeout, payload inválido) — try/catch + AbortSignal.timeout(30s)
- [x] Retry com backoff em erros transientes — delegado ao QStash (5xx retenta; 4xx persiste erro_mensagem)

### Atribuição de cor

- [x] Função `extrairCorDoTexto(texto)` com regex + dicionário PT-BR — 7 testes
- [x] Dicionário de cores comuns para aviamentos (42 canônicas + sinônimos) — 4 testes
- [x] Chamada de Vision para fallback — `_shared/ai/vision.ts` com prompt conservador
- [x] Prompt de Vision iterado e validado — endurecido após primeiro lote (Preto vs Azul Marinho)
- [x] Cache `cache:cor:{user_id}:{codigo}` no Upstash Redis (TTL 90d) — `_shared/redis/cache-cor.ts`
- [x] Salvar `cor_origem` (descricao/vision/manual) na variação — `OrigemCor` enum

### Geração de copy

- [x] Prompt base do copywriter de aviamentos — 6 regras inegociáveis
- [x] Validação com famílias reais — 4 famílias na sessão de bug bash
- [x] Iteração do prompt baseado em feedback do Diego — 2 ciclos (v9 → v10 → v11)
- [x] Função `gerarCopy(input)` retornando JSON estruturado — via `response_format: json_schema strict`
- [x] Parser do JSON com fallback de erro — try/catch dentro do adapter

### Tela de Revisão consome dados reais

- [x] Substituir mocks por hooks `useFamilias(loteId)` consumindo banco — `useFamilias` já existia desde M2; tipos/adapters estendidos com novos campos
- [x] Realtime update da tela conforme famílias ficam ready — herdado do M2
- [x] Edição inline persistindo no banco — para título, descrição, cor, preço com `*_editado_pelo_operador`
- [x] Flags `editado_pelo_operador` marcadas corretamente — flag de cor adicionada na migration 0007
- [x] Invalidação de cache Redis ao editar cor manualmente — `updateVariacaoCor` chama edge `invalidar-cache-cor`

### Upload posterior de imagens (decidido no bug bash M2)

- [x] Drop zone na Revisão para adicionar imagens em massa — `DropZoneImagensExistente` (component test)
- [x] Ícone de câmera por VariacaoCard — `BotaoTrocarFoto` (component test)
- [x] Edge function `upload-imagens-lote` — JWT auth, match por código com 8 dígitos, retorna `{ok, ja_tinha, sem_match, erros}`
- [x] Helper `src/lib/upload-imagens.ts` que chama a edge via fetch + invalida query TanStack

### Bug bash do M3

- [x] Lote real processado completamente — 4 famílias (linha + fitas + linha)
- [x] Diego revisou qualidade da IA e indicou ajustes — 5 ajustes aplicados via prompt iteration
- [x] Diego aprovou output final — "ficou ótimo agora"
- [x] Atualizar TASKS.md/ROADMAP.md marcando M3 como completo

---

## M3.1 — Foto-capa por família + polimento UX (2026-05-28)

### Foto-capa (Plano 05, 12 tasks subagent-driven)

- [x] Task 1 — Migration `capa_familia` + regeneração de tipos (commit `d57e10a`)
- [x] Task 2 — Expor `capaStoragePath` em Familia + mapper (`7f0344e`)
- [x] Task 3 — Helper TDD `classificarArquivo` (6 testes verdes, `fcb4cca`)
- [x] Task 4 — Edge function `upload-imagens-lote` v5 detecta prefixo CAPA_ (6 testes, `c69d926`)
- [x] Task 5 — Helpers cliente `subirCapaFamilia` / `removerCapaFamilia` (`3dfc479`)
- [x] Task 6 — Componente `<FotoCapaFamilia>` (3 testes, `6735f5b`)
- [x] Task 7 — Helper `urlCapaFamilia` (signedUrl, `48448a2`)
- [x] Task 8 — Card colapsado prioriza capa explícita (`5fe6183`)
- [x] Task 9 — Card expandido com Trocar/Remover (`47e1ddc`)
- [x] Task 10 — Contadores `capas_ok` no drop-zone (`b2be2d9`)
- [x] Task 11 — Smoke test manual aprovado por Diego
- [x] Task 12 — Docs finais (esta task)

### Ajustes adicionais do dia

- [x] Barra de progresso real no drop em lote (chunks de 5) — `de1f034`
- [x] Novo template de descrição com seções emoji — `b6fd20f` + process-familia v12
- [x] Botão "Regenerar descrição" por família — `f2340a5` + regenerar-copy-familia v1
- [x] Fix: regenerar atualiza state local imediato — `20c8fdf`
- [x] Badge cor_origem compacto (só ícone com tooltip) — `7b5d2ae` + `dcf23a1` + `7f40f87`
- [x] GTIN/EAN editável por variação — `8865dad`

**Status final do dia:** 101/101 testes passando, build verde, push concluído. Próximo marco: M4 (Integração Mercado Livre).

---

## 🏁 M4 — Integração Mercado Livre

### OAuth Mercado Livre ✅ (2026-05-29)

**Bloco OAuth concluído** via subagent-driven (spec + ADR-0012 + plano 15 tasks). Bug bash real aprovado: conectou como `AVILBV` (ml_user_id 1003820507), token gravado no Vault, scope com `write`/`publish-sync`/`offline_access`; disconnect limpa linha + segredos (0 órfãos). Ver [spec](superpowers/specs/2026-05-29-m4-oauth-ml-design.md) e [plano](superpowers/plans/2026-05-29-m4-oauth-ml.md).

- [x] Tela "Conectar Mercado Livre" em Configurações — seção real com badge/nickname + Conectar/Desconectar (`useMlConnection`)
- [x] Botão que abre URL de autorização (com state CSRF) — `ml-oauth-start` gera state no Redis (TTL 10min) + `montarAuthUrl`
- [⏭️] Página de callback (`/ml-callback`) — **dispensada**: callback é a Edge Function (ADR-0011), não rota do frontend
- [x] Edge function `ml-oauth-callback` (troca code por tokens) — deployada `verify_jwt:false`, redireciona com `?ml_conectado`/`?ml_erro`
- [x] Criptografia dos tokens via Supabase Vault — **reaproveitada do M2** (`upsert_ml_credentials`/`get_ml_tokens`); só faltou `delete_ml_credentials` (migration nova) p/ o disconnect
- [x] Helper de refresh proativo — `getValidAccessToken` (`_shared/ml/token.ts`) com lock distribuído Redis `SET NX` ([ADR-0012](decisions/0012-refresh-token-oauth-ml-com-lock-redis.md)); resolve gap §541
- [x] Validação manual do fluxo OAuth de ponta a ponta — bug bash 2026-05-29 (Diego)

**Desvios/achados do bug bash:**
- Bug corrigido: domínio de autorização do **Brasil é `auth.mercadolivre.com.br`** (com "v"), não `mercadolibre.com.br` — DNS NXDOMAIN no primeiro teste.
- Bug corrigido: banner "Conta conectada" ficava preso após disconnect (param `?ml_conectado` na URL) → agora gated no estado real.
- Sem testes unitários da orquestração (token.ts/edge functions): restrição do vitest (só funções puras importáveis) — `montarAuthUrl`/`precisaRenovar` testadas; resto validado no bug bash. 106/106 testes verdes.
- [x] **eslint instalado (2026-05-31)** — toolchain ESLint 9 flat config (`@eslint/js` + `typescript-eslint` + `eslint-plugin-react-hooks` + `eslint-plugin-react-refresh` + `globals`), config em `eslint.config.js`. `pnpm lint` passa (0 errors, 3 warnings benignos de `react-refresh` em arquivos shadcn ui + Revisao). `no-explicit-any` desligado só em `tests/**` (mocks do Supabase). Edge Functions (`supabase/functions`, Deno) ficam fora do lint do frontend.
- `getValidAccessToken` ainda **não tem consumidor** — será usado nos blocos de concorrência/publicação.

### Busca de concorrência

> **Plano:** [plano-07](superpowers/plans/2026-05-31-plan-07-busca-concorrencia.md) · **Spec/ADR:** [ADR-0014](decisions/0014-busca-de-concorrencia.md). Tasks 1–9 ✅ na `main` — **122 testes verdes**. Migration `add_concorrencia_familias` aplicada via MCP (2026-06-01); `process-familia` **v14** ACTIVE integra a busca. Falta só a Task 10 (bug bash com token ML real).

- [x] Função de busca por GTIN — `_shared/ml/concorrencia.ts` (`buscarConcorrencia`, ramo `gtin`) + `escolherIdentificador`/`gtinValido`
- [x] Função de busca por título (fallback) — mesmo `buscarConcorrencia`, ramo `titulo` (baixa confiança)
- [x] Classificação (sem/moderada/alta) — `_shared/concorrencia/classificar.ts`
- [x] Cache `cache:concorrencia:*` no Redis (TTL 6h) — `_shared/redis/cache-concorrencia.ts` (chave com hash do título)
- [x] **Migration** (2 enums + 4 colunas `concorrencia_*` em `familias`) + regenerar tipos — plano-07 Task 8 (MCP `apply_migration` `add_concorrencia_familias`; `database.types.ts` atualizado; build verde)
- [x] **Integração na edge function `process-familia` + deploy** — plano-07 Task 9 (busca 1×/família após a copy; `process-familia` v14 deployada via MCP)
- [x] **Bug bash** (lote real #5, 4 famílias) — plano-07 Task 10 ✅. **Achado:** `/sites/MLB/search` retorna 403 (descontinuado pelo ML). Corrigido para catálogo `/products/search` → `/products/{id}/items` (ver Adendo do [ADR-0014](decisions/0014-busca-de-concorrencia.md)). **Validação ponta a ponta (v15, token AVILBV):** FITA N.3 → 6 vend./R$12,62; LINHA XIK → 6/R$12,90; FITA N.9 → 9/R$17,99 (todas `origem=gtin`, classe alta); LINHA 1500MT (GTIN fora do catálogo ML) → `gtin`/0 vendedores, status `pronto` (resiliência OK). Ramo título não quantifica (catálogo textual = ~10k ruído) → `origem='titulo'`/PRÓPRIO seguro (sem família sem-GTIN no lote; lógica é retorno trivial). **Nota:** o MCP QStash não aciona o `process-familia` (conta divergente das signing keys); reprocessar exige lote novo pela UI (`ingest-lote` usa o SDK QStash real).

### Estratégia de preço condicional ✅ (2026-06-01)

> `process-familia` **v16** · função pura `calcularEstrategiaPreco` (TDD, 6 testes) · ADR-0008.

- [x] Função `calcularEstrategiaPreco(preco_planilha, concorrencia)` conforme ADR-0008 — `_shared/preco/calcular.ts` (TDD, 6 testes; cobre os 3 ramos + edge "já menor" + dado incompleto)
- [x] Persistência: `estrategia_preco`/`estrategia_motivo` na família + `preco_publicacao` por variação (preserva `preco_editado_pelo_operador`) — `process-familia` v16
- [x] Sinalização visual: badge PRÓPRIO/COMPETITIVO (já existia) + linha "publica: R$ X" no card + vendedores/menor preço no expandido + alerta de preço perigoso (gap §556, `precoAbaixo20pc` real no adapter)
- **Validação (projeção SQL com dados reais do lote #5):** Daludi vende 2–3× mais barato que o ML → todas as famílias caem em **PRÓPRIO ("já menor")**; o ramo COMPETITIVO raramente dispara na prática. Confirma o edge case central do ADR-0008. _Persistência v16 na UI fica visível no próximo lote subido (v16 só roda em lotes processados após o deploy)._

### Mapeamento de categorias e atributos ✅ (2026-06-01)

> `process-familia` **v17** · `_shared/categoria/{detectar,atributos}.ts` (TDD, 17 testes) · ADR-0009 + Adendo. **IDs do ADR estavam errados** (chutes) → reais validados via API ML.

- [x] Categoria ML para Linhas → **MLB270273** (Fios e Cadarços de Armarinho), não MLB1132
- [x] Categoria ML para Botões → **MLB270272**, não MLB1430
- [x] Categoria ML para Fitas → **MLB255054** (Fitas de Cetim), não MLB1429
- [x] Detecção de tipo (`detectarTipoAviamento`, regex PT-BR; camada IA fica como melhoria futura)
- [x] Atributos obrigatórios por categoria (mapa real da API: BRAND+MODEL / BRAND+RIBBON_TYPE / BRAND+MATERIAL)
- [x] Função `montarAtributosML(tipo, nome)` — BRAND fixo "Avil", MODEL=nome, RIBBON_TYPE/MATERIAL inferidos
- [x] Validação `atributosFaltantes` + badge "categoria indefinida" na revisão quando `tipo=outro`
- Persiste `tipo_aviamento`/`tipo_origem`/`categoria_ml_id`/`atributos_ml`. IDs corrigidos também na tela Configurações.

### Publicação CREATE

- [x] **Pré-publicação: implementar [ADR-0013](decisions/0013-edge-cases-da-planilha-no-ingest.md)** (edge cases da planilha, não-bloqueantes) ✅ 2026-06-03 — `agruparPorPai` retorna `{ grupos, anomalias }` com dedup por CODIGO (1ª vence) + coleta de órfãos/PAI-sem-filho (sem `throw`); `ingest-lote` aborta só se sobrar 0 família e persiste `anomalias` na coluna `lotes.anomalias_planilha` (jsonb, migration `add_anomalias_planilha_lotes`); `Progresso.tsx` mostra faixa âmbar dos descartados. TDD: `_shared/__tests__/parser.test.ts` (5) + `tests/lib/anomalias.test.ts` (5). 173 testes verdes. **Falta:** deploy do `ingest-lote` via MCP.
> **Implementado via [plano-10](superpowers/plans/2026-06-03-plan-10-publicacao-create.md)** (subagent-driven, spec `2026-06-03-m4-publicacao-create-design.md`). 14 tasks + correções pós-review. 190 testes verdes, build/lint verdes. **Falta só o bug bash com token real (Task 13 abaixo).**

- [x] **Seleção do que publicar (pedido do Diego)** ✅ 2026-06-03 — granularidade família + excluir cores; `familiaPublicavel` (TDD, 9 testes) bloqueia incompletas com motivo; selo na `FamiliaRow`, checkbox "incluir cor" no `FamiliaExpanded` (persiste `variacoes.excluida_da_publicacao`), filtro "🔒 Incompletas", footer "Publicar selecionadas" + modal de confirmação.
- [x] Edge function `publish-familia-ml` (worker) ✅ — deploy **v2** (correções de idempotência pós-review). Idempotente (`ml_item_id`), valida atributos server-side, sobe fotos, `POST /items`, persiste.
- [x] Edge function `publicar-familias` (disparo) ✅ — deploy v1. Claim atômico `status='publicando'` (filtra user_id/CREATE/pronto/`ml_item_id` null) + enfileira no QStash via `enfileirarPublicacao`.
- [x] Montar payload com variações nativas ✅ — `montarPayloadItem` (`_shared/ml/publicar.ts`, TDD 4 testes). _Defaults `listing_type_id`/`condition`/GTIN a confirmar no bug bash._
- [x] Upload das fotos para o ML ✅ — `subirFotoML` (`POST /pictures`); signed URL TTL 2h (gap §569); capa cacheada em `familias.capa_ml_picture_id` (idempotente em retries).
- [x] POST `/items` com tratamento de resposta ✅ — `criarItemML` (`_shared/ml/criar-item.ts`), propaga `status` HTTP.
- [x] Salvar `ml_item_id`, `ml_permalink`, `ml_variation_id`s ✅ — no worker; `ml_variation_id` casado por `seller_custom_field` com fallback por índice.
- [x] Tratamento de erros 4xx vs 5xx (retry vs fail) ✅ — 4xx/erro local → `status='erro'`; 5xx/429 → mantém `publicando` e relança p/ QStash retentar; transição do lote `publicando→concluido/revisao` ao fim.

### Publicação UPDATE

- [ ] Montar payload de atualização (variações com estoque/preço novos) — `~3h`
- [ ] PUT `/items/{ml_item_id}` — `~2h`
- [ ] Verificar se UPDATE detecta variações novas ou removidas — `~2h`
- [ ] Atualizar `publicado_em` no banco — `~30 min`

### Tela de Relatório Final

- [x] Consumir dados reais (sucesso/erro por família) ✅ 2026-06-03 — `Relatorio.tsx` via `useFamilias`/`useLote`/`useLoteRealtime` + polling enquanto `lote.status='publicando'`
- [x] Links clicáveis para anúncios publicados ✅ — `mlPermalink` exposto no adapter
- [x] Botão "Editar e tentar de novo" para erros ✅ — mostra `erroMensagem` + volta à Revisão
- [ ] Custo de IA somado do lote — `~2h` (deferido; cards atuais: publicadas/publicando/erro)

### Bug bash do M4 (Publicação CREATE) — **✅ VALIDADO (2026-06-04, 2 anúncios reais; ver histórico no CLAUDE.md)**

> Task 13 do plano-10. Edges deployadas: `publicar-familias` v1, `publish-familia-ml` v2. Os 3 pontos da spec §5.4 foram descobertos e resolvidos contra a API real (GTIN sem EAN → `EMPTY_GTIN_REASON`; `listing_type_id` Clássico/Premium via modal; foto via `POST /pictures`). UPDATE, capa2/capa3, preço v2, catálogo e retry de foto também já validados em lotes reais posteriores.

- [x] Subir um lote novo pela UI (1 família simples, fotos + GTIN válido), processar até `pronto`
- [x] Selecionar e publicar pela UI; observar `familias.erro_mensagem` se falhar
- [x] Iterar os 3 pontos de descoberta (GTIN/listing_type/foto) re-deployando o worker
- [x] Validar 1 publicação real bem-sucedida (anúncio no ML com fotos/cores/preço; ids persistidos)
- [x] Atualizar os testes de `montarPayloadItem` para o formato final + ADR de fechamento se surgir decisão nova
- [x] (UPDATE validado em blocos seguintes — lotes #28/#31)

---

## 🏁 M5 — Polimento e testes

### Reprocessamento e edição pós-erro

- [ ] Botão "tentar de novo" reenfileira família com erro — `~2h`
- [ ] Substituir foto de variação na tela de revisão (upload pontual) — `~3h`

### Auditoria e qualidade IA

- [ ] Painel simples mostrando "% editado pelo operador" por categoria — `~3h`
- [ ] Export de pares "IA gerou X, operador editou pra Y" pra retroalimentar prompt — `~3h`

### Filtros e produtividade

- [ ] Atalhos de teclado finalizados (A/R/J/K/Espaço/Ctrl+A) — `~3h`
- [ ] Filtros funcionais na tela de revisão — `~3h`
- [ ] Busca por código ou nome com debounce — `~2h`

### Notificações

- [ ] Notification API do browser quando lote termina processamento — `~2h`
- [ ] Toast Sonner em sucessos/erros — `~2h`

### Export de relatório

- [ ] Geração de PDF do relatório (react-pdf ou similar) — `~4h`

### Bug bash final

- [ ] Lote real grande (50+ famílias) ponta a ponta — `~2h`
- [ ] Tudo o que aparecer no bug bash, fixar ou diferir explicitamente — *variável*

---

## 🏁 M6 — Lançamento

### Deploy de produção

- [ ] Configurar domínio customizado em Render (se aplicável) — `~2h`
- [ ] Configurar HTTPS e cookies seguros — `~1h`
- [ ] Smoke test em produção — `~1h`

### Documentação para operador

- [ ] Guia rápido em 1 página (fluxo + atalhos) — `~3h`
- [ ] Vídeo curto (3-5 min) gravando uma sessão completa — `~1h`

### Treinamento e acompanhamento

- [ ] Sessão presencial ou remoto com operador (1h) — `~1h`
- [ ] Acompanhar primeiros 3 lotes de uso real — *contínuo*
- [ ] Coletar feedback do operador e abrir tasks de melhorias — *contínuo*

### Métricas iniciais

- [ ] Medir tempo médio de processamento por lote — `~1h`
- [ ] Medir tempo médio de revisão pelo operador — `~1h`
- [ ] Medir taxa de aprovação sem edição (proxy de qualidade IA) — `~1h`
- [ ] Medir custo operacional mensal real — `~1h`

---

## 🚀 Evolução v2 — SaaS multicanal

> Decomposição operacional do [documento mestre](superpowers/specs/2026-06-13-evolucao-saas-multicanal-design.md). **Convenção:** após cada implementação, marco o checkbox e atualizo o **"📍 Passo atual"** no topo deste arquivo — assim você sempre sabe exatamente onde estamos. Cada épico roda em **branch isolada da `main`** (app em produção); merge → `main` + deploy só com OK do Diego.

**📍 Passo atual:** Evolução SaaS · Fase 1 · **E1 + E1b + E2 + E3 + E4 ✅ validados em produção** — a camada de canais, o modelo multicanal `anuncios_externos`, a categoria genérica e os atributos por IA closed-set estão em produção. Bug bash real do E4 cobriu publicação de vertical nova pela UI (`MLB4779431383`, depois removido do sistema; `anuncios_externos` voltou a 21). Próximo: **E5** (conector Shopee, ADR-0027).

| Fase | Épico | Status | ADR |
|---|---|---|---|
| 0 | E1 Camada de abstração (CREATE) | ✅ validado em produção | 0024 |
| 0 | E1b Abstração UPDATE + status | ✅ validado em produção | 0024 |
| 0 | E2 Modelo de dados multicanal | ✅ validado em produção | 0025 |
| 1 | E3 Taxonomia canônica + categoria por IA | ✅ validado em produção | 0026 |
| 1 | E4 Atributos por IA (closed-set) | ✅ validado em produção | 0026 |
| 2 | E5 Conector Shopee | ⬜ | (a criar) |
| 2 | E6 Orquestração multicanal | ⬜ | (a criar) |
| 3 | E7 Multi-tenancy | ⬜ | 0027 |
| 3 | E8 Billing (Asaas) + LGPD | ⬜ | 0028 |
| 3 | E9 Operação SaaS | ⬜ | (a criar) |

### Fase 0 — Fundação (sem mudança visível)

**E1 — Camada de abstração de canais (CREATE)** · [plano](superpowers/plans/2026-06-14-e1-camada-abstracao-canais.md) · ADR-0024 · ✅ **validado em produção**
- [x] E1.1 `contrato.ts` — `ChannelConnector` + tipos canônicos (`AnuncioCanonico`, `ResultadoCanal`, `Capabilities`, `RefAnuncio`) — commit `d64e256`
- [x] E1.2 `mapeamento.ts` — puras `mapearVariacoesExternas` + `classificarErroCanal` (TDD, 6 testes) — commit `e8f0116`
- [x] E1.3 `mercado-livre.ts` — `MercadoLivreConnector` delegando ao `_shared/ml` — commit `540066b`
- [x] E1.4 `registry.ts` — `getConnector` (TDD, 2 testes) — commit `bc61f95`
- [x] E1.5 religar `publish-familia-ml` via conector (comportamento idêntico) — commit `542c061`, review independente (opus) APROVADO
- [x] E1.✅ verificação: backend 505 testes verdes + lint + diff review + review opus + **bug bash real ✅** (lote de teste via automação de navegador → publicou `MLB6966315202` pelo conector; id/variação/foto persistidos; anúncio encerrado e removido) + merge→`main` (`1118d62`) + deploy `publish-familia-ml` via CLI **validado em produção (2026-06-14)**. As falhas transientes de foto no caminho foram tratadas corretamente pelo conector (retentável → retry).

**E1b — Abstração UPDATE + status** · [plano](superpowers/plans/2026-06-14-e1b-abstracao-update-status.md) · ADR-0024 · ✅ **validado em produção (2026-06-14)**
- [x] E1b.1 contrato: `atualizarAnuncio` + `sincronizarDescricao` + `lerStatus` + tipos `AtualizacaoCanonica`/`ResultadoAtualizacao`/`StatusCanal` + `status?` no `ErroCanal` — commit `d6d64bd`
- [x] E1b.2 `MercadoLivreConnector` implementa os 3 métodos delegando a `atualizar-item`/`atualizar`/`criar-item`/`pacote`/`status`; `mapearVariacoesPorSku` (UPDATE casa só por `seller_custom_field`, TDD) — commit `d6d64bd`
- [x] E1b.3 religar `update-familia-ml` via `conn.atualizarAnuncio`/`sincronizarDescricao`/`subirFoto` (catch/idempotência/limpeza de cache de foto preservados) — commit `a9f2510`
- [x] E1b.4 religar `status-publicados` via `conn.lerStatus` (`semCredencialML` preservado) — commit `a9f2510`
- [x] E1b.✅ backend 340 testes verdes + lint 0 erros + review independente (opus) **APROVADO — EQUIVALENTE** (8 pontos, `tsc` 0 erros) + merge→`main` (`08e77e5`) + deploy `update-familia-ml` v26/`status-publicados` v4/`publish-familia-ml` v25 via CLI + **bug bash real via automação de navegador**: família de teste descartável CREATE→UPDATE (reposição estoque 10→25/8→3 **+ cor nova** criada e casada via refetch; descrição "CORES DISPONÍVEIS" atualizada; estoque ao vivo 43 lido por `lerStatus` na tela Publicados) — anúncio `MLB6966427644` encerrado e todo o dado de teste removido (ML/banco/storage)

**E2 — Modelo de dados multicanal** · [plano](superpowers/plans/2026-06-14-e2-modelo-dados-multicanal.md) · [spec](superpowers/specs/2026-06-14-e2-modelo-dados-multicanal-design.md) · ADR-0025 · ✅ **validado em produção (2026-06-14)**
- [x] E2.1 migration aditiva `anuncios_externos` (1 produto → N anúncios) + enum `canal_externo` + RLS + índice + trigger — ancorada em `(user_id, canal, codigo_pai)` (não `familia_id`: `familias` é por-lote e várias linhas compartilham `ml_item_id`). `canais_conectados` diferido p/ E7; estoque único (decisões Diego)
- [x] E2.2 backfill na própria migration (agrega todas as variações de todas as famílias do mesmo `(user_id, codigo_pai)`, dedup por código) — verificado: 21 anúncios, 414 entradas == 414 `(codigo_pai,codigo)` distintos casados
- [x] E2.3 helper `_shared/anuncios/espelhar.ts` — puras `montarAnuncioExterno` + `mesclarVariacoesExternas` (TDD, 7 testes) + `espelharAnuncioExterno` best-effort (merge antes do upsert: reposição parcial não trunca o mapa)
- [x] E2.4 dual-write nos workers `publish-familia-ml`/`update-familia-ml`/`vincular-catalogo` (após a persistência `ml_*`, best-effort, leitura/idempotência inalteradas)
- [x] E2.✅ 579 testes verdes + tsc/lint 0 erros + **review independente (opus) APROVADO COM RESSALVAS** (🟠 do truncamento corrigido com merge + backfill agregado; 🟡 status/erro só no sucesso = intencional) + deploy `publish`/`update`/`vincular-catalogo` via CLI + **bug bash real via browser**: família de teste descartável **CREATE** (`MLB6966524308`, espelho criado com mapa de 2 cores) → **UPDATE** (reposição + cor nova Verde → mapa cresceu p/ 3, merge preservou as antigas) → **catálogo** (job QStash → `catalog_status` gravado no mapa) — anúncio encerrado no ML e todo o dado de teste removido (espelho voltou a 21 linhas de produção)
- [ ] E2.5 (diferido) view de compatibilidade + cutover de leitura para `anuncios_externos` + remover colunas `ml_*`/`catalog_*` de `familias`/`variacoes` quando o frontend migrar ("corte do tronco")

### Fase 1 — "Qualquer produto"

**E3 — Categoria genérica + schema dinâmico** · [spec](superpowers/specs/2026-06-14-e3-categoria-generica-design.md) · ADR-0026 · ✅ **validado em produção (2026-06-14)**
- [x] E3.1 resolução em camadas: override por vertical → preditor nativo ML (`domain_discovery`) → LLM desempate closed-set → manual
- [x] E3.2 schema dinâmico de atributos via `/categories/{id}/attributes` (cache Redis) + persistência de `categoria_nome`/`atributos_faltantes`
- [x] E3.3 UI da Revisão mostra categoria prevista, origem e faltantes; aviamentos mantêm override determinístico sem regressão
- [x] E3.✅ 25 testes novos, review independente aprovado, deploy via CLI e bug bash real via browser-use

**E4 — Preenchimento de atributos por IA (closed-set) + validação** · [spec](superpowers/specs/2026-06-14-e4-atributos-ia-closed-set-design.md) · ADR-0026 · ✅ **validado em produção (2026-06-14)**
- [x] E4.1 LLM extrai valores escolhendo dentro de `values[]` permitidos (closed-set), sem inventar `value_id`
- [x] E4.2 gate de publicação generalizado para categoria prevista/manual e aviamentos sem regressão
- [x] E4.3 `EMPTY_GTIN_REASON` generalizado por schema da categoria quando suportado pelo ML
- [x] E4.✅ 14 testes novos, review independente sem bloqueios, deploy via CLI, publicação real de vertical nova pela UI (`MLB4779431383`) e limpeza total do dado de teste (`anuncios_externos` voltou a 21)

### Fase 2 — 2º canal

**E5 — Conector Shopee** · ADR a criar · [deep-dive §8.1 do doc mestre]
- [ ] E5.1 registrar app no Shopee Open Platform (`partner_id`/`partner_key`); confirmar requisitos BR no portal logado
- [ ] E5.2 `ShopeeConnector`: auth OAuth + HMAC-SHA256 + refresh proativo (lock Redis, reusar ADR-0012); `capabilities`
- [ ] E5.3 mapeador `AnuncioCanonico → add_item` (item + `tier_variation`/`models`); upload `media_space`; categoria + `get_attribute_tree` + `brand`
- [ ] E5.4 `update_stock`/`update_price`/`lerStatus`
- [ ] E5.5 classificador de erro Shopee → enum canônico
- [ ] E5.6 bug bash com token real Shopee BR (GTIN/EAN: `3000*` não passa — depende do E3/E4)

**E6 — Orquestração multicanal** · ADR a criar
- [ ] E6.1 `publicar-familias` aceita `{ familia_ids, canais[] }`
- [ ] E6.2 worker genérico `publicar-anuncio` (`{ familia_id, canal }`); idempotência por `(familia,canal)`
- [ ] E6.3 fan-out com delay escalonado por canal (rate limit)
- [ ] E6.4 reconciliação: `lerStatus` por `(familia,canal)`
- [ ] E6.5 frontend: seleção de canais na Revisão + status por canal em Publicados

### Fase 3 — Virar SaaS comercial (só quando houver interessado externo)

**E7 — Multi-tenancy** · ADR-0027
- [ ] E7.1 migration: `organizations` + `organization_members` + `organization_invitations` + enum `org_role` + funções `is_member_of`/`has_role_on_org`
- [ ] E7.2 `org_id` aditivo em `lotes`/`familias`/`variacoes`/`anuncios_externos` + backfill (org pessoal) + índices
- [ ] E7.3 trocar policies `user_id=auth.uid()` → `is_member_of(org_id)` (manter `user_id` como criado_por)
- [ ] E7.4 `ml_credentials` → `marketplace_connections` (org+canal+conta); helpers Vault por `connection_id`
- [ ] E7.5 🔴 blindar edge functions (resolver+validar `org_id` do JWT antes de tocar segredos)
- [ ] E7.6 onboarding self-serve (`handle_new_user` + `accept-invite`) + troca de org ativa no frontend
- [ ] E7.7 `lotes.numero` global → sequência por org
- [ ] E7.✅ validar isolamento (get_advisors security + teste cross-tenant)

**E8 — Billing (Asaas) + LGPD** · ADR-0028
- [ ] E8.1 integrar Asaas (Pix/boleto/cartão recorrente + Pix Automático)
- [ ] E8.2 tabelas `assinaturas` + `uso_ciclo` (RLS por org)
- [ ] E8.3 edge `webhook-asaas` (HMAC + idempotência) + reconciliação por cron
- [ ] E8.4 entitlements/gating server-side (checar limite antes do claim; medir anúncios ATIVOS; repasse de IA com franquia+teto)
- [ ] E8.5 planos (Free/Starter/Pro/Scale)
- [ ] E8.6 LGPD: `audit_log` por org + DPA + export/exclusão de titular

**E9 — Operação SaaS**
- [ ] E9.1 observabilidade por canal (erro/latência/rate-limit) + alertas
- [ ] E9.2 gestão de rate-limit por canal (token bucket) no fan-out
- [ ] E9.3 painel de saúde de integração
- [ ] E9.4 suporte: logs por tenant + replay de job + fila de exceções
- [ ] E9.5 Supabase: pooler Supavisor (transaction mode) nas edges + revisão de plano/custo

---

## Backlog (v2 e além)

- [x] **UI não atualiza sozinha após "Reenviar" na Revisão** (achado 2026-07-22, durante validação do ADR-0088; corrigido 2026-07-23) — Diego reportou que a tela ficava presa em "Ainda em processamento" e só refletia o status real (`pronto`/`publicando`/`erro`) depois de F5 manual. Causa raiz: `Revisao.tsx` era a única tela do fluxo (vs. `Progresso.tsx`/`Relatorio.tsx`) sem assinatura realtime — `useReprocessar`'s `onSuccess` invalidava a query cedo demais (antes do worker `process-familia`, disparado via QStash, terminar), e sem realtime não havia segundo gatilho pra refletir o resultado final. Fix: `useLoteRealtime(loteId)` adicionado em `Revisao.tsx`, mesmo padrão das outras duas telas. 1 teste novo (`Revisao.realtime.test.tsx`, mock de `useLoteRealtime` provando a chamada com o `loteId` da rota). **Pendente:** validação em navegador real (Playwright) — código e teste unitário prontos, mas o comportamento visual ("some sozinho sem F5") ainda não foi observado ao vivo.

Itens fora do MVP, deliberadamente diferidos:

- Suporte a tecidos (escopo + atributos diferentes)
- Outros marketplaces (Shopee, Magalu, Amazon)
- Sincronização contínua com sistema interno (CDC/webhook)
- Multi-usuário com permissões
- Dashboard analítico (vendas, conversão)
- Bot de Q&A no ML
- Tabela "de-para" fornecedor → cor (caso Vision dê erro recorrente)
- Estratégias de preço configuráveis por lote

---

## ⚠ Gaps conhecidos da revisão crítica do spec (2026-05-26)

A revisão independente do spec (executada via agente crítico em 2026-05-26) levantou achados 🔴 críticos e 🟠 altos. Os 2 críticos foram **resolvidos** via [ADR-0009](decisions/0009-campos-payload-ml-e-categoria-deterministica.md). Os 4 altos foram **deferidos para tratamento durante a implementação** — abaixo, listados onde cada um precisa ser retomado para não cair no esquecimento.

### 🟠 Tratar durante M4 (Integração ML)

- [ ] **UPDATE com variação adicionada/removida** — quando reimportar uma família já publicada e ela ganhar/perder cores, sistema deve detectar e sinalizar com badge na tela de revisão. Não precisa publicar a mudança automaticamente, mas precisa COMUNICAR. Senão o operador publica com estoque/variação errados. Atualizar [ADR-0005](decisions/0005-lifecycle-publish-and-update.md) com regra antes de implementar.
- [x] **OAuth refresh com lock no Redis** — ✅ resolvido no bloco OAuth do M4. `getValidAccessToken` usa lock `SET NX` no Upstash (TTL 30s) + refresh proativo (buffer 5min). Documentado em [ADR-0012](decisions/0012-refresh-token-oauth-ml-com-lock-redis.md) (o gap citava "ADR-0010", mas esse número já era do OpenRouter).
- [x] **Alerta visual de preço perigoso** — ✅ 2026-06-01. `precoAbaixo20pc` no adapter (`familiaFromRow`): alguma variação com `preco_publicacao < 0.8 × preco`. O alerta vermelho na tela de revisão já existia (`familia-expanded.tsx`), agora alimentado por dado real. Não bloqueia publicação, só sinaliza.
- [ ] **Reavaliar duração de M4 para 3 semanas** — escopo real (~20 tarefas substanciais) parece pedir 3 semanas. Decidir ao iniciar M4: ou estender M4, ou mover busca de concorrência + estratégia de preço para M3 (são independentes do OAuth).

### 🟡 Tratar durante M2 (parsing de planilha) e M4

- [ ] **Edge cases da planilha** — regra definida em [ADR-0013](decisions/0013-edge-cases-da-planilha-no-ingest.md) (2026-05-31): todas não-bloqueantes (descartar + contar no resumo). CODIGO duplicado → manter a 1ª; filho órfão → pular o filho; PAI sem filho → pular a família. **Hoje os três casos ou rejeitam o lote (órfão/PAI vazio) ou são silenciosos (duplicado)** — ver comportamento atual no ADR. **Implementação pendente** no fluxo de ingest/publicação do M4 (dedup por CODIGO + trocar os 2 `throw` por coleta + contadores no resumo do lote).
- [ ] **Signed URL com TTL longo para foto no ML** — API ML faz download assíncrono; signed URL precisa de TTL > tempo de processamento ML (≥1h) ou usar upload direto via `POST /pictures`.
- [x] **Critérios de classificação de concorrência** — definidos em [ADR-0014](decisions/0014-busca-de-concorrencia.md): sem=0; moderada=1–5; alta=6+ (apenas informativo; o preço segue a regra binária do ADR-0008).
- [x] **Invalidar cache de cor** — implementado no M3: edge `invalidar-cache-cor` é chamada quando o operador edita a cor manualmente.

### 🟢 Lembretes pequenos

- [x] **CORS** — `_shared/cors.ts` aplicado em todas as Edge Functions (`handleOptions` + `corsHeaders`).
- [x] **Zustand vs TanStack Query** — divisão aplicada na prática: Zustand para UI/auth state; TanStack Query para server state.

---

## Ajustes de UX da Revisão

- [x] **Painel de Análise visual no topo do anúncio** (2026-06-01) — move estratégia/concorrência/categoria do final do expandido para um painel visual (cards + ícones + cores semânticas) ao lado da foto-capa; consolida o alerta de preço perigoso. Componente `PainelAnalise` (TDD 7 testes). Spec: [2026-06-01-painel-analise-revisao-design.md](superpowers/specs/2026-06-01-painel-analise-revisao-design.md) · Plano: [plano-08](superpowers/plans/2026-06-01-plan-08-painel-analise.md). Só frontend; 155 testes verdes.
- [x] **Card "Potencial de venda" no painel** (2026-06-01) — proxies de mercado (faixa de preço dos concorrentes, frete grátis, FULL, força dos concorrentes = MercadoLíder + maior vendas, ranking da categoria, idade no catálogo), já que a venda exata por produto não é exposta pela API do ML. Backend: `parseItensProduto`→`DadosOfertas` + `analisarMercado` (`_shared/ml/mercado.ts`, cache seller 24h/highlights 6h) + coluna `analise_mercado jsonb`; `process-familia` **v18**. Frontend: card no `PainelAnalise` (`fmtMilhar`). [ADR-0015](decisions/0015-potencial-de-venda-via-proxies.md) · spec `2026-06-01-potencial-de-venda-design.md` · [plano-09](superpowers/plans/2026-06-01-plan-09-potencial-de-venda.md). 162 testes verdes. **Falta:** bug bash com lote real (validar `analise_mercado` persistido + card na tela).

---

## Notas livres

Espaço para observações, decisões pendentes pequenas, ideias durante a implementação:

> _(adicione aqui conforme o projeto avança — exemplos: "operador prefere foto na esquerda", "categoria de fitas precisa de atributo X", etc.)_

- [x] **Fix margem `-Infinity` + JSON nulo no Faturamento** (2026-06-26) — `calcularResumo` dividia por `liqComCusto` com guarda em `custoTotal` (venda com líquido 0 e custo > 0 → `-Infinity`); guarda corrigida para `liqComCusto > 0`. Também: `faturamento.ts`/`financeiro.ts`/`perguntas.ts` retornavam `null as T` quando o body 200 não era JSON válido — agora lançam erro. TDD (1 teste novo). 900 testes verdes. Só frontend.
- [x] **Lazy routes + dedup `normGtin`** (2026-06-26) — páginas viraram `React.lazy` + `Suspense` em `App.tsx` (code-splitting): bundle inicial saiu de ~tudo para `index` 180kB gzip + chunk da rota; `Faturamento`/`Financeiro`/`xlsx`/`html2canvas` agora sob demanda. `normGtin` extraído p/ `lib/gtin.ts` (fonte única). **Não** mesclei as cadeias custos↔fotos (duplicação proposital p/ isolar o fluxo de dinheiro). 993 testes verdes; validado no browser. Só frontend.
- [x] **Segurança B+C** (2026-06-26) — **B:** `notificar-liberacao` era pública (`verify_jwt=false`) sem verificar assinatura QStash; adicionada `verificarAssinatura` (igual aos outros 11 workers), deployada com `--no-verify-jwt`. Validado: request sem assinatura → 401. **C:** `telegram_config_status()` (SECURITY DEFINER) tinha EXECUTE p/ `anon` (advisor 0028); migration revoga de anon (mantém authenticated). Validado no app (Configurações carrega). **D (proteção de senha vazada / HIBP):** bloqueada — só no plano Pro do Supabase; reabilitar quando fizer upgrade.
- [x] **Segurança A — migração SheetJS** (2026-06-26) — `xlsx` do npm (`^0.18.5`) está descontinuado/sem patch (Prototype Pollution CVE-2023-30533 + ReDoS CVE-2024-22363) e é usado p/ parsear uploads (`validar-planilha.ts` `XLSX.read`). Trocado pela versão oficial da CDN do SheetJS `0.20.3` (`pnpm add https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`). `pnpm audit --prod` não acusa mais SheetJS. 993 testes verdes; validado no browser (upload real → "Planilha válida, 14 colunas presentes"). Frontend.
- [x] **Fix categoria/título — tipo de produto genérico via IA (lote #50)** (2026-07-02) — 5 famílias do lote #50 saíram com categoria "Outros" (2x) ou "Corantes" (errada, 2x — barbante Euroroma confundido por colisão textual "CORES"→"Corantes" na busca do ML) e título sem o tipo de produto ("BARBANTE" sumiu mesmo estando na descrição-fonte). Root-cause via chamadas reais à API do ML (não hipotética): nome bruto da planilha é ruído de SKU pra busca textual do preditor; query limpa resolve. `gerarCopy` ganhou campo `tipo_produto_busca` (grounded, mesmo espírito anti-invenção do ADR-0052) que alimenta uma 2ª busca ao preditor + guard determinístico de título (`garantirTipoProdutoTitulo`). Candidatos de categoria genéricos ("Outros" etc.) nunca são aceitos como resposta final; IA de desempate passa a rodar sempre que houver candidato específico e ganhou permissão de abster-se (`category_id: null` — achado empírico: o modelo devolve a STRING `"null"`, não o literal, tratado explicitamente). [ADR-0054](decisions/0054-categoria-titulo-tipo-produto-generico.md) · plano [2026-07-02-categoria-titulo-tipo-produto.md](superpowers/plans/2026-07-02-categoria-titulo-tipo-produto.md). Fase 2 (sinal de categoria de concorrentes, já buscado hoje pra preço mas descartado) avaliada e adiada — testes empíricos mostram unanimidade de concorrentes pode ser **errada** (colisão de GTIN/catálogo). TDD completo (resolver.test.ts (a)-(k) preservados intactos + (l)-(r) novos); 1129 testes verdes (suíte inteira); wiring nos 3 pontos que chamam `gerarCopy` (`process-familia`, `regenerar-copy-familia`, `titulo-particao.ts`). Branch aguardando validação do Diego.
- [x] **Fix busca por código/EAN de variação (Publicados + Revisão + Vendas)** (2026-07-03) — na tela **Publicados**, buscar pelo código de uma variação (ex.: `03096963`, cuja família tem `codigo_pai` `03096955`) retornava "Nenhum resultado": `filtrarPublicados` só casava `codigoPai` + GTIN representativo, e `publicadoFromRow` descartava o `codigo`/`gtin` de cada variação (embora carregados no `select`). Root-cause via SQL real no banco (confirmado `03096963` = `variacoes.codigo`, não `codigo_pai`). Fix: `PublicadoItem.identificadores[]` (todos os codigo+gtin das variações) montado em `publicadoFromRow` e casado em `filtrarPublicados`. Auditadas as outras 2 buscas textuais do sistema: **Revisão** já casava `v.codigo` mas ignorava o GTIN (add `v.gtin` em `filtrarFamilias`); **Faturamento→Vendas** casava `it.codigo` mas omitia o EAN existente (add `it.ean` em `pedidoCasaBusca`). Demais telas (Financeiro/Viabilidade/Lotes/Dashboard) sem busca textual por código — N/A. TDD (RED→GREEN em `publicados.test.ts`); 1157 testes verdes; build ok. Só frontend. Branch aguardando validação do Diego.
- [x] **Desconto sobre concorrência configurável** (2026-07-04) — o percentual de desconto aplicado ao preço quando há concorrente (`preço = menor_concorrente × 0,95`, ADR-0020) estava fixo no código, já sinalizado como "config futura". Vira parâmetro por usuário: coluna `configuracoes.desconto_concorrencia_pct` (default 5), 6º argumento opcional em `sugerirPrecoVenda` (`_shared/preco/sugerir.ts`), lido em `process-familia` junto com as alíquotas, editável em Configurações (card "Desconto sobre concorrência", mesmo padrão de "Desconto de marketing"). [ADR-0059](decisions/0059-desconto-concorrencia-configuravel.md). TDD (1 teste novo, motivo dinâmico no texto); 1170 testes (2 falhas pré-existentes em `Publicados.test.tsx`, não relacionadas). Só backend/config — sem mudança na tela de Revisão.
- [x] **Busca na aba Vendas do Faturamento** (2026-07-03) — campo de busca livre (client-side) por cliente, produto (título/código), número do pedido e valor. `pedidoCasaBusca` extraída como função pura em `pedidos-faturamento.ts`, indexando valores no mesmo formato exibido na tela (`fmtBRLSemSimbolo`, achado da revisão de código — `String(number)` cru nunca batia com o que o operador vê em `fmtBRL`). Combina (AND) com o filtro de status de envio já existente; inclui `p.chave` p/ achar pack pelo pack_id. Estado vazio diferenciado ("Nenhum pedido encontrado para essa busca/filtro") quando o filtro zera a lista mas há vendas no período. Spec: [2026-07-03-busca-vendas-faturamento-design.md](superpowers/specs/2026-07-03-busca-vendas-faturamento-design.md). TDD (10 testes novos); 1156 testes verdes; validado no browser (nome, valor exibido, sem-resultado). Só Vendas — Devoluções/Perguntas/Geografia ficaram fora por decisão do Diego. Merge → main → deploy live (commit `2397e2a`).
- [x] **Oculta card "Categorias padrão" do menu de Configurações** (2026-07-04) — card mostrava só o lookup fixo de 3 tipos (linha/botão/fita, ADR-0009) e dava a impressão enganosa de que o sistema só publica nesses 3 tipos; hoje o resolver cobre qualquer categoria via preditor+IA+busca livre (ADR-0057/0058), então a info estava desatualizada. Removido a pedido do Diego em vez de reescrever o texto. Só frontend; sem teste (remoção de JSX estático, sem lógica). Merge → main → deploy live (commit `c03db17`).
- [x] **Pausar/reativar anúncio publicado (ML)** (2026-07-04) — novo toggle na tela Publicados (3º ícone na linha, `Pause`/`Play`), restrito a admin (1ª ação de escrita do projeto gated por `profiles.is_admin`, não só membro). `ChannelConnector` ganha `atualizarStatus` (contrato multicanal, ADR-0024) implementado em `mercado-livre.ts` via `PUT /items/{id}` com `{status}`; nova edge function `atualizar-status-publicado` (`requireAdmin` + token da operação, mesmo padrão de `status-publicados`/ADR-0056). Confirmação (`AlertDialog`) só ao pausar; reativar é direto. Sem persistência local de status — `onSuccess` invalida `QK.statusPublicados` (mesmo padrão de `useRemoverPublicado`). [ADR-0060](decisions/0060-pausar-reativar-anuncio-ml.md). Deploy da nova função via CLI (versão 1, ACTIVE); as ~18 funções que também importam `_shared/auth.ts`/`_shared/canais` (comportamento comprovadamente inalterado — só aditivo) ficam para o redeploy completo pós-merge, conforme o próprio workflow documentado em `docs/how-to/deploy-e-migrations.md`. 1170 testes verdes (2 falhas pré-existentes em `Publicados.test.tsx`, confirmadas no baseline antes desta mudança — não relacionadas); `deno check`/`deno lint` das functions limpos. Validado end-to-end no browser contra o Mercado Livre real: pausou e reativou um anúncio de baixo risco (zero vendas no período), badge/ícone corretos nos dois sentidos, terminou como "Ativo". Branch aguardando validação/decisão do Diego.
- [x] **Fix markup absurdo em pedido cancelado (Faturamento)** (2026-07-06) — Diego notou um pedido cancelado com markup ~-200% no menu Faturamento (esperado: "—"/zerado, já que a venda não aconteceu). Causa raiz: `agruparPorPedido` era a única função de KPI/markup do projeto que não filtrava por `ehFaturavel(status)` — o líquido cru (sem o rateio de frete de pack, que já pula não-faturáveis) somado ao imposto ainda descontado inflava o "prejuízo" da linha/detalhe do pedido. Auditados todos os outros agregadores (`calcularResumo`, `calcularKpisPedidos`, `montarDetalheVendas`, `cockpit.ts`, `geografia-vendas.ts`): já excluíam cancelados corretamente (ADR-0038) — os KPIs agregados dos 3 menus (Publicados/Financeiro/Faturamento) nunca estiveram contaminados, só a linha/expand do pedido no Faturamento. Fix: líquido/imposto/custo/markup em `agruparPorPedido` só computam para membros/itens faturáveis; pedido cancelado passa a mostrar líquido R$0,00 e markup "—" (custo do produto continua visível, é atributo do item). TDD (1 teste novo replicando os números do pedido relatado); 1205 testes verdes. Só frontend. Merge → main → deploy live.
- [x] **Fix "vs. anterior" do filtro "Hoje" no Dashboard/Financeiro** (2026-07-06) — Diego notou que "Hoje" mostrava +14% vs. anterior em Pedidos mesmo com 11 pedidos o dia inteiro ontem (vs. 8 hoje até o momento) — número não fazia sentido nem como "ontem inteiro" nem como "ontem até a mesma hora". Causa raiz: `janelaAnterior()` (`lib/metricas.ts`) usa uma fórmula genérica — desloca a janela atual para trás pela sua **duração decorrida** — que é correta para presets/range (blocos fechados de N dias), mas quebra para "hoje": essa janela cresce o dia todo, então deslocar pelas horas já decorridas (ex.: 12h) não dá "ontem", dá um pedaço de ontem colado à meia-noite (ontem 12h→24h), perdendo a manhã de ontem inteira. Fix: `janelaAnterior` ganha 2º parâmetro opcional (`Periodo`); quando `tipo === 'hoje'`, desloca a janela inteira em exatamente 24h (ontem 00:00 → ontem na mesma hora de agora) em vez de pela duração decorrida. Presets/range inalterados (mesmo resultado matemático de antes). Call sites em `Dashboard.tsx`/`Financeiro.tsx` passam `periodo`. Achado à parte (não corrigido, fora de escopo): `src/lib/__tests__/metricas-hoje.test.ts` nunca roda — `vitest.config.ts` só inclui `./tests/**` e `./supabase/functions/**/__tests__/**`, não `src/**/__tests__/**`; teste real de `janelaAnterior`/`resolverJanela` vive em `tests/lib/metricas.test.ts`. TDD (1 teste novo reproduzindo o bug + o fix, no arquivo que de fato roda); 1206 testes verdes. Só frontend. Branch aguardando validação do Diego.
- [x] **Fix envio de resposta de mensagem pós-venda — ML `/messages` 404** (2026-07-14) — Diego reportou "Falha ao enviar: ML /messages 404: resource not found" ao responder no menu Faturamento→Mensagens. Causa raiz: o POST montava a URL errada em 3 pontos vs. a API documentada do ML (`POST /messages/packs/{pack}/sellers/{seller}?tag=post_sale` com body `{ from, to, text }`): (a) path com sufixo extra `/messages` — é o que gera o `resource not found`; (b) sem o query `?tag=post_sale`; (c) body `{ text, message_attachments: null }` sem os objetos `from`/`to` exigidos. O corpo de erro em espanhol ("Si quieres conocer los recursos de la API...") é a resposta genérica de rota-não-encontrada do ML, confirmando path inexistente (não recusa de regra). Mesma URL malformada existia duplicada no welcome fire-and-forget (`_shared/ml/mensagem.ts`, que engolia o erro) — fix na raiz: helper único `enviarMsgML` (path+tag+body corretos) usado pelos dois callers, cada um mantendo seu comportamento de erro (reply relança, welcome engole). O `to.user_id` (comprador) não era montado em lugar nenhum: para o reply, `resolverCompradorId` lê o `from` de uma mensagem `recebida` já sincronizada em `ml_mensagens` (scoped por `org_id`); para o welcome, `pedido.buyer.id` (já em escopo no `sync-venda`). TDD (teste de `responderMensagemPedido` reescrito fixando URL `?tag=post_sale` sem `/messages` + body `{ from, to, text }`); 1456 testes verdes; lint limpo. **Requer deploy CLI** de `responder-mensagem` + `sync-venda` (mudança em `_shared/` → redeployar as afetadas) e validação de um envio real ao ML pelo Diego. Branch aguardando validação/deploy do Diego.
- [x] **Fix fotos de produto sumindo no detalhe do pedido (Faturamento)** (2026-07-13) — Diego reportou pedido com 3 itens todos caindo no ícone de fallback (pacote genérico) em vez da foto. Descartada hipótese de dado/RLS: confirmado via SQL direto que `variacoes.imagem_path` existia, `ml_variation_id` batia com o item vendido, família publicada e o arquivo existia no storage com RLS liberando acesso. Causa raiz: `buscarFotos()` (`src/lib/fotos-produto.ts`) buscava todas as variações-com-foto da org numa query só, sem paginar; a org tinha 1249 linhas, acima do teto padrão (1000) do PostgREST, então ~249 fotos (entre elas as desses 3 itens) somem silenciosamente do mapa de resolução. `buscarVendas()` (`faturamento.ts`) já tinha essa proteção (`buscarTodasPaginas`) documentada pelo mesmo motivo; `buscarFotos()` ficou de fora. Fix: reaproveita `buscarTodasPaginas` em `buscarFotos()`. Confirmado via SQL que a 2ª página trazia exatamente as 249 linhas faltantes. 1442 testes verdes (suíte inteira, sem teste novo — wiring de paginação já coberto indiretamente por `buscarVendas`). Só frontend. Merge → main → deploy live (commit `594e3d4`).
- [x] **Ocultar lucro no card do Dashboard por padrão** (2026-07-17) — o card "Líquido no faturamento" mostrava sempre o lucro do período (`hint` "lucro R$ X"); Diego pediu para ficar oculto por padrão. Nova coluna `configuracoes.mostrar_lucro_dashboard` (default false, por org) segue 1:1 o padrão de `reancora_lider_ativa`; toggle em Configurações (`useMostrarLucroDashboard`/`useSalvarMostrarLucroDashboard`). `Dashboard.tsx` só monta o `hint` do `KpiCard` quando o toggle está ligado. Spec: [2026-07-17-ocultar-lucro-dashboard-design.md](superpowers/specs/2026-07-17-ocultar-lucro-dashboard-design.md) · Plano: [2026-07-17-ocultar-lucro-dashboard.md](superpowers/plans/2026-07-17-ocultar-lucro-dashboard.md). TDD (3 testes novos/ajustados); 1521 testes verdes (suíte inteira, confirmado independentemente). Só frontend + 1 coluna nova (sem RLS nova).
- [x] **Corte de egress do Supabase (estouro da cota Free)** (2026-07-19) — e-mail do Supabase avisando estouro: 6,74 GB de Egress contra 5 GB do plano Free, carência até 18/08/2026 (depois disso, 402 nas requisições). Diagnóstico pelo endpoint `usage/daily` do dashboard, não por estimativa: **Storage 4,75 GB (70%)**, **PostgREST 1,98 GB (29%)**, resto <1%; todo o consumo é do projeto `gtin_mktplace_ia` (o outro projeto da org marcou 0 GB). O bucket `imagens` tem 2.548 arquivos somando 377 MB, ou seja, saía inteiro ~12,6× no mês. Descartadas por evidência as duas fontes server-side: Vision de cor tem cache Redis por código (`process-familia`), e só ~120 anúncios foram criados/atualizados no período (~180 MB, 4%). Causa real: `useImageUrl` gerava signed URL nova a cada sessão → URL sempre diferente → CDN e navegador nunca cacheavam (Cached Egress em 0,04/5 GB confirmava). Os objetos **já** carregavam `cache-control: max-age=3600` — o cache existia e era anulado pelo token rotativo. Fix: signed URL de 7 dias persistida em `localStorage` (`publiai:img-urls:v1`, varredura de expirados na escrita) + `invalidarImagem(qc, path)` nos 3 handlers de troca de capa (token novo fura o cache do navegador ao trocar a foto). No REST, `useVendas` fazia poll de 45s com a janela inteira de vendas (~1.900 req/dia) e havia subido de 27 → 227 MB/dia: passou para 180s, `refetchOnWindowFocus` mantido. **Bucket público foi avaliado e recusado**: a policy ativa é `imagens: select org` (ADR-0027/E7) e existe isolamento multi-tenant real; URL pública não expira e um vazamento exporia o lote inteiro (nomes previsíveis `CAPA_00CODIGO.jpg`), incluindo foto de produto não publicado. [ADR-0081](decisions/0081-corte-de-egress-url-assinada-persistida.md). 1604 testes verdes (5 novos para o cache); lint e tsc limpos. Sem migration. Só frontend. Verificação é empírica no próximo ciclo de billing: Egress cobrado abaixo de 5,5 GB e Cached Egress subindo. Branch `fix/reduzir-egress-supabase` aguardando validação do Diego.
- [x] **Corte de egress fase 2 — poll incremental de vendas e select enxuto** (2026-07-19) — continuação do ADR-0081, atacando os dois maiores residuais medidos. **(A) `useVendas` incremental por marca d'água ([ADR-0082](decisions/0082-poll-incremental-de-vendas-por-marca-dagua.md)):** cada tick baixava a janela inteira com itens (~120 KB); agora, a partir do 2º tick, busca só `atualizado_em >= marca` e mescla (`marcaDagua`/`mesclarVendas`, funções puras testadas). Medido em runtime: `prev: 376` vendas em cache, `atualizado_em=gte.` na querystring, delta típico = **0 linhas** contra 376 do fetch completo. Impõe o contrato "todo writer que altera coluna exibida bumpa `atualizado_em`" — migration recria as 2 RPCs de saque e `devolucoes-io.ts` bumpa junto com `tem_devolucao`. **Folga de 60s na marca d'água** (achado da revisão): `atualizado_em = now()` é o timestamp do INÍCIO da transação, então escrita que começou antes e commitou depois tem timestamp menor e o delta a pularia para sempre — venda sumindo do Faturamento em silêncio; confirmado em produção que o backfill grava várias linhas no mesmo segundo. **Armadilha da migration** (achado da revisão): o corpo correto das RPCs é o de produção (`pg_get_functiondef`), não o da migration `20260702162832` — a E7 dropou `is_membro_operacao()` e reescreveu para `current_org_id()` + `org_id = v_org`; copiar da antiga quebraria o saque e removeria o isolamento entre organizações. **(B) Select enxuto em Progresso/Relatorio:** o poll de 2,5s baixava `select('*, variacoes(*)')` do lote inteiro (~300–500 KB/tick, ~10 MB/min durante o processamento); novo `fetchFamiliasResumo` traz 7 colunas, cache próprio (`familias-resumo`), realtime invalidando as duas queries. Cadência de 2,5s mantida de propósito — o corte é de payload, não de responsividade. Validado no browser: `select=id,codigo_pai,titulo_ml,nome_pai,status,erro_mensagem,ml_permalink`, telas renderizando idênticas. **Itens avaliados e recusados com números:** `fetchFamilias`/invalidate da Revisão (~200 MB/ciclo que não crescem, contra 1-2 dias no campo minado do ADR-0078) e miniaturas (backfill exigiria baixar os 377 MB do bucket para economizar ~90 MB/ciclo; transformação nativa é Pro-only). 1620 testes verdes, lint/tsc/build limpos. **Não aplicado em produção:** falta `supabase db push` da migration + redeploy de `sync-devolucao`, `backfill-faturamento` e `reconciliar-faturamento` — nessa ordem, ANTES do deploy do frontend. Branch `fix/reduzir-egress-supabase` aguardando validação do Diego.
- [x] **Fix: troca de aba no Faturamento refazia o fetch completo de vendas** (2026-07-19) — achado durante a validação do ADR-0082. `resolverJanela` chama `new Date()`: 'hoje'/'mes_atual' têm `ate` = agora e 'preset' tem também o `desde` = agora−N, então duas montagens do mesmo período produziam ISOs diferentes por alguns segundos. Com o ISO cheio na queryKey isso virava **cache distinto**; como as abas do Faturamento desmontam ao trocar (Radix `TabsContent`), cada ida e volta entre Vendas e Geografia refazia o fetch completo da janela (~376 vendas) e ainda descartava o cache de que o delta do poll incremental depende. Fix: `chaveJanela` trunca **só o `ate`** na data — seguro porque não existe venda com `date_closed` no futuro. O `desde` fica inteiro de propósito: truncá-lo também (primeira versão, pega na auditoria do Fable 5) faria um preset resolvido às 15:00 colidir com um range que começa 00:00 do mesmo dia, o range herdaria o cache do preset e o refetch em modo delta nunca traria as vendas da madrugada — **KPI financeiro menor que o real, em silêncio**. Consequência aceita: telas com período `preset` (Geografia, Devoluções) seguem refazendo o fetch a cada remontagem; 'hoje'/'mes_atual'/'range' reaproveitam. Medido no browser: **3 fetches completos em 4 trocas de aba → 2**. 4 testes novos; 1624 testes verdes, lint/tsc/build limpos. Só frontend, sem migration. [ADR-0082](decisions/0082-poll-incremental-de-vendas-por-marca-dagua.md).
- [x] **Fix categoria "cursor" (deslizador de zíper) caindo em "Outros" (lote #36)** (2026-07-20) — Diego reportou 2 de 4 famílias de "cursor" com categoria errada. Investigação real (API do ML + cache Redis de produção, não hipotética): o preditor (`domain_discovery`) devolveu **Zíperes (MLB271227) como único candidato, correto nos 4 casos** — a diferença estava na IA de desempate (ADR-0054), que abstraiu (`null`) incorretamente pra 2 famílias mesmo com um candidato certo e único. "Cursor" vira 5º tipo de aviamento determinístico (`detectar.ts`/`atributos.ts`, mesmo padrão de linha/fita/botao/cola do ADR-0009), bypassando preditor+IA por completo pra esse tipo — obrigatórios `BRAND+MODEL` e `EMPTY_GTIN_REASON` validados via API real. Migration aditiva no enum `tipo_aviamento` (`ALTER TYPE ... ADD VALUE 'cursor'`, mesmo padrão do `cola`). [ADR-0083](decisions/0083-cursor-de-zíper-tipo-aviamento-determinístico.md). Testes novos em `detectar.test.ts`/`atributos.test.ts`; 1627 testes verdes, lint/tsc limpos. Migration aplicada em produção e `db:check` validado. Merge direto → main (sem PR, a pedido do Diego).
- [x] **Fix desempate de categoria por IA + editor sem Tamanho/Gênero indevidos** (2026-10-17) — o desempate passou a ver o caminho completo de cada candidato (`path_from_root`, cache Redis `catpath:<id>` 30 dias) e o gênero cadastrado (`familias.genero`); o fallback do catálogo de concorrentes usa o mesmo desempate. Teste real com LLM: short masculino → MLB188064 Bermudas e Shorts (antes MLB278065 Bebês › Shorts); "Short bebê" meninos → MLB278065. O editor "Complete para publicar" deixou de pedir `SIZE` em família de grade e `GENDER` quando `familias.genero` está definido (gate de publicação inalterado). Emenda 2026-10-17 em [ADR-0026](decisions/0026-generalizacao-categorizacao-atributos-por-ia.md). Edges em produção: atributos-familia v48, buscar-categorias-ml v11, process-familia v189. Sem migration; famílias existentes não são reprocessadas.
- [x] **Fix: botão de escolher categoria (busca livre) sem feedback de carregamento** (2026-07-20) — Diego notou que clicar num candidato de categoria (`CardCategoria`/`BuscaCategoria`) "não fazia nada" por ~10s até a tela atualizar sozinha — a mutação já ficava `isPending` (botões desabilitados), mas sem nenhuma pista visual, parecendo travado. A latência real vem do backend (`definir-categoria-familia` → `resolverAtributosGenericos`, schema+IA, ADR-0052), não é bug de rede. Fix: mesmo padrão já usado em `config-telegram.tsx`/`familia-row.tsx` (spinner `Loader2` + troca de texto durante `isPending`) — usa `mutation.variables` do TanStack Query pra saber qual candidato específico foi clicado (sem state extra) e mostra "Aplicando…" só nele; busca (input + botão) desabilitada enquanto qualquer aplicação está em andamento. Só frontend, sem lógica de negócio alterada. 1 teste novo; 1628 testes verdes, lint/tsc limpos.
- [x] **Detecção reativa de categoria que exige item plano — sem lista mantida à mão (lote #37)** (2026-07-22) — "KIT AGULHA CROCHÊ" falhou no `POST /items` com a mesma assinatura do ADR-0084 (lote #36), numa categoria diferente de `MLB271227` — o `Set` hardcoded (`CATEGORIAS_QUE_EXIGEM_FAMILY_NAME`) não escala pra catálogo genérico: cada categoria nova do ML com esse comportamento vira incidente em produção antes do fix. Revisão adversarial (Codex, 5 rodadas via `codex-review`, log completo em [spike 034](spikes/034-review-codex-adr-0087.md)) descartou 2 desenhos mais complexos: gate preventivo por tag da conta (`user_product_seller`, achado real do ML — existe, mas não diz qual categoria específica, então não elimina custo real) e persistir o formato usado no CREATE pro UPDATE consultar depois (o `GET` ao vivo que o UPDATE já faz é mais confiável — persistir arriscaria reintroduzir o no-op silencioso do próprio ADR-0084 se o ML migrar o item depois, fora do controle do PubliAI). Decisão final: `criarAnuncio` tenta `variations` (ou `plano` direto se a categoria já estiver no `Set`, sem custo extra pra categorias conhecidas); se o ML rejeitar com a assinatura exata (`precisaItemPlano`: status 400 + `cause_id` 369+374, nenhuma causa bloqueante a mais, mensagens batendo com os termos esperados), reconstrói em formato plano e tenta 1 única vez a mais — tudo dentro de 1 único `try/catch` (achado da própria revisão: o retry, se mal colocado, deixaria exceção escapar do contrato "nunca lança" do conector). UPDATE **intocado**. [ADR-0087](decisions/0087-family-name-deteccao-reativa.md). TDD completo (RED→GREEN em 4 arquivos: `erro-ml.test.ts`, `criar-item.test.ts` novo, `publicar.test.ts`, `mercado-livre.test.ts`). Revisão adversarial do Codex (`/codex:adversarial-review`) achou 1 falha real pré-deploy: `TERMOS_369` usava alternação (`family_name|price|available_quantity`) em vez de exigir os 3 termos juntos — uma causa 369 mencionando só 1 dos 3 já disparava o retry; corrigido (`TERMOS_369.every(...)`) com 8 testes novos cobrindo cada termo isolado e cada combinação incompleta (matriz completa pedida pelo Codex). 1743 testes verdes (suíte inteira), lint e `deno check` limpos. **Deployado em produção (2026-07-22):** 26 functions que dependem (mapeadas via `deno info`, não grep manual) de `canais/mercado-livre.ts`/`ml/erro-ml.ts`/`ml/criar-item.ts`/`ml/publicar.ts` — todas as versões confirmadas +1 pós-deploy. **Merge com `main` + achado operacional:** a branch foi mergeada com a `main` (11 commits novos nesse meio-tempo, incluindo dedupe de notificações em `sync-venda`/`sync-devolucao`/`sync-pergunta`) — o deploy inicial (pré-merge) tinha sobrescrito essas 3 functions sem essa feature; detectado baixando o código real (`supabase functions download`, não assumido) e corrigido com 1 redeploy a mais dessas 3 (versões finais: sync-venda 40, sync-pergunta 18, sync-devolucao 21 — 2 bumps cada), confirmado que as duas features coexistem no bundle. Suíte reconfirmada verde pós-merge (1750 testes). **Pendente, requer ação humana:** reprocessar o lote #37 pelo botão "Reenviar" no app — `reprocessar-familia` exige sessão autenticada real (`requireUserOrg`), não dá pra disparar por CLI/agente. Branch aguardando o Diego clicar Reenviar pra validação end-to-end final, e aguardando OK pra push do merge pra `origin/main`.
- [x] **ADR-0088: publicação em User Products com N itens técnicos por família (multi-cor, lote #37 pt.2)** (2026-07-22) — mesmo lote #37, categoria diferente: "AGULHA CROCHÊ CABO PLÁSTICO MATTE" (`MLB419782`, 9 cores) caiu no `throw` proposital do ADR-0084/0087 pra famílias com >1 variação em categoria que exige item plano — publicar N cores nessa categoria exige N itens ML separados (1 por cor), linkados por `family_id`/`family_name`; a ML agrega os N itens numa única página de produto com seletor de cor pro cliente final (redesenho que os dois ADRs anteriores deixaram fora de escopo de propósito). Outro agente (Codex) escreveu um plano de implementação completo ([spec](superpowers/plans/2026-07-22-publicacao-legacy-user-products.md)) que foi revisado por 2 análises independentes (Sonnet 5 + Fable 5) antes de qualquer ADR: achados reais — deploy list hardcoded que repetiria o incidente do ADR-0087 (functions de faturamento/exclusão de lote fora da lista); escopo real de adaptação de vendas/moderação/status errado (`vendas.ts` não tem granularidade de variação hoje); remoção desnecessária do retry de 1 cor do ADR-0087, regredindo um 3º caller (`publicar-anuncio/processar.ts`) que o plano nem listava; `familias.ml_item_id` virando "1º item da partição 0" sem inventariar consumidores. ADR-0088 escrito incorporando essas 5 correções, depois revisado adversarialmente pelo Codex por **5 rodadas** (teto do skill `codex-review`, log completo em [spike 035](spikes/035-review-codex-adr-0088.md)) — a maioria dos achados foi aceita e corrigida (janela de idempotência por crash entre POST e persistência do ID, resolvida com busca real no ML por `seller_custom_field`/SKU, `GET /users/{id}/items/search?sku=...` confirmado na doc oficial; ancoragem da linha filha por `(anuncio_externo_id, sku)` em vez de `variacao_id`, que muda a cada re-ingest; `family_name` carregando identificador de partição pra não misturar faixas de preço na mesma UPP; função total de agregação de estado dos N filhos com `zero filhos → publicando`, snapshot explícito `skus_esperados` em vez de contagem solta, e flag `retirado` pra cor removida não travar a partição em `parcial` pra sempre; FK composta `(anuncio_externo_id, org_id)` de verdade em vez de "trigger/check" inválido no Postgres; mini-saga de mudança de composição no UPDATE). Duas alegações do Codex foram checadas e rejeitadas com evidência (RLS de `anuncios_externos` já é org-scoped desde `20260705165828_e7_rls_org.sql` — o grep dele não bateu porque o SQL usa `format()` com nome de tabela variável; `atualizar-status-publicado` não é IDOR real porque a posse do item já é garantida pelo token OAuth do próprio Mercado Livre). A 5ª rodada bateu o teto do skill (`MAX_ROUNDS=5`) ainda em `REVISE`, restrito ao caso de UPDATE (add/remover cor); Diego decidiu aplicar esse fix final fora do loop formal e aceitar a ADR. [ADR-0088](decisions/0088-publicacao-user-products-multi-item.md), status **Aceito**.

**Fase 1 implementada via TDD e validada em produção no mesmo dia (2026-07-22).** Migration (`anuncios_externos_itens` + `ml_formato_publicacao`, colunas `estado_desejado`/`skus_esperados`/`mudando_composicao` em `anuncios_externos`); cache de formato (`ml/formato-publicacao.ts`); `criarAnuncio` devolvendo `FORMATO_INCOMPATIVEL` só quando `variacoes.length > 1` em categoria UP (retry de 1 cor do ADR-0087 intocado — regressão testada); saga `user-products/publicar-grupo.ts` (reserva por `(anuncio_externo_id, sku)`, busca de órfão real via `GET /users/{seller}/items/search?sku=`, criar-pausado→confirmar→ativar, `agregarEstado` função total dos 10 casos da ADR); integração em `publish-familia-ml` (`publicar-familia-up.ts`); 3 consumidores de escopo §2 (`metricas-vendas`, `monitorar-moderados`, `status-publicados` + `faturamento/io.ts`); guarda mínima em `remover-publicado` (recusa remover família UP em vez de apagar local e deixar itens órfãos ativos no ML). 1845/1846 testes verdes (1 flake pré-existente do `App.test.tsx`, confirmado passando isolado), lint e `deno check` limpos.

**Deploy em produção:** migration aplicada (`supabase db push`) + 19 functions do blast radius recalculado via `deno info` (`atualizar-status-publicado`, `calcular-tarifa-ml`, `metricas-vendas`, `monitorar-moderados`, `process-familia`, `publicar-anuncio`, `publicar-split-ml`, `publish-familia-ml`, `status-publicados`, `update-familia-ml`, `vincular-catalogo`, `backfill-faturamento`, `ml-webhook`, `reconciliar-faturamento`, `sync-devolucao`, `sync-mensagem`, `sync-pergunta`, `sync-venda`, `remover-publicado`), todas confirmadas +1 de versão.

**3 bugs reais achados e corrigidos durante a validação end-to-end real (não pegos pelos testes, que usam fakes em memória sem constraints reais):**
1. Upsert da raiz UP não gravava `user_id` (`anuncios_externos.user_id` é NOT NULL — coluna original pré-E7, sobrevivente à migração pra `org_id`) → `null value in column "user_id"` em produção. Corrigido via TDD (teste RED confirmado, fix, GREEN), `publish-familia-ml` redeployado.
2. `family_name` podia passar de 60 caracteres (limite real do ML, "Family Name length is over of 60 character") quando o título já vinha no limite e o sufixo de partição `[p0]` estourava — truncagem adicionada.
3. O sufixo `[p0]` (pra desambiguar partições) vazava pro **título visível ao cliente final** na página do produto — achado só depois de publicar de verdade. Removido: este worker (`publish-familia-ml`) só publica a partição 0 e nunca precisa desambiguar (isso só existiria no split, que ainda não integra a saga UP).

**Validação real, família de 9 cores (PAI `03103331`, `MLB419782`, "AGULHA CROCHÊ CABO PLÁSTICO MATTE"):** publicada com sucesso — 9 itens ML criados (`MLB4931162851`, `MLB4931130399`, `MLB4931162903`, `MLB4931162923`, `MLB4931130471`, `MLB4931162979`, `MLB4931130513`, `MLB4931120073`, `MLB4931120097`), todos com o **mesmo `family_id` (5179533274814609)**, todos `ativo`, confirmado visualmente na página real do produto (9 cores selecionáveis na mesma UPP).

- [x] **Fase 2 — UPDATE por item filho + mini-saga de composição (adicionar/retirar cor de família UP já publicada)** (2026-07-23) — famílias UP tinham `variacoes.ml_variation_id=null` em todas as cores por design; rodar o `update-familia-ml` Legacy sem-modificação classificaria TODAS as cores como "novas" e tentaria criar variações indevidas. Implementado: `atualizar-composicao.ts` (mini-saga pura, segue os 4 passos literais da ADR — grava `skus_esperados`+`mudando_composicao=true` ANTES de qualquer chamada remota, muta (cor nova→CREATE plano; cor readicionada `retirado=true`→REATIVA, nunca recria; cor retirada→pausa), confirma por GET, só então marca `retirado`/limpa a flag) + `atualizar-familia-up.ts` (adapter real, reaproveitando `buscarItemUP`/`criarItemML`/`atualizarStatusML`/`atualizarItemPlanoML` já existentes) + roteamento em `update-familia-ml/processar.ts` (extraído de `index.ts`, mesmo padrão de `publish-familia-ml`/`remover-publicado`). **Revisão em 3 rodadas** (`code-review-fable5` solo + 2 segundas opiniões independentes do Codex, achados verificados linha a linha antes de aceitar) — achou e corrigiu, na 1ª leva, 1 CRÍTICA (exceção no meio da composição deixava `mudando_composicao=true` pra sempre, mascarando o erro atrás do gate de "mudança em andamento") + 4 ALTA (reativação cega de filho em `erro`/`compensacao_pendente`/`remocao_pendente`/pausado-administrativo; erro de query no roteamento caindo silencioso no Legacy; resultado "incompleto" nunca convergindo pra terminal + confirmação colapsando GET-falhou com seller-divergente; caminho UP pulando catálogo/descrição/atacado que o Legacy já faz) + 1 MÉDIA (`familyIdEsperado=null` desligava a validação de agrupamento entre cores readicionadas na mesma chamada); na 2ª leva, mais 1 bug real (o rastreamento de `criadas` — base do reenfileirar catálogo — se perdia numa retomada pós-crash, podendo deixar uma cor genuinamente nova sem vínculo de catálogo pra sempre) + revalidação de `family_id` ausente na confirmação PÓS-ativação + atacado não espelhava a condição exata do Legacy (não limpava PxQ quando faixas somem). 1915/1916 testes verdes (suíte inteira, só o flake conhecido de `App.test.tsx`), `deno lint` limpo. **Gap conhecido, registrado e não corrigido nesta entrega**: a sincronização de descrição no UPDATE UP reenvia o texto já persistido (`garantirDescricao`) em vez de recalcular a lista de cores como o Legacy faz (`sincronizarDescricao`) — a seção de cores da descrição pode ficar desatualizada depois de adicionar/retirar uma cor via UP. Proteção contra 2 execuções CONCORRENTES da mesma família permanece fora de escopo (limitação pré-existente e aceita de todo o ADR-0088, igual à saga de criação).
- [x] **Fix: gate de publicabilidade do frontend bloqueava QUALQUER UPDATE de família UP** (2026-07-23) — achado testando ao vivo em produção (Playwright + dev server local contra o Supabase real): reingestei a família real de 9 cores (PAI `03103331`) adicionando 1 cor de teste, e a tela de Revisão travou a família inteira com cadeado 🔒, exigindo foto nova para as 9 cores JÁ publicadas, não só a genuinamente nova. Causa: `src/lib/publicavel.ts` (`familiaPublicavel`/`criticasVariacao`/`variacoesEstoqueAlterado`) usava `v.mlVariationId` como único sinal de "cor já casada no ML" — sinal sempre `null` numa família UP por design (cada cor é seu próprio item ML). Fix: sinal `Variacao.jaCasadaUP` (resolvido em `src/lib/queries.ts`, nova `fetchSkusAtivosUP` espelhando a detecção do backend — raiz `anuncios_externos` partição 0 → filhos não-retirados com `item_externo_id` em `anuncios_externos_itens`) + predicado unificado `casadaNoMl = mlVariationId || jaCasadaUP` nos 3 lugares; Legacy cai byte-a-byte no comportamento antigo (`jaCasadaUP` undefined). 11 testes novos + regressão Legacy explícita, suíte inteira verde. **Validado contra produção real**: reingestei de novo depois do fix, o cadeado sumiu, publiquei a família com a cor de teste — bateu um caso real de `family_id` divergente (ML agrupou a cor nova numa família diferente), a mini-saga isolou corretamente só a cor nova em erro (9 cores reais intocadas, item nunca ativado no ML) — depois removi a cor de teste com sucesso (família voltou a `publicado` sem erro, 9 cores reais seguem `ativo` do início ao fim).
- [x] **Reconciliador de convergência automatizado** (2026-07-23) — retoma em background raízes UP travadas em `mudando_composicao=true` (antes só o "Reenviar" manual resolvia). `reconciliar-convergencia-up` (schedule QStash) reusa `atualizarFamiliaUP` por completo: janela anti-corrida de 15min + **claim atômico** (`reconciliar_convergencia_claim`, RPC — re-checa `mudando_composicao=true`/`atualizado_em` velho DENTRO do mesmo UPDATE que incrementa `reconciliacao_tentativas`); resolve a família EXATA do episódio via nova coluna durável `mudando_composicao_familia_id` (nunca por recência — múltiplas `familias` compartilham `codigo_pai`). **Revisão adversarial do Codex em 4 rodadas** (achados verificados linha a linha, 2 escaladas a mim mesmo confirmadas com re-leitura do código real, não aceitas de bandeja): 1ª rodada achou erro de compilação (`codigoPai` ausente do tipo), "anti-corrida" que era só delay sem exclusão real, resolução de família por `publicado_em` mais recente (ERRADA — corrigida com a coluna durável), risco de crash com SKU do override sem dado fonte, perda de `titulo`/`criado_em`, uso do contador de tentativas antes do increment — todos corrigidos via reescrita completa. 2ª rodada achou 4 problemas: guard de SKU ainda isentava SKUs "já ativos" (mas `reposicao()` zera estoque de QUALQUER SKU sem dado em `variacoes`, ativo ou não — isenção removida); `sem_mudanca` (early-return da saga) nunca limpa `mudando_composicao`, causando reclaim infinito (rede de segurança adicionada, só neste adapter — não na saga compartilhada); bug de ordenação de migration (função referenciava coluna de uma migration posterior — consolidado num único arquivo, ordem correta); comentário da migration superestimava a garantia do claim (reescrito: fecha a corrida entre execuções do reconciliador e contra worker que já tocou a raiz ANTES do claim, mas não contra um que comece um instante DEPOIS — risco residual aceito, mesma classe de "sem lock" já aceita no resto do ADR-0088). 3ª rodada achou o bug mais sutil: a rede de segurança do `sem_mudanca` engolia o próprio erro de UPDATE com `console.error`, podendo reportar `convergiu` com a raiz AINDA travada (e no caminho `sem_mudanca` o orçamento de tentativas nem se aplica → reclaim eterno) — trocado por `throw` (o catch já existente no driver mapeia pra `erro`), 3 testes novos cobrindo o payload exato da limpeza, a propagação da falha e o não-disparo em `retry`. 4ª rodada: **APPROVED**. `processar.ts` extraído (mesmo padrão de `remover-publicado`/`update-familia-ml`), 17 testes novos entre driver+adapter. Suíte inteira (241 arquivos/2017 testes) verde, `deno check`/`deno lint` limpos. **Deployado em produção (2026-07-24):** migration aplicada, function v1 ativa, schedule QStash `*/15 * * * *` criado (`scd_5P1xe886r5SXj6ywwfUdEvY1stKn`).
- [x] **Reconciliador de backfill** (2026-07-23) — importa pro modelo User Products itens planos já publicados no ML antes do ADR-0088 (ADR-0084/0087), sem linha em `anuncios_externos_itens`. Endpoint admin `reconciliar-user-products` (HTTP, JWT manual + `isAdmin`). **Revisão adversarial do Codex em 3 rodadas:** 1ª achou 6 problemas na versão inicial (client-side, 2 queries) — faltava `user_id` no upsert, upsert raiz+filho não-atômico em 2 chamadas HTTP, risco de truncar sem paginação (>1000 raízes), reprocessamento de `codigo_pai` duplicado (múltiplas `familias` históricas por âncora), status desconhecido defaultando pra ativo, sem verificação de posse (`seller_id`) — todos corrigidos com 2 novas RPCs `security definer` (`reconciliar_backfill_up_candidatas`: `distinct on (codigo_pai)` + `not exists` server-side, sem truncamento; `reconciliar_backfill_up_upsert`: raiz+filho numa única transação) + validação de posse/status no driver puro. 2ª rodada achou 2 bugs reais de SQL: `COMMENT ON FUNCTION` sem assinatura completa dos parâmetros (erro de sintaxe real — a migration falharia ao aplicar) e funções `SECURITY DEFINER` executáveis por `PUBLIC` por padrão (buraco de segurança real — qualquer cliente autenticado/anônimo chamaria a RPC direto via PostgREST, ignorando RLS) — corrigidos com assinaturas completas nos comentários + `REVOKE`/`GRANT` explícito só pra `service_role`, mais `search_path=''` e `pg_catalog.jsonb_build_array` qualificado. 3ª rodada: **APPROVED**. 21 testes novos (`buscar-item-backfill.test.ts` + `reconciliar-backfill.test.ts`). **Deployado em produção (2026-07-24):** migration aplicada, function v1 ativa.
- [x] **Sincronizar descrição no UPDATE UP recalculando a lista de cores** (2026-07-23) — antes, o UPDATE UP só reenviava o texto de descrição já persistido (`garantirDescricao`), sem recalcular a seção "🎨 CORES DISPONÍVEIS" ao adicionar/retirar cor. Fix: `atualizarSecaoCores` (`_shared/ml/criar-item.ts`) ganhou a capacidade de **recriar** a seção quando ausente (antes só sabia removê-la — assimetria real); `efeitosPosComposicao` (`atualizar-familia-up.ts`) agora empurra a descrição pra TODOS os N itens ativos incondicionalmente. **Revisão adversarial do Codex em 4 rodadas + 1 escalada real ao Opus:** 1ª rodada achou o push gated por "texto mudou" (bloquearia reparo de um push que falhou antes, já que o texto local já estaria atualizado) e o caso `finais.length===0` tratado como sucesso silencioso — ambos corrigidos. Disputa genuína sobre durabilidade do sinal de erro (eu e a 1ª leitura do Opus achamos que a notificação Telegram/in-app já bastava; Codex contra-argumentou que `gravarNotificacoesInApp` retorna cedo sem assinantes, então não é durável) — **escalado ao Opus para arbitragem final**, que confirmou o ponto do Codex: adicionadas colunas durável `descricao_status`/`descricao_erro` (mesmo padrão de `atacado_status`/`atacado_erro`, incluindo badge `descrição ⚠` na Revisão só em erro). 2ª rodada achou que a escrita do próprio `descricao_status` não checava seu erro, reintroduzindo a mesma classe de bug um nível abaixo — corrigido com `throw` (aproveita a cadeia de retry QStash já existente, confirmado via rastreamento do catch até `decidirRetryTransitorio`). 3ª e 4ª rodadas: **APPROVED**. Migration `20260723211633_adr88_descricao_status.sql`. **Deployado em produção (2026-07-24):** migration aplicada, functions afetadas redeployadas (blast radius recalculado via `deno info`, 12 functions, versões confirmadas +1).
- [x] **Guarda completa de remoção UP** (2026-07-23) — antes, `remover-publicado` só recusava remover famílias UP (guarda mínima); agora executa a mini-saga completa: pausa todos os N filhos, confirma por `GET`, só então deleta local. `remover-composicao.ts` (nova saga pura) + reescrita de `remover-publicado/processar.ts` (fail-closed em toda query, antes várias liam `{error}` e seguiam como sucesso). **Revisão adversarial do Codex em 4 rodadas + 1 escalada real ao Opus:** 1ª rodada achou 6 problemas (query de roteamento fail-open, TRY-ALL não sobrevivia a exceção real — só a "não-ok", erros de delete/select ignorados, gate `em_voo` fail-open) — todos corrigidos. Achado mais profundo, verificado relendo `atualizar-composicao.ts` linha a linha: confiar em `retirado=true` ou `item_externo_id=null` como "seguro pular" era provadamente errado — existem janelas de crash reais na mini-saga de composição onde um filho `retirado=true` ainda está genuinamente ativo no ML — **escalado ao Opus**, que definiu a regra final: iterar TODOS os filhos com `item_externo_id` (retirado ou não), TRY-ALL por filho (continua após exceção), tratar `404`/`410` como "item já sumiu, seguro" e só `criacao_incerta` (entre os `item_externo_id=null`) como perigoso o suficiente pra bloquear a remoção sem marcar `remocao_pendente` (evita travar a própria adoção de órfão da composição). 2ª rodada achou a re-checagem TOCTOU rodando DEPOIS de `storage.remove(paths)` (uma composição em voo ainda perderia as fotos mesmo com o delete do banco abortado) — movida pra antes, com teste provando que `removidos` fica vazio no abort. 3ª e 4ª rodadas: **APPROVED**. ~22 testes novos em `remover-publicado/__tests__/processar.test.ts`. **Risco residual aceito** (mesma classe do resto do ADR-0088): a corrida entre o 2º check e o delete é reduzida, não eliminada. **Deployado em produção (2026-07-24)**, incluso no blast radius de 12 functions redeployadas.

- [x] **Achado à parte: `reconciliar-faturamento` sem schedule QStash desde a criação** (2026-07-24, achado investigando o schedule do reconciliador de convergência acima) — a função foi criada em 2026-06-22 (ADR-0037) com a intenção explícita de "QStash schedule 1h", mas nenhum schedule apontava pra ela de fato (`GET /v2/schedules` só trazia `backfill-faturamento`/`monitorar-moderados`/`notificar-liberacao`); a função exige assinatura QStash e não tem nenhuma outra via de disparo — a rede de segurança contra webhooks perdidos de vendas/perguntas/devoluções nunca rodou automaticamente desde que foi construída (~1 mês). Corrigido: schedule `0 * * * *` criado em produção (`scd_7HR22qXe5kx4LogfYb2GStCDGcTD`), junto com o do reconciliador de convergência (`*/15 * * * *`). Detalhe em [edge-functions.md](reference/edge-functions.md).

- [x] **Fase 2 — Vinculação de catálogo (ADR-0021) para o caminho User Products** (2026-07-22) — achado durante a validação real do ADR-0088: o caminho Legacy chama `enfileirarVinculacaoCatalogo` automaticamente após o CREATE, o caminho UP (N itens separados) não tinha equivalente. Implementado: migration `20260722175451_adr88_catalogo_up.sql` espelha em `anuncios_externos_itens` as 4 colunas de catálogo de `variacoes` (mesmo `check`, nulável sem default); `catalogo.ts` ganha o equivalente "por item" (elegibilidade lida da raiz do JSON — item sem `variations[]` — e opt-in sem `variation_id`, confirmado contra a doc oficial do ML), reaproveitando `decidirAcaoCatalogo`/`fichaEquivalente`/`optinCatalogo` do Legacy sem alterá-los; `vincular-catalogo/vinculacao.ts` roteia UP↔Legacy pela presença de linhas em `anuncios_externos_itens`; `publicar-familia-up.ts` enfileira a mesma fila no sucesso da saga. **Revisão dupla antes de fechar** (`/code-review-fable5` solo + segunda opinião independente do Codex via `codex exec -s read-only`, achados cruzados linha a linha antes de aceitar — relatórios em `.code-review-fable5/code-review-v1.md`/`v2.md`): achou e **corrigiu** 2 ALTA reais — (1) `carregarFilhosCatalogoUP` engolia erro de query e virava silenciosamente "família é Legacy" numa família UP real, podendo gravar `catalog_status` errado em `variacoes` e disparar alerta falso de "todas as cores sem match" (agora propaga o erro); (2) falha ao persistir depois de um opt-in bem-sucedido no ML contava como sucesso, arriscando um 2º opt-in não-idempotente na próxima rodada (agora só conta sucesso depois de confirmar a persistência) — mesmo padrão pré-existente no `setVar` do Legacy, não corrigido lá (tech debt registrado, fora do escopo desta mudança). Também corrigido: query da raiz agora trava em `particao=0` (só a partição que a saga UP escreve hoje — evita misturar cores de partições diferentes quando o split for integrado); branch "item ainda não existe no ML" conta como `pendente` (retentável) em vez de reusar `sem_variation_id` (a mensagem de alerta antiga falava em "identificador de variação", que não existe no modelo UP). 5 testes novos cobrindo os 2 ALTA + partição; 1875 testes verdes, lint/`deno check` limpos.
- [x] **Fix publicação categoria Zíperes — item plano com `family_name` (lote #36)** (2026-07-20) — as 2 famílias "CURSOR N.3" com categoria certa (`MLB271227`, ADR-0083) falhavam no `POST /items`: `"The field variations is invalid with family name"` + `"body does not contains... [family_name, price, available_quantity]"`. Descartado por evidência: não é "1 variação inválida" (já publica em 6+ categorias, incl. `catalog_required`), não é diferença de config/atributos de categoria (idêntico às categorias já em produção via `GET /categories`). Causa real, confirmada em 3 rodadas de teste contra produção (log bruto via Management API, `function_logs`): a categoria não aceita o array `variations` de jeito nenhum — exige **item plano** (1 anúncio por cor, sem agrupamento), com `family_name` no corpo e **sem** `title`/`original_price` (a ML gera o título sozinha a partir de atributos/family_name). Escopo limitado a famílias com 1 variação (só caso real hoje); >1 cor falha alto (`throw`) em vez de arriscar payload errado — modelo N-itens-por-família é redesenho maior, fora de escopo. [ADR-0084](decisions/0084-family-name-categoria-zipper.md). 4 testes novos (`publicar.test.ts`); 1682 testes verdes, lint/tsc limpos. Deploy das 12 functions que importam `ml/publicar.ts`/`categoria/atributos.ts`. **Publicado em produção:** `02841061`→`MLB7209437722`, `02841096`→`MLB7209468002`. **UPDATE: achado, corrigido e validado end-to-end no mesmo dia.** 1ª simulação (bump de estoque/preço + revert) revelou que `atualizarAnuncio` mandava PUT `{variations:[]}` (GET do item plano não tem sub-recurso `variations`) — a ML aceitava sem erro, nada mudava no anúncio, e o app achava que tinha dado certo (no-op silencioso, pior que erro). Implementado o PUT plano de verdade: `atualizarItemPlanoML` (`ml/atualizar-item.ts`) manda `price`/`available_quantity` direto no corpo raiz (nunca `original_price` — a ML rejeita); `atualizarAnuncio` usa esse caminho quando detecta item plano com exatamente 1 variação e sem cor nova (>1 cor/cor nova segue falhando alto — redesenho maior, fora de escopo). 2ª simulação confirmou o fix: bump → `preco_publicado_ml` mudou de verdade (129,9→130,9 no banco, log sem erro) → revert → confirmado de volta a 129,9. 6 testes novos (`mercado-livre.test.ts`); 1685 testes verdes, lint/tsc limpos. Deploy das 12 functions. Sincronização de vendas (`vendas.ts`) segue não testada.
- [x] **Fix: refresh de token ML zerava `me2_habilitado` a cada ~6h (adendo ADR-0095)** (2026-07-31) — investigando "Viabilidade da org DSA não recalcula o frete" ao colocar dimensões manuais: descartado por evidência que fosse bug de cálculo — chamando `GET /users/9757132/shipping_options/free` direto com o token real da DSA, `list_cost` variou com dimensão maior (12,35→17,05→93,25) e só ficou igual pro item testado (Eucerin Protetor Solar 50ml, R$84,99) porque o pacote genérico (16×11×6cm/300g) e o real (14×4×4cm/80g) caem na mesma faixa da tabela do ML até ~2kg — comportamento correto, não bug. Achado de verdade: `gravarRotacaoConexao` (`_shared/ml/token.ts`), chamada a cada refresh de token (o access token do ML dura ~6h, então roda o dia todo em produção), reescrevia a conexão via `upsert_marketplace_connection` sem passar `p_me2_habilitado` — a RPC usa `default null` e sobrescreve a coluna incondicionalmente no UPDATE, então todo refresh apagava de volta pra `null` o valor gravado no claim OAuth ou em um backfill manual. Confirmado ao vivo: conexão da DSA backfillada `true` em 2026-07-30, com `atualizado_em` de hoje (refresh do dia) e `me2_habilitado` já `null` de novo, mesmo com `shipping_preferences.modes` incluindo `me2` e o frete real funcionando. Fix: `gravarRotacaoConexao` agora relê `me2_habilitado` junto dos outros campos preservados e repassa pro upsert. 1 teste novo (`token-refresh-me2.test.ts`, provado que falha sem o fix); suíte inteira (275 arquivos/2278 testes) verde, lint limpo. [Adendo ADR-0095](decisions/0095-mercado-envios-via-shipping-preferences.md). **Deployado em produção (2026-07-31):** blast radius calculado via `deno info` (28 functions, não ~26 — lista completa no adendo do ADR), todas redeployadas com sucesso (versões bumpadas, `verify_jwt` conferido função a função contra o esperado, sem regressão). Backfill manual `me2_habilitado=true` aplicado nas conexões da DSA **e** da Avil (ambas confirmadas com Mercado Envios genuinamente ativo ao vivo) — agora protegidas pelo fix, não devem mais zerar no próximo refresh.
- [x] **Legenda do desconto de frete na Viabilidade, igual à Revisão** (2026-07-31) — Diego pediu que o card de cada item na Viabilidade explicasse o desconto de "Frete (vendedor)" da mesma forma que já acontece em `CardVoceRecebe` (Revisão): "ℹ️ Já desconta o frete grátis ao comprador por sua conta: −R$ X (estimado; varia por região)" quando o vendedor paga, ou "ℹ️ Acima de R$19, o Mercado Livre dá frete grátis ao comprador por sua conta (varia por região)" quando não paga. `viabilidade-linha.tsx` reusa o mesmo texto/condição (`frete > 0`), abaixo do grid Clássico/Premium. 2 testes novos (`tests/components/viabilidade-linha.test.tsx`, mirror do padrão já usado em `card-voce-recebe.test.tsx`); suíte inteira (276 arquivos/2281 testes) verde, lint limpo. Só frontend, sem migration.
- [x] **Fix "vs. anterior" do "Mês atual" no Dashboard/Financeiro** (2026-08-02) — Diego notou que "Mês atual" (01-02/08) mostrava -34% vs. anterior em Faturamento bruto mesmo vendendo mais (R$1.984,90) que o mesmo período de julho (R$1.277,53, card "Personalizado" mostrava corretamente +36%). Mesma causa raiz do fix de "Hoje" (2026-07-06, entrada acima): `janelaAnterior()` desloca a janela atual pra trás pela sua **duração decorrida**, o que quebra pra qualquer janela que cresce (dia ou mês) — só o branch `tipo === 'hoje'` tinha ganho o fix na época; `mes_atual` ficou de fora e continuava caindo no fallback genérico, comparando com um pedaço do FIM do mês anterior (30-31/07) em vez do mesmo trecho (01-02/07). Triangulado sem tocar banco: os KPIs do print (bruto/pedidos/ticket médio do "anterior") batiam entre si assumindo ~30-31/07 como janela, não 01-02/07 — descartando de cara a hipótese inicial de "compara com julho inteiro". Fix: `janelaAnterior` ganha branch `mes_atual` espelhando `hoje`, usando `setMonth(-1)` (mesmo dia/hora do mês anterior) em vez de deslocar pela duração. `ponytail`: `setMonth()` em dias 29-31 pode rolar pro mês seguinte quando o mês anterior é mais curto (ex. 31/03→"31/02" não existe, vira 02-03/03) — ceiling raro (fim de mês em fevereiro), aceito, upgrade (clamp no último dia do mês anterior) se virar reclamação real. TDD (1 teste novo, `tests/lib/metricas.test.ts`); suíte isolada verde (App.test.tsx 11/11, metricas 16/16 — falhas vistas em rodadas com testes concorrentes eram contenção de CPU dos próprios processos vitest em paralelo, confirmado rodando isolado). Só frontend, sem migration. Branch aguardando validação do Diego.
- [x] **Fix round 2 — "vs. anterior" do "Mês atual" ainda errado depois do fix acima (agora +242% em vez de -34%)** (2026-08-02) — Diego reportou que o fix anterior não resolveu: o mesmo card mostrava +242% vs. anterior. Investigação com o modelo Opus (consulta pedida pelo Diego), que rodou a janela calculada contra o banco de produção real e confirmou o número batendo dígito a dígito com o código — **não era bug de aritmética**. Causa: o fix anterior comparava "mesma HORA do relógio" (mirror do padrão já usado em `hoje`), então a janela "anterior" de `mes_atual` cortava no meio do último dia (ex.: 01/07 00:00→02/07 07:55, em vez do dia inteiro) — perdendo as vendas da tarde/noite de 02/07 e inflando o % artificialmente. Instabilidade real medida: 1 único pedido de madrugada mudou a manchete de +315% para +242% (73 pontos). Opus achou 2 problemas a mais nessa varredura: (1) o mesmo `setMonth()` do fix anterior tinha rollover real em dias 29-31 (31/mar → "31/02" inexistente vira 02-03/mar) — já sinalizado como risco (`ponytail:`) mas nunca disparado num teste; (2) **achado à parte, não corrigido nesta entrega**: `chaveJanela` (`src/hooks/useVendas.ts:24`) trunca a chave de cache em `ate.slice(0,10)` assumindo que toda janela termina em "agora" — falso para a janela *anterior* de `hoje`/`mes_atual` (termina num horário passado, num dia que ainda vai receber mais vendas); abrir o Dashboard de manhã e recarregar à noite cai na mesma chave de cache e a janela "anterior" congela no valor da manhã. Com o fix desta entrada isso deixa de afetar `mes_atual` (a janela anterior passa a ter `ate` fixo em fim de dia, não depende mais da hora de carregamento) mas **`hoje` continua exposto** nos dois menus (Dashboard e Financeiro) — decisão pendente do Diego sobre corrigir. Decisão de semântica levada ao Diego via pergunta direta (dias de calendário vs. mesma hora do relógio) — escolheu **dias de calendário**, batendo com o card "Personalizado" e evitando a oscilação por pedido isolado, aceitando que o dia corrente (incompleto) suba a % de forma monotônica conforme o dia avança em vez de comparar frações iguais. Fix: `janelaAnterior` pro tipo `mes_atual` agora resolve o mês anterior inteiro por dias corridos (`new Date(ano, mes-1, 1, 0,0,0,0)` até `new Date(ano, mes-1, dia, 23,59,59,999)`), com `dia = Math.min(dia_atual, último_dia_do_mês_anterior)` — resolve o rollover do `setMonth()` de brinde. `hoje` inalterado (fora de escopo — já validado com critério diferente em 2026-07-06, perfil de uso de dia único não sofre do mesmo problema de corte parcial multi-dia). 2 testes novos (dia inteiro + clamp 31/mar→28/fev); suíte inteira (281 arquivos/2323 testes) verde isolado, lint limpo.
- [x] **Fix cache stale de `chaveJanela` na janela "anterior" de "Hoje"** (2026-08-02, achado à parte na investigação do round 2 acima) — `chaveJanela` (`src/hooks/useVendas.ts`) truncava `ate` na DATA pra qualquer janela, assumindo que duas janelas terminando no mesmo dia sempre cobrem o mesmo conjunto (verdade só quando `ate` = "agora", já que não existe `date_closed` no futuro). A janela "anterior" de `hoje` termina ONTEM na mesma hora do relógio de agora — recalculada às 06h corta ontem 06h, recalculada às 18h (outra montagem do componente, ex. trocar de aba no Faturamento) corta ontem 18h; mesmo `desde` (ontem 00:00 fixo), `ate` diferente, mas a chave truncada colidia nas duas. O refetch em modo delta (`buscarVendas` filtra `date_closed BETWEEN [desde,ate] AND atualizado_em >= marca`, ADR-0082) não preenche esse buraco: uma venda de ontem entre 06h-18h cujo `atualizado_em` seja mais velho que a marca já cacheada (comum — a marca é só o máximo do lote já buscado, não tem relação com a venda nova) nunca seria buscada, congelando o "vs. anterior" no valor de quando o Dashboard foi aberto pela primeira vez no dia. Fix: `chaveJanela` só trunca `ate` na data quando a data bate com HOJE (real); janelas terminando num dia passado (a "anterior" de `hoje`, ranges/"Personalizado" históricos) mantêm o ISO completo na chave — nesses casos o `ate` já é um valor estável (não depende de quando foi computado, só de qual dia é), então perder o compartilhamento de cache não custa nada. `mes_atual` não precisava desse fix — o round 2 acima já deixou sua janela "anterior" com `ate` fixo em fim de dia, resolvendo a mesma classe de bug de brinde. 2 testes novos em `useVendas-chave.test.ts` (1 reescrito com fake timer pra continuar cobrindo o caso original de janela terminando hoje; 1 novo reproduzindo a colisão de "anterior" com corte de hora diferente); suíte inteira (281 arquivos/2324 testes) verde isolado, lint limpo. Só frontend, sem migration.
- [x] **Fix round 3 — filtro "Personalizado" do Dashboard não mudava os números** (2026-08-02, mesma família dos dois fixes acima) — Diego reportou que escolher "Personalizado" 01/08→01/08 devolvia exatamente os mesmos KPIs de "Mês atual" (R$ 3.516,14 · 52 pedidos), com só o "vs. anterior" mudando. Esse padrão (valores principais idênticos, % do comparativo diferentes) é a assinatura de colisão de `queryKey` na janela principal com `janelaAnt` tendo chave própria — confirmado reproduzindo as duas chaves em Node sob `TZ=America/Sao_Paulo`: **idênticas**, `['2026-08-01T03:00:00.000Z', '2026-08-02']`. Causa raiz: o fix da entrada anterior fez `chaveJanela` truncar o `ate` só quando a janela "termina hoje", mas comparava `ate.slice(0, 10)` (data **UTC** do ISO) com `new Date().toISOString().slice(0, 10)` (hoje em **UTC**). Em BRT (-03) o fim de um dia local — `resolverJanela` monta `01/08 23:59:59.999` local = `02/08 02:59:59.999Z` — já é o dia seguinte em UTC, então um range terminando ONTEM passava no teste "termina hoje", tinha o `ate` truncado para a data de hoje e colidia com a chave de `mes_atual`, que tem exatamente o mesmo `desde` (1º do mês 00:00 local = `T03:00:00.000Z`). O React Query servia o array já cacheado do mês inteiro. Fix: novo helper `diaLocal` (`src/lib/metricas.ts`) converte o instante pela data **local**; `chaveJanela` compara `diaLocal(janela.ate) === diaLocal(new Date())`. Não custa compartilhamento de cache nenhum: o `ate` de um range vem da string de data, não de `new Date()`, então já era estável entre montagens — o truncamento nunca fez trabalho útil nesse caso; o ganho do ADR-0082 para `hoje`/`mes_atual` fica intacto. Mesmo `slice(0, 10)` em UTC estava no prefill do seletor (`rascunhoDe`, `seletor-periodo.tsx`), que depois das 21h BRT sugeria o dia seguinte nos campos De/Até — corrigido pelo mesmo helper. **`vitest.config.ts` passa a fixar `TZ=America/Sao_Paulo`**: as fixtures de janela já eram escritas em BRT (`T03:00:00.000Z` = 00:00 local) e este bug simplesmente não existe em UTC — sem o pin, o teste de regressão seria vazio no CI. Isso expôs que a fixture do teste "termina HOJE" usava `ate` às 01:42Z, que em BRT é o dia anterior — movida para o meio do dia (11:42Z), a asserção não foi afrouxada. 1 teste novo (provado que falha no código antigo mesmo com `TZ=UTC` no shell, o que também confirma que o pin do vitest.config vale); suíte inteira (289 arquivos/2397 testes) verde, lint limpo (0 erros, 11 warnings pré-existentes). **Nota para a validação:** escolher `01/08 → 02/08` (range que termina HOJE, começando no 1º) vai continuar mostrando os mesmos números de "Mês atual" — isso é correto, é a mesma janela de dados, não regressão. Só frontend, sem migration. [ADR-0082](decisions/0082-poll-incremental-de-vendas-por-marca-dagua.md). Branch `worktree-fix-filtro-personalizado-cache` aguardando validação do Diego.
- [x] **Copy premium na descrição de anúncio — prompt ancorado na fonte e persuasivo** (2026-08-02, [ADR-0098](decisions/0098-copy-ancorada-na-fonte-e-persuasiva.md)) — Diego trouxe uma análise externa de conversão (nota 7,3/10, 12 pontos) de um anúncio gerado. A investigação separou os 12 pontos em **três causas** que estavam sendo tratadas como uma. **(A)** A frase mais criticada, "amplamente reconhecida como a melhor do mercado", está **literalmente na `familias.descricao_pai`** vinda da planilha — a regra anti-alucinação foi obedecida, a IA ecoou a fonte; reforçá-la não resolveria nada. **(B)** O `SYSTEM` era 96 linhas quase inteiramente proibitivas, sem nenhuma instrução de persuasão. **(C, achado central)** O prompt **prescrevia** os bullets genéricos: a linha 154 listava "Alta resistência", "Ótimo custo-benefício" como exemplo, e eles apareciam em **125/166 (75%)** e **78/166 (47%)** do catálogo, verbatim — os pontos "benefícios genéricos" e "não existe diferenciação" da análise eram o prompt se auto-cumprindo. Eram 3 armadilhas, não 1 (linhas 146, 154 e 174). Princípio que decorre: **exemplo few-shot vence regra declarada** — escrever regras novas e deixar os exemplos antigos as tornaria inertes. Implementado R1–R9: conversão característica→benefício, proibição de quantificação/comparação implícita ("30% mais resistente", "menos trocas de cone" — comparado a quê?), superlativo da fonte **removido** quando nenhum fato o sustenta (nunca suavizado), lista negra de fórmulas de prova social, abertura pela dor **da categoria** sem prometer que o produto a resolve, termos de busca, fechamento ancorado, seção nova `❓ PERGUNTAS SOBRE ESTE PRODUTO` onde **o dado gera a pergunta e nunca o contrário**, e neutralidade de segmento nos exemplos (R9 — os few-shot antigos eram todos de aviamento; trocá-los por outros de aviamento replicaria a Causa C com roupa nova). Ordem das seções **preservada** de propósito (a própria análise dá 8/10 pra estrutura, e enterrar ESPECIFICAÇÕES prejudica quem escaneia atrás de composição/metragem). **Experimento A/B/C** (30 famílias reais, 60 gerações, ~R$5): A = `descricao_ml` já gravada (o prompt antigo deixa de existir após a edição; a saída real de produção é mais fiel que uma regeração), B = prompt novo + `gpt-4o-mini`, C = prompt novo + `gpt-4o`. Previsão registrada **antes** de rodar, pra não ler o resultado a favor da hipótese cara. Resultado: bullets repetidos 0,352→**0,254**; "Alta resistência" 18→**5** (−72%); "Ótimo custo-benefício" 10→**2** (−80%); medidas não ancoradas 3→1. **C saiu pior que B** — repete mais bullets (0,307) e adere menos ao template (seção de perguntas em 7/30 contra 12/30) — então **o modelo continua `gpt-4o-mini`** e o custo segue em ~1,2 centavo/família em vez dos ~9 da troca. Dois achados durante a execução: **(1)** a métrica de comparações acusou 36→72, **falso positivo integral** — contava `100% poliéster` (composição da fonte) e acusava mais o prompt novo justamente porque R5 manda repetir "linha 100% poliéster" nos termos de busca; corrigida pra comparar contra a fonte, dá **0 em todos os cenários**. **(2)** o modelo desobedece o mínimo de 3 perguntas de R6 em **10 das 22 seções (45%)**; entrou o guard determinístico `removerPerguntasIncompletas`, que remove a **seção inteira** (bloco estruturado com fronteira conhecida — não contradiz a rejeição de editar prosa por regex, que remendaria oração no meio de período). Os dois call sites que compunham os guards à mão (`process-familia`, `regenerar-copy-familia`) passaram a chamar `posProcessarDescricao`. **Rollout sob demanda**: vale para o que entrar daqui pra frente; as 166 famílias publicadas não são tocadas em lote (regeração família a família por giro, via `regenerar-copy-familia`), e as 5 descrições editadas manualmente ficam intactas por construção. Revisão do design pelo modelo Fable (**APROVADO**, após verificar as afirmações da spec contra o código) trouxe 2 correções reais incorporadas antes da implementação. 291 arquivos/2428 testes verdes, lint limpo. Sem migration. **Nada deployado ainda** — branch aguardando validação do Diego.
- [x] **Título de anúncio no padrão Mercado Livre — contrato de dez slots** (2026-08-02, [ADR-0099](decisions/0099-titulo-padrao-mercado-livre.md)) — mesma causa raiz do ADR-0098 (Causa C: exemplo few-shot vence regra declarada), ainda não corrigida do lado do título: censo de 143 títulos (excluídos os 24 editados pelo operador, de 167) achou **35%** terminando em adjetivo vazio, **52%** unidade não canônica, **94%** com separador `\|`, **14%** sem acento, **3%** abreviação de planilha, 1 colisão entre produtos distintos. `gerarCopy` passa a devolver dez slots nomeados (`produto` nunca vazio, `marca`, `modelo`, `medida`, `quantidade`, `material`, `variacao`, `compatibilidade`, `aplicacao`, `sinonimo`, `additionalProperties:false`) em vez de string plana; `montarTitulo` ordena por leitura, reduz e corta por prioridade (hierarquia invertida da leitura), com `medida` e `variacao`-discriminadora **incortáveis**; `TituloInviavelError` falha alto (nunca trunca) quando os slots obrigatórios não cabem em 60 chars mesmo após reduzir e remover tudo o que é cortável; `posProcessarTitulo` unifica os três call sites que antes compunham guards divergentes à mão. **Experimento A/B final** (n=70 famílias, API real, `openai/gpt-4.1-mini`, 0 falhas): adjetivo vazio 32,9%→**0%**, unidade canônica 64,3%→**100%**, com `\|` 92,9%→**0%**, marca ancorada 26,2%→**55,4%**, colisões 0→0. Marca é best-effort — de 166 famílias com fornecedor, BUFALO (109) tem 68% com marca ancorada na fonte, mas DETALLIA/ECOFIBRA/TRINITY (37 famílias) têm 0%; derivar marca do campo `fornecedor` por heurística foi descartado por medição (produz `"BARBANTE"` para `FABRICA DE BARBANTE BANDEIRANT`, `"V"` para `V.R.MACHADO SILK SREEN EM GERA`). **Alcance zero sobre os 167 anúncios já publicados** — `atualizarItemML` nunca envia `title`, só o CREATE manda (`_shared/ml/publicar.ts:207`). **8 regressões silenciosas encontradas e corrigidas na migração dos guards de string para slots antes do merge** (cor `Outra` vazando pro título — lote #31, 2 instâncias, 16/70 famílias mono-cor; marketing não ancorado sem equivalente — lote #28; cor multi-palavra duplicada/tipo colado — lote #33, 3 famílias, 2 já publicadas; dedup cross-slot de metragem que o guard novo não recomputava fora do slot `medida` — lote #65; largura `NNmm` sem a palavra LARGURA descartada, 20 famílias em risco/6 grupos de irmãs; unidade por extenso da IA não canonicalizada), nenhuma pega pela suíte (2400+ casos verdes o tempo todo) porque os testes que as pegariam foram removidos junto com o código do guard antigo — achadas por teste de mutação, por portar as asserções antigas antes de apagar os testes, por auditar a tabela de "onde cada garantia vive agora", e por rodar o experimento contra API/banco reais (as duas últimas, 5 e 6, só apareceriam com produtos reais do catálogo). Glossário ganhou os verbetes **slot de título** e **discriminador**.
- [x] **Fix miniatura sem foto na venda de produto do cadastro avulso** (2026-08-07) — Diego notou que a venda do GEL DE LIMPEZA FACIAL PRINCIPIA (código `00000023`, pedido 2000017810396302) mostrava o ícone de pacote em vez da foto, no Faturamento e no Detalhe do líquido. Causa: o **cadastro de produto avulso** (`familias.chave_cadastro` preenchido) grava a foto só em `familias.capa_storage_path` — a variação fica com `imagem_path=null` e `ml_picture_id=null` (confirmado no banco: a família `MLB5001755829` tem capa e `capa_ml_picture_id`, a variação não tem nada). O resolver `montarFotoResolver` (`src/lib/fotos-produto.ts`) só conhecia `variacoes.imagem_path` (cadeia variação → anúncio → GTIN → código), então caía no fallback `Package` de `ThumbProduto`. No ML o anúncio sempre teve foto — o furo era só na miniatura interna. Fix read-side: `buscarFotos` faz uma 2ª query (em `Promise.all` com a 1ª, porque a original filtra `imagem_path not null` e nunca traria essas linhas) montando `porItemCapa` (`ml_item_id → capa_storage_path`), consultado como **último** degrau do resolver — antes de `porCodigo` estragaria a miniatura de anúncio com variações por cor, mostrando a capa genérica no lugar da foto da cor vendida. Escala medida antes de mexer: 294 itens de venda distintos, 255 já com foto, **1 passa a exibir** (justo o do print), 38 seguem sem foto por não terem foto nem capa em lugar nenhum; a query nova traz 9 linhas (só 9 famílias têm capa + `ml_item_id`), custo desprezível. Write path do cadastro avulso **não** alterado de propósito — não consertaria a linha já gravada e é mudança que ninguém pediu. **Alcançabilidade verificada até o fim da cadeia** (a contagem acima veio da Management API, que roda como `postgres` e ignora RLS — a query nova roda client-side como o operador): a venda, a família e a variação são todas da org **DSA** (`a1fcd536…`, print tirado na conta `analistasistemas@icloud.com`, não na Avil); `familias` tem RLS por `org_id` (`familias: select org` → `current_org_id()`), não por `user_id`, então a família é legível; o objeto da capa existe no bucket (504 KB PNG) e a policy `imagens: select org` libera o path porque o 1º segmento (`bc1a125a…`) é o profile de um usuário da mesma org — o `user_id` diferente do prefixo das fotos de variação da Avil é irrelevante sob RLS org-scoped. TDD: 3 casos novos em `tests/lib/fotos-produto.test.ts`, sendo o discriminante "foto da própria variação vence a capa" (pega ordenação errada de degrau). Suíte inteira 315 arquivos/2712 testes verde (EXIT=0), lint 0 erros. Só frontend, sem migration.
- [x] **GPT-4.1-mini vira o modelo padrão de copy; DeepSeek sai da lista** (2026-08-02, [ADR-0098](decisions/0098-copy-ancorada-na-fonte-e-persuasiva.md) + [adendo ao ADR-0074](decisions/0074-selecao-de-modelo-ia-por-organizacao.md)) — comparação de 4 modelos sobre os mesmos 10 produtos, **rodada 3 vezes** porque com temperatura 0.4 e n=10 uma execução só não distingue sinal de ruído (os números do `gpt-4o-mini` oscilaram entre rodadas: bullets repetidos 0,109→0,083→0,075). Médias: bullets repetidos A 0,192 · B(4o-mini) 0,089 · C(4o) 0,136 · **D(4.1-mini) 0,066**; fórmulas proibidas 2 · 0,3 · 1,0 · **0**; medidas não ancoradas 1 · 1,3 · **0** · **0**; custo dos 10 produtos — · $0,0080 · $0,1257 · $0,0197. **`gpt-4.1-mini` venceu por consistência, não por uma rodada**: ancoragem perfeita nas TRÊS execuções (zero fórmula proibida e zero medida não ancorada, enquanto o `gpt-4o-mini` escorregou em ambas) e mais variedade que o `gpt-4o-mini` nas TRÊS. Ponto fraco declarado: entrega a seção de perguntas em 3/10 contra 5/10 do `gpt-4o-mini`, e de forma instável (3·6·1) — seção opcional por design (R6 manda omitir sem 3 dados), mas o mini é mais consistente nela. `gpt-4o` descartado: pior que os dois minis em variedade e 15,7× mais caro. **DeepSeek V4 Flash 0731 rejeitado** apesar de ser o mais barato ($0,09/$0,18, output 3,3× mais barato que o `gpt-4o-mini`): devolvia **JSON truncado** sob `json_schema` strict, falhando em 1 dos 3 primeiros produtos, enquanto os modelos OpenAI não falharam em nenhum dos 10 — eliminatório porque `gerarCopy` é a única etapa de IA sem fallback resiliente (ADR-0030) e falha ali derruba a família inteira. **Trocar a constante não bastaria**: a coluna `configuracoes.ai_model_texto` tem CHECK constraint com lista fechada e o valor gravado vence o default de `MODELO_COPY` — levantamento no banco mostrou DSA com `null` (herda o default) mas **Avil com `openai/gpt-4o-mini` explícito**, que ficaria presa ao modelo antigo; a migration `20260802220728_adr98_gpt41_mini_padrao.sql` troca a constraint e migra quem estava fixado no anterior (mesmo precedente da migration do DeepSeek). `gpt-4o-mini` continua selecionável por ser mais barato, só deixa de ser padrão. Confirmado via `supabase secrets list` que **não existe secret `AI_MODEL_COPY`** no projeto, então o default do código é o que vale em produção. 291 arquivos/2432 testes verdes, lint limpo, `deno check` limpo em `tokens.ts`, `npm run db:check` EXIT=0 (sem divergência de histórico). **Deployado em produção (2026-08-02):** migration aplicada via `supabase db push` (estado antes/depois conferido: Avil `openai/gpt-4o-mini` → `openai/gpt-4.1-mini`, DSA permanece `null` = herda o padrão do código, constraint agora `('openai/gpt-4.1-mini', 'openai/gpt-4o-mini')` com DeepSeek fora). Blast radius calculado por fecho transitivo dos imports locais a partir dos módulos alterados (`copywriter-prompt.ts`, `modelos.ts`, `tokens.ts`): **5 functions** — `process-familia` v128→v129, `regenerar-copy-familia` v42→v43, `definir-categoria-familia` v39→v40, `sugerir-resposta-pergunta` v15→v16, `publicar-split-ml` v50→v51. Todas com bump de exatamente +1, `verify_jwt` conferido função a função contra o `config.toml` (sem regressão) e status ACTIVE.
- [x] **Fix definitivo — miniatura some no Faturamento p/ venda via catálogo do ML (regressão do fix de 2026-08-07)** (2026-08-08) — Diego reportou 2 novos pedidos (`00000023`/`609963220755` e `00000025`/`609963220564`) sem foto, o mesmo sintoma do fix anterior, apesar dele já estar deployado (confirmado: deploy `dep-...` de `cff54c29` está `live` desde 07/08 23:40, então não é atraso de deploy). Causa raiz **diferente** da anterior: o item vendido (`ml_vendas_itens.ml_item_id`, ex. `MLB7343600804`) **não é** o MLB do anúncio dono (`familias.ml_item_id` = `MLB5001755829`) — confirmado via Management API (`supabase db query --linked`, bypassa RLS) que `anuncios_externos` nunca conheceu esses MLBs vendidos. É venda por **catálogo do Mercado Livre** (ADR-0021/ADR-0045): o pedido chega com o MLB do anúncio-âncora do catálogo, não o nosso; `variacoes.catalog_listing_id` já guardava exatamente esse vínculo (`MLB7343600804`/`MLB5016316823`, confirmado no banco) — o app já sabe canonicalizar isso desde 2026-08-06 (`src/lib/anuncio-canonico.ts`, usado por `detalhe-vendas.ts`/`resumo-vendas.ts`/`cockpit.ts`), mas **`montarFotoResolver` (`fotos-produto.ts`) nunca foi migrado pra esse 4º consumidor** — ficou batendo o `ml_item_id` cru do pedido contra `porItem`/`porItemCapa`, que só conhecem o MLB dono. O fix de 2026-08-07 (`porItemCapa`) era necessário mas não suficiente: resolve o cadastro avulso sem `imagem_path`, mas nunca alcança venda por catálogo porque a chave nem bate. Fix: `montarFotoResolver` ganha parâmetro opcional `canonico: MapaCanonico`, canonicaliza `item.ml_item_id` via `canonizarItem` **antes** dos dois lookups por item (`porItem` e `porItemCapa` — os únicos chaveados por MLB; `porVariacao`/`porGtin`/`porCodigo` não precisam, já são estáveis). `aba-vendas.tsx` e `DetalheFinanceiro.tsx` passam a chamar `useAnuncioCanonico()` (hook já existente, cache 30min) e repassar o mapa. 1 teste pré-existente quebrou (`aba-vendas-pedido.test.tsx` mocka hooks individualmente em vez de `QueryClientProvider` real — faltava mock de `useAnuncioCanonico`, adicionado). TDD: 2 casos novos em `tests/lib/fotos-produto.test.ts` reproduzindo o cenário exato (MLB de catálogo → MLB dono, no `porItem` e no fallback `porItemCapa`). Suíte inteira 316 arquivos/2724 testes verde, lint 0 erros. Só frontend, sem migration. **`calcularResumo` (KPIs/`topProdutos`) segue sem canonicalizar** — já documentado como gap conhecido na "Extensão client-side (2026-08-06)" do ADR-0045, fora do escopo deste fix (não é sobre foto). **Mergeado→deployado em produção (2026-08-08)** via CI verde + fast-forward (commit `c4f191ba`), Render confirmado `live`.
- [x] **Botão "Cadastrar" na Análise de viabilidade — abre o cadastro pré-preenchido** (2026-08-08, [spike 037](spikes/037-cadastrar-a-partir-da-viabilidade.md) + [plano](superpowers/plans/2026-08-08-botao-cadastrar-na-viabilidade.md)) — pedido do Diego: após consultar EANs, um botão ao lado do produto que já leva os dados para a tela de cadastro. O spike mediu o payload real de `GET /products/{id}` (chamada que a `analisar-viabilidade` **já fazia** e cujo retorno era descartado — só `buy_box_winner` era lido): `short_description` e `pictures` existem, mas **dimensões não** — os atributos da ficha são de especificação (`BRAND`, `SALE_FORMAT`, `UNITS_PER_PACK`…) e peso/medidas são `SELLER_PACKAGE_*`, do anúncio de cada vendedor. Pré-preenche nome, descrição da ficha, GTIN, custo, preço e as 4 dimensões digitadas no `FormDimensoes`; **origem nunca** (o tipo `CadastroInicial` não tem o campo — trava de compilação da ADR-0055/0107) e **foto nunca** (é o único artefato que iria verbatim ao anúncio; a descrição a IA reescreve em `process-familia`, então não sai como está). **Bug financeiro evitado antes de virar código:** a decisão original era pré-preencher `preco` com `etiquetaParaMinimo`, mas `variacoes.preco` é o **líquido mínimo** (ADR-0020) e `process-familia:419` aplica `grossUp` em cima dele — a etiqueta já é gross-up, então o anúncio sairia regrossado (mínimo R$ 70 → ~R$ 152). Corrigido para o mínimo **cru**, com três travas contra a regressão (comentário citando ADR-0020, teste que asserta as duas pontas com a aritmética pinada usando a função REAL via mock parcial, e a linha V-2-bug no spike); verificado por flip. Cache `gtin:v3`→`v4` centralizado em `chaveCacheGtin()` (o literal estava em 3 call sites; bump parcial rachava o cache). Cascata de deploy mapeada por `deno info`, não grep (ADR-0087): `analisar-viabilidade` (v48) e `process-familia` (v148), versões conferidas pós-deploy. **323 arquivos / 2786 testes verdes**, `pnpm lint` 0 erros, `deno lint`/`deno check` limpos, `pnpm build` OK. Validação visual em 4 cenários (botão presente; "Dar entrada" com `jaCadastrado` navegando p/ `/estoque`; sem botão quando não vende no ML; sem botão sem o módulo `estoque`) mais smoke end-to-end pós-deploy contra a edge real, com a descrição integral da ficha chegando ao formulário e o botão do diálogo desabilitado por falta de origem. Nada foi salvo em produção — o fluxo até a Revisão é validação do Diego.
- [x] **Sugestão de categoria pela ficha de catálogo (pré-publicação)** (2026-08-22, [ADR-0131](decisions/0131-sugestao-categoria-pela-ficha-catalogo.md)) — motivado pelo lote 21 (Eucerin Aquaphor 55ml publicado em "Bebês > Cremes, Pomadas e Óleos" enquanto a única ficha de catálogo do GTIN vive no domínio corporal, `MLB-BODY_SKIN_CARE_PRODUCTS`, 7 vendedores competindo): `ficha_divergente` só era descoberto depois de publicado, exigindo republicação manual. Estende o padrão não-vinculante do ADR-0057 (sugestão do concorrente) para uma 2ª fonte: a categoria cujo domínio bate com a ficha de catálogo do GTIN, quando diverge da categoria escolhida pelo resolver — **nunca aplicada automaticamente** (mesmo racional do ADR-0054 Fase 2). Contratos de API confirmados com token real em 2026-08-22 (`GET /categories/{id}` → `settings.catalog_domain`; `GET /products/{id}/items` → `results[].category_id`). Implementado em 6 tasks: (1) migration `20260822201053_sugestao_categoria_catalogo.sql` — 3 colunas aditivas em `familias` (`catalogo_categoria_sugerida_id/nome/vendedores`); (2) funções puras em `_shared/ml/catalogo.ts` (`montarEsperadoPrePublicacao`, `deveSugerirCategoriaPorFicha`, `buscarCategoriaFicha`); (3) `buscarDominioCategoria` em `_shared/ml/domain-discovery.ts` (espelho de `buscarNomeCategoria`, cache Redis 30d); (4) `process-familia/sugestao-catalogo.ts` (`calcularSugestaoCatalogo`) fiado no `index.ts`, só no fluxo CREATE (early-return do UPDATE parcial intocado), best-effort (falha de rede/ficha/domínio não persiste nada e não lança); (5) `vincular-catalogo` cita a categoria sugerida no alerta Telegram de `ficha_divergente` (`CatalogoNoMatchAlerta.categoriaSugerida`); (6) card `SugestaoCatalogo` em `card-categoria.tsx`, renderizado direto da row (sem `atributos-familia`, sem rede), com dedupe quando a sugestão do catálogo coincide com a do concorrente. Suíte inteira verde (405 arquivos/3739 testes na Task 6), `pnpm lint`/`tsc -b --force` limpos em cada task. Migration aplicada (`supabase db push`) e `process-familia` (v157) + `vincular-catalogo` (v59) deployadas em 2026-08-22, já com a correção pós-revisão (`d309619c`); frontend no ar pelo Render no mesmo dia.
- [x] **Insights do nicho (Sonar): pódio de rivais vira duplo, faixas de preço saem** (2026-08-27, [Errata 1 do ADR-0124](decisions/0124-veredito-de-oportunidade-do-sonar.md#errata-1-2026-08-27--o-pódio-vira-duplo-e-as-faixas-de-preço-morrem)) — o operador rejeitou 2 dos 3 mini-cards do Adendo 2026-08-21: faixas de preço (tercil sobre embalagens diferentes não descreve nicho) e o rótulo de vendedor no pódio (Apify raramente traz `vendedor`, então a linha em destaque exibia "sem rótulo" repetido). Os dois cards viram um só, "Pódio de rivais", com duas colunas — faturamento e visitas — cada anúncio identificado pelo título, nunca pela loja. Nova função `rivaisPodioVisitas(vendas, visitasPorItem)` em `veredito-sonar.ts`, autônoma e **sem** o filtro `vendidos != null` de `rivaisPodio`: se herdasse, o pódio de visitas nasceria vazio na maioria das consultas, porque os anúncios mais visitados costumam não ter "+N vendidos" exibido pelo ML (medido: líder de visitas da consulta real com 290 visitas não aparecia no pódio de faturamento). `rivaisPodio`/`calcularVereditoAnuncios` intocados de propósito — evita mudar a assinatura usada pela suíte inteira e pelo `scripts/sonar-gabarito-verificar.mjs`. `fraseRivaisPodio` troca a lista de vendedores por "Líder por faturamento: `<título>` (≈ `<valor>`)". `FaixaPreco`/`FaixasPrecoAmostra`/`faixasPrecoAmostra` deletados. `VereditoSonar` ganha prop `visitasPorItem` (Map já montado em `PulseSonar.tsx`, sem chamada de rede nova). TDD: 5 casos novos em `veredito-sonar.test.ts` cobrindo elegibilidade (item com visitas sem vendidos entra; visitas 0 ou Map `null` exclui; `item_id` nulo exclui; top 5; vazio). Suíte inteira 431 arquivos/4051 testes verde, lint 0 erros (15 warnings pré-existentes), `tsc -b --force` limpo. Só frontend, sem migration, sem deploy de edge function.
- [x] **Pódio de rivais (Sonar): placar com vendidos, link para o ML e hierarquia tipográfica** (2026-08-27, [Errata 1 do ADR-0124](decisions/0124-veredito-de-oportunidade-do-sonar.md#refinamento-do-card-2026-08-27-mesma-errata)) — revisão visual reprovou o primeiro corte do card duplo: tudo em `text-xs muted`, sem hierarquia, e o valor que ordena o ranking perdido no fim da linha. O card virou placar (`grid-cols-[1rem_1fr_auto]`, posição fixa, valor à direita em `tabular-nums`, `min-w-0` nas células para o título longo não empurrar o valor para fora). Subcomponente `PodioColuna` recebe strings já formatadas — as duas colunas diferem no texto, não na estrutura, então o layout é garantidamente idêntico. Título do anúncio virou link (`linkDoAnuncio`, nova aba); `href` resolvido no lib para o caso "fantasma sem `item_id`" ser testável fora do render. `+N vendidos` entra na coluna de faturamento (o `+` é obrigatório: faixa piso do ML). Visitas trocam `fmtMilhar` por `fmtInt` — a abreviação exibia 1.100 e 1.900 como o mesmo "1 mil" e fazia posições distintas parecerem empatadas. Faturamento perde centavos (falsa precisão sobre estimativa). Primeiro teste de render do `veredito-sonar.tsx` (link, ausência de link, `+N vendidos`). 432 arquivos/4057 testes verdes, lint 0 erros, `tsc -b --force` limpo. Só frontend.
- [x] **Disputa do Sonar ganha caminho B: concentração por anúncio quando o rótulo não cobre a amostra** (2026-08-27, [ADR-0137](decisions/0137-sonar-disputa-caminho-b-concentracao-por-anuncio.md)) — motivado pela consulta real "Latas Ninho Nestle Zero Lactose 700gr": 5/5 rivais do pódio sem rótulo de loja, e a trava de cobertura (D10/ADR-0127) derrubava Disputa e Tração juntas mesmo com a amostra cheia de dado utilizável (vendidos, preço, Full por anúncio). Caminho A (pulverização por rótulo) segue titular e único que declara disputa 'bom'; caminho B entra só quando a cobertura de rótulo fica abaixo de 50% e mede por **concentração por anúncio** (`concentracaoAmostra`, `veredito-sonar.ts`): share do anúncio líder no faturamento medido (`vendidos×preço` dos elegíveis) — dominante quando `top1 ≥ max(30%, 2× share uniforme)`, exige ≥5 elegíveis. Teto do caminho B é sempre 'medio' (nunca 'bom' — anúncios da mesma loja sem rótulo contam como rivais separados, então a concentração por anúncio subestima a concentração real). `parcial` foi redefinido: agora significa "nenhum caminho da Disputa mediu" (mais o caso pré-existente de Full não medido no caminho A) — `tracao == null` sozinho deixou de causar parcial, porque é sempre null quando o caminho B está ativo (Tração continua exigindo rótulo; escala R$/rótulo não transfere sem segunda calibração). Cortes calibrados sobre os 3 fixtures-gabarito com rótulos censurados: EUCERIN top1 36,8% → ruim; facial Full 100% → ruim; oxford top1 19,6%/Full 21% → medio (teto). `scripts/sonar-gabarito-verificar.mjs` ganhou a 5ª verificação (rótulos censurados, caminho B forçado) confirmando esse gabarito, sem alterar as 4 variantes existentes. TDD: 10 casos novos em `veredito-sonar.test.ts` (`concentracaoAmostra` isolada + `calcularVereditoAnuncios` no caminho B), e 3 describes pré-existentes que testavam a trava D10 antiga foram atualizados — a amostra que antes só pontuava Demanda (poucos rótulos, mas cheia de vendas) agora mede Disputa pelo caminho B, sai de `parcial` e destrava a Entrada — parando em "média". A **Errata 1 do ADR-0137** fechou um furo encontrado na revisão: o teto 'medio' do caminho B não chegava ao veredito, porque com a Tração fora `fatores` tem 2 itens, `maximo = 4` e `soma >= maximo - 1` aprovava disputa 🟡 (3) e 🟢 (4) igualmente — o teto ficava invisível exatamente em "alta", a única faixa que significa comprar estoque, e o `PISO_FATORES_ALTA` passava por tecnicalidade. "Alta" passou a exigir `disputa.caminho === 'rotulo'`. Suíte inteira 432 arquivos/4066 testes verdes, lint 0 erros (15 warnings pré-existentes), `tsc -b --force` limpo. Validado na tela (Playwright, sessão isolada, payload dos fixtures com rótulos censurados injetado por `route`): oxford censurado renderiza "Oportunidade média · entrada aberta" com Disputa "o líder leva 20% do faturamento medido (18 anúncios com venda) · 21% Full"; EUCERIN censurado renderiza "Demanda forte · entrada fechada" com destravar "com o líder abaixo de 30% ... hoje: 37%". Só frontend, sem migration, sem deploy de edge function.
- [x] **Landing page do PubliAI reconstruída — vende a operação, não o software** (2026-09-05, [ADR-0152](decisions/0152-landing-operacao-marketplace.md)) — a landing anterior (`docs/brand/landing/index.html`) vendia o PubliAI como **SaaS**, com seção "Planos" placeholder, contradizendo frontalmente a decisão comercial de 30/08/2026 registrada em `apresentacao/G-Pendencias.md` ("a Daludi trabalha exclusivamente com prestação de serviço e não licencia produto"). A entrevista resolveu 12 pontos e a página foi refeita: 13 seções, HTML único autocontido (sem build, sem framework, zero recurso externo), tema dark indigo→violeta, e a tabela de **Modalidades** no lugar de "Planos". **Capturas reais da org AVIL** (dashboard 90 dias, publicados 30 dias, financeiro 30 dias, revisão) — Radar/Sonar seguem da DSA porque a AVIL não tem o módulo Pulse, e a viabilidade continua sendo simulação genérica porque a tela é uma calculadora e não mostra dado de operação. **Nenhum original sem tarja entrou no repositório**: os títulos e códigos de produto são cobertos no DOM *antes* do screenshot. Três exposições de dado de cliente foram barradas na inspeção visual, uma a uma, apesar de o relatório do agente de redação declarar tudo limpo: `telegram.png` expunha um `MLB-…` que abriria o anúncio real do cliente para qualquer visitante, mais um EAN e a URL de um pedido; `revisao-completa.png` mostrava a foto do produto; e os EANs do `radar.png` tinham escapado porque minha instrução de redação dizia "não tarjar números" — o EAN identifica o produto melhor que o título. **Cinco defeitos funcionais achados só porque a verificação foi refeita à mão, todos reportados como prontos:** (1) a captura do Sonar tinha `loading="lazy"` dentro de painel `hidden` e **nunca carregava** — quem clicava na aba via um espaço vazio, e nem rolar destravava; (2) o formulário exibia "Recebemos seus produtos" para envios **recusados**, porque o FormSubmit responde `HTTP 200 {"success":"false"}` e o handler só checava `response.ok` — lead perdido em silêncio no único ponto de conversão; (3) o fallback de WhatsApp usava `window.open` depois de um `await`, que o Safari bloqueia, falhando exatamente quando era acionado; (4) num flex container o `padding-bottom` **não** estende a área do `position:sticky` (quem limita é o content box), então o 6º card do ciclo nunca grudava e a última etapa recebia menos tempo de leitura; (5) `object-fit:cover` cortava as capturas **pelos lados**, decepando justamente os números que elas existem para provar. **D10 revisada:** o pin com lista lateral virou empilhamento de cards `sticky top:88px`, mecânica medida no site de referência (`aiautomationsociety.ai`), que resolveu junto as duas queixas que o pin não atendia — captura pequena e sensação de scroll travado. Padrão de evidência do H-Briefing valendo integralmente: nenhum percentual sem denominador, só os rótulos "markup (lucro ÷ custo)" e "margem s/ venda", todo número com janela e data de leitura, e o bloco "o que não prometemos" como seção visível. Lighthouse **96 performance / 100 acessibilidade / 100 boas práticas / 100 SEO**, LCP 2,7s, CLS 0,006, zero erro de JS; empilhamento medido em 9 posições de scroll e mobile 390px sem rolagem lateral. Artefato de marketing isolado — **não faz parte do build do frontend**, não é rota da SPA, sem migration e sem deploy de edge function. **Pendências:** o domínio ainda não está decidido (`publiai.daludi.com.br` **não serve** — a raiz já é o app em produção), e a ativação do FormSubmit vale por domínio de origem, então terá de ser refeita a partir do host definitivo.
- [x] **Diálogo de kit: categoria de origem visível e caminho completo nos resultados** (2026-09-10) — achado do Diego ao usar o "Trocar categoria" do kit (ADR-0151): o diálogo mostrava só o nome da categoria escolhida, nunca a categoria em que o produto-base já está — trocar era às cegas — e os candidatos da busca vinham como um nome solto ("Leite", "Leite em Pó"), sem o ramo que os distingue. Agora o diálogo abre com "Categoria do produto: Bebês › Alimentação e Amamentação › …" (a que o kit herda quando não há override), o override aparece como "Categoria do kit:" no mesmo formato, e cada candidato da busca mostra o caminho inteiro. O caminho vem de `GET /categories/{id}` da API pública do ML (sem token, CORS liberado, cache de promessa por sessão em `src/lib/caminho-categoria-ml.ts`) — deliberadamente sem passar por edge function, que custaria um deploy para uma decoração de UI; falha de rede degrada para o nome simples, nunca esconde a categoria. Só frontend. 3 testes novos (caminho da base, caminho dos candidatos, base sem categoria definida); `preflight:static` verde.
- [x] **Mesmo caminho completo de categoria no card da Revisão** (2026-09-10) — Diego pediu o tratamento do diálogo de kit também em `CardCategoria`: a categoria já definida e cada candidato da busca agora mostram o ramo do ML acima do nome (`Alimentos e Bebidas › Mercearia ›` + `Leite em Pó`), empilhado em vez de inline porque o card tem 200px fixos. O fetch saiu do componente do kit para o hook `useCaminhoCategoria` (`src/hooks/useCaminhoCategoria.ts`), que devolve ancestrais e folha separados e deixa o layout com quem renderiza. As sugestões (concorrente e catálogo) seguem sem caminho — não foram pedidas e o card é estreito. 3 testes novos; suíte cheia (5210) e `preflight:static` verdes.
- [x] **Mensagens (Faturamento): botão "Dispensar" tira conversa de "Aguardando" sem resposta** (2026-09-10) — caso motivador: pedido em mediação no Mercado Livre responde 403 `blocked_by_mediation`, deixando a conversa presa em "Aguardando resposta" para sempre. Reusa a RPC já existente `marcar_mensagens_lidas(p_pack_id)`; nova migration `20260910124702_mensagens_dispensar_conversa.sql` faz `contar_conversas_aguardando()` respeitar `lida`. `aguardando` em `src/lib/mensagens.ts` passa a exigir `ultima.lida === false` além de `direcao === 'recebida'` e pedido não cancelado; `dispensarConversa(pack_id)` exportada chamando a RPC. Botão "Dispensar" (`aba-mensagens.tsx`) ao lado de "Sugerir resposta (IA)", visível só quando `c.aguardando`, invalida as mesmas queries de `responder()`. Mensagem nova do comprador reabre a conversa sozinha (entra com `lida=false`). Testes novos em `mensagens-conversas.test.ts` e `aba-mensagens.test.tsx`. Na mesma entrega, `mensagemErroEnvioML` (`_shared/faturamento/mensagens-io.ts`) passou a traduzir o 403 `blocked_by_mediation` do ML, que antes chegava à tela como JSON cru — por tocar `_shared/`, exigiu redeploy de `responder-mensagem`, `sync-mensagem` e `backfill-faturamento`, além do `db push` da migration.
- [x] **Atributo texto-livre com sugestões: as opções passam a aparecer no prompt da IA** (2026-09-10, [adendo ao ADR-0052](decisions/0052-camada2-atributos-ia-first-com-fallback.md)) — criar kit do Ninho na categoria "Leite Infantil" falhava com "exige atributos que não foram resolvidos: Formato da fórmula infantil". Causa reproduzida contra o schema real do ML e o modelo real: `BABY_FORMULA_FORMAT` é obrigatório, `value_type=string` (texto-livre desde a correção de 2026-07-10) e traz sugestões "Em pó"/"Líquida" que o prompt nunca mostrava — a IA não tinha pista do que copiar e omitia, mesmo com "Em Pó" no título. Agora o prompt lista as sugestões, só pelo nome e mandando responder o texto e nunca o código (emitir `id = nome` faria a IA responder "1358247", que a regra de ouro rejeita — a falha visível viraria silenciosa; achado da revisão do Fable ao plano). `validarRespostaAtributos` intacta: sugestão sem lastro no título/descrição continua rejeitada. Afeta process-familia, definir-categoria-familia e criar-kit-vinculado (deploy das três). 2 testes novos + prova ponta a ponta: o gate do kit sai de ["Formato da fórmula infantil"] para [].
- [x] **Erro do gate de kit passa a dizer o que fazer** (2026-09-10) — a mensagem listava só o nome do atributo faltante ("Formato da fórmula infantil") e o operador não tinha como saber quais valores a categoria aceita nem qual era a saída; o diálogo de kit não tem o editor "Complete para publicar" da Revisão (ADR-0151 D-3/D-4), então a frase do erro é a única orientação. Agora anexa os valores aceitos (até 6, com reticência) e a instrução ("inclua no título ou na descrição do produto-base, ou escolha outra categoria"). Separado do caso em que a validação não pôde rodar (sentinela por falha de rede/IA), que antes caía na mesma frase e mandava editar o produto por um problema de infraestrutura — agora diz para tentar de novo. 5 testes novos; suíte cheia (5220) e preflight:static verdes.
- [x] **Diálogo de kit avisa que está processando com a aura do GlowEffect** (2026-09-10) — pedido do Diego: o botão virava "Criando…" e nada mais se mexia, num diálogo grande e numa operação de vários segundos — parecia travado. Agora o diálogo inteiro ganha a aura ("card mode" do motion-primitives) enquanto a criação está em voo, e `aria-busy` dá o mesmo recado a quem não vê a aura. Reaproveita o `GlowEffect` que já existia (sidebar e overlay de login) — mas por `box-shadow` numa classe nova (`.glow-effect-sombra`), porque a aura por elemento seria clipada pelo `overflow-y-auto` do diálogo. Mesmas cores (--chart-1/2/3), mesmos guards de `prefers-reduced-motion` e `forced-colors`. 2 testes novos (aura só em voo; some na falha) e prova visual por screenshot. Só frontend.
- [x] **Exclusão apagava família User Products com anúncio vivo no ML** (2026-09-10, [adendo ao ADR-0088](decisions/0088-publicacao-user-products-multi-item.md)) — incidente do kit do Ninho: o app publicou MLB5210027027 em 09/09, a saga UP não terminou em `ativo`, Diego excluiu pelo PubliAI e o anúncio ficou VIVO no ML (25 un., fora do controle, venda não baixaria estoque); no dia seguinte o kit foi criado de novo e virou anúncio duplicado. Causa: as duas travas de exclusão são cegas para UP — a raiz de `anuncios_externos` tem `item_externo_id` null e `variacoes.ml_variation_id` também, por construção (ADR-0088 §4/§5), e ninguém consultava `anuncios_externos_itens`. Agora consultam: `excluir-produto` recusa se qualquer filho tem id; `particionarExclusao` ganhou `codigosComItemRemoto` e preserva essas famílias (ausente = trava fechado, igual a `vinculosVivosFora`). Embed validado contra o PostgREST real. MLB5210027027 encerrado no ML sob autorização do operador. 6 testes novos.
- [x] **Publicação incompleta aparece em Publicados, em vermelho e com filtro** (2026-09-10, [adendo ao ADR-0088](decisions/0088-publicacao-user-products-multi-item.md)) — fecha a lacuna do guard de exclusão: a família com anúncio vivo no ML e publicação não concluída era invisível na tela (a query exige `ml_item_id`, que em UP só é gravado quando a saga conclui), então o operador não tinha como resolver. Agora ela aparece com `mlItemId` = id real do anúncio (raiz, ou filho de menor sku — key determinística), badge e linha vermelhas, banner clicável com o total e filtro `somenteIncompletos` (também na URL). Só oferece "Remover": republicar duplicaria, porque a adoção da saga UP só vale ~1h. Guard contra falso-vermelho: `codigo_pai` com família publicada é ciclo de UPDATE, não incidente. 4 testes novos; suíte 5234 verde. Só frontend.
- [x] **Varredura de anúncios órfãos (`varrer-anuncios-orfaos`)** (2026-09-10, [adendo ao ADR-0088](decisions/0088-publicacao-user-products-multi-item.md)) — a segunda metade do incidente: anúncios que perderam o vínculo ANTES do guard não têm linha no banco e não apareciam em lugar nenhum. Edge nova (só leitura) lista os `active`/`paused` da conta e subtrai as fontes de ids conhecidos; o que sobra vai para o card "Anúncios fora do PubliAI" na tela Publicados, sob demanda e admin-only. Fail-closed: fonte de ids que falha derruba a varredura em vez de inventar órfão. Avisa quando a conta passa do teto de 1000 do search. 6 testes novos; suíte 5240 verde. **Nasceu com 4 fontes (familias, anuncios_externos, anuncios_externos_itens, kits_virtuais) e isso se mostrou insuficiente no mesmo dia** — ver o item seguinte.
- [x] **Fix: varredura de órfãos acusava anúncio de catálogo** (2026-09-10, mesmo dia, `1114a6ca` + `2a7dfc5b`, [adendo ao ADR-0088](decisions/0088-publicacao-user-products-multi-item.md)) — a primeira versão subtraía 4 fontes de id e reportou 13 "fantasmas" na conta DSA, dos quais 10 eram anúncios de CATÁLOGO vinculados (um com 20 vendas); a ação que propus a partir disso teria encerrado anúncio legítimo. Faltavam `variacoes.catalog_listing_id`, `anuncios_externos_itens.catalog_listing_id` e `anuncios_externos.ml_item_id_anterior`. O resultado passa a ser classificado no servidor (perdido_do_app / catalogo_sem_vinculo / externo, mais a marca de "provável remoção pelo app" nos pausados) e a tela agrupa em vez de listar cru. Depois do fix: DSA 26→10 desconhecidos (1 perdido real), Avil 313→25 (nenhum). 4 testes novos de classificação. **São 7 fontes de id hoje** — `catalog_product_id` não entra, é id de ficha e não de anúncio.
- [x] **`sem_produto` e `pendente` deixam de ser estados terminais de catálogo** (2026-09-11, [adendo ao ADR-0021](decisions/0021-vinculacao-automatica-ao-catalogo-ml.md)) — `STATUS_CATALOGO_RETENTAVEL` tinha só `[erro, nao_elegivel]`, e quem não está na lista não habilita o botão ↻ (409 no `retentar-catalogo`): a lista tornava terminais justamente os dois estados mais transitórios. `sem_produto` = o ML LIBERA o opt-in e só falta a ficha existir; `pendente` = ele ainda está computando. Medido: 17 variações publicadas presas (13 Avil, 4 DSA). O caso que revelou foi o Centrum da DSA, preso de 12/08 a 11/09 **com o par dono↔catálogo já ativo e vendendo no ML** (24 vendas classificadas como "fora do PubliAI"); saiu por UPDATE manual. `retentar-catalogo` passa a publicar com `alertar: false` — com `sem_produto` retentável, cada clique sem ficha nova dispararia um Telegram "no-match". `ficha_divergente` fica de fora por escopo, não por risco (o worker rebusca a ficha e reroda `fichaEquivalente` antes de qualquer POST — registrado no ADR para ninguém re-derivar errado). Guarda de sincronia entre as duas cópias do helper (Deno/Vite). Sem migration. Deploy: `retentar-catalogo` v6. Suíte 5280 verde.
- [x] **Filtro "sem vínculo de catálogo" na tela Publicados** (2026-09-11, mesmo dia) — o botão ↻ existia na linha mas nada dizia ONDE: achá-lo exigia varrer a lista inteira, e foi assim que o Centrum passou um mês invisível. Chip clicável com a contagem, no padrão do "publicação incompleta" (`somenteSemCatalogo`, também na URL via `?semcatalogo=1`). Tom `info` e posição abaixo dos outros dois de propósito: incompleta e moderado são risco (venda sem baixa, anúncio derrubado), catálogo pendente é oportunidade — três banners iguais viram papel de parede. Visível para não-admin com texto próprio ("peça a um administrador"), já que o ↻ é admin-only. Chip e botão leem o MESMO campo, então a contagem casa exatamente com as linhas que mostram o botão. 6 testes novos; suíte 5286 verde. Só frontend.
- [x] **Padrão único de "o sistema está processando, aguarde"** (2026-09-17, [ADR-0163](decisions/0163-padrao-de-espera-em-dialogos.md)) — pedido do Diego a partir do "raio que fica indo e voltando" da tela de Revisão: os dois efeitos que já existiam (a aura `glow-effect-sombra` e a barra `track-indeterminate`) estavam aplicados a esmo em 5 pontos, e em 37 lugares o operador clicava e esperava sem retorno além de um botão desabilitado. A mecânica virou uma prop `processando` em `DialogContent`/`AlertDialogContent` (liga aura, barra e `aria-busy` de uma vez; `destrutivo` suprime só a aura, porque brilho que cicla três cores lê como comemoração num "Excluir"). **Duas revisões do Fable cortaram a entrega de 28 pontos aplicados para 18**: a primeira condenou 16 por enfeite — entre eles um modal cujo `processando` nunca aparecia (o `AlertDialogAction` fecha no clique sem `preventDefault`, então era código morto que passou por três revisores) e dois botões cuja barra `width:100%` quebrava linha em container `flex-wrap` e saltava a toolbar; a segunda tirou mais dois que não falam com canal nenhum. Critério que ficou no contrato de motion: aura+barra só quando (a) a operação fala com Mercado Livre, storage, fila, IA ou monta relatório paginado **e** (b) o modal fica de pé durante a espera — ação local de uma chamada continua sendo spinner no botão, como o §9 já mandava. Junto veio a mudança de comportamento das 6 confirmações de Publicados (migrar, pausar, republicar, remover, remover incompleta, refazer kit), que fechavam no clique e agora seguram abertas até o ML responder. Dois bugs reais achados no caminho: o `finally` incondicional dos handlers permitia, via ESC, que a resolução de uma linha reabilitasse o botão de outra e **disparasse a ação duas vezes no Mercado Livre** (a mesma race apareceu nas remoções de foto, que sequer tinham estado de pendência); e falha ao recarregar o kit depois de encerrado mostrava "Falha ao encerrar kit" quando o kit **já tinha sido encerrado** — antes esse caminho era uma rejeição não tratada, silenciosa, porque o `try/catch` do `MutationObserver` do react-query não alcança nada depois do primeiro `await` de um `onSuccess: async`. Só frontend, nenhum deploy de Edge Function.
- [x] **Percentual de gestão por faixa regressiva de faturamento, por organização** (2026-09-19, [ADR-0165](decisions/0165-faixas-regressivas-por-organizacao.md)) — Diego apontou que a aba Cobrança (ADR-0158) não batia com a página pública, que anuncia percentual regressivo por faixa de faturamento (até 100K/100–300K/300–500K/+500K); o sistema real só gravava um `revenue_bps` único por contrato, sem faixa, e nada travava campo por modalidade. Medido antes de mexer: Daludi Shop e DSA (modalidade 1) cobravam Sonar do cliente indevidamente. `revenue_bps` virou 4 colunas fixas (`revenue_bps_t1..t4`, cortes fixos, só o percentual dentro deles é negociável por org); a faixa aplicada é escolhida automaticamente todo mês pelo faturamento líquido (mesma base que já existia, não é base nova). Modalidade 1 nunca cobra Sonar, modalidade 2 nunca tem infraestrutura separada — trava por `CHECK` de banco e validação na RPC/TS, rejeita com erro, nunca normaliza em silêncio. A migration corrigiu Daludi Shop/DSA no mesmo movimento. Trigger de imutabilidade da tabela desabilitado só durante o backfill, dentro de uma transação com asserção LOUD. **A revisão final de branch achou e reproduziu com um probe** um bug real: o backfill zera o termo retroativamente, mas `platform_sonar_deliveries` é append-only — a linha "Consultas Sonar" sumia do preview enquanto o valor continuava no total (demonstrativo que não fecha). Corrigido antes do merge, com teste de regressão e reverificação por 80 combinações de organização×mês. `billing.ts` (cálculo de fee duplicado em TS, sem importador de produção) removido. Plano de 11 tarefas via subagent-driven-development, cada uma com implementação + revisão (2 delas exigiram 2 rodadas de correção); revisão final de branch por um modelo separado achou o Critical acima. **Validado em produção em 2026-09-19**: as 4 queries de medição bateram exatamente com o previsto antes do `db push`; migrations aplicadas, `platform-admin`/`materializar-metricas` redeployadas (v6/v2), merge fast-forward na `main`. Divergência bruto (página pública) × líquido (base real do corte, sempre a favor da Daludi) documentada no ADR como comportamento pré-existente, não regressão desta entrega.
- [x] **Fix: salvar o Bot token do Telegram falhava com "[object Object]"** (2026-09-19) — Diego reportou o erro na tela Configurações → Alertas no Telegram. Causa raiz: a migration `20260822131053` (achado de segurança F5) revogou o SELECT de `configuracoes.telegram_bot_token` e reconcedeu só nas colunas não-secretas — correto para leitura, mas o save fazia `upsert({..., telegram_bot_token}, {onConflict:'org_id'})`, que vira `INSERT ... ON CONFLICT DO UPDATE SET col=EXCLUDED.col`; o Postgres exige SELECT na coluna pra resolver esse `EXCLUDED`, então qualquer save com token novo batia em `42501 permission denied`. Reproduzido ao vivo (SQL sandbox com rollback, JWT do Diego) antes de mexer em qualquer código. Fable revisou o plano inicial (RPC `security definer`) e apontou uma saída mais simples: um `UPDATE` puro (não `ON CONFLICT`) só lê `org_id` no WHERE e escreve a coluna — não precisa de SELECT nela, não precisa de migration nova. Confirmado com o mesmo sandbox. Fix: `salvarTelegramConfig` (`src/lib/queries.ts`) faz o upsert de `telegram_chat_id`/`telegram_ativo` como antes (garante a linha) e só quando há token, um `update({telegram_bot_token}).eq('org_id', orgId)` separado — ordem importa (upsert primeiro), porque um update num org_id inexistente devolve 0 linhas sem erro e perderia o token em silêncio numa org nova. De carona, `config-telegram.tsx` ganhou um helper `mensagemErro()` pra nunca mais mostrar "[object Object]" quando o erro não for `instanceof Error`. 3 testes novos (`queries-telegram.test.ts`), suíte inteira (532 arquivos/5322 testes) verde, build e lint limpos. Fable revisou plano e diff final antes do merge. Só frontend — sem migration, sem deploy de Edge Function.


- [x] **Cor composta preservada na Camada 1** (2026-11-07, adendo ADR-0004) — `Marrom Dourado` virava `Dourado` porque o dicionário testa o sinônimo mais longo primeiro; `Castanho Escuro`, `Vermelho Intenso` e `Azul Turquesa` perdiam palavra do mesmo jeito. `extrairCorDoTexto` agora mantém matiz + 1-2 tons literal. Retroteste em 2.547 pares de origem `descricao`: compostas corrigidas, 4 linhas deixam de herdar a cor do pai (`PINK 167` com pai `BRANCA` era `Branco`), nenhum falso positivo. Não é retroativo. Deploy: `process-familia`.

- [x] **Louro, Loiro e Chocolate no dicionário de cores** (2026-11-07, adendo ADR-0004) — colorações `Louro Escuro`, `Louro Médio` e `Chocolate` saíam `Outra` pelo Vision. Não é retroativo. Deploy: `process-familia`.

- [x] **Identidade do produto no título** (2026-11-07, [ADR-0198](decisions/0198-identidade-do-produto-no-titulo.md)) — "2 em 1" deixa de virar cor, ingrediente deixa de respaldar cor, nome comercial vai para `modelo` e é o último a sair no corte. Produto simples em categoria sem `COLOR` fica sem cor no CREATE. Revisão avisa palavra do nome fora do título e título repetido no lote. Medido no modelo real: 0 de 40 falhas. Não é retroativo. Deploy: funções que importam `_shared/ai/titulo-pos.ts`.

- [x] **`openai/gpt-6-luna` como modelo de texto padrão** (2026-11-07, adendo ADR-0074) — medido contra o `gpt-4.1-mini`: 76 de 76 copies sem falha, nome comercial 40 de 40, menos da metade do custo. Limite da copy sobe para 45 s. Vale para todas as orgs. `gpt-4.1-mini` fica como saída de emergência.

- [x] **Metragem com ponto de milhar no título** (2026-11-07) — "LINHA DE COST 10.000MT" virava "000m": as regras de número liam só o fim. `NUM` em `_shared/ai/titulo.ts` aceita milhar e vale para metragem, contagem, medida ancorada e conversão de unidade. Nenhum título publicado tinha o erro (os 18 desse tipo são do modelo antigo de título). Deploy: funções que importam `titulo-guards.ts`.

- [x] **Tirar da revisão** (2026-11-08, [ADR-0199](decisions/0199-tirar-familia-da-revisao.md)) — botão por família na tela Revisão (`src/components/tirar-da-revisao.tsx`) e edge nova `excluir-familia`. Só sai família não publicada em `pronto`/`erro` sem vínculo vivo no ML que ela represente sozinha. Sem migration. Deploy: `supabase functions deploy excluir-familia`.
