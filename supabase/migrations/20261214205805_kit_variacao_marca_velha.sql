-- ADR-0200 (emenda 14/12): marca velha de peça que saiu de todo kit.
-- Bug: kit 00000315 encerrado em 22/11; entradas de 13/12 foram ao ML pelo push comum (SKU fora de kit) e a marca
-- `kit_marca_ml` ficou em 22/11. A criação do kit 00000436 pulou a conferência local == ML porque a marca existia, e a
-- saga contou as entradas já sincronizadas como efeito pendente (local 12, ML 12, pendente 8): travou.
-- Correção: criação e adição só confiam na marca de peça participante (`kit_skus_participantes`, lido antes de
-- gravar); as demais exigem local == ML e refazem a marca no último movimento.
-- Corpos vigentes de produção (pg_get_functiondef), só com essa mudança.

CREATE OR REPLACE FUNCTION public.kit_variacao_criar(p_org uuid, p_chave uuid, p_kit jsonb, p_skus jsonb, p_baseline jsonb, p_alvos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_kit uuid; v_sku uuid; v_id uuid; v_estoque integer; v_motivo text; v_comp text[]; v_t jsonb;
        v_s jsonb; v_b record; v_viva text[];
begin
  perform 1 from public.organizations where id = p_org and 'kit_variacao' = any(modulos_habilitados) for share;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'modulo_desligado');
  end if;

  select id into v_kit from public.kits_variacao where org_id = p_org and chave_cadastro = p_chave;
  if found then
    if (select pedido_hash from public.kits_variacao where id = v_kit) is distinct from p_kit->>'pedido_hash' then
      return jsonb_build_object('ok', false, 'motivo', 'pedido_diferente');
    end if;
    return jsonb_build_object('ok', true, 'existente', true, 'kit_id', v_kit, 'transferencia_id',
      (select id from public.kit_transferencias where org_id = p_org and kit_id = v_kit and tipo = 'montar'
       order by criado_em limit 1));
  end if;

  v_comp := array(select distinct c->>'codigo' from jsonb_array_elements(p_skus) s
                  cross join lateral jsonb_array_elements(s->'componentes') c);
  v_motivo := public.kit_variacao_base_em_kit(p_org, v_comp);
  if v_motivo is not null then
    return jsonb_build_object('ok', false, 'motivo', 'base_em_kit', 'mensagem', v_motivo);
  end if;
  if exists (select unnest(v_comp) except select b->>'codigo' from jsonb_array_elements(p_baseline) b) then
    return jsonb_build_object('ok', false, 'motivo', 'baseline_incompleto');
  end if;

  -- Antes de gravar o kit: depois do insert, toda peça passa a participar.
  -- Classificação sob trava: kits das peças (`for share`, ordem de id, como o guarda de encerramento) e depois o
  -- saldo canônico de cada peça (ordem de código). Encerramento e movimento de saldo esperam esta transação.
  perform 1 from public.kits_variacao k
  where k.org_id = p_org and k.id in (select s.kit_id from public.kit_variacao_componentes c
                                      join public.kit_variacao_skus s on s.id = c.kit_sku_id
                                      where c.org_id = p_org and c.codigo = any(v_comp))
  order by k.id for share;
  perform 1 from public.variacoes w
  where w.id in (select distinct on (v.codigo) v.id from public.variacoes v join public.familias f on f.id = v.familia_id
                 where v.org_id = p_org and v.codigo = any(v_comp) order by v.codigo, f.criado_em desc, f.id desc)
  order by w.codigo for update;
  v_viva := public.kit_skus_participantes(p_org, v_comp);

  begin
    insert into public.kits_variacao
      (org_id, codigo_pai_base, codigo_pai_kit, pecas_por_kit, preco, meta, status, chave_cadastro, listing_type_id, pedido_hash)
    values (p_org, p_kit->>'codigo_pai_base', p_kit->>'codigo_pai_kit', (p_kit->>'pecas_por_kit')::smallint,
            (p_kit->>'preco')::numeric, coalesce((p_kit->>'meta')::integer, 0), 'publicando', p_chave,
            coalesce(p_kit->>'listing_type_id', 'gold_special'), p_kit->>'pedido_hash')
    returning id into v_kit;

    for v_s in select * from jsonb_array_elements(p_skus) loop
      insert into public.kit_variacao_skus (org_id, kit_id, codigo, tamanho, cores, rotulo_cor)
      values (p_org, v_kit, v_s->>'codigo', v_s->>'tamanho',
              array(select jsonb_array_elements_text(v_s->'cores')), v_s->>'rotulo_cor')
      returning id into v_sku;
      insert into public.kit_variacao_componentes (kit_sku_id, org_id, codigo, quantidade)
      select v_sku, p_org, c->>'codigo', (c->>'quantidade')::integer from jsonb_array_elements(v_s->'componentes') c;
    end loop;

    for v_b in
      select x.codigo, max(x.ml) as ml from (
        select e->>'codigo' as codigo, (e->>'ml')::integer as ml from jsonb_array_elements(p_baseline) e
        where e->>'codigo' = any(v_comp)
        union all
        select s->>'codigo', 0 from jsonb_array_elements(p_skus) s
      ) x group by x.codigo order by x.codigo
    loop
      select v.id into v_id from public.variacoes v join public.familias f on f.id = v.familia_id
      where v.org_id = p_org and v.codigo = v_b.codigo order by f.criado_em desc, f.id desc limit 1;
      if v_id is null then
        raise exception '%', v_b.codigo using errcode = 'KX007';
      end if;
      select estoque into v_estoque from public.variacoes where id = v_id for update;
      -- Só a marca de peça participante é mantida pela saga. A de quem saiu de todo kit ficou parada enquanto o push
      -- comum levava entradas ao ML: refaz com local == ML, como peça sem marca.
      continue when v_b.codigo = any(v_viva)
        and exists (select 1 from public.kit_marca_ml where org_id = p_org and codigo = v_b.codigo);
      if v_estoque is distinct from v_b.ml then
        raise exception '%', v_b.codigo || ': local ' || v_estoque || ', ML ' || v_b.ml using errcode = 'KX006';
      end if;
      insert into public.kit_marca_ml (org_id, codigo, ordem)
      select p_org, v_b.codigo, coalesce(max(m.ordem), 0) from public.estoque_movimentos m
      where m.org_id = p_org and m.codigo = v_b.codigo
      on conflict (org_id, codigo) do update
        set ordem = greatest(public.kit_marca_ml.ordem, excluded.ordem), atualizado_em = now();
    end loop;

    -- Task 14: "Vender só em kit" já na criação. Normal → Guardado antes da transferência: a soma de versões dela
    -- inclui a mudança, e a montagem pausa os individuais e os deixa pausados (pausa da automação).
    if coalesce((p_kit->>'so_em_kit')::boolean, false) then
      perform public.kit_reposicao_reivindicar(p_org, v_kit);
    end if;

    v_t := public.kit_criar_transferencia(p_org, v_kit, 'montar',
      (select jsonb_agg(jsonb_build_object('codigo', s->>'codigo', 'quantidade', (s->>'quantidade')::integer))
       from jsonb_array_elements(p_skus) s),
      p_alvos || (select jsonb_agg(jsonb_build_object('codigo', s->>'codigo', 'criar', true))
                  from jsonb_array_elements(p_skus) s));
    if not coalesce((v_t->>'ok')::boolean, false) then
      raise exception '%', coalesce(v_t->>'motivo', 'transferencia') || coalesce(':' || (v_t->>'codigo'), '')
        using errcode = 'KX008';
    end if;
  exception
    when sqlstate 'KX006' then
      return jsonb_build_object('ok', false, 'motivo', 'baseline_divergente', 'codigo', sqlerrm);
    when sqlstate 'KX007' then
      return jsonb_build_object('ok', false, 'motivo', 'sku_nao_encontrado', 'codigo', sqlerrm);
    when sqlstate 'KX008' then
      return jsonb_build_object('ok', false, 'motivo', split_part(sqlerrm, ':', 1), 'codigo', nullif(split_part(sqlerrm, ':', 2), ''));
  end;

  return jsonb_build_object('ok', true, 'kit_id', v_kit, 'transferencia_id', v_t->>'id');
