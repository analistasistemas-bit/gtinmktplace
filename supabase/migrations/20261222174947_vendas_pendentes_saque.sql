-- ADR-0230: fila de recebimento sem corte por data da venda. Devolve as vendas faturáveis ainda não sacadas da org
-- e as irmãs do mesmo envio ou pack (mesmo já sacadas), que o rateio de frete precisa (ADR-0042).
-- SECURITY INVOKER: a RLS de ml_vendas (org_id = current_org_id()) continua valendo; o filtro explícito é para o índice.
create index if not exists ml_vendas_org_pendente_idx on public.ml_vendas (org_id)
  where sacado_em is null and status in ('paid', 'partially_refunded', 'refunded');

create or replace function public.ml_vendas_pendentes()
returns setof public.ml_vendas
language sql stable security invoker set search_path = ''
as $$
  with pend as (
    select v.id, v.shipping_id, v.pack_id
      from public.ml_vendas v
     where v.org_id = (select public.current_org_id())
       and v.sacado_em is null
       and v.status in ('paid', 'partially_refunded', 'refunded')
  ), alvo as (
    select p.id from pend p
    union
    select m.id from pend p
      join public.ml_vendas m on m.org_id = (select public.current_org_id()) and m.shipping_id = p.shipping_id
    union
    select m.id from pend p
      join public.ml_vendas m on m.org_id = (select public.current_org_id()) and m.pack_id = p.pack_id
  )
  select v.* from public.ml_vendas v where v.id in (select a.id from alvo a);
$$;

revoke all on function public.ml_vendas_pendentes() from public, anon;
grant execute on function public.ml_vendas_pendentes() to authenticated;
