# Título de cosmético pelo nome da planilha (ADR-0213) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Em família de cosmético (raiz ML `MLB1246` sem `COLOR`/`MAIN_COLOR`), o título parte do nome da planilha com normalização determinística; o resto do sistema fica byte a byte igual.

**Architecture:** Função pura nova `tituloBeleza` em `_shared/ai/titulo-beleza.ts`; predicado `ehRamoBeleza` em `_shared/cor/decisao-beleza.ts`; os dois handlers leem schema+raiz uma vez (já liam para a fase 1, agora sem depender de cor candidata) e, no ramo, usam `tituloBeleza` antes de `diagnosticarTitulo`, que fica intocado. Descrição do ramo troca o cabeçalho 🧵 por 🧴.

**Tech Stack:** Deno Edge Functions (Supabase), TypeScript, vitest, `deno check`.

**Spec:** `docs/superpowers/specs/2026-12-03-titulo-beleza-nome-planilha-design.md` · **ADR:** `docs/decisions/0213-titulo-de-cosmetico-pelo-nome-da-planilha.md`

## Global Constraints

- Fora do ramo (raiz ≠ `MLB1246`, schema vazio, schema com `COLOR`/`MAIN_COLOR`, raiz/schema não lidos no prazo, kit, grade): `diagnosticarTitulo` chamado com os MESMOS argumentos de hoje. `titulo-golden.test.ts` intacto (nunca `-u`).
- Teto: `TITULO_MAX = 60` (`_shared/ai/titulo-montar.ts:6`).
- Nunca inventar palavra: todo token do título vem do nome da planilha, exceto a medida, que só entra se aparecer no nome ou na descrição da planilha.
- Sem chamada de IA nova; sem migration.
- Prazo da leitura schema+raiz: `comPrazo(..., 4000, fallback)` (o mesmo da fase 1).
- `HAIR_TONE` entra no ramo; `COLOR`/`MAIN_COLOR` saem (`categoriaAceitaCor`, `_shared/cor/sem-atributo.ts`).
- Fase 1 (veto de cor, `removerBlocoCorExato`) continua como está.

## Review Focus

1. Nome todo em maiúsculas ("BOX SOS ANTIQUEDA") → "Box SOS Antiqueda" (sigla da lista fica). Teste no Task 1.
2. Medida da IA diferente da do nome (nome "300ml", slot "250ml") → nada acrescentado; slot com medida que não está na fonte → nada acrescentado. Teste no Task 1.
3. Conector/símbolo no nome ("Shampoo + condicionador Tanox Trat Pós Química 2000ml") → "Shampoo + Condicionador Tanox Trat Pós Química 2000ml". Teste no Task 1.
4. Leitura de raiz/schema que falha ou estoura o prazo → título idêntico ao de hoje (e veto da fase 1 neutro). Teste no Task 2.
5. Geração e regeneração da mesma família no ramo → mesmo título (mesma função, mesmas entradas). Teste no Task 2.

---

### Task 1: `tituloBeleza` — função pura e golden de cosmético

**Files:**
- Create: `supabase/functions/_shared/ai/titulo-beleza.ts`
- Test: `supabase/functions/_shared/ai/__tests__/titulo-beleza.test.ts`

**Interfaces:**
- Produces: `export function tituloBeleza(nomePai: string, a: { descricaoPai: string; produto: string; medida: string }): string | null` — `produto`/`medida` são os slots da IA (`TituloSlots.produto`, `.medida`); `null` = usar o caminho atual.
- Produces: `export const SIGLAS_BELEZA: readonly string[]` (começa com `SOS`, `BTX`, `FPS`, `UV` — nunca `UVA`: "Brilho Uva" é a fruta), `export const DISPENSAVEIS_BELEZA` (ordem: `Creme` só quando logo após `Coloração`; `Profissional`).

