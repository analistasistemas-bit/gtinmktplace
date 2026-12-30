# Referência — Modelo de dados

> **Tipo:** Reference (Diátaxis). Schema Postgres do PubliAI. Fonte: `supabase/migrations/`
> (DDL canônico — ADR-0043) e `src/lib/database.types.ts` (tipos gerados). Termos em
> [glossario.md](glossario.md). O "porquê" de cada decisão está nos ADRs citados.

## Regras transversais

- **RLS por organização** (ADR-0027, E7): as 12 tabelas de domínio + storage liberam
  leitura/escrita ao membro cuja `org_id` bate com `org_id = (select public.current_org_id())`.
  `public.is_membro_operacao()` (ADR-0047) foi **dropada** — era o gancho intermediário da fase de
  operação compartilhada. `user_id`/`criado_por` permanece como auditoria de quem criou a linha,
  não mais como escopo de isolamento.
- **`org_id_default()`** (trigger `BEFORE INSERT`) preenche `org_id` a partir de
  `current_org_id()` quando o INSERT não o informa — cobre os INSERTs autenticados do frontend.
  Workers `service_role` (sem `auth.uid()`) **precisam setar `org_id` explicitamente**; o `NOT NULL`
  falha alto se algum caminho esquecer.
- **`atualizado_em`** mantido por trigger `moddatetime` na maioria das tabelas.
- **Escritas sensíveis** (credenciais, faturamento) são bloqueadas para `authenticated` e só
  ocorrem via `service_role` (workers) ou RPC `security definer`.
- **Tokens** nunca em colunas de texto — ficam no **Vault** (`vault.secrets`).

## Organizações e multi-tenancy (ADR-0027, E7)

### `organizations`
O tenant. Hoje 2 linhas — **Avil** (`slug='avil'`, dona de todos os dados do backfill do E7) e
**DSA** (`slug='diego-souza'`). *Migration `20260705163656_e7_organizations.sql`.*

**`arquivada_em timestamptz null`** (migration `20261002012346_adr175_arquivar_organizacao.sql`,
ADR-0175): null = org ativa; preenchida = arquivada (soft delete, reversível). Escrita só pelas
funções abaixo. Org arquivada sai da Central (salvo filtro "Incluir arquivadas") e das rotinas
agendadas.

`id`, `nome`, `slug` (único), `marca_padrao` (resolve o hard-code `'Avil'` de `atributos.ts`),
`marca_propria` (ADR-0186/0188: liga o campo Marca no cadastro pelo Estoque, default = `marca_padrao`; editável só pelo super-admin),
`lote_seq` (contador da numeração de lote por org — ver `lotes.numero_org`),
`logo_claro_url` / `logo_escuro_url` (URLs públicas do bucket `org-logos`, ambas opcionais; a topbar usa a do tema e cai na outra; migration `20261115113941_logo_org.sql`), `criado_em`,
`atualizado_em`. RLS: SELECT do membro da própria org; UPDATE só admin da própria org; criação
só via `service_role` (edge `usuarios`, action `create_org`, restrita a super-admin).

**`produto_seq bigint not null default 0`** (migration `20260731192443_codigo_produto_automatico.sql`,
ADR-0096): contador do código de produto/SKU gerado no cadastro manual, mesmo padrão de
`lote_seq` — reservado só via RPC `proximo_codigo_produto()`, nunca escrito direto. Inicializado
por org com o maior código numérico de até oito dígitos já existente em `familias.codigo_pai`/
`variacoes.codigo` (comparação **numérica**, não de string — ver a RPC abaixo). A migration
seguinte (`20260731193955_codigo_produto_seq_reaplicavel.sql`) trocou a inicialização por um
ratchet (`greatest(produto_seq, …)`) para a migration ficar reaplicável sem rebobinar a
sequência. Uma terceira (`20260731194443_avil_produto_seq_faixa_reservada.sql`) deslocou só a
**Avil** para a faixa reservada `99000000` (decisão pontual desta org, ADR-0096 D-4.2) — a
**DSA** permanece em `1`.

**`canais_habilitados` text[]** (default `'{mercado_livre}'`, migration `20260715014055_menus_multicanal.sql`,
spec 2026-07-14 "menus multicanal"): quais marketplaces a org enxerga como conectáveis — D5 do
registry híbrido (registry do código decide o que **existe**/está implementado, esta coluna decide
o que a **org** pode operar). Editada só por super-admin via edge `usuarios` (action `set_canais_org`,
trava `mercado_livre` sempre habilitado). Lida pelo front via RPC `canais_habilitados_da_org()`.

**`modulos_habilitados` text[]** (default `'{}'`, migration `20260729124711_e6b_origem_lote_e_modulos.sql`,
E6b/ADR-0094 D-13): módulos **pagos** que a org contratou — hoje só `'estoque'` (cadastro manual +
entrada de mercadoria). Default vazio: habilitar é sempre ato explícito do super-admin, via edge
`usuarios` action `set_modulos_org`. Diferente de `canais_habilitados`, **não há módulo
obrigatório** — lista vazia é estado válido. Lida pelo front via RPC `modulos_habilitados_da_org()`
(`security definer`, sem parâmetro de propósito: não existe caminho para ler os módulos de outra
org; `revoke all from public`, `grant execute to authenticated`).
`set_modulos_org` grava pela RPC `set_modulos_org_seguro`, que recusa desligar `kit_variacao` com kit
que tenha saldo ou transferência aberta (ADR-0200).
Esconder o menu é **navegação**, não fronteira de segurança (ADR-0047): o gate real são as edges
`cadastrar-produto` e `entrada-estoque`, que respondem 403 para org sem o módulo.

