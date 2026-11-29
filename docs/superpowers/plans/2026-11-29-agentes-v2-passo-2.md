# API de agentes v2, passo 2: plano de implementação

> **Para agentes executores:** sub-skill obrigatória: superpowers:subagent-driven-development. Passos com checkbox (`- [ ]`).

**Objetivo:** `publiai_meu_dia`, `publiai_vendas` e a permissão `vendas`, somente leitura, reaproveitando o cálculo do resumo diário do Telegram.

**Arquitetura:**
- Regra pura em `_shared/agentes/vendas.ts`, com IO injetado e o `orgId` vindo só da autenticação.
- Saída por lista explícita de campos.
- Cache de 10 minutos, uma execução por vez e teto diário no Redis, todos fechando em falha.
- A permissão `vendas` revalida a cada chamada se quem criou a chave continua administrador ativo.

**Stack:** Deno edge functions (Supabase), TypeScript, vitest, React e Radix.

**Spec:** `docs/decisions/0210-acesso-de-agentes-mcp.md`, "## Emenda 7" (aprovada em 2026-11-29). Ler a emenda inteira antes de cada tarefa.

## Restrições globais

- **Escopo:**
  - Somente leitura. Nenhuma chamada ao Mercado Livre: estas ferramentas não usam `depsMargens` nem token.
  - Nunca chamar `processarJobResumo`, que sem `orgId` enfileira todas as lojas.
- **Permissões:**
  - Aceitas: `margens`, `catalogo`, `vendas`.
  - Padrão (campo omitido): `margens`, `catalogo`. **`vendas` nunca por omissão.**
- **Limites:**
  - Cache: 10 minutos.
  - Teto diário de recálculos: **200 por loja** (dia de São Paulo), somando as duas ferramentas.
  - Nomes de produto: no máximo 3 por cartão, cortados a 80 caracteres.
- **Saída do "meu dia" (allowlist):**
  - Entram valores, contagens, nomes de produto e SKU do estoque.
  - Nunca entram `orderId`, `packChave`, linha de devolução, comprador, endereço ou número de pedido.
- **Fórmula:** nenhuma nova. Números iguais aos de `montarDadosResumo`, `consultarHoje` e `consultarMes`.
- **Telegram:** o que ele manda hoje não pode mudar. Tocar em `_shared/notificacoes/gerencial/*` só de forma aditiva, e os testes atuais do resumo e do bot continuam passando sem alteração.
- **Ferramenta nova ou alterada:** `INSTRUCOES` (`mcp.ts`), teste e guias (`docs/reference/acesso-de-agentes.md`, `docs/reference/api-agentes.md`).
- **Comandos:**
  - teste: `pnpm vitest run <arquivo>`;
  - lint: `deno lint <caminhos>`;
  - `deno check` só com `--config supabase/functions/deno.json`;
  - portão final: `pnpm preflight`.
- **Migration, deploy e merge:**
  - migration só por `supabase migration new` + `db push`, **com OK do Diego**;
  - deploy e merge também com OK;
  - ordem: migration → `agentes` → `agente-conexoes` → merge.
- **Git:** `/usr/bin/git` com comandos simples. Commit termina com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Tela:** `Checkbox` de `src/components/ui/checkbox.tsx`.

## Roteamento de modelos (CLAUDE.md §0.1)

| Tarefa | Modelo |
|---|---|
| 1 (migration), 2 (permissão e revalidação), 3 (serviço de vendas, dado financeiro) | Opus |
| 4 (MCP, tela, instruções e guias) | Sonnet medium |
| Revisão final | Codex Sol high |

## Foco de revisão

