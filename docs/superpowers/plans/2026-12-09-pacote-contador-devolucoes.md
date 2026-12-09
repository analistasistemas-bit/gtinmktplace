# Pacote do contador — Devoluções: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o pacote do mês ganha uma seção **Devoluções** (PDF e xlsx), com os dados que a NF-e de devolução precisa, sem pesar no Disk IO do Supabase.

**Architecture:**
- O backend descobre quando o retorno chegou e guarda a nota original da venda em `ml_devolucoes`. Isso é uma etapa nova (`retornos`) do `reconciliar-faturamento`, que grava só na transição.
- O front lê essas linhas (RLS por org), classifica em blocos e escreve a seção nos relatórios.
- Cruza com as notas de devolução do zip pelo `refNFe`.

**Tech Stack:** Supabase (Postgres, Edge Functions Deno), QStash (rodada do reconciliar, ADR-0173), React + Vite, jsPDF + autotable, SheetJS, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-pacote-contador-devolucoes-design.md`. Base: main `be916210`.

## Global Constraints

- **Mês da devolução:** mês em que o produto voltou (`date_delivered` do envio de retorno), em America/Sao_Paulo.
- **Nada presumido:** sem data, quantidade ou valor presumidos. Sem o dado, a célula fica vazia e a linha recebe "conferir". Chave de nota nunca escolhida por palpite.
- **Escopo:** não emitir a nota de devolução e não prescrever CFOP. Mostra o CFOP original, e o contador decide.
- **Disk IO (pedido do Diego em 09/12):**
  - toda escrita nova é **só na transição** (null → valor), com guarda no `WHERE`; leitura do ML sem mudança não grava nada;
  - as consultas horárias usam índice parcial, sem varrer a tabela;
  - o front lê colunas explícitas, nunca `raw` inteiro.
- **Migrations:** só `supabase migration new` + `db push` (ADR-0043), com `begin; set local lock_timeout = '3s'; …; commit;` explícito.
- **Mensagens:** toda mensagem ao usuário em pt-BR.
- **Carga inicial:** claims abertos desde 2026-10-01. Teto da varredura: **90 dias** após a abertura. O spec dizia 60, mas outubro já passou de 60 dias; decisão minha, e o Fable decide se houver dúvida.
- **Tipos de claim:** só `returns` e `mediations` entram (`cancel_purchase` e `cancel_sale` são cancelamento e ficam para a fase 2 do spec).

## Fatos medidos (produção, 09/12)

- `GET /post-purchase/v2/claims/{id}/returns`: `shipments[]` com `{shipment_id:int, status, tracking_number, destination:{name:'seller_address'|…}, type:'return'}`.
- `GET /shipments/{id}` (retorno): `status`, `substatus`, `receiver_id`, `status_history.date_delivered`. Na amostra, `receiver_id` = conta do vendedor.
- `GET /users/{conta}/invoices/orders/{order_id}` (200):
  - chave em `attributes.invoice_key` (44 dígitos; o `invoice_key` de topo vem null);
  - `invoice_number` (int), `invoice_series` (str), `issued_date`, `status`, `attributes.cancellation_date`;
  - `recipient.name`, `recipient.identifications.{cpf|cnpj}`, `recipient.address.state`;
  - `items[]`: `attributes.sku`, `product_name`, `quantity`, `total_amount`, `discount_amount.unconditional`, `fiscal_data.attributes.{ncm, cfop, csosn}`.
- Quem arcou com o reembolso: `raw.resolution.applied_coverage` (`true` = o ML cobriu, `false` = o vendedor). Desde outubro: 25 true e 4 false.
- Volume desde 2026-10-01, todas as orgs: cerca de 430 claims, 105 com retorno, 247 `cancel_purchase` (fora).
- RLS de `ml_devolucoes`: `select` por `org_id = current_org_id()`.

## Review Focus

1. **Claim do mesmo pedido em duplicidade** (dois claims, mesmo envio de retorno) → uma linha só, com os dois claims; sem nota em dobro.
2. **Nota original cancelada** (`attributes.cancellation_date` presente) → linha marcada "nota original cancelada — conferir" e fora do bloco 1.
3. **Org que não usa o Faturador do ML** (invoice 404) → `nota_checada_em` gravado uma vez; a linha sai com a nota vazia e "nota não encontrada no ML — conferir". Sem GET de hora em hora para sempre.
4. **Devolução parcial** (carrinho com 2 itens, volta 1) → quantidade de `claimed_quantity` (`raw.claimed_quantity` ou `pedidos_devolucao`); sem ela, quantidade e valor vazios e "conferir".
5. **Retorno que chega depois de o pacote do mês sair** → aparece no bloco 2 do mês seguinte (`recebida_detectada_em`), nunca some.

---

### Task 1: Migration e adendo ao ADR-0181

**Files:**
- Create: `supabase/migrations/<ts>_ml_devolucoes_retorno_nota.sql` (via `supabase migration new ml_devolucoes_retorno_nota`)
- Modify: `docs/decisions/0181-entrada-por-nota-de-compra-e-pacote-do-contador.md` (adendo no fim)

**Interfaces — produz (colunas em `public.ml_devolucoes`):**
- `return_shipment_id bigint`;
- `recebida_em timestamptz`, `recebida_detectada_em timestamptz`;
- `retorno_destino text check (retorno_destino in ('vendedor','outro'))`, `retorno_checado_em timestamptz`;
- `nota_original jsonb` (forma de `NotaOriginal`, Task 2), `nota_checada_em timestamptz`.

Índices:
- `ml_devolucoes_retorno_pend_idx on (org_id, claim_id) where return_id is not null and recebida_em is null and retorno_checado_em is null`;
- `ml_devolucoes_nota_pend_idx on (org_id, claim_id) where nota_checada_em is null and order_id is not null`;
- `ml_devolucoes_org_aberto_idx on (org_id, aberto_em)`, para a leitura do front.

- [ ] **Step 1:** `supabase migration new ml_devolucoes_retorno_nota` e escrever o DDL acima. Comentário de cabeçalho citando o ADR-0181 e o motivo dos índices parciais (Disk IO).
- [ ] **Step 2:** adendo ao ADR-0181, com 3 pontos:
  - o contador emite a devolução (o Faturador do ML não emite);
  - o PubliAI entrega a lista pelo mês de chegada do retorno;
  - nota de devolução já no zip é cruzada pelo `refNFe`.
- [ ] **Step 3:** commit `feat(devolucoes): colunas de retorno e nota original (ADR-0181 adendo)`.

O `db push` só acontece no deploy (Task 7).

### Task 2: Leitura pura do ML (return, envio de retorno, nota)

**Files:**
- Modify: `supabase/functions/_shared/faturamento/devolucao.ts`. `ReturnML` ganha `shipment_id: number | null`. `COLUNAS_RETURN` e `colunasLidas` passam a incluir `return_shipment_id`.
- Modify: `supabase/functions/_shared/faturamento/devolucoes-io.ts`, onde `lerReturn` lê `envio.shipment_id` com `numOuNull`. `lerReturn` passa a ser exportado para teste.
- Create: `supabase/functions/_shared/faturamento/retorno-devolucao.ts` (puro).
- Test: `supabase/functions/_shared/faturamento/__tests__/retorno-devolucao.test.ts` e o teste já existente de `devolucao`.

**Interfaces — produz:**
```ts
export interface NotaOriginalItem { sku: string | null; descricao: string | null; ncm: string | null; cfop: string | null;
  csosn: string | null; quantidade: number | null; valorC: number | null; descontoC: number | null }
