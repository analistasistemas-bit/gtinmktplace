# F1 — Vendas SKU com filtro facetado, Exibição e views (ADR-0219)

Fatia MODERADA (só frontend, sem banco). Base pronta na F0: `faceta.ts`, `colunas.ts`, `views.ts`, `useUrlViva`,
`useExibicao`, `useViewsDaTela`, `FiltroFacetado`, `ExibicaoColunas`, `AbasViews`. Plano-mãe:
`2026-12-06-telas-views.md`. Tela: `src/components/faturamento/aba-vendas-sku.tsx` (aba `?aba=sku` de
`src/pages/Faturamento.tsx`) + `src/components/faturamento/ranking-sku.tsx`.

## Hoje
Família, Fornecedor e Origem são `Select` de um valor; busca, "Só sem custo", "Agrupar por família", base da ABC e
ordenação são `useState` (somem no reload e ao voltar do dossiê). Só o período está na URL
(`periodo`/`dias`/`de`/`ate`). Nenhum link externo traz esses filtros (não há link legado a converter).

## Revisões do plano
v1: Fable APROVADO COM AJUSTES (I1–I4), Codex REPROVADO (escritor pós-mutação fora da aba). v2: Codex REPROVADO
(guarda de montagem não cobre a escrita antes do desmonte; `state.voltou` perdido; período sem vendas). v3: Codex
REPROVADO (ida ao dossiê e "Ir para Vendas" fora do escritor; teste fraco). v4 abaixo; Codex esgotou as 3 rodadas,
a 4ª revisão é do Fable 5.2 (regra do projeto): APROVADO COM AJUSTES (I1–I4 abaixo, já incorporados).

## URL (tela `vendas-sku`)
| Estado | Parâmetro | Valores | Padrão (omitido) |
|---|---|---|---|
| Família (faceta) | `familia` repetido | nome cru da família (`nomeFamilia`); rótulo com `formatarNomeProduto` | — |
| Fornecedor (faceta) | `fornecedor` repetido | texto | — |
| Origem (faceta) | `origem` repetido | `nacional`, `importado` | — |
| "não é" | `nao=<faceta>` | `familia`/`fornecedor`/`origem` | — |
| Só sem custo | `semcusto=1` | `1` | desligado |
| Agrupar por família | `agrupar=1` | `1` | desligado |
| Base da ABC | `abc=bruto` | `lucro`, `bruto` | `lucro` |
| Ordenação | `ord=` | `lucro`, `lucroPorUnidade`, `bruto`, `unidades` | `lucro` |
| Busca | `q` | texto | — (fora da view: escrever na busca não marca "modificada") |

`PARAMS_DE_ESTADO = familia, fornecedor, origem, nao, semcusto, agrupar, abc, ord, view` (mesmo contrato do
Publicados: `view` na lista; `escreverEstadoSku` troca só os parâmetros de filtro e preserva `view`, como o
`aplicar` do Publicados). **Fora:** período (`periodo`, `dias`, `de`, `ate`), `aba`, `sub`, `q`. Abrir view troca os
parâmetros de estado e põe `view=<id>`; abrir a Padrão tira `view`; `q`, período, `aba` e `sub` ficam.
Valor inválido é ignorado na leitura (`lerFaceta` com `validos`; `abc`/`ord` fora da lista → padrão). Como no
Publicados, a favorita decide pela **presença** dos parâmetros (`semEstadoDeView`): um parâmetro inválido
presente também bloqueia a favorita (aceito, igual ao Publicados).
Toda escrita da aba (filtros, busca, período, base da ABC) passa por `atualizarUrl` (escritor único, `replace`).
Trocar a base da ABC grava `abc` e `ord` juntos numa escrita só (como `setBaseAbc` + `setOrdem` hoje).

## Facetas e contagem
`FiltroFacetado` para Família, Fornecedor, Origem (é / não é, multi). Um predicado só,
`casaLinhaSku(l, estado, q, exceto?)` em `src/lib/vendas-sku-url.ts`, usado pela tabela (`filtradas`) e pelas
contagens (`contagensSku(linhas, estado, q)`), sem `aliquotasErro` (nenhum filtro depende dele). "Só sem custo"
mantém o critério atual (`sem_custo` ou `parcial`). "Não é X": SKU com família/fornecedor `null` passa.
**Unidade da contagem: SKU (linha), também com "Agrupar por família"** (agrupar é visual; decisão do agente,
anotada no relatório). Opções = valores do período **∪ valores marcados na URL** (ausentes no período aparecem com
contagem 0, marcados, e desmarcam; não somem nem são descartados ao alternar outra opção).
"Só sem custo" continua botão-atalho (banner amarelo e botão escrevem `semcusto`). "Limpar" (botão e estado
vazio) limpa facetas, `semcusto` e busca; mantém `agrupar`, `abc`, `ord`, `view`, período e `aba`.

