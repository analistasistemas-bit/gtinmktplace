# F5 — Faturamento › Vendas: filtro facetado, Exibição e views (ADR-0219)

**Classificação:** MODERADA (só frontend; sem ação em massa, sem seleção, sem escrita no ML). Revisão Fable + Codex
no plano e no diff (regra do Diego para o projeto).

## Estado de hoje (`src/components/faturamento/aba-vendas.tsx`)
- Período, origem (Todos/PubliAI/Fora), busca e filtro de envio vivem em `useState`; nada na URL.
- Origem filtra **no servidor** (`useVendas(janela, origem)` → `is_publiai` por order, antes do agrupamento em pedido/pack).
- Filtro de envio = clique num rótulo do card "Pedidos por status de envio" (um valor, toggle).
- KPIs e o card de envio usam todos os pedidos da origem (ignoram busca e envio); o export leva a lista filtrada + esses KPIs.
- Ordenação em `useSessionState`. A aba divide a rota `/faturamento` com a Vendas SKU (F1), que já usa
  `familia, fornecedor, origem, nao, semcusto, agrupar, abc, ord, view, q` e `periodo/dias/de/ate`.

## Decisões
1. **Prefixo `v` nos parâmetros da aba** (mesma rota da SKU): `vorigem`, `venvio`, `vnao` (o "não é" das duas
   facetas, `paramNao` da F4), `vq` (busca), `vview` (view). `PARAMS_DE_ESTADO_VENDAS = ['vorigem','venvio','vnao','vview']`.
   Abrir view de uma aba não toca nos parâmetros da outra.
2. **Infra genérica** (mínimo para o prefixo):
   - `paramsComView(..., paramView = 'view')` e `useViewsDaTela({ paramView })` (default `'view'`): o `view` hoje é fixo e
     `paramsComView` apaga `view` sempre — abrir uma view da Vendas fecharia a view da SKU.
   - `useTextoBusca(url, sp, param = 'q')`.
3. **Origem vira faceta no cliente** com contagem: `useVendas(janela, 'todos')` (mesma chave de cache do Dashboard/SKU)
   e o filtro é aplicado **por order, antes do agrupamento** (igual ao servidor hoje: pack misto mostra só as orders
   da origem). Opções PubliAI/Fora, multi, é/não é. Contagem de cada valor = pedidos do agrupamento só com esse
   valor que passam pelos outros filtros (2 agrupamentos extras, memoizados).
4. **Status de envio vira faceta** (valor = rótulo de `labelStatusEnvio`, como o filtro de hoje), multi, é/não é,
   contagem com os outros filtros. Opções = rótulos do período ∪ os da URL (valor fora do período aparece com 0).
   O card continua como **atalho**: clique = só esse status (é); clicar de novo no único ativo limpa. Números do card = contagem da faceta.
5. **Escopo:** substituído pela v2 item 2 (tabela, KPIs e relatório = recorte final; card de envio ignora o próprio Envio).
6. **Exibição**: fixas Expandir, Data, Comprador; configuráveis Produtos, Un., Valor, Líquido, Markup, Pagamento,
   Envio, Origem (todas visíveis por padrão; chave de sessão `faturamento-vendas.exibicao`). A linha de detalhe usa
   `colSpan` = colunas visíveis. Export segue a lista (colunas do export não mudam).
7. **Views** `tela = 'faturamento-vendas'`: guardam origem, envio e Exibição. Busca (`vq`), período, ordenação e
   `aba` ficam fora. Página passa `url` (escritor único), `montagemDecidida` própria da aba e
   `podeEscrever = aba ativa é Vendas` (sem `aba`, `aba=vendas` ou valor inválido).
8. **Fora do escopo (sem mudança):** período continua em estado local (não vai para a URL nesta fatia); ordenação
   em sessão; detecção de "Novo" passa a usar o agrupamento **sem** filtro de origem (senão tirar o filtro marcaria pedidos antigos como novos).
9. **Sync** continua com a janela da tela; `refetch` lê `'todos'`.

## Resultados esperados (testes)
- Lib `vendas-url`: ler/escrever (`vnao` com nome da faceta, valores inválidos de origem somem), predicado por order e
  por pedido, contagens, `configDo`/`normalizar`/`chave` (conjunto, ordem).
- `paramsComView` com `paramView`: abre view Vendas sem tirar `view`/`origem`/`nao` da SKU e vice-versa.
- Aba: faceta → URL `vorigem`/`venvio`/`vnao`; card de envio = atalho; KPI Pedidos e export seguem filtro + busca;
  pack misto com "PubliAI" mostra só as orders PubliAI; Exibição oculta coluna e o `colSpan` acompanha;
  view salva/abre/descarta mantém `vq`, período e os parâmetros da SKU; favorita abre ao entrar na aba sem estado.
