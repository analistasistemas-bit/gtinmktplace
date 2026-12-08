# Pacote do contador — seção de Devoluções (design curto)

Data: 2026-12-08 · ADR base: 0181 (adendo a escrever antes do código) · Revisado pelo Fable 5.2 em 08/12 (RESSALVAS, incorporadas abaixo)

## Intenção
O contador emite as notas de devolução das vendas que voltaram (decisão do Diego, 08/12). O pacote do mês (zip do
ML) hoje não mostra nenhuma: a Zaven em 11/2026 teve 13 pedidos devolvidos com nota de venda autorizada e o
relatório dizia "Devoluções autorizadas: 0". A seção é a lista de trabalho do contador.

## Objetivos
- No relatório de vendas (PDF + xlsx), uma seção **Devoluções** com tudo que a NF-e de devolução precisa da nota
  original (finNFe=4 exige `refNFe` = chave de 44 dígitos).
- Base do mês = **mês em que o produto voltou ao vendedor**: `date_delivered` do envio de retorno, em America/Sao_Paulo.

## Não-objetivos
- Emitir a nota de devolução pelo PubliAI.
- Prescrever CFOP: o relatório mostra o CFOP original por item; o contador decide (1.202/2.202/1.411/2.411…).
- Envio não entregue que volta ao remetente sem reclamação e cancelamento depois da nota emitida: não geram
  claim; ficam para uma fase 2 (citar no aviso fixo da seção).
- Conciliação geral vendas × notas (segue fora).

## Anti-objetivos
- Data, quantidade ou valor presumidos. Sem o dado, a célula fica vazia e a linha marcada "conferir".
- Chave de nota escolhida por palpite (ex.: prefixo de pedido com 2 candidatos).

## Abordagens
1. **Data de entrega do envio de retorno (escolhida pelo Diego).** Medido em produção 08/12:
   `GET /post-purchase/v2/claims/{id}/returns` → `shipments[type=return].shipment_id` → `GET /shipments/{id}`:
   `status_history.date_delivered` (23/11 14:57, igual ao texto do ML) e `receiver_id` (= conta do vendedor nesse caso).
2. Data do texto "O pacote chegou…" — descartada: sem ano, redação muda.
3. `fechado_em` do claim — descartada: o ML reembolsa antes da chegada (fechou 17/11, chegou 23/11).

## Desenho

### Dados (backend)
`ml_devolucoes` ganha: `return_shipment_id bigint`, `recebida_em timestamptz`, `recebida_detectada_em timestamptz`,
`retorno_destino text` (`vendedor` | `outro`), `retorno_checado_em timestamptz`. Índice `(org_id, recebida_em)`.
- `lerReturn` passa a guardar `shipment_id` e não só o tracking.
- **Varredura própria** (etapa nova do reconciliar, lotes de 5 com cursor, `fetchML`, padrão de `enriquecerPendentes`):
  `return_shipment_id not null and recebida_em is null`, 1 GET `/shipments/{id}` por linha. Grava `recebida_em`,
  `retorno_destino` (`receiver_id` = conta → vendedor) e `recebida_detectada_em = now()`. Para quando o envio de
  retorno fica em status final sem entrega (cancelado/expirado → `retorno_checado_em`, sem data inferida) ou após
  60 dias da abertura. Não depende do claim, que fecha antes da chegada.
- **Nota da venda original:** `GET /users/{conta}/invoices/orders/{order_id}` (medido 08/12: 200 com chave de 44
  dígitos, número, série, emissão, itens, destinatário e dados fiscais). Buscada só para pedidos que entram na seção
  (dezenas por mês), guardada em cache (`ml_devolucoes` ou tabela própria — escolha do plano) para não repetir.
- Carga única limitada aos claims abertos desde 01/10/2026 (meses que o contador ainda vai receber); 404 → null com
  `retorno_checado_em`, nunca data inferida.

### Relatório (front, `src/lib/pacote-contador`)
Lê da org (filtro `org_id`, paginado) e agrupa por **(pedido, envio de retorno)** — claims do mesmo pedido viram uma
linha com os claims numa coluna. Blocos:
1. **Voltou ao vendedor no mês** — `recebida_em` no mês e destino vendedor → precisa de nota de devolução.
2. **Chegou em mês anterior, registrada depois** — `recebida_em` antes do mês e `recebida_detectada_em` no mês
   (não saiu no pacote do mês da chegada).
3. **Voltou para outro destino** (ex.: depósito do ML) — sem entrada no estoque do vendedor; o contador decide.
4. **Reembolsado sem retorno — o ML cobriu** e 5. **— o vendedor arcou**: separados por `return_status_money`/cobertura.
6. **A caminho** — informativo, fora dos totais, rotulado com data/hora da geração (muda se o pacote for refeito).

Colunas: pedido(s), claim(s), data da venda, **nota original** (chave, número, série, emissão — da API do Faturador),
destinatário (nome, CPF/CNPJ, UF), por item: SKU, descrição, NCM, CFOP original, CSOSN/CST, quantidade, valor
unitário e desconto da nota, valor reembolsado; motivo; data de chegada; e marca **"já tem nota de devolução
(chave X)"** quando uma nota de devolução do zip (finNFe=4) referencia essa chave — evita nota em dobro.
Devolução parcial: quantidade = `claimed_quantity`; sem ela, quantidade e valor vazios e "conferir".
Casamento com o zip do mês por `xPed` (order_id truncado em 15 dígitos) só como conferência; a fonte da chave é a API.
PDF: página "Devoluções"; xlsx: aba "Devoluções".

### ADR
Adendo ao ADR-0181: hoje ele diz que "a devolução de venda o Faturador do ML emite" e que ela "entra no mês de
emissão da nota". Passa a: o contador emite; o PubliAI entrega a lista pelo mês de chegada; nota de devolução já
emitida (no zip) é cruzada pelo `refNFe`.

## Decisões minhas (corrigíveis)
- 60 dias como teto da varredura; carga desde 01/10/2026.
- Blocos 4/5 separados por quem arcou; bloco 6 só informativo.

## Para o builder
- Ordem: adendo ADR → migration → `lerReturn` + varredura + teste → nota original por API + cache → carga única →
  leitura no front + relatórios + testes.
- `ler.ts` passa a guardar `refNFe` das notas de devolução e os pedidos do `xPed`.
- Cota: só claims com retorno; post-purchase dá 429 em ~1/3 das chamadas (`devolucoes-io.ts:14`).
