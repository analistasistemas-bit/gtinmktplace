---
tags: [logs, changelog]
atualizado: 2026-12-30
---

# Changelog

## 2026-12-30 — Reposição: peça reservada para o Full sai da venda (ADR-0236) — main `28768c389`
- Reservar um plano desconta as peças da quantidade anunciada no Mercado Livre; cancelar devolve. O estoque da casa não muda.
- Despachar só passa com o Mercado Livre confirmando que as peças saíram da venda. Migration `20261230122833`, 30 edges.

## 2026-12-29 — Promoções: aba Por produto (ADR-0170, emenda 2)
- Busca um produto e mostra em quais campanhas ele está e para quais foi convidado. Só leitura; Aderir e Sair abrem o detalhe filtrado. Só frontend.

## 2026-12-29 — Leitura de promoções em fila única (ADR-0170) — main `aed2fe0fb`
- Campanha grande não fica mais presa em "Lendo anúncios…": uma leitura por vez, lotes de 60, e a falha aparece no card na hora. 10 edges, sem migration.

## 2026-12-28 — Estampa escrita no nome preenche a variação (ADR-0004) — main `5be490100`
- `… Est. Carnaval-2` vira `Carnaval-2` na variação, antes da busca por cor e da foto (antes: "Outra" ou a cor da foto). 6 edges, sem migration.

## 2026-12-28 — Aba Devoluções e frete da fatura (ADR-0231, ADR-0232) — main `4c0b7fe98` e `19908a295`
- Faturamento ganhou a aba Devoluções: estorno, taxa, motivos, produtos que mais voltam e perda real.
- Venda devolvida usa o frete cancelado e a tarifa de devolução da fatura do ML. Migration `20261228135945`, 11 edges e agendamento `ler-frete-fatura` de hora em hora.

## 2026-12-29 — Reposição: plano de envio ao Full (ADR-0235), entrega 1 no ar em 30/12 (main `48448ed69`)

- Plano salvo por organização; a mesma cor e tamanho não entra em dois planos abertos.
- Separação e conferência linha a linha, com o número do anúncio, e relatório em Excel.
- Sem ação de despachar até a peça reservada sair da quantidade anunciada (entrega 2).

## 2026-12-28 — Reposição: aba "Envio ao Full" (ADR-0233) — main `b1d937c99`
- Sugere quanto mandar ao Full por produto, cor e tamanho, pelo giro; limite do envio, lista para planilha e falta no rascunho de compra. Só leitura no ML.

## 2026-12-22 — Saldo a sacar sem corte por período (ADR-0230) — main `341f553ba`
- Financeiro: "Liberado a sacar" e "A liberar" somam toda venda não sacada, de qualquer data (antes, só vendas dos últimos 30 dias por padrão). Migration `20261222174947`.
- Reconciliação lê por pedido a venda antiga que a varredura de 2.000 pagamentos não alcança. 7 edges redeployadas; rodada das 20:00 BRT sem erro.

## 2026-12-19 — "Aplicar preço às demais" sem rajada no banco — main `6d8b4c970`
- Revisão: aplicar o preço a todas as variações recarrega a lista da família uma vez, no fim (antes: uma recarga de `familias + variacoes(*)` por variação; 101 variações travaram a API por ~2 min em 18/12 10:24 BRT). Só frontend, revisão Grok.

## 2026-12-17 — Atualizar estoque sem rajada, com contador (ADR-0227) — main `e4c3de34e`
- Tela do lote escuta só `lotes`; `familias` fora do realtime (migration `20261217163450`); contador "X de Y concluídas"; descartes com "Ver quais".
- UPDATE, split e CREATE nunca repetem escrita no ML depois de escrever: desfecho `publicado` ou `erro` "confira". 104 edges redeployadas.

Linha do tempo real, não redigida. Fonte: `docs/project-history.md` (curado até 2026-06-15) +
`docs/project-status.md` (snapshot mais recente) + histórico de commits na `main`. Ver
[[Sprint Atual]], [[Problemas Resolvidos]].

## 2026-12-16

- **Família presa em "publicando" vira erro sozinha** (ADR-0226; `main` `a7fa874c0`, migration `20261216185051`, edge `varrer-familias-presas` v1, schedule QStash a cada 10 min). Após o incidente, 2 famílias ficaram em `publicando` (ML recebeu, banco não gravou o status). A varredura marca `erro` quando a família está há 30 min em `publicando` e todas as filas `publish-ml` da org estão paradas há 15 min; nunca toca o ML. Retry automático do UPDATE descartado (estoque absoluto desfaria vendas). Revisão: Codex 3 rodadas + Fable 5.2 aprovado. Ver [[Problemas Resolvidos]].
- **Tela do lote não derruba mais o banco; erro fica até o OK** (`main` `732ec0ce2`, só front). Ação em massa de 152 famílias gerava um refetch pesado por evento realtime (~136 simultâneos → 504 no sistema todo por ~10 min). `useLoteRealtime` agrupa em 1 s e não sobrepõe consulta em voo; `toast.error` persistente com botão OK.
- **Kit Virtual na adesão a promoção: preço de cada peça avulsa** (`main` `184f2afc2`, `operacoes-massa` v78): bloco "Comprando separado" com quantidade × preço de hoje de cada peça e soma contra o preço do kit; peça sem leitura não soma. Kit vinculado intacto.

## 2026-12-15

- **Kit Virtual: lista de componentes completa** (ADR-0154 D-12; `main` `02a33cf3f`, `buscar-componentes-kit-virtual` v26, sem
  migration). O ML só pagina com `search_after_hash` na query string; no corpo repetia a página 1 e a lista parava em 50
  (Hairfly: 204). `lista_incompleta` + "Tentar de novo"; inelegíveis abertos ao buscar; reabrir usa o cache. Revisão
  Codex (3 rodadas) + Fable 5.2 (aprovada). Validado na Hairfly ("defri" mostra os defrizantes).

## 2026-12-11

- **Galeria IA: baixar imagens no computador** (`main` `95a6ba609`, só front). Ícone por imagem e "Baixar todas" em
  `.zip` (uma pasta por cor em "Todas as cores"); original do gerador, só imagem já exibida (cobrada); URL assinada
  renovada no clique. Revisão Grok (2 rodadas, aprovada).

## 2026-12-10

- **Galeria IA: "Aplicar todas"** (ADR-0201 emenda (p); `main` `18b82da2e`, `galeria-aplicar` v32, sem migration). Uma
  prévia única e um envio só (`confirmar_lote`); o servidor confirma cor a cor. Só User Products sem variações, só
  Substituir, até 12 MLBs por rodada. Revisão Codex (3 rodadas no plano e 3 no código) + Fable 5.2 (aprovada). Aceite
  real pendente.

- **Sugestão de resposta por IA lê o anúncio** (emenda ADR-0037; `main` `52b8194e`, `sugerir-resposta-pergunta` v36, sem
  migration). Perguntas e Mensagens: a IA recebe ficha técnica, variações e descrição ao vivo do ML, não só o título.

## 2026-12-06

- **Preço mínimo de venda à vista no kit e no Aderir** (ADR-0212, só frontend; `main` `e685a52b`). Criar kit mostra
  N × `PRECO` da base no modo `preco_venda`; o Aderir mostra o piso de cada anúncio, e o "Mínimo R$ 19,00 (frete
  grátis)" virou observação no rodapé.

- **Aceite da correção do operador na galeria da cor** (ADR-0215, fatia 2; só docs). "Gerar outra" com correção na
  capa de um produto real: a cor da tampa mudou como pedido, `correcao_operador` gravada e uma cobrança de R$ 0,50.
  Falta o aceite real nos 3 fluxos de kit.

## 2026-12-05

- **Galeria da cor: pedido incerto e cobrança pendente** (bugs antigos da ADR-0201/0203; `main` `6af0ec85`,
  `galeria-imagens` v8, sem migration). Envio de "Gerar" sem resposta fica guardado na aba (`sessionStorage`, 15 min) e
  reabrir o mesmo cartão (ou lote que o contenha) repete o MESMO `pedido_id` e texto congelado, com nova confirmação do
  operador. Toda imagem exibida e validada vai a uma fila de confirmação por anúncio (`src/lib/galeria/fila-exibicao.ts`)
  que repete até ok, mesmo depois de virar `desatualizada`. Cobrança, vaga e teto sem mudança (nota 14 no ADR-0215).
  Revisão Codex gpt-6.2-sol high (3 rodadas) + Fable 5.2 (APROVAR); aceite pela tela com mocks.

- **Correção do operador na imagem IA dos kits** (ADR-0215, fatia 1; `main` `32a9065b`). No "Gerar de novo" da foto da
  combinação, da capa do kit virtual e da capa com N unidades, o campo "O que corrigir? (opcional)" (até 300 caracteres)
  leva o texto ao gerador em `DATA.sugestao_operador`, só ajustando dentro das regras fixas. Fica gravado em
  `kit_variacao_imagens.correcao_operador` ("Gerada com a correção: …"); verificação e cobrança sem mudança.
  Edges `gerar-foto-kit` v23, `gerar-capa-kit-virtual` v9, `gerar-capa-kit-unidades` v14; RPCs de reserva `_v2`, v1
  removidas. Revisão Codex gpt-6.2-sol high em 4 rodadas (APROVAR). Falta aceite pela tela; galeria da cor = fatia 2.

- **Miniatura com lupa no Faturamento, Estoque e Promoções** (só frontend; `main` `ecc7ca7c`). A foto pequena de cada tela
  abre a foto grande num Dialog sem abrir a linha ou o card (envoltório `FotoAmpliavel`); sem foto, fica o ícone, sem ação.
  - Faturamento: vendas (cada miniatura da pilha amplia a sua), detalhe financeiro, Vendas SKU, itens do pedido,
    pós-venda e dossiê do SKU. Estoque: capa do produto (saiu de dentro do botão do card: `[foto] [▸ nome]`) e
    variações. Promoções: a foto grande é a original do ML (`-I` → `-O`), com volta à miniatura se falhar.
  - Fix que também vale para o Publicados: tocar no fundo (celular) não fechava a foto, porque a barreira de
    propagação impedia o clique de chegar ao `document`, onde o Radix fecha por toque.
  - Revisão Codex gpt-6.2-sol high: 4 achados, 3 corrigidos e 1 em parte (lupa sobre o ícone de falha do Estoque mostra
    "Foto indisponível").

## 2026-12-02

- **Aderir com kit: preço de hoje do avulso** (`main` `705e6f38`, `operacoes-massa` v65, no ar 07:56 BRT). O bloco
  "Produto unitário" mostra o preço atual do avulso da base (com ou sem promoção) e compara o kit com N avulsos;
  "kit não compensa" em vermelho quando kit ≥ N × unitário. Sai a simulação do mesmo desconto no avulso.

## 2026-12-01

- **Publicados: popover nas badges de kit** (só frontend; `main` `ce786445`, `0cc7e2c2` e `0f886b99`, no ar às 08:52 BRT).
  - "Compõe kit virtual" lista os kits virtuais do produto. A pill "Kit Virtual" lista os produtos do kit, com quantidade,
    SKU e status ao vivo do MLB exato; o componente sem anúncio no PubliAI aparece apagado.
  - "Tem kit vinculado" e "Tem kit com variação" listam os kits da base com o estado (aguardando, processando, falhou).
    No kit, "Kit ×N" e "Kit com variação" levam ao produto-base.
  - Cada item tem "ML" (nova aba) e "Ver na lista": troca de página, ou troca o filtro pela busca do MLB, e destaca a
    linha por 5 s com fundo e contorno fortes (pedido do Diego para o tema escuro).
  - Revisões: Codex gpt-6.2-sol no plano (2 rodadas) e Grok 4.7 no diff. Plano em
    `docs/superpowers/plans/2026-11-30-popover-kit-virtual.md`.

- **API de agentes v2, passo 3: Ads somente leitura e permissão `ads`** (`main` `8f1b6867` em 30/11 e `b68c89b3` em 01/12;
  `agentes` v15, `agente-conexoes` v6; migration `20261130151755`; ADR-0210 Emenda 8).
  - **Ferramentas:**
    - `publiai_ads_periodo`: gasto e retorno do mês, 7 ou 30 dias, da coleta diária no banco. Na Zaven, igual ao ML ao
      vivo nos 29 dias de novembro (M2 e M3);
    - `publiai_ads_abaixo_do_minimo`: grupos (família do ML) com ROAS direto abaixo do mínimo de agora; lista também
      os sem número (com o anúncio e o motivo) e os não avaliados. Zaven: 24,5 s na 1ª chamada e 3,6 s pelo cache;
    - `publiai_ads_anuncio`: ROAS do grupo ao lado do mínimo de um anúncio.
  - **Permissão `ads`:** desmarcada por padrão, nunca por omissão, revalidada a cada requisição; a varredura exige
    também `catalogo`, e a de um anúncio, `margens`.
  - **Prazo da varredura:** 45 s, por decisão do Diego, depois de medir 22 s com o prazo de 20 s.
  - **Tela:** quarta caixa "Ads" e chaves revogadas escondidas atrás de "Mostrar revogadas (N)".
  - **Revisões:** Codex `gpt-6.2-sol` high na emenda, no plano, no branch e na correção dos grupos sem número.
  - **Aceite:** varredura no Claude Desktop pelo Diego (1 chamada só, números iguais ao banco) e "o que merece atenção
    hoje" com uma chamada só (`publiai_meu_dia`), sem catálogo antes.

## 2026-11-30

**Reajuste em anúncio com par de catálogo (ADR-0196, emenda 2026-11-30).** Publicados altera o preço de anúncio de catálogo e do par normal + catálogo (linha-par `par_de`, mesmo alvo, claim depois do normal, trava de oferta dos dois lados). Migration `reajuste_par_catalogo`; edges `operacoes-massa` v63, `preco-avulso-kit` v9, `publicar-familias` v74, `reconciliar-convergencia-up` v110, `update-familia-ml` v181 (main `95237d51`, 01/12 00:55 BRT). Teste real 01/12: par em R$ 43,90 nos dois lados, conferido no ML; o ML não repassou o preço ao catálogo em ~2 s.

- **Kit duplicado barrado já no "Avançar"/"Próximo"** (`main` `5dfd945d`, só front). A trava de 29/11 só rodava no
  publicar e deixava preencher a etapa 2; agora os diálogos de Kit Virtual e kit com variação consultam antes de
  avançar. Revisão Grok 4.7 medium: 2 achados (resposta de outra abertura, peças editáveis) corrigidos.

- **API de agentes v2, passo 2: "meu dia", vendas e permissão `vendas`** (`main` `0d37ef32` a `7416f06b`; `agentes` v12,
  `agente-conexoes` v5; migration `20261129232437`; ADR-0210 Emenda 7).
  - **Ferramentas:**
    - `publiai_meu_dia`: o resumo de ontem em 9 cartões, sempre na mesma ordem: devoluções, estoque dos campeões,
      prejuízo, promoções, abaixo do mínimo, frete, sem custo;
    - `publiai_vendas`: hoje ou mês, com a comparação.
  - **Reaproveitamento:** usa o cálculo do resumo do Telegram, só banco, sem chamar o Mercado Livre; o Telegram não mudou.
  - **Permissão `vendas`:** desmarcada por padrão, nunca por omissão, e revalidada a cada requisição (quem criou a chave
    continua admin ativo).
  - **Proteções:** cache de 10 min, trava de 60 s e teto de 200 recálculos por dia por loja.
  - **Filtro de loja:** itens e custos de venda passaram a ser filtrados por loja no `metrics-repository` (o filtro
    existente nunca disparava) e na RPC de custo.
  - **Aceite:** pela edge real e no Claude Desktop, com números iguais aos do Telegram.

## 2026-11-29

- **Kit duplicado bloqueado + "Encerrar kit"** (`main` `506db2e2`; `criar-kit-virtual` v42, `criar-kit-variacao` v23;
  emendas aos ADR-0154 e ADR-0200). Kit Virtual recusa a mesma composição de kit publicado; kit com variação recusa
  mesma base + nº de peças; kit vinculado já recusava. Publicados ganhou "Encerrar kit" separado do "Refazer kit".
  Revisões: Codex `gpt-6.2-sol` (3 rodadas) e Grok 4.7 xhigh.

