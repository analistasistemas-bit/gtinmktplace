# API de agentes v2, passo 3 (Ads): plano de implementação

> **Para agentes executores:** sub-skill obrigatória: superpowers:subagent-driven-development. Passos com checkbox (`- [ ]`).

**Objetivo:** três ferramentas de Ads somente leitura (`publiai_ads_periodo`, `publiai_ads_abaixo_do_minimo`, `publiai_ads_anuncio`), a permissão `ads` e instruções contra ferramenta não pedida.

**Arquitetura:**
- Gasto e retorno vêm do banco (coleta de Ads).
- O ROAS mínimo vem da margem de agora, por `calcular` (`margens.ts`), sem fórmula nova.
- Regra pura em `_shared/agentes/ads.ts`, com IO injetado e `orgId` só da autenticação.
- A regra de período sai de `src/lib/sku-ads.ts` para `_shared/ads/periodo-ads.ts`, uma regra só para tela e edge.
- A varredura tem cache de 10 min e uma execução por vez por loja.

**Stack:** Deno edge functions (Supabase), TypeScript, vitest, React e Radix.

**Spec:** `docs/decisions/0210-acesso-de-agentes-mcp.md`, "## Emenda 8" (aprovada em 2026-11-30). Ler a emenda inteira antes de cada tarefa.

**Revisão do plano (2026-11-30):** Codex gpt-6.2-sol high, pacote sanitizado. Veredito REVISAR, com 1 bloqueador (prazo e liberação) e 4 importantes (leituras separadas, contrato da consulta pontual, interfaces estreitas sem refatorar vendas, testes de ponta a ponta). Todos aplicados abaixo, sem nova rodada.

## Restrições globais

- **Escopo:** somente leitura. Nenhuma escrita no ML nem em Ads. As RPCs `ads_painel` e `ads_resumo_periodo` **não** são usadas: dependem de `current_org_id()`. Toda consulta filtra `org_id` da conexão.
- **Permissões:**
  - aceitas: `margens`, `catalogo`, `vendas`, `ads`;
  - padrão (campo omitido): `margens`, `catalogo`. `ads` nunca por omissão.
- **O que cada ferramenta exige (todas):**
  - `publiai_ads_periodo`: `['ads']`;
  - `publiai_ads_anuncio`: `['ads','margens']`;
  - `publiai_ads_abaixo_do_minimo`: `['ads','catalogo']`.
- **Período:** `mes`, `7d`, `30d`; datas de Brasília, inclusivas; fim = `fimDiasAds`. `mes` com fim antes do dia 1 → `aguardando_mes`.
- **Atribuição:** dia fechado só se a linha **daquele dia** tem `coletado_em` 15 ou mais dias depois dele (`atribuicaoFinal`).
- **Varredura:**
  - teto `TETO_MLBS_ADS = 250` e `TETO_TARIFAS_ADS = 500` por chamada, corte por grupo inteiro e em ordem de gasto;
  - roda em **lotes de grupos de até 50 MLBs** (`LOTE_MLBS_ADS = 50`, o tamanho da página medida na M1), um `calcular` por lote;
  - prazo único `PRAZO_ADS_MS = 20_000`, contado **desde a entrada da chamada** (inclui a espera da trava e o banco). Checado antes de cada lote; os lotes não iniciados viram `nao_avaliado`, e os concluídos são mantidos;
  - **trava de liberação:** depois do deploy, nenhuma chave tem `ads` até a M3 (Task 7) passar. `ads` é desmarcada por padrão, e a chave do Claude Desktop não a tem. Só a chave temporária da M3 chama a varredura antes disso.
