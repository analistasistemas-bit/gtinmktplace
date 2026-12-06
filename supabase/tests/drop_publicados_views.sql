-- ADR-0219 F0 passo 2: o portão apaga publicados_views só com as tabelas iguais.
-- Verde: python3 scripts/teste-sql-desfeito.py supabase/tests/drop_publicados_views.sql supabase/migrations/20261206093251_drop_publicados_views.sql
-- Vermelho (cada sentido tem de abortar com "divergem (1 linha(s))"), passando antes da migration um arquivo com:
--   só na antiga: delete from public.telas_views where id = (select id from public.publicados_views order by id limit 1);
--   só na nova:   delete from public.publicados_views where id = (select id from public.publicados_views order by id limit 1);
\set ON_ERROR_STOP on
begin;
do $$ begin
  if to_regclass('public.publicados_views') is not null then raise exception 'publicados_views não foi apagada'; end if;
  if to_regprocedure('public.publicados_view_favoritar(uuid, uuid)') is not null then raise exception 'RPC antiga ficou'; end if;
  if to_regclass('public.telas_views') is null then raise exception 'telas_views sumiu'; end if;
  if not exists (select 1 from public.telas_views where tela = 'publicados') then raise exception 'views do Publicados sumiram'; end if;
  raise notice 'TESTE_OK';
end $$;
rollback;
