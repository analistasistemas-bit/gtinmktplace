# ADR-0170 — Central de Promoções do ML: leitura com líquido projetado

**Status:** Aceito
**Data:** 2026-09-24
**Relacionado:** [ADR-0017](0017-selo-de-desconto-via-api-de-promocoes.md) (403 histórico na API),
[ADR-0162](0162-desconto-visual-descartado.md) (desconto visual descartado),
[ADR-0020](0020-estrategia-de-preco-liquido-minimo.md) (piso e semáforo),
[ADR-0055](0055-imposto-por-origem-nacional-importado.md) (imposto por origem),
[ADR-0065](0065-reancora-preco-piso-lider.md) (pior caso família-level),
[ADR-0094](0094-estoque-unico-cadastro-manual.md) (módulo por org),
[ADR-0108](0108-custo-duplicado-vence-o-mais-recente.md) (mapa de custo),
[ADR-0121](0121-cancelamento-tratado-tambem-pela-reconciliacao.md) (avalanche de alerta),
[ADR-0169](0169-monitor-de-frete.md) (padrão de alerta com switch)
**Spec:** `docs/superpowers/specs/2026-09-24-central-de-promocoes-design.md`

## Contexto

O ML convida os anúncios da conta para promoções (10.10, SMART, Relâmpago...) com preço já descontado.
A adesão acontece no Seller Center olhando só preço: nem o ML nem o Mercado Turbo mostram quanto sobra.
Dá para entrar em campanha no prejuízo sem perceber — e em `SMART` o ML inscreve anúncios sozinho.
O spike de 2026-09-21 (fora do repo, `docs/Roadmap/SPIKE-I1-CENTRAL-PROMOCOES.md` local) provou que o
403 do ADR-0017 caiu: `/seller-promotions/*` responde 200 nas contas Avil e DSA (12 promoções, 504
convidados na 10.10, `meli_percentage` por item). Iniciativa I1 do roadmap de melhorias, desenhada com
o Diego em 2026-09-24.

## Decisão

1. **Só leitura no MVP.** Nenhuma escrita no ML: o app diz o que aceitar e o botão "Abrir no ML"
   leva ao Seller Center. Aderir pelo app (com confirmação humana) é V2.
2. **Sync agendado + sob demanda, em duas etapas**, num worker novo `sincronizar-promocoes`. QStash a cada
   6 h faz fan-out de uma mensagem por org com o módulo. A **etapa de lista** (por org, segundos, com trava)
   lista as promoções, encerra as que sumiram da lista do ML, avisa e **reserva + enfileira uma leitura por
   promoção**. A **etapa de leitura** (por promoção) projeta os anúncios em lotes e, se o orçamento de tempo
   da execução acabar, re-enfileira a si mesma com o cursor — uma campanha grande nunca trava as outras nem
   a org. O botão "Atualizar agora" roda a etapa de lista como usuário logado (só a própria org), no padrão
   de dupla autenticação do `monitorar-moderados`. A tela lê só do banco (`ml_promocoes`,
   `ml_promocao_itens`) e mostra "atualizado há X".
3. **O líquido projetado é calculado no backend, no sync, e gravado.** Uma única conta —
   `liquidoClassico` com comissão de `listing_prices` e frete de `shipping_options/free` **no preço
   promocional**, alíquota por origem — serve à tela e aos alertas; a tela só aplica `calcularSemaforo`
   e `calcularMarkup` (puros) sobre os números gravados. Custo, piso, origem e dimensões vêm de
   `variacoes` por um resolvedor próprio (`_shared/promocoes/cadastro.ts`) com a mesma cadeia do custo
   vigente do financeiro (variação → anúncio → GTIN → código; linha com custo vence
   linha sem custo, depois a mais recente, ADR-0108), com o vínculo de item filho de User Products por
   `anuncios_externos_itens` na frente (família dissolvida não tem SKU, ADR-0105) e "anúncio" valendo só
   para anúncio de cor única (emenda 2026-11-03: linhas do mesmo código no mesmo anúncio — planilha
   reenviada em vários lotes — contam como uma cor só, pela mesma régua). O mapa do financeiro não é tocado. Custo e piso são os **atuais**; mudança
   no cadastro aparece no próximo sync. Comissão ou frete que o ML não informou (proveniência
   `estimated`) deixam a cor **sem líquido** — nunca viram zero. A origem vem de `familias.origem`
   (obrigatória desde o ingest, ADR-0107).