- **Cache da varredura:** 10 min. A chave leva `org + periodo + ate + coletado_em mais novo`; a trava é **por loja**.
- **Razões:** sempre Σ/Σ do período; denominador 0 → `null`. ACOS em %. Dinheiro em reais com 2 casas.
- **Nomes de campo fixos (contrato):** `gasto_grupo_brl`, `receita_total_brl`, `receita_direta_brl`, `roas_total_grupo`, `roas_direto_grupo`, `roas_minimo_atual`, `pior_mlb`, `margem_lida_em`, `classe`, `gasto_classificado_pct`, `atribuicao_aberta_desde`, `coletado_em_min`, `coletado_em_max`.
- **Ferramenta nova ou alterada:** `INSTRUCOES` (`mcp.ts`), teste e guias (`docs/reference/acesso-de-agentes.md`, `docs/reference/api-agentes.md`).
- **Comandos:**
  - teste: `pnpm vitest run <arquivo>`;
  - lint: `deno lint <caminhos>`;
  - `deno check --config supabase/functions/deno.json <arquivo>`;
  - portão final: `pnpm preflight`.
- **Migration, deploy e merge:** **só com OK do Diego**. Ordem: migration → `agentes` → `agente-conexoes` → merge. Mudança em `_shared/ads/*` → redeployar todas as edges que importam o arquivo (listar por `grep -rl`).
- **Git:** `/usr/bin/git` com comandos simples. Commit termina com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Repo público:** nenhum nome de loja além da Zaven em docs.

## Roteamento de modelos (CLAUDE.md §0.1)

| Tarefa | Modelo |
|---|---|
| 1 (migration e permissão), 3 (banco e isolamento), 4 (`calcular` e varredura), 5 (MCP e edge) | Opus |
| 2 (período compartilhado), 6 (tela e guias) | Sonnet medium |
| Revisão final | Codex Sol high (`codex debug models` → maior `gpt-N.M-sol`) |

## Foco de revisão

1. **Criador da chave rebaixado:** ferramentas `ads` somem de `tools/list` e respondem `sem_permissao`; margem e catálogo seguem. Teste na Task 1.
2. **Chave só com `ads`:** vê apenas `publiai_ads_periodo`; a varredura e a ferramenta de um anúncio respondem `sem_permissao` antes de ler argumentos. Teste na Task 5.
3. **Coleta parada há 3 dias:** fim = ontem, dias sem linha → `cobertura_incompleta`, nunca zero nem `sem_gasto_no_periodo`. Teste nas Tasks 2 e 4.
4. **Grupo com MLB de outra loja ou fora do cadastro:** `sem_numero` / `fora_do_publiai`, sem reservar cota para ele. Teste nas Tasks 3 e 4.
5. **Duas chamadas simultâneas com períodos diferentes na mesma loja:** a segunda espera ou recebe `indisponivel`; nunca duas varreduras ao mesmo tempo. Teste na Task 4.

---

### Task 1: permissão `ads` (migration, credencial, conexões)

**Files:**
- Create: `supabase/migrations/<timestamp>_agente_permissao_ads.sql` (via `supabase migration new agente_permissao_ads`)
- Modify: `supabase/functions/_shared/agentes/credencial.ts`, `supabase/functions/_shared/agentes/conexoes.ts`
- Test: `supabase/functions/_shared/agentes/__tests__/credencial.test.ts`, `conexoes.test.ts`

**Interfaces:**
- Produces:
  - `type Permissao = 'margens' | 'catalogo' | 'vendas' | 'ads'`;
  - `PERMISSOES` com as 4; `PERMISSOES_PADRAO` inalterado;
  - `permissoesEfetivas(p, criadorAtivo)`: tira `vendas` **e** `ads` quando o criador não é admin ativo, e só consulta se a lista tiver uma das duas.

- [ ] **Step 1:** testes em `credencial.test.ts`:
  - `permissoesDaLinha(['ads'])` → `['ads']`;
  - `permissoesEfetivas(['margens','ads'], async () => false)` → `['margens']`;
  - `permissoesEfetivas(['margens','catalogo'], spy)` → o spy não é chamado;
  - `permissoesEfetivas(['ads','vendas'], async () => { throw 0 })` → `[]`.
- [ ] **Step 2:** testes em `conexoes.test.ts`:
  - criar sem `permissoes` → `['margens','catalogo']` (sem `ads`);
  - criar com `['ads']` → aceito;
  - `['ads','x']` → recusado.
