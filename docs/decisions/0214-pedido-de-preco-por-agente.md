# ADR-0214 — Pedido de preço preparado por agente, aprovado por administrador no app

**Status:** PROPOSTA (2026-12-05), sem código. Aguarda aprovação do Diego.
**Data:** 2026-12-05
**Decisores:** Diego
**Classificação:** CRÍTICA (primeira escrita originada por agente; permissão por chave; preço no marketplace; migration).
**Relaciona:** [0210](0210-acesso-de-agentes-mcp.md) (decisão 4 "Pedido de publicação"; Emendas 6, 7 e 8), [0196](0196-alterar-preco-em-publicados-com-oferta-e-atacado.md) (motor de preço, emenda do par de catálogo), [0195](0195-confirmacao-no-canal-e-divisao-por-estoque.md) (aprovado × confirmado no canal), [0170](0170-central-de-promocoes-ml.md) (promoções), [0055](0055-imposto-por-origem-nacional-importado.md) e [0208](0208-aliquota-com-vigencia.md) (imposto), [0180](0180-cupom-do-vendedor-na-venda.md) (cupom do vendedor), [0212](0212-preco-minimo-de-venda-por-organizacao.md) (preço mínimo de venda), [0178](0178-reajuste-de-preco-em-massa.md) (Reverter, preço fixado).
**Origem:** `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md`, ideia 3 e seção "Primeira solicitação: mudança de preço". É o passo 4 da v2 ("fatia 2 da API" no vocabulário do Diego), não a fatia 2 da ADR-0210 (OAuth).

---

## Contexto

Até aqui a API de agentes só lê. O Diego quer dizer ao agente "deixe este anúncio pronto para R$ 49,90" e só conferir e aprovar no app. A ADR-0210 (decisão 4) já fixou o princípio: o agente **prepara**; mudar preço no canal é **Pedido de publicação**, que espera aprovação humana na fila do app.

O motor de preço já existe e está em produção: o Reajustar com "Definir preço R$" (ADR-0196, `operacoes-massa`, etapas `preview` e `confirmar`, RPC `reajuste_confirmar`, executor por passos com confirmação no ML, Reverter). Ele já faz: elegibilidade (`motivoInelegivel`), trava de oferta, semáforo com tarifa fresca, rascunho de 30 min, comparação preview × execução (`mudouPrecos`: custo, piso, origem, alíquota, comissão e frete; qualquer diferença termina `mudou`, sem escrita) e "aplicado" só depois de ler o ML.

**Decisões do Diego já tomadas** (2026-11-26, registradas na Emenda 6 da ADR-0210, e no pedido deste passo):

1. Faturamento e lucro só em chave marcada.
2. Pedido sem piso de margem: recusa só margem zero ou negativa, mostrando o número.
3. Pedido aprovado só por administrador da loja.
4. Teto de recálculos caros: 200/dia por loja (o de `vendas`).

## Medição antes de prometer (2026-12-05, só leitura no banco de produção, sem token do Mercado Livre)

**Medido:**

| O quê | Resultado | Fonte e amostra |
|---|---|---|
| MLBs publicados da Zaven | 247 (`anuncios_externos_itens` ativos, não retirados) | SQL, todos |
| Com oferta `started` ou `pending` em promoção vigente ou agendada | 150 de 247 (61%) | `ml_promocao_itens`, foto da sincronização de 04/12 06h10 BRT |
| **Fora de promoção** (o alvo deste passo) | **97 de 247 (39%)** | idem |
| Dos 97, com convite aberto (`candidate`) | 7 | idem |
| Dos 97, com catálogo, atacado ou Kit Virtual | 0, 0 e 0 (a Zaven não tem Kit Virtual publicado) | SQL |
| Cupom do vendedor vigente na Zaven | 2 campanhas `SELLER_COUPON_CAMPAIGN` `started` | `ml_promocoes` |
| Tempo do preview do Reajustar em produção | 10,6 s (201), confirmar 1,5 s, executar 12,8 s | log do gateway, **n = 1** (01/12, outra loja, par de catálogo: 2 linhas) |
| Uso do Reajustar | 3 operações confirmadas em 60 dias (rascunhos vencidos são apagados) | `operacoes_massa` |

**Não medido:**

- A foto das promoções é diária: oferta nova ou encerrada depois das 06h10 não aparece. Por isso a regra abaixo lê as ofertas **ao vivo** na preparação e na aprovação.
- O cadastro dos 97 (custo, origem, dimensão). Última medição: M1 de 26/11, 247 de 247 com número. Não refeito; a ferramenta confere a cada chamada.
- Tempo do preview de **um** MLB de uma cor (a amostra tem 2 linhas e pode incluir partida a frio da edge).
- **Paridade entre os dois cálculos** (ver "Dois números"): nunca comparada.

