# ADR-0037 — Módulo Faturamento: vendas persistidas via webhooks ML + reconciliação

**Status:** Aceito
**Data:** 2026-06-22
**Relacionado:** [ADR-0006](0006-qstash-em-vez-de-postgres-queue.md) (QStash), [ADR-0012](0012-refresh-token-oauth-ml-com-lock-redis.md) (token ML), [ADR-0024](0024-camada-de-abstracao-de-canais.md) (conectores), [ADR-0027](0027-multi-tenancy-organizations.md) (RLS), [ADR-0031](0031-integracao-financeira-mercado-pago.md) (financeiro MP), [ADR-0035](0035-monitoramento-anuncios-moderados.md) (Telegram/polling), spec `2026-06-22-menu-faturamento-vendas-design.md`

## Contexto

O app já lê `/orders/search` (em `metricas-vendas`, `resumo-financeiro`, `_shared/ml/pedidos.ts`)
mas **só para agregar por produto** e mapear pagamento→custo. Os campos ricos do pedido
(comprador, status, envio, `sale_fee`, datas) são buscados e **descartados**. Não há visão
pedido a pedido, nem pós-venda (devoluções, perguntas).

Investigação na API do ML (2026-06-22) confirmou:
- `/orders/search` + `/orders/{id}` funcionam com a conexão atual (a nota de memória sobre 403
  em `/orders` estava **desatualizada** — as telas Publicados/Detalhe de vendas provam acesso).
- Pós-venda disponível sem permissão extra: `/post-purchase/v1/claims/search` (o legacy
  `/v1/claims` foi descontinuado em 2024) e `/questions/search?api_version=4` + `POST /answers`.
- O ML oferece **webhooks reais** para `orders_v2`, `questions`, `claims`, `shipments`,
  `payments` — diferente da moderação (ADR-0035), onde não há tópico e por isso usamos polling.
- Webhook do ML **não traz assinatura HMAC**; o payload é só um ponteiro (`resource`, `topic`,
  `user_id`). Entrega não é garantida (precisa ACK 200 <500ms, com retries + `/missed_feeds`).

## Decisão

**Persistir vendas/pós-venda em tabelas locais, alimentadas por webhooks com reconciliação.**

1. **Receiver `ml-webhook`** (`verify_jwt = false`): ACK 200 imediato, dedup em
   `ml_webhook_eventos`, enfileira no QStash por tópico. **Nunca confia no corpo** — resolve o
   `user_id` por `ml_credentials` e sempre refaz o fetch autenticado.
2. **Workers idempotentes** (`sync-venda`, `sync-pergunta`, `sync-devolucao`) fazem o fetch do
   recurso e `upsert` por id do ML. Disparam alerta Telegram só em evento novo.
3. **Backfill** (`backfill-faturamento`) popula o histórico (12m) e serve o botão "Sincronizar".
4. **Reconciliação** (`reconciliar-faturamento`, QStash schedule 1h) com `/missed_feeds` +
   janela recente, como rede de segurança para webhooks perdidos.
5. **Frontend lê sempre das tabelas** — rápido e resiliente à indisponibilidade da API do ML.
6. **Tabelas** `ml_vendas`, `ml_vendas_itens`, `ml_devolucoes`, `ml_perguntas`,
   `ml_webhook_eventos`, todas com RLS por `user_id`.
7. **Perguntas** respondíveis pelo app (`POST /answers`) com **sugestão de IA** (OpenRouter),
   sempre sob revisão humana.

## Por que webhooks + persistência (e não polling ao vivo como o ADR-0035)

- A feature pede **alertas proativos** (nova venda/pergunta/devolução) — webhook dá tempo real;
  polling de 6h não serve para "responder pergunta rápido".
- O ML **oferece os tópicos** aqui (ao contrário da moderação), então o custo de webhook se paga.
- Persistir dá **histórico, busca instantânea e telas que não quebram** se a API do ML cair.
- A **reconciliação** elimina o calcanhar do webhook (entrega não garantida) sem reintroduzir
  polling agressivo.