## Exibição
Registro `src/lib/vendas-sku-colunas.ts` via `criarRegistroColunas`: Lucro, Lucro/un., Markup, Margem s/ venda,
Faturamento, Unidades, Devolução, ABC, Tendência (ordem atual). `fixasInicio={['SKU']}` (o "Expandir" é só ícone).
**Padrão: todas visíveis, na ordem de hoje.** Sessão: `vendas-sku.exibicao`. Em `RankingSku`, um mapa
`id → { cabecalho, celula }` (sem listas paralelas): cabeçalho e células de SKU, família e filhos saem da mesma
lista ordenada de visíveis; `TOTAL_COLUNAS` vira derivado (vazio `colSpan = 2 + visíveis`, conta `1 + visíveis`).
Coluna da ordenação oculta: a ordenação continua; ABC oculta: a base continua no botão.

## Views
`useViewsDaTela({ tela: 'vendas-sku', … })` + `AbasViews` acima da barra; config = estado no formato da URL +
exibição; `chave` canônica = parâmetros de estado ordenados (sem `view`) + exibição normalizada.
**Escritor único da página (v3).** O `useUrlViva` sobe para o `Faturamento`: `setAba` e `setSub` passam a usar
`atualizarUrl` (não mais `setSearchParams(prev)` com snapshot velho), e a `AbaVendasSku` recebe
`{ searchParams, urlViva, navegar, atualizarUrl }` por prop (opcional; sem ela cria o próprio, para os testes).
Assim aba, filtros, período e views partem sempre da URL mais recente, em qualquer ordem de conclusão.
**Escrita atrasada nunca muda de rota (v4 + ajustes do Fable, na base: `useUrlViva`).** O hook guarda a rota da
tela (`pathname` do `useLocation` na renderização) e `navegar` não escreve se a rota efetiva já é outra. A rota
efetiva vem do history do próprio router, `useContext(UNSAFE_NavigationContext).navigator.location?.pathname`
(getter vivo no hash e no memory history: funciona no app e nos testes com `MemoryRouter`, sem parsear o hash).
Sem `location` no navigator (data router) a escrita passa. A checagem vem **antes** de mexer em `urlViva`, e
`navegar` devolve `boolean`; `aplicarConfig` só aplica as colunas (`setExibicao`) se a URL foi escrita (escrita
barrada não deixa colunas de view sem `view` na URL).
`// ponytail: compara só o pathname (mesma rota com outra query não é detectada); data router sem location libera.`
Cobre qualquer escrita atrasada de qualquer tela (ida ao dossiê por `LinkDossie`, sair pelo menu, Publicados).
**`useCanalAtivo` no escritor único:** aceita `atualizarUrl` opcional (efeito de montagem e `setCanal`); o
Faturamento e o Publicados passam o deles. Sem isso o `canal=` escrito com snapshot sobrescrevia a favorita.
"Ir para Vendas" do estado vazio deixa de ser `<Link to={{ search: '' }}>` e chama `onIrParaVendas` (o `setAba`
do Faturamento), passando pelo escritor compartilhado. Sem a prop (aba montada sozinha nos testes) cai em
`atualizarUrl` removendo `aba`; nunca volta ao `<Link>`.
Mudanças no hook genérico (as únicas na base da F0, com teste próprio; Publicados idêntico sem elas):
1. **`podeEscrever?: () => boolean`.** As escritas pós-mutação (`onSalvarComo` após `await`, conclusões de
   `onDuplicar` e `onApagar`) só acontecem se o hook está montado **e** `podeEscrever()` é verdadeiro. A aba
   SKU passa `() => urlViva.current.get('aba') === 'sku'` (lê a URL viva compartilhada, não a da renderização).
   Cobre as duas ordens: (a) `setAba('vendas')` já escreveu e a criação conclui antes do desmonte → nada é
   escrito, continua em Vendas; (b) a criação conclui antes e grava `view` → `setAba` parte da URL viva e
   mantém essa `view` na URL (inofensivo fora da aba; voltar a SKU a mostra ativa).
2. **`montagemDecidida?: MutableRefObject<boolean>` opcional.** O `Faturamento` cria o ref e passa à aba. A
   decisão de montagem (favorita ou colunas do link de view) acontece na 1ª entrada na aba SKU por montagem do
   Faturamento; ir a outra aba e voltar não decide de novo (a Exibição da sessão já vale).
