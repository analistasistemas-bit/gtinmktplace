# API de agentes v2, passo 5 (reposição) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ferramenta MCP `publiai_reposicao_faltas` ("o que pode faltar antes da reposição chegar?"), só leitura, com a conta da tela Reposição, permissão nova `reposicao` e filtro de organização nos embutidos de `lerDados`.

**Architecture:** a edge `agentes` chama `lerDados` + `calcularReposicao` (mesma conta da tela, sem ML) e projeta o resultado por lista explícita de campos. Cache de 60 s e uma execução por vez pelo `comCache` de `vendas.ts`, generalizado; teto de 200 cálculos/dia/loja. A tela não muda; um teste compara a ferramenta com `montarVisao`.

**Tech Stack:** Deno (edge), TypeScript, Supabase/PostgREST, Redis (Upstash), vitest.

**Spec:** `docs/decisions/0210-acesso-de-agentes-mcp.md`, "Emenda 9" (aprovada em 2026-12-08, decisões (a)–(h) como recomendadas). Ler a emenda inteira antes de cada task: é ela que fixa campos, estados e ordem.

## Global Constraints

- Nome da ferramenta: `publiai_reposicao_faltas`, sem argumentos. Permissões exigidas: `['reposicao']`.
- Permissão nova `reposicao`: fora de `PERMISSOES_PADRAO`; revalidada a cada chamada junto com `vendas`, `ads`, `pedir_preco` (renomear `FINANCEIRAS` → `REVALIDADAS` em `credencial.ts`).
- Zero chamada ao Mercado Livre; nunca usar `depsMargens`.
- Nunca sai (resposta, erro, auditoria, log, cache): fornecedor (nome, id, CNPJ), `codigoFornecedor`, custo, preço, preço de venda, id/status de pedido, `salvoPor`/`aprovadoPor`/`alteradoPor`, dado de comprador. Dos pedidos abertos só `a_caminho` e `chega_em` por SKU.
- Cache 60 s por loja; teto `TETO_RECALCULOS_REPOSICAO = 200` por dia (São Paulo), contador `agt:rep:v1:<org>:<yyyymmdd>`, fecha com Redis fora.
- Corte: 150 SKUs, família inteira, parando na primeira família que não cabe; a primeira família sozinha acima de 150 entra cortada.
- Auditoria: `alvo` = `hoje:<AAAA-MM-DD>`.
- Estados: `ok`, `modulo_desligado`, `sem_configuracao`, `limite_diario`, `indisponivel` (+ `sem_permissao` do MCP).
- Repo público: nenhum nome de loja cliente em teste, doc ou commit (só Zaven em docs).
- Dropdown novo na tela: `Select` de `src/components/ui/select.tsx` (aqui é checkbox, sem select).

## Review Focus

1. Loja com módulo e configuração mas zero SKU (caso real da 2ª loja com módulo, se configurar) → `ok`, `familias` vazia, `sem_vendas_na_janela: true`. Teste na Task 3.
2. SKU com `cor`/`tamanho` nulos (produto sem grade) → campos `null`, não `"null"` nem omitidos. Teste na Task 3.
3. Nome de família com texto que parece instrução ou com mais de 80 caracteres → cortado em 80, aviso de dado da loja na descrição. Teste na Task 3.
4. Duas famílias com o mesmo `codigo_pai` (UPDATE de planilha duplica família) → uma só na resposta, a canônica de `lerDados`. Teste na Task 3.
5. Cache envenenado/antigo de outra versão do formato → chave com `v1`; JSON que não parseia vira `indisponivel`, nunca exceção crua. Teste na Task 2.

---

### Task 1: filtro de organização nos embutidos de `lerDados` (decisão h) — commit e deploy próprios

**Files:**
- Modify: `supabase/functions/_shared/reposicao/dados.ts` (consultas 1, 2, 4 e 6 de `lerDados`)
- Test: `supabase/functions/_shared/reposicao/__tests__/dados.test.ts`

**Interfaces:**
- Produces: `lerDados(admin, orgId, hoje)` com a mesma assinatura e o mesmo resultado para dados de uma loja só.

