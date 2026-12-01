# Aderir com kit: preço real do avulso — design curto (2026-12-01)

## Por quê
Ao definir o preço do kit vinculado numa promoção, o operador precisa saber quanto o avulso da base custa **hoje**
(cheio ou em promoção). O kit só faz sentido se sair mais barato que N × esse preço. O bloco atual ("Produto
unitário", 15/11) só lia o `price` base e simulava o mesmo −% do kit no avulso: não mostrava a promoção real e
confundia (parecia que o desconto seria aplicado no avulso).

## O que muda
- Backend (`operacoes-massa`, etapa `unitario_kit`, só leitura): passa a ler `GET /items/{base}/sale_price`
  (`lerSalePriceML`). Devolve `preco_atual` (o que o comprador paga) e `preco_regular` (o "de" quando há promoção;
  null = sem promoção). Sai a simulação (`precoNormal`, `precoComDescontoDoKit`, `projetar`). Pedido só precisa de
  `ml_item_id` (campos extras são ignorados).
- Tela (bloco "Produto unitário"): mostra o preço de hoje com a etiqueta "sem promoção" ou "em promoção (de R$ X)" e
  compara: `N avulsos = N × preco_atual · kit R$ K = R$ K/N por un → Y% mais barato`. Kit ≥ N × preco_atual → linha
  vermelha "kit não compensa". A comparação é feita na tela, então digitar o preço não chama o servidor de novo.

## Decisões
- Comparação usa só o preço de promoção do avulso quando houver (decisão do Diego). Sem promoção → preço cheio.
- Lucro/margem do avulso saem do bloco (decisão do agente): não servem ao objetivo e custavam leituras no ML.
- Só aviso visual; não bloqueia o Executar.

## Abordagens consideradas
1. **Ler `/sale_price` no servidor e comparar na tela (escolhida)** — 1 leitura no ML, reaproveita `lerSalePriceML`.
2. `/items/{id}/prices` — traz faixas e datas, mais do que o necessário.
3. Manter a simulação e só acrescentar o preço real — bloco mais longo e a parte que confundia continua.
