-- Impressão digital (sha-256) do que o upsertVenda gravou por último, na venda e em cada item.
-- Iguais na sincronização seguinte (venda + todos os itens) = nada mudou: não regrava. Toda
-- sincronização regravava a linha inteira mesmo sem mudança (backfill horário, reconciliar,
-- sync-venda a cada aviso de envio) e esgotou o Disk IO Budget em 08/12/2026. Nula = sem
-- impressão (força a gravação).
alter table public.ml_vendas add column sync_fp text;
alter table public.ml_vendas_itens add column sync_fp text;

-- Qualquer outro writer de ml_vendas (cancelamento por mensagem, tem_devolucao, liberação do MP,
-- saque, e os que vierem) invalida a impressão: a próxima sincronização regrava e reconcilia.
-- Só o upsertVenda escreve sync_fp; quem não o menciona mantém o valor antigo (NEW = OLD) e cai aqui.
create function public.ml_vendas_invalida_sync_fp()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.sync_fp := null;
  return new;
end;
$$;

create trigger ml_vendas_invalida_sync_fp
  before update on public.ml_vendas
  for each row
  when (old.sync_fp is not null and new.sync_fp is not distinct from old.sync_fp)
  execute function public.ml_vendas_invalida_sync_fp();
