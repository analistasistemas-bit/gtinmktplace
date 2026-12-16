# API de agentes — leitura de estoque: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** quatro ferramentas MCP de leitura de estoque (`publiai_estoque_produto`, `publiai_estoque_acabando`, `publiai_reposicao`, `publiai_estoque_valor`) atrás da permissão `estoque_leitura`.

**Architecture:** mesmo padrão das Emendas 7 e 8: núcleo puro em `_shared/agentes/*.ts`, leitura do banco com `org_id` explícito em arquivo `*-io.ts` (service role, sem `current_org_id()`), registro em `FERRAMENTAS` de `mcp.ts`, ligação em `agentes/index.ts`. Paridade com as telas por testes que importam as funções puras do front (padrão de `monthly-report-paridade.test.ts`). Nenhuma chamada ao Mercado Livre.

**Tech Stack:** Deno edge functions (Supabase), TypeScript, Postgres, vitest (`pnpm test`), React (tela de chaves).

**Spec:** `docs/superpowers/specs/2026-12-16-api-agentes-estoque-design.md` + Emenda 9 de `docs/decisions/0210-acesso-de-agentes-mcp.md`.

## Global Constraints

- Permissão nova: `estoque_leitura` (o nome `estoque` fica reservado à ADR-0225). Fora de `PERMISSOES_PADRAO`; entra em `FINANCEIRAS` (revalida o criador admin ativo a cada requisição).
- Custo só de `variacoes.custo`. Nunca `familias.custo_centavos`. Custo nulo nunca vira 0.
- Toda leitura e todo join filtram `org_id` da conexão; teste por consulta, como em `deps-banco.test.ts`.
- Zero chamadas ao Mercado Livre e ao Apify.
- Prazo: 45 s por chamada (`PRAZO_ESTOQUE_MS = 45_000`); estourou → `{ estado: 'indisponivel' }`, nunca parcial.
- Janela de vendas: 30 dias até agora, dias em BRT. Faturável = `paid, partially_refunded, refunded` (`STATUS_FATURAVEL` de `_shared/platform-admin/sales-summary.ts`).
- Cobertura: `coberturaDias` de `src/lib/vendas-sku.ts`; corte `coberturaMinDias` = 15.
- Full: a logística não fica no banco (ADR-0223 lê do ML a cada fluxo), então nenhuma ferramenta marca SKU como Full. Toda resposta traz `saldo_origem: 'casa'` e as instructions dizem que o saldo no CD do Full não está incluído (ADR-0224).
- Reposição nunca devolve CNPJ, código de fornecedor (`cprod`) nem autoria.
- Toda descrição de ferramenta termina com o aviso de dado não confiável já usado em `mcp.ts`.
- Mensagens ao usuário em pt-BR.
- Migrations só com `supabase migration new` + `supabase db push`; `npm run db:check` antes.

## Review Focus

1. **SKU em mais de um produto (pais distintos):** `estoque_produto` devolve candidatos; listas excluem o SKU e somam em `excluidos.sku_ambiguo`, nunca contam em dobro. Teste na Task 3 e na Task 5.
2. **Saldo negativo:** aparece bruto com `anomalia: 'saldo_negativo'` em `estoque_produto`; em `acabando` vale 0 dias se houver giro; fora do valor. Testes nas Tasks 3, 4 e 5.
3. **Vazamento entre organizações:** cada consulta nova de `estoque-io.ts` recebe `org_id` e o teste confere o `.eq('org_id', orgId)` (ou filtro equivalente no join). Teste na Task 2.
4. **Cursor adulterado ou de outra ferramenta:** cursor inválido → `argumento_invalido`, nunca página da org errada nem exceção. Teste nas Tasks 4 e 6.
5. **Org sem módulo `reposicao` ou sem configuração:** `modulo_desligado` / `sem_configuracao`, sem chamar `calcularReposicao`. Teste na Task 6.

---

### Task 1: Permissão `estoque_leitura` (banco, edge e tela)

