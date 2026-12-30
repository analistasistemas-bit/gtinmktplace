# ADR-0151: Kit vinculado — criar anúncios de kit (N unidades) a partir de um produto existente

**Status:** Aceito e implementado (deployado em produção — ver seção "Implementação" abaixo)
**Data:** 2026-09-02
**Decisores:** Diego
**Relacionado:** [ADR-0063](0063-publicacao-kit-preco-categoria-concorrencia.md)/[0071](0071-units-per-pack-forca-sale-format-kit.md)/[0073](0073-cores-conta-como-unidade-no-kit.md) (`SALE_FORMAT=Kit` detectado por regex — mecanismo reaproveitado aqui), [Spike 036](../spikes/036-kits-virtuais-mercado-livre.md) ("Kits Virtuais" do ML — feature diferente, colisão de nome, fora de escopo), [ADR-0094](0094-estoque-unico-cadastro-manual.md) (módulo Estoque — este ADR é uma extensão dele), [ADR-0129](0129-adicionar-variacao-a-familia-publicada.md) (incidente de família virando canônica com saldo 0 — precedente direto da Decisão 10), [ADR-0021](0021-vinculacao-automatica-ao-catalogo-ml.md)/[0036](0036-alerta-catalogo-no-match.md) (catálogo/alerta no-match), [ADR-0111](0111-reativacao-automatica-ao-repor-estoque.md) (reativação por reposição), [ADR-0096](0096-codigo-produto-automatico.md) (`proximo_codigo_produto()`), [ADR-0043](0043-fluxo-canonico-de-migrations.md) (migrations).

## Contexto

Diego pediu uma feature para, a partir de um produto, criar variantes "Kit com N unidades" (N de 2
a 6) do mesmo produto, cada uma virando um **anúncio novo e independente** no Mercado Livre.

O termo "kit" já está ocupado no domínio: `SALE_FORMAT=Kit` + `UNITS_PER_PACK` (ADR-0071/0073) é o
atributo nativo do ML pra "N unidades físicas do mesmo produto num SKU só" — mas hoje só é
preenchido **automaticamente** por regex quando o nome já diz "24UND"/"C/12 CORES", nunca por ação
do operador, e sem nenhum vínculo de estoque com outra família. Existe ainda "Kits Virtuais"
(Spike 036), um recurso *diferente* do ML que agrupa produtos **distintos** via `user_product_id`
— não se aplica aqui e continua sem decisão de avançar.

Esta feature nasce de uma sessão de `/grill-with-docs` (entrevista relatada decisão por decisão) e
evoluiu de "gatilho de UI simples" pra um épico dentro do módulo Estoque assim que Diego optou por
estoque **vinculado de verdade** (Decisão 6), não independente.

**Revisão adversarial (2026-09-02):** a primeira versão deste ADR foi revisada criticamente
(agente com leitura direta do código real — `_shared/estoque/baixa.ts`, `_shared/estoque/alvos.ts`,
`_shared/ml/atualizar.ts`, migrations do ledger) antes de qualquer implementação. A revisão achou 5
lacunas bloqueantes e 6 altas — a maioria porque a v1 descrevia a *intenção* certa sem nomear o
*mecanismo* que a implementaria de fato (ex.: "a baixa acontece na base" sem dizer que o código
de baixa hoje resolve pelo `codigo` do próprio SKU vendido, então debitaria o kit — saldo 0 — em
vez da base, em silêncio). As decisões abaixo já incorporam as correções.

## Decisão

### 1. Mecanismo de publicação
Kit reaproveita o atributo nativo do ML `SALE_FORMAT=Kit` + `UNITS_PER_PACK=N` (ADR-0071/0073),
disparado manualmente pelo operador — nunca via "Kits Virtuais"/`user_product_id` (Spike 036, fora
de escopo). Cada tamanho de kit vira uma **família nova** (`codigo_pai` próprio, gerado por
`proximo_codigo_produto()`, mesmo mecanismo do cadastro manual ADR-0096), com CREATE próprio no ML.

