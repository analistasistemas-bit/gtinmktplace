-- ADR-0215 fatia 2 (Correção do operador na galeria da cor). Coluna anulável com a correção que gerou a imagem
-- (mesma leitura e retenção do prompt guardado: SELECT para membros da org) e `p_pedido.correcao` na RPC de reserva,
-- sem mudar a assinatura. A correção fica presa ao pedido: gravada nas linhas dele e conferida sob o lock na
-- repetição (texto diferente → 'pedido_diferente', sem linha nova). Pedido com correção tem um único item.
-- Vaga, teto e cobrança não mudam.
alter table public.galeria_imagens add column if not exists correcao_operador text;
alter table public.galeria_imagens drop constraint if exists galeria_imagens_correcao_operador_check;
alter table public.galeria_imagens add constraint galeria_imagens_correcao_operador_check
  check (correcao_operador is null or char_length(correcao_operador) between 1 and 300);
comment on column public.galeria_imagens.correcao_operador is
  'ADR-0215: correção do operador (1..300 caracteres) enviada ao gerador como DATA.sugestao_operador; null = sem correção.';

create or replace function public.galeria_reservar_pedido(p_pedido jsonb)
returns setof public.galeria_imagens language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_org uuid;
  v_anuncio uuid;
  v_familia uuid;
  v_roteiro uuid;
  v_item jsonb;
  v_cor text;
  v_missao smallint;
  v_origem text;
  v_geracao smallint;
  v_linha public.galeria_imagens%rowtype;
  v_correcao text;
begin
  begin
    v_id := (p_pedido->>'id')::uuid;
    v_org := (p_pedido->>'org_id')::uuid;
    v_anuncio := (p_pedido->>'anuncio_externo_id')::uuid;
    v_familia := (p_pedido->>'familia_id')::uuid;
    v_roteiro := (p_pedido->>'roteiro_id')::uuid;
  exception when others then
    raise exception 'pedido inválido' using errcode = '22023';
  end;
  if v_id is null or v_org is null or v_anuncio is null or v_familia is null or v_roteiro is null
    or jsonb_typeof(p_pedido->'itens') is distinct from 'array' or jsonb_array_length(p_pedido->'itens') = 0
    or jsonb_typeof(p_pedido->'elegivel') is distinct from 'boolean'
    or jsonb_typeof(p_pedido->'unit_cents') is distinct from 'number' then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  -- ADR-0215: correção opcional (string; o tamanho é o check da coluna); com ela, um único item.
  if coalesce(jsonb_typeof(p_pedido->'correcao'), 'null') not in ('null', 'string') then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  v_correcao := p_pedido->>'correcao';
  if v_correcao is not null and jsonb_array_length(p_pedido->'itens') <> 1 then
    raise exception 'pedido inválido' using errcode = '22023';
  end if;
  -- Serializa pedidos do mesmo anúncio (vaga e teto sem corrida).
  perform pg_advisory_xact_lock(hashtextextended('galeria_pedido:' || v_anuncio::text, 0));

  if exists (select 1 from public.galeria_pedidos p where p.id = v_id) then
    if not exists (select 1 from public.galeria_pedidos p where p.id = v_id and p.org_id = v_org
                    and p.anuncio_externo_id = v_anuncio) then
      raise exception 'pedido de outro anúncio' using errcode = '42501';
    end if;
    -- Mesmo pedido com outra correção (ou com/sem): recusa, sem gerar nem cobrar.
    if exists (select 1 from public.galeria_imagens g where g.pedido_id = v_id
                and g.correcao_operador is distinct from v_correcao) then
      raise exception 'pedido_diferente' using errcode = 'P0001';
    end if;
    return query select * from public.galeria_imagens g where g.pedido_id = v_id order by g.cor, g.missao, g.geracao;
    return;
  end if;

  if not exists (select 1 from public.galeria_roteiros r where r.id = v_roteiro and r.org_id = v_org
                  and r.anuncio_externo_id = v_anuncio) then
    raise exception 'roteiro de outro anúncio' using errcode = '42501';
  end if;

  insert into public.galeria_pedidos (id, org_id, anuncio_externo_id, familia_id, roteiro_id, itens, unit_cents,
    terms_id, elegivel, criado_por)
  values (v_id, v_org, v_anuncio, v_familia, v_roteiro, p_pedido->'itens', (p_pedido->>'unit_cents')::bigint,
    (p_pedido->>'terms_id')::uuid, (p_pedido->>'elegivel')::boolean, (p_pedido->>'criado_por')::uuid);

  for v_item in select value from jsonb_array_elements(p_pedido->'itens') loop
    v_cor := v_item->>'cor';
    v_missao := (v_item->>'missao')::smallint;
    v_origem := coalesce(v_item->>'origem', 'gerador');
    if v_cor is null or v_missao is null then
      raise exception 'pedido inválido' using errcode = '22023';
    end if;
    if exists (select 1 from public.galeria_imagens g where g.org_id = v_org and g.anuncio_externo_id = v_anuncio
                and g.cor = v_cor and g.missao = v_missao and g.status in ('pendente', 'submetendo', 'gerando')) then
      raise exception 'em_andamento' using errcode = 'P0001';
    end if;
    -- Ocupa vaga: tudo fora de `falhou` + a reportada inválida pelo cliente (`falhou` com erro `imagem_invalida`,
    -- revisão geral): foi paga ao provedor e não pode reabrir geração sem limite. Falha técnica não ocupa.
    if v_origem = 'gerador' and (select count(*) from public.galeria_imagens g
        where g.org_id = v_org and g.roteiro_id = v_roteiro and g.cor = v_cor and g.missao = v_missao
          and g.origem = 'gerador' and (g.status <> 'falhou' or g.erro = 'imagem_invalida')) >= 3 then
      raise exception 'teto' using errcode = 'P0001';
    end if;
    select coalesce(max(g.geracao), 0) + 1 into v_geracao from public.galeria_imagens g
     where g.org_id = v_org and g.roteiro_id = v_roteiro and g.cor = v_cor and g.missao = v_missao
       and (g.status <> 'falhou' or g.erro = 'imagem_invalida');
    -- Recorte (missão 7, lupas, Moda 5) vem da foto real: nasce gerada, sem cena e com alertas [] (não passa pela
    -- visão nem pelo worker).
    insert into public.galeria_imagens (org_id, anuncio_externo_id, familia_id, pedido_id, roteiro_id, cor, missao,
      geracao, request_id, origem, referencia_id, modelo, provedor, status, alertas, correcao_operador)
    values (v_org, v_anuncio, v_familia, v_id, v_roteiro, v_cor, v_missao, v_geracao,
      extensions.uuid_generate_v5(v_id, v_cor || ':' || v_missao || ':' || v_geracao), v_origem,
      (v_item->>'referencia_id')::uuid, v_item->>'modelo', v_item->>'provedor',
      case when v_origem = 'recorte' then 'gerada' else 'pendente' end,
      case when v_origem = 'recorte' then '[]'::jsonb end, v_correcao)
    returning * into v_linha;
    return next v_linha;
  end loop;
end;
$$;
revoke all on function public.galeria_reservar_pedido(jsonb) from public, anon, authenticated;
grant execute on function public.galeria_reservar_pedido(jsonb) to service_role;
comment on function public.galeria_reservar_pedido(jsonb) is
  'ADR-0201/0215: reserva o pedido da galeria sob lock por anúncio; p_pedido.correcao (opcional) vai para correcao_operador e prende o pedido ao texto.';
