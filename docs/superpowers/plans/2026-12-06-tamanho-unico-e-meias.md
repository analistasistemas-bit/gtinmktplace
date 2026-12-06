# Tamanho único e grades de meia — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O cadastro em grade de Roupa passa a oferecer 4 grades novas: Tamanho único, Meia adulto, Meia infantil por idade e Meia infantil por numeração. Elas publicam no ML conforme os fatos medidos no Spike 051 §14.

**Architecture:** A fonte única das grades é `_shared/produto/tipos-produto-valores.ts`. Quase tudo (whitelist da edge, gênero × grade, UI do cadastro) lê de lá e muda sozinho. A publicação muda em `_shared/ml/size-chart.ts`:
- `unico` ganha um chart de 1 linha ("Único", com equivalência P/M/G e a medida do M).
- `SOCKS` entra como domínio sem guia.
- `dominioAceitaGrade` amarra meia a `SOCKS`.

Uma migration só amplia os 2 CHECKs de `grade_tamanho`.

**Tech Stack:** Deno edge functions (Supabase), React + Vite, vitest, Postgres (Supabase CLI).

**Spec:** `docs/decisions/0220-tamanho-unico-e-grades-de-meia.md` + `docs/spikes/051-guia-tamanhos-ml-api.md` §14.

## Global Constraints

- Ids de grade, que viram valores de banco: `unico`, `meia_adulto`, `meia_idade`, `meia_numeracao`.
- Listas exatas, nesta ordem:
  - `unico`: `['Único']`
  - `meia_adulto`: `['34-38','35-39','39-43','39-44','40-46','44-46']`
  - `meia_idade`: `['2 a 4 anos','4 a 6 anos','6 a 8 anos','8 a 10 anos','10 a 12 anos']`
  - `meia_numeracao`: `['16-19','20-23','24-27','28-31','32-35']`
- Rótulos de UI: `unico` "Tamanho único" · `meia_adulto` "Meia adulto" · `meia_idade` "Meia infantil por idade" · `meia_numeracao` "Meia infantil por numeração".
- Ordem em `GRADES_DO_TIPO.roupa`: `letras, infantil, calca, unico, meia_adulto, meia_idade, meia_numeracao`. As 4 novas ficam no tipo `roupa`; `calcado` não muda.
- Gêneros: `unico` e `meia_adulto` → adulto (`masculino|feminino|unissex`). `meia_idade` e `meia_numeracao` → infantil (`meninos|meninas|sem_genero_infantil`).
- Chart do `unico`: `SIZE` = valor "Único" do schema (nunca o texto "Tamanho Único", que o ML recusa). `FILTRABLE_SIZE` = valores P, M e G do schema. Medida = a do `M` da tabela do domínio: peito `CONTORNO_PEITO_CM.M` (96), quadril `tabelaQuadril(genero).M` (102 fem / 100 masc e unissex).
- Migrations só via `supabase migration new` + `supabase db push` (ADR-0043). Nada de anúncio publicado é alterado (ADR-0220 item 4).
- Sem select nativo: a UI reaproveita o `Select` já usado no dialog.

## Review Focus

1. **Meia em categoria que não é `SOCKS`** (ex.: a IA escolheu "Roupa íntima"): falha alta e clara antes de publicar, nunca publica com tamanho "39-43" num vestido. Teste em `dominioAceitaGrade` (Task 3).
2. **Letras/Infantil/Calça numa categoria `SOCKS`**: recusado. Hoje `SOCKS` nem era suportado; incluí-lo como sem guia não pode abrir essa porta. Teste na Task 3.
3. **"Único" com gênero infantil** (payload forjado ou UI): `cadastrar-produto` recusa com 400, via `generosDaGrade`. Teste na Task 1.
4. **Cache de chart antigo**: a chave `(connection, domain, genero, grade='unico')` é nova, então não colide com o chart Letras do mesmo domínio. Teste: `garantirChart` com grade `unico` consulta o cache com `grade_tamanho='unico'` (Task 3).
5. **Nome do chart com acento** ("Único"): o ML já recusou `_` no nome, e acento não foi testado. `nomeChart` remove os acentos. Teste na Task 3.

---

### Task 1: Valores canônicos das grades novas

