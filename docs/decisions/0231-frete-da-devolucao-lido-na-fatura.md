# ADR-0231 — Frete de venda devolvida vem da fatura do ML

- **Data:** 2026-12-28
- **Status:** aceito (escopo parcial + total aprovado pelo Diego em 28/12/2026)
- **Relacionados:** ADR-0038 (fonte única), ADR-0042 (líquido econômico), ADR-0159 (métricas materializadas), ADR-0230

## Contexto

`frete_vendedor` vem de `/shipments/{id}/costs`, que não muda depois da devolução. A fatura do ML muda. Medido em 28/12/2026:

- **12 envios com devolução parcial:** em 3 o ML cancelou o frete de ida (R$ 71,71) e a tela mostrava prejuízo que não
  existiu; em 4 cobrou tarifa de devolução (R$ 90,94) que o app não registrava.
- **Amostra de devoluções totais:** as entregues podem deixar frete de ida e tarifa de devolução com a loja; o app contava
  zero. As canceladas antes do envio não têm cobrança, embora guardem cotação em `frete_vendedor`.
- **O motivo não decide:** dos 5 envios parciais com arrependimento, 2 não tiveram o frete cancelado.

## Decisão

1. **Fonte:** `GET /billing/integration/group/ML/order/details?order_ids=…`. Lançamentos lidos: `CXDE` (frete de ida),
   `BXDE` (cancelamento dele), `CXDED` (tarifa de devolução) e `BXDED` (cancelamento dela; não observado, tratado por simetria).
2. **Gravação:** uma linha por **envio** em `ml_envio_fatura` (cobrado, cancelado, devolução), porque é do envio que a fatura
   fala. Os pedidos leem pelo campo calculado `ml_vendas.frete_fatura`. A primeira versão copiava os valores em cada pedido
   e foi descartada na revisão: troca de envio ou irmão novo deixava cópias divergentes. Nulo = fatura não lida → conta antiga.
   Só o worker novo escreve.
3. **Frete de ida efetivo** = `frete_vendedor × (1 − cancelado ÷ cobrado)`. Usa a proporção, não o valor da fatura: em 2 envios
   `CXDE` era maior que `frete_vendedor` e a causa não foi provada (hipótese: parte paga pelo comprador).
4. **Devolução parcial** (envio com algum pedido faturável): frete efetivo + tarifa de devolução entram no rateio
   (`ratearLiquidoPorFrete`), logo no líquido de todas as telas.
5. **Devolução total** (nenhum pedido faturável): a perda é o frete de ida efetivo, **só se a fatura mostrar a cobrança**, mais
   a tarifa de devolução. Reduz lucro, markup e margem. **Não** reduz bruto, líquido, "a liberar" nem "a sacar": não há
   venda a receber, e a fila de saque não pode mudar por uma venda cancelada. No detalhe, sai abaixo do "Líquido após ML".
   Quem decide se o envio é todo devolvido é o banco (`com_venda`, calculado na hora dentro de `frete_fatura`): a tela lê recortes por origem e data
   que podem trazer só o pedido cancelado.
6. **Fila única:** o limite do ML é 5 chamadas/min e vale para o aplicativo inteiro (6 lojas em paralelo: 5 receberam 429, às
   vezes embrulhado em HTTP 400). Um agendamento por hora faz até 4 chamadas de até 20 pedidos, sem um job por loja, em
   rodízio (a loja tentada há mais tempo primeiro); no primeiro 429 a rodada para. A mesma fila faz a carga do histórico.
7. **Releitura:** no máximo 1×/dia, enquanto houver reclamação aberta há menos de 120 dias ou fechada/recebida há menos de 45.
   Resposta incompleta não vira zero: mantém o valor e volta em 7 dias. Chamada que falhou volta em 6 h. Se o envio
   ganhou ou perdeu pedido durante a consulta, a resposta é descartada. Envio que mudou de pedidos volta à fila na rodada seguinte.
8. **Caches:** a cada rodada, o worker confere se algum envio ganhou ou perdeu a última venda e marca os pedidos irmãos como
   alterados. Tela já aberta e mês em cache podem levar até 1 h para refletir; leitura nova já vem certa.

## Consequências

- O lucro de meses fechados muda, para mais ou para menos (aceito pelo Diego). `atualizado_em` só avança quando um valor muda,
  o que invalida o cache mensal (ADR-0159) e avisa o poll das telas.
- Um mês fechado pode mudar até 45 dias depois do fim da devolução.
- Venda cancelada **sem** reclamação (`tem_devolucao = false`) fica fora: não foi medida.
- Se `CXDE` não cobrir outra logística (Full, Flex), nada muda para ela: sem cobrança na fatura, vale o `frete_vendedor`.
- Limite que continua (já valia para o frete, ADR-0042): quando pedidos do MESMO envio caem em recortes diferentes, cada recorte
  conta o frete do envio inteiro. Somar dois recortes conta duas vezes; ver tudo junto conta uma.
