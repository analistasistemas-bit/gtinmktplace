-- ADR-0231: frete de venda devolvida confirmado na fatura do ML. Valores repetidos em cada pedido do envio, como já é
-- `frete_vendedor`. Nulo = fatura não lida (vale a conta antiga). Teste: supabase/tests/frete_devolucao_fatura.sql.
set local lock_timeout = '3s';   -- tabela quente: falha rápido em vez de enfileirar atrás de gravação longa

alter table public.ml_vendas
  add column frete_fatura_cobrado   numeric,
  add column frete_fatura_cancelado numeric,
  add column frete_devolucao        numeric,
  add column frete_fatura_lida_em   timestamptz;

-- Envios com devolução a ler, de UMA org por chamada (a mais prioritária fora de p_excluir): nunca lidos primeiro, depois
-- os lidos há mais tempo. Releitura no máximo 1×/dia, enquanto a devolução é recente.
create function public.frete_fatura_pendentes(p_excluir uuid[], p_limite integer)
returns table (org_id uuid, order_ids bigint[])
language sql stable security invoker set search_path = '' as $$
  with devolvidas as (
    select distinct v.org_id, v.shipping_id, v.pack_id, v.order_id
      from public.ml_vendas v
     where v.tem_devolucao and v.org_id is not null and v.canal = 'mercado_livre'
       and v.org_id <> all (coalesce(p_excluir, '{}'))
  ), membros as (
    select d.org_id, v.order_id, v.date_created, v.frete_fatura_lida_em,
           coalesce(v.shipping_id, v.pack_id, v.order_id) as envio
      from devolvidas d
      join public.ml_vendas v on v.org_id = d.org_id and v.shipping_id = d.shipping_id
    union
    select d.org_id, v.order_id, v.date_created, v.frete_fatura_lida_em, coalesce(v.shipping_id, v.pack_id, v.order_id)
      from devolvidas d
      join public.ml_vendas v on v.org_id = d.org_id and v.pack_id = d.pack_id and v.shipping_id is null
     where d.shipping_id is null
    union
    select d.org_id, v.order_id, v.date_created, v.frete_fatura_lida_em, coalesce(v.shipping_id, v.pack_id, v.order_id)
      from devolvidas d
      join public.ml_vendas v on v.org_id = d.org_id and v.order_id = d.order_id
     where d.shipping_id is null and d.pack_id is null
  ), envios as (
    select m.org_id, m.envio, array_agg(m.order_id order by m.order_id) as order_ids, max(m.date_created) as criada,
           bool_or(m.frete_fatura_lida_em is null) as nunca, min(m.frete_fatura_lida_em) as lida
      from membros m group by m.org_id, m.envio
  ), fila as (
    select e.* from envios e
     where e.nunca
        or (e.lida < now() - interval '20 hours' and exists (
             select 1 from public.ml_devolucoes d
              where d.org_id = e.org_id and d.order_id = any (e.order_ids)
                and case when d.fechado_em is null then d.aberto_em > now() - interval '120 days'
                         else greatest(d.fechado_em, d.recebida_em) > now() - interval '45 days' end))
  ), alvo as (
    select f.org_id from fila f order by f.nunca desc, f.lida, f.criada desc limit 1
  )
  select f.org_id, f.order_ids from fila f join alvo a on a.org_id = f.org_id
   order by f.nunca desc, f.lida, f.criada desc
   limit p_limite;
$$;

-- p_linhas: [{ order_ids: [..], cobrado, cancelado, devolucao }]. Valor nulo = a fatura não trouxe o envio: mantém o gravado.
-- `atualizado_em` só anda quando um valor muda: invalida o cache mensal (ADR-0159) e avisa o poll das telas.
create function public.frete_fatura_gravar(p_org uuid, p_linhas jsonb)
returns void language sql security invoker set search_path = '' as $$
  with novo as (
    select (o.id)::bigint as order_id, l.cobrado, l.cancelado, l.devolucao
      from jsonb_to_recordset(p_linhas) as l(order_ids jsonb, cobrado numeric, cancelado numeric, devolucao numeric)
      cross join lateral jsonb_array_elements_text(l.order_ids) as o(id)
  )
  update public.ml_vendas v
     set frete_fatura_cobrado   = coalesce(n.cobrado, v.frete_fatura_cobrado),
         frete_fatura_cancelado = coalesce(n.cancelado, v.frete_fatura_cancelado),
         frete_devolucao        = coalesce(n.devolucao, v.frete_devolucao),
         frete_fatura_lida_em   = now(),
         atualizado_em = case
           when (coalesce(n.cobrado, v.frete_fatura_cobrado), coalesce(n.cancelado, v.frete_fatura_cancelado), coalesce(n.devolucao, v.frete_devolucao))
                is distinct from (v.frete_fatura_cobrado, v.frete_fatura_cancelado, v.frete_devolucao)
           then now() else v.atualizado_em end
    from novo n
   where v.org_id = p_org and v.order_id = n.order_id;
$$;

revoke all on function public.frete_fatura_pendentes(uuid[], integer) from public, anon, authenticated;
revoke all on function public.frete_fatura_gravar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.frete_fatura_pendentes(uuid[], integer) to service_role;
grant execute on function public.frete_fatura_gravar(uuid, jsonb) to service_role;