**Files:**
- Modify: `supabase/functions/_shared/produto/tipos-produto-valores.ts` (tipos, listas, `tamanhosDaGrade`, `generosDaGrade`, comentário de `TAMANHOS_ROUPA` sobre "Tamanho Único" passa a apontar ADR-0220)
- Modify: `src/lib/tamanhos.ts` (reexporta as listas novas; `ROTULO_GRADE` com os 4 rótulos)
- Test: `supabase/functions/_shared/produto/__tests__/grades.test.ts`, `supabase/functions/_shared/produto/__tests__/validar.test.ts`

**Interfaces:**
- Produces: `export type GradeTamanho = 'letras'|'infantil'|'calca'|'calcado'|'unico'|'meia_adulto'|'meia_idade'|'meia_numeracao'`; `export const TAMANHO_UNICO`, `TAMANHOS_MEIA_ADULTO`, `TAMANHOS_MEIA_IDADE`, `TAMANHOS_MEIA_NUMERACAO` (as const); `GRADES_MEIA: readonly GradeTamanho[] = ['meia_adulto','meia_idade','meia_numeracao']`; `GRADES_VALIDAS` com as **8** grades. Ela é lida por `categoria-familia.ts:12`, `publicar-familia-up.ts:137` e `cadastrar-produto/processar.ts:108`, e o TypeScript **não** acusa lista incompleta (revisão Codex #1).

- [ ] **Step 1: Testes que falham**, em `grades.test.ts`:
  - `tamanhosDaGrade('unico')` → `['Único']`
  - `tamanhosDaGrade('meia_idade')[0]` → `'2 a 4 anos'`
  - `tamanhosDaGrade('meia_numeracao')` → lista exata
  - `generosDaGrade('unico')` e `generosDaGrade('meia_adulto')` → `GENEROS_ADULTO`
  - `generosDaGrade('meia_idade')` e `generosDaGrade('meia_numeracao')` → `GENEROS_INFANTIL`
  - `GRADES_DO_TIPO.roupa` igual à ordem das Global Constraints
  - `tamanhosValidosParaTipos(['roupa'])` contém `'Único'`, `'40-46'` e `'2 a 4 anos'`
  - `gradeDaFamilia(null, ['Único'])` → `null` (grade nova nunca é inferida)
  - para cada grade nova `g`: `GRADES_VALIDAS` contém `g` e `gradeDaFamilia(g, tamanhosDaGrade(g))` → `g` (gravar e reler)

  Em `validar.test.ts`: produto com `gradeTamanho: 'unico'` e `genero: 'meninas'` gera erro de gênero, e com `'feminino'` passa.
- [ ] **Step 2:** `pnpm test -- grades validar` → FAIL.
- [ ] **Step 3: Implementar** com os valores das Global Constraints. `generosDaGrade` devolve infantil para `infantil|meia_idade|meia_numeracao`. `ROTULO_GRADE` tipado como `Record<GradeTamanho,string>` força os 4 rótulos.
- [ ] **Step 4:** `pnpm test -- grades validar tamanhos` → PASS; `pnpm build` → OK. O `Record` acusa no `tsc` qualquer mapa por grade esquecido: corrigir cada um.
- [ ] **Step 5: Commit** `feat(adr-0220): grades Tamanho único e meias nos valores canônicos`

### Task 2: Migration dos CHECKs (CRÍTICA)

**Files:**
- Create: `supabase/migrations/<timestamp>_adr220_grades_unico_e_meias.sql` (via `supabase migration new adr220_grades_unico_e_meias`)

- [ ] **Step 0:** `npm run db:check` → OK **antes** de gerar o arquivo (ele falha com migration só local).
- [ ] **Step 1: Escrever a migration.** Faz drop e recria, com o **mesmo nome**:
  - `familias_grade_tamanho_valida`: `grade_tamanho is null or grade_tamanho in (...8 valores...)`
  - `ml_size_charts_grade_tamanho_check`: `grade_tamanho in (...8 valores...)`

  Cada uma é criada `not valid` e depois recebe `alter table ... validate constraint ...`. O lock mais leve não bloqueia as escritas durante a varredura (revisão Codex #5).

  Comentário no topo: ADR-0220, nenhuma linha existente muda, sem backfill. Atualizar o `comment on column public.familias.grade_tamanho`.
- [ ] **Step 2:** `supabase db push` → aplicada.
- [ ] **Step 3:** `npm run db:check` → OK. Conferir, por tabela, `select conrelid::regclass, convalidated, pg_get_constraintdef(oid) from pg_constraint where conname in ('familias_grade_tamanho_valida','ml_size_charts_grade_tamanho_check')`: os 8 valores e `convalidated = true` nas duas.
- [ ] **Step 4: Commit** `feat(adr-0220): CHECKs de grade_tamanho aceitam unico e meias`

### Task 3: Publicação — chart do Único, SOCKS sem guia, domínio × grade

**Files:**
- Modify: `supabase/functions/_shared/ml/size-chart.ts`, `supabase/functions/_shared/categoria/resolver.ts`
- Test: `supabase/functions/_shared/ml/__tests__/size-chart.test.ts`, `supabase/functions/_shared/categoria/__tests__/resolver.test.ts`

**Interfaces:**
- Consumes: `GradeTamanho`, `GRADES_MEIA` (Task 1).
- Produces: `export function montarLinhaUnico(sizeValores, filtravelValores, cm: number, coluna: 'CHEST_CIRCUMFERENCE_FROM'|'HIP_CIRCUMFERENCE_FROM'): LinhaChart`.

- [ ] **Step 1: Testes que falham:**
  - `montarLinhaUnico(schema com Único id 6367305 e P/M/G, 96, 'CHEST_CIRCUMFERENCE_FROM')` → `attributes` = `SIZE [{id:'6367305',name:'Único'}]`, `FILTRABLE_SIZE` com os 3 ids de P, M e G (nessa ordem), `CHEST_CIRCUMFERENCE_FROM [{name:'96 cm'}]`.
  - Schema sem "Único", ou sem P, M ou G no filtrável → lança erro com "Único".
  - `dominioAceitaGrade`:
    - `('SOCKS','meia_adulto')`, `('SOCKS','meia_idade')`, `('SOCKS','meia_numeracao')` → true
    - `('DRESSES','meia_adulto')` → false
    - `('SOCKS','letras')`, `('SOCKS','unico')`, `('SOCKS','infantil')` → false
    - `('DRESSES','unico')`, `('SKIRTS','unico')`, `('JUMPSUITS_AND_OVERALLS','unico')`, `('CLOTHING_LOTS','unico')` → true
    - `('SNEAKERS','unico')` → false
  - `ATRIBUTO_TAMANHO_SEM_GUIA.SOCKS` → `'SIZE'`.
  - `nomeChart('DRESSES','feminino',['Único'])` não contém caractere acentuado.
  - `garantirChart` com grade `unico` em `DRESSES` (mock de fetch e de admin, padrão dos testes existentes):
    - o cache é consultado com `grade_tamanho='unico'`;
    - o POST manda **1 linha**, com `CHEST_CIRCUMFERENCE_FROM` `'96 cm'`;
    - em `SKIRTS` feminino manda `HIP_CIRCUMFERENCE_FROM` `'102 cm'`.
  - `mensagemForaDoSuperset(['Único'])` não fala mais em "limite do catálogo".
  - Cache com 2 linhas para `DRESSES`/feminino (`letras` e `unico`, chart ids diferentes): `garantirChart(..., ['Único'], 'unico')` devolve o chart do `unico` com a linha `Único`, sem chamar `POST /catalog/charts` (revisão Codex #4).
  - Em `resolver.test.ts` (`supabase/functions/_shared/categoria/__tests__/`): `resolverCategoria` com nome que casa o override de aviamento **e** com `grade: 'meia_adulto'` não devolve `origem: 'regex'` e vai ao preditor (revisão Codex #2).
- [ ] **Step 2:** `pnpm test -- size-chart` → FAIL.
- [ ] **Step 3: Implementar.**
  - `'SOCKS'` em `SEM_GUIA_SIZE`.
  - `dominioAceitaGrade`: se `GRADES_MEIA.includes(grade)` → `domainId === 'SOCKS'`; senão, `SOCKS` → false. `unico` aceita o mesmo que `letras` (vestuário, quadril e sem guia).
  - Em `criarChartVestuario`, `grade === 'unico'`: valida `tamanhos` ⊆ `['Único']`. A medida é `(quadril ? tabelaQuadril(genero) : CONTORNO_PEITO_CM).M`. Usa `montarLinhaUnico` e `postCatalogChart(..., ['Único'], 'SIZE', [linha])`.
  - `nomeChart` aplica `.normalize('NFD').replace(/[̀-ͯ]/g, '')`.
  - Remover `MOTIVO_UNICO` e o ramo "Único" de `mensagemForaDoSuperset`.
  - `resolver.ts` `resolverCategoria`: o override por regex só vale quando `!input.grade`, porque família em grade nunca é aviamento. Categoria manual incompatível continua falhando alto em `garantirChart` (`dominioAceitaGrade`), sem publicar.
  - Payload sem guia: nada muda. "Único" vai só por `value_name` e "2 a 4 anos" em minúsculo, ambos validados no ML real em 2026-12-06 (Spike 051 §14). `CLOTHING_LOTS` leva `CLOTHING_LOT_SIZE` "Único", texto livre (ADR-0182 D7).
- [ ] **Step 4:** `pnpm test -- size-chart categoria` → PASS.
- [ ] **Step 5: Commit** `feat(adr-0220): chart do Tamanho único e meia sem guia (SOCKS)`

### Task 4: Ordem de exibição e copy

**Files:**
- Modify: `src/lib/rotulo-variacao.ts` (`ORDEM_TAMANHO` + as 4 listas novas no fim), `src/components/reposicao/mapa-grade.tsx` (`TAMANHOS_CANONICOS` + as 4 listas), `supabase/functions/_shared/ai/copywriter-prompt.ts` (`linhaTamanhos`)
- Test: `src/lib/__tests__/rotulo-variacao.test.ts`, `supabase/functions/_shared/ai/__tests__/copywriter-grade.test.ts`

- [ ] **Step 1: Testes que falham:**
  - `ordenarVariacoesGrade` com tamanhos `['10 a 12 anos','2 a 4 anos']` → `'2 a 4 anos'` primeiro.
  - Com `['44-46','34-38']` → `'34-38'` primeiro.
  - `linhaTamanhos(['Único'])` → `'Tamanho único: equivale a P, M e G.'`
  - `linhaTamanhos(['2 a 4 anos','4 a 6 anos'])` → `'Tamanhos disponíveis: 2 a 4 anos e 4 a 6 anos.'` (sem "anos" duplicado).
- [ ] **Step 2:** `pnpm test -- rotulo-variacao copywriter-grade` → FAIL.
- [ ] **Step 3: Implementar.** A linha do Único precisa continuar casando com `atualizarSecaoTamanhos` no UPDATE: o prefixo é testado por `startsWith`, então trocar para um check que aceite os dois prefixos (`'Tamanhos disponíveis:'` e `'Tamanho único:'`).
- [ ] **Step 4:** testes → PASS; `pnpm lint` nos arquivos; `pnpm build`.
- [ ] **Step 5: Commit** `feat(adr-0220): ordem das faixas de meia e copy do Tamanho único`

### Task 5: Validação completa, deploy e docs

- [ ] **Step 1:** `pnpm preflight` → verde (portão de pré-push do projeto).
- [ ] **Step 2: Revisão independente (crítica).** `codex exec` no modelo Sol mais recente, effort high, read-only, `< /dev/null`, só com o diff + ADR-0220. Corrigir os achados confirmados.
- [ ] **Step 3:** push → CI verde (`frontend`, `backend-lint`) → merge fast-forward na `main`.
- [ ] **Step 4: Deploy** das edges que importam os módulos alterados (direta ou transitivamente): `adicionar-variacoes-familia atualizar-fiscal-familia cadastrar-produto criar-kit-variacao criar-kit-vinculado definir-categoria-familia gerar-texto-kit kit-transferencia preview-kit-virtual process-familia publish-familia-ml reconciliar-convergencia-up regenerar-copy-familia remover-publicado update-familia-ml usuarios`. Conferir os importadores transitivos de `size-chart.ts` e `copywriter-prompt.ts` com `rg -l` antes. Depois do deploy, conferir que a versão mudou.
- [ ] **Step 5: Docs:** `docs/TASKS.md`, `docs/project-status.md`. ADR-0220 com status "Aceito (no ar <data>; aceite real pendente)".
- [ ] **Step 6: UI real** (Playwright, sessão própria): o cadastro em grade mostra as 4 grades. "Único" mostra 1 chip e só gêneros adultos. "Meia infantil por idade" mostra só gêneros infantis. Print.
- [ ] **Step 7: Aceite real (Diego):** cadastrar 1 vestido Único e 1 meia na Zaven, revisar e publicar pelo fluxo normal (revisão humana obrigatória).
