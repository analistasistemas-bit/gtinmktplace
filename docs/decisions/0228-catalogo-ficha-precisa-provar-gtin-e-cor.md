# ADR-0228 — Ficha de catálogo precisa provar o GTIN e não pode divergir na cor

**Status:** Aceito — no ar 18/12/2026 (main dcacd9322, 50 edges redeployadas)
**Data:** 2026-12-18
**Decisor:** Diego
**Relacionado:** [ADR-0021](0021-vinculacao-automatica-ao-catalogo-ml.md) (vinculação ao catálogo e trava
pós-incidente de kit/metragem), ADR-0036 (alerta de catálogo sem ficha), ADR-0088 (User Products).

## Contexto

Em 17/12/2026 um comprador levou a cor "Verde Candy 2676" de uma linha de crochê que o vendedor não tinha
(estoque 0, cor fora do anúncio). A venda saiu de um anúncio de catálogo que é a cópia da variação
**Hortelã 5807** (`item_relations` + `stock_relation: 1`, estoque espelhado da Hortelã), ligada à ficha
`MLB70092587` ("... Cor 2676 - Verde Candy"). A ficha certa do GTIN da Hortelã é `MLB34176162`.

Uma leitura dos 256 anúncios de catálogo da mesma conta achou mais 3 casos de ficha de outra cor vendendo o
estoque da nossa cor (Azul-marinho → "Vinho", Preto 219 → "Bege 236", Prata 084 → "Branco"), com dezenas de
vendas. Em pelo menos dois deles o próprio PubliAI gravou o vínculo (`catalog_listing_id` + `catalog_product_id`
da ficha errada).

Causas no código (`_shared/ml/catalogo.ts`):

1. A ficha do opt-in vinha de `products/search?product_identifier=<GTIN>` pegando `results[0]`, sem conferir se a
   ficha carrega o GTIN pedido. A busca do ML devolve fichas que **não** têm o GTIN (medido: o GTIN de uma fita de
   22 mm devolve ficha de 15 mm; o de outras cores não devolve nada hoje).
2. `fichaEquivalente` comparava domínio, kit/formato e metragem, **não a cor**.
3. Sem equivalência avaliada (busca vazia), `decidirAcaoCatalogo` ainda devolvia `optin` com o
   `catalog_product_id` salvo de uma rodada anterior.
4. `ALREADY_OPTED_IN`/`FLEX_PRODUCT` viravam `vinculado` sem olhar qual ficha estava ligada; o catálogo criado
   pelo próprio ML (UP) passava só pela trava de kit/metragem.

## Decisão

Princípio: **na dúvida, não vincula** — e vínculo existente que diverge vira `ficha_divergente` com alerta.

1. **Opt-in só com prova de GTIN.** A ficha candidata é a que traz, no atributo `GTIN` da resposta da busca, o
   GTIN da nossa variação (comparado só por dígitos, sem zeros à esquerda). Nenhuma com o GTIN → `sem_produto`.
   Mais de uma equivalente → `ficha_divergente` (ambígua). A busca de sugestão de categoria
   (`process-familia`) segue usando a função antiga: ela não vincula nada.
2. **Cor no `fichaEquivalente`** (`corCompativel`), quando os dois lados têm cor:
   - os dois com código numérico ("5807" × "2676") → os códigos precisam coincidir;
   - sem código e ficha com GTIN provado → passa (o GTIN é a identidade do fabricante; "Rosa" × "Goiaba",
     "Cru" × "Off White" são grafias do mesmo produto);
   - sem código e sem GTIN provado → as palavras da cor precisam ter interseção; "outra"/"única" não contam.
   Calibrado nos 256 pares reais: reprova os 4 casos do incidente e mais 1 (ficha com o nosso GTIN e outro
   código de cor), aprova os demais.
3. **Equivalência ausente nunca autoriza opt-in** (`decidirAcaoCatalogo`).
4. **Vínculo existente é conferido nas rodadas que o app já roda** (publicar/atualizar/vincular), sem varredura
   periódica: `ALREADY_OPTED_IN` lê a ficha pelo User Product da variação (`/user-products/{id}` →
   `catalog_product_id` → `/products/{id}` → `COLOR`), e o catálogo automático do ML (UP) passa pela mesma trava
   com a cor. `/products/{id}` não expõe GTIN, então ali a cor é o sinal (a busca por GTIN entra só para provar
   quando a cor é ambígua). Leitura que falha → `pendente` (retentável), nunca `vinculado` às cegas.
   `FLEX_PRODUCT` segue aceito: a ficha é criada a partir do nosso próprio item.
