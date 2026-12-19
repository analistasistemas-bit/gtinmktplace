# Espelho do estoque casa × CD do Full — desenho

**Data:** 2026-12-16 · **ADR:** [0224](../../decisions/0224-espelho-estoque-casa-cd-full.md) · **Antecede:** [ADR-0223](../../decisions/0223-protecao-do-estoque-full.md) (branch 1, no ar)
**Status:** desenho aprovado pelo Diego em 2026-12-16; código só depois do 1º envio real da org piloto ao CD.

## Intenção

A org piloto usa o Mercado Envios Full. Às vezes manda todo o estoque de um produto ao CD do ML, às vezes só parte (o ML limita o
espaço). A parte que fica em casa fica **parada** esperando o próximo envio. Regra do dono: **nada manual de controle de estoque.**

Depois da branch 1 o app não estraga mais o estoque do Full, mas só enxerga a casa: as unidades enviadas ao CD continuam contando
em casa, e reposição e inventário fiscal ficam errados. A branch 2 faz o app saber sozinho quanto está em casa e quanto está no CD.

**Sucesso:** depois de um envio ao CD, sem ninguém digitar nada, a casa cai o que o ML recebeu, o CD mostra o saldo do ML, a
reposição e o inventário veem casa + CD separados.

## Fatos de uso (respostas do Diego, 2026-12-16)

1. Produto que vai ao Full **só vende pelo Full** (não há anúncio com envio próprio do mesmo produto). Logo, unidades em trânsito
   contando como casa não geram venda a mais.
2. **Divergência** (enviou 30, ML recebeu 28): a diferença sai da casa automaticamente como "perda no envio ao CD", com aviso.
   Se a API não informar a quantidade enviada, a diferença fica em casa até a próxima contagem de inventário.
3. **Retirada do CD** (ML devolve à casa): volta a contar na casa quando o ML registrar a retirada, automático e com aviso.

## Objetivos

- Casa baixa sozinha quando o ML confirma o recebimento no CD.
- Saldo do CD guardado no app, sempre copiado do ML (nunca calculado pelo app).
- Perda no envio e retirada do CD lançadas na casa automaticamente, com aviso.
- Reposição e inventário fiscal enxergam casa + CD, separados.

## Não-objetivos

- Criar envio ao CD, agendar ou gerar etiquetas (a API do ML não permite; é feito no painel do ML).
- Multi-origem (`warehouse_management`) e kit + Full (seguem bloqueados pelo ADR-0223).
- Destravar kit preso em `encerrar` (pendência do ADR-0223, fora deste escopo).
- Estoque genérico por local (abordagem B, descartada).
- Perda no envio ao CD no pacote do contador (ADR-0181): fica como movimento interno com custo; o pacote entra numa entrega
  futura (decisão do Diego, 2026-12-16).

## Anti-objetivos (falha mesmo que "funcione")

- Pedir ao operador para digitar, conferir ou confirmar movimentos de estoque.
- Escrever quantidade no ML para item Full (regra do ADR-0223 continua).
- Aplicar a mesma operação do ML duas vezes, ou deixar a casa negativa em silêncio.
- Qualquer mudança de comportamento para org sem Full.

## Abordagens

| | Como | Troca | Decisão |
|---|---|---|---|
| **A** | Tabela nova com o saldo do CD por SKU + tabela das operações do ML; a casa segue em `variacoes.estoque` e ganha motivos novos em `estoque_movimentos` | Mexe pouco no que funciona; histórico do CD guardado. Específico do Full do ML | **Escolhida pelo Diego** |
| B | Estoque por local (casa, CD) para todo SKU, refazendo RPCs e telas | Genérico, mas reforma o estoque estável para um caso que não existe | Descartada |
| C | Não guardar o CD; ler do ML a cada cálculo | Estoura limite de consultas e o inventário fiscal fica sem saldo por data | Descartada |

## Como funciona (abordagem A)

Revisado em 2026-12-16 após revisão independente (Codex gpt-6.3-astra high e Grok 4.7 xhigh, ambos "aprovar com ajustes").

### Dados

