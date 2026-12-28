# Arquitetura do PubliAI

> **Tipo:** Explanation (Diátaxis). Visão de alto nível de como o sistema funciona ponta a
> ponta e por quê. Para fatos pontuais use a [Reference](../reference/); para executar
> tarefas use os [How-to](../how-to/). Termos em [glossario.md](../reference/glossario.md).
> Versão visual: [diagrams/](../diagrams/) (C4, ERD, sequências — histórico, pré-E6/E7) e
> [architecture/](../architecture/) (8 diagramas Archify atuais, incluindo multi-tenant e TO-BE).

## Em uma frase

PubliAI transforma planilhas de produtos em anúncios publicados em marketplaces (hoje
Mercado Livre), usando IA como copywriter e um pipeline assíncrono com revisão humana
obrigatória antes de cada publicação.

## Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React 18 + TypeScript + Vite + shadcn/ui + Tailwind + TanStack Query + Zustand + React Router |
| Hospedagem do frontend | Render (Static Site) |
| Backend / DB / Auth / Storage | Supabase (Postgres + Edge Functions Deno + Storage + Auth) |
| Fila assíncrona | Upstash QStash (retry automático) |
| Cache + locks | Upstash Redis |
| IA | OpenRouter (gateway compatível com OpenAI) — copy + Vision |
| Integrações | Mercado Livre (OAuth, items, webhooks), Mercado Pago (financeiro), Telegram (alertas) |

Detalhes e justificativas em ADR-0001 (stack), ADR-0006 (QStash), ADR-0010 (OpenRouter).

## Princípios que moldam o sistema

1. **Revisão humana antes de publicar.** O pipeline para na etapa de revisão; nada vai ao
   ar sem aprovação do operador.
2. **Workers idempotentes.** Toda Edge Function disparada por fila pode ser reexecutada sem
   efeito colateral duplicado (claims atômicos, upserts, reuso de IDs).
3. **Assíncrono por fila.** Trabalho pesado (IA, publicação no ML) sai do request HTTP e vai
   para o QStash, que dá retry. O frontend acompanha por status no banco.
4. **Multi-tenant por `org_id` + RLS (ADR-0027).** Cada organização (empresa cliente) só enxerga
   os próprios dados — o isolamento é por `org_id`, não por usuário; usuários da mesma empresa
   compartilham tudo (operação compartilhada, ADR-0047).
5. **Segredos fora do código.** Tokens OAuth no Vault; chaves de API em Supabase Secrets.
6. **Multicanal por abstração.** A lógica de publicação fala com um *conector* de canal, não
   com o ML diretamente (ADR-0024/0025) — preparado para o 2º marketplace.
7. **Suporte é autorização temporária, não troca de tenant.** A identidade da plataforma não tem
   `org_id` permanente; entra em um cliente somente por solicitação aprovada, limitada e auditada
   (ADR-0092).

## Pipeline ponta a ponta

O coração do produto é a jornada planilha → anúncio, espelhada nos status de `lotes` e
`familias` e mapeada em `src/lib/jornada.ts`.

```
[Operador]                [Edge Functions / QStash]                 [Estado]
   │
   │ upload planilha + fotos
   ▼
1. ingest-lote ───────────────────────────────────────────────►  lote: importando→processando
   │ valida colunas, agrupa por PAI, casa fotos,                  familias: pendente/pronto
   │ detecta CREATE vs UPDATE, cria familias+variacoes
   │ enfileira famílias pendentes ──┐
                                     ▼
2. process-familia (QStash worker) ───────────────────────────►  familia: processando→pronto/erro
   │ claim atômico (pendente→processando)
   │ resolve cor (estampa no nome→dicionário→Vision→cache Redis)
   │ gera copy (OpenRouter), detecta categoria, monta atributos,
   │ calcula estratégia de preço, análise de concorrência
                                     ▼
3. REVISÃO HUMANA (tela Revisao) ─────────────────────────────►  lote: revisao
   │ operador confere copy/preço/cor/categoria,
   │ exclui variações, escolhe o que publicar
   │ "Publicar" ──┐
                  ▼
4. publicar-familias → fila serial (parallelism=1) ───────────►  familia: publicando
   │   ├─ publish-familia-ml (CREATE)  ──┐
   │   └─ update-familia-ml   (UPDATE) ──┤
   │      sobe fotos, cria/atualiza item no ML, aplica atacado,  familia: publicado
   │      espelha em anuncios_externos, enfileira vínculo de     anuncios_externos: upsert
   │      catálogo com delay de 10 min ──┐
                                         ▼
5. vincular-catalogo (QStash, delay 10min) ───────────────────►  variacoes.catalog_status
       opt-in de catálogo por GTIN; alerta Telegram se no-match  lote: concluido
```

