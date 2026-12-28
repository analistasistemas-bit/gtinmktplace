# ADR-0232 — Análise de devoluções no Faturamento

**Status:** Aceito (plano aprovado pelo Diego em 2026-12-28, fases 1 e 2 em sequência)
**Data:** 2026-12-28
**Relacionados:** ADR-0037 (claims), ADR-0106 (devolução conta no período do estorno), ADR-0172 (taxa por coorte),
ADR-0181 (retorno e nota original), ADR-0192 (ações do Pós-venda), ADR-0219 (filtros, colunas e views)

## Contexto

O app lê devoluções desde o ADR-0037, mas só as mostrava como fila de ação no Pós-venda e numa lista escondida
("Histórico"). Não havia como ver quanto voltou, quais produtos, por que motivo e o que não voltou.

Medido nos claims abertos desde julho/2026: o critério "Devolução" (`returns` + `refunded`) deixa de fora mediações em
que o produto também foi devolvido e o dinheiro saiu (55 contra 79), e mediações com estorno sem envio de volta (49).

## Decisão

1. **Aba própria** em Faturamento, só de análise (`?aba=analise-devolucoes`). Pós-venda segue como a fila de ação, e
   `?aba=devolucoes` continua levando a ela.
2. **Três grupos, sem mudar o Dashboard:** *Devolução* (o critério do ADR-0106), *Mediação com devolução* (`mediations`
   com retorno e dinheiro devolvido) e *Reembolso sem devolução* (`mediations` com estorno e sem retorno, ou com retorno que
   nunca foi postado: etiqueta só gerada, cancelada ou expirada, e dinheiro retido no claim).
   Cancelamentos ficam fora.
3. **Uma linha por pedido.** O estorno é da venda (`ml_vendas.estorno`); pedido com dois claims soma uma vez, no grupo de
   maior prioridade (a ordem acima). Claim que o ML manda sem pedido conta na lista, com valor "Não informado". O período segue a data do estorno.
4. **Taxa por coorte** (ADR-0172 D-4), com devolução e mediação com devolução. Difere da coluna de Vendas SKU, que conta
   qualquer `returns`, reembolsado ou não, e nenhuma mediação.
5. **Custo não recuperado:** custo do produto em reembolso integral sem retorno. Reembolso parcial conta zero (o comprador
   ficou com o produto e pagou parte). Retorno desconhecido ou para outro destino é "não informado", nunca zero.
   O rastreio do retorno existe para claims abertos desde 01/10/2026; antes disso, sem chegada = "não informado".
6. `resolution.applied_coverage` **não** é usado como "o ML pagou": nos dados ele acompanha o reembolso ao comprador,
   inclusive em arrependimento com estorno na conta do vendedor.

7. **Perda = custo não recuperado + frete perdido** (fase 2). O frete vem da fatura do ML, pela mesma regra e pelas mesmas
   funções do ADR-0231: envio sem nenhuma venda perde a ida efetiva e a tarifa; envio que ainda tem venda perde só a tarifa.
   O valor é do envio e se divide entre os pedidos devolvidos dele, de qualquer mês: a tela lê todas as devoluções da loja e só
   depois recorta o período, então dois meses nunca contam o mesmo frete. Em envio com venda, a tarifa vai só para os pedidos
   que o ML diz terem sido postados de volta; se algum pedido do envio ainda estiver sem essa resposta, ninguém recebe palpite. Fatura não lida é "frete não informado", nunca zero; com dado faltando, o cartão vira "Perda conhecida" e diz em
   quantos pedidos. O mesmo vale quando falta a base do frete de ida ou não se sabe qual pedido gerou a tarifa. Devolução
   ainda sem identificação do retorno tem o destino "Não informado", não é produto perdido. Estorno parcial não entra na perda: já está no valor estornado.

## Consequências

- Depende do ADR-0231 em produção **antes** (migration, worker e agendamento): `frete_fatura` faz parte do `select` das vendas.

- O custo do produto só conta com entrega ao comprador confirmada; sem ela, "não informado" (2 pedidos em 28/12/2026).
- Dois números mudam sozinhos depois: retorno a caminho que não chega passa a contar o custo no mês do estorno, e a tarifa de
  um envio se redivide quando outro pedido dele é reembolsado. O total por envio não muda.

## Alternativas descartadas

- **Tratar mediação `cancelled` sem estorno registrado como reembolsada.** Medido: todo reembolso integral vira `cancelled`,
  mas o inverso não vale (4 mediações canceladas sem nenhum estorno). Sem estorno, o pedido fica fora da análise.
- **Ampliar o Histórico do Pós-venda:** continua escondido e mistura analisar com resolver.
- **Página no menu lateral:** exige permissão nova e foge do pedido.
- **Somar as mediações no Dashboard:** mudaria um número já conferido (ADR-0106).
