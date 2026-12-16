# ADR-0223 — Proteção do estoque Mercado Envios Full

**Status:** Aceito (no ar em 2026-12-15, main `475792903`; aceite real pendente)
**Data:** 2026-12-15
**Decisor:** Diego (consultor: Codex gpt-6.2-sol; desempate: Grok 4.7 xhigh)
**Relacionado:** [ADR-0094](0094-estoque-unico-cadastro-manual.md) (estoque único, push absoluto),
[ADR-0060](0060-pausar-reativar-anuncio-ml.md) (pausar/reativar manual), [ADR-0111](0111-reativacao-automatica-ao-repor-estoque.md)
(reativação automática), [ADR-0121](0121-cancelamento-tratado-tambem-pela-reconciliacao.md),
[ADR-0134](0134-alerta-de-estoque-zerado-e-volta-ao-ar.md) (aviso de zerado),
[ADR-0173](0173-fanout-por-org-workers-agendados-cpu.md) (`worker_pendencias`), [ADR-0200](0200-kit-com-variacao.md) (obrigação durável).

## Contexto

Uma org passou a usar o Mercado Envios Full (fulfillment). Fatos da documentação oficial do ML (dez/2026):

- A API não cria envio ao Full, não agenda e não gera etiquetas: isso é feito só no painel.
- O estoque guardado no CD (`meli_facility`) não pode ser editado via API.
- No Brasil não há anúncio que combine estoque Full com estoque próprio via `selling_address` (só Argentina e Chile). A
  coexistência existe só no **multi-origem** (`seller_warehouse`, tag `warehouse_management`), para vendedores habilitados.
  O PubliAI não suporta multi-origem; com essa tag o ML recusa `available_quantity` (400).

O PubliAI hoje ignora o Full em dois pontos:

- O push absoluto (`sincronizar-estoque`) escreve `available_quantity` em todo anúncio publicado.
- A baixa por venda (`_shared/estoque/baixa.ts`) debita o estoque da casa sem olhar a logística do pedido.

Uso real do cliente: às vezes manda todo o estoque ao CD, às vezes só parte, porque o ML limita o espaço. A parte que fica em casa
fica **parada** esperando o próximo envio e não vende por outro anúncio. Regra do dono: nada manual de controle de estoque.

## Decisão (branch 1: proteção; o espelho casa × CD fica para um ADR seguinte)

**Item Full** é o item cujo `GET /items` traz `shipping.logistic_type === 'fulfillment'`. A comparação é estrita: campo ausente
não é Full. A logística é lida no GET que cada fluxo já faz, e não é guardada no banco. Assim a saída do Full vale no próximo push.

1. **Quantidade intocável.**
   - Push: `atualizarEstoque` devolve `ok` com `full: true` e não faz PUT. O worker não repete, não reativa, não entra em
     `repostosMl` e põe os SKUs em `semPush`, para o aviso de zerado não afirmar pausa.
   - UPDATE nunca manda `available_quantity` em item Full:
     - **Item plano:** o campo é omitido. `{price}` e atributos ou fotos na raiz seguem. O ML documenta preço sem
       quantidade, e o ensaio `docs/superpowers/specs/2026-11-08-galeria-da-cor-ensaio-put.md` preservou o saldo.
     - **Item com variações:** "somente estoque" não faz PUT. Todo o resto (preço, renomear cor, fotos ou atributos,
       cor nova) é **recusado antes do PUT**, com mensagem ao operador. A galeria da cor também recusa item Full com
       variações. Ecoar a quantidade lida poderia sobrescrever uma venda concorrente no CD, e `{id, price}` sem
       quantidade não foi ensaiado em item Full. O PUT só de atributos ou fotos do item fica para outra entrega.
   - UP: cada filho tem sua logística lida antes de receber quantidade ou status. Leitura ilegível = sem escrita naquele
     filho. Só a quantidade efetivamente escrita entra em `enviados` (`atualizar-familia-up.ts:640`).
   - A conferência pós-escrita (`confirmar-publicacao-ml`, `ler-estoque-itens`) fecha item Full como inconclusiva, sem
     alerta.
2. **Venda Full não baixa.** `registrarBaixaVenda` passa a receber o parâmetro obrigatório
   `logistica: 'propria' | 'fulfillment' | 'desconhecida'`, derivado do envio do pedido:
   - **Própria** = logística lida, não vazia e diferente de `fulfillment`.
   - Os três chamadores são `sync-venda`, `ml-oferta`, que passa a ler `/shipments` por pedido, e `refazerBaixaAdiada`.
   - Os pedidos Full ficam fora da conciliação de saldo próprio da saga de kit (`saga.ts:458-466`). Com logística
     desconhecida, a saga fica em espera.
   - A reposição disparada pela venda (`sync-venda/index.ts:279`) só roda para logística própria.
3. **Logística desconhecida = obrigação durável** (falha de leitura, 404, pedido sem `shipping.id`, logística vazia).
   - Reaproveita `registrar_pendencia_kit` / `worker_pendencias.obrigatoria`, sem migration. O mecanismo já impede que a
     obrigação seja descartada.
   - O `reconciliar-faturamento` passa a retomar obrigações de **toda** org, não só das que têm o módulo de kit.
   - Ao retomar, o pedido é relido: só baixa se ainda estiver `paid` e com logística própria; se for Full, encerra sem baixa.
   - A mensagem da pendência é própria e não pede ajuste manual.