- [ ] **Step 1: Write the failing tests** — `describe('tituloBeleza')`, `it.each` com `[nome, slots, esperado]`:

```ts
const s = (produto = '', medida = '') => ({ descricaoPai: '', produto, medida });
// os 5 aprovados pelo Diego (spec, tabela "Decisões")
['Condicionador Cachos Supremos (MEGA VOLUME) 500ml', s('Condicionador'), 'Condicionador Cachos Supremos Mega Volume 500ml'],
['BOX SOS Cronograma Capilar Reconstrução', s('Box'), 'Box SOS Cronograma Capilar Reconstrução'],
['Coloração Creme Colore 12.11 - Louro Extra Claro Cinza Intenso 125g', s('Coloração'), 'Coloração Colore 12.11 Louro Extra Claro Cinza Intenso 125g'],
['Máscara Mel de Cenoura 250g', s('Máscara'), 'Máscara Mel de Cenoura 250g'],
['Pó Descolorante desColore Camomila 20g', s('Pó Descolorante'), 'Pó Descolorante desColore Camomila 20g'],
// identidade e limpeza
['BOX SOS Cronograma Capilar Hidratação', s('Box'), 'Box SOS Cronograma Capilar Hidratação'],
['BOX SOS ANTIQUEDA', s('Box'), 'Box SOS Antiqueda'],
['Creme para Pentear Multifuncional GreenMax 300ml', s('Creme para Pentear'), 'Creme para Pentear Multifuncional GreenMax 300ml'],
['Coloração Creme Colore 6.65 - Cereja 125g', s('Coloração'), 'Coloração Creme Colore 6.65 Cereja 125g'],
['Creme 2 em 1 para pentear e hidratar BRILHO UVA 1kg', s('Creme'), 'Creme 2 em 1 para Pentear e Hidratar Brilho Uva 1kg'],
['Condicionador Cachos Cachos Supremos 500ml', s('Condicionador'), 'Condicionador Cachos Supremos 500ml'],
['PROMOÇÃO - Shampoo Tanox Pop Rainha dos Cachos Hair Fly 500ml', s('Shampoo'), 'Shampoo Tanox Pop Rainha dos Cachos Hair Fly 500ml'],
['Tanox Pop Rainha dos Cachos 1kg - Creme para pentear', s('Creme para Pentear'), 'Creme para Pentear Tanox Pop Rainha dos Cachos 1kg'],
['Ativador Cachos Supremos - Definição 900g', s('Ativador'), 'Ativador Cachos Supremos Definição 900g'],
['Shampoo + condicionador Tanox Trat Pós Química 2000ml', s('Shampoo'), 'Shampoo + Condicionador Tanox Trat Pós Química 2000ml'],
['Keratina líquida Tanox Trat 100ml', s('Keratina'), 'Keratina Líquida Tanox Trat 100ml'],
// medida
['BOX SOS ANTIQUEDA', { descricaoPai: 'Shampoo 300ml e condicionador 300ml', produto: 'Box', medida: '300ml' }, 'Box SOS Antiqueda 300ml'],
['Shampoo Natuplant Café 300ml', s('Shampoo', '250ml'), 'Shampoo Natuplant Café 300ml'],
['BOX SOS ANTIQUEDA', s('Box', '300ml'), 'Box SOS Antiqueda'], // 300ml não está na fonte → não entra
// null → caminho atual
['', s('Shampoo'), null],
['Shampoo', s('Shampoo'), null],                          // < 2 palavras
['Natuplant 300ml', s('Shampoo'), null],                  // nome não descreve o produto
// 61+ caracteres sem dispensável que resolva
['Shampoo Hidratante Reconstrutor Antiquebra Nutritivo Fortalecedor 300ml', s('Shampoo'), null],
```

Mais dois `it`: (a) resultado nunca passa de 60 (`toBeLessThanOrEqual(60)` em todos os não-nulos do `it.each`); (b) todo token do resultado sem dígito aparece no nome (sem caixa/acento), exceto a medida acrescentada.

- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/ai/__tests__/titulo-beleza.test.ts` → FAIL (módulo não existe).

- [ ] **Step 3: Implement `tituloBeleza`** seguindo os 8 passos do spec ("Desenho › tituloBeleza"), nesta ordem: promoção → parênteses → separador " - "/" – " (direita começa pela 1ª palavra de `produto`, sem caixa/acento → vai para a frente; senão vira espaço) → caixa (toda-maiúscula → Inicial, exceto `SIGLAS_BELEZA`; caixa mista intacta; conectores `de da do dos das e para com em` minúsculos exceto 1ª palavra; minúscula → Inicial; tokens com dígito intactos; símbolos como `+` intactos) → repetição em sequência → medida (só se nome sem medida e `medida` aparece no nome/descrição, mesmo número e unidade, sem caixa) → teto 60 via `DISPENSAVEIS_BELEZA` → sanidade (`null` se vazio, < 2 palavras, ou nenhuma palavra de `produto` no resultado). Regex de medida: reaproveitar o que `_shared/ai/titulo*.ts` já usa para medida, se houver; senão `/\b\d+(?:[.,]\d+)?\s?(?:ml|l|g|kg|mg)\b/i`.

- [ ] **Step 4:** mesmo comando → PASS.

- [ ] **Step 5: Commit** — `feat(titulo): tituloBeleza — título de cosmético pelo nome da planilha (ADR-0213)`.

---

### Task 2: Roteamento nos handlers

**Files:**
- Modify: `supabase/functions/_shared/cor/decisao-beleza.ts` (novo `ehRamoBeleza`)
- Modify: `supabase/functions/process-familia/index.ts:629-665` (leitura schema+raiz e escolha do título)
- Modify: `supabase/functions/regenerar-copy-familia/index.ts:80-125` (idem)
- Test: `supabase/functions/_shared/cor/__tests__/decisao-beleza.test.ts`, `supabase/functions/process-familia/__tests__/veto-cor.test.ts` (ou novo `titulo-beleza.test.ts` ao lado, seguindo o mock existente), `supabase/functions/regenerar-copy-familia/__tests__/veto-cor.test.ts` (idem)

**Interfaces:**
- Consumes: `tituloBeleza` (Task 1).
- Produces: `export function ehRamoBeleza(schema: AtributoSchema[], raizId: string | null): boolean` = `raizId === RAIZ_BELEZA && schema.length > 0 && !categoriaAceitaCor(schema)`.

- [ ] **Step 1: Failing tests.**
  - `ehRamoBeleza`: `([BRAND], 'MLB1246') → true`; `([BRAND, HAIR_TONE], 'MLB1246') → true`; `([BRAND, COLOR], 'MLB1246') → false`; `([MAIN_COLOR], 'MLB1246') → false`; `([], 'MLB1246') → false`; `([BRAND], 'MLB1368') → false`; `([BRAND], null) → false`.
  - process-familia: categoria do ramo (mocks: schema `[BRAND]`, raiz `MLB1246`), sem cor candidata, `nome_pai = 'BOX SOS ANTIQUEDA'`, slots `produto: 'Box'` → `familias.titulo_ml === 'Box SOS Antiqueda'` e `diagnosticarTitulo` não chamado.
  - process-familia: schema com `COLOR` (franja) → `diagnosticarTitulo` chamado e título = o do mock.
  - process-familia: leitura de raiz rejeita / passa de 4 s (fake timers) → `diagnosticarTitulo` chamado com os mesmos argumentos de hoje (`toHaveBeenCalledWith` do objeto atual, `coresVetadas: []`).
  - process-familia: ramo, mas `tituloBeleza` devolve `null` (nome `'Natuplant 300ml'`) → `diagnosticarTitulo` chamado.
  - regenerar-copy-familia: mesma família do ramo → resposta com o mesmo título do worker (`'Box SOS Antiqueda'`); kit (`ehFamiliaDeKit`) → caminho atual.
  - Os testes de veto de cor existentes continuam passando sem alteração de expectativa.

- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/cor supabase/functions/process-familia supabase/functions/regenerar-copy-familia` → FAIL nos novos.

