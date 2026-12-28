-- ADR-0231: frete de venda devolvida confirmado na fatura do ML. Uma linha por ENVIO (é dele que a fatura fala); os pedidos leem
-- pelo campo calculado `frete_fatura`, então nunca há cópia velha em pedido irmão. Teste: supabase/tests/frete_devolucao_fatura.sql.

create table public.ml_envio_fatura (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  envio      bigint not null,            -- coalesce(shipping_id, pack_id, order_id) de ml_vendas
  cobrado    numeric,                    -- frete de ida (CXDE); nulo = ainda sem leitura completa
  cancelado  numeric,                    -- cancelamento dele (BXDE)
  devolucao  numeric,                    -- tarifa de devolução (CXDED − BXDED)
  com_venda  boolean not null,           -- tinha pedido faturável na última conferência (só para `frete_fatura_revisar`)
  order_ids  bigint[] not null,          -- pedidos que o envio tinha na tentativa, em ordem
  pendente   boolean not null,           -- a última tentativa não trouxe a leitura completa
  tentada_em timestamptz not null default now(),
  proxima_em timestamptz not null,       -- antes disto a fila não volta a este envio
  primary key (org_id, envio)
);
alter table public.ml_envio_fatura enable row level security;
revoke insert, update, delete, truncate on public.ml_envio_fatura from anon, authenticated;
create policy "ml_envio_fatura: select org" on public.ml_envio_fatura
  for select to authenticated using (org_id = (select public.current_org_id()));

-- Venda sem envio nem pack; os outros dois casos já têm índice (ml_vendas_org_shipping_idx e ml_vendas_org_pack_idx).
create index ml_vendas_org_order_idx on public.ml_vendas (org_id, order_id) where shipping_id is null and pack_id is null;

-- Pedidos de um envio. Três consultas indexadas; um `coalesce(...) = envio` varreria a tabela.
create function public.ml_envio_pedidos(p_org uuid, p_envio bigint)
returns table (id uuid, order_id bigint, faturavel boolean, date_created timestamptz)
language sql stable security invoker set search_path = '' as $$
  select v.id, v.order_id, v.status in ('paid', 'partially_refunded', 'refunded'), v.date_created
    from public.ml_vendas v where v.org_id = p_org and v.shipping_id = p_envio and v.canal = 'mercado_livre'
  union all
  select v.id, v.order_id, v.status in ('paid', 'partially_refunded', 'refunded'), v.date_created
    from public.ml_vendas v where v.org_id = p_org and v.pack_id = p_envio and v.shipping_id is null and v.canal = 'mercado_livre'
  union all
  select v.id, v.order_id, v.status in ('paid', 'partially_refunded', 'refunded'), v.date_created
    from public.ml_vendas v where v.org_id = p_org and v.order_id = p_envio and v.shipping_id is null and v.pack_id is null and v.canal = 'mercado_livre';
$$;

create function public.ml_envio_fatura_json(p_org uuid, p_envio bigint)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('cobrado', f.cobrado, 'cancelado', f.cancelado, 'devolucao', f.devolucao,
           'com_venda', exists (select 1 from public.ml_envio_pedidos(p_org, p_envio) p where p.faturavel))
    from public.ml_envio_fatura f
   where f.org_id = p_org and f.envio = p_envio and f.cobrado is not null;
$$;

-- Campo calculado do PostgREST (`select=frete_fatura`). `com_venda` é ao vivo: as telas leem recortes (origem, data) que podem
-- trazer só o pedido cancelado; sem ele a devolução parcial pareceria total. Nulo = fatura não lida.
-- SEM `set search_path` de propósito: com ele o Postgres não expande a função na consulta e monta a linha inteira, `raw` junto
-- (medido: 5,7 s contra milissegundos). Os nomes são todos qualificados.
create function public.frete_fatura(v public.ml_vendas)
returns jsonb language sql stable security invoker as $$
  select public.ml_envio_fatura_json(v.org_id, coalesce(v.shipping_id, v.pack_id, v.order_id));
$$;

-- Envios a ler, de UMA org por chamada: a tentada há mais tempo fora de p_excluir (rodízio: org com falha vai para o fim da
-- fila). Entram os com devolução nunca tentados, os que mudaram de pedidos e, vencido o prazo, os incompletos e os recentes.
create function public.frete_fatura_pendentes(p_excluir uuid[], p_limite integer)
returns table (org_id uuid, envio bigint, order_ids bigint[])
language sql stable security invoker set search_path = '' as $$
  with envios as (
    select distinct v.org_id, coalesce(v.shipping_id, v.pack_id, v.order_id) as envio
      from public.ml_vendas v
     where v.tem_devolucao and v.org_id is not null and v.canal = 'mercado_livre'
    union
    select f.org_id, f.envio from public.ml_envio_fatura f   -- segue mesmo se o pedido com devolução saiu deste envio
  ), fila as (
    select e.org_id, e.envio, p.order_ids, p.criada, f.tentada_em
      from envios e
      left join public.ml_envio_fatura f on f.org_id = e.org_id and f.envio = e.envio
      cross join lateral (
        select array_agg(m.order_id order by m.order_id) as order_ids, max(m.date_created) as criada
          from public.ml_envio_pedidos(e.org_id, e.envio) m
      ) p
     where e.org_id <> all (coalesce(p_excluir, '{}'))
       and (f.envio is null or f.proxima_em <= now() or f.order_ids <> p.order_ids)
       and p.order_ids is not null
       and (f.envio is null or f.pendente or f.order_ids <> p.order_ids or exists (
             select 1 from public.ml_devolucoes d
              where d.org_id = e.org_id and d.order_id = any (p.order_ids)
                and case when d.fechado_em is null then d.aberto_em > now() - interval '120 days'
                         else greatest(d.fechado_em, d.recebida_em) > now() - interval '45 days' end))
  ), alvo as (
    select x.org_id from (select distinct q.org_id from fila q) x
     order by (select max(f.tentada_em) from public.ml_envio_fatura f where f.org_id = x.org_id) nulls first, x.org_id
     limit 1
  )
  select q.org_id, q.envio, q.order_ids from fila q join alvo a on a.org_id = q.org_id
   order by q.tentada_em nulls first, q.criada desc, q.envio
   limit p_limite;