**Vínculo no schema (corrige lacuna da v1 — não existia coluna nenhuma):** `familias` ganha
`kit_base_codigo_pai text` (nullable) e `kit_multiplicador smallint` (nullable, `check` 2–6) —
migration nova (ADR-0043). A chave de referência é **`(org_id, codigo_pai)`**, não `familias.id`:
é a mesma chave que já resolve "estoque canônico" hoje (glossário — "a família mais recente do
`(org_id, codigo)`"), porque a base pode ganhar linhas novas de `familias` a cada lote de UPDATE
sem `codigo_pai` mudar. `kit_multiplicador is not null` é o predicado que identifica "esta família
é um kit vinculado" em todo o código novo abaixo.

**Resolvedor único, reusado em todo lugar (baixa, estorno, push, CREATE/UPDATE):**
`resolverOrigemEstoque(org_id, codigo)` — se `codigo` pertence a família com `kit_multiplicador`
preenchido, devolve `{ codigoCanonico, multiplicador }` onde `codigoCanonico` é o `codigo` da
**única variação** da família base (`kit_base_codigo_pai` só identifica a família, não a linha de
`variacoes` que tem saldo — os dois espaços de código são disjuntos); senão devolve
`{ codigoCanonico: codigo, multiplicador: 1 }`. Todo site que hoje lê/escreve
`variacoes.estoque` por `codigo` (listados nas decisões 6 e 10) passa a resolver por aqui primeiro.

> **Nota (2026-09-08):** a versão original desta decisão devolvia `codigoCanonico =
> kit_base_codigo_pai` (o `codigo_pai` da base) direto, sem resolver a variação. Isso causou o
> incidente do pedido `2000018341864344` (kit `00000089`): `baixar_estoque` resolve SKU por
> `variacoes.codigo`, e `codigo_pai` nunca bate com esse campo, então nenhuma venda de kit
> vinculado baixava estoque. Corrigido para resolver a variação da base em vez do `codigo_pai`.

### 2. Dois pontos de entrada, mesma derivação
- **Na criação** (tela Revisão, produto ainda não publicado): operador marca os tamanhos de kit
  desejados; o clique de publicar dispara o CREATE da **base primeiro**. Os CREATEs dos kits só são
  enfileirados **depois** que o CREATE da base confirma sucesso (`familias.status='publicado'` +
  `ml_item_id` preenchido). Se o CREATE da base falhar, nenhum kit é publicado — o operador vê o
  erro na base e reenvia o lote inteiro depois de corrigir. Evita kit órfão publicado contra uma
  base que nunca foi ao ar.
- **Pós-publicação** (tela Publicados, produto já vivo no ML): mesma ação, mesmo fluxo de
  derivação — a base já está com `ml_item_id`, então os CREATEs dos kits disparam direto.

Em ambos os casos, a família-base já sai de `processando` com título/preço/categoria/atributos
resolvidos pela IA antes da Revisão — publicada ou não —, o que sustenta a Decisão 3 (kit não roda
IA de novo).

### 3. Kit não passa por `process-familia` — copia o que já foi resolvido
A família do kit **não roda o pipeline de IA/categoria/repricing/catálogo** (`process-familia`).
Ela nasce copiando da base: `categoria_ml_id`, `categoria_nome`, `atributos_ml` (com
`SALE_FORMAT`/`UNITS_PER_PACK` sobrescritos pelo `kit_multiplicador` — nunca re-extraídos por regex
do título, mesma classe de bug que o ADR-0071 corrigiu), `descricao_ml` (+ linha do tamanho do
kit), e vai direto pro estado equivalente a "pronto" — pronta pra cair no preview (Decisão 4) sem
reprocessamento depois. Isso garante que o preview que o operador confirma **é** o resultado final
— se `process-familia` rodasse depois, título/preço/atributos poderiam divergir do que foi
revisado, furando a revisão humana da Decisão 4.

### 4. Revisão em lote, sem card por kit
Marcar os tamanhos + revisar a base + confirmar no preview abaixo **é** a revisão humana exigida
pela regra inegociável do projeto. Não há uma segunda parada de Revisão por kit gerado.

**Vale para o caminho feliz, e só quando TODOS os kits da submissão falham.** Se o CREATE do kit
falhar no ML (moderação, foto morta, categoria mudou) e **nenhum** kit da submissão publicar,
`talvezFinalizarLote` (código compartilhado, sem guard de status) promove o lote técnico do kit pra
`revisao`, e o kit reaparece como card comum na Revisão, com botão Publicar. Isso é **intencional,
não bug** — mesmo precedente do ADR-0129 (`adicionar-variacoes-familia/index.ts:97,264`, D-10: "o
lote não passa pela tela Revisão" já convive com o mesmo mecanismo de recuperação em falha). Não
existe segunda revisão de *conteúdo* nesse card — existe reenvio. Alternativas avaliadas e
descartadas: travar `talvezFinalizarLote` (mexe em código usado por todo o pipeline, deixaria o
lote preso em `publicando` com spinner eterno em `/progresso`, sem forma de reenviar) ou esconder o
lote de todo jeito (exige UI de retry nova, ninguém pediu). Risco residual aceito, junto do
oversell intra-canal (Decisão 6) — cabe a Task 8/11 verificar que o caminho de recuperação funciona
de verdade (forçar erro no CREATE de 1 kit, confirmar card na Revisão + Publicar republica), não só
por inferência.

**Falha PARCIAL (revisão final de branch, I-1) é um caminho de recuperação DIFERENTE, não o
mesmo.** Quando o diálogo cria 2+ tamanhos numa submissão e pelo menos um publica enquanto outro
falha, `decidirStatusLote` (função compartilhada — ver `_shared/lote/finalizar.ts`) segue o ramo
`publicado>0` e o lote técnico vira `'concluido'`, não `'revisao'` — não há card na Revisão para
esse lote. O kit em `'erro'` é recuperado **no próprio `DialogCriarKit`**: para um tamanho já
existente com `status='erro'`, o diálogo oferece um botão "Reenviar" que chama
`publicarFamilias([familiaId])` (o mesmo `publicarFamilias` que a Revisão usa), em vez de só
desabilitar o checkbox. Não confundir os dois: falha total recupera pela Revisão (card + "Reenviar
N com erro"); falha parcial recupera pelo diálogo de criação de kit (botão "Reenviar" por
tamanho). `decidirStatusLote` não foi alterada — o comportamento acima é o que ela já fazia; o que
faltava era a UI de recuperação do lado do lote `'concluido'`.

**Preview editável antes de confirmar**, por kit:
- **Título**: herda o slot `quantidade` do sistema de montagem de título (ADR-0099) — "Kit com N
  unidades" entra por esse slot já existente.
- **Descrição**: base + linha indicando quantidade do kit.
- **Foto**: pré-preenchida com a foto da base, **trocável por kit** (ex.: foto das N unidades
  juntas).
- **Dimensões** (altura/largura/comprimento): pré-preenchidas com **altura × N**, largura/
  comprimento iguais à base — revertido no item 15: a versão original desta decisão era base×1
  nos 3 eixos (o operador não editava e o anúncio saía do tamanho de 1 unidade); a versão
  intermediária tentou base×N nos 3 eixos e multiplicava o VOLUME por N³, não N, superestimando
  o frete cubado do ML; a versão final (esta) é altura×N. Seguem **editáveis**, porque dimensão
  errada cota frete errado pro comprador (ADR-0018).
- **Preço**: sugestão = unitário × N (com desconto opcional), editável.
- **Atacado**: vazio por padrão (não herda as faixas da base), editável.

**Derivados sem tela própria (fórmula fixa, sem julgamento humano):**
- `custo` do kit = `custo` unitário da base × N — alimenta markup/margem (ADR-0055), não pode
  nascer 0 nem em branco.
- `peso_gramas` do kit = peso unitário da base × N — alimenta frete (ADR-0018).

### 5. GTIN
Kit publica **sem GTIN** por padrão. Campo disponível pro operador preencher se tiver o código real
do kit; nunca herda o GTIN da base.

**Consequência aceita:** sem GTIN, o catálogo classifica todo kit como divergente
(`sem_produto`/`nao_elegivel`, ADR-0021), e o kit fica fora do alerta de no-match (Decisão 11). Em
categorias onde o ML **exige** vínculo de catálogo pra publicar, isso pode levar a uma pausa
silenciosa pelo próprio ML sem aviso nosso — risco aceito explicitamente, não coberto nesta v1.

> **Revisada em 2026-09-03 — ver "Decisão 5 revisada" no fim deste ADR.** O primeiro kit real
> (Ninho Zero Lactose, `MLB455708`) não publicou: a categoria exige GTIN e o kit não tem.

### 6. Estoque 100% vinculado/virtual (decisão central)
O kit **não tem saldo próprio real**. O saldo é sempre `floor(estoque_base / N)`, recalculado ao
vivo. Vender **1 unidade de venda do kit** (quantidade do item do pedido × N) debita o ledger da
**família-base**, resolvida via `resolverOrigemEstoque` (Decisão 1) — nunca uma linha própria do
kit.

- **Baixa por venda**: o caminho de baixa (`baixa.ts`) passa a resolver `codigo` →
  `resolverOrigemEstoque` **antes** de chamar `baixar_estoque`, usando `codigoCanonico` da base e
  `quantidade_vendida × multiplicador` como delta. Sem essa resolução, `baixar_estoque` acha a
  linha do próprio kit (saldo 0) e aplica delta 0 em silêncio — a base nunca seria debitada.
- **Estorno de cancelamento**: reusa `motivo='venda'` no ledger (não cria motivo novo — um motivo
  novo quebraria `estornar_estoque`, que hoje só repõe `where motivo='venda'`). A auditoria de
  origem (rastrear que o débito veio de venda de kit, não de venda direta) é uma coluna nova e
  nullable no movimento (`origem_kit_codigo_pai` + `origem_kit_multiplicador`), não um motivo
  diferente — assim o estorno continua funcionando sem mudança de lógica.
- **Oversell dentro do mesmo canal — risco aceito, com alerta:** como o saldo é recalculado após
  a venda (não reservado antes dela), existe uma janela entre a venda acontecer no ML, o webhook
  chegar, a baixa acontecer e o novo saldo ser empurrado de volta — nessa janela, a base e um kit
  (ou dois kits) podem vender simultaneamente mais do que o saldo físico real permite. Aceito como
  risco operacional (janela curta); dispara um alerta (`vendaAcimaSaldo` ou equivalente) quando o
  saldo resultante da base ficar negativo antes do `greatest(0, …)`, pro operador resolver
  manualmente (ex.: cancelar um dos pedidos conflitantes). Nenhuma reserva/trava prévia é
  implementada nesta v1.

### 7. Push de estoque — sem exclusão nenhuma pra família com kit vinculado
O código atual (`alvos.ts`) pula o push pro **canal de origem inteiro** quando a baixa veio de
venda naquele canal (assumindo 1 produto = 1 anúncio por canal) — uma otimização que evita mandar
de volta pro ML o número que ele já sabe. Com kit, base e vários tamanhos de kit dividem o **mesmo
canal** (`mercado_livre`) em anúncios diferentes, então essa exclusão pularia todos eles, não só
o que vendeu.

**Decisão (revisada após o plano de execução — simplificação deliberada, não a exclusão fina
originalmente desenhada):** quando a família envolvida no evento tem `kit_multiplicador` (é kit) ou
tem kit vinculado ativo (é base), a exclusão por canal de origem **não se aplica** — o push
recalcula e reempurra o valor absoluto pra base + todos os tamanhos de kit vinculados, **sempre**,
sem tentar identificar e pular o anúncio que originou o evento. Como o push manda sempre o valor
**absoluto** (nunca um delta) e o cálculo é refeito do zero a cada vez, o resultado final é idêntico
a uma exclusão fina — a diferença é só 1-2 chamadas de API a mais por evento, contra o custo de uma
coluna nova no ledger e lógica extra só pra evitar essas chamadas. Escolhido pelo Diego
explicitamente por ser observacionalmente equivalente por uma fração do código. Cada evento (venda,
entrada, estorno, ajuste na base) pode gerar até 6 pushes (base + 5 tamanhos de kit), sempre
serializados pela fila existente por organização (`estoque-{orgId}`) — mais lento sob carga, sem
corrida nova.

### 8. Publicação (CREATE/UPDATE) usa o valor calculado, não a coluna crua
`variacoes.estoque` do kit nasce em 0 (guard de estoque inicial zero no INSERT, mesmo padrão do
ADR-0129). Os workers que montam o payload pro ML (`_shared/ml/atualizar.ts` e o CREATE
equivalente) hoje mandam `available_quantity: v.estoque` direto da coluna — para famílias com
`kit_multiplicador`, esse valor precisa vir de `resolverOrigemEstoque` + o cálculo `floor(base/N)`
no momento do CREATE/UPDATE, nunca da coluna crua. Sem essa correção, todo kit nasceria publicado
com "0 em estoque" no ML.

### 9. Escrita direta no SKU do kit é bloqueada no banco
`registrar_entrada`/`ajustar_estoque` (e o picker de SKU da tela Estoque) continuariam aceitando o
`codigo` do kit normalmente, criando um saldo real numa linha que o resto do sistema trata como
"sempre 0/irrelevante" — um segundo número dessincronizado, o mesmo risco do ADR-0129. Nova guard
(mesmo padrão de `guard_manual_product_direct_writes`): as RPCs de entrada/ajuste recusam LOUD
quando o `codigo` resolve pra uma família com `kit_multiplicador is not null`. Esconder na UI
(ADR-0047) não substitui essa trava — é só navegação.

**Risco aceito, sem migration (M-1, revisão final de branch):** não existe unique constraint em
`(org_id, kit_base_codigo_pai, kit_multiplicador)`. É tecnicamente alcançável criar dois kits com o
mesmo multiplicador: a edge recusa duplicata via `listarKitsVivos`, cuja lista de status é
`['pronto','publicando','publicado']` — `'erro'` fica de fora do predicado, então um kit ×3 que
falhou no CREATE não impede recriar outro ×3 por chamada direta à edge (a UI bloqueia hoje, porque
`fetchKitsDoProduto`/`DialogCriarKit` olham todos os status). Mas a constraint como especificada
bateria de frente com o fato de existirem **múltiplas linhas de `familias` para o mesmo
`codigo_pai`** de kit (ciclos de UPDATE) — o próprio código já assume isso em `listarKitsVivos`
(deduplica por `codigo_pai` pegando a mais recente) e em `remover-publicado/processar.ts` (mesmo
comentário: "ciclos de UPDATE deixam várias linhas do mesmo kit"). Um unique index nesses três
campos rejeitaria a segunda linha e quebraria esse ciclo. Decisão: não criar a migration agora.
O "Reenviar" de um kit em erro (Decisão 4, I-1) **já foi implementado** neste round —
`DialogCriarKit` reenvia via `publicarFamilias`. Alinhar o predicado de duplicata da edge
(`listarKitsVivos`) ao de todos-os-status da UI fecharia o caminho de duplicata por API direta,
mas fica como **follow-up separado, fora deste round** — não foi feito aqui.

### 10. Escopo v1: só produto sem variação de cor, e trava contra adicionar depois
Kit só é oferecido em famílias com **1 variação só** (sem cor) — multi-cor × multi-tamanho-de-kit
multiplicaria o número de famílias vinculadas por produto dentro de um mecanismo já invasivo.

**Trava simétrica (mesmo padrão do ADR-0129 D-8):** enquanto a base tiver pelo menos um kit
vinculado ativo (`kit_multiplicador` apontando pra ela, `familias.status` publicado/publicando),
adicionar uma variação/cor nova à base (UPDATE por planilha ou pela tela Estoque) é **recusado**.
O operador precisa remover os kits vinculados primeiro se quiser adicionar cor à base — evita
`estoque_base` virar ambíguo entre variações.

### 11. Vínculo automático é só de estoque
Editar título/descrição/preço/custo da base **depois** que kits já existem **não propaga**
automaticamente pros kits — cada um fica independente nesses campos a partir da criação. Propagar
edição sem checkpoint de revisão fura a regra inegociável "sempre há revisão humana antes de
publicar". Só o recálculo de estoque é automático, porque é determinístico.

### 12. Kit exige o módulo Estoque habilitado
O vínculo virtual só existe dentro do ledger do ADR-0094. Kit é uma **extensão do módulo pago
Estoque** — a ação de criar kit fica indisponível pra organização sem `'estoque'` em
`modulos_habilitados`.

### 13. `variacoes.estoque` do kit é excluído do "estoque canônico", nunca espelhado
`variacoes.estoque` do kit fica sempre em 0 (não é escrito por venda/entrada — Decisão 9) e é
**excluído explicitamente** de todo ponto que hoje trata essa coluna como saldo real:
- Tela Estoque (listagem geral) — kit não aparece como linha própria; aparece no contexto do
  produto-base ("3 kits de 2 disponíveis"), calculado on-the-fly.
- Job de reconciliação diária (`reconciliar-estoque`) — hoje só re-empurra produto com movimento
  próprio no ledger; kit nunca tem. Regra nova: reconciliar kit **junto** da reconciliação da base
  (toda vez que a base é reconciliada, recalcula e reempurra todos os tamanhos de kit vinculados
  dela também, independente de eles terem movimento próprio).
- Qualquer leitura futura de "estoque canônico" que apareça no código.

Rejeitada a alternativa de espelhar o valor calculado na própria coluna do kit: recriaria um
segundo número que pode dessincronizar da fonte de verdade — o mesmo risco do incidente do
ADR-0129.

**M-2 (revisão final de branch):** o mesmo filtro `kit_multiplicador is null` em
`produtos_estoque_resumo()` também esconde o kit da tela Calculadora de margem
(`useCalculadoraML`), que reusa essa RPC. Efeito colateral aceito da v1, não bug: o kit tem
`custo`/`preco` reais e a margem dele seria calculável — é omissão de feature (kit fora do
seletor de produto da Calculadora), fora de escopo da v1. Documentado aqui pra não virar a
"correção errada": tirar o filtro da RPC pra devolver o kit à Calculadora reintroduziria o kit na
tela Estoque como linha própria com `estoque = 0` — exatamente a violação que este item existe
pra impedir.

### 14. Remover a base com kit vinculado ativo é bloqueado
Remover/despublicar a família-base do marketplace enquanto ela tem pelo menos um kit vinculado
ativo é **recusado** — o operador precisa remover ou pausar os kits vinculados primeiro. Evita kit
órfão vendendo contra uma base que não existe mais no sistema (venda de kit sem base pra debitar
quebraria a Decisão 6 inteira).

### 15. Reativação por reposição (ADR-0111) atravessa famílias
Um kit pausado manualmente pelo admin **reativa automaticamente** quando a base recebe reposição de
estoque e `floor(estoque_base/N)` volta a ser > 0 — mesmo o gesto de reposição tendo sido na base,
não no próprio kit. Aceito como consequência direta do vínculo (Decisão 6): impedir a reativação
faria o kit ficar pausado pra sempre mesmo com saldo virtual disponível. O job de fan-out de
reativação precisa herdar corretamente qual família (base ou kit) está sendo avaliada em cada
iteração.

### 16. Terminologia nova no glossário
"Kit" continua significando o atributo `SALE_FORMAT=Kit` (detectado por regex, sem vínculo,
ADR-0071/0073). Esta feature introduz **"Kit vinculado"**: família derivada de um produto existente
(`kit_base_codigo_pai`/`kit_multiplicador` preenchidos), publicada como `SALE_FORMAT=Kit`, com
estoque 100% calculado a partir da família-base. Não confundir com "Kits Virtuais" (Spike 036,
produtos diferentes, sem decisão de avançar).

## Consequências

- O trabalho real não é a UI de criação — é a extensão do módulo Estoque (ADR-0094) pra saldo
  derivado entre famílias: resolvedor único (`resolverOrigemEstoque`) usado em baixa, estorno,
  push, CREATE/UPDATE e reconciliação; exclusão do estoque canônico em todos os pontos de leitura;
  novas guards de escrita direta e de adicionar-cor-com-kit-vivo; e o fan-out de push sem exclusão
  de origem pra famílias com kit vinculado (base + todos os tamanhos, sempre).
- Kit fica restrito a organizações com o módulo Estoque habilitado e a produtos sem variação de
  cor — ambos escopos deliberadamente estreitos pra v1.
- Nenhum código de catálogo/concorrência tenta casar kit com ficha de catálogo (sem GTIN, por
  design); risco aceito de pausa silenciosa do ML em categorias que exigem catálogo.
- Push de estoque por evento passa de 1 pra até 6 chamadas (base + 5 tamanhos de kit) sempre que a
  família envolvida tem vínculo de kit, sempre serializado pela fila existente por organização —
  throughput menor sob carga alta, sem corrida nova. Simplificação deliberada (Decisão 7): sem
  exclusão por anúncio de origem, só um pouco mais de chamadas de API.
- Oversell intra-canal é um risco estrutural aceito nesta v1, mitigado só por alerta pós-fato —
  não por reserva/trava prévia.
- Remover a base ou adicionar cor a ela fica bloqueado enquanto houver kit vinculado ativo —
  muda o comportamento de duas ações que hoje são livres (Decisões 10 e 14).

## Implementação (2026-09-03)

O plano de execução (`docs/superpowers/plans/2026-09-02-kit-vinculado-plan.md`) registrou 9
desvios conscientes do texto acima — decididos no planejamento, não uma reabertura das decisões
D-1…D-16:

1. **Decisão 8 nomeia `_shared/ml/atualizar.ts`**, mas esse arquivo não lê `v.estoque` —
   `montarVariacoesUpdate` recebe `desejados`. A correção mora nos dois workers
   (`publish-familia-ml/processar.ts`, `update-familia-ml/processar.ts`), via
   `aplicarEstoqueDerivado`.
2. **Decisão 4 diz que o título "herda o slot `quantidade`" do ADR-0099**, mas os slots não são
   persistidos em `familias` (só `titulo_ml` e `titulo_descartes`) e o montador só roda dentro de
   `process-familia`, que a Decisão 3 proíbe para o kit. Implementado como composição do sufixo
   "Kit N Unidades" sobre o `titulo_ml` da base, com corte em fronteira de palavra respeitando
   `TITULO_MAX=60` e edição pelo operador no preview.
3. **`chave_cadastro`** não é mencionada no ADR, mas é obrigatória pelo trigger
   `validar_familia_no_tenant` em lote `origem='manual'`. É **uma por kit**, não uma por
   submissão: o índice é unique por família, então uma chave única faria o 2º tamanho de um
   clique colidir (23505) e o rollback derrubar todos — só kit único funcionaria.
4. **Lote dedicado por submissão, nascido em `'publicando'`**, e não o lote manual aberto em
   `'processando'`. Duas razões: não virar card na Revisão da base (D-4, mesmo desvio 2 do
   ADR-0129) e, principalmente, **impedir que o kit apareça como card publicável na Revisão**.
   Como o kit nasce em `'pronto'` (D-3, sem `process-familia`), um lote em `'processando'` seria
   promovido a `'revisao'` pelo trigger `update_lote_counters` no INSERT da primeira família de
   kit, e o operador poderia publicar o kit **antes** da base — furando a D-2. O guard do
   trigger é `l.status = 'processando'`, então `'publicando'` nunca é promovido. Complementado
   pelo claim `pronto|erro → publicando` antes de cada enfileiramento, sem o qual
   `decidirStatusLote` reabriria o lote como `'revisao'` ao publicar o primeiro kit. Confirmado
   pelo Diego: **kits nunca aparecem como card na Revisão**; o preview do diálogo é a revisão
   inteira deles.
   *Resíduo aceito:* o lote técnico continua **visível na tela de Lotes** (`fetchLotes` faz
   `select('*')` sem filtro), como card em `'publicando'` roteado para `/progresso` — sem botão
   Publicar. Esconder por completo exigiria coluna nova (`lotes.oculto`) e ficou fora da v1.
5. **`reconciliar-estoque` não mudou**: o fan-out por família dentro de
   `processarSincronizacao` já alcança base + kits, cumprindo o terceiro bullet da Decisão 13
   sem código novo naquele worker.
6. **A anotação de origem no ledger (`origem_kit_*`) é não-atômica** (UPDATE depois da RPC),
   para não mudar a assinatura de `baixar_estoque` e ter de refazer a dança de owner/grants do
   `estoque_rpc_executor`. É só auditoria: nada de push depende dela, então falhar custa uma
   linha de ledger sem atribuição de kit e um alerta com texto genérico.
7. **`aplicarKitNosAtributos` falha LOUD (400)** quando a categoria do ML não expõe
   `SALE_FORMAT=Kit`. O ADR-0071 faz no-op nesse caso; aqui um no-op publicaria N unidades ao
   preço de uma.
8. **A Decisão 7 revisada custou zero linhas fora do worker.** A simplificação (reempurrar tudo
   em vez de excluir o anúncio de origem) tirou do plano uma coluna no `estoque_movimentos`, um
   campo em `SincronizarEstoqueJob` e o plumbing correspondente em
   `lerPushPendente`/`despacharPushPendente`. A decisão vive inteira numa linha de
   `sincronizar-estoque/processar.ts` (`const exclusao = kits.length > 0 ? null : canal_origem`).
   Registrado aqui porque a versão anterior deste plano tinha esse plumbing e alguém pode
   encontrá-la no histórico do git.
9. **`processarSincronizacao` redireciona job com `codigo_pai` de kit para a base.** Defensivo,
   não previsto no ADR: nenhum caminho grava o `codigo_pai` de um kit no ledger, mas se
   acontecesse o push mandaria `variacoes.estoque = 0` (a coluna crua do kit) para um anúncio
   vivo no ML.

**Round de UX (2026-09-03, branch `feat/kit-titulo-descricao-ux`) — substitui parcialmente o
desvio 2 e detalha a Decisão 4:**

10. **O título do kit é prefixo, não sufixo.** O desvio 2 diz "composição do sufixo
    `Kit N Unidades`"; a implementação final é `Kit N Unidades <título da base>` — o
    diferenciador do anúncio fica no início, onde o comprador lê primeiro na busca do ML. O
    corte em fronteira de palavra e o `TITULO_MAX=60` continuam valendo, e o prefixo nunca é
    cortado (quem encolhe é o título da base).
11. **A descrição é adaptada por seção, não só acrescida de uma linha.** `descricaoDoKit`
    recebe também o `tituloBase` (3 args) e: (a) reescreve os bullets da seção "📦 O QUE VOCÊ
    RECEBE / CONTEÚDO DA EMBALAGEM" — padrões `• 1 unidade de…`, `• 1 unidade com…`,
    `• 1 peça`, `• 1 caixa com N unidades` — escopados ao bloco da seção (o próximo cabeçalho
    ADR-0115 encerra o bloco, então bullets de outras seções não são tocados); (b) corrige o
    FAQ "Qual a unidade de venda?" e perguntas afins ("quantas unidades", "o que vem"); (c)
    remove a linha "Kit com N unidades." herdada da base; (d) **cria** a seção "O QUE VOCÊ
    RECEBE" quando a base não tem uma. Sem essa adaptação, um kit de 3 publicaria descrição
    dizendo "1 unidade"/"1 peça"/"1 caixa" — contradizendo o anúncio.

**Decisão 5 revisada (2026-09-03, branch `worktree-fix-kit-gtin-catalogo`) — GTIN de pack:**

12. **O kit herda o GTIN da unidade-base quando — e só quando — o canal recusar o item por GTIN
    obrigatório.** O primeiro kit criado em produção (Kit 2 Unidades Leite em Pó Ninho Zero
    Lactose, categoria `MLB455708`) ficou em `erro` com
    `item.attribute.missing_conditional_required: The attributes [GTIN] are required for category`.
    Um dry-run em `POST /items/validate` (não cria anúncio; script `scripts/ops/dryrun-gtin-kit.ts`)
    testou os 4 caminhos possíveis com o payload real:

    | Payload | Resultado |
    |---|---|
    | `EMPTY_GTIN_REASON=17055160` ("não tem código cadastrado") — o que o app enviava | recusado, erro de GTIN |
    | `EMPTY_GTIN_REASON=17055159` ("é um kit ou pack") | recusado, mesmo erro |
    | sem nenhum atributo de GTIN | recusado, mesmo erro |
    | **`GTIN` da unidade-base + `UNITS_PER_PACK=2` + `SALE_FORMAT=Kit`** | **aceito** (sobram só warnings de frete, iguais aos do anúncio-base publicado) |

    Ou seja: **nenhum `EMPTY_GTIN_REASON` substitui o GTIN** nessas categorias — a premissa
    implícita da Decisão 5 original. O modelo do ML para pack é o GTIN **da unidade** somado a
    `UNITS_PER_PACK` (o atributo carrega a tag `pack_multiplier` no schema da categoria), que o app
    já preenchia (ADR-0071/0073). Faltava só o código.

    **Como foi implementado (reativo, não por lista de categorias):** o payload padrão do kit
    continua **sem** GTIN. O anúncio canônico leva `gtinPackFallback` (GTIN da unidade-base,
    resolvido com escopo `org_id`) e o conector só o usa se o ML recusar com a assinatura de GTIN
    obrigatório (`precisaGtinDePack`, `_shared/ml/erro-ml.ts`) — mesmo padrão reativo do ADR-0087.
    Produto que não é kit nunca tem esse campo e segue idêntico. Base sem GTIN → fallback `null`,
    e o kit publica sem código como antes.

13. **A trava de equivalência de catálogo passa a valer nos dois sentidos (ADR-0021).** Com GTIN, o
    kit vira elegível a fichas de catálogo que antes nunca alcançava — e a ficha que o GTIN da
    unidade encontra é a da **unidade avulsa**. Vincular o kit de 2un a ela é o incidente VD MENTA
    (2026-06-15) espelhado. `fichaEquivalente` só reprovava quando a **ficha** tinha
    `UNITS_PER_PACK > 1`; agora reprova qualquer divergência de contagem (`null` = 1 unidade dos
    dois lados) e qualquer divergência de `SALE_FORMAT`, inclusive ficha "Unidade" contra nosso
    "Kit" — o único sinal de pack em categoria que não expõe `UNITS_PER_PACK`.

14. **A foto do kit vive só na capa da família — a variação nunca recebe imagem própria.**
    `montarFamiliaKit` e `montarVariacaoKit` gravavam o mesmo `kit.imagemPath` em
    `capa_storage_path` E em `imagem_path`; `montar-canonico.ts` sobe os dois em chamadas
    separadas de `conn.subirFoto`, sem comparar storage path — dois uploads do mesmo arquivo,
    dois `picture_id`, e o ML mostrava a foto repetida na galeria (achado em produção,
    `MLB7585283770`). `montarVariacaoKit` passou a gravar `imagem_path: null`;
    `ordenarFotosVariacao` (`_shared/ml/publicar.ts`) já resolve `lider = capa ?? propria`, então
    a variação herda a capa sem duplicar. Também na UI: como a variação do kit nunca tem foto
    própria, `familiaExigeFotoPorVariacao` (`src/lib/publicavel.ts`) passou a reconhecer
    `kitBaseCodigoPai` — sem isso, um kit de base com `tipoAviamento` != `'outro'`
    (`familiaProdutoSimples` só cobre `'outro'`) cairia em falso "Cor sem foto" na Revisão.
    `familiaExigeCor` recebeu a mesma exceção e pelo mesmo motivo: a variação do kit não tem cor
    por construção (D-10), então numa base de aviamento aparecia um "sem cor definida" que o
    operador não teria como resolver — não existe cor a preencher. A publicação já trata a
    ausência mandando `COR_UNITARIA`.
    E como o kit não passa pela Revisão (D-2/D-4 — o preview do diálogo É a revisão), o botão de
    confirmação virou "Criar e publicar" com o aviso "O kit vai direto para o Mercado Livre —
    esta tela é a revisão.", deixando explícito antes do clique.

15. **Dimensão e `NET_WEIGHT` do kit saíam do tamanho de 1 unidade (achado em produção,
    `MLB7585283770`, 2026-09-08).** Dois desvios distintos no mesmo anúncio:
    - `NET_WEIGHT` ("Peso líquido" na ficha "Formato de venda" do ML) é atributo de categoria
      separado de `SELLER_PACKAGE_WEIGHT` (frete, ADR-0018) — `aplicarKitNosAtributos`
      (`_shared/categoria/atributos.ts`) nunca o tocava, herdando cru o valor da base.
      Corrigido: recalcula `pesoBaseGramas × N` quando a base já tinha o atributo (nunca o
      inventa numa categoria que não o usa — mesmo guard replicado em `update-familia-ml`,
      lendo `familia.atributos_ml`). `update-familia-ml` passou a reenviar esse valor
      (`pesoLiquidoGramas` no contrato `AtualizacaoCanonica`) para famílias com
      `kit_multiplicador`, na TEORIA corrigindo o anúncio já publicado pelo fluxo normal de
      UPDATE — mas ver a ressalva de item plano abaixo, que impede isso na prática para
      `MLB7585283770`.
    - **Decisão 4 revertida, com correção na correção:** o padrão de dimensão
      (altura/largura/comprimento) parava de propósito em base×1 ("empacotar N unidades não é
      N× linear"), esperando o operador editar manualmente antes de confirmar. Na prática o
      operador não editou, e o padrão errado 100% das vezes valia mais o custo (frete
      subestimado, recusa no Mercado Envios) do que a correção física do "N× não é exatamente
      linear". Diego decidiu multiplicar por N — primeira implementação multiplicou os 3 eixos,
      que a revisão Fable rejeitou: isso multiplica o VOLUME por N³ (`calcularPesoUtilizado`,
      `src/lib/calculadora-ml.ts`, mesma fórmula de cubagem do ML), trocando frete subestimado
      por frete superestimado — no ×2 do incidente real (15×13×13→30×26×26) o peso cubado ia de
      0,42 kg pra 3,38 kg; no ×6 dava 91 kg, inviável no Mercado Envios. Versão final: só a
      **altura** (eixo do empilhamento) escala por N, largura/comprimento seguem a base
      (`valorInicialPreview`, `src/components/kit/preview-kit.tsx`) — aproximação, segue
      editável para o caso real divergir.
    - **Ressalva descoberta na revisão (não corrigida neste round — gap pré-existente, fora de
      escopo):** `MLB7585283770` publicou como **item plano** (categoria de aviamento que exige
      `family_name`, ADR-0084) — `variacoes.ml_variation_id == ml_item_id` é o sinal disso
      (`_shared/canais/mercado-livre.ts:185-187`). No UPDATE, item plano cai no ramo
      `atualizarItemPlanoML` (linha ~262), que só reenvia `available_quantity`/`price` — nunca
      atributos, nunca `SELLER_PACKAGE_*`/`NET_WEIGHT`. Ou seja: este fix corrige kits **novos**
      e qualquer kit publicado com `variations[]` (a maioria), mas **não alcança
      `MLB7585283770`** pelo fluxo normal de UPDATE — nem depois de deployado. Duas saídas, sem
      fluxo controlado pronto pra nenhuma: (a) Diego edita a dimensão direto no painel do ML
      (ação do vendedor na própria conta, fora do escopo da trava "nunca editar fora do fluxo
      controlado", que é sobre o app/agente escrever na API); (b) estender
      `atualizarItemPlanoML` pra reenviar atributos também — tarefa própria, não deste PR, e de
      risco parecido ao incidente do Aquaphor (`feedback_nunca_editar_anuncio_publicado`): esta
      classe de item usa `family_name` pra auto-gerar o título, então empurrar atributos aqui
      merece investigação isolada antes de implementar.
    - **Gap relacionado, também fora de escopo:** nenhum fluxo do app hoje enfileira
      `update-familia-ml` automaticamente para uma família de kit já `'publicado'` — nem
      `publicar-familias` (exige `status in ('pronto','erro')`), nem nenhuma ação de edição na
      tela Publicados. "Corrigir e republicar" existe mas pausa o anúncio e manda pra Revisão
      inteira (risco de reprocessamento de IA apagar título/descrição do kit,
      `reference_ml_kit_nao_reprocessa`) — desproporcional para uma correção pontual de
      dimensão/peso.

16. **Categoria do kit pode ser diferente da base, escolhida opcionalmente na criação
    (`categoria_override`, design `docs/superpowers/specs/2026-09-09-kit-vinculado-categoria-propria-design.md`).**
    Motivado por caso real: "Leite Em Pó Ninho Zero Lactose Sachê 700g" está publicado em
    Mercearia > Infusões > Leite em Pó; o "Kit 2 Unidades" herdou essa categoria (Decisão 4
    original) e, ao publicar, o Mercado Livre exigiu logística "Self service" (Mercado Envios
    Flex), incompatível com a conta do Diego. Concorrentes com o mesmo tipo de kit multi-unidade
    publicam em Bebês > Alimentos para Bebês > Leite Infantil, categoria onde a logística bate
    com contas padrão — a categoria certa pro KIT diverge da categoria certa pra UNIDADE, algo
    que o desenho original não permitia expressar. Um botão "Trocar categoria" no diálogo de
    criação (`dialog-criar-kit.tsx`), fechado por padrão (sem clicar, comportamento intocado:
    categoria 100% herdada da base). Uma categoria só por submissão, compartilhada entre todos os
    tamanhos pedidos junto — nunca por tamanho. Estado local ao diálogo, nunca persistido:
    reabrir depois volta a sugerir a categoria da base (decisão explícita do Diego — mais simples
    que manter estado extra certo). Com override, `criarKitsVinculados` troca a FONTE do
    schema/atributos-base (lê a categoria nova, resolve pelo mesmo branch curado/genérico+IA que
    `definir-categoria-familia` usa pra produto normal) mas não muda a lógica de kit em si —
    `aplicarKitNosAtributos` continua por cima, sem alteração. `atributos_faltantes` é
    recalculado para a categoria nova (nunca herdado da base — a base, já publicada na categoria
    antiga, tem `atributos_faltantes=[]`, e sem recalcular o gate de publicação passaria mesmo
    com a categoria nova exigindo algo não resolvido) e vira hard-block síncrono na criação
    (400, `motivo: 'atributos_faltantes'`, nenhuma família chega a nascer) — diferente de um
    produto normal, que segue pra Revisão com o faltante sinalizado sem bloquear: o kit nunca
    passa por Revisão (D-3/D-4 — o preview do diálogo de criação É a revisão única), então não há
    uma etapa posterior pra pegar isso depois. Atributos textuais (`value_name`, nunca
    `value_id` — valores de lista não são portáveis entre categorias) que a base já tinha e a
    categoria nova também declara são herdados quando a resolução da categoria nova não os
    preencheu (cobre `NET_WEIGHT`, que nem o caminho curado nem o genérico+IA preenchem sozinhos —
    ver item 15).
    **Um kit já publicado com a categoria errada não é editável em produção**: trocar a categoria
    de um anúncio ativo é proibido (CLAUDE.md do projeto, "O que nunca fazer"; incidente real de
    2026-08-06 em que uma troca de categoria num anúncio publicado disparou re-moderação do ML e
    cancelou um anúncio não relacionado por propriedade intelectual, "Aquaphor"). O procedimento
    correto é remover o kit publicado (ação "Remover" da tela Publicados,
    `src/pages/Publicados.tsx`, que apaga tanto o anúncio no ML quanto a família local) e recriar
    com o `categoria_override` correto — nunca editar a categoria do kit já vivo.

## Como reverter

Implementado (10 tasks do plano de execução, `docs/superpowers/plans/2026-09-02-kit-vinculado-plan.md`).
Reverter = reverter as migrations (`20260902233018_kit_vinculado_schema.sql`,
`20260903002527_kit_vinculado_guards.sql`, `20260903030505_estoque_rpc_exclui_kit.sql`) e as
edges/`_shared` tocadas por essas 10 tasks, ou revisar as decisões numa nova sessão de grilling
antes de qualquer mudança incremental.

## Emenda — anúncio próprio nunca escala o custo (2026-10-20)

**Contexto:** a projeção de líquido da Central de Promoções (ADR-0170) e a aba Campanhas do `/ads` (emenda ADR-0179)
usam `resolverPack` (`_shared/promocoes/cadastro.ts`), que leva a variação a `UNITS_PER_PACK` do anúncio. Na operação
do Diego o custo da planilha é **sempre o do pacote inteiro da nota** (decisão dele, 20/10). Um produto que já é um
pacote (ex.: Avil "Linha Renascença C/10 Novelos", custo R$ 64 do pacote; o ML informa `UNITS_PER_PACK=10`) tinha o
custo multiplicado de novo (R$ 640 → margem −344 %); a Central mostrava esses produtos em vermelho falso. Medido: os
4 casos da Avil eram o anúncio do próprio produto (`familias.ml_item_id`), nenhum era kit.

**Decisão:** quando o anúncio é o **próprio** da variação resolvida — o `ml_item_id` da família dela, o item filho UP
vinculado a ela, a própria `ml_variation_id`, ou o par normal/catálogo (`item_relations`) de um desses — e o cadastro
não é kit próprio (`kit == 1`), o custo cadastrado já é o do que esse anúncio vende: **nunca escala**, qualquer que
seja o `UNITS_PER_PACK`/`SALE_FORMAT` — mas pacote sem medidas segue `kit_sem_dimensao` (o frete sairia do pacote
padrão; adendo do ADR-0170). O par de catálogo Legacy (relação COM `variation_id`) conta só se for a variação exata. A escala continua só para anúncio de **outro** produto casado pelo GTIN/SKU da
unidade (o par de catálogo do kit — caso original deste ADR). O financeiro (`custo-vigente`) não muda: nunca escalou.

**Alternativas descartadas:** campo "custo é do pacote" por produto (marcação manual, desnecessária com a regra da
operação); reaproveitar `kit_multiplicador` (exige `kit_base_codigo_pai` e N em 2..6); heurística por preço (chute).
**Risco aceito:** produto com custo da **unidade** cadastrado e anúncio próprio vendendo várias juntas sairia com
custo subestimado — fora da regra da operação.

## Emenda 2026-11-07 — Kit com variação

O kit com variação (ADR-0200) gera título e descrição por IA, em etapa própria que diz que é kit e quantas peças. Isso difere da Decisão 3 deste ADR, que vale só para o kit vinculado. O kit vinculado não muda.

## Adendo 2026-11-12 — Promoção da base no kit vinculado

O dialog do kit vinculado mostra a promoção ativa/futura do produto-base, lida pela edge `preco-avulso-kit` (ADR-0200), cujo gate passou a aceitar o módulo `kit_variacao` **ou** `estoque` (leitura somente, escopo por `org_id`). A promoção da base é **informativa**: não altera o preço do kit nem bloqueia a criação. Aprovado pelo Diego em 2026-11-12.

## Adendo 2026-11-12 — Fotos 2 a 7 da base

O kit vinculado deixa de nascer só com a capa: leva também as fotos 2 a 7 do anúncio publicado da base, conforme o ADR-0204 (reuso de `picture_id`, só com a base publicada, sem galeria quando a base está em Revisão). A decisão 6 do adendo de 12/11 do ADR-0200 ("a publicação comum não leva galeria") segue valendo para o kit com variação; o kit vinculado é a exceção, só em `publish-familia-ml`.

## Emenda 2026-11-13 — Categoria sem "Kit", com "Pack"

A Decisão 3 recusava (400) toda categoria cujo `SALE_FORMAT` não tivesse o valor "Kit". A categoria Lápis (`MLB430146`) só oferece "Unidade" e "Pack", e os concorrentes vendem kit nela como Pack. Decisão do Diego (opção A, 13/11):

- `aplicarKitNosAtributos` usa "Kit" quando a categoria o tem; senão usa "Pack". Sem nenhum dos dois, continua recusando.
- Em Pack, `UNITS_PER_PACK` conta o conteúdo (ex.: "Quantidade de lápis", tag `unit_yield`). Quando a base já é um pack, o kit declara **base × N** (12 lápis × 3 = 36). O número da base é passado explicitamente por quem conhece a base (`criar-kit-vinculado`, `criar-kit-variacao`), nunca lido dos atributos do próprio kit, para não multiplicar duas vezes. `definir-categoria-familia` lê a base pela `kit_base_codigo_pai` (mesma org, família não-kit mais recente) e recusa (409) se não conseguir — nunca assume N em Pack (revisão Codex).
- Em "Kit" nada muda: `UNITS_PER_PACK = N`.
- Prova: `POST /items/validate` com a base real da AVIL (02844303, kit de 3, Pack + 36) devolveu só o warning de frete `shipping.lost_me1_by_user`.

## Emenda 2026-11-15 — Obrigatório da categoria que só o operador sabe

A categoria MLB455708 passou a exigir "Conservação do produto" depois que a base publicou. A IA preenche só o que o título e a descrição informam (regra do ADR-0052) e conservação não consta em texto nenhum: medido no modelo real, omitiu 5 de 5 vezes. Retentar não resolve e inventar o valor não é permitido.

Decisão: quando a IA não resolve um obrigatório do kit, o operador escolhe o valor.

- Criação: a edge `criar-kit-vinculado` recusa com `motivo: atributos_faltantes` e devolve `campos`; o diálogo mostra "Complete para criar o kit" e reenvia com `atributos_informados`. O valor só entra em obrigatório ainda vazio e é validado contra o schema da categoria.
- Publicação e Reenviar: `publish-familia-ml` falha na primeira tentativa (erro definitivo, nada vai ao Mercado Livre), grava `atributos_faltantes` e a mensagem diz o que fazer. O kit em erro mostra o mesmo editor da Revisão ("Complete para publicar", edge `atributos-familia`) no diálogo do kit; escolhido o valor, o Reenviar publica.

## Emenda 2026-11-15 — Categoria sem SALE_FORMAT, com "Quantidade de unidades"

A categoria Coloração (`MLB264861`) não tem `SALE_FORMAT` nenhum. A recusa da Decisão 3 bloqueava o kit de 3 da Hairfly (base `00064939`, MLB5563939795). A quantidade nessa categoria é o atributo `UNITS_PER_PACKAGE` ("Quantidade de unidades", nível ITEM, tag `pack_multiplier`). Ele faz o papel do `UNITS_PER_PACK` de outras categorias: "N unidades do produto deste GTIN". Decisão do Diego (15/11):

- `formatoKitDaCategoria` devolve `'unidades'` quando não há "Kit" nem "Pack" e o schema tem `UNITS_PER_PACKAGE` com a tag `pack_multiplier`. Sem a tag, continua recusando (400).
- Nesse modo, `aplicarKitNosAtributos` grava `UNITS_PER_PACKAGE` = N (ou base × N quando a base já é pacote, mesma regra do Pack), não grava `SALE_FORMAT`/`UNITS_PER_PACK`, troca `IS_KIT` para Sim se a base o tiver e escala `NET_WEIGHT` como nos outros modos (o kit de catálogo concorrente "Alfaparf Kit 3+3" declara o peso líquido total).
- `unidadesPorPack` lê `UNITS_PER_PACKAGE` da base quando não há `UNITS_PER_PACK`; `definir-categoria-familia` lê a base também nesse modo.
- Prova: `POST /items/validate` com a base real (kit de 3, `UNITS_PER_PACKAGE=3`, `IS_KIT=Sim`, GTIN da unidade) devolveu só os warnings de frete `shipping.lost_me1_by_user` e `item.shipping.mandatory_free_shipping`.
- Fora do escopo: a projeção de promoções (`resolverPack`) lê só `UNITS_PER_PACK`; para esse kit, `unidades` fica nulo e vale o cadastro do kit, como em qualquer categoria em que o ML não informa a quantidade.

## Emenda 2026-12-30 — Leitura do kit em Pack

A emenda de 13/11 faz o kit em categoria "Pack" declarar **base × N** (4 caixas de 12 lápis = 48), mas `resolverPack` comparava esse número com o `kit_multiplicador` (4) e devolvia `kit_divergente`: o kit ficava sem lucro na Central de Promoções, no painel de Ads, nas Operações e na API de agentes. Cinco anúncios estavam assim.

Decisão do Diego (30/12): a unidade de venda é a da base (a caixa com 12), e o kit são N delas.

- No anúncio **próprio** do kit (vínculo direto ou par de catálogo), `UNITS_PER_PACK` = conteúdo da base × N é reconhecido como o kit de N. Custo, mínimo e medidas são os do cadastro do kit; nada é multiplicado por 48.
- O conteúdo vem da família-base (`kit_base_codigo_pai`, mesma org, não-kit), pela mesma leitura de quem publica (`unidadesPorPack`), nunca do anúncio do kit. Lotes da base que divergem ou não declaram = não sabido.
- Em `SALE_FORMAT=Kit` a regra não se aplica: ali o número conta unidades de venda (48 = 48 caixas).
- Conta que não fecha exatamente, base sem conteúdo ou anúncio que não é o do próprio kit: segue `kit_divergente`. A conferência com o GTIN da base continua: custo da base reajustado sem refletir no kit segue `kit_ambiguo`.