end $function$;

CREATE OR REPLACE FUNCTION public.kit_variacao_adicionar(p_org uuid, p_kit uuid, p_versao integer, p_familia uuid, p_chave uuid, p_hash text, p_novos jsonb, p_existentes jsonb, p_baseline jsonb, p_alvos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_kit public.kits_variacao%rowtype; v_sku uuid; v_id uuid; v_estoque integer; v_motivo text; v_comp text[];
        v_t jsonb; v_s jsonb; v_b record; v_ja public.kit_transferencias%rowtype; v_linha jsonb; v_cols text;
        v_viva text[];
begin
  perform 1 from public.organizations where id = p_org and 'kit_variacao' = any(modulos_habilitados) for share;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'modulo_desligado');
  end if;

  select * into v_ja from public.kit_transferencias where org_id = p_org and chave_cadastro = p_chave;
  if found then
    if v_ja.pedido_hash is distinct from p_hash or v_ja.kit_id is distinct from p_kit then
      return jsonb_build_object('ok', false, 'motivo', 'pedido_diferente');
    end if;
    return jsonb_build_object('ok', true, 'existente', true, 'kit_id', p_kit, 'transferencia_id', v_ja.id,
      'versao', (select versao from public.kits_variacao where id = p_kit and org_id = p_org));
  end if;

  -- Trava numa instrução só, em ordem de id, este kit e os kits das peças novas: duas adições concorrentes não criam a
  -- mesma combinação duas vezes, a classificação da marca abaixo não corre com o encerramento, e adições a kits que
  -- compartilham peça pegam as travas na mesma ordem (sem deadlock).
  perform 1 from public.kits_variacao k
  where k.org_id = p_org and (k.id = p_kit or k.id in (
    select s.kit_id from public.kit_variacao_componentes c join public.kit_variacao_skus s on s.id = c.kit_sku_id
    where c.org_id = p_org and c.codigo in (
      select x->>'codigo' from jsonb_array_elements(case when jsonb_typeof(p_novos) = 'array' then p_novos else '[]' end) n
      cross join lateral jsonb_array_elements(n->'componentes') x)))
  order by k.id for update;
  select * into v_kit from public.kits_variacao where id = p_kit and org_id = p_org for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'kit_nao_encontrado');
  end if;
  if p_versao is distinct from v_kit.versao then
    return jsonb_build_object('ok', false, 'motivo', 'versao', 'versao_atual', v_kit.versao);
  end if;
  if p_familia is distinct from (select f.id from public.familias f where f.org_id = p_org and f.codigo_pai = v_kit.codigo_pai_kit
                                 order by f.criado_em desc, f.id desc limit 1) then
    return jsonb_build_object('ok', false, 'motivo', 'familia_divergente');
  end if;

  if jsonb_typeof(p_novos) is distinct from 'array' or jsonb_typeof(p_existentes) is distinct from 'array'
     or jsonb_array_length(p_novos) + jsonb_array_length(p_existentes) = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'sem_kit');
  end if;
  if exists (select 1 from jsonb_array_elements(p_existentes) e
             where not exists (select 1 from public.kit_variacao_skus s
                               where s.org_id = p_org and s.kit_id = p_kit and s.codigo = e->>'codigo')) then
    return jsonb_build_object('ok', false, 'motivo', 'sku_inexistente');
  end if;
  if exists (select 1 from jsonb_array_elements(p_novos) n where jsonb_typeof(n->'variacao') is distinct from 'object') then
    return jsonb_build_object('ok', false, 'motivo', 'variacao_ausente');
  end if;

  -- Combinação como conjunto de cores + tamanho: a ordem em que as cores foram marcadas não cria outra combinação.
  if exists (
    select 1 from jsonb_array_elements(p_novos) n
    where exists (
      select 1 from public.kit_variacao_skus s
      where s.org_id = p_org and s.kit_id = p_kit and s.tamanho = n->>'tamanho'
        and array(select x from unnest(s.cores) x order by x)
          = array(select x from jsonb_array_elements_text(n->'cores') x order by x))
  ) or (
    select count(*) <> count(distinct (n->>'tamanho', array(select x from jsonb_array_elements_text(n->'cores') x order by x)))
    from jsonb_array_elements(p_novos) n
  ) then
    return jsonb_build_object('ok', false, 'motivo', 'combinacao_existente');
  end if;

  v_comp := array(select distinct c->>'codigo' from jsonb_array_elements(p_novos) s
                  cross join lateral jsonb_array_elements(s->'componentes') c);
  v_motivo := public.kit_variacao_base_em_kit(p_org, v_comp);
  if v_motivo is not null then
    return jsonb_build_object('ok', false, 'motivo', 'base_em_kit', 'mensagem', v_motivo);
  end if;
  -- Antes de gravar as peças novas: depois do insert, toda peça passa a participar.
  -- Classificação sob trava: kits já travados acima; agora o saldo canônico de cada peça (ordem de código).
  perform 1 from public.variacoes w
  where w.id in (select distinct on (v.codigo) v.id from public.variacoes v join public.familias f on f.id = v.familia_id
                 where v.org_id = p_org and v.codigo = any(v_comp) order by v.codigo, f.criado_em desc, f.id desc)
  order by w.codigo for update;
  v_viva := public.kit_skus_participantes(p_org, v_comp);
  if exists (select unnest(v_comp)
             except select codigo from public.kit_marca_ml where org_id = p_org and codigo = any(v_viva)
             except select b->>'codigo' from jsonb_array_elements(p_baseline) b) then
    return jsonb_build_object('ok', false, 'motivo', 'baseline_incompleto');
  end if;

  begin
    for v_s in select * from jsonb_array_elements(p_novos) loop
      -- A variação nasce aqui, junto da composição e da transferência: nada fica na família publicada sem SKU de kit.
      -- Só as colunas enviadas entram (as demais ficam com o default da tabela).
      v_linha := (v_s->'variacao') || jsonb_build_object('familia_id', p_familia, 'org_id', p_org, 'codigo', v_s->>'codigo',
                                                        'estoque', 0, 'excluida_da_publicacao', false);
      v_linha := v_linha - 'id';
      select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(v_linha) k;
      execute format('insert into public.variacoes (%s) select %s from jsonb_populate_record(null::public.variacoes, $1)',
                     v_cols, v_cols) using v_linha;

      insert into public.kit_variacao_skus (org_id, kit_id, codigo, tamanho, cores, rotulo_cor)
      values (p_org, p_kit, v_s->>'codigo', v_s->>'tamanho',
              array(select jsonb_array_elements_text(v_s->'cores')), v_s->>'rotulo_cor')
      returning id into v_sku;
      insert into public.kit_variacao_componentes (kit_sku_id, org_id, codigo, quantidade)
      select v_sku, p_org, c->>'codigo', (c->>'quantidade')::integer from jsonb_array_elements(v_s->'componentes') c;
    end loop;

    -- Marca inicial: mesmo laço de `kit_variacao_criar` (SKU novo = 0; peça sem marca exige local == ML).
    for v_b in
      select x.codigo, max(x.ml) as ml from (
        select e->>'codigo' as codigo, (e->>'ml')::integer as ml from jsonb_array_elements(p_baseline) e
        where e->>'codigo' = any(v_comp)
        union all
        select s->>'codigo', 0 from jsonb_array_elements(p_novos) s
      ) x group by x.codigo order by x.codigo
    loop
      select v.id into v_id from public.variacoes v join public.familias f on f.id = v.familia_id
      where v.org_id = p_org and v.codigo = v_b.codigo order by f.criado_em desc, f.id desc limit 1;
      if v_id is null then
        raise exception '%', v_b.codigo using errcode = 'KX007';
      end if;
      select estoque into v_estoque from public.variacoes where id = v_id for update;
      -- Só a marca de peça participante é mantida pela saga. A de quem saiu de todo kit ficou parada enquanto o push
      -- comum levava entradas ao ML: refaz com local == ML, como peça sem marca.
      continue when v_b.codigo = any(v_viva)
        and exists (select 1 from public.kit_marca_ml where org_id = p_org and codigo = v_b.codigo);
      if v_estoque is distinct from v_b.ml then
        raise exception '%', v_b.codigo || ': local ' || v_estoque || ', ML ' || v_b.ml using errcode = 'KX006';
      end if;
      insert into public.kit_marca_ml (org_id, codigo, ordem)
      select p_org, v_b.codigo, coalesce(max(m.ordem), 0) from public.estoque_movimentos m
      where m.org_id = p_org and m.codigo = v_b.codigo
      on conflict (org_id, codigo) do update
        set ordem = greatest(public.kit_marca_ml.ordem, excluded.ordem), atualizado_em = now();
    end loop;

    -- "Vender só em kit": peça nova vai a Guardado antes da transferência (a soma de versões já inclui a mudança).
    -- `kit_reposicao_reivindicar` liga a reposição; aqui ela fica como o operador deixou.
    if v_kit.so_em_kit then
      perform public.kit_reposicao_reivindicar(p_org, p_kit);
      update public.kits_variacao set reposicao_auto = v_kit.reposicao_auto where id = p_kit;
    end if;

    v_t := public.kit_criar_transferencia(p_org, p_kit, 'montar',
      (select jsonb_agg(x) from (
         select jsonb_build_object('codigo', s->>'codigo', 'quantidade', (s->>'quantidade')::integer) as x
         from jsonb_array_elements(p_novos) s
         union all
         select jsonb_build_object('codigo', e->>'codigo', 'quantidade', (e->>'quantidade')::integer)
         from jsonb_array_elements(p_existentes) e) q),
      p_alvos || coalesce((select jsonb_agg(jsonb_build_object('codigo', s->>'codigo', 'criar', true))
                           from jsonb_array_elements(p_novos) s), '[]'::jsonb));
    if not coalesce((v_t->>'ok')::boolean, false) then
      raise exception '%', coalesce(v_t->>'motivo', 'transferencia') || coalesce(':' || (v_t->>'codigo'), '')
        using errcode = 'KX008';
    end if;
    update public.kit_transferencias set chave_cadastro = p_chave, pedido_hash = p_hash where id = (v_t->>'id')::uuid;
    -- SKU novo: o fim da saga (`fecharCriacao`) devolve o kit a publicado, ou erro se o CREATE travar.
    update public.kits_variacao set versao = versao + 1,
      status = case when jsonb_array_length(p_novos) > 0 then 'publicando' else status end
    where id = p_kit;
  exception
    when sqlstate 'KX006' then
      return jsonb_build_object('ok', false, 'motivo', 'baseline_divergente', 'codigo', sqlerrm);
    when sqlstate 'KX007' then
      return jsonb_build_object('ok', false, 'motivo', 'sku_nao_encontrado', 'codigo', sqlerrm);
    when sqlstate 'KX008' then
      return jsonb_build_object('ok', false, 'motivo', split_part(sqlerrm, ':', 1), 'codigo', nullif(split_part(sqlerrm, ':', 2), ''));
    when unique_violation then
      return jsonb_build_object('ok', false, 'motivo', 'combinacao_existente');
  end;

  return jsonb_build_object('ok', true, 'kit_id', p_kit, 'transferencia_id', v_t->>'id',
    'versao', (select versao from public.kits_variacao where id = p_kit));
end $function$;
