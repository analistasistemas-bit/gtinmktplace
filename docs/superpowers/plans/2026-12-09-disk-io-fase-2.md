# Disk IO — fase 2 (depois do `sync_fp`)

**Data:** 2026-12-09 · **Classificação:** crítica (migration + tabela financeira `ml_vendas`)
**Base:** main `e820528b`. **Revisão:** Grok 4.7 xhigh deu RESSALVAS em 09/12; os achados estão incorporados abaixo. A fase 1 (impressão `sync_fp`) está no ar desde 09/12 00:26 UTC, com 24 funções deployadas.

## Fatos medidos (produção, 09/12 00:30 UTC)

| Tabela | heap | TOAST | updates | % HOT |
|---|---|---|---|---|
| ml_vendas | 5,5 MB | **36 MB** | 2,17 M | 99% |
| ml_vendas_itens | 3,3 MB | 8 KB | 722 k | 99% |
| ml_mensagens | 1,9 MB | 184 KB | 118 k | 83% |

- `raw` (JSON do pedido ML, cerca de 1,9 KB comprimido) fica quase todo fora da linha, no TOAST. Toda regravação de `ml_vendas` que manda `raw` grava um TOAST novo e o índice do TOAST, porque o Postgres só reaproveita o ponteiro TOAST quando a coluna não está no SET. Os updates já são 99% HOT: o custo que sobra está no TOAST, não nos índices.
- **Contadores de antes da fase 1** (pg_stat_statements acumulado, 09/12 00:17 UTC):
  - upsert ml_vendas: 1.948.633 chamadas, 1.975.909 blocos;
  - upsert itens: 1.948.016 chamadas, 449.674 blocos.
- **Agendas (QStash):**
  - `backfill-faturamento` roda **1x por dia** (`30 6 * * *`, 7 dias), não de hora em hora;
  - o job horário é `reconciliar-faturamento` (`0 * * * *`, janela de 72h);
  - `sync-venda` roda por webhook.
- `ml_mensagens` tem índices `(user_id, message_id)`, `(user_id, pack_id, data_ml)` e `(user_id, lida)`. Não tem índice por `order_id`.

## Passo 0 — medir a fase 1 (antes de decidir 1–3)

1. Em 09/12, por volta de 01:30 UTC (1h depois do deploy) e de novo após 24h, comparar os contadores acima: delta de chamadas e de blocos por chamada.
2. Medir em `shared_blks_dirtied` e `shared_blks_written`. `shared_blks_hit` não conta no Disk IO Budget. Comparar `calls` com o número de pedidos processados, não com o de execuções do schedule: um tick do reconciliar faz fan-out e muitos upserts (ADR-0173).
   - Impressões: `count(*) filter (where sync_fp is not null and sync_fp not like 'p:%') com_hash`.
   - Órfãs: `count(*) filter (where sync_fp like 'p:%' and atualizado_em < now() - interval '10 minutes')`. A marca em curso tem segundos de vida, e o update final não mexe em `atualizado_em`. Tirar duas amostras fora do minuto :00 e das 06:30 UTC.
   - Para estimar o item 1: amostrar as regravações restantes e contar quantas têm o mesmo `jsonCanonico(pedido)` com colunas de envio diferentes. Conferir também se `/orders/{id}` (sync-venda) e `/orders/search` (reconciliar) produzem o mesmo JSON canônico. Se não produzirem, o `raw_fp` nunca bate e o item 1 muda de desenho antes da migration.
3. Se a escrita em `ml_vendas` cair ≥ 70% e o Disk IO Budget sair do vermelho, os itens 2 e 3 viram "não fazer" (registrar no plano).
4. Marcas `p:` órfãs há mais de 10 min indicam bug, seja platô ou crescimento: investigar antes de seguir.

## Item 1 — não regravar `raw` quando o pedido não mudou (maior ganho restante)

**Quando acontece:** o aviso `shipments` muda só colunas de envio (status, rastreio). A impressão da venda muda e a linha é regravada inteira, incluindo `raw`, que está igual, e o TOAST é reescrito à toa.

**Desenho:**
- Migration:
  - `alter table ml_vendas add column raw_fp text`, com `set lock_timeout` dentro de `begin/commit` explícito: na fase 1 o `set local` saiu como aviso, sem efeito;
  - trigger `before update of raw on ml_vendas`: zera `raw_fp` quando `new.raw_fp is not distinct from old.raw_fp`. Isso cobre qualquer writer que troque `raw` sem atualizar a impressão, por exemplo uma função antiga durante a janela de deploy.
