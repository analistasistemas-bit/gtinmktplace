# Pedido de preço por agente (ADR-0214) — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o agente prepara o pedido de preço de um MLB fora de promoção; um administrador aprova no app; o Reajustar existente grava no ML.

**Architecture:** tabela `agente_pedidos_preco` + RPCs transacionais; duas ferramentas MCP na edge `agentes`; quatro etapas novas em `operacoes-massa` que transformam o pedido num rascunho do Reajustar ligado a ele (`operacoes_massa.pedido_id`); o executor reaplica a regra do pedido logo antes do PUT. Uma função de portões e uma de recálculo, reusadas na abertura, na aprovação e no executor.

**Tech Stack:** Supabase (Postgres, edges Deno), Upstash Redis (contadores `agt:`), React + Vite, vitest.

**Spec:** `docs/decisions/0214-pedido-de-preco-por-agente.md` (aceita em 2026-12-05). Ler junto: ADR-0210 Emendas 6–8, ADR-0196.

## Global Constraints

- Validade do pedido: **24 h**. Teto: **20 pedidos por dia por loja** (todas as chaves; recusados contam), contador `agt:ped:`, fecha quando o Redis falha.
- Permissão nova **`pedir_preco`**, nunca em `PERMISSOES_PADRAO`; revalidada a cada chamada como `vendas`/`ads` (criador admin ativo).
- `publiai_pedir_preco` exige `['pedir_preco','margens']`; `publiai_pedido_preco` exige `['pedir_preco']` e só mostra número com `margens` vigente.
- Alvo só `^MLB\d+$`. Escopo: fora de promoção (nenhuma oferta `started`/`pending`, leitura inconclusiva recusa), uma cor, sem catálogo/par, sem atacado, sem Kit Virtual; ativo ou pausado.
- Margem ≤ 0 recusa (sem piso); insumo ausente bloqueia; origem nunca presumida; tarifa **fresca** na abertura e antes do PUT.
- Aprovar/recusar/retomar pedido: só administrador ativo da loja, **sem sessão de suporte**.
- Texto ao usuário em pt-BR; mensagem crua do ML só no log (`erro-ml.ts`).
- Edge roda com service role: todo acesso filtra `org_id` (pedido, conexão e operação com o mesmo `org_id`).
- Sem escrita em produção, migration, deploy ou merge sem OK do Diego. Teste de aprovação real só no MLB que ele escolher.

## Review Focus

- Duas abas aprovando o mesmo pedido → uma operação só; a segunda recebe a mesma `operacao_id` (Task 1 e Task 5).
- Chave revogada entre a aprovação e o PUT → item `mudou`, nenhum PUT, reserva liberada (Task 6).
- Oferta agendada criada depois da abertura, preço acima dela → `mudou` (o Reajustar comum gravaria) (Task 6).
- Chave com `pedir_preco` sem `margens` → `publiai_pedido_preco` sem número em nenhum campo (Task 3).
- Modo `preco_venda` (ADR-0212) e produto sem `PRECO`: semáforo ⚪ exige `sem_dado` mas não bloqueia; margem do pedido decide (Task 5).

---

### Task 1: Migration — tabela, permissão, vínculo e RPCs

**Files:**
- Create: `supabase/migrations/<timestamp>_agente_pedidos_preco.sql` (via `supabase migration new agente_pedidos_preco`)
- Test: `supabase/tests/agente_pedidos_preco.sql` (roteiro em transação desfeita, padrão de `reference_teste_sql_sem_docker`)

**Interfaces — Produces:**
- Tabela `agente_pedidos_preco(id uuid pk, org_id uuid not null, conexao_id uuid not null fk agente_conexoes, ml_item_id text not null, preco_pedido numeric(12,2) not null, foto jsonb not null, estado text not null check in ('pendente','substituido','expirado','cancelado','recusado','desatualizado','aprovado'), motivo text, criado_em, expira_em not null, decidido_por uuid, decidido_em, operacao_id uuid fk operacoes_massa)`; índice único parcial `(org_id, conexao_id, ml_item_id) where estado='pendente'`; RLS ligada com só `select` para membros (`org_id = current_org_id()`); sem insert/update/delete para `authenticated`.
- `agente_conexoes` check → `permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco}' and cardinality(permissoes) >= 1` (um `alter table`, default intocado, nenhum `update`).
- `operacoes_massa.pedido_id uuid null` fk `agente_pedidos_preco`.
- `agente_pedido_preparar(p_org uuid, p_conexao uuid, p_mlb text, p_preco numeric, p_foto jsonb, p_validade interval) returns jsonb {pedido_id, estado:'criado'|'existente'|'substituiu', expira_em}`: `pg_advisory_xact_lock(hashtext(p_org||p_conexao||p_mlb))`; marca `expirado` os vencidos e `cancelado` os de conexão revogada/vencida da chave; mesmo preço → existente; outro → antigo `substituido` + insert.
- `reajuste_confirmar` passa a recusar operação com `pedido_id` (`'pedido:'`); corpo atual movido para `_reajuste_confirmar_nucleo` (sem `grant` a `authenticated`).
- `reajuste_aprovar_pedido(p_org, p_pedido, p_operacao, p_user, p_confirmacoes jsonb) returns text`: `select … for update` no pedido; já `aprovado` com a mesma operação → `'ja_aprovado'`; exige `pendente`, `expira_em > now()`, `operacoes_massa.pedido_id = p_pedido` e mesmo `org_id`; chama o núcleo; só com `ok`/`ja_confirmada` grava `aprovado`, `decidido_por`, `decidido_em`, `operacao_id`.
- `reajuste_recusar_pedido(p_org, p_pedido, p_user, p_motivo text) returns text`.

