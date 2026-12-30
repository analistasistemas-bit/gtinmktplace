# ADR-0235 — Plano de envio ao Full

**Status:** Aceito (desenho aprovado em 2026-12-29; entrega 1 no ar em 2026-12-30)
**Data:** 2026-12-29
**Decisor:** Diego
**Relacionado:** [ADR-0233](0233-analise-de-envio-ao-full.md) (quanto enviar), [ADR-0223](0223-protecao-do-estoque-full.md) (proteção do Full),
[ADR-0224](0224-espelho-estoque-casa-cd-full.md) (a casa baixa na recepção no CD)

## Contexto

A aba "Envio ao Full" só analisava. Nada ficava salvo: dava para montar o mesmo envio duas vezes, separar peça já prometida e não havia
relatório para conferir a separação com o envio criado no painel do Mercado Livre. Além disso, o PubliAI anuncia todo o estoque da casa,
inclusive a peça já separada.

## Decisão

1. Plano por organização (`envios_full`, `envios_full_itens`), com número sequencial. Um rascunho por org, compartilhado pela equipe.
2. A mesma cor e tamanho só cabe em um plano aberto: índice único parcial no banco, não só na tela.
3. Etapas: rascunho → reservado → separado → conferido, ou cancelado. Reservar relê no ML só os produtos do plano, confere o estoque de
   todos e só vale para a versão vista na tela.
4. Reservado só diminui. Mudar a quantidade desfaz "Separei" e "Confere" da linha; trocar o número do envio desfaz a conferência.
5. Conferir exige linha separada e número do envio do ML. A conferência é humana, linha a linha, pelo número do anúncio.
6. O plano **não baixa a casa** (ADR-0224) e **não escreve no ML**.
7. **Não existe ação de despachar.** Ela só entra junto com a entrega 2: peça reservada fora da quantidade anunciada em todos os caminhos
   que mandam estoque ao ML. Até lá, a tela avisa para não despachar. Consequência já aceita: reservar tudo de um produto pausará o
   anúncio até o Full receber.
8. Sem conseguir ler os planos, a tela não deixa montar envio.
9. Toda confirmação carrega o que a tela mostrava (versão, etapa, número do envio, quantidade, rascunho). Se outra pessoa mudou, o banco recusa.
10. O estoque dos itens em plano aberto é relido a cada 20 s com a tela aberta (`envio_full_situacao_atual`): venda no meio vira alerta.
11. Reservar e conferir recusam item cujo número de anúncio mudou desde que entrou no plano; "Atualizar números" troca pelos vigentes.
12. Tirar item de plano reservado pede confirmação de que as peças voltaram e desfaz a conferência do resto.
13. Leitura (tabelas e função) exige o módulo Reposição ligado, como a edge.

## Alternativas recusadas

- Guardar o plano no navegador: outra pessoa da equipe não veria e o envio duplicado continuaria possível.
- Baixar a casa ao despachar: descontaria duas vezes quando o espelho da ADR-0224 registrar a recepção.
- Liberar o despacho com um aviso: aviso não impede vender peça que já saiu.

## Pendências

- Entrega 2 (proteger a venda) e a ação de despachar: [ADR-0236](0236-peca-reservada-fora-da-venda.md).
- Entrega 3: comparar com o arquivo exportado pelo ML, depois de ver um arquivo real.