## 2026-11-27

- **API de agentes v2, passo 1** (`main` `00d01014`, `agentes` v11, `agente-conexoes` v4, migration `20261126125330`;
  ADR-0210 Emenda 6).
  - **Permissões por chave:** `margens` e `catalogo`; valor desconhecido nega tudo.
  - **Catálogo:** filtros `abaixo_de_pct` e `sem_numero`, com o filtro preso ao cursor.
  - **`publiai_comparar_precos`:** de 2 a 5 preços, com teto de 100 tarifas.
  - **Aceite:** em 29/11.

## 2026-11-25

- **Margem pelo preço que o comprador paga** (`main` `46f04c11` e `4ff1a212`, `agentes` v10, `ads-campanhas` v35, ADR-0210
  Emenda 5). A API de agentes e a aba Campanhas liam `price` do `/items`, que não acompanha promoção: 79 de 80 anúncios
  ativos da Zaven saíam com preço acima (mediana 18%) e ROAS mínimo otimista. Agora `/sale_price` por anúncio, sem cache;
  sem leitura, sem número. Novos campos `promocao_tipo`, `promocao_fim`, `preco_lido_em` e `status`. Aceite 5/5, 50/50 e
  volta do preço às 00h05 de 26/11.

## 2026-11-22

- **Central de Promoções descobre campanhas pela visão por anúncio** (`main` `d8904de2`, `sincronizar-promocoes` v51).
  A lista de promoções da conta no ML omite campanhas com convite aberto; o sync agora varre os anúncios ativos e acha as
  que faltam. Validado em produção: duas campanhas com aporte do ML entraram com 4 e 11 convites. Emenda ao ADR-0170.

## 2026-11-16

- **Publicados: ações secundárias no menu "⋯"** (`main` `46b8941e`). A coluna Ações fica com ML, Galeria e
  Pausar/Reativar; Criar kit, Migrar, Tentar catálogo, Corrigir e republicar e Remover vão para "Mais ações". O selo
  de promoção longo quebra linha. Os ícones não passam mais da borda a partir de 1440 px. Só front.

- **Vendas SKU mostra o tamanho** (`main` `0ce213f6`). Cada SKU traz `código · Tam. X` e, com uma roupa filtrada, a faixa
  "Unidades por tamanho (todas as cores)" responde qual tamanho mais saiu. Só front. Ver ADR-0172.

## 2026-11-15

- **Aderir promoção: produto unitário do kit** (`main` `4da759da`, `operacoes-massa` v58). Kit vinculado mostra, abaixo do
  "Você recebe por venda", o avulso da base com o mesmo desconto %: valor cheio, promoção, lucro, margem e markup.
- **Cadastro em grade: Avançar sempre clicável** (`main` `1d09de2b`). Com pendência, o clique rola até o 1º campo
  faltante, foca, marca em vermelho e avisa por toast no topo; nada é salvo. Pendência numa célula leva à grade e o aviso
  nomeia o SKU. Estender grade e Cadastrar produto continuam com o botão travado.
- **Publicados esconde encerrados** (`main` `ae9be4a7`). Padrão "Todos exceto encerrados"; busca e filtro "Encerrado"
  ainda mostram. Encerrado com venda segue não removível (apagar a família zera o imposto das vendas antigas — ADR-0168).

## 2026-11-13

- **Kit vinculado: remover tamanho na etapa 2** (`main` `a481bb69`). Com 2+ kits, cada card da revisão tem "Remover";
  com 1 kit o botão some.
- **Aviso de pedido cancelado com motivo real** (`main` `5d73552d`). Telegram mostra "estoque NÃO reposto" no título,
  `Motivo:`/`Desfecho:` do claim do ML, "já saiu" × "não dá para saber" e o link do pedido. Ver ADR-0121 (emenda 6).

## 2026-11-12

- **Kit com variação: galeria das peças** (branch `worktree-kit-galeria-pecas`, aguardando "atualizar"). O anúncio do kit leva a foto
  do kit e, depois dela, fotos intercaladas dos anúncios das peças da combinação, lidas do ML (nada copiado). Prévia na etapa 2
  do Criar kit e no Montar mais, com remover e "Só a foto do kit". Ver ADR-0200 (adendo 12/11).

## 2026-11-11
- **Envio mais caro que a venda:** etiqueta cancelada pelo ML (`cost_exceeded`) não gera mais frete no PubliAI (era R$ 57 numa venda de R$ 40,99, lucro −R$ 44 falso no Telegram). Frete zera em `upsertVenda` e `sync-venda` avisa a categoria `financeiro`. Ver `docs/reference/edge-functions.md`.

## 2026-11-09

- **CREATE com preços divergentes em categoria User Products vai pela saga** (emenda [[0160-preco-por-variacao-sob-user-products|ADR-0160]], dívida nº 9 resolvida): família nova com cores a preços diferentes em categoria UP caía no split e parava em "exige item plano (User Products)". Agora `publicar-familias` lê o cache `ml_formato_publicacao` no CREATE, e `publicar-split-ml` tenta primeiro a faixa com ≥2 cores; `FORMATO_INCOMPATIVEL` semeia o cache e reenfileira no `publish`, sem retry. Estado misto e >100 cores viram erro explícito. Validado em produção: família de 8 cores em 3 preços publicada como 8 itens UP. Em produção desde 2026-11-09 (main `6ef99950`; `publicar-familias` v65, `publicar-split-ml` v140).
- **Adesão com 400 SIBLING não vira erro** (emenda [[0174-operacoes-em-massa-promocoes-v2|ADR-0174]]): na Black Friday da AVIL, 30 de 32 adesões deram "Erro", mas 28 já estavam na campanha — o ML propagou a oferta do pai legado às cópias de catálogo. O executor relê o ML: "Já estava" ou "Bloqueado"; falha na releitura segue "Erro". Em produção desde 2026-11-09 (main `d904c872`; `operacoes-massa` v51).

## 2026-11-08

- **Campo Marca / Fabricante no cadastro** (emenda [[0188-marca-por-produto|ADR-0188]]): o cadastro pela nota gravava o emitente (uma revenda) como fornecedor e, sem marca, ele ia ao ML como BRAND/MANUFACTURER — anúncio bloqueado. O campo aparece em toda org (simples e grade) e grava `familias.marca`; obrigatório e vazio no cadastro pela nota; edge recusa nota sem marca e trata marca trocada no retry como divergência. Em produção desde 2026-11-08 (main `a3e180dc`; `cadastrar-produto` v44, `adicionar-variacoes-familia` v31).

## 2026-11-07

- **Tabela oficial de CEST** ([[0197-tabela-oficial-cest|ADR-0197]]): `cest_oficial` com 1.200 pares do Convênio ICMS 142/2018. Na entrada por nota sem CEST no XML, candidato único por NCM completo preenche como sugestão, e os demais casos viram escolha com a descrição oficial. A declaração passa a ser "Este produto não se enquadra em CEST".
- **Selo do CSOSN e regra do CEST** (emenda [[0135-cadastro-fiscal-e-faturador-do-ml|ADR-0135]]): na entrada por nota, o CSOSN deixa de dizer "Veio da nota do fornecedor", porque ele nunca é copiado da nota; o selo agora é "CSOSN de saída da empresa — confira". Documentação corrigida: CEST não depende de ST.
- **Cor composta e dicionário de cores** (adendos [[0004-atribuicao-de-cor|ADR-0004]]): "Marrom Dourado", "Castanho Claro" e "Vermelho Intenso" deixam de ser cortados para uma palavra; `Louro`, `Loiro` e `Chocolate` entram no dicionário, sem contar "para cabelo loiro" ou "sabor chocolate" como cor. Em produção desde 2026-11-07 (main `56ee37ad` e `c635cb5d`).
- **Identidade do produto no título** ([[0198-identidade-do-produto-no-titulo|ADR-0198]]): "2 em 1" não vira cor, ingrediente não confirma cor, nome comercial vai para `modelo` e sai por último no corte; produto simples sem cor mostra "Sem cor" e "Produto único"; Revisão avisa palavra do nome fora do título e título repetido no lote. Em produção desde 2026-11-07 (main `c0640e02`).
- **`openai/gpt-6-luna` como modelo de texto padrão** (adendo [[0074-selecao-de-modelo-ia-por-organizacao|ADR-0074]]): todas as orgs; 76 de 76 copies sem falha contra 27 de 36 do `gpt-4.1-mini` em aviamento e grade, menos da metade do custo; copy passa a ter limite de 45 s. Em produção desde 2026-11-07 (main `80ea08a1`).
- **Metragem com ponto de milhar**: "10.000MT" saía "000m" no título; corrigido em metragem, contagem e conversão de unidade. Em produção desde 2026-11-07 (main `e30fb214`).
- **Anexo nas mensagens pós-venda** (emendas [[0067-mensagens-pos-venda-ml|ADR-0067]] e [[0192-posvenda-ml-acoes|ADR-0192]]): foto ou PDF até 5 MB junto com o texto na tela de Mensagens; anexos enviados e recebidos aparecem no histórico; envio passa pela trava de `ml_posvenda_acoes` por pack, com conferência e liberação manual. Em produção desde 2026-11-07 (main `3236f39a`).
- **Piso de R$ 19 em toda campanha** (emenda [[0174-operacoes-em-massa-promocoes-v2|ADR-0174]]): sugerido abaixo de R$ 19 com faixa que alcança o piso fica em R$ 19; o resto some de Sugestões, Convidados e da contagem; servidor recusa aderir, alterar preço e Reverter abaixo do piso em qualquer tipo. Antes só Relâmpago e ofertas fixas. Em produção desde 2026-11-07 (main `8d109728`).
- **Trava da oferta no UPDATE** ([[0196-alterar-preco-em-publicados-com-oferta-e-atacado|ADR-0196]], emenda; item 9 do [[0174-operacoes-em-massa-promocoes-v2|ADR-0174]]): UPDATE recusa, com motivo, o produto cujo preço novo fica igual ou abaixo de oferta vigente ou agendada; os demais do lote seguem. Em produção desde 2026-11-07 (main `b663ea5d`). Limite aceito: oferta nova ou preço editado inline entre o clique e o worker não é detectado.
- **Alterar preço com oferta e atacado, Fatia 1** ([[0196-alterar-preco-em-publicados-com-oferta-e-atacado|ADR-0196]], Proposto): em produção desde 2026-11-07 (main `47fe66f5`; `operacoes-massa` v42, `publish-familia-ml` v156, `update-familia-ml` v156, `reconciliar-convergencia-up` v84); 1ª operação real pendente. Fatia 2 suspensa (ML recusa subir oferta, `PRICE_GT_CURRENT`); Fatias 3 e 4 não feitas. Medido: Relâmpago `started` mantém a oferta; SMART sem reconvite em 2 h.

## 2026-11-05

- **Nota do Faturador com a cor do SKU** (emenda ADR-0181 D-5, main `0ff8783e`): `fiscal_information.title` vira o xProd e é gravado por SKU, mas vinha da família; cor citada no texto agora vira a cor do SKU. `sincronizar-fiscal-ml` v25, `monitorar-moderados` v105. Auditoria no ML: 308 SKUs de Zaven e Daludi sem divergência. Ver [[Problemas Resolvidos]].

## 2026-11-04

- **Clareza no Aderir** ([[0194-sugestoes-de-promocao|ADR-0194]], emendas): preço atual no card e no painel, "Vendeu 0 · esperado ~3", conta completa em Clássico ou Premium, adesão a várias campanhas DEAL em sequência, recálculo ao editar o preço, Preço R$ como padrão, "Piso fora da faixa" e "Custo fora da faixa". Logo pulsando nos carregamentos da Central.
- **Custo em Publicados** ([[0185-republicar-e-kit-pela-familia-vigente|ADR-0185]], emenda): painel e exportação liam o custo da família mais antiga (Avil: 1.340 de 3.295 SKUs diferentes); agora usam o mais recente por SKU.
- **Sugestões de promoção** ([[0194-sugestoes-de-promocao|ADR-0194]]): aba nova na Central com produtos que vendem pouco e têm convite, em duas faixas (Quase vendendo, Invisível), ordem por Oportunidade, Aderir por card e Dispensar por 30 dias. Migration `20261104010745`. Avil: 85 sugestões.

## 2026-11-03

- **SMART_LIGHTNING e Preço competitivo pelo app** (emenda ADR-0174): motor com escrita idempotente, piso R$ 19, aviso de tipo novo e tela. Migration `20261103234235`.
- **Nota de compra: etapa fiscal toda preenchida** (emenda ADR-0181 D-10): produto novo chega com NCM, origem, FCI, CSOSN, CEST e descrição; operador só confere. Regras validadas pelo contador da Daludi Shop e pelo Codex. Exceção de ICMS exige escolha manual; origem binária pré-selecionada só com módulo fiscal.
- **Dashboard: pausados de família UP** (só front, main `9a112d6b`): KPIs agregam os SKUs como a tela Publicados; SKU principal zerado não conta mais a família como pausada. Ver [[Problemas Resolvidos]].
- **Promoções/Publicados pós-uso real** (só front): 1ª alteração de preço em massa real validada (Zaven, 13 jaquetas a R$ 43,90); aura + raio em todos os diálogos `processando` (`99c2091c`); aba Em promoção paginada e em ordem de descrição + fim da página sem faixa preta (`<main>` relative, `bb2c0555`); selo "· N sem estoque" em Publicados (`f929b980`); "Tentar novamente N com erro" nas operações de promoção (`9a9485d7`).
- **Central premium, relatório mensal e fechamento automático** ([[0193-relatorio-mensal-do-cliente-e-fechamento-automatico|ADR-0193]], 5 fatias, main `ae4072cf`): PDF "Relatório mensal do cliente" com Pix BR Code, aba Resultados premium (`monthly_report`, cache `platform_org_month_metrics` v2), dados de recebimento + `due_day`, edge `fechar-mes-plataforma` (QStash `scd_6DQnEroeusFMAa8hdA5215nfZgZk`, dia 01 06h BRT, secret `PLATFORM_SYSTEM_ACTOR_ID`) com aviso Telegram `fechamento_mensal`, redesenho das demais abas. Migrations `20261102234250`, `20261103004908`, `20261103014103`. Validado Avil 2026-10: lucro após Ads R$ 18.628,68. Dry_run 2026-10: Hairfly e Zaven fechariam; as demais "mês anterior aberto". Pendente Diego: dados de recebimento, assinar o aviso, fechar setembro/outubro.
- **Devolução automática na cobrança** (main `b7555f4d`, emenda ADR-0155, migration `20261102221455`): `platform_auto_refund_cents`; Out/2026: 17 pendências → 0.

## 2026-11-02

- **Relâmpago pelo app** (main `88a7aa80` + docs `d6cc76d4`, emenda ADR-0174): aderir/sair de LIGHTNING pelo motor de operações, piso R$ 19, stock = mínimo do ML, faixa das duas visões; Central da Relâmpago corrigida (sugerido/faixa da visão por item). Migration `20261102235326`; edges operacoes-massa v29, sincronizar-promocoes v29, ads-campanhas v12, coletar-ads-ml v19, coletar-trafego-ml v18. Validado: spike na Avil (aderir 201 + sair confirmado) e sync 282/282 sem estouro de CPU.
- **Promoção parcial em família UP no Publicados** (main `0571d3c8`, só front): Avil, Tecido Ponge
  com 1 de 8 SKUs na 11.11 não mostrava promoção — a linha lia o `/sale_price` só do item principal
  (fora da campanha). `agregarStatusUP` conta os SKUs em promoção; selo "Em promoção · N de M
  variações" quando parcial. Preço riscado segue só quando o principal está em promoção.
