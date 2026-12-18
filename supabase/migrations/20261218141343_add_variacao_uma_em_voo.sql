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

-- Codex r1 #5: a família em `erro` reenviada (claim erro → publicando) não pode correr junto com uma
-- atualização de lote manual do mesmo produto (a saga de uma pausaria a cor recém-criada pela outra).
-- Mesma função de 20261004202356, com uma recusa a mais; a família recusada não é tocada.
create or replace function public.familia_reservar_publicacao(p_org uuid, p_familia_ids uuid[], p_operacao text)
returns table(id uuid, lote_id uuid, user_id uuid, codigo_pai text, motivo text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_pai text;
  v_f record;
  v_ml text;
begin
  for v_pai in select distinct f.codigo_pai from public.familias f
               where f.org_id = p_org and f.id = any(p_familia_ids) order by 1 loop
    perform public.reajuste_trava_produto(p_org, v_pai);
  end loop;

  for v_f in select f.id, f.lote_id, f.user_id, f.codigo_pai from public.familias f
             where f.org_id = p_org and f.id = any(p_familia_ids)
               and f.operacao = p_operacao::public.operacao_ml
               and f.status in ('pronto','erro')
               and (case when p_operacao = 'CREATE' then f.ml_item_id is null else f.ml_item_id is not null end)
             order by f.codigo_pai, f.id loop
    v_ml := public.reajuste_ativo_produto(p_org, v_f.codigo_pai);
    if v_ml is not null then
      return query select v_f.id, v_f.lote_id, v_f.user_id, v_f.codigo_pai,
        'Há reajuste de preço em massa em andamento no anúncio ' || v_ml;
    elsif p_operacao = 'UPDATE' and exists (
      select 1 from public.familias o
      join public.lotes lo on lo.id = o.lote_id
      join public.lotes le on le.id = v_f.lote_id
      where o.org_id = p_org and o.codigo_pai = v_f.codigo_pai and o.id <> v_f.id
        and o.status = 'publicando' and o.operacao = 'UPDATE'
        and (lo.origem = 'manual' or le.origem = 'manual')
    ) then
      return query select v_f.id, v_f.lote_id, v_f.user_id, v_f.codigo_pai,
        'Há outra atualização deste produto em andamento. Aguarde terminar e reenvie.'::text;
    else
      update public.familias f set status = 'publicando', erro_mensagem = null
      where f.org_id = p_org and f.id = v_f.id;
      return query select v_f.id, v_f.lote_id, v_f.user_id, v_f.codigo_pai, null::text;
    end if;
  end loop;
end;
$$;

-- Codex r1 #2: venda que caiu na família de origem entre a leitura do estoque e o clone. Desfazer o clone
-- apagaria uma venda que já caiu nele (a baixa usa a família mais recente que tem a variação); em vez disso
-- aplica no clone a diferença `origem agora - lido`. Origem travada (FOR UPDATE): depois do clone com
-- variações nenhuma baixa nova escolhe a origem. Sem ledger: a venda já tem o seu movimento.
-- Limite conhecido: baixa que escolheu a origem antes do clone e só grava depois desta função (ms).
create function public.add_variacao_compensar_estoque(p_org uuid, p_origem uuid, p_clone uuid, p_lido jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select o.codigo, o.estoque - (p_lido ->> o.codigo)::integer as delta
    from public.variacoes o
    where o.org_id = p_org and o.familia_id = p_origem and p_lido ? o.codigo
    order by o.codigo
    for update of o
  loop
    if r.delta <> 0 then
      update public.variacoes c set estoque = greatest(0, c.estoque + r.delta)
      where c.org_id = p_org and c.familia_id = p_clone and c.codigo = r.codigo;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

revoke execute on function public.add_variacao_compensar_estoque(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.add_variacao_compensar_estoque(uuid, uuid, uuid, jsonb) to service_role;
