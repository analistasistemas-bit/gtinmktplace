# Kit duplicado + Encerrar kit — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** recusar Kit Virtual / Kit com variação duplicados e dar ao Kit Virtual um botão "Encerrar kit".
**Architecture:** porta de leitura nova em cada edge (deps), comparação em `processar.ts` (testada), recusa 409 antes de qualquer escrita. Front reusa `useEncerrarKitVirtual`.
**Tech Stack:** Deno edges + vitest; React/TS.
**Spec:** `docs/superpowers/specs/2026-11-29-kit-duplicado-e-encerrar-design.md`

## Global Constraints
- Motivo novo: `kit_duplicado`, HTTP 409, mensagem pt-BR com o identificador do kit existente.
- Kit `encerrado` nunca conta. Reenvio da mesma `chave_cadastro` nunca colide consigo.
- Falha de leitura → recusa (`falha_leitura` no virtual; `falha_gravar`-like no variação: usar recusa com mensagem), nunca "sem duplicado".

## Review Focus
1. Reenvio idempotente (mesma chave, kit já publicado) não pode virar `kit_duplicado`.
2. Mesmos produtos, quantidades diferentes → NÃO é duplicado.
3. Mesmos produtos em ordem diferente → É duplicado.
4. Kit virtual `erro` sem `ml_item_id` não bloqueia.
5. Refazer (encerra → cria igual) continua passando.

---

### Task 1: Kit Virtual recusa duplicado
**Files:** `supabase/functions/criar-kit-virtual/processar.ts`, `.../index.ts`, `.../__tests__/processar.test.ts`
**Interfaces:** `CriarKitVirtualDeps.kitsVivos(): Promise<KitVivo[]>` com
`KitVivo = { chaveCadastro: string; mlItemId: string; componentes: { userProductId: string; quantidade: number }[] }`
(index: `kits_virtuais` org, `status<>'encerrado'`, `ml_item_id not null`, embed componentes).
Export `kitDuplicado(input, vivos): KitVivo | null` (ignora mesma chave; compara multiconjunto `up×qtd`).
- [ ] Testes: duplicado → `{ok:false, motivo:'kit_duplicado'}` sem `kits.insert`; ordem trocada = duplicado; qtd diferente passa; mesma chave passa; leitura lança → `falha_leitura`.
- [ ] Rodar: FAIL. Implementar (checagem logo após `validarKitVirtual`). Rodar: PASS. `STATUS_POR_MOTIVO.kit_duplicado = 409`.

### Task 2: Kit com variação recusa duplicado
**Files:** `supabase/functions/criar-kit-variacao/processar.ts`, `.../index.ts`, `.../__tests__/processar.test.ts`
**Interfaces:** `DepsCriarKitVariacao.kitIgualVivo(codigoPaiBase: string, pecas: number): Promise<string | null>` → `codigo_pai_kit` de `kits_variacao` com `status<>'encerrado'`.
- [ ] Testes: existe → `motivo:'kit_duplicado'` com código na mensagem, nada gravado; null → segue; reenvio `existente` não consulta.
- [ ] Implementar logo após `base_e_kit`. 409 no index. PASS.

### Task 3: Botão "Encerrar kit" (Kit Virtual)
**Files:** `src/pages/Publicados.tsx` (`LinhaKitVirtual` + handler)
- [ ] `LinhaKitVirtual` ganha `onEncerrar(kitId)` + AlertDialog "Encerrar kit?" (ícone `XCircle`/similar já importado, admin-only, `destrutivo`, processando). Handler chama `refazerKitMutAsync` (mesmo encerrar) e só dá toast — não abre diálogo.
- [ ] `pnpm test`, `pnpm lint`, `pnpm build`.

### Task 4: Entrega
- [ ] `pnpm preflight`; revisão independente (Codex, crítico); commit; push; CI; merge; deploy `criar-kit-virtual` e `criar-kit-variacao`; docs/TASKS.md.