- **Logo PubliAI pulsando nos carregamentos** (main `8cb4aafa`, só front): `CarregandoMarca` ganha
  atraso de 300 ms (cache não pisca) e variantes `compacta`/`tela`; substitui o "Carregando…" seco em
  19 pontos (Suspense de rota, guards de sessão/permissão, Progresso, Relatório, Revisão, Lotes,
  Configurações, Estoque, Pulse, 5 abas do Faturamento). Skeletons com o layout real ficam.
- **Pergunta em anúncio inativo** (main `052e60ff`, `responder-pergunta` v44): o ML recusa resposta
  em anúncio pausado/finalizado (400 `not_active_item`) — Avil, Tecido Oxford pausado na manhã
  seguinte à pergunta. O card pendente mostra "Anúncio pausado/finalizado/inativo" pelo
  `ml_trafego_item.status` (sem bloquear o envio) e o erro vira 409 `anuncio_inativo` com a
  orientação de reativar.

## 2026-11-01

- **Daludi Shop vira PJ e emite NF-e pelo ML** (ADR-0135): conta ML convertida para CNPJ, emissor
  configurado, fiscal nos 27 produtos (9 pelas notas de compra, 18 sem nota — conferir depois).
- **Fix do vínculo fiscal em anúncio sem variação** (main `88465891`, `sincronizar-fiscal-ml` v21): a
  sentinela do ADR-0084 (`ml_variation_id = ml_item_id`) ia como `variation_id` → 400 10094.
- **Fiscal nas cópias de catálogo** (emenda ADR-0135, main `60867527`, `sincronizar-fiscal-ml` v22 +
  `monitorar-moderados` v102): cópia de catálogo criada pelo ML ficava "Sem dados fiscais" e travava a
  expedição (`invoice_pending`). Agora o push vincula as cópias e a revarredura 6/6h cobre as novas.
- Pedido feito antes do emissor configurado fica "Anúncio sem dados fiscais" mesmo com SKU pronto —
  saída é "Adicionar dados fiscais" no próprio pedido.
- **Badge do Pós-venda igual ao avatar** (main `09372603`): "N aguardando resposta" do avatar soma
  perguntas + conversas sem resposta; as abas Pós-venda/Mensagens só somavam não lidas no ML e
  mostravam 0. Passam a somar também as lidas "Sem responder" (`mensagensPendentes`).
- **Conversa com reclamação aberta** (emenda ADR-0067, main `4ea30059`, migration `20261101214140`,
  `responder-mensagem` v39): o ML recusa a mensagem (403 `blocked_by_claim`). A conversa sai de
  "aguardando" (RPCs + front), o card mostra "Em reclamação" com link para Reclamações, e o 403
  vira 409 `reclamacao_aberta`. Daludi: 3 → 2 aguardando.

## 2026-10-31

- **/ads redesenhado no padrão do Mercado Ads** (emenda ADR-0179, main `89f45136`, edge `ads-metricas` v3):
  KPIs do ML, campanhas por data e visual premium. "Vendas atribuídas" passou a ser unidades, como no
  painel do ML (`66815230`). Conferido na Avil: investimento API × coleta com 0,005% de diferença.
- **Polimentos do /ads** (main `6ccff859`, só front): "—" curto nas tabelas com o motivo em popover
  (clique, toque, teclado); R$ sem quebra no card do detalhe; conciliação ok com diferença ≤ max(R$ 1,00;
  0,1%) entre coleta e leitura ao vivo — acaba o aviso por centavos (ex.: R$ 0,18).

## 2026-10-28

- **Kit Virtual reativado na reposição** (emenda ADR-0154/0111, main `0e0eb102`): o ML pausa o kit
  quando um componente zera e não o reativa quando ele volta. `sincronizar-estoque` agora reativa o
  kit `publicado` em push de reposição, se todos os componentes têm saldo. Caso real: MLB5433591725.

## 2026-10-25

- Resumo diário inteligente, fase 1: seção 📦 Estoque acabando (campeões de lucro 30d com cobertura < 7 dias
  ou zerados com venda recente) e prejuízo nomeado no ⚠️ Atenção; falha da seção não derruba o resumo. ADR-0190, emenda.
- Telegram em blocos para celular em todas as mensagens (gerenciais e demais) + divisão acima de 4096
  sem cortar conteúdo (main `3f43e4f6`, `04b1def1`; 20 edges). ADR-0190, emenda.
- "✓ Comandos ativos" em Configurações › Notificações: `telegram_config_status()` ganha
  `comandos_ativos` (main `de884da6`, migration `20261025152230`). Hairfly Cosmeticos com comandos
  ativos; a org "Hairflay" usa o mesmo token e não deve ser ativada.

## 2026-10-20

**"Metragem: 120ml" na descrição virou Volume/Peso.** Ao criar o kit da Água Micelar Gottin, a descrição herdada da base dizia "Metragem: 120ml". Com UNIDADE=UN a IA rotulava ml como metragem, apesar da regra do prompt. O novo guard determinístico `corrigirRotuloQuantidade` troca o rótulo para Volume (ml/l) ou Peso (g/kg) em toda descrição da IA, no Criar kit vinculado e no Refazer kit virtual; metragem real fica intacta. 6 edges redeployadas. Main `89577af0`. As 2 famílias legadas se corrigem com "Regenerar copy" + Atualizar.

**Aba Campanhas no /ads (emenda ADR-0179).** A Hairfly tinha campanha ativa sem gasto e o `/ads` ficava vazio. Agora há abas Desempenho | Campanhas: campanhas ativas/pausadas por família, régua "Margem para Ads" (ACOS de equilíbrio pelo preço × ACOS-alvo), alertas de ROAS objetivo acima da margem, patrocinado parado e parcialmente patrocinado. Edge `ads-campanhas` (só GET, cache 10 min). Spike 057: o filtro `campaign_id` do ML não é confiável e `hold` no Ads não é parado. Main `33186857`.

**Custo de pacote no anúncio próprio (emenda ADR-0151).** A Central de Promoções multiplicava pelo `UNITS_PER_PACK` o custo de produto já cadastrado como pacote (Linha C/10 da Avil: R$ 64 → R$ 640, margem −344 %). Regra da operação: o custo da planilha é sempre o do pacote da nota; no anúncio próprio nunca escala. Linha C/10 → 28,1 %. 5 edges redeployadas. Main `04fd140c`.

**Carregamento do /ads com a marca.** O esqueleto escuro virou a logo PubliAI pulsando com a mensagem do que está sendo lido (aviso após 6 s). Main `044740de`.

**Marca por produto (ADR-0188).** Diego quis definir a marca própria pela tela e, num produto da Zaven, usar a marca real (camisa Lacoste revendida original). A marca agora fica no produto (`familias.marca`): cadastro pelo Estoque nasce com a marca da org e aceita outra; "Editar marca" no card manda ao ML na hora (só PUT de BRAND, nunca republica); planilha segue o FORNECEDOR, mas a marca do produto vence no UPDATE. Validado no 00000064: Zaven → Lacoste → Zaven, status ok, o ML devolveu a família original.

**Auditoria fiscal fechada (emendas ADR-0135).** Diego pediu certeza de emitir NF pelo Faturador do ML. Dados: 130/130 SKUs Zaven com `can_invoice=true` e fiscal igual ao banco. Código (auditoria Codex astra): corrigidos em 5 entregas os caminhos que deixavam SKU sem fiscal (split, cor nova em somente-estoque, edição, kit virtual), a recuperação do push que se perdia, a escrita direta de `can_invoice` por membro (trigger), o regime presumido "simples", CSOSN/FCI sem domínio, EAN de código interno e o peso fora de `tax_information` (confirmado no ML: `gross_weight 0.300`). Main `c2cf1ef8`.

## 2026-10-19

**NCM validado na tabela oficial (ADR-0187).** O 00000140 da Zaven saiu com NCM `75937727` (inexistente, copiado da nota do fornecedor) e o ML recusou o fiscal. Tabela Siscomex (10.516 códigos) no banco, trava em todo escritor, FK `NOT VALID`. **Semáforo fiscal (emenda D-10):** `/can_invoice/items` dá 403 ao app; passou a ler `fiscal_information/{sku}`.

## 2026-10-18

**Marca própria da Zaven (ADR-0186).** Anúncio da Zaven mostrava "Marca: STAR GLAMOUR" — o fornecedor onde a mercadoria é comprada. Org com marca própria passa a publicar BRAND = marca da org; os 7 anúncios pausados (109 SKUs) foram corrigidos pelo worker `sincronizar-marca-ml`, só PUT de BRAND, sem republicar (imagens postas direto no ML). Medido: o ML move os SKUs para um `family_id` novo em segundos após trocar a BRAND.

**Título de roupa em grade orientado a palavras-chave (emenda ADR-0184).** Diego reprovou composição no título ("Camisa Masculina 90% Algodão 10% Elastano"). Pesquisa nos mais vendidos do ML mostrou que ninguém usa percentual; o que vende é peça + gênero + modelo/corte + nome do tecido, com sinônimo da peça e "Kit N" no começo. Regra nova definida pelo Codex (delegação do Diego): tecido sem percentual, sinônimo só de dicionário e da fonte, característica copiada da fonte como expressão, marca no fim e cortável. A camisa vira "Camisa Masculina Algodão Egípcio Com Elastano".

**Copy de grade corrigida (emendas ADR-0183/0184).** Camisa da Zaven saiu "Camisa Masculino … 90% 10% Elastano" e sem perguntas/fechamento. Título agora concorda o público com a peça pelo código e não deixa percentual solto; a descrição ganha a pergunta de público (gênero do cadastro), que completa as 3 perguntas quando a fonte só tem composição, e a frase final não é mais cortada.

**Roupas e calçados A–D (emenda ADR-0182).** Pedido do Diego: publicar qualquer roupa. Auditoria da árvore de vestuário do ML mostrou só 10 tipos cobertos; entram vestido, moletom, blusa, colete, suéter, camisola, roupão, jaleco, kimono, poncho (peito), saia, calcinha, cueca, legging, short/calça fitness, calça de trabalho/tática, tutu (quadril), bota, sapato social, scarpin, sapatilha, pantufa, alpargata (calçado) e terno, macacão, conjuntos fitness/lingerie, top, corset, baby doll, cinta, meia-calça e uniformes (sem guia). Ensaio real: 87/93 casos OK; o resto recusa com mensagem tamanho que a categoria não tem. Fora: bebê, meias, sutiã/pijama (falta tabela de busto).

**Camiseta e camisa na grade Letras (emenda ADR-0182).** Camisa masculina da Zaven (`00000069`) chegou na Revisão com "Categoria indefinida": o ML só sugeriu Camisetas e Regatas e Camisas, domínios que a guia de tamanhos ainda não cobria, e o filtro da grade descartou os dois. Medido na API real: exigem as mesmas colunas da camiseta esportiva (peito). Agora entram na guia de tamanhos e na escolha de categoria.

**Tamanho GGG na grade Letras (emenda ADR-0182).** Cadastro em grade oferece P–GGG. No ML o GGG publica com guia de tamanhos: equivalência `XG`, 120 cm de peito, `SIZE` "GGG" livre (o ML não tem o valor; aceito em `POST /catalog/charts` real). Cache `ml_size_charts` que não cobre o tamanho pedido agora gera chart novo e é substituído, em vez de travar a publicação. Short/calça GGG segue fora. Revisado pelo Codex (2×, sem achados).

**Ações de Publicados revisadas (emenda ADR-0060, ADR-0185).** Pausar em User Products pausava 1 de 32 SKUs (short da Zaven) e a linha seguia "Ativo" — botão e pausa em massa agora atingem todos os SKUs. Remover/Republicar passam a enxergar todas as partições de produto dividido (antes a partição 1 ficava viva e órfã no ML, e a venda nela não bloqueava o Remover). "Corrigir e republicar" vira a RPC transacional `preparar_republicacao`: a cópia mais nova volta à Revisão, sem perder SKUs, e nunca gera 2º CREATE. Criar kit usa a família publicada mais nova; Migrar recusa UP; ↻ de catálogo some nas partições; permissões da tela iguais às das edges (suporte `full`/`read`). Corrige também `recontarOuRemoverLote`, que apagava o lote inteiro num erro de leitura. Revisado pelo Codex (plano 2×, diffs 3×).

## 2026-10-16

**Grades Infantil e Calça e guia de quadril (ADR-0182).** "Cadastrar em grade" ganha as grades Letras (P–GG), Infantil (2–16) e Calça (34–48) e gêneros infantis. No ML: chart de quadril em `SHORTS`/`PANTS`, `CLOTHING_LOTS` sem guia (`CLOTHING_LOT_SIZE`), cache `ml_size_charts` por grade. Corrige a reposição UP, que reenviava `GENDER`/`SIZE*` de `atributos_ml`. Migrations e 21 edge functions em produção; front pendente de merge. Runner `scripts/ops/ensaio-grade-ml.ts` (só `/items/validate`).

**Cor User Products deixa de virar "cor nova" no UPDATE (ADR-0016, adendo).** Em UP o `ml_variation_id` é sempre nulo; o ingest e a Revisão usavam só ele e marcavam 96 cores ativas no ML (8 famílias) como novas e fora da publicação. Agora "já no anúncio" também é SKU ativo em `anuncios_externos_itens`. Dados do lote reparados no banco.

**Re-import herda o preço que está no ar (ADR-0016, adendo).** O UPDATE copiava um preço do app que ficava velho quando o preço era mudado direto no ML (R$ 10,45 desde junho × R$ 19 no ar); o selo "preço alterado" acendia em 89 famílias já publicadas como "somente estoque", e "Atualizar tudo" derrubaria o preço. O `ingest-lote` lê o preço vivo via `/items/bulk`; o selo só aparece antes de publicar. Revisado por Codex e Grok.

## 2026-10-07

**Canais vira seção de Configurações (ADR-0077, emenda 2026-10-07).** O item "Canais" saiu do menu lateral: conectar e acompanhar marketplaces fica em **Configurações › Canais** (`/configuracoes/canais`). A permissão `canais` continua valendo para a seção; `/canais` e o retorno do OAuth do ML redirecionam para lá. Só front.

**Operações vira aba de Publicados (ADR-0174, emenda 2026-10-07).** O item "Operações" saiu do menu lateral: pausar, reativar e reajuste de preço são acompanhados em **Publicados › Operações** (`?aba=operacoes`); aderir/sair continua em **Promoções › Operações**. `/operacoes` redireciona para a aba nova. Só front.

## 2026-10-04

**Reajuste de preço em massa (ADR-0178) — em produção desde 2026-10-04.** Migrations `20261004200804` e `20261004202356` via `db push`; edges `ingest-lote` v76, `publicar-familias` v49, `publish-familia-ml` v141, `update-familia-ml` v125, `publicar-split-ml` v107, `migrar-preco-por-variacao` v14, `sincronizar-promocoes` v17, `operacoes-massa` v10 → v11 (fix: promoção `candidate` sem `id` é pulada, não torna a checagem inconclusiva). Validado em campo na DSA: MLB5140706557 R$ 39,99 → +1% → R$ 40,39 (ML e banco) e Reverter restaurou; não validado: Legacy com variações e User Products. 3º tipo do motor de operações em massa: em Publicados, "Reajustar preço" (±% ou ±R$ sobre o preço vivo do ML) com preview gravado como `rascunho` e trava financeira; só o preço vai ao ML e o banco passa a guardar o valor com a marca "Preço fixado pelo operador" (mantida nos próximos lotes; "Voltar ao automático" na Revisão). Reverter pela lista de Operações. Barreiras atômicas: publicar/UPDATE/split, promoção e migração PxV recusam produto com reajuste ativo (`publicar-familias` devolve `recusadas`). Migrations `20261004200804_reajuste_preco_schema` e `20261004202356_reajuste_preco_rpcs`. Deploy: db push → 6 edges de publicação/ingest → `operacoes-massa` → merge.

