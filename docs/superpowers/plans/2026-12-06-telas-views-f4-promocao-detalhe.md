# F4 do ADR-0219 — Promoção Detalhe com filtro facetado, Exibição e views

Classificação: **CRÍTICA** (ação em massa sobre preço no ML: Aderir, Sair, Alterar preço). Só frontend; sem dado,
query, RLS ou edge novos. Base F0–F2: `useUrlViva`, `useViewsDaTela`, `useExibicao`, `useTextoBusca`, `faceta.ts`,
`colunas.ts`, `FiltroFacetado` (`semContagem`/`bloqueada`), `ExibicaoColunas`, `AbasViews`. Plano pai:
`2026-12-06-telas-views.md` (linha F4: "alvos de aderir/sair vêm da coleção maior; preservar a ação do clique; view
não guarda o PAI").

## Hoje (`src/pages/PromocaoDetalhe.tsx`, rota `/promocoes/:promocaoId`)
- `semaforo` (um valor, chips `ContagemSemaforo` + "Todos"), `visao` (Tabs Todos/Convidados/Participando), `pai`
  (Select, um código), `busca` — tudo `useState`, nada na URL. Trocar a aba zera semáforo e PAI e limpa a simulação.
- Seleção: `Map<ml_item_id, Marcacao{acao, status}>` da campanha inteira. A ação é gravada no clique (aba decide; no
  Todos, o status) e nunca muda ao trocar de aba. **Alvos** de Aderir/Sair/Alterar/Simular saem de `itensVisao` (todos
  os itens da campanha, não do filtro): marcado que sai da tela pela busca, semáforo ou aba **continua indo**. Só a
  troca de PAI limpa a seleção (revisão Grok). O preview (`PreviewOperacao`) congela `itens` no clique e lista cada um.
- Links legados: só `/promocoes/:id` puro (Promoções, Lista Participando). Nenhum com query.

## URL (tela `promocao-detalhe`)
| Param | Valor | Na view |
|---|---|---|
| `visao` | `convidados` / `participando` (padrão `todos` omitido) | sim |
| `semaforo` (+ `nao=semaforo`) | multi: `verde`, `amarelo`, `vermelho`, `indisponivel` | sim |
| `pai` (+ `nao=pai`) | multi, códigos PAI | **não** (específico da campanha) |
| `q` | busca | não |
| `view` | id | — |

- `PARAMS_DE_ESTADO = ['visao','semaforo','nao','view']`: abrir/descartar view troca só isso; `pai` e `q` ficam (como
  `q` na F1/F2). `nao` guarda as duas facetas, mas a view só grava `semaforo`; ao aplicar view, `nao=pai` atual
  é preservado (escrita monta `nao` a partir do estado inteiro: facetas da view + `pai` corrente).
- Valor inválido some na leitura. PAI na URL que não está na campanha aparece na faceta com 0 (padrão F1).
- Ordenação da tabela segue local (`DataTable`), fora da URL e da view, como hoje.
- Trocar de campanha: link puro, URL nova sem filtros → favorita (se houver) ou Padrão. Seleção, preview e simulação
  continuam zerados pelo efeito de `promocaoId`.
- **Mudança de comportamento:** trocar a aba **não** zera mais semáforo e PAI (faceta persiste, contagem recalcula);
  a simulação continua sendo limpa em qualquer troca de `visao`, venha da aba, da view ou do histórico (efeito sobre o
  valor, não só no `onValueChange`; achado 4 do Codex preservado).

## Filtros e contagem
- Predicado único `casaItemPromo(i, estado, q, mapaPais, exceto?)` em `src/lib/promocao-detalhe-url.ts`: visão (regra
  atual de `filtrarItens`) + semáforo (`casaFaceta`) + PAI (`casaFaceta` sobre `paiDoItem(...)?.codigo_pai`; item sem
  PAI: só passa em "não é") + busca (`filtrarPorBusca` vira predicado). `filtrarItens`/`filtrarPorPai` seguem para os
  outros usos ou somem se ficarem órfãos.
- Contagem por **anúncio (linha)**, com visão + busca + as outras facetas: Semáforo exceto semáforo; PAI exceto PAI.
  Os chips de semáforo continuam como atalho (contagem igual à da faceta): clicar num chip grava `semaforo=<v>` (é),
  "Todos" limpa a faceta; chip ativo = faceta exatamente {é, [v]}. A faceta "Semáforo" (FiltroFacetado) dá multi e
  "não é". O Select do PAI vira FiltroFacetado "Produto" (rótulo = nome, contagem por linha).
- Limpar: busca, semáforo e PAI; mantém `visao`, `view` e Exibição.

## Seleção × filtro (decisão crítica)
1. **Seleção sobrevive a qualquer mudança de filtro** (busca, semáforo, PAI, aba, view, voltar no histórico). É o
   desenho atual para aba e busca (fluxo "busque o produto, selecione, busque outro"); o PAI deixa de limpar para ficar
   uniforme. A ação gravada no clique nunca muda (Marcação intacta).
2. **Aviso explícito:** `BarraSelecao` ganha `foraDoFiltro` = marcados válidos que não estão em `linhas`; mostra
   "· N fora do filtro" e um botão **"Ver selecionados"** que limpa busca/semáforo/PAI (mantém a aba se todos os fora
   do filtro cabem nela; senão vai para Todos). O preview já lista item por item (confirmação explícita).
3. **Alvos** continuam da coleção maior (`itensVisao` com `marcacaoValida`) — IDs enviados = seleção, não o filtro.
4. **Confirmação pendente:** preview aberto + mudança do estado da URL (filtro, aba, view, `q` — ex.: voltar no
   histórico com o modal aberto) **fecha o preview** (cancela a confirmação; seleção fica). Efeito sobre a chave do
   estado lido da URL; o snapshot congelado nunca é enviado depois de o operador ver outra tela.
5. Selecionar todos segue marcando só `linhas` (filtro atual).

## Exibição
Colunas alternáveis da tabela (md+): Preço na promoção, ML banca, Líquido, Markup, Até quanto descer (todas visíveis
no padrão, ordem atual). Fixas: seleção, Semáforo e Anúncio no início; link do ML no fim (`fixasInicio={['Semáforo',
'Anúncio']}`, `fixasFim={['Mercado Livre']}`). Cartão mobile não muda (botão Exibição só em md+). Chave de sessão
`promocao-detalhe.exibicao`. `colunas` da DataTable montadas de `REGISTRO.visiveis` (map por id).

## Views
Página única: `useUrlViva` da página, `useViewsDaTela({ tela: 'promocao-detalhe', … })`, `AbasViews` acima dos
filtros, favorita em `/promocoes/:id` puro. View é da tela (vale para qualquer campanha): guarda visão, semáforo e
Exibição. Hooks acima do early return "Campanha não encontrada".

## Testes (RED antes)
1. `src/lib/__tests__/promocao-detalhe-url.test.ts`: ler/escrever (padrões omitidos, inválidos somem, `q`/`pai`/`view`
   preservados ao escrever estado), config da view sem `pai`, `nao=pai` preservado ao aplicar view, predicado (visão,
   semáforo multi/não é, PAI com item sem PAI, busca), contagens excluindo a própria faceta, chave canônica.
2. Página (`PromocaoDetalhe.test.tsx`, migrar os 27 existentes): faceta → URL; reload mantém; puro abre favorita;
   chip = faceta; Exibição oculta coluna; Limpar; trocar aba mantém semáforo e limpa simulação (também pela URL).
3. **IDs enviados (crítico):** marcar convidado (Aderir) e participante (Sair) em abas diferentes → aplicar view
   (visão/semáforo que esconde ambos) → mudar faceta PAI → voltar no histórico → barra mostra "2 fora do filtro" →
   Aderir abre preview com exatamente o convidado marcado e a ação do clique; confirmar envia esses IDs (`invoke`).
   Relâmpago com convite: marcado em Convidados segue Aderir depois de view com `visao=participando`.
4. Preview aberto + navegação do histórico fecha o preview sem enviar; seleção fica.
5. "Ver selecionados" limpa os filtros e mostra os marcados.

## Entrega
`pnpm preflight` → Fable + Codex do diff → playwright (vite preview, 1440 e 390, SW e caches limpos; view de teste
apagada no fim) → docs (`TASKS.md`, `project-status.md`) → push → CI → ff na main → Vercel → limpeza.

## v2 — ajustes da revisão do plano (Fable: APROVADO COM AJUSTES; Codex rodada 1: REPROVADO)
1. **`nao` do PAI em parâmetro próprio.** `paramsComView` apaga `nao` inteiro (está em `paramsDeEstado`). `DefFacetaUrl`
   ganha `paramNao?` (padrão `'nao'`); PAI usa `paramNao: 'naopai'` (`naopai=1`), fora de `paramsDeEstado` → sobrevive
   a abrir/descartar/duplicar view e à favorita. `normalizarConfig` relê `cfg.q` pelo leitor da tela (sem `pai`), então
   view gravada com `pai`/`nao=pai` vira só visão+semáforo. Teste na página: abrir view, Descartar, favorita na montagem.
2. **PAI falha fechado.** Com faceta PAI ativa e `usePaisPorItem` sem dado (carregando/erro): a tabela não lista
   linhas (aviso "Carregando vínculos dos produtos…"/erro), "Selecionar todos" desabilitado, faceta `bloqueada` e
   `semContagem`. Sem PAI ativo, nada muda.
3. **Sem "Ver selecionados".** A barra mostra, por ação, quantos marcados estão fora do filtro ("Aderir 3 · 1 fora do
   filtro"), em destaque (`text-warning`), sem botão novo.
4. **Inclusão explícita dos ocultos no preview.** `PreviewOperacao` ganha `foraDoFiltro?: ReadonlySet<string>`: essas
   linhas abrem **desmarcadas**, com selo "fora do filtro"; o operador marca uma a uma (ou "todos" no preview, ato
   explícito). Envio = linhas marcadas no preview (como hoje). Lista de Operações não passa o prop (sem mudança).
5. **Revalidação no envio.** `PreviewOperacao` ganha `validar?: () => string | null`, chamado em `executar()` antes do
   `invoke`; erro → toast, fecha, nada enviado. A página valida: (a) a chave do estado da URL **sem `view`**, lida de
   `urlViva.current`, igual à gravada no clique; (b) toda linha do preview ainda marcada na página com a mesma ação e
   `marcacaoValida` contra os itens atuais (sync). Além disso, efeito fecha o preview quando (a) ou (b) quebram.
   Chave sem `view` evita fechar por escrita assíncrona de view (Salvar como, limpeza de view apagada).
6. **Campanha remonta.** `key={promocaoId}` no elemento da rota (`App.tsx`): troca de campanha remonta a página
   (favorita decidida por campanha aberta; seleção, preview e simulação zeram sem efeito; preview nunca vê outra
   `promocaoId`). O efeito de reset por `promocaoId` sai.
7. **Simulação amarrada ao contexto.** `Simulacao` guarda `visao`; a página usa `simulacao` só se
   `simulacao.visao === visao` (derivado no render, sem janela com preço velho). Resposta que volta com `visao` da URL
   viva diferente da do pedido é descartada (além da `geracao`). "Limpar simulação" segue igual.
8. **Mudança aceita vs. revisão Grok:** trocar o PAI deixa de limpar a seleção; segurança passa a ser o aviso por ação +
   inclusão explícita no preview + revalidação. Registrar na emenda do ADR-0219 (seção F4).
9. **Testes extras (página, RED antes):** parametrizado Aderir/Sair/Alterar preço — `acao`, `promocao_id`, IDs e preços
   exatos no `invoke`, com marcado oculto (abre desmarcado; marcado no preview → enviado); Relâmpago com convite segue
   Aderir após view `visao=participando`; zero `invoke` quando a URL muda com preview aberto (Voltar/Avançar com
   entradas distintas no `MemoryRouter`, já que `useUrlViva` usa `replace`) e quando o sync derruba a marcação;
   simulação tardia descartada após view trocar `visao`; PAI "não é" com mapa carregando não lista nem seleciona;
   PAI inexistente na campanha + "não é"; "Selecionar todos" sob "não é" marca só `linhas`.

## v3 — rodada 2 do Codex (REPROVADO) · a rodada 3 vai junto com o diff
1. **Formato do "não é" do PAI:** `naopai=pai` (o `paramNao` recebe o nome da faceta, como `nao=semaforo`). Corrige o
   texto da v2 (`naopai=1`). `nao=pai` não nega o PAI.
2. **Snapshot com impressão digital.** Ao abrir o preview a página grava `{ chaveUrl, acao, itens: Map<id, digital> }`,
   digital = `status|pior_semaforo|preco_avaliado|preco_min|preco_max|convite_aberto` + preço simulado usado.
   `validar()` (no `executar`, antes do `invoke`) recusa se: localização **efetiva** do router (`navigator.location`,
   como o `useUrlViva`) ≠ `chaveUrl` (sem `view`); algum item enviado não está mais marcado com a ação esperada
   (`alterar_preco` → marcação `sair`) ou perdeu `marcacaoValida`; a digital mudou no sync. O efeito fecha o preview
   nos mesmos casos. O servidor continua revalidando (fora do escopo).
3. **Simulação:** efeito sobre `visao` (qualquer origem) faz `geracao++` e `setSimulacao(null)` — A→B→A não ressuscita;
   no render, `simulacao.visao !== visao` já ignora (sem janela). `simulados` do preview = só ids cuja simulação vale
   (mesmo status do item atual), igual ao que a tabela mostra.
4. **Remontagem por campanha:** `App.tsx` usa um wrapper de rota que lê `useParams` e renderiza
   `<PromocaoDetalhe key={promocaoId} />`.
5. **PAI indisponível:** com PAI ativo e mapa sem dado, a tabela não lista; marcados antigos ficam fora do filtro e no
   preview abrem desmarcados (a inclusão continua explícita).
6. **Testes extras:** executar com URL efetiva já mudada (antes do render) → zero criação; sync que muda só o preço com
   preview aberto → zero criação; refetch que esconde uma linha marcada com a mesma URL → no preview ela abre
   desmarcada; A→B→A sem simulação; contar `criar operação` separado das leituras (simular) do preview.
