# Galeria IA para produto sem cor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Liberar a Galeria IA para anúncios de produto sem cor (todas as variações vivas com `cor = null`, ADR-0198). Hoje esses anúncios ficam travados com "Gerar todas" desabilitado.

**Architecture:** O anúncio em que **nenhum** SKU vivo tem cor passa a ter uma chave de cor fixa, `(produto único)`, dentro da galeria. A chave nunca é uma cor cadastrada, mesmo padrão de `(sem cor identificada)`, e a tela mostra "Produto único". Anúncio com pelo menos uma cor cadastrada não muda em nada: mesmas cores, mesmo hash, mesmo plano, mesmos alvos. A troca fica em `_shared/galeria/anuncio.ts`. As tabelas gravam o texto `(produto único)`; o slug no Storage fica `produto-unico` (`cor text not null` vale, sem migration). Dois cuidados: o sentinela não entra na trava "cor no texto" do planejador nem na filtragem da ficha, e não vai literal ao prompt da imagem. Na tela aparece "Produto único" no lugar do seletor de cor.

**Tech Stack:** Deno Edge Functions (Supabase), React + TS, vitest.

**Spec:** diagnóstico de 28/11. MLB8070532208 (Hairfly, SKU `00132446`, `cor = null`): `coresDoAnuncio` descarta a cor vazia → `cores = []` → `nTodas = 0` → botão desabilitado (`src/components/galeria/painel-imagens.tsx:346`). Opção aprovada pelo Diego: sentinela (rótulo na tela "Produto único"). Revisão do plano feita pelo Codex `gpt-6.2-sol` (high) em 2 rodadas, as duas com veredito REVISE. Os achados estão incorporados, incluindo a troca de `Único` por `(produto único)`, que evita colisão com cor real.

**Classificação (§0.1):** **Crítica.** Toca a cobrança por imagem e a aplicação de fotos em anúncio real no ML.
- Implementação: subagente **Sonnet 5.5, effort medium**, uma task por vez.
- Revisão crítica obrigatória do código: **Codex Sol mais recente** (`codex debug models`), effort high, read-only, `< /dev/null`.
- `pnpm preflight` verde antes da revisão.

## Global Constraints

- Constante única no backend: `export const COR_PRODUTO_UNICO = '(produto único)'` em `supabase/functions/_shared/galeria/anuncio.ts`. No front, a mesma string vem como constante em `src/lib/galeria/api.ts`. Não pode haver o literal espalhado; tudo compara com a constante.
- **Sentinela só quando todos os SKUs vivos têm entrada em `porSku` e todos têm cor vazia/null.** Se houver qualquer cor cadastrada, o comportamento de hoje fica idêntico, inclusive ignorando SKUs sem cor. Isso elimina a troca de plano em anúncio misto. Uma cor real `Único` continua cor normal: vai literal ao prompt, aparece no seletor e usa referências próprias.
- Para anúncio com cor, nada que entra em `dados_hash`, `fatos_hash` ou nas chaves de referência pode mudar. Os planos aprovados existentes continuam valendo.
- Sem migration e sem mudar o contrato das edges (`cores: string[]`).
- Nunca editar anúncio publicado fora do fluxo do app. O aceite real é do Diego pela tela, com prévia antes da escrita.
- Mudança em `_shared/` → redeploy de **todos os importadores transitivos**, na ordem da Task 4.

## Review Focus

1. **Anúncio misto (`Azul` + SKU `null`)**: continua `['Azul']`, com `skusDaCor(a, COR_PRODUTO_UNICO) = []`. Teste na Task 1.
2. **Cor real `'Único'`**: segue cor normal no anúncio, no prompt (`'Frasco Único'`) e na tela (seletor). Testes nas Tasks 1, 2 e 3.
3. **Texto do plano com "USO ÚNICO" / "frasco único"** passa no validador real (`validarPlano`), sem `cor_no_texto`. Teste na Task 2.
4. **Molde `na cor {{COR}}`** não vira "na cor na cor …" nem leva o sentinela ao prompt. Teste na Task 2.
5. **Item com `variations_migration_pending`**: `galeria-gerar` recusa com `migracao_pendente` antes de reservar ou cobrar, igual à `galeria-aplicar`. Teste na Task 2c. O corpo do PUT do item plano (só `pictures`) é testado na Task 2b.

---

### Task 1: Sentinela em `coresDoAnuncio` / `skusDaCor`

**Files:**
- Modify: `supabase/functions/_shared/galeria/anuncio.ts:110-119`
- Create: `supabase/functions/_shared/galeria/__tests__/anuncio-sem-cor.test.ts`
- Test: `supabase/functions/_shared/galeria/__tests__/alvos.test.ts` (um caso novo)

