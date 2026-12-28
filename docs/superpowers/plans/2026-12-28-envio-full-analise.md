# Envio ao Full: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Passos com checkbox.

**Goal:** aba "Envio ao Full" na Reposição com a quantidade a enviar por SKU.
**Architecture:** função pura em `_shared/reposicao`; leitura nova `GET /reposicao?visao=full` para a situação no ML; aba própria no front que junta as duas.
**Tech Stack:** React, TanStack Query, Deno edge, vitest.
**Spec:** `docs/superpowers/specs/2026-12-28-envio-full-analise-design.md` · **ADR:** 0233

## Global Constraints

- Giro: 30, 60 (padrão, "recomendado"), 90; personalizado inteiro de 1 a 120. Mínimo de 15 un. por produto.
- Nunca enviar mais que o estoque em casa. Nenhuma escrita no ML. Sem migration.
- Texto em pt-BR; alvo de toque de 44 px no celular; `Select` do projeto se houver select.
- Classificação: moderada. Merge e deploy só com OK do Diego.

## Review Focus

- `localStorage` bloqueado ou com valor inválido: cai em 60 dias e sem limite, sem quebrar.
- Estoque em casa negativo ou nulo: tratado como 0.
- Um anúncio do produto no Full e outro ilegível: vale "Já está no Full".
- Anúncio apagado no ML (404): não prende o produto em "não lida" se houver outro anúncio legível.
- Situação ainda carregando ou com erro: nenhuma quantidade copiável, com aviso e nova tentativa.

### Task 1: cálculo

**Files:** Create `supabase/functions/_shared/reposicao/envio-full.ts`, `__tests__/envio-full.test.ts`
**Produces:**
- `MINIMO_PRODUTO = 15`
- `interface SkuEnvio { codigo: string; v: number; casa: number; aCaminho: number; naoRepor: boolean }`
- `interface LinhaEnvio { codigo: string; ideal: number; enviar: number; falta: number }`
- `calcularEnvio(skus: SkuEnvio[], giro: number): { ideal: number; enviar: number; falta: number; linhas: LinhaEnvio[] }`

- [ ] Testes: v 0,5/0,25 com giro 60 → ideal 30/15; Σv×giro = 6 → ideal soma 15; sem venda e 3 SKUs com casa 10 → 5/5/5 e falta 0; 52 SKUs com casa e sem venda → 52 com 1 cada; casa 1 e ideal 30 → enviar 1, falta 29 menos a caminho; Não repor com casa → 1/1/0; soma dos ideais = alvo quando o piso não age; casa negativa → enviar 0; lista vazia → zeros.
- [ ] Implementar com maior resto (empate: maior `v`, depois `codigo`), rodar e commitar.

### Task 2: situação no ML

**Files:** Create `supabase/functions/_shared/reposicao/situacao-full.ts` + teste; Modify `supabase/functions/reposicao/index.ts`, `tipos.ts`
**Produces:** `type SituacaoFull = 'fora' | 'full' | 'kit' | 'nao_lida'`; `interface RespostaSituacaoFull { produtos: Record<string, SituacaoFull> }`; `classificarSituacao(anuncios: { codigoPai: string; itemId: string }[], paisComKit: Set<string>, logisticas: Record<string, string | null | 'erro'>, apagados: Set<string>): Record<string, SituacaoFull>`; `lerSituacaoFull(admin, orgId, lerLogisticas)`.

- [ ] Testes da classificação: qualquer `fulfillment` → `full`; senão kit → `kit`; senão erro ou `null` → `nao_lida`; senão `fora`; só apagados → ausente.
- [ ] `GET ?visao=full` com o mesmo gate de módulo e acesso de leitura; sem conexão ML → tudo `nao_lida`. Rodar `deno check`, commitar.

### Task 3: aba

**Files:** Create `src/lib/envio-full.ts` (preferências, `montarLinhasEnvio`, `textoListaEnvio`), `src/hooks/useSituacaoFull.ts`, `src/components/reposicao/aba-envio-full.tsx`, testes; Modify `src/pages/Reposicao.tsx`

- [ ] Testes de `src/lib`: giro inválido → 60; limite vazio → null; lista em TSV com cabeçalho e só quantidade > 0.
- [ ] Testes da aba: 60 marcado e "recomendado"; trocar para 30 recalcula; Personalizado aceita 120 e recusa 121; produto `full` mostra "Já está no Full" sem checkbox; quantidade editada limitada à casa; barra acima do limite diz quanto cortar; copiar chama a área de transferência só com os marcados; rascunho usa a maior quantidade; erro da situação não deixa copiar.
- [ ] Implementar, rodar, commitar.

### Task 4: fechamento

- [ ] `pnpm preflight`; print real da tela em desktop e celular; conferir 3 produtos com dados reais.
- [ ] Revisão Grok do diff (risco moderado). Docs (`TASKS.md`, `project-status.md`, vault). Push e OK do Diego para merge e deploy da edge `reposicao`.