**Files:**
- Create: migration via `supabase migration new agente_permissao_estoque_leitura`
- Modify: `supabase/functions/_shared/agentes/credencial.ts:28-41`
- Modify: `src/components/configuracoes/secao-agentes.tsx:39-41,66-67`, `src/hooks/useAgenteConexoes.ts` (tipo `PermissaoAgente`)
- Test: `supabase/functions/_shared/agentes/__tests__/credencial.test.ts`, `conexoes.test.ts`

**Interfaces:**
- Produces: `Permissao` inclui `'estoque_leitura'`; `PERMISSOES` com 6 valores; `FINANCEIRAS` inclui `'estoque_leitura'`.

- [ ] **Step 1: testes que falham** — em `credencial.test.ts`: `permissoesDaLinha(['estoque_leitura'])` → `['estoque_leitura']`; `PERMISSOES_PADRAO` não contém `'estoque_leitura'`; `permissoesEfetivas(['estoque_leitura','margens'], async () => false)` → `['margens']`. Em `conexoes.test.ts`: criar sem `permissoes` não marca `estoque_leitura`; criar com `['estoque_leitura']` aceita.
- [ ] **Step 2:** `pnpm test -- supabase/functions/_shared/agentes/__tests__/credencial.test.ts supabase/functions/_shared/agentes/__tests__/conexoes.test.ts` → FAIL.
- [ ] **Step 3:** implementar em `credencial.ts`. Migration: `drop constraint agente_conexoes_permissoes_check` + `add constraint ... check (permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco,estoque_leitura}'::text[] and cardinality(permissoes) >= 1)`.
- [ ] **Step 4:** tela: `ROTULO_PERMISSAO.estoque_leitura = 'Estoque'`, checkbox com rótulo `Estoque (saldo, o que comprar e valor parado)`, desmarcado por padrão; comentário da linha 41 inclui `estoque_leitura`.
- [ ] **Step 5:** `pnpm test -- <os dois arquivos>` → PASS; `npm run db:check` → OK; `pnpm build` → OK.
- [ ] **Step 6:** commit `feat(agentes): permissão estoque_leitura (Emenda 9)`.

### Task 2: Leitura do banco e prazo (`estoque-io.ts`)

**Files:**
- Create: `supabase/functions/_shared/agentes/estoque-io.ts`
- Test: `supabase/functions/_shared/agentes/__tests__/estoque-io.test.ts`

**Interfaces:**
- Produces:
  - `type LinhaSaldo = { codigo: string; codigoPai: string; nome: string | null; cor: string | null; tamanho: string | null; saldo: number | null; custo: number | null; tipo: 'simples' | 'kit_vinculado' | 'kit_variacao'; base: string | null; multiplicador: number | null; mlbs: string[] }`
  - `lerSaldos(admin: SupabaseClient, orgId: string): Promise<LinhaSaldo[]>` — família canônica por `codigo_pai`, `criado_em desc` (mesma de `produtos_estoque_resumo`, `20261019190219_adr187_ncm_oficial.sql:10587-10613`); kit vinculado com `base` e `multiplicador`; kit com variação a partir de `kit_variacao_skus` (cada combinação é um SKU). `mlbs` de `anuncios_externos`/`variacoes_externas`.
  - `lerUltimaVenda(admin, orgId): Promise<Map<string, string>>` — `max(date_closed)` faturável por código (regra de `vendas_sku_catalogo`, `20260927045118_vendas_sku_dossie.sql:122-129`).
  - `lerUnidades30(admin, orgId, agora: Date): Promise<Map<string, number>>` — via `lerVendasJanela` (`_shared/platform-admin/metrics-repository.ts:765`), só faturáveis.
  - `PRAZO_ESTOQUE_MS = 45_000`; `comPrazo<T>(p: Promise<T>, ateMs: number): Promise<T | { estado: 'indisponivel' }>`.

