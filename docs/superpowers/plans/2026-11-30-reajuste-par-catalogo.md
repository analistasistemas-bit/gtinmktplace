# Reajuste em anúncio com par de catálogo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** permitir "Reajustar/Definir preço" em Publicados para anúncio com par de catálogo (normal + catálogo ficam com o mesmo preço) e para anúncio que é ele mesmo de catálogo.

**Architecture:** o preview descobre o par pelo `item_relations` do vivo do normal e acrescenta uma **linha-par** (`par_de = <MLB normal>`) com o mesmo alvo, sem cadastro próprio (não casa variações, não grava banco). `reajuste_reivindicar` só libera a linha-par depois que o normal da operação terminou (ida e Reverter). Trava de oferta com as ofertas dos dois lados. A linha-par pula `reajuste_persistir` e trata "ML já repassou" como confirmado. Migration: coluna `par_de` + `reajuste_reivindicar` + `reajuste_confirmar` + `reajuste_atacado_concluir`.

**Revisão do plano:** Codex gpt-6.2-sol (high) → rodada 1 REVISE (5 achados) e rodada 2 REVISE (5 parciais), corrigidos nesta versão; decisões de produto pelo consultor Grok 4.7 xhigh (Reverter P1=A, teste real P2=A).

**Regra-mestra da linha-par (ida e Reverter):** só grava se o normal da mesma operação terminou `aplicado`/`ja_estava` **e**, imediatamente antes do PUT, o vivo do normal é igual ao `preco` da linha do normal nesta operação. Normal fora da operação ou terminado sem aplicar → linha-par `bloqueado` ("Par de catálogo: o anúncio normal não foi alterado"). Vivo do normal diferente → `mudou` ("Par de catálogo: o preço do anúncio normal mudou"). Inclusão da linha-par = a do normal quando o normal é executável, nas duas direções.

**Tech Stack:** Deno edge `operacoes-massa` + `_shared/operacoes/reajuste/*` (vitest), Postgres RPCs (plpgsql), React (`src/components/operacoes/preview-reajuste.tsx`).

**Spec:** `docs/superpowers/specs/2026-11-30-reajuste-par-catalogo-design.md`

## Global Constraints

- Migrations só via `supabase migration new` + `supabase db push`; validar com `npm run db:check` (ADR-0043).
- Revisão humana no preview antes de qualquer escrita; executar/Reverter só admin/suporte com acesso total (inalterado).
- Nunca escrever base igual ou abaixo de oferta vigente/agendada de **qualquer** linha (trava existente, por linha).
- Mensagens ao operador em pt-BR.
- Portão de pré-push: `pnpm preflight`.
- Caminho crítico: revisão independente (Codex Sol high ou Opus) do diff antes do merge.

## Review Focus

1. **Relação por variação ou com 2+ relacionados** → normal fica `fora` com "Par de catálogo não suportado" (nunca escreve só um lado). Teste na Task 1 e na Task 3.
2. **Relacionado que não é `catalog_listing`** → linha-par `fora` e o normal também (par é unidade na ida). Teste na Task 3.
3. **Leitura do vivo da linha-par falha** → as duas `fora` com "Não foi possível ler o anúncio — tente de novo". Teste na Task 3.
4. **ML já repassou o preço ao catálogo antes da vez da linha-par** → `aplicado` sem PUT, mensagem "Preço já repassado pelo ML". Teste na Task 4.
5. **Reverter com o catálogo arrastado pelo ML** → linha-par `mudou` com `MSG_PAR_SINCRONIZADO`, nenhum PUT. Teste na Task 4.
6. **Normal ainda em voo (conferindo/lease) quando a linha-par é reivindicada** → linha-par adiada, sem PUT. Verificado no teste real e na revisão SQL (Task 2).
7. **Oferta só no catálogo e PUT no normal** → normal bloqueado pela trava. Teste na Task 3 e Task 4.

---

### Task 0: ADR (antes do código)

**Files:**
- Modify: `docs/decisions/0196-alterar-preco-em-publicados-com-oferta-e-atacado.md` (nova seção "Emenda 2026-11-30 — Fatia 4 parcial: par de catálogo")
- Modify: `docs/decisions/0178-reajuste-de-preco-em-massa.md` (linha "Emenda" no topo apontando para a de 0196)

