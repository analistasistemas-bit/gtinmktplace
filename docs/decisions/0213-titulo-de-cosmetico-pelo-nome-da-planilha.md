# ADR-0213 — Título de cosmético ancorado no nome da planilha

**Status:** Aceito (2026-12-04). Design aprovado pelo Diego em 03/12; censo aprovado em 04/12 (armarinho e roupas: 0 mudanças); revisão independente Codex gpt-6.2-sol high aprovada após 2 ondas de correção; no ar desde 2026-12-04 09:56 BRT (main `f3afc5e5`; process-familia v244, regenerar-copy-familia v87, gerar-texto-kit v10).
**Decisores:** Diego
**Refina:** [ADR-0099](0099-titulo-padrao-mercado-livre.md) (título por slots), só para a categoria de cosmético definida abaixo. Fora dela, o ADR-0099 vale sem mudança.
**Relacionadas:** [ADR-0044](0044-cor-no-titulo-mono-cor.md) (emenda 2026-12-02, fase 1 deste trabalho), [ADR-0198](0198-identidade-do-produto-no-titulo.md).
**Classificação:** MODERADA (regra de negócio em módulo compartilhado; sem migration, sem dado financeiro). Revisão independente antes do merge.
**Design:** [`docs/superpowers/specs/2026-12-03-titulo-beleza-nome-planilha-design.md`](../superpowers/specs/2026-12-03-titulo-beleza-nome-planilha-design.md)

## Contexto

O título por slots (ADR-0099) foi desenhado para armarinho e adaptado para roupas. Em cosméticos ele desmonta o
nome cadastrado e remonta mal: boxes diferentes viram o mesmo "Box Shampoo e Condicionador"; "Pó Descolorante
desColore Camomila 20g" perde linha e variante; "Condicionador Cachos Cachos Supremos"; sobras como "Cada" e
"para Cabelos"; benefício que não está no nome; código de coloração perdido. Em cosmético, o nome cadastrado já
traz o que distingue o produto (linha, variante, volume).

## Decisão

1. **Recorte (o "ramo" vem da categoria, não da organização):** família cuja categoria final do ML tem raiz
   `MLB1246` (Beleza e Cuidado Pessoal), com schema lido e **sem** `COLOR`/`MAIN_COLOR`. `HAIR_TONE`
   (coloração) entra. Fora do recorte — inclusive raiz ou schema não lidos, família de kit e grade — o caminho
   do ADR-0099 roda exatamente como hoje.
2. **Título = nome da planilha + normalização determinística** (`tituloBeleza`, função pura): tira promoção;
   desembrulha parênteses; trata o separador " - " (tipo à direita vai para a frente; senão vira espaço);
   acerta caixa (siglas de lista curta e palavras de caixa mista preservadas; tokens com dígito intactos);
   remove palavra repetida em sequência; acrescenta peso/volume só quando ancorado no texto da planilha; acima
   de 60 caracteres tira termos de uma lista curta de dispensáveis. Sem chamada de IA nova e sem inserir marca
   que o nome não traz. Regras finais, acrescentadas após o censo:
   - conectores ficam sempre em minúsculas, exceto na primeira palavra; os de 1 letra ("a", "o") mantêm a caixa
     do nome ("Vitamina A"); "e" é sempre minúsculo;
   - siglas (SOS, BTX, FPS, UV) saem em maiúsculas em qualquer caixa de entrada;
   - devolve nulo quando a primeira palavra do resultado não é palavra do slot `produto` da IA (nome que começa
     pela marca segue o caminho atual);
   - o peso/volume só é acrescentado quando aparece exatamente uma vez em nome + descrição.
3. **Saída segura:** quando o nome não serve (vazio, curto demais, não descreve o produto, não cabe em 60), a
   função devolve nulo e o título sai pelo caminho do ADR-0099.
4. **Mesma regra na geração e na regeneração** de copy.
5. **Descrição:** em família do recorte, o cabeçalho da introdução 🧵 (linha de costura) vira 🧴 (não em grade), depois da formatação. As listas de cabeçalho
   do formatador e do kit ficam como estavam (🧴 fora delas, para não mudar descrição de outro ramo); no texto de kit,
   🧴 só é introdução quando a base não tem nenhuma linha 🧵.
6. **Não retroativo:** publicados mudam só por "Regenerar copy" + "Atualizar", com revisão humana.

## Alternativas descartadas

- **Slots com ordem própria para Beleza:** continua dependendo da extração da IA e mexe em guards
  compartilhados com armarinho.
- **Prompt de IA específico por ramo:** saída variável; a categoria só existe depois da copy no CREATE.
- **Ramo como campo da organização:** exige cadastro e falha em loja que vende de tudo; a categoria acompanha
  o produto.

## Consequências

- Armarinho e roupas: nenhuma mudança (golden atual intacto; censo exige 0 diferenças para essas organizações).
- As 15 famílias de franja de armarinho classificadas em "Perucas e Apliques > Franjas" ficam fora (categoria
  com `COLOR`).
- A raiz da categoria passa a ser lida para toda família com categoria (cache `catraiz:{id}` de 30 dias,
  prazo com retorno ao caminho atual).
- Título de cosmético passa a depender da qualidade do nome cadastrado; nome ruim cai no caminho atual e a
  revisão humana continua sendo a última trava.
- Antes do merge: tabela do censo (título atual × novo) aprovada pelo Diego.
- Schema e raiz passam a ser lidos para toda família não-kit com categoria, nos dois handlers (`process-familia` e
  `regenerar-copy-familia`; até 4 s, falha volta ao caminho atual); latência extra só com cache frio.
- A marca não é inserida quando ausente do nome (continua no atributo BRAND) — decidido com o censo.
- O texto de kit (`gerar-texto-kit`) mantém o emoji de introdução da base.