## Por que o receiver não valida assinatura

O ML não assina o webhook. Mitigação em camadas: (a) `user_id` precisa casar com uma
`ml_credentials` conhecida; (b) dedup por `(topic, resource)`; (c) o dado só entra após
**fetch autenticado** do recurso com o token do vendedor — um corpo forjado não produz escrita.
O endpoint é público (`verify_jwt=false`), igual aos workers QStash, mas inerte sem fetch válido.

## Consequências

- Visão pedido a pedido + pós-venda, com push proativo, reusando token/Telegram/QStash/IA.
- Depende de **configuração manual no DevCenter** (URL de notificações + tópicos) e de um
  **QStash schedule**. Sem isso, backfill + reconciliação ainda mantêm as telas populadas.
- Nova superfície de dados (5 tabelas). Nascem com `user_id` para migração aditiva a org (E7).
- `liquido` usa o **líquido real do Mercado Pago** (`net_received_amount` por pagamento, mesma
  fonte e lógica do menu Financeiro/ADR-0031 — já desconta tarifa + frete subsidiado). Sem
  `MP_ACCESS_TOKEN` cai numa estimativa (total − sale_fee − frete). Faturamento = visão de
  vendas/operação; Financeiro = visão de recebíveis; o líquido bate entre os dois.
- **Classificação PubliAI por GTIN**: venda de catálogo traz `item.id` de catálogo (não casa por
  `familias.ml_item_id`); o GTIN do produto (via `/items`) casa com `variacoes.gtin` do vendedor
  → marcada PubliAI, com código/EAN resolvidos. Mesma estratégia do financeiro.
- Atualiza a memória `reference_ml_permissao_pedidos`: `/orders` **funciona**; o que estava
  bloqueado era `/moderations` e `/orders` de *outros* contextos, não a venda do próprio seller.

## Emenda 2026-11-24 — dispensar pergunta

O ML recusa resposta em anúncio pausado ou finalizado (400 `not_active_item`) e a pergunta ficava presa em
Pendentes e no badge, sem saída na tela.

- `ml_perguntas.dispensada_em` (migration `20261124190139_dispensar_perguntas_e_nao_lidas.sql`): estado **local** da organização. `status` segue espelho
  do ML e nada é escrito nem apagado no ML. O upsert do worker não envia a coluna, então o sync não desfaz.
- Escrita só por `dispensar_perguntas(bigint[])` (security definer, `can_write_current_org()`, só a própria
  org, só `UNANSWERED`).
- Pendente = `UNANSWERED` sem `dispensada_em` (aba, badges, exportação). A dispensada continua em Todas, com
  a etiqueta "Dispensada", e ainda pode ser respondida se o anúncio for reativado.
- O botão vale para qualquer pendente, não só para anúncio pausado: o status do anúncio vem do coletor de
  tráfego e pode estar defasado ou ausente.
- Card que agrupa a mesma pergunta em vários anúncios: se parte está inativa, dispensa só essa parte.
- Sem reabertura automática quando o anúncio é reativado.

## Emenda 2026-12-10 — sugestão de IA lê o anúncio

A sugestão recebia só a pergunta e o título: perguntada sobre a largura, dizia que o anúncio não informava,
com a medida na ficha e na descrição.

- `sugerir-resposta-pergunta` recebe `item_ids` e lê do ML, no clique, a ficha técnica, as variações e a
  descrição de cada anúncio. Ao vivo, e não de `familias`: é o que o comprador vê e cobre anúncio não criado pelo PubliAI.
- Card que agrupa a mesma pergunta em vários anúncios manda todos, porque a resposta vai para todos.
- Medida da embalagem, SKU e GTIN ficam fora do contexto.
- Leitura parcial ou sem conexão não bloqueia a sugestão, mas a IA não pode afirmar que o anúncio não informa.