**Pausar/reativar em massa (ADR-0174, emenda) — em produção desde 2026-10-04 (edge `operacoes-massa` v9; validado em campo na DSA: lote de 3 pausado e revertido, relacionados de catálogo acompanharam, seleção mista "Pausar 1 · Reativar 1").** 2º tipo do motor de operações em massa: seleção em Publicados, preview e tela global `/operacoes`. Migration `20261004165122_operacoes_massa_status` (`acao` aceita `pausar|reativar`, `promocao_id`/`promocao_tipo` nullable com check de coerência, índice `operacoes_massa_itens_status_unico`) e edge `operacoes-massa` ainda não aplicadas em produção.

**Central de Promoções: Relâmpago e leitura por CPU corrigidas; teto por contagem nos workers.** Promoções ligado na Avil. A Relâmpago falhava porque o ML lista o mesmo anúncio 2× (oferta genérica + por horário) e o upsert recusava o lote — agora 1 oferta por anúncio, a de menor preço (`7cc6332d`). A leitura da 11.11 da Black caía com `CPU Time exceeded` sempre aos 220 anúncios e travava o botão "Atualizando…": o worker parava só por relógio (90 s) e o Supabase derruba por CPU (2 s). Teto de 100 itens por mensagem (ADR-0173 §4, `0e9ea515`) → 475/475. O mesmo teto foi aplicado, preventivo, em `operacoes-massa`, `coletar-ads-ml` e `coletar-trafego-ml` (`3322ed48`). Emendas nos ADR-0170 e 0173.

**Multiget do Mercado Livre migrado para `/items/bulk` (ADR-0177).** O ML desliga `GET /items?ids=` em 25/10/2026; as 14 chamadas restantes (13 arquivos) passaram pelo adaptador `_shared/ml/multiget.ts`, que devolve o envelope antigo. Os módulos só trocaram a URL. Validado por A/B ao vivo nas 4 orgs (só GET, escrita simulada), por revisão do Grok 4.7 xhigh por fatia e por comparação por id em produção. Implantado em 5 fatias, com manifesto de hash por edge: 28 edges iguais à `main`.

## 2026-10-03

**Vitrine identifica o anúncio e explica as métricas (ADR-0176).** Cada linha mostra título, variação (cor · tamanho) e ícone ↗ para o ML; dicas ⓘ explicam Visitas, Conversão, Venda por visita, gráfico e os 4 rótulos de Onde agir. Migration `20261003232750_vitrine_identificacao` (`ml_trafego_item` + `titulo`/`permalink`/`variacao`, `gravar_trafego_item` v2, `vitrine_resumo` v3) em produção; `coletar-trafego-ml` e `coletar-ads-ml` v6 — multiget de status migrou para `/items/bulk` (o ML exige até 25/10/2026). Coleta manual só da Avil: título 575/575, variação 502/575.

## 2026-10-02

**Geografia ganha rentabilidade por UF (Faturamento › Geografia).** Comparada ao "Vendas por Estado"
do Mercado Turbo, sem copiar: o ranking de estados mostra agora **Ticket**, **Frete méd.** (frete do
vendedor por pedido) e **Markup** (Σ líquido − Σ custo ÷ Σ custo, só pedidos com custo); a aba passou a
montar os pedidos com custo/imposto (antes não tinha, o markup sairia sempre "—"). Clique no estado
filtra as cidades. KPI **Concentração** (menor nº de UFs que soma ≥ 80% do valor) + linha "UF concentrou
X% do faturamento". Correção: pack misto contava pelo status do membro mais antigo e somava o bruto do
cancelado — agora `faturavel`/`brutoFaturavel` (vale também para o mapa do Dashboard). Só frontend.

**Detalhe da venda reorganizado (Faturamento › Vendas, Financeiro, dossiê do SKU).** A linha expandida
espalhava 4 números numa faixa horizontal e repetia o produto numa tabela larga. Inspirado no Mercado
Turbo, virou 3 zonas: **Pedido** (comprador, nº com copiar, envio, pagamento, frete do comprador, cupom),
**Itens** (um bloco por produto) e **Dinheiro** (cascata venda → comissão Clássico/Premium → frete →
líquido após ML → imposto → custo → **Lucro**, com **Margem s/ venda** e markup, mesmos rótulos de Vendas
SKU). O rastreio saiu. Pagamento, cupom e tipo de anúncio vêm de `ml_vendas.raw` só ao expandir a linha.
Só frontend (`f9591250`). Fica para depois, com ADR: CEP, prazo de postagem e dimensões (`/shipments`).

## 2026-10-03

**Pulse completo processa 10 produtos por mensagem, não 20.** Preventivo: na checagem de 3 dias do
fan-out, um lote de 20 da DSA chegou a 1.926 ms de CPU (teto 2.000). Com 10, cada mensagem fica perto
da metade disso; a coleta e os alertas não mudam, só o número de mensagens dobra (1 a cada 10 produtos, antes 1 a cada 20).

## 2026-09-30

**ADR-0173 (fan-out por org) Aceito.** Validado com ~48 h de produção (Diego aceitou antes dos 3 dias
previstos): 0 `CPUTime` nas 3 funções (máx 493 ms, teto 2.000), rodadas das 4 orgs `ok`, 0
pendências, 0 notificação duplicada. O "pendente" registrado em 28/09 abaixo fica encerrado.

**Reconciliar para de reprocessar claims de compra.** Claims em que a própria conta é a compradora não
são gravados (não são devolução de venda), então o reconciliar os tratava como "novos" a cada hora e
buscava return, pedido, frete e pagamentos do MP (404, o pagamento é do outro vendedor) só para descartar
tudo no fim — ~25 claims da Avil por hora. Agora eles saem antes de qualquer chamada (reconciliar,
backfill) e o `sync-devolucao` não re-tenta mais o webhook de compra via QStash. Nenhum dado era gravado
errado; ganho é cota do ML/MP e log limpo.

## 2026-09-29

**Cadastro manual (normal e em grade) segue "processando" até abrir a Revisão.** O operador ficava ~15 s
perdido: a barra de processando rolava para fora (o diálogo inteiro rolava) e, no meio do upload das fotos, a
tela pulava para a etapa de fotos parecendo concluída. Agora só o corpo do diálogo rola, o formulário fica
travado com "Enviando fotos (x/y)…" e, sem pendência, o diálogo fecha e abre `/revisao/{loteId}`; a etapa de
fotos virou só caminho de correção. Viabilidade mantém o fluxo antigo. Revisões Codex gpt-6-sol (2 rodadas) e
Grok 4.7 xHigh; só frontend.

**Dedupe de notificações sem erro 23505 no log.** Os ~600–850 `duplicate key ... ml_notificacoes_enviadas_pkey`
por dia no log do Postgres eram o dedupe de notificação de faturamento funcionando (tenta inserir; se a chave
existe, "já avisado"). `reservarNotificacao` passou a usar `INSERT ... ON CONFLICT DO NOTHING RETURNING`: mesma
garantia de 1 notificação por chave, sem ERROR no log. Validado em Postgres real com chamadas concorrentes.
Não era regressão do [[Índice de ADRs|ADR-0173]] (volume igual antes e depois).

## 2026-09-28

**Correções do menu Faturamento (Vendas SKU / Dossiê), só frontend.** Auditoria de navegação e valores (Avil, só leitura) achou 4 bugs, corrigidos na mesma entrega: (1) período vai na URL — ranking e dossiê preservam o mesmo período na ida e na volta, inclusive entre dossiês (Mix, base do kit, família), trilha `Faturamento › Vendas SKU › …`; paridade ranking × dossiê conferida no SKU 02989271 em 29/06–26/09; (2) na aba Vendas, o código do item do pedido abre o dossiê do SKU (Financeiro inalterado); (3) selo de Tráfego e oferta pelo alcance real — "deste SKU", "do anúncio · compartilhado com N variações", "família" (semântica conferida nos vínculos reais por SQL read-only em produção); (4) semana com 0 visitas medidas vira anel no gráfico, com legenda; ausência de dado segue lacuna. Revisão Grok 4.7 xHigh aprovada sem achados; preflight 6473 testes verde; sem deploy de backend. Main `f98ca90b`.

**Operações em massa + Promoções V2 em produção ([[0174-operacoes-em-massa-promocoes-v2|ADR-0174]]).** Admin seleciona anúncios numa campanha DEAL/SMART da Central, revisa o preview e adere ou sai de uma vez; aba Operações com resultado por anúncio e Reverter; aviso na Revisão para família participando. Plano e diff revisados pelo Grok 4.7 xHigh; preflight 619 arquivos verde; validação real na DSA (Feito / Mudou desde o preview / Bloqueado numa só operação; Reverter com saída SMART confirmada em ~5 min). Main `075bbd11`.

- **Fan-out por org dos workers agendados ([[Índice de ADRs|ADR-0173]]) — deploy e ativação em
  produção.** Correção do incidente de CPU 546 (`pulse-coletar`, `backfill-faturamento`,
  `reconciliar-faturamento` estourando `CPU Time exceeded` ao processar todas as orgs numa
  requisição só), diagnosticado em 27/09.
  - **Deploy (~00:28-00:29 UTC):** migration `20260927205804_worker_rodadas.sql` (tabelas
    `worker_rodadas`/`worker_pendencias`, 7 RPCs, colunas novas em `pulse_produtos`/`notificacoes`)
    + as 17 funções que importam `_shared` alterado.
  - **Ativação (~00:33-00:42 UTC):** as 3 flags (`FANOUT_BACKFILL`/`FANOUT_PULSE`/
    `FANOUT_RECONCILIAR`) ligadas, uma função por vez, cada uma medida por disparo manual via
    QStash: backfill 3 orgs `ok` (CPU mediana 197 ms), pulse só DSA `ok` (21 produtos, 7 alertas),
    reconciliar 3 orgs `ok` (CPU mediana 142 ms, inclui `liberacoes` dentro do portão de 1.500 ms).
  - **Recuperação histórica do backfill (~00:55 UTC):** janela 10/09-28/09, 3 orgs `ok`, 1.241
    vendas regravadas (estado/frete/estorno/líquido), 0 falhas.
  - **Checagem (01:07 UTC):** 188 shutdowns nas 3 funções desde 00:30 UTC de 28/09, 0 por `CPUTime`.
  - **Pendente:** validação de 3 dias em produção (a partir de 01/10) para o ADR virar `Aceito`
    (continua `Proposto`).

## 2026-09-24

- **Monitor de frete ([[0169-monitor-de-frete|ADR-0169]]):** primeira entrega da fase de melhorias
  (iniciativa I6 do roadmap de melhorias).
  - **Detecção no `sync-venda`:** venda nova de 1 item/1 unidade fora de pack cujo frete pago pelo
    vendedor subiu >10% **e** ≥R$2 em relação à venda anterior do mesmo anúncio+variação gera aviso
    🚚 no sino e no Telegram para quem assina **Financeiro**. Só o `sync-venda` chama o monitor —
    backfill/reconciliação nunca geram avalanche sobre histórico.
  - **Configurações > Notificações:** switch "Monitor de frete" por organização, só admin, nasce desligado.
  - **Banco:** coluna `monitor_frete_ativo` (grant de SELECT por coluna), índice
    `ml_vendas_itens (org_id, ml_item_id)` e função `frete_venda_anterior` (EXECUTE só `service_role`).
  - **Medição real (60 dias, teto):** Avil 309 comparáveis / 0 avisos; DSA 70 / 1 aviso real (frete de
    R$ 6,65 → R$ 13,25); Daludi 2 / 0. `sync-venda` v87.
  - **Processo:** plano revisado pelo Codex gpt-6-sol (3 rodadas — pegou frete repetido em pack,
    seleção da venda anterior e `Promise.race` sem cancelamento); revisão final do Fable.
- **Central de Promoções do ML ([[0170-central-de-promocoes-ml|ADR-0170]]):** MVP só-leitura da
  iniciativa I1 do roadmap de melhorias.
  - **Central de Promoções:** lista as campanhas do Mercado Livre (Relâmpago, Tradicional, Smart,
    DEAL, cupom, co-participação) com margem líquida projetada por anúncio candidato, calculada
    com a mesma régua de custo+imposto+tarifa+frete de `calcular-tarifa-ml` (Revisão).
  - **Sincronização (`sincronizar-promocoes`, edge nova):** QStash faz fan-out por org (etapa
    `lista` a cada 6h + etapa `promocao` em lotes de 20 com reserva de rodada de 30 min); usuário
    logado também pode disparar a lista da própria org (throttle 2 min). Só GET no ML.
  - **Banco:** tabelas `ml_promocoes`, `ml_promocao_itens` e `ml_promocoes_sync` (RLS por org, só
    leitura para `authenticated`) e coluna `configuracoes.alertas_promocoes_ativo` (nasce
    desligada).
  - **Rollout:** módulo `promocoes` nasce desligado por org; ligado em produção só na DSA
    (decisão do Fable, validação real) — Avil e Daludi Shop seguem desligados.
  - **Validação:** suíte de isolamento 77 PASS/0 FAIL contra produção; E2E real na DSA (5
    promoções, 52 anúncios); 7/7 anúncios com líquido da Central batendo com `calcular-tarifa-ml`
    (diferença ≤ R$0,005).

## 2026-09-20

- **Cadastro de grade em matriz Cor x Tamanho (roupas e calçados):**
  - **Matriz bidimensional interativa (`matriz-grade.tsx`):** substituição da lista linear de cards por visualização em grade Cor (linhas) × Tamanho (colunas) nos 4 modos (`estoque`, `preco`, `custo`, `gtin`).
  - **Navegação de foco nativo via DOM:** setas do teclado e Enter movem o foco entre as células sem sobrecarga de estado reativo por célula.
  - **Reinclusão ágil (`+`):** botão para restaurar células excluídas da grade diretamente no grid.
  - **Ajuste ergonômico de células:** células numéricas estreitas (`w-16` para estoque, `w-36` para moeda com badge de herança) e GTIN largo (13 dígitos) prevenindo rolagem horizontal forçada.
  - **Drawer Detalhes do SKU (`detalhes-sku.tsx`):** substitui o card expandido em um Sheet lateral, com controle granular "Herdar do produto" vs "Usar valor específico".
  - **Preenchimento em massa por escopo (`preencher-em-massa.tsx`):** popover acionado na grade, linha ou coluna para aplicar valores, limpar ou voltar ao herdado, com trava determinística que impede geração de GTIN em lote.

## 2026-09-19

- **Faixas regressivas de faturamento por organização ([[0165-faixas-regressivas-por-organizacao|ADR-0165]]):**
  - Comissão regressiva estruturada em 4 faixas fixas (`revenue_bps_t1..t4`) com base na receita líquida mensal apurada.
  - Cálculo automático de alíquota efetiva (`applied_bps`) na prévia e fechamento.
  - Travas estritas por `CHECK` no banco de dados e validação TypeScript por modalidade contratual (modalidade 1 sem Sonar, modalidade 2 sem fee mensal).
  - Migrations `20260918010000_platform_commercial_terms_tiers.sql` e `20260918010100_platform_billing_tiers.sql`.
- **Tipos de produto por organização e duplo eixo ([[0166-tipo-de-produto-por-organizacao|ADR-0166]]):**
  - Habilitação combinável de `roupa` e `calcado` em `organizations.tipos_produto_habilitados`, gerenciada em `/admin` sem custo de módulo pago.
  - Variações passam a suportar duplo eixo canônico: `cor` × `tamanho` (ou numeração), com atributos `familias.tipo_produto`, `familias.genero` e `variacoes.tamanho`.
  - Migrations `20260919105517_adr166_tipos_produto_por_org.sql`, `20260919110930_adr166_ajustes_revisao.sql` e `20260919114029_adr166_genero_e_tamanho.sql`.
- **Guia de tamanhos oficial do ML via API ([[0167-guia-de-tamanhos-gerenciado-via-api|ADR-0167]]):**
  - Tabela `ml_size_charts` para cache imutável de tabelas de medidas oficiais do Mercado Livre por conexão + domínio + gênero.
  - Injeção e vínculo de `SIZE_GRID_ID` / `SIZE_GRID_ROW_ID` no `publish-familia-ml`. Migration `20260919154953_adr167_ml_size_charts.sql` e Spike 051.