**Interfaces:**
- Produces: `COR_PRODUTO_UNICO = '(produto único)'`; `ehProdutoSemCor(a: AnuncioGaleria): boolean` (exportado: `a.skus.length > 0`, todo SKU vivo tem `porSku`, e todos têm `cor?.trim()` vazio); `coresDoAnuncio` → `[COR_PRODUTO_UNICO]` quando `ehProdutoSemCor`, senão o resultado de hoje; `skusDaCor(a, COR_PRODUTO_UNICO)` → todos os SKUs quando `ehProdutoSemCor`, senão o comportamento de hoje.

- [ ] **Step 1: Testes que falham** (`anuncio-sem-cor.test.ts`, `AnuncioGaleria` montado à mão):
  - 1 SKU `cor: null` → `coresDoAnuncio` = `['(produto único)']`, `skusDaCor(a, COR_PRODUTO_UNICO)` = `['00132446']`
  - SKUs `{B: null, C: '  '}` → `['(produto único)']`, `skusDaCor` = `['B','C']`
  - misto `{A:'Azul', B:null}` → `['Azul']`; `skusDaCor(a, COR_PRODUTO_UNICO)` = `[]`; `skusDaCor(a,'Azul')` = `['A']`
  - cor real só `{A:'Único'}` → `['Único']`; `skusDaCor(a,'Único')` = `['A']`; `skusDaCor(a, COR_PRODUTO_UNICO)` = `[]`
  - `skus:['X','Y'], porSku:{Y:{cor:null}}` (X sem dados) → `[]` (sem sentinela; igual a hoje)
  - `skus:['X'], porSku:{}` → `[]`
  - `alvos.test.ts`: anúncio Legacy plano com o único SKU `cor: null` → `alvosDaCor(..., COR_PRODUTO_UNICO)` devolve 1 alvo com aquele SKU/MLB e `variationId: null`. No fake, o item lido tem `variacoes: []` e `sku` igual ao código da variação (`itemVar(..., [], { sku: '00132446' })`), como no caso de `alvos.test.ts:139` invertido. O casamento por SKU não pode ser afrouxado. Segundo caso: item com 1 variação `[[123, '00132446']]` → alvo com `variationId: 123`.
- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/galeria/__tests__/anuncio-sem-cor.test.ts supabase/functions/_shared/galeria/__tests__/alvos.test.ts` → FAIL.
- [ ] **Step 3: Implementar** em `anuncio.ts`. Sem `ehProdutoSemCor`, as duas funções mantêm o corpo exato de hoje.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run supabase/functions/_shared/galeria` → verde.
- [ ] **Step 5:** commit `fix(galeria-ia): produto sem cor ganha a chave (produto único) na galeria`.

### Task 2: Planejador, ficha e prompt

**Files:**
- Modify: `supabase/functions/_shared/galeria/plano-vigente.ts:47-57,90`
- Modify: `supabase/functions/_shared/galeria/planejador.ts:11` (tipo de `conteudo_da_embalagem`)
- Modify: `supabase/functions/_shared/galeria/plano.ts:109-116`
- Test: `__tests__/plano.test.ts`, `__tests__/plano-vigente.test.ts`, `__tests__/aplicar.test.ts`

**Interfaces:**
- Consumes: `COR_PRODUTO_UNICO`, `ehProdutoSemCor` (Task 1).
- Produces: `DadosPlanejador.conteudo_da_embalagem: '1 unidade na cor escolhida' | '1 unidade'`; `montarPromptImagem(plano, posicao, cor)` com a mesma assinatura.

- [ ] **Step 1: Testes que falham:**
  - `plano-vigente.test.ts` (sem cor, `planejar` = `vi.fn`): o `cores` recebido é `[]`; `dados.conteudo_da_embalagem === '1 unidade'`; `dados.total_de_cores === 1`; ficha com atributo `{name:'Tipo de uso', value_name:'Único'}` **continua** em `ficha_do_anuncio`.
  - `plano-vigente.test.ts` (com cor `Azul`, regressão): `dados` idênticos a hoje (`'1 unidade na cor escolhida'`, `filtrarFicha` com `['Azul']`) e `hashDados` igual ao do fixture atual.
  - `plano.test.ts`: o validador real `validarPlano` com `ctx.cores = []` aceita um plano com texto `'USO ÚNICO'`.
  - `plano.test.ts`: prompts `'Frasco {{COR}} sobre mesa'` e `'produto na cor {{COR}}'` com `cor=COR_PRODUTO_UNICO` → não contêm `'produto único'` nem `'cor na cor'`. Asserções com `toContain` e `not.toContain`, nunca igualdade (o resultado sempre acrescenta `FIDELIDADE` e `BLOCO_TECNICO`). Os resultados contêm respectivamente `'Frasco sobre mesa'` e `'produto na cor original da foto de referência'`. Com `'Azul'`: contém `'Frasco Azul sobre mesa'`. Com a cor real `'Único'`: contém `'Frasco Único sobre mesa'` (regressão). Em todos os casos o resultado termina com `BLOCO_TECNICO`.
