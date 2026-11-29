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
  - Teto diário de recálculos: **200 por loja** (decisão do Diego, 29/11) (dia de São Paulo), somando as duas ferramentas.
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
| 1 (migration), 2 (permissão e criador), 3 (serviço, seções, MCP e edge: caminho financeiro completo) | Opus |
| 4 (tela, instruções e guias) | Sonnet medium |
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
  - `platform_org_cost_catalog` da maior loja devolve o mesmo `md5` do jsonb antes e depois; e, com uma variação sintética da loja A ligada a uma família sintética da loja B (inseridas na transação), a RPC de A exclui o vínculo cruzado e mantém o legítimo. Conferir a definição vigente da RPC no repositório (assinatura, corpo, `search_path`, owner, grants) antes de copiar.
- [ ] **Passo 3:** commit `feat(agentes): check com permissão vendas e filtro de loja na RPC de custo (migration, não aplicada)`.

### Task 2: Permissão `vendas` no padrão e consulta do criador

**Arquivos:** modificar `_shared/agentes/credencial.ts`, `conexoes.ts` e `deps-banco.ts`; testes `credencial.test.ts`, `conexoes.test.ts`, `conexoes-http.test.ts` e `deps-banco.test.ts`.

**Interfaces (produz):**
- **`credencial.ts`:**
  - `Permissao = 'margens' | 'catalogo' | 'vendas'`;
  - `PERMISSOES` (aceitas, as três);
  - `PERMISSOES_PADRAO: readonly Permissao[] = ['margens', 'catalogo']`;
  - `LinhaConexao` ganha `criada_por: string | null`.
- **`conexoes.ts`:** `validarNova` com `permissoes` omitido devolve `[...PERMISSOES_PADRAO]`; `validarPermissoes` aceita `vendas`.
- **`deps-banco.ts`:**
  - `buscarConexaoPorHash` passa a selecionar `criada_por`;
  - nova `criadorAdminAtivo(admin, orgId, criadaPor: string | null): Promise<boolean>`:
    - lê `profiles` por `id = criadaPor`;
    - `true` só se `org_id = orgId`, `is_active` e `is_admin`;
    - sessão de suporte nunca conta, porque `is_super_admin` não substitui `is_admin` da loja;
    - `criadaPor` nulo ou erro → `false`.

**Testes:**
- [ ] **Testes que falham:**
  - `validarNova({nome:'x', dias:null})` → `['margens','catalogo']`;
  - `validarPermissoes(['vendas'])` → `['vendas']`;
  - **criação pelo HTTP com o campo omitido grava `['margens','catalogo']`** (mock do insert);
  - `buscarConexaoPorHash` seleciona `criada_por`;
  - `criadorAdminAtivo`:
    - admin ativo da mesma loja → `true`;
    - rebaixado (`is_admin` falso) → `false`;
    - inativo → `false`;
    - admin de **outra** loja → `false`;
    - `criadaPor` nulo → `false`;
    - erro → `false`.
- [ ] FAIL → implementar → PASS; lint; commit `feat(agentes): permissão vendas no padrão e consulta do criador`.

### Task 3: Serviço de vendas, seções tolerantes a falha, MCP e edge

**Arquivos:**
- **criar:** `_shared/agentes/vendas.ts` e `__tests__/vendas.test.ts`;
- **modificar, de forma aditiva e preservando a saída do Telegram:**
  - `_shared/notificacoes/gerencial/resumo-io.ts`;
  - `devolucoes.ts`;
  - `consultas.ts`;
- **modificar:** `_shared/agentes/limite.ts`, `_shared/agentes/mcp.ts` (registro das 2 ferramentas e autorização) e `agentes/index.ts` (ligação);
- **testes:** os existentes do resumo, do bot e de `consultas` passam **sem alteração**.

**Seções tolerantes a falha (sem mudar o Telegram):**
- Extrair de `montarDadosResumo` uma `lerSecoesResumo(admin, orgId, dia, agora)` que lê cada seção com `Promise.allSettled`.
- **O que ela devolve:**
  - KPIs e itens (leitura principal: a falha dela propaga, e `VolumeAcimaDoLimite` vira `volume_alto` na ferramenta);
  - um mapa `secao → 'ok' | 'indisponivel'` para devoluções, frete, pisos, promoções e estoque.
- `promocoes` distingue `modulo_desligado` (cartão `vazio`) de falha (cartão `indisponivel`).
- `montarDadosResumo` passa a chamar `lerSecoesResumo` e **relança a primeira falha**, como hoje. Teste: o resumo do Telegram continua falhando nos mesmos casos e com o mesmo texto.
- **Devoluções:** uma função nova devolve `{ vencidas, proximas48h }`, contando cada reclamação uma vez. `vencidas + proximas48h` = o `prazoProximo` atual (teste de paridade).
- **Frete:** contagem total de pedidos com aviso (`ids.length`) mais os títulos. O corte em 5 continua só no Telegram; no cartão, até 3 nomes.
- **Estoque:** o cartão leva nome e SKU (`ItemEstoque.codigo`).

