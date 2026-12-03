# Preço mínimo de venda por organização: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o parâmetro `configuracoes.piso_planilha` decidir o significado da coluna PRECO. No valor `preco_venda`, as promoções, o reajuste e o resumo do Telegram comparam o preço pago com `variacoes.preco`. Nas demais orgs nada muda.

**Architecture:** O modo é lido uma vez por execução (`lerModoPiso`). Ele viaja no `Cadastro` das promoções e é carimbado em cada `ProjecaoCor` como `modo_piso`. O semáforo ganha um 4º argumento opcional `regua`; sem ele, o resultado é o de hoje. O "até onde ir" ganha um ramo para `preco_venda`. O front lê o modo da projeção para o semáforo e o da configuração só para trocar rótulos.

**Tech Stack:** React + TS (Vite, vitest), Supabase Postgres (migrations via CLI), Deno edge functions com `_shared/`.

**Spec:** `docs/decisions/0212-preco-minimo-de-venda-por-organizacao.md` (ler inteiro, inclusive E1–E14 e "Ajustes do plano").

## Global Constraints

- Tipo: `export type PisoPlanilha = 'liquido' | 'preco_venda'`. Padrão `'liquido'`. Linha ausente = `'liquido'`. Erro de leitura lança e nunca cai em `'liquido'` em silêncio.
- Sem o argumento `regua` (ou com `modo: 'liquido'`), toda função alterada devolve exatamente o resultado de hoje. As outras orgs não podem mudar.
- 🔴 vem sempre primeiro: `custo != null && custo > 0 && liquido < custo` → `'vermelho'`, nos dois modos.
- Trava de R$ 19 (`PRECO_MIN_PROMOCAO`) inalterada.
- Migration só por `supabase migration new` + `supabase db push`, validando com `npm run db:check` (ADR-0043).
- Rótulo no modo `preco_venda`: "preço mín. venda". Texto do "nenhum preço": "Nem o maior preço da faixa atinge o preço mínimo de venda e cobre o custo."
- Repo público: não citar nome de cliente em código, teste, commit ou doc.
- Validação antes de cada commit: `pnpm test -- <escopo>`, `pnpm lint` nos arquivos, `pnpm build`. Portão final: `pnpm preflight`.

## Review Focus

1. Org em `liquido` com projeção gravada antes da migration (sem `modo_piso`): tem que ser tratada como `liquido`, sem forçar recálculo nem mudar cor. Teste na Task 3.
2. `PRECO` ausente no modo `preco_venda`, com custo conhecido: 🔴 calculado pelo líquido; caso contrário motivo `sem_preco_minimo` e rótulo "Sem preço mínimo cadastrado". Nunca 🟢 por comparar preço com custo. Teste na Task 3.
3. `PRECO` acima de `preco_max` da faixa → `nenhum`. Teste na Task 3.
4. Projeção em `liquido` lida por operação de org já em `preco_venda`: recalcula pela tarifa exata e não usa a gravada. Teste na Task 4.
5. Venda com cupom do vendedor abaixo de `PRECO` → conta como abaixo do mínimo; a mesma venda em org `liquido` segue a regra de hoje. Teste na Task 6.

---

### Task 1: Coluna, proteção e leitura do modo (backend)

**Files:**
- Create: `supabase/migrations/<timestamp>_configuracoes_piso_planilha.sql` (gerar com `supabase migration new configuracoes_piso_planilha`)
- Create: `supabase/functions/_shared/preco/modo-piso.ts`
- Test: `supabase/functions/_shared/preco/__tests__/modo-piso.test.ts`
- Modify: `src/lib/database.types.ts` (coluna `piso_planilha: string` em `configuracoes` Row/Insert/Update)

**Interfaces:**
- Produces: `export type PisoPlanilha = 'liquido' | 'preco_venda'`; `export async function lerModoPiso(admin: SupabaseClient, orgId: string): Promise<PisoPlanilha>` em `_shared/preco/modo-piso.ts`.