- `upsertVenda` (`_shared/faturamento/io.ts`):
  - `rawFp = sha256(jsonCanonico(pedido))`, incluído no select de `anterior`;
  - com `anterior` existente e `anterior.raw_fp === rawFp`, a gravação **não** usa o upsert cego: usa `update` por `id` com `.eq('raw_fp', anterior.raw_fp)` e sem `raw` no SET. Se o update atingir zero linhas, lança `ml_vendas mudou durante o sync — repetir` e o QStash re-tenta, como o caminho `preservando` já faz (revisão Grok 09/12).
    - Motivo: um job `shipments` atrasado gravaria status pago sem `raw` por cima do cancelamento que `orders_v2` acabou de gravar. A linha ficaria com `raw` cancelado, status pago e fila armada, e a impressão do pago faria o retry cair em `semMudanca`;
  - calcular `impressao`/`sync_fp` **antes** de tirar `raw` da linha: `raw` entra no hash, `raw_fp` fica fora, no mesmo recorte de `sync_fp` e `atualizado_em`;
  - caso contrário, envia `raw` e `raw_fp: rawFp`;
  - venda nova (sem `anterior`): sempre manda `raw`.
- O trigger `ml_vendas_cancelamento_fila` é `before update of raw`: sem `raw` no SET ele não dispara. Isso está certo, porque o mesmo raw tem o mesmo `last_updated` e o trigger não mudaria nada.

**Testes (vitest, io.test.ts):**
- envio mudou e pedido igual: o update não leva `raw` e `raw_fp` não muda;
- corrida: `raw_fp` trocado por outro job entre a leitura e a gravação → zero linhas → lança, e o retry regrava com o pedido novo;
- pedido mudou: leva `raw` e `raw_fp` novo;
- venda nova: leva `raw`;
- `anterior.raw_fp` nulo: leva `raw`.

Teste SQL em transação desfeita:
- update externo de `raw` zera `raw_fp`;
- update sem `raw` mantém `raw_fp`.

**Deploy:** `db push` antes das funções, fora do minuto :00 e das 06:30 UTC. A primeira passagem regrava o TOAST da janela de 72h para popular `raw_fp`. Migration com `begin; set local lock_timeout = '3s'; …; commit;` explícito, porque o `db push` não abre transação. Depois, deploy das 24 funções num comando só (mesma lista da fase 1, via `afetadas.py`). Por fim, conferir versão e `verify_jwt`.

**Ganho esperado:** cerca de 2,8 KB de TOAST (mais o índice dele) a menos por regravação causada só por envio, e também nas regravações após `tem_devolucao` e `reconciliarLiberacoes`, que zeram `sync_fp` sem mexer em `raw`. O volume real depende do passo 0.

**Escrita que sobra depois do item 1:** quando só o envio muda, os itens ainda recebem upsert para carimbar o `sync_fp` novo (cerca de 0,23 bloco por upsert de item). Medir no segundo passo 0; um hash separado para os itens fica para outra fase.

**Risco:** baixo.
- `raw` igual ao gravado é o mesmo conteúdo.
- O pior caso é ficar com `raw` velho se a impressão bater com outro conteúdo, o que exige colisão de sha-256.

## Item 2 — índice `ml_mensagens (user_id, order_id)`

- **Para quê:** o update de `order_status` em `upsertVenda` filtra `user_id AND (order_id = X OR pack_id = Y)`. Só o lado `pack_id` tem índice.
- **Medido:** a tabela tem 1,9 MB e fica em cache. O ganho é de **leitura**, pequeno, e não aparece em Disk IO de escrita. Custo: cada insert de mensagem passa a gravar também no índice. O update de `order_status` continua HOT, porque `order_status` não estaria no índice.
- **Decisão proposta:** só criar se o passo 0 mostrar o statement de update de `ml_mensagens` com `shared_blks_read` relevante. Nesse caso, criar índice normal em migration própria (menos de 1 s nesse tamanho).

## Item 3 — espaçar o "backfill horário"

- **Premissa corrigida:** o backfill já roda 1x por dia. O job horário é o `reconciliar-faturamento`, que relê 72h de pedidos de todas as orgs. Com a fase 1 no ar, ele só regrava o que mudou.
- **Decisão proposta:** não mexer agora.
  - Se o passo 0 mostrar o reconciliar ainda como top de IO, passar a cron para `0 */2 * * *`. Basta trocar uma agenda QStash, sem deploy.
  - Custo: uma venda que o webhook perdeu leva até 2h, e não 1h, para aparecer. O mesmo vale para a baixa de estoque e para `tratarPedidoCancelado` de webhook perdido.
  - Se a fase 1 não estiver pulando, um cron de 2h esconde o bug: medir antes.

## Ordem

Passo 0 (24h de dados) → item 1 → passo 0 de novo → itens 2 e 3 só se os números pedirem.

## Fora de escopo

Reparo dos pedidos antigos com status de envio velho: encerrado por decisão do Diego em 08/12. O foco é daqui para frente.