DDL conferido em 2026-12-08: `org_id NOT NULL` nas 10 tabelas embutidas (`familias`, `ml_vendas_itens`, `pedidos_compra_itens`, `kit_variacao_skus`, `kit_variacao_componentes`, `reposicao_config`, `reposicao_nao_repor`, `fornecedores`, `vinculos_fornecedor`, `pedidos_compra`).

- [ ] **Step 1:** estender o `fakeAdmin` do teste para filtro em embutido: `eq('a.b', v)` filtra os filhos `r.a` (array) por `b === v`; em embed `!inner` (objeto), descarta a linha-pai quando o filho não casa; `eq('a.b.c', v)` desce dois níveis. Os testes existentes continuam verdes.
- [ ] **Step 2: teste que falha** — `it('isola embutidos por org: mesmos códigos em outra loja não entram')`: duas lojas com o mesmo `codigo` de SKU e `codigo_pai`; na outra loja, família com `fornecedor: 'SENTINELA_FORN'` ligada a uma variação da loja 1 (cruzada de propósito), item de venda com `unit_price: 999` na venda da loja 1, item de pedido e componente de kit cruzados. Asserções: `JSON.stringify(d)` não contém `SENTINELA_FORN`; nenhum preço 999 nas `movs`; nenhum item de pedido cruzado em `pedidos`; `d.entrada` igual à de um cenário sem as linhas cruzadas.
- [ ] **Step 3:** rodar `pnpm vitest run supabase/functions/_shared/reposicao/__tests__/dados.test.ts` → FAIL no teste novo.
- [ ] **Step 4:** em `lerDados`, acrescentar `.eq('<embed>.org_id', orgId)` para: `familias` (consulta 2, já `!inner`), `ml_vendas_itens` (4), `pedidos_compra.pedidos_compra_itens` e `pedidos_compra`, `reposicao_config`, `reposicao_nao_repor`, `fornecedores`, `vinculos_fornecedor` (1), `kit_variacao_skus` e `kit_variacao_skus.kit_variacao_componentes` (6). Comentário curto citando a Emenda 9 (h).
- [ ] **Step 5:** rodar a suíte de reposição inteira (`pnpm vitest run supabase/functions/_shared/reposicao src/hooks/__tests__/useReposicao.test.tsx`) → PASS.
- [ ] **Step 6: prova em produção, só leitura (com OK do Diego):** rodar `lerDados` + `calcularReposicao` antes e depois da mudança contra a Zaven (script local Deno, conexão de serviço, sem token ML) e comparar `JSON` das saídas: iguais.
- [ ] **Step 7:** commit `fix(reposicao): filtro de org nos embutidos de lerDados (ADR-0210 Emenda 9 h)`.
- [ ] **Step 8 (com OK):** deploy `reposicao` e `reposicao-diaria`; conferir arquivos baixados = commit; Diego abre a tela; foto do dia seguinte com a mesma contagem por faixa da véspera ± movimento real.

### Task 2: `comCache` genérico

**Files:**
- Modify: `supabase/functions/_shared/agentes/vendas.ts`
- Modify: `supabase/functions/_shared/agentes/limite.ts`
- Test: `supabase/functions/_shared/agentes/__tests__/vendas.test.ts`, `__tests__/limite.test.ts`

**Interfaces:**
- Produces:
  - `export interface DepsCache { cache: CacheVendas; reservar(): Promise<'ok' | 'limite' | 'falha'>; esperar?(ms: number): Promise<void> }` (`DepsVendas` passa a estender `DepsCache`).
  - `export async function comCache<T, L extends string>(d: DepsCache, sufixo: string, calcular: () => Promise<T>, estadoLimite: L): Promise<T | { estado: L | 'indisponivel' | 'volume_alto' }>` — o comportamento de hoje, com o estado de limite por parâmetro (`vendas` passa `'limite_vendas'`).
  - `export function criarCache(prefixo: string, orgId: string, cacheS: number): CacheVendas`; `cacheVendas(orgId)` = `criarCache('vd', orgId, 600)`.
  - Em `limite.ts`: `export const TETO_RECALCULOS_REPOSICAO = 200; export const reservarRecalculoReposicao = (orgId: string, agora: Date) => reservarDia('rep', TETO_RECALCULOS_REPOSICAO, orgId, 1, agora)`.

