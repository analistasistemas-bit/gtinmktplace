-- ADR-0230: ids da fila de recebimento, sem corte por data da venda: vendas faturáveis ainda não sacadas da org e as
-- irmãs do mesmo envio ou pack (mesmo já sacadas), que o rateio de frete precisa (ADR-0042).
-- Array, não linhas: uma leitura só, num instante só — paginar por offset pularia venda se outra saísse da fila no meio.
-- p_org é a org que a tela acha que está vendo: se a sessão trocou de org em outra aba, recusa em vez de misturar.
-- SECURITY INVOKER: a RLS de ml_vendas (org_id = current_org_id()) continua valendo.
create or replace function public.ml_vendas_pendentes_ids(p_org uuid, p_canal text default null)
returns uuid[]
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_org is null or p_org is distinct from public.current_org_id() then
    raise exception 'organização da sessão mudou';
  end if;
  return (
    with pend as (
      select v.id, v.shipping_id, v.pack_id
        from public.ml_vendas v
       where v.org_id = p_org
         and v.sacado_em is null
         and v.status in ('paid', 'partially_refunded', 'refunded')
         and (p_canal is null or v.canal = p_canal)
    ), alvo as (
      select p.id from pend p
      union
      select m.id from pend p join public.ml_vendas m on m.org_id = p_org and m.shipping_id = p.shipping_id
      union
      select m.id from pend p join public.ml_vendas m on m.org_id = p_org and m.pack_id = p.pack_id
    )
    select coalesce(array_agg(a.id), '{}') from alvo a
  );
end;
$$;

revoke all on function public.ml_vendas_pendentes_ids(uuid, text) from public, anon;
grant execute on function public.ml_vendas_pendentes_ids(uuid, text) to authenticated;