5. Detecção **não** fecha anúncio sozinha: grava `ficha_divergente` e cai no alerta existente (ADR-0036). Fechar a
   cópia de catálogo é ação humana.

6. **Leitura que falha nunca vira decisão** (revisão Codex r1): busca por GTIN com HTTP/rede falho é `pendente` e
   não limpa o `catalog_product_id`; leitura do item ou da ficha que falha → `pendente`, sem cair no fluxo de
   elegibilidade (onde `FLEX_PRODUCT` vinculava às cegas).
7. **Cópia já gravada também é conferida** (`catalog_listing_id` → `/items/{cópia}` → ficha), sem novo POST.
8. **Código de cor por conjunto igual**: um número em comum ("linha 100") não prova a cor. GTIN da ficha é
   comparado pelo valor inteiro (aceita espaços), lista só por `,`/`;`/`|`.
9. **Cópia relacionada casada pela variação**: no Legacy, só grava a cópia cuja própria relação aponta para
   {nosso item, nossa variação} — `item_relations[0]` podia ser a de outra cor, e o faturamento resolve SKU/EAN
   pela cópia gravada.
10. O radar do Pulse (`pulse-coletar`) segue com a trava sem cor: ele só classifica ficha para acompanhamento de
    mercado, não vincula, não grava em `variacoes` nem alerta.

11. **Vínculo existente divergente tem alerta próprio** (revisão Codex r2): vai em `vinculos_divergentes`, com a
    orientação de pausar/encerrar só a cópia; fica fora do alerta no-match ("publicar no catálogo"). Conferência
    que passa regrava `vinculado` e limpa o erro antigo. Sem os atributos do anúncio ou sem as variações no banco,
    nenhuma decisão é tomada (pendente / retry). A busca por GTIN só roda quando a prova pode mudar o resultado.
12. **Cópia sem relação legível**: no Legacy o principal pode vir com `item_relations` vazio; aí o vínculo fica
    `vinculado` sem `catalog_listing_id` (como antes desta mudança). A ficha continua conferida a cada rodada
    pelo User Product da variação, e o vínculo fiscal da cópia segue com a revarredura da emenda ADR-0135.

13. **Revisão Codex r3**: a cópia gravada só é conferida se a relação dela aponta para {nosso item, nossa
    variação} (senão o id é limpo e o fluxo normal segue); no UP, MLB gravado igual ao próprio item é catálogo
    automático (alerta "corrigir o anúncio"). A cor é o ÚLTIMO teste de `fichaEquivalente` (kit/formato/metragem
    não ficam escondidos atrás de busca por GTIN que falhou). MLB da cópia é dado opcional (falha → null, a
    divergência fica). Filho UP sem linha em `variacoes` → pendente. Alerta de vínculo divergente sai na hora
    (mesmo reagendando), só para divergência nova (dedupe pelo status gravado); linha com cópia nunca entra no
    alerta no-match.

14. **Revisão Fable 5.2 r4** (trava central aprovada: nenhum caminho vincula ficha de outra cor). Ajustes: dedupe do
    alerta pela mensagem gravada (a recusa de opt-in grava o mesmo status+ficha e não pode silenciar a cópia
    criada depois); divergência só por grafia da cor, sem prova de GTIN possível, é `incerta` e o alerta pede
    para conferir em vez de mandar encerrar; "TAM …" em `variacoes.cor` não é comparado; cópia `closed` libera
    a variação para o fluxo normal (opt-in na ficha certa); relação vazia na cópia não descarta o id; erro no
    select de variações do Legacy propaga.
    Riscos aceitos: (a) resposta 200 sem `catalog_product_id` ou cópia 404 contam como pendente (alerta no fim
    do backoff); (b) uma palavra de cor em comum aprova sem prova ("Azul Marinho" × "Azul Claro"), decisão do
    item 2; (c) alerta que falha no Telegram ou cai em rodada silenciosa não é reenviado — o `catalog_erro`
    fica na tela da família.

## Consequências

- Cor sem ficha com o GTIN deixa de competir no catálogo (antes podia ser ligada a ficha errada). Em domínio
  `catalog_required` o ML pode pausar a oferta por falta de ficha — preferível a vender cor errada.
- Até 2 leituras a mais por variação já vinculada em cada rodada de catálogo (a busca por GTIN só quando a cor é
  ambígua). No UP, a leitura do item passou a ser uma só (antes duas).
- Fica de fora (fase 2, já aprovada): conferir vínculos que o ML cria em anúncio parado, pela notificação
  `items` do ML, sem varredura periódica.
- Remediação dos casos já errados: fechar só a cópia de catálogo, com leitura antes e depois, depois desta trava
  em produção (fechar antes faria a rodada seguinte refazer o opt-in na ficha errada).