Referências de código: `src/lib/{ingest,publicar,publicavel,jornada,queries}.ts`;
`supabase/functions/{ingest-lote,process-familia,publish-familia-ml,update-familia-ml,vincular-catalogo}`.
Por que fila serial na publicação: ADR-0034. Por que delay no catálogo: ADR-0021.

## Por que QStash (e não fila no Postgres)

Publicar no ML é lento e sujeito a falhas transitórias (foto em processamento assíncrono,
429, 5xx). Tirar isso do request e delegar a uma fila com retry nativo simplifica o backend
e dá resiliência. O Postgres guarda só o **estado** (`status`, `qstash_message_id`), não a
fila em si. Detalhe e trade-offs em ADR-0006. O retry interno de foto está em ADR-0033.

## Por que fila serial por usuário

Publicações concorrentes da mesma conta colidiam no ML (foto assíncrona ainda indisponível
→ item travado em "publicando"). A solução foi uma fila QStash com `parallelism=1` por
usuário: as publicações de uma conta acontecem uma de cada vez. Ver ADR-0034 e a nota de
`reference_publicacao_concorrente_backoff`.

## Autenticação e fronteiras de confiança

- **Frontend → Edge Function:** JWT do Supabase. Funções com `verify_jwt=true` são validadas
  pelo gateway; as com `verify_jwt=false` leem o `Authorization` na mão (`requireUser`).
- **QStash → worker:** assinatura `upstash-signature` validada por `verificarAssinatura`.
  O worker usa `service_role` (contorna RLS) para escrever.
- **Mercado Livre → ml-webhook:** receiver público que faz ACK rápido, deduplica e
  re-enfileira; nunca confia no corpo (o worker re-busca autenticado).
- **OAuth ML:** refresh de token protegido por lock Redis para evitar corrida (ADR-0012);
  tokens guardados criptografados no Vault. O worker `renovar-tokens-ml` (cron `40 * * * *`) renova
  com antecedência, fora da virada da hora, porque o rate limit de refresh do ML é por app
  (ADR-0171). O refresh na hora do uso continua como rede de segurança.

> ⚠️ Há divergências atuais de `verify_jwt` no `config.toml` para funções acionadas por
> QStash/webhook — ver a nota no fim de [edge-functions.md](../reference/edge-functions.md).

## Multi-tenancy (`org_id`, ADR-0027)

Da E1 ao E6, "multi-usuário" significava **operação compartilhada** (ADR-0047): qualquer usuário
autenticado via `is_membro_operacao()` enxergava e operava os mesmos dados — um tenant só (a Avil).
O E7 introduz o **discriminador `org_id`** para virar SaaS multi-empresa, sem trocar de padrão
(shared DB + shared schema, não schema/DB por tenant — não escala no orçamento do projeto):

- **`organizations`** é o tenant. Membros de cliente têm exatamente 1 `org_id`; a identidade de
  plataforma é a exceção explícita, com `org_id null` e suporte temporário (ADR-0092). Não há
  `organization_members`/papéis finos por ora — YAGNI enquanto for 1 admin por empresa
  (D-E7.1/D-E7.2 do ADR-0027).
- **`current_org_id()`** é o pivô: função `SECURITY DEFINER STABLE` que devolve a org do chamador
  ativo. Toda policy de RLS nas 12 tabelas de domínio + storage virou `org_id = (select
  current_org_id())` — substituindo `is_membro_operacao()`, que foi dropada. `STABLE` cacheia a
  chamada 1× por statement (initplan), então o custo por linha é só o índice em `org_id`.
