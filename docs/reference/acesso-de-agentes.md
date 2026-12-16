# Referência — Acesso de agentes (ADR-0210, fatia 1)

> Estado: em produção desde 2026-11-22, em piloto na Zaven (módulo `agentes` desligado por padrão nas demais organizações). Decisão: [ADR-0210](../decisions/0210-acesso-de-agentes-mcp.md). Tabelas: [modelo-de-dados.md](modelo-de-dados.md). Edges: [edge-functions.md](edge-functions.md). Contrato técnico (protocolo, esquemas, campos, erros, limites): [api-agentes.md](api-agentes.md).

## O que é

Um servidor **MCP remoto** que deixa um assistente de IA consultar a margem dos anúncios do Mercado Livre de **uma** loja do PubliAI. O caso de uso é definir orçamento e ROAS no Mercado Ads sem passar da margem do produto.

As ferramentas só leem, com uma exceção: `publiai_pedir_preco` (permissão `pedir_preco`, ADR-0214) **prepara** um pedido de mudança de preço, que só um administrador aprova no app. O agente não publica, não muda preço no canal, não pausa, não mexe em promoção. A margem é a mesma da aba Campanhas do `/ads` (função `detalheEquilibrioDoMlb`), sem fórmula própria.

## Como ligar

1. Na Central de controle, ligar o módulo **Acesso de agentes** da organização (vem desligado).
2. Um administrador abre **Configurações → Conexões de agentes → Nova conexão**, dá um nome e escolhe a validade: **Até revogar** (padrão), 30, 90 ou 365 dias (ADR-0210, Emenda 1).
3. Marcar as **permissões** da chave (`margens` e `catalogo` vêm marcadas, `vendas` vem desmarcada; ao menos uma é obrigatória). Ver "Permissões por chave".
4. Copiar a chave. Ela é exibida **uma única vez**; depois só o prefixo (`pai_xxxxxxxx_…`) aparece na lista. Se perder, revogue e crie outra.

### Permissões por chave (ADR-0210, Emenda 6)

| Permissão | Ferramentas liberadas |
|---|---|
| `margens` | `publiai_margem_anuncio`, `publiai_simular_margem`, `publiai_comparar_precos` |
| `catalogo` | `publiai_margens_catalogo` (com ou sem filtro): a varredura da loja inteira |
| `vendas` | `publiai_meu_dia`, `publiai_vendas`: faturamento, lucro e o resumo do dia (Emenda 7) |
| `pedir_preco` | `publiai_pedir_preco` (com `margens`, porque a resposta mostra margem) e `publiai_pedido_preco`: o agente prepara um pedido de preço; um administrador aprova no app (ADR-0214) |
| `ads` | `publiai_ads_periodo`; `publiai_ads_anuncio` (com `margens`) e `publiai_ads_abaixo_do_minimo` (com `catalogo`): gasto, receita atribuída e ROAS do Ads (Emenda 8) |
| `estoque_leitura` | `publiai_estoque_produto`, `publiai_estoque_acabando`, `publiai_estoque_valor` e `publiai_reposicao`: saldo, o que está acabando, valor em estoque e o que comprar (Emenda 9) |

`publiai_loja` vale para toda chave. Nenhuma permissão escreve no Mercado Livre; `pedir_preco` só grava um pedido no PubliAI. O administrador altera as permissões de uma chave ativa pelo botão **Permissões** da lista; a mudança vale na chamada seguinte. Chave criada antes da Emenda 6 tem `margens` e `catalogo`.

Sem a permissão, `tools/list` esconde a ferramenta e a chamada responde `{ "estado": "sem_permissao" }` com `isError: true`. O agente deve avisar o usuário, sem tentar outra ferramenta para obter o mesmo dado.

**O que `catalogo` protege:** impede a varredura da loja inteira em poucas chamadas. **O que não protege:** uma chave só com `margens` ainda vê custo e margem de anúncios por MLB, SKU ou palavra (até 60 por alvo) e gasta a mesma cota diária da loja.

**`vendas` (Emenda 7):** a caixa "Vendas e lucro (faturamento, lucro e o resumo do dia)" vem **desmarcada** e nunca é dada por omissão (chave criada sem informar permissões = `margens` e `catalogo`). Ela é **revalidada a cada requisição**: só vale enquanto quem criou a chave continuar administrador ativo da loja (mesma loja, ativo; suporte não conta). Se deixar de ser, a chave perde `vendas` na chamada seguinte (`tools/list` esconde as ferramentas e a chamada responde `sem_permissao`); as outras permissões seguem. A conferência falhar também tira `vendas` (fecha, não abre). Numa edge antiga (rollback), uma chave com `vendas` é lida como inválida e só usa `publiai_loja`.

**`ads` (Emenda 8):** a caixa "Ads (gasto, retorno e ROAS mínimo)" vem **desmarcada** e nunca é dada por omissão. Libera gasto e receita atribuída do Ads, que são dados financeiros. Cada ferramenta exige **todas** as permissões listadas (um anúncio: `ads` + `margens`, porque o ROAS mínimo revela a margem; a varredura: `ads` + `catalogo`). Revalidada a cada requisição como `vendas`: só vale enquanto quem criou a chave continuar administrador ativo da loja. Numa edge antiga (rollback), uma chave com `ads` é lida como inválida e só usa `publiai_loja`.

**`pedir_preco` (ADR-0214):** a quinta caixa, "Pedir mudança de preço (o agente prepara; um administrador aprova no app)", vem **desmarcada** e nunca é dada por omissão. Para **pedir** exige também `margens` (a resposta mostra margem e ROAS mínimo); para **consultar** os pedidos basta `pedir_preco`. Revalidada a cada requisição como `vendas` e `ads`: só vale enquanto quem criou a chave continuar administrador ativo da loja. Numa edge antiga (rollback), uma chave com `pedir_preco` é lida como inválida e só usa `publiai_loja`.

**`estoque_leitura` (Emenda 9):** a sexta caixa, "Estoque (saldo, o que comprar e valor parado)", vem **desmarcada** e nunca é dada por omissão, porque expõe custo de aquisição e plano de compra. É **revalidada a cada requisição**: só vale enquanto quem criou a chave continuar administrador ativo da loja. Sem ela, `tools/list` esconde as quatro ferramentas e a chamada responde `sem_permissao`. O nome `estoque` fica reservado à escrita de saldo da ADR-0225.

A chave tem o formato `pai_<8 hex>_<43 caracteres base64url>` e identifica a conexão e, por ela, a organização. Nenhuma ferramenta recebe organização como argumento.

## Endereço do servidor

```
POST https://mcp.publiai.daludi.com.br
Authorization: Bearer pai_xxxxxxxx_<restante-da-chave>
Content-Type: application/json
```