export interface NotaOriginal { chave: string | null; numero: string | null; serie: string | null; emissao: string | null;
  cancelada: boolean; destinatario: { nome: string | null; documento: string | null; uf: string | null }; itens: NotaOriginalItem[] }
export function lerNotaOriginal(invoice: unknown): NotaOriginal | null      // null = corpo sem forma de nota
export type EstadoRetorno =
  | { tipo: 'recebida'; recebidaEm: string; destino: 'vendedor' | 'outro' }
  | { tipo: 'final_sem_entrega' }   // cancelled / not_delivered / returned_to_sender sem date_delivered
  | { tipo: 'em_transito' };
export function lerEstadoRetorno(shipment: unknown, contaExternaId: string): EstadoRetorno
export function patchRetorno(linha: { recebida_em: string | null; retorno_checado_em: string | null; return_shipment_id: number | null; nota_checada_em: string | null },
  l: { shipmentId?: number | null; estado?: EstadoRetorno; nota?: { tipo: 'ok'; nota: NotaOriginal } | { tipo: 'nao_existe' } },
  agoraIso: string): Record<string, unknown>   // {} = nada mudou → nenhum UPDATE
```

- [ ] **Step 1: testes que falham** em `retorno-devolucao.test.ts`:
  - `lerNotaOriginal`: chave vem de `attributes.invoice_key` e não do topo; `valorC` em centavos sem float (`total_amount: 120.9` → `12090`); `cancelada` = `attributes.cancellation_date != null`; chave que não tem 44 dígitos → `chave: null`;
  - `lerEstadoRetorno`: com `status_history.date_delivered` e `receiver_id` igual à conta → `recebida/vendedor`; com `receiver_id` diferente → `recebida/outro`; status `cancelled` sem `date_delivered` → `final_sem_entrega`; `ready_to_ship` → `em_transito`;
  - `patchRetorno`:
    - `em_transito` com `shipmentId` já gravado → `{}` (**nenhuma escrita**);
    - `recebida` → `{recebida_em, retorno_destino, recebida_detectada_em: agoraIso}`;
    - linha que já tem `recebida_em` → não sobrescreve;
    - nota `nao_existe` → `{nota_checada_em}` sem `nota_original`;
    - nota ok → `{nota_original, nota_checada_em}`;
    - linha com `nota_checada_em` → ignora a nota.
  - Teste existente de `colunasLidas`: `return_shipment_id` presente quando o return foi lido e ausente quando não.
- [ ] **Step 2:** `npx vitest run supabase/functions/_shared/faturamento/__tests__/retorno-devolucao.test.ts` → FAIL.
- [ ] **Step 3:** implementar. Centavos por `Math.round(x * 100)` sobre `Number(x)` finito; inválido → null.
- [ ] **Step 4:** testes PASS e `deno check` dos 3 arquivos.
- [ ] **Step 5:** commit.

### Task 3: Varredura `varrerRetornos` (IO) e etapa `retornos` no reconciliar

**Files:**
- Modify: `supabase/functions/_shared/faturamento/devolucoes-io.ts`, com nova `varrerRetornos`.
- Modify: `supabase/functions/reconciliar-faturamento/passo.ts`:
  - etapa `retornos` entre `enriquecer` e `mensagens`; `enriquecer` passa a ir para `retornos`;
  - `LOTE_RETORNOS = 10`;
  - `DepsReconciliar.retornos(...)`;
  - comentário do topo atualizado.
- Modify: `supabase/functions/reconciliar-faturamento/index.ts`: `retornos` chama `varrerRetornos`, em `try/catch` que só loga, como `enriquecer`.
- Test: `supabase/functions/reconciliar-faturamento/__tests__/` (o arquivo de `passo` já existente).

**Interfaces:**
- Consome a Task 2.
- Produz:
```ts
export async function varrerRetornos(admin: SupabaseClient, token: string, org: string, contaExternaId: string,
  depoisDe: number, limite: number, agora?: Date): Promise<{ n: number; ultimo: number | null }>
