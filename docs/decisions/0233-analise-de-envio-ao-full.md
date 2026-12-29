# ADR-0233 — Análise de envio ao Full

**Status:** Aceito (desenho aprovado em 2026-12-28; no ar em 2026-12-28)
**Data:** 2026-12-28
**Decisor:** Diego
**Relacionado:** [ADR-0207](0207-reposicao-de-estoque-e-pedido-de-compra.md) (velocidade por SKU; "separação de estoque Full" estava fora da v1),
[ADR-0218](0218-views-salvas-e-filtros-facetados-publicados.md) (tabelas), [ADR-0223](0223-protecao-do-estoque-full.md) (proteção do Full), [ADR-0224](0224-espelho-estoque-casa-cd-full.md) (espelho casa × CD)
**Desenho:** [`2026-12-28-envio-full-analise-design.md`](../superpowers/specs/2026-12-28-envio-full-analise-design.md)

## Contexto

O operador precisa decidir quanto mandar ao CD por cor e tamanho sem abrir as métricas de cada anúncio. A Reposição já calcula a
velocidade de venda por SKU. Boa prática informada: 45 a 60 dias de giro no CD e 10 a 20 unidades de mínimo.

## Decisão

1. **Aba "Envio ao Full" na Reposição**, atrás do módulo `reposicao`. Reusa a velocidade do ADR-0207, sem segunda conta de demanda.
2. **Giro** de 30, 60 (padrão, recomendado) ou 90 dias, ou personalizado de 1 a 120. Vale para todos os produtos.
3. **Mínimo de 15 unidades por produto**, não por variação, dividido pelo giro das variações. Variação com estoque leva pelo menos 1.
4. **Nunca sugere mais do que há em casa.** O que o giro pede além disso vira "Falta" e pode ir ao rascunho de compra. O mínimo não
   gera compra.
5. **Sem sugestão** para produto já no Full, produto que compõe kit ou logística não lida. A logística é lida ao vivo, não guardada. Conta também a cópia de catálogo (`item_relations`). O saldo `meli_facility` por user product não é lido (seria uma chamada por variação): fica para o espelho casa × CD (ADR-0224).
6. **Limite do envio digitado** pelo operador: não foi encontrado na API do ML.
7. **Só análise:** não escreve no ML, não cria envio e não move estoque.

## Alternativas descartadas

- Menu próprio ou colunas no Estoque: repetem dados ou sobrecarregam uma tela de consulta.
- Mínimo por variação: na org piloto pediria 4.072 un. com 1.226 em casa.
- Usar a sugestão do ML na v1: ignora o estoque da casa e só apareceu em item já registrado no Full (3 de 20 lidos).

## Consequências

- Sem migration. Só a edge `reposicao` é redeployada.
- Produto no Full fica sem sugestão até haver saldo do CD (ADR-0224 ou a API de reposição do ML, a conferir com saldo real).
- Ajustes e seleção não são guardados; giro e limite ficam no navegador.

## Emenda 1 (2026-12-29): a tela abre só com o que enviar

No primeiro uso real, enviar e comprar na mesma grade confundiram o operador. Ideal, falta, cores sem estoque e produtos sem
nada a enviar ficam atrás da chave "Mostrar o que falta comprar", desligada por padrão. O cálculo não muda.