- [ ] **Step 3:** rodar `pnpm vitest run supabase/functions/_shared/agentes/__tests__/credencial.test.ts supabase/functions/_shared/agentes/__tests__/conexoes.test.ts` → FAIL.
- [ ] **Step 4:** implementar em `credencial.ts` (a lista do que exige revalidação: `const FINANCEIRAS: Permissao[] = ['vendas','ads']`).
- [ ] **Step 5:** migration, um único `alter table public.agente_conexoes`:
  - `drop constraint` e `add constraint` do check `permissoes <@ '{margens,catalogo,vendas,ads}'::text[] and cardinality(permissoes) >= 1`;
  - nome do constraint igual ao da migration `20261129232437`;
  - sem `update` e sem mexer no default.
- [ ] **Step 6:** testar a migration em transação desfeita no banco real (Management API, `begin; … rollback;`):
  - `ads` aceito;
  - `x` recusado;
  - default `{margens,catalogo}`;
  - resultado `TESTE_OK`.
  
  **Não aplicar** (`db push` só com OK, Task 7).
- [ ] **Step 7:** testes PASS; `npm run db:check`; commit.

### Task 2: regra de período compartilhada

**Files:**
- Create: `supabase/functions/_shared/ads/periodo-ads.ts`
- Modify: `src/lib/sku-ads.ts` (passa a reexportar `diasEntre`, `atribuicaoFinal`, `ultimoDiaColetado`, `fimDiasAds` e `diaCoberto` do novo arquivo, sem mudar comportamento)
- Test: `supabase/functions/_shared/ads/__tests__/periodo-ads.test.ts`; os testes atuais do front que usam `sku-ads` passam sem alteração.

**Interfaces:**
- Produces:
  - as 5 funções acima, com as mesmas assinaturas, mais `diaBRT(ms: number): string` próprio (`Intl`, `America/Sao_Paulo`);
  - `type PeriodoAgente = 'mes' | '7d' | '30d'`;
  - `janelaAgente(periodo: string, agora: Date, ultimoOkEm: string | null): { estado: 'ok'; desde: string; ate: string } | { estado: 'aguardando_mes' | 'periodo_invalido' }`.

- [ ] **Step 1:** testes de `janelaAgente`:
  - `agora` 30/11 09h30 BRT, `ultimoOkEm` 29/11 14:17Z: `mes` → 01 a 28/11, `7d` → 22 a 28/11, `30d` → 30/10 a 28/11;
  - `ultimoOkEm` 27/11 (coleta parada): fim 29/11;
  - `agora` 01/12 09h BRT com coleta de 30/11: fim 29/11, então `mes` → `aguardando_mes`;
  - `'ano'` → `periodo_invalido`.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** mover as funções (copiar a implementação atual) e implementar `janelaAgente`.
- [ ] **Step 4:** rodar o teste novo e `pnpm vitest run src/lib src/hooks` → PASS.
- [ ] **Step 5:** commit.

### Task 3: leitura de Ads no banco, fechada na loja

**Files:**
- Modify: `supabase/functions/_shared/agentes/deps-banco.ts`
- Test: `supabase/functions/_shared/agentes/__tests__/deps-banco.test.ts`

**Interfaces:**
- Produces (três leituras separadas: o fim da janela depende do sync, e `publiai_ads_periodo` não lê grupos):
  - `lerSyncAds(admin, orgId): Promise<SyncAds | null>`, com `SyncAds = { cobertura_desde: string | null; conta_cobertura_desde: string | null; ultimo_ok_em: string | null }`;
  - `lerContaAds(admin, orgId, desde, ate): Promise<DiaConta[]>`;
  - `lerGruposAds(admin, orgId, desde, ate): Promise<GrupoAds[]>`;
  - `DiaConta = { dia; cost; direct_amount; total_amount; clicks; prints; coletado_em }`;
  - `GrupoAds = { ad_group_id: number; tipo; status; familia_ml: string | null; dias: { dia; cost; direct_amount; total_amount; coletado_em }[]; membros: string[] }`, só grupos com `cost > 0` no período;
  - `mlbsDoCadastro(admin, orgId, mlbs: string[]): Promise<Set<string>>`: MLBs publicados da loja (mesma origem de `listarMlbs`: pai e filhos não retirados), em blocos de 100;
  - `nomesDasFamilias(admin, orgId, familias: string[]): Promise<Map<string, string>>`: família do ML → título do anúncio do PubliAI.

