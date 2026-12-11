# ADR-0221 — Eixo de variação da categoria quando ela não tem COLOR

**Status:** Aceito (2026-12-11)
**Data:** 2026-12-11
**Decisor:** Diego
**Relacionado:** [ADR-0088](0088-publicacao-user-products-multi-item.md) (família User Products), [ADR-0157](0157-update-user-products-propaga-atributos-divergentes.md) (delta de atributos no UPDATE), plano `docs/superpowers/plans/2026-09-20-grade-picker-cor-value-id.md` (CHILD_PK monta o seletor).

## Contexto

O publish User Products manda o valor de cada variação sempre em `COLOR` (`_shared/ml/publicar.ts`,
`atributoVariacaoPlano`). O ML monta o seletor da página `/up/MLBU…` pelos atributos `CHILD_PK` com
tag `allow_variations` **da categoria**. Em categoria sem `COLOR`, o ML aceita o `COLOR` como texto
livre, agrupa os itens na mesma família, mas a página mostra uma opção só, sem seletor.

Caso real (2026-12-11, AVIL): Kit de Costura Búfalo, categoria `MLB277581` (Kits de Costura), 3 SKUs
Coração / Retangular / Circular. O único eixo da categoria é `THREADS_COLOR` ("Cor das linhas",
`CHILD_PK`, `allow_variations`, `defines_picture`, texto livre). Corrigido à mão com
`PUT /items/{id} {attributes:[{id:'THREADS_COLOR', value_name}]}`: 200 nos 3, seletor apareceu
(em texto, sem miniatura: valor fora do dicionário), e o ML **moveu os 3 para um `family_id` novo**
(vínculo local regravado à mão).

## Decisão

1. Categoria **com** `COLOR`: nada muda.
2. Categoria **sem** `COLOR` e com **exatamente um** atributo `allow_variations` fora dos de tamanho
   (`SIZE`, `FILTRABLE_SIZE`, `SIZE_GRID_ID`, `SIZE_GRID_ROW_ID`, `CLOTHING_LOT_SIZE`): esse atributo é o
   eixo. O item leva o valor da variação **nele e em `COLOR`** (mantido: o ML aceitou os dois, e
   `descobrir-familia-up` identifica irmãos por `COLOR`).
3. Zero ou mais de um eixo: comportamento atual, com aviso no log.
4. O eixo é por SKU: sai da ficha da família e da ficha herdada do irmão antes de montar o item, e
   sai do delta de atributos do UPDATE (senão um valor de família apagaria o seletor e
   desagruparia a família).
5. Vale para o CREATE (`publicar-familia-up`, que também atende o kit com variação) e para a cor nova
   no UPDATE (`atualizar-familia-up`). O valor vai só por nome (sem `value_id`).

## Fora de escopo

- Anúncio legado com `variations[]` (`attribute_combinations`).
- Produto único (sem cor na variação: nada é enviado no eixo).
- Miniatura no seletor: o Diego preferiu manter o texto a atribuir uma cor do dicionário que não é
  dado da planilha.
- Anúncios já publicados nessas categorias: só a família do caso real foi corrigida.

## Consequências

- Próximas famílias em categorias como Kits de Costura saem com seletor.
- O schema da categoria já é lido nesses dois caminhos (cache Redis 30 dias): sem chamada nova ao ML.
- Corrigir anúncio antigo exige PUT no eixo, que muda o `family_id` no ML: regravar
  `anuncios_externos_itens.family_id` depois.
