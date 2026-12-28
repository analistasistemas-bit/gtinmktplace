# Análise de envio ao Full: desenho

**Data:** 2026-12-28 · **Status:** aprovado pelo Diego em 2026-12-28
**Relacionado:** [ADR-0207](../../decisions/0207-reposicao-de-estoque-e-pedido-de-compra.md) (velocidade por SKU), [ADR-0223](../../decisions/0223-protecao-do-estoque-full.md) (proteção do Full), [ADR-0224](../../decisions/0224-espelho-estoque-casa-cd-full.md) (espelho casa × CD, sem código)

## Intenção

Dizer ao operador quanto mandar ao Full de cada produto, cor e tamanho, pela venda e pelo giro, sem abrir as métricas de
anúncio por anúncio. Boa prática informada pelo Diego: 45 a 60 dias de giro no CD; 10 a 15 unidades para produto sem histórico;
mínimo de 15 a 20 para o que já vende.

**Sucesso:** o operador monta a lista do envio numa tela só e a copia para usar no painel do ML.

## Medido na org piloto (2026-12-28, só leitura)

356 variações publicadas (sem kits) em 24 produtos, 1.226 un. em casa, 229 vendidas em 30 dias. 210 variações sem venda em 60
dias; só 3 com 10 ou mais vendas em 30 dias; maior grade com 52 variações. Mínimo por variação daria 4.072 un.; só o giro de 60
dias, 490 un.

## Decidido pelo Diego

- O mínimo de unidades vale **por produto**, dividido pelo giro de cada variação.
- **Giro:** opções fixas de 30, 60 e 90 dias, com 60 como padrão e recomendado, mais "Personalizado", em que se digita até 120 dias.
- Aba dentro de Reposição, limite do envio digitado e sugestão do ML fora da v1.

## Abordagens

| | Como | Troca | |
|---|---|---|---|
| **A** | Aba "Envio ao Full" no menu Reposição | Reusa a velocidade por SKU e liga a falta em casa à compra. Exige o módulo `reposicao` | **Escolhida** |
| B | Menu próprio "Envio ao Full" | Mais visível, mas repete dados e separa duas decisões que se completam | |
| C | Colunas na tela Estoque | Sem tela nova, mas Estoque é consulta e cadastro e já é densa | |

## Cálculo (função pura em `_shared/reposicao/`)

Entrada: `v` (velocidade final por SKU do `calcularReposicao`, já com dias sem estoque, ofertas, picos, curva e tendência),
estoque em casa, a caminho e o giro escolhido em dias (30, 60, 90 ou personalizado de 1 a 120, inteiro; padrão 60).

1. **Alvo do produto** = maior entre 15 e ⌈Σ v × cobertura⌉. Vale também para produto sem venda.
2. **Divisão:** o alvo é repartido na proporção de `v`, em inteiros, pelo maior resto. Produto sem nenhuma venda: partes iguais
   entre as variações com estoque.
3. **Piso:** toda variação com estoque em casa leva pelo menos 1, porque o que fica em casa para de vender quando o produto entra
   no Full. Com grade grande, a soma pode passar do alvo.
4. **Enviar** = menor entre o ideal da variação e o estoque em casa. O que faltar numa variação **não** é transferido para outra.
5. **Falta** = parte do giro (sem o mínimo de 15 nem o piso) − casa − a caminho em pedidos de compra, nunca negativa. O mínimo
   existe para dar relevância com o que já há em casa; não manda comprar produto que não gira.
6. Variação em "Não repor" com estoque leva só o piso e nunca gera falta. Produto inteiro fora de linha não aparece.

## Produtos sem sugestão (aparecem com o motivo)

- **Já está no Full:** sem o saldo do CD a conta mandaria estoque em dobro. Além disso, venda Full não gera movimento de estoque
  (ADR-0223), então a velocidade cairia a zero. Volta a ter sugestão com o espelho do ADR-0224 ou
  com o saldo da API de reposição do ML, depois de conferido com saldo real.
- **Tem kit:** peça no Full trava o kit (ADR-0223).
- **Logística não lida:** se o ML não respondeu, a tela diz isso e não sugere quantidade.
- Produto sem anúncio publicado não aparece.

## Tela

```
Reposição   [Sugestões] [Pedidos] [Envio ao Full]
Giro [30] [60 recomendado] [90] [Personalizado]   2 produtos · 63 un.  [Copiar lista]
☑ Produto             Vendeu 60d  Ideal  Em casa  Enviar  Falta
☑ ▸ Produto A             45        62      390      62      –
☑ ▸ Produto B             41        72        1       1     71   [Pôr no rascunho]
–   Produto C             18         –       22       –      –   Já está no Full
```

