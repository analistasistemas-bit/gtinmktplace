---
tags: [modulo, faturamento]
atualizado: 2026-12-28
---

# Faturamento

Módulo em produção para vendas, devoluções, perguntas e mensagens do Mercado Livre.
Ver [[Financeiro]], [[Estoque]], [[Notificações]], [[Índice de ADRs]].

## Operação

- Menu Faturamento com Vendas, Devoluções, Perguntas (com IA) e Mensagens.
- **Aba Devoluções é análise** (2026-12-28, ADR-0232): estorno, taxa, motivos, produtos e perda, por data do
  estorno. A fila de ação das devoluções fica em Pós-venda.
- **Frete de venda devolvida vem da fatura do ML** (ADR-0231): `ler-frete-fatura`, de hora em hora, grava por
  envio em `ml_envio_fatura`; sem leitura, vale a conta antiga.
- Webhooks ML recebidos por `ml-webhook` para `orders_v2`, `questions`, `claims` e `shipments`.
- **Pós-venda deixou de ser só leitura** (2026-10-28, [[Índice de ADRs]] ADR-0192): aba Pós-venda
  (Reclamações, Devoluções, Mensagens). Reclamações e devoluções têm ações de escrita no ML
  (revisar devolução, responder dentro da reclamação com anexo, reembolsar, autorizar devolução,
  pedir mediação) com confirmação e trava anti-duplicação (`ml_posvenda_acoes`). O chat de
  Mensagens por pack responde por `responder-mensagem` pela mesma trava (`recurso = mensagem:{pack_id}`),
  com um anexo opcional (JPG/PNG/PDF até 5 MB) e liberação manual quando o estado é incerto; anexos
  recebidos e enviados aparecem no balão (emenda 07/11 aos ADR-0067 e ADR-0192). Abrir a conversa
  marca a leitura também no ML.
  Pedido cancelado não encerra a conversa por si: quem encerra é o ML (`conversation_status`, guardado
  por pack em `ml_conversas`, com guarda temporal na gravação). Cancelado com conversa `active` conta,
  aparece em Aguardando e aceita resposta; `blocked` ou ainda não observada fica fora. O estado é só
  exibição: o envio não é pré-bloqueado, quem recusa é o ML (403), e esse POST recusado carimba `blocked`.
  Envio pendente segue conferível e liberável mesmo com a conversa encerrada (emenda 23/11 ao ADR-0067).
  O webhook antigo de `messages`/`claims` nunca entregou nada — corrigido na emenda de 28/10 ao
  ADR-0067 (`messages` chega com id da mensagem; reclamação chega como `post_purchase`).
  Ver `docs/decisions/0192-posvenda-ml-acoes.md`.
- Reconciliação por `reconciliar-faturamento` em schedule QStash horário (inclui estornos de
  devoluções de até 30 dias).
- `upsertDevolucao` resolve `order_id` via `shipping_id` em devoluções do tipo `shipment`.
- Perguntas e Mensagens com abas de status e **busca paginada** (2026-08-08); a paginação é
  clampada e o erro tratado nas duas abas.
- **Dispensar conversa** (2026-09-10, migration `20260910124702`): tira a conversa de "Aguardando"
  **sem resposta enviada**, marcando `lida` e tirando-a do badge. É o caminho para pack que o ML
  bloqueia — mediação devolve **403 `blocked_by_mediation`**, hoje traduzido em vez de erro cru.
  Avisa quando a RPC não alcança o pack, em vez de fingir sucesso.
- **Atalho ↗ da conversa abre a conversa no ML**, não a página do produto (2026-09-15) — e usa a
  rota viva `/vendas/{id}/detalhe`, já que `/vendas/pacote/` foi descontinuada. Atenção à diferença
  entre as tabelas: `ml_vendas` grava `pack_id = null` em pedido solo, enquanto em `ml_mensagens` o
  `pack_id` gravado é o próprio `order_id`. Ver [[Problemas Resolvidos]].

## Sincronizar e backfill

- **Sincronizar segue o período da tela, fatiado em 7 dias** (2026-09-11). Antes a sincronia
  ignorava o seletor de período. Só a **1ª fatia** paga perguntas/claims/mensagens; as demais
  trazem só vendas (`soVendas`), cortando chamadas redundantes a cada janela.
- **Falha parou de passar por sucesso na tela** — três casos corrigidos no mesmo dia: a falha do
  **ML**, que aparecia como sucesso; a do **Mercado Pago**, que simplesmente sumia (o líquido ganhou
  aviso próprio); e uma premissa errada sobre o próprio Mercado Pago. Backfill que falha e se
  apresenta como concluído é pior que backfill que falha: o operador segue achando que o número
  fechou. Detalhe operacional em `docs/how-to/operacoes-rotineiras.md`.

