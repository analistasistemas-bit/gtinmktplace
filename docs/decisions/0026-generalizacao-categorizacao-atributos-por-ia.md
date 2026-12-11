# ADR-0026: Generalização da categorização e atributos por IA (resolução híbrida + schema dinâmico)

**Status:** Aceito (detalhado no início dos épicos E3/E4)
**Data:** 2026-06-13 (stub) · 2026-06-14 (detalhado, escopo E3/E4)
**Decisores:** Diego
**Relaciona:** [evolução SaaS multicanal](../superpowers/specs/2026-06-13-evolucao-saas-multicanal-design.md) (E3/E4); estende ADR-0009/0022 (categoria determinística); a taxonomia canônica fica para o ADR do E5 (2º canal)

## Contexto

A categorização atual é determinística por nicho (regex `linha|fita|botão|cola` → categoria MLB fixa +
atributos hard-coded por tipo em `_shared/categoria/atributos.ts`). Funciona porque o domínio é fechado
(aviamentos). Para vender "qualquer produto de qualquer segmento" é preciso generalizar **sem perder a
precisão atual** (zero regressão nos aviamentos) e **sem alucinar atributos**.

## Decisão de escopo (brainstorming 2026-06-14)

A direção do stub previa **4 camadas**, incluindo uma **taxonomia canônica** (Shopify ~12k) + tabela
`mapping_categoria_canal`. Decisão: **adiar a taxonomia canônica para o E5** (2º canal). Ela só rende
quando há ≥2 marketplaces para mapear entre si (problema N×M); com **um único canal (ML)**, o preditor
nativo do ML (`domain_discovery`) já devolve a categoria-folha diretamente. Adotar a taxonomia agora seria
indireção sem retorno (YAGNI). Aplica [[feedback_pragmatic_speed]].

Portanto o trabalho fica em **duas camadas**, divididas em dois épicos:

- **E3 — Resolução de categoria + schema dinâmico de atributos** (este ciclo): saber *qual categoria* e
  *quais atributos são obrigatórios*, para qualquer produto, sem código novo por nicho.
- **E4 — Preenchimento de valores de atributo por IA (closed-set) + validação** (ciclo seguinte): preencher
  *com quais valores*, escolhendo dentro da lista permitida da categoria, sem alucinar.

## Decisão técnica — E3

### 1. Resolução de categoria em camadas (primeira que vencer manda)
1. **Override determinístico por vertical.** O `detectarTipoAviamento` atual vira um "registro de overrides
   plugável": casou um tipo conhecido → categoria-folha fixa do override (`origem='regex'`,
   confiança alta). **Zero regressão** nos aviamentos.
2. **Preditor nativo do ML.** `GET /sites/MLB/domain_discovery/search?limit=8&q={nome}` devolve um array
   **ordenado por relevância** de `{domain_id, domain_name, category_id, category_name}`; o topo é a melhor
   categoria-folha (`origem='preditor'`, confiança média). Cache no Redis por query normalizada.
3. **LLM-texto como desempate** — só quando o override não casa **e** o preditor devolve candidatos
   genuinamente ambíguos (≥2 *domains* distintos sem vencedor claro). O LLM recebe nome+descrição e
   **escolhe dentro do closed-set** das categorias que o `domain_discovery` retornou — **nunca inventa
   `category_id`** (`origem='ia'`, confiança baixa).
4. **Fallback manual.** `domain_discovery` vazio ou tudo falhou → `outro`; o operador escolhe na Revisão
   (`definir-categoria-familia`, já existe), `origem='manual'`.

### 2. Schema dinâmico de atributos
`GET /categories/{id}/attributes` devolve `[{id, name, tags:{required, conditional_required,
catalog_required, variation_attribute,…}, values:[{id,name}], value_type}]`. Lido por categoria e
**cacheado no Redis**. `atributosFaltantes` ganha versão **genérica**: compara os atributos que temos
contra os `required` (e os `conditional_required` que já tratamos, ex.: GTIN/EMPTY_GTIN_REASON) lidos da
API — não mais hard-coded por tipo. No E3 os obrigatórios faltantes são apenas **exibidos** na Revisão; o
preenchimento por IA é o E4.

### 3. Persistência (aditiva mínima)
- Migration aditiva: `ALTER TYPE tipo_origem ADD VALUE 'preditor'`.
- Reusa `familias.categoria_ml_id`, `familias.tipo_origem`, `familias.atributos_ml`.
- Duas colunas aditivas que servem direto ao critério de saída do E3 (exibir categoria + obrigatórios na
  Revisão): `familias.categoria_nome` (text, nome humano — rótulo do override **ou** `category_name` do
  preditor) e `familias.atributos_faltantes` (jsonb, nomes dos atributos `required` ainda não preenchidos,
  snapshot do processamento).