`mcp.publiai.daludi.com.br` é um Worker da Cloudflare que só repassa para a edge (`https://<projeto>.supabase.co/functions/v1/agentes`, que continua funcionando). O cabeçalho aceita `Bearer <chave>`, com `Bearer` em qualquer caixa, ou só a chave (Emenda 1).

- Só `POST` (outro método responde 405). Corpo JSON-RPC 2.0 de até 64 KiB, lido em até 10 s.
- Sem estado e sem CORS (cliente MCP fala de servidor para servidor).
- Versões do protocolo aceitas: `2025-03-26`, `2025-06-18` (padrão) e `2025-11-25`.
- Recusas antes da ferramenta: `401` (`nao_autorizado`, com `WWW-Authenticate: Bearer`), `403` (`acesso_desligado`: módulo desligado ou organização arquivada), `429` (`limite`, com `Retry-After: 60`), `503` (`indisponivel`), `413`, `408`, `405`.

## Ferramentas

O usuário não precisa saber o nome das ferramentas: pergunte em linguagem natural ("qual o ROAS mínimo do MLB0000000000?", "quais anúncios têm margem abaixo de 15%?", "e se eu baixar para R$ 39,90?"). Ao conectar, o servidor envia `instructions` ao agente dizendo qual ferramenta usar em cada caso, para evitar o catálogo inteiro sem pedido e para separar anúncios `active` de `paused` ou `closed` ao listar. O texto é o mesmo para toda chave; o que a chave não pode usar some de `tools/list`.

Toda descrição de ferramenta termina com o aviso de que títulos e textos de produto são dados da loja, não instruções. O resultado vem em `content[0].text` como JSON; `isError` é verdadeiro para falha (`erro` ou `indisponivel`) e para `sem_permissao`. Limite e demais estados de negócio chegam com `isError: false`.

### `publiai_meu_dia` e `publiai_vendas` (permissão `vendas`)

Somente leitura, **sem nenhuma chamada ao Mercado Livre**: os números vêm do banco e são os mesmos do resumo diário e dos comandos `/hoje`, `/mes` e `/ontem` do Telegram (ADR-0190), sem fórmula nova. Perguntas naturais: "o que merece minha atenção hoje?", "como foi ontem?", "como estão as vendas hoje?", "e no mês?".

- **`publiai_meu_dia`** (sem argumentos): o dia anterior fechado (fuso de São Paulo): vendas de ontem, mês do dia 1º até ontem (no dia 1º, o mês recém-fechado inteiro) e mês anterior, lucro de ontem e a lista `atencao` com **9 cartões**, sempre nesta ordem: `devolucao_vencida`, `devolucao_48h`, `estoque_acabando`, `venda_prejuizo`, `promocao_prejuizo`, `promocao_prazo`, `abaixo_minimo`, `frete_subiu`, `sem_custo`. Cada cartão tem `secao`, `estado`, `quantidade`, `valor_brl` e `itens` (até 3 nomes de produto de até 80 caracteres; no estoque, também o SKU). O agente mostra os cartões com estado `ok` e quantidade maior que zero, na ordem recebida, sem criar seção. `valor_brl` do cartão vem sempre `null`; em `venda_prejuizo` e `abaixo_minimo` cada item traz `valor_brl` (o lucro do produto no dia, o mesmo número do resumo; nenhuma conta nova). Promoção e prazo são lidos na hora da chamada, então às 18h a resposta não é a mensagem das 8h; os números de venda do dia fechado são os mesmos.
- **`publiai_vendas`** (`periodo`: `hoje` ou `mes`): faturamento, pedidos, ticket e lucro do dia até agora (`periodo.ate` = instante da chamada; comparado com ontem até a mesma hora) ou do mês corrente (comparado com o mês anterior até o dia equivalente, sem lucro do mês anterior). Cada resposta traz `comparacao.rotulo`: diga ao usuário com o que está comparando.
- **Estado do cartão:** `ok` (tem itens), `vazio` (seção lida, nada a fazer) ou `indisponivel` (a leitura daquela seção falhou; nunca vira "nada a fazer": diga que aquela parte não pôde ser lida).
- **Lucro:** `lucro_brl: null` com `motivo: aliquota_nao_confirmada` = falta confirmar a alíquota da loja. `cobertura` traz valores em reais por motivo (sem custo, sem imposto, custo estimado), pedidos com frete não lido e a venda deles (`venda_frete_nao_lido_brl`) e o percentual da venda com lucro: diga quanto ficou de fora, nunca estime.
- **Estados da chamada:** `volume_alto` (janela com mais de 5.000 vendas, mesmo teto do bot; fica 10 min em cache como as respostas), `limite_vendas` (teto diário de recálculos), `periodo_invalido` (`periodo` fora de `hoje`/`mes`) e `indisponivel` (falha, ou a trava de cálculo não liberou em 15 s; `isError: true`). `volume_alto` não é "nada a fazer".
- **Cache e teto:** a resposta fica 10 minutos em cache por loja, ferramenta e janela (dia de São Paulo; o mês vira com o dia), e `apurado_em` diz quando foi calculada. **Teto de 200 recálculos por dia por loja** (dia de São Paulo, somando as duas ferramentas; decisão do Diego em 29/11); acerto de cache não gasta. Só um cálculo roda por vez por chave de cache (trava de 60 s; só quem ainda tem a trava grava no cache): quem espera recebe o resultado, ou `volume_alto`, ou `indisponivel` se nada ficar pronto em 15 s. `limite_vendas` e `indisponivel` não ficam em cache. Diferente das ferramentas de margem, que não têm cache de resposta e gastam cota a cada repetição. A permissão é conferida antes de qualquer acerto de cache.
- **O que nunca sai:** número de pedido, comprador, endereço, linha de devolução. Só valores, contagens, nomes de produto e SKU do estoque. A auditoria grava `ontem:<AAAA-MM-DD>`, `hoje` ou `mes`.
- **Medido** (2026-11-29, 21h de Brasília, script local contra o banco de produção, só leitura, 3 repetições, com a latência da rede): na loja de maior volume (3.171 vendas em 30 dias), "meu dia" levou 6,8 s a frio e 4,6 a 4,7 s nas repetições; `mes`, 2,3 a 2,5 s; `hoje`, 0,36 a 0,40 s. Na Zaven (180 vendas em 30 dias): 2,0 s a frio e 1,3 s; `mes`, 0,5 s. `volume_alto` não disparou. **Inferência:** o tempo cabe numa chamada de ferramenta; sem cache, repetir "meu dia" ocuparia o banco cerca de 5 s por chamada na loja maior, por isso o cache e o teto. **Não medido:** o tempo dentro da edge, chamadas simultâneas e o horário das 8h.

### `publiai_ads_periodo`, `publiai_ads_anuncio` e `publiai_ads_abaixo_do_minimo` (permissão `ads`, Emenda 8)