- [ ] **Step 3: Implement.**
  - Nos dois handlers, extrair a leitura que hoje está dentro do `comPrazo` da fase 1 para uma leitura única `{ schema, raizId }`, feita quando há token/conexão e categoria válida e a família não é kit — **independente de haver cor candidata** — com `comPrazo(..., 4000, { schema: [], raizId: null })`. `schemaFinal` continua sendo reaproveitado quando o id confere. A raiz passa a ser lida sempre que o schema foi lido.
  - `decisao` (fase 1) passa a usar esse resultado: `candidatas.length ? decidirCorBeleza({ schema, raizId, … }) : neutra` — mesmas entradas que hoje, então mesma saída.
  - Antes do `try` do título: `const tituloRamo = ehRamoBeleza(schema, raizId) && !grade ? tituloBeleza(nomePai, { descricaoPai, produto: slots.produto, medida: slots.medida }) : null`. Se não nulo: `tituloFinal = tituloRamo; tituloDescartes = []` (o spec sugeria um descarte-marcador, mas `DescarteTitulo` exige `slot`/`etapa`; lista vazia evita mexer no tipo compartilhado); senão o `diagnosticarTitulo` atual, sem mudança. `grade` = a mesma expressão `tamanhosDaGradeCopy(...) !== null` já usada.
  - Em process-familia, kit já não chega aqui (recusado em `:91`); em regenerar, usar `ehFamiliaDeKit(familia)` como já faz para `candidatas`.

- [ ] **Step 4:** mesmo comando + `pnpm vitest run supabase/functions/_shared/ai` (golden intacto) + `cd supabase/functions && deno check process-familia/index.ts regenerar-copy-familia/index.ts` → tudo verde.

- [ ] **Step 5: Commit** — `feat(process-familia,regenerar-copy): título de cosmético pelo nome no ramo Beleza (ADR-0213)`.

---

### Task 3: Emoji 🧴 na descrição do ramo

**Files:**
- Modify: `supabase/functions/_shared/ai/copywriter-prompt.ts:375` (`EMOJIS_CABECALHO` ganha 🧴)
- Modify: `src/lib/kit.ts` (`EMOJI_CABECALHO` ganha 🧴)
- Modify: `supabase/functions/_shared/ai/copywriter-kit-prompt.ts:127` (`RE_EMOJI_SECAO` ganha 🧴)
- Modify: `supabase/functions/_shared/cor/decisao-beleza.ts` (nova `trocarEmojiIntroBeleza`)
- Modify: os dois handlers (aplicar no ramo, depois do pós-processamento; no worker, depois de `removerBlocoCorExato`)
- Test: `decisao-beleza.test.ts`, testes dos handlers, `src/lib/__tests__/kit*.test.ts` existente

**Interfaces:**
- Produces: `export function trocarEmojiIntroBeleza(descricao: string): string` — troca o 🧵 só da 1ª linha que começa com `🧵` por `🧴`; nada mais muda.