- [ ] **Step 1:** testes com o cliente falso já usado no arquivo:
  - toda consulta das cinco funções leva `.eq('org_id', orgId)`;
  - **duas lojas com o mesmo `ad_group_id`, a mesma família do ML e o mesmo MLB:** cada leitura devolve só o da loja pedida (`lerGruposAds`, `mlbsDoCadastro`, `nomesDasFamilias`);
  - membros e dias de outra loja não aparecem, inclusive grupo com o mesmo `ad_group_id`;
  - grupo sem gasto no período não vem;
  - `mlbsDoCadastro` em blocos de 100.
- [ ] **Step 2:** FAIL → implementar (tabelas `ml_ads_sync`, `ml_ads_conta_dia`, `ml_ads_grupo_dia`, `ml_ads_grupo`, `ml_ads_grupo_item`; paginação por `range` como `lerTodasPaginas`) → PASS.
- [ ] **Step 3:** commit.

### Task 4: serviço de Ads (`ads.ts`) e entradas estreitas em `margens.ts`

**Files:**
- Create: `supabase/functions/_shared/agentes/ads.ts`
- Modify:
  - `supabase/functions/_shared/agentes/margens.ts`: só acréscimos. `calcular`, `calcularAlvo`, `compararPrecos` e os dois cortes da comparação ficam como estão;
  - `supabase/functions/_shared/agentes/vendas.ts`: só exportar os scripts `LIBERAR` e `GRAVAR` (sem outra mudança).
- Test: `__tests__/ads.test.ts`. Os atuais `margens.test.ts` e `vendas.test.ts` passam sem alteração.

**Interfaces:**
- Consumes:
  - `janelaAgente`, `atribuicaoFinal`, `diaCoberto` e `diasEntre` (Task 2);
  - `lerSyncAds`, `lerContaAds`, `lerGruposAds`, `mlbsDoCadastro` e `nomesDasFamilias` (Task 3);
  - `resolverAlvo` (`alvo.ts`).
- Produces em `margens.ts` (acréscimos):
  - `export type Falha` (o tipo que hoje é privado);
  - `margemDeUmMlb(mlb: string, d: DepsMargens): Promise<MargemAnuncio | Falha>`. É `calcular([mlb], d, null)` sem `lerFimPromocao`: não há leitura de fim de promoção;
  - `margensDeGrupos(grupos: string[][], d: DepsMargens, lim: { mlbs: number; tarifas: number; lote: number }, prazoAte: number): Promise<{ porGrupo: (Referencia | 'nao_avaliado')[]; margemLidaEm: string } | Falha>`. Funcionamento:
    1. Na ordem recebida, mantém grupos inteiros enquanto os MLBs **distintos** acumulados forem ≤ `lim.mlbs`.
    2. Agrupa os mantidos em lotes de grupos inteiros com até `lim.lote` MLBs distintos novos (um grupo maior que o lote vai sozinho).
    3. Antes de cada lote: se `Date.now() >= prazoAte`, o lote e os seguintes ficam `nao_avaliado`.
    4. Cada lote roda um `calcular` próprio com um `cortar` que acumula `2 × cores` entre os lotes e deixa de fora (`nao_avaliado`) o grupo que passaria de `lim.tarifas`, e os seguintes.
    5. A referência de cada grupo vem de `referenciaDe` (privada, usada aqui dentro).
    6. A primeira `Falha` de cota interrompe: os lotes já concluídos são mantidos, e os demais ficam `nao_avaliado`.
  - `calcular` ganha um quarto parâmetro opcional `cortar?: (cores: (mlb: string) => number) => string[]`, aplicado depois do multiget e antes de ler preços e reservar tarifas. Sem `cortar`, o comportamento é o de hoje; `compararPrecos` não muda.