- **`marketplace_connections`** substitui `ml_credentials`: a credencial do canal (ex.: token OAuth
  do ML) é da **organização**, não do usuário que conectou — qualquer membro da org publica.
- **O maior risco é estrutural, não de RLS.** Workers/edge functions usam `service_role`, que
  **contorna RLS por definição** — a RLS nova não os protege sozinha. A blindagem real é a
  **propagação obrigatória de `org_id`** em todo caminho de escrita: `requireUserOrg(req)` resolve
  `{userId, orgId, isAdmin}` no início de cada função autenticada; workers sem chamador HTTP
  (webhook, sync, reconciliação) resolvem a org via `marketplace_connections`
  (`resolverIdentidade`/`resolverOrgPorUserId`); e a coluna `org_id NOT NULL` falha alto (erro de
  INSERT) se algum caminho esquecer de propagá-la — defesa estrutural, não só convenção de código.

## Suporte temporário sem romper o isolamento (ADR-0092)

O administrador da plataforma é uma identidade distinta: `profiles_identity_xor` impede que ela
pertença a um tenant permanentemente. Para atuar em um cliente, cria um pedido com escopo e motivo;
um admin ativo daquele tenant decide. A sessão aprovada dura no máximo duas horas, leitura ainda é
autorização explícita, e uma renovação exige nova aprovação apenas nos 15 minutos finais.

O início e a renovação passam pela RPC transacional `start_support_session`: ela bloqueia a
solicitação e a predecessora, encerra a sessão anterior quando aplicável, inicia a nova e registra
a auditoria sem janela de estado parcial. O histórico retém eventos por um ano; um cron diário
remove apenas os que não estão em `legal_hold`. Assim, a auditoria e a retenção são garantias do
banco, enquanto a Edge Function mantém autenticação, autorização e notificações na borda.

## Multicanal com fan-out por (família, canal) — E6 (ADR-0061)

Hoje: Mercado Livre + suporte para canais futuros. A arquitetura separa **o que publicar** de
**onde publicar** via abstração de conector; desde o E6, a orquestração de publicação faz
**fan-out por família×canal** com máquinas de estado e filas independentes por canal.

### Orquestração do fan-out

`publicar-familias(familia_ids[], canais[])` executa dois caminhos em paralelo:

1. **Mercado Livre (intocado, D-E6.1):** se `canais` inclui `'mercado_livre'`, enfileira cada
   família em `publish-ml-{userId}` (fila serial por conta ML). Workers `publish-familia-ml` /
   `update-familia-ml` / `publicar-split-ml` executam **byte-a-byte como sempre** — nenhuma mudança
   desde E1, sem risco de regressão.

2. **Canais extras (E6 novo, D-E6.2):** para cada `canal ≠ 'mercado_livre'`:
   - `garantirAnuncioExterno`: garante linha em `anuncios_externos(org_id, canal, codigo_pai, particao=0)`
     com status `pendente` (ignoreDuplicates: não rebaixa estado existente).
   - `claimAnuncioExterno`: atomic claim `pendente|erro → publicando`. Idempotente: re-entrega
     já ocupada retorna null (nada a fazer).
   - `enfileirarPublicacaoCanal`: enfileira job em fila serial `publish-{canal}-{orgId}`
     (rate limit por conta de vendedor, D-E6.4).
   - Worker `publicar-anuncio` (genérico):
     - Resolve `marketplace_connections` da org → token do canal.
     - Monta `AnuncioCanonico` (canônico, agnóstico de canal).
     - Executa `criarAnuncio` / `atualizarAnuncio` via conector.
     - Persiste resultado em `anuncios_externos` (status: `publicando → publicado | erro`).

### Máquinas de estado e isolamento

- **Por canal:** cada linha em `anuncios_externos` é uma máquina de estado independente
  (`pendente → publicando → publicado | erro`, check-constraint). Falha no Shopee não afeta
  o Mercado Livre.
- **Isolamento estrutural (D-E6.2):** workers de canais extras **nunca** tocam em `familias.status`.
  O estado de ingest/revisão permanece no ML; o estado de publicação por canal vive em
  `anuncios_externos`. `familias.status` continua sendo a visão da revisão (CREATE/UPDATE para
  o ML são decididos ali; canais extras decidem por `item_externo_id` nulo/preenchido).

