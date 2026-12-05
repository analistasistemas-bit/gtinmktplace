-- ADR-0215: correção do operador ao gerar de novo uma imagem por IA nos kits.
-- `correcao_operador` = texto normalizado (1..300) gravado na reserva do pedido; nulo = sem correção. Sem leitura
-- direta pelo cliente (tabela sem policy, como antes); a cobrança (`kit_variacao_imagens_cobranca`) não muda.
-- RPCs v2 das capas: corpo da v1 (lock, teto 6/24 h na mesma chave, 'teto'/'ok', 23505 sobe para a edge) com
-- `p_correcao` como último parâmetro, gravado na reserva sob o lock; mesmo request_id com outro texto → 'pedido_diferente'. Correção não abre teto novo (regra 11).
-- Função nova versionada em vez de DEFAULT na v1 (regra 12); a v1 sai depois do deploy das edges.
-- Re-executável (`db push` não roda em transação).

alter table public.kit_variacao_imagens add column if not exists correcao_operador text;
alter table public.kit_variacao_imagens drop constraint if exists kit_variacao_imagens_correcao_operador_check;
alter table public.kit_variacao_imagens
  add constraint kit_variacao_imagens_correcao_operador_check
  check (correcao_operador is null or char_length(correcao_operador) between 1 and 300);

comment on column public.kit_variacao_imagens.correcao_operador is
  'ADR-0215: correção do operador (1..300 caracteres, normalizada) presa ao request_id. Nulo = sem correção.';

create or replace function public.kit_capa_virtual_reservar_v2(
  p_org_id uuid, p_request_id uuid, p_tentativa smallint, p_composicao text, p_pedido jsonb, p_modelo text,
  p_criado_por uuid, p_correcao text
) returns text
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'kit_capa_virtual:' || p_org_id::text || ':' || p_composicao, 0));
  -- Defesa em profundidade: o texto é parte do pedido; mesmo request_id com outro texto nunca reserva (sob o lock).
  if exists (select 1 from public.kit_variacao_imagens
      where org_id = p_org_id and request_id = p_request_id and correcao_operador is distinct from p_correcao) then
    return 'pedido_diferente';
  end if;
  if (select count(*) from public.kit_variacao_imagens
      where org_id = p_org_id and composicao = p_composicao
        and criado_em >= pg_catalog.now() - interval '24 hours') >= 6 then
    return 'teto';
  end if;
  insert into public.kit_variacao_imagens
    (org_id, request_id, tentativa, status, familia_base_id, cores, rotulo, n, composicao, pedido, modelo, criado_por,
     correcao_operador)
  values (p_org_id, p_request_id, p_tentativa, 'pendente', null, null, null, null, p_composicao, p_pedido, p_modelo,
    p_criado_por, p_correcao);
  return 'ok';
end;
$$;
revoke all on function public.kit_capa_virtual_reservar_v2(uuid, uuid, smallint, text, jsonb, text, uuid, text) from public, anon, authenticated;
grant execute on function public.kit_capa_virtual_reservar_v2(uuid, uuid, smallint, text, jsonb, text, uuid, text) to service_role;
comment on function public.kit_capa_virtual_reservar_v2(uuid, uuid, smallint, text, jsonb, text, uuid, text) is
  'ADR-0215: kit_capa_virtual_reservar (ADR-0206) + correção do operador gravada na reserva.';

create or replace function public.kit_capa_unidades_reservar_v2(
  p_org_id uuid, p_request_id uuid, p_tentativa smallint, p_familia_base_id uuid, p_n smallint, p_modelo text,
  p_criado_por uuid, p_correcao text
) returns text
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'kit_capa_unidades:' || p_org_id::text || ':' || p_familia_base_id::text || ':' || p_n::text, 0));
  -- Defesa em profundidade: o texto é parte do pedido; mesmo request_id com outro texto nunca reserva (sob o lock).
  if exists (select 1 from public.kit_variacao_imagens
      where org_id = p_org_id and request_id = p_request_id and correcao_operador is distinct from p_correcao) then
    return 'pedido_diferente';
  end if;
  if (select count(*) from public.kit_variacao_imagens
      where org_id = p_org_id and familia_base_id = p_familia_base_id and n = p_n
        and criado_em >= pg_catalog.now() - interval '24 hours') >= 6 then
    return 'teto';
  end if;
  insert into public.kit_variacao_imagens
    (org_id, request_id, tentativa, status, familia_base_id, cores, rotulo, n, modelo, criado_por, correcao_operador)
  values (p_org_id, p_request_id, p_tentativa, 'pendente', p_familia_base_id, null, null, p_n, p_modelo, p_criado_por,
    p_correcao);
  return 'ok';
end;
$$;
revoke all on function public.kit_capa_unidades_reservar_v2(uuid, uuid, smallint, uuid, smallint, text, uuid, text) from public, anon, authenticated;
grant execute on function public.kit_capa_unidades_reservar_v2(uuid, uuid, smallint, uuid, smallint, text, uuid, text) to service_role;
comment on function public.kit_capa_unidades_reservar_v2(uuid, uuid, smallint, uuid, smallint, text, uuid, text) is
  'ADR-0215: kit_capa_unidades_reservar (ADR-0205 §8) + correção do operador gravada na reserva.';