- [ ] **Step 1: Migration** seguindo `20261109122959_configuracoes_ai_model_galeria.sql` linha a linha: `add column if not exists piso_planilha text not null default 'liquido'`; `check (piso_planilha in ('liquido','preco_venda'))`; `comment on column`; `grant select (piso_planilha) on public.configuracoes to authenticated`; trigger `configuracoes_proteger_piso_planilha` com a mesma condição de papel e `is_super_admin()`. Diferença: no INSERT, recusa `new.piso_planilha <> 'liquido'`. Mensagem: `'piso_planilha só é alterado pelo admin da plataforma'`, errcode `42501`.
- [ ] **Step 2:** `npm run db:check` → passa.
- [ ] **Step 3: Teste que falha** `modo-piso.test.ts`, com o fake de PostgREST que já existe nos testes de `_shared`:
  - linha `{ piso_planilha: 'preco_venda' }` → `'preco_venda'`
  - nenhuma linha → `'liquido'`
  - erro do PostgREST → rejeita (`await expect(...).rejects.toThrow()`)
  - valor fora do domínio (`'x'`) → rejeita
- [ ] **Step 4:** Implementar `lerModoPiso` (`.from('configuracoes').select('piso_planilha').eq('org_id', orgId).maybeSingle()`). Rodar os testes → PASS.
- [ ] **Step 5:** Atualizar `database.types.ts`. Rodar `pnpm build` → passa. Commit `feat(precos): coluna piso_planilha protegida + lerModoPiso (ADR-0212)`.

### Task 2: Semáforo com régua de preço (3 cópias + paridade)

**Files:**
- Modify: `src/lib/semaforo.ts`, `supabase/functions/_shared/preco/semaforo.ts`, `supabase/functions/_shared/promocoes/projecao.ts:7-13` (`semaforo`)
- Test: `tests/lib/paridade-semaforo-promocoes.test.ts`

**Interfaces:**
- Produces (as 3 cópias, mesma assinatura): `calcularSemaforo(liquido: number | null, piso: number, custo: number | null, regua?: { modo: PisoPlanilha; preco: number | null }): Semaforo` e `semaforo(...)` (mesmos parâmetros). Em `preco_venda`: `liquido == null` → `'indisponivel'`; regra 🔴; `preco == null` → `'indisponivel'`; `preco >= piso` → `'verde'`; senão `'amarelo'`. O front declara `PisoPlanilha` em `src/lib/semaforo.ts`; as edges importam de `_shared/preco/modo-piso.ts`.

- [ ] **Step 1: Teste que falha.** Estender a paridade para as 3 funções (front, `_shared/preco/semaforo.ts`, `projecao.ts#semaforo`) com valores esperados explícitos:
  - `(30, 18.39, 2.98, {modo:'preco_venda', preco:18.39})` → `'verde'`
  - `(30, 18.39, 2.98, {modo:'preco_venda', preco:18.34})` → `'amarelo'`
  - `(2, 18.39, 2.98, {modo:'preco_venda', preco:25})` → `'vermelho'`
  - `(30, 18.39, 2.98, {modo:'preco_venda', preco:null})` → `'indisponivel'`
  - `(null, 18.39, 2.98, {modo:'preco_venda', preco:20})` → `'indisponivel'`
  - os casos atuais sem `regua` e com `{modo:'liquido', preco: 999}` dão o mesmo resultado de hoje
- [ ] **Step 2:** `pnpm test -- paridade-semaforo` → FAIL.
- [ ] **Step 3:** Implementar nas 3 cópias.
- [ ] **Step 4:** Rodar a paridade e `pnpm test -- semaforo` → PASS. Commit `feat(precos): semáforo com régua de preço mínimo de venda`.

### Task 3: Promoções: cadastro com modo, "até onde ir" e carimbo na projeção