**`tipo_pessoa` text** (`'pf'` | `'pj'`, default `'pf'`, migration `20260826004934_adr135_cadastro_fiscal.sql`,
ADR-0135 D-2): default seguro — PF nunca emite. Editado só pelo super-admin (edge `usuarios`,
action `set_tipo_pessoa_org`). Constraint **no banco**, não só na UI —
`organizations_fiscal_exige_pj`: `not ('fiscal' = any(modulos_habilitados)) or tipo_pessoa = 'pj'`
— PF não consegue ligar o módulo `fiscal` nem via SQL direto. Marcar a org como PJ, sozinho, não
exige nada (a obrigatoriedade nasce no ato de ligar o módulo, ver [Fiscal](#fiscal-adr-0135)
abaixo).

**`tipos_produto_habilitados` text[]** (default `'{}'`, migration `20260919105517_adr166_tipos_produto_por_org.sql`,
ADR-0166): tipos de produto habilitados para a organização — valores aceitos: `'roupa'` e `'calcado'`.
Diferente de `modulos_habilitados`, **não é um módulo pago** e não é cobrado: muda a estrutura do cadastro
(o SKU passa a ser o par Cor × Tamanho/Numeração) e é configurado pelo super-admin em `/admin` (edge `usuarios`,
action `set_tipos_produto_org`). Lida pelo front via hook `useTiposProdutoHabilitados`.

### Central de organizações e cobrança auditável (ADR-0155)

As migrations `20260906170000_platform_commercial_foundation.sql`,
`20260906170100_platform_sonar_metering.sql` e `20260906170200_platform_billing.sql` acrescentam:

- `platform_commercial_terms` e `platform_audit_events`: condições versionadas por organização e
  trilha administrativa/comercial;
- `platform_sonar_results`, `platform_sonar_searches`, `platform_sonar_events` e
  `platform_sonar_deliveries`: resultado público versionado, intenção, eventos e primeira entrega
  comercial por organização/resultado;
- `platform_billing_statements`, `platform_billing_sale_facts` e
  `platform_revenue_reconciliations`: snapshot mensal imutável, fontes reconhecidas e conciliações
  de devolução.

Todas têm RLS ativa e não liberam DML direto ao navegador. As escritas passam por RPCs
`security definer` chamadas pela Edge Function `platform-admin` ou pelo fluxo Sonar autenticado,
incluindo `platform_billing_preview`, `platform_billing_close`, `platform_reconcile_revenue` e os
helpers imutáveis `platform_sale_needs_refund_reconciliation` (sinaliza vendas `partially_refunded` ou
`paid` com indício de devolução/estorno que exigem conciliação antes do fechamento) e
`platform_matching_reconciliation` (localiza a conciliação vigente por identidade comercial da venda).
Condições e demonstrativos preservam competência em `America/Fortaleza`; fechamento é único por
`(org_id, month)` e não é recalculado por uma renegociação posterior. A exclusão de organização
permanece desabilitada enquanto a limpeza sequencial não puder preservar esse histórico
atomicamente. Ver o [guia da central](../how-to/central-organizacoes.md).

A migration `20260907102428_platform_terms_contract_fix.sql` (ADR-0158 §1) recria
`platform_billing_preview`/`platform_billing_close`: `platform_resolve_terms` é escalar e devolvia
uma linha toda `NULL` quando a organização não tem condição comercial, então o antigo `if not found`
nunca disparava o blocker `commercial_terms_required`; a detecção passa a ser `v_terms.id is null`, e
`platform_billing_close` recusa fechar sem condição comercial antes de qualquer `insert`.

A migration `20260907103422_platform_org_cost_catalog.sql` (ADR-0158 §5) cria
`platform_org_cost_catalog(p_org uuid, p_since timestamptz)`, que devolve como um único `jsonb`
(agregado com `jsonb_agg` — não `returns table`, porque o `max_rows` do PostgREST truncaria em
silêncio catálogos acima de 1000 linhas) as variações da organização, com `familias.ml_item_id` e
`familias.origem` embutidos, cujas chaves de resolução (`ml_variation_id`, `ml_item_id`, `gtin`,
`codigo`) casam com algum item vendido desde `p_since`. `security definer`, `search_path=''`,
execução restrita a `service_role`. Usada por `readOrgMetrics` no lugar de ler `variacoes` inteira.

As migrations `20260918010000_platform_commercial_terms_tiers.sql` e
`20260918010100_platform_billing_tiers.sql` (ADR-0165) trocam a coluna única
`platform_commercial_terms.revenue_bps` por quatro colunas fixas (`revenue_bps_t1..t4`, uma por
faixa de faturamento mensal — cortes fixos e iguais para toda organização: ≤R$100 mil/≤R$300
mil/≤R$500 mil/acima, só os 4 percentuais dentro deles são negociáveis por organização). A faixa
aplicada é escolhida automaticamente pela função `platform_terms_tier(p_base_cents)` (só os 3
cortes) e `platform_terms_tier_bps(...)` (aplica o percentual da faixa), usando a mesma base líquida
que já calculava o percentual antes deste ADR. `platform_billing_preview` passa a expor
`applied_bps`/`applied_tier` (a faixa realmente usada naquele mês, na raiz do jsonb) e
`platform_billing_close` grava `applied_bps` — não mais o `revenue_bps` do termo — em
`platform_billing_statements.revenue_bps`, porque o crédito de devolução tardia de meses anteriores
é recalculado a partir dessa coluna do statement, não do termo comercial (a alíquota fica congelada
no fechamento, nunca recalculada). `CHECK platform_commercial_terms_modality_shape` trava que
modalidade 1 nunca tem `sonar_unit_cents > 0` e modalidade 2 nunca tem `monthly_fee_cents > 0`,
espelhado em `platform_save_terms` e em `validateTerms` (TypeScript) — violação rejeita com erro,
nunca normaliza em silêncio. Backfill das 3 organizações existentes desabilitou o trigger de
imutabilidade da tabela só durante os `UPDATE`s de correção, dentro de uma transação com asserção
LOUD antes de reabilitar.

#### Relatório mensal, recebimento e fechamento automático (ADR-0193) e devolução automática (emenda ADR-0155)

- `20261102221455_platform_devolucao_abatimento_automatico.sql`: função imutável `platform_auto_refund_cents(status, estorno, raw)` — devolução de produto = conciliação manual > `ml_vendas.estorno` > soma de `raw.payments[].transaction_amount_refunded`, limitada ao bruto. `paid` sem valor abate 0; só `partially_refunded` sem valor continua pendente. Recria `platform_billing_preview`/`platform_billing_close`.
- `20261102234250_platform_month_metrics_v2.sql`: `platform_org_month_metrics` ganha `cache_version` (padrão 1), componentes de lucro (`units`, `net_cents`, `tax_cents`, `cost_cents`, `profit_cents`, `covered_gross_cents`, `item_gross_cents`, `excluded_items`, `refunds_cents`) e assinatura v2 (`v2_source_count`, `v2_source_max_updated_at`, `v2_tax_config_stamp`). Colunas novas nuláveis: `null` = não calculado/indisponível, nunca zero. Linha com versão ou assinatura antigas é miss para a série do relatório; a carteira segue aceitando a linha v1 válida.
- `20261103004908_platform_recebimento_vencimento.sql`: `platform_audit_events.org_id` passa a aceitar NULL (evento de plataforma); `platform_payment_profile` (linha única `id boolean`, favorecido, documento, banco/agência/conta, chave Pix, cidade do BR Code) com RLS sem policy e privilégios revogados de `PUBLIC`/`anon`/`authenticated`, escrita só por `platform_save_payment_profile` (super-admin, auditada, registra só tipo e 4 últimos caracteres); `platform_commercial_terms.due_day` (padrão 5, 1..28; recria `platform_save_terms`); `platform_billing_preview` devolve `seller_coupon_cents` e `due_day` fora das fontes (informativos; a revisão de toda prévia aberta muda uma vez).
- `20261103014103_fechamento_mensal_plataforma.sql`: `fechamento_mensal` entra no `CHECK` de `profiles.telegram_categorias` (categoria de plataforma, só super-admin) e índice único parcial `platform_audit_events_aviso_fechamento_key (target) where action='fechamento_mensal_aviso'` (uma mensagem por competência).

### `marketplace_connections`
**Substitui `ml_credentials`** como fonte da credencial de canal — a conexão é da **organização**,
não do usuário (fecha a pendência do ADR-0047 "membros não publicam"). *Migration
`20260705171224_e7_marketplace_connections.sql`.*

`id`, `org_id` (FK organizations), `canal` (`canal_externo`), `conta_externa_id` (ml_user_id do
vendedor — não é segredo), `conta_label` (nickname), `scope`, `expires_at`,
`access_token_secret_id`/`refresh_token_secret_id` (FK→`vault.secrets`), `criado_por` (FK
auth.users), `criado_em`, `atualizado_em`. Único `(org_id, canal)` **e**
`(canal, conta_externa_id)` parcial onde `conta_externa_id is not null`
(`20260726000240_indice_unico_conta_externa_ml.sql`, ADR-0091): a mesma conta de marketplace não
pode pertencer a duas orgs. Sem esse índice, `resolverIdentidade` (`.maybeSingle()`) erra com 2
linhas e devolve null, e o `ml-webhook` descarta o evento como "vendedor desconhecido" — os
webhooks das **duas** orgs param em silêncio. RLS: SELECT do membro da própria org;
INSERT/UPDATE/DELETE só via RPC `service_role`. A migração de dados reusa os
**mesmos** `secret_id` da `ml_credentials` existente — zero re-criptografia.

Liveness da integração (ADR-0069, migration `20260712171338_liveness_marketplace_connections.sql`):
`ultima_sincronizacao_ok_em timestamptz` (última sync bem-sucedida de qualquer worker/reconciliação)
e `auth_alerta_em timestamptz` (marcado na 1ª falha 401/403 detectada, resetado a `null` no próximo
sucesso — anti-spam do alerta Telegram categoria `integracao`). Escritas via `registrarSyncOk`/
`registrarFalhaAuth` (`_shared/ml/liveness.ts`), só `service_role` (sem policy de UPDATE extra).

`me2_habilitado boolean` (migration `20260730185835_marketplace_connections_mercadoenvios.sql`):
a conta ML aderiu ao Mercado Envios (`"me2"` em `GET /users/{id}/shipping_preferences → modes`).
Sem isso, `buscarFreteVendedor` (`_shared/ml/frete.ts`) falha silenciosamente (400 "does Not have
me2 enabled") e o frete sai como 0 na Viabilidade — achado ao vivo numa conta NEWBIE sem vendas.
**Não usar `GET /users/{id}` (`status.mercadoenvios`) para isso** — fica desatualizado por um tempo
após a adesão (confirmado: dizia `"not_accepted"` com o frete já funcionando). Populado em
`ml-oauth-claim` no momento da conexão; `null` = não checado (conexão antiga, best-effort). UI:
`useMlConnection`/`Canais.tsx` avisa o operador quando `false`.

### `configuracoes` — 1 por organização (ADR-0086)

`org_id` é a **PRIMARY KEY** (1 linha por org); trigger `seed_configuracoes_org` cria a linha default
ao inserir a org (+ backfill das existentes). `user_id` é só **auditoria da última edição** (nullable,
FK `ON DELETE SET NULL`); FK `org_id` é `ON DELETE CASCADE`. Guarda: alíquotas de imposto
(`aliquota_nacional_pct`/`aliquota_importado_pct`, default 8/16), `aliquotas_confirmadas_em` (flag do
LOUD — sem ela o `process-familia` bloqueia a publicação em vez de aplicar 8/16 em silêncio, ADR-0055
refinado; "salvar as alíquotas em Configurações = confirmar"), `desconto_concorrencia_pct`,
`piso_planilha text not null default 'liquido'` (ADR-0212, proposto; migration `*_configuracoes_piso_planilha`): significado da coluna `PRECO` — `'liquido'` (ADR-0020) ou `'preco_venda'` (menor preço pago pelo comprador); `CHECK (piso_planilha in ('liquido','preco_venda'))`, `GRANT SELECT` ao `authenticated`; trigger `configuracoes_proteger_piso_planilha` (`BEFORE INSERT OR UPDATE`) recusa (42501) alteração por quem não é super-admin ou `service_role`. `ai_model_texto`/`ai_model_imagem` (ADR-0074) e `telegram_*`. `telegram_bot_id bigint unique` (ADR-0190): id do bot, gravado só pelo servidor (trigger `configuracoes_proteger_bot_id` barra cliente e zera o id ao trocar `telegram_bot_token`). `desconto_pct` ficou órfã (ADR-0162 —
desconto visual descartado).
RLS: leitura por membro da org, escrita só admin. Leituras no backend sempre por `org_id`.
A linha guarda a alíquota **atual**. O histórico de cada mudança está em `aliquotas_vigencia` (ADR-0208).

### `aliquotas_vigencia` — histórico da alíquota (ADR-0208)

Uma linha por mudança confirmada. A apuração da venda usa esta tabela; publicar, calculadora, kits e promoções continuam na alíquota atual de `configuracoes`.

Colunas: `id` (uuid, pk, `gen_random_uuid()`), `org_id` (FK `organizations`, `on delete cascade`), `vigente_desde` (timestamptz), `nacional_pct`, `importado_pct`, `uf_empresa` (text, null), `interna_pct` (numeric, null), `criado_em`. Único `(org_id, vigente_desde)`. Índice `(org_id, vigente_desde desc)`.

O trigger `trg_configuracoes_vigencia_aliquota` (`registrar_vigencia_aliquota`, `AFTER INSERT OR UPDATE` em `configuracoes`) insere quando a org já confirmou as alíquotas e uma das quatro colunas muda (`IS DISTINCT FROM`). `vigente_desde` é `date_trunc('milliseconds', clock_timestamp())`. O seed 8/16 sem confirmação não vira linha. `anon` e `authenticated` não têm insert, update nem delete; `authenticated` tem `SELECT`, com RLS de membro da org (a mesma de `configuracoes`).

A venda usa a vigência mais recente com `vigente_desde` menor ou igual a `date_closed` (ou `date_created`). Data anterior à primeira vigência usa a mais antiga. Sem vigências, ou sem data, valem as alíquotas atuais. Migration `20261117141732_aliquotas_vigencia.sql`.

## Acesso e usuários (ADR-0047 + ADR-0027)

### `profiles`
Espelho 1:1 de `auth.users` (`id` FK). Colunas: `email`, `nome`, `is_admin`, `is_active`,
`allowed_menus text[]` (chaves de menu que um não-admin acessa), **`permissoes text[]`** (ADR-0222: permissões além de admin; CHECK `profiles_permissoes_check` só aceita `criar_kits`; escrita só pela edge `usuarios`), `created_at`, `updated_at`,
**`org_id`** (FK organizations, nullable apenas para super-admin da plataforma), **`is_super_admin`**
(boolean, default `false` — só Diego; único papel que cria organizações via `create_org`),
`telegram_chat_id`, `telegram_categorias text[]` (destinatário Telegram por perfil, ADR-0068 —
CHECK `profiles_telegram_categorias_validas` restringe a `vendas`/`perguntas`/`pos_venda`/
`financeiro`/`moderacao`/`mensagens`/`integracao` (ADR-0069, migration
`20260712171337_integracao_categoria_notificacao.sql`); categoria sem nenhum assinante não envia nada).
Criado no signup pelo trigger `handle_new_user` (semeia `nome`/`allowed_menus`/**`org_id`** do
`raw_user_meta_data` do convite). A constraint validada `profiles_identity_xor` exige exatamente
um dos estados: super-admin com `org_id is null`, ou membro de cliente sem super-admin e com
`org_id` preenchido (ADR-0092). RLS: SELECT do próprio ou de admin **da mesma org**;
INSERT/UPDATE/DELETE só admin, escopado à própria org.

**Helpers** (SECURITY DEFINER, `search_path=''`, execute só p/ `authenticated`):
- `public.is_admin()` — o chamador tem `profiles.is_admin`.
- `public.current_org_id()` — retorna a `org_id` do chamador ativo (`is_active`); **pivô da RLS
  por organização** (ADR-0027). `STABLE`, cacheado 1× por statement no initplan.
- `public.is_super_admin()` — o chamador tem `profiles.is_super_admin`.
- `public.is_membro_operacao()` — **dropada** (E7, migration `20260705165828_e7_rls_org.sql`);
  era o gancho intermediário da operação compartilhada (ADR-0047), substituído por `current_org_id()`.

### Acesso autorizado de suporte (ADR-0092)

`support_requests` registra o ciclo de pedido, aprovação, sessão e renovação. Cada linha guarda
solicitante, organização, escopo (`read` ou `full`), motivo, estado, janelas de expiração e a
referência `renewal_of`; há no máximo uma sessão ativa por solicitante e uma pendência por
solicitante+organização. `support_audit_events` registra ator, alvo, resultado e horário, sem
payload livre; o FK composto impede associar auditoria à organização errada. Ambos usam RLS e os
admins do tenant só leem o histórico da própria organização.

`start_support_session(request_id, requester_id, now)` é uma RPC `SECURITY DEFINER`, executável
somente por `service_role`. Ela bloqueia a solicitação aprovada e, em renovação, a sessão anterior;
aceita apenas os 15 minutos finais, encerra a anterior, inicia a nova por exatamente duas horas e
grava ambas as auditorias na mesma transação. A migration
`20260726153552_finalize_support_access.sql` também agenda um único job `pg_cron`,
`cleanup-support-audit-events` (`15 3 * * *`), que chama `cleanup_support_audit_events()` e apaga
somente eventos com mais de um ano que não estejam em `legal_hold`.

## Relações de domínio

```
organizations (1) ──< profiles (N)
              │
              └────< marketplace_connections (1 por canal) ──► tokens no Vault

lotes (1) ──< familias (N) ──< variacoes (N)
                  │
                  └─ espelhado em ── anuncios_externos  [(org_id, canal, codigo_pai, particao)]

ml_credentials (1 por user, DEPRECADA) ──► tokens OAuth no Vault

ml_vendas (1 por pedido) ──< ml_vendas_itens (N) ──► match com variacoes por GTIN/EAN
ml_vendas ──► ml_devolucoes (por order_id)
ml_perguntas        (independente, respondível pelo app)
ml_moderacao        (1 linha aberta por item moderado)
ml_webhook_eventos  (dedup de webhooks; org_id NULLABLE — eventos de vendedor desconhecido)
configuracoes (1 por org) ──< aliquotas_vigencia (1 por mudança, ADR-0208)
```

Todas as 12 tabelas de domínio + `ml_webhook_eventos` têm `org_id` (FK organizations, indexado);
`NOT NULL` em todas exceto `ml_webhook_eventos` (ADR-0027).

---

## Núcleo de publicação

### `lotes`
Um upload de planilha + imagens; inicia o pipeline. *Migration `20260527123422_enums_lotes_storage.sql` (ADR-0007).*

Colunas-chave: `id`, `user_id` (FK auth.users), `org_id` (FK organizations, ADR-0027),
`numero` (sequência global, legado), **`numero_org`** (sequência **por org**, "Lote #N" exibido
pelo front — `numero_org ?? numero`; gerada por `proximo_numero_lote(org)`), único
`(org_id, numero_org)`, `status` (`lote_status`), `planilha_path`, `imagens_paths text[]`,
`total_familias` / `total_publicadas` / `total_erros` (mantidos por trigger),
`erro_mensagem`, `criado_em`, `atualizado_em`,
**`origem`** (`text not null default 'planilha'`, check `planilha | manual` — E6b/ADR-0094 D-2;
o default backfilla todo lote histórico como planilha, que é correto: até a migration
`20260729124711_e6b_origem_lote_e_modulos.sql`, planilha era a única origem possível).
Índice: `(user_id, criado_em DESC)`, `(org_id)`, e **`lotes_org_manual_aberto_idx`** —
parcial `(org_id, criado_em desc) where origem='manual' and status in ('importando',
'processando','revisao')`, que sustenta o reuso do lote manual ABERTO da org (D-1.1: sessão de
cadastro = um lote). O predicado espelha **exatamente** a query da edge `cadastrar-produto`;
divergir só torna o índice inútil, a query continua correta.
RLS por organização (`org_id = current_org_id()`).
Trigger `update_lote_counters` recalcula contadores e faz a transição `processando → revisao`
quando todas as famílias saem de pendente/processando (*`20260609132501_lote_transicao_revisao.sql`*).

### `familias`
Um PAI = um anúncio. Guarda identidade, resultado da IA, estado de publicação e auditoria de
edição. *Migration `20260527125643_familias_variacoes.sql` (ADR-0007/0008/0009).*

Grupos de colunas:
- **Identidade:** `lote_id` (FK→lotes, cascade), `user_id`, `org_id` (FK organizations,
  ADR-0027), `codigo_pai`, `nome_pai`, `descricao_pai`, `unidade`. Único: `(lote_id, codigo_pai)`.
- **Marca (ADR-0188):** `marca` — BRAND/MANUFACTURER enviada ao ML (null = vale o fornecedor). Default/herança
  no INSERT por trigger (`familias_marca_default`); só muda pelo backend (`familias_proteger_marca`, RPC
  `gravar_marca_familia`).
- **Idempotência do cadastro manual (ADR-0096):** `chave_cadastro uuid` (nullable — só o
  cadastro manual preenche; o caminho de planilha deixa null). Índice único parcial
  **`familias_org_chave_cadastro_key`** em `(org_id, chave_cadastro) where chave_cadastro is
  not null`: reenvio da mesma submissão (uuid gerado pelo front ao abrir o diálogo) devolve o
  cadastro original em vez de criar um segundo produto. *Migration
  `20260731192443_codigo_produto_automatico.sql`.*
- **Lifecycle:** `status` (`familia_status`), `operacao` (`operacao_ml`).
- **Categorização:** `tipo_aviamento`, `tipo_origem`, `categoria_ml_id`, `categoria_nome`.
- **Tipo de produto, gênero e grade (ADR-0166 / ADR-0167):** `tipo_produto` (text, check `'roupa' | 'calcado'`
  ou null, migration `20260919105517_adr166_tipos_produto_por_org.sql`), `genero` (text, check
  `'feminino' | 'masculino' | 'unissex' | 'meninas' | 'meninos' | 'bebes'` ou null, migration
  `20260919114029_adr166_genero_e_tamanho.sql`), `ml_size_chart_id` (text, nullable, ID do guia de tamanhos
  vinculado no Mercado Livre, migration `20260919154953_adr167_ml_size_charts.sql`).
  **ADR-0182:** `grade_tamanho` (eixo de tamanho da família: Letras P–GG, Infantil 2–16 ou Calça 34–48,
  migration `20261016234319_adr182_grade_tamanho_genero_infantil.sql`) e o check de `genero` passa a
  aceitar `meninos`, `meninas` e `sem_genero_infantil` (6 gêneros).
  **ADR-0220:** `grade_tamanho` aceita também `unico`, `meia_adulto`, `meia_idade` e `meia_numeracao`
  (8 valores; mesmo check em `ml_size_charts`), migration `20261206130734_adr220_grades_unico_e_meias.sql`.
- **Sugestão de categoria pela ficha de catálogo (ADR-0131):** `catalogo_categoria_sugerida_id`,
  `catalogo_categoria_sugerida_nome`, `catalogo_categoria_sugerida_vendedores` (nullable, mesmo
  padrão de `concorrencia_categoria_id`/ADR-0057). Escritas por `process-familia` só no fluxo CREATE
  (best-effort, quando o domínio da ficha de catálogo do GTIN diverge da categoria escolhida); lidas
  pelo card `SugestaoCatalogo` (`card-categoria.tsx`, direto da row, sem rede) e pelo `vincular-catalogo`
  (linha extra no alerta Telegram de `ficha_divergente`). *Migration
  `20260822201053_sugestao_categoria_catalogo.sql`.*
- **Origem/imposto (ADR-0055):** `origem` (enum `origem_produto` `nacional`/`importado`,
  default `nacional`), lida da coluna opcional `ORIGEM` da planilha (linha PAI).
  *Migration `20260703113001_imposto_origem_e_aliquotas.sql`.*
- **Fiscal (ADR-0135 D-4, migration `20260826004934_adr135_cadastro_fiscal.sql`):** `ncm` (8
  dígitos, obrigatório para emitir — gate na publicação, não `NOT NULL`), `cest` (7 dígitos,
  opcional, só com Substituição Tributária), `origem_nfe` (smallint 0–8, check de faixa; **não
  deriva** de `origem` acima — os dois são digitados independentes, coerência validada em app: par
  válido só `nacional`→`{0,3,4,5,8}` / `importado`→`{1,2,6,7}`), `fci` (UUID da Ficha de Conteúdo de
  Importação, condicional a `origem_nfe` em `(3,5,8)`), `ex_tipi` (opcional). `tributacao_icms`
  guarda o **CSOSN** (Simples) ou o **CST** (Regime Normal) — o campo-irmão
  `tributacao_icms_regime` registra qual regime gerou o valor, para detectar troca de regime sem
  adivinhar (org cuja `empresa_fiscal.regime_tributario` divirja falha LOUD nomeando a família).
  `can_invoice` (boolean, nullable) + `can_invoice_causa` + `can_invoice_em` são o semáforo lido de
  `fiscal_information/{sku}` do ML (emenda D-10, nunca calculado localmente);
  `fiscal_sincronizado_em` = última tentativa de push **concluída** (nula/anterior a `publicado_em`
  = push pendente, reenfileirado pela reconciliação). `unidade` (já existente) passa a vocabulário
  controlado no ML quando o módulo fiscal está ativo. **Trigger `familias_proteger_fiscal`**
  (A6, 19/10/2026): papel `authenticated`/`anon` não muda essas colunas nem `ncm`, `cest`,
  `origem_nfe`, `fci`, `ex_tipi`, `tributacao_icms*`, `descricao_fiscal`, `unidade`, `origem`, e não
  faz INSERT direto (42501) — só edge (`service_role`) ou RPC `security definer`.
  Mudança de `empresa_fiscal.regime_tributario`/`origin_type` zera `fiscal_sincronizado_em` (e
  avança `atualizado_em`) das famílias publicadas da org — trigger `empresa_fiscal_marcar_push_pendente` (A3). Ver seção [Fiscal](#fiscal-adr-0135) abaixo.
- **Copy (IA):** `titulo_ml`, `descricao_ml`, `atributos_ml jsonb`, `tokens_input/output`,
  `titulo_descartes jsonb` (ADR-0116 — diagnóstico: lista de `{slot, etapa, de, para}` com o que
  cada etapa do pipeline de título alterou ou removeu; `para=""` é descarte, outro valor é
  reescrita; `NULL` = família anterior ao diagnóstico, `[]` = nada descartado. Nenhum código de
  produção decide com base nela).
  `modelo_busca jsonb` (ADR-0216): `{origem: buscas_ia|ia|titulo|operador, buscas: text[], max}` do Modelo
  (`MODEL` em `atributos_ml`) como termos de busca; `NULL` = família sem esse campo (antes do ADR, kit,
  categoria sem `MODEL` livre). CHECK garante `origem` válida e `buscas` array.
- **Concorrência/mercado:** `analise_mercado jsonb`, `concorrencia_*`.
- **Preço:** `estrategia_preco`, `estrategia_motivo`, `custo_centavos` (ADR-0020/0042),
  `preco_reancorado_lider` (bool, default false, migration `20260708144126`, ADR-0065 — flag
  família-level: o preço foi reancorado no piso dos MercadoLíderes por estar dando prejuízo).
  `exibir_com_desconto`/`desconto_pct` ficaram órfãs (ADR-0162 — desconto visual descartado).
- **Atacado (ADR-0041):** `atacado jsonb`, `atacado_status`, `atacado_erro`.
- **Descrição UP (ADR-0088, 2026-07-23):** `descricao_status`/`descricao_erro` (mesmo padrão de
  `atacado_status`/`atacado_erro`) — resultado durável do push da seção "🎨 CORES DISPONÍVEIS" pra
  todos os N itens ativos após mudança de composição; `null`/limpo em sucesso, `'erro'`+mensagem em
  qualquer falha (push ou persistência). Badge `descrição ⚠` na Revisão só quando há erro (sinal
  raro, ao contrário do par sempre-visível do atacado). *Migration
  `20260723211633_adr88_descricao_status.sql`.*
- **Fotos do PAI:** `capa_storage_path`/`capa_ml_picture_id` e `capa2_*`, `capa3_*`.
- **Envio (ADR-0009/0018):** `shipping_mode`, `frete_gratis`, `sale_terms jsonb`.
- **Resultado:** `ml_item_id`, `ml_permalink`, `publicado_em`.
- **Varredura de presas (ADR-0226):** `publicando_desde` — preenchida por trigger (`familias_marca_publicando_desde`)
  quando o status passa a `publicando`; base da edge `varrer-familias-presas`. *Migration
  `20261216185051_familias_publicando_desde.sql`.*
- **Auditoria de edição:** `titulo_editado_pelo_operador`, `descricao_editada_pelo_operador`,
  `editado_em`, `observacao_operador`.
- **Processamento:** `erro_mensagem`, `qstash_message_id`, `variacao_principal_codigo` (ADR-0044).
- **Kit vinculado (ADR-0151):** `kit_base_codigo_pai text` (nullable) + `kit_multiplicador smallint`
  (nullable, check 2–6), com `check` de par completo (as duas nulas ou as duas preenchidas) e
  índice parcial `familias_kit_base_idx (org_id, kit_base_codigo_pai) where kit_multiplicador is
  not null`. A chave de vínculo é `(org_id, kit_base_codigo_pai)`, **não** `familias.id` — a base
  ganha linha nova a cada lote de UPDATE e só `codigo_pai` é estável. `kit_multiplicador is not
  null` é o predicado "esta família é um kit vinculado" em todo o código.
  *Migration `20260902233018_kit_vinculado_schema.sql`.*

Índices por `(user_id, codigo_pai)`, `(user_id, ml_item_id)`, `(lote_id, status)`, `(org_id)`.
RLS por organização (`org_id = current_org_id()`, ADR-0027).

### `variacoes`
Um SKU/cor = uma variação do anúncio. *Migration `20260527125643_familias_variacoes.sql`
(ADR-0003/0004/0018).*

Grupos:
- **Identidade:** `familia_id` (FK→familias, cascade), `user_id`, `org_id` (FK organizations,
  ADR-0027), `codigo`, `nome`, `gtin`. Único: `(familia_id, codigo)`.
- **Estoque/preço:** `estoque`, `estoque_anterior`, `preco`, `preco_publicacao`,
  `preco_editado_pelo_operador`, `custo`, **`preco_publicado_ml`** (numeric, nullable, ADR-0078):
  preço de venda efetivamente confirmado no ML para o SKU no último publish/update bem-sucedido;
  base do badge "preço alterado" na Revisão; `NULL` = nunca publicado.
- **Config por faixa (ADR-0078 F2):** `atacado` (jsonb `FaixaAtacado[]`, null). NULL = herda o
  família-level (uniforme, comportamento clássico); explícito = config da faixa de preço da variação
  ([] = explicitamente sem atacado). Grupo de preço divergente herdando config família-level ATIVA sem
  confirmação → publish falha LOUD (ADR-0055). `exibir_com_desconto`/`desconto_pct` desta tabela
  ficaram órfãs (ADR-0162 — desconto visual descartado).
  *Migration `20260717131407_preco_por_variacao_config_grupo.sql`.*
- **Dimensões:** `peso_gramas`, `altura_cm`, `largura_cm`, `comprimento_cm`.
- **Grade e Tamanho (ADR-0166):** `tamanho` (text, nullable, migration `20260919114029_adr166_genero_e_tamanho.sql`):
  tamanho da peça de roupa (`P`, `M`, `G`...) ou numeração do calçado (`37`, `38`...). Em famílias com
  `tipo_produto` definido, o SKU real passa a ser a combinação `(cor, tamanho)`.
- **Cor (ADR-0004/0029):** `cor`, `cor_hex`, `cor_origem`, `cor_editada_pelo_operador`.
- **Foto:** `imagem_path`, `ml_picture_id`.
- **Galeria das peças no kit (ADR-0200, adendo 12/11):** `galeria_ml_fotos jsonb not null default '[]'` (array, check
  `jsonb_typeof`), `[{ "id": picture_id no ML, "item": MLB da peça de origem }]` na ordem do anúncio. Só SKU de kit com
  variação; vazio = só a foto do kit. Referência, não cópia (nada vai ao storage). Todos os tamanhos de uma combinação
  gravam a mesma lista. Zerada pelo worker quando o ML recusa uma foto no CREATE. Migration `20261112110118`.
- **Catálogo (ADR-0021):** `catalog_product_id`, `catalog_listing_id`,
  `catalog_status` (`pendente`/`vinculado`/`sem_produto`/`family_diff`/`nao_elegivel`/`erro`),
  `catalog_erro`.
- **Resultado/exclusão:** `ml_variation_id`, `excluida_da_publicacao`.

#### Guardas contra gravação administrativa direta

A migration `20260804113000_guard_manual_product_direct_writes.sql` reforça o isolamento do
ADR-0027 também para sessões administrativas, que podem contornar o RLS por desenho:

- `lotes.org_id` e `lotes.origem` não podem mudar depois da criação;
- `familias` e `variacoes` devem manter o mesmo `org_id` de seus pais;
- lote manual só aceita família com `chave_cadastro` e códigos de oito dígitos;
- alterações de saldo só passam por `registrar_entrada`, `baixar_estoque` ou
  `estornar_estoque`, mantendo saldo e `estoque_movimentos` na mesma transação.

**Estoque inicial zero no INSERT (ADR-0129, migration `20260820143736_guard_estoque_update_manual.sql`):**
a exigência acima vale só quando `familias.operacao = 'CREATE'` — a família de UPDATE nascida da
tela Estoque ("adicionar variação a família publicada") clona o estoque **vivo** das variações
irmãs no INSERT, senão a família nova viraria canônica na tela Estoque com saldo 0 e o worker de
update zeraria o estoque no ML. O caminho único pelo ledger continua valendo para CREATE, e
`bloquear_escrita_direta_estoque` continua bloqueando UPDATE direto de estoque para todo mundo.

As três RPCs pertencem ao papel interno `estoque_rpc_executor` (`NOLOGIN`, sem `BYPASSRLS`) e
usam políticas RLS mínimas e explícitas. O papel `postgres` não recebe capacidade de `SET` nem
herança desse executor após a migration.

### `anuncios_externos`
Espelho multicanal normalizado. Identidade estável independente de lote/família.
*Migrations `20260614152627_anuncios_externos.sql` (ADR-0025) + `20260705234110_e6_anuncios_externos_estado.sql` (ADR-0061).*

**Sincronização de marca (ADR-0188):** `marca_sync_status` (`pendente|ok|erro`), `marca_sync_erro`, `marca_sync_em`,
`marca_sync_versao` (raiz `particao=0`, incrementada a cada edição), `marca_sync_lease_ate` (lease do worker).

`id`, `user_id`, `org_id` (FK organizations, ADR-0027), `canal` (`canal_externo`), `codigo_pai`,
`item_externo_id`, `permalink`, **`status`** (`pendente|publicando|publicado|erro`, check-constraint;
E6/ADR-0061), `erro_mensagem`, `variacoes_externas jsonb` (mapa
`codigo → {variation_id, catalog_product_id, catalog_listing_id, catalog_status}`),
`metadados_canal jsonb`, `preco_override`, `publicado_em`, **`particao smallint`**, **`titulo`**,
**`qstash_message_id`** (rastreio do job do fan-out, diagnóstico/idempotência; E6/ADR-0061).
Único: **`(org_id, canal, codigo_pai, particao)`** (era `(user_id, canal, codigo_pai, particao)`
até o E7 — a identidade do anúncio passou a ser da **organização**, não do usuário, ADR-0027/0025).
Populado por dual-write dos workers + backfill. **E6 (ADR-0061) — Estado por canal:** cada linha
é uma máquina de estado independente (`pendente → publicando → publicado | erro`); claim atômico
em `(org_id, canal, codigo_pai, particao=0)` garante `pendente|erro → publicando` antes do worker
processar (idempotência em re-entrega de QStash).
*Split (ADR-0048, migration `20260629180206_anuncios_externos_particao.sql`):* um produto com
>100 cores tem N linhas (uma por anúncio/partição); cada `variacoes_externas` é a **ancoragem**
(sku → anúncio). Produto ≤100 cores tem só `particao=0` (idêntico ao modelo original ADR-0025).

**Atacado por partição (ADR-0078 F2):** `atacado_status` (`aplicado`/`erro`/null), `atacado_erro`.
`familias.atacado_status` passa a ser o agregado (algum erro → erro; algum aplicado → aplicado).
*Migration `20260717131407_preco_por_variacao_config_grupo.sql`.*

**User Products / multi-cor (ADR-0088):** três colunas novas, todas nuláveis/default seguro —
**`estado_desejado`** (`ativando`|`pausando`, alvo persistido de uma operação em lote de
ativação/pausa, limpo ao confirmar o estado terminal), **`skus_esperados`** (`jsonb`, snapshot
exato do conjunto de SKUs esperados da partição — não um inteiro; agregação exige igualdade de
conjunto, não contagem), **`mudando_composicao`** (`boolean not null default false`, marcador
transitório de mudança de composição em andamento). Nova constraint **`unique (id, org_id)`**, base
da FK composta da tabela filha abaixo. *Migration
`20260722145236_adr88_user_products_itens_e_formato.sql`.*

**Migração "preço por variação" (ADR-0161, 2026-09-08):** **`migracao_pxv_status`**
(`solicitada`|`em_andamento`|`erro`, nulável — `NULL` inclusive DEPOIS de concluída: é marcador
transitório, não histórico), **`migracao_pxv_erro`**, **`migracao_pxv_solicitada_em`**,
**`migracao_pxv_tentativa`** (`int not null default 0`, base do claim atômico por rodada do worker),
**`migracao_pxv_snapshot`** (`jsonb` — `variations[]` do item ANTES do disparo, como
`[{id, sku, cor}]` — o campo é **`sku`**, não `seller_custom_field`: `migrar-preco-por-variacao`
grava `sku: v.seller_custom_field ?? null` ao montar o snapshot) e **`ml_item_id_anterior`**
(`text`).

Estas colunas moram na **raiz**, e não em `familias`, porque há N linhas em `familias` por
`codigo_pai` (uma por lote) e cada consumidor escolhe uma diferente: a tela Publicados usa a **mais
antiga**, `ingest-lote` e `sincronizar-estoque` usam a **mais nova** — estado gravado na família do
botão seria invisível para metade do sistema. Colunas próprias em vez de reusar `estado_desejado`,
cujo CHECK (`ativando`/`pausando`) e semântica pertencem ao ADR-0088.

**`migracao_pxv_snapshot` e `ml_item_id_anterior` NÃO são limpos ao concluir:** o faturamento os usa
para reconhecer pedidos do anúncio encerrado (`fundirAnunciosMigrados` soma o id anterior a
`idsPubliai` e resolve o produto por `"{anterior}:{variation_id}"`). Sem isso, um pedido antigo
reprocessado viraria venda de fora, sem código e sem custo. Índice parcial
`anuncios_externos_migracao_pxv_ativa_idx (org_id, migracao_pxv_status) where status is not null`.
*Migration `20260908185250_adr161_migracao_pxv_estado.sql`.*

**Reconciliador de convergência (ADR-0088, 2026-07-23):** **`reconciliacao_tentativas`**
(`int not null default 0`, incrementada 1x por passada do reconciliador sobre a raiz via claim
atômico, zerada ao convergir), **`mudando_composicao_familia_id`** (`uuid references familias(id)
on delete set null` — referência DURÁVEL à família que iniciou o episódio, gravada por
`iniciarComposicao` no mesmo UPDATE que liga `mudando_composicao=true`; nunca inferida por
recência — múltiplas linhas de `familias` compartilham o mesmo `codigo_pai`, 1 por lote de UPDATE).
RPC `reconciliar_convergencia_claim(p_root_id, p_atualizado_antes)` (`security definer`): um único
UPDATE que re-checa `mudando_composicao=true` e `atualizado_em` velho e incrementa
`reconciliacao_tentativas` atomicamente — zero linhas retornadas = "outra execução/worker já tocou
esta raiz, pule". *Migration `20260723215424_adr88_reconciliacao_tentativas.sql`.*

### `anuncios_externos_itens`
Item **técnico** UP: um por SKU/cor, filho da partição comercial (`anuncios_externos`) — categorias
do ML que exigem "item plano" (`family_name`, sem `variations[]`) publicam N cores como N itens
separados linkados pelo mesmo `family_id`, nunca 1 item com N variações (ADR-0088).
*Migration `20260722145236_adr88_user_products_itens_e_formato.sql`.*

`id`, `anuncio_externo_id` + `org_id` (FK **composta** `(anuncio_externo_id, org_id) →
anuncios_externos(id, org_id) on delete cascade` — a filha herda a org do pai, nunca declara a
própria), `variacao_id` (FK `variacoes(id) on delete set null`, **nulável** — ponteiro de
rastreabilidade best-effort, não a ancoragem; muda a cada re-ingest), `sku` (identidade estável —
ancoragem real é **`unique (anuncio_externo_id, sku)`**), `retirado` (boolean, cor removida num
UPDATE — item pausado no ML, linha preservada como histórico, fora da agregação), `status`
(`pendente|criacao_incerta|criado|pausado|ativo|compensacao_pendente|remocao_pendente|erro`),
`item_externo_id`/`user_product_id`/`family_id`/`permalink` (nuláveis até existir no ML). Índices
únicos parciais: `(org_id, item_externo_id)` e `(user_product_id)` onde não-nulos. RLS: só-leitura
org-scoped no app (`select org`); escrita é `service_role`-only.

**Vinculação de catálogo (ADR-0021/0088 Fase 2)** — *migration `20260722175451_adr88_catalogo_up.sql`*:
`catalog_product_id`/`catalog_listing_id`/`catalog_status`/`catalog_erro`, espelhando as colunas
homônimas de `variacoes` (mesmo `check` de `catalog_status`: `pendente|vinculado|sem_produto|
family_diff|nao_elegivel|erro|ficha_divergente`). Diferença: aqui são **nuláveis sem default**
(em `variacoes` é `not null default 'pendente'`) — `null` é o sentinela de "ainda não avaliado";
o código trata os dois casos (`null` e `'pendente'`) como equivalentes. GTIN não é duplicado aqui:
resolvido em runtime via join com `variacoes` (por `variacao_id`, com fallback por `sku`).

### `ml_formato_publicacao`
Cache do formato de publicação (`legacy`|`user_products`) por conexão+categoria — só orienta o
CREATE (seed a partir da assinatura reativa confirmada, ADR-0087/0088), **nunca** usado no UPDATE
(que segue 100% `GET`-ao-vivo). PK `(connection_id, categoria_id)`. RLS: leitura via `exists` contra
`marketplace_connections` (não tem `org_id` direto); escrita `service_role`-only.
*Migration `20260722145236_adr88_user_products_itens_e_formato.sql`.*

### `ml_size_charts`
Cache imutável de tabelas/guias de tamanhos oficiais do Mercado Livre por conexão + domínio + gênero + grade
(ADR-0167, Spike 051; ADR-0182: o ML recusa chart que mistura Letras e números, então o cache é por grade). O guia de tamanhos é propriedade da conta do ML e imutável após criado;
um conjunto de tamanhos novo cria um chart novo. Mesma arquitetura de cache por conexão do
`ml_formato_publicacao`.
PK `(connection_id, domain_id, genero, grade_tamanho)` (ADR-0182).
Colunas: `connection_id` (FK `marketplace_connections`), `domain_id` (text), `genero`
(text check `'masculino' | 'feminino' | 'unissex'`), `chart_id` (text), `linhas` (jsonb mapeando
tamanho para row_id da tabela de medidas, ex: `{"P": "8522331:1", "M": "8522331:2"}`), `criado_em`.
RLS: leitura via `exists` contra `marketplace_connections` por `current_org_id()`; escrita `service_role`-only.
*Migrations `20260919154953_adr167_ml_size_charts.sql` e `20261017013349_adr182_ml_size_charts_por_grade.sql`.*

### `kits_virtuais`
Anúncio de **combinação** do Mercado Livre: de 2 a 6 produtos **distintos** já publicados,
referenciados por `user_product_id`, com estoque e preço calculados pelo próprio ML (ADR-0154).
Estrutura própria **por construção** (D-2): o kit não é `familias` (arrastaria lote, Revisão,
`process-familia`, UPDATE) e não é `anuncios_externos` (`codigo_pai not null`, e todo leitor
daquela tabela trata a linha como partição de um produto — o kit cairia no fan-out de push de
estoque por acidente). *Migration `20260906140450_kits_virtuais_schema.sql`.*

`id`, `org_id` (FK organizations), **`chave_cadastro`** (`text not null` — idempotência do CREATE,
gerada pelo front ao abrir o diálogo; mesmo **papel** de `familias.chave_cadastro`/ADR-0096, **tipo
diferente**: lá é `uuid` nullable com índice parcial, aqui é `text not null` em unique total,
porque o kit só nasce pelo diálogo e não existe caminho de planilha que a deixe vazia),
`ml_item_id`/`ml_user_product_id`/`ml_permalink` (nulos até o CREATE responder), `titulo`
(template do operador, D-4 — o ML o expande sozinho com os dados dos componentes), `descricao`
(gerada por IA uma vez no preview), **`desconto_pct numeric not null check (>= 0 and < 1)`**,
`foto_storage_path`/`foto_ml_picture_id` (D-5: foto própria obrigatória, subida ao ML no upload do
diálogo e não no publicar — a propagação é assíncrona, ADR-0033; nuláveis no schema porque a linha
nasce antes do upload terminar, a obrigatoriedade é gate de publicação), `status`
(`publicando|publicado|erro|encerrado`), `erro_mensagem`, `criado_por`, `publicado_em`,
`encerrado_em`, `criado_em`/`atualizado_em` (trigger `moddatetime`).

> ⚠️ **`kits_virtuais.desconto_pct` é FRAÇÃO decimal 0–1 (0.15 = 15%)** — formato verificado
> contra a doc oficial do ML no [spike 036](../spikes/036-kits-virtuais-mercado-livre.md)
> (*"`automatic_price.discount` decimal (0–1), idêntico em todos os componentes"*). **NÃO** é a
> mesma unidade de `configuracoes`/`familias`/`variacoes.desconto_pct`, que são percentuais 0–100
> (default `15` = 15%). Nome igual, unidade diferente — `comment on column` na migration registra
> isso; nunca copiar valor de um para o outro sem converter.

Únicos: **`(org_id, chave_cadastro)`**, **`(id, org_id)`** (alvo referenciável da FK composta da
filha, mesmo padrão de `anuncios_externos_id_org_id_key`) e índice único parcial
`(org_id, ml_item_id) where ml_item_id is not null`. Índice `(org_id, status)` para a tela
Publicados. RLS: só-leitura org-scoped no app (`select org`); escrita é `service_role`-only.

**Invariante 2–6 componentes (regra do ML):** trigger `kits_virtuais_validar_componentes`
(`before insert or update`) conta os componentes e recusa LOUD (`23514`) quando o `status` escrito
é `'publicado'` e a contagem sai da faixa. A trava fica **aqui e não na tabela de componentes**:
os componentes são inseridos enquanto o kit ainda está em `publicando`, então um guard na filha
seria no-op no caminho real, e um constraint trigger deferido não alcança porque a edge grava kit,
componentes e status em transações separadas (PostgREST). O único instante em que a contagem é
definitiva é a escrita de `status='publicado'`.

### `kits_virtuais_componentes`
Os 2 a 6 produtos do kit. *Mesma migration.*

`id`, `kit_id` + `org_id` (FK **composta** `(kit_id, org_id) → kits_virtuais(id, org_id) on delete
cascade` — a filha herda a org do pai, nunca declara a própria), `ordem` (`smallint`, **0 = componente
principal**), **`user_product_id`** (`not null` — a identidade real: é o que o ML aceita no nó
`bundle` e o único id que sobrevive a um UPDATE de lote), `item_externo_id`, `quantidade`
(`smallint`, check 1–10), `codigo`/`codigo_pai` (**enriquecimento best-effort** do catálogo local,
D-12: os candidatos vêm de `POST /users/{id}/kits/components/search`, não de query local, e o banco
sequer guarda `user_product_id` de família legada — podem ficar nulos e **nunca** são a chave),
`criado_em`. Únicos: `(kit_id, user_product_id)` (o mesmo produto não repete linha — isso é
`quantidade`) e `(kit_id, ordem)` (só um "principal"). Índices `(org_id, user_product_id)` e
`(org_id, codigo_pai) where codigo_pai is not null`, que servem o guard de remoção abaixo. RLS:
só-leitura org-scoped; escrita `service_role`-only.

**Componente de kit publicado não pode ser removido (ADR-0154 D-13):** trigger
`familias_bloquear_remocao_componente_kit_virtual` (`before delete on familias`) recusa LOUD
(`23514`) quando a família é componente de um kit com `status='publicado'`. Motivo específico:
republicar/remover um componente cria um `user_product_id` novo e o kit fica preso ao UP morto —
kit em `out_of_stock` permanente, sem mensagem de erro nenhuma. Duas diferenças deliberadas em
relação ao guard irmão `familias_bloquear_remocao_com_kit` (ADR-0151 D-14): (1) **não** tem o
early-exit `kit_multiplicador is not null`, porque um kit vinculado **é** elegível como componente
de kit virtual (D-9); (2) o match tem **dois ramos** — por `componentes.codigo_pai` quando
enriquecido, e por `user_product_id`/`item_externo_id` via `anuncios_externos_itens`, já que
`familias` não tem coluna `user_product_id` e esse join é o único caminho do produto até o UP.
Mantido do precedente: só bloqueia quando esta é a **última** linha de `familias` daquele
`codigo_pai` — cada lote de UPDATE cria uma linha nova e apagar uma delas não desfaz o produto.

> **Limitação conhecida do guard:** um componente cujo produto **não** tenha linha em
> `anuncios_externos_itens` (família legada pré-ADR-0088) e cujo `componentes.codigo_pai` não
> tenha sido enriquecido fica fora do alcance dos dois ramos — o DELETE passa e o kit vira órfão.
> Na prática o ML só devolve como candidato quem é user product nativo, então o caso é estreito,
> mas é a razão pela qual a guard de app em `remover-publicado` (D-13, primeira camada) não é
> opcional.

---

## Estoque (ADR-0094)

> **Bloco A** (ledger + baixa/estorno atômicos + push cross-canal) **EM PRODUÇÃO** desde
> 2026-07-29. **Bloco B** (cadastro manual de produto + entrada de mercadoria pela UI, gated por
> módulo) **EM PRODUÇÃO desde 2026-07-29** — migration `20260729124711_e6b_origem_lote_e_modulos.sql`
> (`lotes.origem`, `organizations.modulos_habilitados`, `modulos_habilitados_da_org()`) e as
> edges `cadastrar-produto` / `entrada-estoque`.

### `estoque_movimentos`
Ledger imutável de toda alteração de saldo de estoque — venda, entrada, estorno. Única forma de
alterar `variacoes.estoque`: a escrita direta é bloqueada por trigger (ver abaixo).
*Migration `20260729084329_e6b_estoque_movimentos.sql`.*

Colunas: `id`, `org_id` (FK organizations), `codigo` (SKU interno = `variacoes.codigo`),
`codigo_pai` (default `''`, preenchido ao resolver a variação canônica), **`quantidade`** (o
**delta REALMENTE APLICADO** ao saldo — negativo=baixa, positivo=entrada/estorno; **nunca** o valor
pedido: com saldo 2 e venda de 5, `greatest(0,…)` só remove 2, então `quantidade = -2`, não `-5` —
gravar `-5` faria o estorno devolver 5 e criar 3 unidades do nada), **`quantidade_pedida`** (o que o
pedido pediu, auditoria/alerta de venda-sem-saldo), `motivo` (check: `venda`, `entrada`,
`estorno_venda`, `venda_sku_nao_encontrado`, `estorno_sku_nao_encontrado`, `cancelamento_sem_baixa`
— tombstone de cancelamento que chegou antes da baixa existir —, `venda_cancelada_antes`,
`ajuste` — redução manual, ADR-0110; `quantidade` sempre `<= 0`, e `0` quando o operador conferiu
sem mudar nada, `kit_saida` e `kit_entrada` — transferência de kit, ADR-0200),
`canal_origem`, `referencia_externa` (idempotência), `custo_unitario numeric(12,2)` (só em
`entrada`), `documento` (NF do fornecedor), `observacao`, `estoque_anterior`, `estoque_resultante`,
**`push_enfileirado_em`** (outbox no próprio ledger: marca quando o push foi de fato aceito pelo
QStash — sem isso, uma RPC que commita seguida de enfileiramento que falha vira perda permanente),
**`push_canal_origem`** (a **intenção** de propagação gravada por quem criou o movimento: venda =
canal da venda que já se decrementou sozinho; entrada/estorno = `null` = todos os canais — um
despachante genérico que reusasse um único `canal_origem` por lote confundiria as duas políticas),
**`alertado_em`** (ADR-0134: quando o alerta de estoque zerado deste movimento saiu; `null` = ainda
não avisado — a dedup do aviso mora na linha da transição, não no saldo atual, porque o push é
idempotente e o QStash reentrega),
`criado_por` (FK auth.users), `criado_em`.

**`origem_kit_codigo_pai`** / **`origem_kit_multiplicador`** (ADR-0151 D-6: auditoria de que o
débito veio da venda de um kit, não de venda direta — colunas nuláveis, **não** um motivo novo,
porque motivo novo quebraria `estornar_estoque`, que só repõe `where motivo='venda'`),
Não há coluna de "anúncio de origem": a Decisão 7 foi revisada para **não** excluir anúncio nenhum
quando há kit vinculado (o push é absoluto e recalculado, então reempurrar tudo dá o mesmo
resultado por 1-2 chamadas de API a mais).

**`transferencia_id`** (ADR-0200: FK composta para `kit_transferencias`; nula em todo movimento que
não é de transferência de kit).

Índices:
- **`estoque_movimentos_ref_uniq`** — unique **parcial** `(org_id, referencia_externa) where
  referencia_externa is not null`: idempotência (referência nula não bloqueia nada, então a baixa
  exige referência obrigatória a nível de função).
- `estoque_movimentos_org_pai_idx` — `(org_id, codigo_pai, criado_em desc)`.
- `estoque_movimentos_org_codigo_idx` — `(org_id, codigo, criado_em desc)`.
- `estoque_movimentos_push_pendente_idx` — `(org_id, criado_em) where push_enfileirado_em is null
  and codigo_pai <> ''`: varredura do outbox.
- `estoque_movimentos_zerados_nao_alertados` — `(org_id, codigo_pai) where estoque_resultante = 0
  and estoque_anterior > 0 and alertado_em is null`: candidatos ao alerta de estoque zerado.
- **`estoque_movimentos_transferencia_uniq`** — unique `(transferencia_id, codigo, motivo)`:
  idempotência da saga do kit. Total de propósito: nulos não colidem e `on conflict` não precisa de
  predicado.

RLS: policy `"estoque_movimentos: select org"` (`for select to authenticated using org_id =
(select current_org_id())`); **sem policy de escrita** — só `service_role`, via as RPCs abaixo.
`grant select ... to authenticated` é obrigatório **além** da policy (privilégio de tabela e RLS
são checagens independentes; mesmo padrão de `notificacoes`, ADR-0085).

**RPCs de leitura da tela Estoque** (`security definer`, `stable`, escopo `current_org_id()`,
migration `20260814181410_estoque_perf_rpc.sql`; última redefinição `20260903030505_estoque_rpc_exclui_kit.sql`,
ADR-0151 D-13). Concedidas a `authenticated` — substituem o select paginado de todas as
variações + agrupamento no browser:

| Função | Papel |
|---|---|
| `produtos_estoque_resumo() returns json` | KPIs (`produtos`, `skus`, `unidades`, `skus_sem_estoque`, `valor_em_estoque`, `skus_sem_custo`) + lista slim por `codigo_pai` canônico (`DISTINCT ON … ORDER BY criado_em DESC`, mesma regra de `agruparProdutosComSaldo`). Inclui arrays `gtins`, `codigos`, `cores` para busca client-side. Família de kit vinculado (`kit_multiplicador is not null`) nunca é canônica aqui — não conta em nenhum KPI nem aparece na lista slim (D-13). |
| `variacoes_estoque_produto(p_codigo_pai text) returns setof json` | Variações da família canônica — carregadas ao expandir o card. Devolve também `ml_item_id`, o anúncio que vende AQUELE SKU (precedência: `anuncios_externos_itens` por SKU → partição de `anuncios_externos` que contém o SKU → `familias.ml_item_id`), usado para casar a linha com o preço vivo de `status-publicados`. `p_codigo_pai` de um kit nunca resolve (canônica exclui `kit_multiplicador is not null`) — o kit não é uma linha própria. Cada linha ganha `kits`: array `{codigo_pai, multiplicador, disponivel}` dos kits vinculados ATIVOS (`status in ('pronto','publicando','publicado')`) desta base, com `disponivel = floor(estoque_da_base / multiplicador)` calculado ao vivo — nunca espelhado numa coluna (rejeitado, risco do ADR-0129). |
| `skus_estoque_org() returns setof json` | Lista flat `(codigo, codigo_pai, nome, cor, estoque)` para o picker do DialogEntrada. Kit vinculado excluído (D-13) — a guard de escrita (D-9) já recusaria a entrada; esconder no picker só evita oferecer o que sempre falha (ADR-0047: a guard de banco continua a linha de defesa real). |

**Funções `security definer` de escrita** (`search_path=''`), revogadas de `public`/`anon`/`authenticated` e
concedidas só a `service_role` (as RPCs nunca são chamadas pelo browser — sempre via edge com
`service_role`, D-15):

| Função | Papel |
|---|---|
| `baixar_estoque(p_org uuid, p_codigo text, p_qtd integer, p_canal text, p_ref text) returns jsonb` | Baixa atômica e idempotente (D-8). Advisory lock por `(org, ref)` compartilhado com o estorno; consulta o tombstone de cancelamento antes de aplicar; resolve a variação canônica (família mais recente do `(org_id, codigo)`); `estoque = greatest(0, estoque - qtd)`, nunca negativo. |
| `estornar_estoque(p_org uuid, p_canal text, p_ref_venda text, p_codigo text) returns jsonb` | Repõe só o que foi **de fato** baixado — lê `abs(quantidade)` do movimento `'venda'` original (D-7). Sem venda registrada, grava o tombstone `cancelamento_sem_baixa` na referência `estorno:<ref_venda>`, para a execução `paid` posterior recusar a baixa. |
| `registrar_entrada(p_org uuid, p_codigo text, p_qtd integer, p_custo numeric, p_doc text, p_obs text, p_criado_por uuid, p_ref text) returns integer` | Entrada de mercadoria (D-9). Soma `estoque`; sobrescreve `variacoes.custo` só quando `p_custo` é informado **e** `> 0` — custo `<= 0` levanta exceção (nunca vira default silencioso, é caminho financeiro ADR-0055); `p_ref` obrigatório (idempotência). |
| `ajustar_estoque(p_org uuid, p_codigo text, p_novo_saldo integer, p_obs text, p_criado_por uuid, p_ref text) returns integer` *(ADR-0110, migration `20260811201026`)* | Ajuste manual: grava `variacoes.estoque = p_novo_saldo` e um movimento `'ajuste'` com o **delta** (`novo - anterior`, sempre `<= 0`). **Só reduz** — `p_novo_saldo > saldo atual` levanta exceção apontando para a Entrada, porque entrada exige custo e é ele que alimenta markup (ADR-0055). Faixa `0..99999` (teto do ML, ADR-0048). `insert`-first como `baixar_estoque`: a idempotência (`p_ref`, obrigatória) vem antes do `for update`, para um retry duplicado não segurar a linha de `variacoes` à toa. Devolve o novo saldo, ou `null` quando a referência já tinha sido aplicada. Pertence ao role `estoque_rpc_executor` (ver trigger abaixo). |
| `limpar_movimentos_orfaos(p_org uuid) returns integer` *(ADR-0097, migrations `20260801091410` + `20260801092323`)* | Apaga os movimentos da org cujo `codigo` não existe mais em nenhuma `variacoes` viva; devolve quantos removeu. **Nunca toca `cancelamento_sem_baixa` (tombstone do D-19 — guarda funcional lida por `baixar_estoque`), `venda_sku_nao_encontrado`, `estorno_sku_nao_encontrado` nem `venda_cancelada_antes`**: os quatro nascem sem variação por construção e não pertencem a produto nenhum. Chamada por `excluir-lote` e `remover-publicado` **depois** do delete das famílias commitar — antes, o cascade das variações ainda não rodou e o conjunto sairia vazio. É **anti-join**, não "os códigos recém-apagados": `excluir-lote` preserva famílias publicadas (ADR-0019 D-1) e o mesmo `codigo_pai` tem várias famílias após ciclos de UPDATE, então um SKU vivo em outra linha mantém o histórico dele. Auto-curativa: absorve órfão antigo sem script avulso. |

**Trigger `variacoes_bloquear_escrita_direta_estoque`** (`before update of estoque on
public.variacoes`, executa `bloquear_escrita_direta_estoque()`, D-20): bloqueia qualquer `UPDATE`
que mude `variacoes.estoque` de fato (`is distinct from`, então reenviar o mesmo valor passa)
sempre que `current_user` **não** for `estoque_rpc_executor` — role sem login criado pela migration
`20260804113000_guard_manual_product_direct_writes.sql` (incidente 2026-08-03: produto inserido
direto com `service_role`, contornando RLS e ledger). As RPCs de estoque **pertencem** a esse role;
`service_role`, `authenticated` e `anon` **não** conseguem assumi-lo, então nenhuma via da
aplicação grava saldo sem passar por uma RPC. **Exceção conhecida desde 2026-08-11:** `postgres`
voltou a ser membro do role (efeito do `grant` exigido pelo `alter owner` da migration
`20260811201026`, gravado com `grantor = supabase_admin` e por isso não revogável por `postgres`),
de modo que quem usa essa credencial — SQL do dashboard, Management API — pode `set role` e
escrever saldo direto; ver a pendência em `docs/TASKS.md`. **Uma RPC de estoque nova precisa do
`alter function … owner to estoque_rpc_executor`** ou falha com `42501` na primeira escrita real. É trigger e não
`revoke update (estoque)` porque privilégios de coluna são **cumulativos** em Postgres: como
`authenticated` já tem `UPDATE` na tabela inteira, revogar só a coluna seria inócuo. Toda mudança
de saldo passa por entrada, baixa, estorno ou **ajuste** (ADR-0110) — nunca por `UPDATE` do app.

**Kit vinculado (ADR-0151, migration `20260903002527_kit_vinculado_guards.sql`):**
`registrar_entrada` e `ajustar_estoque` recusam LOUD (`23514`) SKU que resolve para família com
`kit_multiplicador is not null` — o kit não tem saldo próprio (D-9). O trigger
`variacoes_bloquear_extra_com_kit` recusa INSERT de variação adicional numa família cuja base tem
kit vinculado ativo (D-10), e `familias_bloquear_remocao_com_kit` recusa apagar a última linha de
`familias` de uma base com kit vivo (D-14). As RPCs de leitura (`produtos_estoque_resumo`,
`variacoes_estoque_produto`, `skus_estoque_org`) excluem kits e devolvem, no produto-base, o array
`kits` com `floor(estoque_base/N)` calculado ao vivo (D-13).

---

## Fiscal (ADR-0135)

> Cadastro fiscal de empresa e produto; a emissão em si é do **Faturador do Mercado Livre** (a
> porta `DadosFiscaisCanal` empurra dados e lê prontidão, não transmite NF-e). V1 Simples Nacional
> apenas. *Migrations `20260826004934_adr135_cadastro_fiscal.sql`,
> `20260826061358_estoque_resumo_fiscal.sql`, `20260826063450_estoque_resumo_nomes_fiscal_fix.sql`
> (as duas últimas só estendem a RPC `produtos_estoque_resumo()`, já documentada em
> [Estoque](#estoque-adr-0094) acima, com os campos fiscais).* Colunas novas em `organizations`
> (`tipo_pessoa`) e `familias` (fiscal por produto) estão documentadas em cada tabela, acima; esta
> seção cobre a tabela nova.

### `empresa_fiscal`
Um registro por org (PK `org_id`, FK `organizations` `on delete cascade`). Superconjunto mínimo
portável — sobrevive a qualquer troca de emissor futura (D-3). Todo campo é **nullable no
schema**: a obrigatoriedade é do gate de ativação do módulo (edge `usuarios`), nunca do INSERT.

Grupos de colunas:
- **Identidade:** `cnpj`, `razao_social`, `nome_fantasia`, `inscricao_estadual`,
  `regime_tributario` (check `simples`/`normal` — v1 só libera `simples`, D-6).
- **Endereço fiscal:** `cep`, `logradouro`, `numero`, `complemento`, `bairro`, `municipio`,
  `municipio_ibge` (check 7 dígitos), `uf` (check `^[A-Z]{2}$`). **Não confundir com
  `configuracoes.uf_empresa`** (ADR-0112, que segue governando a alíquota interna) — a ativação do
  módulo valida LOUD que as duas UFs coincidem, nomeando as duas se divergirem.
- **Operação:** `natureza_operacao`, `cfop_dentro_uf`, `cfop_fora_uf_nao_contribuinte`,
  `cfop_fora_uf_contribuinte` (nullable — slot para PJ com IE), `cst_pis`, `cst_cofins`.
  Opcionais (portabilidade, não exigidos para ativar — ADR-0135, emenda 2026-10-15).
- **ML:** `origin_type` (check `manufacturer`/`reseller`/`imported`) — papel da empresa, exigido
  pelo payload de `fiscal_information` (é da org, não do produto).
- **Corte temporal:** `emissao_a_partir_de date` — vendas com `date_created` anterior nunca viram
  pendência fiscal nem alerta (D-8, mesmo anti-padrão de 1º-run já conhecido do projeto).
- **Auditoria:** `criado_em`, `atualizado_em`.

RLS por org: SELECT de qualquer membro; INSERT/UPDATE só admin da org (mesma variante de
`configuracoes`). `grant select, insert, update to authenticated`.

### Gates que dependem deste schema
- **Ativação do módulo** (`fiscal`, edge `usuarios`, só super-admin): `tipo_pessoa='pj'` +
  `empresa_fiscal` completa + `regime_tributario='simples'` + UF coerente com
  `configuracoes.uf_empresa` + `emissao_a_partir_de` preenchida.
- **Publicação/UPDATE** (`publish-familia-ml`/`update-familia-ml`): família sem `ncm`,
  `origem_nfe` ou `tributacao_icms` (ou regime divergente, ou `fci` ausente com origem 3/5/8) falha
  LOUD nomeando o campo, antes de qualquer escrita no ML.
- **`ingest-lote`**: coluna `NCM` na planilha — org com módulo aborta o lote se ausente/inválida
  (mesmo contrato do `ORIGEM`, ADR-0107); org sem módulo ignora a coluna.

### Limitação conhecida da v1 (D-10)
Anúncio externo/migrado **sem família** (`user_products` adotado via `anuncios_externos`) não tem
de onde herdar dado fiscal — a intenção da D-10 é essa linha aparecer em Publicados marcada "sem
cadastro fiscal — vincular a produto", nunca sumir em silêncio. O `BadgeFiscal` da UI já trata esse
caso, mas `fetchPublicados` (`src/lib/queries.ts`) descarta esses itens antes de chegarem à tela
(`if (!rep) continue` no loop de `anuncios_externos`) — comportamento pré-existente da própria
tela Publicados, não introduzido por este ADR. Resultado: hoje não há sinal fiscal na UI para esse
caso específico; fechar o `continue` é item futuro nomeado (task-14-report.md), não pendência
silenciosa.

---

## Credenciais

### `ml_credentials` — **deprecada (remoção pendente, Task 17)**
Tokens OAuth do ML por usuário; tokens no Vault. *Migration `20260527141015_ml_credentials_vault.sql`.*
**Substituída por `marketplace_connections` no E7** (ADR-0027, D-E7.4) — a tabela e as RPCs abaixo
ficam **congeladas** (não lidas nem escritas pelo código atual); o drop é diferido para a Task 17,
depois de ~1 semana estável em produção.

`user_id` (PK), `org_id` (adicionado no E7, `NOT NULL`, sem novo tráfego), `ml_user_id`,
`ml_nickname`, `scope`, `expires_at`, `access_token_secret_id`/`refresh_token_secret_id`
(FK→`vault.secrets`). SELECT pelo dono; INSERT/UPDATE/DELETE só via RPC `service_role`:
`upsert_ml_credentials`, `get_ml_tokens`, `delete_ml_credentials` — **idem, deprecadas**.

---

## Faturamento e pós-venda

### `ml_vendas`
Uma linha por pedido do ML (webhook + backfill + reconciliação).
*Migrations `20260622193345_faturamento_vendas.sql` + aditivos (ADR-0037/0038/0039/0045).*

Pedido: `order_id` (único com `user_id`), `pack_id`, `status`, `status_detail`,
`date_created`, `date_closed`. Comprador: `comprador_id/nick/nome`, `cidade`, `uf` (ADR-0039).
Valores: `total_amount`, `paid_amount`, `sale_fee_total`, `frete_vendedor`, `liquido`
(`bruto − comissão − frete real − cupom_vendedor`, não vem do MP desde o ADR-0042), `estorno`, `currency`.
**`cupom_vendedor` numeric** (*migration `20261005143525_cupom_vendedor.sql`*, ADR-0180): cupom bancado
pelo vendedor = Σ `fee_details[type=coupon_fee, fee_payer=collector]` dos pagamentos no MP — o
`/orders` do ML não o mostra. `null` = MP não lido (preservado como `estorno` por `preservarDadosMP`).
Valor da venda em toda tela = `total_amount − cupom_vendedor` (`brutoDaVenda`); `total_amount` segue
cru do ML e é o que o billing da plataforma usa (decisão do ADR-0180).
Envio: `shipping_id/status/substatus/logistic`, `tracking_number`.
Financeiro: `money_release_date`, `liberacao_notificada_em` (ADR-0040),
`sacado_em`/`sacado_por` (*migration `20260702162832_ml_vendas_saque.sql`*) — marca manual de
saque no Financeiro > Detalhe do líquido, escrita só via RPCs `security definer`
`registrar_saque_ml_vendas(uuid[])` / `desfazer_saque_ml_vendas(uuid[])`
(exigem `current_org_id()` **e `is_admin()`** desde *migration `20260812232901_financeiro_saque_e_compras.sql`*,
ADR-0117; `registrar` só marca linhas com `money_release_date` já liberado **e `status` faturável** —
pedido devolvido teve o valor estornado ao comprador, marcar saque nele quebra a conciliação com o MP).
Desde *migration `20260720013021_ml_vendas_saque_touch_atualizado_em.sql`* (ADR-0082) as duas RPCs
também bumpam `atualizado_em`, contrato exigido pelo poll incremental de `useVendas`: todo writer
que altera coluna exibida na UI de vendas precisa bumpar `atualizado_em`, senão a mudança fica
cega ao delta até o próximo fetch completo.
Classificação: `is_publiai` (match GTIN/família — ADR-0045), `tem_devolucao`. `raw jsonb`.
**Obrigação de cancelamento (ADR-0211, *migration `20261124091308_ml_vendas_cancelamento_fila.sql`*, ainda não
aplicada em 24/11):** oito colunas `cancelamento_*` — `geracao` uuid, `versao` (o `raw.last_updated` que armou),
`armado_em`, `lote` (chave do ciclo do reconciliar), `tentativas`, `tentado_em`, `desfecho`, `concluido_em`.
Pendente = `geracao` preenchida e `concluido_em` nulo. Trigger `ml_vendas_cancelamento_fila` (`before update of
raw`, só atribui em `NEW`): arma na transição para `cancelled` em `raw` e renova a geração a cada `cancelled` com
versão maior; nunca desarma; venda inédita ou acervo já cancelado não arma. Índice parcial `(org_id,
cancelamento_lote) where cancelamento_geracao is not null`. RPCs `security definer`, só `service_role`:
`reivindicar_cancelamentos(org, lote, limite, carencia)` (reabre concluída com baixa posterior e fixa o lote, teto
exato por org e ciclo, só com a rodada `reconciliar` `rodando` no mesmo `params.ate`), `cancelamento_baixas(org,
orders[])` (baixas do ledger com estorno efetivo e instante da leitura) e `registrar_cancelamentos_tratados(org,
itens)` (desfecho por geração). Nenhum outro código lê ou grava essas colunas.
Único `(user_id, order_id)`; índice `(user_id, date_closed DESC)` (lookups pontuais de workers,
service_role, sem RLS); índice `(org_id)` (*migration `20260705165131_e7_org_id_dominio.sql`*,
mesma fase E7, cobre a RLS `org_id = current_org_id()`); índice `(org_id, date_closed DESC)`
(*migration `20260808102551_ml_vendas_org_index.sql`*) — composto que serve o mesmo predicado de
RLS junto do range/ordenação de `buscarVendas`, tornando o índice `(org_id)` puro redundante
(candidato a drop futuro, sem urgência, ~40 kB). **Correção 2026-08-08:** a migration nasceu de um
diagnóstico errado ("nenhum índice em `org_id` existia") — auditoria (Opus) achou o índice
`(org_id)` já ativo desde 05/07 e a tabela com só ~4,4 MB, tamanho onde seq scan não é lento. O
índice novo não é nocivo mas não resolve a lentidão de "unidades vendidas" relatada no Publicados;
suspeito real ainda não medido: janela `preset` de `useVendas` refaz o fetch completo (paginado,
com embeds) a cada montagem da tela (comentário em `src/hooks/useVendas.ts`), e/ou a chamada ao
vivo à API do ML em `status-publicados`. Ver `docs/TASKS.md`.

**`canal` text** (default `'mercado_livre'`, migration `20260715014055_menus_multicanal.sql`, **em
produção desde 2026-07-15**): dimensão canal preparatória — coluna simples (não o enum
`canal_externo`), só para permitir o filtro por canal em `buscarVendas`/`useVendas`/
`useResumoVendas` no dia em que houver um 2º canal de vendas real. Hoje **não entra no `select`**
de `buscarVendas` (follow-up deliberado, não bloqueante — ver TASKS.md); as camadas acima mapeiam
`canal: 'mercado_livre'` por fallback fixo — zero número muda.

**`kit_item_id` text** (nullable, *migration `20260906140450_kits_virtuais_schema.sql`*, ADR-0154
D-10): item_id do **Kit Virtual** que originou o pedido, lido de `bundle.parent_item`. O ML emite
**uma order por componente** (ligadas por `pack_id`) e o id do kit **nunca** aparece em
`order_items[]` — por isso `mapearPedidoParaVenda` casa a venda pelo item do componente e a baixa
de estoque não precisa de código novo. A coluna só marca a linha com um badge "Kit" na tela: as
orders **não** são agrupadas e nenhum cálculo financeiro a usa (os preços rateados dos componentes
já somam o preço do kit). **Sem backfill** — `bundle.parent_item` não está nos `raw` já gravados.

**Dossiê do SKU (ADR-0172 Fatia 2a,** *migration `20260927045118_vendas_sku_dossie.sql`,
**ainda não em produção — sem `db push` nesta fatia):** três índices que servem a RPC
`vendas_sku_dossie_ids` — `ml_vendas_itens_org_codigo_idx (org_id, codigo)`,
`ml_vendas_org_pack_idx (org_id, pack_id) where pack_id is not null` e
`ml_vendas_org_shipping_idx (org_id, shipping_id) where shipping_id is not null`. Medição de carga
(T10) contra produção mostrou que o `EXPLAIN` do `OR` de 3 `IN` (id próprio / pack / shipping) **não
usa** os dois índices parciais: o planner resolve pelo `Index Scan` já existente em `(org_id)` e
aplica o `OR` como `Filter` via subplans hasheados, varrendo todas as vendas da org. No SKU de maior
volume medido (Avil, 648 itens, 708 ids após expansão de pack) isso ainda foi rápido (~13 ms,
tabela pequena o bastante); o remédio documentado — trocar o `OR` por `UNION` das três consultas —
fica registrado como melhoria futura, não bloqueante nesta fatia (ver `progress.md` da Fatia 2a).

### `ml_vendas_itens`
Itens de um pedido. *Mesma migration + `20260623104822` + `20260627095025` (unique).*
`venda_id` (FK→ml_vendas, cascade), `ml_item_id`, `variation_id`, `titulo`, `codigo`, `cor`,
`ean`, `quantity`, `unit_price`, `sale_fee`, `is_publiai`, `cupom_vendedor` (numeric not null default
0, ADR-0180 — fatia do cupom do vendedor da order; valor do item = `unit_price × quantity −
cupom_vendedor`, via `valorDoItem`, e é a base do imposto).
`sale_fee` é a tarifa do ML **por unidade**; a comissão do pedido (`ml_vendas.sale_fee_total`)
é `Σ(sale_fee × quantity)` — sem `× quantity` o líquido de pedidos com qtd>1 fica inflado.

### `venda_item_custo`
Custo do produto **congelado no instante da venda**. *Migration `20260807210100_venda_item_custo.sql`
(ADR-0109); backfill em `20260807211252_backfill_venda_item_custo.sql`.*
`venda_id` (FK→ml_vendas, cascade), `ml_item_id`, `variation_id`, `codigo`, `custo_unitario`,
`congelado_em`, `fonte` (`sync` | `backfill`).

Tabela **satélite** e não uma coluna em `ml_vendas_itens` porque `upsertVenda` apaga e reinsere
todos os itens a cada sync do pedido (pago → enviado → entregue) — uma coluna seria descongelada a
cada notificação. Aqui o `DELETE` dos itens não alcança.

Unicidade `(venda_id, ml_item_id, variation_id)` com **`nulls not distinct`**: item sem variação é
o caso comum, e no Postgres `NULL` não colide com `NULL` num índice único. Índice de expressão
(`COALESCE`) não serve — o `ON CONFLICT` do supabase-js só infere arbiter por lista de colunas.

**Insert-once:** gravação com `ignoreDuplicates` (ON CONFLICT DO NOTHING) + trigger
`venda_item_custo_bloquear_update`, que faz qualquer `UPDATE` de `custo_unitario` **falhar**.
Corrigir um custo congelado exige `alter table ... disable trigger` explícito. `DELETE` segue
livre (o cascade da venda depende dele).

`fonte = 'backfill'` marca o que foi reconstruído pelo lote vigente na data da venda —
aproximação, não captura ao vivo.

### `ml_devolucoes`
Claims/devoluções. *Migration `20260622193401_faturamento_devolucoes.sql` (ADR-0037).*
`claim_id` (único com user), `order_id`, `stage`, `status`, `type`, `reason_id/texto`,
`valor_em_jogo`, `return_status`, `return_status_money`, `acoes_pendentes jsonb`,
`aberto_em`, `fechado_em`, `raw jsonb`.
`fechado_em` (*migration `20260806151323_devolucoes_fechado_em.sql`, ADR-0106*) é
`claim.resolution.date_created` — quando o ML resolveu o claim, que é o **mesmo instante** do
estorno no MP. É a data pela qual o Dashboard põe a devolução no período; `aberto_em` (quando o
comprador reclamou) podia cair em outro mês. Null enquanto o claim está aberto; a migration
backfilla o histórico a partir do `raw`.
`valor_em_jogo` sempre vem `null` — a API de claims do ML (`/post-purchase/v1/claims`) não traz
nenhum campo monetário. O valor exibido na UI (aba Devoluções, Dashboard) é `ml_vendas.estorno`
(reembolso já confirmado via Mercado Pago, ADR-0038), lido no client por `buscarDevolucoes`
(`src/lib/devolucoes.ts`), não a coluna `valor_em_jogo`.

**Colunas de pós-venda (ADR-0192, migration `20261028154949_posvenda_ml.sql`)** — detalhe lido do
ML para a UI e para o enriquecimento:
- `return_id bigint` — id da devolução em `v2/claims/{id}/returns`.
- `detalhe jsonb` — `{title, description, problem, due_date, action_responsible}` do `detail` do claim.
- `prazo timestamptz` — prazo da próxima ação.
- `vez_de text` — de quem é a vez (`vendedor`/`comprador`/`ml`; check `ml_devolucoes_vez_de_check`).
- `revisao_pendente boolean` (default `false`) e `revisao_status text` — estado da revisão em
  `v1/returns/{id}/reviews` (`revisao_status` = `pending` se algum pedido estiver `pending`; senão o último `seller_status` lido). O estado de revisão
  **não** vive no claim, por isso o card "Revisar" depende destas colunas.
- `afeta_reputacao text`, `rastreio text`, `pedidos_devolucao jsonb` (order_ids da devolução, para carrinho).
- `enriquecido_em timestamptz` — `null` = falta enriquecer (etapa `enriquecer` do reconciliar).
- `lido_em timestamptz` — **versão do snapshot**: a RPC `upsert_ml_devolucao` só sobrescreve se o
  `lido_em` novo for `>=` o gravado (webhook e reconciliar correm em paralelo). Leitura que falha
  não apaga coluna já preenchida.

### `ml_perguntas`
Perguntas de compradores. *Migration `20260622193354_faturamento_perguntas.sql` (ADR-0037).*
`question_id` (único com user), `item_id`, `item_titulo`, `texto`, `criada_em`,
`comprador_id`, `status` (`unanswered`/`answered`/`banned`), `resposta`, `respondida_em`,
`raw jsonb`.
**`dispensada_em timestamptz`** (emenda 24/11/2026 ao ADR-0037, migration `20261124190139_dispensar_perguntas_e_nao_lidas.sql`): dispensada pela org;
sai de Pendentes e do badge. Local, escrita só por `dispensar_perguntas(bigint[])`; o upsert do worker não a envia.

### `ml_webhook_eventos`
Dedup de webhooks. *Mesma migration de vendas (ADR-0037).*
`topic`, `resource`, `recebido_em`, `processado_em`, `erro`. Único `(topic, resource)`.
Índice `(user_id, recebido_em)` para o throttle por vendedor do `ml-webhook` (janela de 60s, INT-018/033).
Para `messages`, o resource é o mesmo para toda a conversa — `sync-mensagem` **apaga** a linha ao
processar (reabre o dedup para a próxima mensagem) em vez de só marcar `processado_em`, plan 035.

### `ml_mensagens`
Mensagens pós-venda comprador↔vendedor. *Migration `20260711120000_faturamento_mensagens.sql`
(ADR-0067).* `pack_id`, `order_id`, `message_id` (**único com `user_id`**, alvo do upsert
idempotente), `direcao` (`recebida`/`enviada`), `texto`, `item_titulo`, `data_ml`, `lida`,
`atualizado_em`, `raw jsonb`. Grants: só `select` para `authenticated` (RLS por `org_id = current_org_id()`
desde a emenda de 2026-10-20 ao ADR-0067 — antes era por `user_id` e escondia as conversas dos membros
que não são donos da conexão ML);
`anon` sem nenhum privilégio (a migration original dava `grant all` por engano — revogado no
plan 037, mesmo precedente de `ml_perguntas`). Escrita real só pelo worker (`service_role`,
bypassa RLS).

**`lida_ml_em timestamptz`** (ADR-0192, migration `20261028154949_posvenda_ml.sql`) — recibo de
leitura **no ML**. Monotônico: só sai de `null`, gravado por `coalesce(lida_ml_em, $1)` e nunca pelo
upsert de `raw`. Backfill inicial de `raw->'message_date'->>'read'`. **Distinto de `lida`**, que
continua sendo "dispensada/tratada localmente" (badge do menu, Dispensar). O contador "não lidas"
da aba exige `lida_ml_em` nulo **e** `lida = false` (emenda 24/11/2026 ao ADR-0067); "sem responder" usa `lida`.

### `ml_conversas`
Estado da conversa pós-venda **por pack**, como o ML informa em `conversation_status` (emenda 2026-11-23
ao ADR-0067, migration `20261123231030_mensagens_conversas.sql`). Colunas: `org_id` (FK `organizations`,
cascade), `pack_id`, `status` (`active`/`blocked`), `observado_em` (instante em que **começou** a
requisição ao ML que observou o estado). PK `(org_id, pack_id)`. RLS: `select` por
`org_id = current_org_id()`; `revoke all` de `anon, authenticated` + `grant select` a `authenticated`; sem
policy de escrita. Escrita só por `registrar_estado_conversa(p_org_id, p_pack_id, p_status, p_observado_em)`
(`security definer`, execute só para `service_role`): upsert que só sobrescreve quando `observado_em` é
mais recente que o gravado (sync atrasado não desfaz bloqueio confirmado). Gravada pelos syncs de pack
quando o ML informa o estado e pelo POST real do envio recusado com `blocked_by_cancelled_order`. Só
exibição: o envio não consulta a tabela. Conversa **encerrada** ⇔
`order_status = 'cancelled'` na mensagem mais recente do pack e `status` distinto de `'active'` (sem
linha = não observado, conta como encerrada); pedido não cancelado ignora a tabela.

### `ml_posvenda_acoes`
Auditoria e trava das escritas de pós-venda no ML (revisar devolução, responder reclamação,
mensagem). *Migration `20261028154949_posvenda_ml.sql` (ADR-0192).* Uma linha por tentativa.
Colunas: `id`, `org_id` (FK `organizations`, cascade), `user_id` (quem clicou — **sem FK de
propósito**: excluir usuário não pode apagar tentativa em aberto, o que soltaria a trava),
`operacao_id` (idempotência de clique), `claim_id`, `return_id`, `recurso`, `acao`, `payload`,
`payload_hash`, `antes` (snapshot relido antes do POST), `estado`, `post_em` (gravado **antes** do
fetch), `http_status` (null se não houve resposta), `resposta_ml`, `sync_pendente`, `erro`,
`criado_em`, `atualizado_em`.
- **Estados** (check): `reservada`, `enviada`, `confirmada`, `recusada`, `desconhecido`,
  `inconclusiva`, `cancelada`. Em aberto = `reservada|enviada|desconhecido` (travam o recurso).
- **Índices únicos:** `ml_posvenda_acoes_operacao_uniq (org_id, operacao_id)` e o parcial
  `ml_posvenda_acoes_trava_uniq (org_id, recurso) where estado in ('reservada','enviada','desconhecido')`
  — no máximo uma tentativa em aberto por `recurso`. Mais `ml_posvenda_acoes_claim_idx (org_id, claim_id, criado_em desc)`.
- **Alvo (emenda 07/11, migration `20261107163534_posvenda_acoes_pack.sql`):** `claim_id` aceita null e
  `pack_id text` é nova; o check `ml_posvenda_acoes_alvo_check` exige exatamente um dos dois. Tentativa de
  mensagem por pack usa `pack_id` e `recurso = mensagem:{pack_id}`.
- **RLS/grants:** RLS ligada; policy `select` por `org_id = current_org_id()`; `revoke all` de
  `anon, authenticated` e `grant select` só para `authenticated` (default privileges dão TRUNCATE,
  que RLS não cobre). Escrita só por `service_role` (edges).

---

## Promoções (ADR-0170)

Central de Promoções do ML, só leitura. *Migration `20260924184220_central_promocoes.sql`.*

### `ml_promocoes`
Uma linha por promoção da conta ML. `org_id` + `promocao_id` (PK composta), `tipo`, `nome`,
`status`, `inicio`, `fim`, `prazo_adesao`, `beneficios jsonb`, `bruto jsonb` (payload cru do ML,
default `{}`), `contagem jsonb`, `erro`, `sincronizado_em`, `itens_sincronizados_em`,
`rodada_em_curso` — reserva da leitura em curso (janela de 30 min; `null` = nenhuma leitura em
andamento), conferida pelo worker antes de cada lote e na conclusão. Promoção que a lista da conta
omite e foi achada pela visão por anúncio leva `bruto.descoberta = 'item'` (emenda 2026-11-22 do
ADR-0170, sem migration): a etapa de lista não a encerra; quem encerra é a etapa de descoberta.

### `promocao_sugestoes_dispensadas`

*Migration `20261104010745_sugestoes_promocao.sql` (ADR-0194).* Sugestão dispensada por 30 dias: `org_id`, `chave` (`p:<codigo_pai>` ou `a:<ml_item_id>`), `dispensado_por`, `dispensado_em`, `expira_em`. PK `(org_id, chave)`. RLS de leitura por org; escrita só pela edge `operacoes-massa`. A mesma migration cria `ml_promocao_itens.anuncio_criado_em`, `operacoes_massa.sugestao` (marcação de origem) e a RPC `sugestoes_promocao_sinais()` (uma linha por anúncio: unidades e visitas de 30 dias, produto, estoque, data).

### `ml_promocao_itens`
Um anúncio candidato/participante dentro de uma promoção. `org_id` + `promocao_id` + `ml_item_id`
(PK composta, FK composta para `ml_promocoes`, cascade). `status`, `preco_original`,
`preco_promo`, `preco_min`, `preco_max`, `preco_sugerido`, `preco_avaliado`, `ml_pct` (percentual
bancado pelo ML), `vendedor_pct`, `estoque_min`, `estoque_max`, `titulo`, `thumbnail`,
`permalink`, `listing_type_id`, `projecao jsonb` (margem líquida projetada por cor, default
`[]`), `pior_semaforo` (`verde|amarelo|vermelho|indisponivel`), `sincronizado_em`. Índice
`(org_id, promocao_id, pior_semaforo)`. `anuncio_normal_id` (migration
`20261005113104_promocao_itens_anuncio_normal`, ADR-0174 emenda 2026-10-05): preenchido na linha do
catálogo quando o par normal/catálogo do mesmo User Product está na campanha — a linha do normal não
é gravada e `titulo`/`thumbnail`/`permalink` vêm do normal.

### `ml_promocoes_sync`
Estado de sincronização por organização. `org_id` (PK, FK organizations, cascade), `estado`
(`sincronizando|ok|sem_acesso|sem_promocoes|erro`), `iniciado_em`, `ultimo_ok_em`,
`ultimo_erro_em`, `erro`.

RLS nas três: `select` por `org_id = current_org_id()`; `anon` sem privilégio nenhum;
`authenticated` só `SELECT` (`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`REFERENCES`/`TRIGGER`
revogados) — escrita só por `service_role` (worker `sincronizar-promocoes`).

## Operações em massa (ADR-0174) — código pronto, deploy pendente

Motor de operações em massa; primeira operação: aderir/sair de promoção `DEAL`/`SMART`.
*Migration `20260928013318_operacoes_massa.sql` (em produção desde 2026-09-28).* Emenda
2026-10-04 (pausar/reativar): migration `20261004165122_operacoes_massa_status.sql` — em produção
desde 2026-10-04 (aplicada via `db push`).

### `operacoes_massa`
Uma linha por operação. `id` (PK), `org_id`, `acao` (`aderir|sair|pausar|reativar`), `promocao_id`
(nullable), `promocao_tipo` (`DEAL|SMART`, nullable), `promocao_nome`; check de coerência
`operacoes_massa_acao_promocao_check`: `aderir|sair` exigem promoção, `pausar|reativar` exigem
`promocao_id` e `promocao_tipo` nulos, `origem_id` (FK para `operacoes_massa`, `set
null` — a operação original quando esta é um Reverter), `status` (`executando|concluida`),
`criado_por`, `criado_em`, `concluido_em`. Índice `(org_id, criado_em desc)`.

### `operacoes_massa_itens`
Um anúncio dentro de uma operação, com resultado próprio. PK composta
`(operacao_id, ml_item_id)`. `org_id`, `promocao_id`, `titulo`, `preco` (DEAL: `deal_price`
pedido; SMART: preço da oferta, informativo), `semaforo` (`verde|amarelo|vermelho|indisponivel`,
`null` no `sair` — sair nunca cria prejuízo), `confirmado_risco`, `offer_id` (SMART: `OFFER-...`
devolvido pelo POST, guardado para auditoria — a saída usa o `offer_id` que a leitura fresca da
visão da campanha devolve no participante, não esta coluna), `status`
(`pendente|enviando|aplicado|ja_estava|mudou|bloqueado|erro|saida_solicitada`), `mensagem`,
`conferencias`, `proxima_conferencia`, `saida_pedida_em` (relógio das 24h da conferência de
saída), `atualizado_em`. Índice `(org_id)`. Índice único de anti-duplicidade
`(org_id, promocao_id, ml_item_id) where status in ('pendente','enviando','saida_solicitada')` —
o mesmo anúncio não fica em andamento em duas operações da mesma promoção. `promocao_id` é
nullable (pausar/reativar); como NULL não colide nesse índice, as operações sem promoção têm o
próprio índice único parcial `operacoes_massa_itens_status_unico`
`(org_id, ml_item_id) where promocao_id is null and status in ('pendente','enviando','conferindo')`
(`conferindo` desde o reajuste, ADR-0178).
Em pausar/reativar `saida_pedida_em` = "escrita pedida ao ML em" e `conferencias` = tentativas
retentáveis; `semaforo` é `null`.

### `operacoes_massa_reivindicar(p_org, p_operacao, p_ml_item)` — RPC
Claim atômico do item antes de escrever no ML (idempotência do QStash): `pendente`, ou `enviando`
parado há mais de 2 min (worker morreu no meio), vira `enviando`; sem linha devolvida = outro
worker já pegou. `revoke all from public, anon, authenticated`; `grant execute to service_role`.

RLS nas duas tabelas: `select` por `org_id = current_org_id()`; escrita só por `service_role`
(edge `operacoes-massa`, que é a única escritora).

### Reajuste de preço em massa (ADR-0178) — em produção desde 2026-10-04 (`db push` aplicado)

*Migrations `20261004200804_reajuste_preco_schema.sql` e `20261004202356_reajuste_preco_rpcs.sql`.*

- `operacoes_massa`: `acao` aceita `reajustar` (sem `promocao_id`/`promocao_tipo`, como pausar/reativar); `status` ganha `rascunho` (preview gravado, sem efeito até confirmar); nova coluna `expira_em`.
- `operacoes_massa_itens`: `status` ganha `rascunho` e `conferindo` (resultado desconhecido do ML; mantém a reserva). Colunas novas: `preco_anterior`, `etapa` (`escrita_pedida|ml_confirmado`), `confirmado_sem_dado`, `incluido` (default true), `avaliacao` jsonb, `estado_anterior` jsonb, `variacoes_ml` jsonb, `variacao_ids` uuid[], `codigo_pai`. `operacoes_massa_itens_status_unico` passa a cobrir `conferindo`; índice `operacoes_massa_itens_reajuste_ativo (org_id, codigo_pai)` (parcial, em andamento).
- RPCs (todas `service_role` only; identidade de serialização `(org_id, codigo_pai)`, locks produto → MLB): `reajuste_codigo_pai(p_org, p_ml_item)`, `reajuste_ativo_produto(p_org, p_codigo_pai)`, `reajuste_trava_produto`, `reajuste_reivindicar(p_org, p_operacao, p_ml_item)` (item com `etapa` = retomada: trava pelo `codigo_pai` gravado no item e nunca recusa por "não encontrado" — o vínculo pode ter sido removido depois da escrita no ML), `reajuste_variacoes_do_mlb(p_org, p_codigo_pai, p_ml_item, p_ml_variation_ids)`, `reajuste_confirmar(p_org, p_operacao, p_confirmacoes)`, `reajuste_persistir(p_org, p_operacao, p_ml_item, numeric, jsonb)`, `familia_reservar_publicacao(p_org, p_familia_ids, p_operacao)`, `familia_reservar_migracao_pxv(p_org, p_codigo_pai, p_campos)`. `operacoes_massa_reivindicar` foi substituída (`aderir` ganha lock do MLB e a barreira do reajuste).
- Efeito em `variacoes`: confirmado no ML → `preco_publicacao` = novo, `preco_editado_pelo_operador = true`, `preco_publicado_ml` = confirmado.

#### Passos, posse e atacado por família (ADR-0196, Fatia 1) — aplicadas em 2026-11-07

*Migrations `20261107001726_reajuste_passos.sql`, `20261107014545_reajuste_persistir_mensagem.sql`, `20261107020152_reajuste_passo_tentativas.sql` e `20261107021935_reajuste_atacado_familia.sql`.*

- `operacoes_massa_itens`: `passos` jsonb (estado de cada escrita), `lease_token` uuid e `lease_ate` timestamptz (posse de 2 min, renovada a cada transição; sem o token nada grava), `avaliacoes` jsonb.
- `operacoes_massa`: `atacado_familias` jsonb, `[{familia_id, novo, esperado, status: pendente|aplicado|nao_aplicado, motivo}]`. Entrada `pendente` de operação confirmada reserva o produto até `reajuste_atacado_concluir`.
- RPCs novas (`service_role` only): `reajuste_passo_marcar` (transição de passo; `false` = sem posse; conta `tentativas`; `p_recusada` conta `recusas_volta`), `reajuste_item_gravar` (grava só as chaves enviadas), `reajuste_atacado_dona(p_org, p_codigo_pai)`, `reajuste_mlbs_familia(p_org, p_familia)`, `reajuste_atacado_concluir(p_org, p_operacao)` (compare-and-set de `familias.atacado` em todas as linhas do `codigo_pai`; devolve `{pendentes, atacado_familias}`).
- RPCs substituídas: `reajuste_reivindicar` (devolve `ok:<token>`), `operacoes_massa_reivindicar`, `reajuste_confirmar` (família inteira ou nada), `reajuste_ativo_produto` (considera a edição de atacado pendente), `reajuste_persistir` (ganha `p_token` e `p_mensagem`; devolve `sem_posse`).

## Tráfego e oferta (ADR-0172, Fatia 2b)

Visitas por dia e preço de oferta observado por MLB, coletados pelo worker `coletar-trafego-ml`
(só GET no ML). *Migration `20260927084615_vendas_sku_trafego.sql` (ainda não em produção).* O dia
é o rótulo literal `results[].date[:10]` da API de visitas, em calendário BRT (spike 052).

### `ml_item_visitas_dia`
Uma linha por MLB por dia. `org_id` + `ml_item_id` + `dia` (PK). `visitas` (integer ≥ 0; `null`
só em `falha`), `estado` (`ok|pendente|falha`; `ok` exige `visitas`), `coletado_em`, `rodada`
(rodada de `ml_trafego_sync` que gravou a linha). Dentro de uma resposta 200, dia sem ponto = 0
visitas `ok` (a API omite dias com zero). Dia com menos de 48 h fica `pendente` com o parcial.
Índice `(org_id, dia)` (último dia `ok` e retenção).

### `ml_item_preco_dia`
Uma foto de preço por MLB por dia (a 1ª observação do dia fica). `org_id` + `ml_item_id` + `dia`
(PK), `preco` (`sale_price.amount`, preço "por"), `preco_regular` (preço "de" quando há
promoção, senão `null`), `moeda`, `observado_em`, `origem` (`sale_price`). Só daqui para frente.

### `ml_trafego_sync`
Estado da coleta por organização. `org_id` (PK), `estado` (`sincronizando|ok|sem_acesso|erro`),
`rodada` (identidade da cadeia dona), `posse_ate` (posse de 10 min, renovada a cada lote),
`iniciado_em`, `ultimo_ok_em`, `ultimo_erro_em`, `erro`, `cursor` (último MLB processado),
`carga_inicial_concluida_em` (`null` = carga de 150 dias ainda não terminou).

### `ml_trafego_item`
Status do anúncio por MLB (multiget `/items?attributes=id,status`). `org_id` + `ml_item_id` (PK),
`status`, `status_desde` (só muda quando o status muda), `ultimo_ok_em` (última coleta de visitas
`ok`; MLB sem ela recebe a janela de 150 dias). `closed` há mais de 30 dias sai do inventário. Identificação (migration `20261003232750_vitrine_identificacao`, ADR-0176): `titulo`, `permalink` e `variacao` (COLOR · SIZE; nulos; Legacy com `variations` fica nula), vindos do multiget `/items/bulk`.

### `ml_ads_conta_dia` (ADR-0179)
Série diária do **anunciante** (total da conta, inclusive o gasto fora dos grupos listados). PK `(org_id, dia)`,
gravada só por `gravar_ads_conta_dias`; `ml_ads_sync.conta_cobertura_desde` marca o início da cobertura. RLS `select`
por `org_id = current_org_id()`. *Migration `20261005013741_ads_painel.sql`, em produção desde 2026-10-05.*
Leitura: `ads_painel(p_inicio, p_fim)` (≤ 90 dias; sync, conta e grupos com membros; `authenticated`, org do chamador)
e `ads_resumo_periodo(p_inicio, p_fim)` (≤ 366 dias; `custo_conta`, `dias_conta`, `custo_grupos_com_membro`, usado
pelo aviso do dossiê). `limpar_ads_retencao` também limpa a série da conta.

RLS nas quatro: `select` por `org_id = current_org_id()`; `anon` sem privilégio; `authenticated`
só `SELECT`. Escrita só por `service_role`, pelas RPCs abaixo (todas `security definer`,
`search_path=''`, revogadas de `public`/`anon`/`authenticated`, concedidas a `service_role`):

| RPC | Função |
|---|---|
| `reservar_trafego_posse(p_org)` | Toma a posse (1 linha `{rodada, cursor}`) ou devolve 0 linhas se outra cadeia está viva. Retoma o cursor se a carga inicial não terminou. |
| `avancar_trafego_cursor(p_org, p_rodada, p_cursor_atual, p_cursor_novo)` | CAS do cursor + renovação da posse. `false` = rodada obsoleta. |
| `gravar_visitas_dia(p_org, p_rodada, p_pontos)` | Upsert das visitas. Rodada mais antiga nunca sobrescreve; `ok` só é trocado por outro `ok`. |
| `gravar_preco_dia(p_org, p_pontos)` | Insere o preço do dia; já existindo, mantém a 1ª observação. |
| `gravar_trafego_item(p_org, p_itens)` | Upsert do status (v2: aceita também `titulo`/`permalink`/`variacao`, com `coalesce` — nulo nunca apaga); `status_desde` só muda com o status; `ultimo_ok_em` só avança. |
| `concluir_trafego_rodada(p_org, p_rodada, p_estado, p_erro, p_carga_concluida)` | Fecha a rodada (só a dona) e solta a posse; marca a carga inicial concluída. `false` = obsoleta. |

Retenção de 13 meses em `ml_item_visitas_dia` e `ml_item_preco_dia` (limpeza diária do worker).

## Ads por grupo (ADR-0172, Fatia 2c)

Gasto e resultado do Product Ads por **grupo de anúncios** (`ad_group_id`), coletados pelo worker
`coletar-ads-ml` (só GET no ML, spike 053). *Migration `20260927124602_vendas_sku_ads.sql` (ainda não em
produção).* A unidade é o grupo: toda soma é por grupo, nunca por MLB (o ML não separa o gasto por cor).
O dia é a data literal do ML (BRT).

### `ml_ads_sync`
Estado da coleta por organização. `org_id` (PK), `advertiser_id`, `estado`
(`sincronizando|ok|sem_permissao|sem_advertiser|sem_acesso|erro`), `erro`, `rodada`, `posse_ate` (posse
de 10 min, renovada a cada lote), `iniciado_em`, `cursor` (último `ad_group_id` gravado),
`ultimo_ok_em`, `ultimo_erro_em`, `carga_inicial_ok` (carga de 90 dias concluída), `cobertura_desde`
(1º dia coberto por coleta `ok`), `custo_resumo` e `custo_listado`. Os dois são **sempre os últimos 90
dias** (Ruling 2c-9: na diária, uma busca extra ao `ad_groups/search` de 90 dias — só na mensagem que
fecha a rodada — mede esse custo além da janela de 15 dias que decide o que reler; na carga inicial a
busca principal já é de 90 dias). `custo_resumo` é `metrics_summary.cost`; `custo_listado` é a Σ cost dos
grupos listados nos mesmos 90 dias, já sem os grupos que deram 404 na releitura e sem os que ficaram sem
nenhum MLB conhecido (`/ads` vazio e nenhum vínculo gravado — Rulings 2c-7/2c-8). `custo_resumo >
custo_listado` = gasto fora dos grupos listados.

### `ml_ads_grupo`
Um grupo de anúncios. `org_id` + `ad_group_id` (PK), `tipo` (`ITEM|FAMILY|CATALOG`), `external_id`
(ITEM: MLB; FAMILY: `family_id`; CATALOG: `parent_id`), `campaign_id` (0 = fora de campanha hoje),
`status`, `atualizado_em`.

### `ml_ads_grupo_item`
Vínculo **atual** grupo → MLB. `org_id` + `ad_group_id` + `ml_item_id` (PK), `visto_em`. FK para
`ml_ads_grupo` (cascade). Índice `(org_id, ml_item_id)` para o dossiê achar os grupos do alvo. Lista
vazia do ML não apaga o vínculo; o worker também não o encolhe (lê `/ads` sempre na janela de 90 dias).

### `ml_ads_grupo_dia`
Série diária por grupo. `org_id` + `ad_group_id` + `dia` (PK), `cost`, `clicks`, `prints`,
`direct_amount`, `indirect_amount`, `total_amount`, `direct_units`, `units` (todos ≥ 0) e `coletado_em`
(define se a atribuição do dia já fechou: `coletado_em − dia ≥ 15`). Todo grupo com gasto na janela tem a
série densa; dentro da cobertura, dia sem linha vale 0. Índice `(org_id, dia)`.

RLS nas quatro: `select` por `org_id = current_org_id()`; `anon` sem privilégio; `authenticated` só
`SELECT`. Escrita só por `service_role`, pelas RPCs abaixo (`security definer`, `search_path=''`,
revogadas de `public`/`anon`/`authenticated`):

| RPC | Função |
|---|---|
| `reservar_ads_posse(p_org)` | Toma a posse (1 linha `{rodada, cursor}`) ou 0 linhas se outra cadeia está viva. Retoma o cursor só enquanto a carga inicial não terminou. |
| `avancar_ads_cursor(p_org, p_rodada, p_cursor_atual, p_cursor_novo)` | CAS do cursor + renovação da posse. `false` = rodada obsoleta. |
| `gravar_ads_lote(p_org, p_rodada, p_coletado_em, p_grupos)` | Upsert de grupo, vínculo e dias; o mais recente vence por `coletado_em`. `itens` não vazio substitui o vínculo; `null`/`[]` mantém. Grupo fora do lote não é tocado. |
| `concluir_ads_rodada(p_org, p_rodada, p_estado, p_erro, p_carga_concluida, p_advertiser_id, p_cobertura_desde, p_custo_resumo, p_custo_listado)` | Fecha a rodada (só a dona) e solta a posse. `ok` grava `ultimo_ok_em` e os custos da janela; a carga concluída define `cobertura_desde` e zera o cursor. |
| `limpar_ads_retencao(p_corte)` | Retenção de 13 meses; grupo sem dia retido sai com o vínculo; a cobertura avança junto. |
| `vendas_sku_codigos_mlbs(p_mlbs)` | Leitura do dossiê (`authenticated`, org do chamador): códigos de MLBs arbitrários (membros de um grupo), pela mesma UNION de `vendas_sku_mlbs`. MLB sem código fica fora do objeto e impede a exclusividade do grupo. |

## Fan-out por org dos workers agendados (ADR-0173)

**Status: deployado e ATIVO em produção desde 2026-09-28**, com as 3 flags
(`FANOUT_BACKFILL`/`FANOUT_PULSE`/`FANOUT_RECONCILIAR`) ligadas e a recuperação histórica do
backfill já feita — ADR `Aceito` em 30/09, após validação em produção (números da ativação em
[ADR-0173 → Implantação](../decisions/0173-fanout-por-org-workers-agendados-cpu.md#implantação-2026-09-28)).
Protocolo compartilhado por `pulse-coletar`, `backfill-faturamento` e `reconciliar-faturamento`
para processar uma organização por mensagem QStash, em lotes retomáveis, evitando o `CPU Time
exceeded` (HTTP 546) de processar todas as orgs numa única requisição. Runbook de
ativação/rollback em
[edge-functions.md](edge-functions.md#fan-out-por-org-adr-0173-protocolo-ativação-e-rollback).
*Migration `20260927205804_worker_rodadas.sql`, aplicada em produção em 28/09.*

### `worker_rodadas`
Fonte da verdade de UMA rodada por `(job, org_id)` (PK). `job` (`pulse-completo` | `pulse-quente` |
`backfill` | `backfill-recuperacao` | `reconciliar`), `ciclo` (texto ordenável: dia BRT para os jobs
diários, hora UTC para o reconciliar e o tier quente, `desde_ate` da janela do body para a
recuperação histórica do backfill), `estado` (`rodando|ok|parcial|sem_acesso`), `params` (jsonb —
janela/tier **gravados na abertura do ciclo**, a mensagem nunca carrega o cursor), `cursor` (texto
`etapa|pos`; `null` = início), `acumulado` (jsonb, contadores por etapa), `lease_id` +
`lease_ate` (posse curta de 150s com identidade própria — cada execução toma a posse, faz o CAS do
cursor com ela e a solta ao fim; posse ocupada → HTTP 500, o QStash repete), `notificar_pendente`
(notificação do Pulse sobrevive à virada de ciclo até ser entregue), `iniciado_em`, `ultimo_ok_em`,
`ultimo_erro_em`, `erro`. RLS: `select` por `org_id = current_org_id()`; escrita só `service_role`,
pelas RPCs abaixo (`security definer`, `search_path=''`, revogadas de `public`/`anon`/`authenticated`):

| RPC | Função |
|---|---|
| `abrir_execucao(p_job, p_org, p_ciclo, p_params)` | Toma a posse. `executar` (nova ou retomada), `ocupada` (posse viva de outra execução), `obsoleta` (ciclo da mensagem é mais antigo que o da linha), `concluida` (ciclo já fechado, sem notificação pendente) ou `notificar_anterior` (entrega primeiro a notificação do ciclo anterior antes de abrir o novo). |
| `avancar_execucao(p_job, p_org, p_lease, p_cursor_novo, p_acumulado)` | CAS do cursor com a posse. `false` = posse vencida (o retry refaz o mesmo lote, nunca repete um já avançado). |
| `concluir_execucao(p_job, p_org, p_lease, p_estado, p_erro, p_acumulado, p_notificar)` | Fecha o ciclo (`ok|parcial|sem_acesso`). Com `p_notificar`, a posse é **mantida** até `marcar_notificado` — ninguém mais processa aquela (job, org) até a notificação sair. |
| `liberar_execucao(p_job, p_org, p_lease, p_erro)` | Solta a posse sem fechar o ciclo (fim de lote normal, ou erro). |
| `marcar_notificado(p_job, p_org, p_lease)` | Confirma a entrega (in-app já gravado) e solta a posse. |
| `registrar_pendencias_pedido(p_org, p_ok, p_inicio, p_falhas, p_erro)` | Grava/atualiza pendências de pedido da org (ver `worker_pendencias`); `p_inicio` é o instante em que a tentativa **começou** — um sucesso só apaga falha registrada **antes** disso, então uma falha concorrente registrada durante a tentativa não é apagada por engano. Na 5ª falha marca `descartado_em` (não some da tabela). Só o `reconciliar` passa `p_ok`; o `backfill` só registra falhas. |
| `registrar_falha_coleta_pulse(p_org, p_produto)` | Incrementa `pulse_produtos.coleta_falhas_seguidas` e grava `coleta_tentativa_em`, no máximo 1x/hora por produto. |

### `worker_pendencias`
Pedido cujo upsert falhou, por **organização** (PK `org_id, order_id`) — compartilhada pelo
`backfill`, pela recuperação histórica e pelo `reconciliar`. `tentativas` (≥1), `ultimo_erro`,
`criado_em`, `atualizado_em`, `descartado_em` (`null` = ativa; preenchido na 5ª tentativa, mas a
linha **continua na tabela** — limpar a coluna reenfileira). Só o `reconciliar-faturamento` lê e
apaga pendências (escopo completo, com `tratarPedidoCancelado`, serializado por org pela posse); o
`backfill` só registra falhas novas (`p_ok=[]`). Índice parcial `(org_id, order_id) WHERE
descartado_em IS NULL` (leitura das ativas). RLS: `select` por `org_id = current_org_id()`; escrita
só `service_role`.

### Colunas novas em tabelas existentes
- `pulse_produtos.coleta_tentativa_em` (timestamptz), `coleta_falhas_seguidas` (integer, default 0,
  `check >= 0`) — tentativa de coleta e backoff por produto (Task 5): `mlGet` que devolve `null`
  (qualquer erro na ficha) incrementa o contador e grava o carimbo em vez de declarar a ficha morta;
  produto elegível de novo após 3 dias com 3+ falhas seguidas (tier completo; o tier quente nunca
  retoma um produto em backoff).
- `notificacoes.chave` (text, nullable) + índice único `(user_id, chave)` — idempotência do canal
  in-app por `(usuário, chave)`, `NULL` não colide (mantém o comportamento de hoje para quem não usa
  chave). Só a notificação do Pulse em fan-out usa (`chaveNotificacaoPulse`, formato
  `pulse:<job>:<org_id>:<ciclo>`); os demais alertas continuam sem chave.

## Monitoramento e configuração

### `ml_moderacao`
Anúncios moderados/pausados + coordenação de alertas. *Migration `20260622115621_ml_moderacao.sql` (ADR-0035).*
`ml_item_id`, `status`, `motivo`, `detectado_em`, `alertado_em`, `resolvido_em`.
Índice único parcial `(user_id, ml_item_id) WHERE resolvido_em IS NULL` (evita alerta duplicado).

### `notificacoes`
Notificação in-app, espelho do alerta Telegram. *Migration `20260721094323_notificacoes_in_app.sql`
(ADR-0085).* `user_id`, `org_id` (NOT NULL), `categoria` (mesmo enum textual de
`profiles.telegram_categorias` — `vendas`, `perguntas`, `pos_venda`, `financeiro`, `moderacao`,
`mensagens`, `integracao`, `pulse`, `estoque`, `vendas_gerencial`, `resumo_diario` — ADR-0190), `texto` (mesma string formatada enviada ao Telegram, já com o
link quando houver), `lida`, `criada_em`. Gravada pelo mesmo ponto único que dispara o Telegram
(`notificarCategoria`, `_shared/notificacoes/config.ts`) — todo assinante de uma categoria recebe,
com ou sem Telegram configurado. RLS `select own`; escrita só do worker (`service_role`, bypassa
RLS), mesmo padrão de `ml_mensagens`. RPC `marcar_notificacoes_lidas(p_ids uuid[] default null)`
marca todas (default) ou um subconjunto, só do próprio usuário.

### `notificacao_carrinho` (ADR-0190 D-4)
Estado durável da notificação gerencial por carrinho. PK `(org_id, chave)` (`chave` = pack ou order); `pack_id`, `order_id`, `esperadas bigint[]` (orders do pack; nulo = composição não confirmada), `primeiro_em`, `status` (`aguardando`/`enviado`/`descartado`), `tentativas`, `atualizado_em`. Índice `(status, primeiro_em)` para a varredura `*/5`. RLS ligada sem policies (só `service_role`). Migration `20261025022826`.

### `telegram_updates` (ADR-0190 D-8/D-9)
Inbox durável dos updates do bot. PK `(bot_id, update_id)` (deduplicação), `org_id`, `payload jsonb`, `status` (`recebido`/`processando`/`respondido`/`falhou`), `tentativas`, `lease_id`, `lease_ate`, `publicado_em`, `recebido_em`, `processado_em`, `erro`. RLS sem policies. Migration `20261025030321`. RPCs `security definer`, só `service_role`: `telegram_update_reivindicar` (lease 60 s), `telegram_update_confirmar_posse`, `telegram_update_concluir`, `telegram_update_devolver` (volta a `recebido`; `falhou` após 5 tentativas) e `telegram_updates_parados` (varredura paginada por `(bot_id, update_id)`).

### `configuracoes`
Settings por **organização** desde o E7 (era por usuário). *Migrations `20260606120614` +
`20260622121259` (ADR-0017/0035/0040) + `20260703113001` (ADR-0055) + `20260704120000`
(ADR-0059) + `20260705174455_e7_config_org.sql` (ADR-0027).*
`user_id` (PK, legado), `org_id` (FK organizations, `NOT NULL`, **único** — 1 configuração por
org), `telegram_ativo`, `telegram_chat_id`, `telegram_bot_token` (sensível —
nunca retornado; lido via RPC `telegram_config_status()` que só informa `tem_token boolean`
(e `comandos_ativos boolean` = `telegram_bot_id` não nulo, ADR-0190 D-8);
até a migration `20260822131053_revoke_telegram_bot_token_select.sql` o grant table-wide de
SELECT em `authenticated` (`20260725224000_support_access.sql`) tornava a RLS por linha
irrelevante para esta coluna — qualquer membro da org lia o token em texto puro via PostgREST
direto, contornando a RPC. A migration revoga o SELECT da tabela inteira e re-concede só as
colunas não-sensíveis; `telegram_bot_token` fica de fora, lido só por `service_role`),
`aliquota_nacional_pct` (default 8), `aliquota_importado_pct` (default 16) — alíquotas por org,
sem override por família (ADR-0055) —, **`uf_empresa`** (text, nullable) e
**`aliquota_interna_pct`** (numeric, nullable) — UF de origem da empresa e alíquota das vendas
entregues nessa UF (ADR-0112, migration `20260812004735_adr112_aliquota_interna_uf.sql`);
CHECK garante os dois preenchidos ou os dois nulos, UF em 2 letras maiúsculas e percentual em
0–100. Nulos = parâmetro desligado → vale a alíquota por origem. Só a apuração pós-venda usa
esse par; o preço sugerido continua na origem —, `desconto_concorrencia_pct` (default 5) — percentual
abaixo do menor concorrente aplicado por `sugerirPrecoVenda` (ADR-0059, antes fixo em 5%) —,
`reancora_lider_ativa` (default false, migration `20260708144126`, ADR-0065) — liga a re-âncora
do preço no menor preço entre concorrentes MercadoLíder quando o preço competitivo dá prejuízo —,
`mostrar_lucro_dashboard` (default false, migration `20260717112328_mostrar_lucro_dashboard.sql`)
— liga a exibição do lucro (`lucro R$ X`) no card "Líquido no faturamento" do Dashboard —,
**`ai_model_texto`/`ai_model_imagem`** (text, nullable, ADR-0074, migration
`20260713120000_ai_model_por_org.sql`): slug OpenRouter do modelo de IA da org, lista curada via
CHECK constraint (texto: `openai/gpt-6-luna` padrão, `openai/gpt-4.1-mini` ou `openai/gpt-4o-mini`; imagem, hoje
dormente sem consumidor: só `google/gemini-2.5-flash-image`, "Nano Banana") — incluir um novo
modelo exige migration (altera o CHECK), não é config/env. `NULL` (caso comum,
inclusive todas as orgs em produção hoje) → `ai_model_texto` cai no fallback `MODELO_COPY`/env
`AI_MODEL_COPY` via `resolverModeloTexto` (`_shared/ai/modelos.ts`); `ai_model_imagem` sem uso
ainda — reserva o campo para a futura feature de geração de imagem. Sem RLS nova: admin-only sai
de graça da RLS já existente de `configuracoes` (insert/update admin org).

**`alertas_promocoes_ativo`** (boolean, default `false`, migration
`20260924184220_central_promocoes.sql`, ADR-0170) — switch por org do alerta da Central de
Promoções, nasce desligado; `grant select` por coluna (mesmo padrão pós-
`20260822131053_revoke_telegram_bot_token_select.sql`).

---

## Pulse (ADR-0119)

Radar dirigido de concorrência: 4 tabelas, coletadas server-side pela edge `pulse-coletar`
(ver [edge-functions.md](edge-functions.md)). *Migration `20260816125057_pulse_v1.sql`.* RLS por
org (`org_id = (select current_org_id())`); escrita só `service_role`, exceto as duas exceções de
UPDATE do membro citadas abaixo.

### `pulse_produtos`
Um produto monitorado por `(org_id, catalog_product_id)` — unique `pulse_produtos_org_cpid_uniq`.
`codigo_pai` (anúncio nosso que originou; `null` quando `origem='manual'`), `titulo`, `origem`
(`auto` | `manual`, default `auto`), `status` (`ativo` | `pausado` | `arquivado`, default `ativo`),
`ptw_status`/`ptw_preco_sugerido`/`ptw_aplicavel`/`ptw_custos` (jsonb)/`ptw_atualizado_em` —
**referência de preço**
do NOSSO item via `/suggestions/items/{id}/details` (o prefixo `ptw` é histórico: não é o endpoint
`price_to_win` do buy box — Errata 3 do ADR-0119). `ptw_status` assume `no_benchmark_lowest`,
`no_benchmark_ok`, `with_benchmark_high`, `with_benchmark_highest` ou, em referência do tipo
Markdown, `not_optin_applied`/`promotion_scheduled`/`promotion_active`. `ptw_aplicavel` é o
`applicable_suggestion` do ML: `false` = ele calculou a referência mas diz que ela não se aplica, e
a tela então não afirma posição de preço (selo neutro, fora da escala de ordenação, valor suprimido
no detalhe); `null` = campo ausente na leitura, tratado como "não sabemos" e mantendo o
comportamento anterior — medido em 2026-08-17 que o ML omite o campo em parte das respostas.
`anuncio_status`/`anuncio_sub_status` (text[])/`anuncio_status_em` — situação do NOSSO anúncio no ML
(`active`, `paused` + `out_of_stock`, …), do multiget `/items` (Errata 5 do ADR-0119). Não confundir
com `status`, que é a situação do produto **dentro do radar**.
`comissao_pct`/`comissao_fixa`/`comissao_preco`/`comissao_em` — estrutura da comissão do ML
(`sale_fee_details` de `/sites/MLB/listing_prices`). É a fonte da margem: `ptw_custos.comissao` é a
comissão do preço SUGERIDO e não pode ser usada no preço real (Errata 6 do ADR-0119). Muda por faixa
de preço e por categoria. `comissao_preco` guarda **em que preço a estrutura foi lida** — o coletor
usa o preço efetivo (`meu_preco`, com promoção) quando o conhece para o mesmo item, e só cai no
`price` do multiget de `/items`, que é o preço base, quando não conhece (Errata 7). A tela ancora o
rótulo "estimativa" nessa coluna, nunca em `meu_preco`: com promoção os dois divergem, e ancorar no
lugar errado fazia o número sair sem rótulo. `null` = linha anterior à Errata 7, tratada como
estimativa.
`meu_preco_fora_da_ficha` — `true` quando `meu_preco` veio de `/sale_price`, com o anúncio fora da
ficha: vale para a sobra, não para a posição (ADR-0119 Errata 13).
`meu_item_id`/`meu_preco`/`meu_preco_em` — preço **vivo** da nossa oferta na ficha, extraído da
mesma resposta de `/products/{id}/items` que traz as concorrentes (Errata 4 do ADR-0119). `null`
quando não temos oferta ativa lá (pausado, sem estoque, sem vínculo); com split vence o menor preço
nosso. Nunca derivar de `variacoes.preco_publicado_ml`: esse campo só é escrito na publicação e não
acompanha alteração feita fora do app.
`ultimo_snapshot_em`, `criado_em`, `atualizado_em`
(trigger `pulse_produtos_set_updated_at`, `moddatetime`). Índice `pulse_produtos_org_status_idx` em
`(org_id, status, ultimo_snapshot_em asc)` — ordem de coleta: produto sem snapshot (ou mais velho)
primeiro. RLS: select org + **update org restrito à coluna `status`** (`grant update (status)`) —
é assim que o operador **pausa/reativa** um produto direto do app (`pausarPulseProduto`);
`status='arquivado'` só é gravado pelo coletor (`sincronizarRadar`, `service_role`) quando o
`codigo_pai` sai da lista de anúncios publicados.

### `pulse_ofertas`
Snapshot diário de cada oferta concorrente de um produto. `produto_id` (FK `pulse_produtos`, `on
delete cascade`), `item_id`, `seller_id` (bigint), `preco`, `tier`, `frete_gratis`, `loja_oficial`,
`ativo` (default `true` — `false` = oferta sumiu do catálogo naquele dia), `dia` (date, default
hoje em `America/Sao_Paulo`), `permalink` (URL do anúncio no ML — **sempre nula hoje**: medido em
2026-08-17 que `/products/{id}/items` não devolve o campo, e a URL não é derivável do `item_id`;
existe para o link por concorrente acender sozinho caso o ML passe a expor, ver Errata 8 do
ADR-0119), `visitas_30d` (integer, visitas do anúncio nos últimos 30 dias via
`/items/{id}/visits/time_window` — o coletor mede **só no baseline diário**, não no tier quente de
6/6h, e escreve na última linha de cada oferta; `visitas_30d_em` (timestamptz, instante da leitura)
controla a janela de frescor de 24 horas. `null` = nunca medido ou snapshot legado, **nunca** zero;
zero continua significando uma leitura que mediu zero visitas, ver ADR-0120). `full_ml` (boolean,
default `false`, migration `20260821151141_pulse_ofertas_full_logistica.sql`) —
`shipping.logistic_type === 'fulfillment'` de `/products/{id}/items`, mesma leitura já usada em
`_shared/concorrencia/parse.ts` para a Viabilidade; alimenta `full_relevantes` na qualificação do
Pulse (ADR-0130). Coletado desde 2026-08-21; ofertas gravadas antes disso ficam `false` por
default, não por medição — indistinguível de "não é FULL" até a próxima coleta regravar a linha.
Unique `pulse_ofertas_prod_item_dia_uniq` em
`(produto_id, item_id, dia)` — é o alvo do upsert idempotente do coletor (merge, não
`ignoreDuplicates`: ver `edge-functions.md`). Índice `pulse_ofertas_org_prod_dia_idx` em
`(org_id, produto_id, dia desc)` — reconstrói o estado atual (última linha por `item_id`). RLS:
só select org, sem update/insert do membro.

**View `pulse_ofertas_atual`** (`security_invoker = true`): `select distinct on (produto_id,
item_id) … order by dia desc`, incluindo `visitas_30d_em` e `full_ml` — a última linha de cada
oferta. É o que o front lê para "menor
preço/nº de ofertas" do radar e "ofertas atuais" do detalhe; nunca o histórico bruto, porque o
PostgREST trunca respostas em ~1000 linhas em silêncio. A RLS de `pulse_ofertas` vale para quem
consulta a view (invoker).

### `pulse_vendedores`
Snapshot diário de reputação de um vendedor concorrente. `seller_id` (bigint), `nickname`,
`power_seller`, `nivel`, `transactions_total` (bigint), `uf` (sigla do estado de onde ele envia,
de `address.state` de `/users/{id}` sem o prefixo `BR-`; `null` quando o ML não expôs o endereço —
medido em 2026-08-17: 150 de 232 vendedores traziam), `reputacao_detalhe` (jsonb, perfil público
normalizado com período/transações, avaliações e métricas do ML), `perfil_coletado_em` (timestamptz,
instante exato da leitura de `/users/{seller_id}`), `dia` (date, default hoje BRT). O coletor usa
`perfil_coletado_em` para controlar a janela de frescor de 24 horas; `null` identifica snapshot legado
sem leitura do perfil e permanece diferente de qualquer valor medido. Unique
`pulse_vendedores_org_seller_dia_uniq` em `(org_id, seller_id, dia)` — 1 gravação por vendedor por
dia, quando `transactions_total` **ou** `uf` mudou (`deveGravarVendedor`, coletado só no tier
`completo`). A `uf` entra na decisão para o backfill não depender de uma venda acontecer; pelo mesmo
motivo o upsert **não** usa `ignoreDuplicates` (com ele a linha de hoje ficaria travada no primeiro
valor do dia e a UF nunca entraria).
Índice `pulse_vendedores_org_seller_idx` em `(org_id, seller_id, dia desc)`. RLS: só select org.

### `pulse_alertas`
Alerta gerado pelo diff de ofertas de uma coleta. `produto_id` (FK `pulse_produtos`, `on delete
cascade`), `tipo` (check: `preco_caiu` | `novo_concorrente` | `concorrente_saiu`), `payload`
(jsonb, default `{}`), `lido` (default `false`), `severidade` (check: `acao` | `info`, default
`info`). Índices `pulse_alertas_org_lido_idx` em `(org_id, lido, criado_em desc)` e
`pulse_alertas_org_sev_lido_idx` em `(org_id, severidade, lido, criado_em desc)` — este último
serve o badge e o filtro por severidade. Índice **único** `pulse_alertas_dedupe_preco_caiu_uniq`
em `(dedupe_preco_caiu, dedupe_dia_utc)` — ver abaixo. RLS: select org + **update org restrito à
coluna `lido`** (`grant update (lido)`) — o sino de alertas do app marca como lido sem passar por
edge function.

**`dedupe_preco_caiu` / `dedupe_dia_utc` (ADR-0133 Errata 3,
`20260902011825_pulse_alertas_dedupe_preco_caiu.sql`).** Duas colunas **geradas** (`stored`) que
existem só para dar a `pulse_alertas` a idempotência que `pulse_ofertas` já tinha:
`dedupe_preco_caiu` = `produto_id|payload->>'de'|payload->>'para'` e `dedupe_dia_utc` =
`(criado_em at time zone 'UTC')::date`. O índice único sobre as duas faz a mesma queda, no mesmo
produto, no mesmo **dia civil UTC**, caber uma vez só; o coletor grava com
`onConflict: 'dedupe_preco_caiu,dedupe_dia_utc'` + `ignoreDuplicates`, então a repetição é
absorvida em silêncio em vez de virar erro.

Três decisões de forma que parecem detalhe e não são: **(1)** a chave é coluna, não expressão,
porque o `on_conflict` do PostgREST só aceita nome de coluna — um índice sobre `payload->>'de'`
seria inalcançável pelo upsert. **(2)** `dedupe_preco_caiu` é `null` fora do `preco_caiu` (e sem
produto/par de preços), e em índice único linha com `null` nunca colide: os outros tipos ficam
naturalmente de fora. **(3)** o dia mora em coluna `date` própria em vez de concatenado na chave
porque `date → text` depende de `DateStyle` e coluna gerada exige expressão imutável — o
`at time zone <zona>` é o que resolve isso (`criado_em::date` sozinho depende do GUC `TimeZone` e é
recusado), mas com **qualquer** zona literal, então a imutabilidade não escolhe o fuso. **Quem
escolhe é o cron:** os schedules do `pulse-coletar` são UTC (`0 9 * * *` e `0 */6 * * *`), logo as
execuções do tier quente — 00, 06, 12 e 18 UTC — caem todas no mesmo dia UTC; em
`America/Sao_Paulo` a das 00:00 cai no dia anterior e o caso que motivou a migration
(`2026-08-30 00:00:08` e `18:00:06` UTC) viraria duas janelas e não seria pego. Daí divergir de
`pulse_ofertas.dia`/`pulse_vendedores.dia`, que são dia civil do operador, não janela de execução;
o coletor usa a mesma janela em `inicioDoDiaUtc()`.
A migration **apaga** as reemissões já gravadas antes de criar o índice (mantém a mais antiga de
cada chave — a validação mostrou que a primeira é a detecção real).

**`severidade` (ADR-0133, `20260825133452_pulse_alertas_severidade.sql`).** `acao` = o evento muda
a decisão de preço (alguém passou a vender abaixo de nós, ou o último que estava abaixo saiu);
`info` = movimento de mercado sem decisão. É **congelada no instante do evento** pelo coletor,
comparando contra o nosso preço vivo do mesmo snapshot (`payload.meu_preco`) — nunca recalculada
na leitura, porque o preço de hoje não explica um alerta de ontem. Sem preço nosso no snapshot, o
alerta nasce `info`: ausência de dado nunca aprova. O `default 'info'` **é** o backfill dos alertas
históricos, pelo mesmo motivo.

**Categoria de notificação `pulse`.** A mesma migration altera dois CHECK constraints para incluir
`'pulse'`: `notificacoes_categoria_check` (`public.notificacoes.categoria`) e
`profiles_telegram_categorias_validas` (`public.profiles.telegram_categorias` — precisa ser
liberado **antes** do backfill 2 abaixo, senão o CHECK aborta a migration; precedente
`20260712171337_integracao_categoria_notificacao.sql`). Dois backfills na sequência: **(1)** chave
de menu `'pulse'` em `profiles.allowed_menus` para todo não-admin que já tem `'configuracoes'`
(precedente `menus_multicanal`/`canais`); **(2)** `'pulse'` em `profiles.telegram_categorias` para
todo admin ativo (`is_admin and is_active`) — sem isso `lerAssinantes` não teria assinante e o
alerta de coleta não gravaria em `notificacoes`.

### `sonar_snapshots` (ADR-0127)
Histórico do Sonar: uma linha por anúncio por garimpo fresco (não por dia — a cadência é o TTL do
cache de vendas, 7d). *Migration `20260819145325_sonar_snapshots.sql`.* **Global, sem `org_id`, de
propósito** — mesmo dado público que já vive em cache Redis com chave global (ADR-0120 §3;
`sonar:vendas:v4` também não tem `org_id`); variação consciente do padrão org-scoped das outras
tabelas do Pulse. RLS habilitada: `select` aberto a `authenticated` (`grant select`), **nenhuma
policy de insert/update/delete** — escrita só pelo `service_role` (edge `pulse-sonar-vendas`, no
cache-miss). `termo` (normalizado, igual à chave de cache), `gerado_em` (timestamptz do painel —
dá idempotência natural no retry), `item_id` (idPublicacao MLB…), `titulo`, `preco` (numeric,
`null` = não veio, LOUD), `vendidos` (integer, número cru pós-`parseVendidos`; `null` nunca vira
zero), `posicao`, `patrocinado` (boolean; `null` = desconhecido), `vendedor` (nickname), `catalog_product_id`,
`criado_em`. Unique `sonar_snapshots_termo_item_gerado_uniq` em `(termo, item_id, gerado_em)` — o
alvo do upsert `on conflict do nothing` da edge. Índice `sonar_snapshots_item_gerado_idx` em
`(item_id, gerado_em desc)`, para a série por anúncio de um futuro drill-down.
**Semântica do delta (ADR-0127/D13):** `vendidos` vem em faixas arredondadas pelo ML — entre dois
snapshots, 500→500 não significa "não vendeu", significa "não cruzou a próxima faixa". Qualquer
consumidor futuro do histórico trata o delta entre snapshots como **piso** do período, nunca como
total.

---

## Gateway de mercado — JoomPulse (ADR-0132 Errata 2)

Duas tabelas com ciclos de vida opostos, aplicadas em produção em 2026-08-29
(`20260829080749_gateway_joompulse_credenciais`).

**Ninguém além do service role lê estas duas.** Diferente de todas as outras tabelas de domínio,
elas têm RLS ligada e **nenhuma policy**, mais `revoke` explícito de `authenticated` e `anon` — o
conteúdo é credencial, não dado de tela. Verificado em produção: o PostgREST responde `401
permission denied` para as duas com a chave anon, enquanto `pulse_produtos` responde `200`, o que
prova que a negativa vem do grant e não de erro de rota.

### `joompulse_credenciais`

Uma linha por organização, vive até o "Desconectar".

**`org_id` uuid PK** → `organizations(id)`, `on delete cascade`.
**`access_token_cifrado` text NOT NULL** e **`refresh_token_cifrado` text** — envelope
`base64(iv[12] || tag[16] || ciphertext)` do **AES-256-GCM**. A chave vive na env do Web Service e
**nunca no banco**: um dump do Postgres, sozinho, não dá acesso à JoomPulse.
**`versao_chave` smallint NOT NULL default 1** — permite rotacionar a chave sem reconectar todas
as orgs. Credencial gravada com versão diferente da atual **falha e pede reconexão**, em vez de
decifrar com a chave errada.
**`expira_em` timestamptz**, **`escopo` text** (`mcp`).
**`conectado_por` uuid** → `auth.users(id)`, para a D-21 avisar o admin quando o titular sai.
Nunca serve para resolver org — isso vem do token (D-15).
**`conectado_em`**, **`atualizado_em`** timestamptz NOT NULL.

### `joompulse_oauth_estados`

Uma linha por tentativa de conexão, vive 10 minutos. É a **única prova de identidade no callback**,
que chega do provedor sem o JWT do usuário.

**`state` text PK** — 32 bytes aleatórios url-safe.
**`org_id` uuid NOT NULL** → `organizations(id)`, **`iniciado_por` uuid NOT NULL** → `auth.users(id)`.
**`code_verifier` text NOT NULL** — PKCE. Fica no servidor de propósito: se trafegasse pelo browser
junto do state, o PKCE deixaria de proteger contra interceptação do `code`.
**`redirect_uri` text NOT NULL**, **`criado_em`**, **`expira_em`** timestamptz NOT NULL.
**`usado_em` timestamptz** — marcado por `UPDATE ... WHERE usado_em IS NULL`, não por
ler-e-depois-escrever: duas requisições simultâneas com o mesmo state precisam que exatamente uma
vença. Segunda tentativa é replay e falha.

Índice `joompulse_oauth_estados_expira_idx` em `(expira_em)`, para o expurgo.

---

## Nota de compra (ADR-0181)

Migrations `20261015231837_adr181_nota_compra`, `20261015233207_adr181_nota_compra_fk_org`,
`20261015234006_adr181_rpc_nota_compra`, `20261015235604_adr181_desfazer_locks` e
`20261016001451_adr181_desfazer_guard_canonico`. Escrita só por `service_role` (edges
`importar-nota-compra` / `desfazer-nota-compra`); RLS de `select` por `org_id = current_org_id()`.

### `notas_compra`
`id`, `org_id`, `chave` (44 dígitos), `numero`, `serie`, `emitente_cnpj`, `emitente_nome`,
`emitida_em`, `valor_total`, `assinada`, `xml_path`, `xml_sha256`, `divergencia_total_aceita`
(R$ aceito pelo operador entre `vNF` e a composição dos totais), `status`
(`importada|desfeita|cancelada`), `importada_por/_em`, `desfeita_por/_em`. `unique (org_id, chave)`
e `unique (id, org_id)` (alvo das FKs compostas).

### `notas_compra_itens`
Um por `det`: `n_item`, `cprod`, `xprod`, `ncm`, `cfop`, `gtin`, `ucom`, `qcom`, `fator_conversao`,
valores exatos da nota (`v_prod`, `v_frete`, `v_seg`, `v_desc`, `v_outro`, `v_ipi`, `v_st`,
`v_fcpst`), `rateio jsonb` (o que só existia no total), `orig`, `codigo_pai`. FK composta
`(nota_id, org_id)` — a filha herda a org do pai.

### `notas_compra_distribuicao`
Distribuição na grade: `item_id`, `codigo` (SKU), `quantidade`, `custo_aquisicao_unit`
(`numeric(14,6)`), `custo_precificacao_unit` (vira `variacoes.custo`). FK composta `(item_id, org_id)`.

### `vinculos_fornecedor`
PK `(org_id, cnpj_fornecedor, cprod)` -> `codigo_pai` + `fator_conversao`; memória do vínculo para a
próxima nota do mesmo fornecedor.

### Colunas novas em tabelas existentes
- `familias.descricao_fiscal` (text, 1-120, null = usa `nome_pai`) — vira `fiscal_information.title`.
- `familias.origem_cadastro` (`'nota'` ou null) — cadastro pela nota nunca aplica estoque inicial no retry.
- `empresa_fiscal.csosn_padrao_revenda` (3 dígitos) — CSOSN de saída sugerido; nunca aplicado sem confirmação.

### Storage
Bucket **`notas-compra`** (privado). Path com a org como 1º segmento (`{org_id}/...`). Policy de
`select` pela org; sem policy de escrita (upload só pela edge).

### RPCs (todas `service_role`-only)
`importar_nota_compra(p_org, p_user, p_nota, p_itens)`, `desfazer_nota_compra(p_org, p_user, p_nota_id,
p_status)`, `registrar_entrada_nota_pendente(...)` (entrada com ref `nfe:...`) e
`codigos_pai_da_nota(p_org, p_chave)`.


## Inventário (ADR-0181 D-12, Plano 2b-2)

EM PRODUÇÃO desde 2026-10-17 (main `b4250469`; 3 migrations aplicadas; edge `inventario` v1; validado em runtime em org de teste descartável). Migrations `20261016233218_adr181_inventario_calculo`, `20261017000123_adr181_inventario_foto`
e `20261017002438_adr181_inventario_confirmar`. Escrita só por `service_role` (edge `inventario`) e pelo `pg_cron`.

### `inventarios`
Cabeçalho da foto: `id`, `org_id`, `data_base` (`unique (org_id, data_base)`), `gerado_em`, `origem` (`cron|manual`),
`cnpj`/`inscricao_estadual`/`razao_social` congelados de `empresa_fiscal`, `status` (`aberto|confirmado|falhou`), `erro`,
`versao` (sobe a cada `salvar_contagem_inventario`), `confirmado_por` (sem FK, de propósito)/`confirmado_em`. Imutável por trigger
(só contagem/confirmação mexem).

### `inventarios_itens`
Um SKU por linha, inclusive saldo 0: foto congelada (`codigo`, `codigo_pai`, `descricao`, `ncm`, `unidade`, `cor`, `tamanho`,
`quantidade_sistema`, `qtd_valorizada`, `qtd_sem_nota`, `custo_medio numeric(14,6)`, `valor_total`, `marcas text[]`), contagem
(`quantidade_contada`, `justificativa`) e resultado da confirmação (`qtd_final`, `qtd_valorizada_final`, `qtd_sem_nota_final`,
`valor_final`). FK composta `(inventario_id, org_id)`; `unique (inventario_id, codigo)`; insert bloqueado após a geração.

### `inventario_corte_backfill`
`(org_id, codigo)` -> `ate_ordem`. Marco por SKU do histórico anterior à coluna `ordem`; o replay trata o corte como início de camada.
RLS ligada sem policy (sem acesso de `anon`/`authenticated`).

### Coluna nova em tabela existente
`estoque_movimentos.ordem bigint` — ordem total do ledger, atribuída por trigger (`estoque_movimentos_atribuir_ordem`, sequência própria);
o backfill numerou o histórico por `(criado_em, id)`.

### Funções
`inventario_calcular(p_org)` (replay do ledger com camadas de nota), `inventario_data_base(p_agora)`, `inventario_orgs_elegiveis()`,
`gerar_foto_inventario_org(p_org, p_data_base, p_origem)`, procedure `gerar_fotos_inventario(p_data_base, p_origem, p_org)` (uma org por
transação), `inventario_hoje_json(p_org)`, `inventario_foto_json(p_org, p_data_base)`, `salvar_contagem_inventario(p_org, p_id, p_versao, p_itens)`
e `confirmar_inventario(p_org, p_id, p_versao, p_user)`. Job `pg_cron` `inventario-foto-31-12`, `59 2 1 1 *` (GMT = 23:59 em São Paulo):
`call public.gerar_fotos_inventario()`.

---

## Conferência no Mercado Livre (ADR-0195)

### `confirmacoes_ml`
Uma linha por família e item escrito: `lote_id`, `familia_id`, `codigo_pai`, `item_externo_id`,
`modelo` (`variacoes|item`), `enviado` (`{sku: {qtd, anterior, variacao_id}}`, valor depois do teto),
`observado`, `divergentes` (`[{sku, enviado, observado}]`), `capados`, `status`
(`aguardando|confirmado|inconclusivo|falhou`), `tentativas`, `enviado_em`, `verificado_em`.
`unique (familia_id, item_externo_id)`. `enviado_em` é a versão da escrita (capturado antes do PUT):
o upsert de uma escrita nova invalida os jobs da anterior. RLS de `select` por
`org_id = current_org_id()`; escrita só por service role (`update-familia-ml`, `publicar-split-ml`,
`confirmar-publicacao-ml`).

## Kit com variação (ADR-0200)

Cores combinadas × tamanho numa família User Products, com saldo próprio do kit em `variacoes`.
Chave de vínculo é `(org_id, codigo)`. Toda tabela tem `org_id`, com FK composta nas filhas. RLS de
`select` por `org_id = current_org_id()`; escrita só por service role.
*Migration `20261107190209_kit_variacao_schema.sql`.*

### `kits_variacao`
`codigo_pai_base`, `codigo_pai_kit` (único por org), `pecas_por_kit` (2 a 6), `preco`, `so_em_kit`,
`reposicao_auto`, `meta` (`>= 0`), `versao`, `status` (default `rascunho`, sem check; a criação grava `publicando`, e o
worker da saga muda para `publicado` ou `erro`), `criado_em`, `chave_cadastro` (idempotência da criação, único por org),
`listing_type_id` (`gold_special|gold_pro`, default `gold_special`: tipo de anúncio dos itens do kit) e `pedido_hash`
(hash do pedido que a chave criou; a mesma chave com outro pedido é recusada). *Migration `20261108040001_kit_variacao_criacao.sql`.*
Emenda "Encerrar kit" (`20261108170711_kit_variacao_encerrar.sql`): `status` ganha `encerrando` e `encerrado` (trigger
`kits_variacao_guarda_encerrado`: só `encerrando` -> `encerrado`, nunca volta), `encerrado_em timestamptz` e
`encerrado_avisado_em timestamptz` (aviso `kit_encerrado:<kit>`).

### `kit_variacao_skus`
`kit_id`, `codigo` (único por org), `tamanho`, `cores text[]`, `rotulo_cor`.

### `kit_variacao_componentes`
PK `(kit_sku_id, codigo)`, `quantidade` (peças em 1 kit). Imutável: trigger recusa `update` e
`delete`, inclusive para o service role, e a FK sem cascade impede apagar o SKU do kit.

### `sku_politica_kit`
PK `(org_id, codigo)`, `estado` (`normal|guardado|sobra`), `versao`, `bloqueio_operador`,
`bloqueio_moderacao`, `bloqueio_retirada`, `bloqueio_operador_origem uuid` (quem criou o bloqueio do operador; o retry da
mesma origem continua sendo dela, reativar limpa; migration `20261107234125_kit_politica_operador.sql`). Trigger `sku_politica_kit_monotonica`: `versao` não decresce, e a linha
de SKU em transferência aberta não é apagada nem muda de código. É o que torna a soma de versões
(`kit_transferencias.versao_politica`) uma prova de "nada mudou".

### `sku_reivindicacoes_kit`
PK `(org_id, codigo, kit_id)`: quais kits em "só em kit" usam o SKU.

### `kit_transferencias`
A saga. `kit_id` (nulo só em `entrada` e `sair_sobra`), `tipo`
(`montar|desmontar|repor|cancelamento|sair_sobra|entrada|encerrar`), `passo` (default `pausar`), `estado`
(`ativa|concluida|travada|abortada`), `versao_politica`, `itens jsonb`, `alerta`, `execucao_token`,
`execucao_ate` (claim atômico), `criado_em`, `passo_em`. `itens`, `tipo` e `kit_id` são imutáveis desde a
criação (trigger `kit_transferencias_imutavel`): alvos, deltas e exclusões saíram deles.
*Saga: `_shared/kit-variacao/saga.ts`, worker `kit-transferencia`; migration `20261107212019_kit_variacao_saga.sql`.*
`chave_cadastro uuid` (único por org) e `pedido_hash`: idempotência das operações da tela Gerenciar kit (Task 13):
montar/desmontar (`kit_variacao_gerenciar`) e "Montar mais" com SKU novo (`kit_variacao_adicionar`). A mesma chave devolve
a mesma transferência; outro hash recusa (`pedido_diferente`). As duas RPCs conferem `kits_variacao.versao` sob o lock do
kit e a incrementam com o efeito, na mesma transação.
*Migration `20261108073740_kit_variacao_adicionar.sql`.*
Colunas de acompanhamento: `aviso_fim_enviado_em timestamptz` (marca só depois do envio do aviso de fim; índice parcial
dos pendentes; migration `20261108150206_kit_transferencia_aviso_fim.sql`), `alerta_desde timestamptz` e `alerta_enviado text`
(carência de 3 min e chave do último alerta escalonado; `kit_saga_salvar_transferencia` e `kit_saga_finalizar` redefinidas;
migration `20261108155239_kit_transferencia_alerta_carencia.sql`).

### `kit_transferencia_alvos`
PK `(transferencia_id, up_id)`, `codigo`, `papel` (`origem|destino`), `delta` (peças ou kits com sinal,
calculado pela RPC de criação), `item_ids text[]` (o PUT de quantidade vai para `item_ids[0]`: item principal primeiro), `qtd_passo1`, `passo1_em`, `ids_passo1 text[]`
(pedidos pendentes na leitura que confirmou a pausa), `pagos_passo1 text[]` (pagos já incorporados a `qtd_passo1`: baixados
localmente no passo 1 com o saldo local fechando com o ML; a conciliação não os reserva; migration
`20261108105448_kit_variacao_correcoes_finais.sql`), `valor_anterior`, `valor_alvo` (os dois gravam uma vez),
`pausado_pela_saga text[]`, `intencao_escrita_em` (antes do PUT), `recusa_definitiva_em` (4xx
recebido), `escrita_em`, `confirmada_em`, `item_escrita` (item aberto que recebe o PUT; não muda em tentativa
incerta), `recusas` (4xx recebidos; na 5ª a saga trava), `repausar text[]` (itens a conferir ou repausar depois de
um PUT `active`, gravados antes dele; `kit_saga_finalizar` recusa com `kit_repausa_pendente` enquanto houver), `fase`
(`reducao|aumento|nenhuma`, pelo sinal de `valor_alvo` − ML lido no cálculo, gravada uma vez; aumento só depois de todas as
reduções confirmadas), `marca_ordem` (maior `estoque_movimentos.ordem` do SKU lida sob o lock do saldo no cálculo; vira a
marca d'água na confirmação), `criar` (destino sem item: SKU de kit novo; `up_id` sintético `criar:<codigo>` e `item_ids`
vazio; só destino de `montar`), `up_criado` e `item_criado` (o item que o passo `aumentar` criou ou adotou, gravados uma vez).
Escrita só por `kit_saga_salvar_alvo`. *Migration `20261108040001_kit_variacao_criacao.sql`.*

### `kit_marca_ml`
Marca d'água por SKU participante: PK `(org_id, codigo)`, `ordem` (maior `estoque_movimentos.ordem` já incluída num valor
confirmado no ML), `atualizado_em`. Avança, nunca recua, quando `kit_saga_salvar_alvo` grava `confirmada_em`. Efeito local
pendente = entrada, ajuste, estorno de venda e `kit_saida`/`kit_entrada` depois dela, menos os de transferência com o alvo do
SKU confirmado. Venda fica fora: baixa o ML e o local. RLS de `select` por org; escrita só pela RPC.
Na criação e na adição de kit, a marca só vale para peça participante (`kit_skus_participantes`, lida sob trava antes de
gravar); peça que saiu de todo kit tem a marca refeita com local == ML no último movimento (emenda 14/12, migration
`20261214205805_kit_variacao_marca_velha.sql`).
Vínculo do filho do kit criado pela saga: `kit_vincular_filho` (service_role) cede o `user_product_id` de filho retirado de kit
encerrado da mesma org quando o ML reaproveita o UP, e grava o novo na mesma transação (migration `20261214212441_kit_vincular_filho.sql`).

### `kit_pausas_automaticas`
Pausa que a automação fez e ainda não desfez (Task 14): PK `(org_id, item_id)`, `codigo`, `transferencia_id`, `criado_em`.
Gravada só por `kit_saga_finalizar` (`p_pausas`), com os itens que a saga pausou (`pausado_pela_saga`) e a política deixou
pausados. A reposição (`kit-reposicao`) desfaz só estas, e só com o SKU fora de Guardado; pausa do operador, moderação e
retirada fazem o registro sair sem PUT. Pausa anterior à saga nunca entra. RLS de `select` por org; escrita só `service_role`.
*Migration `20261108052338_kit_variacao_reposicao.sql`.*

### `kit_avisos_sobra`
Aviso de Sobra pendente (Task 14): PK `(org_id, codigo, versao)`, `resultado` (`reativado|ativo|pausado|inexistente|sem_pausa`, gravado antes
do envio), `criado_em`. Nasce em `kit_reposicao_sobra`, na mesma transação da transição; sai depois do envio. A reposição só
avisa com o resultado da reativação conhecido. RLS de `select` por org; escrita só `service_role`.

### `kit_ativacoes`
Intenção de ativação pelo operador (Task 6), ligada à exclusão `ativacao`: PK `(org_id, dono_id)`, `ml_item_id`, `alvos text[]`,
`codigos text[]`, `criado_em`, `geracao uuid` e `ate` (execução que detém a ativação e até quando; vencido, outra assume).
Só sai quando o resultado no ML de todos os alvos (item e cópias de catálogo) foi confirmado; resultado incerto mantém a
linha e a exclusão. RLS ligada; escrita só `service_role` (RPCs `kit_ativacao_reivindicar` e `kit_ativacao_liberar`).
*Migration `20261107234125_kit_politica_operador.sql`.*

### `kit_venda_identidade`
Identidade estável por item de pedido (Task 8): PK `(org_id, canal, order_id, ml_item_id, variation_id)` (`variation_id` vazio =
item sem variação), `codigo`, `criado_em`. Gravada na 1ª resolução, compartilhada por webhook e importação da saga; débito
só sob essa identidade. Imutável (trigger `kit_venda_identidade_imutavel`). Sem acesso a `anon` e `authenticated`; `service_role`
só `select` e `insert`. Colunas relacionadas: `worker_pendencias.obrigatoria boolean not null default false` (nunca descartada pelo
contador) e `estoque_movimentos.kit_aviso_enviado_em timestamptz` (índice parcial `estoque_movimentos_zerado_sem_aviso_idx`).
*Migration `20261108022634_kit_variacao_venda.sql`.*

### `kit_variacao_previas`
Consumo de IA da prévia de texto (Task 11): `id`, `org_id`, `familia_base_id`, `pecas` (2 a 6), `modelo`, `tokens_input`,
`tokens_output`, `custo_centavos` (`>= 0`), `kit_id` (preenchido na criação), `criado_em`. Uma linha por chamada de
`gerar-texto-kit`, gravada antes de interpretar a resposta. Sem acesso a `anon` e `authenticated`; escrita só `service_role`.
`kit_variacao_consumir_previa` associa a prévia ao kit uma vez e soma o custo na família do kit. Índice `(org_id, criado_em desc)`.
*Migration `20261108061820_kit_variacao_previa_texto.sql`.*

### `kit_variacao_imagens`
Geração de foto por IA (Task 15): `id`, `org_id`, `request_id` (único por org), `status`
(`pendente|pendente_upload|gerada|recusada`), `familia_base_id`, `cores text[]`, `rotulo`, `modelo`, `storage_path`,
`custo_usd numeric(12,6)` (custo real do provedor), `criado_por`, `criado_em`, `atualizado_em`. Check: `gerada` e
`pendente_upload` exigem `storage_path` e `custo_usd > 0`. Índice parcial de cobrança `(org_id, criado_em) where status = 'gerada'`.
Verificação da foto (`20261108173535_kit_foto_ia_verificacao.sql`): `tentativa smallint` (1 a 3), `ficha jsonb` (ficha
estruturada por visão + fotos de origem) e `verificacao jsonb` (resultado item a item e motivos da reprovação); unique
`(org_id, request_id, tentativa)` no lugar de `(org_id, request_id)` e índice único parcial `kit_variacao_imagens_viva_uidx`
`(org_id, request_id) where status <> 'recusada'` (no máximo uma tentativa viva por pedido). Reprovada = `recusada`, sem cobrança.
Capa por unidades (ADR-0205, `20261112193715_kit_variacao_imagens_unidades.sql`, não aplicada): `cores` e `rotulo` passam a aceitar NULL; coluna `n smallint` (2..6, check `kit_variacao_imagens_n_check`); check estrito `kit_variacao_imagens_cores_ou_unidades_check` (linha de cores = `n` nulo com `cores`/`rotulo` preenchidos; linha de unidades = `n` preenchido com `cores`/`rotulo` nulos); índice parcial `kit_variacao_imagens_teto_unidades_idx (org_id, familia_base_id, n, criado_em) where n is not null`. Trigger de cobrança e índices únicos não mudam. RPC `kit_capa_unidades_reservar(p_org_id, p_request_id, p_tentativa, p_familia_base_id, p_n, p_modelo, p_criado_por)` (`20261112222227_kit_capa_unidades_reservar.sql`, security definer, só `service_role`): `pg_advisory_xact_lock` sobre (org, base, n), conta as linhas das últimas 24 h (qualquer status) e devolve `'teto'` com 6 ou mais, senão insere a reserva `pendente` e devolve `'ok'`.

Capa IA do Kit Virtual (ADR-0206, `20261115211040_kit_virtual_capa_ia.sql`, no ar 15/11): `familia_base_id` passa a aceitar NULL; colunas `composicao text` (chave do teto: `user_product_id` ordenados separados por `|`, sem quantidades) e `pedido jsonb` (`[{user_product_id, quantidade}]`, idempotência do `request_id`); check estrito `kit_variacao_imagens_tipo_check` (substitui `..._cores_ou_unidades_check`): a linha é de exatamente um tipo, cores, unidades ou composição (sem base). Índice parcial `kit_variacao_imagens_teto_composicao_idx (org_id, composicao, criado_em) where composicao is not null`. Trigger de cobrança e índices únicos não mudam. RPC `kit_capa_virtual_reservar(p_org_id, p_request_id, p_tentativa, p_composicao, p_pedido, p_modelo, p_criado_por) → 'ok' | 'teto'` (`security invoker`, só `service_role`): advisory lock por (org, composição), teto de 6 em 24 h em qualquer status.
Sem acesso a `anon` e `authenticated`. `configuracoes.ai_model_imagem` passa a aceitar só `google/gemini-nano-banana-2.1` e
`google/gemini-2.5-flash-image` (NULL = nano-banana-2.1). *Migration `20261108083006_kit_variacao_imagem_ia.sql`.*

### `platform_image_deliveries` e `platform_commercial_terms.image_unit_cents`
Cobrança por imagem IA (Task 16): `image_unit_cents bigint not null default 0` na condição comercial (preço por imagem, R$ 0 até
configurar). `platform_image_deliveries`: `id`, `org_id`, `request_id` (único por org), `terms_id`, `month` (Fortaleza, no
momento da geração), `timezone`, `unit_cents`, `units` (0 ou 1), `total_cents`, `cost_usd` (custo real para a Daludi, não o
valor cobrado), `reason`, `delivered_at`. Append-only (trigger), só `service_role`. O gatilho `kit_variacao_imagens_cobranca`
grava a entrega na transação em que a linha vira `gerada`, com `on conflict do nothing`, sob o lock da org que o fechamento
mensal também toma. `platform_save_terms` e `platform_billing_preview` redefinidas (linha "Imagens IA" só com preço > 0 ou uso).
*Migration `20261108094500_platform_imagem_ia_metering.sql`.*

### `platform_save_unit_prices` (preços por unidade a partir de agora)
Emenda 2026-11-08 ao ADR-0155. RPC (só super-admin ativo) que grava uma versão nova do termo resolvido com `starts_on` =
competência aberta (relógio depois do lock da org), copiando modalidade, mensalidade, faixas, vencimento e implantação (do termo
resolvido; zera só se já venceu) e trocando só `sonar_unit_cents`/`image_unit_cents`. Exige `expected_terms_id` (conflito
`40001` se o vigente mudou); recusa mês com demonstrativo, org sem termo vigente, Sonar ≠ 0 na modalidade 1 e troca sem mudança.
Audita `platform_unit_prices_saved` com `de`/`para`. `platform_sonar_delivery_json` passa a tomar o lock da org (`for no key
update`), calcular a competência por `clock_timestamp()` e pular competência fechada, como a Imagem IA. `platform_billing_preview`:
`unit_cents` das linhas Sonar/Imagem = preço praticado no mês, `null` se houve dois preços.
*Migration `20261108191336_platform_precos_unidade_vigencia_atual.sql`.*

`platform_save_terms` (emenda 2026-11-08 ao ADR-0164): a herança da implantação vem de `platform_resolve_terms(org, starts_on)`
(o termo que vigora no mês gravado), não do termo de maior `starts_on`; o mês mínimo usa `clock_timestamp()` depois do lock
da org. *Migration `20261108191339_platform_save_terms_heranca_resolvida.sql`.*

### `kit_exclusoes`
Exclusão durável única: PK `(org_id, codigo)`, `up_id` (nulo até o dono resolver o UP), `dono_tipo`
(`transferencia|publicacao|ativacao`), `dono_id`, `criado_em`. Índice `(org_id, dono_id)`.

### Colunas novas em tabelas existentes
- `familias.kit_variacao_pedido text`: hash do pedido da criação, para a retomada do cadastro parcial.
- `estoque_movimentos.transferencia_id uuid` (FK composta para `kit_transferencias`) e motivos `kit_saida`/`kit_entrada` no check;
  índice único `(transferencia_id, codigo, motivo)`. `kit_exclusoes.dono_tipo` aceita `transferencia|publicacao|ativacao`.
- `kit_transferencias.chave_cadastro` e `pedido_hash`: ver acima.

### Funções
Encerrar kit (`20261108170711_kit_variacao_encerrar.sql`): `kit_variacao_encerrar(p_org, p_kit, p_versao)` (tela; CAS, trava o
kit, exclusões e transferência `encerrar`), `kit_encerrar_aplicar(p_org, p_kit)` (efeito local: itens do vínculo
`retirado`, kit `encerrado`) e `kit_encerrar_finalizar(p_org, p_transferencia, p_token)` (saga). `kit_participante` é a regra
única de participação: SKU do próprio kit participa sempre; peça da base só enquanto um kit não encerrado a usa. Ao
concluir: remove reivindicações, o SKU da base sem reivindicação volta a Normal, reativa só o que a automação pausou e
solta exclusões; nada de variação, composição, ledger ou venda é apagado.

Todas só `service_role`. As de transferência são `security definer`, dono `estoque_rpc_executor`,
`search_path` vazio. Contrato de `itens`: `[{codigo, quantidade}]`; em montar, repor e desmontar,
`codigo` é SKU de kit e `quantidade` é em kits (migration `20261107192458_kit_variacao_rpc.sql`).

- `kit_variacao_recusa_desligar(p_org)` devolve o motivo para recusar desligar o módulo, ou `null`:
  transferência `ativa` ou `travada`, ou SKU de kit com saldo em `variacoes`.
- `set_modulos_org_seguro(p_org, p_modulos)` trava a linha de `organizations` com `for update`, valida
  a recusa e grava `modulos_habilitados` numa transação. Devolve `{ok}` ou `{ok:false, motivo}`.
  Quem cria transferência precisa travar a mesma linha (`for share`) e revalidar o módulo.
- `kit_criar_transferencia(p_org, p_kit, p_tipo, p_itens, p_alvos)` trava a org com `for share`, revalida
  o módulo e, numa transação, cria transferência, alvos e exclusão (com `up_id`). `versao_politica` é a
  soma das `sku_politica_kit.versao` dos códigos dos alvos. Devolve `{ok, id}` ou `{ok:false, motivo}`:
  `modulo_desligado`, `alvos_invalidos` ou `up_ocupado` (com `codigo`), sem gravar nada.
- `kit_variacao_criar(p_org, p_chave, p_kit, p_skus, p_baseline, p_alvos)` (Task 10, só `service_role`): numa transação,
  recusa base com kit vinculado ou Kit Virtual (`kit_variacao_base_em_kit`), grava kit, SKUs e composição, a marca
  d'água inicial de cada participante sem marca (saldo travado igual ao ML lido em `p_baseline`; SKU de kit = 0) e a
  transferência `montar` com os SKUs de kit como alvo `criar`. A mesma chave devolve o kit já criado. Recusa sem gravar:
  `modulo_desligado`, `base_em_kit`, `baseline_incompleto`, `baseline_divergente`, `sku_nao_encontrado`, `alvos_invalidos`,
  `up_ocupado`.
- `kit_reivindicar_execucao(p_org, p_transferencia, p_token, p_prazo_s)`: claim de uma invocação da saga
  no relógio do banco; só em `ativa` e com prazo anterior vencido.
- Escritas da saga, todas por `kit_saga_validar` (transferência `ativa`, token do claim, prazo vigente pelo
  relógio real e exclusão de todos os alvos com este dono; senão `kit_execucao_vencida`/`kit_exclusao_perdida`):
  `kit_saga_salvar_alvo` (só colunas da saga), `kit_saga_salvar_transferencia` (passo, alerta, trava),
  `kit_saga_ledger` (reservar, creditar ou cancelar), `kit_saga_finalizar` (estado final e exclusões na
  mesma transação) e `kit_saga_pode_reativar` (trava a política dos alvos, confere a soma e os bloqueios
  do SKU). Invoker, só `service_role`.
- `kit_saga_conferir_saldo(p_org, p_transferencia, p_token, p_codigo)`: com a variação canônica travada, devolve `saldo`,
  `marca`, `pendente` e `ordem`. A saga só segue se `saldo − ML = pendente` (sem marca, `pendente` é só o desta
  transferência, ou seja, local = ML); senão trava com "divergência sem explicação". Nunca ajusta por ledger − ML.
- Task 14 ("Vender só em kit", migration `20261108052338_kit_variacao_reposicao.sql`, invoker, só `service_role`):
  `kit_reposicao_foto(p_org, p_kit)` (fotografia numa consulta: kits com a opção mais o do job, SKUs, componentes,
  política e pausas da automação); `kit_reposicao_sobra` (Guardado → Sobra), `kit_reposicao_guardar` (Sobra → Guardado e
  transferência `sair_sobra` com os parceiros, que os reserva pela exclusão) e `kit_reposicao_repor` (transferência `repor`
  só com origens Guardadas), todas recusando com `versao` se a política dos SKUs envolvidos mudou desde a fotografia;
  `kit_reposicao_ligar` (reivindica os componentes, Normal → Guardado e `sair_sobra` que pausa os individuais) e
  `kit_reposicao_desligar` (remove só a reivindicação do kit; SKU sem nenhuma volta a Normal). Toda mudança de estado
  incrementa `sku_politica_kit.versao`. `kit_variacao_criar` com `so_em_kit` guarda os componentes antes da montagem.
- `kit_aplicar_movimento` grava `ordem` na inserção (o trigger de ADR-0181 só numera no update).
- `kit_reservar_transferencia(p_org, p_transferencia)` grava `kit_saida` nas origens, tudo ou nada;
  `kit_creditar_transferencia` grava `kit_entrada` no destino se o ledger bate com `itens`;
  `kit_cancelar_transferencia` devolve à origem o que saiu e não chegou. Devolvem `{ok, aplicado}` ou
  `{ok:false, motivo}`.
- `kit_adquirir_exclusao(p_org, p_codigos, p_dono_tipo, p_dono_id)` (tudo ou nada, em ordem de código) e
  `kit_soltar_exclusao(p_org, p_dono_id)`.
- `registrar_entrada` e `ajustar_estoque` recusam (`23514`, `sku_em_transferencia`) SKU em transferência
  `ativa` ou `travada`.
- Guards de SKU participante (Task 7, migration `20261108004705_kit_variacao_guards.sql`): triggers `variacoes_kit_saldo_copia`
  (nova cópia herda o saldo da canônica, lido sob o lock dela), `variacoes_kit_conferir_update` (mutação que resolveu a canônica
  antiga recebe `canonica_trocou`, `40001`, retentável), `variacoes_kit_preservar_composicao` e
  `familias_kit_preservar_composicao` (a última cópia de um participante não sai; apagar a canônica leva o saldo à próxima);
  `kit_variacao_sair(p_org, p_codigo, p_id)`; `kit_variacao_base_em_kit(p_org, p_codigos)` (recusa base com Kit Virtual ou kit
  vinculado, nos dois sentidos); `preparar_republicacao` e `limpar_movimentos_orfaos` redefinidas (republicação disputa a
  exclusão e incrementa a versão da política).
- `kit_politica_operador(p_org, p_codigos, p_bloquear, p_versoes, p_origem)` (pausa/reativa do operador na política) e
  `kit_ativacao_reivindicar` / `kit_ativacao_liberar` (migration `20261107234125_kit_politica_operador.sql`).
- Venda (Task 8): `registrar_pendencias_pedido(p_org, p_ok, p_inicio, p_falhas, p_erro)` redefinida (devolve `descartados`) e
  `registrar_pendencia_kit(p_org, p_order, p_erro)`.
- `inventario_calcular(p_org)` redefinida (Task 9): assinatura igual; SKU de kit não vira linha e o total de um componente é
  individual + Σ (saldo do kit × peças) + trânsito (invariante 2).
- Criação e gestão (Tasks 10, 13, 14): `kit_variacao_criar` (redefinida na Task 14, `so_em_kit` guarda os componentes antes da
  montagem), `kit_variacao_gerenciar(p_org, p_kit, p_acao, p_versao, p_chave, p_hash, p_meta, p_itens, p_alvos,
  p_desligar_so_em_kit)`, `kit_variacao_adicionar(p_org, p_kit, p_versao, p_familia, p_chave, p_hash, p_novos, p_existentes,
  p_baseline, p_alvos)` e `kit_variacao_consumir_previa(p_org, p_previa, p_base, p_pecas, p_kit, p_chave)`.
  `kit_criar_transferencia` e `kit_saga_salvar_alvo` redefinidas com o alvo `criar`. `kit_saga_finalizar` ganhou
  `p_pausas jsonb` (assinatura antiga dropada). Reposição: `kit_reposicao_saldo`, `kit_reposicao_pendente`, `kit_reposicao_conferir`
  e `kit_reposicao_reivindicar`, além das já listadas.
- Correções da revisão final (migration `20261108105448_kit_variacao_correcoes_finais.sql`, invoker, só `service_role`):
  `kit_skus_participantes(p_org, p_codigos)` (códigos distintos de `kit_variacao_skus` ∪ `kit_variacao_componentes` num
  `text[]`, sem o corte de 1.000 linhas do PostgREST; é a leitura de `skusParticipantes`), `kit_saldo_canonico(p_org,
  p_codigos)` (`{codigo: estoque}` da variação canônica, `DISTINCT ON (codigo)` por `familias.criado_em desc, id desc`; saldo
  da publicação UP sob a exclusão) e `kit_variacao_gravar_variacoes(p_org, p_familia, p_linhas)` (variações da criação sob o
  lock da família; cor + tamanho já gravado reaproveita o código; devolve os códigos finais na ordem). `kit_saga_salvar_alvo`
  redefinida com `pagos_passo1`. Canônica única: a mesma migration redefine, só com o desempate `familias.id desc` depois de
  `criado_em desc`, `baixar_estoque`, `estornar_estoque`, `registrar_entrada`, `ajustar_estoque`, `kit_sku_travado`,
  `confirmar_inventario`, `importar_nota_compra`, `desfazer_nota_compra`, `kit_saga_conferir_saldo`, os triggers
  `kit_variacao_saldo_copia`/`kit_variacao_conferir_update`, `kit_variacao_sair`, `inventario_calcular`, `kit_variacao_criar`,
  `kit_reposicao_saldo` e `kit_variacao_adicionar`. Leituras só de exibição seguem sem desempate.
- Platform: ver `platform_image_deliveries` acima.


## Galeria da cor por IA (ADR-0201) — implementada, aguardando validação real

Migrations (ordem): `20261109093335_galeria_da_cor`, `20261109122959_configuracoes_ai_model_galeria`,
`20261109144013_galeria_leitura_etiqueta`, `20261109153037_galeria_aprovar_roteiro`, `20261110171517_galeria_despacho`,
`20261110182442_galeria_concluir_geracao`, `20261110214652_galeria_aprovar_imagem`, `20261110231651_galeria_saga_aplicar`,
`20261111102539_galeria_referencia_detalhes`, `20261111111558_galeria_retencao`. **Nenhuma aplicada em produção.** Todas as
tabelas têm `org_id` e RLS; escrita só por `service_role` (edges). Tabelas com `anuncio_externo_id` usam `on delete set null`
e um gatilho (`anuncios_externos_galeria_em_execucao`) barra apagar anúncio com aplicação em execução.

- **`galeria_fatos`**: Ficha Verdade. `(org_id, anuncio_externo_id, familia_id, campo)` único; `valor`, `origem`
  (`planilha|confirmado_operador`), `evidencia jsonb`, `descartado`.
- **`galeria_referencias`**: foto de referência por cor/vista (`frente|costas|lateral`); `path`, `sha256`, `origem`
  (`storage|ml|upload_operador`). Coluna `detalhes jsonb` (leitura da lupa: `estado` em `ok|sem_detalhe|falhou`, `versao`,
  caixas, `ref_w/ref_h`, `hash`), gravada só por `galeria_gravar_detalhes` (condicional, uma gravação vence).
- **`galeria_roteiros`**: `versao`, `conteudo jsonb`, `fatos_hash`, `moda`, `status` (`rascunho|aprovado|desatualizado`);
  índice único parcial `galeria_roteiros_um_aprovado_uidx` (um aprovado por anúncio).
- **`galeria_pedidos`**: pedido congelado (`itens jsonb`, `unit_cents`, `terms_id`, `elegivel`).
- **`galeria_imagens`**: uma por (roteiro, cor, missão 1–7, geração); `origem` (`gerador|recorte`), `status`
  (`pendente|submetendo|gerando|gerada|falhou|aprovada|descartada|desatualizada`), controle de fase (`fase`, `tentativa`,
  `despacho_seq`, `posse`, `lease_ate`, `prazo_ate`), `cena_path`, `final_path`, `final_upload_path`, `final_sha256`,
  `custo_usd`, `alertas`, `entregue_em` (exibição = cobrança), `aprovado_em`. Únicos: `galeria_imagens_vaga_uidx` e
  `galeria_imagens_uma_aprovada_uidx` (uma aprovada por cor/missão/roteiro).
- **`galeria_aplicacoes`**: saga por anúncio e cor (`modo` `substituir|adicionar`, `manifesto` imutável por gatilho, `retrato`,
  `status` `preparada|em_andamento|aplicada|abortando|falhou|revertendo|revertida|reversao_incompleta`, `prazo_ate`,
  `ciclo_ate`, `abortar_em`).
- **`galeria_aplicacao_itens`**: um por MLB (`fotos_antes/novas/depois`, `corpo_planejado`, `base_esperada`, `put_em`,
  `compensar_ate`, `status` `pendente|subindo|aplicando|aplicado|falhou|compensando|compensado|reversao_incompleta|pulado`,
  controle de fase/posse/lease).
- **`galeria_imagem_itens`**: imagem × item × aplicação (`upload_id`, `picture_id`).
- **`galeria_leituras_etiqueta`**: cache da leitura da etiqueta por visão (`leitura jsonb`, `falhou`, `parcial`,
  `pulou_por_erro`); SELECT para `authenticated` da org.
- **`galeria_cursores`**: cursor genérico `(chave, cursor_em, cursor_id)`; usado pela retenção.
- **`ml_item_travas`**: trava de escrita por MLB `(org_id, item_id)`; `dono_tipo` `galeria|escritor|quarentena`
  (`galeria` sem `expira_em`; as demais com). **`ml_escritas_adiadas`**: escrita de `update-familia-ml`/`publicar-split-ml`
  adiada por conflito (`itens text[]`, `job jsonb`, `adiado_desde`, `proxima_em`, `posse`, `assumida_ate`, `trava_dono`;
  único `(familia_id, lote_id, endpoint)`).
- **Coluna nova:** `configuracoes.ai_model_galeria text` (NULL = `google/gemini-nano-banana-2.1`); gatilho
  `configuracoes_proteger_ai_model_galeria` (escrita só por super-admin em suporte ou servidor).
- **Cobrança:** `platform_imagem_competencia(p_org)` (helper de competência) e `platform_image_delivery_on_generated` ajustado;
  `galeria_confirmar_exibicao` grava a entrega (1 por imagem exibida; recorte não cobra). Ver `platform_image_deliveries`.
- **RPCs (`security definer`; `revoke` de `public/anon/authenticated`, execução só `service_role`; `galeria_relogio` roda no pg_cron):** `galeria_reservar_pedido`, `galeria_confirmar_exibicao`,
  `galeria_registrar_entrega`, `galeria_concluir_geracao`, `galeria_aprovar_roteiro`, `galeria_aprovar_imagem`,
  `galeria_gravar_detalhes`, `galeria_confirmar_aplicacao`, `galeria_iniciar_reversao`, `galeria_assumir_item`,
  `galeria_concluir_item`, `galeria_agregar_aplicacao`, `galeria_itens_da_aplicacao`, `galeria_manter_aplicacao`,
  `galeria_soltar_travas`, `galeria_trabalho_pendente`, `galeria_trabalho_pendente_aplicacao`, `galeria_visao_pendente`,
  `galeria_escritas_adiadas_pendentes`, `galeria_retencao_listar` (só lista `storage.objects` > 1 dia), `ml_travar_itens`,
  `ml_estender_trava`, `ml_soltar_itens`, `lote_decidir_status`, `galeria_relogio`.
- **Relógio no banco:** `pg_cron` job `galeria-relogio` (`*/5 * * * *`, `select public.galeria_relogio();`, só SQL).
- **Storage:** prefixo `<org>/galeria-ia/` no bucket `imagens` (cenas, `referencias/`, `finais/`); políticas
  `imagens: insert|update|delete org writable` em `storage.objects` recriadas com a exclusão de `galeria-ia` (o prefixo fica
  fechado para escrita de `authenticated`; só `service_role` e a URL assinada emitida pela edge escrevem nele).

## Storage

Bucket **`imagens`** (privado). Paths no formato `{user_id}/{lote_id}/{arquivo}` — **não mudaram
no E7** (ADR-0027, D-E7.6). RLS: SELECT quando o dono do path (1º segmento) pertence à **minha
organização** (`profiles.org_id = current_org_id()`, join por `storage.foldername(name)[1]`);
INSERT/UPDATE/DELETE continuam "own" (`auth.uid()` == 1º segmento). *Migration `20260527123422`
+ `20260705165828_e7_rls_org.sql`.*

Bucket **`org-logos`** (público, 512 KB, `image/png|jpeg|webp`, sem SVG). Path `{org_id}/{claro|escuro}-{timestamp}.{ext}`.
Leitura pela URL pública; SELECT/INSERT/UPDATE/DELETE via API só na pasta da própria org (`foldername[1] = current_org_id()`),
escrita só com `is_admin()`. *Migration `20261115113941_logo_org.sql`.*

### `cest_oficial` (ADR-0197)

Global, sem `org_id`; RLS só leitura para `authenticated`. Colunas: `cest`, `ncm_prefixo` (4 a 8 dígitos), `anexo`, `item`, `descricao`, `atualizado_em`. Chave `(cest, ncm_prefixo)`. Fonte: Convênio ICMS 142/2018, Anexos II a XXV. RPC `cest_candidatos(p_ncm)` devolve todas as correspondências, do prefixo mais longo ao mais curto.

### `ncm_oficial` (ADR-0187)
Tabela global (sem `org_id`) da nomenclatura Siscomex: `codigo` (8 dígitos, PK), `descricao` (composta pelos ancestrais),
`data_inicio`, `data_fim` (`31/12/9999` = sem fim), `atualizado_em`. RLS: só `select` para `authenticated`. Código extinto nunca é
apagado (`data_fim = ontem`). Função `ncm_consultar(p_codigos text[])` -> `(codigo, descricao, vigente)`, vigência por
`current_date between data_inicio and data_fim`. `produtos_estoque_resumo()` conta NCM inexistente/vencido em "Fiscal pendente".
Migration B: FK `familias_ncm_oficial_fk` (`familias.ncm -> ncm_oficial(codigo)`, `NOT VALID`) em `20261019201404_adr187_ncm_fk.sql`.

**Refresh (manual, poucas vezes por ano):** baixar o JSON de
`https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json`, exportar os códigos vigentes atuais
(`--atuais`, um por linha) e rodar:
`deno run --allow-read scripts/ncm/gerar-sql.ts --modo atualizar --entrada <json> --atuais <codigos.txt> [--confirmar-encerramentos=<n>]`.
Código vigente ausente do JSON nunca é encerrado sozinho: o CLI lista os ausentes no stderr e só gera o encerramento com
`--confirmar-encerramentos=<n>` igual à quantidade listada, após conferir contra a resolução Gecex. Aplicar: redirecionar o stdout para o arquivo criado por
`supabase migration new ncm_refresh_<AAAAMMDD>`, revisar e rodar `supabase db push` (ADR-0043). NÃO usar Management API (HTTP 413 em ~3,4 MB).
O export `--atuais` pode ser lido por SELECT somente leitura. `--modo seed` só para a carga inicial da migration.

---

## Funções SQL (`security definer`)

| Função | Papel |
|---|---|
| `update_lote_counters()` | Trigger: recalcula contadores de `lotes` + transição de status |
| `current_org_id()` | **Pivô da RLS por org** (ADR-0027): `org_id` do chamador ativo (`is_active`) |
| `vitrine_resumo(p_inicio, p_fim)` | Vitrine (ADR-0176): `jsonb` da org do chamador (`current_org_id()`) com visitas, pedidos, receita e pares (ok/total) por MLB (período e anterior), por semana e por dia da semana; conversão, rótulos e frases ("Onde agir") são calculados no front (`src/lib/vitrine.ts`). Kit virtual conta 1 pedido por `pack_id` (o ML emite 1 order por componente) e o título vem de `kits_virtuais` (migration `20261002225552_vitrine_kit_pedido`). **v3** (`20261003232750_vitrine_identificacao`): título = primeiro não-nulo entre `ml_trafego_item.titulo` → cadastro (Legacy, UP, kit, catálogo, família) → vendas; campos novos por item `variacao` (`ml_trafego_item` → cor da venda mais recente) e `permalink` (`ml_trafego_item` → `anuncios_externos`/`_itens`; catálogo UP não usa `aei.permalink`). `stable`, só `authenticated`; recusa período nulo/invertido/> 182 dias. Lê `ml_item_visitas_dia`, `ml_vendas(_itens)`, `ml_trafego_item`, `ml_ads_grupo(_item)`, `kits_virtuais` |
| `vendas_kpis_janela(p_org, p_desde, p_ate)` | ADR-0190 D-2: `json` `{faturamento, pedidos, ticket}` de `ml_vendas` em `date_closed ∈ [desde, ate)` (status `paid`/`partially_refunded`/`refunded`; faturamento = total − cupom do vendedor; ticket half-up). Somente `service_role` |
| `is_super_admin()` | O chamador tem `profiles.is_super_admin` |
| `start_support_session(request_id, requester_id, now)` | Inicia uma sessão aprovada ou renova atomicamente nos 15 minutos finais; somente `service_role` |
| `cleanup_support_audit_events()` | Remove auditoria com mais de um ano sem `legal_hold`; chamada pelo cron diário |
| `org_id_default()` | Trigger `BEFORE INSERT`: preenche `org_id` do INSERT a partir de `current_org_id()` quando ausente |
| `proximo_numero_lote(org)` | Incrementa `organizations.lote_seq` e retorna o próximo `numero_org` (row-lock na org) |
| `proximo_codigo_produto(p_org, p_qtd, p_resync default false)` | ADR-0096: reserva `p_qtd` números de `organizations.produto_seq` num `update … returning` atômico e devolve o **último** da faixa; rejeita `p_qtd <= 0`. Com `p_resync=true`, primeiro eleva a sequência ao maior código existente na org (comparação numérica) antes de reservar — caminho da colisão, não do cadastro feliz. `search_path=''`, revogada de `public`/`anon`/`authenticated`, concedida só a `service_role` — o browser nunca chama, só a edge `cadastrar-produto` |
| `upsert_marketplace_connection(...)` | Grava conexão de canal por org, criando/atualizando secrets no Vault. ADR-0175: recusa org arquivada ou inexistente (SQLSTATE `55000`, trava `FOR SHARE` na org) — OAuth em org arquivada falha; desarquive antes |
| `arquivar_organizacao(p_org_id uuid)` → `timestamptz` | ADR-0175: `security definer`, só `service_role`. Trava a org (`FOR UPDATE`), idempotente (já arquivada devolve a marca existente), recusa membros ativos (`55000`) e org inexistente (`P0002`); desconecta os canais reusando `delete_marketplace_connection` (secrets do Vault incluídos) e grava `arquivada_em` |
| `desarquivar_organizacao(p_org_id uuid)` → `void` | ADR-0175: só `service_role`; só limpa `arquivada_em`. A conexão **não** volta — reconectar o ML em Canais |
| `get_connection_tokens(connection_id)` | Lê tokens descriptografados do Vault (só `service_role`) |
| `delete_marketplace_connection(connection_id)` | Remove conexão + secrets (idempotente) |
| `canais_habilitados_da_org()` | `security definer`, `search_path=''`: retorna `organizations.canais_habilitados` da própria org (evita abrir SELECT direto em `organizations`) |
| `telegram_config_status()` | Retorna `(chat_id, ativo, tem_token, comandos_ativos)` sem expor o token nem o id do bot (`comandos_ativos` desde `20261025152230`, ADR-0190 D-8) |
| `marcar_mensagens_lidas(pack_id)` | Marca as mensagens recebidas de um pack da org como lidas (limpa o badge da conversa; também é o "Dispensar") |
| `contar_conversas_aguardando()` | Conta packs de `ml_mensagens` da org do chamador cuja última mensagem (`data_ml desc nulls last, message_id desc`) é `recebida`, não encerrada (`order_status = 'cancelled'` só exclui quando `ml_conversas.status` do pack é distinto de `'active'`, migration `20261123231030`, emenda ADR-0067 de 23/11) e ainda `not lida` — badge do menu, sem baixar a tabela inteira (plan 036). `lida` passa a `true` ao responder ou ao dispensar a conversa (`marcar_mensagens_lidas`), tirando-a do badge mesmo sem resposta enviada — caminho para packs bloqueados pelo ML (ex.: mediação, 403 `blocked_by_mediation`). Desde a migration `20261101214140` (emenda ADR-0067) também exclui packs com reclamação aberta: algum pedido do pack (`order_id` ou o `pack_id`) com `ml_devolucoes` `type='mediations'` e `status='opened'` |
| `upsert_ml_devolucao(linha jsonb)` → `jsonb` | ADR-0192 (migration `20261028160330`): upsert de `ml_devolucoes` com guarda de versão — conflito `(user_id, claim_id)` só atualiza se `lido_em` for nulo ou `excluded.lido_em >= t.lido_em`, então snapshot mais velho nunca sobrescreve um mais novo (webhook × reconciliar). Grava só as chaves presentes em `linha`; devolve a linha que ficou. `SECURITY INVOKER`, execute só `service_role` |
| `resumo_mensagens_posvenda()` → `(nao_lidas_total, a_preparar, a_caminho, entregues, sem_responder, respondidas)` | ADR-0192 (migration `20261028172646`): contadores dos cards da aba Mensagens, agregados **por pack** sobre **todas** as mensagens da org da sessão (`current_org_id()`; o front só baixa as 1000 mais recentes). Não lidas = recebida sem `lida_ml_em`, por situação de envio (`ml_vendas.shipping_status`); packs de conversa encerrada (`cancelled` com `ml_conversas.status` distinto de `'active'`, migration `20261123231030`) ficam fora. `sem_responder` exclui packs com reclamação `mediations` aberta (migration `20261101214140`, emenda ADR-0067). `security definer`, `stable`, `search_path=public` |
| `reconciliar_convergencia_claim(p_root_id, p_atualizado_antes)` | ADR-0088: claim atômico de uma raiz travada em `mudando_composicao=true` — reserva service_role-only |
| `reconciliar_backfill_up_candidatas(p_org_id)` | ADR-0088: lista candidatas ao backfill UP server-side (sem truncar por paginação) — service_role-only |
| `reconciliar_backfill_up_upsert(...)` | ADR-0088: upsert atômico raiz+filho do backfill UP numa única transação — service_role-only |
| `adotar_familia_migrada_up(...)` | ADR-0104/0105: adota numa única transação uma família que o ML migrou (ou **dissolveu**) em User Products — raiz (partição 0 + `skus_esperados` com o conjunto EXATO), N linhas filhas, `variacoes.ml_variation_id` nulado (UP não tem variações) e `familias.ml_item_id` re-apontado. ADR-0105: recebe `p_ml_item_id_antigo` e re-aponta **todas** as famílias do mesmo `codigo_pai` que apontavam para o item dissolvido (há uma família por lote); as que apontam para outro anúncio ficam intocadas. ADR-0105 §5.1: `ml_permalink` (famílias) e `permalink` (raiz) são re-apontados **junto** com o id, derivados do filho representante — todo link "ver anúncio" da UI sai desses campos. Só escrita local; nada toca o ML. service_role-only |
| `preparar_republicacao(p_org, p_canal, p_codigo_pai, p_familia_alvo)` → `(familia_id, lote_id, lotes_afetados uuid[])` | ADR-0185 (migration `20261018131329`): corte local do "Corrigir e republicar" numa transação só, com `for update` nas famílias e raízes do pai. Vigente = cópia mais nova com `ml_item_id` (`criado_em desc`, inclui UPDATE não publicado); sem nenhuma, preserva a pedida só se ainda há raiz em `anuncios_externos` (UP com saga interrompida), senão `republicar:nao_publicada` — a 2ª chamada nunca cria outro CREATE. Recusa `republicar:em_processamento` (vigente `pendente`/`processando`/`publicando`). Move para a vigente o SKU que só existe numa cópia anterior (linha mais nova de cada SKU), apaga as cópias anteriores, zera vínculos/caches de foto da vigente (`operacao='CREATE'`, status `pronto`; `erro` fica `erro`), apaga `anuncios_externos` do pai e põe o lote em `revisao`. Pausa no ML é feita antes, pela edge. `security definer`, `search_path=public, pg_temp`, só `service_role`. Teste: `supabase/tests/preparar_republicacao.sql` |
| `baixar_estoque(p_org, p_codigo, p_qtd, p_canal, p_ref)` | ADR-0094: baixa atômica e idempotente de estoque na venda paga — service_role-only |
| `estornar_estoque(p_org, p_canal, p_ref_venda, p_codigo)` | ADR-0094: repõe só o que foi de fato baixado no cancelamento pré-despacho — service_role-only |
| `registrar_entrada(p_org, p_codigo, p_qtd, p_custo, p_doc, p_obs, p_criado_por, p_ref)` | ADR-0094: entrada de mercadoria, sobrescreve custo quando informado — service_role-only |
| `importar_nota_compra(p_org, p_user, p_nota, p_itens)` / `desfazer_nota_compra(p_org, p_user, p_nota_id, p_status)` | ADR-0181: importação e desfazer atômicos da nota de compra (advisory lock por nota; entrada via `registrar_entrada_nota_pendente`) — service_role-only |
| `vendas_sku_catalogo()` | ADR-0172 (Fatia 1 + 2a, ainda não em produção): enriquecimento por `codigo` para a aba Vendas SKU e para o Dossiê do SKU — nome de família, cor, tamanho, estoque, fornecedor, origem, kit e 1ª/última venda faturável, mais (Fatia 2a) `kit_multiplicador`, `kit_base_codigo` e `estoque_kit` do **Kit Virtual vinculado** (saldo do kit = `floor(estoque da base / multiplicador)`, base = família mais recente do `codigo_pai` alvo com exatamente 1 variação; ambíguo ou ausente → `null`/`0`, nunca inventa). Família mais recente por `(org, codigo)`, mesma âncora do estoque canônico (ADR-0025). Não calcula dinheiro (o lucro vem dos itens de `agruparPorPedido` no navegador). `security definer`, `search_path=''`, revogada de `public`/`anon`, concedida a `authenticated` |
| `ml_vendas_pendentes_ids(p_org uuid, p_canal text default null) → uuid[]` | ADR-0230 (migration `20261222174947`): ids da fila de recebimento, de qualquer data — `ml_vendas` faturáveis com `sacado_em` nulo, mais as irmãs do mesmo `shipping_id`/`pack_id` (mesmo sacadas) para o rateio de frete. Array num instante só, sem paginação. `security invoker` (RLS vale); lança se `p_org` divergir de `current_org_id()`; revogada de `public`/`anon`, concedida a `authenticated` |
| `vendas_sku_dossie_ids(p_codigos text[]) → uuid[]` | ADR-0172 (Fatia 2a, ainda não em produção): ids de `ml_vendas` do Dossiê do SKU — a venda com item de algum código do array, **mais** todo membro do mesmo `pack_id`/`shipping_id`, para o rateio de frete de `agruparPorPedido` bater com a aba Vendas ao reagrupar o pack inteiro. Retorna valor único (`uuid[]`) por POST, sem depender de `Range` (mesmo truque de `platform_org_cost_catalog` contra o teto de 1.000 linhas do PostgREST). `security definer`, `search_path=''`, org só via `current_org_id()`, revogada de `public`/`anon`, concedida a `authenticated` |
| `vendas_sku_mlbs(p_codigos text[]) → jsonb` | ADR-0172 (Fatia 2a, ainda não em produção): mapa `{mlb: [codigo, ...]}` — de onde a UI deriva o **vínculo do MLB**: `exato` (1 código), `compartilhado` (2+ códigos) ou `não resolvido` (MLB fora do mapa). Casa por `ml_vendas_itens.ml_item_id`, `anuncios_externos_itens` (User Products), `anuncios_externos.variacoes_externas` (Legacy) e `anuncios_externos.migracao_pxv_snapshot` via `ml_item_id_anterior` (MLB encerrado pela migração PxV, ADR-0161 — o campo do snapshot é `sku`, não `seller_custom_field`). `security definer`, `search_path=''`, revogada de `public`/`anon`, concedida a `authenticated` |
| ~~`upsert_ml_credentials(...)`~~ | **Deprecada** (E7) — substituída por `upsert_marketplace_connection` |
| ~~`get_ml_tokens(user_id)`~~ | **Deprecada** (E7) — substituída por `get_connection_tokens` |
| ~~`delete_ml_credentials(user_id)`~~ | **Deprecada** (E7) — substituída por `delete_marketplace_connection` |
| ~~`is_membro_operacao()`~~ | **Dropada** (E7) — substituída por `current_org_id()` na RLS |

---

## O que **não** existe (YAGNI consciente)

- Sem `catalogo_interno` (cache cross-lote) — substituível por query em `familias`.
- Sem `jobs_log` — auditoria de fila vive no dashboard Upstash + `qstash_message_id`.
- Sem `organization_members`/papéis finos (m2m) — 1 organização por usuário (`profiles.org_id`),
  decisão consciente do E7 (ADR-0027, D-E7.1/D-E7.2); m2m e enum de papéis ficam para o E8 (billing).
- `canal_externo` só tem `mercado_livre` — ganha valor novo quando entrar o 2º canal.


## Extensão PubliAI (ADR-0189)

Migration `20261022003449_extensao_v1` (em produção). Escrita só pela edge `extensao` (`service_role`, `org_id` explícito); RLS: `select` da própria org (`org_id = current_org_id()`), `anon` sem privilégio, `authenticated` só `SELECT`. Nada de anúncio de concorrente é gravado além destas tabelas.

### `extensao_vinculos`
Vínculo manual produto do ML → SKU. `id`, `org_id`, `chave_tipo` (`catalogo|item`), `chave` (id do catálogo ou MLB), `variacao_id` (FK `variacoes`, cascade), `criado_por`, `criado_em`, `atualizado_em`. `unique (org_id, chave_tipo, chave)`; índice em `variacao_id`.

### `extensao_uso_diario`
Contador de análises. PK `(org_id, user_id, dia, tipo_pagina)` (`anuncio|busca|catalogo`), `analises`. Dia em `America/Sao_Paulo`.

### `extensao_erros_leitura`
Falhas de leitura de página, deduplicadas. PK `(org_id, dia, tipo_pagina, versao_extensao, motivo)`, `ocorrencias`, `ultimo_ml_item_id`, `atualizado_em`.

| RPC | Função |
|---|---|
| `extensao_registrar_uso(p_org_id, p_user_id, p_tipo)` | Incrementa `extensao_uso_diario` do dia (upsert). |
| `extensao_registrar_erro(p_org_id, p_tipo, p_versao, p_motivo, p_ml_item_id)` | Upsert em `extensao_erros_leitura`: soma `ocorrencias` e guarda o último MLB. |

Ambas `security definer`; `execute` revogado de `public`/`anon`/`authenticated`, concedido só a `service_role`.

## `mercado_serie_vendedores(bigint[])` — leitura de mercado (ADR-0144)

Função `SECURITY DEFINER` que devolve `(seller_id, dia, transactions_total)` de `pulse_vendedores`
**agregado entre organizações e sem `org_id`**, deduplicado por `(seller_id, dia)` com `max()`.

É a **única** leitura do Pulse que atravessa o escopo de organização, e é deliberada:
`transactions_total` vem de `/users/{id}` de terceiro, é o mesmo número da página pública do
vendedor. O que continua privado é *quem monitora quem* — por isso a função **não enumera**:
responde apenas sobre `seller_id` que o chamador já descobriu pela ponte do catálogo (ADR-0143).

- `execute` **negado** a `anon` e `authenticated`; concedido só a `service_role`. O navegador não a
  alcança; quem chama é a edge `pulse-analise-secoes237` com `adminClient()`.
- `pulse_vendedores` mantém `org_id` e RLS; nenhuma policy foi alterada.
- Índice `pulse_vendedores_seller_dia_idx (seller_id, dia)` acompanha a função.

## Plano de envio ao Full (ADR-0235)

- **`envios_full`** — um plano por linha: `numero` sequencial por org, `status` (`rascunho`, `reservado`, `despachado`, `cancelado`), `versao` (sobe quando muda o que vai), `remessa_ml`. Um rascunho por org; `remessa_ml` única entre os não cancelados.
- **`envios_full_itens`** — PK (`envio_id`, `codigo`); cópia de produto, cor, tamanho e `item_externo_id`; `separado_em`, `conferido_em`. Índice único (`org_id`, `codigo`) enquanto `aberto`: a mesma variação nunca está em dois planos.
- Leitura por RLS da org com o módulo `reposicao` ligado; escrita só pelas RPCs `envio_full_salvar` e `envio_full_acao` (`service_role`, trava por org). `envio_full_situacao_atual()` (authenticated) devolve estoque em casa e número de anúncio vigente dos itens em plano aberto da própria org. Não mexe em `variacoes.estoque`.
- **Proteção da venda (ADR-0236, migration `20261230122833`)** — vendável = casa menos reservado (`reservado` ou `despachado`). `envios_full_push` (PK `org_id`, `codigo`; só `service_role`) é a fila durável dos SKUs cuja reserva mudou, escrita por gatilho; `enfileirado_em` nulo = falta mandar; `aplicado_em` nulo = envio ainda não confirmado (bloqueia o despacho). `envio_full_despachar` despacha ou desfaz (`service_role`). Plano despachado não muda (gatilhos). `envio_full_reservas()` (authenticated) devolve o reservado da própria org; `estoque_divergencias_abertas()` compara com o vendável; `kit_variacao_base_em_kit` recusa peça reservada.

## Reposição e pedido de compra (ADR-0207)

> Migrations `20261116231928_reposicao.sql`, `20261117004919_reposicao_acoes.sql`, `20261117020908_reposicao_entrada_lote.sql`. Aplicada em 2026-11-22.

Todas as tabelas novas têm RLS: `select` só da própria org (`org_id = current_org_id()`); `anon` e `authenticated` sem escrita (revoke all + grant select). Escrita só por `service_role` (edge `reposicao`) e pelas RPCs abaixo.

- `reposicao_config` — PK `org_id`; `prazo_dias` (1–180), `cobertura_dias` (1–365), `atualizado_por/em`. Sem linha = módulo ainda não configurado.
- `familias.multiplo_compra` — `int not null default 1`, `check >= 1`. Múltiplo de compra do produto; só admin muda (ação `definir_multiplo`).
- `fornecedores` — `id`, `org_id`, `nome`, `nome_normalizado` (caixa e acento), `cnpj` opcional (14 dígitos); `unique (org_id, nome_normalizado)` e `unique (id, org_id)` (alvo das FKs compostas).
- `reposicao_nao_repor` — `escopo` (`sku`/`cor`/`familia`) + `codigo_pai` e chave do escopo; sai da sugestão e da curva.
- `pedidos_compra` — `fornecedor_id` (FK composta com `org_id`), `status` (`rascunho`, `aprovado`, `enviado`, `parcial`, `recebido`, `saldo_encerrado`), `previsto_para`, auditoria (`criado_por`, `salvo_*`, `aprovado_*`, `enviado_em`, `alterado_*`), `ref_aprovacao` único (idempotência do aprovar). Índice único parcial: **um rascunho por (org, fornecedor)**.
- `pedidos_compra_itens` — PK `(pedido_id, codigo)`; `quantidade > 0`, `sugerida`, `recebida` (`check between 0 and quantidade`: excedente entra no estoque e fecha o item, saldo nunca negativo), `encerrado`.
- `pedidos_compra_recebimentos` — um registro por baixa: `quantidade` (o que entrou no estoque, pode passar do pedido), `referencia_externa` = a do movimento de estoque (`unique (org_id, referencia_externa)`, idempotência), `desfeito_em`.
- `reposicao_fotos` — PK `(org_id, dia, codigo)`: `estoque`, `velocidade`, `w`, `sugestao`, `urgencia`. Foto diária para comparar previsto × vendido; gravada pela `reposicao-diaria`.
- Categoria `reposicao` nas 2 CHECKs (`notificacoes_categoria_check`, `profiles_telegram_categorias_validas`). Módulo `reposicao` em `organizations.modulos_habilitados`; chave de menu `reposicao` em `allowed_menus`.

**RPCs novas** (definer, só `service_role`; travam o pedido primeiro, depois fornecedor, depois variações): `reposicao_recalcular_status`, `reposicao_receber` (baixa no pedido), `reposicao_desfazer_recebimentos`, `reposicao_validar_pedido`, `reposicao_salvar_rascunho`, `reposicao_editar_pedido`, `reposicao_encerrar_saldo`, `reposicao_reabrir_saldo` e `registrar_entrada_lote` (várias cores numa transação, com pedido).

**Assinaturas alteradas:** `registrar_entrada(..., p_pedido_compra uuid default null)`; `importar_nota_compra(p_org, p_user, p_nota, p_itens, p_pedido_compra uuid default null, p_vincular_cnpj boolean default false)`; `desfazer_nota_compra` agora desfaz também a baixa no pedido. Sem os parâmetros novos o comportamento é o anterior.

## Acesso de agentes (ADR-0210)

> Migration `20261122203018_agente_conexoes.sql`. Aplicada em 2026-11-22. Guia: [acesso-de-agentes.md](acesso-de-agentes.md).

### `agente_conexoes`

Uma linha por chave de agente. A chave nunca é guardada: só o hash.

- `id` uuid PK; `org_id` uuid, FK `organizations(id)` **on delete cascade**; `nome` (1–60 caracteres); `prefixo` (8 hex, identifica a chave na tela); `hash` **unique** (SHA-256 da chave); `criada_por` uuid, FK `auth.users(id)` **on delete set null** (a conexão é da organização: apagar quem criou não é bloqueado, e a coluna fica nula); `criada_em`; `expira_em` (nulo = vale até revogar, desde `20261124021820_agente_conexoes_sem_validade.sql`, ADR-0210 Emenda 1); `revogada_em`; `ultimo_uso_em`; `permissoes` text[] not null default `'{margens,catalogo}'`, check `permissoes <@ '{margens,catalogo,vendas,ads}' and cardinality(permissoes) >= 1` (Emendas 6 a 8 da ADR-0210: migrations `20261126125330`, `20261129232437` e `20261130151755`; `vendas` e `ads` nunca entram por omissão).
- `check (expira_em > criada_em and expira_em <= criada_em + interval '366 days')` (com `expira_em` nulo o check não reprova).
- `unique (org_id, id)`: alvo da FK composta da auditoria. Índice `(org_id, criada_em desc)`.

### `agente_chamadas`

Auditoria: uma linha por chamada de ferramenta.

- `id` bigint identity PK; `org_id`; `conexao_id`; `ferramenta`; `alvo` (nulo ou identificador canônico; nunca texto livre); `resultado`; `criado_em`.
- **FK composta** `(org_id, conexao_id)` → `agente_conexoes (org_id, id)` **on delete cascade**: a chamada nunca aponta conexão de outra organização.
- Índices `(org_id, criado_em desc)` e `(conexao_id, criado_em desc)` (cascade e últimas chamadas).

### RLS sem policy (de propósito)

Ambas têm RLS ligada, **nenhuma policy**, e `revoke all` de `anon` e `authenticated` (o default do Supabase concede ALL, inclusive `TRUNCATE`, que a RLS não cobre). Resultado: nenhum acesso pelo PostgREST com JWT de usuário. Só as edges `agentes` e `agente-conexoes` (service role) leem e gravam, e toda consulta delas leva o `org_id`. A tela do administrador lê pela edge, não pelo cliente Supabase.

## Views salvas de qualquer tela (ADR-0219)

### `telas_views`
Generaliza `publicados_views` (ADR-0218, apagada em 06/12) para todas as telas com lista filtrável: mesmas colunas, regras, RLS e grants, mais `tela` (texto `^[a-z0-9-]{1,40}$`, sem lista fechada; ex.: `publicados`). Nome único e favorita única por **usuário + org + tela**. Grants por coluna: insert `org_id, tela, nome, config`; update `nome, config, favorita` (`tela` não muda). RPC `telas_view_favoritar(p_org, p_tela, p_id)`: valida o formato de `p_tela`, advisory lock por usuário+org+tela, trava a linha alvo da mesma tela. Criada em 06/12 copiando `publicados_views` com `tela = 'publicados'` (mesmos ids); `publicados_views` e a RPC `publicados_view_favoritar` saíram na migration-portão `20261206093251` (trava as tabelas e aborta se divergirem; teste `supabase/tests/drop_publicados_views.sql`). Teste: `supabase/tests/telas_views.sql`.

## Frete de devolução lido na fatura (ADR-0231)

### `ml_envio_fatura`
Migration `20261228135945`. Uma linha por envio com devolução; PK `(org_id, envio)`, em que `envio` = `coalesce(shipping_id, pack_id, order_id)` de `ml_vendas`. `cobrado` (frete de ida), `cancelado` (cancelamento dele) e `devolucao` (tarifa de devolução) em reais, nulos até a primeira leitura completa; `com_venda`, `order_ids`, `pendente`, `tentada_em` e `proxima_em` controlam a fila. Escrita só pela edge `ler-frete-fatura` (service role); leitura por membro da org (RLS).

As telas não leem a tabela: usam o campo calculado `ml_vendas.frete_fatura` (`{cobrado, cancelado, devolucao, com_venda}` ou nulo = fatura não lida). Funções só de `service_role`: `frete_fatura_pendentes`, `frete_fatura_gravar`, `frete_fatura_revisar`. Teste: `supabase/tests/frete_devolucao_fatura.sql`.

## Estoque diferente do Mercado Livre (ADR-0234)

### `estoque_divergencias`
Migration `20261229183524`. Um caso por anúncio e SKU com saldo diferente no ML; no máximo um aberto (unique parcial `(org_id, item_externo_id, codigo) where resolvida_em is null`). `saldo_local` e `saldo_ml` são os da última leitura; `primeira_rodada` e `ultima_rodada` identificam as rodadas; `avisada_em` nulo = só a primeira leitura; `resolvida_em` e `resolucao` (`igualou`, `fora_de_escopo`) andam juntas. Índice parcial `(org_id, codigo_pai)` dos abertos para a `reconciliar-estoque`. Escrita só por service role; leitura por membro da org (RLS).

RPC `estoque_divergencias_abertas()` (invoker, só `authenticated`): casos avisados e abertos, com o saldo de agora da família canônica em `saldo_local` e `ultima_rodada` em `conferida_em`; omite o que já igualou e SKU sem variação local. Teste: `supabase/tests/estoque_divergencias.sql`.

## Envios: prazo de despacho e reputação (ADR-0217)

Escrita só pela edge `envios-despacho` (service role); leitura por membro da org (RLS `org_id = current_org_id()`).

### `envios_despacho`
1 linha por envio (`org_id, shipping_id` = pk). `prazo` (`expected_date` do `/sla`, provisório enquanto buffered), `sla_status` (sinal oficial: `delayed` = atrasado, não necessariamente com efeito na reputação), `sem_impacto` (`true` não afeta, `false` pode afetar, `null` sem classificação), `entregue_em` (`/history`), `punido_em` (`/delays`), `detectada_em`, `historico` (punição anterior a `envios_conta.ativado_em`: sem Telegram e sem badge), `notificado_em`, `cancelado`, `final` (sai da varredura).

### `envios_conta`
1 por org: `agenda` (última leitura, por dia da semana: `work`, `corte`, `limite`), `agenda_semana` (sem uso desde 23/12/2026), `agenda_tipo`, `reputacao` (`level_id` + `metrics`), `reputacao_nivel`, `ativado_em`, `sincronizado_em`, `erro`.

### `envios_visto`
1 por usuário: `visto_em` da última abertura da aba Envios (badge por usuário).

### RPCs
- `envios_listar(p_desde)` (invoker): 1 linha por venda (Agências/Correios) com o estado do envio.
- `envios_badge()` (invoker): vendas com atraso não histórico que pode afetar a reputação (`sem_impacto` diferente de `true`), detectadas depois do `visto_em` do usuário.
- `envios_marcar_visto()` (definer): grava `now()` e devolve a visita anterior.
- `envios_candidatos(p_org, p_limite)` (definer, só service role): envios de 60 dias sem linha, não finais ou com atraso sem classificação.