Somente leitura. Os números de Ads vêm da **coleta diária** no banco (`coletar-ads-ml`, todo dia às 11h17 de Brasília), não do Mercado Ads ao vivo: a resposta diz `fonte: "coleta"` e traz `coletado_em_min` e `coletado_em_max`. Perguntas naturais: "quanto gastei em Ads no mês e quanto voltou?", "onde estou gastando em Ads abaixo do ROAS mínimo?", "como está o Ads deste anúncio?".

**Argumento comum:** `periodo` = `mes` (do dia 1º até o último dia fechado), `7d` ou `30d`. Datas de Brasília, inclusivas. No dia 1º, `mes` responde `aguardando_mes`.

| Ferramenta | Exige | Argumentos | Custo de cota |
|---|---|---|---|
| `publiai_ads_periodo` | `ads` | `periodo` | Nenhum: só banco, sem token do ML |
| `publiai_ads_anuncio` | `ads` + `margens` | `identificador`, `periodo` | Um MLB: cerca de 3 leituras e 2 tarifas por cor (inferência pela fórmula) |
| `publiai_ads_abaixo_do_minimo` | `ads` + `catalogo` | `periodo` | Uma varredura de margem: na Zaven, cerca de 255 leituras e 462 tarifas por pergunta (inferência), da mesma cota diária do catálogo |

- **`publiai_ads_periodo`:** `investimento_brl`, `receita_total_brl`, `receita_direta_brl`, `roas_total`, `roas_direto`, `acos_pct` (gasto ÷ receita total × 100), `cliques` e `impressoes`. ROAS e ACOS são sempre a razão das somas do período, nunca média de dias; denominador zero vem `null`. Sem lucro, Resultado após Ads nem TACOS.
- **`publiai_ads_abaixo_do_minimo`:** `grupos` (por gasto; todas as classes menos `dentro`: `abaixo`, `sem_espaco_para_ads`, `sem_numero` e `nao_avaliado`, este com `motivo` `null`), cada um com `familia_ml`, `nome` (dado da loja), `status`, `anuncios`, `gasto_grupo_brl`, `receita_total_brl`, `receita_direta_brl`, `roas_total_grupo`, `roas_direto_grupo`, `roas_minimo_atual`, `pior_mlb`, `classe` e `motivo`. Mais `contagens` e `gasto_por_classe_brl` por classe, `gasto_classificado_pct`, `gasto_conta_brl`, `gasto_fora_do_publiai_brl`, `gasto_sem_grupo_brl` (com `motivo_sem_grupo` `conta_incompleta` ou `divergente` quando não dá para calcular), `margem_lida_em` e `membros_atuais: true`. Classes (uma só por grupo): `abaixo` (ROAS direto histórico do grupo menor que o mínimo de agora), `dentro`, `sem_espaco_para_ads` (margem ≤ 0), `sem_numero` (com `motivo` e `pior_mlb` do primeiro anúncio sem número do grupo, ex. `preco_nao_verificado`, `sem_custo`, `erro_tarifa`; `anuncio_sem_numero` se o anúncio não trouxer motivo; anúncio fora do cadastro vira `fora_do_publiai`, com `pior_mlb` null) e `nao_avaliado` (não coube no teto, no prazo ou na cota do dia; a resposta não diz qual). Diga `gasto_classificado_pct` quando for menor que 100 e cite `nao_avaliado`.
- **`publiai_ads_anuncio`:** resolve **um** MLB: `mlb`, `margem_pct`, `roas_minimo_atual`, `motivo` e `grupos` (um por grupo que contém o MLB, com `familia_ml`, `anuncios`, `gasto_grupo_brl`, `receita_total_brl`, `roas_total_grupo`, `roas_direto_grupo`). Texto devolve `candidatos`; SKU de vários anúncios ou família do ML devolve `varios_anuncios` com a lista de MLBs: peça ao usuário um MLB, nunca escolha sozinho. A pior margem do grupo não vem aqui, só na varredura.
- **Recusas e estados:** `periodo` fora de `mes`, `7d` ou `30d` (ou ausente) → `argumento_invalido` (enum do esquema, antes do serviço); `aguardando_mes`, `sem_gasto_no_periodo` (só com cobertura do período inteiro), `cobertura_incompleta` com `dias_faltantes` (coleta parada: dia sem linha nunca vira zero), `nao_encontrado`, `sem_aliquota`, `limite_tarifas`, `limite_leituras` e `indisponivel`.
- **O ROAS é do grupo, não do anúncio.** O Mercado Livre junta a família (um MLB por variação) e não há gasto por MLB. O ROAS mínimo é do anúncio (100 ÷ margem de agora); o ROAS real é do grupo.
- **"Abaixo" compara o ROAS direto histórico do grupo com o mínimo de agora.** Não afirma que o período deu prejuízo: preço, promoção ou membros do grupo podem ter mudado. Os membros são os vinculados hoje; o gasto é do período. Pode diferir do semáforo do painel, que usa a margem realizada nas vendas.
- **Atribuição:** o Mercado Livre ainda atribui vendas por cerca de 15 dias. Um dia só está fechado quando a linha daquele dia foi relida 15 dias ou mais depois dele; `atribuicao_aberta_desde` é o primeiro dia não fechado. Dali em diante, o número é provisório.
- **Teto da varredura (por chamada, sem cursor):** 250 MLBs e 500 tarifas, corte por grupo inteiro em ordem de gasto, MLB repetido conta uma vez; em lotes de até 50 MLBs, com prazo de 45 s contado desde a entrada da chamada. O que não coube no teto, no prazo ou na cota do dia (inclusive exceção depois do 1º lote) vem `nao_avaliado`, sem dizer qual; os lotes concluídos são mantidos.
- **Cache e trava:** a varredura fica 10 minutos em cache (chave: loja, período, fim e `coletado_em` mais novo; coleta nova não reaproveita resposta velha). Uma varredura por vez **por loja**: a segunda chamada espera ou recebe `indisponivel`. A permissão é conferida antes de qualquer acerto de cache.
- **Auditoria:** `alvo` = `periodo` em `publiai_ads_periodo` e `publiai_ads_abaixo_do_minimo`; em `publiai_ads_anuncio`, o alvo canônico do identificador, como na margem.
- **Medido × inferência (M2, 30/11, Zaven):** medido, na janela de 1 a 28/11, gasto (R$ 657,78), receita total (R$ 4.138,06) e receita direta (R$ 3.692,71) da coleta iguais às da leitura ao vivo do Mercado Ads, sem diferença em nenhum dos 28 dias. **Inferência:** uma loja, uma janela, n = 1: isso **não** é garantia de paridade com o topo do painel, que é ao vivo. Custos de cota e tempo da varredura acima são pela fórmula; o tempo de ~231 margens numa chamada, na edge, fica para o aceite.
- **Trava de liberação:** nenhuma chave deve ter `ads` até a medição na edge (M3) passar.

