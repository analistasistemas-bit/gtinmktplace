-- ADR-0231: frete de venda devolvida confirmado na fatura do ML. Valores repetidos em cada pedido do envio, como já é
-- `frete_vendedor`. Nulo = fatura não lida (vale a conta antiga). Teste: supabase/tests/frete_devolucao_fatura.sql.
set local lock_timeout = '3s';   -- tabela quente: falha rápido em vez de enfileirar atrás de gravação longa

alter table public.ml_vendas
  add column frete_fatura_cobrado    numeric,
  add column frete_fatura_cancelado  numeric,
  add column frete_devolucao         numeric,
  add column frete_fatura_lida_em    timestamptz,   -- última leitura completa
  add column frete_fatura_tentada_em timestamptz;   -- última tentativa, com ou sem resposta aproveitável

-- A fatura é do ENVIO: se o pedido troca de envio, os valores do antigo não valem para o novo (nem a data da leitura).
create function public.ml_vendas_zera_frete_fatura()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.frete_fatura_cobrado := null;
  new.frete_fatura_cancelado := null;
  new.frete_devolucao := null;
  new.frete_fatura_lida_em := null;
  new.frete_fatura_tentada_em := null;
  return new;
end;
$$;
create trigger ml_vendas_zera_frete_fatura
  before update of shipping_id on public.ml_vendas
  for each row
  when (old.shipping_id is distinct from new.shipping_id and old.frete_fatura_tentada_em is not null)
  execute function public.ml_vendas_zera_frete_fatura();

-- O envio (ou o pack sem envio) ainda tem pedido faturável?
create function public.frete_envio_tem_venda(p_org uuid, p_shipping bigint, p_pack bigint)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case when p_shipping is not null
    then exists (select 1 from public.ml_vendas m where m.org_id = p_org and m.shipping_id = p_shipping
                    and m.status in ('paid', 'partially_refunded', 'refunded'))
    else exists (select 1 from public.ml_vendas m where m.org_id = p_org and m.pack_id = p_pack and m.shipping_id is null
                    and m.status in ('paid', 'partially_refunded', 'refunded')) end;
$$;

-- Campo calculado do PostgREST (`select=envio_com_venda`). As telas leem recortes (origem, data) que podem trazer só o pedido
-- cancelado; sem isto a devolução parcial pareceria total. Nulo = fatura não lida.
-- SEM `set search_path` de propósito: com ele o Postgres não expande a função na consulta e monta a linha inteira, `raw` junto
-- (medido: 5,7 s contra milissegundos). Os nomes são todos qualificados.
create function public.envio_com_venda(v public.ml_vendas)
returns boolean language sql stable security invoker as $$
  select case when v.frete_fatura_cobrado is null then null
              when v.status in ('paid', 'partially_refunded', 'refunded') then true
              else public.frete_envio_tem_venda(v.org_id, v.shipping_id, v.pack_id) end;
$$;

