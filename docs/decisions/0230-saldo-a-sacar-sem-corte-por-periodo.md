# ADR-0230 — Saldo a sacar e a liberar não dependem do período das vendas

**Status:** Aceito (diagnóstico e desenho com o Codex; aprovado pelo Diego em 2026-12-22)
**Data:** 2026-12-22
**Relacionados:** ADR-0117 (menu Financeiro controla liberação e saque), ADR-0053 (marca de saque), ADR-0123 (data
de liberação), ADR-0042 (rateio de frete), ADR-0082 (poll incremental), ADR-0219 (filtros na URL)

## Contexto

"Liberado a sacar" e "A liberar" somavam só as vendas **aprovadas no período** da tela (padrão: 30 dias). O Mercado
Pago libera dias depois da venda, e o operador saca a cada uma ou três semanas. Entre um saque e outro, venda já
liberada saía da janela sem ter sido marcada, sumia da tela e o dinheiro ficava parado na conta.

Conferência de um extrato mensal do MP contra o banco: a data de liberação bateu em 2.872 de 2.875 pagamentos, e o
Pix de dois dos três saques foi igual ao centavo ao que o app mostrava. O cálculo estava certo; o recorte, não.
Das vendas escondidas, 97% liberaram antes de completar 30 dias.

## Decisão

1. Os dois cards somam **toda** venda faturável com `sacado_em is null`, de qualquer data. Os demais cards seguem no período.
2. `ml_vendas_pendentes_ids(p_org, p_canal)` (`security invoker`) devolve os ids num instante só, com as irmãs do mesmo
   envio ou pack, e recusa se a sessão já for de outra org; a tela lê as vendas por id. Paginar por offset pularia venda. O
   frete é rateado com todas; depois só as pendentes formam o pedido.
3. Card, detalhe e confirmação usam os mesmos pedidos e o mesmo status (`agruparPendentes` + `saldoPendente`). Pack com
   parte ainda retida conta inteiro em "A liberar", que inclui também o que está sem data informada.
4. O detalhe ganha `?escopo=pendentes` (com `canal`), aberto pelos cards. Sem o parâmetro, segue por período.
   "Desfazer saque" fica só no detalhe por período: na fila não há venda sacada.
5. A fila é sempre lida inteira, sem delta: venda sacada em outra aba precisa sair, e o delta só acrescenta. Recarrega
   ao focar a aba, no Atualizar e após registrar saque, sem poll por tempo.
6. `reconciliarLiberacoes` passa a avançar `atualizado_em`; sem isso o poll do ADR-0082 não via a data corrigida.

## Consequências

- O card sobe na primeira abertura, com o acumulado que estava escondido. Parte pode já ter saído em saques não
  marcados: conferir com o extrato antes de registrar. Nada é marcado automaticamente.
- O card **não é o saldo do MP**: fatura do ML, retenção por reclamação e frete pago pelo comprador ficam fora. A tela diz isso.
- "A receber" do Dashboard continua sendo das vendas do período.

## Descartado

- **Aumentar o padrão para 90 dias:** só adia o sumiço.
- **Tirar o corte do `useVendas`:** mudaria faturamento, comparativos, série e relatórios.

## Emenda 1 (2026-12-22) — leitura das liberações sem teto

`buscarPagamentosMP` para em 2.000 pagamentos por status, e conta grande tem mais que isso em 120 dias: a data de
liberação da venda mais antiga deixava de ser corrigida (ADR-0123).

A etapa `liberacoes` da rodada por org passa a ler em lotes de até 2.000 aprovados. O cursor é a data de criação do último
pagamento lido, com 1 h de sobreposição; a mensagem seguinte continua dali até completar os 120 dias. Conta pequena segue em
uma mensagem. Página que falha invalida o lote e a rodada termina `parcial`, em vez de passar por completa.

Só pagamentos aprovados entram: o estornado por inteiro não tem o que liberar. O estorno segue pelos pedidos (ADR-0093).

**Fica de fora:** o backfill e o caminho legado ainda usam `buscarPagamentosMP`. Backfill de semana antiga em conta
grande pode gravar venda sem estorno; a data de liberação é corrigida na rodada seguinte.
