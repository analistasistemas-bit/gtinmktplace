# F2 do ADR-0219 — Estoque com filtro facetado, Exibição e views

Classificação: **MODERADA** (só frontend, uma tela, sem ação em massa). Base: F0/F1 (`useUrlViva`, `useViewsDaTela`,
`useExibicao`, `faceta.ts`, `colunas.ts`, `FiltroFacetado`, `ExibicaoColunas`, `AbasViews`). Plano pai:
`2026-12-06-telas-views.md`.

## Hoje
`src/pages/Estoque.tsx`: `busca`, `filtro` (excludente: todos / sem-estoque / nao-publicado / fiscal-pendente) e `ordem`
(nome / saldo-asc / recente) em `useState` — nada na URL. Barra em `barra-filtros-estoque.tsx` (segmented + `Select`).
Lista em cards (`produto-card.tsx`) com grid fixo `GRID_LINHA_PRODUTO`: Produto · SKUs · Saldo · Situação · Canais · ações;
abaixo de `md` só Produto · Saldo · ações. **Links legados:** nenhum aponta para `/estoque` com query (Reposição,
sidebar e Viabilidade usam `/estoque` puro); o `?produto=` citado no plano pai é o link Estoque → Reposição (F6), não o
inverso. Resultado esperado: `/estoque` sem query abre a Padrão (ou a favorita), como antes.

## URL (tela `estoque`)
| Param | Valor | Na view |
|---|---|---|
| `situacao` (+ `nao=situacao`) | multi: `sem-estoque`, `nao-publicado`, `fiscal-pendente` — "é" = qualquer um (OU) | sim |
| `fornecedor` (+ `nao=fornecedor`) | multi, valores do catálogo ∪ selecionados na URL (selecionado fora do catálogo aparece com 0) | sim |
| `ord` | `saldo-asc` / `recente` (padrão `nome` omitido) | sim |
| `q` | busca | não (fica ao abrir view) |
| `view` | id | — (`PARAMS_DE_ESTADO` inclui) |

- Valor inválido some na leitura (`validos`). Situação excludente vira faceta multi: "Sem estoque" sozinho = filtro antigo.
- `nao-publicado` com canais carregando/erro: valor **fica na URL** (view não se perde), é **ignorado no filtro** e a
  opção mostra contagem vazia; o aviso atual ("filtro por publicação indisponível") continua. Hoje a tela já caía para
  "todos" nesse caso (+ toast) — mantém o comportamento sem apagar a escolha.
- `fiscal-pendente` sem o módulo fiscal: opção oculta e valor ignorado no filtro (mesmo gate de hoje, `mostrarFiscal`).
- Sem fornecedor (`null`): não entra nas opções; "não é X" deixa passar produto sem fornecedor (`casaFaceta`).

## Contagem
Por **produto (card/família)** — a unidade da lista e do "N de M produtos". Cada faceta conta com busca + as outras
facetas, nunca ela mesma (predicado único `casaProdutoEstoque(p, estado, q, ctx, exceto?)` em `src/lib/estoque-url.ts`,
usado pela lista e pelas contagens; `filtrarProdutos` vira ordenar(filtrar) sobre esse predicado; testes antigos de
`produtos-saldo-filtro` migram).

## Exibição
Colunas alternáveis: SKUs, Saldo, Situação, Canais (todas visíveis no padrão). Produto e ações fixas
(`fixasInicio={['Produto']}`, `fixasFim={['Ações']}` se o componente aceitar; senão só início). Grid dinâmico:
`gridTemplateColumns` montado das colunas visíveis via variável CSS (`--grid-md`, `--grid-sm`) no cabeçalho e em cada
card, mantendo as larguras atuais por coluna; abaixo de `md` continuam só Produto · Saldo (se visível) · ações.
Chave de sessão `estoque.exibicao`.

## Views
Página única (sem abas): `useUrlViva` próprio da página, `useViewsDaTela({ tela: 'estoque', … })` com o padrão do F0
(favorita na entrada, "modificada", Salvar/Salvar como nova/Descartar). Barra: `AbasViews` acima da barra de filtros.

## Busca
Texto local com ressincronização pela URL viva (lição da F1): extrair do `aba-vendas-sku.tsx` um hook
`useTextoBusca(busca, urlViva, gravar)` e usar nas duas telas (sem duplicar a lógica).

## Fora
Sem mudança de dados, queries, RLS ou edge. Faceta de urgência da Reposição fica para a F6 (selo do card continua).

## Testes (RED antes)
1. `src/lib/__tests__/estoque-url.test.ts`: ler/escrever (padrões omitidos, inválidos somem, `q`/`view` preservados),
   predicado (situação OU, não é, fornecedor null), contagens excluindo a própria faceta, `nao-publicado` ignorado com
   canais `undefined`, `fiscal-pendente` ignorado sem módulo, chave canônica.