-- Envios com devolução a ler, de UMA org por chamada (a mais prioritária fora de p_excluir): nunca tentados primeiro, depois
-- os tentados há mais tempo. Relê no máximo 1×/dia enquanto a devolução é recente; leitura incompleta antiga, 1×/semana.
create function public.frete_fatura_pendentes(p_excluir uuid[], p_limite integer)
returns table (org_id uuid, envio bigint, order_ids bigint[])
language sql stable security invoker set search_path = '' as $$
  with chaves as (   -- uma linha por envio, para a junção abaixo não multiplicar pedidos
    select distinct v.org_id, v.shipping_id,
           case when v.shipping_id is null then v.pack_id end as pack_id,
           case when v.shipping_id is null and v.pack_id is null then v.order_id end as order_id
      from public.ml_vendas v
     where v.tem_devolucao and v.org_id is not null and v.canal = 'mercado_livre'
       and v.org_id <> all (coalesce(p_excluir, '{}'))
  ), membros as (
    select k.org_id, k.shipping_id as envio, v.order_id, v.date_created, v.frete_fatura_lida_em, v.frete_fatura_tentada_em
      from chaves k join public.ml_vendas v on v.org_id = k.org_id and v.shipping_id = k.shipping_id and v.canal = 'mercado_livre'
    union all
    select k.org_id, k.pack_id, v.order_id, v.date_created, v.frete_fatura_lida_em, v.frete_fatura_tentada_em
      from chaves k join public.ml_vendas v on v.org_id = k.org_id and v.pack_id = k.pack_id and v.shipping_id is null and v.canal = 'mercado_livre'
    union all
    select k.org_id, k.order_id, v.order_id, v.date_created, v.frete_fatura_lida_em, v.frete_fatura_tentada_em
      from chaves k join public.ml_vendas v on v.org_id = k.org_id and v.order_id = k.order_id and v.canal = 'mercado_livre'
  ), envios as (
    select m.org_id, m.envio, array_agg(m.order_id order by m.order_id) as order_ids, max(m.date_created) as criada,
           bool_or(m.frete_fatura_tentada_em is null) as nunca, bool_or(m.frete_fatura_lida_em is null) as incompleta,
           min(m.frete_fatura_tentada_em) as tentada
      from membros m group by m.org_id, m.envio
  ), fila as (
    select e.* from envios e
     where e.nunca
        or (e.incompleta and e.tentada < now() - interval '7 days')
        or (e.tentada < now() - interval '24 hours' and exists (
             select 1 from public.ml_devolucoes d
              where d.org_id = e.org_id and d.order_id = any (e.order_ids)
                and case when d.fechado_em is null then d.aberto_em > now() - interval '120 days'
                         else greatest(d.fechado_em, d.recebida_em) > now() - interval '45 days' end))
  ), alvo as (
    select f.org_id from fila f order by f.nunca desc, f.tentada, f.criada desc, f.envio limit 1
  )
  select f.org_id, f.envio, f.order_ids from fila f join alvo a on a.org_id = f.org_id
   order by f.nunca desc, f.tentada, f.criada desc, f.envio
   limit p_limite;
$$;

-- p_linhas: [{ envio, order_ids: [..], cobrado, cancelado, devolucao }]. Valor nulo = a fatura não trouxe o envio: mantém o
-- gravado e marca só a tentativa. Só grava se o pedido ainda for do envio consultado.
-- `atualizado_em` só anda quando um valor muda: invalida o cache mensal (ADR-0159) e avisa o poll das telas.
create function public.frete_fatura_gravar(p_org uuid, p_linhas jsonb)
returns void language sql security invoker set search_path = '' as $$
  with novo as (
    select l.envio, (o.id)::bigint as order_id, l.cobrado, l.cancelado, l.devolucao
      from jsonb_to_recordset(p_linhas) as l(envio bigint, order_ids jsonb, cobrado numeric, cancelado numeric, devolucao numeric)
      cross join lateral jsonb_array_elements_text(l.order_ids) as o(id)
  )
  update public.ml_vendas v
     set frete_fatura_cobrado    = coalesce(n.cobrado, v.frete_fatura_cobrado),
         frete_fatura_cancelado  = coalesce(n.cancelado, v.frete_fatura_cancelado),
         frete_devolucao         = coalesce(n.devolucao, v.frete_devolucao),
         frete_fatura_lida_em    = case when n.cobrado is null then v.frete_fatura_lida_em else now() end,
         frete_fatura_tentada_em = now(),
         atualizado_em = case
           when (coalesce(n.cobrado, v.frete_fatura_cobrado), coalesce(n.cancelado, v.frete_fatura_cancelado), coalesce(n.devolucao, v.frete_devolucao))
                is distinct from (v.frete_fatura_cobrado, v.frete_fatura_cancelado, v.frete_devolucao)
           then now() else v.atualizado_em end
    from novo n
   where v.org_id = p_org and v.order_id = n.order_id and v.canal = 'mercado_livre'
     and coalesce(v.shipping_id, v.pack_id, v.order_id) = n.envio;
$$;

revoke all on function public.envio_com_venda(public.ml_vendas) from public, anon;
grant execute on function public.envio_com_venda(public.ml_vendas) to authenticated, service_role;
revoke all on function public.frete_envio_tem_venda(uuid, bigint, bigint) from public, anon;
grant execute on function public.frete_envio_tem_venda(uuid, bigint, bigint) to authenticated, service_role;
revoke all on function public.frete_fatura_pendentes(uuid[], integer) from public, anon, authenticated;
revoke all on function public.frete_fatura_gravar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.frete_fatura_pendentes(uuid[], integer) to service_role;
grant execute on function public.frete_fatura_gravar(uuid, jsonb) to service_role;
