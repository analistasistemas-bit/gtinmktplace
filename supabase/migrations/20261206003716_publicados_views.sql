-- ADR-0218 F3: views salvas da tela Publicados — pessoais, por usuário dentro da org.
-- RLS: cada usuário só vê e mexe nas próprias views da org ativa. Escrita exige org gravável
-- (sessão de suporte somente-leitura não grava — mesmo padrão de can_write_current_org()).
-- Grants por coluna: id, user_id e datas são do banco; o cliente manda só org_id (conferido pela RLS
-- contra a org ativa, para uma aba desatualizada não gravar em outra org), nome e config.

create table public.publicados_views (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  org_id        uuid not null default public.current_org_id() references public.organizations(id) on delete cascade,
  -- Sem espaço (inclusive tab/quebra) nas bordas: o cliente manda trim() e corta por ponto de código.
  nome          text not null check (char_length(nome) between 1 and 60 and nome !~ '^[[:space:]]|[[:space:]]$'),
  -- { v, q (estado no formato da URL), exibicao } — leitura tolerante no app (ADR-0218).
  config        jsonb not null check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 16384),
  favorita      boolean not null default false,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Nome único por usuário e org, sem diferenciar maiúsculas.
create unique index publicados_views_nome_uidx on public.publicados_views (user_id, org_id, lower(nome));
-- No máximo uma favorita por usuário e org (troca atômica em publicados_view_favoritar).
create unique index publicados_views_favorita_uidx on public.publicados_views (user_id, org_id) where favorita;

create trigger publicados_views_set_updated_at before update on public.publicados_views
  for each row execute procedure extensions.moddatetime (atualizado_em);

alter table public.publicados_views enable row level security;

revoke all on public.publicados_views from public, anon, authenticated;
grant select, delete on public.publicados_views to authenticated;
grant insert (org_id, nome, config) on public.publicados_views to authenticated;
grant update (nome, config, favorita) on public.publicados_views to authenticated;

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

-- Troca de favorita numa transação só, serializada por usuário + org. p_org = org que a tela exibe:
-- diferente da org ativa → recusa (aba desatualizada). p_id null = nenhuma favorita.
create or replace function public.publicados_view_favoritar(p_org uuid, p_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_org  uuid := public.current_org_id();
begin
  if v_user is null or v_org is null or p_org is distinct from v_org or not public.can_write_current_org() then
    raise exception 'sem permissão para alterar views desta org' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('publicados_views:' || v_user::text || ':' || v_org::text, 0));
  -- Trava a linha alvo antes de desmarcar a favorita atual: um DELETE concorrente espera ou já a levou.
  if p_id is not null then
    perform 1 from public.publicados_views
     where id = p_id and user_id = v_user and org_id = v_org for update;
    if not found then
      raise exception 'view não encontrada' using errcode = 'P0002';
    end if;
  end if;
  update public.publicados_views set favorita = false
   where user_id = v_user and org_id = v_org and favorita and id is distinct from p_id;
  if p_id is not null then
    update public.publicados_views set favorita = true
     where id = p_id and user_id = v_user and org_id = v_org and not favorita;
  end if;
end $$;

revoke all on function public.publicados_view_favoritar(uuid, uuid) from public, anon;
grant execute on function public.publicados_view_favoritar(uuid, uuid) to authenticated;