### Conector, registry e injeção de teste

- **Conector multicanal** (`_shared/canais/contrato.ts`): interface única (`criarAnuncio`,
  `atualizarAnuncio`, `lerStatus`, `atualizarStatus`, …).
- **`MercadoLivreConnector`** delega a `_shared/ml/*` (foto, item, descrição, atacado, catálogo).
- **Registry** (`_shared/canais/registry.ts`): `getConnector(canal)` busca mapa hardcoded +
  extras injetáveis. Em teste: `registrarConectorParaTeste()` injeta conector fake
  (`_shared/canais/fake.ts`), prova ponta a ponta sem 2º canal real. **Em produção:** mapa vazio,
  fake some do bundle (não é importado fora de `__tests__`).

### UI multicanal no frontend (spec 2026-07-14 "menus multicanal")

Registry **separado** do conector de backend acima — não confundir os dois "registry": este é
`src/lib/canais.ts` (frontend, sem I/O), fonte única dos 5 marketplaces conhecidos
(`status: 'ativo' | 'em_breve'`, cor de marca, `capabilities` como `tituloMax`). Ele desenha
tabs/badges/seletores em toda a UI (Dashboard, Publicados, Faturamento, Financeiro, Revisão) e
decide, junto com `organizations.canais_habilitados` (D5, por org), quais canais a org pode operar
hoje (`canaisOperaveis`) vs. vitrine "em breve" (`canaisEmBreve`). Um canal ativo global
(`?canal=` + sessão, `useCanalAtivo`/`parseCanalAtivo`) filtra as telas; hoje só Mercado Livre está
`ativo` — os demais aparecem como vitrine sem funcionalidade real. Marketplace novo = 1 entrada
nova neste registry (front) **e** no `ShopeeConnector`/enum (back, abaixo) — são independentes.

### Próximo passo (E5)

Shopee = preencher `ShopeeConnector` implementando a mesma interface + registrar no registry +
adicionar `'shopee'` ao enum `canal_externo`. A orquestração já cobre tudo.

## Estoque único cross-canal — Bloco A (ADR-0094, EM PRODUÇÃO 2026-07-29)

Até aqui o estoque só fluía numa direção (PubliAI → ML na publicação); uma venda no ML não baixava
o saldo local, o que é inofensivo com 1 canal mas abre oversell assim que um produto é publicado em
mais de um marketplace. O Bloco A fecha essa lacuna: toda venda paga baixa o estoque de forma
atômica e idempotente (ledger `estoque_movimentos`), e todo movimento propaga o saldo **absoluto**
para os canais publicados. O Bloco B (cadastro manual de produto + entrada de mercadoria pela UI,
gated por módulo) está EM PRODUÇÃO desde 2026-07-29 — ver a seção logo abaixo.

```
venda paga (sync-venda, pedido.status === 'paid')
  └─ registrarBaixaVenda(admin, {orgId, canal, orderId, itens})
       └─ RPC baixar_estoque(org, codigo, qtd, canal, ref)   [atômica, idempotente]
            ├─ insert em estoque_movimentos (unique ref → duplicata = no-op)
            ├─ resolve variação canônica: família mais recente do (org_id, codigo)
            └─ update variacoes.estoque = greatest(0, estoque - qtd)
       └─ enfileirarSincronizacaoEstoque({org_id, codigo_pai, canal_origem})
            └─ fila serial estoque-{orgId}
                 └─ worker sincronizar-estoque
                      └─ push ABSOLUTO por anúncio publicado (≠ canal_origem)
                           └─ conn.atualizarEstoque(ctx, itemExternoId, estoques, variacoesExternas)

pedido cancelado (sync-venda)
  └─ cancelado antes do despacho → RPC estornar_estoque (repõe só o que foi de fato baixado, D-7)
  └─ despacho desconhecido/já ocorrido → notificarCategoria (só avisa, não repõe)

devolução (sync-devolucao)
  └─ NÃO tocada por este épico: nem repõe, nem notifica

diário (QStash, 30 12 * * *)
  └─ reconciliar-estoque → re-push absoluto só do que tem movimento no ledger
```

