-- ADR-0129 adendo 18/12 (item 5): duas abas no "Adicionar variação" / "Publicar cores novas" não criam
-- dois lotes. `haFamiliaEmVoo` (edges) é checar-e-depois-inserir; este trigger torna o D-8 atômico.
-- Só família UPDATE de lote `origem='manual'` (mesmo critério de `ehFluxoAddVariacao`; os outros
-- fluxos manuais — kit, cadastro — inserem CREATE). Mesmo advisory lock do produto do reajuste de
-- preço (`reajuste_trava_produto`): a 2ª inserção espera a 1ª confirmar e então a enxerga.
create function public.familias_add_variacao_uma_em_voo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.operacao is distinct from 'UPDATE' then
    return new;
  end if;
  if not exists (select 1 from public.lotes l where l.id = new.lote_id and l.origem = 'manual') then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rp:' || new.org_id || ':' || new.codigo_pai, 0));
  if exists (
    select 1 from public.familias f
    where f.org_id = new.org_id and f.codigo_pai = new.codigo_pai
      and f.status not in ('publicado', 'erro')
  ) then
    raise exception 'Já existe uma atualização em andamento para este produto. Aguarde terminar.'
      using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;

create trigger familias_add_variacao_uma_em_voo
  before insert on public.familias
  for each row execute function public.familias_add_variacao_uma_em_voo();