- [ ] **Step 1:** Escrever o roteiro SQL de teste: dois `preparar` iguais → 1 linha; preço diferente → `substituido` + nova; outra conexão mesmo MLB → 2 pendentes; `reajuste_confirmar` em op com `pedido_id` → `pedido:`; aprovar 2× → segunda `ja_aprovado`, mesma `operacao_id`; aprovar vencido → `expirado`; check recusa `{pedir_preco,xyz}` e aceita `{pedir_preco}`.
- [ ] **Step 2:** Escrever a migration; `npm run db:check` → sem erro.
- [ ] **Step 3:** **Pedir OK ao Diego** para `supabase db push` e para rodar o roteiro em transação desfeita em produção → todos os asserts passam.
- [ ] **Step 4:** Atualizar `src/lib/database.types.ts` (tabela, coluna e RPCs). Commit.

### Task 2: Permissão `pedir_preco` (credencial, conexões, tela)

**Files:**
- Modify: `supabase/functions/_shared/agentes/credencial.ts` (`Permissao`, `PERMISSOES`, `FINANCEIRAS`)
- Modify: `src/components/configuracoes/secao-agentes.tsx`, `src/hooks/useAgenteConexoes.ts`
- Test: `_shared/agentes/__tests__/credencial.test.ts`, `conexoes.test.ts`, `src/components/configuracoes/__tests__/permissoes.test.tsx`

**Interfaces — Produces:** `Permissao` inclui `'pedir_preco'`; `permissoesEfetivas` corta `pedir_preco` quando o criador não é admin ativo.

- [ ] **Step 1:** Testes: `permissoesDaLinha(['pedir_preco'])` → `['pedir_preco']`; criar chave sem `permissoes` → `['margens','catalogo']`; `permissoesEfetivas(['margens','pedir_preco'], async () => false)` → `['margens']`; tela: quinta caixa "Pedir mudança de preço (o agente prepara; um administrador aprova no app)", desmarcada na criação. Rodar → falham.
- [ ] **Step 2:** Implementar. `pnpm test -- credencial conexoes permissoes` → passa. Commit.

### Task 3: Núcleo do pedido no MCP (puro)

**Files:**
- Create: `supabase/functions/_shared/agentes/pedido-preco.ts`
- Modify: `_shared/agentes/limite.ts` (`TETO_PEDIDOS_PRECO = 20`, `reservarPedidoPreco(orgId, agora)` chave `'ped'`)
- Test: `_shared/agentes/__tests__/pedido-preco.test.ts`, `limite.test.ts`

**Interfaces — Produces:**
- `type FotoPedido = { preco_comprador: number; preco_base: number; status: string; lido_em: string; cores: { variacao_id: string; custo: number; origem: 'nacional'|'importado'; aliquota_pct: number; comissao: number; frete: number; margem_pct: number }[] }`
- `interface DepsPedido { reservar(): Promise<boolean>; doVendedor(mlb): Promise<boolean>; elegibilidade(mlb): Promise<string|null>; ofertasAoVivo(mlb): Promise<OfertaVigente[]|null>; margemNoPreco(mlb, preco, opts:{fresca:boolean}): Promise<{ foto: FotoPedido; margem_pct: number; roas_minimo: number } | { motivo: string }>; preparar(mlb, preco, foto): Promise<{pedido_id; estado; expira_em}> }`
- `prepararPedido(args: {mlb: unknown; preco_brl: unknown}, d: DepsPedido): Promise<RespostaPedido>` com a ordem da ADR §2: `alvo_nao_mlb` → `limite_pedidos` → `anuncio_indisponivel` → `fora_do_escopo` → `em_promocao`/`indisponivel` → `sem_numero` → `margem_nao_positiva` → `sem_alteracao` → `pendente`. (Permissão é checada antes, em `mcp.ts`.)
- `estadoParaAgente(linha, itemOperacao: {status, mensagem} | null, temMargens: boolean, agora: Date)`: mapa `aplicado→confirmado_no_ml`, `erro→erro_no_ml`, `mudou→desatualizado`, `bloqueado→nao_executado`, demais → `aprovado`; `pendente` vencido → `expirado`; sem `margens` remove todo número (inclusive do `motivo`).
- `AVISO_CUPOM = 'O cupom do vendedor não entra nesta conta: uma venda com cupom rende menos e pode dar prejuízo.'`