- [ ] **Step 1: testes que falham** — com o fake de banco de `deps-banco.test.ts`: cada função chama `.eq('org_id', ORG)` em toda tabela lida (uma asserção por tabela); `lerSaldos` com duas famílias do mesmo `codigo_pai` devolve só a mais nova; mesmo SKU em dois `codigo_pai` devolve as duas linhas (a ambiguidade é tratada nas tasks seguintes); `comPrazo(new Promise(() => {}), Date.now() + 10)` → `{ estado: 'indisponivel' }`.
- [ ] **Step 2:** `pnpm test -- supabase/functions/_shared/agentes/__tests__/estoque-io.test.ts` → FAIL.
- [ ] **Step 3:** implementar. Paginar leituras grandes com `lerTodasPaginas` (`_shared/ads/campanhas.ts`).
- [ ] **Step 4:** testes → PASS.
- [ ] **Step 5:** commit `feat(agentes): leitura de saldo por org para estoque (Emenda 9)`.

### Task 3: `publiai_estoque_produto`

**Files:**
- Create: `supabase/functions/_shared/agentes/estoque.ts` (núcleo puro das quatro ferramentas; cresce nas Tasks 4–5)
- Modify: `supabase/functions/_shared/agentes/mcp.ts` (`Ferramentas`, `FERRAMENTAS`), `supabase/functions/agentes/index.ts`
- Test: `__tests__/estoque.test.ts`, `__tests__/mcp.test.ts`

**Interfaces:**
- Consumes: `LinhaSaldo`, `lerSaldos`, `comPrazo` (Task 2); resolução de texto de `busca.ts` e de MLB de `alvo.ts`.
- Produces: `Ferramentas.estoqueProduto(identificador: string): Promise<unknown>`; `estoqueProduto(identificador: string, linhas: LinhaSaldo[]): RespostaProduto` com estados `ok | candidatos | nao_encontrado`.

- [ ] **Step 1: testes que falham** (`estoque.test.ts`): SKU exato → `estado: 'ok'`, uma linha com `codigo, codigo_pai, cor, tamanho, saldo, mlbs`; texto com 2 produtos → `estado: 'candidatos'`; SKU em dois `codigo_pai` → `candidatos`; saldo `-3` → `saldo: -3, anomalia: 'saldo_negativo'`; kit vinculado base 10, multiplicador 3 → `saldo: 3, compartilhado_com: <base>`; combinação de kit com variação → linha própria `tipo: 'kit_variacao'`; toda resposta `ok` traz `saldo_origem: 'casa'`. Em `mcp.test.ts`: chave sem `estoque_leitura` não vê a ferramenta em `tools/list` e recebe `sem_permissao` em `tools/call`.
- [ ] **Step 2:** `pnpm test -- supabase/functions/_shared/agentes/__tests__/estoque.test.ts supabase/functions/_shared/agentes/__tests__/mcp.test.ts` → FAIL.
- [ ] **Step 3:** implementar; registrar com `permissao: ['estoque_leitura']`, `comIdentificador: true`; descrição "Quanto tem em estoque de um produto (saldo da casa). Aceita SKU, MLB, MLBU ou palavras do nome, cor ou tamanho; texto devolve candidatos para o usuário escolher."; ligar em `index.ts` com `comPrazo`.
- [ ] **Step 4:** testes → PASS.
- [ ] **Step 5:** commit `feat(agentes): publiai_estoque_produto (Emenda 9)`.

### Task 4: `publiai_estoque_acabando`

**Files:**
- Modify: `estoque.ts`, `mcp.ts`, `agentes/index.ts`
- Test: `__tests__/estoque.test.ts`, `__tests__/estoque-paridade.test.ts` (novo), `__tests__/mcp.test.ts`

**Interfaces:**
- Consumes: `lerSaldos`, `lerUnidades30`, `comPrazo`.
- Produces: `Ferramentas.estoqueAcabando(cursor: string | null): Promise<unknown>`; `estoqueAcabando(linhas, unidades30: Map<string, number>, cursor: string | null): RespostaAcabando` com `itens: { codigo, nome, saldo, unidades_30d, dias_restantes }[]`, `proximo_cursor`, `excluidos: { kit_compartilhado: number; sku_ambiguo: number; sem_giro: number }`, `janela: { inicio, fim }`. Página de 50.