1. **Chave existente ou criada sem o campo `permissoes`:** não vê nem chama ferramenta de vendas. Teste na Task 2.
2. **Criador da chave rebaixado ou removido:** chamada de vendas responde `sem_permissao`; margem e catálogo continuam funcionando. Teste na Task 2.
3. **Cache depois da meia-noite:** "ontem" muda; a chave do cache usa o dia de São Paulo. Teste na Task 3.
4. **Redis do cache fora ou teto atingido:** fecha com `limite_vendas` ou `indisponivel`, e nunca recalcula sem teto. Teste na Task 3.
5. **Seção que falha:** o cartão sai `indisponivel`, nunca `vazio`. Teste na Task 3.

---

### Task 1: Migration (check com `vendas` e filtro de loja na RPC de custo)

**Arquivos:** criar `supabase/migrations/<timestamp>_agentes_permissao_vendas.sql` por `supabase migration new agentes_permissao_vendas`. Antes, `git fetch` e conferir que o timestamp é maior que o da última migration da `origin/main`.

- [ ] **Passo 1: SQL.**
  - Um único `alter table public.agente_conexoes drop constraint if exists agente_conexoes_permissoes_check, add constraint agente_conexoes_permissoes_check check (permissoes <@ '{margens,catalogo,vendas}'::text[] and cardinality(permissoes) >= 1);`.
  - Default intocado e nenhum `update`.
  - `create or replace function public.platform_org_cost_catalog(...)`: cópia **exata** da versão vigente (a da migration mais recente que a define; conferir com `grep -l platform_org_cost_catalog supabase/migrations`), com uma única mudança: o join passa a `join public.familias f on f.id = v.familia_id and f.org_id = p_org`. Manter assinatura, `security definer`, `search_path`, grants e owner.
- [ ] **Passo 2:** escrever no relatório o SQL de teste em transação desfeita, **sem executar**: `begin; <migration>`, com estas asserções, terminando em `raise exception 'TESTE_OK'` e `rollback`:
  - insert com `'{vendas}'` passa;
  - insert com `'{vendas,x}'` falha com 23514;
  - o default continua `{margens,catalogo}`;
  - linhas existentes sem `vendas`;
  - `platform_org_cost_catalog` da maior loja devolve o mesmo `md5` do jsonb antes e depois.
- [ ] **Passo 3:** commit `feat(agentes): check com permissão vendas e filtro de loja na RPC de custo (migration, não aplicada)`.

### Task 2: Permissão `vendas` e revalidação do administrador

**Arquivos:**
- modificar `_shared/agentes/credencial.ts`, `conexoes.ts`, `mcp.ts`, `deps-banco.ts`, `auth-agente.ts` (se precisar) e `agentes/index.ts`;
- testes: `credencial.test.ts`, `conexoes.test.ts`, `conexoes-http.test.ts`, `mcp.test.ts`, `deps-banco.test.ts`.

**Interfaces:**
- **`credencial.ts`:**
  - `Permissao = 'margens' | 'catalogo' | 'vendas'`;
  - `PERMISSOES` (aceitas, as três);
  - `PERMISSOES_PADRAO: readonly Permissao[] = ['margens', 'catalogo']`;
  - `permissoesDaLinha` passa a aceitar `vendas`.
- **`conexoes.ts`:** `validarNova` com `permissoes` omitido devolve `[...PERMISSOES_PADRAO]`.
- **Revalidação** (o nome e o local da consulta ficam com o implementador, seguindo `deps-banco.ts`):
  - `criadorAdminAtivo(orgId, conexaoId): Promise<boolean>` devolve `true` só se `agente_conexoes.criada_por` não é nulo e esse usuário ainda é administrador ativo da organização, pela mesma fonte que `requireUserOrg` usa para `isAdmin`;
  - erro de leitura → `false` (fecha).
- **`mcp.ts`:**
  - ferramentas com `permissao: 'vendas'` exigem, depois do mapa, `await f.vendasAutorizada()` (nova dep em `Ferramentas`, ligada a `criadorAdminAtivo`);
  - `false` → `sem_permissao`, auditado.
  - Ordem: existe → permissão → (se `vendas`) criador ativo → argumentos.

