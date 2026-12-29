# Aviso de estoque diferente do Mercado Livre — desenho

**Data:** 2026-12-29 · **Status:** aguardando aprovação do Diego · **ADR:** [0234](../../decisions/0234-aviso-de-estoque-divergente.md)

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

1. **Leitura.** `monitorar-moderados` (a cada 6 h) já recebe o estoque de cada anúncio em `lerStatus`. O campo de
   logística entra na mesma chamada. Só anúncio com várias cores e soma diferente exige uma leitura extra, para achar a cor.
2. **Comparação por SKU**, com o teto de 99.999 do ADR-0048 aplicado ao lado local.
3. **Confirmação.** A primeira leitura diferente só registra. A segunda seguida, ainda diferente, avisa (até 12 h).
   Movimento na última hora ou push pendente adia a comparação daquele SKU.
4. **Aviso** na categoria `estoque` (Telegram e sino), uma mensagem por organização e rodada, uma vez por caso:

   ```
   ⚠️ Estoque diferente do Mercado Livre
   Produto X · SKU 000123
   PubliAI: 99 · Mercado Livre: 0 · para 3 kits
   Resolver em Estoque
   ```
5. **Resolução em Estoque.** Selo "Diferente do ML" na linha, filtro na faceta Situação e um diálogo com:
   - **Zerar aqui** (principal quando o ML está em 0). Se o ML tem menos, mas não zero: **Usar o número do ML**.
     Usa `ajustar_estoque`, com motivo e histórico. O ajuste só reduz (ADR-0110); se o ML tem mais, o botão não aparece.
   - **Reenviar o saldo do PubliAI**. Pede para confirmar a contagem física e enfileira `sincronizar-estoque`.
6. **Encerramento.** O caso fecha quando uma leitura mostra os números iguais. Clicar não fecha: push entregue não
   prova que o canal mudou. Leitura que falhou não abre nem fecha caso.

## O que fica de fora da comparação

Item no Full (ADR-0223); SKU de kit com variação (já tem triagem própria, ADR-0200); kit vinculado e Kit Virtual
(saldo derivado das peças); anúncio moderado ou encerrado; organização arquivada ou sem o módulo `estoque`.

## Kits Virtuais no monitor de moderação

Hoje o monitor não lê `kits_virtuais`. Passa a ler os publicados e avisar quando o ML os modera. O motivo
`invalid_kit` aparece em português, no aviso e em Publicados: "Uma peça do kit está pausada ou sem estoque".

## Dados e segurança

- Tabela `estoque_divergencias`: organização, produto, SKU, anúncio, os dois saldos, primeira leitura, confirmação,
  aviso, resolução. No máximo um caso aberto por anúncio e SKU. RLS por `org_id` só para leitura; escrita só pelo servidor.
- Edge function nova `resolver-divergencia-estoque`, só admin e módulo `estoque`, idempotente por referência. Antes de
  agir ela relê o ML e o saldo local; se algum mudou desde a tela, recusa e mostra os números novos.
- Este fluxo não escreve no ML sem clique. "Zerar aqui" também envia o zero, como todo ajuste.

## Pronto quando

- Testes: abre só na 2ª leitura; não abre com movimento recente, Full, kit ou falha de leitura; não avisa duas vezes;
  fecha quando iguala; botões recusam não admin, outra organização e número que mudou; reenvio repetido não duplica.
- Validação da tela com print real, no desktop e no celular.
- Primeira rodada em produção conferida contra uma comparação manual.

Tamanho: projeto pequeno, risco **crítico** (migration com RLS e envio de estoque): exige revisão independente.

## Decisões do agente, para o Diego conferir

1. Os botões ficam na tela Estoque; o Telegram só avisa. Botão no Telegram exigiria identificar o admin pelo chat.
2. "Reenviar" manda o saldo do produto inteiro (todas as cores), porque é assim que o envio atual funciona.
3. "Zerar aqui" não marca o produto como fora de linha: essa ação já existe em Estoque.