- [ ] **Step 1: testes que falham:** ordem por `dias_restantes` crescente; corte `< 15` (14 entra, 15 não); sem venda na janela → fora, contado em `sem_giro`; saldo ≤ 0 com giro → `dias_restantes: 0`; kit vinculado → fora, `kit_compartilhado`; SKU ambíguo → fora, `sku_ambiguo`; cursor `"xyz"` → `estado: 'argumento_invalido'`. `estoque-paridade.test.ts`: para uma tabela de casos, `dias_restantes` = `coberturaDias` importado de `src/lib/vendas-sku.ts` (exceto saldo ≤ 0, que a ferramenta trata como 0 de propósito).
- [ ] **Step 2:** `pnpm test -- <os três arquivos>` → FAIL.
- [ ] **Step 3:** implementar; descrição "Produtos que estão acabando: dias restantes no ritmo de venda dos últimos 30 dias (até 15 dias), 50 por página. Siga proximo_cursor até vir nulo."
- [ ] **Step 4:** testes → PASS.
- [ ] **Step 5:** commit `feat(agentes): publiai_estoque_acabando (Emenda 9)`.

### Task 5: `publiai_estoque_valor`

**Files:**
- Modify: `estoque.ts`, `mcp.ts`, `agentes/index.ts`
- Test: `__tests__/estoque.test.ts`, `__tests__/mcp.test.ts`

**Interfaces:**
- Consumes: `lerSaldos`, `lerUltimaVenda`, `comPrazo`.
- Produces: `Ferramentas.estoqueValor(): Promise<unknown>`; `estoqueValor(linhas, ultimaVenda: Map<string,string>, agora: Date): RespostaValor` com `valor_total_brl`, `valor_parado_brl`, `parcial: boolean`, `nao_avaliado: { skus: number; unidades: number }`, `sem_venda_registrada: { skus: number; valor_brl: number }`, `parados: { codigo, nome, saldo, custo_brl, valor_brl, ultima_venda }[]` (top 20 por `valor_brl`).

- [ ] **Step 1: testes que falham:** total = Σ `saldo × custo` com saldo > 0 e custo não nulo (mesma fórmula de `20261019190219_adr187_ncm_oficial.sql:10695`); custo nulo com saldo 5 → `nao_avaliado: { skus: 1, unidades: 5 }` e `parcial: true`; saldo negativo fora; parado = última venda antes de `agora − 30 dias`; sem venda nunca → em `sem_venda_registrada`, não em `parados`; kit vinculado não soma (a base já conta); SKU ambíguo conta uma vez.
- [ ] **Step 2:** testes → FAIL.
- [ ] **Step 3:** implementar; descrição "Quanto dinheiro está em estoque (saldo × custo) e quanto está parado (sem venda há mais de 30 dias). SKUs sem custo ficam de fora e aparecem em nao_avaliado."
- [ ] **Step 4:** testes → PASS.
- [ ] **Step 5:** commit `feat(agentes): publiai_estoque_valor (Emenda 9)`.

### Task 6: `publiai_reposicao`

**Files:**
- Create: `supabase/functions/_shared/reposicao/visao.ts` (recebe `montarVisao` de `src/hooks/useReposicao.ts:145-206`, sem mudar comportamento)
- Modify: `src/hooks/useReposicao.ts` (importa de `visao.ts`), `supabase/functions/_shared/agentes/estoque.ts`, `mcp.ts`, `agentes/index.ts`
- Test: `src/hooks/__tests__/useReposicao*.test.ts` existentes (devem seguir verdes), `__tests__/estoque.test.ts`, `__tests__/mcp.test.ts`