4. **Granularidade por cor, exibição por anúncio.** A promoção dá um preço por anúncio; o líquido é
   projetado por variação. A linha do anúncio mostra a **pior cor** (regra do ADR-0065); expandir mostra
   cada uma. Em User Products cada cor já é um item.
5. **Anúncio ou cor sem custo no PubliAI aparece (⚪), sem semáforo.** A campanha fica completa como no
   Seller Center.
6. **Preço avaliado:** anúncio **participando** → o `price` que está no ar; **convidado** →
   `suggested_discounted_price` em campanha com faixa, `price` nas demais. Para convidado em campanha com
   faixa, "até quanto descer" = menor preço da faixa com líquido ≥ piso, pelo gross-up já existente
   (`_shared/preco/sugerir.ts`) refeito com a tarifa de cada candidato até parar de descer, recortado a
   `[min, max]`.
7. **"ML banca" nunca entra no líquido por suposição.** A fórmula do subsídio (`meli_percentage`) só
   entra no cálculo depois de conferida contra uma venda real de item em promoção co-participada
   (`ml_vendas`). Até lá o líquido é o conservador (sem subsídio) e a tela diz "ML banca X% — não
   incluído no líquido". Subestimar é aceitável; superestimar lucro não é.
8. **Módulo `promocoes` por org** (`organizations.modulos_habilitados`), nasce desligado; o worker
   recusa org sem o módulo (403) — esconder o menu não é a fronteira de segurança.
9. **Dois alertas, com switch por org** `configuracoes.alertas_promocoes_ativo` (default `false`),
   destinatários = assinantes de `financeiro` via `notificarCategoria` (sem categoria nova):
   (a) **participando no prejuízo** (item `started` ou `pending` com pior cor 🔴); (b) **prazo de adesão ≤ 48 h**
   com convidados 🟢 (`candidate` = convidado; `started` e `pending` = participando). Os alertas leem o banco (última leitura concluída) na etapa de lista. Dedup por
   `reservarNotificacao` (chave por promoção+item e por promoção). No máximo **uma mensagem agregada por
   org por sync** — o primeiro sync não vira avalanche (ADR-0121).
10. **Cupom do vendedor** aparece como card informativo, sem líquido nem semáforo (depende do carrinho).

## Alternativas descartadas

- **Buscar ao vivo ao abrir a tela:** 504 convidados × tarifa + frete por preço → tela lenta e rate
  limit do ML a cada abertura; sem base para alertas.
- **Calcular o líquido no frontend:** duas implementações (tela e alerta) do mesmo número, com risco de
  divergirem; o backend já tem a conta e o gross-up.
- **Esconder anúncios sem custo:** a contagem não bate com o Seller Center e o operador perde a visão
  da campanha.
- **Semáforo por média ponderada das cores:** esconde a cor que dá prejuízo.
- **"Margem %" / "lucro":** termos novos com fórmula diferente do resto do app; ficou Líquido + Markup.
- **Categoria de notificação própria:** exigiria migration nos CHECKs e nas duas listas espelhadas;
  reusa `financeiro` como o ADR-0169.

## Consequências

- Três tabelas novas (`ml_promocoes`, `ml_promocao_itens`, `ml_promocoes_sync`) com RLS `org_id = current_org_id()` (select) e escrita só via service role.
- Chamadas ao ML por sync crescem com o nº de convidados (listing_prices e frete por preço, e o ponto
  fixo do "até quanto") — cache Redis separado para comissão e frete, lotes de 20 itens e concorrência
  limitada; o volume real da 10.10 (504) é medido antes do deploy.
- Duas colunas de controle: `ml_promocoes.rodada_em_curso` (reserva da leitura, 30 min; toda escrita da leitura confere a posse) e
  `ml_promocoes_sync.estado='sincronizando'` (trava da lista, 5 min). `candidate` = convidado; `started` e
  `pending` = participando; outro status do ML não é presumido.
- A elegibilidade é por conta: lista vazia, conexão sem scope `offers` ou 403 são **estados** exibidos
  com explicação, nunca erro.
- `promocoes` entra em `MENU_KEYS` (front e o espelho da edge `usuarios`), em `MODULOS` e no `MODULOS_VALIDOS` da edge `usuarios`; a migration faz o backfill de `profiles.allowed_menus` como no Pulse.
- Deploy: `supabase db push` → deploy de `sincronizar-promocoes` (+ `usuarios`) → schedule QStash →
  merge do front.

