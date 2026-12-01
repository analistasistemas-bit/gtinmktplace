-- ADR-0196, emenda 2026-11-30 — par de catálogo no reajuste. A linha do anúncio de catálogo relacionado (linha-par,
-- `par_de` = MLB do normal) não tem cadastro próprio: o produto é o do normal, só é reivindicada depois que o normal
-- terminou aplicado, herda a inclusão do normal executável e fica fora da conclusão do atacado da família.
-- Corpos copiados de 20261107021935_reajuste_atacado_familia.sql; só as linhas marcadas mudam.

alter table public.operacoes_massa_itens add column par_de text;
comment on column public.operacoes_massa_itens.par_de is 'Reajuste: MLB do anúncio normal quando esta linha é o anúncio de catálogo relacionado (ADR-0196, emenda 2026-11-30).';

-- Inclusão confirmada de uma linha do rascunho. Linha-par (`par_de`) cujo normal é executável (tem passos; o status
-- não entra porque a fase 2 do confirmar já o tirou de `rascunho`) acompanha a inclusão do normal; normal já no preço
-- (`ja_estava`) deixa a própria; normal fora do lote (sem passos, outro status) recusa a linha-par.
create function public.reajuste_incluido(p_org uuid, p_operacao uuid, p_confirmacoes jsonb, p_ml_item text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with linha as (
    select i.ml_item_id, i.incluido, i.par_de from public.operacoes_massa_itens i
    where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = p_ml_item
  ), normal_fora as (
    select 1 from public.operacoes_massa_itens n, linha l
    where n.org_id = p_org and n.operacao_id = p_operacao and n.ml_item_id = l.par_de
      and n.passos is null and n.status <> 'ja_estava'
  ), normal as (
    select n.ml_item_id, n.incluido from public.operacoes_massa_itens n, linha l
    where n.org_id = p_org and n.operacao_id = p_operacao and n.ml_item_id = l.par_de
      and n.passos is not null
  ), dono as (
    select coalesce((select ml_item_id from normal), (select ml_item_id from linha)) as ml,
           coalesce((select incluido from normal), (select incluido from linha)) as incluido
  )
  select not exists (select 1 from normal_fora)
     and coalesce((select (c->>'incluir')::boolean from jsonb_array_elements(coalesce(p_confirmacoes, '[]'::jsonb)) c, dono d
                   where c->>'ml_item_id' = d.ml limit 1), (select incluido from dono), false);
$$;
revoke execute on function public.reajuste_incluido(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.reajuste_incluido(uuid, uuid, jsonb, text) to service_role;

CREATE OR REPLACE FUNCTION public.reajuste_reivindicar(p_org uuid, p_operacao uuid, p_ml_item text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_pai text;
  v_it public.operacoes_massa_itens%rowtype;
  v_origem uuid;
  v_motivo text;
  v_e jsonb;
  v_etapa text;
  v_token uuid;
  v_dona uuid;
  v_par_de text;
  v_normal text;
begin
  -- Leitura sem lock (a ordem é produto → MLB → item). Retomada (etapa preenchida): o ML já pode ter o preço
  -- novo, então o produto é o codigo_pai gravado no item — o vínculo pode ter sido removido depois (Remover).
  -- Linha-par (ADR-0196, emenda 2026-11-30): sem cadastro próprio, o produto é o do anúncio normal (`par_de`).
  select i.codigo_pai, i.etapa, i.par_de into v_pai, v_etapa, v_par_de from public.operacoes_massa_itens i
  where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = p_ml_item;
  if v_etapa is null or v_pai is null then
    v_pai := public.reajuste_codigo_pai(p_org, coalesce(v_par_de, p_ml_item));
  end if;
  if v_pai is not null then
    perform public.reajuste_trava_produto(p_org, v_pai);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rm:' || p_org || ':' || p_ml_item, 0));

  select * into v_it from public.operacoes_massa_itens i
  where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = p_ml_item
  for update;
  if not found or not (
       v_it.status = 'pendente'
    or (v_it.status = 'conferindo' and v_it.proxima_conferencia <= now())
    or (v_it.status = 'enviando' and v_it.lease_ate < now())) then
    return 'ocupado';
  end if;

  -- Linha-par só depois do normal da mesma operação: em voo → espera 1 min; terminou sem aplicar (ou não está na
  -- operação) → bloqueada. Só antes da escrita: retomada (etapa preenchida) segue.
  if v_it.etapa is null and v_it.par_de is not null then
    select n.status into v_normal from public.operacoes_massa_itens n
    where n.org_id = p_org and n.operacao_id = p_operacao and n.ml_item_id = v_it.par_de;
    if v_normal in ('pendente','enviando','conferindo') then
      update public.operacoes_massa_itens i
      set status = 'conferindo', proxima_conferencia = now() + interval '1 minute',
          mensagem = 'Aguardando o anúncio normal do par', atualizado_em = now()
      where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = p_ml_item;
      return 'ocupado';
    end if;
    if v_normal is null or v_normal not in ('aplicado','ja_estava') then
      update public.operacoes_massa_itens i
      set status = 'bloqueado', mensagem = 'Par de catálogo: o anúncio normal não foi alterado', atualizado_em = now()
      where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = p_ml_item;
      return 'Par de catálogo: o anúncio normal não foi alterado';
    end if;
  end if;

  if v_it.etapa is not null then
    -- A etapa apareceu entre a leitura e o lock: o lock foi tirado com o produto resolvido; tenta de novo.
    if v_it.codigo_pai is not null and v_it.codigo_pai is distinct from v_pai then return 'ocupado'; end if;
  elsif v_pai is null then
    v_motivo := 'Anúncio não encontrado nesta organização';
  else
    -- Recusas só antes da escrita: retomada (etapa preenchida) segue, a escrita já aconteceu.
    v_dona := public.reajuste_atacado_dona(p_org, v_pai);
    if v_dona is not null and v_dona <> p_operacao then
      v_motivo := 'Família com atacado em edição — tente depois';
    elsif exists (select 1 from public.familias f
               where f.org_id = p_org and f.codigo_pai = v_pai and f.status = 'publicando') then
      v_motivo := 'Família em publicação/atualização — tente depois';
    elsif exists (select 1 from public.anuncios_externos a
                  where a.org_id = p_org and a.canal = 'mercado_livre' and a.codigo_pai = v_pai
                    and a.migracao_pxv_status in ('solicitada','em_andamento')) then
      v_motivo := 'Migração para preço por variação em curso';
    elsif exists (select 1 from public.operacoes_massa_itens i
                  join public.operacoes_massa o on o.id = i.operacao_id and o.org_id = p_org
                  where i.org_id = p_org and i.ml_item_id = p_ml_item and o.acao in ('aderir','sair','alterar_preco')
                    and (i.status in ('pendente','enviando','saida_solicitada')
                         or (i.status = 'aplicado' and i.atualizado_em > now() - interval '2 minutes')
                         or (i.etapa = 'escrita_pedida' and i.atualizado_em > now() - interval '30 minutes'))) then
      v_motivo := 'Anúncio em operação de promoção em andamento';
    else
      select o.origem_id into v_origem from public.operacoes_massa o where o.org_id = p_org and o.id = p_operacao;
      if v_origem is not null then
        -- Reverter: o banco de cada cor tem de ser o que a origem gravou.
        for v_e in select * from jsonb_array_elements(coalesce(v_it.estado_anterior, '[]'::jsonb)) loop
          if not exists (
            select 1 from public.variacoes v
            where v.org_id = p_org and v.id = (v_e->>'variacao_id')::uuid
              and v.preco_publicacao is not distinct from (v_e->'esperado'->>'preco_publicacao')::numeric
              and v.preco_editado_pelo_operador is not distinct from (v_e->'esperado'->>'preco_editado_pelo_operador')::boolean) then
            v_motivo := 'Não revertível: o preço mudou depois do reajuste';
            exit;
          end if;
        end loop;
      end if;
    end if;
  end if;

  if v_motivo is not null then
    update public.operacoes_massa_itens i
    set status = case when v_motivo like 'Não revertível%' then 'mudou' else 'bloqueado' end,
        mensagem = v_motivo, atualizado_em = now()
    where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = p_ml_item;
    return v_motivo;
  end if;

  v_token := gen_random_uuid();
  update public.operacoes_massa_itens i
  set status = 'enviando', codigo_pai = coalesce(v_pai, i.codigo_pai), lease_token = v_token,
      lease_ate = now() + interval '2 minutes', atualizado_em = now()
  where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = p_ml_item;
  return 'ok:' || v_token;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reajuste_confirmar(p_org uuid, p_operacao uuid, p_confirmacoes jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_op public.operacoes_massa%rowtype;
  v_it record;
  v_c jsonb;
  v_incl boolean;
  v_risco boolean;
  v_sem boolean;
  v_pai text;
  v_algum boolean := false;
  v_familia text;
  v_edicao uuid;
  v_ml text;
begin
  select * into v_op from public.operacoes_massa o
  where o.org_id = p_org and o.id = p_operacao and o.acao = 'reajustar'
  for update;
  if not found then return 'nenhum'; end if;
  if v_op.status = 'executando' then return 'ja_confirmada'; end if;
  if v_op.status <> 'rascunho' then return 'nenhum'; end if;
  if v_op.expira_em < now() then return 'expirado'; end if;

  -- Fase 1: só leitura.
  for v_it in select i.ml_item_id, i.avaliacao, i.passos from public.operacoes_massa_itens i
              where i.org_id = p_org and i.operacao_id = p_operacao and i.status = 'rascunho'
              order by i.ml_item_id loop
    v_c := (select e from jsonb_array_elements(coalesce(p_confirmacoes, '[]'::jsonb)) e
            where e->>'ml_item_id' = v_it.ml_item_id limit 1);
    v_incl := public.reajuste_incluido(p_org, p_operacao, p_confirmacoes, v_it.ml_item_id);
    if v_incl then
      if v_it.passos is null then return 'expirado'; end if;
      if coalesce((v_it.avaliacao->>'tem_vermelho')::boolean, false) and not coalesce((v_c->>'risco')::boolean, false)
         or coalesce((v_it.avaliacao->>'tem_sem_dado')::boolean, false) and not coalesce((v_c->>'sem_dado')::boolean, false) then
        return 'confirmacao_faltando:' || v_it.ml_item_id;
      end if;
      v_algum := true;
    end if;
  end loop;
  if not v_algum then return 'nenhum'; end if;

  -- A edição do atacado vale para a família inteira: ou todos os MLBs dela, ou nada.
  select e->>'familia_id' into v_familia
  from jsonb_array_elements(coalesce(v_op.atacado_familias, '[]'::jsonb)) e
  join public.familias f on f.org_id = p_org and f.id = (e->>'familia_id')::uuid
  join public.operacoes_massa_itens i on i.org_id = p_org and i.operacao_id = p_operacao
   and i.codigo_pai = f.codigo_pai and i.status = 'rascunho' and i.par_de is null
  where not public.reajuste_incluido(p_org, p_operacao, p_confirmacoes, i.ml_item_id)
  order by 1 limit 1;
  if v_familia is not null then return 'familia_parcial:' || v_familia; end if;

  -- Reserva: produto a produto, em ordem. O índice de reserva só enxerga o mesmo MLB; a edição de atacado vale para o
  -- produto inteiro, inclusive para MLB já encerrado na operação dona.
  for v_it in select x.pai, min(x.ml_item_id) as ml_item_id
              from (select coalesce(i.codigo_pai, public.reajuste_codigo_pai(p_org, i.ml_item_id)) as pai, i.ml_item_id
                    from public.operacoes_massa_itens i
                    where i.org_id = p_org and i.operacao_id = p_operacao and i.status = 'rascunho'
                      and public.reajuste_incluido(p_org, p_operacao, p_confirmacoes, i.ml_item_id)) x
              where x.pai is not null
              group by x.pai order by x.pai loop
    perform public.reajuste_trava_produto(p_org, v_it.pai);
    if public.reajuste_atacado_dona(p_org, v_it.pai) is not null then
      return 'ocupado:' || v_it.ml_item_id;
    end if;
    v_edicao := null;
    select f.id into v_edicao from jsonb_array_elements(coalesce(v_op.atacado_familias, '[]'::jsonb)) e
    join public.familias f on f.org_id = p_org and f.id = (e->>'familia_id')::uuid
    where f.codigo_pai = v_it.pai;
    if v_edicao is not null then
      v_ml := public.reajuste_ativo_produto(p_org, v_it.pai);
      if v_ml is not null then return 'ocupado:' || v_ml; end if;
      -- Anúncio publicado depois do preview ficaria com as faixas velhas e a família, com o % novo. O Reverter desfaz só o que
      -- a origem aplicou: gerar de novo não incluiria o anúncio.
      if v_op.origem_id is null and exists (
           select 1 from public.reajuste_mlbs_familia(p_org, v_edicao) m(ml)
           where not exists (select 1 from public.operacoes_massa_itens i
                             where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = m.ml)) then
        return 'expirado';
      end if;
    end if;
  end loop;

  -- Fase 2: escrita.
  for v_it in select i.ml_item_id, i.codigo_pai from public.operacoes_massa_itens i
              where i.org_id = p_org and i.operacao_id = p_operacao and i.status = 'rascunho'
              order by i.ml_item_id loop
    v_c := (select e from jsonb_array_elements(coalesce(p_confirmacoes, '[]'::jsonb)) e
            where e->>'ml_item_id' = v_it.ml_item_id limit 1);
    v_incl := public.reajuste_incluido(p_org, p_operacao, p_confirmacoes, v_it.ml_item_id);
    v_risco := coalesce((v_c->>'risco')::boolean, false);
    v_sem := coalesce((v_c->>'sem_dado')::boolean, false);
    if v_incl then
      -- A reserva nasce aqui: sem codigo_pai o item ficaria invisível a reajuste_ativo_produto.
      v_pai := coalesce(v_it.codigo_pai, public.reajuste_codigo_pai(p_org, v_it.ml_item_id));
      if v_pai is null then
        raise exception using errcode = 'P0001', message = 'sem_produto:' || v_it.ml_item_id;
      end if;
      begin
        update public.operacoes_massa_itens i
        set incluido = true, confirmado_risco = v_risco, confirmado_sem_dado = v_sem,
            codigo_pai = v_pai, status = 'pendente', atualizado_em = now()
        where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = v_it.ml_item_id;
      exception when unique_violation then
        raise exception using errcode = 'P0001', message = 'ocupado:' || v_it.ml_item_id;
      end;
    else
      update public.operacoes_massa_itens i
      set incluido = false, status = 'bloqueado', mensagem = 'Desmarcado no preview', atualizado_em = now()
      where i.org_id = p_org and i.operacao_id = p_operacao and i.ml_item_id = v_it.ml_item_id;
    end if;
  end loop;

  update public.operacoes_massa o set status = 'executando', expira_em = null
  where o.org_id = p_org and o.id = p_operacao;
  return 'ok';
end;
$function$;

create or replace function public.reajuste_atacado_concluir(p_org uuid, p_operacao uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_op public.operacoes_massa%rowtype;
  v_pai text;
  v_e jsonb;
  v_novas jsonb := '[]'::jsonb;
  v_pendentes integer := 0;
  v_motivo text;
  v_anteriores jsonb;
begin
  select * into v_op from public.operacoes_massa o
  where o.org_id = p_org and o.id = p_operacao and o.acao = 'reajustar';
  if not found or v_op.status = 'rascunho' or v_op.atacado_familias is null then
    return jsonb_build_object('pendentes', 0, 'atacado_familias', '[]'::jsonb);
  end if;

  -- Produto antes da linha da operação, como em toda transição.
  for v_pai in select distinct f.codigo_pai
               from jsonb_array_elements(v_op.atacado_familias) e
               join public.familias f on f.org_id = p_org and f.id = (e->>'familia_id')::uuid
               where e->>'status' = 'pendente' order by 1 loop
    perform public.reajuste_trava_produto(p_org, v_pai);
  end loop;
  select * into v_op from public.operacoes_massa o where o.org_id = p_org and o.id = p_operacao for update;

  for v_e in select e from jsonb_array_elements(v_op.atacado_familias) with ordinality x(e, n) order by x.n loop
    if v_e->>'status' = 'pendente' then
      select f.codigo_pai into v_pai from public.familias f where f.org_id = p_org and f.id = (v_e->>'familia_id')::uuid;
      if exists (select 1 from public.operacoes_massa_itens i
                 where i.org_id = p_org and i.operacao_id = p_operacao and i.codigo_pai = v_pai and i.par_de is null
                   and i.status in ('pendente','enviando','conferindo')) then
        v_pendentes := v_pendentes + 1;
      else
        v_motivo := null;
        if not exists (select 1 from public.operacoes_massa_itens i
                       where i.org_id = p_org and i.operacao_id = p_operacao and i.codigo_pai = v_pai and i.par_de is null)
           or exists (select 1 from public.operacoes_massa_itens i
                      where i.org_id = p_org and i.operacao_id = p_operacao and i.codigo_pai = v_pai and i.par_de is null
                        and not (i.status = 'aplicado' and exists (
                          select 1 from jsonb_array_elements(coalesce(i.passos, '[]'::jsonb)) p
                          where p->>'tipo' = 'faixas' and p->>'estado' = 'confirmado'))) then
          v_motivo := 'Nem todos os anúncios da família terminaram com o atacado aplicado';
        elsif exists (select 1 from public.variacoes v
                      join public.familias f on f.id = v.familia_id and f.org_id = p_org and f.codigo_pai = v_pai
                      where v.org_id = p_org and v.atacado is not null) then
          v_motivo := 'Atacado por cor: ajuste na Revisão';
        elsif exists (select 1 from public.familias f
                      where f.org_id = p_org and f.codigo_pai = v_pai and f.atacado is not null
                        and f.atacado is distinct from v_e->'esperado')
           -- Todas NULL com `esperado` não nulo: a Revisão desligou o atacado no meio da operação.
           or (v_e->'esperado' <> 'null'::jsonb and not exists (
                 select 1 from public.familias f
                 where f.org_id = p_org and f.codigo_pai = v_pai and f.atacado = v_e->'esperado')) then
          v_motivo := 'A configuração de atacado da família mudou durante a operação';
        end if;

        if v_motivo is null then
          select jsonb_agg(jsonb_build_object('id', f.id, 'atacado', f.atacado) order by f.id) into v_anteriores
          from public.familias f where f.org_id = p_org and f.codigo_pai = v_pai;
          -- Linha fora de `restaurar` (lote novo) recebe `novo`.
          update public.familias f
          set atacado = nullif(coalesce((select a->'atacado' from jsonb_array_elements(v_e->'restaurar') a where a->>'id' = f.id::text), v_e->'novo'), 'null'::jsonb)
          where f.org_id = p_org and f.codigo_pai = v_pai;
          v_e := v_e || jsonb_build_object('status', 'aplicado', 'anteriores', v_anteriores);
        else
          v_e := v_e || jsonb_build_object('status', 'nao_aplicado', 'motivo', v_motivo);
        end if;
      end if;
    end if;
    v_novas := v_novas || jsonb_build_array(v_e);
  end loop;

  update public.operacoes_massa o set atacado_familias = v_novas where o.org_id = p_org and o.id = p_operacao;
  return jsonb_build_object('pendentes', v_pendentes, 'atacado_familias', v_novas);
end;
$$;