- **Vínculo e saldo do CD** (tabela nova, por org + `inventory_id`): SKU canônico (`variacoes.codigo`), `item_id` e variação,
  quantidade disponível, não disponível **com a composição por estado** como o ML devolve, `lido_em`. Só é escrito a partir de
  leitura do ML (`/inventories/{id}/stock/fulfillment`). Uma leitura só grava se for mais nova que a gravada (ver Concorrência).
- **Foto diária do CD** (tabela nova, por org + SKU + dia BRT): último saldo lido do dia. É a **única** fonte do saldo do CD por
  data (reposição e inventário). Dia sem leitura repete o último saldo conhecido, marcado como "sem leitura".
- **Operações do CD** (tabela nova): uma linha por `operation_id` do ML (único por org), tipo, quantidade, `inventory_id`, data
  do ML, corpo bruto e **estado**: `pendente` | `aplicado` | `sem_efeito` | `sem_efeito_contagem`. Serve para idempotência e
  auditoria; não é fonte de saldo.
- **Casa:** continua `variacoes.estoque`, escrita só por RPC. Motivos novos em `estoque_movimentos`: `envio_cd`,
  `perda_envio_cd`, `retirada_cd`. **Uma referência por movimento:** `ml:fbm:<operation_id>:envio`, `:perda`, `:retirada`
  (o índice único `(org_id, referencia_externa)` aceita só um movimento por referência).
- RLS: leitura para membros da org; escrita só `service_role`. Migrations pelo caminho do ADR-0043.

### Aplicação atômica (uma RPC nova)

Uma única RPC transacional recebe a operação já lida do ML e, na mesma transação: grava (ou relê) a linha da operação, trava a
variação canônica, aplica todos os movimentos da casa daquela operação e marca o estado final. Assim não existe "operação
gravada sem efeito aplicado".

- Operação sem SKU canônico resolvido (vínculo ainda não descoberto ou ambíguo) ou de tipo desconhecido: fica `pendente`, sem
  mexer na casa. A conferência diária reprocessa todo `pendente`. Tipo desconhecido gera log/aviso para análise.
- Operação já `aplicado` / `sem_efeito*`: a RPC devolve duplicata sem efeito.
- A releitura do saldo do CD fica **fora** da transação, com retentativa própria.

### Entradas

1. **Webhook** `fbm_stock_operations`: nova rota em `ml-webhook` para um worker novo, que lê a operação no ML e chama a RPC.
   O tópico entra na lista de reprocessar-no-duplicado (`reenfileirar-mensagens.ts`), para não repetir o bug de `orders_v2`
   (08/12/2026), e de todo modo a conferência cobre o que se perder.
2. **Conferência diária** (fan-out por org, ADR-0173): `operations/search` dos `inventory_id` vinculados desde a última
   conferência (com folga), reprocesso dos `pendente`, releitura de todos os saldos e gravação da foto do dia.
3. **Descoberta dos itens Full**, independente de vínculo já existir (resolve o 1º envio, que acontece antes do código):
   - na carga inicial, varre os anúncios ML publicados da org e lê `shipping.logistic_type` e `inventory_id` (por variação,
     quando houver) em lote;
   - depois, roda de novo quando chega evento de `inventory_id` desconhecido e numa passada semanal.
   - Org sem nenhum item Full não dispara mais nenhuma leitura além da descoberta.
   - O push continua lendo a logística ao vivo (ADR-0223 intocado); o vínculo é só do espelho.
4. **Carga inicial no deploy:** descoberta + conferência cobrindo desde o 1º envio. Roda primeiro em **modo ensaio** (só
   relatório para o Diego), depois aplica.

### Efeito de cada operação na casa

| Operação do ML | Casa | Aviso |
|---|---|---|
| Recepção no CD (inclusive unidades recebidas avariadas ou sem cobertura fiscal: saíram de casa) | − recebido (`:envio`) | não |
| Remessa encerrada com enviado > total recebido (só se o ML informar enviado **e** encerramento da remessa) | − diferença (`:perda`) | sim |
| Retirada **entregue** (só o evento de entrega; reserva e cancelamento de retirada não mexem) | + quantidade (`:retirada`) | sim |
| Venda Full, devolução de cliente ao CD, ajuste interno do ML, outras | nenhum (só relê o saldo do CD) | não |

