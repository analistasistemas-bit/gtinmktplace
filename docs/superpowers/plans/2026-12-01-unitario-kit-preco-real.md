# Aderir com kit: preço real do avulso — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** o bloco "Produto unitário" do Aderir mostra o preço de hoje do avulso (cheio ou em promoção) e compara com o kit (N × unitário).

**Architecture:** etapa `unitario_kit` lê `/sale_price` do avulso (`lerSalePriceML`) e devolve preço atual + regular; a tela calcula a comparação com o preço digitado do kit, sem nova chamada.

**Tech Stack:** Deno edge (Supabase), React + TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-unitario-kit-preco-real-design.md`

## Global Constraints
- Só leitura no ML. Comparação usa o preço de promoção quando houver; sem promoção, o cheio com "sem promoção".
- Kit ≥ N × preço atual → aviso vermelho "kit não compensa"; não bloqueia Executar.
- Textos em pt-BR, valores com `fmtBRL`.

## Review Focus
- Edge antiga respondendo à tela nova (sem `preco_atual`) → bloco não aparece, não quebra. Teste na Task 2.
- `/sale_price` falhou/timeout → item fora da resposta. Teste na Task 1.
- `regular_amount` ≤ `amount` (lixo do ML) → tratar como sem promoção. Teste na Task 1.
- Kit exatamente igual a N × unitário → "não compensa". Teste na Task 2.

---

### Task 1: backend `unitario-kit.ts` + deps

**Files:** Modify `supabase/functions/_shared/operacoes/unitario-kit.ts`, `supabase/functions/_shared/operacoes/deps.ts:81-111`; Test `supabase/functions/_shared/operacoes/__tests__/unitario-kit.test.ts`

**Interfaces — Produces:**
- `PedidoUnitario { itens: { ml_item_id: string }[] }`; `lerUnitario` exige só `ml_item_id` não vazio, 1..`MAX_UNITARIO`.
- `DepsUnitario { baseDoKit(kitItemId); precoAtual(itemId): Promise<{ preco: number; precoRegular: number | null } | null> }`
- `UnitarioKit { ml_item_id; base_item_id; unidades; preco_atual: number; preco_regular: number | null }` (regular só se > atual).
- Remove `precoComDescontoDoKit`, `precoNormal`, `projetar`.

- [ ] Testes: pedido só com id é válido (campos extras ignorados); sem promoção → `preco_regular: null`; promoção 20/25 → `{preco_atual: 20, preco_regular: 25}`; regular ≤ atual → null; `precoAtual` null/lança → fora.
- [ ] Rodar `pnpm vitest run supabase/functions/_shared/operacoes/__tests__/unitario-kit.test.ts` → FAIL.
- [ ] Implementar; `deps.precoAtual` = `lerSalePriceML(cx.token, id)` → `{preco, precoRegular}`.
- [ ] Rodar → PASS. Commit.

### Task 2: tela (hook + bloco)

**Files:** Modify `src/hooks/useOperacoes.ts:186-202`, `src/components/promocoes/unitario-kit.tsx`, `src/components/promocoes/preview-operacao.tsx:124`; Test `src/components/promocoes/__tests__/preview-operacao.test.tsx`

**Interfaces — Consumes:** `UnitarioKit` da Task 1. **Produces:** `useUnitarioKit(mlItemId: string | null)`; `<UnitarioKit mlItemId precoKit />`.

- [ ] Testes: (a) sem promoção, 6 un, atual 25, kit 49,90 → "hoje R$ 25,00 (sem promoção)", "6 avulsos = R$ 150,00", "R$ 8,32/un", "67% mais barato"; (b) promoção 20 de 25 → "R$ 20,00 em promoção (de R$ 25,00)"; (c) kit 150 com 6 × 25 → texto "kit não compensa" e classe `text-destructive`; (d) data sem `preco_atual` → bloco ausente; hook chamado com `'MLB1'`.
- [ ] Rodar `pnpm vitest run src/components/promocoes/__tests__/preview-operacao.test.tsx` → FAIL.
- [ ] Implementar. % = round((1 − K / (N × atual)) × 100).
- [ ] PASS + `pnpm preflight`. Commit.

### Task 3: docs
- [ ] `docs/TASKS.md` (nova seção), `docs/reference/edge-functions.md` (linha da etapa `unitario_kit`). Commit.