- [ ] **Step 1:** Escrever a emenda: decisões 1–3 do design, design 1–11 resumido, não objetivos (Kit, Legacy com variações, relação por variação), riscos medidos no teste real (MLB5322348511 → R$ 43,90, Hairfly). Status "Proposto — em implementação". Terminar seção com links relacionados como nas emendas anteriores.
- [ ] **Step 2:** `pnpm docs:links` → sem erro.
- [ ] **Step 3:** Commit `docs(adr-0196): emenda fatia 4 parcial — par de catálogo no reajuste`.

### Task 1: Relações no vivo + elegibilidade

**Files:**
- Modify: `supabase/functions/_shared/operacoes/reajuste/tipos.ts` (`VivoItem`)
- Modify: `supabase/functions/_shared/operacoes/reajuste/ml.ts:119-135` (`lerVivo`)
- Modify: `supabase/functions/_shared/operacoes/reajuste/elegibilidade.ts:21`
- Test: `__tests__/elegibilidade.test.ts`, `__tests__/ml.test.ts`, `__tests__/preview.test.ts:133` (ajustar fixture), demais fixtures com `tem_relacoes`

**Interfaces:**
- Produces: `VivoItem.relacoes: { id: string; variation_id: string | null }[]` (substitui `tem_relacoes`; `catalog_listing` fica). `export const MSG_PAR_NAO_SUPORTADO = 'Par de catálogo não suportado (mais de um relacionado ou por variação)'` em `elegibilidade.ts`.

- [ ] **Step 1: testes que falham** em `elegibilidade.test.ts`:
  - `catalog_listing: true, relacoes: []` → `motivoInelegivel` = `null`.
  - `relacoes: [{ id: 'MLB2', variation_id: null }]` → `null`.
  - `relacoes: [{ id: 'MLB2', variation_id: '123' }]` → `MSG_PAR_NAO_SUPORTADO`.
  - `relacoes: [{ id: 'MLB2', variation_id: null }, { id: 'MLB3', variation_id: null }]` → `MSG_PAR_NAO_SUPORTADO`.
  - `ml.test.ts`: `lerVivo` com `item_relations: [{ id: 'MLB7736509406', variation_id: null }]` → `relacoes` igual; sem `item_relations` → `[]`; `variation_id` numérico vira string.
- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/operacoes/reajuste/__tests__/elegibilidade.test.ts supabase/functions/_shared/operacoes/reajuste/__tests__/ml.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. Regra nova no lugar da linha 21: `relacoes.length > 1 || relacoes.some((r) => r.variation_id !== null)` → `MSG_PAR_NAO_SUPORTADO`; `catalog_listing` deixa de barrar. Trocar `tem_relacoes` por `relacoes` em todos os fixtures (`rg -n tem_relacoes supabase/functions`).
- [ ] **Step 4:** `pnpm vitest run supabase/functions/_shared/operacoes` → PASS.
- [ ] **Step 5:** Commit `feat(reajuste): relações no vivo e catálogo elegível`.

### Task 2: Migration + persistência da linha-par

**Files:**
- Create: `supabase/migrations/<ts>_reajuste_par_catalogo.sql` (via `supabase migration new reajuste_par_catalogo`)
- Modify: `supabase/functions/_shared/operacoes/reajuste/pedido.ts:125-133` (`linhasDoRascunho`)
- Modify: `supabase/functions/_shared/operacoes/reajuste/deps.ts` (`COLS_ITEM`, `lerItem`, `origem`, `itensPendentes`, `itensAConferir`)
- Modify: `supabase/functions/_shared/operacoes/reajuste/executar.ts:21-25` (`ItemReajuste`), `preview.ts` (`ItemPreview`, `Origem`, `AlvoExpandido`)
- Test: `__tests__/pedido.test.ts`, `__tests__/deps.test.ts`

**Interfaces:**
- Produces: coluna `operacoes_massa_itens.par_de text null`; `ItemPreview.par_de: string | null` e `ItemPreview.par_catalogo: string | null` (no normal: MLB do catálogo); `AlvoExpandido.par_de?: string | null; alvo_fixo?: number`; `Origem.par_de: string | null`; `ItemReajuste.par_de: string | null`; `ItemReajuste.par_irmao: string | null` (o outro MLB do par); `ItemReajuste.par_normal_preco: number | null` (linha-par: `preco` da linha do normal na mesma operação).

