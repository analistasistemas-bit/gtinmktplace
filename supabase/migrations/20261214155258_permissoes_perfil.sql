-- ADR-0222: permissões granulares por usuário, fora de admin. Primeira: `criar_kits`.
-- Escrita só pela edge `usuarios` (service_role): o grant de UPDATE/INSERT em profiles já foi
-- revogado de authenticated/anon (ADR-0090, 20260725140339) — o usuário não se autoconcede.
alter table public.profiles add column if not exists permissoes text[] not null default '{}';

alter table public.profiles drop constraint if exists profiles_permissoes_check;
alter table public.profiles add constraint profiles_permissoes_check
  check (permissoes <@ array['criar_kits']::text[]);

comment on column public.profiles.permissoes is
  'ADR-0222: permissões granulares além de is_admin (hoje só criar_kits). Escrita só via edge usuarios.';