- **Remoção de publicado encerra no ML sem venda ([[0168-remover-publicado-encerra-ml-sem-venda|ADR-0168]]):**
  - Botão Remover consulta `sold_quantity` ao vivo no ML: bloqueia com 409 caso haja vendas registradas; caso sem vendas, executa `closed` e `deleted` no canal remoto antes da remoção local.
- **Vigência imediata no primeiro cadastro de condições comerciais e correção das organizações inaugurais:**
  - **Novo padrão no primeiro contrato:** Ao cadastrar as condições comerciais pela primeira vez (`current === null`) na Central de Organizações (`/admin`), o formulário agora define a vigência padrão como o mês corrente (`starts_on = currentMonthStart()`), permitindo apuração e previsão de cobrança imediatas para a competência de adesão. Renegociações subsequentes continuam entrando em vigor a partir do próximo mês (`nextMonthStart()`), preservando a estabilidade da competência em andamento.
  - **Clamping e sanitização de taxa de implantação:** Implementado clamping defensivo em `CommercialTermsForm` garantindo que o mês de vencimento da taxa de implantação (`setupDueMonth`) nunca anteceda a data de vigência (`startsOn`), tanto ao alternar a vigência no select quanto na sanitização do payload de submissão.
  - **Sincronização dinâmica com fuso de Fortaleza:** Proteção contra virada de competência com formulário aberto (fronteira `02:59Z → 03:01Z` em `America/Fortaleza`), sincronizando `startsOn` e `setupDueMonth` e alertando o operador tanto no evento de foco da janela quanto no submit.
  - **Ajuste cirúrgico em banco de dados (`20260919160000_platform_terms_vigencia_setembro.sql`):** Migration com pré-condições incondicionais e validação individual de contrato inaugural por slug (`v_term_count = 1`, `version = 1`, `starts_on = '2026-10-01'`) para as três organizações inaugurais (**Avil**, **DSA** e **Daludi Shop**), ajustando `starts_on` e `setup_due_month` para `2026-09-01`, desabilitando e reabilitando o trigger de imutabilidade atomicamente com auditoria completa em `platform_audit_events` e asserções LOUD.

## 2026-09-18

- **Taxa de implantação sobrevive a renegociação ([[0164-implantacao-sobrevive-a-renegociacao|ADR-0164]]):**
  - Preservação da taxa inaugural (`setup_fee_cents`) na renegociação de contrato antes ou durante a competência de vencimento (`setup_due_month`).
  - Prevenção de herança indevida em meses posteriores. Migration `20260918000000_adr164_implantacao_sobrevive_renegociacao.sql`.
- **Ferramental e orquestração Maestri:**
  - Painel gerado do RoadmapMaestri com controle de fases via `maestri-fase.sh` e flag `--encerrar`.
  - Mutex atômico por diretório (`mkdir`) eliminando race conditions em ambientes concorrentes.
  - Suporte a failover de consultores (Grok Backup) e regras de escalação para backend.

## 2026-09-17

- **Padrão único de estados de espera em diálogos ([[0163-padrao-de-espera-em-dialogos|ADR-0163]]):**
  - Componente `ProgressoIndeterminado` e prop `processando` em diálogos (`DialogContent` e `AlertDialogContent`).
  - Recorte de sobriedade limitando aos 18 pontos com operações assíncronas remotas.
  - Diálogos de confirmação de Publicados seguram o modal aberto até retorno do Mercado Livre, prevenindo duplo clique.
- **Busca canônica insensível a acentos:**
  - Utilitário `normalizarParaBusca` em `src/lib/texto.ts`.
  - Padronização em Publicados, Revisão, Faturamento, DetalheVendas, Pulse e Estoque (com pré-indexação em memória dos SKUs).

## 2026-09-08

- **Botão "Migrar para preço por variação" (ADR-0161) — em produção** (`4ba64bdd`, migration
  aplicada, 10 Edge Functions deployadas). **Revoga a §4 do ADR-0160 no mesmo dia:** o operador
  recusou o fluxo partido entre o painel do ML e o app. Agora o clique dispara, acompanha, adota,
  repõe estoque e avisa pelo sino — sem voltar ao Mercado Livre.
- **O botão ficou mais confiável que a migração manual:** o app fotografa `variations[]` antes de
  migrar, e é esse snapshot que evita casar com uma **família irmã** de mesmo título e mesmas cores
  e adotar os anúncios do produto errado.
- **A revisão final pegou três defeitos que nenhum teste apanharia:** a trava anti-oversell estava
  **inerte** (recebia a lista de SKUs seguros e empurrava o produto inteiro, restaurando unidades já
  vendidas); um transitório de rede encerrava a migração em erro definitivo enquanto o ML seguia em
  frente; e o J9 (catálogo + atacado) estava escrito no ADR e ausente no código.
- **Limitações aceitas:** famílias divididas e produtos em Kit Virtual não migram pelo botão; o selo
  "% OFF" some; a métrica de vendas da tela recomeça do zero. **Pendente:** validação em anúncio
  real, e bloquear a criação de Kit Virtual com componente em migração.

- **Preço por variação sob User Products (ADR-0160) — em produção** (`336a7aeb`, 42 Edge Functions
  deployadas, sem migration). O ML ofereceu "Oferecer preço por variação" no Tecido Oxford Liso 10m;
  a investigação mostrou que o recurso **é** a migração UPtin para User Products — o anúncio original
  é encerrado e cada cor vira um MLB próprio. Corrige a premissa do [[ADR-0078]]: preço único entre
  variações é regra do modelo **Legacy**, não do Mercado Livre inteiro.
- **Três bugs pré-existentes fechados junto**, porque destravar o preço sem eles publicaria valor
  errado com HTTP 200: escrita durante a janela de migração (PUT aceito e descartado, banco dizendo
  "confirmado" enquanto a vitrine sobe com o preço antigo); atacado não reaplicado em reprice puro
  (PxQ sobre preço velho); e `preco_publicado_ml` nunca gravado no UPDATE de família UP, deixando o
  badge "preço alterado" aceso para sempre.
- **A revisão independente pegou dois bugs de dinheiro introduzidos na própria entrega:** a trava
  nova de atacado impedia *desligar* o atacado (PxQ seguia vivo no ML enquanto o app marcava "erro")
  e disparava com `[]`/`false` que a própria interface grava — travaria o atacado permanentemente em
  qualquer família que passou pelo editor de config por faixa.
- **Pendente:** validação em anúncio real. O Oxford 10m ficou de fora por decisão do operador; o
  roteiro exige família de teste nascendo com preço uniforme, migração pelo painel, adoção via
  "somente estoque" e só então preços diferentes.

## 2026-09-07

- **Primeiras condições comerciais cadastradas na plataforma.** Avil na modalidade 2 (7% sobre
  receita) e DSA na modalidade 1 (R$ 600 de mensalidade + 5%), ambas com Sonar a R$ 1,20 por
  consulta e implantação de R$ 3.000 em 10/2026, vigentes a partir de 2026-10-01. Setembro não é
  faturável para nenhuma das duas: vigência retroativa é proibida (ADR-0155).
- **O primeiro uso real achou três defeitos que os testes não pegaram.** (1) Era impossível salvar
  condição com implantação maior que zero — escape duplo na regex de `setup_due_month` fazia o
  Postgres exigir uma barra literal, e o ramo só é alcançado com taxa > 0, que nenhum teste
  cobria. (2) O teste SQL de fechamento estava morto desde a manhã, abortando porque `ml_vendas`
  passou a ser criada em dois arquivos encadeados com formatos diferentes — cobertura falsa sobre
  código de cobrança. (3) Condição com vigência futura era exibida como condição ausente, com
  botão "Cadastrar" para algo que já estava cadastrado.
- **ADR-0158: Central de organizações corrigida e redesenhada — EM PRODUÇÃO.** A carteira `/admin`
  passou a mostrar número certo, a carregar com uma chamada só e a usar o design system do app.
- **O bloqueio "condição comercial ausente" era código morto.** `platform_resolve_terms` é função SQL
  escalar e devolvia uma linha toda `NULL` sem contrato, então o `if not found` do preview nunca
  disparava. Avil tinha 7 bloqueios em agosto e DSA 4, invisíveis; o fechamento sem contrato agora
  recusa com erro de negócio (422).
- **Não existia UI para cadastrar condição comercial.** `CommercialTermsForm` estava escrito e
  testado, mas nunca era renderizado — por isso modalidade e previsão diziam "Indisponível" para
  sempre. Passou a viver na aba Cobrança.
- **"Pendências" contava a coisa errada:** buscas Sonar em voo (tabela vazia, sempre 0) em vez dos
  bloqueios do demonstrativo.
- **Markup deixou de se ler como prejuízo.** A fórmula sempre esteve certa; a central exibia `0,43x`
  enquanto o resto do app usa `+43%`. E a alíquota parou de ser presumida em silêncio: sem
  `aliquotas_confirmadas_em`, o markup sai `—` com aviso (ADR-0055).
- **Carga: 46 idas ao banco e ~11 MB de JSON viraram uma chamada.** A leitura de `ml_vendas` deixou de
  trazer `raw` (4,1 MB por organização) e a RPC `platform_org_cost_catalog` substituiu 9 páginas
  sequenciais de `variacoes`. Agregada em `jsonb` porque acima de 1000 linhas o PostgREST truncaria
  em silêncio uma função `returns table`.
- **A palavra "Indisponível" saiu da central.** Ausência esperada é `—`, ausência acionável é pill com
  botão, e falha é faixa de erro — antes as três eram a mesma palavra.
- **Rota `pulse-sonar-ean` removida.** Órfã desde o ADR-0140 D-1 e única do Sonar fora do ledger de
  cobrança. A escotilha do D-4 deixou de valer quando a UI dela foi apagada.
- **DSA deixou de ser organização de teste**, flag herdada da implantação do acesso de suporte que a
  tirava da carteira e da cobrança.

## 2026-09-03

- **ADR-0151: Kit vinculado — criar anúncios de kit (N unidades) a partir de produto existente — EM PRODUÇÃO.** Tela Estoque ganha "Criar kit vinculado" gerando famílias com estoque 100% derivado (`floor(estoque_base/N)`), lote técnico dedicado (`status='publicando'`), baixa de estoque resolvida na base, trava simétrica de catálogo e 19 Edge Functions deployadas.
- **Badge "atualizando no ML…" após entrada de estoque.** Confirmação viva do estoque no canal com poll de 15s e transição suave para "✓ no ML".
- **Entrada de mercadoria em várias cores simultâneas.** `DialogEntrada` no card permite abastecer N variações do mesmo produto simultaneamente na mesma nota fiscal, contornando o teto de 1000 linhas da RPC.
- **Herança de ficha técnica de irmão em User Products.** Ao adicionar cor nova, atributos de normalização do ML são lidos do irmão ativo evitando divergência de `family_id`.

## 2026-08-28

- **ADR-0140: Sonar — busca por EAN unificada com análise completa.** Consulta por código de barras percorre o pipeline completo do Sonar (veredito, insights, pódio, vendas, visitas, DRE) via Apify sem bifurcação grátis/paga.
- **ADR-0148 / ADR-0149: DRE sob demanda e simulador no Sonar.** Cálculo de lucro e sensibilidade nos cenários comerciais reais com retorno sobre capital imobilizado.

## 2026-08-25

- **ADR-0135: Cadastro fiscal e emissão via Faturador do Mercado Livre.** Cadastro da empresa (`empresa_fiscal`), colunas fiscais em `familias`, validação `can_invoice` e integração de dados fiscais ao publicar no ML.
- **ADR-0134: Alerta de estoque zerado e de volta ao ar.** Notificação no Telegram e in-app quando o estoque esgota e quando a reposição reativa o anúncio.

## 2026-08-24

- **ADR-0132: Análise Avançada com JoomPulse.** Direção arquitetural aprovada; implementação bloqueada pelo spike e questões "A definir" (D-5, D-9, D-10, D-11). Gateway próprio no Render como único cliente MCP/OAuth; módulo `analise_avancada` desligado por padrão; enriquece Radar (vendas/renda rival) e Viabilidade (demanda ao lado do semáforo). Sem fallback inventado, sem contaminação de margem/piso/semáforo/reprecificação. Credenciais ficam só no Gateway. Cache segregado por org+credencial. Chave canônica de correlação e TTLs A definir.

## 2026-08-23

- **Security scan `supabase/functions` (CLAUDE-SECURITY-20260822-113640): 6 de 9 achados corrigidos.** F5 (token Telegram em texto puro) aplicado em produção — migration `20260822131053` revoga SELECT de `telegram_bot_token` para `authenticated`. F1/F3 registrados como risco aceito. F2 (IDOR cross-org storage), F4 (SSRF confinado), F6 (XLSX bomb), F7/F8/F9 (bypass entitlement Pulse) corrigidos no código.

## 2026-08-22