4. **Status.**
   - O app não muda o status de item Full sozinho: reativação pós-reposição (ADR-0111), `mudarStatus` da composição UP, saga,
     `kit-reposicao` e reativação de kit virtual.
   - Pausar e reativar **manualmente** (ADR-0060, individual, em massa e no catálogo relacionado) continuam permitidos. São
     decisão humana, o corpo leva só `{status}` e nenhum saldo local é afetado.
   - `closed`, apagar e Remover são recusados em item Full antes de qualquer PUT: o efeito sobre o saldo no CD não está
     confirmado.
5. **Kit com qualquer peça Full** (`logistic_type === 'fulfillment'` ou local de estoque `meli_facility`, inclusive em
   item relacionado/cópia de catálogo) **para inteiro:** alerta ao operador, zero PUT, zero reserva, zero transferência. Não há suporte
   a kit + Full. Uma trava por ponto de entrada:
   - `avancarSaga` (antes de `passoEncerrar` e dos passos);
   - triagem de `reconciliar-estoque/transferencias.ts`, antes de `criarTransferencia`;
   - `reativarKitsVirtuais`;
   - `kit-reposicao`;
   - kit vinculado com base Full: recusado na criação e na publicação, e fora dos alvos do push (o anúncio do kit
     receberia saldo derivado da reserva que deve ficar em casa).
   - reativação automática não propaga para item de catálogo relacionado que esteja no Full.

   A criação de kit com variação já recusa `meli_facility` (`criar-kit-variacao/processar.ts:428`). Uma leitura que não
   permite saber a logística não deixa a saga avançar.

## Consequências

- Nenhuma mudança para org sem Full: logística própria segue exatamente o caminho de hoje.
- Durante a branch 1, a reposição e o inventário fiscal enxergam só o estoque da casa. Os itens no CD e as vendas Full
  ficam fora até o ADR do espelho casa × CD (`inbound_reception` por webhook `fbm_stock_operations` + `operations/search`
  de retaguarda).
- Uma venda Full feita antes do deploy não é corrigida automaticamente. A org piloto não tinha nenhuma em 2026-12-15.
- **Kit com variação travado por Full na etapa `encerrar`:** a transferência fica `travada`, nenhum item é fechado e o kit
  permanece em `encerrando`. `retomarTransferenciasParadas` só pega transferências ativas, e hoje não há caminho para
  destravar ou cancelar. Fica para a branch 2 ou decisão futura.
- **Pedido sem `shipping.id`** (ex.: envio "a combinar"): logística `desconhecida`, obrigação `manter` indefinidamente,
  nunca baixa. Vigiar.
- **Item publicado localmente e apagado no ML:** a leitura da logística vira `erro` de forma permanente (UP: 503; kit
  vinculado: 503/500 até a DLQ). O log `base_full_itens_nao_lidos` ajuda o diagnóstico.
- **Custo de leituras ao ML:** multiget de logística no UP por bloco de 20; a saga de kit lê a oferta duas vezes por passo.
- **Kit: todas as peças são lidas antes de transferir.** Push, estorno, montagem e reposição leem a oferta de todos os UPs
  vivos de cada SKU do kit (cada UP uma vez só), não só dos alvos da operação. Uma peça ilegível segura só o próprio kit.
  Um SKU com segundo vínculo em UP ilegível fica em retentativa (log `kit_entrada_oferta_falhou`).
- **Trava inicial da saga cresce com os CREATEs:** cada combinação `criar` já concluída custa uma leitura de oferta por
  invocação. Kit com muitas combinações novas e ML lento pode reenfileirar sem criar (o CREATE exige 60 s livres do passo).
  Nesse caso a saga reagenda em 60 s (antes: 0), registra `saga_sem_folga_create` com o tempo da pré-leitura e do preparo
  e escala o alerta ao operador se a falta de folga persistir. Também vale para org sem Full quando o preparo das fotos é lento.
- **`/stock` do UP ilegível é fail-closed:** HTTP de erro ou corpo sem `locations[].type` em texto conta como leitura
  inconclusiva (log `stock_nao_lido`). Se uma conta sem Full não suportar `/stock`, kit vinculado e reativação de kit
  virtual ficam em retentativa. Medido em 2026-12-15 (só leitura, mesmas consultas do código): 132 itens de kit vinculado e
  kit virtual de todas as orgs que os têm, todos com UP e `/stock` HTTP 200 legível; nenhum no Full.
- **Corrida aceita:** uma peça que entra no Full entre a pré-leitura do kit inteiro e o PUT de outra peça, na mesma rodada,
  pode deixar 1 escrita de quantidade na peça própria. A API do ML não oferece escrita condicional.

## Não confirmado (vigiar no primeiro uso real)

- Resposta do ML a `PUT status` em item Full (pausar/reativar manual). Se o ML recusar, o operador vê o erro; o saldo
  local não muda.
- `{id, price}` sem quantidade em item Full com variações. Até haver ensaio em item Full de teste, vale a recusa
  da opção (c).
- Se a conta da org tem a tag `warehouse_management` (multi-origem). Conferir antes do primeiro envio ao CD.