- **Sem coluna de confiança** — derivada de `tipo_origem` no front (regex=alta, preditor=média, ia=baixa).
  YAGNI.

## Decisão técnica — E4 (direção; detalhada no spec do E4)
- LLM extrai `value_id`/`value_name` **escolhendo dentro de `values[]`** (closed-set) da categoria.
- `montarAtributosML` generaliza de "por tipo fixo" para "registro de overrides por vertical + schema
  dinâmico"; aviamentos seguem 100% determinísticos → zero regressão.
- `atributosFaltantes` vira validador genérico contra os `required` lidos da API; correção fuzzy para o
  valor permitido mais próximo; defaults seguros (como o `IS_DOUBLE_FACE='Não'` atual).
- UI: selo "categoria/atributo sugerido por IA — confirme" na Revisão; seletor manual permanece como
  escape hatch universal; registrar `tipo_origem` + confiança; correções do operador vão para fila humana
  (não auto-treino).

## Validação com token real (probe descartável 2026-06-14)
- `domain_discovery/search` em **PT-BR** (sem necessidade do inglês do global-selling): caneta→`MLB44014`,
  furadeira→`MLB189007`, shampoo→`MLB1265`, caderno→`MLB105305`. Array ordenado, topo correto.
- O preditor **concorda com os overrides**: "fita cetim…" → `MLB255054` (mesmo ID que o override hard-coda).
- `/categories/MLB189007/attributes`: 90 atributos; obrigatórios reais BRAND+MODEL (texto livre), VOLTAGE
  (closed-set 21 valores, `allow_variations`), GTIN/EMPTY_GTIN_REASON (`conditional_required`).

## Questões em aberto resolvidas
- **Taxonomia canônica?** Adiada para o E5 (multicanal). E3/E4 usam o preditor do ML direto.
- **Idioma/endpoint do preditor?** `GET /sites/MLB/domain_discovery/search?q=` em PT-BR, validado.
- **Custo/latência de IA?** Overrides resolvem verticais conhecidas a custo zero; preditor é um GET barato
  cacheado; LLM só como desempate raro (E3) e preenchimento closed-set (E4). Vision adiado (E4/ambiguidade).

## Consequências
- Aceita qualquer produto no ML sem código novo por nicho. Revisão humana segue como gate final.
- Overrides e IDs do canal são **cache verificável**, não verdade eterna (ML recategoriza desde 29/10/2025);
  o preditor nativo alinha com isso. Monitorar status pós-publicação.
- A taxonomia canônica continua sendo pré-requisito do mapeamento N×M e entra no E5.

## Emenda 2026-10-17 — desempate vê o caminho da categoria e o gênero do produto

**Caso:** short adulto masculino (00000010, org Zaven). O `domain_discovery` devolveu 1º `MLB188064`
(Bermudas e Shorts) e 2º `MLB278065` (Bebês › Roupas de Bebê › Shorts), os dois no domínio `MLB-SHORTS`.
O prompt do desempate só mostrava "domínio > folha" ("Shorts > Bermudas e Shorts" × "Shorts > Shorts"),
sem o público, e a IA escolheu o de bebê. Categorias-irmãs do mesmo domínio diferem por público
(adulto/infantil/bebê/gestante), e isso é sistemático em vestuário.

**Decisão:**
- Quando o desempate roda, cada candidato passa a aparecer com o **caminho completo**
  (`GET /categories/{id}` público → `path_from_root[].name` unido por " > "). A leitura é em paralelo, com
  cache no Redis (`catpath:{id}`, 30 dias) e orçamento total de ~3 s. Uma falha num candidato deixa só
  aquele com a linha antiga "domínio > folha", e a falha nunca impede a chamada ao LLM.
- O prompt passa a levar o **gênero cadastrado** (`familias.genero`) com o público explícito:
  masculino/feminino/unissex = adulto; meninos/meninas/sem gênero infantil = infantil. Leva também a
  instrução de respeitar o público mostrado nos caminhos e no gênero.
- **Sem veto determinístico.** Um veto por "mesmo domínio" erraria no sentido inverso (ex.: "Short bebê"
  com o adulto em 1º), então a IA continua livre para corrigir nas duas direções.