**Inferência (pela leitura do código, não medida):**

- Preparar um pedido custa o mesmo que `publiai_simular_margem` (M1: 0,5 a 0,8 s; 3 leituras e 2 tarifas da cota do agente por cor) mais a leitura das ofertas ao vivo (1 GET em `/seller-promotions/items`, mais 1 por campanha encontrada).
- Recalcular na aprovação é o preview do Reajustar para um MLB: cerca de 5 a 7 GETs no ML (item, `/prices`, ofertas, item de novo no avaliador, tarifa fresca por cor) mais o recálculo da margem do pedido. Tempo esperado: alguns segundos a ~10 s. Como só acontece quando o administrador abre um pedido, o volume é limitado pelo teto de pedidos; não pesa na cota.
- **O que dá para prometer:** cerca de 4 em cada 10 anúncios da Zaven podem receber pedido hoje; o número muda com as campanhas. Um anúncio em promoção recebe `em_promocao`, com o fim da oferta quando o ML informar.

## Decisão (proposta)

### 1. O que o agente pode fazer

- **Preparar** um pedido de mudança de preço de **um** anúncio, identificado por **MLB exato** (`MLB` + dígitos). SKU, MLBU, família de Ads ou palavras são recusados com `alvo_nao_mlb`: o agente resolve candidatos com `publiai_margem_anuncio`, o usuário escolhe, e só então pede. Busca por palavras nunca vira alvo.
- **Ler o estado** dos pedidos que **a própria conexão** preparou.
- **Nunca** aprovar, publicar, cancelar no lugar do administrador, nem escrever no ML. Nenhuma ferramenta escreve fora da tabela de pedidos.

### 2. Ferramentas novas

**`publiai_pedir_preco`** — argumentos `mlb` e `preco_brl` (validado como na simulação, 2 casas).

Ordem, cada recusa com `estado` próprio e `isError: true`, sem gravar pedido:

1. permissões (seção 3) → `sem_permissao`;
2. `mlb` fora do formato → `alvo_nao_mlb`;
3. teto diário de pedidos da loja (seção 6) → `limite_pedidos`;
4. MLB da conta da conexão (`so-do-vendedor.ts`, Emenda 2) e publicado pelo PubliAI na organização da conexão → `anuncio_indisponivel`;
5. elegibilidade do Reajustar (`motivoInelegivel`: moderado/encerrado, Kit Virtual, família publicando, migração) mais as exclusões deste passo: par de catálogo ou catálogo, atacado (do produto ou da cor), mais de uma cor no MLB → `fora_do_escopo`, com o motivo;
6. ofertas **ao vivo** (o mesmo leitor do Reajustar): qualquer oferta `started` ou `pending`, de qualquer tipo → `em_promocao` (com o fim, se houver); leitura inconclusiva → `indisponivel` ("não foi possível conferir promoções");
7. margem no preço pedido, pela mesma conta de `publiai_simular_margem` (`equilibrioDoMlb`):
   - sem número (custo, origem, alíquota, dimensão, tarifa ausentes) → `sem_numero`, com o motivo; origem nunca presumida;
   - margem ≤ 0 → `margem_nao_positiva`, com o número;
8. preço pedido igual ao atual → `sem_alteracao`.

Passou tudo: grava o pedido e responde `{ estado: "pendente", pedido_id, mlb, antes: { preco_brl, margem_pct, roas_minimo }, depois: { preco_brl, margem_pct, roas_minimo }, expira_em, aviso_cupom, onde_aprovar }`. `aviso_cupom` é fixo: "O cupom do vendedor não entra nesta conta: venda com cupom rende menos." `onde_aprovar` diz a tela, sem link que aprove.

**`publiai_pedido_preco`** — argumento opcional `pedido_id`. Sem ele, os 10 pedidos mais recentes da conexão. Só lê. Pedido de outra conexão ou organização responde igual a inexistente.

### 3. Permissão por chave: `pedir_preco`

- **Nova e separada**, desmarcada na criação e **nunca por omissão** (`PERMISSOES_PADRAO` não muda).
- `publiai_pedir_preco` exige `pedir_preco` **e** `margens` (a resposta mostra margem); `publiai_pedido_preco` exige `pedir_preco`.
- **Revalidada a cada chamada** como `vendas` e `ads` (`permissoesEfetivas`): quem criou a chave tem de continuar administrador ativo da loja; senão `sem_permissao`.
- Migration: um `alter table` trocando o check para `permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco}' and cardinality(permissoes) >= 1`; default intocado; nenhum `update`.
- Tela: quinta caixa, "Pedir mudança de preço (o agente prepara; um administrador aprova no app)", desmarcada.
- Ordem de deploy, como nas Emendas 6 a 8: migration → `agentes` → `agente-conexoes` → merge. No rollback, a edge antiga lê `pedir_preco` como inválido e tranca a chave: fecha, não abre.

