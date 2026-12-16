# API de agentes — leitura de estoque (desenho)

**Data:** 2026-12-16 · **Status:** formato aprovado (A); builder check feito; aguarda aprovação do documento
**Vira:** Emenda 9 da [ADR-0210](../../decisions/0210-acesso-de-agentes-mcp.md), escrita antes do código.
**Não é:** a [ADR-0225](../../decisions/0225-api-de-saldo-de-estoque.md) (escrita de saldo pelo sistema do cliente,
branch `worktree-adr-0225-estoque-api`, guardada para depois).
**Consultor:** Codex gpt-6.2-sol (high, só leitura), análise estática em 16/12.

## Intenção

O lojista (ou o Diego) pergunta ao agente (Claude, Grok, etc.) sobre estoque, como já pergunta sobre margem,
vendas e Ads. Quatro perguntas, todas pedidas pelo Diego:

1. Quanto tem de um produto?
2. O que está acabando, e em quantos dias?
3. O que comprar e quanto?
4. Quanto dinheiro está parado em estoque?

O número do agente tem de bater com o da tela (Estoque, Vendas SKU, Reposição). Paridade é o critério de aceite.

## Objetivos, não-objetivos, anti-objetivos

- **Objetivos:** 4 ferramentas de leitura; permissão própria; paridade com as telas; zero chamadas ao Mercado Livre.
- **Não-objetivos (fatias seguintes):** histórico de movimentos ("por que o saldo mudou"), completar grade, lista
  de "não repor" com saldo, saldo no CD do Full (depende da ADR-0224), conferência ao vivo no ML, inventário
  fiscal, qualquer escrita (inclusive criar pedido de compra).
- **Anti-objetivos (falha mesmo funcionando):** número diferente da tela sem explicação; custo errado
  (`familias.custo_centavos` é custo de IA, nunca de produto); SKU sem custo tratado como custo zero; vazar
  dado de outra organização (a edge roda com service role, RLS não protege); expor CNPJ ou código de
  fornecedor; agente chamando várias ferramentas para uma pergunta.

## Abordagens consideradas

| | Formato | Escolha |
|---|---|---|
| **A** | 4 ferramentas, uma por pergunta | **Escolhida pelo Diego (16/12).** Mesmo padrão de Ads/margem; mapa pergunta → ferramenta nas instructions; permissão por ferramenta fica simples |
| B | 1 ferramenta `publiai_estoque` com `tipo` | Descartada: agente erra o parâmetro (caso `abaixo_de_pct`, 27/11) e mistura permissões |
| C | 2 ferramentas (produto + listas) | Descartada: herda o problema da B nas listas |

## O que foi decidido

### Permissão `estoque_leitura`

- Nova em `_shared/agentes/credencial.ts` (`Permissao`, `PERMISSOES`). **Fora** de `PERMISSOES_PADRAO`:
  desmarcada por padrão, como `vendas` (expõe custo de aquisição e plano de compra).
- Revalidada a cada requisição como `vendas` (criador continua admin ativo) — Emenda 7.
- Filtra `tools/list` e `tools/call`. Sem ela → `sem_permissao`.
- O nome `estoque` fica reservado à escrita REST da ADR-0225.
- Tela Configurações › Conexões de agentes: novo checkbox. Valor desconhecido continua negando tudo.

### Ferramentas

Todas: org vem só da chave; toda leitura e todo join filtram `org_id` em `deps-banco.ts` (com teste por
consulta, como as atuais); nenhuma chamada ao ML.

1. **`publiai_estoque_produto`** — quanto tem.
   - Aceita SKU, MLB/MLBU ou palavras (nome, cor, tamanho), reusando `alvo.ts`/`busca.ts`. Texto devolve
     candidatos; o agente nunca escolhe sozinho (mesma regra de `publiai_margem_anuncio`).
   - Devolve uma linha por SKU: `codigo`, `codigo_pai`, cor, tamanho, saldo, MLB vinculado quando houver.
   - Saldo da família canônica, mesma seleção da tela Estoque.
   - Saldo negativo aparece como está, com marca de anomalia.