- [ ] **Step 1: testes que falham:** `it('comCache devolve o estado de limite recebido')` (reservar → 'limite' dá `{ estado: 'limite_x' }`); `it('cache com JSON inválido vira indisponivel')`; `it('reservarRecalculoReposicao usa a chave agt:rep:v1 e teto 200')`.
- [ ] **Step 2:** rodar `pnpm vitest run supabase/functions/_shared/agentes/__tests__/vendas.test.ts supabase/functions/_shared/agentes/__tests__/limite.test.ts` → FAIL.
- [ ] **Step 3:** implementar as interfaces acima; o `JSON.parse` do `ler` passa a ficar dentro do `try` que já devolve `INDISPONIVEL`.
- [ ] **Step 4:** mesmos testes + toda a pasta `__tests__` de agentes → PASS (vendas sem regressão).
- [ ] **Step 5:** commit `refactor(agentes): comCache genérico e teto de reposição`.

### Task 3: regra da ferramenta (`_shared/agentes/reposicao.ts`)

**Files:**
- Create: `supabase/functions/_shared/agentes/reposicao.ts`
- Test: `supabase/functions/_shared/agentes/__tests__/reposicao.test.ts`
- Test (paridade): `src/hooks/__tests__/reposicao-faltas-paridade.test.ts`

**Interfaces:**
- Consumes: `comCache`, `DepsCache` (Task 2); `lerDados`, `DadosReposicao` (`_shared/reposicao/dados.ts`); `calcularReposicao`, `ResultadoReposicao` (`calculo.ts`).
- Produces:
  - `export type SituacaoReposicao = 'ok' | 'modulo_desligado' | 'sem_configuracao'`
  - `export interface DepsReposicao extends DepsCache { agora: Date; hoje: string; lerSituacao(): Promise<SituacaoReposicao>; lerDados(): Promise<DadosReposicao | { semConfig: true }> }`
  - `export function projetarFaltas(d: DadosReposicao, r: ResultadoReposicao, hoje: string, apuradoEm: string): RespostaFaltas` — pura.
  - `export async function reposicaoFaltas(d: DepsReposicao): Promise<RespostaFaltas | { estado: 'modulo_desligado' | 'sem_configuracao' | 'limite_diario' | 'indisponivel' | 'volume_alto' }>`
  - `RespostaFaltas` = `{ estado: 'ok'; hoje; apurado_em; prazo_dias; cobertura_dias; reposicao_chega_em; contagens: Record<'ruptura'|'vai_faltar'|'pedir_agora', { skus: number; familias: number }>; familias: { codigo_pai; nome; urgencia; skus: { sku; cor; tamanho; urgencia; estoque_hoje; vende_por_dia; zera_em; a_caminho; chega_em; pedir_sugerido; pouco_historico }[] }[]; pct_estimado_pela_familia; sem_vendas_na_janela; lista_cortada; skus_fora_da_lista }` — exatamente estas chaves (emenda, seção "Ferramenta").

Regras (da emenda): `cor`/`tamanho` de `d.entrada.skus`; `nome` = `FamiliaTela.nome` cortado em 80; `zera_em` = `hoje + diasDeEstoque`; `chega_em` = `chegaEm`; ordem ruptura → vai_faltar → menor `zera_em` → maior `vende_por_dia` → `sku`; corte 150 parando na primeira família que não cabe. Ordem de `reposicaoFaltas`: `lerSituacao` (erro → `indisponivel`, sem gastar teto) → `comCache('rep:<hoje>', …, 'limite_diario')` → `lerDados` (`semConfig` → `sem_configuracao`) → `calcularReposicao` → `projetarFaltas`. Erro de leitura: `console.warn('[agentes] reposicao: leitura_falhou')`, sem mensagem.