## Adendo 2026-09-28 — kit calculado como unidade (incidente MLB7665740658)

Par de catálogo do "Kit 2x Shampoo Johnson's 750ml": `SALE_FORMAT=Kit`, `UNITS_PER_PACK=2`, GTIN da
unidade (ADR-0151) e SKU do kit próprio (`00000012`). O resolvedor tenta GTIN antes do SKU, casou a base
(custo R$ 29,90, piso R$ 39,99) e pintou 🟢 com "até quanto" R$ 59,10 — venda com prejuízo de ~R$ 25.

- **Pacote:** `ItemML.unidades` = `UNITS_PER_PACK`; `CadastroVariacao.kit` = `familias.kit_multiplicador`
  (senão 1). Kit próprio já nasce multiplicado — nunca multiplica de novo. Unidade avulsa num anúncio de N:
  custo, piso, peso e altura ×N; largura/comprimento da base (ADR-0151 D-4). `UNITS_PER_PACK` ausente = vale
  o cadastro.
- **⚪ sem chute** (`resolverPack`): `kit_divergente` (anúncio de N, cadastro de K≠N), `kit_sem_dimensao`
  (kit sem as 4 medidas não cota frete padrão), `kit_ambiguo` (GTIN e SKU casam cadastros cujo custo/medidas
  no pacote não batem). Empate vai para o cadastro que já é daquele pacote (piso próprio). Fora de pacote a
  cadeia de resolução não muda (ADR-0108).
- **Revisão Codex (gpt-6-sol):** sem `UNITS_PER_PACK`, o SKU de kit próprio define o pacote;
  `SALE_FORMAT=Kit` sem quantidade e sem cadastro de kit → ⚪; origem fiscal entra na comparação; um lado
  inválido não bloqueia o kit próprio completo do outro lado; `UNITS_PER_PACK` lido por variação. Uma cor
  `kit_*` trava a linha inteira em ⚪ (`semaforoDaLinha`) — na Central e na validação de Operações (ADR-0174),
  para o verde de outra cor não levar o kit à adesão.
- **Rodada 3 (pedido do Diego):** com pacote, o GTIN também é conferido mesmo quando o vínculo direto
  (item/variação) já resolve o kit. Consequência aceita: custo ou medida da base reajustados sem refletir
  no kit (ADR-0151 não propaga) deixam o kit ⚪ `kit_ambiguo` até o cadastro ser alinhado.
- **Semáforo** (aqui e em `src/lib/semaforo.ts`, ADR-0020): `líquido < custo` → 🔴 antes de olhar o piso.
- **"Até quanto descer"** mira `max(piso, custo)`.

- **Emenda 2026-10-04 — teto por contagem na leitura (ADR-0173 §4).** A leitura da "11.11 da Black" na Avil
  (475 anúncios, todos convidados, logo com o "até quanto" calculado em cada um) caiu com
  `546 CPU Time exceeded` ~89 s depois de começar, sempre depois de gravar 220 anúncios. Isso aconteceu
  duas vezes, e as duas mensagens foram para a DLQ. O retry repetia a mensagem com `cursor: null` e nunca
  avançava. A parada da cadeia passou a ser `maxItens` (100 por mensagem); os 90 s de relógio ficam só de reserva.
- **Emenda 2026-10-04 — uma oferta por anúncio.** Na Relâmpago o ML lista o mesmo anúncio duas vezes: uma
  oferta genérica com estoque e outra por horário. A leitura grava uma só: a oferta em que já participa;
  entre iguais, a de menor preço avaliado. O estoque vem da outra oferta quando falta.
- **Emenda 2026-10-20 — preço promocional em Publicados.** A coluna "Preço atual" mostrava o `price`
  do `GET /items` (preço cheio) mesmo com o anúncio em promoção. `status-publicados` passou a ler
  `GET /items/{id}/sale_price` de **todo** anúncio ML não-kit (pool 10, timeout 5 s, em paralelo ao
  lote): `amount` vira o preço atual e `regular_amount` > `amount` marca a promoção (preço "de"
  riscado + badge "Em promoção"). A margem/análise da linha passa a usar o promocional; "Criar kit"
  parte do preço "de". As tabelas desta Central **não** são fonte do preço: um item pode ter duas
  promoções `started` ao mesmo tempo (Hairfly: DEAL R$ 21 e SMART R$ 19; o ML aplica R$ 19), e org
  sem o módulo nunca seria coberta. Custo medido no spike 052: ~250 ms por item → ~3–4 s a mais na
  1ª carga da Avil (aceito pelo Diego; a tela mostra a logo pulsando até o status chegar).

