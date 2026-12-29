# Aviso de estoque diferente do Mercado Livre — desenho

**Data:** 2026-12-29 · **Status:** recorte da entrega 1 escolhido pelo Diego em 29/12/2026, após revisões do Grok 4.7 e do Codex Sol 6.2 · **ADR:** [0234](../../decisions/0234-aviso-de-estoque-divergente.md)

## Intenção

Quando alguém muda o estoque direto no ML, o PubliAI não percebe. Caso real: duas peças zeradas no ML seguiam com
99 unidades no PubliAI, e uma delas derrubou três Kits Virtuais (`invalid_kit`) sem nenhum aviso. Nos dois casos o
número certo era o do ML. A `reconciliar-estoque` não cobre isso: só reenvia produto com movimento nas últimas 24 h.

**Entrega 1 (esta):** toda diferença que persiste vira um aviso, e o admin corrige pelo **Ajustar** que já existe.
**Entrega 2 (desenho próprio):** botão "Reenviar o saldo do PubliAI".
**Fora do escopo:** corrigir sozinho; impedir edição no ML; outros canais.
**Seria um fracasso se:** recolocasse à venda produto que não existe, ou avisasse a cada venda em andamento.

## Caminhos

| Caminho | Troca | Decisão |
|---|---|---|
| A. Avisar e o admin decide | Depende de alguém clicar | **Escolhido (Diego, 29/12/2026)** |
| B. Reenviar sozinho o saldo do PubliAI | Teria errado nos dois casos reais | Descartado |
| C. Avisar pela notificação `items` do ML | Mais rápido, mas sujeito a limite por janela; ainda precisaria da A | Descartado |

## Como funciona

1. **Leitura.** Worker próprio, `conferir-estoque-ml`, agendado no QStash a cada 6 h, com um job por organização: a falha
   de uma não afeta as outras e o `monitorar-moderados` não ganha carga. Usa `lerEstoqueItens`, que já devolve
   estoque por variação, Full e erro explícito. Custo: uma chamada ao ML a cada 20 anúncios.
2. **Quais anúncios.** Os mesmos de Publicados, com paginação: `familias`, `anuncios_externos` (inclui partição > 0) e
   `anuncios_externos_itens` não retirados. Anúncio pausado entra: é o caso real. Cópia de catálogo não vira segundo caso.
3. **Comparação sempre por SKU**, casando a variação pelo id gravado em `variacoes_externas`. Comparar só a soma
   esconderia troca entre cores. O saldo local vem da família canônica (mesma âncora das RPCs) e passa por
   `caparEstoque` com os SKUs daquele anúncio, porque o teto de 99.999 é da soma.
4. **Confirmação.** Só a rodada agendada conta, identificada por um id de rodada: reentrega da mesma rodada não confirma
   nada. A primeira diferença apenas registra; a segunda **consecutiva** avisa (até 12 h em condições normais).
   Igualdade apaga o registro não avisado. Movimento na última hora ou push pendente adia o SKU. Leitura com erro não
   abre, não fecha e não conta. Vínculo ausente ou ambíguo entre anúncio e SKU é inconclusivo: não abre caso.
5. **Trava do reenvio automático.** Produto com diferença registrada, desde a primeira leitura, sai do reenvio das
   últimas 24 h da `reconciliar-estoque`. Sem isso, venda em uma cor reenviaria o produto inteiro e desfaria a mudança
   feita no ML antes do aviso. Movimento com entrega pendente continua sendo entregue.
6. **Aviso** na categoria `estoque` (Telegram e sino), uma mensagem por organização e rodada, uma vez por caso:

   ```
   ⚠️ Estoque diferente do Mercado Livre
   Produto X · SKU 000123
   PubliAI: 99 · Mercado Livre: 0
   Confira a contagem e use Ajustar em Estoque
   ```
7. **Na tela Estoque.** Só depois do aviso: selo "Diferente do ML" na linha, com os dois números, e filtro na faceta
   Situação. O admin usa **Ajustar**, sem mudança nele. Nenhum caminho novo de escrita no ML.
8. **Encerramento.** O caso fecha quando uma leitura mostra os números iguais, ou quando o anúncio deixa de ser
   comparável (removido, encerrado, foi para o Full).

## O que fica de fora da comparação

Item no Full (ADR-0223); SKU de kit com variação (já tem triagem própria, ADR-0200); kit vinculado e Kit Virtual
(saldo derivado das peças; o vinculado se reconhece por `kit_multiplicador`); anúncio moderado ou encerrado; organização arquivada ou sem o módulo `estoque`.

## Kits Virtuais no monitor de moderação

Entrega separada, depois do aviso de estoque. Hoje o `monitorar-moderados` não lê `kits_virtuais`; passa a ler os
publicados. Estado observado no caso real: `under_review` com `waiting_for_patch` e `invalid_kit`, que `parseStatusML`
já classifica como moderado. O motivo ganha texto em português em `moderacao.ts`: "Uma peça do kit está pausada ou
sem estoque".

## Dados e segurança

- Tabela `estoque_divergencias`: organização, produto, SKU, anúncio, os dois saldos, rodada, primeira leitura, aviso,
  resolução. No máximo um caso aberto por anúncio e SKU. RLS por `current_org_id()` só para leitura, com `grant select`
  a `authenticated`; escrita só pelo servidor.
- Edge function nova `conferir-estoque-ml`, chamada só pelo QStash com assinatura. Lê o ML; nunca escreve nele.

## Pronto quando

- Testes: avisa só na 2ª rodada consecutiva; reentrega da mesma rodada não confirma; não abre com movimento recente,
  push pendente, Full, kit, moderado, vínculo ambíguo ou falha de leitura; acha troca entre cores com a mesma soma,
  partição > 0 e anúncio pausado; não avisa duas vezes; fecha quando iguala; a reconciliação pula o produto com caso.
- Validação da tela com print real, no desktop e no celular.
- Primeira rodada em produção conferida contra uma comparação manual.

Tamanho: projeto pequeno, risco **crítico** (migration com RLS e mudança na reconciliação de estoque): exige revisão independente.

## Entrega 2: o que o "Reenviar" precisa resolver antes

- O envio regrava todas as variações do anúncio (o ML apaga as omitidas): venda em outra cor entre a leitura e a
  gravação pode ser sobrescrita. `skus` restringe a base, mas os kits vinculados continuam recebendo saldo.
- `ajustar_estoque` só confere se o novo saldo é menor: não detecta venda ocorrida entre a tela e o clique.
- Pedido pago sem baixa local precisa ser conciliado antes; senão a venda desconta duas vezes.

## Riscos que permanecem na entrega 1

- Mudança feita no ML e desfeita pela reconciliação antes de qualquer leitura passa sem aviso.
- O Ajustar envia o saldo do produto inteiro, como hoje.
- Venda ainda não recebida pelo PubliAI aparece como diferença. O aviso pede para conferir a contagem antes de ajustar.
- Se o PubliAI estiver certo e o ML errado, a correção continua manual até a entrega 2.