2. `src/pages/__tests__/Estoque-views.test.tsx` (página real, hooks de dados mockados): faceta → URL; reload mantém;
   `/estoque` puro abre a favorita; abrir view preserva `q`; Exibição oculta coluna no cabeçalho e no card; Limpar;
   canais em erro mantém `situacao=nao-publicado` na URL sem filtrar.
3. Testes existentes de Estoque/barra migrados.

## Entrega
`pnpm preflight` → Fable + Codex do diff → playwright (vite preview, 1440 e 390, SW e caches limpos; view de teste
apagada no fim) → docs (`TASKS.md`, `project-status.md`) → push → CI → ff na main → Vercel → limpeza.

## v2 — ajustes das revisões do plano (Fable e Codex: APROVADO COM AJUSTES)
1. **Valor indisponível** (`nao-publicado` com canais `undefined`; `fiscal-pendente` sem o módulo ou com `regimeOrg`
   ainda `undefined`): a página tira o valor da faceta **antes** do `casaFaceta` (faceta sem valores restantes = inativa;
   nunca `casa=false`). A mesma faceta efetiva alimenta lista, contagens, `filtrosAtivos`, "N de M" e o `FiltroFacetado`.
   A URL mantém o valor; alternar outra opção o preserva (merge dos ocultos no `onChange`); limpar a faceta ou "Limpar"
   apaga tudo. Contexto único `ctx = { canais, regimeOrg, fiscal }`.
2. **`FiltroFacetado`** ganha em `OpcaoFaceta` `semContagem?` (não mostra número) e `bloqueada?` (não marca de novo,
   desmarca sim). "Não publicado" com canais carregando/erro e "Fiscal pendente" com regime carregando: `semContagem` +
   `bloqueada`. Fiscal sem módulo: opção oculta. Publicados e Vendas SKU não mudam.
3. **Colunas reordenáveis:** cabeçalho, células do card e `gridTemplateColumns` saem da mesma lista `REGISTRO.visiveis`
   (map por id). `fixasInicio={['Produto']}`, `fixasFim={['Ações']}`. Abaixo de `md` só Saldo tem efeito (SKUs, Disponib.
   e Canais já são `hidden`) — documentado. Coluna "Situação" (pílula do saldo) passa a se chamar **"Disponibilidade"**
   para não colidir com a faceta "Situação".
4. **Limpar** apaga busca e facetas; mantém `ord`, `view` e Exibição (padrão F1). Barra (views + filtros) fica visível com
   lista filtrada vazia.
5. **Favorita em `/estoque` puro é comportamento novo** (Sidebar, Reposição "Abrir no Estoque", Viabilidade "já
   cadastrado" caem na favorita): resultado esperado, igual às outras telas do padrão.
6. Execução: hooks de URL/views acima dos early returns; `toast.error` dos canais sai (fica o aviso inline);
   `filtrarProdutos`/`FiltroEstoque` apagados (predicado + `ordenarProdutos`); "passa na busca" calculado uma vez por
   produto e lista/contagens memoizadas; `nao` em `PARAMS_DE_ESTADO`; `useTextoBusca(urlViva, searchParams, atualizarUrl)`
   → `[texto, setBusca]`, testes da F1 sem mudança.
7. Testes extras: `nao-publicado` + `nao=situacao` e `sem-estoque`+`nao-publicado` com canais `undefined`; canais
   carregando → prontos aplica sem mexer na URL; fiscal com regime carregando; valor oculto preservado ao alternar
   outra; `ord` na URL e na view; reordenar coluna reflete no cabeçalho e no card; Saldo oculto no mobile; chave
   canônica; "Salvar e próximo" do fiscal segue a lista filtrada; migrar `Estoque.test.tsx` e `produto-card.test.tsx`.

## v3 — ajustes da revisão do código (Fable e Codex: APROVADO COM AJUSTES)
- Valor oculto (fiscal sem módulo) sobrevive a qualquer edição da faceta, inclusive esvaziá-la ou trocar o operador;
  só o Limpar da página apaga. Limite aceito: "não é" de faceta só com ocultos não passa à 1ª opção visível marcada.
- Situação suspensa: rótulo "(suspenso)", sem número, marcada e removível; não conta em `filtrosAtivos` (Limpar some).
- `useTextoBusca({ urlViva, atualizarUrl }, searchParams)`; `estiloGridProduto` mora em `estoque-colunas.ts`.
- Testes: card com colunas reordenadas/ocultas (4 filhos, mesmo `--grid-md` do cabeçalho), ordenação e fila do Fiscal
  na página, canais em erro com produto publicado voltando à lista.
- Pré-existente, fora do escopo: no celular (390) os botões de ação do card ficam apertados na track de 5,5rem
  (template igual ao de antes da F2, medido: `178px 52px 88px`).
