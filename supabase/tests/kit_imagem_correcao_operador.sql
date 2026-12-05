\set ON_ERROR_STOP on
-- ADR-0215 (migration kit_imagem_correcao_operador): coluna `correcao_operador` em kit_variacao_imagens e RPCs de
-- reserva v2 das duas capas de kit (mesmo corpo da v1 + `p_correcao`, gravada na reserva sob o lock).
-- Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/kit_imagem_correcao_operador.sql \
--          supabase/migrations/20261205104322_kit_imagem_correcao_operador.sql
-- Só toca dados do próprio fixture; tudo some no rollback.
begin;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);

insert into public.organizations (id, nome, slug, modulos_habilitados, is_test) values
  ('98150000-0000-0000-0000-000000000001', 'Correcao operador', 'correcao-operador-teste', array['imagem_ia'], true);

create or replace function pg_temp.afirmar(c boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'FALHA: %', msg; end if; end $$;

-- (a) Assinaturas exatas (o cast falha se não existir) e security invoker.
select pg_temp.afirmar(not prosecdef, 'virtual v2 é security definer') from pg_proc
  where oid = 'public.kit_capa_virtual_reservar_v2(uuid, uuid, smallint, text, jsonb, text, uuid, text)'::regprocedure;
select pg_temp.afirmar(not prosecdef, 'unidades v2 é security definer') from pg_proc
  where oid = 'public.kit_capa_unidades_reservar_v2(uuid, uuid, smallint, uuid, smallint, text, uuid, text)'::regprocedure;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.kit_capa_virtual_reservar_v2(uuid, uuid, smallint, text, jsonb, text, uuid, text)',
    'public.kit_capa_unidades_reservar_v2(uuid, uuid, smallint, uuid, smallint, text, uuid, text)'] loop
    perform pg_temp.afirmar(not has_function_privilege('authenticated', f, 'execute'), 'authenticated executa ' || f);
    perform pg_temp.afirmar(not has_function_privilege('anon', f, 'execute'), 'anon executa ' || f);
    perform pg_temp.afirmar(not has_function_privilege('public', f, 'execute'), 'public executa ' || f);
    perform pg_temp.afirmar(has_function_privilege('service_role', f, 'execute'), 'service_role não executa ' || f);
  end loop;
end $$;

set local role service_role;

do $$
declare
  o uuid := '98150000-0000-0000-0000-000000000001';
  base uuid := '98150000-0000-0000-0000-0000000000b1';
  comp text := '98150000-aaaa-0000-0000-000000000001|98150000-aaaa-0000-0000-000000000002';
  ped jsonb := '[{"user_product_id":"98150000-aaaa-0000-0000-000000000001","quantidade":1}]';
  m text := 'google/gemini-nano-banana-2.1';
  r uuid;
  res text;
  recusou boolean;
