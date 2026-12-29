-- ADR-0234: tabela estoque_divergencias (RLS, grants, um caso aberto por anúncio e SKU) e RPC estoque_divergencias_abertas.
-- Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/estoque_divergencias.sql <migration>  (sempre desfeito)
begin;
insert into public.organizations (id, nome, slug, modulos_habilitados, is_test) values
  ('98200000-0000-0000-0000-000000000001', 'Divergência A', 'divergencia-a', '{estoque}', true),
  ('98200000-0000-0000-0000-000000000002', 'Divergência B', 'divergencia-b', '{estoque}', true);
insert into auth.users (id, email, raw_user_meta_data) values
  ('98200000-0000-0000-0000-000000000101', 'divergencia-a@test.local', '{"org_id":"98200000-0000-0000-0000-000000000001"}'),
  ('98200000-0000-0000-0000-000000000102', 'divergencia-b@test.local', '{"org_id":"98200000-0000-0000-0000-000000000002"}');
insert into public.profiles (id, org_id, is_active) values
  ('98200000-0000-0000-0000-000000000101', '98200000-0000-0000-0000-000000000001', true),
  ('98200000-0000-0000-0000-000000000102', '98200000-0000-0000-0000-000000000002', true)
on conflict (id) do update set org_id = excluded.org_id, is_active = true;
-- Um lote por família: (lote, codigo_pai) é único.
insert into public.lotes (id, user_id, org_id, status, origem)
select ('98200000-0000-0000-0000-000000000' || l)::uuid, ('98200000-0000-0000-0000-000000000' || u)::uuid,
       ('98200000-0000-0000-0000-000000000' || o)::uuid, 'processando', 'planilha'
from (values ('201', '101', '001'), ('202', '101', '001'), ('203', '101', '001'), ('204', '102', '002')) x(l, u, o);

-- Org A: 0301 antiga; 0302 e 0303 com a mesma data (o desempate por id elege a 0303). Org B: mesmo código, família mais nova.
insert into public.familias (id, lote_id, user_id, org_id, codigo_pai, nome_pai, operacao, origem, chave_cadastro, criado_em)
select ('98200000-0000-0000-0000-000000000' || f)::uuid, ('98200000-0000-0000-0000-000000000' || l)::uuid,
       ('98200000-0000-0000-0000-000000000' || u)::uuid, ('98200000-0000-0000-0000-000000000' || o)::uuid,
       '09820000', 'Produto teste', 'CREATE', 'nacional', gen_random_uuid(), c::timestamptz
from (values ('301', '201', '101', '001', '2026-01-01'), ('302', '202', '101', '001', '2026-02-01'),
             ('303', '203', '101', '001', '2026-02-01'), ('304', '204', '102', '002', '2026-03-01')) x(f, l, u, o, c);
insert into public.variacoes (familia_id, user_id, org_id, codigo, nome, cor, preco, estoque)
select f.id, f.user_id, f.org_id, v.codigo, v.codigo, 'Azul', 50, v.estoque
from (values ('301', '09820001', 2), ('302', '09820001', 2), ('303', '09820001', 99), ('304', '09820001', 2),
             ('303', '09820002', 10), ('303', '09820003', 10)) v(f, codigo, estoque)
join public.familias f on f.id = ('98200000-0000-0000-0000-000000000' || v.f)::uuid;

-- Quem grava é o worker (service_role). 0001 avisado em dois anúncios; 0002 ainda não avisado; 0003 avisado e resolvido; 0009 sem variação local.
set local role service_role;
insert into public.estoque_divergencias
  (org_id, codigo_pai, codigo, item_externo_id, saldo_local, saldo_ml, primeira_rodada, ultima_rodada, avisada_em, resolvida_em, resolucao) values
  ('98200000-0000-0000-0000-000000000001', '09820000', '09820001', 'MLB-TESTE-1', 50, 2, '2026-12-01 00:00+00', '2026-12-01 06:00+00', '2026-12-01 06:01+00', null, null),
  ('98200000-0000-0000-0000-000000000001', '09820000', '09820001', 'MLB-TESTE-2', 50, 2, '2026-12-01 00:00+00', '2026-12-01 06:00+00', '2026-12-01 06:01+00', null, null),
  ('98200000-0000-0000-0000-000000000001', '09820000', '09820002', 'MLB-TESTE-1', 10, 2, '2026-12-01 06:00+00', '2026-12-01 06:00+00', null, null, null),
  ('98200000-0000-0000-0000-000000000001', '09820000', '09820003', 'MLB-TESTE-1', 10, 2, '2026-12-01 00:00+00', '2026-12-01 06:00+00', '2026-12-01 06:01+00', '2026-12-01 12:00+00', 'igualou'),
  ('98200000-0000-0000-0000-000000000001', '09820000', '09820009', 'MLB-TESTE-1', 10, 2, '2026-12-01 00:00+00', '2026-12-01 06:00+00', '2026-12-01 06:01+00', null, null);

do $$
declare
  a constant uuid := '98200000-0000-0000-0000-000000000001';
  r text;
