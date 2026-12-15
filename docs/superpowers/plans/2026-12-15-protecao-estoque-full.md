# Proteção do estoque Full: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o PubliAI deixa de escrever quantidade e status automático em item Mercado Envios Full. Também deixa de baixar o estoque da casa em venda Full. Quando a logística da venda é desconhecida, a baixa fica como obrigação durável.

**Architecture:**
- Um módulo puro `_shared/ml/full.ts` concentra o critério de Full, com comparação estrita.
- Cada fluxo lê a logística no GET que já faz, acrescentando `shipping` aos atributos. Nada é guardado no banco.
- A baixa recebe o parâmetro obrigatório `logistica`.
- Logística desconhecida reaproveita a obrigação durável do ADR-0200 (`worker_pendencias.obrigatoria`), que passa a ser retomada em toda org.
- Kit com peça no Full é pré-validado e para inteiro.

**Tech Stack:** Supabase Edge Functions (Deno/TS), vitest (`pnpm test -- <caminho>`), `pnpm check:functions`, `pnpm preflight`.

**Spec:** `docs/decisions/0223-protecao-do-estoque-full.md`. Revisão do plano: Codex gpt-6.2-sol.

## Global Constraints

- **Item Full** ⇔ `shipping.logistic_type === 'fulfillment'`, comparação estrita (ausente ou nulo ≠ Full).
- **Oferta UP de kit** com Full ⇔ algum `locais[].type === 'meli_facility'` OU algum item com `logistic_type === 'fulfillment'`.
- **Multiget** sempre por `caminhoMultiget` + `comoEnvelopeAntigo` (`_shared/ml/multiget.ts`). `/items?ids=` está fora do ar (ADR-0177).
- **Escopo técnico:** sem migration, sem tela nova.
- **Org sem Full:** comportamento idêntico ao de hoje. Testes existentes só ganham o parâmetro novo (`logistica: 'propria'`, porta `lerLogisticas` devolvendo `'xd_drop_off'`), sem mudar asserção.
- **Baixa:** só `logistica === 'propria'` debita.
- **Recusa em item Full:** `{ ok:false, erro:{ codigo:'NAO_SUPORTADO', retentavel:false, status:400, mensagemOperador: MSG_FULL_OPERADOR } }`, emitida antes de qualquer PUT. Fora do conector, lança `Error` com `status = 400` e a mesma mensagem.
- **`MSG_FULL_OPERADOR`** = `Este anúncio está no Mercado Envios Full: o estoque é do Mercado Livre e o PubliAI não altera variações, quantidade nem encerra o anúncio. Faça a mudança no painel do Mercado Livre.`
- **Pausar e reativar manualmente** (ADR-0060, individual e em massa, incluindo a propagação manual ao catálogo) seguem sem trava.
- **Commits seguros:** todo commit precisa passar em `pnpm check:functions` e `pnpm test`.

## Review Focus

1. Item que **sai** do Full: o próximo push escreve normalmente (nada fica em cache). Teste: Task 2.
2. Retry do QStash da mesma venda Full: zero baixa nas duas execuções e nenhuma obrigação. Teste: Task 6.
3. Logística desconhecida e depois pedido cancelado: a obrigação é limpa, sem baixa e sem estorno. Teste: Task 6.
4. Família UP mista (um filho Full e um próprio): só o próprio recebe `available_quantity`; o preço vai aos dois. Teste: Task 4.
5. Gravação da obrigação falha com envio 404 no sync-venda: resposta 502, nunca 200. Teste: Task 6.

---

### Task 1: Critério de Full e logística nas leituras

**Files:**
- Create: `supabase/functions/_shared/ml/full.ts`
- Modify: `supabase/functions/_shared/ml/atualizar-item.ts:7-36,64-81` (`ItemMLAtual.logisticType`; `shipping` no `attributes=`)
- Modify: `supabase/functions/_shared/faturamento/io.ts:288-317` (`lerShipment(token, shippingId, f: typeof fetch = fetch)`)
- Test: `supabase/functions/_shared/ml/__tests__/full.test.ts`, `supabase/functions/_shared/ml/__tests__/atualizar-item.test.ts`

