# Referência — Edge Functions

> **Tipo:** Reference (Diátaxis). As 76 Edge Functions Deno do PubliAI (`supabase/functions/`).
> `verify_jwt` é extraído de `supabase/config.toml` (verdade de configuração). Trigger e
> idempotência vêm do código de cada `index.ts`. Termos em [glossario.md](glossario.md);
> deploy em [../how-to/deploy-e-migrations.md](../how-to/deploy-e-migrations.md).

## Como ler o `verify_jwt`

- **`true`** → o gateway do Supabase exige um JWT Supabase válido **antes** de executar a
  função. Usado por chamadas do frontend (token do usuário logado).
- **`false`** → função pública; ela mesma autentica: assinatura QStash
  (`verificarAssinatura`), JWT lido na mão (`requireUser`), ou endpoint público (OAuth/webhook).
- Funções **não listadas** no `config.toml` assumem o **default `true`**.

## Tabela-resumo

| Função | verify_jwt | Trigger | Idempotente |
|---|---|---|---|
| **OAuth / conexão ML** ||||
| ml-oauth-start | false | HTTP (JWT manual) | não |
| ml-oauth-callback | false | Redirect OAuth do ML | não |
| ml-oauth-claim | false | HTTP (JWT manual) | não |
| ml-oauth-disconnect | false | HTTP (JWT manual) | sim |
| **Ingest de planilha** ||||
| ingest-lote | true | HTTP (frontend) | não |
| upload-imagens-lote | true | HTTP (frontend, FormData) | não |
| **Processamento / publicação** ||||
| process-familia | false | QStash worker | sim (claim atômico) |
| publicar-familias | true | HTTP (frontend) | não |
| publish-familia-ml | false | QStash (fila serial) | sim (reusa picture_ids) |
| update-familia-ml | false | QStash (fila serial); em lote `origem='manual'` (Adicionar variação) **recusa** cor desmarcada já no ar — família `erro`, nada enviado ao ML (adendo 2 do ADR-0129; v171, 12/11/2026) | sim |
| publicar-split-ml | false | QStash (fila serial) | sim (item cravado cedo) |
| publicar-anuncio | false | QStash (fila serial por canal) | sim (claim atômico por canal) |
| regenerar-copy-familia | false | HTTP (JWT manual) | não |
| definir-categoria-familia | true | HTTP (frontend) | não |
| atributos-familia | true | HTTP (frontend) | não |
| vincular-catalogo | false | QStash (delay 10min) | sim (upsert) |
| **Remoção / reprocessamento** ||||
| remover-publicado | false | HTTP (JWT manual) | sim (guarded) |
| excluir-lote | true | HTTP (frontend) | não |
| excluir-familia | true | HTTP (frontend) | não (DELETE condicional) |
| reprocessar-familia | false | HTTP (JWT manual) | sim (guard de status) |
| retentar-catalogo | false | HTTP (JWT manual) | sim (re-enfileira vincular-catalogo) |
| invalidar-cache-cor | true | HTTP (frontend) | não |
| reconciliar-user-products | false | HTTP (JWT manual, admin) | sim (upsert atômico) |
| reconciliar-convergencia-up | false | QStash schedule | sim (claim atômico) |
| **Estoque (ADR-0094, Bloco A)** ||||
| sincronizar-estoque | false | QStash (fila serial por org) | sim (push absoluto) |
| reconciliar-estoque | false | QStash schedule | sim (ledger e fila `envios_full_push`, ADR-0236) |
| confirmar-publicacao-ml | false | QStash (atraso, fora da fila serial; ADR-0195) | sim (claim por `enviado_em` e tentativa) |
| **Estoque (ADR-0094, Bloco B — módulo pago)** ||||
| cadastrar-produto | **true** | HTTP (frontend) | sim (guard 409 + ref no estoque inicial) |
| entrada-estoque | **true** | HTTP (frontend) | sim (`ref` de idempotência obrigatória) |
| ajustar-estoque | **true** | HTTP (frontend, **admin**) | sim (`ref` por item: `ajuste:{ref}:{codigo}`) |
| excluir-produto | **true** | HTTP (frontend, **admin**) | sim (delete por `codigo_pai`; repetir devolve 404) |
| adicionar-variacoes-familia | **true** | HTTP (frontend, **admin**) | sim (idempotência por `chave_cadastro`, D-8) |
| importar-nota-compra | **true** | HTTP (frontend) | sim (advisory lock por `org+chave`; `ref` do ledger `nfe:{chave}:{nItem}:{codigo}`) |
| desfazer-nota-compra | **true** | HTTP (frontend, **admin**) | sim (repetir devolve `jaEstava: true`) |
| inventario | **true** | HTTP (frontend; leituras membro, `salvar`/`confirmar` **admin**) | sim (`salvar` por versão; `confirmar` por movimento com ref do inventário) |
| criar-kit-vinculado | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222)) | sim (idempotência por `chave_cadastro`, 1 por kit) |
| fotos-base-kit | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222)) | sim (só leitura) |
| varrer-anuncios-orfaos | false | HTTP (frontend, **admin**, JWT manual) ou QStash (schedule diário → 1 job `{orgId}` por org; aviso Telegram só ao dono) | sim (só leitura: ML + banco, nada escrito) |
| varrer-familias-presas | false | QStash (schedule a cada 10 min; assinatura presa à URL da edge, ADR-0226) | sim (só marca `erro` com guarda de `status` + `publicando_desde`; também finaliza lote `publicando` parado há 10 min, emenda ADR-0227; nada escrito no ML) |
| reposicao | **true** | HTTP (frontend; `GET` e ações de membro; `aprovar`, `salvar_config` e `definir_multiplo` **admin**; gate `reposicao`) | sim (`aprovar` por `ref` em `ref_aprovacao`; demais por estado/chave única) |
| **Preço por Variação (ADR-0161)** ||||
| migrar-preco-por-variacao | **true** | HTTP (frontend) | sim (dispara migração UPtin no ML) |
| acompanhar-migracao-pxv | false | QStash worker | sim (polling e finalização de migração) |
| **Kit Virtual (ADR-0154)** ||||
| buscar-componentes-kit-virtual | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222)) | sim (leitura) |
| preview-kit-virtual | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222)) | sim (leitura + IA opt-in) |
| criar-kit-virtual | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222)) | sim (idempotência por `chave_cadastro`) |
| encerrar-kit-virtual | **true** | HTTP (frontend, **admin**) | sim (kit já `closed` responde sucesso) |
| subir-foto-kit-virtual | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222)) | sim (upload puro, sem escrita em banco) |
| gerar-capa-kit-virtual | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222), módulo `imagem_ia`) | sim (por `request_id` em `kit_variacao_imagens`) |
| **Kit com variação (ADR-0200) — implementado na branch, módulo `kit_variacao` desligado** ||||
| criar-kit-variacao | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222; `kit_id`/Montar mais e `so_em_kit` só admin), módulo `kit_variacao`) | sim (idempotência por `chave_cadastro` + `pedido_hash`) |
| gerenciar-kit-variacao | **true** | HTTP (frontend, **admin**, módulo `kit_variacao`) | sim (`chave_cadastro` + `pedido_hash` + CAS de `kits_variacao.versao`) |
| gerar-texto-kit | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222), módulo `kit_variacao`) | não (cada chamada consome IA e grava uma prévia) |
| preco-avulso-kit | **true** | HTTP (frontend, módulo `kit_variacao` ou `estoque`) | sim (só leitura no ML, nada gravado) |
| fotos-pecas-kit | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222), módulo `kit_variacao`) | sim (só leitura no ML, nada gravado) |
| gerar-capa-kit-unidades | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222), módulo `imagem_ia`) | sim (por `request_id` em `kit_variacao_imagens`) |
| gerar-foto-kit | **true** | HTTP (frontend, **admin ou `criar_kits`** (ADR-0222), módulos `kit_variacao` e `imagem_ia`) | sim (por `request_id` em `kit_variacao_imagens`) |
| kit-transferencia | false | QStash worker | sim (claim por `execucao_token`; um passo por invocação) |
| kit-reposicao | false | QStash worker | sim (decisões versionadas por `sku_politica_kit.versao`) |
| **Fiscal (ADR-0135)** ||||
| sincronizar-fiscal-ml | false | QStash worker | sim (upsert POST→409→PUT por SKU) |
| sincronizar-marca-ml | false | QStash worker (enfileirado pelo Editar marca) | sim (versão + lease; SKU certo é pulado) |
| atualizar-marca-familia | true | HTTP (JWT, admin ou suporte full) | sim (RPC transacional) |
| atualizar-fiscal-familia | true | HTTP (frontend) | sim (upsert dos campos, `familiaId` idempotente) |
| sugerir-ncm | true | HTTP (frontend) | sim (leitura/IA; nunca grava) |
| **Faturamento (vendas/perguntas/devoluções)** ||||
| ml-webhook | false | Webhook do ML | sim (dedup) |
| sync-venda | false | QStash worker | sim (upsert) |
| sync-pergunta | false | QStash worker | sim (upsert) |
| sync-mensagem | false | QStash worker | sim (upsert) |
| posvenda-detalhe | true | frontend (JWT, ADR-0192) | sim (só leitura no ML) |
| posvenda-acao | true | frontend (JWT, ADR-0192) | sim (operacao_id + trava por recurso em ml_posvenda_acoes) |
| posvenda-anexo | true | frontend (JWT, ADR-0192) | não (upload; sem efeito até a ação). Destino `mensagem_pack` (upload por pack) e download por POST `{pack_id, filename}` (emenda 07/11) ou `{claim_id, filename}` (anexo do histórico da reclamação, 14/11: confere o anexo em `claims/{id}/messages` e baixa por `claims/{id}/attachments/{filename}/download`) |
| marcar-mensagens-lidas-ml | true | frontend (JWT, ADR-0192) | sim (lida_ml_em monotônico) |
| sync-devolucao | false | QStash worker | sim (upsert) |
| responder-pergunta | true | HTTP (frontend) | não |
| responder-mensagem | true | HTTP (frontend) | não |
| sugerir-resposta-pergunta | true | HTTP (frontend) | não (stateless) |
| backfill-faturamento | false | HTTP (JWT) **ou** QStash schedule (legado) **ou** QStash fan-out por org atrás de `FANOUT_BACKFILL` (ADR-0173, ativo em produção desde 28/09) | sim (upsert; posse + CAS do cursor no modo fan-out) |
| reconciliar-faturamento | false | QStash schedule (legado) **ou** QStash fan-out por org atrás de `FANOUT_RECONCILIAR` (ADR-0173, ativo em produção desde 28/09) | sim (upsert; posse + CAS do cursor no modo fan-out) |
| **Monitoramento / alertas** ||||
| monitorar-moderados | false | HTTP (JWT manual) ou QStash | sim |
| conferir-estoque-ml | false | QStash schedule a cada 6 h (sem body → uma mensagem por organização): compara o saldo de cada SKU com o anúncio no ML, só leitura, e avisa a diferença que se repete em duas rodadas (ADR-0234) | sim (rodada = slot de 6 h do agendamento) |
| ler-frete-fatura | false | QStash schedule de hora em hora (sem body): lê na fatura do ML o frete dos envios com devolução, até 4 chamadas por rodada, uma loja por chamada (ADR-0231) | sim (regrava a linha do envio) |
| notificar-liberacao | false | QStash schedule | sim (1×/dia BRT) |
| **Notificação gerencial e bot (ADR-0190)** ||||
| notificar-carrinho | false | QStash worker (job `{orgId, chave}`) + schedule `*/5` com `{"varrer":true}` | sim (linha `notificacao_carrinho` + reserva por chave/chat; no máximo 1 mensagem por carrinho) |
| resumo-diario | false | QStash schedule `0 11 * * *` (sem body) → 1 job `{orgId, dia}` por org | sim (chave por dia) |
| envios-despacho | false | QStash schedule `0 10 * * *` `{tipo:'agenda'}` e `0 11-23,0,1 * * *` `{tipo:'varredura'}` (sem orgId) → 1 job `{orgId, tipo}` por org com ML; agenda/reputação/atrasos (classifica `sem_impacto`)/aviso preventivo e categoria `envios` (ADR-0217) | sim (chaves `envios_agenda`, `envios_punidas`, `envios_preventivo`, `envios_cor` por org) |
| reposicao-diaria | false | QStash schedule `30 11 * * *` (sem body) → 1 job `{orgId, dia}` por org com módulo `reposicao`; grava `reposicao_fotos` e notifica `reposicao` (ADR-0207) | sim (pk da foto + chave `reposicao:<org>:<dia>`) |
| telegram-bot | false | webhook do Telegram (header `X-Telegram-Bot-Api-Secret-Token`) + QStash worker + schedule `*/5` com `{"varrer":true}` | sim (PK `bot_id, update_id`; lease de 60 s) |
| **Pulse (ADR-0119)** ||||
| pulse-coletar | false | HTTP (JWT manual) ou QStash schedule (legado) **ou** QStash fan-out por org atrás de `FANOUT_PULSE` (ADR-0173, ativo em produção desde 28/09) | sim (upsert por dia; `preco_caiu` uma vez por produto/par de preços/dia UTC; posse + CAS do cursor no modo fan-out) |
| pulse-adicionar | true | HTTP (frontend) | sim (upsert por cpid) |
| pulse-sonar-vendas | true | HTTP (frontend) | sim (leitura + grava `sonar_snapshots`; cache Redis 7d por termo) |
| pulse-sonar-visitas | true | HTTP (frontend) | sim (leitura; cache Redis 24h por item) |
| pulse-analise-secoes237 | true | HTTP (frontend) | sim (leitura; demanda do nicho por vendedor, ponte pelo catálogo) |
| **Promoções (ADR-0170)** ||||
| sincronizar-promocoes | false | QStash (fan-out por org) **ou** HTTP (JWT do usuário) | sim (reserva de rodada + `deduplicationId`; etapa `descoberta` com posse pela rodada da lista). Leituras em fila única, `flowControl` `sincronizar-promocoes`; `failureCallback` no próprio worker solta a reserva (emenda ADR-0170, 2026-12-29) |
| **Ads (ADR-0179, emenda 2026-10-20)** ||||
| ads-campanhas | true | HTTP (frontend, JWT do usuário) | sim (só leitura; cache Redis 10 min por org) |
| ads-metricas | true | HTTP (frontend, JWT do usuário) | sim (só leitura; cache Redis 300 s por chave de leitura) |
| **Operações em massa (ADR-0174) — código pronto, deploy pendente** ||||
| operacoes-massa | false | HTTP (JWT do usuário, criação) **ou** QStash (`executar`/`conferir`) | sim (claim por item + `deduplicationId`) |
| *(ADR-0212, proposto; implementado na branch, pendente de merge e deploy)* `sincronizar-promocoes`, `operacoes-massa` (validar, simular, executar, reajuste), `resumo-diario` e `agentes` (resumo compartilhado) leem `configuracoes.piso_planilha` uma vez por execução (erro de leitura falha a execução; linha ausente = `liquido`). Com `preco_venda`: semáforo compara o preço pago com `PRECO`; "até onde ir" = `max(PRECO, menor preço que cobre o custo)` dentro da faixa e com a trava de R$ 19; projeção grava `modo_piso` e não é reaproveitada em outro modo; reajuste e atacado seguem a mesma régua; resumo gerencial compara o valor pago por unidade com `PRECO`. Org no modo `liquido` não muda ||||
| *(emenda ADR-0196, 2026-11-30)* `operacoes-massa` (reajuste): anúncio de catálogo e par de catálogo entram. O preview acrescenta a linha-par (`operacoes_massa_itens.par_de` = MLB do normal) com o mesmo alvo, sem cadastro próprio; `reajuste_reivindicar` só a libera depois do normal; a trava de oferta olha os dois MLBs; propagação do preço pelo ML aparece na mensagem do item ||||
| *(emenda ADR-0174, 2026-11-09)* `operacoes-massa`: 400 `OFFER_SIBLING_CREATION_IN_PROCESS` na adesão (ML propagando a oferta de um anúncio irmão, ex.: pai legado → cópias de catálogo) relê a campanha — participando → `ja_estava`; convidado → `bloqueado` (oferta fixa mantém a etapa); releitura com falha → `erro`. v51 ||||
| *(emenda ADR-0174, em produção desde 2026-11-07)* `operacoes-massa` recusa aderir e `alterar_preco` abaixo de R$ 19 em qualquer tipo (`PRECO_MIN_PROMOCAO`, `_shared/promocoes/projecao.ts`); `precoAvaliado` sobe para R$ 19 quando a faixa alcança; `contar` deixa convidado abaixo do piso fora da contagem. Versões: `operacoes-massa` v44, `sincronizar-promocoes` v38, `ads-campanhas` v21, `ads-metricas` v9, `coletar-ads-ml` v26, `coletar-trafego-ml` v25, `publicar-familias` v59, `reconciliar-convergencia-up` v87 ||||
| *(ADR-0194, 2026-11-04)* `operacoes-massa` ganha `etapa: 'dispensar_sugestao'`/`'reativar_sugestao'` (admin ou suporte full, módulo `promocoes`) e aceita `sugestao` na adesão, gravada em `operacoes_massa.sugestao`; `sincronizar-promocoes` grava `date_created` do ML em `ml_promocao_itens.anuncio_criado_em` ||||
| *(emenda ADR-0174, 2026-11-03)* `operacoes-massa` ganha a ação `alterar_preco` (PUT do deal_price de item DEAL participando; Reverter validado contra a origem) ||||
| *(emenda ADR-0174, 2026-11-03)* `operacoes-massa` ganha `etapa: 'simular'` (qualquer membro, só leitura, ≤ 50 anúncios): líquido exato num preço escolhido via `criarProjecaoExata` ||||
| *(2026-11-15)* `operacoes-massa` ganha `etapa: 'unitario_kit'` (qualquer membro, só leitura, ≤ 10 anúncios): kit vinculado (ADR-0151) → anúncio avulso da base, preço `price` vivo do `/items/bulk`, mesmo desconto % do kit e conta exata via `criarProjecaoExata`. Alimenta o bloco "Produto unitário" do Aderir. Não é kit / base com mais de um anúncio → item fora da resposta. *(2026-12-01)* Troca a simulação pelo preço de hoje do avulso: lê `/sale_price` (`lerSalePriceML`) e devolve `preco_atual` + `preco_regular` (o "de" em promoção; null = sem promoção); pedido só exige `ml_item_id`. A tela compara o kit com N × `preco_atual` *(2026-12-16)* Kit Virtual publicado: se não for kit vinculado, devolve `{ ml_item_id, pecas: [{ item_id, codigo, quantidade, preco_atual, preco_regular }] }` (`preco_atual` null = peça sem leitura) (peças de `kits_virtuais_componentes`, sem `preco_atual` no topo para a aba antiga esconder o bloco); peça sem anúncio local → item fora da resposta. ||||
| *(ADR-0178, em produção desde 2026-10-04)* `operacoes-massa` ganha `etapa: 'preview'`/`'confirmar'`/`'retomar'` do reajuste de preço; `publicar-familias` devolve `recusadas`; `migrar-preco-por-variacao` reserva por RPC ||||
| *(ADR-0196 Fatia 1, em produção desde 2026-11-07, v42)* `operacoes-massa` reajusta com oferta e atacado: "Definir preço R$", passos duráveis com `lease_token`, faixas de atacado; `publish-familia-ml`/`update-familia-ml` aplicam faixa sobre o preço de cada item ||||
| **Tráfego e oferta (ADR-0172, Fatia 2b)** ||||
| coletar-trafego-ml | false | QStash (fan-out por org + cadeia de continuações) | sim (posse + CAS do cursor, `ok` nunca vira `falha`, `deduplicationId`) |
| **Ads por grupo (ADR-0172, Fatia 2c)** ||||
| coletar-ads-ml | false | QStash (fan-out por org + cadeia de continuações) | sim (posse + CAS do cursor, o mais recente vence por `coletado_em`, `deduplicationId` com prefixo `ads:`) |
| **Token ML (ADR-0171)** ||||
| renovar-tokens-ml | false | QStash schedule | sim (lock Redis do ADR-0012; conexão já renovada só é pulada) |
| **Status / métricas / viabilidade** ||||
| status-publicados | true | HTTP (frontend) | sim (leitura) |
| atualizar-status-publicado | true | HTTP (frontend, admin) | sim (PUT idempotente) |
| metricas-vendas | true | HTTP (frontend) | sim (leitura) |
| analisar-viabilidade | true | HTTP (frontend) | não |
| tabela-frete-ml | true | HTTP (frontend) | sim (cache 24h; 300 s se incompleta) |
| ler-anuncio-calculadora | true | HTTP (frontend) | sim (somente leitura, sem cache) |
| buscar-categorias-ml | true | HTTP (frontend) | sim (leitura) |
| calcular-tarifa-ml | false | HTTP (JWT manual) | sim (cache 6h; 300 s se estimated) |
| **Acesso / usuários** ||||
| platform-admin | true | HTTP (frontend, super-admin ativo) | leituras; fechamento idempotente por org/competência |
| materializar-metricas | false | QStash schedule | sim (upsert por org/mês) |
| fechar-mes-plataforma | false | QStash schedule `0 9 1 * *` (sem body) → 1 job `{orgId, month, run_id}` por org + aviso `{aviso, month, run_id, orgIds}` (atraso 5 min); manual `{month, dry_run}` | sim (close devolve o statement existente; aviso 1×/competência por índice único) |
| usuarios | true | HTTP (frontend, admin; `set_permissoes` grava `profiles.permissoes`, ADR-0222) | sim (upsert/idempotente) |
| suporte | true | HTTP (frontend) | transições condicionais; início/renovação atômicos na RPC |
| extensao | true | HTTP (extensão Chrome, JWT do usuário) | leituras e upserts por chave; contadores incrementais |
| **Acesso de agentes (ADR-0210, fatia 1) — no ar desde 2026-11-22** ||||
| agentes | **false** | HTTP (servidor MCP; autenticação própria por chave de agente `Authorization: Bearer pai_…`) | leitura pura (só grava auditoria e `ultimo_uso_em`) |
| agente-conexoes | true | HTTP (frontend; **admin** fora de suporte; gate `agentes`) | `revogar` sim; `criar` não (cada chamada gera uma chave) |
| **Galeria da cor por IA (ADR-0201, implementada, aguardando validação real)** ||||
| galeria-fatos | true | HTTP (frontend) | sim (upserts por chave; ficha remontada a cada ação) |
| galeria-roteiro | true | HTTP (frontend) | sim (aprovação por RPC condicional) |
| galeria-gerar | true | HTTP (frontend) | sim (`pedido_id` repetido devolve o que já existe) |
| galeria-imagens | true | HTTP (frontend) | sim (`confirmar_exibicao` idempotente) |
| galeria-pendentes | true | HTTP (frontend) | sim (só leitura) |
| galeria-aprovar | true | HTTP (frontend) | sim (RPC `galeria_aprovar_imagem`; caminho de upload novo a cada preparo) |
| galeria-aplicar | true | HTTP (frontend, só admin) | sim (RPCs atômicas; queda retomável pelo despachante) |
| galeria-despachante | false | QStash schedule `* * * * *` | sim (recomeça pela cabeça das consultas) |
| galeria-worker | false | QStash (fila de geração) | sim (uma fase por mensagem, decidida pela linha) |
| galeria-aplicar-worker | false | QStash (fila serial `publish-ml-<user_id>`) | sim (uma fase por mensagem, decidida pela linha) |
| galeria-retencao | false | QStash schedule `0 7 * * *` | sim (só apaga o que nenhuma linha cita) |
| **Utilitário** ||||
| hello | false | HTTP (smoke test) | sim |
| lead-landing-telegram | false | Webhook do FormSubmit (landing) | não (reenvio duplica o aviso) |

`platform-admin` concentra carteira, métricas, condições, prévia/fechamento, demonstrativos,
conciliação, consumo Pulse e auditoria da central. A função autentica novamente no servidor e usa
o cliente `service_role` apenas para chamar repositórios/RPCs escopados pela organização; consultar
a central não cria uma sessão de suporte. Ações: `wallet` (carteira paginada com totais agregados,
em 1 chamada — substitui as antigas `overview`/`list`), `organization`, `metrics`, `terms`,
`save_terms`, `save_unit_prices` (só Sonar/Imagem IA, vigência na competência aberta; `409` se o termo-base mudou — emenda 2026-11-08 ao ADR-0155), `preview`, `close`, `statements`, `statement`, `reconcile_revenue`, `pulse_usage`,
`extensao_usage` (ADR-0189 Task 25: análises do mês por tipo de página e por pessoa, dias com uso, vínculos de produto da org e erros de leitura agrupados, de `extensao_uso_diario`/`extensao_erros_leitura`/`extensao_vinculos`; aba "Extensão" no detalhe da organização),
`audit`. `close` sem condição comercial vigente devolve `422` com `code: 'commercial_terms_required'`
(ADR-0158 §1). Cada organização de `wallet`/`organization` traz `next_terms_starts_on`: o início da
próxima vigência (`AAAA-MM-01`) quando o mês pedido não tem condição vigente mas já existe contrato
para um mês futuro (ADR-0155) — `null` quando há condição vigente, quando não existe contrato ou
quando a prévia falhou. `wallet.totals` traz o recorte `orgs_future_terms`. **Deploy antes do
frontend**: a tela usa esse campo para não acusar ausência de contrato. Ver o [guia de operação](../how-to/central-organizacoes.md), o
[ADR-0155](../decisions/0155-central-organizacoes-cobranca-auditavel.md), o
[ADR-0158](../decisions/0158-central-carteira-agregada-e-pendencias.md) e o
[ADR-0159](../decisions/0159-central-cache-mensal-materializado.md) (Fase 3 do plano de
performance: `platform_org_month_metrics` cacheia meses fechados; `readOrgMetrics`
(`_shared/platform-admin/metrics-repository.ts`) faz o read-through/invalidação sozinho — o job
abaixo só pré-aquece) e o [ADR-0165](../decisions/0165-faixas-regressivas-por-organizacao.md)
(`terms` passa a ter `revenue_bps_t1..t4` no lugar de `revenue_bps`; `preview`/`close` ganham
`applied_bps`/`applied_tier` — a faixa efetivamente aplicada naquele mês).

`materializar-metricas` pré-aquece `platform_org_month_metrics` para todas as organizações: para
cada uma, materializa (`materializeRecentMonths`) os últimos 6 meses fechados que estiverem ausentes
ou com a validação `(count, atualizado_em, tax_config_stamp)` invalidada. Sem este schedule o
sistema continua correto — o read-through de `readOrgMetrics` materializa sob demanda no primeiro
acesso — ele só evita que esse primeiro acesso pague o cálculo completo.

`tax_config_stamp` assina também a lista de `aliquotas_vigencia` ([ADR-0208](../decisions/0208-aliquota-com-vigencia.md)). O imposto da venda na Central, no relatório mensal e no Telegram gerencial usa a vigência da data da venda (`date_closed`, ou `date_created`). Falha ao ler as vigências marca `configErrored`: o mês não é materializado e o gerencial sai sem lucro. A alíquota atual não é aplicada em silêncio. Publicar, calculadora, kits e promoções continuam na alíquota atual.


## Schedules do QStash (cron + body)

Só existem dentro do QStash — **não há schedules-as-code neste repositório**. Esta tabela é a
referência para auditar e recriar. Mantê-la atualizada ao mexer em qualquer cron.

| Função | Cron (UTC) | Body | Retries |
|---|---|---|---|
| `reconciliar-convergencia-up` | `*/15 * * * *` | *(sem body)* | 3 |
| `backfill-faturamento` | `30 6 * * *` | `{"dias":7}` | 3 |
| `monitorar-moderados` | `0 */6 * * *` | *(sem body)* | 3 |
| `reconciliar-faturamento` | `0 * * * *` | *(sem body)* | 3 |
| `ler-frete-fatura` (ADR-0231) | `23 * * * *` | *(sem body)* | 0 — scheduleId: `ler-frete-fatura` (`scripts/qstash-agendar-frete-fatura.ts`) |
| `notificar-liberacao` | `0 11 * * *` | *(sem body)* | 3 |
| `resumo-diario` (ADR-0190) | `0 11 * * *` | *(sem body)* | 1 — scheduleId: `scd_5BZmTcwbjRDRUsmaiUL28CDs27dg` |
| `envios-despacho` (ADR-0217) | `0 10 * * *` | `{"tipo":"agenda"}` | 3 — scheduleId: pendente (criar no deploy) |
| `envios-despacho` (ADR-0217) | `0 11-23,0,1 * * *` | `{"tipo":"varredura"}` | 3 — scheduleId: pendente (criar no deploy) |
| `reposicao-diaria` (ADR-0207) | `30 11 * * *` | *(sem body)* | 3 — scheduleId: `scd_4p1BMbhgML2WiFa8eTb3Fq6CXC6b` |
| `notificar-carrinho` (ADR-0190) | `*/5 * * * *` | `{"varrer":true}` | 1 — scheduleId: `scd_53L5dtdTKEUJGpP8rwkTGCyzqLc3` |
| `telegram-bot` (ADR-0190) | `*/5 * * * *` | `{"varrer":true}` | 1 — scheduleId: `scd_51zTvvr5we53EmcYgemFDjUxntpR` |
| `varrer-anuncios-orfaos` (2026-11-16) | `0 11 * * *` | *(sem body)* | 3 — scheduleId: `scd_5qDkzzyJFMmwxhAunNEdf4Em8MUx` |
| `varrer-familias-presas` (ADR-0226) | `*/10 * * * *` | `{}` | 3 — scheduleId: `scd_51E1tWKw7TRcDTB8SqJT6ke7oc9H` (criado 2026-12-16; 1ª rodada 200) |
| `reconciliar-estoque` | `30 12 * * *` | `{}` | 3 |
| `conferir-estoque-ml` (ADR-0234) | `45 5,11,17,23 * * *` | *(sem body)* | 1 — scheduleId: `conferir-estoque-ml` (`scripts/qstash-agendar-conferir-estoque.ts`; criar no deploy). A rodada das 11:45 vem antes da `reconciliar-estoque` de propósito |
| `fechar-mes-plataforma` (ADR-0193 D-10/D-11) | `0 9 1 * *` | `{}` | 3 — `scd_6DQnEroeusFMAa8hdA5215nfZgZk` (criado 2026-11-03; dry_run de 2026-10 validado em prod) |
| `materializar-metricas` | `15 7 * * *` | *(sem body)* | 3 — `scd_6SBjB6m9pTTS9LepwFWhof76U4Wg` (recriado 2026-12-01; depois do `backfill-faturamento` das 06:30) |[^materializar-metricas-sem-schedule]
| `pulse-coletar` (tier completo) | `0 9 * * *` | `{"tier":"completo"}` | 2 |
| `pulse-coletar` (tier quente) | `0 */6 * * *` | `{"tier":"quente"}` | 2 |
| `sincronizar-promocoes` | `10 9 * * *` | `{}` | 1 |
| `renovar-tokens-ml` | `40 * * * *` | `{}` | 0 (sempre responde 200; retry só martelaria `/oauth/token`) |
| `coletar-trafego-ml` | `17 9 * * *` | `{}` | 1 |
| `coletar-ads-ml` | `17 14 * * *` | `{}` | 1 |

Os schedules de `coletar-trafego-ml` e `coletar-ads-ml` (ADR-0172) foram criados em 2026-09-27:
`scd_6hhsCf2EDfohfUaikbfkRMCbNXug` (tráfego, `17 9 * * *` UTC) e `scd_7c8F3D7T64XecBkStgxwpDNuho1R`
(Ads, `17 14 * * *` UTC). O plano QStash foi migrado de Free para **Pay as You Go** nessa data — o
Free tinha teto de 10 schedules e 1.000 mensagens/dia.

Os dois schedules do `pulse-coletar` (ADR-0119) foram criados em 2026-08-16:
`scd_7whbaAZrFGPAL3JkbWsmNuYb2AVc` (completo) e `scd_5pCHsB95LbDd7cpJMLsJNK8iHNQC` (quente), body
auditado como JSON puro logo após a criação. Cron em UTC: `0 9 * * *` = 06:00 BRT.

O schedule de `sincronizar-promocoes` (ADR-0170) é `scd_5FKHhPTKCNtqp31W8nruJdVCLCRm`, criado em
2026-09-24; o cron mudou à mão para `10 */6 * * *` em 2026-09-26 (ADR-0171, item 1) para sair da
virada da hora, onde disputava o rate limit de refresh do ML com os demais crons. Em 2026-11-03 passou
à mão para **`10 9 * * *`** (1×/dia, 06:10 BRT) para cortar ~75% do custo do Redis (emenda ADR-0170 de
2026-11-03).

O schedule de `renovar-tokens-ml` (ADR-0171) é criado no deploy deste ADR, cron `40 * * * *` — o
único minuto livre de `*/15`, `30 6`, `30 12` e `10 */6` — para renovar conexões ML com token perto
de vencer fora da virada da hora.

⚠️ **Armadilha do body duplamente codificado.** O `backfill-faturamento` é o único schedule que
passa parâmetros, e ficou semanas com `body = '"{\"dias\":30}"'` — uma **string** contendo JSON,
não um objeto. O worker faz `JSON.parse` e recebia string, `dias` virava `undefined` e a janela caía
no default de 90 dias, carga que não cabe numa execução: falhava de hora em hora, calado. Ao criar
ou editar um schedule com body, conferir depois:

```bash
curl -s https://qstash.upstash.io/v2/schedules -H "Authorization: Bearer $QSTASH_TOKEN" \
  | python3 -c "import sys,json;[print(s['cron'], repr(s.get('body'))) for s in json.load(sys.stdin)]"
```

O body tem que aparecer como `'{"dias":7}'` — se vier com aspas escapadas por fora, está errado.
O worker hoje desembrulha e loga um `console.warn`, mas o schedule deve ser corrigido mesmo assim.

[^materializar-metricas-sem-schedule]: **Achado lateral (2026-09-27, durante a Task 7 do ADR-0173):**
`materializar-metricas` está listado aqui com `0 6 * * *`, mas a consulta de invocações em produção
não mostra nenhuma execução nos últimos 7 dias — o schedule provavelmente não existe (ou foi
apagado) no QStash, mesmo estando documentado. Não é bloqueador (o read-through de `readOrgMetrics`
já cobre a materialização sob demanda, ver a descrição da função acima), mas o pré-aquecimento
diário não está rodando. Confirmar com `GET /v2/schedules` e recriar se de fato ausente — fora do
escopo do ADR-0173, registrado aqui só para não se perder.
**Resolvido em 2026-12-01:** o schedule não existia mesmo; sem ele a Central recalculava 12 meses
ao abrir uma organização (lentidão de 8–10 s). Recriado às 07:15 UTC (04:15 BRT), após o
`backfill-faturamento` (06:30 UTC), que mexe em `atualizado_em` e invalidaria o cache recém-gravado.

## Fan-out por org (ADR-0173): protocolo, ativação e rollback

**Status em 2026-09-28: deployado e ATIVO em produção nas 3 funções**, com as 3 flags ligadas
(`FANOUT_BACKFILL`/`FANOUT_PULSE`/`FANOUT_RECONCILIAR=1`) e a recuperação histórica do backfill já
feita. Ativação medida por função (backfill → pulse → reconciliar), sem nenhum `CPUTime` desde a
virada — detalhes e números em
[ADR-0173 → Implantação (2026-09-28)](../decisions/0173-fanout-por-org-workers-agendados-cpu.md#implantação-2026-09-28).
ADR **Aceito** em 30/09, após validação em produção. O runbook abaixo (ativação/rollback) segue valendo tal como está — é o procedimento usado
na ativação e o que vale para reativar ou rollback. Modelo de dados em
[modelo-de-dados.md](modelo-de-dados.md#fan-out-por-org-dos-workers-agendados-adr-0173).

**Por que:** `pulse-coletar`, `backfill-faturamento` e `reconciliar-faturamento` processavam todas
as organizações numa única requisição e passaram a estourar `CPU Time exceeded` (HTTP 546, teto de
2s de CPU) — ver ADR-0173 para o diagnóstico completo.

**Protocolo:** o schedule existente vira **disparador**: publica 1 mensagem QStash por conexão ML
(`MsgOrg = { modo:'org', job, org_id, ciclo, params }`) e responde 200. Cada mensagem processa **um
lote** de tamanho fixo (produtos/pedidos/packs/claims) de **uma** org. `worker_rodadas` é a fonte da
verdade (ciclo, cursor, acumulado); cada execução toma uma posse curta (`lease`, 150s), faz o CAS do
cursor e publica a continuação (`_shared/rodada/rodada.ts`, `executarMensagem`). Pedido que falha no
upsert vira pendência em `worker_pendencias`, por org — o `backfill` só registra, o `reconciliar`
horário é quem retoma e apaga. **Guarda permanente:** o `Deno.serve` das 3 funções reconhece
`MsgOrg` (`ehMsgOrg`) **antes** de qualquer outro ramo assinado, mesmo com a flag desligada ou numa
versão futura sem o disparador — uma mensagem por org nunca é tratada como execução global,
mesmo por engano.

### Ativação (por função, ordem backfill → pulse → reconciliar)

1. `supabase secrets set FANOUT_X=1` (`X` = `BACKFILL`/`PULSE`/`RECONCILIAR`) e confirmar com
   `supabase secrets list` — `secrets set` pode gravar valor vazio em silêncio.
2. Publicar 1 disparo manual pelo QStash com o **mesmo body do schedule** (ou esperar o próximo
   schedule).
3. Antes de ativar a função seguinte, medir: `worker_rodadas` com todas as orgs `ok`/`parcial` no
   ciclo; `function_logs` com `[rodada] lote` por mensagem; **`cpu_time_used` por etapa < 1.500 ms**
   (radar, perguntas, claims, vendas, mensagens, liberações). Acima disso: desligar a flag e reduzir
   o tamanho do lote, ou abrir tarefa para a etapa que não cabe.
4. Validação em produção por 3 dias (só leitura) antes de considerar estável: 0 shutdowns
   `CPUTime`; `worker_rodadas` sem linha `rodando` com posse vencida há mais de 1h; `notificacoes`
   `pulse` com no máximo 1 linha por `(usuário, chave)`; `worker_pendencias` por org visível, sem
   crescimento.

### Rollback

1. **Normal:** `supabase secrets unset FANOUT_X`. O disparador volta ao caminho legado no próximo
   schedule. Mensagens `MsgOrg` já enfileiradas ou atrasadas continuam sendo consumidas pelo código
   novo (que permanece deployado) — não é preciso esvaziar a fila.
2. **De código** (bug no consumidor): a versão de rollback é a **legada + a guarda de `MsgOrg`**,
   nunca o commit anterior puro — sem a guarda, uma entrega tardia de `MsgOrg` seria tratada como
   execução global (no backfill, janela default de 90 dias, cara demais para uma única requisição).
3. **Limite aceito:** esgotados os 3 retries do QStash de uma mensagem, a cadeia daquela (job, org)
   para até o próximo ciclo, que a assume do zero. As pendências de pedido não se perdem (seguem em
   `worker_pendencias`). Fica visível como uma linha `rodando` com posse vencida em `worker_rodadas`.

> **Multiget do ML via `/items/bulk` (ADR-0177).** O ML desliga `GET /items?ids=` em 25/10/2026.
> Toda leitura em lote de anúncios passa por `_shared/ml/multiget.ts` (exceção: o coletor de tráfego,
> `coletar-trafego-ml`/`_shared/trafego/fiacao.ts`, primeiro a migrar, monta `/items/bulk` e lê `code ?? status_code` direto): `caminhoMultiget` monta
> `/items/bulk?ids=…&attributes=status_code,body.<campo>…` (dedup dentro da requisição — o bulk
> responde 400 ao lote inteiro com id repetido) e `comoEnvelopeAntigo` devolve o envelope antigo
> `[{code, body}]` (o 404 do bulk vem sem body; o id é recolocado pela posição). Edges afetadas
> (fecho de imports por `deno info`): as de `lerStatus` (status-publicados, sincronizar-estoque,
> publicar-split-ml, monitorar-moderados…), faturamento (sync-venda, reconciliar-faturamento…),
> kit, promoções/operações, órfãos, família UP, Pulse e PxV. **Filtros de log:** procurar
> `/items/bulk`, não mais `/items?ids=`. Escrever `/items?ids=` à mão é regressão.

> **Org arquivada (ADR-0175).** `sincronizar-promocoes` e `materializar-metricas` filtram
> `organizations.arquivada_em is null`; `notificar-liberacao`, `reconciliar-estoque` e
> `reconciliar-convergencia-up` excluem os `org_id` de `_shared/orgs-arquivadas.ts`
> (`listarOrgsArquivadas`/`filtroNotIn`). As demais rotinas (`reconciliar-faturamento`,
> `pulse-coletar`, `coletar-ads-ml`, `coletar-trafego-ml`, `monitorar-moderados`,
> `renovar-tokens-ml`, `ml-webhook`) param sozinhas: partem de `marketplace_connections`, que o
> arquivamento apaga. A wallet da Central (`_shared/platform-admin`) aceita `include_archived`
> (padrão false): arquivada só aparece na tabela com o filtro e nunca entra em totais.

---

## Módulos compartilhados (`_shared/`)

| Módulo | Provê |
|---|---|
| `auth.ts` | `requireUser(req)` — valida Bearer token contra o Supabase Auth; `requireAdmin(req)` — idem + exige `profiles.is_admin` (ADR-0060); `requireUserOrg(req)` — idem + resolve `{userId, orgId, isAdmin}` do `profiles` do chamador (403 se inativo/sem org) — identidade padrão por organização (ADR-0027); o 403 de **sessão de suporte expirada** leva o header `x-motivo: sessao_suporte` (corpo inalterado nas demais edges; a extensão lê o header, ADR-0189) |
| `cors.ts` | Headers CORS padrão (inclui `upstash-signature`) |
| `supabase.ts` | `adminClient()` (service_role) e `userClient(jwt)` (respeita RLS) |
| `queue.ts` | QStash: `enfileirarFamilia`, `enfileirarPublicacoes` (lote, substituiu `enfileirarPublicacao/Atualizacao/Split` — ver abaixo), `enfileirarVinculacaoCatalogo`, `garantirFilaSerial`, `verificarAssinatura`; **E6 (ADR-0061):** `enfileirarPublicacaoCanal`, `garantirFilaSerialCanal`, `filaCanal` — fila serial por `(canal, org)`. `enfileirarFamilias` (plural, lote #44 03/08) publica em blocos via `enfileirar-em-blocos.ts` (`Client.batchJSON`, até 100/bloco) em vez de 1 publish por família — usado por `ingest-lote` e `reprocessar-familia`, que iteram N famílias; `cadastrar-produto` fica no singular (1 família por chamada). Lógica de blocos/erro parcial (`enfileirados` no erro quando um bloco falha depois de outro já ter publicado) isolada em `enfileirar-em-blocos.ts` sem import Deno, só pra ficar testável pelo vitest do frontend. **Upsert de fila memoizado por nome** (`memoizar-por-chave.ts`, 03/08): `garantirFilaSerial`/`garantirFilaSerialCanal` faziam `queue().upsert()` 1x por item dentro dos loops (`publicar-familias` por família×canal; `despacharPushPendente` até 1000 grupos numa execução do `reconciliar-estoque`) — sempre a MESMA fila. `queues` é endpoint **com** rate limit por segundo na Upstash (publish/batch/enqueue não têm), então era o candidato real a estourar limite. Memoiza a Promise por nome de fila no isolate; falha não é memoizada (o próximo chamador refaz). **`enfileirarPublicacoes`** (lote #45, 03/08): `publicar-familias` marcava as N famílias como `publicando` de uma vez e depois enfileirava UMA POR UMA; o loop morreu no meio com 126 famílias — 68 enfileiradas e **58 presas em `publicando` sem mensagem**, invisíveis (não são `erro`, então o "Reenviar"/`reprocessar-familia` nem as alcançava) e só recuperáveis por reenfileiramento manual. Agora é 1 batch por (dono, alvo) na mesma fila serial, devolvendo os messageIds na ordem de entrada; se o batch falhar, as famílias sem mensagem viram `erro` com a causa (recuperáveis pela UI). Substituiu `enfileirarPublicacao`/`enfileirarAtualizacao`/`enfileirarSplit`, que eram idênticas exceto pelo worker de destino. |
| `nfe/*` | ADR-0181: `ler-nfe.ts` (leitor textual de NF-e SEFAZ/ERP, puro), `regras.ts` (DV da chave, CFOP aceito, conciliação, rateio em centavos, distribuição na grade), `icms-entrada.ts` (classifica o ICMS do item em ST/sem ST/exceção e sugere o CSOSN de saída; usado só pelo front, emenda D-10), `tipos.ts`. Importável pelo front e pela edge (só imports relativos folha). Usado por `importar-nota-compra` |
| `ml/*` | Integração ML: `token.ts` → `getValidAccessTokenConexao(conexao)` (token da **conexão** da org, ADR-0027; substitui o antigo `getValidAccessToken(userId)`), criar/atualizar item, descrição, concorrência, catálogo, tarifa, atacado. **`anuncio-atualizavel.ts`** (lote #45, 03/08): guard entre o GET e o PUT do UPDATE — anúncio `closed`/`inactive` ou com sub_status `deleted`/`forbidden` falha alto com a causa certa ("Anúncio removido no Mercado Livre — republique") em vez do erro cru do ML (`variations is not modifiable ... Revise os atributos da categoria`), que apontava o operador para um lugar onde não havia nada a revisar. `paused` **não** bloqueia (é o estado de quem zerou estoque, ADR-0060, e repor é o caminho de volta); status desconhecido/transitório (`under_review`) também não — fail-open deliberado, para não travar em silêncio uma atualização que funcionaria. `buscarItemML` passou a pedir `status,sub_status` no GET. |
| `ai/*` | OpenRouter: copywriter, vision (cor), título, resposta a pergunta, categoria/atributos por LLM; `modelos.ts` → `resolverModeloTexto(admin, orgId)` (ADR-0074) lê `configuracoes.ai_model_texto` da org e cai no fallback `MODELO_COPY`/env em `null`/erro (nunca propaga) |
| `canais/*` | Conector multicanal: `getConnector(canal)` + contrato + `MercadoLivreConnector`; `conexao.ts` → `resolverConexao(admin, orgId, canal)` resolve a `marketplace_connections` da org (ADR-0027); **E6 (ADR-0061):** `estado.ts` → máquina de estado por canal (`garantirAnuncioExterno`, `claimAnuncioExterno`, `decidirOperacaoCanal`); `registry.ts` suporta conectores injetáveis em teste (`registrarConectorParaTeste`); `fake.ts` conector de teste |
| `redis/*` | Client Redis + caches (cor, concorrência, tarifa) |
| `faturamento/*` | I/O de vendas/perguntas/devoluções + enriquecimento (líquido, EAN); `resolverIdentidade`/`resolverOrgPorUserId` (`io.ts`) resolvem `{userId, orgId}` via `marketplace_connections` (ADR-0027). **`carregarCatalogo` tem escopo de ORG** (2026-08-11): recebe o `userId` do `criado_por` da conexão mas filtra `familias`/`variacoes` por `org_id` — filtrar por `user_id` deixava de fora todo produto cadastrado por outro membro, e a venda vinha com `is_publiai = false` e sem código, sem baixar estoque. Só cai para `user_id` quando não há conexão para resolver a org. O código do item ainda tem um 3º fallback: `seller_custom_field`/`seller_sku` do próprio pedido, que **não** promove o item a `is_publiai` |
| `mercadopago/*` | Leitura de pagamentos MP com o token da conexão `mercado_livre` da org (ADR-0093). `buscarPagamentoMP` (1 id) nos workers de evento; `buscarPagamentosMP` (varredura por período) nos de lote |
| `categoria/*`, `cor/*`, `preco/*` | Detecção de categoria, extração de cor, lógica de preço/desconto |
| `estoque/*` (ADR-0094) | `baixa.ts` → `registrarBaixaVenda`/`estornarVendaCancelada` (chamam as RPCs `baixar_estoque`/`estornar_estoque`), `lerPushPendente`/`despacharPushPendente` (drena o outbox do ledger); `alvos.ts` → `resolverAlvosPush` (resolve qual item externo recebe qual SKU: variações num item, split em N partições, ou N itens planos user products) |
| `notificacoes/*` | Telegram: `montarMensagem*` em blocos (`blocos`, layout de celular) + `enviarTelegram` (`telegram.ts`; texto acima de 4096 sai em várias mensagens via `dividirTexto`, ADR-0190); `notificarCategoria(admin, orgId, categoria, texto)` resolve os assinantes por categoria, grava notificação in-app (tabela `notificacoes`, ADR-0085) e envia Telegram a quem tem chat_id (`config.ts`); `categorias.ts` (7 categorias canônicas) e `sanitizarDestinatario` (`destinatario.ts`). Assinatura por profile (`telegram_categorias`) vale para os dois canais; bot Telegram é por org (ADR-0068) |
| `parser.ts` | Validação de colunas da planilha, agrupamento por PAI, matching de fotos |
| `fiscal/*` (ADR-0135) | `ativacao.ts` → `pendenciasAtivacaoFiscal` (checklist de ativação do módulo `fiscal`, 5 itens, §5.3 da spec; natureza/CFOPs/CST PIS-COFINS não são mais exigidos — emenda 2026-10-15); `can-invoice.ts` → resolução Legacy/UP + `calcularSemaforoCanInvoice` (AND entre itens distintos, nunca regride um `true` já gravado), reusado por `sincronizar-fiscal-ml` (push) e `monitorar-moderados` (reconciliação 6/6h); `gate.ts` → `exigirFiscalCompletoSePreciso` chamado por `publish-familia-ml`/`update-familia-ml`; `validar.ts` → `validarCoerenciaOrigem` (par `origem`×`origem_nfe`), `camposFiscaisFaltantes`, `validarCnpj` |
| `canais/fiscal-ml.ts` | Porta `DadosFiscaisCanal` (ADR-0024/0135), adaptador único ML: `montarFiscalInformation`, `empurrarFiscalSku` (upsert POST→409→PUT), `vincularSkuAnuncio`, `lerCanInvoice` (`GET /can_invoice`) |

---

## Por domínio

### OAuth / conexão ML
- **ml-oauth-start** — gera `state` (UUID, TTL 10min no Redis, guarda `{user_id, org_id}` —
  ADR-0027) e monta a URL de autorização. Secrets: `ML_CLIENT_ID`, `ML_REDIRECT_URI`.
- **ml-oauth-callback** — **não grava mais a conexão nem troca o `code`** (ADR-0091). Consome o
  `state` (`GETDEL`, uso único), guarda o `code` no Redis em `oauth:ml:claim:<id>` com TTL de
  300s e redireciona para o front com `ml_claim=<id>`. Endpoint público (redirect do ML), por
  isso não pode ser fonte de autorização.
- **ml-oauth-claim** — troca o `code` por token e grava via `upsert_marketplace_connection`,
  usando a org do **chamador autenticado** (`requireUserOrg` + admin, ADR-0060). É a correção do
  achado F4: antes o `p_org_id` vinha do `state`, então um admin de qualquer org mandava a
  authUrl para um vendedor e recebia os tokens dele. Invariante: **não lê org de lugar nenhum
  além do `requireUserOrg`**. Traduz o 23505 do índice `(canal, conta_externa_id)` para "conta já
  conectada em outra organização". `verify_jwt=false` acompanhando as irmãs de OAuth, com a
  checagem dentro da function. Também checa `GET /users/{id}/shipping_preferences` (`"me2"` em
  `modes`) e grava `me2_habilitado` — best-effort, `null` se a chamada falhar. `_shared/ml/token.ts`
  (`getValidAccessTokenConexao`, chamada por toda função que precisa de token ML) relê e repassa
  esse valor a cada refresh de token (~6h) — sem isso, `upsert_marketplace_connection` zerava a
  coluna de volta pra `null` em todo refresh (adendo ADR-0095, 2026-07-31).
- **ml-oauth-disconnect** — remove a conexão (`delete_marketplace_connection`).

### Ingest de planilha
- **ingest-lote** — valida colunas, agrupa variações por PAI, casa fotos, detecta CREATE vs
  UPDATE, cria `familias`+`variacoes` e enfileira as pendentes (`enfileirarFamilia`). Edge
  cases em ADR-0013. **Produto único (ADR-0191):** linha com `PAI` vazio e sem filhos vira família
  de 1 SKU (a própria linha); `PAI = 0` sem filhos segue descartado. **Cabeçalho:** as chaves da
  linha crua são normalizadas (`normalizarCabecalhos`: trim + maiúsculas) logo após a leitura — antes
  `" PESO_GRAMAS"` passava na validação e gravava peso 0; duas colunas que viram a mesma chave
  abortam o lote. Grava `familias.origem` a partir da coluna `ORIGEM` da linha PAI, que é
  **obrigatória e explícita** (ADR-0107): a coluna está em `COLUNAS_OBRIGATORIAS` e
  `exigirOrigemExplicita` aborta o lote se qualquer PAI vier vazio ou com valor fora de
  `NACIONAL`/`IMPORTADO`, listando todos os códigos de uma vez — o default silencioso em
  `nacional` cobrava 8% em importado (16%). `verificarOrigemInviolavel` (ADR-0055) continua
  guardando o outro flanco: a origem persistida tem que bater com a coluna crua da planilha.
  Escopo da operação (ADR-0056): casa anteriores
  por `codigo_pai` em toda a operação (evita duplicar anúncio de outro membro) e grava
  `familias/variacoes.user_id` com o dono da conta ML da operação (o operador fica em `lotes.user_id`).
  No re-ingest UPDATE herda o `*_ml_picture_id`/`ml_picture_id` só quando NÃO veio foto nova no lote
  (reposição só-planilha preserva a publicada); com foto nova, zera para forçar re-upload da atual —
  senão republicaria a imagem antiga cacheada no ML (plano 031, `herdarPictureId`).
  **Cor já no anúncio (ADR-0016 adendo 2026-10-16):** Legacy = `ml_variation_id`; User Products =
  SKU em `anuncios_externos_itens` com `retirado=false`, `status='ativo'` e `item_externo_id` — sempre
  entra no UPDATE, com ou sem foto (`excluidaNoUpdate`, `_shared/update/casar.ts`).
  **Preço herdado = preço no ar:** lê o ML via `/items/bulk` (`ingest-lote/preco-vivo.ts`, blocos de
  20; bloco com erro cai no snapshot `preco_publicado_ml`). Legacy = preço da própria variação no item
  (nunca o `price` da partição 0 em família dividida em faixas); UP = `price` do item de cada SKU.
  Preço fixado pelo operador (`preco_editado_pelo_operador`) mantém o fixado; variação Legacy nunca
  publicada usa o preço da família quando ele é único. A linha nova também grava `preco_publicado_ml`
  (base do selo "preço alterado", ADR-0078).
  `planilha_path` é escrito pelo cliente e baixado com `service_role` (RLS de storage não se
  aplica) — antes do download, `donoDoPathNaOrg` (`_shared/lote/exclusao.ts`) confirma que o
  profile do 1º segmento do path é da mesma org do chamador, senão aborta 400 (achado F2,
  CLAUDE-SECURITY-20260822-113640; comparar contra `lotes.user_id` não bastaria — a coluna
  também é livre pro cliente escrever no mesmo UPDATE que grava o path).
- **upload-imagens-lote** — recebe FormData de imagens e casa por nome de arquivo
  (`00CODIGO`, `CAPA_…`, `CAPA2_…`, `CAPA3_…`) com variações/família.
- **Colunas fiscais da planilha (ADR-0135 D-7.2, `_shared/types.ts` + `ingest-lote/verificar-fiscal.ts`):**
  `NCM` (linha PAI), `CEST`/`ORIGEM_NFE`/`CSOSN` (opcionais). Não entram em `COLUNAS_OBRIGATORIAS` —
  só a org com o módulo `fiscal` ativo é obrigada: `NCM` ausente/inválido (não bate `^\d{8}$`)
  aborta o lote inteiro **antes de persistir** (mesmo contrato do `ORIGEM`, ADR-0107), listando
  todos os PAIs afetados de uma vez. Colunas opcionais presentes com valor inválido também abortam
  (parâmetro fiscal nunca degrada em silêncio); quando a célula vem **vazia**, o re-ingest herda o
  valor já curado da família anterior (dialog de edição ou planilha anterior) em vez de apagar.
  Org sem o módulo: as 4 colunas são ignoradas — planilhas de hoje continuam válidas.

### Processamento / publicação
- **process-familia** *(worker)* — claim atômico `pendente→processando`, resolve cor *(2026-12-28, ADR-0004: estampa escrita no nome, `Est. X`, vem antes do dicionário e do Vision — `extrairEstampa` em `_shared/ai/eixo-variacao.ts`)* *(2026-12-02, emenda ADR-0044: em Beleza `MLB1246` sem COLOR/MAIN_COLOR/HAIR_TONE a cor única sai do título — raiz via `_shared/categoria/raiz.ts`, cache `catraiz:<id>` — e, no CREATE de 1 variação com origem `descricao`, o campo é descartado e o bloco literal da seção de cores sai da descrição; 2026-10-17, ADR-0026: o desempate de categoria por IA recebe o caminho completo de cada candidato — `GET /categories/{id}` `path_from_root`, cache Redis `catpath:<id>` 30 dias, orçamento ~3 s — e o gênero cadastrado `familias.genero`; o fallback de categoria do catálogo de concorrentes passa pelo mesmo desempate; 2026-10-18, ADR-0182: família com `grade_tamanho` só aceita candidato cujo domínio a publicação da grade aceita — `DOMINIOS_SUPORTADOS` + `dominioAceitaGrade` — e, sem nenhum, a categoria fica manual)* *(2026-12-04, ADR-0213: família não-kit e não-grade em Beleza `MLB1246` sem COLOR/MAIN_COLOR tem o título vindo do nome da planilha — `tituloBeleza` em `_shared/ai/titulo-beleza.ts`, roteado por `ehRamoBeleza` (`_shared/cor/decisao-beleza.ts`); nulo → título por slots (ADR-0099); introdução da descrição 🧵→🧴 via `trocarEmojiIntroBeleza`)*
  (dicionário → Vision → cache Redis), gera copy (OpenRouter), detecta categoria/tipo, monta
  atributos, calcula estratégia de preço (gross-up do PRÓPRIO cobre comissão, **frete**
  grátis do vendedor e **imposto por origem**, ADR-0050/ADR-0055) e análise de mercado;
  marca `pronto`/`erro`. **LOUD do imposto (ADR-0086):** cedo, se a org não confirmou as alíquotas
  (`configuracoes.aliquotas_confirmadas_em` null) a família vira `erro` "confirme as alíquotas" — nunca
  precifica com 8/16 em silêncio (vale p/ CREATE e UPDATE); erro transitório de config volta a
  `pendente` (retry). **Comissão LOUD (emenda ADR-0020, 2026-10-27):** no ramo próprio a comissão vem
  de `buscarComissaoParaPreco` (retry de 429/5xx, só comissão oficial); esgotou → família `erro`
  "comissão indisponível — reprocesse" com `preco_publicacao` limpo (o gate "sem preço" trava). Frete
  continua resiliente (ADR-0050). **Cor da foto em categoria sem `COLOR` (emenda ADR-0044):** cor só do
  Vision vira `'Outra'` (persistida) e sai do título, da seção de cores e de "na cor X" na descrição —
  no passo 3 se a categoria já é conhecida, no passo 6 no CREATE. **Kit sem contagem (emenda 2
  ADR-0071):** `SALE_FORMAT=Kit` sem contagem real deixa `UNITS_PER_PACK` faltando
  (`faltanteKitSemContagem`) — a Revisão pede a quantidade ao operador (`atributos-familia` mantém a
  trava ao salvar). **Prova de kit (emenda 3 ADR-0071):** antes disso, `preencherUnitsPerPack` só aceita
  o "Kit" da IA com prova no texto (quantidade > 1 ou "kit"; " + " ou shampoo e condicionador só no
  nome) — sem prova vira Unidade e "É kit" Não; shampoo e condicionador no nome é sempre Kit + "É kit"
  Sim; `aplicarKitNosAtributos` grava "É kit" Sim no kit vinculado. **vincular-catalogo (UP):** item que o ML criou já como anúncio de catálogo tem a
  ficha lida por id e comparada (`fichaEquivalente`); divergente → `ficha_divergente` + Telegram próprio.
  Busca de concorrência (ADR-0064) agora agrega **TODAS as variações
  válidas** em paralelo (pool 6 workers, cap 60 GTINs) → menor preço global, faixa min–max,
  vendedores distinto, produto representativo = mais barato. Negative caching por GTIN
  (tombstone 6h) elimina buscas inúteis a cada reprocess. Com o toggle
  `configuracoes.reancora_lider_ativa` ligado (ADR-0065), quando o preço competitivo dá
  prejuízo real (líquido Clássico < custo) a família é reancorada no **preço do MercadoLíder
  com mais vendas** (entre concorrentes `power_seller_status ≠ null`; empate de vendas
  desempata pelo menor preço; vendedor com múltiplas cores usa o menor preço dele) × desconto,
  gravando `familias.preco_reancorado_lider`; nunca sobe acima desse preço nem faz gross-up —
  exceto o piso do abismo de tarifa fixa (ADR-0075): qualquer preço competitivo (mercado puro ou
  reancorado) abaixo de R$12,55 é elevado a R$12,55, mesmo que exceda o preço do líder.
  Tipo derivado da
  categoria do preditor quando é uma categoria de aviamento conhecida, e caminho genérico trava
  na Revisão (não publica sem validar os obrigatórios) quando schema/IA falha (ADR-0051).
  `gerarCopy` também extrai `tipo_produto_busca` (substantivo do tipo de produto grounded em
  nome/descrição) — alimenta uma 2ª busca no preditor de categoria (paralela à busca pelo nome
  bruto) e garante o tipo de produto no título quando ausente do nome; candidatos de categoria
  com nome genérico ("Outros" etc.) nunca vencem um candidato específico (ADR-0054), mas o
  genérico da lista é aplicado como fallback visível (`tipo_origem='generico'`, badge de aviso
  na Revisão) sempre que o fluxo abandonaria um específico — sem candidato específico, ou com
  candidato(s) mas a IA de desempate abstém do falso-amigo — em vez de bloquear a família
  (ADR-0058, adendo 2026-07-04); só cai em `manual` quando não sobra genérico nenhum pra resgatar.
  **Título (ADR-0099):** `gerarCopy` devolve dez slots nomeados (`produto`, `marca`, `modelo`,
  `medida`, `quantidade`, `material`, `variacao`, `compatibilidade`, `aplicacao`, `sinonimo`) em
  vez de uma string; a montagem é 100% determinística em `posProcessarTitulo`
  (`_shared/ai/titulo-pos.ts`), único ponto chamado pelos três call sites (`process-familia`,
  `regenerar-copy-familia`, `titulo-particao.ts`). Pipeline, nesta ordem: `normalizarSlots`
  (higieniza e canonicaliza unidade) → `aplicarGuardsTitulo` (crava o que a fonte garante —
  dimensão/metragem/largura, quantidade, cor única como discriminador, correção de sinônimo de
  tipo de fio ex-`garantirTipoFioTitulo`/ADR-0070, marca via mapa) → `validarSlotsAncorados`
  (derruba marketing não-ancorado e adjetivo vazio, exige respaldo pra marca/sinônimo) →
  `montarTitulo` (`_shared/ai/titulo-montar.ts`, reduz e corta por prioridade, protegendo
  `produto`/`medida`/`variacao` discriminadora; lança `TituloInviavelError` se nem assim couber
  em 60 chars). Guards antigos por string (`garantirTipoFioTitulo`, `garantirLarguraTitulo`,
  `garantirMetragemTitulo`, `garantirTipoProdutoTitulo`, `garantirCorTitulo`) foram removidos
  nesta migração; suas garantias vivem agora em `_shared/ai/titulo-guards.ts`.
  **`termos_com_risco` (ADR-0100):** `gerarCopy` devolve um 11º campo, irmão de `titulo_slots` e
  nunca dentro dele — lista de termos comuns da categoria que o modelo julgou prováveis mas não
  achou na fonte (`["HB", "Escolar"]` para um lápis `N.2`). Existe para o termo ter destino
  legítimo em vez de ser embutido num slot; como não é slot, `posProcessarTitulo` não o alcança e
  ele **nunca chega ao título**. Coagido por `coagirTermosComRisco` (descarta não-string, dedup,
  teto de 10) e apenas logado — não é persistido, então não serve a censo, só a diagnóstico.
  **Marca (ADR-0101):** o mapa razão social → marca (`titulo-marcas.ts`) só sobrescreve o slot
  quando a IA não trouxe marca OU quando a forma do mapa está ancorada na fonte. O fornecedor é
  muitas vezes o fabricante e não a marca (ECOFIBRA fabrica EUROROMA), e a substituição
  incondicional fazia `validarSlotsAncorados` derrubar a substituta logo depois — 52 de 304
  famílias ficavam sem marca nenhuma. A exigência de ancoragem não mudou; mudou qual grafia é
  submetida a ela.
  **Diagnóstico (ADR-0116):** `diagnosticarTitulo` roda esse mesmo pipeline e devolve, junto com
  o título, o que cada etapa alterou ou removeu (`{slot, etapa, de, para}`, etapas
  `normalizacao|guards|ancoragem|corte`), persistido em `familias.titulo_descartes`.
  `posProcessarTitulo` virou um wrapper de uma linha sobre ele — não há segundo pipeline para
  divergir do primeiro. O `corte` é comparado por PRESENÇA (`montarTituloDetalhado` devolve os
  slots sobreviventes), não por diff de valores, porque ele remove o slot inteiro em vez de
  reescrevê-lo. Puramente diagnóstico: nenhuma decisão do pipeline lê a coluna.
  **Tema comemorativo (ADR-0115):** `cravarTema`, dentro de `aplicarGuardsTitulo`, injeta o tema
  (lista fechada: Natal, Páscoa, Halloween, Festa Junina, Dia das Mães…) no slot `produto`, que é
  incortável, quando a fonte o declara e a IA o descartou. Prefixa `Estampa` só quando a fonte
  fala de estampa. Teto de 40 chars em `produto`: estourando, o tema é abandonado, porque cravar
  em slot incortável transformaria um título viável em `TituloInviavelError`. Existe porque a
  instrução equivalente no prompt foi medida e falhou — o modelo devolveu `produto="Tecido Oxford
  Liso"` com 23 caracteres sobrando.
  **Título de grade (ADR-0184):**
  - **Estrutura:** em família grade, o título segue Peça + Público + Marca + Característica + Material
    + cor única + Kit.
  - **Montagem:** `_shared/ai/titulo-grade.ts` (`aplicarRegrasGrade`) com os slots `publico`,
    `caracteristica` e `caracteristica2`. `ORDEM_LEITURA_GRADE` define a ordem e o corte é
    caracteristica2 → material.
  - **Público:** vem de `familias.genero`, por lista fechada com fallback de concordância.
  - **Regras de texto:**
    - proibidos removidos por palavra;
    - característica e material ancorados na fonte;
    - toda palavra com maiúscula, UV/FPU em caixa alta;
    - palavra repetida removida.
  - **Marca:** só entra se estiver na fonte.
  - **Fora da grade:** os slots novos são zerados e o título não muda.

  **Copy de grade (ADR-0183):** família grade (`classificarFamilia = 'grade'`, toda variação
  incluída com `tamanho`) segue um template próprio, derivado de `tamanhosDaGradeCopy`. O
  `process-familia` e o `regenerar-copy-familia` passam `tamanho` e `excluida_da_publicacao`.
  - **Seções removidas:** 🎯 e 📦 saem, e não fica nenhum bullet com medida ou com rótulo de
    tamanho.
  - **Pergunta fixa:** ❓ ganha uma pergunta fixa de tamanho.
  - **Guia 📏 GUIA DE TAMANHOS:** é determinístico e fica entre 📌 e ❓. Tem a linha "Tamanhos
    disponíveis: …" (com "anos" na grade infantil) e um aviso para conferir as medidas nas fotos.
    Não traz nenhum número de medida.
  - **Seção 🎨:** lista cor ou estampa, nunca tamanho.
  - **UPDATE UP:** `atualizarSecaoTamanhos` reescreve a linha de tamanhos junto com
    `atualizarSecaoCores`.

  **Eixo de variação (ADR-0115):** `_shared/ai/eixo-variacao.ts` deriva o eixo da família do
  SUFIXO do nome de cada variação em relação ao `nome_pai` (`… Est.6` → `Estampa 6`), não da cor.
  O rótulo da seção da descrição vem da palavra da fonte: `🎨 ESTAMPAS DISPONÍVEIS`,
  `🎨 VARIAÇÕES DISPONÍVEIS` ou, sem sufixo discriminante, o `🎨 CORES DISPONÍVEIS` de sempre.
  Corrige uma família de 7 estampas de Natal anunciada como "Verde Musgo / Vermelho" — as cores
  que o Vision leu nas fotos. `atualizarSecaoCores` (`_shared/ml/criar-item.ts`) reconhece os três
  rótulos e preserva o existente ao reescrever a lista no UPDATE.
  `garantirLarguraDescricao`/`garantirMetragemDescricao` (`_shared/ai/copywriter-prompt.ts`)
  cravam largura (mm ou cm) e metragem (grounded em nome/descrição da planilha) na seção "📌
  ESPECIFICAÇÕES" da descrição, criando a seção se a IA a tiver pulado inteira — mesma classe de
  rede de segurança dos guards de título, mas na descrição, onde não havia nenhuma (bug lote
  02994771); `extrairLargura`/`extrairMetragem` moram em `_shared/ai/titulo.ts` e são reusados
  pelo bloco de dimensão do título — reconhecem as duas unidades porque a planilha mistura mm/cm
  entre nome_pai e descricao_pai do mesmo produto (achado: franjas com "5MM" no nome mas "5 CM DE
  LARGURA" na descrição). Metragem emitida na descrição é canônica (`50m`, nunca `50MT`) desde
  ADR-0099 — a mesma mudança de unidade do título, não declarada originalmente nesse ADR.
  `corrigirRotuloQuantidade` (`_shared/ai/unidade.ts`, 2026-10-20) roda no topo de
  `posProcessarDescricao`, antes do desvio da grade. Ele troca o rótulo do bullet `• Metragem:` por
  `Volume` quando o valor é ml/l e por `Peso` quando é g/kg. Motivo: com `UNIDADE=UN` não há rótulo
  sugerido e a IA desobedecia à regra do prompt (água micelar `00000003`: "Metragem: 120ml").
  Metragem real (`50m`) fica intacta. O front aplica o mesmo guard em `descricaoDoKit` e no
  "Refazer" do kit virtual.
  **Pré-upload de foto (ADR-0033, 2026-07-10):** sobe ao ML as fotos ainda sem `picture_id` e
  persiste o id (`_shared/anuncios/pre-subir-fotos.ts`), tirando a propagação (~2,5 min) do caminho
  crítico do publish — no `POST /items` o id já está pronto e o anúncio publica em segundos.
  Best-effort/idempotente; a troca de foto zera o `*_ml_picture_id` (`upload-imagens-lote` e o
  re-ingest UPDATE de planilha via `herdarPictureId`, plano 031).
  **Sugestão de categoria pela ficha de catálogo (ADR-0131):** etapa nova, só no fluxo CREATE (o
  early-return do UPDATE parcial fica antes), depois de `resolverCategoria` e de `atributosMl`
  calculados. `calcularSugestaoCatalogo` (`process-familia/sugestao-catalogo.ts`) busca a ficha de
  catálogo do GTIN da variação principal, resolve o domínio da categoria escolhida
  (`buscarDominioCategoria`, `_shared/ml/domain-discovery.ts`, cacheado 30d) e, se divergir do domínio
  da ficha (`deveSugerirCategoriaPorFicha`, trava anti-kit `fichaEquivalente` reaplicada), resolve a
  categoria real onde os itens da ficha competem (`buscarCategoriaFicha`, mesmo endpoint
  `/products/{id}/items` do concorrente). Persiste `catalogo_categoria_sugerida_id/nome/vendedores`
  no mesmo UPDATE final que já grava `concorrencia_categoria_id`. Best-effort: qualquer falha (rede,
  ficha não encontrada, domínio ausente) não persiste nada, não lança, não afeta o resto do
  processamento.
- **publicar-familias** — marca famílias `publicando`, garante a fila serial
  (`parallelism=1`) e enfileira os jobs de publicação (ADR-0034). **E6 (ADR-0061):** aceita
  `canais[]` (default `['mercado_livre']`); fan-out: ML segue no worker `publish-familia-ml`;
  cada canal ≠ ML enfileira para o worker genérico `publicar-anuncio` via fila serial
  `publish-{canal}-{orgId}`. Escopo da operação (ADR-0056): publica as famílias selecionadas
  sem filtrar por chamador. **Controle de preço no UPDATE (ADR-0078, Fase 1):** body aceita os
  campos opcionais `somente_estoque_global` (boolean, default false) e
  `somente_estoque_overrides` (`string[]` de `familia_id`); a escolha é resolvida por-família por
  `resolverSomenteEstoque(id, global, overrides)` (override inverte o global) e viaja no payload
  do job (idempotência do retry QStash).
  **`preservarPublicadas` (2026-09-03)** — NÃO vem do body: `update-familia-ml` e
  `publicar-split-ml` derivam do lote (`ehFluxoAddVariacao`, `_shared/update/fluxo-add-variacao.ts`
  → `lotes.origem = 'manual'`, mesmo predicado do sino ADR-0129 D-11) e repassam ao conector.
  Quando true, as variações JÁ publicadas entram no PUT apenas como no-op (`id` + o
  `available_quantity` que já está no ML) — sem COLOR, sem preço, sem fotos; só a cor NOVA é
  escrita, e ela adota o preço vivo do anúncio. Derivar do lote em vez de um flag no job é o que
  faz a regra sobreviver ao "Reenviar" da Revisão (`reprocessar-familia` reenfileira só
  `{familia_id, lote_id}`). Motivo: o ML normaliza o nome da cor pelo dicionário de COLOR
  ("Rosa Claro" → "Rosa-claro") e a comparação estrita de `montarVariacoesUpdate` lia isso como
  renomeio (ADR-0062); em variação com venda, o ML derruba o PUT inteiro com
  `You cannot change attribute combinations if the variation has bids`.
  **Roteamento split (ADR-0078 F2):** decide entre worker de anúncio único e split (`publicar-split-ml`)
  via `decidirSplit` (`decidir-split.ts`): >100 cores incluídas, OU preços de publicação divergentes
  entre as variações, OU produto já particionado (mais de 1 linha em `anuncios_externos`) — qualquer
  um dos três roteia pro split.
  **ADR-0160:** o gatilho de preços divergentes vale só para família **Legacy**. Família User
  Products (tem linha em `anuncios_externos_itens`, sinalizada por `ehUP`) publica preços diferentes
  direto, sem dividir — lá cada cor já é um item ML próprio. Os outros dois gatilhos valem nos dois
  modelos.
  **Emenda ADR-0160 (2026-11-09):** no CREATE a família não tem itens, então `ehUP` estrutural é
  falso; passa a consultar o cache `ml_formato_publicacao` — categoria `user_products` conta como
  `ehUP` e o alvo vira `publish` (saga UP, preço por cor) mesmo com preços divergentes. `decidirSplit`
  não muda; o UPDATE segue sem ler o cache.
  **Trava da oferta (ADR-0196, emenda 2026-11-07 — em produção desde 2026-11-07):** antes das reservas, UPDATE com
  `ml_item_id` e sem "somente estoque" é conferido por `recusasDoLote` (`_shared/publicacao/trava-oferta.ts`), só onde
  o preço novo fica abaixo do vivo. Reprovado volta em `recusadas` e não é reservado; os demais seguem. CREATE e
  Adicionar variação não são conferidos. Leitura inconclusiva recusa com "tente de novo".
- **publish-familia-ml** *(worker, CREATE)* — sobe fotos, cria o item no ML, aplica atacado
  (PxQ), espelha em `anuncios_externos` e enfileira o vínculo de catálogo com delay. Reusa
  `picture_id` em retry (idempotência). Retry de foto: ADR-0033. **Cache efêmero (2026-09-01,
  estendido 2026-09-02):** ao esgotar os retries (nunca durante — reiniciar o relógio de
  propagação seria pior, ADR-0033), zera `variacoes.ml_picture_id` e `familias.capa*_ml_picture_id`
  quando o erro é de foto — `codigo === 'FOTO'`/`retentavel` (sinal estrutural, cobre
  `item.pictures.unavailable` esgotado) OU o texto bate `does not exist`/`Problema nas fotos`
  (fallback por mensagem, cobre respostas do ML sem `cause` classificável). O próximo Reenviar
  sobe fotos frescas em vez de martelar o mesmo `picture_id` morto (mesmo comportamento que UPDATE
  já tinha no catch; `publicar-split-ml` ganhou o mesmo tratamento, escopado às cores sem
  `ml_variation_id` — partições já publicadas não perdem o id).
  **Preço uniforme (ADR-0078 F2 / ADR-0160):** `garantirPrecoUniforme` recusa (400 LOUD, nada
  enviado) quando as variações têm preços divergentes — mas agora **só no ramo Legacy**, imediatamente
  antes do POST. Categoria User Products conhecida no cache roteia para a saga UP antes do guard, e
  lá preços diferentes são o recurso, não erro. Limitação conhecida: numa categoria cujo formato
  ainda não está no cache, o formato só se revela quando o POST Legacy falha — uma família divergente
  em categoria nunca publicada é barrada e a mensagem ensina a saída (publicar uniforme uma vez
  semeia o cache).
  **Item plano (ADR-0084/ADR-0087):** categorias que exigem `family_name` não aceitam o array
  `variations` — `montarPayloadItem` monta um item plano (`price`/`available_quantity` no corpo raiz,
  sem `title`/`original_price`) quando há exatamente 1 variação; falha alto com >1. `MLB271227` (Zíperes)
  segue como seed direto no `Set` (`categoriaExigeFamilyName`), mas categorias novas não precisam mais
  entrar nesse `Set` manualmente: `criarAnuncio` detecta a assinatura exata do 400
  (`precisaItemPlano`, `cause_id` 369+374) reativamente e refaz o `POST` uma vez em formato plano.
  **GTIN (ADR-0116):** `gtinAusente` (`_shared/ml/publicar.ts`) decide entre mandar o atributo
  `GTIN` e mandar `EMPTY_GTIN_REASON`. Conta como ausência: vazio, código interno `3000*`,
  comprimento fora de 8/12/13/14 **e dígito verificador GS1 errado** — este último desde o lote
  #46 (`48251671`, importado), cujo CREATE inteiro caía com "Product Identifier [GTIN] contains
  values with invalid format". O mesmo predicado guarda a busca de catálogo
  (`buscarProdutoCatalogoPorGtin`). O operador corrige ou apaga o GTIN direto na Revisão.
  **ADR-0220:** grade `unico` cria chart de 1 linha (`SIZE` "Único", `FILTRABLE_SIZE` P/M/G, medida do M);
  grades de meia publicam em `SOCKS` sem chart, com a faixa crua em `SIZE`; meia fora de `SOCKS` é recusada.
  **Guia de tamanhos / Size Charts (ADR-0167):** quando a família tem `tipo_produto` preenchido
  (vestuário/calçado), resolve ou cria a tabela de medidas oficial no Mercado Livre via
  `_shared/ml/size-chart.ts` (cache imutável em `ml_size_charts`), associando `SIZE_GRID_ID` no
  item e `SIZE_GRID_ROW_ID` nas variações. **ADR-0182:** `SHORTS`/`PANTS` criam chart pela circunferência
  do quadril; `CLOTHING_LOTS` (Kits de Conjuntos de Roupa) publica sem chart, com `CLOTHING_LOT_SIZE`
  por SKU; o cache `ml_size_charts` é por grade (Letras, Infantil, Calça). **Emenda ADR-0182
  (2026-10-18):** Letras inclui GGG (peito 120 cm, `FILTRABLE_SIZE` XG, `SIZE` "GGG" sem value_id);
  cache que não cobre um tamanho pedido gera chart novo com o superset e é substituído (upsert,
  ADR-0167 D4) — antes lançava. Camiseta (`T_SHIRTS`) e camisa (`SHIRTS`) usam o mesmo chart de
  peito de `SPORT_T_SHIRTS` (emenda ADR-0182 de 18/10). Emenda "roupas A–D" (18/10): 45 domínios a mais
  (peito, quadril, calçado SPECIFIC e sem guia com `SIZE` cru) e recusa de gênero que o schema da
  categoria não lista. No UPDATE/reposição UP
  (`atualizar-familia-up.ts`), `comGeneroDaFamilia` impede reenviar `GENDER`/`SIZE*`/`CLOTHING_LOT_SIZE`
  de `atributos_ml`. Deploy 2026-10-16 das 21 funções que usam o `_shared/` alterado.
  **User Products / multi-cor (ADR-0088):** categoria UP com >1 variação (`criarAnuncio` devolve
  `FORMATO_INCOMPATIVEL`) roteia pra saga `_shared/user-products/publicar-grupo.ts`
  (`publicar-familia-up.ts` orquestra): cria N itens técnicos separados (1 por SKU/cor) linkados pelo
  mesmo `family_id`, cada um pausado→confirmado→ativado; só libera `familias.status='publicado'`
  quando todos os SKUs esperados (`anuncios_externos.skus_esperados`) estão ativos. Cache de formato
  por conexão+categoria em `ml_formato_publicacao` (seed só na assinatura reativa confirmada). Itens
  técnicos ficam em `anuncios_externos_itens`; vendas/moderação/status (`metricas-vendas`,
  `monitorar-moderados`, `status-publicados`) já unem esses IDs ao escopo da família. Vinculação de
  catálogo (ADR-0021) já cobre o caminho UP (`vincular-catalogo`, ver abaixo). UPDATE por item filho
  (reposição + add/retirar cor) já cobre o caminho UP (`update-familia-ml`, ver abaixo); reconciliador
  de convergência automatizado (`reconciliar-convergencia-up`, schedule QStash) também já cobre —
  "Reenviar" manual continua funcionando como caminho alternativo.
  **Kit vinculado (ADR-0151 D-8):** antes de montar o anúncio, `aplicarEstoqueDerivado`
  (`_shared/estoque/kit.ts`) substitui `variacoes.estoque` (sempre 0 por construção) pelo saldo
  calculado — família comum passa intocada. **Kit vinculado (ADR-0151 D-2):** no sucesso do
  CREATE, antes de `finalizarLote`, reclama por claim atômico (`status → 'publicando'`, mesmo
  padrão de `publicar-familias/index.ts`) os kits `'pronto'`/`'erro'` sem `ml_item_id` cujo
  `kit_base_codigo_pai` é este `codigo_pai`, e os enfileira via `enfileirarPublicacoes` — é este
  bloco que publica os kits marcados na Revisão quando a base ainda não estava no ar. Best-effort
  (roda fora do `try` que decide sucesso/erro da própria família): uma falha aqui não reabre uma
  base já publicada com sucesso como `erro`.
- **update-familia-ml** *(worker, UPDATE)* — extraído em `index.ts` (thin) + `processar.ts`
  (`processarAtualizacaoFamilia`, testável). **User Products (ADR-0088 Fase 2):** ANTES da lógica
  Legacy, detecta família UP pela presença de linhas em `anuncios_externos_itens` (raiz partição 0) e
  roteia para a mini-saga de composição (`_shared/user-products/atualizar-familia-up.ts` →
  `atualizar-composicao.ts`). 100% `GET`-ao-vivo, não usa o cache de formato. Reposição pura
  (`atualizarItemPlanoML` por item filho); mudança de composição (add/retirar cor) reescreve
  `skus_esperados` + liga `mudando_composicao=true` ANTES de qualquer chamada remota, muta (cor nova
  genuína → CREATE plano; cor readicionada `retirado=true` → REATIVA, nunca recria; cor retirada →
  pausa), confirma por `GET` (cor nova `active` + `family_id` da partição; retirada `paused`), só
  então liga `retirado=true` e limpa `mudando_composicao`. Crash no meio deixa `mudando_composicao`
  persistido → a próxima execução (retry QStash/"Reenviar") retoma do estado real das linhas
  (idempotente para reexecução SEQUENCIAL, não concorrente). `family_id` divergente → cor nova em
  `erro` (cores vivas intocadas — família publicada não é derrubada). Legacy abaixo (inclui o
  item-plano-1-variação do ADR-0084, que NÃO tem linhas filhas) fica intocado.
  **Família migrada pelo ML (ADR-0104):** o ML migra categorias para User Products sozinho, em
  anúncios JÁ publicados — uma família publicada como Legacy não tem linhas filhas, então o atalho
  de roteamento acima não a enxerga. O conector detecta pelo `GET` ao vivo (`variations: []` +
  `family_name`) e devolve **`MIGRADO_PARA_UP`** tipado (com `family_id`/`family_name`/`seller_id`
  observados) em vez de lançar — simétrico ao `FORMATO_INCOMPATIVEL` do CREATE; **zero `GET` extra**,
  reusa o que o conector já fazia. O worker então roda `adotar-familia-migrada.ts`: busca cada SKU
  **já publicado** por `seller_custom_field`, valida por multiget (seller, `family_id`,
  `user_product_id`, não-Legacy, status conhecido) e exige **todos sob um único `family_id`** —
  qualquer desvio aborta a adoção **inteira** com as contagens observadas na mensagem (400
  definitivo). **Só leitura remota:** o contrato `PortasAdocao` não expõe escrita no ML. A gravação
  é a RPC `adotar_familia_migrada_up` (raiz + N filhos + `ml_variation_id` nulado + `ml_item_id`
  re-apontado, 1 transação); em seguida a família segue pela saga UP no MESMO attempt.
  Limite conhecido: irmãos **fora da planilha** ficam sem linha filha (vendas deles não são
  atribuídas até um lote futuro incluir a cor) — ver ADR-0104 §2.
  **`somente estoque` nunca muda composição (ADR-0104 §4):** com `somenteEstoque`, `paraRetirar` e
  `paraAdicionar` são sempre vazios — nenhuma cor é pausada por estar ausente da planilha, nenhuma
  cor nova é criada, `skus_esperados` não é reescrito e `mudando_composicao` não é ligado. Antes
  disso o caminho UP divergia do Legacy (que mapeia sobre as variações VIVAS do `GET` e preserva a
  cor omitida) e **pausava anúncio numa reposição pura**, contra o texto do ADR-0089.
  **Sincronização de descrição (2026-07-23):** `efeitosPosComposicao` recalcula a seção "🎨 CORES
  DISPONÍVEIS" (`atualizarSecaoCores`, agora também **recria** a seção quando ausente — antes só
  sabia removê-la) e empurra pra TODOS os N itens ativos incondicionalmente (não só quando o texto
  muda — um push anterior falho nunca seria reparado se o gate fosse por diff de texto). Resultado
  durável em `familias.descricao_status`/`descricao_erro` (mesmo padrão de `atacado_status`/
  `atacado_erro`), badge `descrição ⚠` na Revisão só quando há erro; falha ao gravar o próprio
  status também propaga (nunca mascara silenciosamente, aproveita o retry QStash existente).

  **Legacy** (abaixo) — repõe estoque em cores casadas, cria variação
  para cor nova, sincroniza marca/dimensões, atualiza descrição só se mudou; atacado e catálogo.
  **Item plano (ADR-0084):** mesma categoria, mesma restrição — `atualizarAnuncio` detecta `GET`
  sem `variations` e faz PUT plano (`atualizarItemPlanoML`) quando há exatamente 1 existente e
  nenhuma cor nova; sem isso o PUT `{variations: []}` era aceito pela ML como no-op silencioso.
  Renomeia a cor de variação já publicada (envia COLOR só quando muda vs. o ML — ADR-0062; o ML
  pode recusar em variação com vendas). Fotos comuns (capa2/capa3) só são reenviadas ao criar cor
  nova — reposição/rename não toca fotos (evita duplicação na galeria, ADR-0062). Erro de foto ainda
  propagando: retenta via QStash reusando o `picture_id`; limpa o cache só ao esgotar (ADR-0033).
  Lista de cores da descrição exclui cor indefinida (`'Outra'` do Vision, `ehCorIndefinida()`) antes
  de sincronizar — mesmo guard do CREATE (ADR-0044, adendo 2026-07-10).
  **Controle de preço no UPDATE (ADR-0078, Fase 1):** em "somente estoque", NENHUM push de preço —
  nem `price`/`original_price` (nem pelo ramo de desconto), nem `precoFamilia`, nem reaplicação de
  atacado (PxQ). Cor nova (que exige `price` no PUT) adota o **preço vivo do anúncio** (do GET que
  o conector já faz); sem preço vivo válido → falha LOUD (`status 400`, definitiva, sem retry).
  `variacoes.preco_publicado_ml` é gravado por SKU no sucesso do update (base do badge "preço
  alterado"); em "somente estoque" grava o preço vivo (não o recalculado).
  **Preço uniforme (ADR-0078 F2 / ADR-0160):** fora de "somente estoque", `garantirPrecoUniforme`
  aplica o mesmo guard do CREATE (400 LOUD em preços divergentes) — **dentro do ramo Legacy**,
  imediatamente antes de `conn.atualizarAnuncio`, não mais antes do roteamento. Família User Products
  passa direto e usa `precoPorSku` (um preço por item). Em "somente estoque" o guard é pulado
  (nenhum preço seria enviado de qualquer forma).
  **Migração UPtin em andamento (ADR-0160 I9):** `atualizarAnuncio` e `atualizarEstoque` recusam com
  `MIGRACAO_EM_ANDAMENTO` (409, **retentável**) quando o item tem a tag
  `variations_migration_pending` — durante a migração o ML aceita o PUT com 200 e o descarta, porque
  os itens-clone já foram criados a partir do estado anterior.
  **preco_publicado_ml no caminho UP (ADR-0160 I4):** gravado por SKU logo após o PUT de cada item
  (porta `confirmarPreco`). Antes essa coluna nunca era escrita na rota UP, e o badge "preço
  alterado" ficava aceso para sempre depois do primeiro reprice.
  **Notificação de "adicionar variação" (ADR-0129 D-11):** no desfecho final (sucesso ou erro,
  Legacy ou UP), dispara sino via `notificarCategoria(..., 'integracao', ...)` **só quando**
  `lotes.origem='manual'` **e** `familias.operacao='UPDATE'` — reposição por planilha continua
  silenciosa como sempre foi. Best-effort (try/catch, não derruba o worker em falha de notificação).
  **Kit vinculado (ADR-0151 D-8):** logo após ler as variações vivas da família (antes do split
  cor-casada/cor-nova, que os dois ramos alimentam), `aplicarEstoqueDerivado` substitui o saldo
  cru pelo calculado — mesma função e mesmo racional do `publish-familia-ml`, família comum
  intocada.
- **reconciliar-convergencia-up** *(schedule QStash — ADR-0088, 2026-07-23)* — retoma em background
  raízes User Products travadas em `mudando_composicao=true` (mudança de composição interrompida
  por crash), reusando a mesma mini-saga do `update-familia-ml` (`atualizarFamiliaUP`) por completo.
  Extraído em `index.ts` (thin) + `processar.ts` testável, mesmo padrão dos outros workers.
  Janela anti-corrida de 15min antes de listar (dá tempo do worker normal do UPDATE, se estiver em
  andamento, terminar sozinho) + **claim atômico** (`reconciliar_convergencia_claim`, RPC):
  re-checa `mudando_composicao=true` e `atualizado_em` velho no MESMO `UPDATE` que incrementa
  `reconciliacao_tentativas` — zero linhas afetadas = perdeu o claim (outra execução, ou o worker
  normal, já tocou a raiz), pula sem processar. Resolve a família EXATA do episódio por
  `mudando_composicao_familia_id` (nunca por recência — múltiplas linhas de `familias` compartilham
  `codigo_pai`); sem essa referência (só possível em episódios anteriores à migration), fica
  `sem_familia_referenciada`, visível pro "Reenviar" manual resolver. Guard de segurança: todo SKU
  do snapshot `skus_esperados` precisa ter dado fonte em `variacoes` atuais — sem essa checagem,
  `reposicao()` zeraria estoque de um SKU sem entrada, ativo ou não. Rede de segurança adicional:
  quando a saga retorna `estado:'ok'` via `sem_mudanca` (early-return que nunca limpa
  `mudando_composicao` no caminho normal, pois já roda com a flag false), este adapter força
  explicitamente `mudando_composicao=false`/`reconciliacao_tentativas=0`/
  `mudando_composicao_familia_id=null` na raiz — falha nesse UPDATE de limpeza propaga (nunca
  reporta convergência falsa com a raiz ainda travada). **Risco residual aceito** (mesma classe de
  "sem lock" já aceita no resto do ADR-0088): o claim fecha a corrida entre 2 execuções do
  reconciliador e contra um worker que já tocou a raiz ANTES do claim, mas não cria um lease que
  sobreviva um worker que comece um instante DEPOIS do claim — mitigado pela janela anti-corrida de
  15min. Schedule QStash criado em produção (2026-07-24): `*/15 * * * *`, 3 retries
  (`scd_5P1xe886r5SXj6ywwfUdEvY1stKn`).
  **Trava da oferta (ADR-0196, emenda 2026-11-07 — em produção desde 2026-11-07):** confere por SKU antes da saga. SKU
  reprovado ou inconclusivo vai em `semPrecoPara` (sem `price` no payload, inclusive filho `criado`), a composição
  converge, o motivo vai em `familias.erro_mensagem` e o operador é avisado (`notificarCategoria`). Orçamento de 20 s
  por raiz e 60 s por rodada; raízes restantes voltam `adiada`.
- **publicar-split-ml** *(worker, split — ADR-0048 + ADR-0078 F2)* — produto que excede 100 cores,
  OU tem preços de publicação divergentes, OU já está particionado publica em N anúncios
  ("partições"); `publicar-familias` roteia esses três casos pra cá (`decidirSplit`, ver acima).
  **Particionamento por preço (ADR-0078 F2):** `particionarPorPreco` particiona primeiro pela faixa
  de preço (centavos inteiros); dentro do mesmo grupo de preço vale a regra alfabética/100 do
  ADR-0048 de sempre. Ancoragem é absoluta (cor já publicada nunca migra de partição); cor ancorada
  cujo preço diverge do resto da sua partição é conflito → 400 LOUD, nada é enviado (operador decide
  na Revisão: repreçar uniforme, marcar "somente estoque" ou remover+republicar). A faixa "viva" de
  cada partição vem de `preco_publicado_ml` das cores ancoradas, com fallback a um GET ao vivo
  (`lerStatus`) quando "somente estoque" não tem esse dado local. Título distinto por IA por
  partição, cap de estoque (99.999) via conector. Grava o item da partição cedo (anti-duplicação em
  retry); partição 0 herda `ml_item_id` existente. Catálogo por-partição é follow-up (hoje cobre só
  a partição 0). Retry de foto via QStash (ADR-0033). **Cache efêmero (2026-09-02):** ao esgotar os
  retries de foto (mesma condição de `publish-familia-ml` acima), zera `variacoes.ml_picture_id`
  das cores sem `ml_variation_id` e as `capa*_ml_picture_id` subidas neste attempt — partições já
  publicadas (`ml_variation_id` setado) não perdem o id.
  **Desconto/atacado por grupo de preço (ADR-0078 F2):** `resolverConfigGrupo` resolve a config
  efetiva de cada partição a partir das colunas por-variação (herança NULL do família-level; LOUD em
  config divergente dentro do mesmo grupo; LOUD se um produto com preços divergentes herdaria config
  família-level ATIVA sem confirmação explícita por faixa). Atacado (PxQ) é aplicado por partição na
  base do preço do grupo; `anuncios_externos.atacado_status`/`atacado_erro` guardam o resultado por
  partição, agregados em `familias.atacado_status` no fim (`agregarAtacadoStatus`: algum erro → erro,
  senão algum aplicado → aplicado).
  **CREATE em categoria User Products (ADR-0160, emenda 2026-11-09):** com nada no ar (`familias.ml_item_id`
  nulo e nenhuma linha de `anuncios_externos` ML com `item_externo_id`) e ≤100 cores, um pré-check do cache
  `ml_formato_publicacao` reenfileira o job inteiro no `publish` quando a categoria é `user_products`. Sem
  cache, cria primeiro a faixa com ≥2 cores (só ela revela `FORMATO_INCOMPATIVEL`); o erro semeia o cache e
  reenfileira no `publish`, sem retry. Estado misto, >100 cores em categoria UP e falha do enqueue viram erro
  explícito (`status='erro'`, lote finalizado). Falha ao ler `anuncios_externos` devolve 500 (QStash retenta)
  em vez de virar "nada no ar".
  **Controle de preço no UPDATE (ADR-0078, Fase 1):** mesmo comportamento do `update-familia-ml` no
  ramo UPDATE — em "somente estoque" nenhum push de preço/atacado; cor nova adota o preço vivo do
  anúncio (falha LOUD sem preço vivo válido); `preco_publicado_ml` gravado por SKU no sucesso
  (preço vivo em "somente estoque", recalculado caso contrário).
  **A partir da F2b**, a Revisão permite criar a divergência (prompt "aplicar às demais?" + config
  por faixa); o roteamento e o LOUD descritos acima passam a ser exercitados pela UI.
- **publicar-anuncio** *(worker genérico, E6 — ADR-0061)* — publica 1 família em 1 canal ≠ ML.
  Claim atômico por `(org, canal, codigo_pai)`: `pendente|erro → publicando`. Resolve a conexão da
  org, monta anúncio canônico, executa CREATE/UPDATE via conector, persiste em `anuncios_externos`.
  Idempotência: claim já ocupado (publicando/publicado) → devolve 200 sem reprocessar. Fila serial
  por `(canal, org)` garante rate limit por conta de vendedor (D-E6.4). Transitório (5xx/429) →
  mantém `publicando` e retorna 500 para o QStash retentar.
- **regenerar-copy-familia** — regera título/descrição via IA sem republicar. *(2026-12-02, emenda ADR-0044: em Beleza `MLB1246` sem atributo de cor, veta a cor única no título e pede a copy sem cor, então sem seção de cores; nunca grava `variacoes`)* *(2026-12-04, ADR-0213: mesmo roteamento `ehRamoBeleza`/`tituloBeleza` e troca 🧵→🧴 do process-familia)*
- **definir-categoria-familia** — grava a categoria escolhida pelo operador (busca livre,
  ADR-0057): `{familia_id, categoria_ml_id, categoria_nome}` (substitui o contrato antigo de 4
  tipos fixos, ADR-0009/0022). Categoria conhecida (linha/fita/botao/cola/cursor, ADR-0083) → caminho curado
  (`montarAtributosML`); categoria livre/genérica → `resolverAtributosGenericos` (mesmo fluxo
  schema+IA do process-familia, reusado). Kit vinculado (`kit_multiplicador > 1`, ADR-0151) reaplica
  `aplicarKitNosAtributos` com N depois de reconstruir os atributos (2026-10-27) — senão a emenda do
  ADR-0071 o trocaria por Unidade/1. Depois da IA, dois preenchimentos determinísticos fecham
  obrigatórios que ela não cobre: `preencherUnitsPerPack` (kit) e `preencherNomeObrigatorio`
  (`NAME` = nome do produto quando a categoria o exige — adendo ADR-0052, lote #11).
- **atributos-familia** *(JWT)* — ADR-0216: `action:'salvar-modelo'` (revalida com `errosModelo`, 422 `{erros}`;
  grava `MODEL` + `modelo_busca` origem `operador`) e `action:'sugerir-modelo'` (cascata `gerarModeloBusca` com
  `/trends` da categoria). Só família `pronto`/`erro`, CREATE, sem item no ML e não-kit (409); o UPDATE é
  condicional ao status, `ml_item_id` nulo e à mesma categoria.
- **atributos-familia** *(JWT)* — fallback da Camada 2B (ADR-0052): `action:'faltantes'` lista os
  obrigatórios não preenchidos COM schema (tipo/valores; `faltantesEditaveis` não pede `SIZE` quando `classificarFamilia === 'grade'` nem `GENDER` quando `familias.genero` está preenchido, 2026-10-17; o gate de publicação não muda) e `action:'salvar'` valida um valor
  server-side, faz merge em `atributos_ml`, marca `atributos_editados_pelo_operador` e recalcula
  `atributos_faltantes`. Base do editor inline na Revisão. `action:'buscar-categoria'` (ADR-0057)
  busca categorias reais do ML por texto livre (`buscarCategoriaPreditor`) e devolve também a
  sugestão não-vinculante da categoria do concorrente (`concorrencia_categoria_id` →
  `buscarNomeCategoria`), sem exigir categoria já definida. `buscarNomeCategoria` agora aplica
  `ehCategoriaMlValida()` (`^MLB\d+$`) antes de montar a URL — `concorrencia_categoria_id` é
  coluna livre pro cliente escrever e ia direto pro fetch com o token do vendedor sem o guard
  que as irmãs (`lerSchemaAtributos`, `buscarCategoriaDireta`) já tinham (achado F4,
  CLAUDE-SECURITY-20260822-113640, SSRF confinado a `api.mercadolibre.com`).
- **vincular-catalogo** *(worker, delay 10min)* — opt-in de catálogo por GTIN; uma decisão unificada
  por rodada reagenda `pendente` **e** `nao_elegivel` pelo mesmo backoff limitado
  (1h/6h/24h/48h; janela total de ~3,3 dias) ou finaliza e alerta via Telegram em
  no-match/ficha divergente/elegibilidade esgotada/elegibilidade não resolvida (ADR-0021/0036).
  **Revisão 2026-08-12 (spec `catalogo-em-risco`):** `pendente` dividia antes só o retry curto do
  QStash (minutos) — como a elegibilidade do ML leva horas ou dias, o retry esgotava e a família
  congelava para sempre (93 famílias / 296 variações em produção). O HTTP 500 ficou reservado para
  falha real: token, rede ou leitura da elegibilidade — esta última passou a **propagar** em vez de
  devolver resumo zerado, que finalizaria a rodada sem ter perguntado nada (mesmo guard aplicado ao
  caminho UP, onde a falha de leitura persistia `catalog_status='erro'` definitivo).
  O worker aceita `alertar: false` no **body do job**: suprime só o envio do Telegram e é propagado
  nos reagendamentos, para o backfill rodar sem enxurrada de mensagens. Job sem o campo (todas as
  publicações normais) alerta como sempre; `queue.ts` não conhece o campo de propósito, para não
  arrastar a frota QStash inteira no deploy. **Revisão 2026-08-14:** opt-in recusado porque o item ML
  ainda está `under_review` conta como `nao_elegivel` (mesmo backoff/alerta), não como `erro`
  terminal. **ADR-0088 Fase 2:** roteia por
  família Legacy (1 item, N variações — `vincularVariacoesCatalogo`) ou User Products (N itens
  filhos, cada cor seu próprio item ML sem `variations[]` — `vincularItensCatalogoUP`), detectado
  pela presença de linhas em `anuncios_externos_itens` (trava em `particao=0`, a única que a saga UP
  escreve hoje). No caso UP, elegibilidade/opt-in rodam por item (não por variação indexada) e o
  espelho `variacoes_externas` é pulado (o estado já vive granular em `anuncios_externos_itens.
  catalog_*`); o alerta de no-match é mantido, com as cores derivadas via join item→sku→`variacoes`.
  **Item plano (ADR-0021 rev. 2026-08-06):** a rota Legacy também cobre o item sem `variations[]`
  (ADR-0084) — `indexarElegibilidadeAnuncio` lê o status da raiz e indexa pelo item id, e
  `montarBodyOptinVariacao` faz o opt-in sem `variation_id`. Antes disso todo item plano ficava
  `pendente` para sempre.
  **Sugestão de categoria pela ficha de catálogo (ADR-0131):** quando o alerta dispara com
  `resumo.ficha_divergente > 0` e a família tem `catalogo_categoria_sugerida_id`/`_nome` preenchidos
  (calculados antes, no `process-familia` — sem chamada nova, só select a mais), `montarMensagemCatalogoNoMatch`
  (`_shared/notificacoes/telegram.ts`) ganha uma linha citando a categoria sugerida
  (`CatalogoNoMatchAlerta.categoriaSugerida`). **Kit vinculado (ADR-0151 D-5):**
  `guardKitVinculado` (`vinculacao.ts`), checado logo após carregar a família e ANTES de resolver
  conexão/token, devolve `200 { skip: 'kit vinculado — sem catálogo por design' }` para
  `kit_multiplicador is not null` — kit publica sem GTIN por design, então o catálogo sempre
  classificaria como divergente; alertar seria ruído garantido a cada publicação de kit. Risco
  aceito e registrado no ADR: categoria que exige catálogo pode pausar o kit sem aviso.
  Família de UPDATE (colunas nulas, sugestão não roda no
  UPDATE parcial) → linha omitida, comportamento atual preservado.

### Remoção / reprocessamento
- **remover-publicado** — remove todas as linhas publicadas de um mesmo `codigo_pai` (global
  por org+codigo_pai), limpa storage e `anuncios_externos`; bloqueia se há UPDATE em voo.
  **E6 (ADR-0061):** aceita `canal` (default `'mercado_livre'`) — remove só da linha
  `(org_id, canal, codigo_pai)` especificada, sem afetar o produto em outros canais.
  **Modo republicar (`preservar_familia: true`, "Corrigir e republicar", 2026-07-28):** pausa os
  itens no ML, preserva família/variações/imagens, zera os vínculos de publicação
  (`ml_item_id`, `ml_variation_id`, `preco_publicado_ml`, `anuncios_externos`), zera os caches
  efêmeros de foto (`capa*_ml_picture_id`, `variacoes.ml_picture_id`), define `operacao: 'CREATE'`
  e devolve o lote para `revisao` — a próxima publicação sobe fotos frescas e cria item novo. **Pausa da raiz Legacy (2026-08-17):** em
  família sem filhos UP a saga não roda, então o modo republicar pausa o PRÓPRIO `ml_item_id`
  (GET decide: `active` → PUT pausar; pausado/closed/moderado → segue sem PUT; 404/410 → item já
  sumiu, seguro; erro transiente aborta fail-closed ANTES de qualquer mutação local). Antes disso
  o anúncio Legacy ficava ativo e órfão no ML e a republicação criava duplicado. Esse caminho
  agora exige conexão ML viva (a remoção de Legacy/UP-esvaziada continua sem token).
  **Produto dividido (2026-10-18, revisão das Ações de Publicados):** `familias.ml_item_id` é só a
  partição 0 — as partições >0 vivem em `anuncios_externos.item_externo_id`. Desde v74 o Remover
  checa `sold_quantity` e encerra **todas** as partições (antes a venda na partição 1 não bloqueava
  e ela ficava viva e órfã no ML), o Republicar pausa todas antes de cortar o vínculo, e o guard de
  Kit Virtual (D-13) casa também pelos MLBs das partições.
  **Republicar pela família vigente (ADR-0185, v75, 2026-10-18):** o corte local é a RPC
  transacional `preparar_republicacao` — volta à Revisão a cópia **mais nova** com `ml_item_id`
  (`criado_em desc`, inclui snapshot de UPDATE ainda não publicado), os SKUs que só existem nas
  cópias anteriores passam para ela, as cópias anteriores são apagadas e os lotes recontados; a 2ª
  chamada recusa (`nao_publicada`), nunca um 2º CREATE. Recusa `em_processamento` (409) **antes** de
  pausar no ML se a cópia vigente estiver `pendente`/`processando`/`publicando`.
  `_shared/lote/recontar.ts` passou a lançar em erro de leitura — antes virava "lote vazio" e apagava
  o lote com as famílias restantes (vale também para `excluir-lote` v35 e `excluir-produto` v16).
  **Guarda completa de remoção UP (ADR-0088, 2026-07-23):** mini-saga própria
  (`_shared/user-products/remover-composicao.ts`) pausa TODOS os filhos com `item_externo_id`
  (mesmo os já `retirado=true` — nunca confia nesse campo como "seguro pular", crash real na janela
  entre ativar remoto e persistir local pode deixar um item genuinamente ativo) e só deleta local
  depois de confirmar por `GET`; TRY-ALL sobrevive a exceção por filho (`404`/`410` = item já sumiu
  no ML, seguro seguir). Qualquer `anuncios_externos` da família com `mudando_composicao=true`
  bloqueia a remoção inteira (`remocao_pendente`, HTTP 409 com a lista de SKUs pendentes) — a mesma
  flag cobre as janelas de crash da composição e da criação. Re-checagem do bloqueio roda de novo
  imediatamente antes de qualquer ação destrutiva (fecha, sem eliminar, a corrida entre o check
  inicial e o delete). Todas as queries agora falham alto em erro (antes, várias liam `{error}` e
  seguiam como se tivesse dado certo).
  **Kit vinculado (ADR-0151 D-14):** roda ANTES de qualquer mutação (mini-saga UP incluída) — se
  a família alvo NÃO é kit (`kit_multiplicador == null`), consulta kits vinculados com
  `kit_base_codigo_pai` = seu `codigo_pai` e status em `STATUS_KIT_VIVO`; achando algum, devolve
  409 `kit_vinculado_ativo` com a lista de multiplicadores, sem tocar no ML. Consulta fail-closed
  de propósito (diferente do `listarKitsVivos` do push, que é fail-open) — erro aqui não pode
  virar "sem kit" e remover a base por baixo de um kit vivo. A guard de banco
  (`familias_bloquear_remocao_com_kit`) é a última linha; esta é a primeira, com mensagem clara —
  a mensagem distingue "Corrigir e republicar" (`preservar_familia`, nunca apaga a base) de
  remoção de verdade (que também exige `excluir-produto`, ADR-0113, para o vínculo sumir de vez).
- **excluir-familia** — body `{ familia_id }`; "Tirar da revisão" (ADR-0199). Só sai família com `publicado_em` nulo e status `pronto`/`erro`; decisão pura em `decidir.ts` (`decidirExclusaoFamilia`): recusa 409 `publicada`, `em_voo`, `vinculada` (única linha que representa anúncio vivo), `kit`, `pxv` e `nao_conferido` (trava fechada). Mesma permissão do `excluir-lote`; DELETE condicional fecha a corrida com o worker; limpa movimentos órfãos, fecha o lote e apaga Storage best-effort. Não chama o ML.
- **excluir-lote** — exclui o lote; preserva publicados (ADR-0019); bloqueia se processando/publicando.
  **Guard anti-órfão (2026-08-13):** `publicado_em` sozinho não basta — o UPDATE pode ter criado a
  cor no ML e **não** marcar a família como publicada (guard de `update-familia-ml`: cor nova sem
  `seller_custom_field` devolvido). Apagar a última família que representa aquele
  `ml_variation_id` deixava a variação viva no anúncio sem nenhuma linha no banco: vendia e não
  baixava estoque (incidente da cor Azul da linha Xik, 2 unidades). `particionarExclusao` agora
  também preserva a família não publicada cujo vínculo `ml_item_id|ml_variation_id` não sobrevive
  em nenhuma outra família da org (`vinculosVivosFora`, lido por `lerVinculosVivosFora`).
  Reposição em revisão continua excluível: os vínculos que ela herda seguem vivos na família de
  origem. Consulta indisponível → **fail-closed** (preserva), porque preservar demais é
  reversível e a órfã só reaparece numa venda perdida.
- **Varredura de movimentos órfãos (ADR-0097, 2026-08-01)** — as **duas** funções acima chamam
  `limpar_movimentos_orfaos(org)` depois do delete das famílias commitar: `estoque_movimentos` não
  tem FK para `variacoes`, então o cascade não alcança o ledger e a exclusão deixava movimento de
  produto inexistente. Best-effort (falha só loga — a exclusão já commitou e a RPC é idempotente).
  A RPC preserva 4 motivos que nascem órfãos por construção (ADR-0097 D-1.1), incluindo o
  tombstone `cancelamento_sem_baixa` — guarda do D-19, não histórico.
  `remover-publicado` é a única porta onde a varredura pode levar **histórico de venda** junto:
  consequência aceita e registrada no ADR. O modo republicar (`preservar_familia`) não varre — o
  SKU continua vivo. `excluir-lote` devolve `movimentos_removidos` no JSON.
- **reprocessar-familia** — reseta `erro→pendente` e re-enfileira (guard idempotente, ADR-0030).
- **retentar-catalogo** *(HTTP, JWT manual — ADR-0021, 2026-08-14)* — re-enfileira
  `vincular-catalogo` (delay 60s) para família `publicado` com variação Legacy ou item UP em
  `erro`/`nao_elegivel`/`sem_produto`/`pendente` sem `catalog_listing_id`. Não altera estado no banco.
  **2026-10-18 (v14):** age na família `publicado` mais nova do `codigo_pai` (`publicado_em desc`,
  mesma ordem do `ingest-lote`), não na da linha (a mais antiga); a tela esconde o ↻ nas partições >0.
  `sem_produto` e `pendente` entraram em **2026-09-11**: sem eles a lista tornava terminais os dois
  estados mais transitórios que existem — o ML libera o opt-in mas a ficha ainda não existe
  (`sem_produto`), ou ainda está computando a elegibilidade (`pendente`). Caso que motivou: o
  Centrum da org DSA ficou preso em `sem_produto` de 12/08 a 11/09 **com o par dono↔catálogo já
  ativo no ML**, e só saiu por SQL manual. `ficha_divergente` segue fora por escopo — incluí-lo
  seria seguro (o worker rebusca a ficha e reroda `fichaEquivalente` antes de qualquer POST, então
  a trava do ADR-0021 continua valendo), mas é outra classe de problema.
  Publica com **`alertar: false`** (direto no QStash, não via `enfileirarVinculacaoCatalogo`): com
  `sem_produto` retentável, cada clique sem ficha nova finalizaria a rodada na hora e dispararia um
  Telegram "no-match" por clique. Quem clicou está na tela e vê o resultado ali.
- **reconciliar-user-products** *(HTTP, admin — ADR-0088, 2026-07-23)* — backfill: importa pro
  modelo User Products itens planos já existentes no ML publicados antes do ADR-0088
  (ADR-0084/0087), que hoje não têm linha em `anuncios_externos_itens`. 2 RPCs
  (`reconciliar_backfill_up_candidatas`/`..._upsert`, `security definer`, sem acesso a
  `anon`/`authenticated`): a 1ª lista candidatas server-side (última família por `codigo_pai`,
  `not exists` join contra `anuncios_externos`/`_itens` — sem paginação, sem risco de truncar);
  a 2ª faz o upsert de raiz+filho num único statement (evita corrida entre 2 execuções). Driver
  puro (`reconciliar-backfill.ts`) pula (nunca adivinha) candidata com GET falho, `variations`
  reais (é Legacy, não item plano), campos essenciais ausentes (`family_name`/sku/`user_product_id`)
  ou `seller_id` divergente do dono da conexão (posse); normaliza `status` estritamente pra
  `ativo`/`pausado`/`null` — nunca defaulta status desconhecido pra ativo.
- **invalidar-cache-cor** — limpa o cache Redis de cor de um código (após refazer a foto).

### Estoque (ADR-0094, Bloco A — EM PRODUÇÃO 2026-07-29)
- **sincronizar-estoque** *(worker, fila serial `estoque-{orgId}`)* — push **absoluto** (nunca
  delta) do estoque canônico (variações da família mais recente do produto) para todos os anúncios
  publicados do produto, exceto o `canal_origem` do job (a venda naquele canal já se decrementou
  sozinha). `resolverAlvosPush` (`_shared/estoque/alvos.ts`) resolve qual item externo recebe qual
  SKU nas três formas de publicação: variações num item, split em N partições (ADR-0048) e N itens
  planos user products (ADR-0088). Token por canal via `fabricarTokenPadrao` (hoje só ML; Shopee
  entra no E5). Falha de um canal nunca afeta outro (try/catch por alvo); exceção inesperada é
  tratada como retentável — devolve 500 para o QStash re-tentar (push absoluto é idempotente).
  **Kit Virtual (2026-10-28, emenda ADR-0154):** em push de reposição (`reativar`), item ML que
  recebeu saldo > 0 reativa o Kit Virtual `publicado` do qual é componente, se todos os componentes
  têm saldo (`reativarKitsVirtuais`). Só status; o kit segue fora do push de quantidade.
  **`skus` no job (2026-09-03):** restringe o push a uma lista de SKUs em vez do produto inteiro.
  Só o fluxo "Adicionar variação" usa — `lerPushPendente` marca `skuRestrito` quando o movimento
  tem `referencia_externa` `addvar:<familia>:<codigo>`, e `despacharPushPendente` inclui isso na
  chave de agrupamento e manda `skus: [sku]`. Filtra o `estoquePorSku` da base antes de
  `resolverAlvosPush`: as cores fora da lista não entram no payload e `montarVariacoesUpdate`
  preserva nelas o `available_quantity` do canal (ficam intactas, NÃO são removidas). O mapa
  completo continua valendo para os kits e para o alerta de zerado. Incidente que motivou: a
  entrada de 40 un. de uma cor recém-criada empurrou o saldo do app para todas as cores do
  `MLB7157545794` e zerou três cujo estoque tinha sido lançado direto no ML — variação com 0 some
  da vitrine.
  **Alerta de estoque zerado (ADR-0134):** depois do push — e só quando nenhum alvo ficou
  retentável — o worker varre `estoque_movimentos` por transições `>0 → 0` ainda sem `alertado_em`,
  marca com `UPDATE … WHERE alertado_em IS NULL … RETURNING` (a dedup contra a reentrega do QStash)
  e notifica a categoria `estoque`. A mensagem distingue produto inteiro zerado ("anúncio pausado
  no Mercado Livre") de variação isolada ("segue no ar sem ela"). Produto sem anúncio publicado tem
  os movimentos marcados **sem envio** — senão publicar um produto velho despejaria a história
  inteira de uma vez. "Tem anúncio" é *existir* anúncio publicado, não *haver alvo neste push*: na
  venda o job carrega o canal onde ela ocorreu e esse canal é excluído dos alvos, então com um só
  canal `alvos` fica vazio justamente quando o anúncio acabou de ser pausado. Reativação
  bem-sucedida manda o aviso de volta ao ar pela mesma categoria — uma vez por **família** que
  reativou (base OU cada kit vinculado, deduplicado por `codigo_pai`; família user products
  reativa N filhos e ainda sai um aviso só) e antes do eventual 500, porque na retentativa o
  anúncio já está ativo e o aviso se perderia. Cada alvo de push carrega a origem (base ou qual
  kit) para o texto citar quem de fato reativou, não sempre a base.
  **Reativação ao repor (ADR-0111):** com `reativar` no job e saldo > 0 no alvo, depois do push OK
  o worker lê o status ao vivo e devolve o anúncio de `pausado` para `ativo`. Lê antes de escrever
  (o job é reentregue): já ativo não recebe PUT. `moderado`/`encerrado`/`inativo`/`indisponivel`
  são intocados. Erro retentável na reativação entra na mesma lista do 500; definitivo é logado
  (`estoque_reativar_definitivo`) e o push segue como sucesso — o saldo já chegou.
  Quem liga a flag: `entrada-estoque` (direto) e o outbox, por **sinal da quantidade**
  (`lerPushPendente` marca `reposicao` quando `quantidade > 0`, então entrada e estorno entram e
  venda/ajuste não). O agrupamento de `despacharPushPendente` inclui `reposicao` na chave — sem
  isso a entrada seria despachada com a intenção da venda.
  **Kit vinculado (ADR-0151 D-6/D-7/D-13):** resolve a família canônica do job e, se o
  `codigo_pai` é de um kit (defensivo — nenhum caminho grava isso no ledger hoje), redireciona
  para a base (`processarSincronizacao`). Chama `listarKitsVivos` e faz **um `resolverAlvosPush`
  por família** (base e cada kit separados — juntar os mapas faria o item plano de 1 SKU do kit
  cair no fallback "manda o produto inteiro" com os SKUs errados). Saldo do kit é sempre
  `floor(estoque_base/N)`, calculado ao vivo a partir da **única** variação da base — mais de uma
  variação na base é `kit_com_base_multivariacao`, log e sem número inventado. **D-7 revisada:**
  com `kits.length > 0`, a exclusão por `canal_origem` não se aplica (`exclusao = null`) — reempurra
  base + todos os tamanhos de kit vinculados, sempre, porque push é absoluto e o resultado seria
  idêntico a excluir só o anúncio de origem; produto sem kit segue com a exclusão de sempre.
- **reconciliar-estoque** *(schedule QStash)* — rede de segurança do **push**, não do webhook
  (D-12): só re-empurra produtos que **têm movimento no ledger** (outbox pendente, drenado pelo
  mesmo `despacharPushPendente` do `sync-venda`, ou movimento nas últimas 24h já despachado mas cujo
  push falhou em definitivo no canal). **Nunca** re-empurra produto sem movimento — um webhook de
  venda perdido significa que o saldo local está **alto demais**, e reempurrar restauraria unidades
  já vendidas. Produto com caso em `estoque_divergencias` sai do reenvio de 24 h (ADR-0234). Paginado (`paginarTudo`, teto de 5 páginas × 200 por org por execução). Schedule
  criado em produção: **`30 12 * * *`**, 3 retries, body `{}`
  (`scd_5WETvRdUHQr7pzKqgv4Pg4QrFNgA`). O re-push do passo 2 vai **sem** `reativar` de propósito:
  ele alcança produto com movimento recente, e reativar ali traria de volta um anúncio pausado à
  mão sem ninguém ter reposto nada (ADR-0111).

### Conferência no Mercado Livre (ADR-0195)
- **confirmar-publicacao-ml** *(worker QStash, `verify_jwt=false`, fora da fila serial)* — relê os
  itens escritos por `update-familia-ml` e `publicar-split-ml` (`/items/bulk`, `lerEstoqueItens`) e
  compara com o valor enviado, somando os movimentos do ledger desde `enviado_em - 5 min`. Só lê:
  nunca escreve no ML nem reenvia estoque. Leituras com atraso de 60, 180 e 600 s; fecha
  `confirmacoes_ml` em `confirmado`, `inconclusivo` ou `falhou`. `falhou` avisa em `estoque`
  (sino e Telegram) com chave por família e versão. Claim atômico por `enviado_em` e `tentativas`:
  entrega dupla, reentrega e job de escrita antiga encerram sem efeito.

### Estoque (ADR-0094, Bloco B — módulo pago `estoque`, EM PRODUÇÃO 2026-07-29)

As duas são chamadas pelo **app** com o JWT do usuário (não pelo QStash), então `verify_jwt = true`
— declarado explicitamente no `config.toml` ao lado dos workers, para a intenção ficar registrada.
Ambas resolvem a identidade com `requireUserOrg(req, { access: 'write' })` e recusam org sem o
módulo com **403** via `exigirModulo` (`_shared/produto/modulo.ts`), que **fecha por padrão**:
falha ao ler `organizations` não libera.

- **cadastrar-produto** — cadastro manual de produto (D-1/D-1.1; código automático, ADR-0096).
  Grava um **lote normal** com `origem='manual'`, reusando o lote manual ABERTO da org, e cai na
  **mesma Revisão de sempre** — `process-familia`, `publish-familia-ml`, split e user products
  não mudam uma linha. Validação pura em `_shared/produto/validar.ts` (`validarProdutoNovo` /
  `montarLinhasProduto`), com trava **LOUD de `origem`**: `familias.origem` é `NOT NULL DEFAULT
  'nacional'`, então omitir o campo gravaria imposto errado em silêncio (ADR-0055) — a edge
  responde 400 em vez de assumir.
  **Cadastro a partir de nota de compra (ADR-0181, emenda 2026-10-17):** com `origemNota === true`, grava `familias.mudanca_estrutural.refNota = nfe:<chave44>:<nItem>`; reenvio com `refNota` diferente → 409. A importação retoma o produto cadastrado para aquele item (prioridade: manual > cadastrado desta nota > vínculo > GTIN; vários códigos → escolha explícita). `REF_NOTA` vive em `_shared/nfe/ref-nota.ts`. Deploy 2026-10-17: `cadastrar-produto` v29, `adicionar-variacoes-familia` v19.
  **Marca / Fabricante (emenda ADR-0188, 2026-11-07):** `marca` preenchida grava `familias.marca` em qualquer org (vira BRAND e MANUFACTURER no ML, antes do fornecedor). Com `origemNota`, marca vazia → 400 (`errosMarcaDaNota`), cobrado só no ramo de criação para o retry de família já gravada recuperar; reenvio com marca diferente da gravada → 409 (`marcaDiverge`). Deploy 2026-11-08: `cadastrar-produto` v44, `adicionar-variacoes-familia` v31.
  **Código gerado pelo sistema (ADR-0096), não mais pelo operador.** O payload não carrega mais
  `codigoPai` nem `codigo` por variação; passa a exigir `chaveCadastro` (uuid, validado com trava
  LOUD em `validarProdutoNovo` — ausência ou formato inválido é 400). A edge reserva a faixa
  numérica via RPC `proximo_codigo_produto(org, 1 + N variações)` e deriva PAI + SKUs com
  `derivarCodigos` (`_shared/produto/codigos.ts`), oito dígitos com zeros à esquerda
  (`00000001`), o PAI sendo o menor número da faixa (D-1/D-2 do ADR-0096). Faixa que ultrapassa
  `99999999` falha LOUD (D-5), sem truncar.
  Reenvio com a mesma `chaveCadastro` (D-9 do ADR-0096) tem três desfechos possíveis, só dois
  deles são guard de 409 — o primeiro é o retorno feliz da idempotência: (1) **200, idempotente**
  — cadastro já gravado e igual ao enviado devolve o resultado original, sem criar nada; (2)
  **409, cadastro em andamento, SEM `familiaId`** — a família com aquela `chaveCadastro` existe
  mas ainda não tem variações gravadas (janela entre os dois inserts) ou está em corrida com
  outra submissão da mesma chave; resposta é "tente novamente", sem `familiaId` porque não há o
  que abrir ainda; (3) **409, cadastro gravado diverge do enviado, COM `familiaId`/`loteId`** —
  o formulário mudou entre tentativas com a mesma chave (`variacoesDivergem`, `processar.ts`); a
  família É verificável e completa, então a resposta carrega `familiaId`/`loteId` para a tela
  oferecer "abrir na Revisão" em vez de mandar "tentar de novo" (que geraria loop). O mesmo 409
  cobre o **estoque inicial alterado no reenvio** (`estoqueInicialDiverge`): a contrapartida dele
  não é `variacoes.estoque` (que nasce 0), e sim o ledger — a edge lê `estoque_movimentos` pelas
  referências `cadastro:{familiaId}:{codigo}` e compara `quantidade` com o `estoqueInicial`
  enviado. Sem movimento = retry legítimo (aplica); quantidade diferente (inclusive campo zerado)
  = 409, porque `registrar_entrada` faria no-op silencioso pela unique da referência e a tela
  mostraria sucesso com o número errado. Falha ao ler o ledger é **500**, nunca "nada aplicado". Os guards de
  duplicata sobre os códigos GERADOS
  cruzam as duas tabelas (`familias.codigo_pai` **e** `variacoes.codigo`, D-6 do ADR-0096); se
  colidirem, a edge ressincroniza a sequência com o maior código existente e tenta reservar
  de novo — colidindo ainda assim, é 500 de erro de sistema, nunca instrução ao operador
  (D-4.1/D-10 do ADR-0096, porque o operador não escolheu nenhum código para "renomear").
  Ordem que **não pode mudar**: o lote reusado só é marcado `processando` **depois** do insert da
  família; antes disso existe janela para `talvezFinalizarLote` fechar o lote e a família nascer
  dentro de um lote fechado. Estoque inicial entra por `registrar_entrada` (caminho único, D-15)
  com referência `cadastro:{familiaId}:{codigo}`, o que torna o retry no-op.
  **Sem transação de propósito** (tabela + RPC `security definer` + QStash são três caminhos, e o
  supabase-js não expõe transação multi-statement): o desenho compensa com idempotência. Estado
  parcial volta explícito no corpo (`filaOk`, `falhasEstoque`) — a tela nunca reporta sucesso limpo
  com pendência.
- **entrada-estoque** — entrada de mercadoria. Chama `registrar_entrada` e enfileira o push
  absoluto para **todos** os canais (`canal_origem: null`). `ref` de idempotência é
  **obrigatória** (o cliente gera um uuid por submissão): sem ela, duplo clique soma o saldo 2× e
  sobrescreve o custo 2×, e isso é caminho financeiro. O enfileiramento do push roda **também** no
  caminho duplicado — se a 1ª tentativa aplicou a entrada e morreu antes de enfileirar, o retry
  cairia em `duplicada` e o push nunca aconteceria; push absoluto é idempotente, então
  re-enfileirar é mais barato que perder a propagação. `pushOk: false` **não** é erro de entrada:
  o saldo já é verdade e a reconciliação diária recupera o push.
  **Lote (2026-09-03):** aceita `{ itens: [{codigo, quantidade, custo?}], documento?, ref }` além
  do formato de uma cor (`{codigo, quantidade, …}`, que segue valendo e continua devolvendo 400 no
  erro). Miolo em `processar.ts` + `validar.ts`, testáveis sem Deno — espelho do `ajustar-estoque`.
  **Pedido de compra (ADR-0207 §16):** `pedidoCompraId?` (uuid) no corpo de uma cor ou **por item** no
  lote (um pedido só por submissão). Com pedido, a submissão inteira vai numa chamada a
  `registrar_entrada_lote` (uma transação: trava o pedido primeiro, `registrar_entrada` por cor com
  `com_pedido`); qualquer recusa desfaz todas as cores e vira 400 em pt-BR (`_shared/reposicao/erro-pedido.ts`),
  e o push só sai depois do sucesso. Sem pedido, o caminho por cor fica idêntico ao de antes.
  **`ref` por item** (`entrada:{ref}:{codigo}`); a cor única mantém a ref histórica
  `entrada:{ref}`, porque mudar o formato faria um retry de submissão antiga somar o saldo de
  novo. Erro é por item (o diálogo fica aberto mostrando o que não entrou) e sai **um** push por
  `codigo_pai` tocado, com `reativar: true` e **sem** `skus` — aqui o push do produto inteiro é o
  desejado. Custo `null` preserva o custo do SKU (`custo = coalesce(p_custo, custo)`), o que
  importa no lote: o operador repõe N cores sem redigitar custo.
- **ajustar-estoque** (ADR-0110) — reduz ou zera saldo. **Admin-only** (`requireUserOrg` devolve
  `isAdmin`; paridade com pausar/reativar, ADR-0060) e restrita ao módulo `estoque`. Body é uma
  **lista**: `{ ajustes: [{codigo, novoSaldo}], observacao?, ref }` — 1 item ajusta uma variação,
  N itens zeram o produto inteiro. **`ref` por item** (`ajuste:{ref}:{codigo}`, montada em
  `validar.ts`): o índice de idempotência é `(org_id, referencia_externa)`, então uma `ref`
  compartilhada faria o 2º item colidir e voltar como "duplicada" — o "Zerar tudo" aplicaria só a
  primeira cor e devolveria sucesso. Pelo mesmo motivo, **SKU repetido na lista é 400**, nunca
  dedupe silencioso. Resultado vem **por item** (`{codigo, estoque, duplicada, erro?}`): um item
  que falha não impede os seguintes, e a tela mostra o que não entrou. O push (`canal_origem:
  null`) sai **uma vez por `codigo_pai`** e **sempre** — inclusive quando tudo veio duplicado ou
  com delta 0, mesmo contrato da entrada. **Só reduz**: aumento é recusado pela RPC apontando para
  a Entrada, que exige custo (ADR-0055).
- **excluir-produto** (ADR-0113) — apaga produto do Estoque. **Admin-only** e restrita ao módulo
  `estoque`, como o ajuste. Body `{ codigo_pai }` — a exclusão é por código, não por família: o
  delete leva **todas** as famílias daquele `codigo_pai` na org (ciclos de UPDATE deixam várias, e
  deixar irmãs vivas faria o produto reaparecer na lista). **Recusa com 409 se qualquer uma delas
  tiver `ml_item_id`**: apagar família publicada cortaria o vínculo de UPDATE do `ingest-lote` e a
  próxima planilha viraria anúncio duplicado (ADR-0019) — publicado sai por `remover-publicado`.
  Também 409 com família em `publicando`/`processando`, e com linha em `anuncios_externos` que
  tenha `item_externo_id`, `status='publicado'` ou `status in ('pendente','publicando')`: na janela
  `criacao_incerta` (ADR-0088) o POST já saiu para o ML sem o id ter voltado, então `ml_item_id is
  null` não prova "nunca foi ao ar". `status='erro'` **sem** `item_externo_id` segue deletável — de
  propósito: recusar por linha nua tornaria um publish que falhou indeletável pelas duas portas. Apaga as fotos do Storage sob o prefixo do
  **dono** de cada família (mesmo guard de posse de `remover-publicado`), e roda
  `limparMovimentosOrfaos` **depois** do delete (ADR-0097 D-2). Nunca toca o ML.
- **adicionar-variacoes-familia** (ADR-0129) — admin adiciona N cores novas a uma família **já
  publicada** no ML, direto da tela Estoque, sem passar pela Revisão (D-10). **Admin-only** (mesmo
  gate copiado de `atualizar-status-publicado`: `!isAdmin && support?.scope !== 'full'` → 403 +
  `auditarOperacaoSuporte('denied')`) e restrita ao módulo `estoque`.
  Body: `{ familia_id, chave, variacoes: [{codigo, nome, gtin, preco, custo, estoqueInicial,
  pesoGramas, alturaCm, larguraCm, comprimentoCm, imagemPath}] }` — `familia_id` só resolve
  `codigo_pai` (é a família canônica que a tela Estoque conhece, não necessariamente a última
  publicada); `codigo` normaliza 1-8 dígitos para 8 com `padStart`; `imagemPath` precisa começar
  com `${userId}/` e não conter `..`. Resposta 200: `{ loteId, familiaId, publicacaoOk: boolean,
  falhasEstoque: string[], jaExistia?: true }`. 400: `{ erros: [{campo, mensagem}] }` ou `{ error
  }`. 403: sem admin / sem módulo. 409: `{ error, conflitos?: string[] }` — código já usado por
  outro produto na org, lote não-terminal em andamento para o mesmo `codigo_pai` (**D-8**:
  `familias.status not in ('publicado','erro')`), família ainda não publicada no ML, `codigo_pai`
  ou alguma variação viva fora do padrão de 8 dígitos, ou corrida de dupla submissão com a mesma
  `chave` (23505).
  **Preço da cor nova (adendo ADR-0129, 12/11/2026):** em família **User Products** a cor nova
  grava `preco_publicacao` = preço **base** vivo das irmãs no ML (`original_price ?? price`, menor
  entre os itens vivos, via `/items/bulk` — `_shared/preco/preco-base-vivo.ts`), independente de
  promoção; o preço digitado não define o de publicação. **Fail-closed:** sem leitura confiável
  (conexão ausente, ML fora, nada legível) responde **503** *antes* de reservar código, criar lote ou
  família. Família **Legacy** segue o preço uniforme das irmãs (`garantirPrecoUniforme`). Deploy
  2026-11-12: `adicionar-variacoes-familia` v37.
  **Idempotência por `chave` → `familias.chave_cadastro`**: um retry com a mesma chave devolve
  `jaExistia: true` sem duplicar família/estoque/publicação; se a família do retry ainda está
  `'pronto'` (a 1ª tentativa morreu **antes** de encadear a publicação), re-encadeia
  `publicar-familias` no próprio retry em vez de fabricar `publicacaoOk: true` — o claim de
  `publicar-familias` só pega `'pronto'`/`'erro'`, então repetir nunca duplica publicação.
  **Clona** a família publicada mais recente por `(org_id, codigo_pai)` (`ml_item_id not null`,
  ordenada por `publicado_em desc`) + suas variações vivas para um **lote dedicado** desta
  submissão (não reusa o lote manual aberto do ADR-0094 D-1.1 — a unique
  `familias_lote_id_codigo_pai_key` colidiria com a família CREATE original se o produto nasceu
  por cadastro manual). Estoque clonado vem da família **mais recente** por `codigo_pai` (qualquer
  status, pode ser mais nova que a última publicada se uma tentativa de UPDATE anterior falhou
  depois) — é o saldo canônico mostrado na tela Estoque. `preco_publicacao` da cor nova = menor
  `preco_publicacao` não-nulo entre as irmãs **incluídas**, senão o preço digitado (mesma regra do
  `ingest-lote`, mantém `garantirPrecoUniforme` feliz). Falha no insert das variações deleta a
  família **e o lote** criados (lote dedicado sem família é lixo — nada mais o referencia).
  Estoque inicial de cada cor nova entra pelo **ledger** (`registrar_entrada`, ref
  `addvar:{familiaId}:{codigo}`); falha não aborta, entra em `falhasEstoque[]`.
  **Encadeamento com `publicar-familias` (não `enfileirarFamilias`)**: o sketch original do ADR
  levaria a `process-familia`, que para UPDATE só resolve cor e marca `'pronto'` — o lote ficaria
  parado esperando clique manual na Revisão, violando D-10. A edge faz `fetch` server-to-server
  para `publicar-familias` com o **mesmo JWT** do chamador (a edge de destino roda o próprio
  `requireUserOrg`, autorização não se perde no repasse); NÃO envia `somente_estoque_*` — adicionar
  variação é mudança de **composição**, não reposição, e o invariante do ADR-0104 §4 exige o
  caminho completo de UPDATE. Mesmo assim as cores já publicadas não são tocadas (2026-09-03,
  pedido do Diego): o worker deriva `preservarPublicadas` do lote `origem='manual'` e escreve só
  a cor nova, que entra no preço vivo do anúncio. Lote nasce em `status='publicando'` de propósito — **nunca** aparece
  na fila de Revisão; se o encadeamento falhar, rebaixa para `'revisao'` só como rota de
  recuperação visível na tela Lotes.
  **Grade (cor × tamanho), ADR-0166 amendment 2026-09-24c:** cada variação do body ganha
  `tamanho?: string`; com tamanho o `codigo` é **proibido** (gerado pelo sistema via
  `proximo_codigo_produto`, mesma reserva + resync do `cadastrar-produto`) e vale exatamente uma
  origem de foto — `imagemPath` (upload novo) **ou** `fotoDeCodigo` (herda `imagem_path`/
  `ml_picture_id` do SKU vivo daquele código, mesma cor; a edge copia no servidor, nunca aceita o
  `imagem_path` do irmão vindo do front). Chaves ausentes (`codigo`, `tamanho`, `imagemPath`,
  `fotoDeCodigo`) são **omitidas no JSON, nunca `null`** — a validação trata `undefined` como
  ausência real. Resposta 200 ganhou `codigos: string[]` (os códigos novos, gerados ou digitados).
  Validações novas em `validarGrade` (400, antes de qualquer escrita): família com tamanho só
  segue se estiver em User Products (`classificarFamilia` sobre as variações vivas **incluídas** —
  as excluídas não decidem o tipo, mas contam para o par); `familias.genero` preenchido; o tipo
  (roupa/calçado) é o da família publicada (tamanhos das incluídas), não a união dos tipos da org;
  tamanho ∈ whitelist do tipo e numeração publicável para o gênero; par `(cor, tamanho)` não repete
  entre as vivas (todas, inclusive excluídas) nem na própria submissão, com a cor normalizada pelo
  mesmo dicionário do ML (`normalizarNomeCor`). Teto de 60 variações (existentes + novas) passa a
  valer só para família de grade — família simples continua sem teto próprio (INV-1). **Retry com a
  mesma `chave`:** a intenção da submissão original fica gravada em
  `familias.mudanca_estrutural.intencao`; um retry é conferido contra ela e devolve 409
  "divergente" se o body mudou, ou 409 "incompleto" se a 1ª tentativa morreu entre o insert da
  família e o das variações (< 2 min: "tente novamente"; ≥ 2 min: a família órfã deste fluxo é
  apagada e o retry segue limpo). Família criada antes desta mudança não tem `intencao` → segue o
  comportamento antigo (`jaExistia: true` sem reconferir).
- **criar-kit-vinculado** (ADR-0151) — cria kit(s) "N unidades" a partir de uma família-base
  existente, direto da tela Estoque. **Admin-only** (mesmo gate de `adicionar-variacoes-familia`)
  e restrita ao módulo `estoque` (`exigirModulo`). Body: `{ familia_base_id, kits: [{
  multiplicador (2-6), chave_cadastro, titulo, descricao, preco, gtin?, imagem_path?, altura_cm,
  largura_cm, comprimento_cm, atacado? }], categoria_override?: { categoria_ml_id, categoria_nome } }`.
  `categoria_override` é opcional: null/ausente herda a categoria da base (comportamento
  original, intocado); presente, o kit publica numa categoria do ML diferente da unidade avulsa
  (item 16, motivado por conflito de logística Mercado Envios entre a categoria da base e a do
  kit). 400 por payload inválido ou por
  `base_sem_custo`/`base_sem_peso`/`base_sem_categoria`; 409 `base_multivariacao` (D-10: só
  produto sem cor), `base_e_kit` (kit de kit não existe) ou `kit_duplicado` (multiplicador já
  vivo na base ou repetido na mesma submissão); 400 `categoria_sem_kit` quando a categoria do ML
  não expõe `SALE_FORMAT` "Kit" nem "Pack" nem o multiplicador `UNITS_PER_PACKAGE` (tag
  `pack_multiplier`, ex.: Coloração MLB264861 — emendas ADR-0151 de 13/11 e 15/11)
  (`aplicarKitNosAtributos` falha LOUD — não faz o no-op do ADR-0071, porque aqui um no-op
  publicaria N unidades ao preço de uma).
  **Não roda `process-familia`** (D-3): `montarFamiliaKit`/`montarVariacaoKit`
  (`processar.ts`) clonam a família-base (`STRIP_FAMILIA_KIT`/`STRIP_VARIACAO_KIT`) já em
  `status='pronto'`, com `custo`/`peso_gramas` × N, `estoque` sempre 0, GTIN nunca herdado
  (D-5) e atributos com `SALE_FORMAT=Kit`/`UNITS_PER_PACK=N` sobrepostos por
  `aplicarKitNosAtributos`. `chave_cadastro` é **uma por kit** (não uma por submissão — um
  índice único por submissão colidiria no 2º tamanho de um clique multi-kit e o rollback
  derrubaria todos). Reenvio com as mesmas chaves é idempotente: kit já criado não duplica,
  e se ainda está `'pronto'`/`'erro'` (1ª tentativa morreu antes de encadear) reencadeia em vez
  de fabricar sucesso — mesmo padrão do `adicionar-variacoes-familia`. Códigos: `1 PAI + 1 SKU`
  por kit via `proximo_codigo_produto`, com o mesmo resync-e-tenta-de-novo em colisão do
  `cadastrar-produto` (ADR-0096).
  **Lote técnico dedicado por submissão, nascido em `status='publicando'`** (nunca o lote manual
  aberto, e nunca `'processando'`) — impede que o trigger `update_lote_counters` promova o lote a
  `'revisao'` no INSERT da 1ª família de kit, o que deixaria o kit publicável **antes** da base
  (fura D-2). Continua visível na tela de Lotes (roteado para `/progresso`, sem botão Publicar).
  **Encadeia `publicar-familias`** (server-to-server, JWT do chamador, mesmo padrão de
  `adicionar-variacoes-familia`) só quando a base **já tem `ml_item_id`** (caminho Publicados) —
  kits criados com a base ainda em Revisão ficam em `'pronto'` sem encadear; é o **CREATE da
  base** que os reclama depois, via claim atômico `pronto|erro → publicando` em
  `publish-familia-ml/processar.ts` (sem o claim, `decidirStatusLote` reabriria o lote técnico
  como `'revisao'` ao publicar o primeiro kit).

- **importar-nota-compra** (ADR-0181) — importa NF-e de compra (XML) e dá entrada no estoque.
  `verify_jwt = true`, `requireUserOrg(write)`, gate `exigirModulo('estoque')` e exige PJ com CNPJ
  em `empresa_fiscal` (403 sem ele). Body: o **XML em texto** + as decisões do operador
  (distribuição na grade, fator de conversão, aceite da divergência de `vNF`); **o servidor lê o
  próprio XML** (`_shared/nfe/ler-nfe.ts`) e recalcula conciliação, rateio e custos
  (`_shared/nfe/regras.ts`) — nada vindo do navegador é confiado (D-2). Grava o XML no bucket
  privado `notas-compra` (endereçado por `xml_sha256`; reenvio idêntico = `ja_existia`, não
  sobrescreve) e chama a RPC `importar_nota_compra` (transação única: nota, itens, distribuição,
  vínculos de fornecedor e `registrar_entrada_nota_pendente` com ref `nfe:{chave}:{nItem}:{codigo}`).
  **Pedido de compra (ADR-0207 §16):** `pedidoCompraId?` (uuid) opcional vira `p_pedido_compra`; a RPC
  recusa (400 em pt-BR) pedido de outro CNPJ, sem SKU da nota ou fora de aprovado/enviado/parcial/recebido,
  antes de lançar estoque. Sem ele, args e resposta idênticos aos de antes.
  Chave já importada responde "já importada" sem somar de novo. Push de estoque enfileirado por
  `codigo_pai`; `{ pushOk }` no corpo. Variante `{ reenviarPush: { chave } }` só reenfileira o push
  ("Reenviar estoque"). 400 com `{ error }` em validação/regra.
- **desfazer-nota-compra** (ADR-0181 D-11) — desfaz (`desfeita`) ou cancela (`cancelada`) uma nota
  importada. **Admin-only** (`autorizarDesfazer`) e gate `estoque`. Chama a RPC `desfazer_nota_compra`
  (advisory lock + `FOR UPDATE` no saldo, guard de família canônica). Idempotente: nota já desfeita
  responde `{ jaEstava: true }` sem mexer no saldo. Resposta `{ pushOk, jaEstava }`.
- **inventario** (ADR-0181 D-12, Plano 2b-2; EM PRODUÇÃO desde 2026-10-17 (main `b4250469`; 3 migrations aplicadas; edge `inventario` v1; validado em runtime em org de teste descartável)) — `verify_jwt = true`, gate `estoque`; `POST` com `acao`.
  `hoje` (membro): saldo × custo médio ponderado móvel agora, via `inventario_hoje_json` (não é foto). `foto` com `data_base: 'AAAA-12-31'`
  (membro): cabeçalho + itens via `inventario_foto_json(p_org, p_data_base)`. `salvar` com `inventario_id`, `versao`, `itens` (**admin**):
  `salvar_contagem_inventario`; versão obsoleta → 409. `confirmar` com `inventario_id`, `versao` (**admin**): `confirmar_inventario`
  converte a diferença em movimento (falta = ajuste relativo, sobra = entrada sem custo; justificativa obrigatória) e enfileira o push de estoque.
  Erros de regra → 400/404/409 com `{ error }`. A foto em si nasce no `pg_cron`, não na edge.
- **baixar-notas-venda** (ADR-0181 Plano 2a; em produção desde 2026-10-16, v1) —
  repassa o zip de XMLs fiscais do mês (download por período do ML) para o pacote do contador montado no navegador.
  `verify_jwt = true`, gate `estoque`, conexão ML da org; `POST { mes: 'AAAA-MM' }`. Devolve `application/octet-stream`
  (stream, sem parse nem gravação) com `X-Org-Id`, `X-Conta-Ml` e `Access-Control-Expose-Headers: X-Org-Id, X-Conta-Ml`; mês sem nota → `200 { vazio: true }`; erros em JSON (400 mês
  inválido/futuro, 409 sem conexão ou ML recusou, 429 limite do ML ou trava local, 502 ML indisponível/resposta ambígua ou falha interna Redis/banco/token — "Falha interna ao preparar o download…"; erro de sessão/acesso → JSON "Sessão expirada ou sem acesso — entre de novo." com o status original).
  Trava Redis `lock:notas-venda:<conexaoId>` (460 s enquanto baixa, cooldown de 60 s ao terminar). Lógica em
  `processar.ts` (testada); `index.ts` só HTTP. Suporte em modo somente leitura não exporta.
  Plano 2b-1 (em produção desde 2026-10-16, v2): o alvo da auditoria passa a ser `{ type: 'pacote_contador_mes', id: mes }`
  (audita o pacote inteiro, vendas + compras) e a falha de auditoria responde 502 `{ error, codigo: 'auditoria' }`, que o navegador trata como erro fatal. As compras do pacote não passam por esta edge (leitura direta por RLS no navegador).

- **fotos-base-kit** (ADR-0204, em branch, não deployada) — leitura da proposta de galeria da base para o kit vinculado: fotos 2–7 de `item.pictures` do anúncio publicado da base (ML `/items/bulk`), limitadas pela categoria do kit. Admin + módulo `estoque` (`verify_jwt=true`, entrada em `supabase/config.toml`). Não escreve. Sem base publicada: sem galeria, sem erro.
- **criar-kit-vinculado** (ADR-0204) — passa a aceitar `kits[i].galeria` (ids); grava `proposta ∩ pedido` (recalculada no servidor) em `variacoes.galeria_ml_fotos` do kit.
- **publish-familia-ml** (ADR-0204) — para kit vinculado com `galeria_ml_fotos` não vazia, `AnuncioCanonico.galeriaFotoIds` leva os ids ao fim de `pictures` via `montarPayloadItem(galeriaExtra)`, após `revalidarGaleria`. Se o ML recusar foto, `galeria-recusa.ts` zera a coluna (sem limpar o cache da capa): Legacy faz 2º POST sem galeria; UP faz retry com tentativas < 10, senão `status:'erro'`. `_shared/publicacao/retry.ts` exporta `MAX_RETRIES_TRANSIENTES`. Sem galeria o payload não muda. Deploy pendente: também o fecho dos importadores de `_shared/ml/publicar.ts`, `_shared/canais/*`, `_shared/user-products/publicar-familia-up.ts`, `_shared/publicacao/retry.ts`.
- **Redeploy da galeria do kit vinculado (ADR-0204):** `fotos-base-kit` (nova), `criar-kit-vinculado`, `publish-familia-ml` + o fecho transitivo dos importadores de `_shared/ml/publicar.ts` (inclui `ml/catalogo.ts`), `_shared/canais/mercado-livre.ts`, `_shared/user-products/publicar-familia-up.ts` e `_shared/publicacao/retry.ts`: `vincular-catalogo`, `pulse-coletar`, `atualizar-status-publicado`, `update-familia-ml`, `status-publicados`, `sincronizar-estoque`, `publicar-split-ml`, `publicar-anuncio`, `process-familia`, `operacoes-massa`, `monitorar-moderados`, `metricas-vendas`, `kit-transferencia`, `criar-kit-variacao`, `reconciliar-convergencia-up` (`remover-publicado` NÃO importa esses módulos; `canais/contrato.ts` é só tipo). Recalcular o fecho por script antes do deploy e conferir a versão ativa de cada função.

- **gerar-capa-kit-unidades** (ADR-0205, em branch, não deployada) — capa do kit vinculado com N unidades por IA. POST `{ request_id, familia_base_id, n }`, `n` 2..6. Admin (ou suporte `full`) + módulo `imagem_ia` (`verify_jwt=true`, entrada em `supabase/config.toml`). A foto da base é lida no servidor. Reserva a tentativa pela RPC `kit_capa_unidades_reservar`: teto de 6 tentativas por (org, base, n) em 24 h, acima disso 429 `teto_diario`. Verificação por visão fail-closed (`_shared/ai/foto-kit-unidades.ts`: `montarPedidoUnidades`, `avaliarUnidades`, `verificarUnidades`; `visaoJson` exportada de `foto-kit-fiel.ts`). Persiste em `kit_variacao_imagens` (linha com `n`) e reaproveita a cobrança existente por imagem aprovada. A foto só entra no kit após o operador clicar "Usar esta foto".
- **criar-kit-vinculado** (ADR-0205) — recusa `imagemPath` de fora da org (400 `foto_nao_autorizada`, `fotoDaOrg`), só quando difere da capa herdada.
- **Deploy da capa com N unidades (ADR-0205):** `supabase db push` das 2 migrations ANTES; depois `gerar-capa-kit-unidades` (nova), `gerar-foto-kit`, `criar-kit-vinculado`, `criar-kit-variacao` (+ fecho de `_shared/galeria/referencias.ts` e `foto-kit-fiel.ts`); conferir a versão ativa.

### Reposição (ADR-0207) — código pronto, deploy pendente

- **reposicao** — `verify_jwt = true`, gate `reposicao` (403 sem o módulo, em leitura e escrita).
  `GET` monta a tela: `lerDados` (`_shared/reposicao/dados.ts`, **6 fontes**, sem consulta por
  SKU/dia/pedido; só páginas de 1000 a mais) → `calcularReposicao` (`calculo.ts`) → `{ config, resultado, skus, familias, naoRepor,
  rascunhos, pedidos }` (tipos em `_shared/reposicao/tipos.ts`, importáveis pelo front). Sem
  `reposicao_config` → `config: null` e listas vazias. `GET ?visao=full` (ADR-0233) → `{ produtos: { [codigoPai]: 'fora' | 'full' | 'kit' | 'nao_lida' } }`:
  logística lida ao vivo no ML (`situacao-full.ts`), só leitura; o cálculo do envio (`envio-full.ts`) roda no front.
  Plano de envio (ADR-0235, `reposicao/envio-full.ts`): `envio_full_salvar {itens:[{codigo,quantidade}], rascunhoId}` e `envio_full_acao {envioId, acao, dados}`
  (`reservar`, `quantidade`, `separar`, `conferir`, `remessa`, `anuncios`, `cancelar`) chamam as RPCs homônimas; `reservar` relê no ML só os produtos do plano e recusa (409) o que não estiver `fora`. `despachar` e `desfazer_despacho` (ADR-0236) chamam `envio_full_despachar`; `despachar` exige o envio confirmado (`envios_full_push.aplicado_em`), lê o ML ao vivo (`a-venda.ts`) e recusa se alguma peça ainda estiver à venda; `reservar` recusa quantidade no ML diferente da casa. `reservar`, `quantidade` e `cancelar` enfileiram `sincronizar-estoque` dos SKUs mudados. `POST { action, ... }` (`acoes.ts`):
  `salvar_config`, `salvar_rascunho` (cria fornecedor por `nome_normalizado`; avisa in-app todo
  admin ativo, categoria `reposicao`, chave `rascunho:<pedidoId>:<dia>`), `aprovar` (**admin** ou
  suporte `full`; idempotente por `ref` em `ref_aprovacao`; sem data, previsto = hoje + prazo),
  `marcar_enviado`, `editar_pedido` (409 se o pedido teve qualquer recebimento, mesmo desfeito),
  `encerrar_saldo`/`reabrir_saldo`, `nao_repor`/`remover_nao_repor`, `fora_de_linha` (emenda 23–24: `{escopo: familia|cor, codigoPai, cor?}`; qualquer membro; insere a marca em `reposicao_nao_repor` e zera os SKUs afetados dos rascunhos da org pela RPC `reposicao_salvar_rascunho`, que apaga o rascunho que ficar vazio; cor casa por texto exato dentro do produto; pedido que deixou de ser rascunho ou sumiu é ignorado; leituras paginadas por cursor de chave; resposta `{id, removidos: {rascunhos, unidades}}` é **estimativa** pela leitura anterior ao lock; falha no meio deixa a marca gravada e o retry é idempotente; voltar à linha = `remover_nao_repor`, que não devolve itens ao rascunho). Rascunho, edição e saldo são
  RPCs atômicas (`20261117004919_reposicao_acoes.sql`: `reposicao_salvar_rascunho`,
  `reposicao_editar_pedido`, `reposicao_encerrar_saldo`, `reposicao_reabrir_saldo`; definer, só
  `service_role`): travam o pedido primeiro (mesma ordem do recebimento), validam, mudam os itens e
  recalculam o status com `reposicao_recalcular_status`. Erro da RPC: P0002 → 404, 23514 → 409,
  22023 → 400. `salvar_rascunho` com `pedidoId` recusa (409) se o pedido deixou de ser rascunho.
  Fontes da entrada: `estoque_movimentos` desde o início da janela **até agora** (`estoqueInicio` do
  dia = saldo após o último movimento anterior; sem nenhum, `estoque_anterior` do primeiro; sem
  movimento, `variacoes.estoque`); venda = `abs(coalesce(quantidade_pedida, quantidade))`, menos o
  par `estorno_venda` de mesma referência; preço de `ml_vendas_itens` por `order:codigo`; venda de kit
  vinculado (baixada na base) volta ao SKU do kit, em kits, com saldo do kit = base ÷ unidades; SKU por
  código = família mais recente que o contém (nome/múltiplo da mais recente por `codigo_pai`); KitLink
  pela composição do kit com variação → transferência 1:1 → kit vinculado com base de 1 SKU.
  Pendente na Task 9: medir CPU do `GET` na DSA (> 1,5 s → issue antes da fase 2).

### Kit Virtual (ADR-0154)

> **Deployadas em 2026-09-06**, todas em `v1`, junto de 19 funções afetadas pelos `_shared`
> alterados (`faturamento/venda.ts`, `ml/atualizar-item.ts`) — dependentes mapeados por
> `deno info`, não por grep. `status-publicados` foi para v56, `remover-publicado` para v50 e
> `sync-venda` para v80. A migration `20260906140450_kits_virtuais_schema.sql` foi aplicada no
> mesmo dia e os guards conferidos contra Postgres real.

Entidade própria (`kits_virtuais`/`kits_virtuais_componentes`), fora do pipeline de produto — o
kit não é `familias` nem `anuncios_externos` (D-2 do ADR). As cinco edges são **admin-only**
(mesmo gate `!isAdmin && support?.scope !== 'full'` → 403 de `criar-kit-vinculado`/ADR-0060) e
`requireUserOrg`; nenhuma delas roda `process-familia` nem toca o pipeline de publicação de
produto.

> **Item plano UP é resolvido por `(codigo_pai, sku)`** (2026-09-10). O enriquecimento local
> (`buscarCatalogoLocal`, caminho B) resolvia custo/origem/kit_multiplicador por
> `anuncios_externos_itens.variacao_id` — coluna nullable que o ADR-0088 ("Ancoragem") descreve como
> ponteiro best-effort e que estava **NULL em 156/156 linhas** em produção. Todo componente que
> fosse filho UP saía com `custo`, `origem` e `kitMultiplicador` nulos, e o operador redigitava dado
> que o banco já tinha. Passou a resolver pelo SKU, escopado pelo `codigo_pai` do anúncio: o SKU
> sozinho não identifica (136 dos 156 têm variação duplicada por re-ingest, ADR-0108). Dentro do
> mesmo `codigo_pai` a duplicata é re-ingest do mesmo produto e vence `atualizado_em` mais recente,
> com custo e origem saindo da MESMA linha. Medido em 2026-09-10: a chave resolve 100% dos 156
> filhos (0 sem match), `origem` nunca diverge entre duplicatas, e não há caso de custo divergente
> com `atualizado_em` empatado — o desempate é determinístico hoje.

- **buscar-componentes-kit-virtual** (D-12) — lista candidatos a componente. Read-only e
  idempotente. Body `{ search_text? }`; termo só de dígitos (4+) é código da casa: vira MLB pelo
  banco e cada MLB é buscado no ML (até 20), porque o ML não acha por SKU. Sem termo, a lista de
  conta grande vem cortada sem aviso (emenda 2026-12-30). Busca `POST /users/$SELLER_ID/kits/components/search` no
  ML (paginado por `search_after_hash` **na query string** — em `body.paging` o ML ignora e repete a
  página 1, medido em 2026-12-15; `limit` máximo 50, ~5,5 s por página; prazo de 90 s), enriquece cada `user_product_id` retornado com
  `price`/`category_id` (multiget `GET /items/bulk?ids=...&attributes=status_code,body.id,body.user_product_id,body.price,
  body.category_id` via `_shared/ml/multiget.ts`, ADR-0177, em lotes de 20) e cruza com o catálogo local por dois caminhos: família legacy
  single-item (`familias.ml_item_id`) ou item plano do ADR-0088
  (`anuncios_externos_itens.item_externo_id`) — só atribui `codigo`/`custo` quando a família tem
  exatamente 1 variação (best-effort, D-12). Resposta `{ ok: true, lista_incompleta, elegiveis: [...],
  inelegiveis: [...] }` (`lista_incompleta` = paginação parou por defesa: prazo, cursor repetido,
  erro após a 1ª página — o front avisa, oferece "Tentar de novo" e não conclui categoria bloqueada), cada item com `user_product_id, item_id, title, type, thumbnail_url,
  category_name, estoque, reasons, codigo, codigo_pai, custo, origem, kit_multiplicador,
  preco_atual_ml, categoria_ml_id, listing_type_id` e as medidas do item (ADR-0206, alimentam o frete do card "recebe avulso"). Inelegíveis aparecem **com o motivo** do ML
  (`COMPONENT_NOT_MIGRATED_TO_UP`, `OUT_OF_STOCK_ERROR`, `LOGISTIC_TYPE_MISMATCH` etc.) — nunca
  escondidos (D-12). 409 `sem_conexao_ml` sem credencial.
  Desempenho (01/12/2026): a cadeia local (ids → multiget → catálogo) roda **em paralelo** à
  paginação do ML; o multiget vai em grupos de 4 lotes simultâneos, e bloco que falha (429 em
  rajada) é repetido em série; o POST do search tem 1 retry no 429. O front (`DialogCriarKitVirtual`)
  não manda mais `search_text`: carrega o catálogo uma vez (`staleTime` 2 min) e filtra por
  título/código ao digitar, sem botão. Teto: 40 páginas × 50 = 2000 componentes.
- **preview-kit-virtual** (D-4/6/7/15; ADR-0206) — monta título (template; com `gerar_texto: true` o título nasce por IA junto da descrição, "Kit..." até 120 caracteres — teto do Kit Virtual no ML, emenda 01/12 ao ADR-0154 —, inválido cai no template; o recálculo usa `gerar_texto: false` e nunca sobrescreve texto), rateio proporcional do preço por componente, margem (união discriminada `{ok:true,...}`
  ou `{ok:false, faltando:[...]}`, nunca um `0%`/`—` silencioso, D-6) e, sob pedido
  (`gerar_descricao: true`), descrição por IA reusando `gerarCopy`/`posProcessarDescricao` da
  esteira de copy do app (D-4). Read-only. Body `{ componentes: [{user_product_id, quantidade,
  preco_atual_ml, titulo, ordem, custo?, origem?, kit_multiplicador?}] (2-6, um com ordem 0),
  desconto_pct (0 ≤ x < 1), categoria_ml_id, gerar_descricao?, frete? }`. Imposto por origem
  (8%/16%, ADR-0055) incide sobre a **parcela rateada** de cada componente, não sobre o kit
  inteiro (D-7); sem `configuracoes.aliquotas_confirmadas_em` a margem sai `faltando` — mesma
  trava LOUD do `process-familia`. Resposta `{ ok: true, titulo, desconto_pct, descricao,
  descricao_gerada_por_ia, aviso_kit_vinculado, margem_estimativa, margem }` — `margem` rotulada
  como **estimativa** (D-15: três incógnitas de tarifa só a primeira venda real resolve).
- **criar-kit-virtual** — publica o kit no ML. Idempotente por `chave_cadastro`. Recusa `titulo_invalido` (400) com título vazio ou acima de 120 caracteres; envia o `family_name` sem espaços nas pontas (emenda 01/12 ao ADR-0154). Recusa `kit_duplicado` (409) quando já há kit `publicado` com a mesma composição (produto × quantidade), checado após a idempotência (emenda 29/11 ao ADR-0154). Body
  `{ chave_cadastro, titulo, descricao?, foto_storage_path?, foto_ml_picture_id?,
  listing_type_id? (default 'gold_pro'), componentes: [{user_product_id, quantidade,
  desconto_pct, item_externo_id?, codigo?, codigo_pai?}] }`. Sobe a foto (fallback quando
  `subir-foto-kit-virtual` não rodou antes ou falhou) e chama `POST /items/kits`. 400 por
  payload inválido (`chave_invalida`, `titulo_invalido`, `componentes_invalidos`,
  `componente_duplicado`, `quantidade_invalida`, `desconto_invalido`, `desconto_divergente`,
  `foto_obrigatoria` — D-5, kit não publica sem foto própria; ADR-0206: foto só da org, prévia reprovada recusada, capa IA exige linha `gerada`) ou `ml_recusou`; 500/502 em falha
  de leitura/escrita local, criação do kit, criação dos componentes ou upload de foto. Sucesso:
  `{ ok: true, kit_id, ml_item_id, ml_user_product_id, ml_permalink, ja_existia }`. **A revisão
  humana exigida pelo projeto é o preview do próprio diálogo** — não existe card na tela Revisão
  para kit (Decisão "Herdadas por precedente" do ADR).
- **encerrar-kit-virtual** (D-8) — encerra o kit no ML (`PUT status: 'closed'`, via
  `buscarItemML`/`atualizarStatusML`, o padrão GET-primeiro — **não** reusa `remover-publicado`,
  que é inteiramente `familias`-shaped). Idempotente: kit já `closed` responde sucesso
  (`ja_encerrado: true`). Body `{ kit_id }`. Token resolvido preguiçosamente — kit que nunca
  chegou ao ML (`publicando`/`erro` sem item) encerra sem tocar na rede. É a metade "encerrar" do
  fluxo "Refazer" (encerrar + reabrir o diálogo pré-preenchido com os componentes antigos, D-8) —
  a composição do kit é imutável no ML (`PUT` no nó `bundle` devolve 400), então trocar um
  componente é encerrar e recriar. 404 `nao_encontrado`, 502 `ml_recusou`.
- **subir-foto-kit-virtual** (D-5/ADR-0033) — sobe a foto do kit ao ML no momento do **upload no
  diálogo**, não no clique de publicar: a propagação de foto no ML é assíncrona e um
  `picture_id` recém-criado costuma ser recusado por minutos num `POST /items/kits` feito logo
  em seguida. Sem escrita em banco — o diálogo guarda o `picture_id` devolvido e manda em
  `criar-kit-virtual`, que mantém o upload como fallback se esta chamada falhar. Body
  `{ foto_storage_path }`. Resposta `{ ok: true, picture_id }`. 400 `path_invalido`, 500
  `falha_url_assinada`, 502 `falha_upload_ml`. ADR-0206: recusa foto de outra org (o path precisa ser da org) e prévia
  reprovada da capa IA (`ehPreviaReprovada`).
- **gerar-capa-kit-virtual** (ADR-0206, entra no deploy da entrega) — capa por IA juntando 2..6 produtos distintos do Kit Virtual. POST `{ request_id, componentes: [{ user_product_id, quantidade }] }`, quantidade 1..10. Admin (ou suporte `full`) + módulo `imagem_ia` (`verify_jwt=true`). A foto 1 de cada componente é lida no servidor (item da org; fechado, moderado ou sem foto → 409 com o nome). Reserva pela RPC `kit_capa_virtual_reservar`: teto de 6 tentativas por (org, composição) em 24 h, acima disso 429 `teto_diario`; mesmo `request_id` com pedido diferente → 409 `pedido_diferente`. Σ quantidades ≤ 6 mostra todas as unidades, acima uma de cada produto. Verificação por visão fail-closed; cobrança só em `gerada` (`image_unit_cents`). Caminho `${orgId}/kit-virtual-ia/${requestId}.${ext}`. A foto só vira foto do kit após "Usar esta foto".

**Mudança em `status-publicados` (emenda ADR-0170, 2026-10-20):** todo anúncio ML não-kit ganha
uma leitura de `GET /items/{id}/sale_price` (`_shared/ml/sale-price.ts`, `lerSalePriceML`, timeout
5 s, pool de 10, em paralelo ao `GET /items` em lote). `amount` substitui o `preco`; quando
`regular_amount` > `amount`, o item ganha `precoOriginal` (preço "de") — o front mostra preço
promocional, preço "de" riscado e a badge "Em promoção". Falha de um item mantém o `price` do lote.

**Mudança em `status-publicados` (D-14):** ganhou uma 4ª fonte de ids (`kits_virtuais` com
`status='publicado'`) e a função foi extraída para `processar.ts`
(`montarStatusPublicados`, deps injetadas, mesmo motivo dos outros `processar.ts` — testável sem
bater na rede real). Kit é sempre canal `mercado_livre`. Depois do `GET /items` em lote, cada id
de kit é enriquecido **em lugar** com duas chamadas extras — `GET /items/{id}/sale_price` (preço)
e `GET /user-products/{id}/stock` (estoque) — porque preço/estoque de kit não vêm do `GET /items`
comum. Falha de UM kit não derruba os outros nem o resto da resposta (isolada por `Promise.all` +
try/catch, só loga um warning). Cada item de kit ganha `kitVirtual: true` e `kitId` — o frontend
usa para o badge e para **não** oferecer Pausar/Reativar (fora da v1, D-14: a doc do ML não lista
`status` como campo editável de kit).

**Mudança em `remover-publicado` (D-13):** novo guard, checado ANTES de qualquer mutação
(mini-saga UP incluída), nos dois ramos (`preservar_familia` e remoção de verdade). Casa o
produto-alvo contra `kits_virtuais_componentes` de kits com status `publicando` **ou**
`publicado` (o `publicando` cobre a janela entre gravar os componentes e o CREATE do ML voltar)
por dois caminhos — `codigo_pai` (quando o enriquecimento de D-12 preencheu) ou
`item_externo_id` (anúncio raiz e/ou itens técnicos User Products) — porque `familias` não tem
coluna `user_product_id`. Achando kit(s) bloqueando, devolve 409 `kit_virtual_publicado` com a
lista de títulos, sem tocar no ML nem no banco: *"Este produto é componente do Kit Virtual "X"
(publicado). Encerre o kit no Mercado Livre antes de remover ou republicar este produto."*
Espelha o guard irmão `kit_vinculado_ativo` (ADR-0151 D-14); a trigger de banco
`familias_bloquear_remocao_componente_kit_virtual` (migration
`20260906140450_kits_virtuais_schema.sql`) é a última linha, este é a mensagem clara antes da
mutação. **Pendência de verificação:** a query (`.eq('status', ...).in(...)`) só foi exercitada
contra um fake em memória nos testes desta branch, que não filtra por `status` de verdade — falta
um smoke test contra Postgres real antes do primeiro deploy.

### Kit com variação (ADR-0200)

> **Estado:** implementado na branch `worktree-kit-com-variacao-design`, **não implantado**. Módulos `kit_variacao` e
> `imagem_ia` desligados em todas as orgs; migrations e edges ainda não aplicadas. Roteiro em
> [project-status.md](../project-status.md) ("Antes de ligar o módulo"). Núcleo em `_shared/kit-variacao/`
> (`saga.ts`, `politica.ts`, `reposicao.ts`, `ml-oferta.ts`, `conciliacao.ts`, `combinacoes.ts`, `familia-kit.ts`, `venda.ts`).

- **criar-kit-variacao** — cria o kit (cores combinadas × tamanho numa família User Products). Recusa `kit_duplicado` (409) com kit não encerrado da mesma base e mesmo nº de peças (emenda 29/11 ao ADR-0200). Admin (ADR-0060), módulo
  `kit_variacao`, `requireUserOrg`. Valida a base, lê a oferta no ML (baseline por SKU), grava tudo pela RPC
  `kit_variacao_criar` numa transação e enfileira a saga `montar`; **nada é publicado aqui**. `MODEL` herdado da base perde as cores da base e a família recebe `MAIN_COLOR=Multicolorido` quando a categoria tem o valor (emenda 12/11 do ADR-0200). Associa a prévia de texto
  (`kit_variacao_consumir_previa`) e confere que as fotos são da própria org e fora de item moderado. Recusas por `motivo`
  (409 salvo indicação): `base_em_kit`, `base_legacy`, `base_full`, `base_multi_origem`, `base_moderada`, `foto_moderada`,
  `peca_insuficiente`, `baseline_divergente`, `up_ocupado`, `pedido_diferente`, `cadastro_parcial_divergente`,
  `previa_usada`, `previa_divergente`; 403 `modulo_desligado` e `foto_nao_autorizada`. Também atende "Montar mais"
  (SKU novo num kit existente, `kit_variacao_adicionar`).
- **gerenciar-kit-variacao** — tela Gerenciar kit: montar, desmontar, meta, ligar/desligar reposição e "Vender só em kit".
  Uma RPC por operação (`kit_variacao_gerenciar`), com CAS de `versao` e efeito na mesma transação; desmontar desliga a
  reposição antes. **Ação `encerrar`** (RPC `kit_variacao_encerrar`, CAS de `versao`): admin, módulo `kit_variacao`, saldo
  0 e sem transferência aberta (recusa `transferencia_aberta`; com saldo, a tela pede "Desmonte antes"); marca o kit
  `encerrando` e enfileira a saga `encerrar`. Enfileira a saga ou a reposição. Recusas: `versao`, `up_ocupado`, `alvos_invalidos`, `sku_sem_anuncio`,
  `so_em_kit_desligado`, `pedido_diferente`, `kit_nao_encontrado` (404), `modulo_desligado` (403).
- **fotos-pecas-kit** — proposta de galeria com as fotos das peças da combinação (adendo 12/11 do ADR-0200). `verify_jwt=true`,
  módulo `kit_variacao`, só admin (mesmo gate de `criar-kit-variacao`), token da org. Corpo `{familia_base_id, combinacoes:[{rotulo, cores}]}`; os itens das peças saem dos
  vínculos da org (nunca do corpo): por cor, a variação da base de menor código com item (`pecaDaCor`). Lê `/items/bulk`
  (`id,status,sub_status,pictures`, lotes de 20 ids únicos) e `settings.max_pictures_per_item` da categoria; aplica
  `montarGaleriaKit` (foto k = imagem k+2 da peça da cor k mod n; capa da peça fora; slot sem foto pula a vez; sem repetição;
  total ≤ limite). Resposta `{galerias:{rotulo:{fotos:[{id,item,url,cor}],avisos,indisponivel}}}`. Peça moderada, fechada ou
  não lida tira só a cor; leitura/limite ilegível ⇒ combinação `indisponivel` (200, nunca erro). Só leitura.
- **criar-kit-variacao (galeria)** — o pedido (criar e Montar mais) aceita `galeria:{rotulo:[picture_id]}` (ids mantidos); a
  edge recalcula a proposta com `lerGaleria` e grava `proposta ∩ pedido` (cliente só remove) em `variacoes.galeria_ml_fotos`;
  nunca recusa o kit por causa da galeria (falha ⇒ aviso em `avisos`). `galeria` só entra no `pedidoHash` quando não vazia.
  **kit-transferencia (galeria)**: `prepararItem` revalida a galeria no ML (item de origem limpo e foto ainda nele) e
  acrescenta os ids a `payload.pictures`; 4xx `item.pictures.*` zera a lista da variação, avisa (chave idempotente) e relança,
  e a saga recria só com a foto do kit.
- **preco-avulso-kit** — preço avulso das peças da base do kit (adendo ADR-0200). Corpo `{familia_base_id}`; vínculo
  SKU→item de `anuncios_externos_itens` (raiz do PAI, `retirado=false`); SKU sem esse vínculo (anúncio legado, um item
  com variações) usa o `item_externo_id` do `anuncios_externos` do PAI que o lista em `variacoes_externas`. Normal = `price` do `/items/bulk` (lotes de 20 ids
  únicos); promoção = `amount` do `/sale_price` abaixo do normal. Promoções do item por `lerOfertas` do reajuste
  (`_shared/operacoes/reajuste/ml.ts`: visão por item + visão da campanha para `candidate`, que atrasa), em paralelo ao
  `/sale_price`, com uma repetição em 500/502/503: dão o fim da oferta vencedora (`metadata.promotion_id` antes do
  `campaign_id`) e `futuras` (adendo 11/11: `pending`/`started` com início depois de agora e preço abaixo do normal; sem
  preço legível vai com `preco: null`). Leitura inconclusiva → `futuras: []` e `futuras_indisponivel: true` no SKU. Timeout
  5 s por chamada. Peça sem leitura volta sem preço; sem conexão ML → `indisponivel: true`. Nunca grava. Gate (adendo
  12/11 do ADR-0200 e do ADR-0151): módulo `kit_variacao` **ou** `estoque` (só leitura, escopo por `org_id`), para o kit
  vinculado mostrar a promoção ativa/futura da base (`promocao-base-kit.tsx`), apenas informativa.
- **gerar-texto-kit** — prévia de título e descrição (`copywriter-kit-prompt.ts`, modelo de texto da org, hoje `gpt-6-luna`).
  *(2026-12-04, ADR-0213: o texto do kit mantém o emoji de introdução da base — `partesDaBase`/`montarTextoKit`; 🧴 só é introdução em base sem nenhuma linha 🧵 — base de armarinho sai idêntica)*
  Parte da `descricao_ml` da base canônica (base sem descrição no padrão: gera antes pelo prompt do anúncio novo). A IA
  reescreve só a abertura "KIT N …" e a frase final; o resto é determinístico (Quantidade: Kit com N unidades; pergunta
  "N unidades (kit)"; guia só com tamanhos com quantidade; CORES DISPONÍVEIS só as do kit). Guardas descartam trecho da IA
  com cor, material, número+unidade ou tamanho fora da base ou do kit. Corpo aceita `tamanhos: string[]` opcional (400
  "Tamanho fora da base."). Não grava no kit: registra o consumo em `kit_variacao_previas` **antes** de interpretar a
  resposta; o cliente nunca informa tokens nem custo. Só admin. O diálogo chama sozinho ao entrar na etapa 2, uma vez por
  pedido (cores com quantidade, peças, tamanhos), com cache por pedido; a prévia só é enviada se as peças batem
  (evita `previa_divergente`). Medição real: 12 bases x 4 = 48/48.
- **gerar-foto-kit** — foto da combinação por IA (módulo `imagem_ia`, modelo `ai_model_imagem`, padrão
  `google/gemini-nano-banana-2.1`). **Uma tentativa por chamada** (prazo 145 s): ficha estruturada da peça por visão,
  geração ancorada com todas as fotos de referência e verificação automática por visão. Reserva em `kit_variacao_imagens`
  (`pendente` -> `pendente_upload` -> `gerada` | `recusada`); foto reprovada fica `recusada`, sem cobrança e sem `storage_path`.
  Até 3 tentativas pelo mesmo `request_id` (a seguinte recebe os motivos da reprovação); após 3 reprovações a tela mostra
  "A IA não conseguiu uma foto fiel". Repetir o `request_id` confere o objeto no storage e nunca gera de novo uma foto já
  `gerada`. Só `gerada` é cobrada (trigger `kit_variacao_imagens_cobranca` -> `platform_image_deliveries`). A verificação
  reduz, não elimina, foto infiel: a trava é a aprovação humana no botão Ampliar (`previa-ampliada.tsx`: gerada + originais
  + verificação). Medição 08/11 (Nano Banana 2.1, 12 kits): 7/12 aprovados de primeira; conferência humana das 12
  aprovadas: 3 fiéis, 7 em dúvida, 2 não fiéis. `gpt-5.4-image-2` não gerou imagem pela OpenRouter; `gemini-3-pro-image`
  descartado por custo (~3x).
  **Emenda 18/11 (ADR-0200):** base de moda adulta (`ehModa` no `path_from_root` da categoria, lido no GET público do ML,
  + `familias.genero` adulto) gera N modelos vestindo as peças, 4:5 em 2K; o modo fica em `ficha.vestida` (jsonb) e vale
  para as 3 tentativas; a resposta traz `vestida: true` e a tela recorta para 1200×1540 (`montarArquivoFinal`) ao usar.
  O inspetor julga a peça no corpo e não confere proporção. Infantil, não-moda ou categoria ilegível: fluxo antigo (1:1).
- **kit-transferencia** (`verify_jwt=false`, assinatura QStash) — worker da saga de transferência (`montar|desmontar|repor|
  cancelamento|sair_sobra|entrada|encerrar`). Um passo por invocação, com claim `kit_reivindicar_execucao`; pausa, reduz, aumenta e
  confirma os alvos no ML, cria os itens do kit, registra o ledger e finaliza (`kit_saga_finalizar`). Ao fim, enfileira
  a reposição e fecha a criação (`kits_variacao.status` = `publicado` ou `erro`). Pausa do item recém-criado confirmada
  por GET via `/items/bulk` (`lerItens`); busca por UP vazia = ainda indexando. **Tipo `encerrar`** (emenda "Encerrar kit"):
  fecha (`PUT status=closed`) todos os itens do UP, inclusive cópias de catálogo, confirma por leitura; erro em um item
  não para os outros; ao concluir, `kit_encerrar_finalizar` (ver modelo-de-dados). **Aviso de fim** (montagem,
  desmontagem, reposição) no app e no Telegram com chave `kit_fim:<transferência>`, marcado em `aviso_fim_enviado_em` só
  depois do envio. **Alerta escalonado** com carência única de 3 min (`alerta_desde`), "bloqueada" só a partir de 15 min,
  chave `kit_alerta:<id>:<hash do texto>`, "resolvido" uma vez; concluir limpa `kit_transferencias.alerta`.
- **kit-reposicao** (`verify_jwt=false`, assinatura QStash) — reposição automática de "Vender só em kit". Disparada por kit
  depois de venda, fim de transferência e ao desligar a opção. Reativa só a pausa da própria automação
  (`kit_pausas_automaticas`) e avisa a Sobra pelo Telegram (`kit_avisos_sobra`). HTTP 500 = ficou para depois.
- **Edges alteradas** (comportamento só com SKU participante de kit, org com o módulo; SKU comum inalterado):
  `sync-venda`, `reconciliar-faturamento` (+`kit.ts`) e `reconciliar-estoque` (+`transferencias.ts`: leitura diária do ML,
  transferência `entrada` para divergência; varreduras diárias que reenviam o aviso de fim sem marca
  (`aviso-fim.ts`, chave `kit_fim:`) e o aviso `kit_encerrado:<kit>` de kit encerrado ainda não avisado
  (`encerrar.ts`)) usam a identidade estável por item de pedido (`kit_venda_identidade`) e
  `_shared/kit-variacao/venda.ts`; `publicar-familias`, `publish-familia-ml`, `publicar-split-ml`, `update-familia-ml`,
  `atualizar-status-publicado`, `remover-publicado`, `operacoes-massa`, `sincronizar-estoque` e
  `reconciliar-convergencia-up` importam `_shared/kit-variacao/politica.ts` (política do SKU e exclusão durável em
  `kit_exclusoes`: publicação, pausa e quantidade de SKU participante passam pela política); `criar-kit-vinculado` e
  `criar-kit-virtual` também (recusam base com kit com variação); `ingest-lote` e `adicionar-variacoes-familia` ganharam
  guards de SKU participante (Task 7); `process-familia` e `reprocessar-familia` tratam a família do kit
  (`familias.kit_variacao_pedido`, `_shared/kit-variacao/familia-kit.ts`) sem reescrever título e descrição aprovados;
  `usuarios` grava módulos por `set_modulos_org_seguro` (`usuarios/modulos-org.ts`); `platform-admin`,
  `fechar-mes-plataforma` e `materializar-metricas` (via `_shared/platform-admin/*`) cobram "Imagens IA" (`image_unit_cents`).
  Mudou `_shared/ai/tokens.ts`, `_shared/queue.ts`, `_shared/estoque/baixa.ts` e `_shared/ml/*`: redeployar dependentes.
- **config.toml:** `kit-transferencia` e `kit-reposicao` com `verify_jwt=false`; `criar-kit-variacao`, `gerar-texto-kit`,
  `gerar-foto-kit` e `gerenciar-kit-variacao` com `verify_jwt=true`.

### Galeria da cor por IA (ADR-0201) — implementada, aguardando validação real com o Diego

Status: código e migrations prontos na branch `worktree-imagens-anuncio-ia`; **nada implantado**. Procedimento de entrega:
[`docs/superpowers/specs/2026-11-08-galeria-da-cor-entrega.md`](../superpowers/specs/2026-11-08-galeria-da-cor-entrega.md).
Lógica em `supabase/functions/_shared/galeria/`. Nenhuma edge desta família escreve no ML fora do `galeria-aplicar-worker`.

- **galeria-fatos** *(`verify_jwt=true`)* — Ficha Verdade e referências (por cor/vista). A tela manda o MLB da linha de
  Publicados; a edge resolve o anúncio/partição e a família vigente. Ações: `montar`, `confirmar`, `descartar`,
  `manter_cadastro`, `corrigir_cadastro` (grava só na família, nunca no ML), `enviar_vista`. Toda ação remonta a ficha e as
  referências e aplica a vigência (hash ≠ roteiro aprovado → `desatualizado`). `montar` também lê as caixas da lupa
  (`galeria_referencias.detalhes`, só a vista frente) por visão.
- **galeria-roteiro** *(`verify_jwt=true`)* — roteiro por família. Ações: `ler`, `criar`, `salvar`, `aprovar`
  (`galeria_aprovar_roteiro`). Validação sempre em código; "Moda" decidido pela edge (path da categoria lida ao vivo).
- **galeria-gerar** *(`verify_jwt=true`)* — pedido de geração `{pedido_id, ml_item_id, roteiro_versao, cores, missoes,
  unit_cents_exibido}`. Gates em ordem: módulo, anúncio, repetição, roteiro aprovado vigente, elegibilidade no ML (só GET),
  preço do mês, ciência/vistas por cor, lupa por (cor, missão), `galeria_reservar_pedido`. Missão com lupa travada
  (`MISSOES_LUPA_PENDENTE`) é recusada sem reservar nem chamar provedor. Depois da reserva publica 1 job por imagem
  `gerador`. Item com tag `variations_migration_pending` é recusado com 409 `migracao_pendente` antes do planejador e da
  reserva (emenda de 28/11 ao ADR-0203). Produto sem cor chega com `cores: ['(produto único)']` (`COR_PRODUTO_UNICO`).
- **galeria-imagens** *(`verify_jwt=true`)* — ações `listar` (imagens que ainda importam, URL assinada, preço congelado,
  caixas/hash da lupa; nunca cobra nem grava), `confirmar_exibicao` (`galeria_confirmar_exibicao`: **a cobrança é da
  exibição**, idempotente) e `reportar_invalida` (`falhou` sem cobrança).
- **galeria-pendentes** *(`verify_jwt=true`)* — só leitura: por anúncio e cor, imagens aprovadas do roteiro vigente que
  nenhuma aplicação `aplicada`/`em_andamento` cobre (`prontas`), geradas à espera de aprovação e se há aplicação em curso.
  Alimenta a aba "Imagens IA" de Publicados (módulo `imagem_ia`). Regra em `_shared/galeria/pendentes.ts`.
- **galeria-aprovar** *(`verify_jwt=true`)* — ações `preparar_upload` (URL assinada `upsert:false` para caminho novo
  `<org>/galeria-ia/<familia>/finais/<imagem>-<nonce>.jpg`, gravado em `final_upload_path`) e `aprovar` (confere JPEG
  1200×1540 ≤ 1 MB não branco, sha da referência, e grava por `galeria_aprovar_imagem`). Recortes/lupa: `lupa_pendente`
  enquanto travadas; liberadas exigem leitura `ok` (`lupa_indisponivel`) e `lupa_hash` igual ao gravado (`lupa_desatualizada`).
  Medir CPU com JPEG real na entrega (meta ≤ 800 ms).
- **galeria-aplicar** *(`verify_jwt=true`, só admin, ADR-0060)* — ações `preparar` (manifesto + GET dos itens + plano em seco;
  nunca escreve no ML), `confirmar` (`galeria_confirmar_aplicacao`: tudo ou nada em uma transação, publica 1 job por item),
  `reverter` (`galeria_iniciar_reversao`) e `estado` (somente leitura). Erros: `somente_admin` (403), `item_ocupado`,
  `escrita_pendente` (409), `ml_indisponivel` (503) e outros listados no cabeçalho do `index.ts`.
- **galeria-despachante** *(`verify_jwt=false` + assinatura QStash, a cada 1 min)* — relógio: imagens a submeter/consultar,
  visão pendente, itens e ações de aplicação, escritas adiadas dos escritores comuns (RPCs `galeria_trabalho_pendente*`,
  `galeria_visao_pendente`, `galeria_manter_aplicacao`, `galeria_escritas_adiadas_pendentes`). Nunca escreve no ML.
- **galeria-worker** *(`verify_jwt=false` + assinatura)* — geração: uma fase por mensagem (Higgsfield/OpenRouter). Nunca cobra.
- **galeria-aplicar-worker** *(`verify_jwt=false` + assinatura)* — saga de aplicar/reverter na fila serial
  `publish-ml-<user_id>` (`_shared/galeria/saga.ts`); único ponto da galeria que escreve no ML (PUT de fotos com compensação).
  Envio das fotos em laço no mesmo lease (até 60 s por mensagem, uma gravação por foto); o PUT é mensagem própria (ADR-0201 (k)).
- **galeria-retencao** *(`verify_jwt=false` + assinatura, 1×/dia 04:00 BRT)* — lista `<org>/galeria-ia/` com mais de 1 dia em
  lotes de 100 pelo cursor `galeria_cursores` (RPC `galeria_retencao_listar`, só lista) e apaga pela API do Storage somente
  cena órfã de posse perdida e final não citado em `final_path`/`final_upload_path`. Nunca apaga `referencias/`, arquivo
  citado nem imagem aprovada. Na dúvida não apaga. A regra dos 30 dias do plano **não** foi implementada (decisão do Diego pendente).
- **Alteradas por esta feature (trava de escrita por MLB, `ml_item_travas`):** `update-familia-ml` e `publicar-split-ml`
  reservam a trava `escritor` antes de qualquer GET/PUT, adiam (`ml_escritas_adiadas`) em conflito com a saga e aceitam a
  mensagem `acordar`; `remover-publicado` adquire a trava antes de qualquer ação destrutiva e recusa com `item_ocupado` (409).
  Módulos de apoio: `_shared/ml/trava-item.ts`, `_shared/ml/atualizar-item.ts`, `_shared/ml/fotos.ts`,
  `_shared/canais/{mercado-livre,contrato}.ts`, `_shared/queue.ts`, `_shared/ai/higgsfield.ts`.

### Marca própria / marca por produto (ADR-0186, ADR-0188)
- **atualizar-marca-familia** *(HTTP, JWT — admin ou suporte `full`, auditado)* — "Editar marca" do card do
  Estoque. `{ codigo_pai, marca | null }` (null = marca da org). RPC `gravar_marca_familia` trava raiz e famílias,
  recusa produto em `pendente/processando/publicando` ou `mudando_composicao` (409), grava `familias.marca` +
  BRAND/MANUFACTURER de `atributos_ml` em todas as linhas e incrementa `marca_sync_versao`. Publicado →
  enfileira `sincronizar-marca-ml` com a versão; falha ao enfileirar → `marca_sync_status='erro'`.
- **sincronizar-marca-ml** (ADR-0188): alvo = `familias.marca` da família vigente; job de versão antiga é
  ignorado; lease por produto (`adquirir_lease_marca`, 300 s; ocupado → reagenda 30 s); status durável
  `pendente/ok/erro` condicional à versão; reagenda (120 s, máx. 5) até a família UP convergir; Legacy → `erro`.
- **sincronizar-marca-ml** *(worker QStash, disparo manual `{ org_id, codigo_pai, dry_run? }`)* — corrige
  BRAND (e MANUFACTURER, se o item já o tiver) dos SKUs User Products já publicados de org com
  `marca_propria`, sem republicar. Lê todos os filhos antes; aceita no máximo 1 `family_id` entre os SKUs
  ainda com o fornecedor e 1 entre os já certos (o ML reagrupa os corrigidos numa família nova segundos
  depois do PUT, inclusive no meio da rodada); id ausente ou 3ª família → nenhum PUT. Um PUT só de `attributes` por SKU, relê e para na 1ª divergência (marca, `family_id`, status) —
  200 com `parouEm`, sem retry. Erro de leitura antes de escrever = 500 (QStash retenta). Org sem
  marca própria = 400. `dry_run` só lista o que corrigiria. Fora do `dry_run`, SKUs unificados num
  `family_id` → grava esse id em `anuncios_externos_itens` (o ML reagrupa a família após trocar BRAND;
  rodar de novo depois da convergência).

### Fiscal (ADR-0135)
- **sincronizar-fiscal-ml** *(worker, disparado por `enfileirarSincronizacaoFiscal`)* — empurra
  `fiscal_information` (NCM, CSOSN, CEST, FCI, EX-TIPI, EAN, peso) por SKU, com o `title` (xProd da
  nota) trocando a cor da família citada pela cor do SKU (emenda D-5 do ADR-0181), vincula cada SKU ao
  item ML certo e lê `can_invoice`, gravando o semáforo (`familias.can_invoice` +
  `can_invoice_causa` + `can_invoice_em`, `fiscal_sincronizado_em`). Enfileirado por
  `publish-familia-ml` e `update-familia-ml` só quando `exigirFiscalCompletoSePreciso` (D-7)
  confirma módulo `fiscal` ativo e cadastro completo — pula org sem módulo. Idempotente: upsert
  POST→409→PUT no push, e 409 no vínculo SKU↔anúncio é sucesso (replay do QStash). 4xx do ML é
  definitivo (200 com `can_invoice=false` + causa, sem retry); 5xx/timeout é 500 texto para o
  QStash retentar.
  **Vínculo por rota (fix round 2, C1):** família Legacy (1 item ML, N variações) usa
  `familias.ml_item_id` pra todo SKU, como sempre. Família User Products (ADR-0088, N itens
  técnicos, um por cor) detecta os filhos em `anuncios_externos_itens` (mesmo padrão de
  `vincular-catalogo/vinculacao.ts`, partição 0) e vincula CADA SKU ao SEU `item_externo_id` —
  usar o `ml_item_id` da família (só o 1º item da partição) pra todo SKU afirmaria fiscal no item
  errado num anúncio já publicado. O semáforo em UP é AND entre os itens distintos (qualquer item
  não-pronto derruba a família toda, causa citando qual item); uma leitura de `can_invoice` que
  falhar (`null`) em QUALQUER item não escreve nada, pra nunca regredir um `true` já gravado.
  Roteia pela saga (`rotaSagaUP`/`rodarUP`) no publish/update: ambos os caminhos enfileiram no
  sucesso, guardados pelo mesmo `fiscalAtivo` — a replicação de `fiscal_information` para os itens
  técnicos irmãos é comportamento documentado do ML, mas segue como "A verificar #4" do ADR-0135
  (não confirmado em conta real); o risco fica monitorado pelo semáforo, não bloqueando o enqueue.
  **Validação no próprio worker (fix round 2, C2/I5):** antes de montar qualquer payload, recusa
  definitivo (200, `can_invoice=false` + causa, portas nunca chamadas) se `empresa_fiscal` não
  existir, se `origin_type` estiver vazio, se o regime da org não for `simples` (v1 só emite
  Simples Nacional, D-6) ou se `camposFiscaisFaltantes` achar pendência — nunca confia que o gate
  do publish/update já rodou, porque re-enqueue manual via QStash é operação de rotina aqui.
  **Payload (medido 2026-10-18):** `origin_type` vai dentro de `tax_information` (o ML recusa com
  400 se só estiver na raiz). `GET /can_invoice/items/{id}` pode responder 403 de `PolicyAgent` —
  leitura nula não grava o semáforo; ver "A verificar #2" do ADR-0135.
  **Sentinela ADR-0084 (01/11/2026, main `88465891`):** anúncio sem variação guarda o próprio item
  id em `ml_variation_id`; o vínculo omite `variation_id` quando ele é igual ao `item_id` (senão o ML
  responde 400 10094 "Variation not valid").
  **Cópias de catálogo (emenda ADR-0135 01/11/2026, main `60867527`):** depois dos vínculos, lê
  `item_relations` dos anúncios (`lerRelacoes`, `/items/bulk`) e vincula o mesmo SKU a cada cópia
  da mesma variação (nulo com nulo), sem `variation_id`. 404 no lote é definitivo; envelope
  inválido vira 502 (retenta). Legacy com variação não lista as cópias no principal — coberto pela
  revarredura do `monitorar-moderados`.
- **atualizar-fiscal-familia** *(HTTP, JWT do app)* — modo edição do D-9: grava os campos fiscais
  de uma família já cadastrada (`ncm`, `cest`, `origem_nfe`, `fci`, `ex_tipi`, `tributacao_icms`)
  e, quando a família já está publicada, enfileira `sincronizar-fiscal-ml` para o re-push. 403 sem
  módulo `fiscal`; 404 família não encontrada; upsert idempotente por `familiaId`. Alimenta o
  dialog de edição em fila da tela `/estoque` (filtro "fiscal pendente" + "Salvar e próximo"). ADR-0187: NCM
  inexistente ou vencido em `ncm_oficial` é recusado antes do upsert (e antes do re-push fiscal).
- **sugerir-ncm** *(HTTP, JWT do app)* — IA (OpenRouter, mesmo padrão `resolverModeloTexto`
  ADR-0074) sugere um NCM a partir de nome/descrição/categoria ML e devolve a sugestão marcada
  como tal; **nunca escreve no banco** — só `atualizar-fiscal-familia` grava, e só com confirmação
  ativa do operador (D-9). 403 sem módulo `fiscal`; sem sugestão viável devolve `{ncm: null,
  justificativa: "..."}` em vez de inventar um código. ADR-0187: a sugestão é conferida em `ncm_oficial`;
  código inexistente/vencido vira `ncm: null`.
- **NCM na tabela oficial (ADR-0187):** `_shared/fiscal/ncm-oficial.ts` (via RPC `ncm_consultar`) e
  `gate.ts` travam NCM inexistente/vencido em `cadastrar-produto`, `ingest-lote` (aborta o lote,
  inclusive UPDATE só de preço/estoque), `adicionar-variacoes-familia`, `criar-kit-vinculado`,
  `publish-familia-ml`, `update-familia-ml`, `publicar-split-ml` e `sincronizar-fiscal-ml`. Mudança em
  `_shared/` -> redeployar todas essas edges.
- **Nenhum schedule QStash novo neste ADR.** O semáforo `can_invoice` (D-10) é escrito por dois
  caminhos: na hora, pelo próprio `sincronizar-fiscal-ml` após o push; e a cada 6h, pendurado no
  cron já existente do `monitorar-moderados` (`reconciliarCanInvoice`,
  `monitorar-moderados/can-invoice.ts`) — cobre mudança feita por fora do app (ex.: ajuste manual
  no painel do ML). Decisão de execução: o cron horário `reconciliar-faturamento` já tem orçamento
  de 120s apertado; 6h é suficiente porque o push já mantém o semáforo fresco no caminho normal.

### Faturamento
- **sync-venda** — antes de qualquer escrita, recusa pedido cujo `seller.id` não seja a conta
  conectada (`ehVendaDaConta`, ADR-0117): o webhook `orders_v2` notifica também pedidos em que a
  conta é COMPRADORA, e sem a guarda cada compra da empresa virava linha de venda (23 na base,
  R$ 8.810,50 em `paid`). Responde 200 `{ignorado:'compra-da-conta'}` — 4xx/5xx faria o QStash
  re-tentar para sempre. No fim do handler (depois de alerta de venda, baixa e cancelamento) chama o
  **monitor de frete** (ADR-0169, `_shared/faturamento/monitor-frete.ts`): pedido de 1 item/1 unidade
  fora de pack cujo frete subiu >10% e ≥R$2 vs a venda anterior do mesmo anúncio (função SQL
  `frete_venda_anterior`) avisa a categoria `financeiro`, se `configuracoes.monitor_frete_ativo`.
  Best-effort (try/catch) e com prazo de 8 s checado antes da reserva do dedup. Único caller:
  backfill/reconciliação/`sync-devolucao` não chamam o monitor.
- **ml-webhook** — receiver público do ML: ACK rápido (<500ms), dedup em `ml_webhook_eventos`,
  roteia para `sync-venda` (orders/shipments), `sync-pergunta` (questions), `sync-devolucao`
  (claims, que o ML manda como `post_purchase`) ou `sync-mensagem` (messages). Nunca confia no corpo — o worker re-busca autenticado
  (ADR-0037). **Desde 28/10 (emenda ADR-0067):** o ML manda em `messages` só o id da mensagem; o
  webhook enfileira `{ message_id }` e o `sync-mensagem` resolve o pack em `GET /messages/{id}`. O
  `reconciliar-faturamento` tem a etapa `mensagens` (`GET /messages/unread`) como rede. Formato antigo: para `messages`, extrai o `pack_id` do resource (`/messages/packs/{pack}/...`),
  não o último segmento (que é o seller) — ADR-0067. O resource de `messages` é o mesmo para toda
  mensagem da conversa (dedup por conversa, não por mensagem): `sync-mensagem` apaga a linha de
  dedup ao terminar de processar, reabrindo para o próximo evento; se a conversa travar (linha
  antiga e nunca processada, >2min — job perdido), o webhook reenfileira mesmo em conflito de
  dedup (`deveReenfileirarMensagens`, plan 035).
  **Transições de estado em `questions`/`claims` (2026-08-06):** o resource desses tópicos também é
  estável por recurso (`/questions/{id}` na criação **e** na resposta; `/claims/{id}` em
  `opened → in_mediation → closed`), então o dedup por `(topic, resource)` descartava a 2ª
  notificação — pergunta respondida direto no ML continuava "Pendente" no app até a próxima
  reconciliação (`:00` do `reconciliar-faturamento` / `:30` do `backfill-faturamento`). Agora
  `classificarDedupWebhook` devolve `enfileirar` para esses dois tópicos mesmo em conflito 23505
  (worker idempotente; o throttle de 200/janela cobre flood forjado; o alerta não duplica porque
  `novaNaoRespondida` exige pergunta desconhecida). `orders_v2`/`shipments` seguem ignorando o
  duplicado — resource por evento e backstop de 72h.
- **sync-venda / sync-pergunta / sync-devolucao** *(workers)* — buscam o recurso no ML e fazem
  upsert em `ml_vendas`/`ml_perguntas`/`ml_devolucoes`; alertam Telegram. **Comprador da pergunta
  (2026-08-06):** a API v4 devolve `from: { id }` **sem `nickname`** (tanto em `/questions/{id}`
  quanto em `/questions/search`; o campo `from` some por completo se o token não for o do vendedor
  dono). `upsertPergunta` recebe o token e resolve o nome via `GET /users/{id}`
  (`buscarNickname`, cache por invocação); `preservarComprador` é a rede defensiva para um payload
  sem `from` não apagar o comprador já gravado. O ML devolve o apelido anonimizado (`OLCA4176283`),
  não o nome civil — pergunta não tem pedido associado. A mensagem automática de boas-vindas ao
  comprador foi **removida** em 25/10/2026 (emenda ADR-0067): o ML recusava 100% com 403.
  **Baixa de estoque (ADR-0094, Bloco A):** sempre que `pedido.status === 'paid'` (nunca o gancho
  one-shot `novaPaga` — a idempotência vem do ledger, então o retry do QStash retoma uma baixa que
  falhou no meio), chama `registrarBaixaVenda` (`_shared/estoque/baixa.ts`), que roda a RPC
  `baixar_estoque` por SKU e despacha o outbox de push pendente (`despacharPushPendente`) — nunca o
  que só esta execução aplicou, para reencontrar um push perdido de execuções anteriores.   Notifica categoria `vendas` em falha de RPC (nunca some em silêncio, é caminho financeiro).
  **Alertas de baixa parcial vs desync (2026-08-14):** `classificarBaixaSemSaldo` distingue três
  desfechos — `ok` (aplicada ≥ pedida, inclusive última unidade), `parcial` (havia saldo >0 mas
  insuficiente) e `desync` (`estoque_anterior === 0`, ML vendeu com PubliAI já zerado). Parcial
  alerta por pedido (`estoque_sem_saldo`); desync dedupe por SKU/dia
  (`estoque_desync_ml:{codigo}:{YYYY-MM-DD}`, America/Sao_Paulo) com mensagem explícita de desync.
  **Kit vinculado (ADR-0151 D-6):** a montagem das duas linhas de alerta foi extraída para
  `linhaVendaAcimaSaldo`/`linhaDesyncMl` (`_shared/notificacoes/estoque-kit.ts`) — quando o SKU
  vendido resolve para um kit, a linha traduz a quantidade (sempre em unidades da BASE, já ×N) de
  volta para "N kit(s) de M un.", porque o operador vê no ML o número de kits vendidos, não o de
  unidades debitadas; texto de venda direta preservado byte a byte. Cancelamento **antes do despacho** (`pedido.status === 'cancelled'` com
  shipment em estado pré-despacho conhecido, ou sem envio) chama `estornarVendaCancelada` (RPC
  `estornar_estoque`, D-7) e despacha o outbox de reposição para **todos** os canais (inclusive o
  ML, que não repõe sozinho); despacho **desconhecido ou já ocorrido** apenas notifica categoria
  `pos_venda` (não repõe). Desde **ADR-0121** essa decisão vive em
  `_shared/estoque/cancelamento.ts` (`tratarPedidoCancelado`, fiação real em `cancelamento-deps.ts`)
  e é chamada também pelo `reconciliar-faturamento` — o ML nem sempre reenvia webhook no
  cancelamento (medido em 18/08/2026: dois pedidos com um único webhook, o da compra), e sem o
  segundo gatilho o ramo inteiro nunca executava: zero linhas `pos_venda` na org contra 888 em
  `vendas`. Envio `cancelled` continua **avisando e não repondo** (pode ser cancelamento por
  mediação pós-despacho). O aviso exige `houveBaixaDeVenda` — sem movimento `venda` daquele
  pedido não há saldo a conferir; sem esse corte a primeira varredura alertou 26 cancelamentos
  históricos de uma vez (18/08/2026). Redeploy: `sync-venda` **v72**, `reconciliar-faturamento`
  **v68**. **Emenda 03/11/2026:** claim `cancel_purchase` não gera "Nova reclamação"
  (`avisaNovaDevolucao`); o aviso de cancelamento ganha texto próprio quando o pedido tem esse claim
  (`cancelamentoPeloComprador`) e a reposição não muda. Redeploy: `sync-devolucao` **v82**,
  `sync-venda` **v119**, `reconciliar-faturamento` **v108**. **Emenda 13/11/2026:** o aviso genérico traz `Motivo:`/`Desfecho:` do claim mais recente (`claimDoPedido` em `_shared/faturamento/devolucoes-io.ts`, substitui `cancelamentoPeloComprador`) e o link do pedido. Redeploy: `sync-venda` **v134**, `reconciliar-faturamento` **v124**, `backfill-faturamento` **v116**, `sync-devolucao` **v93**, `posvenda-acao` **v19**, `posvenda-detalhe` **v17**.
  **Emenda 8 (24/11/2026):** envio `cancelled` sem substatus repõe quando
  `GET /shipments/{id}/history` prova que a etiqueta nunca foi impressa (`_shared/estoque/nunca-saiu.ts`, prazo 8 s),
  com os itens abertos do ledger (`cancelamento_baixas`) e sem `entrada`/`ajuste`/linha nova de `variacoes` depois da
  baixa; pedido já avisado silencia. Leitura indisponível: webhook e reconciliação devolvem `adiado` se a fila do
  ADR-0211 vai tratar (obrigação armada, `DRENAR_CANCELAMENTOS` ligada para a org, `FANOUT_RECONCILIAR=1`, org ativa, conexão
  completa), senão avisam na hora; a fila insiste 2 vezes e avisa na 3ª (inclusive com o envio ilegível, que nunca repõe). Aviso em estado parcial
  lista só o aberto; estorno não confirmado pela releitura do ledger avisa com texto neutro ("confira o saldo").
  **Emenda 9 (24/11/2026):** o `ml-webhook` descarta o 2º `orders_v2` do mesmo pedido, então o `sync-devolucao`, depois de
  gravar a venda cancelada, publica o pedido no `sync-venda` com `org_id` e `na_hora: true`
  (`_shared/estoque/cancelamento-na-hora.ts`), só se a fila tem a obrigação pendente. Com `na_hora` o tratamento só repõe com
  a prova da emenda 8 e não avisa (exceto crédito de kit que falha); o resto devolve `adiado` e fica para a hora cheia. Envio
  ilegível também vira `adiado` se a fila assume. O `sync-venda` usa `org_id` do job quando vem. Redeploy: `sync-devolucao`
  **v100**, `sync-venda` **v145**, `reconciliar-faturamento` **v135**.
  **Devolução física (claim `returns`) não é tocada por este épico: nem
  repõe estoque, nem notifica** — repor exige saber o que voltou e em que estado, decisão do
  operador, fora de escopo (ADR-0094). Toda a lógica de baixa/estorno é envolvida em try/catch — a
  venda é sagrada, nenhuma falha de estoque derruba o `sync-venda`. Redeploy: **v50**.
  **Venda sem SKU resolvido (2026-08-11):** item de venda paga sem `codigo` era descartado por
  `selecionarBaixas` em silêncio — 12 unidades venderam na org DSA sem baixar e sem deixar rastro.
  Agora `registrarBaixaVenda` grava um movimento `venda_sku_nao_encontrado` (`quantidade = 0`,
  `codigo_pai` vazio para nunca entrar no outbox de push, referência
  `venda_sem_sku:{canal}:{pedido}:{item}`) e o `sync-venda` notifica a categoria `vendas`. Um
  saldo que não desce é indistinguível de um produto que não vendeu; o movimento informativo é a
  diferença.
  **Venda de SKU fora do catálogo (2026-08-13):** o caso irmão — o item TEM `codigo` (veio do
  `seller_custom_field` do pedido) mas ele não existe em `variacoes`, então a RPC devolve
  `aplicado: false, motivo: 'sku_nao_encontrado'` e o laço de `registrarBaixaVenda` seguia calado:
  o alerta acima só cobre item **sem** código. Agora esses SKUs voltam em
  `ResultadoBaixaVenda.skuDesconhecido` e o `sync-venda` alerta em `vendas`
  (`reservarNotificacao('estoque_sku_desconhecido', pedido)`). Origem típica: a variação foi
  apagada do PubliAI enquanto seguia viva no anúncio (ver o guard anti-órfão de `excluir-lote`).
  **Kit vinculado baixando no `codigo_pai` (2026-09-08):** o alerta acima disparou para um kit
  (`00000089`, pedido `2000018341864344`), mas o SKU existia — quem não existia era o código
  procurado. `resolverOrigemEstoque` devolvia `codigoCanonico = kit_base_codigo_pai`, o `codigo_pai`
  da família base, enquanto `baixar_estoque` resolve SKU por `variacoes.codigo`; como os dois
  espaços de código são disjuntos (0 de 8.561 variações têm `codigo = codigo_pai`), **nenhuma**
  venda de kit vinculado baixava estoque. O resolvedor passa a buscar a família base por
  `codigo_pai` e devolver o `codigo` da sua única variação, e origem de kit que não resolve (erro de
  leitura, base ausente, base com mais de uma variação) vira `falhas` — nunca degrada para "SKU
  comum", porque degradar baixava no SKU do kit (saldo 0), gravava movimento de `quantidade = 0` e
  queimava a referência de idempotência em silêncio.
  Liveness da integração (ADR-0069): erro no token ou no fetch do recurso é classificado via
  `classificarErroML` — 401/403 (`permanente-auth`) grava `marketplace_connections.auth_alerta_em`
  e alerta `notificarCategoria(..., 'integracao', ...)` só na 1ª falha (200, sem retry); 404
  mantém `naoEncontrado`/`naoEncontrada` (200); qualquer outro erro é `transiente` (502, QStash
  re-tenta). Sucesso grava `ultima_sincronizacao_ok_em` e reseta `auth_alerta_em`
  (`registrarSyncOk`/`registrarFalhaAuth` em `_shared/ml/liveness.ts`). As mensagens de venda/
  pergunta/devolução embutem a URL específica no ML (pedido, caixa de perguntas ou reclamação)
  como última linha do texto — o sino in-app (`notificacoes-bell.tsx`) já faz `linkify()` de qualquer URL
  crua no texto, então não precisou de coluna estruturada nem mudança de frontend. O refresh de token
  (`POST /oauth/token`, ADR-0012) também é coberto: o ML responde **400** (não 401) quando o
  `refresh_token` foi revogado/expirado; `postToken` (`_shared/ml/token.ts`) faz parse best-effort
  do corpo de erro e extrai o campo OAuth2 `error` (RFC 6749 §5.2), e `classificarErroML` trata
  `oauthError === 'invalid_grant'` como `permanente-auth` mesmo com status 400 — sem generalizar
  para qualquer 400 (outros erros OAuth2, incl. o 400 auto-induzido pela corrida de refresh
  concorrente do ADR-0012, continuam `transiente`).
- **sync-mensagem** *(worker)* — busca o pack de mensagens pós-venda
  (`GET /messages/packs/{pack}/sellers/{seller}?tag=post_sale`), upsert idempotente por
  `message_id` em `ml_mensagens` (contagem de "novas recebidas" via retorno do próprio upsert
  `ignoreDuplicates`, sem race entre execuções concorrentes — plan 037), alerta via
  `notificarCategoria(..., 'mensagens', ...)` — categoria por destinatário (ADR-0068), não mais o
  chat único da org. Ao terminar, apaga a linha de dedup do pack em `ml_webhook_eventos`
  (reabre para a próxima mensagem da mesma conversa — plan 035).
- **responder-pergunta** — envia resposta do operador ao ML (≤2000 chars) e atualiza o registro.
  Anúncio pausado/finalizado: o ML recusa com 400 `not_active_item` → 409 `codigo: 'anuncio_inativo'`
  com a orientação de reativar; a aba Perguntas já avisa pelo `ml_trafego_item.status` (02/11/2026).
- **responder-mensagem** — envia mensagem pós-venda ao comprador (≤350 chars, limite do ML),
  re-busca o pack e marca as recebidas como lidas. Emenda ADR-0067 de 23/11: sem pré-bloqueio por pedido
  cancelado — o ML é a única autoridade sobre o envio, e todo pedido (envio novo, `verificar`, `liberar`)
  vai à máquina de estados. Se o ML recusar com 403 `blocked_by_cancelled_order`, audita a falha, persiste
  `order_status = 'cancelled'` em `ml_mensagens` (e `ml_vendas`) e responde HTTP 409 estruturado
  (`codigo: 'pedido_cancelado'`, com `estado`, `operacao_id` e `pendenteConfirmacao` da tentativa). O adaptador do POST real (`postML` em
  `_shared/faturamento/mensagem-fluxo-io.ts`) só guarda o instante de antes do `fetch` recusado; a edge
  registra `blocked` em `ml_conversas` com ele depois que a máquina de estados retornou (tolerante).
  "Liberar" sobre operação já terminal devolve 409 com `estado` e `operacao_id` dela. Reusa
  `sugerir-resposta-pergunta` para a sugestão de IA (ADR-0067). `pack_id` validado (`/^\d+$/`) antes de
  entrar na query `.or()` de `resolverMetaPack` (plan 037). Se o ML rejeitar com 403
  `blocked_by_claim` ou `blocked_by_mediation` (reclamação aberta bloqueia o chat pós-venda), devolve
  409 `codigo: 'reclamacao_aberta'` e o card troca a caixa de resposta pelo link da reclamação; a
  conversa sai de "aguardando" quando `ml_devolucoes` tem `mediations` aberta no pedido (emenda
  ADR-0067, 01/11). **Emenda 07/11:** aceita `anexo` (id do upload) e `operacao_id`; envia pela trava de
  `ml_posvenda_acoes` (`mensagem:{pack_id}`, um envio em aberto por pack, nunca reenvia sozinha) e responde
  `{estado, operacao_id, pendenteConfirmacao}`. `verificar: true` relê o ML sem POST; `liberar: true` grava
  `inconclusiva` (decisão humana). Recusa do ML = HTTP 422, cancelamento = 409.
- **sugerir-resposta-pergunta** — IA sugere resposta (não envia ao ML). Usada por Perguntas e Mensagens.
  Recebe `item_ids` e lê ao vivo a ficha técnica, as variações e a descrição de cada anúncio
  (`_shared/ai/contexto-anuncio.ts`, só leitura). Se a leitura falhar, sugere com o que houver e o prompt
  proíbe afirmar que o anúncio não informa o dado.
- **backfill-faturamento** — sincroniza um período retroativo. Dois modos: usuário logado (JWT)
  ou todos os usuários (QStash). Não busca shipment (frete fica nulo). **ADR-0173:** desde 28/09,
  o schedule QStash roda no 3º modo, fan-out por org atrás de `FANOUT_BACKFILL` (ligada em
  produção) — ver
  [runbook de ativação/rollback](#fan-out-por-org-adr-0173-protocolo-ativação-e-rollback). O modo
  legado (execução única, todas as orgs) só volta se a flag for desligada (rollback).
  **Resposta** (desde 2026-09-11): `{ ok, sincronizados, conexoesComFalha, pedidosComFalha, conexoesSemMP }`.
  `conexoesSemMP` conta conexões em que `carregarLiquidoMP` devolveu `null`. O que fica pendente é
  **`money_release_date` e `estorno`** — **não** o `liquido`, que sai de `calcularLiquido` com dados
  do próprio ML (ADR-0042) e entra normalmente. `preservarDadosMP` (`novo ?? anterior`) impede que o
  mapa vazio apague o que já existia, então venda antiga não perde nada; a venda nova nasce sem a
  data de liberação. **Não é perda permanente:** `reconciliarLiberacoes` roda de hora em hora sobre
  o mapa de **120 dias** do MP, fora da janela de 72h das vendas — a autocura é de 120 dias. Por
  isso o aviso na tela é `toast.info` (informativo), separado do aviso de leitura incompleta, e
  `conexoesSemMP` **não** marca a operação como `failed` na auditoria.
  Medido em 2026-09-11: 4 vendas pagas sem `money_release_date` nas duas orgs somadas (2.356 + 621),
  todas de 2019/2024 e de anúncios fora do PubliAI — o caminho praticamente não se materializa. Este
  campo é prevenção, não remediação. (A medição óbvia, `liquido is null`, dá 0 por construção e não
  responde nada: esse campo nunca dependeu do MP.)
  `ok` reflete o resultado real (era `true` fixo). `conexoesComFalha` conta conexões cujas vendas
  não puderam ser lidas (token morto, 429/5xx do ML) e `pedidosComFalha` conta pedidos que o upsert
  recusou — antes os três caminhos devolviam `0` calados e a tela mostrava "Sincronizado: 0
  pedido(s)", indistinguível de um período sem vendas. O status HTTP segue **200** de propósito:
  os pedidos gravados valem, e um 5xx faria o cliente descartar a fatia inteira. Conexão sem
  `criado_por` não conta como falha (estado estrutural do legado, não erro transitório).
  O botão Sincronizar fatia a janela em blocos de 7 dias e soma esses campos — ver
  `fatiarJanela` em `src/lib/faturamento.ts`.
  **`soVendas: true`** (body, desde 2026-09-11) pula os passos 1, 2 e 4 (perguntas, claims,
  mensagens). Eles são o custo fixo de ~80s que **não depende de `dias`** — releem o histórico
  inteiro do vendedor, sem filtro de data —, então repeti-los em cada fatia dá o mesmo estado final
  e consome o orçamento das vendas. A tela manda a flag em todas as fatias **menos a primeira**, que
  é a mais recente (o laço vai do presente para trás): o estado acessório segue atualizado uma vez
  por sincronização. O schedule do QStash **não** manda a flag — lá é execução única e precisa
  fazer tudo. Otimizado em lotes concorrentes (batching de 5) e executa Perguntas e Devoluções no início para evitar timeouts (504/546). Passo 4 (ADR-0067): após as vendas, varre os packs conhecidos (`ml_vendas`) e puxa as mensagens pós-venda de cada um (1 GET/pack, sem alerta).
  ⚠️ **Histórico até 27/09 — não tinha a guarda de orçamento que o `reconciliar-faturamento` ganhou
  em 31/07:** até a ativação do ADR-0173 (fan-out por org, 28/09), era o worker de faturamento que
  estourava. Resolvido: 0 shutdowns `CPUTime` na checagem de 28/09 01:07 UTC. Medições históricas
  do caminho legado (`dias:7`, todas as orgs, só
  ciclos sem retry): mediana **70s em 27/07 → 81s em 03/08**, ~+1,6s/dia, com **5 falhas** no
  período — 4 timeouts (546 em 30/07, 31/07 e 02/08; 504 em 30/07) e um 520 em 02/08 — todas
  salvas pelo retry do QStash. (Ciclos de 233–253s nos eventos são tentativa + retry somados, não
  uma execução única: o teto de ~150s continua valendo por execução.) O crescimento **não vem de
  `dias`**: os Passos 1 e 2 (`buscarPerguntasSeller`, `buscarClaimsSeller`) releem o histórico
  **inteiro** do vendedor a cada execução — sem filtro de data, teto de 2000 registros cada, mais
  1 GET de return por claim. Uma pergunta respondida ou um claim fechado há meses continua sendo
  relido para sempre; o custo sobe a cada devolução nova e nunca desce. O Passo 4 **não** é o
  ofensor: `listarPacksDeVendas` tem `limite = 200`, então é caro porém constante.
  Consequência prática:
  encolher a janela (30→7 no schedule em 27/07, e no botão "Sincronizar" em 03/08 após um 546) só
  comprava tempo. Correção de raiz: fan-out por org com lotes retomáveis (ADR-0173), em vez de
  portar `ORCAMENTO_MS`/retomabilidade do modelo do `reconciliar-faturamento` — ativa em produção
  desde 28/09.
  Nota sobre o caminho manual: o botão é **single-org** (`scopedOrgId` pelo JWT) e as medições
  acima são do schedule, que percorre todas as conexões — o 546 do botão em 30 dias (02/08) é
  consistente com os 129s medidos em 27/07 mais esse crescimento, mas não há cronometragem direta
  do caminho manual.
- **reconciliar-faturamento** *(schedule)* — **ADR-0173:** desde 28/09, o schedule roda no modo
  fan-out por org atrás de `FANOUT_RECONCILIAR` (ligada em produção) — ver
  [runbook de ativação/rollback](#fan-out-por-org-adr-0173-protocolo-ativação-e-rollback). O
  caminho legado abaixo só volta se a flag for desligada (rollback).
  **Fila própria de cancelamento (ADR-0211, 24/11/2026 — código na branch, deploy pendente):** a etapa
  `pendencias` agora sempre volta a `pendencias|<último>`; a execução que acha a fila comum vazia drena
  um lote da obrigação de cancelamento (`cancelamentos.ts`) e segue para `perguntas`. Lote de 20 por org
  por ciclo (RPC `reivindicar_cancelamentos`, chave `params.ate`), carência de 5 min, conclusão só com o
  ledger (`cancelamento_baixas`) e o ML ao vivo, confirmação por geração (`registrar_cancelamentos_tratados`).
  Prazos contados do início da execução: começa obrigação nova até 60 s (`DRENAR_CANCELAMENTOS_PRAZO_MS`),
  para de esperar aos 100 s. Liga por `DRENAR_CANCELAMENTOS` (`1` = todas; lista de ids = só essas;
  ausente = desligada). Não roda no caminho legado nem sem `conta_externa_id`. Obrigação não concluída ou
  drenagem com erro deixa a rodada `parcial` (`cancelamentosPendentes`/`cancelamentosErro` no acumulado).
  Emenda 8 ao ADR-0121: pedido com parte já estornada repõe só o aberto se o histórico provar que nunca saiu; sem
  prova fica pendente nas 2 primeiras tentativas e avisa na 3ª (`cancelamento_tentativas`, lido com a geração).
  Reversão: remover a variável (o trigger continua armando).
  **Data de liberação do MP (ADR-0123, 18/08/2026):** o
  Passo 2 realinha `ml_vendas.money_release_date` de TODAS as vendas da org (não só as 72h) com o
  mapa de pagamentos que `carregarLiquidoMP` já carregou — `mapaLiberacaoPorOrder` (puro, indexa
  por `payment.order.id` e fica com a liberação mais recente) + `reconciliarLiberacoes` (io.ts).
  Custo de rede zero. Motivo: o MP **antecipa** a liberação quando a entrega é confirmada e o ML
  **não** emite webhook de pedido, então a venda sai da janela de 72h com a estimativa original
  (~D+30) congelada e o Detalhe do líquido conta como "a liberar" dinheiro que já caiu na conta
  (medido na org AVIL: 222/1157 vendas divergentes, R$ 3.136,21). Nunca grava `null` por cima de
  dado bom (só escreve quando o mapa tem data; leitura do MP falha → passo não roda). Venda cuja
  data corrigida cai em dia já passado e nunca notificada recebe `liberacao_notificada_em` daquele
  dia — a notificação diária só olha o dia corrente, e marcar evita que o backlog dispare de uma
  vez se a janela do Telegram mudar. Resposta ganhou `liberacoesCorrigidas`. Redeploy: **v71**.
  **ADR-0230 (22/12/2026, só no modo por org):** a varredura para em 2.000 pagamentos por status; das até 300 vendas mais
  antigas ainda a liberar, as que têm pagamento fora dela são lidas por pedido (`completarLiberacoes`, sem leitura nova
  após 70 s de etapa). Leitura que falha tira o pedido da rodada. A correção só grava sobre a data que leu e avança
  `atualizado_em`. Redeploy: `reconciliar-faturamento` **v152** e as outras 6 que importam `io.ts` (lista em `docs/TASKS.md`).
  Rede de segurança: re-sincroniza as últimas ~72h
  de todos os usuários com credencial (cobre webhooks perdidos) e re-sincroniza o estorno/líquido via Mercado Pago das vendas associadas a devoluções/claims (resolvendo `order_id` por `shipping_id` se o claim for de `shipment`), sem limite de janela — `buscarClaimsSeller` varre TODOS os
  claims opened+closed do vendedor (a **varredura no ML** segue completa; o que passou a ser
  filtrado é o reprocesso no banco — ver "Filtro de reprocesso" abaixo). Liveness (ADR-0069): só o catch
  do token classifica (`registrarFalhaAuth`/alerta 'integracao' em 401/403); os catches internos
  de pedidos/perguntas/claims (`buscarPedidosPeriodo` etc.) continuam "segue" sem classificar —
  não é backstop de auth-liveness para esses casos, só para falha no token em si.
  **Duas passadas (2026-07-31, ver histórico abaixo):** Passo 1 roda perguntas+devoluções (+
  resync de estorno via MP por pedido associado) de TODAS as orgs primeiro, em lotes de 5
  (`chunk`+`Promise.all`, mesmo padrão do `backfill-faturamento`); Passo 2 roda vendas (72h) por
  último. Guarda de orçamento (`ORCAMENTO_MS=120_000`, sob o limite de 150s da edge function):
  antes de cada org em cada passo, se o tempo restante cair abaixo do piso, pula o resto e devolve
  200 com `pulou: string[]` (nunca mais 546/504 — e nunca mais deixa QStash gastar 3 retries por
  hora numa chamada fadada a estourar). `pedidosReconciliadosIds` (otimização que evitava
  re-buscar um pedido já coberto pela janela de vendas) foi removida: como devoluções agora rodam
  antes de vendas, não dá pra saber se o pedido será coberto — o custo extra é irrelevante (limitado
  ao nº de devoluções, tipicamente poucas).
  **Filtro de reprocesso (2026-08-18, corte de egress):** a varredura re-upsertava TODA pergunta e
  TODO claim a cada hora, mesmo sem mudança — medido em 17/08: 87 das 88 perguntas `ANSWERED` e
  imutáveis, 67 dos 88 claims fechados há mais de 7 dias, ~19 mil requisições PostgREST/dia para
  regravar dado idêntico. Agora carrega o estado local em lote (`carregarPerguntasLocais`,
  `carregarDevolucoesLocais` — em blocos de 200 ids, porque `in.()` vai na URL e a resposta tem
  teto de 1000 linhas) e só processa o que os predicados puros de
  `_shared/faturamento/reconciliar-filtros.ts` marcarem. Pergunta: processa se nova, se
  status/resposta/título mudaram, ou enquanto faltar `comprador_nick` resolvível (título **nulo**
  não conta — `buscarTituloItem` devolve null em erro e o upsert apagaria o título bom). Claim:
  processa se novo, aberto, se `status`/`stage` divergirem do gravado, enquanto
  `return_status_money` não estiver em estado final, ou dentro de `GRACA_CLAIM_DIAS = 7` do
  fechamento — a graça existe porque `return_status_money` vem de `GET /returns` e muda de forma
  **invisível** no payload do claim. O predicado vive no chamador periódico, **não** dentro de
  `upsertPergunta`/`upsertDevolucao`: essas funções também servem o caminho de webhook
  (`sync-pergunta`, `sync-devolucao`), que dispara justamente porque algo mudou. Efeito colateral
  bom: `upsertDevolucao` parou de bater `ml_vendas.atualizado_em` de hora em hora nas vendas com
  devolução, o que fazia o delta-poll do frontend (ADR-0082) devolver linhas em todo tick.
  **Memo de catálogo:** os passos 1 e 2 carregavam o MESMO catálogo da org duas vezes por execução
  (cada carga pagina `familias` + `variacoes` + `anuncios_externos_itens` inteiras — 6 páginas em
  08/2026). `memoCatalogo(admin)` (`_shared/faturamento/io.ts`) guarda a Promise por `userId` com
  escopo de **invocação**; cache de módulo serviria catálogo velho enquanto o isolate estiver quente.

### Monitoramento / alertas
- **monitorar-moderados** — varre publicados, detecta moderação nova/resolvida, alerta Telegram
  (ADR-0035). Runbook: [../runbooks/monitorar-moderados.md](../runbooks/monitorar-moderados.md).
  Por conexão também roda a reconciliação fiscal do ADR-0135 (semáforo `can_invoice`, push
  pendente C4) e, desde 01/11/2026, `vinculo-fiscal-catalogo.ts`: busca as cópias de catálogo da
  conta (`search_type=scan&catalog_listing=true`, active + paused), resolve o SKU
  (`seller_custom_field` ou pelo principal: variação, item UP, partição do split) e refaz o vínculo
  SKU→cópia só para SKU de família com NCM. Falha numa cópia não para as outras; não enfileira push.
- **notificar-liberacao** — alerta quando uma venda é liberada no saldo MP; idempotente por dia BRT (ADR-0040). O total do aviso rateia o frete do envio entre todas as orders do pack/envio (`_shared/faturamento/liberacao.ts` → `ratearLiquidoPorFrete`, mesma regra do Financeiro), por org e em lotes de 80 — o `liquido` gravado traz o frete inteiro em cada order e somá-lo cobrava o frete N vezes (corrigido em 2026-10-05).

### Pulse (ADR-0119)
- **pulse-coletar** — **ADR-0173:** desde 28/09, o modo fan-out por org (só orgs com o módulo
  `pulse`) atrás de `FANOUT_PULSE` (ligada em produção) roda com backoff por produto na coleta —
  ver [runbook de ativação/rollback](#fan-out-por-org-adr-0173-protocolo-ativação-e-rollback). O
  dual-mode legado abaixo só volta se a flag for desligada (rollback).
  `/items` em 404 com a ficha em 200 é catálogo sem ofertas, não falha: grava nome e snapshot,
  sem alerta (ADR-0147 Errata 4). No tier completo, `sincronizarRadar` segue a ficha real do item
  plano e único, e sem oferta na ficha o preço vem de `/sale_price` (ADR-0119 Errata 13).
  Coletor server-side do radar de concorrência, dual-mode (mesmo padrão de
  `monitorar-moderados`): QStash (schedule) roda sem escopo de org — todas as conexões ML, tier do
  `body`; usuário logado (botão "Atualizar agora") escopa só a própria org, sempre tier `completo`,
  teto de 50 produtos **por org** na execução. Tier `completo` (schedule diário 06h BRT, teto 200
  produtos por org na execução) roda `sincronizarRadar` (espelha `anuncios_externos` publicados em
  `pulse_produtos`, arquiva os que saíram), coleta ofertas de todos os produtos ativos, snapshot de
  vendedores (1×/dia, se `transactions_total` **ou** a `uf` mudou — a UF vem de `address.state` da
  mesma resposta de `/users/{id}`, sem chamada nova) e a referência de preço do ML dos produtos
  com `origem='auto'` **e** `codigo_pai` preenchido; tier `quente` (a cada 6h, teto 100 por org na
  execução) só reconsulta ofertas dos produtos `origem='auto'`, sem vendedores/referência. A mesma
  resposta de `/products/{id}/items` (`limit=100` explícito; excedente vai para o log) alimenta
  `pulse_produtos.meu_preco` — a nossa oferta na ficha, o preço vivo que a coluna "Seu preço" mostra
  (Errata 4 do ADR-0119). `sincronizarRadar` monta o radar pelo `catalog_product_id` do JSON
  `variacoes_externas` e, **só para os códigos publicados sem nenhum cpid ali**, cai em
  `variacoes` da família mais recente com `catalog_status='vinculado'` — sem esse resgate, anúncio
  publicado e vinculado ficava inteiro fora do radar (Errata 5). Passo em lote à parte lê a
  situação do anúncio (`/items/bulk?ids=…` via `_shared/ml/multiget.ts`, ADR-0177, 20 por chamada) para `anuncio_status` e consulta
  `/sites/MLB/listing_prices` para a estrutura da comissão. Essa consulta usa o preço **efetivo**
  (`meu_preco`, colhido no passo de ofertas desta mesma execução) sempre que ele existe para o
  **mesmo** `item_id`, e só cai no `price` do multiget — que é o preço base, sem promoção — quando
  não existe; o preço usado fica gravado em `comissao_preco` (Errata 7 do ADR-0119).
  `pulse_ofertas.full_ml` (`shipping.logistic_type === 'fulfillment'` da mesma resposta de
  `/products/{id}/items`, migration `20260821151141_pulse_ofertas_full_logistica.sql`) entra na
  comparação de `mudou()` como `frete_gratis`/`tier` e alimenta `full_relevantes` na qualificação
  (ADR-0130) — a mesma leitura que `_shared/concorrencia/parse.ts` já fazia para a Viabilidade,
  só não replicada aqui até o `code-review-fable5` pré-deploy de 2026-08-21 pegar. Grava em
  `pulse_ofertas` via upsert `produto_id,item_id,dia` — merge, **sem** `ignoreDuplicates`, para uma
  2ª execução no mesmo dia sobrescrever a linha de hoje com o valor atual em vez de travar no 1º
  valor visto e reemitir alerta a cada rodada. O link público de cada oferta é derivado localmente
  do `item_id` (`MLB123` → `https://produto.mercadolivre.com.br/MLB-123`), porque o endpoint
  `/items` restringe detalhes de anúncios concorrentes; links válidos já gravados são preservados.
  A notificação conta **os alertas de severidade `acao` desta execução e o total de `acao` ainda
  não lido** — sem o segundo número a conta nunca fecha com a aba, que mostra o acumulado
  pendente. Lote 100% informativo não promete decisão: o texto vira "N atualização(ões) de
  mercado, nenhuma exige decisão" (ADR-0133 D-10), porque prometer ação num lote informativo treina
  o operador a ignorar a notificação seguinte, que era real. O caminho
  interativo (botão, sem `upstash-signature`) checa `exigirModulo(admin, scopedOrgId, 'pulse')`
  logo após resolver `scopedOrgId` (achado F9, CLAUDE-SECURITY-20260822-113640 — faltava; o
  caminho QStash não é alcançável por atacante e ficou fora do escopo do achado).
  **Alertas usam só o mercado relevante** (`gravarAlertasRelevantes`, avaliado depois de perfis e
  visitas frescos) — a coleta continua persistindo o mercado observado bruto para auditoria, mas
  `preco_caiu`/`novo_concorrente`/`concorrente_saiu` só disparam para ofertas qualificadas pela
  regra compartilhada (ver `analisar-viabilidade` abaixo). **Cada alerta nasce com `severidade`
  (ADR-0133)**: o coletor leva ao classificador o nosso preço vivo do MESMO snapshot (lido de
  `extrairNossaOferta` antes de enfileirar o pendente, não relido do banco) e o `nickname` do
  vendedor, congelado no `payload`. `acao` exige um preço medido abaixo do nosso; `concorrente_saiu`
  ainda exige que ninguém tenha ficado abaixo, e essa aprovação depende de **duas** condições
  (errata 1 do ADR-0133, porque ausência de dado nunca aprova): a **ficha tem de ter sido lida por
  inteiro** (`fichaCompleta`, nenhuma oferta além da página do `limit=100` — senão o menor preço
  observado é só o menor do que foi lido, e a oferta mais barata pode estar na página que não veio)
  **e**, no caso em que não sobrou nenhum relevante, a **ficha tem de ter vindo vazia antes da
  qualificação** (`mercadoObservadoVazio`, olhando a lista crua — senão "não consegui qualificar
  ninguém" passaria por "a ficha esvaziou"). Falhando qualquer uma, o alerta nasce `info`; aprovar
  mandaria subir preço com concorrente vendendo mais barato.
  **`preco_caiu` é idempotente dentro do dia** (ADR-0133 Errata 3, migration
  `20260902011825_pulse_alertas_dedupe_preco_caiu.sql`): a mesma queda (mesmo produto, mesmo par
  `de`/`para`) grava uma vez só por **dia civil UTC**. Duas travas em série — `alertasJaGravadosHoje`
  lê os `preco_caiu` do dia e descarta o repetido antes de gravar, e o `upsert` usa
  `onConflict: 'dedupe_preco_caiu,dedupe_dia_utc'` com `ignoreDuplicates` sobre o índice único das
  colunas geradas, que fecha a corrida entre duas execuções simultâneas. Se a leitura de dedupe
  falhar, o coletor **grava assim mesmo** (loga `dedupe de preco_caiu indisponível`): deixar de
  alertar por causa de uma consulta que caiu trocaria ruído por silêncio, e o índice ainda segura a
  duplicata. Queda igual em **dias diferentes** continua gerando alerta — é movimento real (o preço
  voltou e caiu de novo). A janela é UTC de propósito, diferente de `pulse_ofertas.dia` /
  `pulse_vendedores.dia` (America/Sao_Paulo): **o cron desta função é UTC** (`0 9 * * *` e
  `0 */6 * * *`), então as execuções do tier quente — 00, 06, 12 e 18 UTC — caem todas no mesmo dia
  UTC; em BRT a das 00:00 cai no dia anterior e o caso que motivou o dedupe (`00:00:08` e
  `18:00:06` UTC do mesmo dia) viraria duas janelas e escaparia. O que isso **não** conserta: a assimetria a montante da qualificação de relevância
  (`anteriores` usa `visitas_30d` congelado, `atuais` busca ao vivo), que é o que faz a mesma queda
  ser redetectada sem movimento de preço — mudar a régua é decisão de ADR novo.
  Alertas em `pulse_alertas` + 1 notificação agregada por org por execução na categoria `pulse` —
  **somente para org com `pulse` em `modulos_habilitados`**. A coleta roda para todas as orgs (o
  histórico acumula desde o dia 1), mas o texto de ação manda abrir a aba Alertas do Pulse e uma
  org sem o módulo não tem esse menu: os operadores da Avil chegaram a receber alertas de um menu
  que não podiam abrir (2026-08-18). O texto informativo não manda abrir nada, mas o gate é do
  envio inteiro — uma notificação sobre um módulo que a org não tem não teria destino. Os alertas continuam gravados e aparecem na aba Alertas do Pulse quando o módulo for ligado.
  Há um **terceiro texto** para a org sem `conta_externa_id` numérica em `marketplace_connections`:
  sem o nosso `seller_id` não existe "nosso preço", todo alerta nasce `info` e `acao === 0` é
  falta de dado, não ausência de decisão — a notificação diz que a conta não está configurada em
  vez de afirmar "nenhuma exige decisão" (mesma doutrina da errata 1, uma camada acima).
  **Passo 7 — visitas 30d (ADR-0120), só no baseline** (`baseline = !scopedOrgId && tier ===
  'completo'`: a varredura agendada da madrugada, nunca o botão manual nem o tier `quente` — senão
  cada clique dispararia a varredura inteira por um número que não se move a cada 6h). Mede as
  visitas dos últimos 30 dias de cada oferta viva (`pulse_ofertas_atual`) via
  `/items/{id}/visits/time_window?last=30&unit=day` — única medida de demanda de anúncio de
  terceiro que a API expõe (Errata 9 do ADR-0119). Fila ordenada por menos-medido-primeiro
  (`visitas_30d` null vai na frente), teto de tempo próprio de 30s (o passo mais longo da execução;
  o que não couber fica para o baseline seguinte). Leitura que falha (403/429/timeout) não escreve
  nada — preserva a medida do dia anterior em vez de apagá-la com `null`. Grava em
  `pulse_ofertas.visitas_30d` (migration `20260818012222_pulse_ofertas_visitas_30d.sql`).
  **Reputação normalizada (concorrentes relevantes, spec `2026-08-20-concorrentes-relevantes-pulse-viabilidade-design.md`):**
  o perfil do vendedor lê `/users/{seller_id}` e
  `normalizarPerfilVendedor` (`_shared/ml/perfil-vendedor.ts`) extrai os campos de dentro de
  `seller_reputation` (nunca do nível raiz da resposta) — `level_id`, `power_seller_status`,
  período/total/completadas/canceladas de `transactions` e as avaliações positiva/neutra/negativa;
  as métricas detalhadas de reclamação/atraso/cancelamento entram como `detalhe.metrics`, hoje só
  informativas. Cache `cache:seller:v2:{seller_id}` (Redis, TTL 24h, chave global — dado público
  do vendedor, sem `org_id`). O snapshot diário grava `reputacao_detalhe` (jsonb) e
  `perfil_coletado_em` em `pulse_vendedores` (migration
  `20260821110914_pulse_qualificacao_vendedor.sql`); `perfil_coletado_em` controla a janela de
  frescor de 24h usada pela qualificação (ver adiante).
- **pulse-adicionar** — adiciona manualmente um produto ao radar por link de catálogo
  (`/p/MLBxxxx`) ou GTIN (busca em `/products/search`); item avulso de anúncio de terceiro é
  impossível de coletar pela API (403 sempre — ver errata do ADR-0119) e a função recusa essa
  entrada com mensagem explícita. Ficha inexistente devolve 404 em vez de criar linha morta no
  radar. Insere em `pulse_produtos` (`org_id,catalog_product_id`) com `origem='manual'`,
  `status='ativo'` **apenas quando a ficha ainda não está no radar**: se já estiver, reaproveita a
  linha existente e devolve `ja_existia: true` sem tocar em `origem` nem em `status`. O upsert
  incondicional anterior rebaixava produto `auto` para `manual` (tirando-o do tier quente e
  congelando a referência de preço) e desfazia o pausar do operador. Única exceção: ficha
  **arquivada** volta para `ativo`, porque readicioná-la é um pedido explícito de trazê-la de volta.
  Checa `exigirModulo(admin, orgId, 'pulse')` logo após `requireUserOrg` — faltava (achado F7,
  CLAUDE-SECURITY-20260822-113640), permitindo org sem o módulo habilitado consumir a API do ML.
- **pulse-sonar-vendas** (ADR-0122, `verify_jwt=true`, chamada pelo app com o JWT do usuário) —
  query primária da tela: a tabela do Sonar passou a listar os até 20 **anúncios reais** da busca
  Apify, não mais fichas de catálogo (ADR-0127/D1 — a `pulse-sonar` original, que buscava fichas
  via `/products/search`, foi **removida do repositório**, fonte e entrada no `config.toml`:
  interseção 0 medida entre fichas e anúncios em 19/08/2026, veja ADR-0127 §Contexto. A função
  **continua deployada em produção** enquanto o front no ar a chamar; o `supabase functions delete
  pulse-sonar` é pendência pós-merge, rastreada em `docs/TASKS.md`). Recebe `{termo}` (mínimo 3 caracteres, mesma normalização);
  sem nenhum `APIFY_TOKEN*` configurado devolve `{configurado:false}` com 200 (indisponível ≠
  erro). Até 5 tokens (`APIFY_TOKEN`, `APIFY_TOKEN_2` … `APIFY_TOKEN_5`), tentados
  em ordem fixa de prioridade — antes de cada tentativa checa o saldo mensal restante da conta
  (`GET /v2/users/me/limits`) e pula pro próximo token se sobrar menos de US$ 0,15; se a busca em
  si estourar cota (`402`) ou o token for rejeitado (`401`/`403` — revogado, expirado, secret
  errado; loga `console.warn`), também tenta o próximo token (checagem de saldo falhando por rede
  não bloqueia, a tentativa real decide). Qualquer outro erro (actor FAILED, timeout, 5xx) desiste
  sem trocar de conta. Roda o actor `karamelo/mercadolivre-scraper-brasil-portugues` de forma síncrona
  (`run-sync-get-dataset-items`, `timeout=120s`, `{keyword, maxPages:1}`, ordem de relevância;
  cliente em `_shared/apify/client.ts`) com **`maxTotalChargeUsd=0.10` ≈ 20 anúncios** — o actor é
  PAY_PER_EVENT a US$ 0,005 por anúncio e sem custo fixo de run, então o teto controla o gasto e a
  quantidade ao mesmo tempo; atingir o teto devolve o run como SUCCEEDED com o que coube, não como
  falha (ADR-0122 §3). Agrega em `montarPainelVendas`
  (`_shared/pulse/sonar-vendas.ts`): `vendas_totais` (Σ do "+N vendidos" da página — acumulado e
  arredondado, piso; anúncio sem o dado NUNCA soma como zero), `valor_mercado` (Σ preço ×
  vendidos onde ambos existem), `produto_destaque` (mais vendido) e `palavras_chave_titulos`
  (títulos de anúncios reais, não nomes de ficha) e `raio_x` (ticket médio, lojas oficiais, Full,
  frete grátis e internacionais contados NA AMOSTRA + `total_anuncios` absoluto lido da própria
  página — a fonte oficial `/sites/MLB/search` devolve 403 para o app, testado 18/08). Cada item
  ganha 10 campos novos do mesmo payload já pago (ADR-0125): `item_id`, `catalog_product_id`,
  `avaliacao_nota`/`avaliacao_qtd`, `posicao`, `patrocinado` (de `tipoResultado`, não do campo
  `patrocinado` do actor — vazio em produção), `selo`, `preco_anterior`/`desconto_pct`, `flex`.
  Resposta ganha `por_anuncio: Record<item_id, ItemVendas>` (`indexarPorAnuncio` — colisão fica
  com o primeiro da ordem de relevância), o índice que a tabela renderiza direto (o cruzamento
  ficha↔anúncio do ADR-0125/D4 morreu junto com a `pulse-sonar`, ADR-0127).
  Cache Redis `sonar:vendas:v4:MLB:<termo>`,
  **TTL 7 dias**, chave global (dado público, ADR-0120 §3) — `por_anuncio` entrou como campo
  ADITIVO na mesma v4 (ADR-0125/D2): bump para v5 recobraria a Apify em todo termo já cacheado nos
  últimos 7 dias, então entrada v4 anterior a esta entrega simplesmente não tem o índice até o TTL
  expirar sozinho, sem custo forçado. O dado é acumulado histórico em faixas arredondadas, então
  TTL curto só repagava o mesmo número; falha/timeout do run devolve 502 e não cacheia.
  **Histórico (ADR-0127/D7):** em cache-miss (run Apify fresco), grava até 20 linhas em
  `sonar_snapshots` (upsert em `(termo, item_id, gerado_em)`, `ignoreDuplicates`, via
  `adminClient()`) antes de responder; cache hit não grava — mesmo dado, nenhum ponto novo, 1
  snapshot por termo por ciclo de TTL. Falha de insert não derruba a resposta (o Apify já foi
  pago) mas não é silenciosa: log + campo aditivo `historico_gravado: boolean` na resposta,
  montado na hora de responder e nunca gravado no Redis — em cache hit vale sempre `false`.
- **pulse-sonar-visitas** (ADR-0127/D3, `verify_jwt=true`, chamada pelo app com o JWT do usuário,
  em paralelo à `pulse-sonar-vendas` depois que os `item_ids` chegam) — edge fina, nasceu para
  substituir a busca de vendedores/UF da `pulse-sonar` removida do repositório: 1 chamada por anúncio a
  `/items/{id}/visits/time_window?last=30&unit=day` (funciona para terceiros, 20/20 HTTP 200
  medido 19/08), em lotes de concorrência 5. Recebe `{item_ids: string[]}`, teto de 20 (acima
  disso, 400). Cache **por item** (não por termo, para reaproveitar entre garimpos que repetem
  anúncio) em `sonar:visitas:v1:{item_id}`, TTL 24h — mais curto que o das vendas porque a janela
  de 30 dias anda todo dia; chave global, sem `org_id` (dado público, ADR-0120 §3, mesma regra da
  `pulse-sonar-vendas`). Falha de item não cacheia (erro transitório não pode travar o item por
  24h); zero medido com HTTP 200 cacheia normal — zero é dado, não ausência (ADR-0127/D8). Sem
  conexão ML da org, devolve `{conectado:false}` com 200 (mesmo padrão do `configurado:false` da
  vendas): a coluna Visitas mostra "—" e o resto da tela vive — único modo degradado que sobra
  depois da `pulse-sonar` (ADR-0127/D16). Com conexão, devolve
  `{conectado:true, por_item: Record<item_id, {total, por_dia} | null>}`. Checa
  `exigirModulo(admin, orgId, 'pulse')` logo após `requireUserOrg` (achado F8,
  CLAUDE-SECURITY-20260822-113640 — faltava, org sem o módulo consumia a API do ML de graça).
- **pulse-analise-secoes237** (ADR-0142 + **ADR-0143**, `verify_jwt=true`, chamada pelo app com o
  JWT do usuário) — monta o payload dos campos 2.9, 3.2, 3.3, 3.4 e 7.4 do relatório Análise
  PubliAI a partir da amostra Sonar já paga. Recebe `{itens: ItemVendas[]}` (mesmo shape da
  resposta de `pulse-sonar-vendas`).

  **A ponte para o vendedor é o catálogo** (ADR-0143 D-1): `catalogosDaAmostra()` extrai os
  `catalog_product_id` distintos e `resolverVendedoresDosCatalogos()` chama
  `/products/{id}/items` (pool de 5). Medido em 2026-08-29: `/items?ids=` devolve **403
  `access_denied` em 103 de 104** anúncios de terceiro, e `/items/{id}` idem — **não trocar por
  multiget** (Spike 045). Depois carrega a série de `pulse_vendedores` e agrega em
  `montarSecoes237` (`_shared/analise/relatorio-secoes-237.ts`, função pura).

  **Não devolve faturamento do nicho** (2.6/2.7/2.8/3.1 saíram na ADR-0143 D-3). Sem conexão do ML
  responde `{conectado: false}` com **HTTP 200**, mesmo padrão da `pulse-sonar-visitas`. Resposta:
  `{conectado: true, secoes237, meta: {vendedores_distintos, sem_seller_id, serie_linhas,
  anuncios_na_amostra, catalogos_consultados, catalogos_com_falha}}`. Exige o módulo `pulse`.
  Só leitura, no banco e no ML; sem IA.

### Promoções (ADR-0170)
- **sincronizar-promocoes** *(nova, v1, `verify_jwt=false`; valida assinatura QStash **ou** JWT do
  usuário)* — Central de Promoções do ML, só leitura. Código em
  `supabase/functions/_shared/promocoes/` (`tipos`, `projecao`, `cadastro`, `ml`, `sincronizar`,
  `alertas`, `deps`). Dois modos:
  - **QStash `{}`** → fan-out por org com o módulo `promocoes` ativo, disparando `{etapa:'lista',
    org_id}` por org. Etapa **`lista`**: trava de 5 min, lista as promoções da conta, encerra as
    que sumiram, roda os alertas lendo o banco, e reserva + enfileira 1 leitura por promoção
    `pending`/`started` não-cupom, e enfileira a etapa **`descoberta`** (emenda 2026-11-22 do ADR-0170): scan dos
    anúncios ativos (100 por mensagem, 6 em paralelo), visão por anúncio (`/seller-promotions/items/{id}`) para achar
    campanhas com convite que a lista da conta omite; grava com `bruto.descoberta='item'`, enfileira a leitura e só
    encerra as descobertas ausentes se a cadeia rodou sem falha. Etapa **`promocao`**: uma oferta por anúncio (a Relâmpago lista o
    mesmo item 2×; fica a que participa, senão a de menor preço), lotes de 20 itens, **teto de 100
    itens por mensagem** (ADR-0173 §4; 90 s de relógio só de reserva), continuação pelo último `ml_item_id`, posse da rodada (`rodada_em_curso`) conferida antes de
    cada lote e na conclusão, `deduplicationId` no enfileiramento QStash.
  - **Usuário logado** → dispara a etapa de lista só da própria org, throttle de 2 min, `403` sem
    o módulo `promocoes`.
  - Só faz `GET` no Mercado Livre (única exceção: refresh de token OAuth).
  - **ADR-0171:** no ramo QStash, se a etapa `lista` terminar em `estado: 'erro'` (falha ao resolver
    a conexão/token), a resposta é **500** — o fan-out publica com `retries: 1`, então o QStash
    tenta de novo ~12s depois (cobre um tropeço de rede). O caminho "Atualizar agora" (usuário
    logado) não muda: continua sempre 200, o estado 'erro' já aparece na tela.

### Ads — redesenho do /ads (emenda ADR-0179, 2026-10-30)
- **ads-metricas** *(nova, `verify_jwt=true`; org via `requireUserOrg`; **deployada e ACTIVE, v1, em 2026-10-31 15:58**, projeto `txvncrgkoynoxwopfkbp`; nenhuma edge existente alterada, sem migration)* — métricas do Mercado Ads por período, **só leitura no ML**. Escopos: `conta`, `campanhas`, `campanha` (inclui métricas por anúncio via `/ads/search`, descartando linhas de outra campanha) e `competitividade`. Prova que a campanha pertence ao anunciante da org antes de ler. Cache Redis de 300 s por org + conexão + anunciante + escopo + campanha + datas + modo de comparação; refresh forçado no máximo 1 por org a cada 60 s. Tetos por requisição: concorrência 4, 20 páginas, 32 chamadas, prazo 20 s. Comparação com o período anterior vem `provisoria` quando algum dia tem menos de 15 dias (`DIAS_RELEITURA`); a retenção do ML é de 91 dias. Spike 058 (`docs/spikes/058-ads-redesenho-metricas.md`). O CI não faz deploy desta edge.

### Ads — aba Campanhas (emenda ADR-0179, 2026-10-20)
- **ads-campanhas** *(nova, `verify_jwt=true`; `requireUserOrg` read + módulo `ads`, `403` sem ele)* — campanhas e
  anúncios patrocinados como estão agora, com o ACOS de equilíbrio pelo preço de cada MLB. Modo sob demanda:
  body `{ fresco?: boolean }` (`fresco` ignora o cache Redis `ads:camp:v2:{org}:{conta ML}` e o cache de tarifas). **Só `GET`
  no ML** (única exceção: refresh OAuth de token.ts). Cache de 10 min, só para `estado:'ok'`; falha do Redis não
  quebra a leitura. Orquestração pura em `_shared/ads/campanhas.ts` (`lerCampanhasAds`), com tetos em
  `LIMITES_CAMPANHAS` (páginas, cadastro, MLBs, cores, tarifas): estourou → `projecaoLimitada`, nunca truncamento
  em silêncio (200 MLBs, 300 cores, 600 tarifas, 40 páginas por recurso, cadastro ≤ 20.000 variações). Estados sem
  dados (HTTP 200): `sem_conexao`, `sem_advertiser`, `sem_acesso`, `sem_permissao`. Spike 057.
  O filtro `filters[campaign_id]` do ML não é confiável: anúncio de outra campanha é descartado. Pacote escalado a
  partir de cadastro sem kit próprio → `pacote_a_conferir` (sem número). Medido na Avil (162 anúncios, 7 campanhas):
  ~16 s locais com cache de tarifa quente, dominados por IO; v3 em produção (2026-10-20). Preço pelo que o comprador
  paga (`/sale_price`, `_shared/ml/preco-comprador.ts`), só dos anúncios da conta que entram no cálculo; sem leitura →
  `preco_nao_verificado`, e linha fora do cálculo sai sem preço (ADR-0210, emenda 5).

### Operações em massa (ADR-0174) — código pronto, deploy pendente
- **operacoes-massa** *(`verify_jwt=false`, dual-mode como `sincronizar-promocoes`)* — motor de
  operações em massa; primeira operação: aderir/sair de promoção (`DEAL`/`SMART`/`LIGHTNING`/`SMART_LIGHTNING`/`PRICE_MATCHING` — os dois últimos desde 03/11/2026, oferta de preço fixo; Relâmpago desde
  02/11/2026, emenda ADR-0174: preço do pedido, faixa fechada, piso R$ 19, `stock` = `stock.min`, leitura em duas visões). Código em
  `supabase/functions/_shared/operacoes/` (`validar`, `decidir`, `executar`, `ml`, `deps`, `falhas`,
  `tipos`). Dois modos:
  - **HTTP com JWT do usuário** (criação) — valida `isAdmin || support.scope === 'full'`, o módulo
    `promocoes`, e o pedido contra a Central (`ml_promocao_itens`); grava `operacoes_massa` +
    `operacoes_massa_itens` e publica `{etapa:'executar', operacao_id}` no QStash
    (`deduplicationId` pelo id da mensagem). Falha ao publicar → todos os itens `erro`, resposta
    500.
  - **QStash `{etapa:'executar'|'conferir', operacao_id}`** — `executar`: laço sequencial com
    lote de 20, **teto de 100 itens por mensagem** (ADR-0173 §4; 90 s de relógio só de reserva), claim por item (`operacoes_massa_reivindicar`) antes de
    POST/DELETE em `/seller-promotions`, revalidação do semáforo contra a Central atual antes de
    cada aderir (sem risco confirmado, resultado pior que o preview → `mudou`). DELETE aceito
    (200) não prova saída: item vira `saida_solicitada` e a conferência (`conferir`) confere a
    campanha em intervalo crescente (5, 10, 20, 40 min, depois 60 min) até 24h desde o pedido; sem
    confirmação nesse prazo, vira `erro` ("O ML ainda não confirmou a saída. Confira no Seller
    Center.") — nunca fica `saida_solicitada` parado, porque o índice anti-duplicidade travaria o
    anúncio para sempre. 401/403 do ML marca todos os pendentes como `erro` (sem reentrega); se
    ainda houver saída pedida (`saida_solicitada`) em andamento, a conferência dessas continua
    normalmente — só os pendentes são encerrados, não a operação inteira.
  - Espelha o resultado em `ml_promocao_itens.status` (aderir: `pending`/`started` lido da
    campanha; sair confirmado: DEAL volta a `candidate`, SMART tem a linha apagada) — best-effort,
    o `sincronizar-promocoes` corrige depois.
  - **Reverter** é uma nova operação com a ação inversa e `origem_id` apontando a original — sem
    desfazer silencioso.
  - Telas: seleção → preview → Executar no detalhe da campanha (`PromocaoDetalhe.tsx`); aba
    **Operações** em Promoções (`Promocoes.tsx`, `lista-operacoes.tsx`) para acompanhar e
    reverter. Ver [ADR-0174](../decisions/0174-operacoes-em-massa-promocoes-v2.md).
  - **Pausar/reativar (emenda 2026-10-04 — em produção desde 2026-10-04,
    `operacoes-massa` v9):** `acao` `pausar|reativar`, sem `promocao_id` (pedido com
    `promocao_id` é recusado) e **sem exigir o módulo `promocoes`**. Criação (`criarStatus`): só
    admin/suporte full; até 500 anúncios por operação (`MAX_ITENS`; 100 por mensagem QStash); recusa repetido, Kit Virtual e anúncio que
    não é da org (`validar-status.ts`); sem trava financeira. Reverter = operação inversa com
    `origem_id`, revalidada no servidor (`reversaoValida`: origem `concluida`, ação inversa, só ids
    que ela `aplicou`); 409 se algum anúncio já está em operação em andamento (índice
    `operacoes_massa_itens_status_unico`). QStash (`executar`; `conferir` também executa — o PUT é
    síncrono, sem conferência): `executarStatus` roda no laço comum (`laco.ts`; mesmo teto de 100 por
    mensagem), com status **fresco** do ML por item (`ml-status.ts`, `/items/bulk`) e guard de migração
    PxV (ADR-0161); `decidirStatus` → `ja_estava` / `bloqueado` (moderado, encerrado ou PxV) / `erro`
    (ML não devolveu o anúncio) / escrever via `atualizarStatus` do conector (ADR-0060, propaga ao
    catálogo relacionado). Falha 5xx/429 ou de transporte: até 3 tentativas
    (`TENTATIVAS_STATUS`), continuação em 150 s; 401/403 → `erro` nos restantes
    ("reconectar"); `invalid_grant` no refresh ou org sem conta ML → operação encerrada com erro.
    Telas: seleção/barra/preview em Publicados (`barra-selecao-publicados.tsx`,
    `preview-status.tsx`) e tela global `/operacoes` (`Operacoes.tsx`, sem gate de módulo; a aba
    Operações de Promoções é a mesma lista filtrada).


#### Reajuste de preço em massa (ADR-0178) — em produção desde 2026-10-04
- **Versões ativas (04/10):** `ingest-lote` v76, `publicar-familias` v49, `publish-familia-ml` v141, `update-familia-ml` v125, `publicar-split-ml` v107, `migrar-preco-por-variacao` v14, `sincronizar-promocoes` v17, `operacoes-massa` v11 (v10 às ~23:11 UTC; v11 às 23:25 UTC com o fix: promoção `candidate` sem `id` — possibilidade PRICE_DISCOUNT do próprio vendedor — é pulada em vez de tornar a checagem de promoção inconclusiva). Validado em campo na DSA (Legacy sem variações, +1% e Reverter); Legacy com variações e User Products não validados em campo.
- **operacoes-massa**, `acao='reajustar'` (sem módulo `promocoes`; código em `_shared/operacoes/reajuste/`):
  - **`{etapa:'preview'}`** (HTTP, qualquer membro; Reverter via `origem_id` só admin/suporte full): calcula no servidor (tarifa exata no preço novo, imposto pela origem, ⚪ se origem ausente) e grava `operacoes_massa` em `rascunho` (`expira_em` +30 min; rascunhos vencidos da org são apagados). Sem item executável (`executaveis = 0`) devolve `operacao_id: null` e não grava. Teto 500 MLBs únicos.
  - **`{etapa:'confirmar'}`** (HTTP, só admin/suporte full): RPC `reajuste_confirmar` (transacional; colisão de reserva → `ocupado:<mlb>`) e publica `{etapa:'executar'}` no QStash. Repetir é seguro (`ja_confirmada` republica).
  - **`{etapa:'retomar', operacao_id}`** (HTTP, só admin/suporte full, org-scoped): só `acao='reajustar'` em `executando` (senão 404/400). Republica `{etapa:'executar'}` com `deduplicationId` novo `retomar_<op>_<minuto>` — o `executar_<op>_0` estável engoliria a retomada. Uso: a mensagem `conferir` esgotou os retries e há item `conferindo` vencido ou `enviando` parado (não há varredura automática); botão **Retomar** no detalhe da operação (aba Operações) aparece com item `conferindo` vencido há > 2 min ou `enviando` parado > 2 min.
  - **`executar`/`conferir`** (QStash): mesmo laço; claim por item via `reajuste_reivindicar`; escrita só-preço no ML (Legacy `PUT variations[{id,price}]` com todas as variações; plano/UP `PUT {price}`) e confirmação por GET; `etapa` `escrita_pedida` → `ml_confirmado` e persistência por `reajuste_persistir`. Resultado desconhecido do ML = item `conferindo` (mantém a reserva, não expira).
- **publicar-familias**: claim por `familia_reservar_publicacao`; família de produto com reajuste ativo volta em `recusadas` (`{familia_id, motivo}`) sem alteração; se nada foi enfileirado e houve recusa, **409**.
- **update-familia-ml / publish-familia-ml / publicar-split-ml**: `exigirSemReajusteAtivo` (`_shared/publicacao/guard-reajuste.ts`) — reajuste ativo = 400 definitivo; erro da RPC `reajuste_ativo_produto` = fail-closed, retentável.
- **migrar-preco-por-variacao**: a reserva `solicitada` passa pela RPC `familia_reservar_migracao_pxv` (recusa produto com reajuste ativo).
- **ingest-lote**: no UPDATE a cor casada herda `preco_editado_pelo_operador` (`preco-herdado.ts`, D15).
- Deploy: ver [ADR-0178](../decisions/0178-reajuste-de-preco-em-massa.md) (Implementação).

#### Alterar preço com oferta e atacado (ADR-0196, Fatia 1) — em produção desde 2026-11-07
- **operacoes-massa**, `acao='reajustar'`: `TipoAjuste 'definir'` (preço R$ único); trava de oferta no preview e em `enviar` (nunca envia base igual ou abaixo de oferta vigente ou agendada; promoção deixa de excluir o anúncio); ofertas lidas por `lerOfertas`/`unirOfertas` (`reajuste/ofertas.ts`) e `GET /items/{id}/prices`.
- **Passos duráveis** (`reajuste/passos.ts`, `operacoes_massa_itens.passos`): cada escrita vira passo com posse por `lease_token` (lease de 2 min, renovado a cada transição); sem o token nada grava (`sem_posse`). Escrita aceita que não pega depois de 3 tentativas falha o passo e compensa. Faixas de atacado (`reajuste/faixas.ts`) gravam antes de descer o base e depois de subir.
- **Atacado por família:** `atacado_familias` na operação; `reajuste_atacado_concluir` grava `familias.atacado` por compare-and-set em todas as linhas do `codigo_pai`. `[]` com faixa viva não limpa; config sem faixa viva não cria.
- **publish-familia-ml / update-familia-ml** (`_shared/user-products/atacado-por-item.ts`, `atualizar-familia-up.ts`, `publicar-familia-up.ts`): faixa calculada sobre o preço de cada item no UPDATE e no CREATE de UP. O UPDATE ainda baixa o base antes das faixas (lacuna conhecida, ADR-0196).
- Deploy: `supabase db push` (4 migrations `20261107*`) antes das edges; redeployar `operacoes-massa`, `publish-familia-ml`, `update-familia-ml` e demais funções com `user-products`; conferir a versão ativa.

### Tráfego e oferta (ADR-0172, Fatia 2b)
- **coletar-trafego-ml** *(nova, `verify_jwt=false`, só QStash; **deployada e ACTIVE (v1) desde
  2026-09-27** — runbook `docs/runbooks/coletar-trafego-ml.md`, schedule `17 9 * * *` UTC = 06:17 BRT
  (`scd_6hhsCf2EDfohfUaikbfkRMCbNXug`), sem body,
  retries 1)* — coleta diária de visitas por dia e preço de oferta por MLB, só `GET` no Mercado Livre
  (única exceção: refresh OAuth de `_shared/ml/token.ts`). Regra em `supabase/functions/_shared/trafego/`
  (`inventario`, `janelas`, `parsers`, `sincronizar`, `fiacao`, vitest); fiação em
  `coletar-trafego-ml/deps.ts`. Dois modos:
  - **`{}`** → fan-out de uma mensagem `{org_id, primeira:true}` por org com conexão ML
    (`deduplicationId` org+dia BRT) e, depois, a retenção de 13 meses.
  - **`{org_id, …}`** → uma mensagem da cadeia (`sincronizarTrafegoOrg`): posse
    (`reservar_trafego_posse`), inventário (as 7 fontes de `varrer-anuncios-orfaos` + vendidos em
    180 dias, sem `closed` há > 30 dias), lotes de 20 MLBs com concorrência 6, **teto de 100 MLBs por mensagem** (ADR-0173 §4) e orçamento de 90 s,
    cursor por CAS (`avancar_trafego_cursor`), continuação pelo QStash (`deduplicationId`
    org+rodada+cursor+tentativa; 429 → `delay` = Retry-After), `concluir_trafego_rodada` no fim.
  - Por MLB: 1 GET de visitas (`/visits/time_window`, 150 dias na carga inicial ou para MLB sem
    coleta `ok`; senão janela móvel de 7 dias, estendida até o dia seguinte ao último `ok`), 1 GET de `sale_price` por dia (só se ainda não há
    preço de hoje) e o multiget de status do lote (consultivo). **v6 (2026-10-03, ADR-0176):** o multiget
    usa `/items/bulk?ids=…&attributes=status_code,body.id,body.status,body.title,body.permalink,body.attributes`
    (o ML exige sair de `/items?ids=` até 25/10/2026; parser aceita envelopes `code` e `status_code`) e grava
    também `titulo`, `permalink` e `variacao` (COLOR · SIZE) em `ml_trafego_item`. `coletar-ads-ml` redeployado
    junto (v6) por compartilhar `_shared/trafego/fiacao.ts`.
  - Respostas: `erro` → 500 (1 retry do QStash); `ok`/`continua`/`obsoleta`/`sem_acesso` → 200;
    sem assinatura → 401.
  - Tabelas e RPCs: `docs/reference/modelo-de-dados.md` § Tráfego e oferta.

### Ads por grupo (ADR-0172, Fatia 2c)
- **coletar-ads-ml** *(nova, `verify_jwt=false`, só QStash; **deployada e ACTIVE (v1) desde
  2026-09-27** — runbook
  `docs/runbooks/coletar-ads-ml.md`, schedule `17 14 * * *` UTC = 11:17 BRT
  (`scd_7c8F3D7T64XecBkStgxwpDNuho1R`), sem body, retries 1)* — coleta diária do Product Ads por grupo de anúncios
  (`ad_group_id`), só `GET` no Mercado Livre (única exceção: refresh OAuth de `_shared/ml/token.ts`).
  Regra em `supabase/functions/_shared/ads/` (`janelas`, `parsers`, `sincronizar`, `fiacao`, vitest);
  fiação em `coletar-ads-ml/deps.ts`. Dois modos:
  - **`{}`** → fan-out de uma mensagem `{org_id, primeira:true}` por org com conexão ML
    (`deduplicationId` `ads:` org+dia BRT) e, depois, a retenção de 13 meses.
  - **`{org_id, …}`** → uma mensagem da cadeia (`sincronizarAdsOrg`): posse (`reservar_ads_posse`),
    anunciante, `ad_groups/search` com gasto na janela (carga inicial de 90 dias; depois 15 dias
    relidos), série diária por grupo e membros de FAMILY/CATALOG (sempre na janela de 90 dias), lotes
    de 20 grupos com concorrência 6, **teto de 100 grupos por mensagem** (ADR-0173 §4) e orçamento de 90 s, cursor por CAS, continuação pelo QStash (a
    flag `falhou`, o `descontar` e os ids em `descontados` viajam na cadeia) e `concluir_ads_rodada`
    no fim.
  - Falhas (Rulings 2c-5/2c-6): grupo não lido depois de 5 adiamentos fecha a rodada em `erro` (nunca
    `ok`) e zera o cursor; na carga inicial a 1ª falha fecha na hora, sem continuação. 404 de grupo
    listado desconta o custo dele de `custo_listado` (piso 0); grupo listado com gasto,
    `/ads` vazio e sem vínculo gravado também (Ruling 2c-7). Na diária, uma busca extra de
    `ad_groups/search` sobre 90 dias mede `custo_resumo`/`custo_listado` (Ruling 2c-8), com o mesmo
    teto de adiamento das outras — e só roda na mensagem que fecha a rodada, nunca em toda
    continuação (Ruling 2c-9, ~3 GETs a mais por dia na Avil, só na última mensagem da rodada): o
    aviso `fora_dos_grupos` sempre cobre os últimos 90 dias. 403 = `sem_permissao`, 404 do anunciante
    = `sem_advertiser`.
  - **v12 (2026-10-05, ADR-0179):** também grava a série diária do **anunciante** (`ml_ads_conta_dia`, via
    `gravar_ads_conta_dias`; carga de 90 dias, relê 15 dias por dia), com `ml_ads_sync.conta_cobertura_desde`. CPU máx.
    123 ms por mensagem; cada org fecha em 1 mensagem.
  - Tabelas e RPCs: `docs/reference/modelo-de-dados.md` § Ads por grupo.
  - **Redeploy junto:** a 2c alterou `_shared/trafego/fiacao.ts`, importado também por
    `coletar-trafego-ml`; no deploy, publicar `coletar-ads-ml` **e** `coletar-trafego-ml`
    (ambas `--no-verify-jwt`) e conferir a versão das duas.

### Token ML (ADR-0171)
- **renovar-tokens-ml** *(nova, `verify_jwt=false`, só QStash, schedule `40 * * * *`)* — renova
  proativamente as conexões `mercado_livre` com token válido e `expires_at` a menos de 165 min,
  ordenadas por `expires_at` asc, uma por vez com 2s de pausa entre elas. Usa
  `renovarTokenConexao` (`_shared/ml/token.ts`, só ADIÇÃO ao módulo do ADR-0012 — nenhuma função
  existente mudou, sem precisar redeployar quem já usa `getValidAccessTokenConexao`). Cada conexão
  roda em try/catch (inclusive Redis): um 429 do ML encerra a rodada inteira (rate limit de refresh
  é por app/`client_id`, não por conta); qualquer outro erro é logado e a rodada segue. Sempre
  responde 200 com `{ok, renovadas, puladas, falhas, interrompido_429}`. Token já vencido ou
  `expires_at` nulo fica fora (assunto do refresh preguiçoso do ADR-0012 e da reconexão manual).
  Lógica pura em `processar.ts` (deps injetadas), casca fina em `index.ts`.

### Status / métricas / viabilidade
- **status-publicados** — lê status de todos os anúncios (ML + extras) via conector multicanal
  (resiliente a "sem credencial"). **E6 (ADR-0061):** agrupa `familias.ml_item_id` + `anuncios_externos`
  por canal, lê em lote por canal. Escopo e token da **operação** (todos os anúncios da org),
  não do chamador (ADR-0056).
- **atualizar-status-publicado** — pausa/reativa um anúncio (`{ml_item_id, status, canal?}`)
  via `ChannelConnector.atualizarStatus` (PUT parcial `status`; no ML propaga ao anúncio de
  catálogo relacionado via `item_relations`, só active↔paused — aditivo 2026-10-01). Gate `requireAdmin` (não só
  `requireUser`) — primeira ação de escrita restrita a admin do projeto (ADR-0060). **E6 (ADR-0061):**
  canal opcional (default `'mercado_livre'`). Token da operação, mesmo padrão do `status-publicados`.
  **ADR-0161 (J13):** recusa (400) enquanto o produto estiver migrando para preço por variação — o
  ML rejeita alterações durante a migração, e o encerramento que ele faz no fim pode colidir com um
  `paused` nosso.
  **User Products (emenda ADR-0060, 2026-10-18):** a edge continua comando de item único; quem
  expande é a tela — Pausar/Reativar numa família UP chama a edge **um SKU por vez, em sequência**
  (`alvosStatus`), e a pausa em massa manda todos os SKUs para `operacoes-massa`. Antes só o SKU
  principal pausava e a linha seguia "Ativo" (incidente Zaven, short com 32 SKUs).
- **migrar-preco-por-variacao** *(ADR-0161, `verify_jwt=true`)* — dispara no ML a migração **UPtin**
  do anúncio (`{familia_id}`): o item original é ENCERRADO e cada cor vira um anúncio próprio.
  **Irreversível.** Admin-only (gate do ADR-0060) e com verificação de que a família é da org do
  chamador — o molde `atualizar-status-publicado` não faz essa checagem, e o buraco não foi herdado.
  Doze recusas **antes** de qualquer escrita no ML, cada uma com teste provando que o ML não foi
  tocado: produto de outra org, não publicado, **dividido em N anúncios** (a adoção zeraria o vínculo
  das cores das outras partições), sem raiz de partição 0, já migrando, raiz/família mais nova
  incoerentes, família publicando, **componente de kit virtual**, inelegível pelo ML, snapshot vazio,
  **duas variações com a mesma cor**, e perda do claim atômico (desde 2026-10-18 também **User
  Products**, que já é um anúncio por SKU — v18; erro ao consultar os itens UP aborta antes da
  elegibilidade). Grava estado + **snapshot de
  `variations[]`** na raiz ANTES do POST; falha no POST **não** limpa o estado (a idempotência do
  endpoint não é documentada, então "falhou" não prova "não começou") e o acompanhamento é
  enfileirado assim mesmo.
- **acompanhar-migracao-pxv** *(ADR-0161, worker QStash, `verify_jwt=false`)* — consulta
  `migration_live_listing` até `activation_completed`, casa cor→anúncio novo, adota e recompõe o
  estado. Backoff de 15 min enquanto o ML cria os filhos e 1 min depois de `migration_completed`
  (encurta a janela em que o clone está no ar e o app ainda não o reconhece), com teto de ~6 h — a
  API não tem estado de falha nem webhook de conclusão, então travada é indistinguível de lenta.
  Casamento em cascata: `new_items[].variation_id` → snapshot → SKU; falhando, COLOR dos
  `new_item_id`. **Não há degrau por título** — `?q=` casaria com uma família irmã de mesmo título e
  mesmas cores e adotaria o produto errado. Pós-adoção: catálogo reenfileirado, `atacado_status`
  resetado e push de estoque **só nos SKUs em que `saldo_local ≤ vivo`** (empurrar acima disso
  restauraria unidades já vendidas). Responde sempre 200: o worker controla a própria repetição, e
  deixar o QStash retentar criaria uma segunda cadeia sobre o mesmo episódio.
- **metricas-vendas** — agrega vendas do período por anúncio gerenciado (mapa GTIN→item).
  Mesmo escopo de operação e credencial ML compartilhada do `status-publicados` (ADR-0056).
- **analisar-viabilidade** — concorrência + comissões + margem antes de cadastrar (ADR-0014/0015);
  `modo:'planilha'` rejeita `arquivoBase64` acima de `MAX_ARQUIVO_BASE64_CHARS` (~8MB texto,
  `_shared/analise/limite-upload.ts`) com 413 antes de decodificar/parsear — sem o teto, um
  payload pequeno podia declarar tamanho descomprimido arbitrário no ZIP e estourar memória no
  `XLSX.read` vendorizado (achado F6, CLAUDE-SECURITY-20260822-113640).
  O menor preço da concorrência usa o valor vigente de venda de cada publicação
  (`GET /items/{item_id}/sale_price?context=channel_marketplace`), e não o campo legado `price`
  de `/products/{product_id}/items`; falha nessa consulta preserva `price` como fallback. O cache
  Redis dessa leitura usa a versão **`gtin:v5:*`** (TTL 6h), separada dos valores legados; a chave
  é montada **só** por `chaveCacheGtin()` (`_shared/concorrencia/cache-chave.ts`) — o literal já
  apareceu em 3 call sites e um bump parcial deixaria leitura e escrita em versões diferentes.
  Todo bump invalida a concorrência de todas as orgs (sem perda de dado; a primeira análise
  seguinte remonta o cache). v5 (2026-08-21) força refetch de payloads v4 incompletos: o detalhe de
  cada oferta agora precisa de `item_id`, `frete_gratis` e `full` para a qualificação de mercado
  relevante abaixo — um payload v4 não teria esses campos.
  **Mercado relevante (concorrentes relevantes, spec
  `2026-08-20-concorrentes-relevantes-pulse-viabilidade-design.md`):** a mesma regra de qualificação
  do Pulse (`qualificarOferta`/`resumirMercadoQualificado`, `_shared/concorrencia/qualificacao.ts`)
  decide o menor preço usado no cálculo financeiro — nunca o menor observado bruto. `resolverMercadoRelevante`
  (`_shared/analise/mercado-relevante.ts`) primeiro tenta reaproveitar um snapshot do Pulse do mesmo
  `org_id`+`catalog_product_id` com no máximo 24h (`pulse_produtos.ultimo_snapshot_em` fresco); sem
  correspondência segura, busca reputação (`buscarPerfilVendedor`) e visitas 30d
  (`buscarVisitas30d`) sob demanda, uma vez por vendedor/item do lote. As duas buscas dividem um
  único pool de concorrência 6 (`criarBuscasMercadoRelevante`, chave `perfil:{seller_id}` /
  `visitas:{item_id}`) criado uma vez por request — perfil e visitas nunca competem por pools
  separados. Chamadas em voo para a mesma chave são deduplicadas (`Map<chave, Promise>`); uma
  rejeição limpa a chave só se ainda apontar para a mesma promise, permitindo retry sem travar a
  chave presa num erro antigo — uma resolução permanece deduplicada pelo resto do request. `analisarItemViabilidade`
  (`_shared/analise/analisar-item-viabilidade.ts`) só chama `buscarListingPrice`/`buscarFreteVendedor`
  quando `mercado.menor != null`; sem concorrente relevante, `existeNoML` continua `true`, os campos
  financeiros ficam travessão na interface e o menor observado aparece só como contexto auditável
  (`viabilidade-linha.tsx`, `Sem concorrente relevante`).
  margem/"Vale a pena" item-a-item descontam a alíquota de imposto por origem (ADR-0055). Frete do
  vendedor (`buscarFreteVendedor`) usa a dimensão vinda do caller (planilha) quando válida; senão
  busca em `variacoes` por `org_id`+`gtin` (produto já cadastrado antes); sem nenhuma das duas, cai
  no pacote genérico do `frete.ts` e devolve `dimensoesEncontradas: false` para o front oferecer
  input manual (modo "Colar GTINs" reenvia só esse GTIN com `dimensoes` preenchidas). Resposta
  também traz `me2Habilitado` (lido de `marketplace_connections.me2_habilitado`) — quando `false`,
  o front avisa que o frete de todos os itens saiu 0 por falta de adesão ao Mercado Envios, não
  porque o frete real é zero.
  **Botão "Cadastrar" (spike 037, 2026-08-08):** cada item traz `descricaoCatalogo`
  (`short_description.content` de `GET /products/{id}` — payload que a função já buscava e
  descartava, zero rede nova) e `jaCadastrado` (existe variação com esse GTIN na org). O select de
  `variacoes` virou **incondicional** no ramo `existeNoML`: é o mesmo round-trip, mas se
  continuasse condicional o recálculo de frete com dimensões informadas apagaria o sinal.
  `jaCadastrado` é **heurística de UX** por GTIN — o guard autoritativo de duplicata continua
  sendo o 409 de `cadastrar-produto` por `codigo_pai` (ADR-0094 D-4). **Dimensões não vêm da
  ficha de catálogo** — medido no spike: os atributos do produto são de especificação
  (`BRAND`, `SALE_FORMAT`, `UNITS_PER_PACK`…), e peso/medidas são `SELLER_PACKAGE_*`, atributo
  do anúncio de cada vendedor.
- **calcular-tarifa-ml** — comissões (classic + premium) por preço/categoria + frete que o vendedor absorve (frete grátis ao comprador, via `GET /users/{id}/shipping_options/free`); `recebe = preço − comissão − frete − imposto` (imposto por origem somado ao cálculo client, ADR-0055). Body aceita `dimensoes` (peso/medidas da variação representativa); cache Redis 6h (chave inclui dimensões + vendedor). Tarifa `estimated` usa TTL de 300 s (não fixa estimativa por 6h). **Desde a ADR-0148:** a resposta carrega `proveniencia` (`official` / `partial` / `estimated`) e `motivo_proveniencia`; o cache foi para `tarifa:v3:` porque a forma mudou. `partial` significa que o frete usou o pacote padrão por falta de dimensões — a DRE recusa calcular fora de `official`, a Revisão segue lendo só os números.
- **buscar-categorias-ml** — sugestões opcionais para a Calculadora ML (ADR-0126). Recebe
  `{ query }` com 3–120 caracteres e devolve até 8 itens `{ id, nome, caminho? }` do preditor
  oficial do Mercado Livre. Exige JWT e resolve a conexão pela `org_id` da sessão. É
  deliberadamente **read-only**: usa somente o access token ainda válido já persistido e não faz
  refresh; sem conexão ou com token vencido devolve lista vazia para manter a digitação manual.
  Falha do preditor devolve 503 sanitizado, sem expor query, token ou payload externo nos logs.
- **tabela-frete-ml** — grade compacta 7×4 (faixas de peso × preço) do frete que o vendedor absorve, para a Viabilidade. Body `{ categoria_ml_id }`; varre ~28 combinações via `shipping_options/free` (batch 5); cache Redis `tabela-frete:v2:{org}:{categoria}` (24h; 300 s se alguma célula falhou). Célula sem cotação vem `null` (faixa indisponível, distinto de frete zero; a calculadora exibe "—"). Sem ME2 → `{ indisponivel: true, motivo: 'sem_me2' }`.
- **ler-anuncio-calculadora** — somente leitura (só `GET` ao ML, nenhuma escrita), sem cache, `verify_jwt=true`, escopo por `org_id`. Body `{ codigo_pai, item_id | null }`; devolve para o prefill da calculadora o anúncio publicado: preço vivo (`sale_price`, senão `items`), modalidade (clássico/premium), categoria (id/nome, fonte item ou cadastro) e status. `item_id` fora da org/família → 404; body inválido → 400; sem conexão ML ou falha de leitura → 200 sem preço com `motivo` (`sem_conexao`, `falha_leitura_item`), a calculadora segue manual.

### Acesso / usuários

- **notificar-carrinho / resumo-diario / telegram-bot** (ADR-0190, em produção desde 2026-10-25) — notificação gerencial por carrinho, resumo diário das 08:00 BRT e comandos de leitura do bot (`/hoje /ontem /mes /top /ajuda`), todos `verify_jwt=false`. O resumo diário lê também uma janela de 30 dias (`dia − 29` ao fim de `dia`, BRT) e ganhou 📦 Estoque acabando (campeões de lucro 30d com cobertura < 7 dias ou zerados com venda recente; falha → sai sem a seção) e prejuízo nomeado no ⚠️ Atenção (fase 1). Lógica em `_shared/notificacoes/gerencial/`; importam `_shared/notificacoes/config.ts`/`categorias.ts`, então mudança ali exige redeploy das três. Secret `TELEGRAM_WEBHOOK_KEY` (só edge). **`sync-venda`** passou a chamar `registrarCarrinho` (best-effort) após pedido `paid`. **`usuarios`** ganhou a action `registrar_webhook_telegram` (admin da org: `getMe` → `telegram_bot_id`, `setWebhook` com secret HMAC, lista de comandos).
- **usuarios** — gestão de usuários por **admin**, escopada à organização do chamador (ADR-0047 +
  ADR-0027). `verify_jwt=true`; valida que o chamador é admin ativo com `org_id`
  (`requireUser` + `profiles`) e usa `service_role`. Ações: `invite` (`auth.admin.inviteUserByEmail`
  com `nome`/`allowed_menus`/**`org_id`** — herda a org do admin — no metadata + `redirectTo` para
  `/#/definir-senha`), `update_menus`, `set_active`, `set_admin`, `update_notificacoes` (destino
  Telegram do usuário: `telegram_chat_id` + `telegram_categorias`, sanitizado por
  `sanitizarDestinatario`, ADR-0068) — as quatro escopadas `.eq('org_id', orgId)`, só atuam em
  perfis da própria org. `set_active`/`set_admin` bloqueiam (403) um admin comum alterando um
  perfil com `is_super_admin=true` da mesma org (plan 037). Ações de **super-admin** (D-E7.8,
  `profiles.is_super_admin`): **`list_orgs`** (lista organizações + contagem de membros) e
  **`create_org`** (cria a organização e convida seu primeiro admin; rollback da org se o convite
  falhar). **`set_canais_org`** (spec 2026-07-14 "menus multicanal"): grava
  `organizations.canais_habilitados` da org alvo, filtrando contra a mesma lista de ids do registry
  `src/lib/canais.ts` (duplicada aqui de propósito, comentário de sincronia no código) e travando
  `mercado_livre` sempre habilitado e deduplicando o array (`[...new Set(canais)]` pós-allowlist);
  `list_orgs` passou a devolver `canais_habilitados` de cada org. Requer o secret `APP_URL`.
  **`set_tipos_produto_org`** (ADR-0166): grava `organizations.tipos_produto_habilitados` da org alvo,
  filtrando contra `TIPOS_PRODUTO_VALIDOS` (`'roupa'`, `'calcado'`) e deduplicando.
  **`set_piso_planilha_org`** (ADR-0212, super-admin sem org; body `{ action, org_id, piso_planilha }`, helper
  `usuarios/piso-org.ts`): grava `configuracoes.piso_planilha` (`liquido` | `preco_venda`) da org alvo, audita em
  `platform_audit_events` e publica a etapa `lista` de `sincronizar-promocoes` da org agora e com atraso de 35 min
  (`ressincronizacao: false` na resposta se algum envio falhou). `list_orgs` devolve `piso_planilha` (`null` se a
  leitura de `configuracoes` falhou).
  **`archive_org`** / **`unarchive_org`** (ADR-0175, super-admin sem org; body `{ action, org_id }`,
  helper `usuarios/arquivar-org.ts`): chamam as RPCs `arquivar_organizacao`/`desarquivar_organizacao`.
  400 `org_id` inválido ou a própria org do chamador, 404 org inexistente, 409 org com membros
  ativos, 500 falha; auditoria em `platform_audit_events` (intent + success/failure). `list_orgs`
  devolve `arquivada_em`; `invite` e `set_active(is_active=true)` respondem 409 "Empresa arquivada:
  desarquive antes." em org arquivada. `delete_org` segue desabilitado.
  **`promocoes`** (ADR-0170, redeploy v36): entrou no espelho `MENU_KEYS` e em `MODULOS_VALIDOS`.
  **Menu `ads`** (ADR-0179, tela `/ads`) entrou em `MENU_KEYS` — `usuarios` v45 (2026-10-05); o backfill de `allowed_menus` vai depois do deploy do front.
  **Menu `vitrine`** (ADR-0176, tela `/vitrine`) entrou em `MENU_KEYS` — redeploy da `usuarios` v43 (2026-10-02); backfill: quem tinha `faturamento` ganhou `vitrine`.
  **Menu `canais`** entrou em `MENU_KEYS` (tela `/canais`, ex-OAuth de Configurações) — mudança em
  `MENU_KEYS`/`_shared/` exige redeploy da `usuarios` via CLI completa (conferir versão pós-deploy).
  **Em produção desde 2026-07-15** (migration `20260715014055_menus_multicanal` + esta edge
  redeployadas; ver histórico de `verify_jwt` abaixo).
- **suporte** — fluxo de autorização temporária do ADR-0092. Super-admin solicita acesso com
  motivo e escopo; admin ativo do tenant aprova, rejeita ou revoga. No `start`, a função chama
  `start_support_session(request.id, user.id, now)` em vez de atualizar a solicitação diretamente:
  a RPC faz a validação e, para renovação, encerra a sessão anterior, abre a nova por duas horas e
  grava as auditorias como uma transação. Erro ou retorno vazio da RPC é `409`; notificações aos
  admins só ocorrem após o início confirmado. A própria function não duplica `session_started`.

- **extensao** (ADR-0189, v2 em produção desde 2026-10-22) — única entrada de servidor da Extensão PubliAI para Chrome. `verify_jwt=true` (o app web empurra o access token Supabase à extensão); `requireUserOrg` + `exigirModulo('extensao')` — só a org DSA tem o módulo ligado; `MODULOS_VALIDOS` da `usuarios` inclui `extensao`. POST com `{acao}`: **`analisar_anuncio`** (comissão Clássico/Premium via `/sites/MLB/listing_prices`, frete do vendedor, `UNITS_PER_PACK` e `date_created` do catálogo via `/products/{id}` → `catalogoCriadoEm`; vendedor da página via `/users/{id}` (`buscarPerfilVendedor`, cache 24 h) → `vendedor` com nickname, reputação, medalha, UF e `transactions.total` — período só quando o ML o informa em dias, `"historic"` vira rótulo neutro (ADR-0142); limite 30/min por usuário, 429 `{erro:'limite'}`; conta uso por `extensao_registrar_uso`), **`buscar_sku`**, **`salvar_vinculo`** / **`remover_vinculo`** (vínculo manual produto → SKU, `extensao_vinculos`; escrita auditada em sessão de suporte, suporte só-leitura negado), **`erro_leitura`** (até 20/h por usuário, dedupe por `extensao_registrar_erro`). **`catalogo`** (D-12, Task 23): `/products/{id}` + `/products/{id}/items?limit=100` + até 20 perfis `/users` (lotes de 5; nossa conta, vencedor e depois por menor preço) + `/items/{nossa oferta}/price_to_win?version=v2` quando a org participa → ofertas por preço (vencedora só pelo `buy_box_winner` ou pelo item da buy box da página `/p/` enviado em `itemDaPagina`; "Sua" pela conta ML), resumo (vendedores, menor/maior preço, Full, frete grátis, oficiais, UF e medalha com `nao_informado`), leitura completa ou parcial e participação (`participa` com posição por preço e preço para ganhar, `nao_participa`, `nao_localizada` em ficha parcial, `sem_conexao`); cache de 60 s por org + conta + catálogo; debita 1 do limite de 30/min por chamada. **`analisar_busca`** (D-11/D-18, Task 21): até 50 cards (`itemId`, `catalogProductId`, `preco`; dedupe na ordem) + `eanDaBusca`; casa todos com SKUs da org em lote no banco (catálogo → EAN → vínculo manual), sem ML; só os casados buscam a categoria da oferta exata (`/products/{id}/items`, cache de 10 min) e a margem ao preço do card (comissão/frete com os caches existentes), em lotes de 5; cada casado analisado debita 1 do limite de 30/min (excedentes voltam `limite`); estados por card `ok`, `sem_vinculo`, `sem_categoria`, `limite`, `indisponivel`. **`radar`** (D-2, Task 18): `{catalogProductId}`; com o módulo `pulse` desligado devolve `{modulo:false}`; senão lê `pulse_produtos` (status ativo/pausado), `pulse_ofertas_atual` (ofertas ativas) e até 3 `pulse_alertas` não lidos, sempre filtrando `org_id` → status, última coleta (null = aguardando a 1ª), ofertas ativas e menor preço observado (null sem coleta), seu preço, referência de preço do ML (`ptw_*`, só quando aplicável, com a data) e alertas só com os campos exibidos; sem cota de análise. **`adicionar_radar`** (exceção D-10, Task 18): ação manual que envia só o `catalogProductId`; exige módulo `pulse`; suporte só com escopo `full` e auditado (`extensao_radar:adicionar`); até 10/h por usuário; usa o mesmo núcleo do `pulse-adicionar` (`_shared/pulse/adicionar.ts`, idempotente, sem coleta) → `{estado:'ok', jaExistia}`, `{estado:'ficha_inexistente'}` (só 404 do ML), `{estado:'limite', maximoPorHora}` ou `{estado:'indisponivel', motivo}` (sem conexão, ML fora do ar ou erro de banco, que vai só para o log); toda tentativa em sessão de suporte é auditada (denied/failed/succeeded), inclusive módulo desligado, sem conexão e limite; a cota só é debitada com conexão ML. Usa o token ML da org **só em leituras** (exceto o GET de ficha do `adicionar_radar`, que também é leitura); o token nunca vai à extensão. Cache Redis de 6 h (comissão e frete com a conta ML na chave; unidades e data do catálogo só quando lidas). Erros `{erro}`: `sessao_expirada`, `sessao_suporte_expirada`, `modulo_desligado`, `limite`, `payload_invalido`, `interno`. Não grava anúncio de concorrente.

### Acesso de agentes (ADR-0210, fatia 1) — no ar desde 2026-11-22

Guia de uso: [acesso-de-agentes.md](acesso-de-agentes.md). Tabelas: `agente_conexoes` e `agente_chamadas`. Migration `20261122203018_agente_conexoes.sql`.

- **agentes** — `verify_jwt = false`, autenticação própria. Servidor MCP sem estado (`POST`, JSON-RPC 2.0, corpo até 64 KiB lido em até 10 s, sem CORS). Roda com service role, então a RLS não isola nada: toda dependência é fechada na organização da linha da conexão. Ordem fixa: método → tamanho declarado → hash da chave → linha da conexão (`revogada_em`, `expira_em`) → organização ativa com o módulo `agentes` (403 `acesso_desligado`) → limite de chamadas por conexão (60/min; 429, e 503 se o Redis falhar) → corpo → despacho. Falha de credencial responde 401 genérico e debita o IP (20/min; só pedido sem chave válida). Ferramentas em `_shared/agentes/mcp.ts`, cada uma com as permissões da chave que exige (todas; `tools/list` mostra só as permitidas, e `tools/call` sem permissão responde `sem_permissao`): `publiai_loja` (nenhuma); `publiai_margem_anuncio`, `publiai_simular_margem` e `publiai_comparar_precos` (`margens`); `publiai_margens_catalogo` (`catalogo`; Emenda 6); `publiai_meu_dia` e `publiai_vendas` (`vendas`, em `vendas.ts`, só banco; Emenda 7); `publiai_ads_periodo` (`ads`), `publiai_ads_anuncio` (`ads`+`margens`) e `publiai_ads_abaixo_do_minimo` (`ads`+`catalogo`), em `ads.ts`, com gasto e retorno da coleta de Ads no banco e ROAS mínimo pela margem de agora (Emenda 8; varredura com teto de 250 MLBs e 500 tarifas, prazo de 45 s, cache de 10 min e trava por loja). `vendas` e `ads` exigem, a cada requisição, que quem criou a chave continue administrador ativo; regra de margem em `margens.ts` (reaproveita `detalheEquilibrioDoMlb`); resolução de alvo em `alvo.ts`; busca por palavras (nome, título, cor, tamanho) em `busca.ts` (Emenda 4); motivo de falha de tarifa (componente, classe e status) no log por `diagnostico-tarifa.ts`; alarme de mais de 1.000 recusas (401, 429, 503) por dia de Brasília em `recusas.ts`, um aviso por dia no Telegram do dono (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_LEADS_CHAT_ID`); banco em `deps-banco.ts`; item do ML passa por `so-do-vendedor.ts`, que descarta o que não é da conta da conexão (Emenda 2); preço que o comprador paga em `_shared/ml/preco-comprador.ts`, só de MLB confirmado (Emenda 5); limites atômicos em `limite.ts` (script EVAL no Redis, fail-closed). Conexão ML e token são preguiçosos por requisição: alvo inexistente, cursor ou preço inválido, sem alíquota ou cota esgotada não renovam token nem tocam o ML. Teto diário por organização: 5.000 tarifas e 3.000 leituras. Uma linha em `agente_chamadas` por chamada de ferramenta; falha de auditoria devolve `indisponivel`. Erro interno nunca devolve a mensagem crua.
- **agente-conexoes** — `verify_jwt = true`, `requireUserOrg(write)`; recusa sessão de suporte (403), não-admin (403) e org sem o módulo `agentes` (403). `POST { acao }`: `listar`, `criar { nome (1–60), dias (30|90|365|null; null = até revogar, Emenda 1 da ADR-0210) }` (a chave volta **uma vez**; no banco só o hash; 409 acima de 10 conexões ativas), `revogar { id }` (idempotente; 404 se não existe nesta organização), `chamadas { id }` (últimas 50 da conexão). Organização e autor vêm só do JWT. Respostas projetadas: `hash` nunca sai.

- **agentes** *(ADR-0214, implementado na branch, aguardando deploy)* — ganha `publiai_pedir_preco` (prepara pedido de preço; pode gravar em `agente_pedidos_preco` pela RPC `agente_pedido_preparar`, nunca escreve no ML) e `publiai_pedido_preco` (lê os pedidos da própria conexão). Permissão `pedir_preco` (fora de `PERMISSOES_PADRAO`; `pedir` exige também `margens`), revalidada a cada chamada. Teto de 20 pedidos/dia/loja (`agt:` no Redis, fecha se falhar). Núcleo em `_shared/agentes/pedido-preco.ts` e `pedido-preco-deps.ts`. Guia: [acesso-de-agentes.md](acesso-de-agentes.md).
- **agentes** *(Emenda 9 do ADR-0210, implementado na branch `worktree-agentes-estoque`, aguardando revisão Codex e deploy)* — ganha 4 ferramentas só de leitura, sem chamada ao ML: `publiai_estoque_produto`, `publiai_estoque_acabando`, `publiai_estoque_valor` e `publiai_reposicao`, todas com a permissão `estoque_leitura` (fora de `PERMISSOES_PADRAO`, revalidada a cada requisição: o criador da chave continua admin ativo). Saldo é o da casa (`saldo_origem: 'casa'`; CD do Full fora, ADR-0224 pendente); custo só de `variacoes.custo`; prazo de 45 s (`indisponivel`); `publiai_reposicao` exige o módulo `reposicao`. Guia: [acesso-de-agentes.md](acesso-de-agentes.md).
- **agente-conexoes** *(ADR-0214)* — aceita `pedir_preco` em `criar` e `permissoes`.
- **operacoes-massa** *(ADR-0214, só administrador, sem sessão de suporte)* — etapas novas do pedido de agente, em `_shared/operacoes/reajuste/pedido-agente.ts`: `listar_pedidos` (marca como `expirado` os pendentes vencidos, cancela os pendentes de conexão revogada ou vencida e devolve os pendentes mais qualquer pedido dos últimos 7 dias, até 100, do mais novo ao mais velho); `preview_pedido { pedido_id }` (portões do pedido, ofertas ao vivo, margem com tarifa fresca, comparação com a foto; grava o rascunho do Reajustar ligado ao pedido por `operacoes_massa.pedido_id`). Nenhuma leitura no ML antes de confirmar o MLB no cadastro e na conta da conexão; depois portões, recálculo e preview leem em paralelo e uma vez só cada recurso, e a decisão segue a ordem de sempre (o primeiro motivo vence). 429 do ML responde 503 "O Mercado Livre está ocupado..." com o pedido ainda pendente. A resposta traz em `pedido.antes` e `pedido.depois` o `detalhe` (custo, comissão, imposto, alíquota, frete, recebe, lucro) do mesmo cálculo da margem, com `recebe` igual ao líquido de `detalheEquilibrioDoMlb`; `antes.detalhe` é null sem número. Medido em 2026-12-05: 9,8 e 12,4 s antes, 4,0 s depois (n=1); `aprovar_pedido { pedido_id, operacao_id, confirmacoes }` (RPC `reajuste_aprovar_pedido`, idempotente: repetir devolve a mesma operação); `recusar_pedido { pedido_id, motivo? }` (RPC `reajuste_recusar_pedido`). A etapa `confirmar` genérica recusa operação com `pedido_id`; `retomar` dela é só de administrador. O executor (`executar.ts`, `regraPedido`) reaplica portões, escopo, margem fresca e ofertas imediatamente antes do PUT. Mudança em `executar.ts` e em `_shared` exige redeployar toda edge que os importa (grep no momento do deploy). Migration `20261205090326_agente_pedidos_preco.sql`.

### Utilitário
- **hello** — smoke test de deploy.
- **lead-landing-telegram** — chamada pelo JS da landing depois que o FormSubmit aceitou o lead (ADR-0152; o `_webhook` do FormSubmit foi descartado: com ele o FormSubmit responde 500). Aceita o corpo plano ou `{form_data}`, exige `nome`, `email` e `produto_1_descricao` (senão 400) e manda o lead no Telegram da Daludi pelo bot dedicado `@Publiai_leads_bot`. Secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_LEADS_CHAT_ID`. Não usa o Telegram por org (`configuracoes`/`profiles`): lead da landing não pertence a org cliente. URL pública (fica no HTML), sem rate limit; e-mail do FormSubmit segue sendo o registro.

---

## Proteção do estoque Full (ADR-0223) — 2026-12-15

Item Full = `shipping.logistic_type === 'fulfillment'` no GET do item (nada guardado no banco). Edges alteradas:

- **sincronizar-estoque** — não escreve quantidade nem status em item Full (plano ou filho UP); item Full entra em `semPush`.
- **sync-venda** / **reconciliar-faturamento** — `logistica: 'propria' | 'fulfillment' | 'desconhecida'` na baixa; Full não baixa, desconhecida vira obrigação durável retomada por toda org.
- **reconciliar-estoque** (+`transferencias.ts`) / **kit-reposicao** / **encerrar-kit-virtual** — kit com peça Full para inteiro (zero PUT, reserva ou transferência).
- **criar-kit-vinculado** / **publish-familia-ml** / **confirmar-publicacao-ml** — kit vinculado com base Full recusado; conferência fecha item Full como inconclusiva.
- **remover-publicado** — recusa item Full antes de qualquer PUT.

Redeploy: 63 edges (alteradas + importadoras dos `_shared/` tocados); lista em `docs/TASKS.md`.

## Padrões transversais

- **Identidade por organização (ADR-0027, E7):** funções autenticadas resolvem `requireUserOrg(req)`
  → `{userId, orgId, isAdmin}` em vez de só `userId`. O token do canal vem de
  `resolverConexao(admin, orgId, 'mercado_livre')` (`_shared/canais/conexao.ts`) +
  `getValidAccessTokenConexao(conexao)` (`_shared/ml/token.ts`) — **não existe mais**
  `getValidAccessToken(userId)` nem leitura de `ml_credentials` no código (tabela congelada, ver
  [modelo-de-dados.md](modelo-de-dados.md)). Webhooks e jobs sem chamador HTTP (sync/reconciliar)
  resolvem a org via `resolverIdentidade`/`resolverOrgPorUserId` (`_shared/faturamento/io.ts`),
  que buscam em `marketplace_connections`.
- **Modelo de IA por organização (ADR-0074):** as 5 funções que chamam IA-texto —
  `process-familia`, `definir-categoria-familia`, `regenerar-copy-familia`,
  `sugerir-resposta-pergunta`, `publicar-split-ml` (via `titulo-particao.ts`) — resolvem
  `resolverModeloTexto(admin, orgId)` uma vez por request e passam o resultado a
  `gerarCopy`/`desempatarAtributosLLM`/`desempatarCategoriaLLM`/`sugerirResposta`/
  `gerarTituloParticao` (parâmetro `modelo`, default `MODELO_COPY`) em vez de cada uma reler a
  constante de módulo. `sugerir-resposta-pergunta` trocou `requireUser` por `requireUserOrg` só
  para ganhar `orgId` (deixa de ser a única função autenticada sem escopo de org). Modelo de
  imagem (`ai_model_imagem`) gravado mas ainda sem consumidor — nenhuma função lê essa coluna.
- **Idempotência (regra inegociável):** claims atômicos (`UPDATE … WHERE status=…`), upserts,
  reuso de `picture_id`/IDs já gravados, guards de status. Workers podem ser reexecutados pelo
  retry do QStash sem duplicar efeito.
- **Fila serial de publicação:** `garantirFilaSerial(userId)` → `parallelism=1` por usuário (ADR-0034).
- **Dedup de webhook:** `(topic, resource)` único em `ml_webhook_eventos`.
- **Secrets principais:** `SUPABASE_*`, `QSTASH_TOKEN`/`QSTASH_*_SIGNING_KEY`, `ML_CLIENT_ID`/
  `ML_CLIENT_SECRET`/`ML_REDIRECT_URI`, `OPENROUTER_API_KEY` (+`AI_MODEL_*`),
  `UPSTASH_REDIS_REST_URL`/`_TOKEN`, `PUBLIAI_PUBLIC_URL`. Lista em `.env.example`.

---

## Varredura de anúncios órfãos (`varrer-anuncios-orfaos`)

Nasceu do incidente 2026-09-10 (adendo do ADR-0088): um anúncio criado pelo app perdeu o vínculo no
banco e seguiu ativo e vendendo, sem nada no PubliAI que o representasse.

Compara os anúncios `active` e `paused` da conta no ML com os ids que o app conhece e devolve a
diferença. São **7 fontes de id**, não 4: `familias.ml_item_id`,
`anuncios_externos.item_externo_id`, `anuncios_externos_itens.item_externo_id`,
`kits_virtuais.ml_item_id`, mais três acrescentadas no mesmo dia pelo fix de falso positivo —
`variacoes.catalog_listing_id` e `anuncios_externos_itens.catalog_listing_id` (ADR-0021/ADR-0088 F2:
o anúncio de **catálogo** é um item próprio, com MLB próprio, criado pelo ML a partir do anúncio do
app, e herda até o `seller_custom_field`) e `anuncios_externos.ml_item_id_anterior` (ADR-0161: numa
migração de preço por variação parada em `_pending` o item antigo continua **ativo**, e ele é
conhecido). `catalog_product_id` **não** entra: é id de ficha, não de anúncio.

O resultado vem **classificado pelo servidor** em três classes, para a tela não tratar tudo como
fantasma:

| Classe | O que é |
|---|---|
| `perdido_do_app` | tem `seller_custom_field` do app, mas nenhuma linha no banco — o fantasma de verdade |
| `catalogo_sem_vinculo` | anúncio de catálogo do app cujo vínculo não está registrado |
| `externo` | criado fora do PubliAI (painel do ML, outro app) |

Cada órfão também vem com `provavel_remocao_pelo_app` (pausado + `perdido_do_app`): é o resultado
**esperado** de "Remover", que pausa no ML e zera o vínculo de propósito — apresentar isso como
pendência seria cobrar do operador algo que ele mesmo mandou fazer.

> As 3 fontes de catálogo/migração nasceram do falso alarme de **2026-09-10**: na primeira
> varredura, **10 dos 13 "fantasmas" eram anúncios de catálogo saudáveis**. Remover qualquer uma
> delas ressuscita o falso positivo.

- **Só leitura**: nenhuma escrita no ML nem no banco. Encerrar um órfão é decisão do operador.
- **Sob demanda** (botão na tela Publicados) e 1×/dia (ver abaixo): ~1 chamada por 100 anúncios, mais o
  multiget dos desconhecidos.
- **Fail-closed**: erro em qualquer uma das 7 consultas de ids derruba a chamada. Responder com uma
  fonte a menos transformaria anúncios legítimos em falsos órfãos.
- **Truncado**: acima de 1000 anúncios o `offset` do `items/search` para de andar (a saída seria
  `search_type=scan`); a resposta marca `truncado` e a tela avisa que a varredura foi parcial.

**Execução diária (2026-11-16).** Além do botão, roda 1×/dia pelo QStash (`0 11 * * *`, sem body → 1 job
`{orgId}` por org com conexão ML, `deduplicationId` por org+dia). O job varre e, se houver
`perdido_do_app` que não seja "provável Remover", manda **uma** mensagem ao dono do SaaS (bot
`TELEGRAM_BOT_TOKEN` + `TELEGRAM_LEADS_CHAT_ID`) — nunca às orgs. Sem divergência, nada é enviado; a
mesma divergência é avisada todo dia até ser resolvida (sem tabela de "já avisados"). Falha de varredura
ou do Telegram → 500 (retry do QStash). Texto em `varrer-anuncios-orfaos/alerta.ts`.

## Histórico — `reconciliar-faturamento` sem schedule QStash desde a criação (corrigida)

Achado 2026-07-24 (investigando o schedule do reconciliador de convergência do ADR-0088): a
`reconciliar-faturamento` foi criada em 2026-06-22 (ADR-0037) com a intenção explícita de rodar
"QStash schedule 1h" — mas **nenhum schedule apontando pra ela existia de fato** na conta QStash
(confirmado via `GET /v2/schedules`: só `backfill-faturamento`, `monitorar-moderados` e
`notificar-liberacao`). A função exige `verificarAssinatura` (HMAC do QStash) e não tem nenhuma
outra via de disparo (não é JWT/admin, não está no `render.yaml`) — ou seja, a rede de segurança
contra webhooks perdidos de vendas/perguntas/devoluções **nunca rodou automaticamente** desde que
foi construída (~1 mês). `verify_jwt=false` estava correto (ver histórico abaixo) — não era esse o
problema, era a ausência literal do schedule. Corrigido: schedule `0 * * * *` (1h, conforme
ADR-0037) criado em produção (`scd_7HR22qXe5kx4LogfYb2GStCDGcTD`).

## Histórico — `reconciliar-faturamento` estourava 150s em TODA execução + estorno total nunca capturado (corrigida)

Achado 2026-07-31 (Diego reportou devoluções do ML "sempre" divergindo do Dashboard, precisando
de revisão manual recorrente): dois bugs independentes, ambos de dados silenciosamente incompletos
(sem erro visível na UI).

**1) `reconciliar-faturamento` nunca completava desde que o schedule foi criado (24/07).**
Confirmado via `GET /v2/events` do QStash: 94 dos ~747 eventos em `ERROR`, TODOS aos ~150s
(`WORKER_RESOURCE_LIMIT` HTTP 546 ou `IDLE_TIMEOUT` HTTP 504) — ou seja, toda hora, sem exceção,
desde a criação. A função rodava Vendas (o item mais caro, 72h de pedidos com frete+shipment
sequenciais) → Perguntas → Devoluções, para 2 orgs no mesmo loop sequencial: o orçamento de 150s
da edge function estourava antes de alcançar Devoluções (por último) — exatamente o sintoma já
corrigido em `backfill-faturamento` em 26/07 (504/546 "de hora em hora", corrigido reordenando +
paralelizando), mas o fix nunca foi replicado aqui. Resultado: a rede de segurança contra webhooks
perdidos nunca rodava de fato. Fix: duas passadas (devoluções+perguntas de TODAS as orgs antes de
vendas) + lotes de 5 (`chunk`) + guarda de orçamento (120s, retorna 200 com `pulou` em vez de
estourar). Verificado ao vivo: 2 execuções via QStash publish direto, ambas `DELIVERED`/200 em
~65s.

**2) Estorno TOTAL nunca era gravado, em nenhuma execução — não era timing.**
`carregarLiquidoMPDoPedido` (`_shared/faturamento/enriquecimento.ts`) filtrava pagamentos do MP
com `status === 'approved'`, pensado para descartar pagamento recusado (`rejected`) de sobrescrever
dado bom. Mas no estorno TOTAL o Mercado Pago move o `status` do pagamento de `approved` para
`refunded` (só no PARCIAL ele mantém `approved` com `transaction_amount_refunded > 0`) — o filtro
excluía esse pagamento para sempre, em qualquer reconciliação futura. Usado por 3 callers:
`sync-devolucao`, `sync-venda` e `reconciliar-faturamento` — o real-time também nunca capturava.
Provado ao vivo: pedido 2000017347779820 (devolução "Tecido Oxford", R$59,99) tinha
`ml_vendas.estorno = null` mesmo com o claim já `refunded` em `ml_devolucoes`; o pagamento MP
168125592416 tinha `status: "refunded"`. Fix: aceitar `status === 'approved' || status === 'refunded'`.
Teste adicionado em `enriquecimento.test.ts`. Redeploy: `sync-devolucao`, `sync-venda`,
`reconciliar-faturamento`. Verificado ao vivo: `estorno` do pedido virou `59.99` na execução
seguinte do reconciliador.

O Dashboard usa `ml_vendas.estorno > 0` para contar devoluções (não `ml_devolucoes`, que "tem
lacunas de sincronização" por design — comentário em `src/pages/Dashboard.tsx`) — os dois bugs
juntos explicam "2 devoluções · R$48,26" no Dashboard vs 3 devoluções (R$108,25) no painel do ML.

**3) `buscarPagamentosMP` (varredura em lote) tinha o MESMO filtro `status=approved` — na query
de busca do MP, não só no client.** Menu Financeiro (`src/pages/Financeiro.tsx`) lê de
`useResumoVendas`/`ml_vendas` (ADR-0038/0093 — o caminho MP "ao vivo" separado virou código morto),
mesma fonte única do Dashboard: não havia razão pra manter esse filtro restrito a `approved`. Fix:
mesmo padrão de `buscarClaimsSeller` — 2 buscas (`approved` + `refunded`), merge dos resultados.
Fecha a lacuna pra pedidos SEM claim associado (cancelamento com estorno direto no MP, sem
`ml_devolucoes`): confirmado por SQL — 4 pedidos com pagamento `refunded` e `estorno` nulo/zero
sem claim (R$66,12 total: R$24,99+R$13,68+R$12,80+R$14,65).

**Limitação conhecida (não corrigida agora):** esses 4 pedidos são de 30/06–22/07 — mais antigos
que a janela de 72h do `reconciliar-faturamento` e os 7 dias do schedule de
`backfill-faturamento` (`dias:7`), e sem claim então o Passo 1 (devoluções) também não os alcança.
Tentativa de backfill manual com janela ampla (`desde/ate` cobrindo 30/06–23/07) estourou os
mesmos 150s (`backfill-faturamento` não tem a guarda de orçamento que `reconciliar-faturamento`
ganhou nesta correção) — abortado sem insistir, pra não repetir o problema que acabou de ser
corrigido. Esses 4 pedidos específicos ficam órfãos até um backfill manual mais estreito (1 org por
vez, ou `backfill-faturamento` ganhar a mesma guarda de orçamento). Novos casos do mesmo tipo
(estorno sem claim) a partir de agora são cobertos normalmente pelas janelas de rotina, já com o
filtro `refunded` incluído.

## Histórico — divergência de `verify_jwt` no faturamento (corrigida)

Entre 2026-06-26 e 2026-06-28, `ml-webhook`, `sync-venda`, `backfill-faturamento` e
`reconciliar-faturamento` estavam com `verify_jwt=true` no `config.toml` mas são acionadas por
QStash/webhook (sem JWT Supabase) — o gateway rejeitava com 401 antes da função rodar,
derrubando o faturamento em tempo real em cascata. Corrigido pelo
[ADR-0046](../decisions/0046-verify-jwt-false-workers-webhook-faturamento.md)
(`verify_jwt=false` nas quatro, autenticação real continua interna por assinatura/JWT). Confirmado
em produção que segue `false`. Detalhe do incidente em
`obsidian-vault/05-Bugs/Incidentes.md`.

## Histórico — `verify_jwt=false` acidental na `usuarios` (corrigido no mesmo deploy)

2026-07-15, deploy da migration/edge de "menus multicanal": o 1º `supabase functions deploy
usuarios` rodou com `--no-verify-jwt` (flag copiada por hábito de outro deploy da mesma sessão),
sobrescrevendo o `verify_jwt=true` do `config.toml` — a `usuarios` autentica o chamador via
`requireUser` e é admin-only, então isso teria destrancado o endpoint no gateway (a checagem
interna do código continuaria rodando, mas sem a barreira do Supabase antes dela). Pego antes de
qualquer uso real conferindo `config.toml` logo após o deploy; redeploy imediato sem a flag,
confirmado com `curl` sem `Authorization` → `401`. Caso inverso do incidente acima: aqui a flag
foi adicionada onde NÃO deveria. Lição: `verify_jwt` é por função no `config.toml` — nunca reusar
a flag de linha de comando de um deploy anterior sem reconferir a função específica.

## Congelamento do custo na venda (ADR-0109)

`upsertVenda` (`_shared/faturamento/io.ts`), depois de gravar os itens, congela o custo do produto
em `venda_item_custo` — `ignoreDuplicates` (ON CONFLICT DO NOTHING), então o primeiro sync grava e
os seguintes não tocam no valor. Erro ao congelar **lança**: é caminho financeiro, não pode ficar
em silêncio.

O congelamento mora dentro do `upsertVenda`, e não nos callers, porque `ml_vendas_itens` tem um
writer só mas **quatro** chamadores: `sync-venda`, `sync-devolucao`, `backfill-faturamento` (que é
quem *descobre* vendas novas no schedule horário) e `reconciliar-faturamento` (dois call sites).
`opts.custoVigenteResolver` é **obrigatório** — quem esquecer não compila (`deno check` do CI).

O resolver sai de `carregarCatalogo`, que passou a ler `custo, atualizado_em` de `variacoes` e
monta os mapas de `_shared/faturamento/custo-vigente.ts` — espelho servidor de `src/lib/custos.ts`
(cadeia variação → anúncio → GTIN → código, tie-break na linha mais recente, ADR-0108). As duas
cópias são amarradas por `tests/lib/paridade-custo-fe-be.test.ts`.

**Redeploy ao mexer em `io.ts`/`custo-vigente.ts`** — as 7 functions que importam **este arquivo**
(não só as 4 que chamam `upsertVenda`): `sync-venda`, `sync-devolucao`, `backfill-faturamento`,
`reconciliar-faturamento`, `ml-webhook`, `sync-pergunta`, `sync-mensagem`. `responder-mensagem` e
`responder-pergunta` importam **outros** módulos da pasta (`mensagens-io.ts`, `perguntas-io.ts`) —
mexeu neles, redeploy dessas duas também. `usuarios` não importa nada de `_shared/faturamento/`.

## Anúncio de catálogo no catálogo do faturamento (ADR-0021)

Vincular um produto ao catálogo do ML cria um anúncio **separado**, com MLB próprio
(`variacoes.catalog_listing_id`), que não é o `familias.ml_item_id`. A venda dele chega com
`item.id` = MLB de catálogo e sem `variation_id`.

`carregarCatalogo` registra esse MLB em `idsPubliai`/`codPorItem`/`eanPorItem` (`set` direto: o
vínculo é 1:1 com a variação, sem a ambiguidade de "primeira variação da família" que obriga o
guard nas chaves da família). Antes, a venda de catálogo era reconhecida só pelo **fallback de
GTIN** (`venda.ts` §2): produto sem EAN cadastrado ficava sem código — e sem código não há baixa de
estoque. Hoje nenhum SKU vinculado está sem GTIN (288 na Avil, 4 na DSA, conferido em 2026-08-11),
então a mudança é robustez, não correção de dado existente.

Não afeta `is_publiai` no caso comum: o fallback de GTIN já promovia. Só passa a promover o caso
sem EAN, e corretamente — o anúncio de catálogo é nosso, criado pelo `vincular-catalogo`.

Vale só para syncs **futuros**: linhas de `ml_vendas` já gravadas mantêm o código persistido até
serem re-sincronizadas.

### Caminho User Products (2026-09-10)

Em família **User Products** o listing de catálogo NÃO fica em `variacoes.catalog_listing_id`:
`vincular-catalogo/vinculacao.ts` roteia para `vincularItensCatalogoUP`, que persiste só em
`anuncios_externos_itens.catalog_listing_id`. O bloco acima, que lê `variacoes`, portanto não
alcançava o filho UP — a venda no anúncio de catálogo dele caía fora de `idsPubliai`
(`is_publiai = false`), sem código e sem custo congelado, e ainda dispararia o alerta de "venda de
SKU fora do catálogo".

`carregarCatalogo` passou a selecionar `catalog_listing_id` dos itens filhos e `fundirItensUP`
registra esse MLB em `idsPubliai`/`codPorItem`/`eanPorItem`. O `add`/`set` do listing fica **antes**
do guard de GTIN: filho sem GTIN é justamente quem o fallback de `venda.ts` §2 não alcança.

Impacto medido em 2026-09-10 (org Avil): 2 dos 156 filhos UP têm `catalog_listing_id`
(`MLB5179297735`, `MLB5179285193`), ambos `vinculado`, com **zero vendas históricas**. A org DSA não
tem filhos UP. Correção de robustez, não de dado existente — antes, o reconhecimento dependia do
fallback de GTIN, que faz um GET best-effort no ML e devolve mapa vazio quando a chamada falha
(`_shared/ml/vendas.ts`).

## Histórico — filho User Products herdava código/EAN de outra cor (corrigida)

`fundirItensUP` (`_shared/faturamento/catalogo-up.ts`) não sobrescrevia uma entrada já existente em
`codPorItem`/`eanPorItem`. Quando o `item_externo_id` do filho UP é **também** o
`familias.ml_item_id` (a cor 1 de uma família migrada para o modelo User Products, ADR-0088 — 8 dos
53 filhos em produção), `carregarCatalogo` já havia semeado a chave: com a **primeira variação da
família em ordem arbitrária** (`io.ts:96-98`) ou com `familias.codigo_pai` (`io.ts:103`, que é o
agrupador e não o produto vendido). Resultado: a venda gravava código/EAN de outra cor — 4 vendas
com código errado, 3 delas também com EAN errado. Exemplo: `MLB4959919693` (Amarelo Canário,
sku `26705421`) gravava o código `18760903`, que é do Vermelho.

Corrigido invertendo a regra: o par `item_externo_id → sku` é 1:1 exato (ADR-0088 "Ancoragem") e
**sobrescreve** qualquer valor derivado da família. Anúncio com variações reais não é afetado — a
venda traz `variation_id` e o resolver acha por `codPorVar` antes de consultar o mapa por item.
`infoPorGtin` segue first-wins: a chave é o próprio GTIN, então uma entrada existente já é do mesmo
produto.

**Custo e markup não foram afetados:** `venda_item_custo` (ADR-0109) é chaveado por
`(venda_id, ml_item_id, variation_id)`, não por código, e é insert-once — verificado em produção,
o custo congelado das 15 vendas de filho UP já estava correto (cores da mesma família compartilham
custo). O erro era só de rastreabilidade.

Redeploy: `sync-venda` (v61), `reconciliar-faturamento` (v61), `backfill-faturamento` (v64),
`sync-devolucao` (v41) — todas importam `carregarCatalogo`.

**Como as 4 linhas históricas foram corrigidas (e o tropeço no caminho):** o `backfill-faturamento`
exige JWT de sessão, indisponível na sessão do agente, então as linhas foram atualizadas por
`UPDATE` derivado de `anuncios_externos_itens.sku` — a mesma fonte que o código deployado usa. A
query de apoio, porém, escolhia a variação com `order by atualizado_em desc limit 1`, e o código
`26705421` existe em **duas famílias** com GTINs diferentes (`4753000051` e `4753000053`) e
`atualizado_em` **idêntico** — o desempate caiu na família errada e gravou o GTIN errado em 3 das 4
linhas. O sync seguinte (14:01) regravou o valor correto sozinho, justamente por causa do fix acima.
Conferido depois com a chave certa (variação da **família do anúncio vendido**): 0 código errado,
0 EAN errado, 0 divergência em `venda_item_custo`.

Lição para quem for repetir: código de variação **não** é chave única entre famílias (ADR-0108).
Desempatar por `atualizado_em` não funciona quando o re-ingest grava o mesmo instante nas duplicatas
— resolva sempre pela família do anúncio vendido. Detalhe em `obsidian-vault/09-Logs/Changelog.md`
(2026-08-11) e em `obsidian-vault/05-Bugs/Problemas Resolvidos.md`.

## Histórico — catálogo truncado em 1000 linhas quebrava casamento por GTIN (corrigida)

`carregarCatalogo` (`_shared/faturamento/io.ts`) lia `variacoes`/`familias` sem paginação
(`.range()`). Contas com mais de ~1000 variações (teto padrão do PostgREST sem `ORDER BY`) perdiam
produtos silenciosamente do mapa `infoPorGtin` — o casamento "venda de catálogo → PubliAI por GTIN"
(ADR-0037) nunca encontrava esses produtos, mesmo cadastrados há semanas. Sintoma: vendas de
catálogo ficavam permanentemente em "Fora do PubliAI" sem código/EAN (tela Publicados → Detalhe de
vendas). Não era timing nem deploy desatualizado — era truncamento silencioso da query, presente
desde a implementação original do casamento por GTIN (10 dias antes de ser percebido). Corrigido com
`paginarTudo` (mesma técnica de `buscarTodasPaginas` do frontend, `src/lib/paginacao-supabase.ts`)
em `carregarCatalogo`. Redeploy: `sync-venda`, `backfill-faturamento`, `reconciliar-faturamento`,
`ml-webhook`. Backfill reprocessou o histórico e reclassificou os itens afetados. Detalhe em
`obsidian-vault/09-Logs/Changelog.md` (2026-07-03).

## Envio mais caro que a venda (`cost_exceeded`) — 2026-11-11

Envio com `substatus: cost_exceeded` (o ML cancela a etiqueta; `/shipments/{id}/costs` segue devolvendo a cotação, o
vendedor não paga) grava `frete_vendedor = 0` via `freteEfetivo` (`_shared/faturamento/venda.ts`), aplicado em
`upsertVenda` — vale para `sync-venda`, `sync-devolucao`, `reconciliar-faturamento` e `backfill-faturamento`
(redeploy das quatro). `sync-venda` ainda avisa a categoria `financeiro` ("Envio mais caro que a venda"), uma vez por
pedido (dedup `ml_notificacoes_enviadas`, entidade `envio_caro`). Sem migration.

### Correção do operador na galeria (ADR-0215 fatia 2, 2026-12-05)

`galeria-gerar` aceita `correcao` (até 300 caracteres; inválida, sem `correcao_de` UUID, ou com mais de 1 cor ou
posição → 400 `correcao_invalida`) e `correcao_de` (id em `galeria_imagens` da imagem de origem: mesma org e anúncio,
`origem = gerador`, mesma cor e posição, fora de geração; `falhou` só com o mesmo texto; senão 409 `origem_invalida`,
antes de qualquer GET no ML). A correção vai no JSON `p_pedido.correcao` de `galeria_reservar_pedido` (mesma
assinatura), é gravada em `galeria_imagens.correcao_operador` e prende o pedido: mesmo `pedido_id` com outro texto →
409 `pedido_diferente` (na edge e sob o lock da RPC). `galeria-worker` anexa `INSTRUCAO_SUGESTAO` e
`DATA.sugestao_operador` ao prompt do plano (`_shared/galeria/prompt.ts`, `comSugestao`), inclusive na regeração por
texto divergente; a conferência de texto não recebe a correção; o texto nunca vai a log. `galeria-imagens` (`listar`)
devolve `correcao` e `pedido_id` por imagem (v8, 2026-12-05: a tela encerra o pedido incerto guardado na aba quando a
reserva aparece no `listar`).

### Correção do operador nos kits (ADR-0215, 2026-12-05)

`gerar-foto-kit`, `gerar-capa-kit-virtual` e `gerar-capa-kit-unidades` aceitam `correcao` (texto, até 300 caracteres;
inválido → 400 `correcao_invalida`) e `correcao_de` (id da imagem de origem: mesma org e kit, `gerada` ou `recusada`
com prévia; senão 409 `origem_invalida`). O texto vai ao gerador em `DATA.sugestao_operador` (não em `DATA.corrigir`)
e é gravado em `kit_variacao_imagens.correcao_operador`; mesmo `request_id` com texto diferente → 409
`pedido_diferente`. As capas reservam por `kit_capa_virtual_reservar_v2` / `kit_capa_unidades_reservar_v2` (as v1
foram removidas). Resposta 200 traz `correcao`.