- [ ] **Step 1:** Testes, um por recusa na ordem acima (o primeiro portão que falha vence; nenhum `preparar` chamado), mais: `'MLBU123'` e `'camiseta azul'` → `alvo_nao_mlb`; margem `0` → `margem_nao_positiva` com `margem_pct: 0`; teto 21º → `limite_pedidos`; pedido recusado consome reserva; `estadoParaAgente` sem `margens` não contém dígito de margem em nenhum campo. Rodar → falham.
- [ ] **Step 2:** Implementar. `pnpm test -- pedido-preco limite` → passa. Commit.

### Task 4: Ferramentas MCP e fiação na edge `agentes`

**Files:**
- Modify: `_shared/agentes/mcp.ts` (`Ferramentas.pedirPreco(mlb, preco)`, `Ferramentas.pedidoPreco(id | null)`, duas entradas com `permissao`, `INSTRUCOES`, descrições), `_shared/agentes/deps-banco.ts` (`chamarPreparar`, `lerPedidos(orgId, conexaoId, id|null)` limite 10, `itemDaOperacao`), `supabase/functions/agentes/index.ts` (`DepsPedido` real: `so-do-vendedor`, `motivoInelegivel` + exclusões, leitor de ofertas do Reajustar, `detalheEquilibrioDoMlb` com tarifa sem cache)
- Test: `__tests__/mcp.test.ts`, `__tests__/deps-banco.test.ts`

- [ ] **Step 1:** Testes: `tools/list` sem `pedir_preco` não lista as duas; com `pedir_preco` sem `margens`, só `publiai_pedido_preco`; `initialize` contém `publiai_pedir_preco` e `publiai_pedido_preco` e a frase "Nada muda no Mercado Livre até um administrador aprovar no app"; auditoria `alvo` = MLB, `resultado` = estado, sem preço; `preparar` com `estado` `criado` ou `substituiu` insere uma notificação in-app (categoria existente `integracao`, sem migration) para cada admin ativo, texto "Pedido de preço de um agente: <MLB> → R$ X. Aprove ou recuse em Publicados."; `existente` não notifica; `lerPedidos` filtra `org_id` **e** `conexao_id` (pedido de outra conexão → igual a inexistente). Rodar → falham.
- [ ] **Step 2:** Implementar. `pnpm test -- agentes` → passa. Commit.

### Task 5: Abertura, aprovação e recusa em `operacoes-massa`

**Files:**
- Create: `_shared/operacoes/reajuste/pedido-agente.ts`
- Modify: `supabase/functions/operacoes-massa/index.ts` (etapas `listar_pedidos`, `preview_pedido`, `aprovar_pedido`, `recusar_pedido`; `retomar` de op com `pedido_id` só admin + portões), `_shared/operacoes/reajuste/deps.ts`
- Test: `_shared/operacoes/reajuste/__tests__/pedido-agente.test.ts`, `operacoes-massa/__tests__/`

**Interfaces — Produces (usadas pela Task 6):**
- `portoesDoPedido(pedidoId, orgId, d): Promise<string | null>` — pedido da org; conexão não revogada nem vencida; `pedir_preco` na linha e criador admin ativo; módulo `agentes`; MLB da conta da conexão. `null` = ok; texto = motivo pt-BR.
- `recalcularPedido(pedido, d): Promise<{ ok: true; foto: FotoPedido } | { ok: false; motivo: string }>` — ofertas ao vivo, escopo, margem com tarifa fresca, comparação por cor em centavos com `pedido.foto`.
- `formaDoPreviewOk(r, pedido): string | null` — exatamente um item `elegivel`, sem `par_de`, `passos` = um `base`, `preco_anterior` = `foto.preco_base`, insumos por cor de `avaliacao.cores` = `foto`.
- Só `ctx.isAdmin` (sem `ctx.support`) nas quatro etapas; falha → 403 "Só administradores aprovam pedidos de agentes."

