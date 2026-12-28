# Análise de envio ao Full: desenho

**Data:** 2026-12-28 · **Status:** proposto, aguardando aprovação do Diego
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

## Abordagens

| | Como | Troca | |
|---|---|---|---|
| **A** | Aba "Envio ao Full" no menu Reposição | Reusa a velocidade por SKU e liga a falta em casa à compra. Exige o módulo `reposicao` | **Recomendada** |
| B | Menu próprio "Envio ao Full" | Mais visível, mas repete dados e separa duas decisões que se completam | |
| C | Colunas na tela Estoque | Sem tela nova, mas Estoque é consulta e cadastro e já é densa | |

## Cálculo (função pura em `_shared/reposicao/`)

Entrada: `v` (velocidade final por SKU do `calcularReposicao`, já com dias sem estoque, ofertas, picos, curva e tendência),
estoque em casa, a caminho e a cobertura escolhida (45 ou 60 dias; padrão 60).

1. **Alvo do produto** = maior entre 15 e ⌈Σ v × cobertura⌉. Vale também para produto sem venda.
2. **Divisão:** o alvo é repartido na proporção de `v`, em inteiros, pelo maior resto. Produto sem nenhuma venda: partes iguais
   entre as variações com estoque.
3. **Piso:** toda variação com estoque em casa leva pelo menos 1, porque o que fica em casa para de vender quando o produto entra
   no Full. Com grade grande, a soma pode passar do alvo.
4. **Enviar** = menor entre o ideal da variação e o estoque em casa. O que faltar numa variação **não** é transferido para outra.
5. **Falta** = ideal − casa − a caminho em pedidos de compra, nunca negativa.
6. Variação em "Não repor" com estoque leva só o piso e nunca gera falta. Produto inteiro fora de linha não aparece.

## Produtos sem sugestão (aparecem com o motivo)

- **Já está no Full:** sem o saldo do CD a conta mandaria estoque em dobro. Além disso, venda Full não gera movimento de estoque
  (ADR-0223), então a velocidade cairia a zero. Só volta a ter sugestão com o espelho do ADR-0224.
- **Tem kit:** peça no Full trava o kit (ADR-0223).
- **Logística não lida:** se o ML não respondeu, a tela diz isso e não sugere quantidade.
- Produto sem anúncio publicado não aparece.

## Tela

```
Reposição   [Sugestões] [Pedidos] [Envio ao Full]
Cobertura [60 dias ▾]                         2 produtos · 63 un.  [Copiar lista]
☑ Produto             Vendeu 60d  Ideal  Em casa  Enviar  Falta
☑ ▸ Produto A             45        62      390      62      –
☑ ▸ Produto B             41        72        1       1     71   [Pôr no rascunho]
–   Produto C             18         –       22       –      –   Já está no Full
```

- Ordem: maior giro primeiro. Busca, filtro e colunas no padrão do ADR-0218.
- Ao abrir o produto: grade cor × tamanho, com a quantidade a enviar editável e limitada ao estoque em casa.
- O operador marca os produtos; o total de unidades marcadas fica visível, porque o ML limita o espaço por envio.
- **Copiar lista:** colunas SKU, produto, cor, tamanho e quantidade, separadas por tabulação, para colar em planilha.
- **Pôr no rascunho:** leva a falta para o rascunho de compra do fornecedor. Se o SKU já está no rascunho, fica a maior quantidade.
- Aviso curto quando o número ainda é estimado pela família (poucas vendas), igual ao da aba Sugestões.

## O que muda no código

- Função pura nova com testes e a aba nova no frontend.
- `reposicao` (GET): dois campos por família, `publicado` e `temKit`.
- `status-publicados`: a consulta ao vivo em lote passa a pedir também `shipping` ao ML e devolve se o anúncio está no Full. Hoje
  ela não pede esse campo (só o multiget de propagação pede). Mexe no conector compartilhado: redeployar as funções afetadas.
- **Sem migration, sem tabela nova e sem escrita no ML.** A lista não é guardada: ao sair da tela, os ajustes se perdem.

## Não-objetivos

- Criar o envio, agendar ou gerar etiqueta (a API do ML não permite).
- Descontar o saldo do CD, histórico de envios e reenvio de produto já no Full: dependem do ADR-0224.
- Mover ou baixar estoque da casa.
- Escolher sozinho o que cortar quando o espaço do ML não basta.

## Anti-objetivos

- Obrigar a analisar variação por variação.
- Sugerir mais do que existe em casa.
- Sugerir quantidade para produto que já está no Full sem conhecer o saldo do CD.

## Aceite

- Testes: alvo mínimo, produto sem venda, grade maior que 15, limite da casa, soma dos inteiros, falta com pedido a caminho,
  Não repor, kit, Full e logística não lida.
- Conferir à mão 3 produtos da org piloto contra as vendas e o estoque.
- Decisão registrada em ADR antes do código.

## Fica para o construtor

Nomes de arquivos e componentes, e o reuso do mapa da grade da aba Sugestões.