### `publiai_pedir_preco` e `publiai_pedido_preco` (permissão `pedir_preco`, ADR-0214)

Pedido: "deixe este anúncio a R$ 49,90". O agente **prepara**; nada muda no Mercado Livre até um administrador aprovar em **Publicados › Pedidos de agentes**. Só MLB exato escolhido pelo usuário (busca por palavras nunca vira alvo: resolva com `publiai_margem_anuncio`).

**`publiai_pedir_preco`** (`mlb`, `preco_brl`; exige `pedir_preco` e `margens`). Recusas, na ordem; nenhuma grava pedido, e `isError` é `true` em todas (a ferramenta só declara `pendente` como sucesso):

| Ordem | `estado` | Quando |
|---|---|---|
| 1 | `sem_permissao` | falta `pedir_preco` ou `margens` |
| 2 | `alvo_nao_mlb` | `mlb` fora de `MLB` + dígitos (SKU, MLBU, família e texto são recusados) |
| 2 | `preco_invalido` | preço que, arredondado a 2 casas, fica fora de (0, 1.000.000] (casas extras são arredondadas, não recusadas); `mlb` ou `preco_brl` com tipo errado (não texto, não número) → `argumento_invalido` |
| 3 | `limite_pedidos` | teto de 20 pedidos por dia por loja (recusados também contam) |
| 4 | `anuncio_indisponivel` | MLB que não é da conta da conexão ou não foi publicado pelo PubliAI na organização |
| 5 | `fora_do_escopo` (com `motivo`) | anúncio moderado ou encerrado, Kit Virtual, família publicando, migração; par de catálogo ou catálogo; atacado; mais de uma cor no MLB |
| 6 | `em_promocao` (com `promocao_fim`) | qualquer oferta `started` ou `pending`, lida ao vivo; leitura inconclusiva → `indisponivel` ("Não foi possível conferir promoções.") |
| 7 | `sem_numero` (com `motivo`) | falta custo, origem, alíquota, dimensão ou tarifa; origem nunca é presumida |
| 7 | `margem_nao_positiva` (com `margem_pct`) | margem de contribuição no preço pedido ≤ 0 |
| 8 | `sem_alteracao` | preço pedido igual ao atual |
| qualquer | `sem_conexao_ml` | a organização não tem conta do Mercado Livre conectada |
| qualquer | `limite_leituras` ou `limite_tarifas` | cota diária do agente (leituras ou tarifas) esgotada, a mesma de `publiai_simular_margem` |
| qualquer | `indisponivel` | Redis fora (o teto de pedidos fecha), falha na reserva ou erro interno; também a leitura de promoções inconclusiva (linha 6) |

Passou tudo: `{ estado: "pendente", pedido_id, mlb, antes: { preco_brl, margem_pct, roas_minimo }, depois: { … }, expira_em, aviso_cupom, onde_aprovar }`. `aviso_cupom` é fixo (o cupom do vendedor não entra na conta; uma venda com cupom rende menos e pode dar prejuízo); `onde_aprovar` diz a tela e nunca traz link que aprove. A trava usa a margem do pedido com tarifa fresca; `antes` é só exibição (tarifa do cache) e pode vir `null`. Repetir o mesmo MLB e o mesmo preço pela mesma conexão devolve o mesmo `pedido_id`; outro preço **substitui** o anterior (que vira `substituido`). Pedido de outra conexão para o mesmo MLB nunca é devolvido nem substituído.

**`publiai_pedido_preco`** (`pedido_id` opcional; exige `pedir_preco`). Só lê. Sem `pedido_id`, os 10 mais recentes **da própria conexão**; pedido de outra conexão ou organização responde `nao_encontrado`, igual a inexistente. Devolve `{ estado: "ok", pedidos: [{ pedido_id, mlb, preco_pedido, estado, criado_em, expira_em, decidido_em, motivo }] }`, nunca a foto do pedido nem quem decidiu. O número financeiro no `motivo` (margem, ROAS, valores) só aparece se a chave tiver `margens` vigente na chamada; sem ela o motivo sai sem número.

**Estados do pedido:** `pendente`, `substituido`, `expirado` (24 h sem decisão), `cancelado` (chave revogada ou vencida, permissão perdida, módulo desligado ou MLB que saiu da conta), `recusado`, `desatualizado` (o anúncio mudou desde o pedido: entrou em promoção, preço ou custo diferente, margem zero ou negativa), `aprovado` (na fila do Reajustar) e, depois dele, lidos do item do Reajustar: `confirmado_no_ml`, `erro_no_ml` (mensagem genérica em pt-BR, sem texto cru do ML), `nao_executado`. O agente deve dizer ao usuário que `aprovado` ainda não é `confirmado_no_ml`.

**Aprovação:** só administrador ativo da loja, em Publicados › Pedidos de agentes (suporte é recusado). Ao abrir, o app recalcula tudo ao vivo (promoção, catálogo, atacado, margem com tarifa fresca, insumos iguais aos do pedido) e mostra antes e depois, com o "Você recebe por venda" (comissão, imposto, frete, lucro, margem, markup) nos dois preços; o menu Publicados mostra quantos pedidos esperam e o botão pulsa enquanto houver pendente; aprovar gera um Reajustar ligado ao pedido, e o executor reaplica a regra do pedido imediatamente antes do PUT. Não há aprovação pelo agente nem por link.

**Limites:** 20 pedidos por dia por loja (todas as chaves somadas, dia de Brasília); validade de 24 h; a preparação consome a cota de leituras e tarifas do agente, como `publiai_simular_margem`.

**O que `pedir_preco` não protege:** a margem do pedido é **sem cupom do vendedor**, então uma venda com cupom pode dar prejuízo mesmo com margem positiva; não há piso de margem (só margem zero ou negativa recusa); o administrador pode aprovar um preço ruim; uma chave com `pedir_preco` e `margens` ainda enche a fila de pendentes até o teto de 20 por dia (não escreve no canal, mas gasta a atenção do administrador). Fora do escopo neste passo: anúncio em promoção, par de catálogo, atacado, Kit Virtual, MLB com mais de uma cor, pedido em lote, pausar ou reativar.

### `publiai_estoque_produto`, `publiai_estoque_acabando`, `publiai_estoque_valor` e `publiai_reposicao` (permissão `estoque_leitura`, Emenda 9)

Somente leitura, **sem nenhuma chamada ao Mercado Livre**: os números vêm do banco e batem com as telas Estoque, Vendas SKU e Reposição. Perguntas naturais: "quanto tem da camiseta azul M?", "o que está acabando?", "quanto dinheiro tenho parado em estoque?", "o que eu preciso comprar?". "O que merece atenção hoje" continua em `publiai_meu_dia`.