**Volta do dossiê:** os links de volta de `SkuDossie` (breadcrumb "Vendas SKU" e "Voltar para Vendas por SKU")
levam `state={{ voltou: true }}`. O `Faturamento` captura a marca **na montagem** (`useRef(location.state?.voltou
=== true)`), então uma escrita posterior da URL (período, filtro) que perde o `state` não reabre a favorita; a aba
passa `bloqueiaFavorita: () => voltouRef.current`. Padrão + favorita → dossiê → voltar → continua Padrão.
Botão Voltar do navegador reabre a favorita como um reload (aceito, igual ao Publicados). O `HashRouter` guarda o
`state` em `history.state`: recarregar logo depois de voltar do dossiê também não abre a favorita (aceito).
**Período sem vendas:** hoje o retorno antecipado esconde a barra. Na v3, com `dados.linhas` vazio, a tela mostra
`AbasViews` e a barra de facetas acima do estado vazio: facetas marcadas aparecem com contagem 0 e desmarcam;
"Limpar" funciona.
`LinkDossie` já guarda `state.de = pathname + search` → filtros, `q`, `view` e `aba` voltam; o período volta o do
dossiê (`comPeriodo`).

## Testes (resultados esperados fixos)
Mock de `@/hooks/useViews` (como nos testes do Publicados) nos testes da aba.
1. `vendas-sku-url`: ida e volta; padrão omitido; inválido ignorado; `nao` só da faceta ativa; `q` fora do
   estado; `escreverEstadoSku` preserva `view`, período, `aba`. Ex.: estado {família A e B não é, abc bruto,
   ord bruto} sobre `aba=sku&dias=30` → `aba=sku&dias=30&familia=A&familia=B&nao=familia&abc=bruto&ord=bruto`.
2. `casaLinhaSku`/`contagensSku`: fixture de 4 SKUs (2 famílias, 1 sem fornecedor, 1 sem custo, 1 parcial):
   contagens esperadas por opção, exclui só a própria faceta, iguais com e sem agrupar, respeitam busca e Só sem
   custo; "não é" deixa passar `null`.
3. Aba: `?familia=X` sem X nos dados → X aparece marcado com 0 e desmarca; base da ABC grava `abc`+`ord`;
   Limpar mantém `agrupar/abc/ord/view`, período e `aba`; faceta com view aberta mantém `view` e marca
   "modificada"; trocar período mantém filtros; abrir view mantém `q`, período e `aba`; ocultar coluna →
   10 cabeçalhos, vazio `colSpan=10`, conta `colSpan=9`; reordenar move cabeçalho e valor juntos.
4. Hook: ref compartilhado → 2ª montagem não abre a favorita; sem ref → comportamento atual; escrita
   pós-mutação ignorada depois do desmonte e com `podeEscrever()` falso. Faturamento: criação pendente nas
   duas ordens. (a) `setAba('vendas')` e a criação resolvida **antes** do desmonte → URL exatamente
   `aba=vendas…` sem `view`, e nenhuma navegação além da troca de aba (contador de `setSearchParams`). (b)
   conclusão antes → `setAba` mantém a `view` gravada. `setSub` preserva parâmetros escritos pela aba.
   `useUrlViva`: rota efetiva diferente (`navigate('/faturamento/sku/X')` antes da escrita) → `navegar` devolve
   `false` e não chama `setSearchParams`; mesma rota → escreve; escrita barrada não muda a Exibição.
   `useCanalAtivo` com `atualizarUrl`: `canal=` não apaga a `view` da favorita escrita no mesmo ciclo. "Ir para Vendas" chama `onIrParaVendas`.
5. Dossiê: link leva filtros em `state.de`; no dossiê mudar para 90 dias e voltar → URL com `aba=sku`, facetas,
   `q`, `view` e `dias=90`, `state.voltou`; Padrão + favorita → voltar (breadcrumb e botão) → continua Padrão,
   inclusive trocando o período antes das views carregarem; período sem vendas com faceta salva → faceta
   visível, marcada, contagem 0, desmarca.
6. Migrar `aba-vendas-sku.test.tsx`/`aba-vendas-sku-erro.test.tsx` dos `Select` para `FiltroFacetado`.
7. `pnpm preflight`; validação visual (preview, 1440 e 390, SW e caches limpos, altura da barra h-7 × h-8);
   docs (TASKS, project-status, vault; plano-mãe: ref/escrita pós-mutação valem para F7/F8 e a F5 usa
   prefixo de parâmetros por estar na mesma rota) no mesmo commit.

## Fora
Banco (nada muda), Vendas pedido a pedido, Pós-venda e demais abas, período dentro da view.
