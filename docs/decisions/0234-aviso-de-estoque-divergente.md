# ADR-0234 — Aviso de estoque diferente do Mercado Livre

**Status:** Aceito (entrega 1 implementada em 2026-12-29; ainda não publicada)
**Data:** 2026-12-29
**Decisor:** Diego
**Relacionado:** [ADR-0094](0094-estoque-unico-cadastro-manual.md) (push absoluto), [ADR-0110](0110-ajuste-de-estoque-so-reduz.md) (ajuste só reduz),
[ADR-0134](0134-alerta-de-estoque-zerado-e-volta-ao-ar.md) (categoria `estoque`), [ADR-0154](0154-kits-virtuais-mercado-livre.md) (Kit Virtual),
[ADR-0223](0223-protecao-do-estoque-full.md) (Full), [ADR-0035](0035-monitoramento-anuncios-moderados.md) (monitor)
**Desenho:** [`2026-12-29-aviso-estoque-divergente-design.md`](../superpowers/specs/2026-12-29-aviso-estoque-divergente-design.md)

## Contexto

Estoque alterado direto no ML não chega ao PubliAI. A `reconciliar-estoque` só reenvia produto com movimento nas últimas
24 h, de propósito: reenviar saldo sem movimento pode restaurar unidades que não existem. Em dois casos reais, o produto
zerado no ML seguia com 99 no PubliAI, e o ML estava certo. Um deles derrubou três Kits Virtuais sem aviso.

## Decisão

1. **O PubliAI compara e avisa; não corrige sozinho.** O admin corrige pelo Ajustar que já existe (ADR-0110).
2. **Worker próprio a cada 6 h** (`conferir-estoque-ml`), um job por organização, comparando por SKU com `lerEstoqueItens`.
3. **Duas rodadas distintas com diferença**, separadas por até 13 h (tolera uma rodada sem leitura), para avisar; uma vez por
   caso; fecha quando uma leitura mostra igualdade.
4. **Produto com diferença registrada sai do reenvio de 24 h** da `reconciliar-estoque`, desde a primeira leitura.
   Caso ainda não avisado e sem leitura nas últimas 13 h deixa de segurar o reenvio, para um registro parado não desligar a rede.
   O já avisado segura enquanto o caso estiver aberto; venda, entrada e Ajustar seguem indo ao ML.
5. **Fora:** Full, kits, anúncio moderado, inativo ou encerrado, vínculo ambíguo. SKU de planilha ainda não publicada (lote na
   Revisão) é adiado: o saldo novo ainda não foi enviado ao ML, e a ação certa é publicar o lote.
   Também ficam fora o anúncio sem vínculo em `anuncios_externos` (o envio não o alcança) e, no código repetido em dois
   produtos, o anúncio do produto não canônico (cada um tem saldo próprio).
6. **"Reenviar o saldo do PubliAI" fica para a entrega 2**, com desenho próprio: hoje o envio regrava todas as cores.
7. **Kits Virtuais entram no monitor de moderação**, com `invalid_kit` traduzido, em entrega separada.

## Alternativas descartadas

- Comparar dentro do `monitorar-moderados`: `lerStatus` só traz a soma do anúncio, não cobre partição > 0 e engole falha de leitura.
- Reenviar automaticamente o saldo local: teria recolocado à venda produto inexistente nos dois casos.
- Copiar automaticamente o número do ML: uma edição errada lá apagaria o saldo daqui sem decisão humana.
- Webhook `items`: tem limite por janela e pode descartar eventos.

## Consequências

- A diferença pode levar até 12 h para ser avisada, e depende de um admin agir.
- Lote abandonado na Revisão deixa os SKUs dele sem conferência até ser publicado ou excluído.
- Falha de envio ao ML com caso aberto não é reenviada sozinha; aparece como diferença na tela, sem novo aviso se o caso já
  foi avisado.
- A trava é consultada antes de enfileirar: um job que já estava na fila quando o caso abriu ainda escreve.
- Produto com soma acima de 99.999 e variação sem vínculo não é comparado.
- A trava segura o produto em todos os canais; hoje só há Mercado Livre, rever antes de ligar outro canal.
- Tabela nova `estoque_divergencias` e edge function nova `conferir-estoque-ml`.
- Quando o PubliAI está certo e o ML errado, a correção continua manual até a entrega 2.
