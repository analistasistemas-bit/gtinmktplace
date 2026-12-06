-- ADR-0219 F0: telas_views (views salvas de qualquer tela). RLS por usuário + org ativa, grants por coluna,
-- favorita por tela, cópia de publicados_views.
-- Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/telas_views.sql supabase/migrations/20261206082936_telas_views.sql
-- Prova de vermelho: o mesmo comando sem a migration tem de falhar.
\set ON_ERROR_STOP on
begin;

insert into public.organizations (id, nome, slug) values
  ('97300000-0000-0000-0000-000000000001', 'Telas views A', 'telas-views-a'),
  ('97300000-0000-0000-0000-000000000002', 'Telas views B', 'telas-views-b');
insert into auth.users (id, email, raw_user_meta_data) values
  ('97300000-0000-0000-0000-000000000101', 'tv-a@test.local', '{"org_id":"97300000-0000-0000-0000-000000000001"}'::jsonb),
  ('97300000-0000-0000-0000-000000000102', 'tv-b@test.local', '{"org_id":"97300000-0000-0000-0000-000000000001"}'::jsonb),
  ('97300000-0000-0000-0000-000000000103', 'tv-c@test.local', '{"org_id":"97300000-0000-0000-0000-000000000002"}'::jsonb);
insert into public.profiles (id, org_id, is_active) values
  ('97300000-0000-0000-0000-000000000101', '97300000-0000-0000-0000-000000000001', true),
  ('97300000-0000-0000-0000-000000000102', '97300000-0000-0000-0000-000000000001', true),
  ('97300000-0000-0000-0000-000000000103', '97300000-0000-0000-0000-000000000002', true)
on conflict (id) do update set org_id = excluded.org_id, is_active = true;

-- Cópia preserva id, dono, org, nome, config e favorita (semeia uma linha antiga e repete o insert da migration).
insert into public.publicados_views (id, user_id, org_id, nome, config, favorita, criado_em, atualizado_em) values
  ('97300000-0000-0000-0000-000000000301', '97300000-0000-0000-0000-000000000101',
   '97300000-0000-0000-0000-000000000001', 'Antiga', '{"v":1,"q":"status=ativo","exibicao":{}}', true,
   '2026-01-01 10:00:00+00', '2026-02-02 11:00:00+00');
insert into public.telas_views (id, user_id, org_id, tela, nome, config, favorita, criado_em, atualizado_em)
select id, user_id, org_id, 'publicados', nome, config, favorita, criado_em, atualizado_em
  from public.publicados_views where id = '97300000-0000-0000-0000-000000000301';
do $$ begin
  if not exists (select 1 from public.telas_views t join public.publicados_views p using (id)
                  where t.id = '97300000-0000-0000-0000-000000000301' and t.tela = 'publicados'
                    and t.user_id = p.user_id and t.org_id = p.org_id and t.nome = p.nome
                    and t.config = p.config and t.favorita = p.favorita
                    and t.criado_em = '2026-01-01 10:00:00+00' and t.atualizado_em = '2026-02-02 11:00:00+00')
     then raise exception 'cópia não preservou a linha'; end if;
  -- A cópia da migration (linhas reais) bate com a origem.
  if exists (select id, user_id, org_id, nome, config, favorita, criado_em, atualizado_em from public.publicados_views
             except select id, user_id, org_id, nome, config, favorita, criado_em, atualizado_em
               from public.telas_views where tela = 'publicados')
     then raise exception 'cópia incompleta de publicados_views'; end if;
end $$;

-- Privilégios efetivos.
do $$
declare priv text; col text;
begin
  foreach priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] loop
    if has_table_privilege('anon', 'public.telas_views', priv)
       then raise exception 'anon tem % em telas_views', priv; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.telas_views', 'TRUNCATE') then raise exception 'authenticated tem TRUNCATE'; end if;
  foreach col in array array['id','user_id','favorita','criado_em','atualizado_em'] loop
    if has_column_privilege('authenticated', 'public.telas_views', col, 'INSERT')
       then raise exception 'authenticated insere %', col; end if;
  end loop;
  foreach col in array array['id','user_id','org_id','tela','criado_em','atualizado_em'] loop
    if has_column_privilege('authenticated', 'public.telas_views', col, 'UPDATE')
       then raise exception 'authenticated altera %', col; end if;
  end loop;
  if has_function_privilege('anon', 'public.telas_view_favoritar(uuid, text, uuid)', 'EXECUTE')
     then raise exception 'anon executa telas_view_favoritar'; end if;
  -- Suporte somente-leitura: toda escrita passa por can_write_current_org() (coberta em support_access.sql).
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'telas_views'
        and cmd in ('INSERT','UPDATE','DELETE')
        and coalesce(qual, '') || coalesce(with_check, '') like '%can_write_current_org%') <> 3
     then raise exception 'policy de escrita sem can_write_current_org'; end if;
  if pg_get_functiondef('public.telas_view_favoritar(uuid, text, uuid)'::regprocedure) not like '%can_write_current_org%'
     then raise exception 'RPC sem can_write_current_org'; end if;