- Produces em `ads.ts`:
  - `adsPeriodo(periodo: string, d: DepsAds): Promise<RespostaAdsPeriodo>`: lê só sync e conta;
  - `adsAbaixoDoMinimo(periodo: string, d: DepsAds): Promise<RespostaAdsAbaixo>`;
  - `adsAnuncio(identificador: string, periodo: string, d: DepsAds): Promise<RespostaAdsAnuncio>`;
  - `DepsAds`:
    - `agora: Date`;
    - `prazoAte: number` (instante da entrada + `PRAZO_ADS_MS`);
    - `lerSync(): Promise<SyncAds | null>`;
    - `lerConta(desde, ate)` e `lerGrupos(desde, ate)`;
    - `mlbsDoCadastro(mlbs)` e `nomes(familias)`;
    - `resolver: DepsAlvo`;
    - `margens: DepsMargens`;
    - `cache: { ler(chave): Promise<string | null>; gravar(chave, valor, token): Promise<void>; travar(token): Promise<boolean>; liberar(token): Promise<void> }`. A trava é **uma por loja** (`agt:ads:v1:<org>:trava`, 60 s), e `gravar` usa o `GRAVAR` de `vendas.ts` com essa trava como `KEYS[2]`;
    - `esperar?(ms)`.
  - **Varredura com cache:**
    1. Ler o cache (chave `agt:ads:v1:<org>:abaixo:<periodo>:<ate>:<coletado_em_max>`). Acerto → resposta, **sem nenhuma reserva**.
    2. Senão, tentar a trava. Perdeu → espera em passos de 500 ms **até `prazoAte`**, relendo o cache. Esgotou → `indisponivel`.
    3. Com a trava: calcular, gravar, liberar no `finally`. O prazo do cálculo é o mesmo `prazoAte`; a trava (60 s) dura mais que o prazo (20 s), então ela não expira com trabalho rodando.
  - **`adsAnuncio`:**
    1. `resolverAlvo`. `candidatos` (texto) passa adiante como na margem. Um MLB → segue. Mais de um MLB → `{ estado: 'varios_anuncios', mlbs }`.
    2. Margem por `margemDeUmMlb`.
    3. Sucesso sempre com `estado: 'ok'` explícito (a auditoria só grava SKU resolvido com esse estado).
  - Formas (todas com `estado: 'ok'`, `periodo: {desde, ate}`, `fonte: 'coleta'`, `coletado_em_min`, `coletado_em_max`, `atribuicao_aberta_desde: string | null`):
    - `RespostaAdsPeriodo`: `investimento_brl`, `receita_total_brl`, `receita_direta_brl`, `roas_total`, `roas_direto`, `acos_pct`, `cliques`, `impressoes`;
    - `RespostaAdsAbaixo`: `grupos` (só `abaixo` e `sem_espaco_para_ads`, cada um `{ familia_ml, nome, status, anuncios, gasto_grupo_brl, receita_total_brl, receita_direta_brl, roas_total_grupo, roas_direto_grupo, roas_minimo_atual, pior_mlb, classe, motivo }`), `contagens` por classe, `gasto_por_classe_brl`, `gasto_classificado_pct`, `gasto_conta_brl | null`, `gasto_fora_do_publiai_brl`, `gasto_sem_grupo_brl | null`, `motivo_sem_grupo: 'conta_incompleta' | 'divergente' | null`, `margem_lida_em`, `membros_atuais: true`;
    - `RespostaAdsAnuncio`: `mlb`, `margem_pct`, `roas_minimo_atual`, `motivo`, `grupos: [{ familia_ml, anuncios, gasto_grupo_brl, receita_total_brl, roas_total_grupo, roas_direto_grupo }]`;
    - recusas: `periodo_invalido`, `aguardando_mes`, `cobertura_incompleta` (com `dias_faltantes`), `sem_gasto_no_periodo`, `candidatos`, `varios_anuncios`, `nao_encontrado`, `indisponivel` e as falhas de cota de `margens.ts`.
  - **Cobertura por fonte:**
    - `publiai_ads_periodo`: conta com dia faltando → `cobertura_incompleta`;
    - varredura: grupos com algum dia fora de `diaCoberto` → `cobertura_incompleta`. Conta com dia faltando **não** invalida a classificação: só zera `gasto_conta_brl` e `gasto_sem_grupo_brl` (`motivo_sem_grupo: 'conta_incompleta'`);
    - `adsAnuncio`: `sem_gasto_no_periodo` só com a cobertura dos grupos completa.
  - **Classe do grupo**, nesta precedência:
    1. algum membro fora do cadastro → `sem_numero` (`fora_do_publiai`); esse grupo não entra em `margensDeGrupos`;
    2. `nao_avaliado` vindo de `margensDeGrupos`;
    3. referência sem número → `sem_numero` (motivo da referência);
    4. margem ≤ 0 → `sem_espaco_para_ads`;
    5. `roas_direto_grupo < roas_minimo_atual` (cru) → `abaixo`;
    6. senão → `dentro`.