**Files:**
- Modify: `supabase/functions/_shared/promocoes/cadastro.ts` (`Cadastro.modo`, `montarCadastro(variacoes, itensUp, modo = 'liquido')`)
- Modify: `supabase/functions/_shared/promocoes/deps.ts:63` (`carregarCadastro(admin, orgId, modo: PisoPlanilha = 'liquido')`) e `:224` (sync: `lerModoPiso` e depois `carregarCadastro(admin, orgId, modo)`)
- Modify: `supabase/functions/_shared/promocoes/tipos.ts:61` (`ProjecaoCor.modo_piso?: PisoPlanilha`; `MotivoSemLiquido` ganha `'sem_preco_minimo'`)
- Modify: `supabase/functions/_shared/promocoes/projecao.ts:53-76` (`ateQuantoDescer`)
- Modify: `supabase/functions/_shared/promocoes/sincronizar.ts:93-145` (`projetarCor`)
- Test: `__tests__/projecao.test.ts`, `__tests__/sincronizar.test.ts`, `__tests__/cadastro.test.ts`

**Interfaces:**
- Consumes: Task 1 `PisoPlanilha`, `lerModoPiso`; Task 2 `semaforo(..., regua)`.
- Produces: `Cadastro.modo: PisoPlanilha`; `ProjecaoCor.modo_piso` (ausente = `'liquido'`); `ateQuantoDescer(entrada: { piso; custo; aliquotaPct; min; max; modo?: PisoPlanilha }, tarifaEm)`, com o retorno de hoje.

- [ ] **Step 1: Testes que falham** em `projecao.test.ts` (`ateQuantoDescer` com `modo:'preco_venda'`, tarifas do fixture de hoje):
  - `piso 18.39`, custo baixo, faixa `[10, 30]` → `{ valor: 18.39, motivo: null }`, sem gross-up no PRECO
  - custo cujo empate fica acima de `PRECO` → `valor` = o empate (o mesmo valor que o modo de hoje dá com `piso = custo`)
  - `piso 35`, faixa `[10, 30]` → `{ valor: null, motivo: 'nenhum' }`
  - `piso 5`, custo baixo, faixa `[10, 30]` → `{ valor: null, motivo: 'qualquer' }`
  - sem `modo` → mesmos resultados dos testes atuais (já existentes, sem alterar)
- [ ] **Step 2:** Rodar → FAIL. Implementar: em `preco_venda`, rodar o algoritmo atual com `piso: custo` (perna do custo). Perna do custo `nenhum` ou `PRECO > max` → `nenhum`. Senão `valor = max(PRECO, perna.valor ?? min)`; `valor <= min` → `qualquer`. Rodar → PASS.
- [ ] **Step 3: Testes que falham** em `sincronizar.test.ts` (`projetarItem` com cadastro `modo:'preco_venda'`):
  - preço avaliado 18,34, PRECO 18,39, líquido > custo → cor `'amarelo'`, `modo_piso: 'preco_venda'`
  - preço avaliado 18,39 → `'verde'`
  - sem PRECO, com custo, líquido < custo → `'vermelho'`; líquido ≥ custo → `semaforo 'indisponivel'`, `motivo 'sem_preco_minimo'`
  - "até onde ir" calculado abaixo de 19 e faixa até 30 → `19`; se o líquido em 19 ficar abaixo do custo → `{ null, 'nenhum' }` (E4)
  - cadastro `liquido` → mesma saída de hoje, com `modo_piso: 'liquido'`
  - kit de 3 unidades (fixture de pack de `cadastro.test.ts`) → piso 3 × PRECO comparado com o preço
- [ ] **Step 4:** Implementar em `projetarCor`. Em `preco_venda`, `r.piso == null` deixa de ser `sem_custo` e segue o cálculo com a régua. Passar `modo: cad.modo` a `ateQuantoDescer`. Fazer a reconferência pós-trava só em `preco_venda`. Gravar `modo_piso: cad.modo` na base. Rodar → PASS.
- [ ] **Step 5:** `pnpm test -- promocoes`, depois `pnpm build`. Commit `feat(promocoes): preço mínimo de venda no sync e no até onde ir`.

### Task 4: Operações em massa e reajuste

