-- ADR-0234: diferença de estoque entre o PubliAI e o Mercado Livre, um caso por anúncio e SKU. O worker `conferir-estoque-ml`
-- grava; a tela Estoque lê só pela RPC. Teste: supabase/tests/estoque_divergencias.sql.

create table public.estoque_divergencias (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  codigo_pai      text not null,
  codigo          text not null,
  item_externo_id text not null,
  saldo_local     integer not null,      -- saldo daqui na última leitura
  saldo_ml        integer not null,
  primeira_rodada timestamptz not null,
  ultima_rodada   timestamptz not null,
  avisada_em      timestamptz,           -- nulo = só a 1ª leitura; ainda não aparece na tela
  resolvida_em    timestamptz,           -- nulo = caso aberto
  resolucao       text check (resolucao in ('igualou', 'fora_de_escopo')),
  constraint estoque_divergencias_resolucao_coerente check ((resolvida_em is null) = (resolucao is null))
);

create unique index estoque_divergencias_aberta_uniq
  on public.estoque_divergencias (org_id, item_externo_id, codigo) where resolvida_em is null;
-- Trava da `reconciliar-estoque`: casos abertos por produto.
create index estoque_divergencias_org_pai_idx
  on public.estoque_divergencias (org_id, codigo_pai) where resolvida_em is null;

alter table public.estoque_divergencias enable row level security;
create policy "estoque_divergencias: select org" on public.estoque_divergencias
  for select to authenticated using (org_id = (select public.current_org_id()));
-- Sem policy de escrita: só service_role. O revoke cobre também o TRUNCATE, que a RLS não barra.
revoke all on public.estoque_divergencias from anon, authenticated;
grant select on public.estoque_divergencias to authenticated;

-- Casos avisados e abertos, com o saldo de AGORA da variação canônica (mesma âncora de `ajustar_estoque`). Some assim que o
-- saldo iguala, sem esperar a próxima rodada fechar o caso. SKU sem variação local não aparece. `distinct on`, e não um lateral
-- por caso: `variacoes` não tem índice por (org_id, codigo) (medido com 300 casos: 0,09 s contra 2,4 s).
create function public.estoque_divergencias_abertas()
returns table (codigo_pai text, codigo text, item_externo_id text, saldo_local integer, saldo_ml integer, conferida_em timestamptz)
language sql stable security invoker set search_path = '' as $$
  select c.codigo_pai, c.codigo, c.item_externo_id, c.estoque, c.saldo_ml, c.ultima_rodada
    from (
      select distinct on (d.id) d.codigo_pai, d.codigo, d.item_externo_id, v.estoque, d.saldo_ml, d.ultima_rodada
        from public.estoque_divergencias d
        join public.variacoes v on v.org_id = d.org_id and v.codigo = d.codigo
        join public.familias f on f.id = v.familia_id
       where d.org_id = (select public.current_org_id())
         and d.avisada_em is not null and d.resolvida_em is null
       order by d.id, f.criado_em desc, f.id desc
    ) c
   where c.estoque <> c.saldo_ml;
$$;

-- Só a tela chama. service_role sai porque ignora a RLS; o worker e a reconciliação leem a tabela.
revoke all on function public.estoque_divergencias_abertas() from public, anon, service_role;
grant execute on function public.estoque_divergencias_abertas() to authenticated;