- **Recepções parciais** (30 enviadas chegando como 20 + 10): perda só é calculada no encerramento da remessa, nunca por
  recepção.
- **Contagem sobreposta** (evita baixa dupla): se o SKU teve contagem de inventário ou ajuste manual dentro da janela de dúvida
  da recepção, a operação fica `sem_efeito_contagem`, a casa não baixa e o Diego recebe aviso. A falha é para o lado seguro já
  aceito ("fica em casa até a próxima contagem"). A janela começa na data de criação/despacho do envio se o ML informar; se não,
  num prazo de trânsito medido no 1º envio real (Não confirmado). **Pedido operacional:** não fazer contagem de inventário dos
  SKUs do Full entre o 1º envio e a entrada no ar.
- A casa nunca fica negativa: a RPC aplica no máximo o saldo, grava `quantidade_pedida` × `quantidade` e avisa a diferença.
- Esses movimentos não geram push útil: o produto só vende pelo Full e o push já pula item Full (ADR-0223).

### Concorrência

- Leituras de saldo do CD são serializadas por org + `inventory_id` (trava no banco) e só gravam se `lido_em` for mais novo que
  o gravado: uma resposta atrasada da conferência não sobrescreve a leitura mais nova do webhook.
- A foto do dia é o último saldo gravado até 23:59 BRT.

### Leitores

- **Reposição** (`_shared/reposicao/dados.ts`, `calculo.ts`) separa dois números:
  - **Total da org** = casa + CD (todas as unidades que ainda são da org): base da **sugestão de compra**.
  - **Vendável** = o que o canal consegue vender: para SKU no Full, é o CD disponível (a casa está parada, não vende); para os
    demais, a casa como hoje. Base da **ruptura** (`calculo.ts:415`) e dos dias "com estoque" da demanda (`calculo.ts:100`),
    usando a foto diária para os dias passados.
  - Casa > 0 com CD vendável = 0 aparece como ruptura comercial com indicação "estoque parado em casa" (sinal para o próximo
    envio), não como necessidade de compra.
  - **Demanda Full** vem de `ml_vendas_itens` de pedidos pagos e não cancelados, deduplicada por pedido + SKU. **Nunca** por
    `baixar_estoque` (gravaria `venda` e baixaria a casa, contra o ADR-0223).
  - Dias antes da 1ª foto: CD = 0, distorção aceita até a janela encher.
- **Inventário fiscal** (ADR-0181): `envio_cd` e `retirada_cd` são **transferência**, não saída: o cálculo do inventário
  (`inventario_calcular`, replay do ledger) carrega a parte "com nota" junto da unidade para o CD e de volta, em vez de cortá-la.
  O CD aparece como linha separada (estoque em poder de terceiros), com quantidade da foto da data e a parte com nota que
  acompanhou. Conta disponível + não disponível, exceto estados que o ML declare perdidos/indenizados.
- **Tela de estoque:** saldo do CD só leitura ao lado da casa, com "lido em".

## Confirmado com dados reais (2026-12-19, sonda só leitura numa org com 1 item Full)

212 operações em 60 dias, 1 `inventory_id`, item sem variações.

- **Vínculo SKU ↔ CD resolvido:** `GET /items` traz `inventory_id`; `/inventories/{id}/stock/fulfillment` devolve `total`,
  `available_quantity`, `not_available_quantity`, `not_available_detail[{status, quantity}]` e
  `external_references[{type:item, id, variation_id}]`.
- **`operations/search`:** no máximo 60 dias por consulta (HTTP 400 "Date range can't be greater than 60 days"). Consultas de até
  13 meses atrás são aceitas (HTTP 200), mas a profundidade real do histórico segue sem prova (não havia operação antiga).
- **Cota apertada:** ~10 consultas seguidas já devolvem HTTP 429 `over_quota`. A conferência diária precisa ser enxuta (uma
  janela por dia, backoff) e não pode varrer meses a cada rodada.
- **Formato da operação:** `id`, `date_created`, `type`, `detail` (variação), `result` (**saldo resultante** completo do CD),
  `external_references` (`shipment_id` em venda/cancelamento, `inbound_id` em `TRANSFER_DELIVERY`), `inventory_id`.
  Como cada operação já traz o saldo resultante, a ordem por `date_created` resolve leitura atrasada sem trava extra.
