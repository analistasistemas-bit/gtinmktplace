# Título de cosmético ancorado no nome da planilha (fase 2 do título por ramo)

**Data:** 2026-12-03 · **Status:** aguardando aprovação do Diego · **ADR a criar:** 0213 (antes da implementação)

## Intenção e porquê

A regra de título por slots (ADR-0099) nasceu para armarinho (Avil) e foi adaptada para roupas (Zaven). Em
cosméticos ela desmonta o nome do produto em pedaços e remonta mal: três boxes diferentes viram o mesmo
"Box Shampoo e Condicionador"; "Pó Descolorante desColore Camomila 20g" vira "Pó Descolorante Hair Fly 20g";
"Condicionador Cachos Cachos Supremos"; lixo no fim ("Cada", "para Cabelos", benefício inventado); código de
coloração perdido. Em cosmético o nome que o cliente cadastra já é quase o título certo (linha + variante +
volume). A fase 2 faz o título de cosmético partir desse nome, com limpeza por regras fixas.

Fase 1 (emenda ADR-0044, no ar 03/12) já tirou a cor de texto do título em Beleza; continua valendo.

## Decisões do Diego

1. O ramo é inferido pela **categoria do ML**: raiz `MLB1246` (Beleza e Cuidado Pessoal). Sem campo na org.
   Categoria com atributo `COLOR`/`MAIN_COLOR` fica no caminho atual (decisão de 03/12: protege as 15 franjas
   de armarinho da Avil classificadas em "Perucas e Apliques > Franjas" e qualquer esmalte/batom com cor).
   `HAIR_TONE` (coloração) entra na regra nova.
2. Abordagem **A**: título = nome da planilha + normalização determinística. Sem chamada extra de IA.
3. Os 5 títulos-modelo abaixo estão aprovados e são os primeiros casos do golden:

| Nome da planilha | Título |
|---|---|
| Condicionador Cachos Supremos (MEGA VOLUME) 500ml | Condicionador Cachos Supremos Mega Volume 500ml |
| BOX SOS Cronograma Capilar Reconstrução | Box SOS Cronograma Capilar Reconstrução |
| Coloração Creme Colore 12.11 - Louro Extra Claro Cinza Intenso 125g | Coloração Colore 12.11 Louro Extra Claro Cinza Intenso 125g |
| Máscara Mel de Cenoura 250g → kit vinculado de 3 | Kit 3 Unidades Máscara Mel de Cenoura 250g (`tituloBeleza` dá "Máscara Mel de Cenoura 250g"; `tituloDoKit` sem mudança acrescenta o prefixo — o teste compõe as duas) |
| Pó Descolorante desColore Camomila 20g | Pó Descolorante desColore Camomila 20g |

## Objetivos

- Título de família em categoria de raiz `MLB1246` preserva a identidade do nome cadastrado (linha, variante,
  código de tom, `2 em 1`, grafia comercial como "desColore", "GreenMax") e o volume/peso.
- Sem repetição de palavra, sem promoção, sem benefício que não está no nome.
- Mesmo resultado na geração (`process-familia`) e na regeneração (`regenerar-copy-familia`).
- Descrição de cosmético sem o emoji 🧵 (linha de costura) no cabeçalho da introdução.

## Não-objetivos

- Armarinho, roupas, qualquer categoria fora da raiz `MLB1246`: **byte a byte iguais** (golden atual intacto).
- Título de kit (`src/lib/kit.ts`, `tituloDoKit`): não muda. Ele deriva do título-base, que melhora sozinho;
  kits já criados com nome cortado ("…Mel de") só mudam se o operador recriar.
- Kit Virtual, `publicar-split-ml`/`titulo-particao.ts`: fora; usam o caminho atual.
- Backfill: nenhum. Publicados mudam só por "Regenerar copy" + "Atualizar" (revisão humana).
- Atributo `BRAND` e demais atributos: não mudam.

## Anti-objetivos (falha mesmo que "funcione")

- Qualquer diferença de título para Avil ou Zaven.
- Título de cosmético pior que o de hoje porque o nome cadastrado era ruim, sem cair no caminho atual.
- Inventar palavra que não está no nome.

## Restrições