**Interfaces (Produces):**
- `export type Logistica = 'propria' | 'fulfillment' | 'desconhecida'`
- `export function ehFull(logisticType: string | null | undefined): boolean`
- `export function logisticaDaVenda(envio: { logistic: string | null } | null): Logistica`
  - `null`, `logistic` nulo ou vazio → `'desconhecida'`
  - `'fulfillment'` → `'fulfillment'`
  - outro texto → `'propria'`
- `export function ofertaTemFull(locais: Array<{ type: string }>, logisticas: Array<string | null>): boolean`
- `export const MSG_FULL_OPERADOR: string`
- `ItemMLAtual.logisticType: string | null`, preenchido com `json.shipping?.logistic_type ?? null`

- [ ] **Step 1:** testes em `full.test.ts`:
  - `ehFull('fulfillment') === true`; `ehFull('xd_drop_off')`, `ehFull(null)` e `ehFull(undefined)` são `false`.
  - `logisticaDaVenda` cobre `null`, `{logistic:null}`, `{logistic:''}`, `'fulfillment'` e `'self_service'`.
  - `ofertaTemFull([{type:'meli_facility'}], [])` → `true`; `ofertaTemFull([{type:'selling_address'}], ['fulfillment'])` → `true`; `ofertaTemFull([{type:'selling_address'}], ['xd_drop_off', null])` → `false`.
- [ ] **Step 2:** em `atualizar-item.test.ts`:
  - `it('pede shipping e expõe logisticType')`
  - `it('sem shipping → logisticType null')`
- [ ] **Step 3:** rodar `pnpm test -- supabase/functions/_shared/ml/__tests__/full.test.ts supabase/functions/_shared/ml/__tests__/atualizar-item.test.ts`. Esperado: FAIL.
- [ ] **Step 4:** implementar.
- [ ] **Step 5:** rodar o mesmo comando mais `pnpm test -- supabase/functions/_shared/faturamento` e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 6:** commit `feat(full): critério de Full e logística no GET do item (ADR-0223)`.

### Task 2: Push e reativação automática não tocam item Full

**Files:**
- Modify: `supabase/functions/_shared/canais/mercado-livre.ts:383-443` (`atualizarEstoque`) e `:494-499` (`atualizarStatus`)
- Modify: `supabase/functions/_shared/canais/contrato.ts`
  - o `valor` do push passa a `{ capados?: number; full?: boolean }`
  - `atualizarStatus(ctx, id, status, opts?: { automatico?: boolean })`
