# ADR-0234 — Aviso de estoque diferente do Mercado Livre

**Status:** Proposto (caminho escolhido em 2026-12-29; desenho aguardando aprovação)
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

1. **O PubliAI compara e avisa; não corrige sozinho.** O admin escolhe entre igualar ao ML (só para menos) e reenviar.
2. **A comparação usa o `monitorar-moderados`**, que já lê o estoque dos anúncios a cada 6 h.
3. **Duas leituras seguidas** diferentes para avisar; uma vez por caso; fecha só quando uma leitura mostra igualdade.
4. **Fora:** Full, kits, anúncio moderado ou encerrado.
5. **Kits Virtuais entram no monitor de moderação**, com `invalid_kit` traduzido.

## Alternativas descartadas

- Reenviar automaticamente o saldo local: teria recolocado à venda produto inexistente nos dois casos.
- Copiar automaticamente o número do ML: uma edição errada lá apagaria o saldo daqui sem decisão humana.
- Webhook `items`: tem limite por janela e pode descartar eventos.

## Consequências

- A diferença pode levar até 12 h para ser avisada, e depende de um admin agir.
- Tabela nova `estoque_divergencias` e edge function nova `resolver-divergencia-estoque`.