**Files:**
- Modify: `supabase/functions/_shared/operacoes/validar.ts:29-46` (`semaforoNoPreco`, `semaforoReal`)
- Modify: `supabase/functions/_shared/operacoes/deps.ts:67` e `operacoes/reajuste/deps.ts:133` (`lerModoPiso` e depois `carregarCadastro(admin, orgId, modo)`; passar `modo` ao `semaforoReal`)
- Modify: `supabase/functions/_shared/operacoes/reajuste/tipos.ts:8` (`CorAvaliada.modo_piso: PisoPlanilha`), `reajuste/deps.ts:146` (copiar `p.modo_piso ?? 'liquido'`), `reajuste/avaliacao.ts:33` (`mudouAvaliacao` também compara `modo_piso`)
- Test: `operacoes/__tests__/validar.test.ts`, `reajuste/__tests__/avaliacao.test.ts`

**Interfaces:**
- Consumes: Task 3 `ProjecaoCor.modo_piso`, `Cadastro.modo`.
- Produces: `semaforoNoPreco(projecao: ProjecaoCor[], preco: number | null): Semaforo` (usa a régua quando a cor tem `modo_piso === 'preco_venda'`; nesse modo o fallback `piso ?? custo` não se aplica: sem piso → `indisponivel`, salvo 🔴); `semaforoReal(l, preco, exato, modo: PisoPlanilha)`.

- [ ] **Step 1: Testes que falham:**
  - `semaforoNoPreco` com cor `modo_piso 'preco_venda'`, piso 18,39, preço 18,34 → `'amarelo'`
  - mesma cor sem `modo_piso` → resultado de hoje
  - `semaforoReal` com preço = avaliado, mas `modo` diferente do `modo_piso` gravado → chama `exato` (spy chamado uma vez)
  - `mudouAvaliacao` com `modo_piso` diferente e números iguais → `true`
  - reajuste: faixa de atacado a 17,00 com PRECO 18,39 no modo `preco_venda` → cor `'amarelo'` (E6)
- [ ] **Step 2:** Rodar → FAIL. Implementar. Rodar → PASS.
- [ ] **Step 3:** `pnpm test -- operacoes`, depois `pnpm build`. Commit `feat(operacoes): reajuste e operações em massa no preço mínimo de venda`.

### Task 5: Front: semáforo, simulação, rótulos e chave do super-admin

**Files:**
- Modify: `src/lib/promocoes.ts:22-27` (`CorProjetada.modo_piso?: 'liquido' | 'preco_venda'`), `:157` (`rotuloSemLiquido`: motivo `sem_preco_minimo` → `'Sem preço mínimo cadastrado'`)
- Modify: `src/lib/operacoes.ts:44-52` (`semaforoNoPreco` igual ao do backend, Task 4)
- Modify: `src/lib/promocao-simulacao.ts:77` (validade exige também `o.modo_piso === c.modo_piso`)
- Modify: `src/lib/queries.ts` + `src/hooks/useConfiguracoes.ts`: `fetchPisoPlanilha()`, `upsertPisoPlanilha(modo)`, `usePisoPlanilha()` (todo usuário lê, para os rótulos) e `useSalvarPisoPlanilha()` (no `onSuccess` invalida a chave e dispara `useAtualizarPromocoes` para ressincronizar, E5), no padrão de `useModeloGaleria`
- Modify: `src/components/configuracoes/secao-precos.tsx` (linha com `Select` de `src/components/ui/select.tsx`, opções "Líquido mínimo (padrão)" e "Preço mínimo de venda", renderizada só com `profile?.is_super_admin`)
- Modify (rótulos, só no modo `preco_venda`): `src/components/promocoes/sheet-cores.tsx:59` ("preço mín. venda"), `preview-operacao.tsx:293` e `:346` ("Menor preço da faixa do ML que respeita o seu preço mínimo de venda e cobre o custo."), `src/pages/PromocaoDetalhe.tsx:103` e `:543` (texto do "nenhum" da Global Constraints), `src/components/estoque/linha-variacao-form.tsx:184-188` e `detalhes-sku.tsx:27`
- Test: `src/lib/__tests__/operacoes.test.ts`, `src/lib/__tests__/promocao-simulacao.test.ts`, `src/components/configuracoes/__tests__/` (seção visível só para super-admin)

**Interfaces:**
- Consumes: formato `modo_piso` das Tasks 3 e 4.
- Produces: `usePisoPlanilha(): UseQueryResult<'liquido' | 'preco_venda'>`.