- [ ] **Step 1: testes que falham:** `pedido.test.ts` — `linhasDoRascunho` leva `par_de` do item (null por padrão). `deps.test.ts` — `lerItem` devolve `par_de`, `par_normal_preco` (linha-par: `preco` da linha `par_de` na mesma operação) e `par_irmao` (linha-par: o `par_de`; normal: o `ml_item_id` da linha cujo `par_de` = ele na mesma operação **ou, no Reverter, na operação de origem**; senão null); `encerrarSemEtapa` também leva a `erro` linhas `conferindo` sem etapa; `origem` devolve `par_de` e rejeita (null → erro) origem com `status = 'executando'`; `itensPendentes` ordena `par_de` com nulos primeiro, depois `ml_item_id`.
- [ ] **Step 2:** rodar os dois arquivos → FAIL.
- [ ] **Step 3: migration** (`create or replace` copiando o corpo vigente de `20261107021935_reajuste_atacado_familia.sql`):
  - `alter table public.operacoes_massa_itens add column par_de text;`
  - `reajuste_reivindicar`: a primeira leitura traz `i.par_de`. Produto: quando `v_etapa is null or v_pai is null`, `v_pai := public.reajuste_codigo_pai(p_org, coalesce(v_par_de, p_ml_item))`. **Dependência** (depois do lock do item, só com `v_it.etapa is null` e `v_it.par_de is not null`): lê o status da linha `par_de` da mesma operação. Status em `('pendente','enviando','conferindo')` → `update … set status='conferindo', proxima_conferencia = now() + interval '1 minute', mensagem = 'Aguardando o anúncio normal do par'`, `return 'ocupado'`. Status em `('aplicado','ja_estava')` → segue. Qualquer outro status, ou linha `par_de` inexistente na operação → `v_motivo := 'Par de catálogo: o anúncio normal não foi alterado'` (vira `bloqueado`). Vale na ida e no Reverter.
  - `reajuste_confirmar`: a inclusão de uma linha com `par_de` cujo normal está `rascunho` e executável usa a confirmação/`incluido` do normal; normal não executável (`ja_estava`) → a própria. `risco`/`sem_dado` sempre pela própria `ml_item_id`. Aplicar nas duas fases e na reserva. `familia_parcial` ignora linhas com `par_de`.
  - `reajuste_atacado_concluir`: as checagens de itens por `codigo_pai` ignoram `par_de is not null`.
  - TS `encerrarSemEtapa` (`deps.ts:108`): o update "sem etapa → erro" inclui `conferindo` com `etapa is null` (a espera da linha-par), para não girar sem acesso.
  - Manter `security definer`, `search_path = ''`, grants iguais aos vigentes.
- [ ] **Step 4:** Implementar TS: `linhasDoRascunho` grava `par_de: i.par_de ?? null`; `COLS_ITEM` + `par_de`; `lerItem` mapeia `par_de` e resolve `par_irmao`; `origem` mapeia `par_de` e seleciona o `status` da operação; `itensPendentes`/`itensAConferir`: `.order('par_de', { ascending: true, nullsFirst: true }).order('ml_item_id')`.
- [ ] **Step 5:** `pnpm vitest run supabase/functions/_shared/operacoes/reajuste` → PASS; `npm run db:check` → OK.
- [ ] **Step 6:** Commit `feat(reajuste): coluna par_de e RPCs da linha-par`.

### Task 3: Preview acha o par

**Files:**
- Modify: `supabase/functions/_shared/operacoes/reajuste/preview.ts` (`montarPreview`, `avaliarItem`)
- Test: `__tests__/preview.test.ts`

**Interfaces:**
- Consumes: Task 1 (`relacoes`), Task 2 (campos `par_*`).
- Produces: `export const MSG_PAR_FORA = (ml: string, motivo: string) => \`Par de catálogo ${ml}: ${motivo}\``; `export const AVISO_PAR = 'Par de catálogo: recebe o mesmo preço do anúncio normal.'`.

