# ADR-0225 — API de saldo de estoque (sistema do cliente → PubliAI)

**Status:** PROPOSTA (2026-11-29; renumerada 2026-12-16, 0212 e 0221 já usados), aguardando aprovação do Diego. Sem código.
**Data:** 2026-11-29
**Decisores:** Diego
**Relaciona:** [0094](0094-estoque-unico-cadastro-manual.md) (ledger, outbox, push absoluto, D-E6b.1),
[0110](0110-ajuste-de-estoque-so-reduz.md) (ajuste só reduz: esta ADR abre exceção para a API),
[0111](0111-reativacao-automatica-ao-repor-estoque.md) (reativação), [0089](0089-atualizacao-rapida-de-estoque.md)
(atualização rápida por planilha), [0195](0195-confirmacao-no-canal-e-divisao-por-estoque.md) (teto e confirmação),
[0210](0210-acesso-de-agentes-mcp.md) (chave, permissões, decisão 4), [0200](0200-kit-com-variacao.md) (SKU Guardado).
**Não é** parte da API de agentes v2 (ADR-0210, Emenda 6) nem do passo 2 dela.

## Contexto

Um cliente quer que o sistema dele mande ao PubliAI, **uma vez por dia**, o **saldo final** de **todos os
produtos publicados**, com **custo atualizado**. Ele tem uma operação de venda própria fora dos marketplaces,
e o saldo dele é o que vale. O PubliAI só ajusta o saldo local ao recebido e registra que o ajuste veio da
API. A origem do dado no lado do cliente (qual sistema) ainda não está decidida.

Hoje a Avil faz o mesmo por planilha (UPDATE de estoque, ADR-0089).

### Medido (2026-11-29, SQL só leitura em produção, org Avil, sem chamada ao Mercado Livre)

| Fato | Valor | Amostra |
|---|---|---|
| Anúncios ML publicados / produtos (pais) | 170 / 166 | todos os `anuncios_externos` da org |
| SKUs na família canônica dos publicados | 3.253 (2 de kit); código com até 8 caracteres | idem |
| SKU presente em mais de um produto | 1 | 3.396 SKUs distintos da org |
| Lotes de planilha com UPDATE de estoque | 01/09, 16/10, 05/11 (≈ a cada 3 semanas, não diário) | 51 lotes de planilha desde 01/06; últimos 100 dias |
| SKUs com saldo alterado por essas planilhas | 1.342 / 1.526 / 1.439 de ~3.150 (subiu 531/340/273; desceu 811/1.186/1.166; zerou 67/115/64) | `variacoes.estoque` × `estoque_anterior` dos 3 lotes |
| Vendas no ledger | 105,6 movimentos/dia (137 un./dia); pico de 27 movimentos numa hora | 30 dias |
| Movimentos do ledger em 60 dias | venda 5.199; cancelamento_sem_baixa 51; entrada 33; estorno 27; ajuste 21 | 60 dias |

**Como a planilha grava o saldo hoje (lido no código):** cada importação cria uma família nova (âncora mais
recente) com o saldo da planilha. **Não passa pelo ledger** (zero movimentos `planilha` na Avil); o
inventário usa a data dessa família como marco (`inventario_calcular`, migration `20261016233218`). O
push ao ML sai na publicação do UPDATE, com um clique do operador (ADR-0089).

### Inferência (não medida)

- A maioria das mudanças é **para baixo** (≈ 75% nas 3 planilhas): o saldo do cliente cai pelas vendas da
  operação própria, que o PubliAI não vê. Sem a sincronização, o PubliAI fica com saldo alto demais e vende
  o que não existe.
- Com envio diário, o número de SKUs que mudam por dia deve ser bem menor que os ~1.400 de uma planilha a
  cada três semanas. Medir na primeira semana.
- Tamanho do envio: 3.253 itens × ~55 bytes ≈ 180 KB.

## Decisão (proposta)

### 1. Canal: API REST própria, chave com permissão `estoque`

- Edge nova `estoque-api` (`verify_jwt=false`, autenticação própria), **REST**, não MCP: é integração de
  sistema para sistema, não agente de IA (ADR-0210, decisão 2, já prevê REST quando o cliente não fala MCP).