- [ ] **Step 1:** testes de `margensDeGrupos`:
  - 3 grupos de 120, 120 e 30 MLBs com `mlbs: 250` → os dois primeiros avaliados, o terceiro `nao_avaliado`;
  - MLB repetido em 2 grupos conta 1;
  - lotes: grupos de 30, 30 e 30 com `lote: 50` → 3 chamadas de `buscarItensML`; grupo de 60 vai sozinho;
  - grupo cujas cores passam de 500 tarifas → ele e os seguintes `nao_avaliado`, e a reserva cobre só os mantidos;
  - `prazoAte` vencido depois do 1º lote → o 1º é mantido, os demais `nao_avaliado`, sem tocar o ML de novo;
  - `limite_tarifas` no 2º lote → o 1º é mantido;
  - `compararPrecos` continua dando `alvo_grande` como hoje (teste existente).
- [ ] **Step 2:** testes de `ads.ts` com deps falsas:
  - **Loja piloto sintética:**
    - grupo A: gasto 262,82, receita direta 1834,48 (`roas_direto_grupo` 6,98) e pior margem 10% (`roas_minimo_atual` 10) → `abaixo`;
    - grupo B: ROAS direto 14,26 e pior margem 17,99% → `dentro`;
    - `gasto_classificado_pct` = 100;
  - grupo com membro fora do cadastro → `sem_numero`; `margensDeGrupos` não recebe esse grupo;
  - conta com dia faltando → a varredura classifica igual, com `gasto_sem_grupo_brl: null` e `motivo_sem_grupo: 'conta_incompleta'`; `adsPeriodo` → `cobertura_incompleta` com os dias;
  - grupos somando mais que a conta → `motivo_sem_grupo: 'divergente'`;
  - atribuição: linha do dia 10/11 coletada em 26/11 → fechada; linha do dia 20/11 coletada em 29/11 → `atribuicao_aberta_desde: '2026-11-20'`;
  - `adsAnuncio`:
    - MLB em 2 grupos → lista com 2, `estado: 'ok'`;
    - MLB sem grupo, com cobertura completa → `sem_gasto_no_periodo`; com cobertura incompleta → `cobertura_incompleta`;
    - família de 15 MLBs → `varios_anuncios`, sem chamar a margem;
    - texto com 1 candidato → `candidatos`;
    - não chama `lerFimPromocao`;
  - **cache:**
    - acerto → nenhuma chamada a `reservarLeituras` nem a `reservarTarifas`;
    - `coletado_em_max` novo → recalcula;
  - **trava por loja:**
    - dois períodos ao mesmo tempo → a segunda chamada espera e lê o cache, ou responde `indisponivel` ao atingir `prazoAte`; nunca dois `margensDeGrupos` ao mesmo tempo;
    - a trava só é liberada depois de o cálculo terminar.
- [ ] **Step 3:** FAIL → implementar → PASS, inclusive `margens.test.ts` e `vendas.test.ts` sem alteração.
- [ ] **Step 4:** `deno check` e `deno lint` nos arquivos; commit.

### Task 5: MCP, instruções e edge

**Files:**
- Modify: `supabase/functions/_shared/agentes/mcp.ts`, `supabase/functions/agentes/index.ts`
- Test: `supabase/functions/_shared/agentes/__tests__/mcp.test.ts`