- **Giro:** vale para todos os produtos e recalcula na hora. "Personalizado" abre um campo de 1 a 120; valor inválido não é aplicado
  e a tela diz o intervalo aceito. A escolha fica lembrada no navegador.
- Ordem: maior giro primeiro. Busca, filtros (Situação e Fornecedor) e Exibição no padrão do ADR-0218; views salvas ficam para depois.
- Ao abrir o produto: grade cor × tamanho, com a quantidade a enviar editável e limitada ao estoque em casa. O ajuste continua valendo se o giro mudar; "Voltar à
  sugestão" desfaz.
- O operador marca os produtos e o total de unidades marcadas fica visível.
- **Limite do envio:** campo em que o operador digita o "Você pode enviar até N un." do painel do ML (não encontramos esse número
  na API). Uma barra mostra marcadas × limite; acima dele, a tela avisa quantas unidades cortar. O valor fica lembrado no
  navegador. Campo vazio = sem barra. Passar do limite não bloqueia a cópia.
- **Copiar lista:** colunas SKU, produto, cor, tamanho e quantidade, separadas por tabulação, para colar em planilha.
- **Pôr no rascunho:** leva a falta para o rascunho de compra do fornecedor. Se o SKU já está no rascunho, fica a maior quantidade.
- Aviso curto quando o número ainda é estimado pela família (poucas vendas), igual ao da aba Sugestões.

## O que muda no código

- Função pura nova com testes e a aba nova no frontend.
- `reposicao`: leitura nova `GET ?visao=full`, que devolve a situação de cada produto publicado (`fora`, `full`, `kit` ou
  `nao_lida`), com a logística lida ao vivo pelo `_shared/ml/logisticas.ts` do ADR-0223. O GET atual não muda e nenhuma outra
  função é redeployada.
- **Sem migration, sem tabela nova e sem escrita no ML.** A lista não é guardada: ao sair da tela, os ajustes se perdem.

## API de reposição do ML (testada na org piloto em 2026-12-28: 3 GETs, só leitura)

`GET /marketplace/fbm/sellers/{seller_id}/user-products/replenishment?country=BR` respondeu 200, com o mesmo código e a mesma
sugestão que o painel mostra. Por User Product traz `inventory_id`, `stock.total_stock`, urgência, vendas no Full por semana e
`recommendation.suggested_quantity`.

- **Só há recomendação para item com `inventory_id`:** 3 dos 20 itens lidos (a org tem 364). Os outros 344 não foram lidos.
- **A sugestão não considera o estoque da casa:** as 3 variações com sugestão (3, 4 e 2 un.) têm zero em casa.
- **Nenhum campo de espaço ou limite do vendedor** na resposta.
- `shipping_urgency=URGENT,THIS_WEEK` voltou vazio, embora existam itens `URGENT`: não usar esse filtro.
- Página de 20 itens; `limit=100` dá HTTP 400 (máximo não medido). A loja inteira custa cerca de 19 consultas com 20 por página.
- Os 20 `user_product_id` casaram com SKUs do app.

**Decisão:** a sugestão do ML fica **fora da v1**. No primeiro envio ela cobre poucos itens e ignora a casa. Depois do
primeiro envio, `total_stock` e as vendas no Full podem liberar a sugestão para produto que já está no Full. Falta ver esses campos
com saldo real: nos itens lidos, o saldo era zero.

## Não-objetivos

- Mostrar a sugestão do ML na v1 (ver a seção acima).

- Criar o envio, agendar ou gerar etiqueta (a API do ML não permite).
- Descontar o saldo do CD, histórico de envios e reenvio de produto já no Full: dependem do
  ADR-0224 ou da API de reposição do ML.
- Mover ou baixar estoque da casa.
- Escolher sozinho o que cortar quando o espaço do ML não basta.

## Anti-objetivos

- Obrigar a analisar variação por variação.
- Sugerir mais do que existe em casa.
- Sugerir quantidade para produto que já está no Full sem conhecer o saldo do CD.

## Aceite

- Testes: alvo mínimo, produto sem venda, grade maior que 15, limite da casa, soma dos inteiros, falta com pedido a caminho,
  Não repor, kit, Full, logística não lida e limite do envio (vazio, abaixo e acima).
- Conferir à mão 3 produtos da org piloto contra as vendas e o estoque.
- Decisão registrada em ADR antes do código.

## Fica para o construtor

Nomes de arquivos e componentes, e o reuso do mapa da grade da aba Sugestões.