## Emenda 2026-11-03 — sync agendado 1×/dia (custo do Redis)

A fatura Upstash de outubro (US$ 4,63 de Redis Pay as You Go) veio quase inteira deste worker. Medido em
02–03/11: o contador de `GET` do Redis só sobe nas rodadas do `sincronizar-promocoes`; a de 00:10 UTC fez
**13.491 `GET` em ~7 min** (599 `SET`) para 1.846 pares item×promoção ativos em 5 orgs, ~7 `GET` por par
(comissão + frete do cache `promo:` a cada preço testado por `ateQuantoDescer`). O total diário, lido no
contador do Upstash (zera 00:00 UTC), ficou em ~90 mil `GET`/dia de 29/10 a 02/11 (≈ US$ 5,50/mês); as 4
rodadas do dia têm tamanhos diferentes, a das 00:10 é das menores.

**Decisão (Diego):** o schedule `scd_5FKHhPTKCNtqp31W8nruJdVCLCRm` passa de `10 */6 * * *` para
**`10 9 * * *`** (06:10 BRT), mantendo body, retries e o minuto fora da virada da hora (ADR-0171). Economia
esperada ~75%. Convite novo pode levar até 1 dia para aparecer sozinho; "Atualizar agora" segue cobrindo o
caso urgente (ex.: Relâmpago de prazo curto). Texto da tela vazia ajustado.

**TTL do cache `promo:` mantido em 8 h** (`_shared/promocoes/deps.ts`; o comentário "> período do schedule
(6 h)" ficou desatualizado e não foi editado para não desalinhar o hash implantado de `_shared/`; idem o cabeçalho "schedule 6/6 h"
de `sincronizar-promocoes/index.ts`). O Redis
cobra por comando e `emCache` faz o `GET` com hit ou miss, então subir o TTL não reduz os `GET`, que
são ~95% dos comandos (evitaria só parte dos `SET`) e deixaria
comissão/frete até 1 dia velhos no /ads Campanhas e nas operações em massa. Consequência: cada rodada diária
acha o cache frio (~1–1,5 mil chamadas ao ML por rodada, menos que as ~2,4 mil/dia de antes no total).

**Descartado — pular pares sem mudança** (preço/custo/status iguais reaproveitam o resultado gravado): cortaria
~80–95%, mas mudança de tarifa do ML (comissão, faixa de frete) não seria vista enquanto nada do nosso lado
mudasse — semáforo verde em item que já dá prejuízo. Código + ADR para economizar ~US$ 1/mês a mais.

## Emenda 2026-11-12 — card separa convidados de participando

O card da Black Friday mostrava "123 vale a pena" (convidados + participando somados) e o detalhe abria com 72 (aba
Convidados). `contar` passa a gravar `convidados_semaforo` (semáforo só dos convidados); o card desenha a barra com
esse recorte e uma linha "Participando: N vale a pena · …" calculada por diferença (total − convidados). Contagem
gravada antes da emenda não tem o campo e mantém o visual antigo até o próximo sync.

## Emenda 2026-11-22 — descoberta pela visão por anúncio

**Motivo.** A lista da conta (`GET /seller-promotions/users/{id}`) omite campanhas SMART com convite aberto; elas
só aparecem na visão por anúncio (`GET /seller-promotions/items/{itemId}`). Medido em 22/11: `P-MLB18211016`
("Novembro Feminino") e `P-MLB18209030`, 15 convites em 175 anúncios, todos fora da Central. Convite com aporte do
ML ficava invisível.

**Desenho.** Nova etapa `descoberta`, encadeada pelo QStash depois da `lista` (enfileirada mesmo com a lista
vazia). Faz o scan dos anúncios ativos (`/users/{id}/items/search?search_type=scan`), uma página de 100 por
mensagem, lê a visão por anúncio (6 em paralelo) e junta as promoções com `id` que não são cupom, em
`candidate`/`pending`/`started` e ausentes da lista. No fim lê os metadados
(`/seller-promotions/promotions/{id}`), grava em `ml_promocoes` com o marcador `bruto.descoberta = 'item'` (sem
migration) e entrega à leitura de itens existente, sem mudança. Posse: a mensagem carrega a rodada da lista; rodada
diferente de `ml_promocoes_sync.iniciado_em` → obsoleta, sem escrita. O `encerrarAusentes` da lista poupa as
marcadas; se a promoção voltar à lista, o upsert da lista tira o marcador e ela volta a ser gerida por ela. A
descoberta só encerra (`finished`) as marcadas que sumiram quando a cadeia inteira rodou sem nenhuma falha: com
falha, dado velho é melhor que esconder convite válido.