- [ ] **Step 1: Failing tests.** `trocarEmojiIntroBeleza('🧵 HIDRATAÇÃO\n\nTexto 🧵\n\n🧵 OUTRA')` → `'🧴 HIDRATAÇÃO\n\nTexto 🧵\n\n🧵 OUTRA'`; sem 🧵 → idêntico. `ehCabecalho('🧴 HIDRATAÇÃO PROFUNDA') === true`; `formatarDescricao` separa a seção 🧴 como separa a 🧵. Kit: `descricaoDoKit` com intro 🧴 reconhece o cabeçalho (mesmo caso dos testes atuais com 🧵). Handler do ramo: `descricao_ml` começa com 🧴; fora do ramo: 🧵 intacto.
- [ ] **Step 2:** rodar os testes → FAIL.
- [ ] **Step 3:** implementar (as três listas + função + chamada no ramo nos dois handlers).
- [ ] **Step 4:** `pnpm vitest run supabase/functions/_shared src/lib supabase/functions/process-familia supabase/functions/regenerar-copy-familia` → PASS; `deno check` nos dois handlers.
- [ ] **Step 5: Commit** — `feat(descricao): cabeçalho 🧴 na introdução de cosmético (ADR-0213)`.

---

### Task 4: Censo só leitura do título de cosmético

**Files:**
- Create: `scripts/censo-titulo-beleza/index.ts` (+ `.gitignore` com `resultado.md` e `slots.json`)

**Interfaces:**
- Consumes: `tituloBeleza`, `ehRamoBeleza`, `diagnosticarTitulo`; padrão de `scripts/censo-cor-beleza/index.ts` (SQL via `supabase db query --linked`, categorias pela API pública do ML, `.env.local` sem imprimir segredo, IA com teto e cache em `slots.json`).

- [ ] **Step 1:** script lê toda família com categoria; resolve schema/raiz por categoria; para as do ramo gera os slots pela IA de produção (teto 400 chamadas, cache) e calcula título atual (`diagnosticarTitulo`, como o worker) × novo (`tituloBeleza` ou fallback).
- [ ] **Step 2:** `resultado.md` (fora do git): por organização — famílias com categoria, no ramo, com título diferente; tabela atual → novo das que mudam; lista das que caíram em `null`; **bloqueio** se alguma família de Avil ou Zaven estiver no ramo ou mudar.
- [ ] **Step 3:** rodar; esperado: Avil 0 e Zaven 0 no ramo; tabela de cosmético para o Diego.
- [ ] **Step 4:** `npx eslint scripts/censo-titulo-beleza/index.ts` sem erro; copiar `resultado.md` para `~/Desktop/IA/censos-privados/2026-12-03-titulo-beleza/`.
- [ ] **Step 5: Commit** só do script e do `.gitignore` — `test(censo): censo do título de cosmético (ADR-0213)`.

---

### Task 5: Docs, revisão e entrega

- [ ] ADR-0213: status → Aceito (com data, main e versões) após o deploy; `docs/decisions/README.md` e `obsidian-vault/04-Decisões/Índice de ADRs.md` com o novo status.
- [ ] `docs/reference/edge-functions.md` (entradas de `process-familia` e `regenerar-copy-familia`), `docs/TASKS.md` (seção nova no topo), skill `docs-update-checklist`.
- [ ] `pnpm preflight` verde.
- [ ] Revisão independente do diff (Codex, modelo mais recente `gpt-N.M-sol`/`astra`, read-only) até APROVAR.
- [ ] **Aprovação escrita do Diego** da tabela do censo (Task 4). Sem ela, não há merge.
- [ ] Push → CI verde → fast-forward na `main`.
- [ ] Deploy: toda função que importa `_shared/ai/copywriter-prompt.ts`, `copywriter-kit-prompt.ts`, `titulo-beleza.ts` ou `_shared/cor/decisao-beleza.ts` (listar com `grep -rl` em `supabase/functions/*/index.ts` e imports transitivos de `_shared`; no mínimo `process-familia`, `regenerar-copy-familia`, `gerar-texto-kit`, `publicar-split-ml`); conferir versão ativa. Front (`src/lib/kit.ts`) sai pelo deploy da Vercel no push da `main`.
- [ ] Fumaça: Diego regenera pela tela 2–3 famílias de cosmético (ex.: os boxes SOS) e confere título e 🧴.
- [ ] Apagar branch e worktree; `git pull --ff-only` no checkout principal; Graphify `update` + poda.