Fonte: `docs/decisions/0037-modulo-faturamento-webhooks-ml.md`.

## Catálogo do faturamento (quem é "nosso" numa venda)

`carregarCatalogo` (`_shared/faturamento/io.ts`) resolve código, EAN, custo e cor de cada item
vendido. Duas correções recentes definem o comportamento atual:

- **Escopo por `org_id`, não por `user_id`** (2026-08-11). Filtrava pelo `criado_por` da conexão
  do canal — resíduo pré-multi-tenancy —, então produto cadastrado por **outro membro da mesma
  org** ficava fora do catálogo, com `is_publiai = false` e código não resolvido (e portanto **sem
  baixa de estoque**). Fallback para `user_id` só quando não há conexão para resolver a org.
- **O MLB do anúncio de catálogo entra no catálogo** (2026-08-11, ADR-0021). O vínculo de catálogo
  cria um anúncio **separado** (`variacoes.catalog_listing_id`); antes só `familias.ml_item_id` era
  conhecido, e a venda do anúncio de catálogo dependia do fallback de GTIN.
- **Filho User Products também tem catálogo próprio** (2026-09-10). Em família UP o listing NÃO fica
  em `variacoes.catalog_listing_id` e sim em `anuncios_externos_itens.catalog_listing_id` — a
  vinculação roteia para `vincularItensCatalogoUP`, que só escreve na tabela dos filhos. Enquanto
  `carregarCatalogo` não lia essa coluna, a venda no catálogo de um filho UP ficava
  `is_publiai = false`, sem código e sem custo. Impacto retroativo medido: zero (2 listings na org
  Avil, nenhuma venda). É robustez: antes o reconhecimento dependia do fallback de GTIN, que faz um
  GET best-effort no ML.
- **Último recurso:** o SKU que o ML manda em `seller_custom_field` resolve o código — **sem**
  promover o item a `is_publiai` (o vendedor pode preencher esse campo em qualquer anúncio dele).
- Venda paga sem SKU resolvido não é mais descartada em silêncio: vira movimento informativo no
  ledger (`venda_sku_nao_encontrado`, `quantidade = 0`) mais notificação.

## Custo e markup

- **Custo congelado no instante da venda** (ADR-0109, 2026-08-07): o custo do item é copiado para
  a tabela satélite `venda_item_custo` no primeiro sync (insert-once) e um trigger faz qualquer
  `UPDATE` de `custo_unitario` **falhar**. Planilha nova só afeta vendas posteriores. A garantia é
  "não muda por `UPDATE`", não imutabilidade absoluta (o `DELETE` segue livre por causa do cascade).
- **Custo vigente** é resolvido pela cadeia `variação → anúncio → GTIN → código`, com desempate
  pela linha **mais recente** (`atualizado_em`, ADR-0108) — antes era pelo maior custo, o que
  escondia toda redução de custo enquanto a linha antiga existisse.
- **Comissão e frete continuam dinâmicos.** O imposto da venda usa a alíquota vigente na data
  dela (ADR-0208): uma alíquota salva vale daquele momento em diante; vendas passadas mantêm a
  alíquota da data delas.

## Imposto

- Alíquota por origem da família: 8% nacional / 16% importado (ADR-0055), org-scoped e com gate
  LOUD de confirmação (ADR-0086).
- **Alíquota interna por UF da empresa** (ADR-0112, 2026-08-11): pedido entregue na `uf_empresa`
  paga `aliquota_interna_pct`, que **sobrepõe** a origem. Derivado na leitura, sem persistência.
  Salvar o parâmetro vale daquele momento em diante; vendas passadas mantêm a alíquota da data
  delas (ADR-0208). Ver [[Configurações]].
- O percentual do imposto aparece ao lado do valor no detalhe do pedido (só no desktop) e vem do
  **resolver**, não do imposto arredondado.

## Devoluções

- **A devolução conta no período em que o estorno saiu** (ADR-0106, 2026-08-06):
  `ml_devolucoes.fechado_em` (`claim.resolution.date_created`), não a data de abertura do claim.
  Confirmado contra o estorno no Mercado Pago em 5 devoluções reais.
- Devolução **fechada** não conta mais como aberta: o ML continua devolvendo `available_actions`
  em claim já finalizado e reembolsado.
- Critério de "concluída" inalterado: `type = 'returns'` **e** `return_status_money = 'refunded'`.

## Cor, foto e código do item vendido

Correções de 2026-08-11, todas do mesmo padrão (chave disputada por valores diferentes): a cor de
item **plano** é resolvida pelo catálogo em vez de herdada por fallback de EAN/código; a miniatura
mostra a foto da **cor vendida**; e o SKU do filho User Products vence o chute da família em
código/EAN. Ver [[Problemas Resolvidos]].
