-- ADR-0217 (adendo 23/12): atraso marcado pelo ML (`delayed`) não é o mesmo que afetar a reputação.
-- true = não afeta (etiqueta impressa até o prazo e entrega no mesmo dia); false = pode afetar; null = ainda não classificado.
-- Os atrasos já gravados entram de novo na fila da varredura até ganhar classificação.
alter table public.envios_despacho add column if not exists sem_impacto boolean;

-- Leitura concorrente ou parcial não desfaz o que já foi confirmado: "não afeta" é definitivo, a classificação nunca volta
-- a null e vale a entrega mais antiga.
create or replace function public.envios_despacho_preserva()
returns trigger language plpgsql set search_path = public as $$
begin
  new.sem_impacto := case when old.sem_impacto then true else coalesce(new.sem_impacto, old.sem_impacto) end;
  new.entregue_em := least(old.entregue_em, new.entregue_em); -- least ignora null
  return new;
end $$;
revoke execute on function public.envios_despacho_preserva() from public, anon, authenticated;
create or replace trigger envios_despacho_preserva before update on public.envios_despacho
  for each row execute function public.envios_despacho_preserva();

-- O tipo de retorno muda: drop + create, com os mesmos grants de antes.
drop function public.envios_listar(timestamptz);
create function public.envios_listar(p_desde timestamptz)
returns table (
  order_id bigint, pack_id bigint, date_created timestamptz, venda_status text,
  shipping_id bigint, shipping_status text, shipping_substatus text, logistica text,
  prazo timestamptz, sla_status text, entregue_em timestamptz, punido_em timestamptz,
  detectada_em timestamptz, historico boolean, cancelado boolean, titulo text, sem_impacto boolean
)
language sql stable security invoker set search_path = public as $$
  select v.order_id, v.pack_id, v.date_created, v.status,
         v.shipping_id, v.shipping_status, v.shipping_substatus, v.shipping_logistic,
         e.prazo, e.sla_status, e.entregue_em, e.punido_em,
         e.detectada_em, coalesce(e.historico, false), coalesce(e.cancelado, false),
         (select i.titulo from public.ml_vendas_itens i where i.venda_id = v.id order by i.id limit 1),
         e.sem_impacto
    from public.ml_vendas v
    left join public.envios_despacho e on e.org_id = v.org_id and e.shipping_id = v.shipping_id
   where v.org_id = (select public.current_org_id())
     and v.shipping_id is not null
     and v.shipping_logistic in ('xd_drop_off', 'drop_off')
     and v.date_created >= p_desde
   order by v.date_created desc
$$;
revoke execute on function public.envios_listar(timestamptz) from public, anon;
grant execute on function public.envios_listar(timestamptz) to authenticated;

create or replace function public.envios_badge()
returns integer
language sql stable security invoker set search_path = public as $$
  select count(distinct v.order_id)::int
    from public.envios_despacho e
    join public.ml_vendas v on v.org_id = e.org_id and v.shipping_id = e.shipping_id
   where e.org_id = (select public.current_org_id())
     and e.sla_status = 'delayed' and not e.historico
     and e.sem_impacto is not true
     and v.date_created >= now() - interval '60 days'
     and v.shipping_logistic in ('xd_drop_off', 'drop_off')
     and e.detectada_em > coalesce(
       (select ev.visto_em from public.envios_visto ev
         where ev.user_id = (select auth.uid()) and ev.org_id = e.org_id), '-infinity'::timestamptz)
$$;

drop function public.envios_candidatos(uuid, int, int);
create function public.envios_candidatos(p_org uuid, p_limite int, p_reserva int)
returns table (
  shipping_id bigint, shipping_status text, shipping_substatus text, logistica text, tem_linha boolean,
  prazo timestamptz, sla_status text, entregue_em timestamptz, punido_em timestamptz, detectada_em timestamptz,
  historico boolean, sem_impacto boolean
)
language sql stable security definer set search_path = public as $$
  with s as (
    select distinct on (v.shipping_id) v.shipping_id, v.shipping_status, v.shipping_substatus,
           v.shipping_logistic, v.date_created
      from public.ml_vendas v
     where v.org_id = p_org and v.shipping_id is not null
       and v.shipping_logistic in ('xd_drop_off', 'drop_off')
       and v.date_created >= now() - interval '60 days'
     order by v.shipping_id, v.date_created desc
  ), c as (
    select s.*, e.shipping_id is not null as tem_linha, e.prazo, e.sla_status, e.entregue_em, e.punido_em,
           e.detectada_em, coalesce(e.historico, false) as historico, e.verificado_em, e.sem_impacto,
           (s.date_created >= now() - interval '3 days'
             or (e.shipping_id is not null and e.entregue_em is null
                 and coalesce(s.shipping_status, '') not in ('shipped', 'delivered', 'not_delivered', 'cancelled'))) as urgente
      from s
      left join public.envios_despacho e on e.org_id = p_org and e.shipping_id = s.shipping_id
     where e.shipping_id is null or not e.final
        or (e.sla_status = 'delayed' and e.sem_impacto is null) -- atraso ainda sem classificação (inclui os antigos)
  ), u as (
    select * from c where urgente
     order by verificado_em nulls first, date_created desc
     limit greatest(p_limite - p_reserva, 0)
  ), r as (
    select * from c where not urgente
     order by verificado_em nulls first, date_created desc
     limit p_limite - (select count(*) from u)
  )
  select shipping_id, shipping_status, shipping_substatus, shipping_logistic, tem_linha,
         prazo, sla_status, entregue_em, punido_em, detectada_em, historico, sem_impacto
    from (select * from u union all select * from r) x
$$;
revoke execute on function public.envios_candidatos(uuid, int, int) from public, anon, authenticated;
grant execute on function public.envios_candidatos(uuid, int, int) to service_role;
