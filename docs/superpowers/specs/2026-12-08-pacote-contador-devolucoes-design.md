# Pacote do contador — seção de Devoluções (design curto)

Data: 2026-12-08 · ADR base: 0181 (adendo a escrever antes do código)

## Intenção
O contador emite as notas de devolução das vendas que voltaram. O pacote do mês (zip do ML) hoje não mostra
nenhuma devolução: a Zaven em 11/2026 teve 13 pedidos devolvidos com nota de venda autorizada e o relatório
dizia "Devoluções autorizadas: 0". A seção é a lista de trabalho do contador.

## Objetivos
- No relatório de vendas (PDF + xlsx), uma seção **Devoluções** com o que o contador precisa para emitir a nota de devolução.
- Base do mês = **mês em que o produto voltou** (decisão do Diego, 08/12): data de entrega do envio de retorno, em America/Sao_Paulo.

## Não-objetivos
- Emitir nota de devolução pelo PubliAI (o contador emite).
- Buscar no ML a nota de venda de meses anteriores (fica como "nota de outro mês" + data da venda).
- Conciliação geral vendas × notas (segue fora, aviso fixo continua).

## Anti-objetivos
- Data de devolução presumida ou extraída de texto livre: dado fiscal errado é pior que dado ausente.

## Abordagens
1. **Data de entrega do envio de retorno (escolhida pelo Diego).** `GET /post-purchase/v2/claims/{id}/returns` →
   `shipments[type=return].shipment_id` → `GET /shipments/{id}` → `status_history.date_delivered`.
   Medido em produção 08/12: claim do pedido 2000019425668162 → 23/11/2026 14:57 (-04:00), igual ao texto do ML.
2. Data do texto "O pacote chegou segunda-feira, 23 de novembro" — descartada: sem ano, redação muda.
3. `fechado_em` do claim — descartada: ML reembolsa antes da chegada (mesmo caso: fechou 17/11, chegou 23/11).

## Desenho
**Dado novo:** `ml_devolucoes.recebida_em timestamptz null` (migration via CLI). Preenchida no enriquecimento do
`sync-devolucao`/reconciliação quando o return tem envio `type=return` com `status = delivered`: 1 GET a mais
por claim, só até gravar (não relê depois de preenchida). Carga única para os claims já existentes com retorno entregue.
RLS: a da tabela já cobre (org).

**Relatório (front, `src/lib/pacote-contador`):** ao montar o pacote do mês, lê `ml_devolucoes` + `ml_vendas` +
`ml_vendas_itens` da org (RLS) e monta 3 blocos:
- **Produto voltou no mês** — `recebida_em` no mês → precisa de nota de devolução.
- **A caminho** — retorno aberto (envio de volta criado/postado, não entregue) no momento da geração.
- **Reembolsado sem retorno** — claim fechado no mês com reembolso e sem envio de volta (ex.: `coverage_decision`):
  tem nota de venda, produto não voltou; o contador decide o tratamento.

Colunas por linha: pedido ML, data da venda, nota de venda (número + chave se estiver no zip do mês — casada pelo
`xPed` do XML = order_id truncado em 15 dígitos; senão "nota de outro mês"), SKU, item, quantidade, valor, motivo,
data de chegada (bloco 1). Totais por bloco. PDF: nova página "Devoluções"; xlsx: aba "Devoluções".

## Decisões minhas (corrigíveis)
- Devolução parcial (`subtype return_partial`): mostra os itens do pedido e marca "parcial — conferir quantidade"
  com `claimed_quantity` quando o ML informa.
- Bloco "A caminho" é foto do momento da geração, não do fim do mês (o pacote é gerado depois do mês fechar).
- Pedido sem nota no zip e sem venda no banco: aparece mesmo assim, com o que houver.
- Seção sempre presente; vazia mostra "Nenhuma devolução no mês".

## Para o builder
- Ordem: adendo ADR-0181 → migration → enriquecimento + teste → carga única → leitura no front + relatórios + testes.
- `NotaRelatorio` passa a carregar os pedidos do `xPed` (hoje não carrega).
- Conferir cota de chamadas ML no enriquecimento (só claims com retorno entregue e `recebida_em` nula).