- Modify: `supabase/functions/_shared/ml/atualizar-item.ts:200-222` (`propagarStatusRelacionadosML(token, itemId, status, opts?: { pularFull?: boolean })`; o multiget passa a pedir `id,status,sub_status,shipping`)
- Modify: `supabase/functions/sincronizar-estoque/processar.ts:64-70` (`reativarSePausado` chama com `{ automatico: true }`) e `:671-707`
- Test: `supabase/functions/_shared/canais/__tests__/mercado-livre.test.ts`, `supabase/functions/_shared/ml/__tests__/atualizar-item.test.ts`, `supabase/functions/sincronizar-estoque/__tests__/processar.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `atualizarEstoque` devolve `{ ok:true, valor:{ full:true } }` sem PUT, depois das guardas de migração e de anúncio morto.
  - `atualizarStatus` com `automatico: true` faz duas coisas:
    - se o próprio item é Full, devolve `{ ok:true }` sem PUT (lido com `buscarItemML`);
    - passa `pularFull: true` à propagação, que ignora os relacionados Full.
  - Sem `opts`: comportamento manual de hoje.
  - Worker, em `r.ok && r.valor?.full`: SKUs entram em `semPush`, `continue` antes da reativação e de `repostosMl`, e `console.log('estoque_push_full', itemExternoId)`.
  - Os fakes de canal (`_shared/canais/fake`) aceitam `opts` e uma resposta configurável por item.

- [ ] **Step 1:** testes no conector:
  - `it('item Full: ok/full sem PUT')`
  - `it('item que saiu do Full escreve normalmente')`
  - `it('atualizarStatus automático em item Full: sem PUT')`
  - `it('atualizarStatus manual em item Full: PUT como hoje')`
- [ ] **Step 2:** testes em `atualizar-item.test.ts`:
  - `it('propagação com pularFull ignora relacionado Full')`
  - `it('propagação sem opts reativa relacionado Full (manual)')`
- [ ] **Step 3:** teste no worker: `it('alvo Full: sem retry, sem reativar, SKU em semPush; aviso de zerado sem afirmar pausa')`.
- [ ] **Step 4:** rodar `pnpm test -- supabase/functions/_shared/canais supabase/functions/_shared/ml supabase/functions/sincronizar-estoque`. Esperado: FAIL.
- [ ] **Step 5:** implementar.
- [ ] **Step 6:** rodar o mesmo comando e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 7:** commit `feat(full): push e reativação automática não tocam item Full (ADR-0223)`.

### Task 3: UPDATE e galeria em item Full

**Files:**
- Modify: `supabase/functions/_shared/canais/mercado-livre.ts:204-359` (`atualizarAnuncio`)
- Modify: `supabase/functions/_shared/galeria/saga.ts` (ida ~L340-365 e volta ~L240-262: a leitura `ml.lerItem` precisa trazer a logística; se for preciso, ajustar a porta `lerItem`, incluindo `shipping` no GET)
- Modify: `docs/decisions/0223-protecao-do-estoque-full.md` (item com variações: só "somente estoque", sem PUT; atributos e fotos do item ficam para outra entrega; a galeria recusa)
- Test: `supabase/functions/_shared/canais/__tests__/mercado-livre.test.ts`, os testes da saga da galeria (`supabase/functions/_shared/galeria/__tests__/`)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - **Full plano:** `available_quantity` omitido (como `semQuantidade`); o preço segue; o `valor` vai sem `enviados`. Sem preço: nenhum PUT.
  - **Full com variações + `somenteEstoque`:** `{ ok:true, valor:{ variacoesExternas, precoVivo } }` sem PUT e sem `enviados`.
  - **Full com variações em qualquer outro caso** (inclusive `novas.length > 0`): recusa `NAO_SUPORTADO` antes de `antesDoPut`.
  - **Galeria:** item Full com variações, na ida → `concluir('falhou', { erro: 'item_full' })` sem PUT. Na volta (compensação) → `concluir('reversao_incompleta', { erro: 'item_full' })` sem PUT. Item plano Full segue (o PUT de fotos na raiz não leva quantidade).

- [ ] **Step 1:** testes do conector:
  - `it('Full plano: PUT só com price')`
  - `it('Full plano somenteEstoque: nenhum PUT')`
  - `it('Full variações somenteEstoque: nenhum PUT')`
  - `it('Full variações com preço: NAO_SUPORTADO sem PUT')`
  - `it('Full cor nova: NAO_SUPORTADO sem PUT')`
  - `it('item próprio com variações: corpo do PUT idêntico ao de hoje')`
- [ ] **Step 2:** testes da galeria:
  - `it('ida em item Full com variações: falhou sem PUT')`
  - `it('volta em item Full com variações: reversao_incompleta sem PUT')`
- [ ] **Step 3:** rodar `pnpm test -- supabase/functions/_shared/canais supabase/functions/_shared/galeria`. Esperado: FAIL.
- [ ] **Step 4:** implementar e ajustar o ADR.
- [ ] **Step 5:** rodar o mesmo comando, mais `pnpm test -- supabase/functions/update-familia-ml supabase/functions/publicar-split-ml supabase/functions/galeria-aplicar` e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 6:** commit `feat(full): UPDATE e galeria não escrevem variações em item Full (ADR-0223)`.

### Task 4: UP, filho Full

**Files:**
- Modify: `supabase/functions/_shared/user-products/atualizar-composicao.ts:54-92,161-216,307-423`
- Modify: `supabase/functions/_shared/user-products/atualizar-familia-up.ts:365-445,636-655`
- Modify: `supabase/functions/_shared/user-products/portas-supabase.ts:41-99`
- Test: `supabase/functions/_shared/user-products/__tests__/atualizar-composicao.test.ts`, `atualizar-familia-up.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - **Porta nova:** `lerLogisticas(itemIds: string[]): Promise<Record<string, string | null | 'erro'>>`.
    - Multiget por `caminhoMultiget(ids, 'id,shipping')` + `comoEnvelopeAntigo`, em blocos de 20.
    - `code != 200` ou id ausente → `'erro'`.
  - **Início de `atualizarComposicao`:** antes de qualquer criação, ativação, pausa ou PUT, chama `lerLogisticas` com todos os filhos conhecidos não retirados.
    - Algum `'erro'` → `Error` com `status = 503` (retentável).
  - **ID encontrado por SKU** (`buscarPorSku`): a logística dele é lida antes da pausa de staging.
  - **Composição que ativa, pausa ou retira um filho Full:** `Error` com `status = 400` e `MSG_FULL_OPERADOR`, antes de qualquer efeito.
  - **Na reposição:** filho Full → `delete patch.available_quantity`.
  - **`ResultadoComposicao.skusComQuantidade: string[]`:** SKUs cujo PUT levou `available_quantity`. `itensEnviados()` usa só esses.