begin
  -- (b) v2 grava a correção na reserva; null grava null. Virtual.
  r := gen_random_uuid();
  res := public.kit_capa_virtual_reservar_v2(o, r, 1::smallint, comp, ped, m, null, 'fundo mais claro');
  perform pg_temp.afirmar(res = 'ok', '(b) virtual 1ª devia ser ok, veio ' || coalesce(res, 'null'));
  perform pg_temp.afirmar(exists (select 1 from public.kit_variacao_imagens where org_id = o and request_id = r
      and tentativa = 1 and status = 'pendente' and composicao = comp and pedido = ped and familia_base_id is null
      and modelo = m and correcao_operador = 'fundo mais claro'), '(b) virtual não gravou a correção');
  r := gen_random_uuid();
  perform public.kit_capa_virtual_reservar_v2(o, r, 1::smallint, comp, ped, m, null, null);
  perform pg_temp.afirmar(exists (select 1 from public.kit_variacao_imagens where org_id = o and request_id = r
      and correcao_operador is null), '(b) virtual null não gravou null');

  -- (b) Unidades.
  r := gen_random_uuid();
  res := public.kit_capa_unidades_reservar_v2(o, r, 1::smallint, base, 2::smallint, m, null, 'sem sombra');
  perform pg_temp.afirmar(res = 'ok', '(b) unidades 1ª devia ser ok, veio ' || coalesce(res, 'null'));
  perform pg_temp.afirmar(exists (select 1 from public.kit_variacao_imagens where org_id = o and request_id = r
      and tentativa = 1 and status = 'pendente' and familia_base_id = base and n = 2 and composicao is null
      and modelo = m and correcao_operador = 'sem sombra'), '(b) unidades não gravou a correção');
  r := gen_random_uuid();
  perform public.kit_capa_unidades_reservar_v2(o, r, 1::smallint, base, 2::smallint, m, null, null);
  perform pg_temp.afirmar(exists (select 1 from public.kit_variacao_imagens where org_id = o and request_id = r
      and correcao_operador is null), '(b) unidades null não gravou null');

  -- (f) Texto conferido sob o lock: mesmo request_id com outro texto (ou nulo ↔ texto) → 'pedido_diferente', sem
  -- inserir; com o mesmo texto segue (tentativa 2). Chaves próprias (fora do teto de (d)).
  declare
    comp2 text := '98150000-aaaa-0000-0000-0000000000f1|98150000-aaaa-0000-0000-0000000000f2';
    base2 uuid := '98150000-0000-0000-0000-0000000000f3';
    rn uuid := gen_random_uuid();
  begin
    r := gen_random_uuid();
    perform public.kit_capa_virtual_reservar_v2(o, r, 1::smallint, comp2, ped, m, null, 'texto a');
    perform public.kit_capa_virtual_reservar_v2(o, rn, 1::smallint, comp2, ped, m, null, null);
    update public.kit_variacao_imagens set status = 'recusada' where org_id = o and request_id in (r, rn);
    res := public.kit_capa_virtual_reservar_v2(o, r, 2::smallint, comp2, ped, m, null, 'texto b');
    perform pg_temp.afirmar(res = 'pedido_diferente', '(f) virtual outro texto devia ser pedido_diferente, veio ' || coalesce(res, 'null'));
    res := public.kit_capa_virtual_reservar_v2(o, r, 2::smallint, comp2, ped, m, null, null);
    perform pg_temp.afirmar(res = 'pedido_diferente', '(f) virtual texto→nulo devia ser pedido_diferente, veio ' || coalesce(res, 'null'));
    res := public.kit_capa_virtual_reservar_v2(o, rn, 2::smallint, comp2, ped, m, null, 'texto a');
    perform pg_temp.afirmar(res = 'pedido_diferente', '(f) virtual nulo→texto devia ser pedido_diferente, veio ' || coalesce(res, 'null'));
    perform pg_temp.afirmar((select count(*) from public.kit_variacao_imagens where org_id = o and request_id in (r, rn)) = 2,
      '(f) virtual pedido_diferente inseriu linha');
    res := public.kit_capa_virtual_reservar_v2(o, r, 2::smallint, comp2, ped, m, null, 'texto a');
    perform pg_temp.afirmar(res = 'ok', '(f) virtual mesmo texto devia ser ok, veio ' || coalesce(res, 'null'));

    r := gen_random_uuid();
    rn := gen_random_uuid();
    perform public.kit_capa_unidades_reservar_v2(o, r, 1::smallint, base2, 2::smallint, m, null, 'texto a');
    perform public.kit_capa_unidades_reservar_v2(o, rn, 1::smallint, base2, 2::smallint, m, null, null);
    update public.kit_variacao_imagens set status = 'recusada' where org_id = o and request_id in (r, rn);
    res := public.kit_capa_unidades_reservar_v2(o, r, 2::smallint, base2, 2::smallint, m, null, 'texto b');
    perform pg_temp.afirmar(res = 'pedido_diferente', '(f) unidades outro texto devia ser pedido_diferente, veio ' || coalesce(res, 'null'));
    res := public.kit_capa_unidades_reservar_v2(o, r, 2::smallint, base2, 2::smallint, m, null, null);
    perform pg_temp.afirmar(res = 'pedido_diferente', '(f) unidades texto→nulo devia ser pedido_diferente, veio ' || coalesce(res, 'null'));
    res := public.kit_capa_unidades_reservar_v2(o, rn, 2::smallint, base2, 2::smallint, m, null, 'texto a');
    perform pg_temp.afirmar(res = 'pedido_diferente', '(f) unidades nulo→texto devia ser pedido_diferente, veio ' || coalesce(res, 'null'));
    perform pg_temp.afirmar((select count(*) from public.kit_variacao_imagens where org_id = o and request_id in (r, rn)) = 2,
      '(f) unidades pedido_diferente inseriu linha');
    res := public.kit_capa_unidades_reservar_v2(o, r, 2::smallint, base2, 2::smallint, m, null, 'texto a');
    perform pg_temp.afirmar(res = 'ok', '(f) unidades mesmo texto devia ser ok, veio ' || coalesce(res, 'null'));
  end;

  -- (d) Teto: já há 2 reservas em cada chave (com e sem correção); mais 4 alternando → 6; a 7ª é teto, sem inserir.
  for i in 3..6 loop
    res := public.kit_capa_virtual_reservar_v2(o, gen_random_uuid(), 1::smallint, comp, ped, m, null,
      case when i % 2 = 0 then 'correção ' || i end);
    perform pg_temp.afirmar(res = 'ok', '(d) virtual ' || i || ' devia ser ok, veio ' || coalesce(res, 'null'));
    res := public.kit_capa_unidades_reservar_v2(o, gen_random_uuid(), 1::smallint, base, 2::smallint, m, null,
      case when i % 2 = 0 then 'correção ' || i end);
    perform pg_temp.afirmar(res = 'ok', '(d) unidades ' || i || ' devia ser ok, veio ' || coalesce(res, 'null'));
  end loop;
  r := gen_random_uuid();
  res := public.kit_capa_virtual_reservar_v2(o, r, 1::smallint, comp, ped, m, null, 'correção nova');
  perform pg_temp.afirmar(res = 'teto', '(d) virtual 7ª devia ser teto, veio ' || coalesce(res, 'null'));
  res := public.kit_capa_unidades_reservar_v2(o, r, 1::smallint, base, 2::smallint, m, null, 'correção nova');
  perform pg_temp.afirmar(res = 'teto', '(d) unidades 7ª devia ser teto, veio ' || coalesce(res, 'null'));
  perform pg_temp.afirmar(not exists (select 1 from public.kit_variacao_imagens where org_id = o and request_id = r),
    '(d) teto inseriu linha');

  -- (c) Check de tamanho: 301 caracteres e vazio são recusados; 300 passa.
  begin
    insert into public.kit_variacao_imagens (org_id, request_id, familia_base_id, n, modelo, correcao_operador)
      values (o, gen_random_uuid(), base, 3, m, repeat('x', 301));
    recusou := false;
  exception when check_violation then recusou := true;
  end;
  perform pg_temp.afirmar(recusou, '(c) correção com 301 caracteres aceita');
  begin
    insert into public.kit_variacao_imagens (org_id, request_id, familia_base_id, n, modelo, correcao_operador)
      values (o, gen_random_uuid(), base, 3, m, '');
    recusou := false;
  exception when check_violation then recusou := true;
  end;
  perform pg_temp.afirmar(recusou, '(c) correção vazia aceita');
  insert into public.kit_variacao_imagens (org_id, request_id, familia_base_id, n, modelo, correcao_operador)
    values (o, gen_random_uuid(), base, 3, m, repeat('é', 300));

  -- (e) Cobrança: linha recusada com correção (reprovada pela verificação automática).
  insert into public.kit_variacao_imagens (org_id, request_id, status, familia_base_id, n, modelo, custo_usd, correcao_operador)
    values (o, '98150000-0000-0000-0000-0000000000e1', 'recusada', base, 4, m, 0.05, 'mais contraste');
end $$;

reset role;

do $$
declare
  o uuid := '98150000-0000-0000-0000-000000000001';
  e1 uuid := '98150000-0000-0000-0000-0000000000e1';
begin
  -- (e) Recusada não cobra; a mesma passando a gerada cobra exatamente 1 (repetir o update não duplica).
  perform pg_temp.afirmar(not exists (select 1 from public.platform_image_deliveries where org_id = o),
    '(e) recusada com correção cobrou');
  update public.kit_variacao_imagens set status = 'gerada', custo_usd = 0.055,
      storage_path = o || '/kit-capa-unidades-ia/' || e1 || '.png'
    where org_id = o and request_id = e1;
  update public.kit_variacao_imagens set status = 'gerada' where org_id = o and request_id = e1;
  perform pg_temp.afirmar((select count(*) from public.platform_image_deliveries
      where org_id = o and request_id = e1) = 1, '(e) gerada não gerou exatamente 1 entrega');
  perform pg_temp.afirmar((select count(*) from public.platform_image_deliveries where org_id = o) = 1,
    '(e) entregas a mais na org');
end $$;
rollback;
