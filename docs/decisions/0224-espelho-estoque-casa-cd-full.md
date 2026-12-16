# ADR-0224 — Espelho do estoque casa × CD do Full

**Status:** Proposto (código só depois do 1º envio real da org piloto ao CD)
**Data:** 2026-12-16
**Decisor:** Diego
**Relacionado:** [ADR-0223](0223-protecao-do-estoque-full.md) (proteção do Full, branch 1), [ADR-0094](0094-estoque-unico-cadastro-manual.md),
[ADR-0181](0181-entrada-por-nota-de-compra-e-pacote-do-contador.md) (inventário), [ADR-0207](0207-reposicao-de-estoque-e-pedido-de-compra.md) (reposição),
[ADR-0173](0173-fanout-por-org-workers-agendados-cpu.md) (fan-out por org), [ADR-0043](0043-fluxo-canonico-de-migrations.md) (migrations).
**Desenho:** [`docs/superpowers/specs/2026-12-16-espelho-casa-cd-design.md`](../superpowers/specs/2026-12-16-espelho-casa-cd-design.md)

## Contexto

Com o ADR-0223 o app deixou de escrever no estoque do Full, mas só enxerga a casa (`variacoes.estoque`). Unidades enviadas ao
CD continuam contando em casa; reposição e inventário fiscal ficam errados. A org piloto manda ao CD todo ou parte do estoque;
o que fica em casa fica parado até o próximo envio e o produto só vende pelo Full. Regra do dono: nada manual.

## Decisão

1. **Saldo do CD guardado no app, sempre copiado do ML** (`/inventories/{id}/stock/fulfillment`), em tabela própria por SKU.
   O app nunca calcula nem escreve o saldo do CD.
2. **Operações do CD registradas** em tabela própria, uma por `operation_id` do ML (fonte de idempotência), e **foto diária**
   do saldo do CD por SKU (fonte do saldo por data para reposição e inventário). O espelho guarda seu próprio vínculo
   SKU ↔ `inventory_id`; o push continua lendo a logística ao vivo (ADR-0223 intocado).
   Recepção anterior à última contagem/ajuste do SKU é gravada sem baixar a casa (evita baixa dupla na carga inicial).
3. **Casa baixa na recepção do CD**, pela RPC de estoque, motivo `envio_cd`, referência `ml:fbm:<operation_id>`.
4. **Divergência na recepção** (enviado > recebido, só quando o ML informar o enviado): a diferença sai da casa como
   `perda_envio_cd`, com aviso. Sem o dado do enviado, fica em casa até a próxima contagem de inventário.
5. **Retirada do CD** volta para a casa quando o ML registra a retirada (`retirada_cd`), com aviso.
6. Venda Full, devolução ao CD e ajustes do ML não mexem na casa; só relêem o saldo do CD.
7. Entradas: webhook `fbm_stock_operations` (rota nova) + conferência diária por `operations/search`, que também faz a carga
   inicial no deploy.
8. Reposição soma casa + CD (separados na tela) e conta vendas Full na demanda; inventário fiscal mostra o CD como linha
   separada.
9. Casa nunca negativa: aplica no máximo o saldo, registra pedido × aplicado e avisa.

Abordagens descartadas (estoque genérico por local; leitura do ML sob demanda): ver o desenho.

## Consequências

- Org sem Full: nada muda (sem `inventory_id`, nada é lido nem escrito).
- O deploy precisa sair em até 60 dias da 1ª recepção no CD (janela do `operations/search`), senão a 1ª recepção não é
  recuperada automaticamente.
- A perda no envio fica como movimento interno com custo; não entra no pacote do contador nesta entrega.
- Tabelas novas com RLS e motivos novos no CHECK de `estoque_movimentos` (migration).

## Não confirmado (o 1º envio real responde antes do código)

- Payload do webhook e busca da operação por id; nomes dos tipos de operação.
- Se a recepção traz a quantidade enviada (decide se o item 4 é automático).
- `inventory_id` por item ou por variação, e ligação com o SKU.
- Tag `warehouse_management` na conta (se houver, rever o ADR-0223 antes).