- [ ] **Step 2:** `pnpm vitest run supabase/functions/_shared/galeria/__tests__/plano.test.ts supabase/functions/_shared/galeria/__tests__/plano-vigente.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
  - Em `garantirPlano`: `const coresReais = ehProdutoSemCor(a) ? [] : cores`. Usar `coresReais` em `filtrarFicha` e no `planejar`. `total_de_cores: cores.length`. `conteudo_da_embalagem: ehProdutoSemCor(a) ? '1 unidade' : '1 unidade na cor escolhida'`.
  - Em `montarPromptImagem`, quando `cor === COR_PRODUTO_UNICO`: primeiro `replaceAll('na cor {{COR}}', 'na cor original da foto de referência')`, depois `replaceAll(' {{COR}}', '')`, depois `replaceAll('{{COR}}', '')`.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run supabase/functions/_shared/galeria` → verde.
- [ ] **Step 5 (2b): teste de corpo do PUT nos dois formatos do ML.** Produto sem cor existe como item plano (caso do MLB8070532208: `variation_id` = MLB, sentinela ADR-0084) ou com 1 variação `COLOR = 'Único'` (`_shared/ml/publicar.ts:252`, `COR_UNITARIA`). Em `aplicar.test.ts`, os dois casos com alvo do SKU de cor local `null`:
  - item plano: o corpo é `{ pictures: [...] }` (já coberto em `aplicar.test.ts:76`; só confirmar com o alvo vindo de `COR_PRODUTO_UNICO`);
  - 1 variação com `seller_custom_field` = SKU: o corpo leva `variations: [{ id, picture_ids: [novas] }]` com **a única variação presente** (o ML apaga variação omitida). Não manda `attribute_combinations` nem nenhum atributo de cor.

  Deve passar sem mudar código. Se falhar, parar e reportar. Não criar um ramo `{ pictures }` especial para `(produto único)`.
- [ ] **Step 6:** commit `fix(galeria-ia): sentinela de produto único fora do prompt, da ficha e da trava do planejador`.

### Task 2c: `galeria-gerar` recusa item em migração de variações

**Files:**
- Modify: `supabase/functions/galeria-gerar/index.ts:144`
- Test: `supabase/functions/galeria-gerar/__tests__/galeria-gerar.test.ts`