- [ ] **Step 1:** testes:
  - `it('família mista: só o próprio recebe available_quantity; preço vai aos dois')`
  - `it('logística com erro: nenhum efeito, status 503')`
  - `it('adição com logística ilegível: nada criado')`
  - `it('retirada de filho Full: recusa antes de pausar')`
  - `it('skusComQuantidade só os escritos')`
  - `it('enviados exclui filho Full')`, em `atualizar-familia-up.test.ts`
- [ ] **Step 2:** rodar `pnpm test -- supabase/functions/_shared/user-products`. Esperado: FAIL.
- [ ] **Step 3:** implementar. As portas falsas existentes ganham `lerLogisticas` devolvendo `'xd_drop_off'`.
- [ ] **Step 4:** rodar `pnpm test -- supabase/functions/_shared/user-products supabase/functions/update-familia-ml supabase/functions/reconciliar-convergencia-up` e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 5:** commit `feat(full): UP não escreve quantidade/status em filho Full (ADR-0223)`.

### Task 5: Conferência pós-escrita, por linha

**Files:**
- Modify: `supabase/functions/_shared/ml/ler-estoque-itens.ts:14-31`
- Modify: `supabase/functions/confirmar-publicacao-ml/processar.ts:115-145`
- Test: `supabase/functions/_shared/ml/__tests__/ler-estoque-itens.test.ts`, `supabase/functions/confirmar-publicacao-ml/__tests__/processar.test.ts`

**Interfaces (Produces):**
- `EstoqueItem.full: boolean`. O multiget pede `id,available_quantity,variations,shipping`.
- Em `processarConfirmacao`, só a linha cujo item é `full` fecha como `inconclusivo`. Isso acontece antes do ramo `leituraFalhou` e sem alerta. As demais linhas seguem a avaliação de hoje.

- [ ] **Step 1:** testes:
  - `it('marca full')`
  - `it('lote misto: linha Full inconclusiva, divergência da linha própria acusada')`
- [ ] **Step 2:** rodar os dois arquivos. Esperado: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar os dois arquivos e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 5:** commit `feat(full): conferência fecha linha Full como inconclusiva (ADR-0223)`.

### Task 6: Baixa por logística, com os três chamadores juntos (um commit)

