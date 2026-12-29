# Aviso de estoque diferente do Mercado Livre: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development ou superpowers:executing-plans. Passos com checkbox.

**Goal:** avisar o admin quando o estoque de um SKU no ML fica diferente do PubliAI por duas rodadas seguidas.
**Architecture:** regra pura em `_shared/estoque/divergencia.ts`; worker QStash `conferir-estoque-ml` (fan-out por organização) só com leitura no ML; tabela `estoque_divergencias`; a `reconciliar-estoque` pula produto com caso; selo e filtro na tela Estoque.
**Tech Stack:** Postgres (RLS), Deno edge, QStash, React, TanStack Query, vitest.
**Spec:** `docs/superpowers/specs/2026-12-29-aviso-estoque-divergente-design.md` · **ADR:** 0234

## Global Constraints

- Nenhuma escrita no ML. O Ajustar não muda. "Reenviar" fica para a entrega 2.
- Agendamento `45 5,11,17,23 * * *` UTC: a rodada das 11:45 roda antes da `reconciliar-estoque` (12:30 UTC).
- `rodada` = início da hora UTC do disparo, em ISO. Reentrega na mesma hora repete a rodada.
- Avisa quando a diferença aparece em duas rodadas distintas, com até 13 h entre a última leitura e a atual (tolera uma leitura com erro). Acima disso recomeça.
- Movimento do SKU na última hora, ou com `push_enfileirado_em` nulo e `codigo_pai <> ''`, adia o SKU.
- Fora: Full, kit vinculado (`kit_multiplicador`), participante de kit com variação, moderado, encerrado, organização arquivada ou sem o módulo `estoque`.
- Horário mostrado em Brasília. Texto em pt-BR. Repositório público: nenhum dado de cliente em código, teste ou doc.
- Classificação: **crítica**. Revisão independente antes do merge. Merge, migration e deploy só com OK do Diego.

## Review Focus

- Leitura do ML falha em parte dos anúncios: os lidos seguem; os outros não abrem, não fecham e não contam.
- Variação do cadastro que não existe mais no anúncio: inconclusiva, sem caso de "ML: 0".
- O mesmo SKU em dois anúncios: um caso por anúncio, sem um fechar o outro.
- Organização com mais de 1.000 anúncios ou SKUs: nada cortado em silêncio.
- Admin zera pelo Ajustar entre duas rodadas: o selo some na hora, sem esperar a próxima leitura.

### Task 1: regra pura

**Files:** Create `supabase/functions/_shared/estoque/divergencia.ts`, `_shared/estoque/__tests__/divergencia.test.ts`; Modify `_shared/ml/ler-estoque-itens.ts` e o teste dele.
**Produces:**
- `EstoqueItem` ganha `status: StatusPublicado` (de `parseStatusML`; o bulk passa a pedir `status,sub_status`)
- `interface AnuncioConferivel { itemId: string; codigoPai: string; skus: { codigo: string; variacaoId: string | null; saldo: number }[] }`
- `interface Comparacao { itemId: string; codigoPai: string; codigo: string; saldoLocal: number; saldoMl: number; igual: boolean }`
- `compararAnuncio(a: AnuncioConferivel, lido: EstoqueItem | 'erro' | undefined): { tipo: 'comparado'; skus: Comparacao[] } | { tipo: 'inconclusivo' } | { tipo: 'fora' }`
- `interface Caso { id: string; itemId: string; codigo: string; primeiraRodada: string; ultimaRodada: string; avisadaEm: string | null }`
- `type Passo = 'abrir' | 'recomecar' | 'manter' | 'avisar' | 'fechar' | 'nada'`
- `decidir(caso: Caso | null, igual: boolean, rodada: string): Passo`
- `rodadaDe(agora: Date): string`

