-- Impressão digital (sha-256) do que o upsertVenda gravou por último. Igual na sincronização
-- seguinte = nada mudou: não regrava ml_vendas nem ml_vendas_itens. Toda sincronização regravava
-- a linha inteira mesmo sem mudança (backfill horário, reconciliar, sync-venda a cada aviso de
-- envio) e esgotou o Disk IO Budget em 08/12/2026. Nula = sem impressão (força a gravação).
alter table public.ml_vendas add column sync_fp text;