**Files:**
- Modify: `supabase/functions/_shared/estoque/baixa.ts:67-160,525-560`
- Modify: `supabase/functions/sync-venda/index.ts:122-181,279-285,345-366`
- Modify: `supabase/functions/reconciliar-faturamento/index.ts:514-560`
- Modify: `supabase/functions/_shared/kit-variacao/ml-oferta.ts:152-205`
- Test: `supabase/functions/_shared/estoque/__tests__/baixa.test.ts`, `supabase/functions/_shared/estoque/__tests__/kit-variacao-venda.test.ts`, `supabase/functions/_shared/kit-variacao/__tests__/ml-oferta.test.ts`, `supabase/functions/reconciliar-faturamento/__tests__/obrigacao-logistica.test.ts` (novo)

**Interfaces:**
- Consumes: `Logistica`, `logisticaDaVenda`, `lerShipment(token, id, f)` (Task 1).
- Produces:
  - **`registrarBaixaVenda`:** `registrarBaixaVenda(admin, p: { orgId; canal; orderId; itens; logistica: Logistica }, opts)`, com `logistica` obrigatório. `ResultadoBaixaVenda.aguardandoLogistica: boolean`.
    - `'fulfillment'`: resultado vazio, sem nenhuma leitura ou escrita.
    - `'desconhecida'`: resultado vazio com `aguardandoLogistica: true`, sem nenhuma leitura ou escrita.
    - `'propria'`: caminho de hoje.
  - **`refazerBaixaAdiada(admin, deps, p: { …; logistica: Logistica; kitLigado: boolean })`:**
    - `opts.kit` só com `kitLigado`;
    - `'fulfillment'` → `true`;
    - `'desconhecida'` → `registrarPendenciaKit(…, 'logistica_desconhecida: aguardando o envio do pedido')` e devolve `false`.
  - **Função pura nova** em `reconciliar-faturamento/kit.ts`: `export function decidirObrigacao(p: { status: string | null; logistica: Logistica }): 'baixar' | 'encerrar' | 'manter'`.
    - `status !== 'paid'` → `'encerrar'`
    - `'fulfillment'` → `'encerrar'`
    - `'desconhecida'` → `'manter'`
    - `'propria'` → `'baixar'`
  - **`sync-venda`:**
    - `logistica = logisticaDaVenda(leituraEnvio.envio)`.
    - `r.aguardandoLogistica` → `registrarPendenciaKit`. Se essa gravação lançar, propaga para **fora** do try/catch da baixa e o handler responde 502.
    - `dispararReposicao` só com `logistica === 'propria'`.
  - **`reconciliar-faturamento`:** obrigações lidas com `lerPendenciasKit` em **toda** org. `refazerBaixaAdiada` recebe `logistica: logisticaDaVenda(shipment)` e `kitLigado`.
  - **`importarPedidosDoItem`:** lê o envio por pedido pago, usando `lerShipment(deps.token, pedido.shipping?.id ?? null, f)`.
    - Full: sai de `pagos` e não baixa.
    - Desconhecida: obrigação + `falhas.push('pedido {id}: logística do envio ainda desconhecida')`.
    - Própria: caminho de hoje.

- [ ] **Step 1:** testes em `baixa.test.ts`:
  - `it('fulfillment: zero from/rpc')`
  - `it('desconhecida: aguardandoLogistica, zero from/rpc')`
  - `it('propria: igual ao de hoje')`
  - `it('retry da venda Full: zero baixa nas duas')`
- [ ] **Step 2:** testes em `kit-variacao-venda.test.ts`:
  - `it('refazer: fulfillment encerra')`
  - `it('refazer: desconhecida renova')`
  - `it('refazer sem kit: sem opts.kit')`
- [ ] **Step 3:** testes em `obrigacao-logistica.test.ts`: as quatro saídas de `decidirObrigacao`, incluindo cancelado com logística desconhecida → `'encerrar'`.
- [ ] **Step 4:** testes em `ml-oferta.test.ts`:
  - `it('pedido Full fora de pagos, sem baixa')`
  - `it('envio 404: falha + obrigação')`
  - `it('pedido próprio baixa como hoje')`