- [ ] **Step 1: Teste que falha.** Item do ML com `tags: ['variations_migration_pending']` → resposta 409 `{ error: 'migracao_pendente', cor, item_id }`, e nenhuma reserva ou insert em `galeria_imagens` e nenhuma chamada ao planejador (seguir os mocks do arquivo).
- [ ] **Step 2:** `pnpm vitest run supabase/functions/galeria-gerar/__tests__/galeria-gerar.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** `motivoElegibilidade(item) ?? (item.tags.includes('variations_migration_pending') ? 'migracao_pendente' : null)`, a mesma expressão de `galeria-aplicar/index.ts:192`. A mensagem `migracao_pendente` já existe em `src/lib/galeria/api.ts:154`.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** commit `fix(galeria-ia): não gera nem cobra imagem de item em migração de variações`.

### Task 3: Tela mostra "Produto único"

**Files:**
- Modify: `src/lib/galeria/api.ts` (exportar `COR_PRODUTO_UNICO = '(produto único)'` e `rotuloCor(cor: string): string`, que devolve `'Produto único'` para a constante e a própria cor nos demais casos)
- Modify: `src/components/galeria/cartao-imagem.tsx:158` (`{nome} · {rotuloCor(cor)}`)
- Modify: `src/components/galeria/passo-aplicar.tsx` em toda frase que mostra a cor (`:160`, `:185`, `:319`, `:321`, `:327`, `:435`, `:441`, `:454`, `:462`; conferir com `grep -n 'cor' passo-aplicar.tsx`). Usar `rotuloCor(cor)`; onde o texto é `cor ${cor}`, para produto único a frase fica só `Produto único`.
- Modify: `src/components/galeria/lista-pendentes.tsx:34` (`rotuloCor`)
- Modify: `src/components/galeria/passo-aplicar.tsx:355` (texto dos `SelectItem` de cor via `rotuloCor`; o `value` continua a chave)
- Modify: `src/pages/GaleriaIA.tsx:116-124`
- Test: `src/pages/__tests__/GaleriaIA.test.tsx`

- [ ] **Step 1: Testes que falham** (mock de `listar` que já existe no arquivo). Caso A: `cores: [COR_PRODUTO_UNICO]`, 1 posição disponível, nenhuma imagem →
  - `queryByRole('combobox', { name: 'Cor das imagens' })` é `null`
  - `getByText('Produto único')` existe
  - o botão `/Gerar todas \(1 imagem/` está habilitado
  - um clique abre o diálogo, e ao confirmar `gerarImagens` é chamado com `cores: [COR_PRODUTO_UNICO]`
  - caso B: `cores: [COR_PRODUTO_UNICO]` com 1 imagem `aprovada` do plano vigente. O `PassoAplicar` monta; abrir a prévia/diálogo de aplicação com o mock da prévia que já existe no arquivo. Nenhum texto visível contém `(produto único)` (`queryByText(/\(produto único\)/)` é `null`) e `Produto único` aparece na prévia.
  - regressão: `cores: ['Único']` (cor real) → o combobox `Cor das imagens` existe e o texto "Produto único" não aparece
- [ ] **Step 2:** `pnpm vitest run src/pages/__tests__/GaleriaIA.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.** `produtoUnico = cores.length === 1 && cores[0] === COR_PRODUTO_UNICO`. Se verdadeiro, renderizar `<span className="text-sm text-muted-foreground">Produto único</span>`; senão, o `Select` atual.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5:** commit `feat(galeria-ia): tela de produto único sem seletor de cor`.

### Task 4: ADR, validação, revisão e deploy (orquestrador)

- [ ] **Step 1:** emenda em `docs/decisions/0203-galeria-imagem-inteira-do-gerador.md`, seção "Emenda — produto sem cor (28/11)". Registrar: chave `(produto único)` só com todas as cores vazias, anúncio com cor inalterado, troca no prompt, embalagem `'1 unidade'`, trava `migracao_pendente` na geração, sem migration, motivo ADR-0198. Risco residual aceito, apontado pela revisão Codex na rodada 3: uma cor cadastrada à mão com o nome literal `(produto único)`, seguida de transição para sem cor, reaproveitaria a referência dela. Isso exige duas ações improváveis, então não entra validação no cadastro. Docs vivos via a skill `docs-update-checklist`.
- [ ] **Step 2:** `pnpm preflight` → verde.
- [ ] **Step 3: Revisão crítica do código.** Codex Sol mais recente, effort high, read-only, com objetivo + `git diff main...HEAD` + arquivos tocados. Corrigir o que for real e repetir o Step 2.
- [ ] **Step 4:** push, CI verde (`frontend`, `backend-lint`), merge fast-forward na `main` **com OK do Diego**.
- [ ] **Step 5: Lista de deploy calculada, não digitada.** Para cada `supabase/functions/*/index.ts`, rodar `deno info --json --config supabase/functions/deno.json <index>` e selecionar as funções cujo grafo inclui algum arquivo de `git diff --name-only main~N..main -- supabase/functions/_shared`. Já se sabe que inclui pelo menos as `galeria-*`, `publicar-split-ml`, `remover-publicado` e `update-familia-ml` (via `trava-item → despacho → aviso-pronto → plano.ts`).
- [ ] **Step 6: Ordem de deploy.**
  1. Todas as importadoras exceto `galeria-gerar` e `galeria-imagens`. Primeiro o `galeria-worker`, porque o prompt sem o sentinela precisa estar no ar antes de qualquer pedido de produto único.
  2. `galeria-gerar`.
  3. `galeria-imagens` por último, porque é ela que expõe o sentinela na tela.

  Conferir a versão e o `verify_jwt` de cada uma contra o `supabase/config.toml`.
- [ ] **Step 7: Aceite real (Diego).** Publicados → MLB8070532208 → Galeria IA.
  1. Confirmar "Produto único" e o botão habilitado com o preço que o servidor devolveu para a org.
  2. Gerar 1 imagem e conferir que o frasco/rótulo bate com a foto.
  3. Aprovar.
  4. Na prévia de aplicação, conferir o MLB e o modo antes de escrever.
  5. Aplicar.
- [ ] **Step 8:** atualizar a memória/vault (Galeria da cor). Depois do merge, remover a worktree e a branch.