Pontos que moldam o desenho (detalhe completo no ADR):

- **`quantidade` no ledger é o delta REALMENTE aplicado, nunca o pedido** (`quantidade_pedida` é a
  auditoria) — com saldo 2 e venda de 5, gravar `-5` faria o estorno devolver 5 e criar estoque do
  nada (D-8).
- **Outbox no próprio ledger** (`push_enfileirado_em`): o que enfileirar vem de uma varredura de
  pendentes, não do retorno da RPC — sem isso, uma RPC que commita seguida de enfileiramento que
  falha vira perda permanente (D-18).
- **Tombstone de cancelamento** (`cancelamento_sem_baixa`): como `FOR UPDATE` não trava linha
  inexistente, nada garante a ordem entre as execuções `paid` e `cancelled` do mesmo pedido; sem o
  tombstone, um cancelamento que chega antes da baixa deixaria o saldo cair sem nunca ser reposto
  (D-19).
- **Escrita direta de `variacoes.estoque` é bloqueada por trigger**, não por revoke de coluna —
  privilégios de coluna são cumulativos em Postgres, então `revoke update (estoque)` seria inócuo
  (D-20). Não existe mais "ajuste manual de estoque pelo app" como consequência.
- **Reconciliação diária é rede de segurança do push, não do webhook** (D-12): só re-empurra
  produto com movimento no ledger; re-empurrar produto sem movimento restauraria unidades já
  vendidas em caso de webhook de venda perdido.

## Cadastro manual e entrada de mercadoria — Bloco B (ADR-0094, EM PRODUÇÃO 2026-07-29)

Até aqui produto só entrava por planilha (`ingest-lote`), o que exige que o cliente **já tenha um
ERP** gerando essa planilha — o funil ficava restrito a quem menos precisa do produto. O Bloco B
abre a porta pela UI, sem tocar no caminho de planilha.

A decisão que sustenta isso: **"sessão de cadastro = um lote"**. O cadastro grava um `lote` normal
com `origem='manual'` e cai na **mesma tela de Revisão de sempre** — `process-familia`,
`publish-familia-ml`, `update-familia-ml`, split e user products não mudam uma linha. Alternativa
rejeitada com verificação no código: `lote_id` nullable quebraria 6 frentes, duas delas em código
que publica anúncio real, e furaria a unique `(lote_id, codigo_pai)`.

```
tela /estoque  (menu só aparece com o módulo 'estoque' na org)
  ├─ [Cadastrar produto] → edge cadastrar-produto  (verify_jwt, 403 sem módulo)
  │    ├─ valida (origem LOUD; 409 de produto duplicado; 409 de SKU de outro produto)
  │    ├─ reusa o lote manual ABERTO da org, ou cria um novo
  │    ├─ insere familias (operacao='CREATE') + variacoes (estoque = 0)
  │    ├─ marca o lote 'processando' SÓ DEPOIS do insert da família
  │    ├─ estoque inicial → RPC registrar_entrada  [caminho único de escrita, D-15]
  │    └─ enfileirarFamilia → IA de atributos, INTACTA
  │    → upload das fotos (diálogo segue "processando")
  │    → /revisao/{loteId} direto; etapa de fotos só se algo falhou   ← fluxo existente daqui pra frente
  │
  └─ [Dar entrada] → edge entrada-estoque  →  RPC registrar_entrada
       └─ enfileira push absoluto para TODOS os canais (canal_origem: null)
```

O módulo é **pago e opt-in por org** (`organizations.modulos_habilitados`, ligado pelo super-admin
em `/admin`), com gate em dois níveis: esconder o menu é navegação (ADR-0047), e as duas edges
recusam org sem o módulo com **403** — é ali que está a fronteira de segurança.

## Módulos além da publicação

- **Estoque** (ADR-0094, módulo pago): ver as duas seções acima. Único módulo hoje em
  `organizations.modulos_habilitados`.
- **Faturamento** (ADR-0037/0038/0039): vendas, perguntas e devoluções do ML via webhooks +
  backfill + reconciliação periódica. Tabelas `ml_vendas`, `ml_perguntas`, `ml_devolucoes`.