- **Reusa a infraestrutura de chave da ADR-0210**: mesma tabela de conexões, hash, validade, revogação,
  administrador, limite por chave, Redis que recusa quando falha, auditoria. Nova permissão **`estoque`**,
  **exclusiva**: uma chave com `estoque` não tem `margens`/`catalogo`, e o contrário. A chave de agente
  nunca escreve.
- Portão: organização ativa com o módulo **`estoque`** (não o módulo `agentes`). O módulo `estoque`
  permite criar a chave `estoque`.
- A organização vem só da chave. Nenhum campo do corpo escolhe organização.

### 2. Semântica: saldo final, gravado como movimento `ajuste_api` no ledger

- Corpo: `id_envio`, `gerado_em` (obrigatório, ver item 3) e `itens: [{ codigo, estoque, custo? }]`.
- Cada item com saldo diferente do local vira **um movimento** com motivo novo **`ajuste_api`**, nos
  **dois sentidos**, com `estoque_anterior`, `estoque_resultante`, `documento` = `api:<prefixo da chave>:<id_envio>`.
- **Exceção explícita ao ADR-0110** (o ajuste só reduz), válida só para este motivo e esta porta. Por quê:
  o regime de planilha (ADR-0094, D-E6b.1) já sobrescreve o saldo nos dois sentidos, e fora do ledger. A
  API faz o mesmo com trilha completa. O risco que o ADR-0110 apontou (aumento sem custo nem documento,
  mascarando venda perdida) fica coberto pelo documento, pela chave auditada e pelo item 3.
- Saldo igual ao local → **sem movimento**. Entra no relatório como "sem mudança". (Gravar zero diário
  de 3.253 SKUs daria cerca de 1,2 milhão de linhas por ano sem informação.)
- Teto do canal: saldo acima de 99.999 → item recusado (mesma regra do `ajustar_estoque`).

### 3. Vendas entre o retrato e a chegada não são desfeitas

O saldo do cliente é um retrato de `gerado_em`. Uma venda no marketplace depois disso já baixou o saldo
local e **não** está no retrato. Aplicar o número cru devolveria a unidade vendida (oversell; ADR-0110 §1).

**Regra:** saldo aplicado = `max(0, estoque enviado − vendas do ledger com criado_em > gerado_em + estornos
do mesmo período)`, por SKU. O relatório mostra os dois números.

- `gerado_em` no futuro, ou mais de 48 h atrás → envio recusado inteiro.
- **Depende da pendência P1**: vale se o sistema do cliente já desconta as vendas do marketplace até
  `gerado_em`. Se não desconta, a regra muda, e a ADR volta para você antes do código.

### 4. Custo

- `custo` > 0 → sobrescreve `variacoes.custo` (último custo, ADR-0094 D-9) e vai em `custo_unitario` do
  movimento. Ausente → não toca no custo. Zero ou negativo → **item recusado**, nunca tratado como ausente.
- Custo muda mesmo quando o saldo não muda (movimento `ajuste_api` com quantidade 0, só nesse caso).
- O custo **não** muda preço sozinho: preço continua saindo pelo UPDATE (ADR-0055).

### 5. Quais SKUs aceita

- Só SKU existente da organização, na família canônica. Desconhecido → `sku_nao_encontrado`. **Nunca cria
  produto.**
- SKU de kit (`kit_multiplicador`) ou Guardado (ADR-0200) → `sku_de_kit`, recusado. O saldo do kit nasce
  da base.
- SKU em mais de um produto (1 medido) → `sku_ambiguo`, recusado até alguém corrigir o cadastro.
- **SKU fora do envio fica como está.** Ausência nunca zera.
- Item recusado não derruba o envio. O relatório lista cada um com o motivo.

### 6. Idempotência e processamento

- `id_envio` gerado pelo cliente. A referência de cada item no ledger é `api:<conexão>:<id_envio>:<codigo>`
  (unique já existente). O mesmo `id_envio` reenviado é no-op e devolve o mesmo relatório.
- **Uma RPC só** (`aplicar_saldo_api(p_org, p_conexao, p_envio jsonb)`, `security definer`, dono
  `estoque_rpc_executor`, grants antes da troca de dono; armadilha do ADR-0110), numa transação: trava as
  variações, calcula o item 3, grava os movimentos e responde o relatório.
