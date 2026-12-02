# ADR-0212 — Preço mínimo de venda como significado da coluna PRECO, por organização

**Status:** Proposto (2026-12-02). Decisões fechadas com Diego em sessão de grilling; implementação pendente.
**Decisores:** Diego
**Refina:** [ADR-0020](0020-estrategia-de-preco-liquido-minimo.md) (PRECO = líquido mínimo), só para as organizações com o parâmetro ligado.
**Classificação:** CRÍTICA (migration + caminho de preço em promoção no marketplace). Revisão independente obrigatória antes do merge.

## Contexto

Pelo ADR-0020, a coluna `PRECO` da planilha (`variacoes.preco`) é o **líquido mínimo**: o menor valor que a
organização aceita receber depois de comissão, frete e imposto. Todo semáforo (🟢/🟡/🔴) compara o líquido com
esse piso.

Uma organização cliente preenche `PRECO` com outro significado: o **preço mínimo de venda** no Mercado Livre,
ou seja, o menor preço que o comprador pode pagar. Medido pelo líquido, o "até onde ir" das promoções para
bem acima da tabela dela, e o operador não sabe até onde descer. Além disso, o resumo gerencial conta como
"abaixo do mínimo" vendas que estão dentro da tabela.

## Decisão

1. **Parâmetro por organização**: `configuracoes.piso_planilha` assume `'liquido'` (padrão, comportamento atual)
   ou `'preco_venda'`. Só o administrador da plataforma liga ou desliga, na Central de controle, na tela da
   organização. A organização não vê a chave. Desligar volta ao ADR-0020 sem mexer em dado.
2. **Comparação no modo `preco_venda`**: o classificador recebe o preço pago **e** o líquido, nesta ordem:
   🔴 se líquido < `CUSTO` (igual ao modo padrão, sempre checado primeiro); 🟢 se preço pago ≥ `PRECO`;
   senão 🟡. Ficam no mesmo ponto as três cópias que existem hoje (front, `_shared/preco/semaforo.ts`,
   `promocoes/projecao.ts`), cobertas pelo teste de paridade. O fallback `piso ?? custo` não pode comparar
   preço com custo: sem `PRECO` cadastrado, só o 🔴 pelo líquido vale.
3. **Promoções, "até onde ir"**: o limite é o maior entre (a) `PRECO`, comparado direto com o preço, sem
   gross-up; e (b) o menor preço cujo líquido cobre o custo, calculado pelo ponto fixo de tarifa que já
   existe e só nessa parte. Tudo dentro da faixa do ML. Se `PRECO` passa do topo da faixa
   (`preco_max`), vale o motivo `nenhum`, como hoje. Em seguida vale a trava de R$ 19 que já existe
   (`PRECO_MIN_PROMOCAO`), sem mudança. O preço comparado é o preço avaliado (oferta ou sugerido), nunca o
   preço original.
4. **Resumo gerencial (Telegram) e cartão `abaixo_minimo` do `publiai_meu_dia`**: compara o valor pago por
   unidade (`venda ÷ quantidade`, já descontado o cupom do vendedor) com `PRECO`. Os destinatários não mudam.
5. **Reajuste em massa e operações em massa de promoção**: seguem a mesma comparação do item 2. No reajuste
   ela vale para o preço base, o preço da oferta **e cada faixa de atacado** (preço unitário). Uma faixa de
   atacado abaixo de `PRECO` fica 🟡.
6. **Kit de N unidades**: o mínimo é N × `PRECO` do produto base, a escala que já existe em
   `promocoes/cadastro.ts`. Kit próprio, que tem o seu `PRECO` cadastrado, usa esse valor. O resumo
   gerencial aplica a mesma escala: a venda de um anúncio de N unidades é comparada com N × `PRECO`, e
   não com o `PRECO` buscado pelo código do kit.
6a. **Modo marcado na projeção**: a projeção gravada da promoção (e o reaproveitamento em
   `promocao-simulacao.ts`) guarda o modo usado. Se o modo mudar, a projeção não é reaproveitada.
7. **Rótulos**: no modo `preco_venda`, "mín. líquido" / "líquido mínimo" viram "preço mín. venda" nas
   telas de promoção e de estoque.

## Fora do escopo (fica no líquido mesmo com o parâmetro ligado)

- Tela de revisão, preço sugerido na publicação (`process-familia`, gross-up) e semáforo da publicação.
- Viabilidade e extensão do navegador.
- Margem e ROAS mínimo de Ads e do MCP (não usam `variacoes.preco`).

## Consequências

- O semáforo passa a ter dois comparadores, escolhidos pelo parâmetro da organização. A regra fica num único
  ponto por lado (`calcularSemaforo` no front e no back), que recebe o modo e o preço.
- Toda leitura de `variacoes.preco` como piso nas rotas em escopo precisa conhecer o modo da organização:
  `promocoes/sincronizar.ts`, `operacoes/validar.ts`, `operacoes/reajuste`, `notificacoes/gerencial/resumo-io.ts`
  e o espelho no front (`src/lib/operacoes.ts`, preview e simulação de promoção).
- Projeções de promoção já gravadas ficam no modo antigo até a próxima sincronização. Com o modo marcado
  (6a), elas não são reaproveitadas no modo errado, mas ao trocar o parâmetro é preciso ressincronizar as
  promoções da organização.
- Uma operação de reajuste já aberta segue com a prévia calculada no modo da abertura.
- Revisão: Grok 4.7 xhigh, 2026-12-02, APROVAR COM RESSALVAS. As ressalvas foram incorporadas nos itens
  2, 3, 5, 6 e 6a.

## Como reverter

Desligar o parâmetro da organização (`piso_planilha = 'liquido'`). Para remover o recurso: tirar o ramo
`preco_venda` dos pontos listados e a coluna.