### 4. O pedido no banco

Tabela nova `agente_pedidos_preco` (migration com OK):

- `id`, `org_id` (sempre da conexão), `conexao_id` (quem preparou), `ml_item_id`, `preco_pedido`, `criado_em`, `expira_em`;
- `foto` (jsonb): o que o agente viu — preço que o comprador paga, preço base, status, ofertas (vazio), e por cor custo, origem, alíquota, comissão, frete, margem e ROAS mínimo, com `lido_em`;
- `estado`: `pendente | substituido | expirado | cancelado | recusado | desatualizado | aprovado`;
- `decidido_por` (pessoa), `decidido_em`, `motivo` (texto do app, em pt-BR), `operacao_id` (o Reajustar gerado na aprovação).

Regras:

- **RLS por `org_id`**: membros da organização leem; ninguém grava pelo cliente. Só as edges gravam (service role), sempre filtrando `org_id`.
- **Reenvio não duplica:** índice único parcial `(org_id, ml_item_id) where estado = 'pendente'`. Mesmo MLB e mesmo preço → devolve o pedido existente. Preço diferente → o anterior vira `substituido` e nasce o novo, na mesma transação (RPC).
- **Validade:** 24 h (a decidir). Vencido vira `expirado` na leitura ou na abertura; não há tarefa agendada.
- **Conexão revogada ou vencida:** os pedidos pendentes dela não executam; viram `cancelado` ao serem lidos ou abertos.
- **"Confirmado no Mercado Livre" não é estado gravado:** é lido do item do Reajustar (`operacao_id`). `aplicado` → `confirmado_no_ml`; `erro` → `erro_no_ml`, com a mensagem pt-BR de `erro-ml.ts`; `mudou` → `desatualizado`; em execução → `aprovado`. Uma fonte só, sem sincronização.

### 5. Aprovação no app

- **Onde:** Publicados ganha "Pedidos de agentes (N)" com os pendentes da loja; o sino avisa quando chega um pedido. Abrir o pedido abre o diálogo de alterar preço que já existe, com o MLB e o preço preenchidos.
- **Quem:** só administrador da loja. Sessão de suporte, mesmo `full`, é recusada (diferente do Reajustar comum, por decisão do Diego).
- **Recálculo ao abrir** (nova etapa `preview_pedido` em `operacoes-massa`, mesma autenticação):
  1. pedido `pendente`, não vencido, da organização do JWT, conexão não revogada nem vencida, módulo `agentes` ligado;
  2. ofertas ao vivo: qualquer `started` ou `pending` → pedido `desatualizado` ("entrou em promoção");
  3. margem recalculada pela mesma conta da preparação; preço do comprador, preço base ou qualquer insumo diferente da `foto` (comparação em centavos e por cor, como `mudouAvaliacao`) → `desatualizado`, mostrando o que mudou; margem ≤ 0 → `desatualizado`;
  4. sem mudança: `montarPreview` com `definir` no preço do pedido, rascunho de 30 min ligado ao pedido.
- **Antes e depois na tela:** preço, margem do pedido (a mesma que o agente viu) e o semáforo do Reajustar, com o aviso do cupom. 🔴 e ⚪ continuam pedindo a confirmação de risco do Reajustar.
- **Aprovar:** `confirmar` com `pedido_id`. Uma RPC muda o pedido `pendente → aprovado` (grava `decidido_por`, `operacao_id`) **na mesma transação** de `reajuste_confirmar`; repetir é seguro. A partir daí vale o executor que já existe (passos, confirmação no ML, `mudou` se algo mudou entre o preview e a escrita).
- **Recusar:** botão "Recusar", com motivo opcional → `recusado`.
- `preco_editado_pelo_operador` fica marcado como em todo Reajustar (ADR-0178, decisão 3): o próximo UPDATE da planilha não volta o preço. O Reverter do Reajustar continua disponível para o administrador.

### 6. Custo e limites

- **Teto de pedidos:** 20 por dia por loja (a decidir), contador próprio `agt:` no Redis, que fecha quando o Redis falha. Pedido recusado na validação também conta (impede usar o pedido como simulador sem cota).
- A preparação consome a cota de leituras e tarifas do agente, como a simulação. O teto de 200/dia de recálculos caros é o de `vendas` e não se aplica aqui.
- O recálculo da aprovação roda na sessão do administrador e não consome a cota do agente.