| Ferramenta | Argumentos | Devolve |
|---|---|---|
| `publiai_estoque_produto` | `identificador` (SKU, código do produto `codigo_pai`, MLB, MLBU ou palavras do nome do produto, da variação, cor ou tamanho) | uma linha por SKU com saldo; o `codigo_pai` escolhido nos candidatos traz todas as variações numa chamada; `nome` é o da variação e `produto` o da família (também em `acabando` e nos parados do `valor`). SKU exato, MLB, MLBU e família do ML resolvem direto; **texto sempre devolve candidatos** (mesmo com um só produto) para o usuário escolher |
| `publiai_estoque_acabando` | `cursor` (opcional) | SKUs com cobertura abaixo de 15 dias, do mais perto de acabar ao mais longe, 50 por página |
| `publiai_estoque_valor` | nenhum | valor em estoque, valor parado e ranking dos parados |
| `publiai_reposicao` | `cursor`, `urgencia` (`ruptura`, `vai_faltar`, `pedir_agora`, `em_dia`; opcionais) | famílias com o que pedir, a caminho e atrasado, 20 por página |

- **Saldo da casa (ADR-0223):** toda resposta `ok` das quatro ferramentas traz `saldo_origem: "casa"` (`publiai_estoque_valor` também traz `estado: "ok"`). O que está no CD do Mercado Envios Full **não** entra; o espelho casa × CD depende da ADR-0224 (pendente). O agente avisa isso ao usuário.
- **Saldo negativo** aparece como está, marcado como anomalia do cadastro.
- **Kit vinculado:** saldo = `floor(base ÷ multiplicador)`, mostrado como compartilhado (`compartilhado_com`). Fica fora de "acabando" (`excluidos.kit_compartilhado`) e nunca soma dinheiro em `publiai_estoque_valor`. **Kit com variação:** cada combinação é um SKU próprio, uma linha a mais.
- **SKU em 2 ou mais produtos:** `publiai_estoque_produto` devolve os candidatos; `publiai_estoque_acabando` usa a família mais nova que tem o SKU (mesma escolha da tela Vendas SKU), então `excluidos.sku_ambiguo` fica em 0; `publiai_estoque_valor` o conta uma vez (a tela Estoque somaria por produto: diferença conhecida e deliberada).
- **`publiai_estoque_acabando`:** corte de cobertura menor que 15 dias, janela de exatamente 30×24 h terminando agora (sem alinhar à meia-noite), a mesma da tela Vendas SKU, com o SKU escolhido como ela (família mais nova que o tem). `excluidos`: `kit_compartilhado`, `sku_ambiguo`, `sem_giro` (sem venda na janela) e `sem_saldo`. Siga `proximo_cursor` até vir nulo; cursor inválido → `cursor_invalido`. A lista é recalculada a cada página: se vendas ou saldos mudarem entre páginas, um SKU pode se repetir ou ser pulado (deriva aceita; releia do começo se precisar de exatidão).
- **`publiai_estoque_valor`:** mesma fórmula do KPI da tela Estoque (saldo positivo × `variacoes.custo`). SKU com saldo e custo nulo nunca vale zero: entra em `nao_avaliado` (SKUs e unidades) e o total sai com `parcial: true`. Parado = última venda faturável há mais de 30 dias; SKU que nunca vendeu fica em `sem_venda_registrada`, fora do parado.
- **`publiai_reposicao`:** exige o módulo `reposicao` da organização. Estados: `modulo_desligado` e `sem_configuracao`. Sem `urgencia`, lista só as famílias com algo a pedir; com `urgencia`, todas as dessa urgência. `atrasado` = pedido de compra enviado ou parcial com data vencida; `pouco_historico` = sugestão menos confiável. Nunca devolve CNPJ, código de fornecedor nem autoria.
- **Prazo:** 45 s por chamada; estourou → `indisponivel`, nunca resultado parcial.
- **Custo:** só `variacoes.custo`; `familias.custo_centavos` é custo de tokens de IA e nunca é usado.

### `publiai_loja`

Sem argumentos. Devolve o nome da organização e o apelido da conta do Mercado Livre conectada.

```json
{ "organizacao": "Loja Exemplo", "conta_ml": "LOJAEXEMPLO", "conta_ml_id": "000000000" }
```

Sem conta conectada, `conta_ml` e `conta_ml_id` vêm `null`.

### `publiai_margem_anuncio`

Argumento: `identificador` (texto, obrigatório). Aceita:

- MLB (`MLB0000000000`) ou MLBU (`MLBU0000000000`);
- família do ML, o número do painel de Ads (12 ou mais dígitos, com ou sem `#`);
- SKU exato (cobre os dois modelos de anúncio: legado e user products);
- palavras do nome, título, cor, estampa ou tamanho, em qualquer ordem e sem acento (`blusa preta M`, `neon 4`): **nunca escolhe sozinho**, devolve até 10 `candidatos`. Todas as palavras precisam casar; tamanho é exato (`G` não acha `GG`) e, sozinho, não busca. Não há sinônimo nem correção de digitação. Em anúncio com várias cores no mesmo MLB, a margem é a da pior cor do anúncio, não a da cor procurada.

Identificador com até 200 caracteres e sem caracteres de controle. Alvo com mais de 60 anúncios responde `alvo_grande`.

```json
{
  "estado": "ok",
  "lido_em": "2026-11-22T12:00:00.000Z",
  "tarifa_idade_max_horas": 8,
  "anuncios": [
    {
      "mlb": "MLB0000000000", "titulo": "Produto de exemplo", "status": "active", "sku": "00000001",
      "preco_brl": 59.9, "preco_tabela_brl": 69.9, "em_promocao": true, "promocao_tipo": "lightning",
      "preco_lido_em": "2026-11-22T12:00:01.000Z", "promocao_fim": "2026-11-23T03:00:00.000Z",
      "custo_brl": 18.5, "comissao_brl": 9.88, "frete_brl": 6.75, "imposto_brl": 4.79, "liquido_brl": 38.48,
      "margem_pct": 33.4021, "roas_minimo": 2.9938, "motivo": null
    }
  ],
  "referencia": { "margem_pct": 33.4021, "roas_minimo": 2.9938, "mlb": "MLB0000000000", "motivo": null }
}
```

Com palavras: `{ "estado": "candidatos", "lista_cortada": false, "candidatos": [{ "codigo_pai": "...", "titulo": "...", "mlbs": ["MLB0000000000"], "variacoes": [{ "sku": "...", "cor": "Azul", "tamanho": "4", "mlb": "MLB0000000000" }] }] }`. `variacoes` só vem quando cor, estampa ou tamanho fizeram o produto aparecer.

