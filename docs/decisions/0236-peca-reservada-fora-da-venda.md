# ADR-0236 — Peça reservada para o Full sai da venda

**Status:** Aceito (desenho aprovado em 2026-12-29 como entrega 2 do [ADR-0235](0235-plano-de-envio-ao-full.md); no ar em 2026-12-30, teste real pendente)
**Data:** 2026-12-30
**Decisor:** Diego
**Relacionado:** [ADR-0094](0094-estoque-unico-cadastro-manual.md) (push absoluto), [ADR-0223](0223-protecao-do-estoque-full.md),
[ADR-0224](0224-espelho-estoque-casa-cd-full.md) (a casa baixa na recepção do CD), [ADR-0234](0234-aviso-de-estoque-divergente.md)

## Contexto

O PubliAI manda ao Mercado Livre todo o estoque da casa, como número absoluto. A peça reservada num plano de envio ao Full continua à
venda: pode ser vendida depois de sair no caminhão. Por isso a ação de despachar não existia.

## Decisão

1. **Vendável = máx(0, casa − reservado)**, com reservado = itens de plano `reservado` ou `despachado`. A casa (`variacoes.estoque`) não muda.
2. **Fonte única** `_shared/estoque/reserva-full.ts`, aplicada na leitura do saldo, nunca no conector: CREATE e UPDATE
   (`aplicarEstoqueDerivado`), split, convergência User Products, push rápido, conferência de estoque, migração preço por variação e
   reativação de Kit Virtual. Falha ao ler a reserva lança: nada é enviado e o job repete.
3. **Kit vinculado e Kit Virtual** derivam da base já descontada. **Kit com variação** não: a saga confere o saldo pelo ledger e travaria.
   Kit com variação não nasce sobre peça reservada, e peça de kit com variação não é reservada.
4. **Fila durável** `envios_full_push`: gatilhos do banco marcam o SKU quando a reserva começa, muda ou acaba, na mesma transação. A edge
   `reposicao` enfileira o push só desses SKUs logo depois. `aplicado_em` só é gravado pelo worker quando o ML aceitou o envio daquele
   pedido; a `reconciliar-estoque` reenvia tudo que não foi confirmado.
5. Produto com diferença de estoque avisada e aberta (ADR-0234) não é reservado: o push escreveria por cima da mudança feita no ML.
   Ao reservar, a quantidade no ML também é lida **ao vivo** e precisa ser igual à da casa: diferença é venda ainda sem baixa.
6. **Despachar** exige nenhuma atualização do anúncio em andamento (ela gravaria o número antigo ao terminar), tudo conferido, sem falta em casa, anúncio com o mesmo número, envio da reserva **confirmado** e, depois disso, **ao vivo no ML**, quantidade à
   venda menor ou igual à vendável em cada item. Se não bater, o push é pedido de novo e o despacho é recusado. Item não lido recusa sem pedir push.
7. Plano despachado não muda nem é cancelado. "Desfazer despacho" volta para reservado. O desconto continua até a chegada ao Full.
8. Vendável zero pausa o anúncio (o ML pausa por falta de estoque e religa quando o saldo sobe). Consequência já aceita no ADR-0235.

## Alternativas recusadas

- Descontar no conector: ele não conhece organização nem banco, e a conferência pós-publicação acusaria diferença falsa.
- Baixar a casa ao reservar ou despachar: descontaria duas vezes com o ADR-0224 e distorceria inventário e reposição.

## Limites conhecidos

- O encerramento do plano (parar de descontar) nasce junto com a baixa da casa na recepção (ADR-0224), **na mesma transação**. Até lá, quem
  contar o estoque sem as peças despachadas verá o desconto dobrado: anuncia de menos, nunca de mais. A tela pede para não contar nem ajustar.
- Valem para todo push de estoque, não só para o do Full, e ficam como estão: em anúncio com variações dentro (legado), o push regrava as
  outras cores com a quantidade lida segundos antes; e variação sem o código do vendedor no ML não recebe estoque. No segundo caso o
  despacho recusa até o item sair do plano.
- Venda no ML entre a leitura ao vivo e o push da reserva, ou ainda sem baixa quando o plano é cancelado, tem o mesmo risco de qualquer
  ajuste de estoque. A conferência do ADR-0234 acusa.
- Venda em outro canal entre a leitura ao vivo e a gravação do despacho: o anúncio fica com o número antigo até o push dessa venda, como em
  qualquer venda cruzada.
- Retirar da família e readicionar uma cor com peças reservadas: o item volta ativo com o saldo antigo por instantes, até a reposição da
  mesma operação. É o fluxo de todas as lojas; falha transitória repete o job, e a conferência do ADR-0234 acusa.
- Kit Virtual criado depois da reserva, sobre peça reservada inteira: o ML pausa o kit, e ele não religa sozinho se o plano for cancelado.
- Vendável que chega a zero por venda, com reserva ativa, não gera o aviso de "estoque zerado": a casa ainda tem peças.