- [ ] **Step 1: testes que falham** (`reposicao.test.ts`), entrada montada à mão com `calcularReposicao` real:
  - `ruptura antes de vai_faltar e ordem por zera_em` — asserções da ordem e de `zera_em`;
  - `nunca vaza` — dados com `SENTINELA_FORN`, CNPJ `11222333000181`, custo 777, preço 888, `salvoPor: 'SENTINELA_USER'`, id de pedido `SENTINELA_PED`: `JSON.stringify(resposta)` não contém nenhum; `Object.keys` de resposta, família e SKU iguais às listas do contrato;
  - `kit, Não repor, Completar grade e pedir_agora fora da lista`;
  - `chegada`: pedido parcial; vencido (`chega_em` < hoje); previsto para hoje e sem data (os dois `chega_em` = hoje); chegada no dia em que zeraria;
  - `corte`: 3 famílias de 60/100/10 SKUs urgentes → lista com a 1ª, para na 2ª, `skus_fora_da_lista` = 110; 1ª família com 151 → 150 listados;
  - Review Focus 1–4 (loja sem SKU; cor/tamanho nulos; nome > 80; `codigo_pai` duplicado);
  - estados: situação desligada/sem config/erro → estado certo e `lerDados` e `reservar` não chamados; `semConfig` tardio → `sem_configuracao`; `lerDados` lança → `indisponivel`; reservar 'limite' → `limite_diario`.
- [ ] **Step 2: teste de paridade que falha** (`src/hooks/__tests__/reposicao-faltas-paridade.test.ts`): a mesma `RespostaReposicao` montada de um `DadosReposicao` vai a `montarVisao` e a `projetarFaltas`: `contagens.ruptura/vai_faltar/pedir_agora` = `visao.cards.*` (`skus` e `produtos`); `sem_vendas_na_janela` = `visao.semVendas`; cada SKU listado tem a urgência que a visão mostra.
- [ ] **Step 3:** rodar os dois arquivos → FAIL.
- [ ] **Step 4:** implementar `reposicao.ts` com as interfaces acima.
- [ ] **Step 5:** rodar → PASS.
- [ ] **Step 6:** commit `feat(agentes): regra de publiai_reposicao_faltas`.

### Task 4: permissão `reposicao`, migration, ferramenta no MCP e edge

**Files:**
- Create: `supabase/migrations/<timestamp>_agente_permissao_reposicao.sql` (via `supabase migration new agente_permissao_reposicao`)
- Modify: `supabase/functions/_shared/agentes/credencial.ts`, `mcp.ts`, `deps-banco.ts`, `supabase/functions/agentes/index.ts`
- Test: `__tests__/credencial.test.ts`, `__tests__/mcp.test.ts`, `__tests__/deps-banco.test.ts`

**Interfaces:**
- Consumes: `reposicaoFaltas`, `DepsReposicao` (Task 3); `criarCache`, `reservarRecalculoReposicao` (Task 2).
- Produces:
  - `Permissao` inclui `'reposicao'`; `PERMISSOES` inclui; `PERMISSOES_PADRAO` não; `REVALIDADAS` (ex-`FINANCEIRAS`) inclui.
  - `deps-banco.ts`: `export async function lerSituacaoReposicao(admin: SupabaseClient, orgId: string): Promise<SituacaoReposicao>` — uma consulta em `organizations` (`modulos_habilitados`, embed `reposicao_config(prazo_dias)` com `.eq('reposicao_config.org_id', orgId)`), erro lança.
  - `Ferramentas` ganha `reposicaoFaltas(): Promise<unknown>` e `diaHoje(): string`.
- SQL da migration (único bloco, re-executável, sem `update`):

```sql
alter table public.agente_conexoes
  drop constraint if exists agente_conexoes_permissoes_check,
  add constraint agente_conexoes_permissoes_check
    check (permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco,reposicao}'::text[] and cardinality(permissoes) >= 1);
```