- [ ] **Step 5:** no `sync-venda`, extrair a decisão pós-baixa para uma função pura exportada em `sync-venda/baixa-logistica.ts`: `export async function tratarLogisticaDaBaixa(r: { aguardandoLogistica: boolean }, registrar: () => Promise<void>): Promise<void>` (lança se `registrar` lançar). Teste: `it('falha ao gravar obrigação propaga (502 no handler)')`.
- [ ] **Step 6:** rodar `pnpm test -- supabase/functions/_shared/estoque supabase/functions/_shared/kit-variacao supabase/functions/reconciliar-faturamento supabase/functions/sync-venda`. Esperado: FAIL.
- [ ] **Step 7:** implementar os quatro arquivos e os testes existentes (só o parâmetro novo).
- [ ] **Step 8:** rodar o mesmo comando, `pnpm test` e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 9:** commit único `feat(full): venda Full não baixa; logística desconhecida vira obrigação (ADR-0223)`.

### Task 7: Kit com variação, kit virtual e reposição com peça no Full

**Files:**
- Modify: `supabase/functions/_shared/kit-variacao/ml-oferta.ts:18-110` (`lerStatusItens` e `lerItens` pedem `shipping`; `OfertaUP.temFull: boolean` = `ofertaTemFull(locais, logísticas dos itens)`)
- Modify: `supabase/functions/_shared/kit-variacao/saga.ts:877-887` (`avancarSaga`)
- Modify: `supabase/functions/reconciliar-estoque/transferencias.ts:62-100` e `supabase/functions/reconciliar-estoque/index.ts:150`
- Modify: `supabase/functions/_shared/operacoes/ml-status.ts:12-37` (`shipping` no multiget; o status lido carrega `full: boolean`) e `supabase/functions/_shared/kit-variacao/reposicao.ts:252-266,355`, `supabase/functions/kit-reposicao/index.ts:33-39`
- Modify: `supabase/functions/sincronizar-estoque/processar.ts:93-135` (`reativarKitsVirtuais`)
- Test: `saga.test.ts`, `encerrar.test.ts`, `triagem-kit.test.ts`, `ml-oferta.test.ts`, `_shared/kit-variacao/__tests__/reposicao-full.test.ts` (novo), `processar-kit.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - **`avancarSaga`:** depois de `repo.carregar` e antes de despachar `passoEncerrar` ou `PASSOS[passo]`, lê a oferta de **todos** os alvos (`deps.ml.lerOferta`).
    - Algum `temFull` → a transferência termina no estado de falha que `problemaDaOferta` já produz, com o motivo `kit com peça no Mercado Envios Full: transferência parada, nada foi escrito` e com alerta.
    - Leitura que lança → não avança (o resultado retentável que a saga já usa).
  - **Triagem:** `deps.lerOfertaResumo(orgId, upId, itemIds): Promise<{ quantidade: number; temFull: boolean }>`. Com `temFull`, não chama `criarTransferencia` e avisa uma vez (chave `kit_full:{sku}`).
  - **Reposição:** a trava fica antes de `guardar` e `repor`. Item `full` não abre transferência nem reativa.
  - **`reativarKitsVirtuais`:** `buscarItemML` do item do kit e dos componentes; se algum for Full, não reativa.

- [ ] **Step 1:** testes:
  - `it('avancarSaga: oferta Full para antes de qualquer PUT')`, nos passos `pausar`, `escrever`, `reativar` e `encerrar`
  - `it('ml-oferta: temFull por meli_facility e por logistic_type')`
  - `it('triagem: temFull não abre transferência')`
  - `it('reposição: item Full não guarda nem repõe')`
  - `it('kit virtual com componente Full não reativa')`
- [ ] **Step 2:** rodar `pnpm test -- supabase/functions/_shared/kit-variacao supabase/functions/reconciliar-estoque supabase/functions/sincronizar-estoque supabase/functions/_shared/operacoes`. Esperado: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar o mesmo comando e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 5:** commit `feat(full): kit com peça no Full para inteiro (ADR-0223)`.

### Task 8: Kit vinculado com base no Full

**Files:**
- Modify: `supabase/functions/publish-familia-ml/processar.ts:524-552` (caminho efetivo de publicação do kit vinculado)
- Modify: `supabase/functions/sincronizar-estoque/processar.ts:558-585` (montagem dos alvos do kit)
- Modify: `supabase/functions/criar-kit-vinculado/processar.ts:372-762` (recusa imediata na criação)
- Test: `supabase/functions/publish-familia-ml/__tests__/processar.test.ts`, `supabase/functions/sincronizar-estoque/__tests__/processar-kit.test.ts`, `supabase/functions/criar-kit-vinculado/__tests__/processar.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - **Dep nova `baseTemFull(orgId, baseCodigoPai): Promise<boolean | 'erro'>`:** itens externos publicados da base, lidos por multiget com `id,shipping`.
  - **Publicação e criação com base Full:** recusa com `MSG_FULL_OPERADOR` (status 400). Com `'erro'`, retentável (503).
  - **Push:** kits de base Full ficam fora dos alvos; os SKUs entram em `semPush` e há um aviso por kit (chave `kit_vinculado_full:{codigoPai}`). Com `'erro'`, o job fica retentável (500).