**Testes:**
- [ ] **Testes que falham:**
  - `validarNova({nome:'x', dias:null})` → `permissoes` `['margens','catalogo']`;
  - `permissoesDaLinha(['vendas'])` → `['vendas']`;
  - `validarPermissoes(['vendas'])` → `['vendas']`;
  - `tools/list` com `['margens','catalogo']` não mostra ferramenta de vendas;
  - com `['vendas']` e o criador ativo, `tools/call` executa;
  - com o criador inativo → `sem_permissao` e auditoria `sem_permissao`; `publiai_margem_anuncio` com `['margens','vendas']` não consulta a revalidação;
  - `criadorAdminAtivo`: `criada_por` nulo → `false`; erro → `false`; filtra a organização.
- [ ] FAIL → implementar → PASS; lint; commit `feat(agentes): permissão vendas com revalidação do administrador`.

### Task 3: Serviço de vendas (`_shared/agentes/vendas.ts`)

**Arquivos:**
- criar `_shared/agentes/vendas.ts` e `__tests__/vendas.test.ts`;
- modificar `_shared/agentes/limite.ts` (teto) e, de forma aditiva, `_shared/notificacoes/gerencial/devolucoes.ts`, só se for preciso separar vencidas de próximas, com um campo novo que o Telegram ignore.

**Interfaces (produz):**
- `export function meuDia(d: DepsVendas): Promise<RespostaMeuDia>` e `export function vendas(periodo: unknown, d: DepsVendas): Promise<RespostaVendas>`.
- `DepsVendas`:
  - `{ agora: Date; dadosResumo(dia: string): Promise<DadosResumo>; consultarHoje(): Promise<...>; consultarMes(): Promise<...>; cache: { ler(chave): Promise<unknown | null>; gravar(chave, valor, ttlS): Promise<void>; trava(chave): Promise<'ok' | 'ocupado' | 'falha'> }; reservarRecalculo(): Promise<'ok' | 'limite' | 'falha'> }`;
  - as funções de dados já fechadas no `orgId` pela edge.
- **Respostas:**
  - **`RespostaMeuDia`:** `{ estado: 'ok'; periodo; fuso; apurado_em; dia; ontem: Kpis; lucro_ontem: LucroPeriodo; mes: Kpis; anterior: Kpis; rotulo_mes; rotulo_anterior; atencao: Cartao[] } | { estado: 'volume_alto' | 'limite_vendas' | 'indisponivel' }`.
  - **`Cartao`:** `{ secao: 'devolucao_vencida' | 'devolucao_48h' | 'estoque_campeao' | 'venda_prejuizo' | 'promocao_prejuizo' | 'promocao_prazo' | 'abaixo_minimo' | 'frete_subiu' | 'sem_custo'; estado: 'ok' | 'vazio' | 'indisponivel'; quantidade: number | null; valor_brl: number | null; nomes: string[] }`, sempre os 9 na ordem da emenda.
  - **`RespostaVendas`:** `{ estado: 'ok'; periodo; fuso; apurado_em; tipo: 'hoje' | 'mes'; atual: Kpis; comparacao: { rotulo: string; kpis: Kpis }; lucro: LucroPeriodo } | { estado: 'periodo_invalido' | 'volume_alto' | 'limite_vendas' | 'indisponivel' }`.
- **Cache:**
  - chave `agt:vd:v1:<org>:<ferramenta>:<janela>`, com `<janela>` = dia de São Paulo (`meu_dia` usa o dia de ontem; `hoje`, o dia; `mes`, `AAAA-MM`);
  - 600 s de validade;
  - a trava de execução única espera até 15 s pelo resultado e depois responde `indisponivel`.
- **Teto:** `reservarRecalculos(orgId, agora)`, `reservarDia('vrc', 200, ...)`, só em recálculo (acerto de cache não debita).

