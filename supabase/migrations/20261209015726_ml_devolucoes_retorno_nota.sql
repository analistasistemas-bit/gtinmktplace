-- ADR-0181 (adendo 09/12/2026): devoluções no pacote do contador.
-- Quando o retorno chegou (envio de retorno do ML) e a nota original da venda, para o contador emitir a
-- NF-e de devolução. Preenchidas pela etapa `retornos` do reconciliar-faturamento SÓ na transição
-- (null → valor): leitura sem mudança não grava nada (Disk IO Budget, 08/12/2026).
-- Índices parciais: a varredura horária só toca as linhas pendentes, nunca a tabela inteira.
-- `nota_original` guarda o destinatário (nome, CPF/CNPJ, UF): dado que a nota de devolução exige; a tabela
-- já tem RLS de leitura por org e nenhuma escrita fora do service_role.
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

create index ml_devolucoes_retorno_pend_idx on public.ml_devolucoes (org_id, claim_id)
  where return_id is not null and recebida_em is null and retorno_checado_em is null;
create index ml_devolucoes_nota_pend_idx on public.ml_devolucoes (org_id, claim_id)
  where nota_checada_em is null and order_id is not null;
create index ml_devolucoes_org_aberto_idx on public.ml_devolucoes (org_id, aberto_em);

commit;
