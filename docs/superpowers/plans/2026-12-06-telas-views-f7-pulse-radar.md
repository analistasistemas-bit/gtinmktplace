# F7 do ADR-0219 — Pulse › Radar: filtro facetado, Exibição e views

Plano mestre: `docs/superpowers/plans/2026-12-06-telas-views.md` (linha F7: "setters atuais trocam a query inteira
(inclusive aba): passar por `navegar`; `?tab=` fora do estado"). Padrão: F2 (Estoque), F4 (Promoção Detalhe, DataTable),
F6 (Reposição: cards como atalho). Classificação: MODERADA (UI + URL; sem backend; `telas_views` aceita `pulse-radar`).

## Hoje (`src/pages/Pulse.tsx`, `src/lib/pulse-filtros.ts`, `src/components/pulse/tabela-radar.tsx`)
- `filtros` em `useState` (`busca`, `status: todos|ativo|pausado`, `foco: mais_caro|menor_preco|sem_vinculo|null`):
  somem ao recarregar ou trocar de aba (o Tabs desmonta? não — TabsContent do Radix desmonta, mas o estado é da
  página, que fica montada; recarregar perde).
- URL: só `?tab=sonar|alertas` (Radar = sem `tab`). Trocar de aba faz `setSearchParams(v === 'radar' ? {} : {tab})`
  (apaga tudo); `tab` inválido → `setSearchParams({})`; "Ver no Radar" dos Alertas → `setSearchParams({})` + foco
  `mais_caro` (mantém busca e status). Sonar e Alertas não leem a URL.
- Cards: "No radar" limpa tudo (`ativo` = sem filtro); os 3 de foco são interruptores (um foco por vez), contados
  sobre a lista inteira (`contarPulse(produtos)`), pela mesma regra que filtra (`casaFoco`).
- `casaStatus`: `ativo` = `anuncio_status === 'active'`; `pausado` = qualquer outro não nulo; nulo (não lido) fica fora
  dos dois. Busca: título, GTIN, código pai (`normalizarParaBusca`).
- Tabela: `DataTable` com 9 colunas (`produto`, `meu`, `menor`, `tendencia`, `posicao`, `sobra`, `ofertas`,
  `disputa`, `acoes`), ordenação interna (padrão `posicao desc`).

## Decisões
1. **Facetas (URL, `faceta.ts`, "não é" em `nao`):**
   - `situacao` (multi): `ativo`, `pausado`, `nao_lida` (fecha o domínio: hoje o não lido só aparece em "Todos";
     com faceta, "não é Ativo" = pausado + não lido, coerente). Rótulos: "Ativo", "Pausado", "Situação não lida".
   - `foco` (multi): `mais_caro`, `menor_preco`, `sem_vinculo` — regra `casaFoco` intacta; família sem comparação não
     casa posição (como hoje). "é A, B" = qualquer; "não é" = nenhum.
2. **Cards = atalhos** (como F6): card de foco ativo ⇔ faceta Foco = esse valor positivo isolado; clicar no ativo
   desliga, nos demais vira só aquele valor (Situação e busca ficam, como hoje). "No radar" = Limpar (apaga facetas e
   busca; `view`/`tab` ficam) e fica ativo sem filtro nenhum. Contagens dos cards seguem sobre a lista inteira
   (como hoje); a contagem da faceta (no menu) segue o padrão: todos os filtros menos a própria faceta.
3. **Busca** `q` na URL (`useTextoBusca`), fora da view (padrão F2).
4. **Abas:** `tab` fora do estado da view. Trocar de aba mexe só em `tab` (`atualizarUrl`, sem apagar filtros); `tab`
   inválido apaga só `tab`; "Ver no Radar" apaga só `tab` e põe Foco = só `mais_caro` (mantém Situação e busca).
   `useViewsDaTela` na página com `podeEscrever = () => urlViva.get('tab') === null` (Sonar e Alertas dividem a rota;
   a escrita automática — limpeza de id e favorita — só no Radar) e `montagemDecidida` da página (padrão F1/F5).
   `AbasViews`, facetas e Exibição só na aba Radar.
5. **Exibição:** registro `pulse-radar-colunas.ts` com `meu`, `menor`, `tendencia`, `posicao`, `sobra`, `ofertas`,
   `disputa` (Produto fixo no início, Ações fixo no fim); `TabelaRadar` recebe as colunas visíveis na ordem
   (padrão F4: `visiveis(...).map(id => colunas[id])`). Ordenação continua interna; ordenar por coluna oculta fica
   sem efeito (o `DataTable` já ignora `sort.key` sem coluna). Chave `pulse-radar.exibicao`.
6. **Views:** `tela = 'pulse-radar'`; estado = `situacao`, `foco`, `nao`, `view` + exibição. Fora: `q`, `tab`.
7. **Limpar** (botão da barra e "No radar"): apaga `situacao`, `foco`, `nao`, `q`; mantém `view` e `tab`.
8. Lib nova `src/lib/pulse-radar-url.ts` (estado na URL, recorte com contagens, config de view). `pulse-filtros.ts`
   mantém `casaFoco`/`casaBusca`/`contarPulse`; `filtrarProdutos`/`FiltrosPulse`/`StatusAnuncio`/`FILTROS_VAZIOS`/
   `temFiltroAtivo` saem se ficarem sem uso (testes migram).

## Testes (TDD, red primeiro)
- lib: ler/escrever (prefixo nenhum; `tab`/`q` intocados), valores inválidos somem, `nao_lida`, foco multi e "não é",
  contagens sem a própria faceta, config de view (normalizar lixo, chave canônica), regressão de `casaFoco`.
- página: filtros e busca na URL sobrevivem a recarregar; trocar para Sonar e voltar mantém o recorte; `tab` inválido
  só some o `tab`; "Ver no Radar" põe Foco = mais caro e mantém Situação/busca; card alterna e `ativo`; "No radar"
  limpa; Exibição esconde coluna; views (aplicar, Padrão, favorita não abre fora do Radar/abre ao voltar se ainda
  não decidida — decidir pelo padrão F5).
- migrar `pulse-filtros.test.ts` e `Pulse.test.tsx` no que mudar.

## Fora
Sonar e Alertas, ordenação na URL/view, mudança de regra de foco/posição.

## v2 — ajustes das revisões do plano (Fable r1 e Codex r1: APROVADO COM AJUSTES)
1. **Aba única regra:** `abaDe(sp)` = `sonar|alertas`, senão `radar` (como `Faturamento.tsx`). A limpeza apaga qualquer
   `tab` que não seja `sonar|alertas` (inclusive `?tab=radar`). `podeEscrever = () => abaDe(urlViva.current) === 'radar'`.
2. **`AbaRadar` dentro do `TabsContent`** (padrão F5): recebe a URL viva da página e o ref `montagemDecidida`; hook de
   views, Exibição, facetas e busca vivem nela. Assim: favorita decide 1x por entrada na página, `view` apagada é
   limpa ao voltar ao Radar, mutação pendente (duplicar/salvar como) não escreve depois que a aba desmontou, e quem
   não tem o módulo não busca views. Página guarda queries (KPIs do topo também as usam) e passa por props.
3. **Foco de posição aguardando ofertas:** com Foco contendo `mais_caro`/`menor_preco` (é ou não é) e o resumo de
   ofertas ainda carregando, a lista mostra o carregando, nunca o vazio nem "todos". `sem_vinculo` sozinho filtra já.
   Resumo com erro: regra de hoje (sem comparação não casa posição).
4. **Exibição:** as 7 colunas configuráveis. Base de ordem fixa: a `TabelaRadar` pré-ordena por posição desc (nulos
   no fim) antes do `DataTable`, então esconder "Sua posição" não perde a fila. Botão "Reprecificar" só aparece com
   "Sobra hoje" visível (invariante ADR-0119 Errata 12). Colunas `hidden md:`/`xl:` seguem escondidas abaixo do
   breakpoint (Exibição manda no desktop; documentado).
5. **Barra de filtros** (busca, facetas, Limpar, Exibição) e `AbasViews` sempre com `lista.length > 0` (sai o `> 3`:
   filtro vindo de link/view com poucos itens precisa ser editável).
6. **"Ver no Radar":** uma escrita só: apaga `tab`, Foco = `[mais_caro]` positivo (tira `foco` do `nao`); Situação
   e busca ficam.
7. **`pulse-filtros.ts` reescrito no lugar** (é a lib do Radar): `FiltrosPulse = { busca, situacao, foco }` com
   `FiltroValores`; `filtrarProdutos` + `recorteRadar` (lista + contagens por faceta sem a própria); `contarPulse`
   intacto (cards = lista inteira; comentário "card de 12 → 12 linhas" ajustado: vale sem outro filtro). URL e views em
   `src/lib/pulse-radar-url.ts`; colunas em `src/lib/pulse-radar-colunas.ts`.
8. **"Não é" não particiona:** "não é Mais caro" inclui empatado e sem comparação; "não é Ativo" inclui não lida.
   Coerente com `casaFaceta`; teste explícito + linha na emenda do ADR.
9. **Risco aceito (menor):** `?foco=lixo` (valor inválido montado à mão) ainda conta como estado na decisão da
   favorita → ela não abre nesse link. Benigno.
10. **Docs:** emenda F7 no ADR-0219, `TASKS.md`, `project-status.md`.

Testes extras: `?tab=radar`/`?tab=xyz` com favorita; Alertas → Radar abre favorita; trocar aba preserva `view`/`q`/
`nao`; facetas/AbasViews não aparecem em Sonar/Alertas; Foco na URL com resumo pendente (é e não é); Sobra oculta
some o Reprecificar; posição oculta mantém a ordem; lista com 2 itens + filtro na URL mostra a barra; "Ver no Radar"
partindo de Foco negado; `Pulse.test.tsx` ganha mock de `useViews` e `initialEntries`.

## Implementação
- Red checks (guarda quebrada → teste vermelho): aguardando ofertas, Reprecificar sem Sobra, fila base, limpeza de
  `tab=radar`, "Ver no Radar", card exato, barra sempre. `podeEscrever` fica como defesa (padrão F5): a aba desmonta
  fora do Radar e o `montado` do hook já barra a escrita, então não há janela observável para teste.

## Revisões do diff
- Fable: APROVADO COM AJUSTES (5 menores, corrigidos em d24b4495).
- Codex r1 (a 1ª tentativa parou no limite de uso, sem veredito; refeita): APROVADO COM AJUSTES. Corrigidos: resumo
  de ofertas pendente inclui consulta pausada (offline), não só `isLoading`; testes de contagem reforçados.
- Fora, de propósito (compartilhados por todas as telas F1–F7, anteriores à F7, viram pendência própria):
  favorita abrindo por cima de uma edição de Exibição feita enquanto as views carregam (`useViewsDaTela`); dois
  cliques no mesmo `FiltroFacetado` antes do re-render (o componente calcula a partir do conjunto renderizado); o
  texto do diálogo de nova view cita "ordenação" (`abas-views.tsx`).
- Codex r2: APROVADO COM AJUSTES (1 baixo: teste do caso offline, onde `isPending` e `isLoading` divergem — adicionado, com red check).
