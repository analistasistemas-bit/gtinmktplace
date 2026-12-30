-- ADR-0236: peça reservada para o Full sai da quantidade à venda. Aqui: despacho, fila do reenvio de estoque e travas.
-- O desconto em si é feito por quem manda estoque ao Mercado Livre (`_shared/estoque/reserva-full.ts`). A casa não muda.

-- Plano reservado antes desta versão não passou pela conferência ao vivo da reserva. Não há nenhum hoje; se surgir, volta a rascunho antes.
-- A trava fica dentro do bloco: o `db push` não aceita `lock table` solto (25P01).
do $$ begin
  lock table public.envios_full in access exclusive mode; -- reserva em andamento termina antes da checagem
  if exists (select 1 from public.envios_full where status = 'reservado') then raise exception 'Há plano reservado: resolva antes de aplicar.'; end if;
end $$;

alter table public.envios_full drop constraint envios_full_status_check;
alter table public.envios_full add constraint envios_full_status_check check (status in ('rascunho','reservado','despachado','cancelado'));
alter table public.envios_full add column despachado_por uuid references auth.users(id), add column despachado_em timestamptz;

-- SKUs cuja quantidade à venda mudou por causa de um plano. Uma linha por SKU; `enfileirado_em` nulo = falta mandar;
-- `aplicado_em` nulo = o worker ainda não confirmou o envio DESTE pedido ao Mercado Livre.
create table public.envios_full_push (
  org_id         uuid not null references public.organizations(id) on delete cascade,
  codigo         text not null,
  codigo_pai     text not null,
  pedido_em      timestamptz not null default clock_timestamp(),
  enfileirado_em timestamptz,
  aplicado_em    timestamptz,
  primary key (org_id, codigo)
);
alter table public.envios_full_push enable row level security;
revoke all on public.envios_full_push from anon, authenticated;

-- Reservado por SKU na org de quem pergunta. Só a tela chama; os workers leem as tabelas com service role.
create function public.envio_full_reservas()
returns table (codigo text, quantidade int) language sql stable security definer set search_path = ''
as $$
  select i.codigo, i.quantidade
    from public.envios_full_itens i join public.envios_full e on e.id = i.envio_id
   where i.org_id = (select public.current_org_id()) and i.aberto and e.status in ('reservado','despachado')
$$;
revoke all on function public.envio_full_reservas() from public, anon, service_role;
grant execute on function public.envio_full_reservas() to authenticated;

-- Regras de passagem de etapa. Ficam no gatilho para valer em qualquer ação do plano.
create function public.envio_full_transicao()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_ruins text;
begin
  if old.status = 'despachado' then
    -- `versao` sobe só em `envio_full_despachar`: `reservar` não pode desfazer um despacho.
    if new.status = 'despachado' and new.remessa_ml is not distinct from old.remessa_ml and new.versao = old.versao then return new; end if;
    if new.status = 'reservado' and new.versao = old.versao + 1 then return new; end if;
    raise exception 'Este plano já foi despachado. Desfaça o despacho antes de mudar.' using errcode = '23514';
  end if;
  if new.status = 'despachado' and old.status <> 'reservado' then
    raise exception 'Reserve o plano antes.' using errcode = '23514';
  end if;
  if old.status = 'rascunho' and new.status = 'reservado' then
    select string_agg(concat_ws(' ', i.produto, i.cor, i.tamanho), '; ' order by i.produto, i.codigo) into v_ruins
      from public.envios_full_itens i where i.envio_id = new.id and public.kit_participante(new.org_id, i.codigo);
    if v_ruins is not null then
      raise exception 'Faz parte de um kit: %. Tire do plano.', left(v_ruins, 600) using errcode = '23514';
    end if;
    select string_agg(concat_ws(' ', i.produto, i.cor, i.tamanho), '; ' order by i.produto, i.codigo) into v_ruins
      from public.envios_full_itens i
     where i.envio_id = new.id and exists (select 1 from public.estoque_divergencias d
             where d.org_id = new.org_id and d.codigo = i.codigo and d.avisada_em is not null and d.resolvida_em is null);
    if v_ruins is not null then
      raise exception 'O estoque está diferente do Mercado Livre: %. Acerte em Estoque e reserve de novo.', left(v_ruins, 600) using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger envios_full_transicao before update on public.envios_full
  for each row execute function public.envio_full_transicao();

