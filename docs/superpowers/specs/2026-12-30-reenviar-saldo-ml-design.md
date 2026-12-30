# Reenviar o saldo do PubliAI ao Mercado Livre (entrega 2 do ADR-0234)

**Objetivo:** quando a contagem confirmar o número do PubliAI, o admin manda esse número ao anúncio pela tela Estoque.
**Por quê:** o Ajustar só reduz o saldo do PubliAI e só salva se o número mudar. Com o PubliAI certo e o ML errado, hoje não há
conserto no app: na primeira rodada real, 4 das 5 diferenças tinham número maior no ML.
**Seria um fracasso se:** colocasse à venda produto que não existe, ou mudasse outra cor.
**Fora do escopo:** reenviar sozinho; reenviar vários códigos de uma vez; código sem diferença aberta; reativar anúncio pausado.

## Caminhos

| Caminho | Troca | Decisão |
|---|---|---|
| A. Nos dois sentidos, com trava para aumentar | Resolve todos os casos; exige conferir vendas antes de aumentar | **Escolhido pelo Diego (30/12)** |
| B. Só para reduzir no ML | Nunca coloca à venda o que não existe; deixa parte dos casos sem conserto | Descartado |
| C. Reenviar o produto inteiro | Mais simples; poderia desfazer mudança feita em outra cor | Descartado |

## O que o admin vê

O botão **Reenviar** aparece no card aberto, ao lado de cada código da lista de diferenças, só para admin (inclusive quando há
um código só). Ao clicar, o app lê o ML naquele instante e abre a confirmação:

```
Reenviar saldo ao Mercado Livre
Produto X · SKU 000123 · Azul

Mercado Livre agora: 11   →   vai para: 3
Só este código muda. As outras cores ficam como estão.

[Cancelar]  [Reenviar]
```

- **Aumentando** (ML 0 → 70): o texto diz "Vai colocar mais 70 unidades à venda" e o botão só habilita com a caixa "Contei o
  estoque e há 70 unidades" marcada.
- **Já igual:** "O Mercado Livre já está com 3." Fecha a diferença e não envia nada.
- **Produto com kit vinculado:** "Os kits deste produto também serão atualizados." O saldo do kit é calculado a partir da base.
- **Anúncio pausado:** "O anúncio está pausado. O Reenviar não o reativa."
- **Depois de confirmar:** "Enviando…" e nova leitura do ML por até 30 s. Igualou: "Mercado Livre atualizado", e o selo some. Não
  igualou: "Enviado, mas o Mercado Livre ainda mostra 11. A próxima conferência verifica de novo." O selo fica.

## Regras no servidor

Edge function nova `reenviar-estoque-ml`, chamada pela tela: login, admin e módulo de estoque, como no Ajustar.

1. **Só diferença aberta e já avisada**, da própria organização, por código e anúncio. Não serve para enviar qualquer saldo.
2. **Relê os dois números ao confirmar.** Se o do PubliAI ou o do ML mudou desde a tela, não envia; mostra os novos e pede de novo.
3. **Bloqueia** se o anúncio estiver no Full, moderado, inativo ou encerrado, se o código fizer parte de kit com variação, ou se
   houver movimento de estoque ainda não entregue ao ML.
4. **Trava para aumentar**, conferida ao abrir e ao confirmar:
   - a caixa marcada chega ao servidor e é exigida lá;
   - toda venda paga deste código neste anúncio precisa ter desconto no histórico: vendas já importadas dos últimos 30 dias e
     pedidos lidos direto do ML dos últimos 2 dias. Venda Full não conta, porque não desconta o saldo da casa;
   - faltou algum desconto: "Há venda paga ainda não descontada (pedido N). Aguarde a importação ou confira em Faturamento.";
   - não deu para ler o ML: bloqueia o aumento. Reduzir continua liberado.
5. **Envio pela fila de estoque da organização**, com o job que já existe restrito ao código (`skus`). A fila é em série: um envio
   de venda que já estava na frente não é atropelado, e o saldo é relido na hora de escrever.
6. **Registro:** quem reenviou e quando, no próprio caso (`reenviada_em`, `reenviada_por`). Migration pequena, sem mudar o acesso:
   a tela continua só lendo.
7. **Fechamento:** a leitura que mostra igualdade fecha o caso como `igualou`; se a tela for fechada antes, a conferência de 6 em
   6 horas fecha.

O aviso passa a dizer: "Confira a contagem. Se o PubliAI estiver certo, use Reenviar; se não, use Ajustar ou Entrada."

## Riscos aceitos

- **Venda no exato instante do envio.** O ML exige regravar todas as cores juntas. Entre ler e gravar passa menos de um segundo, em
  geral; uma venda de outra cor nesse intervalo pode ser desfeita no ML. Todo envio de estoque já tem esse risco.
- **Pedido ainda não pago** não entra na trava: ele não desconta o saldo do PubliAI até ser pago.
- **Venda em outro anúncio** que use o mesmo código (kit vinculado, por exemplo) não é conferida pela trava.

## Como provar

- Testes: cada bloqueio; aumento sem a caixa; venda paga sem desconto, nas duas fontes; ML fora do ar (reduz, não aumenta); número
  que mudou entre a tela e o clique; clique duplo; só o código pedido no envio; outra organização; não admin.
- Tela: prints no computador e em 390 px, com dados simulados, para reduzir, aumentar, bloqueado e igual.
- Aceite real do Diego: reduzir um código da própria loja e ver o selo sumir.
- Revisão independente do Codex antes de publicar, por escrever em anúncio real.
