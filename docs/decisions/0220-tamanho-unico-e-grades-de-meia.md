# ADR-0220 — Tamanho único e grades de meia

**Status:** Aceito (no ar em 2026-12-06, main `c21a2c4d`; aceite real pendente)
**Data:** 2026-12-06
**Decisor:** Diego
**Relacionado:** [ADR-0166](0166-tipo-de-produto-por-organizacao.md) (tirou "Tamanho Único" da lista),
[ADR-0182](0182-grades-infantil-calca-e-guia-de-quadril.md) (grades, quadril, domínios sem guia),
[ADR-0167](0167-guia-de-tamanhos-gerenciado-via-api.md) (guia via API),
[Spike 051 §12 e §14](../spikes/051-guia-tamanhos-ml-api.md), glossário em `CONTEXT.md` (Tamanhos do produto).

## Contexto

Clientes de roupa pedem peça em tamanho único (ex.: vestido soltinho da Zaven, hoje publicado como "M"
para contornar o problema), e clientes de meia precisam das faixas de numeração ou de idade. O ADR-0166
tirou "Tamanho Único" da lista porque o Spike 051 §12 concluiu que ele era impossível no ML. O §12 só
testou a linha do guia **sem** `FILTRABLE_SIZE`. Um concorrente (MLB2828046360, `DRESSES`) publica
"Tamanho Único" em 11 cores.

## Fatos medidos (2026-12-06, conta Zaven; Spike 051 §14)

- `FILTRABLE_SIZE` é **multivalorado**. O guia `DRESSES` feminino com uma linha `SIZE` "Único" (id
  `6367305`) e `FILTRABLE_SIZE` = P, M, G foi **criado** (chart 14966289), e `/items/validate` do vestido
  passou sem erro de tamanho. Sem `SIZE_GRID_ROW_ID`, deu erro, o que prova que o teste checa o guia.
- O texto "Tamanho Único" em `SIZE` é recusado (`invalid_attribute_value`). O valor tem que ser "Único".
- Quadril: o guia `SKIRTS` "Único" + P/M/G + 102 cm foi criado (chart 14966395), e a saia validou.
  Sem guia: o macacão (`JUMPSUITS_AND_OVERALLS`) com `SIZE` "Único" validou.
- `SOCKS` não está nos domínios com guia ativo (`/catalog/charts/MLB/configurations/active_domains`).
  A meia validou com `SIZE` em texto ("39-43", "Único", "24-27", "2 a 4 Anos"), sem guia.

## Decisão

1. **Grade Tamanho único**: um valor só, "Único", e só para adulto (gênero infantil fica fora). Ela
   **sempre** equivale a P, M e G no filtro do ML, e a medida é a do M da tabela da família do domínio:
   peito 96 cm; quadril 102 cm (feminino) ou 100 cm (masculino/unissex); sem guia, o "Único" vai no
   atributo de tamanho do domínio (`SIZE`, ou `CLOTHING_LOT_SIZE` no kit de roupa). Não existe faixa
   escolhida pelo operador.
2. **Três grades de meia, todas de lista fechada** (texto livre recusado: grafias diferentes virariam
   tamanhos diferentes na Reposição):
   - Meia adulto: `34-38`, `35-39`, `39-43`, `39-44`, `40-46`, `44-46`
   - Meia infantil por idade: `2 a 4`, `4 a 6`, `6 a 8`, `8 a 10`, `10 a 12` anos
   - Meia infantil por numeração: `16-19`, `20-23`, `24-27`, `28-31`, `32-35`

   Meia vai para `SOCKS` sem guia, com a faixa crua em `SIZE`. Meia de uma faixa só é uma família de
   um tamanho, e nunca usa "Único".
3. **As quatro grades novas ficam no tipo Roupa.** Não há tipo de produto novo nem mudança em
   `tipos_produto_habilitados`.
4. **Só cadastros novos.** Família já publicada com "M" no lugar do único (Zaven MLB7998870932) não
   é convertida nesta entrega. A conversão de publicados fica para outra fatia, com teste no ML antes.
5. Fora do escopo: meia de bebê (meses, categoria Bebês) e kit de pares de meia.

## Consequências

- O CHECK de `familias.grade_tamanho` e o de `ml_size_charts.grade_tamanho` ganham 4 valores, via
  `supabase migration new` + `db push` (ADR-0043).
- A mensagem `MOTIVO_UNICO` de `_shared/ml/size-chart.ts` e o comentário de `TAMANHOS_ROUPA` deixam de
  ser verdade e saem.
- Os charts 14966289 e 14966395 já existem na conta Zaven e podem ser reaproveitados pelo cache
  `(connection_id, domain_id, genero, grade_tamanho)`.
