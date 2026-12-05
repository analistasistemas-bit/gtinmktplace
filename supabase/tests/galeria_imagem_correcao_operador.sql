\set ON_ERROR_STOP on
-- ADR-0215 fatia 2 (migration galeria_imagem_correcao_operador): coluna `correcao_operador` em galeria_imagens e
-- `p_pedido.correcao` na RPC galeria_reservar_pedido (gravada na linha; repetição do pedido com outro texto recusada
-- sob o lock). Tetos e cobrança não mudam.
-- Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/galeria_imagem_correcao_operador.sql \
--          supabase/migrations/20261205193217_galeria_imagem_correcao_operador.sql
-- Sem a migration tem de FALHAR (prova de vermelho). Fixtures em orgs de teste; tudo some no rollback.
begin;
set local lock_timeout = '5s';

select set_config('request.jwt.claims', '{"role":"service_role"}', true);

insert into public.organizations (id, nome, slug, modulos_habilitados, is_test) values
  ('98160000-0000-0000-0000-000000000001', 'Galeria correcao A', 'galeria-correcao-a', array['imagem_ia'], true),
  ('98160000-0000-0000-0000-000000000002', 'Galeria correcao B', 'galeria-correcao-b', array['imagem_ia'], true);
insert into auth.users (id, email, raw_user_meta_data) values
  ('98160000-0000-0000-0000-000000000101', 'galeria-correcao-a@teste.local', '{"org_id":"98160000-0000-0000-0000-000000000001"}'::jsonb),
  ('98160000-0000-0000-0000-000000000102', 'galeria-correcao-b@teste.local', '{"org_id":"98160000-0000-0000-0000-000000000002"}'::jsonb);
insert into public.profiles (id, org_id, is_active) values
  ('98160000-0000-0000-0000-000000000101', '98160000-0000-0000-0000-000000000001', true),
  ('98160000-0000-0000-0000-000000000102', '98160000-0000-0000-0000-000000000002', true)
on conflict (id) do update set org_id = excluded.org_id, is_active = true;

