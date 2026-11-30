-- ADR-0210, Emenda 7: permissão `vendas` nas chaves de agente e isolamento por loja na RPC de custo.
--
-- 1. Check: passa a aceitar `vendas`. Default (`{margens,catalogo}`) intocado e nenhum `update`:
--    nenhuma chave existente ganha `vendas`. Um único `alter table` (drop + add) troca o check que
--    já existe; o padrão `exception when duplicate_object` da migration anterior não o trocaria.
alter table public.agente_conexoes
  drop constraint if exists agente_conexoes_permissoes_check,
  add constraint agente_conexoes_permissoes_check
    check (permissoes <@ '{margens,catalogo,vendas}'::text[] and cardinality(permissoes) >= 1);

-- 2. `platform_org_cost_catalog`: cópia exata de 20260908022934_platform_org_cost_catalog_distinct.sql
--    com duas mudanças: o join de `familias` também exige `f.org_id = p_org` (antes só pelo id) e o CTE
--    `sold` exige `i.org_id = p_org` (item de outra loja ligado por `venda_id` não puxa custo).
--    Medido em 2026-11-29: 0 variações apontam para família de outra loja e 0 de 11.399 itens estão em
--    venda de outra loja, então nenhum resultado muda.
--    `create or replace` preserva owner e grants (a versão vigente também não os reaplica).

create or replace function public.platform_org_cost_catalog(p_org uuid, p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with sold as materialized (
    select i.ml_item_id, i.variation_id, i.ean, i.codigo
    from public.ml_vendas_itens i
    join public.ml_vendas s on s.id = i.venda_id
    where s.org_id = p_org
      and i.org_id = p_org
      and s.date_closed >= p_since
  ),
  candidatos as (
    select
      v.id,
      v.org_id,
      v.custo,
      v.peso_gramas,
      v.ml_variation_id,
      v.gtin,
      v.codigo,
      v.atualizado_em,
      f.ml_item_id,
      f.origem::text as origem
    from public.variacoes v
    join public.familias f on f.id = v.familia_id and f.org_id = p_org
    where v.org_id = p_org
      and (
        v.ml_variation_id in (select s.variation_id::text from sold s where s.variation_id is not null)
        or f.ml_item_id in (select s.ml_item_id from sold s where s.ml_item_id is not null)
        -- GTIN e codigo comparados SEM zeros a esquerda: e a normalizacao (`normGtin`) que
        -- `montarMapasCusto`/`resolverProduto` aplicam nas duas pontas.
        or regexp_replace(coalesce(v.gtin, ''), '^0+', '')
             in (select regexp_replace(s.ean, '^0+', '') from sold s where s.ean is not null and s.ean <> '')
        or regexp_replace(coalesce(v.codigo, ''), '^0+', '')
             in (select regexp_replace(s.codigo, '^0+', '') from sold s where s.codigo is not null and s.codigo <> '')
      )
  ),
  -- Quatro espacos de chave, um por mapa de `montarMapasCusto`. So entram linhas com custo > 0: e
  -- exatamente o filtro que o TypeScript aplica antes de disputar a chave (ver nota acima) -- sem
  -- ele, uma linha com custo <= 0 podia vencer aqui e apagar do payload a linha com custo > 0 que o
  -- TypeScript teria usado.
  chaves as (
    select 'variacao'::text as kind, c.ml_variation_id as key, c.id as row_id, c.atualizado_em
    from candidatos c
    where c.ml_variation_id is not null and c.custo is not null and c.custo > 0
    union all
    select 'item', c.ml_item_id, c.id, c.atualizado_em
    from candidatos c
    where c.ml_item_id is not null and c.custo is not null and c.custo > 0
    union all
    select 'gtin', regexp_replace(c.gtin, '^0+', ''), c.id, c.atualizado_em
    from candidatos c
    where c.gtin is not null and c.gtin <> '' and c.custo is not null and c.custo > 0
    union all
    select 'codigo', regexp_replace(c.codigo, '^0+', ''), c.id, c.atualizado_em
    from candidatos c
    where c.codigo is not null and c.codigo <> '' and c.custo is not null and c.custo > 0
  ),
  vencedores as (
    select distinct on (kind, key) row_id
    from chaves
    order by kind, key, atualizado_em desc nulls last, row_id asc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'org_id', c.org_id,
        'custo', c.custo,
        'peso_gramas', c.peso_gramas,
        'ml_variation_id', c.ml_variation_id,
        'gtin', c.gtin,
        'codigo', c.codigo,
        'atualizado_em', c.atualizado_em,
        'ml_item_id', c.ml_item_id,
        'origem', c.origem
      )
      order by c.id
    ),
    '[]'::jsonb
  )
  from candidatos c
  where c.id in (select row_id from vencedores)
$$;

comment on function public.platform_org_cost_catalog(uuid, timestamptz) is
  'ADR-0158 §5: variacoes (+ familias.ml_item_id/origem) da organizacao que casam com itens vendidos desde p_since, uma linha por chave vencedora (DISTINCT ON kind/key, perf FASE 2.3). Somente service_role.';