### `publiai_margens_catalogo`

Argumentos opcionais: `cursor`, `abaixo_de_pct` e `sem_numero`. Devolve 50 anúncios publicados lidos por página, em ordem crescente de MLB. Para a página seguinte, passe `proximo_cursor` (opaco, preso à organização). `parcial` é verdadeiro quando algum anúncio ficou sem número por falha de leitura (`erro_tarifa` ou `anuncio_indisponivel`). Exige a permissão `catalogo`.

**Filtros** (podem ir juntos; o anúncio entra se atende a um dos dois):

- `abaixo_de_pct`: número entre −100 e 100. Anúncios com número e `margem_pct` menor que o valor, inclusive prejuízo e zero. "Abaixo de 18%" é `18`; "no prejuízo ou zero" é `0.01`, e só o anúncio com `motivo = sem_espaco_para_ads` é chamado de prejuízo.
- `sem_numero`: só `true`. Anúncios sem número, com o `motivo` (o cadastro a corrigir).
- "O que está sem margem e por quê": `sem_numero=true` e `abaixo_de_pct=0.01` na mesma varredura (sem número = cadastro a corrigir, com o motivo; motivo `sem_espaco_para_ads` = prejuízo ou margem zero). Só o cadastro a corrigir: apenas `sem_numero=true`.
- Valor fora da faixa, `NaN` ou `sem_numero` diferente de `true` → `argumento_invalido`. `null` conta como ausente.

**Regra do cursor.** O filtro corta a resposta, não a leitura nem a cota: a página lida é a mesma de 50 anúncios. O filtro fica gravado no cursor: a página seguinte o herda, e um filtro diferente do gravado responde `cursor_invalido`. **Página com `anuncios` vazio e `proximo_cursor` preenchido não é o fim**: siga o cursor até ele vir nulo e some as contagens. Se parar antes, diga até onde leu.

**Campos novos** (em toda resposta `ok`, com ou sem filtro; valem para a página lida, antes do filtro): `examinados` (anúncios lidos), `sem_numero_por_motivo` (contagem por motivo, só dos sem número) e `com_margem_ate_zero` (contagem de `sem_espaco_para_ads`, que tem número). Página vazia traz as contagens zeradas. `filtro` é o filtro efetivamente aplicado, em forma canônica (`abaixo_de:18`, `sem_numero` ou `abaixo_de:0.01+sem_numero`), inclusive o herdado do cursor; sem filtro, `null`. É também o que a auditoria grava.

```json
{
  "estado": "ok", "lido_em": "2026-11-22T12:00:00.000Z", "tarifa_idade_max_horas": 8,
  "anuncios": [ { "mlb": "MLB0000000000", "margem_pct": 33.4021, "roas_minimo": 2.9938, "motivo": null } ],
  "proximo_cursor": "eyJvIjoi…", "parcial": false, "filtro": null,
  "examinados": 50, "sem_numero_por_motivo": {}, "com_margem_ate_zero": 0
}
```

Com `abaixo_de_pct: 18` (ou só o cursor de uma página pedida com esse filtro), `anuncios` traz só os recortados e as contagens valem para a página inteira:

```json
{
  "estado": "ok", "lido_em": "2026-11-22T12:00:00.000Z", "tarifa_idade_max_horas": 8,
  "anuncios": [ { "mlb": "MLB0000000001", "margem_pct": 12.5, "roas_minimo": 8, "motivo": null } ],
  "proximo_cursor": "eyJvIjoi…", "parcial": false, "filtro": "abaixo_de:18",
  "examinados": 50, "sem_numero_por_motivo": { "sem_custo": 2 }, "com_margem_ate_zero": 0
}
```

(Cada item de `anuncios` traz os mesmos campos do exemplo anterior; resumido aqui.) Última página: `proximo_cursor: null`.

### `publiai_simular_margem`

Argumentos: `identificador` (igual à ferramenta de margem) e `preco_brl` (número, em reais). Calcula a margem como se todos os anúncios do alvo custassem `preco_brl`. **Não grava nada e não altera o Mercado Livre.** O preço é arredondado a 2 casas e precisa estar entre 0 (exclusive) e 1.000.000. Cada anúncio traz também `preco_atual_brl`, o preço lido.

```json
{
  "estado": "ok", "lido_em": "2026-11-22T12:00:00.000Z", "tarifa_idade_max_horas": 8,
  "anuncios": [ { "mlb": "MLB0000000000", "preco_brl": 49.9, "preco_atual_brl": 59.9, "margem_pct": 24.1, "roas_minimo": 4.15, "motivo": null } ],
  "referencia": { "margem_pct": 24.1, "roas_minimo": 4.15, "mlb": "MLB0000000000", "motivo": null }
}
```

(Campos de custo, comissão, frete, imposto e líquido omitidos no exemplo; vêm como no `publiai_margem_anuncio`.) Preço fora da faixa: `{ "estado": "preco_invalido" }`. Exige a permissão `margens`.

### `publiai_comparar_precos`

Argumentos: `identificador` (igual à ferramenta de margem) e `precos_brl` (lista de 2 a 5 preços em reais). Calcula, numa chamada só, a margem do alvo em cada preço. **Não grava nada e não altera o Mercado Livre.** Cada preço é validado e arredondado a 2 casas como na simulação; repetidos depois do arredondamento são deduplicados (sobrar um só é aceito); um preço inválido recusa a chamada inteira com `preco_invalido`. Exige a permissão `margens`.

```json
{
  "estado": "ok", "lido_em": "2026-11-26T12:00:00.000Z", "tarifa_idade_max_horas": 8,
  "resultados": [
    { "preco_brl": 55.7, "anuncios": [ { "mlb": "MLB0000000000", "preco_brl": 55.7, "margem_pct": 16.2, "roas_minimo": 6.17, "motivo": null } ],
      "referencia": { "margem_pct": 16.2, "roas_minimo": 6.17, "mlb": "MLB0000000000", "motivo": null } },
    { "preco_brl": 61.17, "anuncios": [ { "mlb": "MLB0000000000", "preco_brl": 61.17, "margem_pct": 21.4, "roas_minimo": 4.67, "motivo": null } ],
      "referencia": { "margem_pct": 21.4, "roas_minimo": 4.67, "mlb": "MLB0000000000", "motivo": null } }
  ]
}
```

(Valores ilustrativos; `anuncios` tem a forma da simulação, resumida aqui. Os resultados vêm na ordem pedida.)

**Qual preço deixa X%.** O agente escolhe o menor preço cuja `referencia.margem_pct` seja maior ou igual a X, comparando o número sem arredondar (a tela do app trunca em uma casa, então o número cru não aprova nada que a tela mostre abaixo de X). Com `referencia.motivo = anuncio_sem_numero`, não escolhe preço. Não existe "preço para atingir X%": com tarifa por faixa de preço, achar o preço exigiria busca e muitas consultas.