**Custo.** 1 `GET` por anúncio ativo por dia (schedule diário), sem Redis; ~1 mensagem QStash por 100 anúncios.

**Descartado — varrer só os anúncios já em promoção.** Perderia convites de quem está fora de todas as campanhas,
justamente o caso a descobrir.

## Emenda 2026-12-29 — leituras em fila única (CPU 546)

**Motivo.** Numa org com ~22 mil variações, uma campanha de ~670 anúncios falhou em três rodadas seguidas (28 e 29/12)
com `CPU Time exceeded`. As leituras saíam todas juntas; as simultâneas caem no mesmo isolate e somam nos mesmos 2 s de
CPU, e cada uma carrega o cadastro inteiro da org. O teto de 100 anúncios por mensagem (emenda 2026-10-04) não protege
contra isso. Depois da 2ª queda a mensagem ia para a DLQ e a tela seguia em "Lendo anúncios…" até a reserva vencer (30 min).

**Decisão.**
1. As leituras passam por um `flowControl` único (`sincronizar-promocoes`, `parallelism: 1`), todas as orgs. Por
   org não basta: no agendamento, orgs diferentes também dividiram o isolate e caíram juntas. A descoberta fica fora: o `scroll_id` do ML vence em 5 min
   e ela não carrega o cadastro.
2. `maxItens` 100 → 60 e `retries` 1 → 2 (a escrita é idempotente e o cursor não anda sem gravar).
3. `failureCallback` na leitura: esgotadas as tentativas, o QStash avisa o próprio worker, que grava o erro e solta a
   reserva, só se a rodada ainda for a mesma. Org que perdeu a conexão no meio também solta a reserva. O card não mostra o erro da rodada anterior enquanto lê de novo.

**Consequência.** A rodada demora mais: as 94 mensagens de 29/12 somaram ~15 min de execução (com disputa entre elas).
Limite conhecido: se a rodada se aproximar dos 30 min da reserva, dividir a chave da fila por org.

**Adiado — carregar só o cadastro dos anúncios do lote.** Reduziria a CPU por mensagem, mas muda a resolução do custo
(GTIN, código, kits). Só se a fila não bastar.

**Medido em produção (29/12, 11:58–12:15 BRT, v67).** Campanha de 615 anúncios lida inteira, nenhuma reserva presa. 109
mensagens em ~17 min: 108 com 200 e uma com 546, recuperada pelo retry. A CPU também soma entre mensagens em sequência no
mesmo isolate, então a fila reduz a queda mas não a elimina; quem fecha a conta é o retry em isolate novo. Se as quedas
voltarem a esgotar as tentativas, ou a rodada se aproximar de 30 min, o próximo passo é o cadastro só do lote.

## Emenda 2026-12-29 (2) — aba "Por produto"

**Motivo.** Faltava responder, pelo menu Promoções, em quais campanhas um produto está e para quais foi convidado.

**Decisão.**
1. Aba `?aba=produto&q=`, agrupada por produto PAI, com os grupos Participando e Convidado. Lê só o que o sync gravou.
2. A aba não abre a confirmação de operação: Aderir e Sair levam ao detalhe da campanha, filtrado pelo MLB. É o detalhe
   que cancela o envio se os dados mudarem com a confirmação aberta.
3. Convite da Relâmpago para outro horário aparece sem preço nem lucro: a projeção gravada é da oferta atual.

4. O ML mantém convite de anúncio pausado. A aba oculta o convite de anúncio inativo (status da coleta diária,
   `ml_trafego_item`, a mesma fonte das Sugestões) e diz quantos ocultou; participação de inativo fica, com selo, para
   poder sair.
5. Preço e lucro abrem o mesmo cálculo por cor do detalhe da campanha.

**Descartado.** Convites na busca de "Em promoção" (agrupada por campanha, espalharia o produto) e consulta ao vivo ao ML.