**KPIs: de 4 para 2 RPCs** (`consultas.ts`): `kpisPeriodo` passa a receber o período e lê só as janelas usadas.
- `hoje` lê hoje e ontem até a mesma hora.
- `mes` lê o mês corrente e o mês anterior até o dia equivalente, inclusive em mês mais curto.
- Testes:
  - quais 2 janelas cada período consulta;
  - o texto do `/hoje` e do `/mes` do bot continua igual.

**Contrato público (nomes fixos):**
- **`RespostaMeuDia`:** `{ estado: 'ok', periodo, fuso, apurado_em, dia, ontem: Kpis, mes: Kpis, anterior: Kpis, rotulo_mes, rotulo_anterior, lucro_ontem: Lucro, atencao: Cartao[] }`.
- **`RespostaVendas`:** `{ estado: 'ok', periodo, fuso, apurado_em, tipo: 'hoje' | 'mes', atual: Kpis, comparacao: { rotulo, kpis: Kpis }, lucro: Lucro }`.
- **`Lucro`:** `{ lucro_brl: number | null, motivo: 'aliquota_nao_confirmada' | null, cobertura: { venda_sem_custo_brl, venda_sem_imposto_brl, venda_custo_estimado_brl, pedidos_frete_nao_lido, pct_venda_com_lucro } }`, vindos de `LucroPeriodo` sem conta nova.
- **`Cartao`:** `{ secao, estado: 'ok' | 'vazio' | 'indisponivel', quantidade: number | null, valor_brl: number | null, itens: { nome: string; sku?: string }[] }`, sempre os 9 na ordem da emenda. Até 3 itens, nome com até 80 caracteres.
- **Estados:** `volume_alto`, `limite_vendas`, `periodo_invalido` e `indisponivel`.

**Cache, trava e teto:**
- **Namespace:** fechado na edge com o `orgId` autenticado. `DepsVendas.cache` recebe só o sufixo e monta `agt:vd:v1:<orgId>:<ferramenta>:<janela>`.
- **Janelas da chave:**
  - `meu_dia` usa o dia de ontem;
  - `hoje` usa o dia;
  - `mes` usa `AAAA-MM-DD` (o dia entra, para a comparação virar à meia-noite).
- **Um só `agora`** por chamada, para consulta, chave e auditoria.
- **Fluxo de uma chamada:**
  1. Ler o cache; acertou → responde, sem debitar.
  2. Erro de leitura do cache → `indisponivel`, sem calcular.
  3. Errou → adquirir a trava `SET NX PX 20000` com um token aleatório. Falha do Redis na trava → `indisponivel`.
  4. **Venceu a trava:** relê o cache, reserva 1 no teto (`reservarDia('vrc', 200, orgId, 1, agora)`; `limite` → `limite_vendas`, `falha` → `indisponivel`), calcula e grava 600 s.
     - **A falha de gravação não derruba a resposta:** o cálculo e o débito já aconteceram. Este é o único caso de falha que não fecha, e fica registrado em log.
     - Libera a trava só se o token for o dela (Lua, comparar e apagar).
  5. **Perdeu a trava:** relê o cache a cada 500 ms por até 15 s; acabou o tempo → `indisponivel`.
  6. **Ordem do caso de vendas:** autorização e criador antes do passo 1, para nada ser lido do cache sem autorização.

**MCP e edge:**
- **Ferramentas:**
  - `publiai_meu_dia` (sem argumentos): descrição `'Resumo do dia anterior (vendas, lucro e o que merece atenção), por seções. Requer permissão de vendas.'`;
  - `publiai_vendas` (`periodo` com enum `hoje` ou `mes`): descrição `'Faturamento, pedidos, ticket e lucro de hoje até agora ou do mês corrente, com a comparação. Requer permissão de vendas.'`;
  - as duas com `permissao: 'vendas'`.
- **Ordem da chamada:**
  1. a ferramenta existe;
  2. o mapa de permissões libera;
  3. `vendasAutorizada()` (nova dep de `Ferramentas`, ligada a `criadorAdminAtivo` com o `criada_por` da autenticação);
  4. os argumentos são válidos;
  5. só então o serviço roda.
- Falhou o mapa ou o criador → `sem_permissao` com `isError`, auditado, e **nenhuma** leitura de cache ou de cálculo.
- **Auditoria:**
  - `ontem:<AAAA-MM-DD>` para o meu dia;
  - `hoje` ou `mes` para vendas.
- **Edge:**
  - monta `DepsVendas` com o `orgId` da autenticação e o `admin`, sem `depsMargens` nem token de ML;
  - o resultado de `autenticarAgente` passa a carregar `criadaPor`.

**Testes que falham:**

- **Paridade:**
  - meu dia: números iguais aos de `lerSecoesResumo` e `DadosResumo`;
  - `Lucro` mapeado campo a campo, com o caso de lucro `null`.
- **Allowlist:**
  - nem a resposta nem o objeto passado a `cache.gravar` contêm `orderId`, `packChave` ou chave fora do contrato;
  - a comparação é por objeto esperado completo.