- O fallback por nome do catálogo do concorrente (process-familia, lote #27) aplicava o 1º específico
  sem desempate. Agora ele passa pelo **mesmo** desempate (`escolherEntreCandidatos`). Abstenção, só
  genérico ou falha mantêm o resultado textual, como antes.
- A pista forte de vertical (ferramenta elétrica) não muda.

## Emenda 2026-11-07 — resgate de categoria pela busca textual no catálogo

**Caso:** família 00000204, "EUCERIN DUO PACK AQUAPHOR 18G", sem descrição. O `domain_discovery` trouxe
só Protetores solares e a IA se absteve (3 de 3). O resgate pelo nome do catálogo não rodou porque o EAN
saiu do catálogo do ML (`product_identifier` com total 0). A família ficou sem categoria, o preço pulou
comissão e frete, e a Revisão mostrou prejuízo.

**Decisão:** quando o resultado é manual ou genérico e não há nome de catálogo por GTIN, buscar fichas por
texto (`/products/search?q=`) e usar essas fichas só como pista de categoria:
- aceita no máximo 5 fichas que compartilhem 2 ou mais palavras de 4+ letras com o nome;
- roda o preditor no nome de cada ficha e mantém só candidatos do domínio dessas fichas;
- passa pelo mesmo desempate, mas exige escolha confirmada pela IA. Abstenção ou falha técnica mantêm o
  resultado textual.

As fichas achadas por texto **não** contam como concorrência (ADR-0014).

**Medição (gpt-4.1-mini):** o caso real deu `MLB1262` em 5 de 5, e um nome sem sentido seguiu manual. Sem
os dois filtros, o caso real ia para creme de bebê em 5 de 5 e o nome sem sentido para Kits de Ferramentas.
Em 24 famílias reais: 17 iguais à categoria final, 3 diferentes e 4 sem candidato. O resgate só roda em
famílias que ficariam sem categoria, e a Revisão continua sendo o portão final.

## Emenda 2026-12-10: kit de costura fora do override de aviamentos

"KIT COSTURA …" casava o termo `costura` e ia para Fios e Cadarços (`MLB270273`); o ML finalizou um anúncio por categoria incorreta. "Kit (de/para) costura" no nome agora não casa override nenhum, e o preditor decide (nos dois nomes reais, o topo é Kits de Costura, `MLB277581`). "Kit linha de costura" continua linha. Anúncios já publicados não mudam de categoria.

## Emenda 2026-12-11: override só com o aval do preditor e trava de categoria antes do CREATE

A exceção de ontem para "kit de costura" não bastou: a família já gravada com Fios e Cadarços foi republicada pelo "Corrigir e republicar" (que não reprocessa a categoria) e finalizada de novo. Uma medição nas famílias publicadas mostrou a mesma classe de erro em outros aviamentos: o termo genérico do override mandava "fita adesiva", "fita métrica" e "fita refletiva" para Fitas de Cetim e "remendo" para Fios e Cadarços.

1. **Override com aval.** O override por termo vale só se a categoria dele estiver entre os candidatos do preditor (busca pelo nome e pela query limpa); nesse caso a origem gravada é `preditor`. Preditor sem nenhum candidato mantém o override com origem `regex` (resiliência de sempre). Fora disso, segue o fluxo normal: pista forte, genéricos, desempate LLM (que pode se abster e deixar a escolha manual) e topo específico.
2. **Trava antes do CREATE no ML** (`_shared/publicacao/trava-categoria.ts`, em `publicar-familias`, ao lado da trava de oferta). Confere só a categoria que nunca teve o aval do preditor: origem `regex` ou vazia (legado). `preditor`, `ia` e `generico` saíram da lista do preditor no processamento (inclusive pela query limpa ou pelo resgate por catálogo); `manual` é a escolha do operador no seletor ou no diálogo do kit vinculado, a confirmação humana. Só família em CREATE sem nada publicado no ML: retomada de CREATE parcial e partição nova do split ficam fora. A trava recusa antes de reservar quando título e nome responderam e nenhuma das duas buscas sugere a categoria, com o nome do produto e a sugestão do ML. Cobre "Corrigir e republicar", que volta a família a CREATE com a categoria antiga. Escolher de novo a mesma categoria no seletor libera. A trava consulta o domain_discovery direto, sem o cache de 30 dias (não recusa com lista velha), e só as famílias que a trava de oferta liberou. Consulta lenta (5 s, cancelada) ou vazia, erro, ou orçamento de 15 s esgotado (contado da entrada, inclui conexão e token) libera; sem conexão ou token também. No processamento, o preditor deixa de guardar e de ler `[]` no cache, que antes calava a busca por 30 dias. UPDATE não é conferido (trocar categoria de publicado fica fora do app), nem o encadeamento do kit vinculado depois da base (categoria da base ou do operador).

Limites aceitos: o preditor devolve até 8 candidatos por busca, então uma categoria certa e pouco comum pode ser recusada uma vez, e o operador confirma no seletor. Na medição, das famílias publicadas com origem `regex` ou vazia, cerca de 1 em 5 ficaria fora das sugestões; quase todas tinham categoria de fato duvidosa (fita adesiva em Fitas de Cetim, remendo em Fios e Cadarços).