- Testes existentes da SKU (views, prefixo `view`) seguem verdes.

## Ordem
TDD (lib → hooks → aba → página) → `pnpm preflight` → revisão Fable + Codex do diff → playwright (1440/1024/390,
dados injetados, view de teste apagada) → docs (TASKS, project-status, emenda F5 no ADR-0219) → push → CI → ff main.

## v2 — revisões do plano (Fable: aprovado com ajustes; Codex r1: reprovado)
1. **`paramView` no ciclo inteiro da view** (bloqueante Codex / Fable 2): `useViewsDaTela` lê `viewId`, `marcarView`,
   limpeza de id inexistente, montagem (`idUrl`), `semView` e conclusão do Apagar — todos com `paramView`; `paramsComView`
   e `semEstadoDeView` idem. A limpeza só tira o id se ele ainda está na URL viva. Teste com `view=<sku>&vview=<vendas>`:
   montagem, abrir, descartar, apagar, Salvar como e conclusão após trocar de aba mantêm o `view` da SKU, `q` e `vq`.
2. **Contratos de escopo** (bloqueante Codex / Fable 3-4): tabela, KPIs e relatório = **recorte final** (origem por
   order + envio + busca). KPI Pedidos continua contando só faturáveis. Com filtro ativo, a faixa de KPIs mostra
   "Recorte filtrado: N de M pedidos". Card de envio e contagens da faceta Envio = origem + busca, **ignorando** o
   próprio Envio (atalho continua útil). Contagem de Origem = envio + busca, ignorando a Origem. Aceite com pack misto
   (frete compartilhado, status diferentes): com "PubliAI", status do 1º membro retido, busca só pelos itens retidos,
   líquido e markup iguais ao agrupamento das orders PubliAI (equivalente ao filtro do servidor de hoje).
3. **Export** (Fable 4-5): `VendasArgs` recebe `filtros: { origem, envio }` (`FiltroValores | null`) e `busca`; linhas
   de filtro com `textoFaceta`, omitidas quando inativas. `porStatusEnvio` do relatório = recorte final (comentário ajustado).
4. **Selos** (Fable 1 / Codex 5): Kit, Devolução e Novo vão para a célula Comprador (fixa); Origem mostra só PubliAI/Fora.
   Cabeçalho, células e `colSpan` saem da mesma lista ordenada de visíveis (`REGISTRO.visiveis`); teste de reordenar,
   restaurar e view com ordem própria. Ordenação por coluna oculta: o sort é ignorado enquanto a coluna está oculta.
5. **Aba ativa** (Fable 6 / Codex 1): `abaDe(sp)` extraída na página (mesma regra do legado → Pós-venda); `podeEscrever`
   das duas abas usa ela.
6. **Volta do dossiê** (Codex 3): link de SKU do detalhe do pedido manda `state.de = pathname + search` (contrato da F1);
   `bloqueiaFavorita = voltou` passa para as duas abas. Teste: voltar do dossiê na Padrão não abre a favorita.
7. **"Novo"** (Codex 4 / Fable 7): chaves `String(pack_id ?? order_id)` das vendas brutas (sem filtro de origem); referência
   zerada quando muda a janela; a primeira carga (inclusive vazia) vira referência; expiração por timers guardados em ref
   (limpos só no unmount), independente do reagrupamento. Testes: troca de período não marca tudo como Novo; primeira venda
   após carga vazia vira Novo; mudar faceta não marca nada. Premissa de cache corrigida: `'todos'` só compartilha com
   quem usa a mesma janela/canal/org (Dashboard no mesmo período; a SKU usa janela estendida).
8. **Limpar** (Fable 11): limpa `vorigem`, `venvio`, `vnao`, `vq`; `vview`, período e sort ficam.
9. Fixados em teste: pack misto conta nas duas opções de Origem; "não é PubliAI" = Fora; rótulos de envio usados como valor.

## v3 — Codex r2 (reprovado)
1. **Volta do dossiê (bloqueante):** o item 6 da v2 sai. Mandar `state.de` da aba Vendas faria o dossiê gravar o período
   dele (`comPeriodo`) na URL compartilhada com a SKU. O link de SKU do detalhe do pedido fica como hoje (volta para
   `?aba=sku`): a aba Vendas nunca preservou estado ao ir ao dossiê, então não há regressão; contrato do dossiê intocado.
   `bloqueiaFavorita` continua só na SKU.
2. **Opções da faceta Envio** = união dos rótulos dos agrupamentos geral, só PubliAI e só Fora (o status do pack é o da
   1ª order retida) + valores da URL. Teste: pack PubliAI «Enviado» + Fora «Entregue» → «Entregue» selecionável.
3. **"N de M pedidos":** N = linhas da tabela (recorte final), M = pedidos do período sem filtro. KPI Pedidos segue
   contando só faturáveis.