- [ ] **Step 1:** Testes: suporte `full` recebe 403 nas quatro; `preview_pedido` com custo diferente da foto → pedido `desatualizado`, nada gravado em `operacoes_massa`; com oferta `pending` acima do preço → `desatualizado`; preview com faixas ou par → `desatualizado`; caminho feliz grava rascunho com `pedido_id`; `confirmar` genérico em op com `pedido_id` → 400; `aprovar_pedido` repetido → mesma `operacao_id`, dedup QStash `executar_<op>_0`; produto sem `PRECO` → item ⚪ e aprovação exige `sem_dado`, sem bloquear. Rodar → falham.
- [ ] **Step 2:** Implementar. `pnpm test -- reajuste operacoes-massa` → passa. Commit.

### Task 6: Regra do pedido no executor, antes do PUT

**Files:**
- Modify: `_shared/operacoes/reajuste/executar.ts` (`DepsReajuste.regraPedido`), `_shared/operacoes/reajuste/deps.ts`
- Test: `__tests__/executar.test.ts`

**Interfaces — Consumes:** `portoesDoPedido`, `recalcularPedido` (Task 5). **Produces:** `regraPedido(op: OperacaoReajusteRow, mlItemId: string): Promise<string | null>` chamado só com `op.pedido_id`, na ordem: escopo → margem fresca → ofertas → portões; texto → item `mudou` com o motivo, sem PUT, reserva liberada.

- [ ] **Step 1:** Testes: portão falha → `mudou`, `ml.alterarPreco` nunca chamado; oferta `pending` acima do alvo → `mudou` (com op sem `pedido_id` o mesmo caso grava — teste de controle); margem fresca ≤ 0 → `mudou`; item já `escrita_pedida` + portão falha → só conferência, sem nova escrita; ordem das chamadas registrada no mock termina em `lerOfertas` → `portoes` → `alterarPreco`. Rodar → falham.
- [ ] **Step 2:** Implementar. `pnpm test -- executar` → passa (inclusive os 84 KB atuais sem regressão). Commit.

### Task 7: Tela "Pedidos de agentes" em Publicados

**Files:**
- Create: `src/hooks/usePedidosAgente.ts`, `src/components/operacoes/pedidos-agente.tsx`
- Modify: `src/pages/Publicados.tsx`, `src/components/operacoes/dialog-reajuste.tsx` (modo pedido: MLB e preço fixos, "margem do pedido" + semáforo + aviso do cupom, botões Aprovar/Recusar)
- Test: `src/components/operacoes/__tests__/pedidos-agente.test.tsx`, `dialog-reajuste.test.tsx`

- [ ] **Step 1:** Testes: botão "Pedidos de agentes (N)" só para admin e só com N > 0; abrir chama `preview_pedido`; `desatualizado` mostra o motivo e não mostra Aprovar; Aprovar chama `aprovar_pedido` com as confirmações; Recusar com motivo opcional; select de motivo, se houver, usa `src/components/ui/select.tsx`. Rodar → falham.
- [ ] **Step 2:** Implementar. `pnpm test -- pedidos-agente dialog-reajuste` → passa; `pnpm preflight` → verde. Print real em 1440 e 390 px (Playwright, sessão própria). Commit.

### Task 8: Docs, revisão, deploy e aceite

- [ ] **Step 1:** Guias `docs/reference/acesso-de-agentes.md` e `docs/reference/api-agentes.md` (as duas ferramentas, a quinta caixa, o que `pedir_preco` não protege), `docs/reference/edge-functions.md`, `docs/TASKS.md`, `CONTEXT.md` (Pedido de publicação → pedido de preço). Commit.
- [ ] **Step 2:** Revisão independente do diff (Codex Sol mais recente via `codex debug models`, high, `-s read-only`, `< /dev/null`), em partes de até ~400 linhas; corrigir; repetir até sem achado alto.
- [ ] **Step 3:** **Pedir OK** e deployar nesta ordem: migration (já na Task 1) → `agentes` → `agente-conexoes` → `operacoes-massa` → toda edge que importe transitivamente os `_shared` alterados (grep no momento do deploy; hoje direto só `agentes`, `agente-conexoes`, `operacoes-massa`) → conferir arquivos baixados = commit e `verify_jwt` de cada uma → merge (CI verde) → front sai no Render.
- [ ] **Step 4:** Aceite pela edge real: chave temporária via SQL com `{margens,pedir_preco}` (hash sha256, `criada_por` do admin), JSON-RPC: MLB em promoção → `em_promocao`; texto → `alvo_nao_mlb`; MLB que o Diego escolher → `pendente`; repetir → mesmo `pedido_id`; revogar a chave → pedido `cancelado` na abertura. **Aprovação real só com OK, no MLB escolhido pelo Diego**; depois `publiai_pedido_preco` → `confirmado_no_ml`. Revogar a chave temporária.

---

**Classificação:** crítica. Revisão independente antes do merge (Task 8, Step 2).