**Interfaces:**
- Consumes: `adsPeriodo`, `adsAbaixoDoMinimo`, `adsAnuncio` (Task 4); `lerSyncAds`, `lerContaAds`, `lerGruposAds`, `mlbsDoCadastro`, `nomesDasFamilias` (Task 3).
- Produces:
  - `Ferramenta.permissao: Permissao[]` (lista vazia só em `publiai_loja`; todas exigidas);
  - `Ferramentas` ganha `adsPeriodo(periodo)`, `adsAbaixo(periodo)` e `adsAnuncio(identificador, periodo)`.
- Schemas:
  - `periodo`: `{ type: 'string', enum: ['mes','7d','30d'] }`, obrigatório;
  - `identificador`: string, obrigatório na ferramenta de um anúncio.
- Auditoria:
  - `alvo` = o período nas ferramentas de período e varredura;
  - na de um anúncio, `comIdentificador: true`.
- **Texto fixo (cópia exata):**
  - Primeira linha de `INSTRUCOES`: `Escolha uma ferramenta pela pergunta e responda com ela. Não chame outra para contexto, conferência ou por garantia; só se o usuário pedir. Resolver candidatos (texto → lista → MLB escolhido) continua permitido.`
  - Segunda linha: `Pergunta → ferramenta: atenção de hoje ou ontem → publiai_meu_dia; vendas hoje ou no mês → publiai_vendas; gasto e retorno de Ads → publiai_ads_periodo; onde o Ads está abaixo do mínimo → publiai_ads_abaixo_do_minimo; Ads de um anúncio → publiai_ads_anuncio; margem de um produto → publiai_margem_anuncio; lista ou loja inteira → publiai_margens_catalogo.`
  - Trocar `ROAS mínimo = 100 ÷ margem: abaixo dele o Ads dá prejuízo.` por `ROAS mínimo = 100 ÷ margem de agora: abaixo dele, no preço de agora, o Ads não se paga.`
  - Acrescentar: `Ads: os números vêm da coleta diária (diga o período e que dias desde atribuicao_aberta_desde ainda mudam). O ROAS é do grupo (família do ML), não do anúncio. Em publiai_ads_abaixo_do_minimo, compare o ROAS direto histórico com o mínimo de agora: não diga que o período deu prejuízo; preço, promoção ou membros podem ter mudado. Diga gasto_classificado_pct quando for menor que 100 e cite nao_avaliado. varios_anuncios: peça ao usuário um MLB.`
  - A descrição de `publiai_margens_catalogo` e a de `publiai_ads_abaixo_do_minimo` começam com: `Só quando o usuário pedir a loja inteira ou uma lista; gasta cota diária. Não use para o resumo do dia, vendas ou um produto.`
  - A descrição de `publiai_meu_dia` começa com: `Já traz o que merece atenção: não chame outras ferramentas antes.`

- [ ] **Step 1:** testes em `mcp.test.ts`:
  - chave `['ads']`: `tools/list` = `publiai_loja` + `publiai_ads_periodo`;
  - chave `['ads','margens']`: + `publiai_ads_anuncio` e as de margem;
  - `tools/call` de `publiai_ads_abaixo_do_minimo` com `['ads','margens']` → `sem_permissao`, sem chamar `f.adsAbaixo` e com argumento inválido (a permissão vem antes);
  - `periodo: 'ano'` → `argumento_invalido`, alvo nulo;
  - a primeira linha de `initialize.instructions` é a frase fixa;
  - os testes existentes seguem passando com `permissao` em lista;
  - **admin perdido com cache quente:** permissões efetivas sem `ads` (criador inativo) → `sem_permissao` nas 3, sem chamar `f.ads*` (nem cache, nem cota), com o argumento inválido.