2. **`publiai_estoque_acabando`** — lista por cobertura crescente.
   - Cobertura = `coberturaDias` do Vendas SKU (`src/lib/vendas-sku.ts`), janela 30 dias, corte
     `coberturaMinDias` = 15. Sem venda na janela → cobertura indeterminada (fora da lista).
   - Por linha: saldo, unidades em 30 dias, dias restantes. Saldo ≤ 0 com giro → 0 dias.
   - Paginada com cursor, como `publiai_margens_catalogo`.
   - Diferente do cartão `estoque_acabando` do `meu_dia` (top 20 por lucro, corte 7 dias): as instructions
     dizem qual usar ("o que merece atenção hoje" → `meu_dia`; "o que está acabando" → esta).
3. **`publiai_reposicao`** — o que comprar e quanto.
   - Exige o módulo `reposicao` da org; sem ele → `modulo_desligado` (e configuração ausente → estado próprio,
     como a tela).
   - Reusa `lerDados` → `calcularReposicao` (`_shared/reposicao/`) e a regra de exibição de `montarVisao`
     (itens "não repor" fora). Calcula a família inteira antes de recortar.
   - Por linha: `pedir`, urgência, cobertura-alvo, prazo, **a caminho** (quantidade e próxima chegada) e
     **atrasado** (pedido enviado/parcial com data vencida, mesma regra da aba Pedidos). Marca "pouco histórico".
   - Não devolve CNPJ, código de fornecedor nem autoria.
4. **`publiai_estoque_valor`** — dinheiro em estoque.
   - Valor total = Σ saldo > 0 × `variacoes.custo`, mesmo universo da tela Estoque.
   - Valor parado = mesmo cálculo só nos SKUs com saldo > 0 e última venda faturável antes da janela de 30 dias
     (recorte "parado" do Vendas SKU). SKUs sem nenhuma venda registrada em contagem separada.
   - Ranking dos parados em reais (top N, com cursor).
   - **Sem custo:** SKUs com saldo e custo nulo contados como "não avaliado" (quantidade de SKUs e de
     unidades); o total sai marcado como parcial. Nunca custo zero.

### Regras de domínio que viram comportamento

- **Full (ADR-0223):** todo saldo é "saldo da casa" (`saldo_origem: 'casa'`); o do CD não está incluído (ADR-0224).
  A logística não fica no banco, então nenhuma ferramenta marca SKU como Full; o aviso é geral, nas instructions.
- **Kit vinculado (ADR-0151):** saldo = `floor(base / multiplicador)`, marcado como compartilhado; no valor, a
  base conta uma vez. **Kit com variação (ADR-0200):** saldo próprio por combinação na consulta pontual;
  reposição mantém a regra atual (demanda vai às peças, kit fora da compra).
- **SKU em mais de um produto:** consulta pontual devolve candidatos; nas listas, o SKU ambíguo sai com
  contagem em `excluidos` (nunca somado duas vezes).
- **Vários MLBs no mesmo saldo:** o saldo entra uma vez em qualquer agregado.

### Instructions do `initialize` e guia

Atualizar `INSTRUCOES` (mapa pergunta → ferramenta) + teste + `docs/reference/acesso-de-agentes.md`,
conforme regra do projeto. Frases-alvo: "quanto tem de X", "o que está acabando", "o que comprar",
"quanto tenho parado / valor do estoque".

## Restrições

- Nenhum código antes da Emenda 9 escrita e aceita.
- Ferramenta nova não pode depender de Apify nem de chamada ao ML.
- Revisão: caminho sensível (service role + filtro de org + custo) → revisão independente obrigatória
  (Codex Sol high), até sem achado alto.
- Deploy: migration (se houver) → `agentes` → `agente-conexoes` → merge, na mesma ordem da Emenda 6.