- [ ] **Step 1: Testes que falham:**
  - front `semaforoNoPreco` com os 2 primeiros casos da Task 4 → mesmos resultados (paridade)
  - `sobreporSimulacao` com `modo_piso` diferente → `ate_quanto: null`
  - `SecaoPrecos` com usuário comum → sem a linha "Preço mínimo de venda"; com super-admin → com a linha
- [ ] **Step 2:** Rodar → FAIL. Implementar. Rodar → PASS.
- [ ] **Step 3:** Texto do estoque no modo `preco_venda` (exato): "Preço mínimo que o comprador pode pagar no Mercado Livre. Promoções, reajuste e o resumo do Telegram avisam quando o preço fica abaixo dele. A Revisão de produtos novos ainda o trata como líquido mínimo."
- [ ] **Step 4:** `pnpm test -- src/lib src/components/promocoes src/components/configuracoes`, `pnpm lint`, `pnpm build`. Commit `feat(promocoes): rótulos e chave de preço mínimo de venda no front`.

### Task 6: Resumo gerencial (Telegram) e `meu_dia`

**Files:**
- Modify: `supabase/functions/_shared/notificacoes/gerencial/resultado.ts:206-233` (`contarAtencao(itens, pisoPorCodigo, modo: PisoPlanilha = 'liquido')`; régua com `preco: it.venda / it.quantidade`)
- Modify: `supabase/functions/_shared/notificacoes/gerencial/resumo-io.ts:156-162` (`lerModoPiso` no mesmo `Promise.allSettled` de `lerPisos`; falha de qualquer um → `pisos = null` e vai a `falhas`, como hoje)
- Test: `__tests__/resultado.test.ts`, `__tests__/resumo-io.test.ts`

**Interfaces:**
- Consumes: Task 1 `lerModoPiso`; Task 2 `calcularSemaforo(..., regua)`.

- [ ] **Step 1: Testes que falham** (`resultado.test.ts`):
  - modo `preco_venda`, piso 18,39, venda 17,39 (qtd 1, já com cupom), líquido > custo → `abaixoMinimo 1`
  - mesma venda com `venda 36,78`, qtd 2 → `abaixoMinimo 0`
  - modo `liquido` → resultado igual ao teste atual equivalente
  - kit: código com piso de unidade 18,39 e venda unitária 55,17 → não conta (E14)
  - `resumo-io.test.ts`: leitura do modo falhando → `atencao` calculada com piso vazio e erro em `falhas`
- [ ] **Step 2:** Rodar → FAIL. Implementar. Rodar → PASS.
- [ ] **Step 3:** `pnpm test -- notificacoes agentes`, depois `pnpm build`. Commit `feat(telegram): abaixo do mínimo pelo preço pago no modo preço mínimo de venda`.

### Task 7: Docs, revisão e deploy

**Files:**
- Modify: `docs/TASKS.md`, `docs/reference/edge-functions.md`, `docs/reference/modelo-de-dados.md` (coluna nova). Seguir a skill `docs-update-checklist`.
- Modify: ADR-0212 → Status "Aceito" após o merge.

- [ ] **Step 1:** `pnpm preflight` → verde.
- [ ] **Step 2:** Revisão crítica independente obrigatória: Codex (`gpt-N.M-sol` mais recente, effort high, `-s read-only`, `< /dev/null`), só com o diff e os arquivos relacionados. Corrigir os achados.
- [ ] **Step 3:** Push, CI verde (`frontend`, `backend-lint`), merge fast-forward na `main`.
- [ ] **Step 4:** `supabase db push`. Depois, deploy de toda edge que importa os arquivos `_shared` alterados. Lista mínima: `sincronizar-promocoes`, `operacoes-massa`, `resumo-diario`, `agentes`. Conferir com `rg -l "promocoes/|operacoes/|notificacoes/gerencial/|preco/semaforo" supabase/functions/*/index.ts` e checar a versão ativa de cada uma.
- [ ] **Step 5:** Na org cliente, ligar o modo (Configurações → Preços, em sessão de suporte), conferir a ressincronização e checar um item conhecido na tela de promoção ("até onde ir" = coluna F).