- [ ] Testes de `compararAnuncio`: item plano com 1 SKU usa `total`; item plano com 2 SKUs → `inconclusivo`; variações 10/10 contra 0/20 → duas diferenças; variação ausente no ML não entra em `skus`; duas cores com 60.000 e ML 49.999/50.000 ou o que `caparEstoque` devolver → iguais; `full`, `moderado`, `encerrado` → `fora`; `pausado` com 0 → comparado; `'erro'`, `undefined` e `indisponivel` → `inconclusivo`.
- [ ] Testes de `decidir`: sem caso e diferente → `abrir`; mesma rodada → `manter`; 6 h e 12 h depois → `avisar`; 18 h depois → `recomecar`; já avisado e diferente → `manter`; igual com caso → `fechar`; igual sem caso → `nada`; `primeiraRodada < rodada` com `ultimaRodada === rodada` e sem aviso → `avisar` (retentativa após falha no envio).
- [ ] Rodar e ver falhar, implementar, rodar `pnpm test supabase/functions/_shared/estoque supabase/functions/_shared/ml supabase/functions/confirmar-publicacao-ml`, commitar.

### Task 2: tabela e leitura da tela

**Files:** Create migration via `supabase migration new estoque_divergencias`; Modify `docs/reference/modelo-de-dados.md`, `src/lib/database.types.ts`.
**Produces:**
- Tabela `estoque_divergencias (id uuid pk, org_id uuid not null → organizations on delete cascade, codigo_pai text, codigo text, item_externo_id text, saldo_local int, saldo_ml int, primeira_rodada timestamptz, ultima_rodada timestamptz, avisada_em timestamptz null, resolvida_em timestamptz null, resolucao text null check in ('igualou','fora_de_escopo'))`
- Índice único parcial `(org_id, item_externo_id, codigo) where resolvida_em is null`; índice `(org_id, codigo_pai) where resolvida_em is null`
- RLS: só `select` a `authenticated` com `org_id = (select public.current_org_id())`; `grant select`; sem policy de escrita; `revoke all` de `anon`
- RPC `estoque_divergencias_abertas() returns table (codigo_pai text, codigo text, item_externo_id text, saldo_local int, saldo_ml int, conferida_em timestamptz)`, `security invoker`, `set search_path = ''`: só casos avisados e abertos; `saldo_local` é o atual da família canônica (`f.criado_em desc, f.id desc`); omite linha cujo saldo atual já é igual a `saldo_ml`; `execute` só para `authenticated`

- [ ] Teste SQL em transação com rollback: usuário de outra organização não vê o caso; `authenticated` não insere; dois abertos para o mesmo anúncio e SKU falham; RPC some com a linha depois que o saldo iguala.
- [ ] `npm run db:check`, atualizar tipos e documentação, commitar. **Não** aplicar em produção ainda.

### Task 3: worker

**Files:** Create `supabase/functions/conferir-estoque-ml/{index.ts,deps.ts,processar.ts}` e `__tests__/processar.test.ts`; Modify `supabase/config.toml` (`verify_jwt = false`), `_shared/notificacoes/estoque.ts` e teste.
**Consumes:** Task 1 e 2; `lerEstoqueItens`, `skusParticipantes`, `moduloHabilitadoStrict`, `listarOrgsArquivadas`, `paginarTudo`, `resolverConexao`, `notificarCategoria(..., 'estoque', texto, { chave })`.
**Produces:**
- `processarOrg(deps: DepsConferencia, orgId: string, rodada: string): Promise<{ lidos: number; abertos: number; avisados: number; fechados: number; inconclusivos: number }>`
- `montarMensagemDivergencia(casos: { produto: string | null; codigo: string; saldoLocal: number; saldoMl: number }[]): string`

Corpo vazio faz o fan-out (`{ org_id, rodada }`, dedup `conferir-estoque:<org>:<rodada>`, `retries: 1`); corpo com organização processa. Sem assinatura válida: 401.
Universo: `anuncios_externos` publicados com `item_externo_id` (SKUs e ids de `variacoes_externas`; partição 0 já está aqui) e `anuncios_externos_itens` não retirados (`sku`). Saldo da família canônica por `codigo`.
Ordem: envia o aviso com chave `estoque_divergente:<org>:<rodada>` e só depois grava `avisada_em`; falha no envio devolve 500 e a retentativa reaproveita a chave.