Regras:
- **Ida:** depois do `pool` dos `unicos`, para cada item normal com `situacao` `elegivel` ou `sem_alteracao`, **em operação de preço** (`p.ajuste` ou `p.precos[ml]` definido; atacado puro/irmão não cria par), cujo vivo tem exatamente uma relação sem `variation_id`: se o relacionado está em `porMl` → os dois `fora` com `MSG_PAR_DUPLICADO = 'Selecione só o anúncio normal do par de catálogo'`; senão grava `par_catalogo` no normal e avalia uma linha-par `{ ml_item_id: rel, codigo_pai, sku, titulo: normal.titulo, ehKit: false, familiaPublicando, migracaoPxv do normal, par_de: normal, alvo_fixo: normal.preco }` (ofertas via `deps.ofertasBanco` dos ids de par). `avaliarItem` precisa expor a relação lida (campo interno de retorno ou `par_catalogo` direto).
- **Ofertas dos dois lados:** a trava de cada linha do par (normal e linha-par) usa `unirOfertas` das ofertas vivas + banco **dos dois MLBs**. Como o normal é avaliado antes de conhecer o par, a trava do normal é reavaliada depois de ler as ofertas da linha-par (normal elegível que viola → `fora` com o motivo da trava).
- **Limite:** depois de acrescentar as linhas-par, `itens.length > MAX_MLBS` → `{ ok: false, erro }` com a mesma mensagem do limite.
- **Linha-par em `avaliarItem`:** exige `vivo.catalog_listing === true` (senão `fora` "Relacionado não é anúncio de catálogo"); não chama `variacoesDoMlb`/`estadoVariacoes` (ids `[]`); alvo = `alvo_fixo` (ida) ou `orig.preco_anterior` (Reverter); `configAtacado` não é chamado e `decidirFaixas` recebe config `null`; `restaurar: []`; aviso inclui `AVISO_PAR`. Edição de preço por item (`p.precos[par]`) é ignorada.
- **Par é unidade (só na ida):** linha-par `fora` → normal vira `fora` com `MSG_PAR_FORA(par, motivo)` (zerando `passos/restaurar/avaliacao`, como no atacado da família); normal `fora` → linha-par não é criada. Normal `sem_alteracao` com par `elegivel`: ambos ficam como estão.
- **Ordem:** a linha-par vem logo depois do seu normal em `itens`.
- **Reverter:** sem descoberta. Itens da origem com `par_de` não passam por `expandir`: viram `AlvoExpandido` com `codigo_pai` da origem, `par_de`, flags `false`. Linha-par cujo normal não está entre os itens revertíveis → `fora` ("Par de catálogo: o anúncio normal não será revertido"); normal `fora` → linha-par `fora` (unidade também no Reverter, pela regra-mestra). Ofertas dos dois lados.
- **Atacado da família:** o agrupamento por `codigo_pai` que derruba a família inteira (`doPai` em `montarPreview`) ignora linhas com `par_de`. `deps.origem` null por origem `executando` → `{ ok: false, erro: 'A operação de origem ainda está em andamento' }`.

- [ ] **Step 1: testes que falham** em `preview.test.ts` (fakes de `deps.ml.lerVivo` por id):
  - `par: normal 28,50 + catálogo 24,45, definir 43,90` → 2 itens, ordem `[normal, catálogo]`; catálogo `par_de = normal`, `preco = 43.9`, `preco_anterior = 24.45`, `restaurar = []`, `variacao_ids = []`; normal `par_catalogo = catálogo`; `variacoesDoMlb` nunca chamado com o id do catálogo.
  - `ajuste +10%` no par → catálogo `preco` = alvo do normal (31,35), não 24,45 × 1,1.
  - relacionado com `catalog_listing: false` → os dois `fora`; normal com motivo `MSG_PAR_FORA('MLB…', 'Relacionado não é anúncio de catálogo')`.
  - `lerVivo` do catálogo lança → os dois `fora`.
  - oferta de 45,00 só no catálogo, definir 43,90 → as duas linhas `fora` (normal pela trava com a oferta do catálogo ou por `MSG_PAR_FORA`).
  - atacado puro (`ajuste: null`, só `atacado`) num produto com par → sem linha-par.
  - relacionado também selecionado (`ml_item_ids: [normal, catálogo]`) → os dois `fora` com `MSG_PAR_DUPLICADO`.
  - 500 normais com par → `{ ok: false }` com a mensagem do limite.
  - normal `sem_alteracao` (vivo já 43,90) e catálogo 24,45 → normal `sem_alteracao`, linha-par elegível.
  - relação com `variation_id` → normal `fora` `MSG_PAR_NAO_SUPORTADO`, sem linha-par.
  - item `catalog_listing: true` sem relações (no cadastro) → elegível normal, sem linha-par.
  - Reverter com origem `{normal: anterior 28,50 / preco 43,90; catálogo par_de normal: anterior 24,45 / preco 43,90}` e vivos em 43,90 → catálogo alvo 24,45, `restaurar []`, `expandir` não recebe o id do catálogo; com vivo do catálogo em 28,50 → catálogo `fora` "Não revertível: o preço mudou depois do reajuste" e normal segue elegível.
  - Fixture existente `preview.test.ts:133` (catálogo barrado) passa a esperar elegível.
- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/operacoes/reajuste/__tests__/preview.test.ts` → FAIL.
- [ ] **Step 3:** Implementar as regras acima.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run supabase/functions/_shared/operacoes` → PASS.
- [ ] **Step 5:** Commit `feat(reajuste): preview acrescenta o par de catálogo`.

### Task 4: Execução da linha-par

**Files:**
- Modify: `supabase/functions/_shared/operacoes/reajuste/executar.ts` (`persistir`, `avancar`)
- Test: `__tests__/executar.test.ts`

**Interfaces:**
- Consumes: `ItemReajuste.par_de` (Task 2).
- Produces: `export const MSG_JA_REPASSADO = 'Preço já repassado pelo ML'`; `export const MSG_PAR_SINCRONIZADO = (preco: number) => \`O ML sincroniza o par: o catálogo acompanhou o normal (R$ ${preco.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})\``.

- [ ] **Step 1: testes que falham:**
  - linha-par, vivo no anterior → PUT com o alvo, passo `confirmado`, `deps.persistir` **não** chamado, item `aplicado` com `mensagem: null` via `gravarItem`.
  - linha-par, vivo já no alvo antes da escrita → nenhum `putPreco`, passo `confirmado`, `gravarItem` com `etapa: 'ml_confirmado'` antes do `aplicado` com `MSG_JA_REPASSADO`.
  - retomada da linha-par com `etapa: 'ml_confirmado'` → `aplicado` sem PUT e sem revalidação.
  - normal (sem `par_de`) com vivo no alvo antes da escrita → comportamento atual (`mudou`, "O preço mudou desde o preview").
  - normal com `par_irmao` e oferta de 45,00 só no irmão (via `ofertasBanco`/`lerOfertas` do irmão), alvo 43,90 → nenhum PUT, `mudou` com o motivo da trava.
  - Reverter, linha-par com vivo igual ao vivo do normal e diferente do esperado → `mudou` com `MSG_PAR_SINCRONIZADO(vivo)`, nenhum PUT; vivo em valor de terceiro (≠ normal) → `mudou` com a mensagem atual.
  - linha-par (ida ou Reverter) com vivo do normal ≠ `par_normal_preco` logo antes do PUT → nenhum PUT, `mudou` com `MSG_PAR_NORMAL_MUDOU = 'Par de catálogo: o preço do anúncio normal mudou'`.
- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/operacoes/reajuste/__tests__/executar.test.ts` → FAIL.
- [ ] **Step 3:** Implementar:
  - `revalidarPasso` da linha-par: lê o vivo do `par_de`; preço ≠ `item.par_normal_preco` → reprovação `mudou` com `MSG_PAR_NORMAL_MUDOU` (leitura falhou → inconclusiva, `retentar`).
  - `revalidarPasso`: com `item.par_irmao`, ofertas = `unirOfertas([lerOfertas(ml), lerOfertas(irmao), banco(ml), banco(irmao)])` (`deps.ofertasBanco([ml, irmao])`).
  - no laço de passos `pendente` de `avancar`, antes de `revalidarPasso`, quando `item.par_de && p.tipo === 'base'`: `reconciliarPasso(p, await acao.ler(), composicao) === 'alvo'` → `marcar(i, 'confirmado')`, marca "repassado", `continue` (o `concluir` grava `etapa: 'ml_confirmado'` antes de `persistir`).
  - **Rodada 3 do Codex — vínculo e propagação:** em `revalidarPasso`, com passo `base` pendente, os ids de `vivo.relacoes` têm de ser exatamente `[item.par_irmao]` (ou `[]` sem irmão), e a linha-par exige `vivo.catalog_listing` → senão reprovação `mudou` com `MSG_PAR_MUDOU = 'O par de catálogo mudou desde o preview — refaça o preview'`. Com `par_irmao`, lê o preço vivo do irmão antes do PUT do base e de novo depois do `confirmado`: se mudou, o normal conclui com a mensagem `MSG_PROPAGOU(irmao, preço)` = `O ML levou o preço também para ${irmao} (R$ X)`; a linha-par termina `erro` com `MSG_PROPAGOU_NORMAL(preço) = 'O ML propagou o preço do catálogo para o anúncio normal (R$ X) — confira no ML'`.
  - `persistir`: `if (item.par_de) return gravar({ status: 'aplicado', etapa: null, mensagem: repassado ? MSG_JA_REPASSADO : null })`.
  - Reverter (`op.origem_id`) da linha-par: quando `decidirReajuste` devolve `mudou` por preço, lê o vivo do `par_de`; preço igual ao do catálogo → mensagem `MSG_PAR_SINCRONIZADO(preço)`.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run supabase/functions/_shared/operacoes` → PASS.
- [ ] **Step 5:** Commit `feat(reajuste): execução da linha-par de catálogo`.

### Task 5: Tela do preview

**Files:**
- Modify: `src/lib/reajuste.ts` (`ItemPreview` + `par_de`, `par_catalogo`)
- Modify: `src/components/operacoes/preview-reajuste.tsx`
- Test: `src/components/operacoes/__tests__/preview-reajuste.test.tsx`

- [ ] **Step 1: testes que falham:**
  - linha com `par_de` mostra o selo "Par de catálogo de {par_de}" e não tem campo "Novo preço de …".
  - com o normal elegível: checkbox "Incluir {par}" desabilitado e acompanha o do normal (desmarcar o normal desmarca o par); payload envia a linha-par com `incluir` igual ao do normal e `risco`/`sem_dado` próprios.
  - com o normal `sem_alteracao`: checkbox da linha-par habilitado e independente.
  - no Reverter (`origem_id`): mesma regra (acompanha o normal executável).
- [ ] **Step 2:** `pnpm vitest run src/components/operacoes/__tests__/preview-reajuste.test.tsx` → FAIL.
- [ ] **Step 3:** Implementar (componentes existentes; selo no padrão dos avisos da linha; sem `<select>` nativo).
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** Commit `feat(reajuste): par de catálogo na tela do preview`.

### Task 6: Docs, validação e entrega

- [ ] **Step 1:** Atualizar `docs/TASKS.md`, `docs/project-status.md`, `docs/reference/edge-functions.md` (operacoes-massa), `obsidian-vault/09-Logs/Changelog.md` (skill `docs-update-checklist`).
- [ ] **Step 2:** `pnpm preflight` → verde.
- [ ] **Step 3:** Revisão independente (Codex Sol, effort high, read-only) do diff da branch + design; corrigir achados reais.
- [ ] **Step 4:** push → CI verde → merge fast-forward na `main` → `supabase db push` → `supabase functions deploy operacoes-massa` (+ qualquer outra função que importe `_shared/operacoes/reajuste`, conferir com `rg -l "operacoes/reajuste" supabase/functions --glob '!**/__tests__/**'`) → conferir versões.
- [ ] **Step 5:** Teste real (só a ida — consultor Grok P2=A): Publicados (Hairfly) → MLB5322348511 → Definir R$ 43,90 → preview com as 2 linhas → confirmar → conferir no ML os dois itens em 43,90 e o banco (`preco_publicacao` do normal, linha-par `aplicado`, mensagem dela diz se o ML repassou). Registrar resultado (sincroniza ou não) na emenda do ADR.
