# ADR-0224 — Espelho do estoque casa × CD do Full

**Status:** Aceito (desenho aprovado em 2026-12-16; código só depois do 1º envio real da org piloto ao CD)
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

Revisada em 2026-12-16 após revisão independente (Codex gpt-6.3-astra high e Grok 4.7 xhigh: "aprovar com ajustes").

1. **Saldo do CD guardado no app, sempre copiado do ML** (`/inventories/{id}/stock/fulfillment`), com o vínculo
   SKU ↔ `inventory_id` próprio do espelho. O push continua lendo a logística ao vivo (ADR-0223 intocado). Leitura só grava se
   for mais nova que a gravada.
2. **Foto diária do saldo do CD por SKU**: única fonte do saldo do CD por data (reposição e inventário).
3. **Operações do CD** em tabela própria, uma por `operation_id`, com estado `pendente`/`aplicado`/`sem_efeito`/
   `sem_efeito_contagem`. Uma **RPC transacional** grava a operação e aplica todos os movimentos da casa de uma vez; o que não
   puder ser aplicado (SKU não resolvido, tipo desconhecido) fica `pendente` e a conferência reprocessa.
4. **Casa baixa na recepção do CD** (motivo `envio_cd`), **inclusive** unidades recebidas avariadas. Uma referência por
   movimento: `ml:fbm:<operation_id>:envio|:perda|:retirada`.
5. **Perda no envio** (`perda_envio_cd`, com aviso) só no encerramento da remessa e só se o ML informar o enviado; recepções
   parciais não geram perda. Sem esses dados, a diferença fica em casa até a próxima contagem.
6. **Retirada do CD** volta para a casa só no evento de **entrega** da retirada (`retirada_cd`, com aviso).
7. **Contagem sobreposta:** se o SKU teve contagem ou ajuste dentro da janela de dúvida da recepção, a casa não baixa
   (`sem_efeito_contagem`) e há aviso. Pedido operacional: não contar os SKUs do Full entre o 1º envio e a entrada no ar.
8. Venda Full, devolução ao CD e ajustes do ML não mexem na casa; só relêem o saldo do CD.
9. Entradas: webhook `fbm_stock_operations` (rota nova, reprocessa no duplicado) + conferência diária + descoberta dos itens Full
   independente de vínculo (resolve o 1º envio anterior ao código). A carga inicial roda em modo ensaio antes de aplicar.
10. **Reposição separa** total da org (casa + CD, base da compra) de vendável (CD disponível para SKU no Full; casa para os
    demais; base de ruptura e demanda). Demanda Full vem de `ml_vendas_itens` pagos, nunca de `baixar_estoque`.
11. **Inventário fiscal:** `envio_cd`/`retirada_cd` são transferência, não saída; a parte com nota acompanha a unidade. O CD é
    linha separada (estoque em poder de terceiros).
12. Casa nunca negativa: aplica no máximo o saldo, registra pedido × aplicado e avisa.

Abordagens descartadas (estoque genérico por local; leitura do ML sob demanda): ver o desenho.

## Consequências

- Org sem Full: nada muda além da descoberta (sem item Full, nenhuma leitura de CD).
- A perda no envio fica como movimento interno com custo; não entra no pacote do contador nesta entrega.
- Tabelas novas com RLS, RPC nova e motivos novos no CHECK de `estoque_movimentos` (migration). `inventario_calcular` muda para
  tratar transferência.
- Prazo do deploy: se o `operations/search` só cobrir 60 dias, o deploy precisa sair em até 60 dias da 1ª recepção (o revisor
  Codex cita 12 meses de histórico; não conferido).

## Confirmado com dados reais (2026-12-19)

Sonda só leitura numa org com 1 item Full (detalhe no desenho): 60 dias por consulta confirmado; cota de consulta apertada
(429 `over_quota` após ~10 chamadas); cada operação traz o saldo resultante; tipos vistos `SALE_CONFIRMATION`,
`SALE_CANCELATION`, `TRANSFER_RESERVATION`, `TRANSFER_DELIVERY`, `ADJUSTMENT`, **sem** `INBOUND_RECEPTION`; a mercadoria do
vendedor entra como `transfer` e o mesmo par de transferência também move unidades dentro do ML; `/inbounds/{id}` dá 403.
**Revisão pendente dos itens 4 e 5:** a casa deve baixar pelo aumento do `total` do CD (não por tipo de operação), e a perda
automática tende a não ser possível. Confirmar no 1º envio da org piloto antes do plano.

## Não confirmado (o 1º envio real e a documentação oficial respondem antes do código)

Lista completa no desenho. Principais: payload do webhook e tipos de operação; se a recepção traz o enviado e o encerramento da
remessa; data de despacho ou tempo de trânsito; `inventory_id` por variação; estados do "não disponível"; tag
`warehouse_management` na conta (se houver, rever o ADR-0223 antes).