```

Comportamento de `varrerRetornos`:

1. **Uma consulta por lote**, só com as colunas `claim_id, order_id, return_id, return_shipment_id, return_status, recebida_em, retorno_checado_em, nota_checada_em`:
   - filtro: `org_id = org`, `claim_id > depoisDe`, `type in ('returns','mediations')`, `aberto_em >= max(agora − 90 d, '2026-10-01')`;
   - e `or(and(return_id.not.is.null, recebida_em.is.null, retorno_checado_em.is.null), and(nota_checada_em.is.null, order_id.not.is.null))`;
   - `order claim_id`, `limit`.
2. **Por linha, até 3 GETs via `fetchML`** (retry em 429/5xx), 5 em paralelo:
   - `/returns`, só se `return_id` existe e `return_shipment_id` é nulo;
   - `/shipments/{id}`, só se há id e `return_status` não está em `('cancelled','expired')`. Esses dois status viram `final_sem_entrega` sem GET;
   - `/users/{conta}/invoices/orders/{order}`, só se `nota_checada_em` é nulo. Resposta 404 → `nao_existe`; outra falha → não lido.
3. **Gravação:** `patch = patchRetorno(...)`, mais `return_shipment_id` se acabou de ser lido. **Só com `patch` não vazio:**
   - `update … .eq('org_id', org).eq('claim_id', id)`;
   - com guarda `.is('recebida_em', null)` quando o patch traz `recebida_em`, e `.is('nota_checada_em', null)` quando traz nota.
4. **Falhas:** GET falho → nada gravado para aquele dado, e ele volta na próxima hora. Nunca lança por claim.
5. **Escrita:** a linha não leva `atualizado_em`. O pacote não lê esse campo, e escrever nele só aumentaria o IO.

- [ ] **Step 1: testes que falham** em `passo`:
  - `enriquecer` sem pendentes → `ir('retornos')`;
  - `retornos` com `ultimo` → `ir('retornos', ultimo)` e soma `retornos: n`;
  - `retornos` com `ultimo == null` → `ir('mensagens')`;
  - `deps.retornos` recebe `posNumerica('retornos', pos)` e `LOTE_RETORNOS`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar `passo` e `index`, e `varrerRetornos` como descrito.
- [ ] **Step 4:** PASS na suíte do reconciliar. `deno check` de `reconciliar-faturamento/index.ts` e `deno lint` em `_shared/faturamento`.
- [ ] **Step 5:** commit.

### Task 4: Front — fonte, classificação e cruzamento

**Files:**
- Create: `src/lib/pacote-contador/devolucoes-fonte.ts`. Leitura paginada (`buscarTodasPaginas`) de `ml_devolucoes`:
  - filtros: `org_id = org`, `aberto_em >= início do mês − 120 d`, `aberto_em < fim do mês`, `type in (returns, mediations)`;
  - colunas: `claim_id, order_id, type, reason_texto, valor_em_jogo, return_status, return_status_money, return_shipment_id, aberto_em, fechado_em, recebida_em, recebida_detectada_em, retorno_destino, nota_original, nota_checada_em, pedidos_devolucao, cobertura:raw->resolution->>applied_coverage, qtd:raw->>claimed_quantity`.
- Create: `src/lib/pacote-contador/devolucoes.ts` (puro).
- Modify: `src/lib/pacote-contador/tipos.ts`:
  - `NotaRelatorio` ganha `refNFe?: string[]`, preenchido para `tipo === 'devolucao'`;
  - `LeituraPacote` ganha `devolucoes?: SecaoDevolucoes`.
- Modify: `src/lib/pacote-contador/ler.ts`: guardar os `refNFe` (todos os `refNFe` do `ide`) nas notas de devolução.
- Test: `src/lib/pacote-contador/__tests__/devolucoes.test.ts` e `ler.test.ts`.

**Interfaces — produz:**
```ts
export type BlocoDevolucao = 'voltou_no_mes' | 'chegou_antes' | 'outro_destino' | 'sem_retorno_ml_cobriu' | 'sem_retorno_vendedor_arcou' | 'a_caminho';
export interface LinhaDevolucao { bloco: BlocoDevolucao; pedidos: string[]; claims: string[]; dataVenda: string | null;
  nota: NotaOriginal | null; motivo: string | null; chegadaEm: string | null; reembolsoC: number | null;
  itens: Array<NotaOriginalItem & { quantidadeDevolvida: number | null }>;
  jaTemDevolucao: string | null;   // chave da NF-e de devolução do zip que referencia a nota original
  conferir: string[] }             // motivos pt-BR
