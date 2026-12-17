-- ADR-0227: a tela do lote não escuta mais cada família. Um evento por família, em ação em massa (170+), disparava
-- recargas da consulta completa e saturava o banco (16 e 17/12/2026), inclusive a partir de abas com versão antiga
-- do app. O trigger familias_update_lote_counters já gera um UPDATE em `lotes` por mudança de status de família:
-- a tela segue viva por `lotes` (consulta leve) e recarrega as pesadas só no fim do trânsito.
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'familias'
  ) then
    alter publication supabase_realtime drop table public.familias;
  end if;
end $$;
