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
2. **Comparação no modo `preco_venda`**: 🟢 = preço pago pelo comprador (preço base ou preço da oferta)
   ≥ `PRECO`. 🟡 = preço abaixo de `PRECO` com líquido ≥ custo. 🔴 continua igual: líquido < `CUSTO`.
3. **Promoções, "até onde ir"**: o limite é o maior entre (a) `PRECO` e (b) o menor preço cujo líquido
   cobre o custo, dentro da faixa do ML. Em seguida vale a trava de R$ 19 que já existe
   (`PRECO_MIN_PROMOCAO`), sem mudança.
4. **Resumo gerencial (Telegram) e cartão `abaixo_minimo` do `publiai_meu_dia`**: compara o valor pago por
   unidade (`venda ÷ quantidade`, já descontado o cupom do vendedor) com `PRECO`. Os destinatários não mudam.
5. **Reajuste em massa e operações em massa de promoção**: seguem a mesma comparação do item 2.
6. **Kit de N unidades**: o mínimo é N × `PRECO`, a escala que já existe em `promocoes/cadastro.ts`.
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
- Projeções de promoção já gravadas ficam no modo antigo até a próxima sincronização. Ao trocar o parâmetro,
  é preciso ressincronizar as promoções da organização.

## Como reverter

Desligar o parâmetro da organização (`piso_planilha = 'liquido'`). Para remover o recurso: tirar o ramo
`preco_venda` dos pontos listados e a coluna.