end $$;

-- Usuário A (org 1).
set local role authenticated;
set local request.jwt.claims = '{"sub":"97300000-0000-0000-0000-000000000101","role":"authenticated"}';
insert into public.telas_views (org_id, tela, nome, config) values
  ('97300000-0000-0000-0000-000000000001', 'publicados', 'Minha', '{"v":1,"q":"","exibicao":{}}'),
  ('97300000-0000-0000-0000-000000000001', 'vendas-sku', 'Minha', '{"v":1,"q":"","exibicao":{}}');
do $$
declare v_pub uuid; v_sku uuid;
begin
  select id into v_pub from public.telas_views where tela = 'publicados' and nome = 'Minha';
  select id into v_sku from public.telas_views where tela = 'vendas-sku' and nome = 'Minha';
  if v_pub is null or v_sku is null then raise exception 'A não lê as próprias views'; end if;
  if (select user_id from public.telas_views where id = v_pub) <> '97300000-0000-0000-0000-000000000101'
     then raise exception 'user_id não veio do auth.uid()'; end if;
  begin
    insert into public.telas_views (org_id, tela, nome, config) values
      ('97300000-0000-0000-0000-000000000001', 'publicados', 'MINHA', '{}');
    raise exception 'aceitou nome repetido (sem caixa) na mesma tela';
  exception when unique_violation then
    if sqlerrm not like '%telas_views_nome_uidx%' then raise exception 'índice errado: %', sqlerrm; end if;
  end;
  begin
    insert into public.telas_views (org_id, tela, nome, config) values
      ('97300000-0000-0000-0000-000000000002', 'publicados', 'Outra org', '{}');
    raise exception 'aceitou insert em org que não é a ativa';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.telas_views (org_id, tela, nome, config) values
      ('97300000-0000-0000-0000-000000000001', 'Tela Inválida', 'X', '{}');
    raise exception 'aceitou tela fora do formato';
  exception when check_violation then null;
  end;
  begin
    insert into public.telas_views (org_id, tela, nome, config, favorita) values
      ('97300000-0000-0000-0000-000000000001', 'publicados', 'Fav direta', '{}', true);
    raise exception 'aceitou insert de favorita';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.telas_views set tela = 'estoque' where id = v_pub;
    raise exception 'aceitou update de tela';
  exception when insufficient_privilege then null;
  end;
  -- Favorita por tela: marcar a de vendas-sku não desmarca a de publicados.
  perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000001', 'publicados', v_pub);
  perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000001', 'vendas-sku', v_sku);
  if not (select favorita from public.telas_views where id = v_pub) then raise exception 'favorita de outra tela desmarcou'; end if;
  if not (select favorita from public.telas_views where id = v_sku) then raise exception 'favorita não marcou'; end if;
  -- Trocar a favorita da tela desmarca a anterior da mesma tela.
  insert into public.telas_views (org_id, tela, nome, config) values
    ('97300000-0000-0000-0000-000000000001', 'publicados', 'Segunda', '{}');
  perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000001', 'publicados',
    (select id from public.telas_views where tela = 'publicados' and nome = 'Segunda'));
  if (select favorita from public.telas_views where id = v_pub) then raise exception 'favorita antiga ficou marcada'; end if;
  -- Marcar favorita direto (grant de update) com outra já marcada na mesma tela: o índice parcial recusa.
  begin
    update public.telas_views set favorita = true where id = v_pub;
    raise exception 'aceitou duas favoritas na mesma tela';
  exception when unique_violation then
    if sqlerrm not like '%telas_views_favorita_uidx%' then raise exception 'índice errado: %', sqlerrm; end if;
  end;
  -- A renomeia e apaga a própria view.
  update public.telas_views set nome = 'Renomeada' where id = v_sku;
  if (select nome from public.telas_views where id = v_sku) <> 'Renomeada' then raise exception 'A não renomeou'; end if;
  delete from public.telas_views where id = v_sku;
  if exists (select 1 from public.telas_views where id = v_sku) then raise exception 'A não apagou'; end if;
  begin
    perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000001', 'estoque', v_pub);
    raise exception 'RPC aceitou id de outra tela';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000001', 'Tela X', null);
    raise exception 'RPC aceitou tela malformada';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000002', 'publicados', null);
    raise exception 'RPC aceitou org que não é a ativa';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Usuário B (mesma org): não vê, não altera, não apaga as views de A.