- [ ] **Step 1:** testes:
  - `it('publicar kit vinculado com base Full: recusa sem POST')`
  - `it('push: kit de base Full fora dos alvos')`
  - `it('criar kit vinculado sobre base Full: recusa')`
- [ ] **Step 2:** rodar os três arquivos. Esperado: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar os três arquivos e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 5:** commit `feat(full): kit vinculado não usa base no Full (ADR-0223)`.

### Task 9: Remover e encerrar recusam item Full

**Files:**
- Modify: `supabase/functions/remover-publicado/processar.ts:208-510`
- Modify: `supabase/functions/encerrar-kit-virtual/processar.ts:41`
- Test: `supabase/functions/remover-publicado/__tests__/processar.test.ts`, `supabase/functions/encerrar-kit-virtual/__tests__/processar.test.ts`

**Interfaces:**
- Consumes: `ItemMLAtual.logisticType`, `ehFull` e `MSG_FULL_OPERADOR`.
- Produces:
  - Remover (destrutivo e para republicar) recusa com `MSG_FULL_OPERADOR` antes de qualquer PUT e antes de cortar o vínculo local, quando algum item da família é Full.
  - Encerrar kit virtual também recusa quando algum item é Full.

- [ ] **Step 1:** testes:
  - `it('remover Full: recusa sem PUT nem corte de vínculo')`
  - `it('republicar Full: recusa sem pausar')`
  - `it('encerrar kit virtual Full: recusa sem closed')`
- [ ] **Step 2:** rodar. Esperado: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar os dois diretórios e `pnpm check:functions`. Esperado: PASS.
- [ ] **Step 5:** commit `feat(full): remover/encerrar recusam item Full (ADR-0223)`.

### Task 10: Docs e verificação final

**Files:** `docs/decisions/0223-protecao-do-estoque-full.md`, `docs/TASKS.md`, `docs/reference/edge-functions.md`, `docs/project-status.md`.

- [ ] **Step 1:** rodar `pnpm preflight`. Esperado: verde.
- [ ] **Step 2:** listar as edges a deployar. São as alteradas mais todas as que importam algum `_shared/` tocado. Comando: `git diff --name-only origin/main... -- supabase/functions` mais `grep -rl` dos módulos. Registrar a lista em `docs/TASKS.md`.
- [ ] **Step 3:** atualizar `edge-functions.md` (citar o ADR-0223 nas edges afetadas) e `project-status.md`.
- [ ] **Step 4:** commit `docs(full): ADR-0223 em TASKS, referência e status`.