- [ ] **Step 2:** FAIL → implementar → PASS.
- [ ] **Step 3:** edge (`index.ts`):
  - `depsAds(admin, orgId, agora): DepsAds`, ao lado de `depsVendas`:
    - `prazoAte = agora.getTime() + PRAZO_ADS_MS`;
    - leituras da Task 3 fechadas em `orgId`;
    - `resolver` igual ao de `depsMargens`;
    - `margens: depsMargens(admin, orgId)`: o token do ML só abre se `calcular` rodar, então `adsPeriodo` nunca o abre;
    - `cache` com prefixo `agt:ads:v1:<orgId>:`, `redisGet` e `redisSetNX`, e `GRAVAR`/`LIBERAR` de `vendas.ts`.
  - As 3 ferramentas passam por um `comAds(fn)` que faz o que `comDeps` faz (`SemConexaoML` → `{ estado: 'sem_conexao_ml' }`), recebendo `DepsAds` em vez de `DepsMargens`.
- [ ] **Step 4:** `deno check --config supabase/functions/deno.json supabase/functions/agentes/index.ts`, `deno lint`; commit.

### Task 6: tela, guias e docs

**Files:**
- Modify:
  - `src/hooks/useAgenteConexoes.ts` (`PermissaoAgente` com `'ads'`);
  - `src/components/configuracoes/secao-agentes.tsx`: quarta caixa `Ads (gasto, retorno e ROAS mínimo)`, desmarcada; texto de ajuda: `Mostra gasto e receita atribuída do Ads, que são dados financeiros.`; rótulos de auditoria das 3 ferramentas;
  - `docs/reference/acesso-de-agentes.md`, `docs/reference/api-agentes.md`, `docs/TASKS.md`, `docs/project-status.md`.
- Test: `src/components/configuracoes/__tests__/secao-agentes.test.tsx`

- [ ] **Step 1:** testes:
  - "Nova conexão" abre com `ads` desmarcada;
  - marcar envia `['margens','catalogo','ads']`;
  - reabrir depois de criar volta sem `ads`.
- [ ] **Step 2:** FAIL → implementar → PASS.
- [ ] **Step 3:** guias:
  - as 3 ferramentas, com argumentos, forma da resposta, permissões exigidas, custo de cota e o limite "ROAS é do grupo";
  - o que `ads` libera;
  - separar medido de inferência (M2: n = 1 janela).
- [ ] **Step 4:** `pnpm preflight` → verde; commit.

### Task 7: revisão, aceite e entrega (cada item com OK do Diego)

- [ ] **Step 1:** revisão final do branch: Codex Sol high, pacote sanitizado (lojas anonimizadas, sem `.env`, pasta isolada). Corrigir os achados, com revisor Opus conferindo.
- [ ] **Step 2 (OK):** `supabase db push` da migration; `npm run db:check`; conferir o check com `ads` e o default intocado.
- [ ] **Step 3 (OK):** deploy de `agentes` (`--no-verify-jwt`) e de `agente-conexoes`.
  - `_shared/ads/periodo-ads.ts` é novo e só é importado por `agentes`; conferir por `grep -rl "periodo-ads" supabase/functions` antes.
  - Conferir que os arquivos baixados são iguais ao commit.
- [ ] **Step 4 (OK, token ML da Zaven): medição M3** por chave temporária (hash por SQL, criada no nome do admin da chave existente, revogada no fim):
  - `publiai_ads_abaixo_do_minimo` `mes`, frio e com cache. Anotar `execution_time_ms` no log do gateway, CPU, `gasto_classificado_pct`, `nao_avaliado` e as reservas gastas;
  - se o tempo ou a CPU passarem do limite, baixar `TETO_MLBS_ADS` (novo deploy, com OK) e registrar o valor na ADR. Até a M3 passar, nenhuma chave real recebe `ads`;
  - `publiai_ads_periodo` `mes`: comparar com o `/ads` (topo) no mesmo instante;
  - `publiai_ads_anuncio` de um MLB do maior grupo.
- [ ] **Step 5 (OK, ocupa o Mac):** três conversas novas no Claude Desktop ("o que merece atenção hoje", "quanto gastei em Ads no mês", "onde estou abaixo do mínimo"), com `ads` marcada para o teste e retirada no fim. Critério: zero chamadas não pedidas na auditoria.
- [ ] **Step 6 (OK):** merge fast-forward na `main` com CI verde, deletar a branch e o worktree, `git pull --ff-only` no checkout principal. Registrar deploy e aceite na Emenda 8 e no vault.