set local request.jwt.claims = '{"sub":"97300000-0000-0000-0000-000000000102","role":"authenticated"}';
do $$
declare n int;
begin
  if exists (select 1 from public.telas_views where nome in ('Minha', 'Segunda', 'Antiga'))
     then raise exception 'B leu view de A'; end if;
  update public.telas_views set nome = 'Invadida' where nome = 'Minha';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B alterou view de A'; end if;
  delete from public.telas_views where nome = 'Minha';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'B apagou view de A'; end if;
  -- RPC com o id de uma view de A: para B ela não existe.
  begin
    perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000001', 'publicados',
      '97300000-0000-0000-0000-000000000301');
    raise exception 'B favoritou view de A';
  exception when sqlstate 'P0002' then null;
  end;
  -- Mesmo nome que A usou: único só por usuário.
  insert into public.telas_views (org_id, tela, nome, config) values
    ('97300000-0000-0000-0000-000000000001', 'publicados', 'Minha', '{}');
end $$;

-- Usuário C (outra org): não vê nada da org 1.
set local request.jwt.claims = '{"sub":"97300000-0000-0000-0000-000000000103","role":"authenticated"}';
do $$ begin
  if exists (select 1 from public.telas_views where org_id = '97300000-0000-0000-0000-000000000001')
     then raise exception 'C leu view de outra org'; end if;
end $$;

-- Mesmo usuário com a org ativa trocada (A passa para a org 2): as views da org 1 somem e não são alteráveis.
reset role;
update public.profiles set org_id = '97300000-0000-0000-0000-000000000002' where id = '97300000-0000-0000-0000-000000000101';
set local role authenticated;
set local request.jwt.claims = '{"sub":"97300000-0000-0000-0000-000000000101","role":"authenticated"}';
do $$
declare n int;
begin
  if exists (select 1 from public.telas_views) then raise exception 'A viu views da org anterior'; end if;
  update public.telas_views set nome = 'Outra' where org_id = '97300000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'A alterou view da org anterior'; end if;
  begin
    insert into public.telas_views (org_id, tela, nome, config) values
      ('97300000-0000-0000-0000-000000000001', 'publicados', 'Volta', '{}');
    raise exception 'A gravou na org anterior';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Suporte somente-leitura (sessão `read` ativa na org 1): lê a própria view, não grava nada.
reset role;
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
  ('97300000-0000-0000-0000-000000000104', 'tv-suporte@test.local', '{"is_super_admin":true}'::jsonb, '{}'::jsonb);
update public.profiles set is_admin = true where id = '97300000-0000-0000-0000-000000000102';
insert into public.support_requests (
  id, requester_id, org_id, scope, reason, status, decided_by,
  approved_at, approval_expires_at, started_at, expires_at
) values (
  '97300000-0000-0000-0000-000000000401', '97300000-0000-0000-0000-000000000104',
  '97300000-0000-0000-0000-000000000001', 'read', 'teste telas_views', 'active',
  '97300000-0000-0000-0000-000000000102', now(), now() + interval '1 hour', now(), now() + interval '2 hours'
);
insert into public.telas_views (id, user_id, org_id, tela, nome, config) values
  ('97300000-0000-0000-0000-000000000302', '97300000-0000-0000-0000-000000000104',
   '97300000-0000-0000-0000-000000000001', 'publicados', 'Do suporte', '{}');
set local role authenticated;
set local request.jwt.claims = '{"sub":"97300000-0000-0000-0000-000000000104","role":"authenticated"}';
do $$
declare n int;
begin
  if public.current_org_id() is distinct from '97300000-0000-0000-0000-000000000001'::uuid or public.can_write_current_org()
     then raise exception 'fixture: sessão read não resolveu a org sem escrita'; end if;
  if not exists (select 1 from public.telas_views where id = '97300000-0000-0000-0000-000000000302')
     then raise exception 'suporte read não lê a própria view'; end if;
  begin
    insert into public.telas_views (org_id, tela, nome, config) values
      ('97300000-0000-0000-0000-000000000001', 'publicados', 'Nova', '{}');
    raise exception 'suporte read inseriu';
  exception when insufficient_privilege then null;
  end;
  update public.telas_views set nome = 'Mudou' where id = '97300000-0000-0000-0000-000000000302';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'suporte read alterou'; end if;
  delete from public.telas_views where id = '97300000-0000-0000-0000-000000000302';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'suporte read apagou'; end if;
  begin
    perform public.telas_view_favoritar('97300000-0000-0000-0000-000000000001', 'publicados', '97300000-0000-0000-0000-000000000302');
    raise exception 'suporte read favoritou';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Anônimo: sem acesso.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  begin
    perform 1 from public.telas_views;
    raise exception 'anon leu telas_views';
  exception when insufficient_privilege then null;
  end;
  raise notice 'TESTE_OK';
end $$;
rollback;
