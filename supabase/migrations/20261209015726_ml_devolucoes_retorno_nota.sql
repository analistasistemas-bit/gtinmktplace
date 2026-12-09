-- ADR-0181 (adendo 09/12/2026): devoluções no pacote do contador.
-- Quando o retorno chegou (envio de retorno do ML) e a nota original da venda, para o contador emitir a
-- NF-e de devolução. Preenchidas pela etapa `retornos` do reconciliar-faturamento SÓ na transição
-- (null → valor): leitura sem mudança não grava nada (Disk IO Budget, 08/12/2026).
begin;
set local lock_timeout = '3s';   -- falha rápido em vez de enfileirar atrás de gravação longa

alter table public.ml_devolucoes
  add column return_shipment_id bigint,
  add column recebida_em timestamptz,
  add column recebida_detectada_em timestamptz,
  add column retorno_destino text check (retorno_destino in ('vendedor', 'outro')),
  add column retorno_checado_em timestamptz,
  add column nota_original jsonb,
  add column nota_checada_em timestamptz;

comment on column public.ml_devolucoes.nota_original is
  'Recorte da NF-e de venda (Faturador do ML) para a NF-e de devolução: chave, número, série, itens fiscais e destinatário '
  '(nome, CPF/CNPJ, UF). Dado pessoal: leitura só pela org (RLS), escrita só pelo service_role; nunca logar o corpo.';
-- Filas da etapa `retornos` (a linha sai quando chega, quando o envio fecha ou quando a nota é lida).
-- Predicado SÓ com IS [NOT] NULL, sem constante: o PostgREST manda os filtros como parâmetros e, em plano genérico,
-- `aberto_em >= $1` não implica `aberto_em >= '2026-10-01'` — o índice seria ignorado (EXPLAIN 09/12/2026).
-- `type` e `aberto_em` entram na CHAVE: o filtro vira Index Cond e cancel_purchase/claims antigos não tocam a heap.
-- Dentro da mesma transação: tabela pequena (631 linhas), lock_timeout vale também aqui e um retry não deixa metade.
create index ml_devolucoes_fila_retorno_idx on public.ml_devolucoes (org_id, type, aberto_em, claim_id)
  where return_id is not null and recebida_em is null and retorno_checado_em is null;
create index ml_devolucoes_fila_nota_idx on public.ml_devolucoes (org_id, type, aberto_em, claim_id)
  where nota_checada_em is null and order_id is not null
    and (recebida_em is not null or retorno_checado_em is not null or (return_id is null and fechado_em is not null));
-- Leitura do pacote (front): devoluções da org por abertura.
create index ml_devolucoes_org_aberto_idx on public.ml_devolucoes (org_id, aberto_em);
commit;