- Corpo de até 1 MB (o limite de 64 KB da `agentes` não comporta 180 KB). Acima de 5.000 itens → recusa,
  e o cliente divide em mais de um `id_envio`.
- **Não medido:** tempo da RPC com 3.253 itens. Medir em transação desfeita antes de prometer resposta
  síncrona. Se passar do limite da edge, vira 202 com relatório consultável.

### 7. Push e status do anúncio

- O push sai pelo outbox que já existe (ADR-0094, D-18): push absoluto por produto, fila serial
  `estoque-{org}`, `canal_origem: null` (todos os canais). Só produto com movimento é empurrado.
- **A API não reativa anúncio.** Desvio deliberado do ADR-0111: o envio diário reativaria todo dia o que
  o operador pausou de propósito, e assim a API passaria a mudar status. O relatório lista "pausado com
  saldo > 0" para o operador decidir. (O ML segue reativando sozinho o que ele pausou por falta de estoque.)
- Anúncio Full (ADR-0223): o push não escreve nele e a venda Full não entra no ledger, então a conta do item 3
  já a exclui. Saldo enviado para SKU de anúncio Full muda só a casa.
- `sincronizar-estoque` responde 200 mesmo com push falho (memória `reference_estoque_push_ml`). O
  relatório da API responde pelo **saldo local**, não pelo canal.

### 8. Sem aprovação humana por envio, com trava de envio anômalo

- O envio aplica direto. **Isso não contraria a ADR-0210, decisão 4, nem a regra "revisão humana antes
  de publicar":** a API não publica, não muda preço, título nem status. Muda só o saldo, como a baixa por
  venda (ADR-0094) já faz sem aprovação.
- **Trava:** se o envio for zerar mais de **X%** dos SKUs com saldo, ou derrubar o saldo total em mais de
  **Y%**, ele fica **retido** inteiro, e o administrador aprova ou descarta no app. Protege contra erro do
  sistema do cliente que manda tudo zerado. Referência medida: as planilhas zeraram 2 a 3,6% dos SKUs.
  **X e Y são decisão sua.**

### 9. Auditoria e tela

- Uma linha em `agente_chamadas` por chamada (ferramenta `estoque_saldo`, alvo = `id_envio`, resultado).
- Histórico de movimentos do SKU mostra "Ajuste por API (chave `pai_xxxxxxxx`)".
- Relatório por envio (aplicados, sem mudança, recusados por motivo, retido ou não) visível ao
  administrador.

## Pendências antes do plano

- **P1 (cliente):** o saldo que o sistema dele envia já desconta as vendas do Mercado Livre até `gerado_em`?
  Muda o item 3.
- **P2 (cliente):** qual sistema vai enviar, e se ele manda `Authorization: Bearer` e um JSON livre, ou só
  um formato fixo.
- **P3 (Diego):** os valores de X e Y da trava (item 8).
- **P4 (Diego):** planilha e API na mesma loja. A planilha de UPDATE grava o saldo fora do ledger e
  passaria por cima do último envio. Proposta: permitir, avisando na tela de importação que a loja tem
  API de estoque ativa.

## Alternativas descartadas

- **Movimentos (entrada com custo e ajuste que reduz):** é o recomendado no começo, mas o cliente manda
  saldo final, não movimento. Converter saldo em entrada ou ajuste seria inventar um documento de compra
  que não existe.
- **Recriar a família como a planilha faz:** cria família a cada envio, roda o caminho de lote e IA e
  fica fora do ledger. Diário, multiplicaria isso por 20.
- **Pedido de aprovação por envio (fila da ADR-0210):** um clique diário sem informação nova. A trava do
  item 8 pega o caso que importa.
- **Pela API MCP de agentes:** mistura escrita de inventário com leitura de agente na mesma chave e no
  mesmo protocolo.

## Consequências

- O saldo do PubliAI passa a seguir o do cliente todo dia, com trilha por SKU no ledger.
- O ADR-0110 ganha uma exceção com porta própria: aumento sem entrada só pela API, auditado.
- O operador perde a reativação automática nesse caminho e precisa olhar o relatório.
- Chave de agente e chave de estoque continuam separadas por permissão exclusiva.