- Teto de 60 caracteres (`TITULO_MAX`, `titulo-montar.ts:4`).
- Na geração, a copy roda antes da categoria (`process-familia/index.ts:272` → `:302`); o título é decidido
  depois da categoria final (`diagnosticarTitulo`, `:649`), então a raiz já é conhecida ali.
- A raiz vem de `lerRaizCategoria` (`_shared/categoria/raiz.ts`, cache `catraiz:{id}` 30 dias, prazo ≤ 3 s).
  Hoje só é lida quando há cor candidata (fase 1); passa a ser lida sempre que houver categoria. Falha/prazo →
  caminho atual.
- Edge Functions idempotentes; revisão humana antes de publicar.

## Abordagens consideradas

| Abordagem | Trade-off | Escolha |
|---|---|---|
| **A. Nome da planilha + normalização determinística** | Preserva identidade; barata; testável; isolada de armarinho/roupas. Depende da qualidade do nome — nome ruim cai no caminho atual. | **Escolhida (Diego, com recomendação do Codex Sol e do orquestrador)** |
| B. Slots com ordem/regras próprias para Beleza | Ordena nome bagunçado, mas continua dependendo da extração da IA e mexe em guards compartilhados com a Avil. | Descartada |
| C. Prompt de IA específico para Beleza | Flexível, mas varia a cada geração; a categoria só existe depois da copy (2ª chamada ou reordenar o fluxo). | Descartada |

## Desenho

### Roteamento (nos dois handlers, logo antes de `diagnosticarTitulo`)

```
raiz = categoria ? await comPrazo(lerRaizCategoria(categoria), 4000, null) : null
schema = schema da categoria final (o mesmo que a fase 1 já lê; vazio/erro → caminho atual)
beleza = raiz === 'MLB1246' && schema.length > 0 && !categoriaAceitaCor(schema)   // COLOR/MAIN_COLOR fora
titulo = beleza && !grade && !ehFamiliaDeKit(...) ? tituloBeleza(nomePai, fonte) : null
se titulo == null → diagnosticarTitulo(...) exatamente como hoje
```

`diagnosticarTitulo` e todo o pipeline de slots ficam sem mudança. `titulo_descartes` no caminho Beleza
registra `[{ motivo: 'beleza_nome_planilha' }]` (ou equivalente) para auditoria.

### `tituloBeleza(nomePai, fonte): string | null` — função pura nova (`_shared/ai/titulo-beleza.ts`)

Passos, nesta ordem:

1. **Promoção fora:** remove "PROMOÇÃO", "OFERTA", "LIQUIDA(ÇÃO)" e o separador que os acompanha.
2. **Parênteses:** "(MEGA VOLUME)" → "Mega Volume" (desembrulha; não apaga o conteúdo).
3. **Separador " - " / " – ":** se o trecho à direita começa pelo tipo do produto (1ª palavra do slot `produto`
   da IA, ex. "Creme"), ele vai para a frente ("Tanox Pop Rainha dos Cachos 1kg - Creme para pentear…" →
   "Creme para Pentear … Tanox Pop Rainha dos Cachos 1kg"); senão o separador vira espaço
   ("Colore 12.11 - Louro…" → "Colore 12.11 Louro…").
4. **Caixa:** palavra toda em maiúsculas → Primeira Maiúscula ("BOX" → "Box", "MEGA" → "Mega"), exceto siglas
   de uma lista curta e explícita ("SOS", "BTX", "FPS", "UV"…), que ficam; palavra com caixa mista fica como
   está ("desColore", "GreenMax", "HairFly"); conectores (de, da, do, dos, das, e, para, com, em) minúsculos;
   demais palavras minúsculas ganham inicial maiúscula. Tokens com dígito ficam exatamente como no nome
   ("12.11", "500ml", "1L").
5. **Repetição:** remove palavra repetida em sequência, sem caixa ("Cachos Cachos" → "Cachos").
6. **Medida:** se o nome não tem peso/volume e o slot `medida` da IA tem um valor que aparece no nome ou na
   descrição da planilha (mesmo número e unidade), acrescenta no fim. Nunca inventa.
7. **Teto de 60:** se passar, tira termos de uma lista curta e explícita de dispensáveis, nesta ordem, só
   enquanto passar: "Creme" logo depois de "Coloração"; "Profissional"; … (lista final no plano, coberta pelo
   golden). Nunca tira número, medida, sigla ou palavra de caixa mista. Ainda acima de 60 → `null`.