create function public.envio_full_item_despachado()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.envios_full where id = coalesce(new.envio_id, old.envio_id) and status = 'despachado') then
    raise exception 'Este plano já foi despachado. Desfaça o despacho antes de mudar.' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger envios_full_itens_despachado before insert or update or delete on public.envios_full_itens
  for each row execute function public.envio_full_item_despachado();

-- Fila do reenvio, na mesma transação da mudança.
create function public.envio_full_marcar_plano()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.envios_full_push (org_id, codigo, codigo_pai)
  select org_id, codigo, codigo_pai from public.envios_full_itens where envio_id = new.id
  on conflict (org_id, codigo) do update set codigo_pai = excluded.codigo_pai, pedido_em = clock_timestamp(), enfileirado_em = null, aplicado_em = null;
  return null;
end $$;
create trigger envios_full_marcar_push after update of status on public.envios_full
  for each row when ((old.status in ('reservado','despachado')) is distinct from (new.status in ('reservado','despachado')))
  execute function public.envio_full_marcar_plano();

create function public.envio_full_marcar_item()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.envios_full_push (org_id, codigo, codigo_pai)
  select old.org_id, old.codigo, old.codigo_pai from public.envios_full where id = old.envio_id and status = 'reservado'
  on conflict (org_id, codigo) do update set codigo_pai = excluded.codigo_pai, pedido_em = clock_timestamp(), enfileirado_em = null, aplicado_em = null;
  return null;
end $$;
create trigger envios_full_itens_marcar_qtd after update of quantidade on public.envios_full_itens
  for each row when (old.quantidade is distinct from new.quantidade) execute function public.envio_full_marcar_item();
create trigger envios_full_itens_marcar_fora after delete on public.envios_full_itens
  for each row execute function public.envio_full_marcar_item();