- **Sugestão de categoria pela ficha de catálogo, pré-publicação (ADR-0131).** Migration `20260822201053_sugestao_categoria_catalogo.sql` (`catalogo_categoria_sugerida_id`/`_nome`/`_vendedores` em `familias`); `_shared/ml/catalogo.ts` ganha `montarEsperadoPrePublicacao`, `deveSugerirCategoriaPorFicha` e `buscarCategoriaFicha`; `buscarDominioCategoria` em `_shared/ml/domain-discovery.ts` resolve `settings.catalog_domain` (cache Redis 30d); `process-familia/sugestao-catalogo.ts` calcula e persiste só no fluxo CREATE, best-effort; `vincular-catalogo` cita a categoria sugerida no alerta de `ficha_divergente`; card `SugestaoCatalogo` em `card-categoria.tsx` (renderiza da row, dedupe contra a sugestão do concorrente). Estende o ADR-0057 para uma 2ª fonte, **nunca aplicada automaticamente** (ADR-0054 Fase 2). Motivador: lote 21, Eucerin Aquaphor 55ml em Bebês com a única ficha do GTIN em `MLB-BODY_SKIN_CARE_PRODUCTS` (7 vendedores). Fix `d309619c`: timeout de rede em `buscarDominioCategoria`/`buscarNomeCategoria` + log de erro no select do `vincular-catalogo`.
- **Pulse — frete na margem via shipping_options/free (ADR-0119 Errata 11).** `pulse-coletar/processar.ts` passo 5b: coleta frete com `buscarFreteVendedor` paralelo à comissão, grava `ptw_custos.frete`; passo 5 não sobrescreve mais com null do PTW esparso. Teste `frete=0` válido. Docs: Errata 11 ADR-0119, `docs/how-to/usar-o-pulse.md`.
- **Sonar — busca por EAN/GTIN (ADR-0127 Errata 1).** Edge nova `pulse-sonar-ean` + parsers `_shared/pulse/sonar-ean.ts` (validação EAN, interseção por `item_id` restringindo "vendidos" da Apify ao produto do EAN). UI em `PulseSonar.tsx` (escolha grátis/com vendidos, `autoFocus` para leitor físico). Deploy `pulse-sonar-ean` versão 1 ativa em produção. Fix pós-Fable: falha transitória ML não vira tombstone "EAN sem ficha" cacheado — devolve 502 explícito.
- **Apify — fallback multi-conta por saldo (ADR-0122 adendo 2026-08-22).** `_shared/apify/client.ts` tenta até 4 tokens (`APIFY_TOKEN` a `_4`) em ordem, checa saldo mensal (`GET /v2/users/me/limits`), pula se < US$ 0,15. Fallback reativo em HTTP 402, 401, 403 com `console.warn`. 4 contas Apify criadas, tokens confirmados válidos com saldo, `APIFY_TOKEN_2/_3/_4` subidos em produção. `pulse-sonar-vendas` já roda com fallback (sem redeploy extra).
- **Revisão — resync pós-IA no cadastro manual (lote #21).** Fix em `familia-expanded.tsx`: campo não-sujo ressincroniza com servidor quando `titulo`/`descricao`/`preco_publicacao` mudam; blur só salva campo realmente digitado. Remediação pendente: família `00000044` (Eucerin Aquaphor) ficou com texto do catálogo — "Regenerar" restaura copy da IA antes de publicar.

## 2026-08-19

## 2026-08-11

- **Feature: alíquota interna por UF da empresa (ADR-0112).** A AVIL é de PE e paga 1% vendendo
  para cliente do próprio estado; com só as alíquotas por origem (8%/16%), toda venda
  intraestadual saía com imposto 8×/16× maior, derrubando líquido, lucro e markup.
  `configuracoes.uf_empresa` + `aliquota_interna_pct` (migration `20260812004735`, nullable, sem
  default, CHECK de coerência e trava LOUD de meia-configuração na UI). `AliquotaResolver` passou
  a receber a UF de entrega em parâmetro **obrigatório** — opcional, um call site esquecido
  devolveria a alíquota por origem em silêncio, num caminho financeiro. Imposto e markup são
  derivados na leitura, então ligar o parâmetro recalcula todo o histórico exibido sem backfill
  (só 1 pedido em 1389 está sem `ml_vendas.uf`). Validado no pedido `2000017819569754` (entrega em
  PE): R$ 0,85 de imposto e markup +40%, contra R$ 6,78 e +26% com o parâmetro desligado. Escopo:
  **só apuração pós-venda** — preço sugerido e gross-up continuam na origem, porque o anúncio tem
  preço único para o país. Ver [[Configurações]].
- **Feature: ajustar/zerar estoque pelo PubliAI (ADR-0110).** Não existia como reduzir saldo fora
  de uma venda, e o operador zerava a cor direto no ML — onde não funciona: o push é absoluto e o
  cron `reconciliar-estoque` restaura o número local em até 24h (confirmado em produção com três
  anúncios Helanca Light voltando a vender). Motivo `ajuste` no ledger, RPC `ajustar_estoque` e
  edge `ajustar-estoque`, **admin-only** e **só para reduzir ou zerar** (aumentar continua sendo
  Entrada, que exige custo). **Achado de segurança no deploy:** os `grant`/`revoke` vieram depois
  do `alter … owner to` e o `db push` não usa transação, então viraram no-op com WARNING — a
  função ficou com `EXECUTE` para `PUBLIC`/`anon`/`authenticated` até a migration
  `20260811203500`. Ver [[Estoque]].
- **Fix: venda não baixava estoque de produto cadastrado por outro membro da org.** 12 unidades do
  NIVEA (org DSA) venderam em 10 pedidos pagos e o saldo continuou 12. `carregarCatalogo` filtrava
  `familias`/`variacoes` por `user_id` (o `criado_por` da conexão) — resíduo pré-multi-tenancy —,
  então o produto ficava fora do catálogo com `is_publiai = false` e sem código; e
  `selecionarBaixas` descartava item sem código **em silêncio** (o motivo
  `venda_sku_nao_encontrado` existia no ledger com 0 linhas em todo o banco). Agora filtra por
  `org_id`, a venda sem SKU vira movimento informativo + notificação, e o `seller_custom_field` do
  ML entra como último recurso para resolver o código. Alcance medido: Avil 0/297 famílias,
  DSA 2/6. Os 10 pedidos foram re-enfileirados e o saldo caiu para 0 pelo caminho normal, sem
  ajuste manual. 8 functions redeployadas. Ver [[Faturamento]].
- **Feature: repor estoque reativa o anúncio pausado (ADR-0111).** O ML só desfaz sozinho a pausa
  que ele mesmo aplicou por falta de estoque; pausa do vendedor fica de pé mesmo com o saldo já no
  canal. Agora `sincronizar-estoque`, num push de **reposição** com saldo > 0, lê o status ao vivo e
  devolve `pausado` → `ativo`. Lê antes de escrever (job reentregue não gera PUT repetido) e nunca
  toca `moderado`/`encerrado`/`inativo`/`indisponivel`. A intenção vem do **sinal da quantidade** no
  ledger (entrada e estorno somam; venda e ajuste não), e a reconciliação diária não reativa — senão
  um anúncio pausado à mão voltaria ao ar sem reposição. Decisão explícita do Diego: reativa
  **qualquer** pausa, inclusive a que ele fez de propósito.

- **Robustez: o MLB do anúncio de catálogo entra no catálogo do faturamento.** Vincular ao catálogo
  do ML (ADR-0021) cria um anúncio **separado**, com MLB próprio em `variacoes.catalog_listing_id` —
  diferente de `familias.ml_item_id`. `carregarCatalogo` só conhecia o segundo, então a venda de
  catálogo era reconhecida apenas pelo fallback de GTIN: produto sem EAN cadastrado ficaria sem
  código, e **sem código não há baixa de estoque**. Hoje nenhum dos 292 SKUs vinculados está sem
  GTIN, e as vendas de catálogo já baixavam estoque (Avil 86/87, DSA 55/55 desde 29/07) — é rede de
  segurança, não correção de dado. Conferido em produção: 0 colisão do `catalog_listing_id` com
  `familias.ml_item_id` ou com item filho UP. Deploy das 7 functions que importam `io.ts`
  (`sync-venda v63`, `reconciliar-faturamento v63`, `backfill-faturamento v66`,
  `sync-devolucao v43`, `ml-webhook v40`, `sync-pergunta v40`, `sync-mensagem v27`).
- **Apuração: 7 de 147 produtos sem foto no Estoque — re-ingest sem imagens não herda
  `imagem_path`.** O lote #45 (`Atualizar_estoque_-_03082026.xlsx`, 03/08) subiu sem nenhuma imagem
  e recriou 135 famílias; como a tela adota a família mais recente de cada `codigo_pai` (ADR-0025),
  elas viraram as canônicas. Em `ingest-lote`, `imagem_path` vem só de `matchImagem` sobre o lote
  atual — **nunca é herdado da família anterior**; só o `ml_picture_id` é (`herdarPictureId`). Por
  isso 128 escaparam (publicados, herdaram o id do ML) e os 7 em branco são os **não publicados**.
  Dois deles ainda têm o arquivo no Storage do lote #33: `03149730` (28 de 28 variações) e
  `02960150`. O 7º (`EXT-MLB6901126538`) é publicado, tem foto no ML e `capa_ml_picture_id` nulo —
  linha criada fora do fluxo em 09/07 (o prefixo `EXT-` não sai de nenhum código do repositório).
  Fix não é trivial: herdar `imagem_path` faria `herdarPictureId` zerar o id do ML de produto
  publicado. Opções em [[Bugs Conhecidos]].
- **Fix: coluna "Cor" vazia e miniatura da cor errada no Faturamento.** Item **plano** — filho
  User Products (ADR-0088: 1 item ML por cor) ou família de 1 variação — vende sem variação, e
  o Mercado Livre só manda a cor em `variation_attributes`. Resultado: `ml_vendas_itens.cor` nula
  em 184 de 1350 itens (183 com `variation_id` nulo). Resolvido na **leitura**
  (`src/lib/cor-produto.ts`, espelhando `fotos-produto.ts`), o que conserta as vendas já
  sincronizadas sem re-sync nem deploy de Edge Function: 144 recuperadas, as outras 40 não têm cor
  no catálogo e seguem "—". Mesmo landmine na miniatura (`fotos-produto.ts`): o mapa por anúncio
  era first-wins, então um anúncio de 9 cores servia a foto da primeira variação a todas — a venda
  de "Amarelo Canário" aparecia vermelha. Ver [[Problemas Resolvidos]].
- **Fix: filho User Products gravava código/EAN de outra cor.** Achado ao investigar o item acima.
  `fundirItensUP` (`_shared/faturamento/catalogo-up.ts`) preservava a entrada semeada pela família
  (primeira variação em ordem arbitrária, ou `codigo_pai`) em vez do `sku` exato do filho. Atingia
  os 8 filhos cujo `item_externo_id` é também o `familias.ml_item_id`: 4 vendas com código errado,
  3 com EAN errado. **Custo e markup intactos** — `venda_item_custo` (ADR-0109) é chaveado por
  `(venda_id, ml_item_id, variation_id)` e é insert-once; conferido em produção. Deploy
  `sync-venda v61`, `reconciliar-faturamento v61`, `backfill-faturamento v64`, `sync-devolucao v41`.
- **Método:** as três correções compartilham a mesma regra — chave disputada por valores diferentes
  é **anulada** em vez de chutada, e o `sku` do filho UP (1:1 exato) sobrepõe qualquer palpite
  derivado da família. Nunca inventar dado de produto vale também para o que é só exibido.

## 2026-08-08

- **Feature: paginação e abas de status em Perguntas e Mensagens (Faturamento).** Busca paginada
  com filtro de status nas duas abas; paginação clampada e erro tratado. Saiu junto a remoção da
  `useListaPerguntas` órfã, substituída por `fetchPerguntasPagina`.
- **Perf: índice em `org_id` do `ml_vendas`** — "unidades vendidas" deixava o Publicados lento
  (gargalo medido na org Avil, em produção). Um diagnóstico anterior sobre esse índice estava
  errado e foi corrigido na documentação.
- **Feature: botão "Cadastrar" na tela de Viabilidade**, com o cadastro pré-preenchido pela
  descrição do catálogo do ML (`descricaoCatalogo`/`jaCadastrado` expostos pela edge). O spike
  registrou o que entra e o que não entra no prefill — a foto fica de fora, e o preço **não** é
  pré-preenchido porque causaria gross-up duplo. A Viabilidade passa a ser porta de entrada do
  pipeline.
- **Feature: percentual do imposto ao lado do valor no detalhe do pedido** (só no desktop), vindo
  do resolver e não do imposto arredondado.
- **Fix: coluna de vendas no Publicados** segurada até o mapa canônico assentar (dois passos).

## 2026-08-07

- **Feature: custo congelado no instante da venda (ADR-0109).** O markup de uma venda passada
  mudava sozinho, porque o custo usado era o cadastrado hoje — 307 dos 1164 itens vendidos exibiam
  custo diferente do que vigorava na data da própria venda. Agora o custo vai para a satélite
  `venda_item_custo` no primeiro sync (insert-once, `unique nulls not distinct`) e um trigger faz
  qualquer `UPDATE` de `custo_unitario` falhar. Satélite e não coluna porque o sync **apaga e
  reinsere** os itens do pedido a cada notificação. O congelamento mora dentro de `upsertVenda`,
  com o resolver como campo obrigatório de `opts` — o compilador cobra os 4 callers. Backfill pelo
  lote mais recente anterior à venda (`fonte = 'backfill'`). Comissão, frete e imposto continuam
  dinâmicos. Ver [[Faturamento]].
- **Fix: com variação duplicada, vence o custo mais recente (ADR-0108).** O desempate era pelo
  **maior** custo desde 2026-06-23, então redução de custo nunca aparecia enquanto a linha antiga
  existisse. Caso real: COLA EM BASTÃO (`02841037`) em 3 famílias com todas as chaves idênticas,
  exibindo R$ 34,24 no lugar de R$ 31,71. Varredura: 309 códigos com custo inflado (markup
  subestimado em todos).
- **Feature: ORIGEM obrigatória e explícita na planilha (ADR-0107).** Vazio ou typo aborta o lote;
  case-insensitive no caminho todo, com espelho no cliente. As 9 famílias com origem errada foram
  corrigidas e a query de export ajustada para os próximos lotes. Ver [[Upload Planilha]].
- **Feature: lista de movimentos de estoque paginada, com filtros de tipo, período e SKU.**
  Corrigido junto: a lista mostrava só as vendas recentes, não as entradas.
- **Fix: atributo NAME obrigatório preenchido sozinho** (adendo determinístico ao ADR-0052) — o
  lote #11 travava na Revisão pedindo "Nome".
- **Fix: miniatura da venda usa a capa da família quando a variação não tem foto.**

## 2026-08-06

- **Fix: devolução conta no período em que o dinheiro saiu (ADR-0106).** O card do Dashboard
  filtrava por `aberto_em`, a data em que o comprador abriu a reclamação: um claim aberto em 31/07
  e reembolsado em 03/08 contava em julho, e agosto — o mês que perdeu o dinheiro — não via nada.
  Passa a usar `claim.resolution.date_created` (coluna `ml_devolucoes.fechado_em`, migration
  `20260806151323` com backfill do `raw`), conferida contra o estorno no Mercado Pago em 5
  devoluções reais. Junto: devolução **fechada** deixou de contar como aberta — o ML segue
  devolvendo `available_actions` em claim já finalizado.
- **Fix: item plano nunca vinculava ao catálogo do ML** (pendente eterno), com a causa real do 400
  do opt-in registrada em `catalog_erro`. **Incidente na mesma frente:** mirar a ficha de outro
  domínio levou o ML a re-moderar e cancelar o anúncio do Aquaphor por propriedade intelectual —
  o guard agora nunca mira ficha de outro domínio. Ver [[Incidentes]].
- **Fix: venda por catálogo acumula no anúncio original**, em vez de virar "outro produto".
- **Fix: pergunta respondida no ML volta pro app por webhook**, não só na reconciliação; a
  notificação do Telegram passa a linkar a caixa de perguntas e a mostrar quem perguntou.
- **Fix: cabeçalho de seção da descrição ganha linha em branco no envio ao ML** — a descrição saía
  "tudo junto".

## 2026-08-04

- **Segurança: bloqueio de gravações administrativas entre organizações.** Produto indevido
  removido da DSA sem alterar a família legítima da Avil; nova migration valida a cadeia
  `lote → família → variação`, protege o ledger de estoque e executa as RPCs com papel interno de
  menor privilégio. Token administrativo rotacionado e revogado após a intervenção. Ver
  [[Incidentes]].
- **Fix: Viabilidade passa a usar o preço promocional vigente do Mercado Livre.** A concorrência
  enriquece as ofertas do catálogo com `/items/{item_id}/sale_price` antes de calcular min/max;
  preserva o preço padrão como fallback e invalida logicamente o cache legado com `gtin:v2:*`.
  Caso reproduzido: GTIN `4005800220012`, R$ 65,61 → R$ 45,19.

## 2026-07-27

- **Fix: reconciliação de estornos e devoluções antigas no Faturamento/Dashboard.** Reembolso de R$ 35,76 do pedido `#2000017218710936` não aparecia no Dashboard. `upsertDevolucao` (`_shared/faturamento/devolucoes-io.ts`) resolve `order_id` por `shipping_id` quando `claim.resource === 'shipment'`; `reconciliar-faturamento` re-sincroniza o pagamento/estorno via Mercado Pago para pedidos com devoluções recentes de até 30 dias. Ver [[Problemas Resolvidos]].

## 2026-07-12

- **Fix: re-ingest UPDATE republicava a foto antiga ao trocar capa/imagem (plano 031).** O re-ingest
  de planilha herdava o `picture_id` do anúncio anterior enquanto derivava o path do lote novo; como o
  `pre-subir-fotos` pula o upload quando já há id, o ML mantinha a foto cacheada — trocar a capa numa
  planilha re-ingerida publicava a imagem velha. Helper `herdarPictureId` (`_shared/update/heranca-foto.ts`):
  herda o id só sem foto nova (reposição só-planilha preserva a publicada); com foto nova, zera → força
  re-upload. Deploy `ingest-lote v39`. Ver [[Problemas Resolvidos]].
- **Perf: índice `(user_id, recebido_em)` no `ml_webhook_eventos` para o throttle do `ml-webhook`**
  (substitui o single `(user_id)`). Migration aplicada em produção. Deploy do throttle: `ml-webhook v19`
  (ACKa POSTs reais do ML com 200).
- **Chore: remove `atualizarTituloML` (dead code, 0 chamadores, plano 030)** e **religa os testes de
  `src/lib/__tests__`** (6 arquivos antes fora do include do vitest; suíte 1355→1384 verdes).
- Fecha a auditoria `improve` 017–033 (reconciliação com o `origin/main` do time + os 12 improvements
  limpos já mergeados nas sessões anteriores).
- **Auditoria `improve` nova (rodada 3) na superfície de mensagens pós-venda (ADR-0067/0068)** — sem
  IDOR cross-tenant (classe do plano 017 não regrediu). Planos 034-038 escritos; 034-037 executados
  e mergeados nesta sessão:
  - **034 — testes de caracterização** (`upsertMensagens`, `buscarConversas`, `responderMensagemPedido`)
    antes de mexer no fluxo. +12 testes.
  - **035 — fix: follow-ups de mensagens nunca sincronizavam em tempo real.** O `ml-webhook` deduplica
    por `(topic, resource)`, mas o resource de `messages` é o mesmo para toda a conversa — da 2ª
    mensagem em diante o insert de dedup conflitava e o webhook nunca reenfileirava (só o backfill
    horário recuperava, sem alertar). `sync-mensagem` agora **apaga** a linha de dedup ao processar
    (reabre para a próxima mensagem); o webhook reenfileira se a linha ficar órfã (>2min, nunca
    processada — job perdido). Alerta migrado de chat único da org (`lerConfigTelegram`) para
    `notificarCategoria(..., 'mensagens', ...)`, categoria nova (ADR-0068). Deploy `ml-webhook`,
    `sync-mensagem`, `usuarios` (a última também consome a lista de categorias — esquecida no 1º
    deploy, corrigida no ato). Ver [[Problemas Resolvidos]].
  - **036 — perf: badge "aguardando resposta" via RPC server-side.** Antes baixava a tabela
    `ml_mensagens` inteira do usuário a cada navegação para agregar no browser. RPC
    `contar_conversas_aguardando()` conta packs cuja última mensagem é do comprador — mesmo padrão
    de `usePerguntasNaoRespondidas`, com agregação por pack. `buscarConversas` (lista da aba) ganhou
    `.limit(1000)` defensivo — corrigido para desc+reverse (asc+limit pegaria as mensagens mais
    ANTIGAS, não as recentes).
  - **037 — hardening (5 itens independentes):** (A) revogado `grant all` de `anon` em
    `ml_mensagens` (PII de comprador, contradizia o próprio comentário da migration); (B) valida
    `pack_id` (`/^\d+$/`) em `responder-mensagem` antes de entrar numa query `.or()` do PostgREST;
    (C) mensagem sem `data_ml` não decide mais o badge (nulls vão para o início cronológico, nunca
    para o fim); (D) `upsertMensagens` conta "novas" a partir do retorno do próprio upsert
    (`ignoreDuplicates` + `select`), eliminando a race de contagem dupla entre execuções
    concorrentes; (E) `usuarios` bloqueia um admin comum alterando um super-admin da mesma org.
- **Liveness da integração ML (ADR-0069) — spike 032 → ADR → implementação, planos 038-040.**
  Motivação: um token ML revogado produzia a MESMA tela que um dia sem vendas — `sync-venda`,
  `sync-pergunta`, `sync-devolucao` engoliam qualquer falha (`catch { semCredencial: true }, 200`)
  sem alertar ninguém; já causou incidente 2× antes (TypeError engolido 11 dias; `verify_jwt`
  errado sem alerta). Diego decidiu as 4 questões em aberto do spike (estado por CONEXÃO, alerta
  na 1ª falha permanente-auth, reset automático, categoria `integracao` nova):
  - **038 — ADR-0069** escrito com as decisões; gerou o plano 039.
  - **039 — fase 1**: `sync-venda`/`sync-pergunta`/`sync-devolucao`/`reconciliar-faturamento`
    classificam o erro (401/403 = conexão morta, grava `marketplace_connections.auth_alerta_em` +
    alerta Telegram categoria `integracao` só na 1ª falha; 404 = recurso não existe; resto =
    transiente, QStash re-tenta). Sucesso grava `ultima_sincronizacao_ok_em` e reseta o alerta.
    `responder-pergunta` ganhou um `try/catch` pra não deixar a mudança de assinatura de
    `buscarPergunta` (null→throw) virar erro num re-fetch best-effort que roda DEPOIS da resposta
    já ter sido enviada ao comprador — achado do executor, não estava no spike original. Migrations
    aplicadas, 5 funções deployadas.
  - **040 — fecha um gap que o próprio 039 encontrou**: a renovação de token (`POST /oauth/token`)
    responde **400** (não 401) quando o `refresh_token` é revogado (ADR-0012 já documentava isso),
    e caía em "transiente" sem alertar. Fix cirúrgico: extrai o campo OAuth2 `error` do corpo e só
    trata `invalid_grant` como conexão morta — sem generalizar pra qualquer 400 (evita alarme falso
    no cenário de corrida de refresh concorrente, também do ADR-0012). 4 funções redeployadas.
  - **Pendência aceita**: o formato real do erro `invalid_grant` do ML nunca foi observado ao vivo
    (só documentado pela RFC 6749) — pior caso, `oauthError` fica `null` e o comportamento é
    idêntico ao pré-fix. Confirma organicamente na 1ª revogação real de produção.

## 2026-07-11

- **Feature: notificações Telegram por destinatário e categoria (ADR-0068).** Antes o Telegram tinha
  1 destino por org (só Diego recebia tudo). Agora cada usuário cadastrado pode receber, e o admin
  escolhe **quem recebe quais categorias** (Vendas, Perguntas, Pós-venda, Financeiro, Moderação) na
  tela **Usuários** (dialog "Notificações": Chat ID + checkboxes). O bot continua único por org
  (`configuracoes`); o destino virou por profile (`profiles.telegram_chat_id`/`telegram_categorias`).
  Envio centralizado em `notificarCategoria` (`_shared/notificacoes/config.ts`); os 6 workers passam a
  informar sua categoria. Backfill preserva quem recebe hoje. Validado end-to-end no browser (login →
  editar → salvar → persistência → badges) + migration/CHECK. Testes verdes, lint/deno/build ok.
- **Feat: alerta global de "aguardando resposta" no avatar (ADR-0067 refino).** Badge no ícone do
  usuário (qualquer tela) somando perguntas pendentes + conversas cuja última mensagem é do
  comprador; some quando respondido — pelo PubliAI **ou** pelo painel do ML. Substitui o "não lida"
  (que limpava só por abrir). Só frontend.
- **Feat: mensagens pós-venda do ML no PubliAI (ADR-0067).** Mensagens do comprador (chat pós-venda,
  canal `/messages/packs`) eram invisíveis — a aba Perguntas só ingere perguntas pré-venda
  (`/questions`). Nova aba **Faturamento › Mensagens** espelhando Perguntas: worker `sync-mensagem`
  (topic `messages` no webhook), tabela `ml_mensagens`, backfill via "Sincronizar", resposta
  (`responder-mensagem`, ≤350 chars) e alerta Telegram. Validado no Supabase local via Playwright.
  Pendente deploy + habilitar topic `messages` no DevCenter ML.

## 2026-07-10

- **Fix: atributo obrigatório `string` com valores sugeridos era tratado como closed-set (Material
  faltante nos Pingentes, lote #31, ADR-0052 adendo).** Diego reportou "Atributos obrigatórios
  faltando: Material" em dois pingentes decorativos búfalo (PAI 02954524 e 02954818, categoria
  Pingentes MLB7017). Investigação: o obrigatório `MATERIAL` é `value_type=string` (texto-livre no
  ML) mas vem acompanhado de 4 valores *sugeridos* (Alpaca/Ouro/Prata/Vidro). Causa raiz: `tipoAlvo`
  (`_shared/ai/atributos-llm-core.ts`) decidia o tipo por `valores.length > 0` **antes** de olhar
  `valueType`, classificando o atributo como closed-set estrito — a IA era instruída a escolher só
  entre as 4 sugestões e a regra de ouro anti-invenção (`validarTextoLivre`, ADR-0052) nunca rodava.
  Resultado: "poliéster", presente na descrição do 14,5cm ("FABRICADO EM 100% POLIÉSTER"), era
  descartado por não estar entre as sugestões. Fix: `value_type=string` é sempre texto-livre (os
  `values` são sugestão, não lista fechada — essa é `value_type=list`) → passa pela regra de ouro e
  aceita o valor extraído do texto. Vale para qualquer atributo string obrigatório de qualquer
  categoria; sem regressão para `list`/`number`. +4 casos em `atributos-llm.test.ts` (38 verdes no
  arquivo, 203 no conjunto ai+categoria), lint limpo. Deploy confirmado (`process-familia` v84,
  `definir-categoria-familia` v15, `verify_jwt` conferido). Famílias do lote #31: 02954818 resolvido
  (Material=Poliéster, dado real da descrição, ajustado direto no banco por não estar publicada);
  02954524 segue no fallback manual da Revisão — a descrição de origem dele não menciona material e o
  ADR-0052 impede a IA de inventar. Commit `701bb6a`.

## 2026-07-09

- **Fix: IA inventava atributo numérico opcional sem lastro no texto (peso errado no ML, lote
  #30, ADR-0049 adendo).** Diego reportou peso errado na ficha técnica do anúncio do lote #30
  ("Peso: 120 g" no ML). Investigação via banco descartou de cara a hipótese óbvia: não é o peso
  de frete (`SELLER_PACKAGE_WEIGHT`, correto em 660g e idêntico nas 10 variações) — é o atributo
  de categoria `WEIGHT` (ficha técnica do item) dentro de `familias.atributos_ml`, preenchido por
  IA e sem qualquer relação com `variacoes.peso_gramas`. Causa raiz: `validarNumerico`
  (`_shared/ai/atributos-llm-core.ts`) validava só o **formato** do número extraído pela IA (número
  + unidade permitida), sem checar se o número constava no título/descrição — diferente do
  texto-livre, que já tem essa trava desde o ADR-0052. O título do lote #30 ("Tecido Helanca
  Light... 3,00 X 1,80 Metros") não menciona peso nenhum; a IA "chutou" 120g (gramatura plausível
  de tecido leve) e passou pela validação, apesar do ADR-0049 já prometer "só se claro no
  título/descrição" — a promessa nunca virou invariante testável para numéricos, só para
  texto-livre. Fix: `validarRespostaAtributos` (numérico) agora exige que o número extraído conste
  no nome/descrição, mesma trava do texto-livre — fecha a lacuna para qualquer atributo numérico
  opcional, não só `WEIGHT`. 1279 testes verdes (36 novos/ajustados em `atributos-llm.test.ts`,
  incluindo caso que reproduz o bug do lote #30), lint limpo. Deploy confirmado em produção
  (`process-familia` v83, `definir-categoria-familia` v14, `verify_jwt` conferido pós-deploy).
  Correção do anúncio já publicado (MLB7132904138) feita manualmente por Diego no painel do ML
  — o app não tem hoje um caminho de UPDATE que resincroniza atributos de ficha técnica com um
  anúncio já publicado (só `SELLER_PACKAGE_*`/frete, `BRAND`, preço, estoque, fotos e descrição
  são resincronizados; atributos gerais só são enviados uma vez, no CREATE — lacuna própria,
  fora de escopo deste fix). PR #6, commit `f3a59b0` (squash) em `main`.

- **Fix: markup do Faturamento › Vendas divergia do Dashboard/Publicados/Financeiro.** Diego pediu
  pra investigar por que o Faturamento mostrava +38% de markup enquanto Dashboard, Publicados e
  Financeiro mostravam +37%. Descartei diferença de filtro/período/origem comparando ao vivo (via
  browser-use, Chrome do Diego) os mesmos 187 pedidos/382 unidades nas duas telas — a divergência
  era real, não dado desatualizado. Causa: `custoDaVenda` (`resumo-vendas.ts`, fonte de
  Dashboard/Publicados/Financeiro via `calcularResumo`) somava o custo bruto de todos os itens de
  um pedido e arredondava a **soma inteira** uma única vez; `custoDoItem`
  (`pedidos-faturamento.ts`, Faturamento — chamada de "fonte da verdade" no próprio comentário do
  código) arredonda **cada item individualmente** antes de somar. Como `variacoes.custo` é
  `numeric` sem escala fixa (pode ter mais de 2 casas), um pedido com 2+ itens (média do
  Faturamento: 2,0 itens/pedido) acumula centavos de diferença entre os dois caminhos de
  arredondamento — suficiente, somado em ~187 pedidos, pra deslocar o markup agregado em um ponto
  percentual inteiro. Fix: `custoDaVenda` passou a arredondar por item também, alinhando com a
  "fonte da verdade" do Faturamento. Não mexe em imposto/ADR-0055 (esse já usava a mesma
  granularidade por item nos dois caminhos). 1 teste de regressão novo reproduzindo o cenário
  (custo de 3 casas em pedido de 2 itens), 1277 testes verdes, lint limpo. Só frontend
  (`src/lib/resumo-vendas.ts`), sem migration/edge function. Commit `b5ecbc4`, deploy Render
  confirmado `live`.

- **Fix: "Líquido" no Financeiro › Detalhe do líquido não pode mais descontar imposto (ADR-0066,
  refina ADR-0055).** Diego reportou pedido com R$ 38,15 recebidos no Mercado Pago aparecendo como
  R$ 31,75 na tabela — divergência de exatamente 8% (alíquota nacional). Causa: essa tela já tinha
  dois cálculos de "líquido" coexistindo — o banner "Líquido total" (via `calcularResumo`) nunca
  descontou imposto, mas a tabela de pedidos abaixo (via `agruparPorPedido`, código compartilhado
  com Faturamento › Vendas) descontava, seguindo a regra "todas as telas" da ADR-0055. Regra nova:
  nessa tela específica "Líquido" nunca desconta imposto (bate 1:1 com o Mercado Pago); "Markup"
  continua líquido de imposto, sem mudança. Escopo restrito ao Financeiro — Faturamento › Vendas e
  Publicados › Detalhe de vendas continuam mostrando líquido já líquido de imposto. Implementado
  como prop `liquidoBruto` em `DetalhePedidoItens` (default `false`, ligada só no
  `DetalheFinanceiro.tsx`) — sem mudar o formato de `Pedido`/`ItemPedido`. Export "Financeiro ·
  Detalhe" ajustado junto. Achado à parte: o fixture de teste de `adapters.test.ts` nunca setava
  `imposto` (campo obrigatório do tipo `Pedido`/`ItemPedido`), mascarado porque nenhum teste
  conferia o valor exato da célula "líquido" — corrigido junto com 2 testes novos. 1276 testes
  verdes. Só frontend.

## 2026-07-06

- **Fix: "vs. anterior" do filtro "Hoje" (Dashboard/Financeiro) comparava com o pedaço errado de
  ontem.** Diego notou +14% em Pedidos no "Hoje" mesmo com 8 pedidos hoje vs. 11 ontem no dia
  inteiro — número não batia nem como "ontem inteiro" nem como "ontem até a mesma hora de agora".
  Causa: `janelaAnterior()` desloca a janela atual pela sua **duração decorrida** — fórmula certa
  pra presets/range (blocos fechados de N dias), quebrada pra "hoje" (janela que cresce o dia
  todo): deslocar por poucas horas decorridas cola a comparação no fim de ontem (ex.: ontem
  11h47→meia-noite), perdendo a manhã inteira. Fix: `tipo: 'hoje'` desloca a janela inteira em
  exatamente 24h (ontem 00:00 → ontem na mesma hora de agora); presets/range inalterados. Achado à
  parte, não corrigido: `src/lib/__tests__/metricas-hoje.test.ts` nunca roda — fora do `include` do
  `vitest.config.ts`. TDD (1 teste novo em `tests/lib/metricas.test.ts`, o arquivo que roda de
  fato); 1206 testes verdes. Só frontend. Merge → main → deploy live.

- **Feat: mapa "Vendas por estado" (Dashboard) clicável — mostra pedidos e valor.** Pedido do
  Diego, com um requisito específico de mobile: nada de popover/tooltip (hover não existe em
  toque) — uma linha compacta abaixo do mapa (`UF · N pedidos · valor`), que aparece ao clicar e
  some ao clicar de novo. `MapaBrasil` já tinha os props `selecionada`/`onSelecionar` (usados em
  Faturamento › Geografia); só faltava ligar no Dashboard. Efeito colateral bom: a contagem por UF
  passou de `vendasPorUf` (linha de `ml_vendas`, podia inflar pacotes multi-item) para
  `agruparPorGeografia(pedidos)` — mesma fonte de Faturamento › Geografia, nível de pedido —
  ganhando o valor por UF de graça e fechando uma divergência de contagem que já existia entre o
  mapa do Dashboard e o resto do app. 1205 testes verdes. Só frontend.

- **Feat/Fix: KPI "Variações publicadas" no card "Saúde dos anúncios" (Publicados).** Pedido do
  Diego. A 1ª tentativa contava `variacoes` da família **representante** de cada anúncio, que
  `dedupePublicados` elege como a mais **antiga** por `ml_item_id` — mesmo root-cause do fix de
  busca por código de 2026-07-03: produto que cresceu em ciclos de UPDATE fica subcontado pela
  família antiga. Passou por 1268 (bug de contagem: somava variações de **todas** as linhas de
  família, duplicando por ciclo de UPDATE) e 678/676 (só a família mais antiga) até reconciliar
  contra a fonte certa. Fix definitivo: `qtdVariacoes` por anúncio vem de
  `anuncios_externos.variacoes_externas` (mantido pelos workers no publish), somado no resumo e
  espelhado no relatório exportado. Validado contra 4 fontes independentes — incluindo consulta ao
  vivo autenticada à API do Mercado Livre feita direto no Postgres (extensão `http` + `vault`, token
  nunca sai do servidor) — todas convergindo em **856** variações publicadas em anúncios ativos.
  1203 testes verdes. Só frontend.

## 2026-07-05

- **Fix: conexão ML de empresa nova aparecia "não conectada" na UI.** O hook `useMlConnection`
  (`src/hooks/useMlConnection.ts`) ainda lia a tabela **congelada** `ml_credentials` (ADR-0027),
  enquanto o callback OAuth grava em `marketplace_connections`. Toda conexão feita após a migração
  ficava invisível no front — só a AVIL aparecia (linha legada de 2026-06-17). A DSA (empresa nova)
  estava corretamente conectada (`$ANALISTA$`, id 9757132) em `marketplace_connections`, mas a tela
  lia a tabela errada. Corrigido: hook lê `marketplace_connections` (filtro `canal='mercado_livre'`,
  RLS `select org` já escopa por `current_org_id()`). `ml_credentials` agora está morta no front
  (drop da tabela é follow-up). Validado em runtime (login DSA → "Conectado como $ANALISTA$").

## 2026-07-04

- **Feat: categoria de seleção livre + "Outros" como fallback visível (ADR-0057/0058).** Famílias
  fora dos 4 tipos de aviamento conhecidos (linha/fita/botão/cola) ficavam travadas pra sempre em
  "Categoria indefinida" — pendência aberta desde o ADR-0022 (11/06), nunca fechada; caso real:
  "BAINHA INSTANTÂNEA 4MT UND" (lote 51). `CardCategoria` troca o seletor fixo de 4 opções por
  busca livre no `domain_discovery` do ML (`buscarCategoriaPreditor`, já existia); `definir-categoria-familia`
  generaliza o contrato pra `{categoria_ml_id, categoria_nome}` (quebra intencional do contrato
  antigo — app de deploy único, sem consumidor externo); `resolverAtributosGenericos` extraído do
  `process-familia` pra reuso sem duplicar lógica entre o fluxo automático e o manual. Categoria do
  concorrente (já calculada, antes descartada) vira sugestão clicável **não-vinculante** — nunca
  aplicada sem clique explícito (travado por teste de regressão específico, ADR-0054: validado ao
  vivo que a categoria do concorrente pra bainha é "Brinquedos de Pegadinhas", colisão de catálogo).
  ADR-0058 (mesmo dia, a pedido do Diego): quando o preditor só acha candidatos genéricos
  ("Outros"), a família deixa de travar — aplica o genérico como fallback visível (`tipo_origem='generico'`,
  selo de aviso na Revisão), busca continua disponível pra trocar; revisão humana antes de publicar
  segue obrigatória (regra inalterada). `process-familia` não mudou (branch já era baseado em
  categoria/tipo, não em origem). Migrations aditivas (`concorrencia_categoria_id`, enum
  `tipo_origem` + `'generico'`); 1165 testes verdes; validado no app real (browser-use):
  reprocessamento ao vivo confirmou busca funcionando com candidatos reais do ML e a sugestão do
  concorrente aparecendo corretamente como não-aplicável sozinha.

- **Feat: pausar/reativar anúncio publicado no Mercado Livre (ADR-0060).** Novo 3º ícone na linha
  da tela Publicados (`Pause`/`Play`), restrito a **admin** — primeira ação de escrita do projeto
  gated por `profiles.is_admin`, não só por membro autenticado da operação. `ChannelConnector`
  ganha `atualizarStatus` (contrato multicanal, ADR-0024), implementado no conector ML via
  `PUT /items/{id}` com `{status}`; nova edge function `atualizar-status-publicado`
  (`requireAdmin` + token da operação, mesmo padrão do `status-publicados`/ADR-0056).
  Confirmação (`AlertDialog`) só ao pausar; reativar é direto. Sem persistência local de status —
  a ação invalida o cache de status ao vivo (`QK.statusPublicados`), forçando reconsulta real no
  ML. Validado end-to-end no browser contra o Mercado Livre real: pausou e reativou um anúncio de
  baixo risco (zero vendas no período), terminou como "Ativo". Deploy da função nova via CLI
  (v1, ACTIVE) durante a implementação; redeploy completo das demais funções afetadas (mesmos
  `_shared` importados, comportamento inalterado) feito no fechamento da branch.

## 2026-07-03

- **Fix: linha expandida "para detalhar" recolhia ao trocar de tela/aba ou no refetch.** Mesma
  causa do fix de ordenação (`62eeeba`): o `aberto` vivia em `useState` local por linha, zerado a
  cada remount (troca de aba no Faturamento desmonta o `TabsContent`; sair/voltar de um detalhe;
  refetch de 45s remonta as linhas; ordenar/filtrar/paginar reordena e remonta). Trocado por
  `useSessionState` (o hook do fix de sort) com chave estável por linha em: **aba-vendas**
  (`expand:faturamento-vendas:${chave}`), **DetalheFinanceiro** (`expand:detalhe-financeiro:${chave}`),
  **Publicados** (`expand:publicados:${familiaId}`). **Revisão** tinha o estado num `Set` no nível da
  página (zerava ao sair/voltar): virou `useSessionState<string[]>('expand:revisao', [])` (array
  porque sessionStorage é JSON e `Set` não serializa). A expansão escolhida sobrevive a remount e
  refetch; limpa ao fechar a aba do browser. Teste `Publicados.test.tsx` passou a limpar
  `sessionStorage` no `beforeEach` (expansão persistente vazava entre casos). Frontend-only.
- **Feat: coluna "Taxas" no Detalhe de vendas (Publicados › `/publicados/vendas`)** com balão no
  hover (Tooltip shadcn) abrindo o breakdown **comissão + frete + imposto**. Taxas por produto =
  `valor − líquido + imposto`; comissão real (`Σ sale_fee × qtd`), frete como resíduo do retido
  (mesma filosofia do `resumo-vendas.ts`), imposto por origem (ADR-0055). Mantém o invariante
  `valor − taxas − custo = lucro` já exibido. Motivo: item barato/pesado (ex.: COLA 1KG) mostrava
  markup ~7% e não ficava óbvio que ~52% do faturamento ia em taxas+frete. `detalhe-vendas.ts` +
  `DetalheVendas.tsx` + teste do invariante. Não é decisão nova (ADR não necessário).
- **Fix: catálogo truncado em 1000 linhas quebrava casamento por GTIN (Fora do PubliAI sem
  código/EAN):** `carregarCatalogo` (`_shared/faturamento/io.ts`) lia `variacoes` **sem paginação** —
  contas com >1000 variações (esta conta tem 1505) tinham o corte padrão do PostgREST (~1000 linhas
  sem `ORDER BY`), então produtos fora dessa fatia arbitrária nunca entravam no mapa `infoPorGtin`.
  Vendas de catálogo desses produtos ficavam permanentemente em "Fora do PubliAI" sem código/EAN,
  mesmo cadastrados há semanas — não era timing nem deploy desatualizado, era truncamento silencioso
  (mesma classe de bug que `buscarTodasPaginas` já resolve no frontend, `custos.ts`). Confirmado no
  banco: 0 de 43 itens "Fora" tinham código em toda a história (desde 2026-06-06), apesar do GTIN
  bater com `variacoes` cadastradas em junho. Corrigido com `paginarTudo` (paginação por `.range()`,
  igual ao `buscarTodasPaginas` do frontend) em `carregarCatalogo`, tanto para `familias` quanto
  `variacoes`. Redeploy: `sync-venda`, `backfill-faturamento`, `reconciliar-faturamento`, `ml-webhook`
  (todas importam `_shared/faturamento/io.ts`).
- **Markup consistente entre telas (imposto — ADR-0055):** o Detalhe de vendas (Publicados) calculava
  markup/lucro por produto **sem descontar imposto**, então mostrava +65% enquanto o KPI mostrava +27%
  para o mesmo período. `montarDetalheVendas` (`detalhe-vendas.ts`) passou a receber `aliquotaResolver`
  e descontar o imposto do líquido — `(Σ líquido − Σ imposto − Σ custo)/Σ custo`, idêntico a
  `calcularResumo`/`pedidos-faturamento`. `DetalheVendas.tsx` passa o resolver (`useAliquotas`). Validado
  com dados reais: Dashboard, Publicados, Detalhe de vendas, Faturamento e Financeiro agora mostram o
  MESMO markup (+27%). Frontend-only (markup é derivado, sem escrita no banco).
- **Fix comissão por quantidade (pedidos qtd>1):** `sale_fee` do ML é tarifa **por unidade**, mas
  `mapearPedidoParaVenda` somava sem `× quantity` → `sale_fee_total`/`liquido` inflados em pedidos
  com mais de 1 unidade (o líquido do PubliAI aparecia maior que o "Total" real do ML — ex.: fita
  3 un mostrava R$ 17,35 vs R$ 13,23 no ML). Corrigido em `_shared/faturamento/venda.ts` e
  `_shared/ml/pedidos.ts` (rateio do Financeiro). Redeploy: `backfill-faturamento`,
  `reconciliar-faturamento`, `ml-webhook`, `sync-venda`, `resumo-financeiro`. Re-backfill de
  produção: 34 vendas recalculadas (comissão subestimada somava R$ 178,21). Afeta Faturamento,
  Publicados (detalhe de vendas), Financeiro e todos os KPIs de líquido/markup/lucro.
- Imposto por origem (nacional/importado) no preço e markup (ADR-0055): planilha ganha coluna
  `ORIGEM` (opcional, lida da linha PAI → `familias.origem`, enum `origem_produto`); alíquotas
  parametrizáveis em Configurações (nacional 8% / importado 16%, por usuário). Imposto =
  `preço × alíquota` descontado do líquido em "Você recebe", "Vale a pena" e markup em todas as
  telas (análise de publicação, viabilidade item-a-item, faturamento pós-venda); gross-up do
  preço sugerido passa a `÷(1 − comissão% − alíquota%)`. Migration + edge functions
  (`process-familia`, `analisar-viabilidade`, `ingest-lote`) deployadas. Planilha "Geral
  Publicado" aplicada: 217 custos corrigidos, 57 famílias marcadas importado.
- Imposto visível no Faturamento (ADR-0055): campo **Imposto** no cabeçalho do detalhe do pedido
  (ao lado de Comissão ML / Frete vendedor; compartilhado com o Detalhe do líquido no Financeiro)
  e no sub do KPI "Lucro líquido no período". `imposto` exposto em `ResumoVendas`. Não entra em
  "Taxas e frete (ML)"/"Líquido você recebe" (retenção do ML, não tributo do vendedor).
- Link para o anúncio no ML em Publicados → Detalhe de vendas: botão discreto ↗ ML por produto
  (seção "Seus anúncios (PubliAI)"), padrão do Publicados. URL construída do `ml_item_id`
  (`produto.mercadolivre.com.br/MLB-<id>`) — cobre 100%, inclusive vendas cujo item foi
  republicado e não está mais em `familias`.
- Fix: ordenação das tabelas "Ao vivo" não persistia. O `sort` vivia em `useState` local, que
  era zerado a cada remount — trocar de aba no Faturamento (Radix `TabsContent` desmonta a aba
  inativa) ou sair/voltar de um detalhe. Novo hook `useSessionState` (persiste em
  `sessionStorage`) substitui os 3 `useState<Sort>` (aba-vendas, Detalhe do líquido, Detalhe de
  vendas — chave por seção). Auto-refresh de 45s segue ativo; a ordenação escolhida agora
  sobrevive a remount e refetch. Validado no app real (browser-use).
- **Campo de busca no Detalhe de vendas** (Publicados › `/publicados/vendas`): filtro por
  título/código/EAN nas duas seções (mesmo padrão do `Input` de Publicados). Subtotal do rodapé
  recalculado a partir das linhas filtradas quando há busca ativa (evita mostrar o total da seção
  inteira ao lado de 1-2 linhas exibidas); mensagem própria para "sem resultado" vs "sem vendas no
  período". `DetalheVendas.tsx`. Frontend-only.

## 2026-07-02

- Fix categoria/título — tipo de produto genérico via IA (lote #50, ADR-0054): categoria "Outros"
  nunca mais é resposta final automática; busca de categoria no ML roda com nome bruto + query
  limpa (`tipo_produto_busca`, extraída pelo copywriter); IA de desempate pode abster-se
  deliberadamente; título ganha o tipo de produto quando ausente do nome. Deployado em
  `process-familia`, `regenerar-copy-familia`, `publicar-split-ml`.

## 2026-06-29

- Split de produto em N anúncios para produtos com >100 cores (ADR-0048)
- Cor nova com foto+estoque entra marcada por padrão no UPDATE (opt-out)

## 2026-06-28

- Multiusuário com permissão de menu (ADR-0047) — operação compartilhada, fase pré-`E7`
- Divergência de `verify_jwt` confirmada em produção via logs (ver [[Bugs Conhecidos]])

## 2026-06-25 a 2026-06-27

- Líquido econômico correto (ADR-0042) — corrige markup falso de cross-docking/pack
- Colisão de numeração de ADRs resolvida (0035→0044, 0037→0045)
- Correções de segurança: migração SheetJS (CVE), `notificar-liberacao` autenticada,
  `telegram_config_status()` revogada de anon

## 2026-06-22 a 2026-06-23

- Módulo Financeiro impecável (ADR-0040) — implementado, pendente validação/deploy
- Monitoramento de anúncios moderados (ADR-0035)
- Cor no título de anúncios mono-cor, anti-duplicado (ADR-0044)
- Módulo Faturamento — webhooks ML (ADR-0037)

## 2026-06-14

- `E1`/`E1b` — camada de abstração de canais (CREATE + UPDATE + status)
- `E2` — modelo multicanal `anuncios_externos`
- `E3` — categoria genérica por preditor/LLM
- `E4` — atributos obrigatórios por IA closed-set

## 2026-07-10

- Fix: cache Redis de schema ML no formato antigo (pós-ADR-0049) fazia `atributosAlvo` estourar e
  zerava o enriquecimento IA de atributos (fita sem Comprimento/Largura). Chave versionada
  `attrs:v2:` + guard defensivo + flush do cache. Ver [[Incidentes]] e ADR-0049 (adendo). (PR #11)

## Correções recentes (commits na `main`, sem data de doc)

GTIN de comprimento inválido tratado como ausente; Fabricante preenchido na categoria genérica;
cor/metragem separada corrigida; comprador real nas vendas (Faturamento). Ver
[[Problemas Resolvidos]] para o detalhe completo.

## Histórico anterior (M0–M4, 2026-05-26 a 2026-06-15)

Ver `docs/project-history.md` para a linha do tempo curada dos marcos M0 a M4 e a reauditoria
E1–E4. Ver também [[Releases]] para os marcos por milestone.