- **Financeiro** (ADR-0031/0040/0093): "a receber" e liberações via Mercado Pago. Não existe
  conexão própria do Mercado Pago — os workers de faturamento leem a API do MP com o token da
  conexão `mercado_livre` da org (mesma conta, ADR-0093), alimentando só `estorno` e
  `money_release_date` em `ml_vendas`.
- **Monitoramento** (ADR-0035): varredura de anúncios moderados + alertas Telegram.
- **Fiscal** (ADR-0135, módulo pago `fiscal`): cadastro fiscal de empresa (`empresa_fiscal`) e
  produto (colunas em `familias`), empurrado para o ML via a porta `DadosFiscaisCanal`
  (`_shared/canais/fiscal-ml.ts`, padrão ADR-0024, adaptador único). O PubliAI **não transmite
  NF-e** — quem emite é o Faturador do próprio Mercado Livre (grátis); o PubliAI cadastra, empurra
  o dado por SKU e mostra a prontidão real (`can_invoice`) como semáforo em Publicados. `pf` jamais
  liga o módulo (constraint no banco). V1 só Simples Nacional.
- **Viabilidade** (ADR-0014/0015): análise de concorrência e margem antes de cadastrar. Desde
  2026-08-08 também é **porta de entrada do pipeline**: o botão "Cadastrar" na linha do resultado
  abre o cadastro manual pré-preenchido com o que a análise já sabe (nome e descrição da ficha de
  catálogo do ML, GTIN, custo, mínimo, dimensões), caindo no lote manual da sessão (ADR-0094 D-1.1)
  e seguindo pelo fluxo normal — IA, Revisão, publicação. `origem` e foto nunca são
  pré-preenchidas. Ver `docs/spikes/037-cadastrar-a-partir-da-viabilidade.md`.

### Extensão PubliAI para Chrome (ADR-0189)

Extensão MV3 (`extensao/`, pacote do workspace pnpm) com side panel nas abas do ML. O app web é o
único dono do refresh token Supabase e empurra à extensão só o access token e a identidade
(`externally_connectable`, só `app.publiai.daludi.com.br`). Fluxo: extensão → edge `extensao`
(`verify_jwt`, módulo `extensao`, org do usuário ou da sessão de suporte) → banco (vínculos, uso,
erros de leitura; RLS por org) e API do ML. O token ML da org fica só no servidor e só em leituras;
a leitura da página do anúncio (um GET de HTML) é feita no navegador pelo service worker e nada
dela é gravado. Módulo ligado só na org DSA.

### Acesso de agentes por MCP (ADR-0210)

Primeira superfície do PubliAI para um cliente que não é o app nem a extensão: agentes de IA
(Claude, ChatGPT, Grok e afins) leem margens de uma organização. Fluxo: agente → edge pública
`agentes` (`verify_jwt=false`, servidor MCP sem estado sobre JSON-RPC) → autenticação pela chave
de agente (hash SHA-256 em `agente_conexoes`; a organização vem só dessa linha) → serviço de
margens em `_shared/agentes/`, que reusa `detalheEquilibrioDoMlb` (o mesmo cálculo da aba
Campanhas) → banco e API do Mercado Livre, só leitura. A edge roda com service role, então a RLS
não protege este caminho: todo filtro de organização fica em `_shared/agentes/deps-banco.ts`.
Limites atômicos no Redis (chamadas por conexão, falhas por IP, tarifas e leituras por dia) fecham
o acesso quando o Redis falha, e cada chamada de ferramenta grava uma linha em `agente_chamadas`.
As conexões são criadas e revogadas pela edge `agente-conexoes` (`verify_jwt`, admin da
organização, módulo `agentes`). Guia em [reference/acesso-de-agentes.md](../reference/acesso-de-agentes.md).

### Calculadora Mercado Livre (ADR-0126)