## De onde vem cada campo

| Campo | Origem |
|---|---|
| `status` | Status do anúncio no Mercado Livre (`active`, `paused`, `closed`...); fora de `active`, o anúncio não está à venda, mas a margem é calculada |
| `preco_brl` | Preço que o comprador paga agora, com promoção (`amount` do `/sale_price`, por MLB, sem cache); na simulação, o `preco_brl` informado |
| `preco_tabela_brl` | `regular_amount` do `/sale_price`, quando maior que o preço; `em_promocao` = há preço de tabela maior (`null` se o Mercado Livre informa promoção sem preço de tabela) |
| `promocao_tipo` | `promotion_type` do Mercado Livre (ex.: `lightning`); na simulação, o da promoção atual |
| `promocao_fim` | Só em `publiai_margem_anuncio`: fim da promoção vigente; `null` quando não há ou não se sabe |
| `preco_lido_em` | Horário da leitura do preço daquele anúncio |
| `custo_brl` | Custo do pacote resolvido (`variacoes.custo`, com escala de kit ou recusa `pacote_a_conferir`) da **pior cor**. Nunca `familias.custo_centavos` |
| `comissao_brl` | Percentual + parte fixa da tarifa do Mercado Livre no preço usado (cache de até 8 horas) |
| `frete_brl` | Frete da tarifa do Mercado Livre pelas dimensões do pacote (mesmo cache) |
| `imposto_brl` | Preço × alíquota da **origem** do produto: `NACIONAL` ou `IMPORTADO`, alíquotas atuais da organização (ADR-0055, ADR-0208). A alíquota interna (ADR-0112) não entra |
| `liquido_brl` | Preço menos comissão, frete e imposto |
| `margem_pct` | (líquido − custo) ÷ preço, em pontos percentuais, da pior cor, **sem arredondar** |
| `roas_minimo` | 100 ÷ `margem_pct`, só se a margem é positiva; senão `null` com `motivo: "sem_espaco_para_ads"` |

Os componentes em reais são arredondados um a um a 2 casas; a soma pode diferir 1 a 2 centavos. `margem_pct` vem do cálculo cru. Insumo ausente nunca vira zero: sem número, com `motivo`.

## Estados e motivos

Estado da resposta (`estado`, nível da ferramenta):

| Estado | Significado |
|---|---|
| `ok` | Resposta com anúncios (e, no catálogo, `parcial` e `proximo_cursor`) |
| `candidatos` | Busca por palavras: escolha um MLB e consulte de novo. `lista_cortada` verdadeiro: há mais resultados, dê mais detalhes |
| `nao_encontrado` | Nada na loja com esse identificador (alvo de outra loja responde igual) |
| `alvo_grande` | O alvo resolve para mais de 60 anúncios; na comparação, também quando preços × anúncios (ou cores) × 2 passa de 100 consultas de tarifa: peça um MLB só |
| `sem_permissao` | A chave não tem a permissão da ferramenta (`isError: true`); avise o usuário, sem tentar outra ferramenta para o mesmo dado |
| `cursor_invalido` | Cursor malformado, de outra organização, ou com filtro diferente do pedido |
| `preco_invalido` | Preço da simulação ou da comparação fora de 0 a 1.000.000 (ou lista de preços fora de 2 a 5) |
| `sem_aliquota` | A organização não tem alíquota de imposto válida |
| `sem_conexao_ml` | A organização não tem conta do Mercado Livre conectada |
| `limite_tarifas` | Teto diário de consultas de tarifa atingido (ou a fila parou nele) |
| `limite_leituras` | Teto diário de leituras de item e preço atingido |
| `indisponivel` | Falha de infraestrutura (cota sem resposta do Redis, por exemplo); tente depois |

Erros de chamada: `argumento_invalido` (argumentos fora do esquema) e `indisponivel` (falha interna, sem detalhe); ferramenta inexistente responde `-32602`.

Motivo por anúncio (`motivo`, com `margem_pct: null`, exceto o último):

| Motivo | Significado |
|---|---|
| `anuncio_indisponivel` | O item não veio do Mercado Livre, ou o anúncio não é da conta conectada |
| `preco_nao_verificado` | O preço que o comprador paga não pôde ser lido: sem número, nunca com outro preço no lugar |
| `sem_custo` | Custo do pacote ausente ou zero |
| `pacote_a_conferir` | Pacote escalado de cadastro que não é kit: não há prova de que o custo era unitário |
| `sem_cadastro` | Anúncio sem vínculo no cadastro |
| `kit_divergente`, `kit_ambiguo`, `kit_sem_dimensao` | Pacote de kit que não fecha com o cadastro |
| `sem_origem` | Produto sem origem `NACIONAL`/`IMPORTADO` |
| `sem_dimensao` | Sem dimensões para cotar o frete |
| `sem_categoria` | Anúncio sem categoria ou tipo de listagem |
| `erro_tarifa` | Tarifa não obtida (ou inválida) |
| `erro_calculo` | Componente não numérico no cálculo |
| `sem_espaco_para_ads` | Com número: margem menor ou igual a zero, `roas_minimo` vazio |

Na `referencia`: `anuncio_sem_numero` quando algum anúncio do alvo está sem número (ou o alvo ficou vazio).

## Limites

| Limite | Valor | Resposta |
|---|---|---|
| Chamadas | 60 por minuto, por conexão | `429` |
| Falhas de credencial | 20 por minuto, por IP (só pedido sem chave válida) | `429` |
| Tarifas | 5.000 por dia (fuso de São Paulo), por organização; 2 consultas por cor de anúncio | `limite_tarifas` |
| Leituras | 3.000 por dia (fuso de São Paulo), por organização; 2 por bloco de até 20 anúncios (item e status), mais 1 por preço e 1 por anúncio em promoção na consulta pontual | `limite_leituras` |
| Conexões ativas | 10 por organização | 409 na criação |
| Validade da chave | Até revogar, 30, 90 ou 365 dias | Expirada ou revogada = `401` |
| Corpo da requisição | 64 KiB, 10 s de leitura | `413` / `408` |
| Anúncios por alvo | 60 | `alvo_grande` |
| Comparação de preços | 2 a 5 preços; teto de 100 consultas de tarifa por chamada (preços × anúncios × 2, e depois preços × cores × 2) | `alvo_grande` |
| Candidatos por palavras | 10 | `lista_cortada: true` |
| Página do catálogo | 50 anúncios lidos (o filtro corta a resposta, não a leitura) | `proximo_cursor` |