begin
  -- Segundo caso aberto do mesmo anúncio e SKU falha; com o anterior resolvido, abre.
  begin
    insert into public.estoque_divergencias (org_id, codigo_pai, codigo, item_externo_id, saldo_local, saldo_ml, primeira_rodada, ultima_rodada)
    values (a, '09820000', '09820002', 'MLB-TESTE-1', 10, 3, now(), now());
    raise exception 'FALHA: dois casos abertos para o mesmo anúncio e SKU';
  exception when unique_violation then null;
  end;
  insert into public.estoque_divergencias (org_id, codigo_pai, codigo, item_externo_id, saldo_local, saldo_ml, primeira_rodada, ultima_rodada)
  values (a, '09820000', '09820003', 'MLB-TESTE-1', 10, 3, now(), now());

  foreach r in array array['resolvida_em = now()', 'resolucao = ''igualou''', 'resolvida_em = now(), resolucao = ''outra'''] loop
    begin
      execute 'update public.estoque_divergencias set ' || r || ' where org_id = $1 and codigo = ''09820002''' using a;
      raise exception 'FALHA: aceitou resolução inválida (%)', r;
    exception when check_violation then null;
    end;
  end loop;
end $$;

-- Membro da org A: vê os casos dela e não escreve.
set local role authenticated;
set local request.jwt.claims = '{"sub":"98200000-0000-0000-0000-000000000101","role":"authenticated"}';
do $$
declare v jsonb; c text;
begin
  if (select count(*) from public.estoque_divergencias) <> 6 then raise exception 'FALHA: membro não vê os casos da org'; end if;
  select jsonb_agg(to_jsonb(d) order by d.item_externo_id) into v from public.estoque_divergencias_abertas() d;
  if jsonb_array_length(v) is distinct from 2 then raise exception 'FALHA: RPC devolveu %', v; end if;
  for i in 0..1 loop   -- `is distinct from`: `<>` deixaria passar campo nulo
    if v -> i ->> 'codigo_pai' is distinct from '09820000' or v -> i ->> 'codigo' is distinct from '09820001'
       or v -> i ->> 'item_externo_id' is distinct from 'MLB-TESTE-' || (i + 1)
       or (v -> i ->> 'saldo_local')::int is distinct from 99 or (v -> i ->> 'saldo_ml')::int is distinct from 2
       or (v -> i ->> 'conferida_em')::timestamptz is distinct from '2026-12-01 06:00+00'::timestamptz then
      raise exception 'FALHA: RPC devolveu %', v;
    end if;
  end loop;
  foreach c in array array[
    'insert into public.estoque_divergencias (org_id, codigo_pai, codigo, item_externo_id, saldo_local, saldo_ml, primeira_rodada, ultima_rodada)
       values (''98200000-0000-0000-0000-000000000001'', ''09820000'', ''09820004'', ''MLB-TESTE-1'', 1, 2, now(), now())',
    'update public.estoque_divergencias set saldo_ml = 0', 'delete from public.estoque_divergencias', 'truncate public.estoque_divergencias'] loop
    begin
      execute c;
      raise exception 'FALHA: authenticated escreveu (%)', c;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

-- Outra organização não vê nada, nem com o mesmo SKU.
set local request.jwt.claims = '{"sub":"98200000-0000-0000-0000-000000000102","role":"authenticated"}';
do $$
begin
  if public.current_org_id() is distinct from '98200000-0000-0000-0000-000000000002' then raise exception 'FALHA: sessão da org B não montada'; end if;
  if exists (select 1 from public.estoque_divergencias) or exists (select 1 from public.estoque_divergencias_abertas()) then
    raise exception 'FALHA: outra organização vê o caso';
  end if;
end $$;

-- anon não lê a tabela nem chama a RPC.
set local role anon;
do $$
declare c text;
begin
  foreach c in array array['select 1 from public.estoque_divergencias', 'select 1 from public.estoque_divergencias_abertas()'] loop
    begin
      execute c;
      raise exception 'FALHA: anon leu (%)', c;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

-- service_role ignora a RLS: pela RPC veria todas as organizações.
reset role;
do $$
begin
  if has_function_privilege('service_role', 'public.estoque_divergencias_abertas()', 'execute') then
    raise exception 'FALHA: service_role executa a RPC';
  end if;
end $$;

-- Ajuste iguala o saldo: some da RPC mesmo com o caso ainda aberto.
set local role service_role;
select public.ajustar_estoque('98200000-0000-0000-0000-000000000001', '09820001', 2, null, '98200000-0000-0000-0000-000000000101', 'teste-divergencia');
set local role authenticated;
set local request.jwt.claims = '{"sub":"98200000-0000-0000-0000-000000000101","role":"authenticated"}';
do $$
begin
  if exists (select 1 from public.estoque_divergencias_abertas()) then raise exception 'FALHA: linha ficou depois de igualar'; end if;
  if (select count(*) from public.estoque_divergencias where codigo = '09820001' and resolvida_em is null) <> 2 then
    raise exception 'FALHA: a leitura não pode fechar o caso';
  end if;
end $$;
reset role;
rollback;