**Interfaces:**
- Consumes: `lerDados(admin, orgId, hoje)` (`_shared/reposicao/dados.ts:84`), `calcularReposicao` (`calculo.ts:377`), `montarVisao`, `exigirModulo(admin, orgId, 'reposicao')`.
- Produces: `Ferramentas.reposicao(cursor: string | null, urgencia: string | null): Promise<unknown>`; `projetarReposicao(visao, cursor, urgencia): RespostaReposicao` com `familias: { codigo_pai, nome, urgencia, skus: { codigo, cor, tamanho, saldo, pedir, cobertura_alvo_dias, a_caminho, proxima_chegada, atrasado, pouco_historico }[] }[]`, `proximo_cursor`; 20 famílias por página; padrão só famílias com algum `pedir > 0`.

- [ ] **Step 1:** mover `montarVisao` para `visao.ts`; `pnpm test -- src/hooks` → PASS sem mudar testes.
- [ ] **Step 2: testes que falham:** ordem igual à do `montarVisao`; família sem `pedir > 0` fora por padrão; `urgencia` desconhecida → `argumento_invalido`; `atrasado: true` para pedido enviado/parcial com data vencida; nenhuma chave da resposta contém `cnpj`, `cprod` ou `criado_por` (asserção sobre `JSON.stringify`); sem módulo → `modulo_desligado` sem chamar `lerDados`; `{ semConfig: true }` → `sem_configuracao`.
- [ ] **Step 3:** testes → FAIL.
- [ ] **Step 4:** implementar; descrição "O que comprar e quanto, por família, na ordem de urgência da tela Reposição, com o que já está a caminho e o que atrasou. 20 famílias por página."
- [ ] **Step 5:** testes → PASS; `pnpm build` → OK.
- [ ] **Step 6:** commit `feat(agentes): publiai_reposicao (Emenda 9)`.

### Task 7: Instructions, guia e documentação

**Files:**
- Modify: `supabase/functions/_shared/agentes/mcp.ts:33` (`INSTRUCOES`), `__tests__/mcp.test.ts`, `docs/reference/acesso-de-agentes.md`, `docs/reference/edge-functions.md`, `docs/TASKS.md`, `docs/project-status.md`

- [ ] **Step 1: teste que falha:** `INSTRUCOES` contém o mapa "quanto tem de um produto → publiai_estoque_produto", "o que está acabando → publiai_estoque_acabando", "o que comprar → publiai_reposicao", "quanto tenho parado / valor do estoque → publiai_estoque_valor", a regra "o que merece atenção hoje continua em publiai_meu_dia" e o aviso "saldo é o da casa; o que está no CD do Full não está incluído".
- [ ] **Step 2:** teste → FAIL; implementar; → PASS.
- [ ] **Step 3:** guia: as 4 ferramentas, a permissão e os limites (Full, kit, sem custo). Rodar `pnpm docs:links`.
- [ ] **Step 4:** `pnpm preflight` → verde.
- [ ] **Step 5:** commit `docs(agentes): estoque nas instructions e no guia (Emenda 9)`.

### Task 8: Revisão, deploy e aceite (com OK do Diego)

- [ ] **Step 1:** revisão independente obrigatória (migration + service role + custo): `codex exec -m <maior gpt-N.M-sol de codex debug models> -c model_reasoning_effort=high -s read-only … < /dev/null` sobre `git diff origin/main...HEAD`, em partes de até ~400 linhas; repetir até sem achado alto (até 3 rodadas; da 4ª em diante Fable 5.2).
- [ ] **Step 2:** medir em produção (só leitura) o tempo de `lerSaldos` + `lerDados` na Avil; se perto de 45 s, parar e levar ao Diego (cache por org).
- [ ] **Step 3 (com OK):** `supabase db push` → `supabase functions deploy agentes agente-conexoes --use-api` (+ redeploy de toda edge que importa `_shared/reposicao/` alterado) → conferir versões → push da branch → CI verde → merge fast-forward.
- [ ] **Step 4:** aceite pela edge real com chave temporária só `estoque_leitura` (hash sha256, criada_por admin), paridade 10/10 por loja (Zaven e Avil) com a tela de referência de cada ferramenta; revogar a chave no fim.