## Fonte de verdade por ferramenta (lido no código em 16/12)

As telas não usam a mesma seleção, então cada ferramenta tem **uma** tela de referência para a paridade.
As RPCs das telas usam `current_org_id()` (sessão do usuário) e não servem à edge: a edge porta a consulta
com `org_id` explícito, e um teste de paridade importa a função pura do front (padrão já usado em
`_shared/platform-admin/__tests__/monthly-report-paridade.test.ts` e `notificacoes/gerencial/__tests__/estoque-acabando.test.ts`).

| Ferramenta | Tela de referência | Fonte |
|---|---|---|
| `publiai_estoque_produto` | Estoque | `produtos_estoque_resumo` / `variacoes_estoque_produto` (`20261019190219_adr187_ncm_oficial.sql:10579`): família canônica = `distinct on (codigo_pai)` por `criado_em desc`; saldo `variacoes.estoque` |
| `publiai_estoque_valor` | Estoque (KPI) | mesma RPC, `:10695`: `sum(custo × estoque) filter (estoque > 0 and custo is not null)` |
| `publiai_estoque_acabando` | Vendas SKU | `vendas_sku_catalogo` (`20260927045118_vendas_sku_dossie.sql:97`): canônica por `codigo`, `criado_em desc, id desc`; vendas de `ml_vendas` faturáveis = `paid, partially_refunded, refunded` (`_shared/platform-admin/sales-summary.ts:14`); `coberturaDias` de `src/lib/vendas-sku.ts` |
| `publiai_reposicao` | Reposição | `calcularReposicao` já roda no servidor (edge `reposicao`, `index.ts:52`); `montarVisao` (`src/hooks/useReposicao.ts:145`) é pura e vai para `_shared/reposicao/` com o front passando a importá-la de lá ou com teste de paridade |

O "parado" de `publiai_estoque_valor` usa a `ultima_venda` de `vendas_sku_catalogo` (mesma regra de faturável).

## Decisões minhas (o Diego pode corrigir)

- **Janela:** termina agora; limites de dia em BRT (a tela usa o fuso do navegador, que no Brasil é o mesmo).
- **Kit vinculado em "acabando":** fica fora da lista, como na tela (cobertura `compartilhado`), contado em
  `excluidos` com motivo `kit_compartilhado`. A base aparece com o próprio número.
- **Kit com variação (ADR-0200):** cada combinação é um SKU próprio (`kit_variacao_skus.codigo`, linha em
  `variacoes`); entra como uma linha a mais, marcada `kit_variacao`, nunca somada às peças.
- **`publiai_reposicao`, contrato:** lista por família na ordem do `montarVisao` (urgência, venda perdida/dia,
  valor, nome), com os SKUs dentro; por padrão só famílias com `pedir > 0`; filtro opcional `urgencia`; cursor
  por família. Sem configuração → `sem_configuracao`.
- **Prazo:** 45 s por chamada, como o Ads. Estourou → erro explícito `indisponivel`, nunca resultado parcial.
  Cache por org só se a medição pedir (aí volta para o Diego, como no Ads).
- **Aceite de paridade:** por org (Zaven e Avil), 10 SKUs fixos escolhidos por mim, incluindo os casos difíceis
  (kit vinculado, kit com variação, saldo negativo, sem custo, Full, SKU ambíguo), comparados com a tela;
  chamada pela edge real com chave temporária revogada no fim. Funções puras com testes de unidade.

## Deixado para quem constrói

- Tamanho de página e top N; cache (só se a medição pedir).
- Formato exato dos campos, seguindo os nomes das ferramentas atuais.

## Medir antes de prometer

- Tempo da `publiai_reposicao` e da `publiai_estoque_valor` na maior org (Avil, ~3.250 SKUs). Se passar
  do prazo da edge, cache por org como no Ads (decisão do Diego, como foi o prazo de 45 s).
- Paridade 10/10 com a tela em cada ferramenta, na Zaven e na Avil.