8. **Sanidade → `null`** (cai no caminho atual) quando: nome vazio; resultado com menos de 2 palavras; nome sem
   nenhuma palavra do slot `produto` da IA nem palavra-tipo conhecida (nome não descreve o produto).

### Descrição

Em família de raiz `MLB1246`, depois de `posProcessarDescricao`, o cabeçalho da introdução que começa com 🧵
passa a começar com 🧴 (frasco). Só a 1ª linha de cabeçalho com 🧵; o resto intacto. 🧴 entra nas três listas
de cabeçalho (`EMOJIS_CABECALHO` em `copywriter-prompt.ts:375`, `EMOJI_CABECALHO` em `src/lib/kit.ts`,
`RE_EMOJI_SECAO` em `copywriter-kit-prompt.ts:127`) para o formatador e o kit reconhecerem a seção. Avil não
gera 🧴 (prompt proíbe emoji fora dos cabeçalhos), então nada muda fora de Beleza.

### Fase 1 continua

O título por nome não acrescenta cor; o veto de cor da fase 1 (descrição e campo) continua como está.

## Verificação

- **Golden novo** (`titulo-beleza.test.ts`): os 5 títulos aprovados; boxes irmãos distintos; "desColore",
  "GreenMax"; "6.65", "12.11"; "2 em 1"; "Cachos" sem duplicar; promoção fora; separador com tipo à direita;
  medida acrescentada só quando ancorada; 59/60/61 caracteres; casos `null` (nome ruim → caminho atual).
- **Golden atual** (`titulo-golden.test.ts`) intacto, sem `-u`.
- **Handlers:** raiz Beleza → título por nome; raiz outra/ausente/prazo → `diagnosticarTitulo` chamado com os
  mesmos argumentos de hoje; geração e regeneração dão o mesmo título.
- **Censo só leitura** (reaproveita `scripts/censo-cor-beleza`): título atual × novo de toda família com
  categoria; armarinho e roupas com 0 diferenças; tabela de Beleza para aprovação escrita do Diego antes do
  merge.
- Revisão independente do código (Codex, modelo diferente do autor) antes do merge.

## Decisões minhas (orquestrador), para o Diego conferir

- Sem inserir a marca quando o nome não a traz (os 5 títulos aprovados não têm marca; o `BRAND` vai no
  atributo).
- Kit vinculado não muda de código (melhora pelo título-base).
- 🧴 como emoji da introdução em Beleza (📌 já é "ESPECIFICAÇÕES").
- Raiz passa a ser lida para toda família com categoria (latência só em cache frio, com prazo e fallback).
- `titulo-particao.ts` / `publicar-split-ml` fora desta fase.

## Respostas da checagem do construtor

- **Kit:** famílias de kit (`ehFamiliaDeKit`) ficam no caminho atual — o worker já as recusa
  (`process-familia/index.ts:91`). O exemplo do kit é composição `tituloBeleza` → `tituloDoKit`.
- **Variações:** vale para família com qualquer número de variações. O título é da família; o tom/cor de cada
  variação aparece no seletor de variações do ML, como já acontece hoje (o caminho atual também não põe a
  variação no título de família multi-variação). (Decisão minha.)
- **Regeneração sem categoria válida:** caminho atual. Sem categoria não há ramo. (Decisão minha.)
- **"Pior que hoje":** não há regra automática de comparação; o critério é a tabela do censo aprovada pelo
  Diego antes do merge, mais os casos `null` da função. (Decisão minha.)
- **Listas (siglas, dispensáveis, palavras-tipo):** começam pelos casos dos 153 títulos de cosmético e do
  golden; o censo mostra o que falta antes do merge.
- **Quem está em Beleza hoje (consulta de 03/12):** Hairfly, DSA, Daludi Shop (18 famílias de cosmético
  real) e **Avil: 15 famílias de franja de armarinho na categoria "Perucas e Apliques > Franjas"
  (MLB271777, que tem COLOR/MAIN_COLOR)** — excluídas pelo recorte de cor (Diego, 03/12). Zaven: nenhuma.
  Resultado esperado: Avil e Zaven com 0 diferenças.

## O que fica para quem constrói

Nome exato dos campos de descarte, a lista final de dispensáveis e de palavras-tipo (guiada pelo censo), e a
organização dos testes.