A segunda modalidade de `/viabilidade` simula Clássico e Premium sem persistir dados nem alterar
o tenant. O fluxo é `CalculadoraML` → `useCalculadoraML` → motor puro
`src/lib/calculadora-ml.ts`. Quando há categoria e conexão válidas, o hook consulta
`calcular-tarifa-ml`; a categoria opcional pode ser localizada por `buscar-categorias-ml`, que
somente lê um token ainda válido e nunca o renova. Produto cadastrado é apenas um atalho de
preenchimento: o operador continua podendo editar custo, preço, dimensões e peso.

O resultado declara a proveniência de cada modalidade: **oficial** (comissão e frete do ML),
**parcial** (comissão oficial e frete confirmado manualmente) ou **estimada** (taxas manuais).
Frete desconhecido nunca vira zero; zero exige confirmação explícita. Sem categoria, token ou API,
o formulário permanece utilizável e avisa que o cálculo não é oficial. Sensibilidades de custo,
preço e frete e o preço para a margem-alvo são derivados localmente pelo mesmo motor financeiro.
- **Reposição e pedido de compra** (ADR-0207, módulo `reposicao`): para loja sem ERP. O cálculo (demanda por SKU, curva da família, projeção diária, quantidade e urgência) é um **módulo puro** em `supabase/functions/_shared/reposicao/` (`calculo.ts`), importado pela edge `reposicao` e pelo front, de modo que a tela e a rotina diária nunca divergem. A edge lê 6 fontes sem consulta por SKU, calcula e devolve a tela; ações (rascunho, aprovar, enviar, editar, encerrar saldo) são RPCs atômicas. O **recebimento é atômico com a entrada de estoque**: `entrada-estoque` e `importar-nota-compra` aceitam `pedidoCompraId` e baixam o pedido na mesma transação do movimento (`registrar_entrada`/`importar_nota_compra`); desfazer a nota desfaz a baixa. A `reposicao-diaria` (QStash) grava a foto diária e avisa só o que piorou.

## PWA: instalável, sem escrita offline (ADR-0153)

O frontend é um PWA instalável via `vite-plugin-pwa` (modo `generateSW`), reusando o
`site.webmanifest` já existente. O service worker faz **só** precache do próprio build (HTML,
JS, CSS, fontes, ícones) — `runtimeCaching` é vazio e ele **nunca** intercepta chamada
cross-origin, em especial o Supabase (REST, auth, storage, functions, realtime): resposta
autenticada carrega dado de um `org_id`, e um cache que não entende RLS pode servir para a conta
errada.

Consequência: "offline" aqui é **leitura na sessão viva** — o cache em memória do react-query
enquanto o app está aberto — não persistência em disco. Fechar e reabrir o app sem rede mostra
"Sem conexão", não os últimos dados. Nenhuma escrita fica pendurada esperando rede
(`mutations.networkMode: 'always'` em `src/lib/query-client.ts`): sem conexão, uma mutação falha
na hora, com aviso, em vez de disparar sozinha ao reconectar sobre um estado que já mudou no
servidor (estoque, preço, moderação). Atualização de versão é por aviso (`registerType: 'prompt'`),
nunca automática. Detalhe completo, alternativas rejeitadas e regras invioláveis: ADR-0153;
passo a passo de deploy e validação: [deploy-e-migrations.md](../how-to/deploy-e-migrations.md).

## Mapa do código

```
src/
├── lib/          lógica de domínio (queries, cálculos, ingest, publicar, jornada, tipos)
├── pages/        rotas (Dashboard, NovoLote, Revisao, Publicados, Faturamento, Financeiro…)
├── components/   componentes React
├── hooks/        hooks de dados (TanStack Query)
├── motion/       fonte única de tokens/easings/reduced-motion (ADR-0079) — ver src/motion/README.md
└── stores/       estado global (Zustand)

supabase/
├── functions/    55 Edge Functions Deno + _shared/ (ml, ai, canais, redis, queue, …)
├── migrations/   DDL do schema (fonte única — ADR-0043)
└── config.toml   verify_jwt por função

docs/
├── explanation/  visão conceitual (você está aqui)
├── reference/    glossário, modelo de dados, edge functions
├── how-to/       guias de tarefa (dev local, deploy, migrations, operações)
├── decisions/    ADRs (o "porquê", imutáveis)
└── runbooks/     procedimentos operacionais
```