$$;

-- p_linhas: [{ envio, order_ids: [..], cobrado, cancelado, devolucao }]. Valor nulo = leitura incompleta: mantém o gravado.
-- Próxima tentativa: 24 h se completa, 7 dias se incompleta, 6 h se a chamada falhou (p_falha).
-- `atualizado_em` dos pedidos só anda quando um valor muda: invalida o cache mensal (ADR-0159) e avisa o poll das telas.
create function public.frete_fatura_gravar(p_org uuid, p_linhas jsonb, p_falha boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  l record;
  v_antes public.ml_envio_fatura;
  v_com_venda boolean;
  v_pedidos bigint[];
  v_agora bigint[];
begin
  for l in select * from jsonb_to_recordset(p_linhas) as x(envio bigint, order_ids jsonb, cobrado numeric, cancelado numeric, devolucao numeric)
  loop
    select * into v_antes from public.ml_envio_fatura f where f.org_id = p_org and f.envio = l.envio;
    select coalesce(bool_or(p.faturavel), false), array_agg(p.order_id order by p.order_id) into v_com_venda, v_agora
      from public.ml_envio_pedidos(p_org, l.envio) p;
    select array_agg(x::bigint order by x::bigint) into v_pedidos from jsonb_array_elements_text(l.order_ids) x;
    -- Pedido entrou ou saiu do envio durante a consulta ao ML: a resposta pode somar outro envio. Descarta; a fila relê.
    continue when v_agora is distinct from v_pedidos;
    insert into public.ml_envio_fatura as f (org_id, envio, cobrado, cancelado, devolucao, com_venda, order_ids, pendente, tentada_em, proxima_em)
    values (p_org, l.envio, l.cobrado, l.cancelado, l.devolucao, v_com_venda, v_pedidos, l.cobrado is null, now(),
            now() + case when p_falha then interval '6 hours' when l.cobrado is null then interval '7 days' else interval '24 hours' end)
    on conflict (org_id, envio) do update
      set cobrado = coalesce(excluded.cobrado, f.cobrado), cancelado = coalesce(excluded.cancelado, f.cancelado),
          devolucao = coalesce(excluded.devolucao, f.devolucao), com_venda = excluded.com_venda, order_ids = excluded.order_ids,
          pendente = excluded.pendente, tentada_em = excluded.tentada_em, proxima_em = excluded.proxima_em;
    if coalesce(l.cobrado, v_antes.cobrado) is not null
       and (coalesce(l.cobrado, v_antes.cobrado), coalesce(l.cancelado, v_antes.cancelado), coalesce(l.devolucao, v_antes.devolucao), v_com_venda)
         is distinct from (v_antes.cobrado, v_antes.cancelado, v_antes.devolucao, v_antes.com_venda) then
      update public.ml_vendas v set atualizado_em = now()
       where v.id in (select p.id from public.ml_envio_pedidos(p_org, l.envio) p);
    end if;
  end loop;
end;
$$;

-- Envio que ganhou ou perdeu a última venda desde a conferência: quem lê ao vivo já vê certo, mas o cache mensal e a tela aberta
-- guardam o pedido irmão. Marca os pedidos como alterados. No worker, e não em trigger, para dois syncs não se travarem.
create function public.frete_fatura_revisar()
returns void language plpgsql security invoker set search_path = '' as $$
declare
  e record;
begin
  for e in
    select f.org_id, f.envio, x.agora from public.ml_envio_fatura f
      cross join lateral (select coalesce(bool_or(p.faturavel), false) as agora from public.ml_envio_pedidos(f.org_id, f.envio) p) x
     where f.cobrado is not null and f.com_venda <> x.agora
  loop
    update public.ml_envio_fatura f set com_venda = e.agora where f.org_id = e.org_id and f.envio = e.envio;
    update public.ml_vendas v set atualizado_em = now()
     where v.id in (select p.id from public.ml_envio_pedidos(e.org_id, e.envio) p);
  end loop;
end;
$$;

revoke all on function public.frete_fatura(public.ml_vendas) from public, anon;
revoke all on function public.ml_envio_fatura_json(uuid, bigint) from public, anon;
revoke all on function public.ml_envio_pedidos(uuid, bigint) from public, anon;
grant execute on function public.frete_fatura(public.ml_vendas) to authenticated, service_role;
grant execute on function public.ml_envio_fatura_json(uuid, bigint) to authenticated, service_role;
grant execute on function public.ml_envio_pedidos(uuid, bigint) to authenticated, service_role;
revoke all on function public.frete_fatura_pendentes(uuid[], integer) from public, anon, authenticated;
revoke all on function public.frete_fatura_gravar(uuid, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.frete_fatura_revisar() from public, anon, authenticated;
grant execute on function public.frete_fatura_pendentes(uuid[], integer) to service_role;
grant execute on function public.frete_fatura_gravar(uuid, jsonb, boolean) to service_role;
grant execute on function public.frete_fatura_revisar() to service_role;