- **Seções:** cada uma das falhas reais (devoluções, frete, pisos, promoções, estoque) deixa só o seu cartão `indisponivel`, e os KPIs sobrevivem.
- **Volume:**
  - `VolumeAcimaDoLimite` na leitura principal → `volume_alto`;
  - no estoque → cartão `indisponivel`.
- **Concorrência e isolamento:**
  - duas chamadas simultâneas da mesma loja: **um** cálculo e **um** débito;
  - duas lojas não compartilham cache.
- **Teto:**
  - a 200ª reserva passa e a 201ª é recusada;
  - o teto soma as duas ferramentas e duas conexões.
- **Falhas do Redis:**
  - erro na leitura do cache, na trava ou na reserva → zero consultas financeiras;
  - gravação que falha → a resposta sai mesmo assim.
- **Virada do dia:** a chave `mes` muda à meia-noite.
- **Autorização:**
  - **chave com `['margens','catalogo']` chamando direto as duas ferramentas** (sabendo os nomes) → `sem_permissao`, `isError: true`, auditoria e zero acesso a cache ou cálculo;
  - **criador rebaixado, inativo ou movido para outra loja, com o cache aquecido** → recusa antes do cache;
  - nenhuma chamada ao Mercado Livre (`depsMargens` não é montado).

Fechamento da tarefa:
- [ ] FAIL → implementar → PASS (inclusive os testes atuais de resumo, bot e consultas sem alteração); lint; commit `feat(agentes): meu dia e vendas (serviço, seções, MCP e edge)`.

### Task 4: Tela, instruções e guias

**Arquivos:** `_shared/agentes/mcp.ts` (`INSTRUCOES`), `src/hooks/useAgenteConexoes.ts`, `src/components/configuracoes/secao-agentes.tsx` e os dois guias, com os testes correspondentes.

- [ ] **`INSTRUCOES`:** acrescentar, literalmente:
  - `'"O que merece minha atenção hoje" ou "como foi ontem": use publiai_meu_dia. Mostre só os cartões com itens, na ordem recebida, sem criar seção; cartão indisponivel: diga que aquela parte não pôde ser lida.'`
  - `'"Como estão as vendas hoje / no mês": use publiai_vendas e diga com o que está comparando (rotulo da comparacao).'`
  - `'Lucro null: falta confirmar a alíquota da loja. Cobertura com valores: diga quanto ficou de fora e por quê; nunca estime.'`
- [ ] **Tela:** terceira caixa "Vendas e lucro (faturamento, lucro e o resumo do dia)", desmarcada na criação. A lista e o diálogo de Permissões mostram as três.
- [ ] **Guias:**
  - ferramentas e contrato público (nomes da Task 3);
  - estados `volume_alto`, `limite_vendas`, `periodo_invalido`;
  - cache de 10 min e teto de 200 por dia por loja (decisão do Diego em 29/11);
  - permissão `vendas` revalidada a cada chamada;
  - medido separado de inferência, sem nome de loja cliente além da Zaven.
- [ ] Testes, lint e `pnpm preflight` verdes; commit `feat(agentes): tela, instruções e guias de vendas`.

### Fechamento

1. **Revisão:** Codex Sol high do branch, com pacote sanitizado.
2. **OK do Diego para:**
   - teste do SQL em transação desfeita, seguido de `db push` e `db:check`;
   - deploy de `agentes` e `agente-conexoes`, com versões e arquivos conferidos;
   - merge.
3. **Aceite na Zaven:**
   - chave sem `vendas` não vê as ferramentas novas;
   - o Diego marca `vendas` e pede "o que merece minha atenção hoje?" e "como estão as vendas hoje?";
   - os números são comparados com o `/ontem` e o `/hoje` do Telegram a frio (primeira chamada ou mesmo `apurado_em`), já que o cache pode devolver um resultado de até 10 minutos antes.
4. **Documentos:** ADR (aceite, com medido e inferência), `docs/project-status.md`, memória e cofre.

## Revisão do plano (2026-11-29)

**Codex gpt-6.2-astra high, pacote sanitizado: REVISAR.** Os 2 bloqueadores foram aplicados:
- seções tolerantes a falha, extraídas de `montarDadosResumo` sem mudar o Telegram;
- contrato de cache, trava e teto fechado.

Os achados importantes também foram aplicados:
- devoluções vencidas separadas das próximas 48 h, com paridade do total;
- frete com contagem total;
- SKU no cartão de estoque;
- corte das RPCs de KPI de 4 para 2, com o texto do bot igual;
- chave mensal com o dia;
- contrato do lucro com nomes fixos e o cache também coberto pela lista fechada;
- teste de chamada direta sem a permissão;
- criador revalidado pela leitura do perfil (mesma loja, ativo, admin; suporte não conta), antes do cache;
- ensaio da RPC de custo com vínculo cruzado sintético;
- teto de 200 registrado como decisão do Diego;
- integração de segurança movida para a Task 3 (Opus).

Os ajustes não passaram por nova rodada.