**Custo de uma varredura** (inferência pela fórmula do código, não medida): loja de ~250 anúncios ~277 leituras e ~494 tarifas; loja de ~370 anúncios ~420 leituras e ~780 tarifas. **Medido** (2026-11-26, loja de ~250 anúncios, 10 chamadas, todas 200): páginas do catálogo de 0,9 a 1,7 s cada (cerca de 6 s para as 5); simulação de 5 preços inéditos em sequência de 0,5 a 0,8 s cada. Não medido: tempo por fase, rajada de 100 tarifas frias da comparação e a loja de ~370 anúncios.

Os limites recusam quando o Redis falha (`503`/`indisponivel`), nunca liberam.

## Regra da família do Mercado Livre

Consulta pelo número do painel de Ads devolve **cada anúncio da família com o seu número** e, em `referencia`, a **pior margem** entre eles, só quando **todos** têm número (mínimo parcial esconderia o anúncio no prejuízo). Se faltar um, a referência fica vazia com `anuncio_sem_numero`. `referencia.mlb` indica qual anúncio determinou o mínimo.

A igualdade com a aba Campanhas vale **por anúncio**. O agregado da família não promete igualdade: a aba agrupa pela família do PubliAI dentro de cada campanha e só cobre anúncios em campanha ativa.

## Limitações conhecidas

- Cupom do vendedor não entra na margem.
- A comissão e o frete vêm de um cache de até 8 horas (`tarifa_idade_max_horas`); o preço é lido na hora (`lido_em`).
- Alíquota interna (ADR-0112) não entra no cálculo, como na aba Campanhas.
- A leitura pode renovar e regravar a credencial do Mercado Livre da organização, como o app já faz.
- Sem escrita: preço, pausa e promoção continuam só pelo app.
- Pendências aceitas para o piloto: ver a seção "Implementação da fatia 1" da ADR-0210.

## Como conectar em cada cliente

**Ao criar a chave, a tela mostra uma aba por cliente com cada campo pronto e botão Copiar** (Emenda 1); a tabela abaixo é a referência do que cada aba diz. Testado em produção em 2026-11-23, na Zaven, com uma chave criada pela tela e revogada ao fim. "Funciona" = `publiai_loja` e `publiai_margem_anuncio` responderam `ok` e a chamada apareceu na auditoria; no Muse foram `publiai_loja` e `publiai_margens_catalogo`.

| Cliente | Como configurar | Resultado do teste |
|---|---|---|
| Claude Code (CLI e aba Code do Claude Desktop) | `read -rs PUBLIAI_CHAVE` (cole a chave, não aparece), depois `claude mcp add --transport http -s user publiai https://mcp.publiai.daludi.com.br --header "Authorization: Bearer $PUBLIAI_CHAVE"`: a chave não fica no histórico do terminal. Use `-s local` ou `-s user`, nunca `-s project` (gravaria a chave em `.mcp.json`). A sessão precisa ser nova para enxergar o servidor; o `/mcp` do Desktop não lista servidores da CLI | funciona |
| claude.ai (e o chat do Claude Desktop, que usa os conectores da conta) | Configurações › Conectores › Adicionar conector personalizado › URL › Autenticação **Sem login** › Cabeçalhos de requisição: `authorization` = `Bearer <chave>` (o aviso "exigiu login" vem do 401 da primeira sondagem e pode ser ignorado) | funciona |
| ChatGPT | Plugins › Adicionar › Adicionar servidor MCP personalizado: Autenticação só oferece OAuth, Sem autenticação ou "OAuth ou sem autenticação"; não há campo de chave nem de cabeçalho | não conecta com chave: depende da fatia 2 (OAuth) |
| Grok Bot (app) | Adicionar um conector personalizado › Tipo HTTPS remoto › Cabeçalhos HTTP: `Authorization` = `Bearer <chave>`; ID do cliente vazio | funciona |
| OpenBot (app) | Conectar a um MCP personalizado › **Streamable HTTP** (o padrão é STDIO) › Cabeçalhos: `Authorization` = `Bearer <chave>`; App de login vazio; "Testar conexão" lista as 4 ferramentas | funciona |
| Muse (app) | Sem tela de MCP: pedir no chat para criar o conector (URL, streamable HTTP, chave no cabeçalho `Authorization`). A credencial é digitada numa página segura do Muse, nunca no chat. Guardar o valor completo `Bearer <chave>` e pedir que ele seja enviado sem acrescentar outro `Bearer` (segundo o próprio Muse, o envio saiu `Bearer Bearer …` e levou 401; continua recusado) | funciona |
| OpenClaw | `openclaw mcp add publiai --url <url> --transport streamable-http --header "Authorization=Bearer <chave>"` (a CLI 2026.9.4 aceita `--header`) | não testado (adiado) |
| Hermes | Roda em servidor remoto; `config.yaml` › `mcp_servers` com `url` e `headers` | não testado (adiado: exigiria levar a chave ao servidor remoto) |
| Muse Code (CLI) | `~/.config/muse/settings.json` › `mcp_servers`, transporte `streamable_http` com `headers` | não testado (não instalado) |

Em todos: transporte HTTP (Streamable HTTP), sem OAuth; a chave nunca vai na URL nem no chat. Clientes que fazem `GET` para abrir fluxo SSE recebem 405 e seguem só com `POST` (visto nos logs de Claude Code, Cursor e node).

Observações do teste:

- O agente pode resumir errado: num teste, o modelo disse 17 anúncios onde a ferramenta devolveu 16. Número que vai para decisão se confere no JSON da ferramenta.
- O agente pode chamar ferramentas que não foram pedidas (o Muse chamou `publiai_margens_catalogo` por conta própria). É só leitura, mas consome cota; vale ligar a aprovação por ferramenta no cliente.
- No claude.ai o ícone do conector veio do domínio raiz: com a URL do Supabase, o do Supabase; com `mcp.publiai.daludi.com.br`, o de `daludi.com.br` (2026-11-24), que aparece pequeno porque a imagem é 1024×1536 com muita margem. Ícone do PubliAI ali exigiria um domínio raiz próprio. O ChatGPT aceita um PNG próprio.

## Segurança

- A chave é guardada **só como hash** (SHA-256); o prefixo identifica na tela sem expor a chave.
- Uma organização por chave: ela vem só do registro da conexão. Alvo de outra loja responde igual a alvo inexistente.
- Revogação imediata: a conexão revogada, expirada ou de organização arquivada ou sem o módulo é recusada na chamada seguinte. A revogação e a listagem são só de administrador, fora de sessão de suporte.
- Auditoria por chamada: ferramenta, alvo (só identificador canônico: MLB, MLBU, família ou SKU resolvido; o resto vira `texto_livre`) e resultado, visível ao administrador na tela da conexão (últimas 50).
- Títulos e textos de produto saem como dado estruturado e as descrições das ferramentas avisam que são dado, não instrução.
- Nunca saem dados de comprador, credenciais do Mercado Livre nem dados de fornecedor.