create or replace function pg_temp.afirmar(c boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'FALHA: %', msg; end if; end $$;

-- Pedido de 1 item (cor Rosa, missão m) com correção opcional; devolve a linha reservada.
create or replace function pg_temp.pedir(p_id uuid, p_an uuid, p_fam uuid, p_rot uuid, p_missao int, p_correcao jsonb)
returns public.galeria_imagens language plpgsql as $$
declare v public.galeria_imagens;
begin
  select * into v from public.galeria_reservar_pedido(jsonb_build_object(
    'id', p_id, 'org_id', '98160000-0000-0000-0000-000000000001', 'anuncio_externo_id', p_an, 'familia_id', p_fam,
    'roteiro_id', p_rot, 'unit_cents', 50, 'terms_id', null, 'elegivel', true,
    'criado_por', '98160000-0000-0000-0000-000000000101',
    'itens', jsonb_build_array(jsonb_build_object('cor', 'Rosa', 'missao', p_missao, 'origem', 'gerador',
      'modelo', 'm', 'provedor', 'openrouter')))
    || case when p_correcao is null then '{}'::jsonb else jsonb_build_object('correcao', p_correcao) end);
  return v;
end $$;

create temp table t_ids (an uuid, fam uuid, rot uuid, img uuid) on commit drop;

do $$
declare
  o constant uuid := '98160000-0000-0000-0000-000000000001';
  u constant uuid := '98160000-0000-0000-0000-000000000101';
  v_lote uuid; v_fam uuid; v_an uuid; v_rot uuid;
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid();
  l public.galeria_imagens;
  n int; v_ok boolean; v_msg text;
begin
  insert into public.lotes (user_id, org_id, status, origem) values (u, o, 'concluido', 'manual') returning id into v_lote;
  insert into public.familias (lote_id, user_id, org_id, codigo_pai, nome_pai, operacao, origem, chave_cadastro, status)
  values (v_lote, u, o, '98160001', '98160001', 'CREATE', 'nacional', gen_random_uuid(), 'publicado') returning id into v_fam;
  insert into public.anuncios_externos (user_id, org_id, canal, codigo_pai, particao, status)
  values (u, o, 'mercado_livre', '98160001', 0, 'publicado') returning id into v_an;
  insert into public.galeria_roteiros (org_id, anuncio_externo_id, familia_id, versao, conteudo, fatos_hash, moda, status)
  values (o, v_an, v_fam, 1, '{}'::jsonb, 'h1', false, 'aprovado') returning id into v_rot;

  -- (a) Constraint de tamanho: vazio e 301 caracteres recusados; 300 passa (pela RPC).
  insert into public.galeria_pedidos (id, org_id, anuncio_externo_id, familia_id, roteiro_id, itens, unit_cents, elegivel)
  values ('98160000-0000-0000-0000-0000000000a1', o, v_an, v_fam, v_rot, '[]'::jsonb, 50, false);
  perform pg_temp.afirmar(exists (select 1 from pg_constraint where conname = 'galeria_imagens_correcao_operador_check'),
    '(a) constraint ausente');
  foreach v_msg in array array['', repeat('x', 301)] loop
    begin
      insert into public.galeria_imagens (org_id, anuncio_externo_id, familia_id, pedido_id, roteiro_id, cor, missao,
        geracao, request_id, origem, status, correcao_operador)
      values (o, v_an, v_fam, '98160000-0000-0000-0000-0000000000a1', v_rot, 'Azul', 1, 1, gen_random_uuid(), 'gerador', 'falhou', v_msg);
      v_ok := false;
    exception when check_violation then v_ok := true;
    end;
    perform pg_temp.afirmar(v_ok, '(a) aceitou correção com ' || char_length(v_msg) || ' caracteres');
  end loop;

  -- (b) Grava o texto na linha; sem a chave grava null.
  l := pg_temp.pedir(p1, v_an, v_fam, v_rot, 2, to_jsonb(repeat('é', 300)));
  perform pg_temp.afirmar(l.correcao_operador = repeat('é', 300) and l.status = 'pendente', '(b) não gravou a correção');
  l := pg_temp.pedir(p2, v_an, v_fam, v_rot, 3, null);
  perform pg_temp.afirmar(l.id is not null and l.correcao_operador is null, '(b) sem correção não gravou null');

  -- (c) Repetição: mesmo texto devolve a mesma linha; texto diferente, ou null↔texto, → pedido_diferente sem inserir.
  l := pg_temp.pedir(p1, v_an, v_fam, v_rot, 2, to_jsonb(repeat('é', 300)));
  perform pg_temp.afirmar(l.correcao_operador = repeat('é', 300), '(c) repetição com o mesmo texto não devolveu a linha');
  foreach v_msg in array array['outro', null] loop
    begin
      perform pg_temp.pedir(p1, v_an, v_fam, v_rot, 2, to_jsonb(v_msg));
      v_ok := false;
    exception when sqlstate 'P0001' then v_ok := sqlerrm = 'pedido_diferente';
    end;
    perform pg_temp.afirmar(v_ok, '(c) p1 com ' || coalesce(v_msg, 'null') || ' não deu pedido_diferente');
  end loop;
  begin
    perform pg_temp.pedir(p2, v_an, v_fam, v_rot, 3, to_jsonb('texto novo'::text));
    v_ok := false;
  exception when sqlstate 'P0001' then v_ok := sqlerrm = 'pedido_diferente';
  end;
  perform pg_temp.afirmar(v_ok, '(c) p2 null→texto não deu pedido_diferente');
  select count(*) into n from public.galeria_imagens where pedido_id in (p1, p2);
  perform pg_temp.afirmar(n = 2, '(c) repetição inseriu linha');

  -- (d) Correção com 2 itens ou de tipo errado → 22023.
  begin
    perform public.galeria_reservar_pedido(jsonb_build_object('id', gen_random_uuid(), 'org_id', o,
      'anuncio_externo_id', v_an, 'familia_id', v_fam, 'roteiro_id', v_rot, 'unit_cents', 50, 'elegivel', true,
      'correcao', 'a', 'itens', '[{"cor":"Rosa","missao":4},{"cor":"Rosa","missao":5}]'::jsonb));
    v_ok := false;
  exception when sqlstate '22023' then v_ok := true;
  end;
  perform pg_temp.afirmar(v_ok, '(d) correção com 2 itens aceita');
  begin
    perform pg_temp.pedir(gen_random_uuid(), v_an, v_fam, v_rot, 4, '42'::jsonb);
    v_ok := false;
  exception when sqlstate '22023' then v_ok := true;
  end;
  perform pg_temp.afirmar(v_ok, '(d) correção numérica aceita');

  -- (e) Teto: 3 gerações (com e sem correção) na missão 6; a 4ª, com correção, → teto.
  for i in 1..3 loop
    l := pg_temp.pedir(gen_random_uuid(), v_an, v_fam, v_rot, 6, case when i % 2 = 1 then to_jsonb('c' || i) end);
    update public.galeria_imagens set status = 'gerada', cena_path = 'x.jpg', custo_usd = 0.05, alertas = '[]' where id = l.id;
  end loop;
  begin
    perform pg_temp.pedir(gen_random_uuid(), v_an, v_fam, v_rot, 6, to_jsonb('mais uma'::text));
    v_ok := false;
  exception when sqlstate 'P0001' then v_ok := sqlerrm = 'teto';
  end;
  perform pg_temp.afirmar(v_ok, '(e) 4ª geração com correção não deu teto');

  -- (f) Cobrança: a linha de p1 (com correção) exibida duas vezes → 1 entrega; descartada → continua 1.
  select * into l from public.galeria_imagens where pedido_id = p1;
  update public.galeria_imagens set status = 'gerada', cena_path = 'y.jpg', custo_usd = 0.05, alertas = '[]' where id = l.id;
  perform public.galeria_confirmar_exibicao(o, v_an, array[l.id]);
  perform public.galeria_confirmar_exibicao(o, v_an, array[l.id]);
  update public.galeria_imagens set status = 'descartada' where id = l.id;
  perform public.galeria_confirmar_exibicao(o, v_an, array[l.id]);
  select count(*) into n from public.platform_image_deliveries where org_id = o and request_id = l.request_id;
  perform pg_temp.afirmar(n = 1, '(f) exibição com correção não gerou exatamente 1 entrega (' || n || ')');

  insert into t_ids values (v_an, v_fam, v_rot, l.id);
end $$;

-- (g) Isolamento: membro da org B não lê a linha (nem a correção) da org A; membro da A lê.
grant select on t_ids to authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"98160000-0000-0000-0000-000000000102"}', true);
set local role authenticated;
select pg_temp.afirmar(not exists (select 1 from public.galeria_imagens g join t_ids t on t.img = g.id),
  '(g) org B leu a imagem da org A');
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"98160000-0000-0000-0000-000000000101"}', true);
set local role authenticated;
select pg_temp.afirmar(exists (select 1 from public.galeria_imagens g join t_ids t on t.img = g.id
  where g.correcao_operador is not null), '(g) org A não leu a própria correção');
reset role;
rollback;
