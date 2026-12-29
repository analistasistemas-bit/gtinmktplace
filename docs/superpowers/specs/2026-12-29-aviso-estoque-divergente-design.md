# Aviso de estoque diferente do Mercado Livre — desenho

**Data:** 2026-12-29 · **Status:** revisado pelo Grok 4.7 xhigh, aguardando aprovação do Diego · **ADR:** [0234](../../decisions/0234-aviso-de-estoque-divergente.md)

## Intenção

Quando alguém muda o estoque direto no ML, o PubliAI não percebe. Caso real: duas peças zeradas no ML seguiam com
99 unidades no PubliAI, e uma delas derrubou três Kits Virtuais (`invalid_kit`) sem nenhum aviso. Nos dois casos o
número certo era o do ML. A `reconciliar-estoque` não cobre isso: só reenvia produto com movimento nas últimas 24 h.

**Meta:** toda diferença que persiste vira um aviso, e um admin resolve em um clique.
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
4. **Confirmação.** Só a rodada agendada conta. A primeira diferença apenas registra; a segunda **consecutiva**, com pelo
   menos 1 h de intervalo, avisa (até 12 h). Igualdade no meio apaga o registro. Movimento na última hora ou push
   pendente adia o SKU. Leitura com erro não abre, não fecha e não conta.
5. **Aviso** na categoria `estoque` (Telegram e sino), uma mensagem por organização e rodada, uma vez por caso:

   ```
   ⚠️ Estoque diferente do Mercado Livre
   Produto X · SKU 000123
   PubliAI: 99 · Mercado Livre: 0 · para 3 kits
   Resolver em Estoque
   ```
6. **Resolução em Estoque.** Só depois do aviso: selo "Diferente do ML" na linha, filtro na faceta Situação e um diálogo com:
   - **Zerar aqui** (principal quando o ML está em 0). Se o ML tem menos, mas não zero: **Usar o número do ML**.
     Usa `ajustar_estoque`, com motivo e histórico. O ajuste só reduz (ADR-0110); se o ML tem mais, o botão não aparece.
   - **Reenviar o saldo do PubliAI**. O diálogo diz que o anúncio pausado volta a vender e exige confirmar a
     contagem física. Enfileira `sincronizar-estoque` com `skus`: só a cor do caso, sem mexer nas outras.
7. **Encerramento.** O caso fecha quando uma leitura mostra os números iguais. Clicar não fecha: push entregue não
   prova que o canal mudou. Leitura que falhou não abre nem fecha caso.

## O que fica de fora da comparação

Item no Full (ADR-0223); SKU de kit com variação (já tem triagem própria, ADR-0200); kit vinculado e Kit Virtual
(saldo derivado das peças; o vinculado se reconhece por `kit_multiplicador`); anúncio moderado ou encerrado; organização arquivada ou sem o módulo `estoque`.

## Kits Virtuais no monitor de moderação

Entrega separada, depois do aviso de estoque. Hoje o `monitorar-moderados` não lê `kits_virtuais`; passa a ler os
publicados. Estado observado no caso real: `under_review` com `waiting_for_patch` e `invalid_kit`, que `parseStatusML`
já classifica como moderado. O motivo ganha texto em português em `moderacao.ts`: "Uma peça do kit está pausada ou
sem estoque".

## Dados e segurança

- Tabela `estoque_divergencias`: organização, produto, SKU, anúncio, os dois saldos, primeira leitura, confirmação,
  aviso, resolução. No máximo um caso aberto por anúncio e SKU. RLS por `current_org_id()` só para leitura,
  com `grant select` a `authenticated`; escrita só pelo servidor.
- Edge function nova `resolver-divergencia-estoque`, só admin e módulo `estoque`, idempotente por referência. Antes de
  agir ela relê o ML e o saldo local; se algum mudou desde a tela, recusa e mostra os números novos.
- Este fluxo não escreve no ML sem clique. "Zerar aqui" também envia o zero, como todo ajuste.

## Pronto quando

- Testes: abre só na 2ª leitura consecutiva; não abre com movimento recente, Full, kit ou falha de leitura; acha troca
  entre cores com a mesma soma, partição > 0 e anúncio pausado; não avisa duas vezes; fecha quando iguala;
  reenvio não toca as outras cores; botões recusam não admin, outra organização e número que mudou; reenvio repetido não duplica.
- Validação da tela com print real, no desktop e no celular.
- Primeira rodada em produção conferida contra uma comparação manual.

Tamanho: projeto pequeno, risco **crítico** (migration com RLS e envio de estoque): exige revisão independente.

## Decisões do agente, para o Diego conferir

1. Os botões ficam na tela Estoque; o Telegram só avisa. Botão no Telegram exigiria identificar o admin pelo chat.
2. "Reenviar" manda só a cor do caso (ajuste do Grok; antes era o produto inteiro).
3. "Zerar aqui" não marca o produto como fora de linha: essa ação já existe em Estoque.

## Risco que permanece

Venda cujo webhook não chegou em 6 h aparece como diferença. Se o admin igualar ao ML e o pedido entrar depois, a baixa
acontece duas vezes. O diálogo mostra a data do último movimento e pede para conferir vendas recentes antes de confirmar.