**Testes:**
- [ ] **Testes que falham:**
  - números de `meuDia` iguais aos de `DadosResumo` de entrada;
  - allowlist: `JSON.stringify` da resposta não contém `orderId`, `packChave` nem nenhuma chave fora do contrato;
  - nomes no máximo 3, cada um com até 80 caracteres;
  - `estoque: null` → cartão `estoque_campeao` `indisponivel`;
  - `promocoes: null` com módulo ligado e falha → `indisponivel`; sem módulo → `vazio` (decisão: módulo desligado é `vazio`);
  - `VolumeAcimaDoLimite` → `volume_alto`;
  - `vendas('ano')` → `periodo_invalido`;
  - cache: segunda chamada não recalcula; virada do dia muda a chave;
  - teto `limite` → `limite_vendas`; `falha` → `indisponivel`;
  - trava `ocupado` por mais de 15 s → `indisponivel`;
  - falha na gravação do cache não derruba a resposta.
- [ ] FAIL → implementar → PASS; lint; commit `feat(agentes): serviço de vendas e meu dia`.

### Task 4: MCP, edge, tela, instruções e guias

**Arquivos:** modificar `_shared/agentes/mcp.ts`, `agentes/index.ts`, `src/hooks/useAgenteConexoes.ts`, `src/components/configuracoes/secao-agentes.tsx` e os dois guias, com os testes correspondentes.

**Passos:**
- [ ] **Ferramentas:**
  - `publiai_meu_dia`: sem argumentos, `permissao: 'vendas'`, auditoria com alvo `ontem:<AAAA-MM-DD>`, descrição `'Resumo do dia anterior (vendas, lucro e o que merece atenção), por seções. Requer permissão de vendas.'`;
  - `publiai_vendas`: `periodo` com enum `hoje` ou `mes`, alvo = o período, descrição `'Faturamento, pedidos, ticket e lucro de hoje até agora ou do mês corrente, com a comparação. Requer permissão de vendas.'`.
- [ ] **Edge:** monta `DepsVendas` com `orgId` da autenticação e um `admin` (sem `depsMargens`).
- [ ] **`INSTRUCOES`:** acrescentar, literalmente:
  - `'"O que merece minha atenção hoje" ou "como foi ontem": use publiai_meu_dia. Mostre só os cartões com itens, na ordem recebida, sem criar seção; cartão indisponivel: diga que aquela parte não pôde ser lida.'`
  - `'"Como estão as vendas hoje / no mês": use publiai_vendas e diga com o que está comparando (rotulo da comparacao).'`
  - `'Lucro null: falta confirmar a alíquota da loja. Cobertura com valores: diga quanto ficou de fora e por quê; nunca estime.'`
- [ ] **Tela:** terceira caixa "Vendas e lucro (faturamento, lucro e o resumo do dia)", desmarcada na criação e no padrão; lista e diálogo de Permissões mostram as três.
- [ ] **Guias:** ferramentas, estados (`volume_alto`, `limite_vendas`, `periodo_invalido`), limites (cache de 10 min e teto de 200 por dia) e a permissão `vendas` com a revalidação. Medido separado de inferência (tabela da emenda, sem nome de loja cliente além da Zaven).
- [ ] Testes, lint e `pnpm preflight` verdes; commit `feat(agentes): meu dia e vendas no MCP, tela e guias`.

### Fechamento

1. **Revisão:** Codex Sol high do branch, com pacote sanitizado.
2. **OK do Diego para:**
   - teste do SQL em transação desfeita, seguido de `db push` e `db:check`;
   - deploy de `agentes` e `agente-conexoes`, com versões e arquivos conferidos;
   - merge.
3. **Aceite na Zaven:**
   - chave sem `vendas` não vê as ferramentas novas;
   - o Diego marca `vendas` e pede "o que merece minha atenção hoje?" e "como estão as vendas hoje?";
   - os números são comparados com o `/ontem` e o `/hoje` do Telegram no mesmo minuto.
4. **Documentos:** ADR (aceite, com medido e inferência), `docs/project-status.md`, memória e cofre.