- [ ] **Step 1: testes que falham:**
  - `credencial`: `permissoesDaLinha(['reposicao'])` = `['reposicao']`; `validarNova` sem `permissoes` não traz `reposicao`; criador inativo tira `reposicao`, `vendas`, `ads`, `pedir_preco` e mantém `margens`, `catalogo`; criador nulo e verificação com erro idem;
  - `mcp`: `tools/list` com `['reposicao']` lista `publiai_reposicao_faltas` e sem ela não; `tools/call` sem permissão → `sem_permissao` sem chamar `reposicaoFaltas`; auditoria `alvo` = `hoje:2026-12-08`; `initialize` contém `publiai_reposicao_faltas`; estados não-`ok` saem com `isError` conforme a regra atual de `sucesso`;
  - `deps-banco`: `lerSituacaoReposicao` filtra `org_id`, devolve os três valores e lança em erro.
- [ ] **Step 2:** rodar `pnpm vitest run supabase/functions/_shared/agentes` → FAIL nos novos.
- [ ] **Step 3:** implementar. Descrição da ferramenta começa com "Mesma conta da tela Reposição; não gasta cota do Mercado Livre." e termina com o `AVISO`. `INSTRUCOES`: a linha de roteamento e o parágrafo exatamente como na emenda ("Instruções do `initialize`"). Em `agentes/index.ts`, `reposicaoFaltas: () => reposicaoFaltas({ agora, hoje: diaBrt(agora), cache: criarCache('rep', orgId, 60), reservar: () => reservarRecalculoReposicao(orgId, agora), lerSituacao: () => lerSituacaoReposicao(db, orgId), lerDados: () => lerDados(db, orgId, diaBrt(agora)) })`, com `diaBrt` de `_shared/notificacoes/gerencial/janelas.ts`.
- [ ] **Step 4:** `npm run db:check` → OK; testes → PASS.
- [ ] **Step 5:** commit `feat(agentes): publiai_reposicao_faltas e permissão reposicao (ADR-0210 Emenda 9)`.

### Task 5: tela de chaves, guia e TASKS

**Files:**
- Modify: `src/components/configuracoes/secao-agentes.tsx`, `src/lib/database.types.ts` só se o tipo de permissão vier de lá
- Test: `src/components/configuracoes/__tests__/secao-agentes.test.tsx`
- Modify: `docs/reference/acesso-de-agentes.md`, `docs/TASKS.md`

**Interfaces:**
- Consumes: `Permissao` com `'reposicao'` (Task 4).

- [ ] **Step 1: teste que falha:** a caixa "Reposição (o que pode faltar no estoque)" aparece desmarcada em "Nova conexão"; marcada, o POST leva `reposicao`; a lista mostra "Reposição" nas permissões.
- [ ] **Step 2:** rodar `pnpm vitest run src/components/configuracoes/__tests__/secao-agentes.test.tsx` → FAIL.
- [ ] **Step 3:** `ROTULO_PERMISSAO.reposicao = 'Reposição'`, `TODAS` com `reposicao`, checkbox no padrão das outras. Guia: seção `publiai_reposicao_faltas (permissão reposicao, Emenda 9)` com campos, estados e "não traz fornecedor, custo nem preço". TASKS: linha do passo 5.
- [ ] **Step 4:** → PASS; `pnpm preflight` verde (portão de pré-push).
- [ ] **Step 5:** commit `feat(agentes): caixa Reposição na tela de chaves e guia`.

### Depois das tasks (cada passo com OK do Diego)

1. Revisão independente do branch: Codex Sol mais recente (`codex debug models`), effort high, `< /dev/null`, pacote sanitizado; até 3 rodadas, da 4ª em diante Fable 5.2.
2. Deploy da Task 1 já feito antes (Step 8). Ordem do resto: `supabase db push` → conferir check no `information_schema` → `agentes` → `agente-conexoes` → `operacoes-massa` (importa `credencial.ts`; lista final por `grep -rl` nos importadores de `credencial.ts`, `vendas.ts`, `limite.ts`, `mcp.ts`, `deps-banco.ts`) → conferir arquivos baixados = commit → merge (CI verde).
3. Aceite na Zaven pela emenda ("Aceite real na Zaven"), com chave temporária revogada no fim.
