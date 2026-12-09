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
commit;

-- Fora da transação do lock_timeout (os 3 s limitam a espera do lock, não a leitura da heap). Tabela pequena.
-- As filas da etapa `retornos`: a linha sai da fila quando chega, quando o envio fecha ou quando a nota é lida.
-- Predicado SÓ com IS [NOT] NULL, sem constante: o PostgREST manda os filtros como parâmetros e, em plano genérico,
-- um `aberto_em >= $1` não implica `aberto_em >= '2026-10-01'` — o índice seria ignorado (EXPLAIN 09/12/2026).
-- `type` e `aberto_em` ficam como filtro residual na consulta (36 linhas antigas hoje, fixas).
create index ml_devolucoes_fila_retorno_idx on public.ml_devolucoes (org_id, claim_id)
  where return_id is not null and recebida_em is null and retorno_checado_em is null;
create index ml_devolucoes_fila_nota_idx on public.ml_devolucoes (org_id, claim_id)
  where recebida_em is not null and nota_checada_em is null and order_id is not null;
-- Leitura do pacote (front): devoluções da org por abertura.
create index ml_devolucoes_org_aberto_idx on public.ml_devolucoes (org_id, aberto_em);