-- Despacha (p_valor) ou desfaz. p_dados: {status, versao, remessa} que a tela mostrava. A edge confere o ML antes de chamar.
create function public.envio_full_despachar(p_org uuid, p_user uuid, p_envio uuid, p_valor boolean, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_e public.envios_full; v_ruins text;
begin
  perform pg_advisory_xact_lock(hashtextextended('envio_full:' || p_org::text, 0));
  select * into v_e from public.envios_full where id = p_envio and org_id = p_org for update;
  if not found then raise exception 'Plano não encontrado.' using errcode = 'P0002'; end if;
  if p_valor is null then raise exception 'Dados inválidos.' using errcode = '22023'; end if;
  if p_dados->>'status' is distinct from v_e.status or (p_dados->>'versao')::int is distinct from v_e.versao
     or p_dados->>'remessa' is distinct from v_e.remessa_ml then
    raise exception 'O plano mudou enquanto você olhava. Confira de novo.' using errcode = '23514';
  end if;

  if not p_valor then
    if v_e.status <> 'despachado' then raise exception 'Este plano não está despachado.' using errcode = '23514'; end if;
    update public.envios_full set status = 'reservado', versao = versao + 1, despachado_por = null, despachado_em = null where id = p_envio;
    return jsonb_build_object('status', 'reservado');
  end if;

  if v_e.status <> 'reservado' then raise exception 'Reserve o plano antes.' using errcode = '23514'; end if;
  if v_e.remessa_ml is null or exists (select 1 from public.envios_full_itens where envio_id = p_envio and conferido_em is null) then
    raise exception 'Confira todos os itens antes de despachar.' using errcode = '23514';
  end if;
  select string_agg(concat_ws(' ', i.produto, i.cor, i.tamanho), '; ' order by i.produto, i.codigo) into v_ruins
    from public.envios_full_itens i left join lateral public.envio_full_saldo(p_org, i.codigo) s on true
   where i.envio_id = p_envio and i.quantidade > coalesce(s.estoque, 0);
  if v_ruins is not null then
    raise exception 'Falta estoque em casa: %. Diminua a quantidade antes de despachar.', left(v_ruins, 600) using errcode = '23514';
  end if;
  select string_agg(concat_ws(' ', i.produto, i.cor, i.tamanho), '; ' order by i.produto, i.codigo) into v_ruins
    from public.envios_full_itens i
   where i.envio_id = p_envio and i.item_externo_id is distinct from public.envio_full_anuncio(p_org, i.codigo_pai, i.codigo);
  if v_ruins is not null then
    raise exception 'O número do anúncio mudou: %. Atualize os números e confira de novo.', left(v_ruins, 600) using errcode = '23514';
  end if;
  if exists (select 1 from public.envios_full_itens i left join public.envios_full_push p on p.org_id = i.org_id and p.codigo = i.codigo
              where i.envio_id = p_envio and p.aplicado_em is null) then
    raise exception 'As peças ainda estão saindo da venda. Tente de novo em 1 minuto.' using errcode = '23514';
  end if;
  update public.envios_full set status = 'despachado', despachado_por = p_user, despachado_em = now() where id = p_envio;
  return jsonb_build_object('status', 'despachado');
end $$;
revoke all on function public.envio_full_despachar(uuid, uuid, uuid, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.envio_full_despachar(uuid, uuid, uuid, boolean, jsonb) to service_role;

revoke all on function public.envio_full_transicao() from public, anon, authenticated, service_role;
revoke all on function public.envio_full_item_despachado() from public, anon, authenticated, service_role;
revoke all on function public.envio_full_marcar_plano() from public, anon, authenticated, service_role;
revoke all on function public.envio_full_marcar_item() from public, anon, authenticated, service_role;

-- Corpo de 20261108004705 + peça reservada para o Full (último caso) e a trava. `volatile` para ler depois da trava.
create or replace function public.kit_variacao_base_em_kit(p_org uuid, p_codigos text[])
returns text language plpgsql volatile security definer set search_path = ''
as $$
begin
  -- Trava das RPCs do plano, até o fim da transação: kit e reserva do mesmo SKU nunca passam juntos. Compartilhada: um kit não
  -- espera outro (quem chama já segura linhas de kit, e a exclusiva daria deadlock entre kits).
  perform pg_advisory_xact_lock_shared(hashtextextended('envio_full:' || p_org::text, 0));
  return case
    when exists (
      select 1 from public.variacoes v join public.familias f on f.id = v.familia_id
      where v.org_id = p_org and v.codigo = any(p_codigos)
        and (f.kit_multiplicador is not null or exists (
          select 1 from public.familias k
          where k.org_id = p_org and k.kit_base_codigo_pai = f.codigo_pai and k.kit_multiplicador is not null))
    ) then 'SKU com kit vinculado: kit com variação não pode usar esta base.'
    when exists (
      select 1 from public.kits_virtuais k
      join public.kits_virtuais_componentes c on c.kit_id = k.id
      where k.org_id = p_org and k.status <> 'encerrado'
        and (c.codigo = any(p_codigos) or exists (
          select 1 from public.anuncios_externos_itens i
          where i.org_id = p_org and i.sku = any(p_codigos)
            and (i.user_product_id = c.user_product_id or i.item_externo_id = c.item_externo_id)))
    ) then 'SKU em Kit Virtual: kit com variação não pode usar esta base.'
    when exists (
      select 1 from public.envios_full_itens i join public.envios_full e on e.id = i.envio_id
      where i.org_id = p_org and i.codigo = any(p_codigos) and i.aberto and e.status in ('reservado','despachado')
    ) then 'SKU reservado em um plano de envio ao Full: kit com variação não pode usar esta base.'
  end;
end
$$;

-- Corpo de 20261229183524 comparando com o vendável (casa menos reservado).
create or replace function public.estoque_divergencias_abertas()
returns table (codigo_pai text, codigo text, item_externo_id text, saldo_local integer, saldo_ml integer, conferida_em timestamptz)
language sql stable security invoker set search_path = '' as $$
  select c.codigo_pai, c.codigo, c.item_externo_id, c.vendavel, c.saldo_ml, c.ultima_rodada
    from (
      select distinct on (d.id) d.codigo_pai, d.codigo, d.item_externo_id, d.saldo_ml, d.ultima_rodada,
             case when r.quantidade is null then v.estoque else greatest(v.estoque - r.quantidade, 0) end as vendavel
        from public.estoque_divergencias d
        join public.variacoes v on v.org_id = d.org_id and v.codigo = d.codigo
        join public.familias f on f.id = v.familia_id
        left join public.envio_full_reservas() r on r.codigo = d.codigo
       where d.org_id = (select public.current_org_id())
         and d.avisada_em is not null and d.resolvida_em is null
       order by d.id, f.criado_em desc, f.id desc
    ) c
   where c.vendavel <> c.saldo_ml;
$$;