export interface SecaoDevolucoes { mes: string; geradoEm: string; linhas: LinhaDevolucao[]; avisos: string[] }
export function montarSecaoDevolucoes(mes: string, linhas: DevolucaoRow[], refsDevolucao: Map<string, string>, agora: Date): SecaoDevolucoes
export async function listarDevolucoesMes(mes: string, org: string): Promise<DevolucaoRow[]>   // devolucoes-fonte.ts
```

**Regras de `montarSecaoDevolucoes`:**
- Mês: `competenciaSP` de `ler.ts`. Agrupa por `(order_id, return_shipment_id ?? claim_id)`.
- Blocos:
  - **voltou_no_mes:** `recebida_em` no mês e destino `vendedor`;
  - **chegou_antes:** `recebida_em` antes do mês e `recebida_detectada_em` no mês;
  - **outro_destino:** `recebida_em` no mês e destino `outro`;
  - **sem_retorno_ml_cobriu** / **sem_retorno_vendedor_arcou:** sem `return_shipment_id`, `return_status_money = 'refunded'` ou `cobertura` não nula, `fechado_em` no mês, separados por `cobertura === 'true'`;
  - **a_caminho:** `return_shipment_id` sem `recebida_em` e sem `retorno_checado_em`, aberto até o fim do mês.
- Nota original cancelada → `conferir` recebe "nota original cancelada" e a linha sai de `voltou_no_mes` para `outro_destino`? **Não:** fica no mesmo bloco, com o aviso. Decisão minha; o Fable decide se houver dúvida.
- `refsDevolucao`: chave original → chave da devolução, construído de `notas.filter(tipo === 'devolucao')`.
- **Quantidade devolvida:** `qtd` do claim quando há um item só. Com vários itens e sem quantidade por item → `null` e "conferir quantidade".
- Avisos fixos (pt-BR):
  - "Envio não entregue que voltou sem reclamação e cancelamento após a nota não aparecem aqui.";
  - "A caminho: posição de [data/hora da geração]."

- [ ] **Step 1: testes que falham** em `devolucoes.test.ts`:
  - um teste por bloco, com as datas na virada do mês em SP (`2026-11-30T23:30:00-03:00` entra em novembro);
  - dois claims do mesmo pedido e do mesmo envio → 1 linha com 2 claims;
  - nota cancelada → `conferir` contém "nota original cancelada";
  - `nota_checada_em` com `nota_original` nula → "nota não encontrada no ML";
  - `refsDevolucao` com a chave → `jaTemDevolucao`;
  - 2 itens sem quantidade → `quantidadeDevolvida: null` e "conferir quantidade";
  - `a_caminho` fora dos totais.
  
  Em `ler.test.ts`: uma devolução com `refNFe` popula `refNFe`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `npx vitest run src/lib/pacote-contador` PASS. **Step 5:** commit.

### Task 5: Relatórios PDF e xlsx, e o card

**Files:**
- Modify: `src/lib/pacote-contador/relatorio-pdf.ts`: página "Devoluções" antes da "Conferência". Uma tabela por bloco, com títulos pt-BR: "Voltou ao vendedor no mês", "Chegou em mês anterior, registrada depois", "Voltou para outro destino", "Reembolsado sem retorno — o ML cobriu", "Reembolsado sem retorno — o vendedor arcou", "A caminho (informativo)".
- Modify: `src/lib/pacote-contador/relatorio-xlsx.ts`: aba "Devoluções" com uma linha por item e as colunas:
  - Bloco, Pedido(s), Claim(s), Data da venda, Chave da nota original, Número, Série, Emissão;
  - Destinatário, CPF/CNPJ, UF, SKU, Descrição, NCM, CFOP original, CSOSN;
  - Qtd vendida, Qtd devolvida, Valor unitário, Desconto, Valor reembolsado;
  - Motivo, Chegada, Já tem nota de devolução, Conferir.
  
  Chave, CPF/CNPJ, NCM e CFOP como texto.
- Modify: `src/components/estoque/pacote-contador/card-pacote-contador.tsx`:
  - `listarDevolucoesMes` em paralelo com as compras, com falha isolada: a seção sai com o aviso "Devoluções indisponíveis: <motivo>" e o pacote recebe o selo PARCIAL, como as vendas indisponíveis;
  - `montarSecaoDevolucoes` com os `refNFe` das notas de vendas.
- Test: `relatorio-pdf.test.ts` e `relatorio-xlsx.test.ts`.

- [ ] **Step 1: testes que falham:**
  - xlsx com 1 linha de cada bloco → a aba "Devoluções" existe e a chave é célula `t: 's'` de 44 dígitos;
  - sem devoluções → a aba existe com "Nenhuma devolução no mês";
  - PDF contém o texto "Voltou ao vendedor no mês";
  - seção indisponível → selo PARCIAL.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS, mais `pnpm lint` e `pnpm build`. **Step 5:** commit.

### Task 6: Validação local completa

- [ ] `pnpm preflight` (portão do CI local).
- [ ] `deno check` de todos os `.ts` de `supabase/functions` (sem testes) e `deno lint` de `_shared/faturamento`.
- [ ] **Revisão do Grok 4.7 xhigh** no diff inteiro. Depois, **revisão final do Fable 5.2** (consultor da tarefa).

### Task 7: Deploy e validação em produção (Disk IO incluído)

- [ ] Push → CI verde → merge fast-forward na main.
- [ ] `supabase db push`, fora do minuto :00 e das 06:30 UTC. Depois, `db-check`.
- [ ] Deploy, num comando só, das funções que importam `devolucoes-io.ts`/`devolucao.ts` (lista via `afetadas.py`). Conferir versão e `verify_jwt`.
- [ ] **Carga:** acontece sozinha nas rodadas seguintes do reconciliar, cerca de 105 retornos e 180 notas. Acompanhar:
  - `count(*) filter (where recebida_em is not null)` e `count(*) filter (where nota_checada_em is not null)`;
  - erros nos logs do reconciliar.
- [ ] **Validação real:** gerar o pacote de 2026-11 da Zaven no app (Playwright, sessão própria) e conferir que a seção traz os 13 pedidos que voltaram em novembro (número do spec), com chave e itens.
- [ ] **Disk IO:**
  - comparar `pg_stat_statements` dos `UPDATE "public"."ml_devolucoes"` (calls, `shared_blks_dirtied` e `written`) 1h e 24h depois;
  - na hora seguinte à carga, as gravações devem tender a zero (só transições);
  - `EXPLAIN (ANALYZE, BUFFERS)` da consulta da varredura deve usar os índices parciais.
- [ ] Atualizar `docs/project-status.md`, `docs/TASKS.md`, o Obsidian (decisão "contador emite devoluções") e a memória.

## Revisão Grok 4.7 xhigh (09/12/2026) — REFAZER, aplicada

1. Nota original cancelada → bloco próprio "não emitir", sem chave na coluna de cópia; a nota só é lida **depois** da chegada (cancelamento anterior já aparece).
2. Nota em dobro → claim sem envio do mesmo pedido de um claim com envio é a mesma devolução (junta; se o retorno chegou em outro mês, não vira "sem retorno"); "já tem" só com devolução **autorizada**; aviso de que NF fora do zip não é detectada.
3. Deixa de emitir → sem teto de 90 dias: as filas são os índices parciais (`ml_devolucoes_fila_retorno_idx`, `ml_devolucoes_fila_nota_idx`, predicado idêntico ao WHERE); envio encerrado sem entrega + reembolso no mês → "sem retorno"; "chegou antes" só com destino vendedor.
4. Quantidade só de `claimed_quantity` (claims divergentes → vazia + conferir); centavos pelo texto do decimal.
5. Disk IO → duas consultas, uma por índice; `return_shipment_id` só gravado com valor (o upsert não apaga); um UPDATE por grupo de colunas com a sua guarda; `CREATE INDEX` fora da transação do `lock_timeout`; lote 5.
Média: cobertura nula → "conferir quem arcou"; virada 01/12 02:00Z testada; `database.types.ts` atualizado.

Adendo pós-revisão (EXPLAIN em produção, transação com rollback, `plan_cache_mode=force_generic_plan`): predicado com `type`/`aberto_em` NÃO é usado em plano genérico (PostgREST parametriza). Índices ficam só com IS [NOT] NULL — ambas as filas fazem Index Scan no índice parcial.
