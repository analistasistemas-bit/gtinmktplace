-- ADR-0235 — Plano de envio ao Full: o que vai em cada envio, com trava contra mandar a mesma peça duas vezes.
-- Entrega 1: organizar e conferir. O despacho não existe de propósito: só entra com a proteção da quantidade à venda.
-- Não baixa a casa (ADR-0224) e não escreve no Mercado Livre.

create table if not exists public.envios_full (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  numero        int not null,
  status        text not null default 'rascunho' check (status in ('rascunho','reservado','cancelado')),
  -- Sobe quando muda o que vai no envio ou o que já foi separado: a confirmação vale só para o que a pessoa viu.
  versao        int not null default 1,
  remessa_ml    text check (remessa_ml ~ '^[0-9]{1,20}$'),
  criado_por    uuid references auth.users(id),
  criado_em     timestamptz not null default now(),
  reservado_por uuid references auth.users(id),
  reservado_em  timestamptz,
  cancelado_por uuid references auth.users(id),
  cancelado_em  timestamptz,
  unique (org_id, numero),
  unique (id, org_id)
);
-- Um rascunho por org, compartilhado pela equipe.
create unique index if not exists envios_full_um_rascunho on public.envios_full (org_id) where status = 'rascunho';
create unique index if not exists envios_full_remessa_uniq on public.envios_full (org_id, remessa_ml)
  where remessa_ml is not null and status <> 'cancelado';

create table if not exists public.envios_full_itens (
  envio_id        uuid not null,
  org_id          uuid not null,
  codigo          text not null,
  codigo_pai      text not null,
  -- Cópia do cadastro no momento do plano: o relatório não muda se o produto for renomeado.
  produto         text not null,
  cor             text,
  tamanho         text,
  item_externo_id text not null,
  quantidade      int not null check (quantidade > 0),
  separado_em     timestamptz,
  separado_por    uuid references auth.users(id),
  conferido_em    timestamptz,
  conferido_por   uuid references auth.users(id),
  -- Falso só quando o plano é cancelado.
  aberto          boolean not null default true,
  primary key (envio_id, codigo),
  foreign key (envio_id, org_id) references public.envios_full(id, org_id) on delete cascade,
  check (conferido_em is null or separado_em is not null)
);
-- A trava: a mesma cor e tamanho só cabe em um plano aberto.
create unique index if not exists envios_full_itens_um_plano on public.envios_full_itens (org_id, codigo) where aberto;

do $$
declare t text;
begin
  foreach t in array array['envios_full','envios_full_itens'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || ': select org', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = (select public.current_org_id()) and ''reposicao'' = any((select public.modulos_habilitados_da_org())::text[]))',
                   t || ': select org', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- SKU canônico (família mais recente, mesma regra de baixar_estoque). Peça interna.
create or replace function public.envio_full_saldo(p_org uuid, p_codigo text)
returns table (codigo_pai text, produto text, cor text, tamanho text, estoque int, kit boolean)
language sql stable security invoker set search_path = ''
as $$
  select f.codigo_pai, coalesce(nullif(btrim(f.nome_pai), ''), v.nome, v.codigo), v.cor, v.tamanho,
         greatest(coalesce(v.estoque, 0), 0), f.kit_multiplicador is not null
    from public.variacoes v join public.familias f on f.id = v.familia_id
   where v.org_id = p_org and v.codigo = p_codigo
   order by f.criado_em desc, f.id desc limit 1
$$;
revoke all on function public.envio_full_saldo(uuid, text) from public, anon, authenticated, service_role;

-- Número do anúncio vigente desta variação. Nenhum ou mais de um = nulo: não dá para conferir com o painel. Peça interna.
create or replace function public.envio_full_anuncio(p_org uuid, p_pai text, p_codigo text)
returns text language sql stable security invoker set search_path = ''
as $$
  select case when count(distinct n) = 1 then min(n) end from (
    select i.item_externo_id as n from public.anuncios_externos_itens i join public.anuncios_externos a on a.id = i.anuncio_externo_id
     where a.org_id = p_org and a.canal = 'mercado_livre' and a.codigo_pai = p_pai
       and i.sku = p_codigo and not i.retirado and i.item_externo_id is not null
    union
    -- Anúncio com as variações dentro do mesmo número.
    select a.item_externo_id from public.anuncios_externos a
     where a.org_id = p_org and a.canal = 'mercado_livre' and a.codigo_pai = p_pai and a.item_externo_id is not null
       and not exists (select 1 from public.anuncios_externos_itens i where i.anuncio_externo_id = a.id and not i.retirado)
       and (a.variacoes_externas ? p_codigo)
  ) t