## Emenda 2026-12-29 (3) — detalhe da campanha sem convite de anúncio inativo

**Contexto.** O ML mantém o convite de anúncio pausado, e o detalhe da campanha o listava como adesão possível.

**Decisão.**

1. O detalhe usa a mesma regra da aba "Por produto" (`anuncioInativo`, status diário de `ml_trafego_item`): o convite de
   anúncio inativo sai da lista, e um aviso diz quantos foram ocultados.
2. O corte é na entrada dos dados da tela (`semConvitesInativos`), antes de contagem, seleção, simulação e confirmação:
   convite oculto não é selecionável nem enviado.
3. Participante inativo fica, com selo, para poder sair. Se ele tem convite da Relâmpago para outro horário, só o convite some.
4. A lista espera o status. Se a leitura falha, a tela mostra tudo e avisa: não saber não vira inativo.

**Limite aceito.** O status é diário: anúncio reativado durante o dia volta a mostrar o convite só depois da próxima coleta.
Os totais dos cards da lista de campanhas vêm do sync e ainda contam esses convites.

## Emenda 2026-12-30 — parte do ML medida e filtros na aba "Por produto"

**Contexto.** A decisão 7 deixou "ML banca" fora do líquido até haver conferência com venda real. A conferência foi feita.

**Medição** (só leitura; vendas pagas com preço igual ao de campanha co-participada).

- `meli_percentage` incide sobre o preço cheio: somado a `seller_percentage`, dá o desconto total.
- A parte do ML chega como comissão menor. Em 296 vendas, 49% tiveram a redução exata do percentual gravado hoje, 22% outra
  redução e 29% nenhuma. Nos últimos 7 dias (56 vendas): 52% exata, 41% menor, 4% maior, 4% nenhuma.
- O ML muda o percentual no meio da campanha com o mesmo preço. Só guardamos o atual, então não dá para separar "fórmula
  errada" de "percentual mudou".
- Limites: preço igual não prova de qual campanha veio a venda (77% das vendas sem redução eram de anúncio também em DEAL no
  mesmo preço), e 15% das vendas só em DEAL também tiveram alguma redução.

**Decisão.**

1. **A decisão 7 segue valendo:** líquido, semáforo, filtros, alertas, sugestões e operações em massa não somam a parte do ML.
2. O painel do cálculo mostra, abaixo do lucro garantido, o lucro estimado com a parte do ML, a conta e o aviso de que o
   percentual pode mudar. Se só ela cobre o mínimo ou o prejuízo, o painel diz. Vale na aba e no detalhe da campanha.
3. A aba agrupa por campanha dentro de Participando e Convidado; cada variação traz foto ampliável, SKU, MLB e atalho do
   anúncio. A foto é a do anúncio: MLB com várias cores tem uma só.
4. Filtros Resultado e Situação, na URL e com contagem por linha. Com filtro ativo a busca é dispensada e a aba lista a loja
   toda. Convite de outro horário da Relâmpago conta como sem cálculo.
5. Participando traz o pior resultado primeiro; Convidado, o melhor.
   Em anúncio com várias cores, o lucro da linha é o menor entre as cores da pior situação.

**Descartado.** Somar a parte do ML no lucro em destaque: superestimaria em parte das vendas. Agrupar por variação: num produto
com muitas cores na mesma campanha, repetiria a campanha em cada uma.

**Depois.** Histórico do percentual a cada leitura, para conciliar por venda; filtro de prazo em 48 h; aviso do mesmo anúncio em
duas campanhas pelo mesmo preço.

## Emenda 2026-12-30 (2) — busca por MLBU e motivo da linha sem cálculo

O operador copia do Mercado Livre o código MLBU (User Product), que a busca não conhecia. O vínculo local
(`anuncios_externos_itens`) cobre menos da metade dos anúncios em promoção, então o código passa a ser gravado na leitura:
`ml_promocao_itens.user_product_ids` (lista: anúncio com variações tem um por variação). A busca das promoções acha por MLBU e
aceita o código como o ML mostra (`#123`, `MLB-123`). Linha lida antes desta emenda só é achada por MLBU depois da próxima
sincronização.

Na aba "Por produto", linha sem lucro mostra o motivo por escrito ("sem cálculo: kit a conferir"), não só o ícone ⚪. O kit em
Pack passou a ser calculado (ADR-0151, emenda 2026-12-30).
