-- ADR-0218 F3: views salvas da tela Publicados — pessoais, por usuário dentro da org.
-- RLS: cada usuário só vê e mexe nas próprias views da org ativa. Escrita exige org gravável
-- (sessão de suporte somente-leitura não grava — mesmo padrão de can_write_current_org()).

create table public.publicados_views (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  org_id        uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  nome          text not null check (char_length(btrim(nome)) between 1 and 60),
  -- { v, filtro (sem busca), colunas, ord, tamanho } — leitura tolerante no app (ADR-0218).
  config        jsonb not null check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 16384),
  favorita      boolean not null default false,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Nome único por usuário e org, sem diferenciar maiúsculas/espaços nas pontas.
create unique index publicados_views_nome_uidx on public.publicados_views (user_id, org_id, lower(btrim(nome)));
-- No máximo uma favorita por usuário e org (trocar = desmarcar antes de marcar).
create unique index publicados_views_favorita_uidx on public.publicados_views (user_id, org_id) where favorita;

create trigger publicados_views_set_updated_at before update on public.publicados_views
  for each row execute procedure extensions.moddatetime (atualizado_em);

alter table public.publicados_views enable row level security;

revoke all on public.publicados_views from anon;
grant select, insert, update, delete on public.publicados_views to authenticated;

create policy "publicados_views: select próprio" on public.publicados_views
  for select to authenticated
  using (user_id = (select auth.uid()) and org_id = (select public.current_org_id()));

create policy "publicados_views: insert próprio" on public.publicados_views
  for insert to authenticated
  with check (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
              and (select public.can_write_current_org()));

create policy "publicados_views: update próprio" on public.publicados_views
  for update to authenticated
  using (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
         and (select public.can_write_current_org()))
  with check (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
              and (select public.can_write_current_org()));

create policy "publicados_views: delete próprio" on public.publicados_views
  for delete to authenticated
  using (user_id = (select auth.uid()) and org_id = (select public.current_org_id())
         and (select public.can_write_current_org()));
