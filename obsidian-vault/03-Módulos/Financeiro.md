---
tags: [modulo, financeiro]
atualizado: 2026-12-23
---

# Financeiro

Módulo em produção para caixa e recebíveis a partir de `ml_vendas`. Ver [[Faturamento]] e
[[Notificações]].

## Operação

- Caixa liberado/a liberar, lucro, margem, taxas, evolução e comparação por período.
- **"Liberado a sacar" e "A liberar" somam toda venda não sacada, de qualquer data** (ADR-0230, 22/12/2026); os demais
  números seguem por período. O card abre a mesma lista no Detalhe do líquido. Não é o saldo do Mercado Pago.
- Período personalizado e exportação CSV.
- Notificação Telegram de liberação e marca manual de saque no detalhe do líquido.

Fontes: `docs/decisions/0040-financeiro-caixa-evolucao-notificacao.md`,
`docs/decisions/0117-financeiro-controle-de-liberacao-e-saque.md`,
`docs/decisions/0230-saldo-a-sacar-sem-corte-por-periodo.md`.