$$;
revoke all on function public.envio_full_anuncio(uuid, text, text) from public, anon, authenticated, service_role;

-- Estoque em casa e número do anúncio vigentes dos itens em plano aberto da org de quem pergunta:
-- {codigo: {estoque, anuncio}}. A tela relê enquanto há plano aberto.
create or replace function public.envio_full_situacao_atual()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(i.codigo, jsonb_build_object('estoque', coalesce(s.estoque, 0),
           'anuncio', public.envio_full_anuncio(i.org_id, i.codigo_pai, i.codigo))), '{}'::jsonb)
    from public.envios_full_itens i left join lateral public.envio_full_saldo(i.org_id, i.codigo) s on true
   where i.org_id = (select public.current_org_id()) and i.aberto
     and 'reposicao' = any((select public.modulos_habilitados_da_org())::text[])
$$;
revoke all on function public.envio_full_situacao_atual() from public, anon, service_role;
grant execute on function public.envio_full_situacao_atual() to authenticated;

-- Põe itens no rascunho da org. p_itens: [{codigo, quantidade}]. p_rascunho: o rascunho que a tela mostrava (nulo = nenhum, cria).
-- Tudo ou nada. Repetir a mesma chamada não duplica.
create or replace function public.envio_full_salvar(p_org uuid, p_user uuid, p_rascunho uuid, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_numero int; v_it record; v_s record; v_item text; v_outro record; v_mudou boolean := false;
begin
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Marque pelo menos um produto.' using errcode = '22023';
  end if;
  -- Todas as mudanças de plano da org em fila: volume mínimo, zero corrida.
  perform pg_advisory_xact_lock(hashtextextended('envio_full:' || p_org::text, 0));

  select id, numero into v_id, v_numero from public.envios_full where org_id = p_org and status = 'rascunho' for update;
  if v_id is distinct from p_rascunho then
    raise exception 'O rascunho mudou enquanto você olhava. Confira os planos e salve de novo.' using errcode = '23514';
  end if;
  if v_id is null then
    select coalesce(max(numero), 0) + 1 into v_numero from public.envios_full where org_id = p_org;
    insert into public.envios_full (org_id, numero, criado_por) values (p_org, v_numero, p_user) returning id into v_id;
  end if;

  for v_it in select x.codigo, x.quantidade from jsonb_to_recordset(p_itens) as x(codigo text, quantidade int) loop
    if v_it.codigo is null or v_it.quantidade is null or v_it.quantidade <= 0 then
      raise exception 'Quantidade inválida no SKU %.', coalesce(v_it.codigo, '(vazio)') using errcode = '22023';
    end if;
    select e.id, e.numero, i.quantidade into v_outro
      from public.envios_full_itens i join public.envios_full e on e.id = i.envio_id
     where i.org_id = p_org and i.codigo = v_it.codigo and i.aberto;
    if found then
      if v_outro.id = v_id and v_outro.quantidade = v_it.quantidade then continue; end if;
      raise exception 'O SKU % já está no plano nº %. Mude a quantidade dentro do plano.', v_it.codigo, v_outro.numero using errcode = '23514';
    end if;

    select * into v_s from public.envio_full_saldo(p_org, v_it.codigo);
    if not found then raise exception 'SKU % não encontrado.', v_it.codigo using errcode = 'P0002'; end if;
    if v_s.kit then raise exception 'O SKU % é um kit e não vai ao Full por aqui.', v_it.codigo using errcode = '23514'; end if;
    if v_it.quantidade > v_s.estoque then
      raise exception 'O SKU % tem % em casa, menos que os % do plano.', v_it.codigo, v_s.estoque, v_it.quantidade using errcode = '23514';
    end if;

    v_item := public.envio_full_anuncio(p_org, v_s.codigo_pai, v_it.codigo);
    if v_item is null then
      raise exception 'O SKU % não tem um número de anúncio único no Mercado Livre. Tire este produto do plano.', v_it.codigo using errcode = '23514';
    end if;

    insert into public.envios_full_itens (envio_id, org_id, codigo, codigo_pai, produto, cor, tamanho, item_externo_id, quantidade)
    values (v_id, p_org, v_it.codigo, v_s.codigo_pai, v_s.produto, v_s.cor, v_s.tamanho, v_item, v_it.quantidade);
    v_mudou := true;
  end loop;

  -- A tela lê os itens do plano numa consulta só (teto de 1000 linhas).
  if (select count(*) from public.envios_full_itens where envio_id = v_id) > 1000 then
    raise exception 'O plano passou de 1000 variações. Reserve este e comece outro.' using errcode = '23514';
  end if;
  if v_mudou then update public.envios_full set versao = versao + 1 where id = v_id; end if;
  return jsonb_build_object('id', v_id, 'numero', v_numero);
end $$;

-- Ações sobre um plano. p_dados conforme a ação:
--   reservar   {versao}                      confere o estoque de todos os itens e trava a lista
--   quantidade {codigo, para, status, versao, remessa}   rascunho: até o que há em casa (0 tira); reservado: só diminui
--   separar    {itens:[{codigo,quantidade}], valor}   só com o plano reservado
--   conferir   {itens:[{codigo,quantidade,anuncio}], valor, remessa}   só separado e contra o envio e o anúncio que a tela mostrava
--   anuncios   {versao}                      troca os números de anúncio que mudaram pelos vigentes; confere de novo
--   remessa    {numero, remessa}             trocar o número desfaz a conferência
--   cancelar   {status, versao, remessa}     solta os itens
-- `versao`, `status`, `remessa` e `quantidade` são o que a tela mostrava: se outra pessoa mudou, recusa em vez de confirmar outra coisa.
create or replace function public.envio_full_acao(p_org uuid, p_user uuid, p_envio uuid, p_acao text, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_e public.envios_full; v_i public.envios_full_itens; v_it record; v_faltas text; v_estoque int; v_para int; v_valor boolean; v_rem text;
begin
  perform pg_advisory_xact_lock(hashtextextended('envio_full:' || p_org::text, 0));
  select * into v_e from public.envios_full where id = p_envio and org_id = p_org for update;
  if not found then raise exception 'Plano não encontrado.' using errcode = 'P0002'; end if;

  if p_acao = 'cancelar' then
    if v_e.status = 'cancelado' then return jsonb_build_object('status', 'cancelado'); end if;
    -- Rascunho que virou separação, ou ganhou envio no ML, pede outros cuidados: quem cancela precisa ter visto.
    if p_dados->>'status' is distinct from v_e.status or (p_dados->>'versao')::int is distinct from v_e.versao
       or p_dados->>'remessa' is distinct from v_e.remessa_ml then
      raise exception 'O plano mudou enquanto você olhava. Confira e cancele de novo.' using errcode = '23514';
    end if;
    update public.envios_full set status = 'cancelado', cancelado_por = p_user, cancelado_em = now() where id = p_envio;
    update public.envios_full_itens set aberto = false where envio_id = p_envio;
    return jsonb_build_object('status', 'cancelado');
  end if;
  if v_e.status = 'cancelado' then raise exception 'Este plano foi cancelado.' using errcode = '23514'; end if;

  if p_acao = 'reservar' then
    if (p_dados->>'versao')::int is distinct from v_e.versao then
      raise exception 'O plano mudou enquanto você olhava. Confira a lista e reserve de novo.' using errcode = '23514';
    end if;
    if v_e.status = 'reservado' then return jsonb_build_object('status', 'reservado'); end if;
    select string_agg(concat_ws(' ', i.produto, i.cor, i.tamanho), '; ' order by i.produto, i.codigo) into v_faltas
      from public.envios_full_itens i
     where i.envio_id = p_envio and i.item_externo_id is distinct from public.envio_full_anuncio(p_org, i.codigo_pai, i.codigo);
    if v_faltas is not null then
      raise exception 'O número do anúncio mudou: %. Atualize os números no plano e reserve de novo.', left(v_faltas, 600) using errcode = '23514';
    end if;
    select string_agg(format('%s (plano %s, em casa %s)', concat_ws(' ', i.produto, i.cor, i.tamanho), i.quantidade, coalesce(s.estoque, 0)), '; ' order by i.produto, i.codigo)
      into v_faltas
      from public.envios_full_itens i left join lateral public.envio_full_saldo(p_org, i.codigo) s on true
     where i.envio_id = p_envio and i.quantidade > coalesce(s.estoque, 0);
    if v_faltas is not null then
      raise exception 'Falta estoque em casa: %. Diminua no plano e reserve de novo.', left(v_faltas, 600) using errcode = '23514';
    end if;
    update public.envios_full set status = 'reservado', reservado_por = p_user, reservado_em = now() where id = p_envio;
    return jsonb_build_object('status', 'reservado');
  end if;

  if p_acao = 'quantidade' then
    v_para := (p_dados->>'para')::int;
    if v_para is null or v_para < 0 then raise exception 'Quantidade inválida.' using errcode = '22023'; end if;
    select * into v_i from public.envios_full_itens where envio_id = p_envio and codigo = p_dados->>'codigo';
    if not found then raise exception 'Este item não está mais no plano.' using errcode = '23514'; end if;
    if v_i.quantidade = v_para then return jsonb_build_object('status', v_e.status); end if;
    if p_dados->>'status' is distinct from v_e.status or (p_dados->>'versao')::int is distinct from v_e.versao
       or p_dados->>'remessa' is distinct from v_e.remessa_ml then
      raise exception 'O plano mudou enquanto você digitava. Confira a quantidade e mude de novo.' using errcode = '23514';
    end if;
    if v_e.status = 'reservado' and v_para > v_i.quantidade then
      raise exception 'Plano reservado só diminui. Para mandar mais desta peça, cancele este plano e monte outro.' using errcode = '23514';
    end if;
    if v_para = 0 then
      if (select count(*) from public.envios_full_itens where envio_id = p_envio) = 1 then
        raise exception 'É o último item. Cancele o plano.' using errcode = '23514';
      end if;
      delete from public.envios_full_itens where envio_id = p_envio and codigo = v_i.codigo;
      -- O envio no ML também muda: o que restou é conferido de novo.
      update public.envios_full_itens set conferido_em = null, conferido_por = null where envio_id = p_envio and conferido_em is not null;
    else
      select estoque into v_estoque from public.envio_full_saldo(p_org, v_i.codigo);
      if v_para > v_i.quantidade and v_para > coalesce(v_estoque, 0) then
        raise exception 'Só há % em casa.', coalesce(v_estoque, 0) using errcode = '23514';
      end if;
      -- Quantidade nova: conta e confere de novo.
      update public.envios_full_itens set quantidade = v_para, separado_em = null, separado_por = null, conferido_em = null, conferido_por = null
       where envio_id = p_envio and codigo = v_i.codigo;
    end if;
    update public.envios_full set versao = versao + 1 where id = p_envio;
    return jsonb_build_object('status', v_e.status);
  end if;

  if p_acao = 'anuncios' then
    if (p_dados->>'versao')::int is distinct from v_e.versao then
      raise exception 'O plano mudou enquanto você olhava. Confira de novo.' using errcode = '23514';
    end if;
    update public.envios_full_itens i set item_externo_id = a.n, conferido_em = null, conferido_por = null
      from (select x.codigo, public.envio_full_anuncio(p_org, x.codigo_pai, x.codigo) as n from public.envios_full_itens x where x.envio_id = p_envio) a
     where i.envio_id = p_envio and i.codigo = a.codigo and a.n is not null and a.n <> i.item_externo_id;
    if found then update public.envios_full set versao = versao + 1 where id = p_envio; end if;
    return jsonb_build_object('status', v_e.status);
  end if;

  if v_e.status <> 'reservado' then raise exception 'Reserve o plano antes.' using errcode = '23514'; end if;

  if p_acao = 'remessa' then
    v_rem := btrim(coalesce(p_dados->>'numero', ''));
    if v_rem !~ '^[0-9]{1,20}$' then raise exception 'O número do envio tem só números.' using errcode = '22023'; end if;
    if v_rem = v_e.remessa_ml then return jsonb_build_object('status', v_e.status); end if;
    if p_dados->>'remessa' is distinct from v_e.remessa_ml then
      raise exception 'Outra pessoa pôs o envio % neste plano. Confira antes de trocar.', v_e.remessa_ml using errcode = '23514';
    end if;
    if exists (select 1 from public.envios_full where org_id = p_org and remessa_ml = v_rem and status <> 'cancelado' and id <> p_envio) then
      raise exception 'O envio % do Mercado Livre já está em outro plano.', v_rem using errcode = '23514';
    end if;
    update public.envios_full set remessa_ml = v_rem where id = p_envio;
    update public.envios_full_itens set conferido_em = null, conferido_por = null where envio_id = p_envio;
    return jsonb_build_object('status', v_e.status);
  end if;

  if p_acao in ('separar', 'conferir') then
    v_valor := (p_dados->>'valor')::boolean;
    if v_valor is null or jsonb_typeof(p_dados->'itens') is distinct from 'array' then raise exception 'Dados inválidos.' using errcode = '22023'; end if;
    if p_acao = 'conferir' and v_valor and v_e.remessa_ml is null then
      raise exception 'Digite o número do envio do Mercado Livre antes de conferir.' using errcode = '23514';
    end if;
    if p_acao = 'conferir' and p_dados->>'remessa' is distinct from v_e.remessa_ml then
      raise exception 'O número do envio mudou para %. Confira com o envio certo.', v_e.remessa_ml using errcode = '23514';
    end if;
    for v_it in select x.codigo, x.quantidade, x.anuncio from jsonb_to_recordset(p_dados->'itens') as x(codigo text, quantidade int, anuncio text) loop
      select * into v_i from public.envios_full_itens where envio_id = p_envio and codigo = v_it.codigo;
      if not found or v_i.quantidade is distinct from v_it.quantidade then
        raise exception 'A quantidade do SKU % mudou. Confira de novo.', v_it.codigo using errcode = '23514';
      end if;
      if v_valor then
        select estoque into v_estoque from public.envio_full_saldo(p_org, v_i.codigo);
        if v_i.quantidade > coalesce(v_estoque, 0) then
          raise exception '% tem % em casa e o plano pede %. Diminua a quantidade.', concat_ws(' ', v_i.produto, v_i.cor, v_i.tamanho), coalesce(v_estoque, 0), v_i.quantidade
            using errcode = '23514';
        end if;
      end if;
      if p_acao = 'separar' then
        update public.envios_full_itens set separado_em = case when v_valor then coalesce(separado_em, now()) end, separado_por = case when v_valor then coalesce(separado_por, p_user) end,
               conferido_em = case when v_valor then conferido_em end, conferido_por = case when v_valor then conferido_por end
         where envio_id = p_envio and codigo = v_i.codigo;
      else
        if v_valor and v_i.separado_em is null then
          raise exception 'Separe % antes de conferir.', concat_ws(' ', v_i.produto, v_i.cor, v_i.tamanho) using errcode = '23514';
        end if;
        if v_valor and v_it.anuncio is distinct from v_i.item_externo_id then
          raise exception 'O número do anúncio de % foi atualizado. Confira de novo.', concat_ws(' ', v_i.produto, v_i.cor, v_i.tamanho) using errcode = '23514';
        end if;
        if v_valor and v_i.item_externo_id is distinct from public.envio_full_anuncio(p_org, v_i.codigo_pai, v_i.codigo) then
          raise exception 'O número do anúncio de % mudou. Atualize os números no plano.', concat_ws(' ', v_i.produto, v_i.cor, v_i.tamanho) using errcode = '23514';
        end if;
        update public.envios_full_itens set conferido_em = case when v_valor then coalesce(conferido_em, now()) end, conferido_por = case when v_valor then coalesce(conferido_por, p_user) end
         where envio_id = p_envio and codigo = v_i.codigo;
      end if;
    end loop;
    if p_acao = 'separar' then update public.envios_full set versao = versao + 1 where id = p_envio; end if;
    return jsonb_build_object('status', v_e.status);
  end if;

  raise exception 'Ação desconhecida.' using errcode = '22023';
end $$;

revoke all on function public.envio_full_salvar(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.envio_full_salvar(uuid, uuid, uuid, jsonb) to service_role;
revoke all on function public.envio_full_acao(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.envio_full_acao(uuid, uuid, uuid, text, jsonb) to service_role;
