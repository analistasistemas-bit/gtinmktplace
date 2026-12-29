# Promoções por produto: plano de implementação

> Execução nativa nesta sessão (superpowers:executing-plans), autorizada pelo Diego junto com o design.

**Goal:** aba que mostra, para um produto, as campanhas em que participa e para as quais foi convidado.
**Spec:** `docs/superpowers/specs/2026-12-29-promocoes-por-produto-design.md`
**Restrições:** só leitura; nada de `<select>` nativo; textos em pt-BR; piso de R$ 19 (`PRECO_MIN_PROMOCAO`).

## Review Focus

1. Mapa de produtos falha: agrupa por anúncio e avisa.
2. Convite de outro horário da Relâmpago: não mostra o lucro da oferta atual.
3. Campanha com leitura falha: resultado vazio não parece definitivo.
4. Produto com várias cores e MLBs: um bloco só.
5. Busca nova na página 2: volta para a primeira.

### Task 1: regra pura

**Files:** `src/lib/promocoes-por-produto.ts`, `src/lib/promocao-simulacao.ts` (exporta `textoDeBusca(it): string`),
`src/lib/__tests__/promocoes-por-produto.test.ts`

- [x] `indexarCampanhas({ itens, promocoes, pais, agoraMs }): LinhaCampanha[]`
- [x] `buscarProdutos(linhas, termo): ProdutoPromocoes[]`, `urlDetalhe(linha): string`
- [x] Testes: encerrada e cupom fora, piso, outro horário, cores juntas, sem vínculo, busca por código

### Task 2: hook, componente e aba

**Files:** `src/hooks/usePromocoesPorProduto.ts`, `src/components/promocoes/lista-por-produto.tsx`, `src/pages/Promocoes.tsx`
e testes ao lado

- [x] Hook lê participações e convites numa query com a marca do sync na chave
- [x] Testes: não consulta sem busca, erro, links de Aderir e Sair, sem permissão, tipo não operável, avisos

### Task 3: entrega

- [x] `pnpm preflight`, print em desktop e celular, revisão do Grok, docs