- [ ] Testes: 1ª rodada abre sem avisar; 2ª avisa uma vez, com uma mensagem para dois SKUs; reentrega da mesma rodada não avisa; 3ª não repete; igualdade fecha; leitura com erro não altera caso; movimento há 30 min e push pendente adiam, movimento com `codigo_pai` vazio não; kit vinculado, participante e Full ficam fora, e caso aberto deles fecha como `fora_de_escopo`; anúncio pausado entra; caso de anúncio removido fecha; 1.001 SKUs lidos por inteiro; o worker nunca faz requisição diferente de GET ao ML.
- [ ] Teste da mensagem: cabeçalho "⚠️ Estoque diferente do Mercado Livre", linha "PubliAI: 99 · Mercado Livre: 0", rodapé "Confira a contagem e use Ajustar em Estoque"; mais de 20 casos mostra 20 e "e mais N".
- [ ] Implementar, rodar testes, `deno check`, `pnpm lint:functions`, commitar.

### Task 4: trava na reconciliação

**Files:** Create `supabase/functions/reconciliar-estoque/reenvio.ts` e `__tests__/reenvio.test.ts`; Modify `reconciliar-estoque/index.ts` (passo 2).
**Produces:** `alvosDoReenvio(movs: { org_id: string; codigo_pai: string }[], pendentes: Set<string>, comCaso: Set<string>): string[]` (chaves `org|codigo_pai`)

- [ ] Testes: produto com caso aberto, avisado ou não, sai; sem caso fica; pendente continua fora como hoje; mesmo `codigo_pai` em outra organização não é afetado.
- [ ] Ligar no `index.ts`, lendo os casos com `paginarTudo`. Leitura dos casos falhou → pula o reenvio daquela execução e registra erro; os demais passos seguem. A entrega de pendentes (passo 1) não muda.
- [ ] Rodar testes de `reconciliar-estoque` e commitar.

### Task 5: tela Estoque

**Files:** Modify `src/lib/queries.ts`, `src/lib/estoque-url.ts`, `src/pages/Estoque.tsx`, `src/components/estoque/produto-card.tsx` e os testes de `estoque-url` e `produto-card`.
**Consumes:** RPC da Task 2.
**Produces:**
- `fetchDivergenciasEstoque(): Promise<Map<string, DivergenciaEstoque[]>>` por `codigo_pai`; chave `[...QK.produtosEstoqueResumo, 'divergencias']`, para que toda escrita de saldo já a invalide
- `SituacaoEstoque` ganha `'diferente-ml'` ("Diferente do ML"); `CtxEstoque` ganha `divergentes: Set<string> | undefined` (`undefined` = suspenso, como `canais`)
- `ProdutoCard` ganha `divergencias?: DivergenciaEstoque[]`

- [ ] Testes: filtro casa só os produtos do conjunto; carregando ou com erro fica suspenso e não esvazia a lista; selo mostra "Diferente do ML" e o texto "PubliAI 99 · ML 0"; com mais de um SKU, "2 SKUs diferentes"; sem casos, nada aparece.
- [ ] Implementar. O horário da conferência vai no título do selo, em Brasília. Rodar testes, `pnpm lint`, `pnpm build`, commitar.
- [ ] Validar com print real no desktop e em 390 px, em sessão Playwright própria.

### Task 6: revisão e entrada no ar

**Files:** Create `scripts/qstash-agendar-conferir-estoque.ts` (molde: `qstash-agendar-frete-fatura.ts`, `scheduleId: 'conferir-estoque-ml'`, `retries: 1`); Modify `docs/TASKS.md`, `docs/project-status.md`, `docs/reference/edge-functions.md`, `docs/how-to/operacoes-rotineiras.md`, `obsidian-vault/03-Módulos/Estoque.md`, ADR-0234.

- [ ] `pnpm preflight` e `npm run db:check` verdes.
- [ ] Revisão independente do diff pelo Codex, no Sol mais recente, effort high. Corrigir e repetir até aprovar (máximo 3 rodadas).
- [ ] **Parar e pedir OK do Diego** para merge, migration e deploy.
- [ ] Com o OK: push da branch, CI verde, merge, `supabase db push`, deploy de `conferir-estoque-ml`, `reconciliar-estoque` e `confirmar-publicacao-ml` (usa `lerEstoqueItens`), criar o agendamento.
- [ ] Conferir a 1ª rodada contra uma comparação manual somente leitura; conferir a 2ª (aviso) no dia seguinte.