### 7. Auditoria

- `agente_chamadas`: `ferramenta`, `alvo` = MLB, `resultado` = estado devolvido (`pendente`, `em_promocao`, `margem_nao_positiva`…). Nunca o preço nem o título.
- O pedido guarda quem preparou (`conexao_id`) e quem decidiu (`decidido_por`); o Reajustar gerado guarda `criado_por` = quem aprovou. Suporte é recusado, então não há auditoria de suporte neste caminho.

### 8. Instruções do `initialize`, descrições, teste e guias

- Linha nova: "'Deixe este anúncio a R$ X' ou 'prepare o preço': `publiai_pedir_preco` com o MLB escolhido. Nada muda no Mercado Livre até um administrador aprovar no app; diga isso. Estado depois: `publiai_pedido_preco`."
- Na descrição de `publiai_pedir_preco`: "Prepara, não publica. Só MLB escolhido pelo usuário; anúncio em promoção é recusado."
- O teste do `initialize` cobra os dois nomes; `docs/reference/acesso-de-agentes.md` e `docs/reference/api-agentes.md` no mesmo commit.

## Dois números (risco a medir antes do código)

O agente vê a **margem de contribuição** (`equilibrioDoMlb`, a de toda a API). A tela do Reajustar mostra o **semáforo** (líquido × piso, ou preço × PRECO no modo da ADR-0212), calculado por `criarAvaliador`. São contas diferentes sobre insumos parecidos e **nunca foram comparadas**. Se divergirem, o administrador vê na aprovação um número que o agente não mostrou.

**Proposta:** a tela de aprovação mostra os dois, rotulados ("margem do pedido" e o semáforo de sempre), e a trava de margem ≤ 0 usa a margem do pedido nas duas pontas. **Medição M4 (com OK, token de ML da Zaven):** para 10 MLBs fora de promoção, a margem de `equilibrioDoMlb` e o líquido do avaliador no mesmo preço. Custo estimado: cerca de 60 GETs no ML (10 × [3 leituras e 2 tarifas do agente + item e tarifa do avaliador]); nada escrito.

## Fora deste passo

- Agente aprovar ou publicar; pedido em lote; anúncio em promoção; pausar e reativar; promoção; qualquer escrita em Ads.
- Par de catálogo, atacado, Kit Virtual e MLB com mais de uma cor (o Reajustar aceita alguns; o pedido não, para o primeiro passo ser estreito).
- Aviso no Telegram de pedido novo; "o que aprovei e o canal ainda não confirmou" como ferramenta.

## Alternativas descartadas

- **Executor próprio para pedidos:** duplicaria a trava de oferta, a confirmação no ML e o Reverter. O pedido só alimenta o Reajustar.
- **Usar o rascunho do Reajustar como pedido:** vale 30 min, é apagado no preview seguinte e fica escondido da tela (`useOperacoes.ts`).
- **Recusar o segundo pedido do mesmo MLB:** obrigaria o usuário a ir ao app só para descartar o anterior.
- **Aprovar no chat (link ou botão disparado pelo agente):** proibido pela spec; o login é da pessoa.
- **Piso de margem:** decisão do Diego, sem piso; só ≤ 0 recusa.

## Pedido de OK

1. **Aprovar esta ADR** ou ajustá-la. Escolhas com recomendação:
   - validade do pedido: **24 h** (recomendado);
   - teto: **20 pedidos por dia por loja** (recomendado);
   - segundo pedido do mesmo MLB com outro preço: **substitui o anterior** (recomendado);
   - nome da permissão: **`pedir_preco`** (recomendado).
2. **Medição M4** (paridade dos dois números) antes do plano: token de ML da Zaven, cerca de 60 GETs, só leitura.
3. Depois: plano curto, TDD, revisão independente do código (Codex Sol high, versão mais recente) antes do merge. Migration, deploy das edges (`agentes`, `agente-conexoes`, `operacoes-massa`) e merge, cada um com OK. Teste de aprovação real só com o seu OK, num anúncio que você escolher.

## Relacionadas

- [ADR-0210](0210-acesso-de-agentes-mcp.md), [ADR-0196](0196-alterar-preco-em-publicados-com-oferta-e-atacado.md), [ADR-0195](0195-confirmacao-no-canal-e-divisao-por-estoque.md), [ADR-0212](0212-preco-minimo-de-venda-por-organizacao.md)
- Spec: `docs/superpowers/specs/2026-11-25-api-agentes-v2-solicitacoes-ideias.md`
