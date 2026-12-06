-- ADR-0219 F0: views salvas de qualquer tela (generaliza publicados_views do ADR-0218).
-- Mesmo modelo: pessoais por usuário dentro da org ativa; escrita exige org gravável; grants por coluna
-- (cliente manda só org_id, tela, nome e config; `tela` não muda no UPDATE). Nome e favorita únicos por
-- usuário + org + tela. Passo 1 de 2: copia publicados_views (tela = 'publicados', mesmos ids) e mantém a
-- tabela antiga (rollback do frontend ainda a acha). O passo 2, depois da validação em produção, é um portão:
-- aborta se as duas tabelas divergirem (nada é sincronizado nem perdido em silêncio) e só então apaga a antiga.

create table public.telas_views (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  org_id        uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  -- Identificador da tela no app (ex.: 'publicados', 'vendas-sku'). Sem lista fechada: tela nova não exige migration.
  tela          text not null check (tela ~ '^[a-z0-9-]{1,40}$'),
  -- Sem espaço (inclusive tab/quebra) nas bordas: o cliente manda trim() e corta por ponto de código.
  nome          text not null check (char_length(nome) between 1 and 60 and nome !~ '^[[:space:]]|[[:space:]]$'),
  -- { v, q (estado no formato da URL da tela), exibicao } — leitura tolerante no app (ADR-0218/0219).
  config        jsonb not null check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 16384),
  favorita      boolean not null default false,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create unique index telas_views_nome_uidx on public.telas_views (user_id, org_id, tela, lower(nome));
-- No máximo uma favorita por usuário, org e tela (troca atômica em telas_view_favoritar).
create unique index telas_views_favorita_uidx on public.telas_views (user_id, org_id, tela) where favorita;

create trigger telas_views_set_updated_at before update on public.telas_views
  for each row execute procedure extensions.moddatetime (atualizado_em);

alter table public.telas_views enable row level security;

revoke all on public.telas_views from public, anon, authenticated;
grant select, delete on public.telas_views to authenticated;
grant insert (org_id, tela, nome, config) on public.telas_views to authenticated;
grant update (nome, config, favorita) on public.telas_views to authenticated;

create policy "telas_views: select próprio" on public.telas_views
  for select to authenticated
  using (user_id = (select auth.uid()) and org_id = (select public.current_org_id()));

create policy "telas_views: insert próprio" on public.telas_views
  for insert to authenticated
  with check (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
              and (select public.can_write_current_org()));

create policy "telas_views: update próprio" on public.telas_views
  for update to authenticated
  using (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
         and (select public.can_write_current_org()))
  with check (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
              and (select public.can_write_current_org()));

create policy "telas_views: delete próprio" on public.telas_views
  for delete to authenticated
  using (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
         and (select public.can_write_current_org()));

-- Troca de favorita numa transação só, serializada por usuário + org + tela. p_org = org que a tela exibe:
-- diferente da org ativa → recusa (aba desatualizada). p_id null = nenhuma favorita nesta tela.
create or replace function public.telas_view_favoritar(p_org uuid, p_tela text, p_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_org  uuid := public.current_org_id();
begin
  if v_user is null or v_org is null or p_org is distinct from v_org or not public.can_write_current_org() then
    raise exception 'sem permissão para alterar views desta org' using errcode = '42501';
  end if;
  -- Mesmo formato do CHECK da coluna: tela malformada não vira trava nem "sucesso" com p_id null.
  if p_tela is null or p_tela !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'tela inválida' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('telas_views:' || v_user::text || ':' || v_org::text || ':' || p_tela, 0));
  -- Trava a linha alvo (da mesma tela) antes de desmarcar a favorita atual: um DELETE concorrente espera ou já a levou.
  if p_id is not null then
    perform 1 from public.telas_views
     where id = p_id and user_id = v_user and org_id = v_org and tela = p_tela for update;
    if not found then
      raise exception 'view não encontrada' using errcode = 'P0002';
    end if;
  end if;
  update public.telas_views set favorita = false
   where user_id = v_user and org_id = v_org and tela = p_tela and favorita and id is distinct from p_id;
  if p_id is not null then
    update public.telas_views set favorita = true
     where id = p_id and user_id = v_user and org_id = v_org and tela = p_tela and not favorita;
  end if;
end $$;

revoke all on function public.telas_view_favoritar(uuid, text, uuid) from public, anon;
grant execute on function public.telas_view_favoritar(uuid, text, uuid) to authenticated;

-- Cópia das views do Publicados (mesmos ids, datas e favorita). Roda como dono da migration (sem RLS).
insert into public.telas_views (id, user_id, org_id, tela, nome, config, favorita, criado_em, atualizado_em)
select id, user_id, org_id, 'publicados', nome, config, favorita, criado_em, atualizado_em
  from public.publicados_views;
