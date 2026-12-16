# Espelho do estoque casa × CD do Full — desenho

**Data:** 2026-12-16 · **ADR:** [0224](../../decisions/0224-espelho-estoque-casa-cd-full.md) · **Antecede:** [ADR-0223](../../decisions/0223-protecao-do-estoque-full.md) (branch 1, no ar)
**Status:** desenho aprovado pendente; código só depois do 1º envio real da org piloto ao CD.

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

### Dados

- **Saldo do CD** (tabela nova, por org + SKU): `inventory_id`, `item_id` (e variação, se houver), quantidade disponível e não
  disponível como o ML devolve, `lido_em`. Só é escrito a partir de leitura do ML (`/inventories/{id}/stock/fulfillment`).
- **Operações do CD** (tabela nova): uma linha por operação do ML (`operation_id` único por org), tipo, quantidade,
  `inventory_id`, data do ML, corpo bruto e o movimento de casa que ela gerou (se gerou). É a fonte de idempotência e o
  histórico do CD por data (inventário fiscal).
- **Casa:** continua `variacoes.estoque`, escrita só por RPC. Motivos novos em `estoque_movimentos`: `envio_cd`,
  `perda_envio_cd`, `retirada_cd`. `referencia_externa` = `ml:fbm:<operation_id>` (o índice único já existente impede duplicar).
- RLS: leitura para membros da org; escrita só `service_role`. Migrations pelo caminho do ADR-0043.

### Entradas (de onde vêm os eventos)

1. **Webhook** `fbm_stock_operations`: nova rota em `ml-webhook` (hoje o tópico não é roteado) para um worker novo. O worker
   busca a operação, grava em "Operações do CD", aplica o efeito na casa e relê o saldo do CD daquele `inventory_id`.
2. **Conferência diária** por org com Full: `operations/search` (janela de 60 dias do ML) para cada `inventory_id` conhecido,
   processando o que o webhook perdeu, e releitura de todos os saldos do CD. Segue o fan-out por org (ADR-0173).
3. **Carga inicial no deploy:** a mesma conferência cobre as operações já ocorridas. **Restrição:** o 1º envio acontece antes do
   código; o deploy precisa sair em até 60 dias da 1ª recepção, senão ela sai da janela do ML.
   - *Decisão do agente:* recepção com data do ML **anterior** ao último movimento de inventário/contagem ou ajuste do SKU é
     gravada mas **não** baixa a casa (a contagem já refletiu a saída). Evita baixa dupla se houver contagem entre o envio e o
     deploy. A carga inicial roda primeiro em modo ensaio (só relatório) e aplica depois.

### Descoberta dos itens Full (decisão do agente)

- O push continua lendo a logística ao vivo (ADR-0223 intocado). O espelho mantém **seu próprio** vínculo SKU ↔ `inventory_id`
  na tabela do saldo do CD, aprendido (a) dos eventos do webhook e (b) de uma descoberta diária dos itens Full da conta.
- O meio da descoberta (filtro de busca por logística, se o ML aceitar, ou leitura dos itens publicados em lote) fica em
  "Não confirmado". Org sem nenhum vínculo não dispara leitura alguma.

### Efeito de cada operação na casa

| Operação do ML | Casa | Aviso |
|---|---|---|
| Recepção no CD | − quantidade recebida (`envio_cd`) | não |
| Recepção com enviado > recebido (só se o ML informar o enviado) | − diferença (`perda_envio_cd`) | sim |
| Retirada do CD (registrada pelo ML) | + quantidade (`retirada_cd`) | sim |
| Venda Full, devolução de cliente ao CD, ajuste interno do ML, outras | nenhum (só relê o saldo do CD) | não |

- A casa nunca fica negativa: a RPC aplica no máximo o saldo existente, grava `quantidade_pedida` × `quantidade` e avisa a
  diferença (ex.: casa estava com saldo menor que o recebido).
- Esses movimentos não geram push útil: o produto só vende pelo Full e o push já pula item Full (ADR-0223).
- Operação de tipo desconhecido: grava, não mexe na casa, relê o saldo do CD e registra log para análise.

### Leitores

- **Foto diária do CD** (decisão do agente): a conferência diária grava o saldo lido de cada SKU por dia. É a fonte do saldo
  do CD por data (inventário e reposição), mais simples e robusta que somar operações.
- **Reposição** (`_shared/reposicao/dados.ts`, `calculo.ts`): estoque de hoje = casa + CD disponível (corrige a `ruptura`
  falsa quando tudo está no CD); série diária = casa + foto do CD do dia (corrige o descarte de dias "sem estoque" em
  `calculo.ts:100`). Dias antes da 1ª foto: CD = 0, distorção aceita até a janela encher. As duas partes visíveis separadas.
  Vendas Full contam na demanda.
- **Inventário fiscal** (ADR-0181): CD aparece como linha separada (estoque em poder de terceiros), com saldo da foto da data.
  Conta as unidades que continuam da org (disponível + não disponível), excluindo as que o ML declarar perdidas/indenizadas;
  a lista exata de estados entra em "Não confirmado".
- **Tela de estoque:** saldo do CD só leitura ao lado da casa, com "lido em".

## Não confirmado (o 1º envio real responde antes do código)

- Formato do payload do webhook `fbm_stock_operations` e como buscar a operação por id.
- Nomes exatos dos tipos de operação (recepção, retirada, venda, ajuste).
- Se a recepção traz a quantidade **enviada** (declarada) além da recebida.
- Se o `inventory_id` é por item ou por variação no catálogo da org piloto, e como ligá-lo ao SKU.
- Como descobrir os itens Full da conta (filtro de busca por logística ou leitura em lote).
- Estados do "não disponível" do ML e quais significam unidade perdida/indenizada (fora do inventário).
- Se a conta tem a tag `warehouse_management` (multi-origem; se tiver, o ADR-0223 precisa ser revisto antes).

## Deixado para o construtor

- Nomes de tabelas, colunas e worker; forma do aviso (usar o mecanismo de alerta ao operador que já existe).
- Detalhe de UI da coluna CD (seguir o padrão de tabela do ADR-0218).
- Ordem das fatias, desde que a carga inicial rode antes de a reposição passar a somar o CD.
