# Galeria IA para produto sem cor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Liberar a Galeria IA para anúncios de produto sem cor (`variacoes.cor = null`, ADR-0198), hoje travados com "Gerar todas" desabilitado.

**Architecture:** O anúncio sem cor passa a ter uma cor fixa chamada `Único` dentro da galeria. A troca fica num único ponto (`_shared/galeria/anuncio.ts`). As tabelas da galeria gravam o texto `Único` (`cor text not null` continua valendo, sem migration). Dois ajustes evitam efeitos colaterais: o sentinela não entra na trava "cor no texto" do planejador e não vai literal para o prompt da imagem. Na tela, aparece "Produto único" no lugar do seletor de cor.

**Tech Stack:** Deno Edge Functions (Supabase), React + TS, vitest.

**Spec:** diagnóstico desta sessão (28/11): MLB8070532208 (Hairfly, SKU `00132446`, `cor = null`). `coresDoAnuncio` descarta cor vazia → `cores = []` → `nTodas = 0` → botão desabilitado (`src/components/galeria/painel-imagens.tsx:346`). Opção aprovada pelo Diego: sentinela `Único` (o rótulo que o ML já mostra nesses anúncios).

**Classificação (§0.1):** **Crítica.** Toca a cobrança por imagem (R$ 0,50) e a aplicação de fotos em anúncio real no ML.
- Implementação: subagente **Sonnet 5.5, effort medium**, uma task por vez.
- Revisão crítica obrigatória: **Codex Sol** (maior `gpt-N.M-sol` em `codex debug models`), effort high, read-only, só com o diff e os arquivos relacionados, `< /dev/null`.
- Validações determinísticas (`pnpm preflight`) antes da revisão.

## Global Constraints

- Constante única no backend: `export const COR_PRODUTO_UNICO = 'Único'` em `supabase/functions/_shared/galeria/anuncio.ts`. No front, a mesma string vem como constante em `src/lib/galeria/api.ts`. Não pode haver literal `'Único'` espalhado.
- Sem migration e sem mudar o contrato das edges. `cores` continua `string[]` e só passa a conter `'Único'`.
- Comparação de cor continua com `trim()` (igual a hoje).
- Nunca editar anúncio publicado fora do fluxo do app. O aceite real é feito pelo Diego pela tela.
- Mudança em `_shared/galeria/` → redeploy de todas as edges `galeria-*` + conferência da versão (o CI não deploya).
- Textos de UI em pt-BR. Dropdown: só `Select` de `src/components/ui/select.tsx` (não muda aqui).

## Review Focus

1. **Família com SKUs com cor e um SKU sem cor** (legado misto): lista `['Azul', 'Único']`, e `skusDaCor('Único')` devolve só o SKU sem cor. Teste na Task 1.
2. **Cor real gravada como `'Único'` e outro SKU com `null`**: os dois caem na mesma "cor" da galeria. Comportamento aceito, coberto pelo teste da Task 1.
3. **Plano da IA com texto "uso único" / "frasco único"**: não pode ser recusado como `cor_no_texto`. Teste na Task 2.
4. **Prompt da imagem**: nunca pode conter `Único` como cor. Teste na Task 2.
5. **Anúncio com `cores = []` por outro motivo** (SKU sem variação publicada): a tela continua como hoje. Fora de escopo, sem teste novo.

---

### Task 1: Sentinela `Único` em `coresDoAnuncio` / `skusDaCor`

**Files:**
- Modify: `supabase/functions/_shared/galeria/anuncio.ts:110-119`
- Create: `supabase/functions/_shared/galeria/__tests__/anuncio-sem-cor.test.ts`

**Interfaces:**
- Produces: `COR_PRODUTO_UNICO: 'Único'`; `coresDoAnuncio(a: AnuncioGaleria): string[]` e `skusDaCor(a: AnuncioGaleria, cor: string): string[]`, ambas tratando cor `null`/vazia como `COR_PRODUTO_UNICO`. Helper interno `corDaGaleria(cor: string | null | undefined): string` (não exportado).

- [ ] **Step 1: Escrever o teste que falha** (`anuncio-sem-cor.test.ts`, `AnuncioGaleria` montado à mão, sem admin):
  - `coresDoAnuncio` de um anúncio com 1 SKU `cor: null` → `['Único']`
  - mesmo anúncio: `skusDaCor(a, 'Único')` → `['00132446']`
  - misto `{A: 'Azul', B: null, C: '  '}` → `coresDoAnuncio` = `['Azul', 'Único']`; `skusDaCor(a, 'Único')` = `['B', 'C']`; `skusDaCor(a, 'Azul')` = `['A']`
  - SKU sem entrada em `porSku` continua fora de `coresDoAnuncio` (hoje `?? ''` faz ele sumir). Teste: `skus: ['X']`, `porSku: {}` → `[]`.
- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/galeria/__tests__/anuncio-sem-cor.test.ts` → FAIL (`[]` ≠ `['Único']`).
- [ ] **Step 3: Implementar.** `corDaGaleria = (c) => c?.trim() || COR_PRODUTO_UNICO`. `coresDoAnuncio` filtra os SKUs com `a.porSku[s]` presente e mapeia por `corDaGaleria`. `skusDaCor` compara `corDaGaleria(a.porSku[s]?.cor) === cor.trim()`, só para SKU com `porSku`.
- [ ] **Step 4:** mesmo comando → PASS. Depois `pnpm vitest run supabase/functions/_shared/galeria` → toda a suíte da galeria verde (nenhuma regressão em `referencias`, `alvos`, `vigencia`, `aplicar`).
- [ ] **Step 5:** commit `fix(galeria-ia): produto sem cor vira a cor "Único" na galeria`.

### Task 2: Planejador e prompt não tratam `Único` como cor

**Files:**
- Modify: `supabase/functions/_shared/galeria/plano-vigente.ts:90` (chamada do `planejar`)
- Modify: `supabase/functions/_shared/galeria/plano.ts:109-116` (`montarPromptImagem`)
- Test: `supabase/functions/_shared/galeria/__tests__/plano.test.ts`, `plano-vigente.test.ts`

**Interfaces:**
- Consumes: `COR_PRODUTO_UNICO` (Task 1).
- Produces: `montarPromptImagem(plano, posicao, cor)` com a mesma assinatura. Com `cor === COR_PRODUTO_UNICO`, `{{COR}}` vira `'na cor original da foto de referência'`.

- [ ] **Step 1: Testes que falham:**
  - `plano.test.ts`: um plano cujo prompt da posição 1 é `'Frasco {{COR}} sobre mesa'` → `montarPromptImagem(plano, 1, 'Único')` não contém `'Único'` e contém `'na cor original da foto de referência'`. Com `'Azul'`, o resultado continua contendo `'Frasco Azul'` (regressão).
  - `plano-vigente.test.ts`: `garantirPlano` com anúncio sem cor e `planejar` falso (`vi.fn`) → o `cores` recebido pelo `planejar` é `[]`. `dados.total_de_cores` continua `1`.
- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/galeria/__tests__/plano.test.ts supabase/functions/_shared/galeria/__tests__/plano-vigente.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Em `plano-vigente.ts:90`, passar `cores: cores.filter((c) => c !== COR_PRODUTO_UNICO)` para o `planejar`. `filtrarFicha` e `total_de_cores` não mudam. Em `montarPromptImagem`, trocar o valor do `replaceAll` quando `cor === COR_PRODUTO_UNICO`.
- [ ] **Step 4:** mesmo comando → PASS. Depois `pnpm vitest run supabase/functions/_shared/galeria` → verde.
- [ ] **Step 5:** commit `fix(galeria-ia): "Único" não vai ao prompt nem trava texto do plano`.

### Task 3: Tela mostra "Produto único" no lugar do seletor

**Files:**
- Modify: `src/lib/galeria/api.ts` (exportar `COR_PRODUTO_UNICO = 'Único'`)
- Modify: `src/pages/GaleriaIA.tsx:116-124` (bloco do `Select`)
- Test: `src/pages/__tests__/GaleriaIA.test.tsx`

**Interfaces:**
- Consumes: resposta do `listar` com `cores: ['Único']` (Tasks 1–2).

- [ ] **Step 1: Teste que falha** em `GaleriaIA.test.tsx`, seguindo o mock de `listar` que já existe no arquivo: `cores: ['Único']`, 1 posição disponível, nenhuma imagem →
  - `queryByRole('combobox', { name: 'Cor das imagens' })` é `null`
  - `getByText('Produto único')` existe
  - o botão `/Gerar todas \(1 imagem/` está habilitado
- [ ] **Step 2:** `pnpm vitest run src/pages/__tests__/GaleriaIA.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.** `const produtoUnico = cores.length === 1 && cores[0] === COR_PRODUTO_UNICO`. Se for produto único, renderizar `<span className="text-sm text-muted-foreground">Produto único</span>`; senão, o `Select` atual (condição `cores.length > 0` mantida).
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** commit `feat(galeria-ia): tela de produto único sem seletor de cor`.

### Task 4: Emenda ao ADR, validação, revisão e deploy (orquestrador, não subagente)

**Files:**
- Modify: `docs/decisions/0203-galeria-imagem-inteira-do-gerador.md` (nova seção "Emenda — produto sem cor (28/11)": sentinela `Único`, fora da trava do planejador, troca no prompt, sem migration, motivo ADR-0198)
- Docs vivos conforme a skill `docs-update-checklist`

- [ ] **Step 1:** `pnpm preflight` → verde (lint, deno check, tsc, build, vitest).
- [ ] **Step 2: Revisão crítica.** Resolver o Sol com `codex debug models`, depois `codex exec -m <sol> -c model_reasoning_effort=high -s read-only "<objetivo + git diff main...HEAD>" < /dev/null`. Corrigir os achados reais e rodar o Step 1 de novo.
- [ ] **Step 3:** commit da emenda + docs. Push da branch, CI verde (`frontend`, `backend-lint`), merge fast-forward na `main` **só com OK do Diego**.
- [ ] **Step 4: Deploy** depois do push confirmado: `supabase functions deploy galeria-imagens galeria-gerar galeria-worker galeria-aprovar galeria-aplicar galeria-aplicar-worker galeria-despachante galeria-pendentes galeria-retencao --project-ref txvncrgkoynoxwopfkbp` (o `verify_jwt` vem do `supabase/config.toml`). Conferir versão e `verify_jwt` de cada uma depois.
- [ ] **Step 5: Aceite real (Diego):** abrir Publicados → MLB8070532208 → Galeria IA → "Produto único" aparece, "Gerar todas (7 imagens · R$ 3,50)" habilitado (ou N conforme posições disponíveis). Gerar 1 imagem e conferir se ela respeita o rótulo/cor do frasco. Aprovar e aplicar segue o fluxo normal, com revisão humana.
- [ ] **Step 6:** atualizar a memória/vault (projeto Galeria da cor) e remover a worktree e a branch depois do merge.