- **Tipos vistos:** `SALE_CONFIRMATION` (159), `TRANSFER_DELIVERY` (31), `TRANSFER_RESERVATION` (19), `ADJUSTMENT` (2),
  `SALE_CANCELATION` (1). **Nenhum `INBOUND_RECEPTION` e nenhuma retirada** na janela.
- **Como a mercadoria do vendedor aparece:** as unidades entram no `total` como não disponíveis com status `transfer` e passam a
  disponíveis por `TRANSFER_DELIVERY` com `inbound_id`. O **mesmo par** reserva/entrega também move unidades **dentro** do ML
  (27 unidades reservadas e reentregues, sem mudar o `total`). Logo, `TRANSFER_DELIVERY` **não** pode ser tratado como
  "recepção do vendedor" (contaria transferências internas).
- A 1ª operação da janela já mostrava `total` 214 com 213 em `transfer`: a entrada das unidades no `total` **não** apareceu
  como operação própria.
- `/inbounds/{id}` responde HTTP 403 para o app (e variantes 404): a quantidade **enviada/declarada** não está acessível. A perda
  automática (item 5 do ADR) tende a não ser possível; vale o caminho "fica em casa até a próxima contagem".

- **Linha do tempo da 1ª remessa observada:** 214 unidades passaram de `transfer` a disponíveis em 10–11/11 (4 `inbound_id`:
  33 + 45 + 135 + 1). Elas **já estavam no `total`** (como `transfer`) antes de 10/11, e a subida do `total` **não gerou
  operação**: só aparece comparando o saldo. De 17/11 em diante, transferências internas de 1–2 unidades (também com
  `inbound_id` novo) não mudaram o `total`; só as vendas o baixaram. Logo, detectar a chegada = comparar o `total` lido com o
  último conhecido (não esperar evento).

### Consequência para o desenho (a validar no 1º envio da org piloto)

- **Proposta:** a casa baixa pelo **aumento do `total` do CD** que não vem de venda cancelada/devolução (transferências internas
  não mudam o `total`; vendas diminuem). Isso substitui "operação de recepção", que não existe na prática observada.
- **A medir no 1º envio da org piloto:** em que momento o `total` sobe (criação do envio no painel, despacho, chegada ao CD) e
  se essa subida gera alguma operação ou só aparece no saldo. Se subir antes da chegada física, a casa baixaria com a carga
  ainda em trânsito (aceitável: o produto só vende pelo Full).

## Não confirmado (o 1º envio real e a documentação oficial respondem antes do código)

Itens marcados (Astra) foram citados pelo revisor Codex com link para a documentação oficial; a página bloqueou leitura
automatizada (HTTP 403) e **não foram conferidos**.

- Payload do webhook `fbm_stock_operations` e GET da operação por id (Astra: documentado na página de notificações).
- Tipos de operação. Astra: `withdrawal_reservation`, `withdrawal_cancelation`, `withdrawal_delivery`; recepções de unidades
  danificadas ou sem cobertura fiscal.
- Histórico do `operations/search`. Astra: 12 meses de histórico, no máximo 60 dias por consulta, vários `inventory_id` por
  vírgula. Se confirmado, **não há prazo de 60 dias para o deploy**; senão, o deploy precisa sair em até 60 dias da 1ª recepção.
- Se a recepção traz a quantidade **enviada** e um sinal de remessa encerrada (decide se a perda é automática).
- Data de criação/despacho do envio ao CD, ou o tempo real de trânsito (define a janela de dúvida da contagem).
- `inventory_id` por variação (Astra: sim, quando há variações) e ligação com o SKU no catálogo da org piloto.
- Estados do "não disponível" e quais significam unidade perdida/indenizada.
- Se a conta tem a tag `warehouse_management` (multi-origem; se tiver, o ADR-0223 precisa ser revisto antes).

## Deixado para o construtor

- Nomes de tabelas, colunas, RPC e worker; forma do aviso (usar o mecanismo de alerta ao operador que já existe).
- Detalhe de UI da coluna CD (seguir o padrão de tabela do ADR-0218).
- Ordem das fatias, desde que a carga inicial (ensaio + aplicação) rode antes de a reposição passar a somar o CD.
