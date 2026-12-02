-- ADR-0212: o que a coluna PRECO da planilha significa, por organização.
-- 'liquido' (padrão) = líquido desejado (comportamento atual); 'preco_venda' = preço mínimo de venda.
-- Escrita só pelo admin da plataforma (super-admin, em sessão de suporte) ou pelo servidor. Re-executável.

alter table public.configuracoes add column if not exists piso_planilha text not null default 'liquido';

alter table public.configuracoes
  drop constraint if exists configuracoes_piso_planilha_check;
alter table public.configuracoes
  add constraint configuracoes_piso_planilha_check
    check (piso_planilha in ('liquido', 'preco_venda'));

comment on column public.configuracoes.piso_planilha is
  'ADR-0212: significado da coluna PRECO da planilha. liquido (padrão) = líquido desejado; preco_venda = preço mínimo de venda. Escrita só por super-admin.';

-- SELECT de configuracoes é por coluna desde 20260822131053.
grant select (piso_planilha) on public.configuracoes to authenticated;

-- Há UPDATE/INSERT concedido à tabela inteira e a RLS deixa o admin da org escrever: só o trigger restringe a coluna
-- (padrão de configuracoes_proteger_ai_model_galeria, 20261109122959).
create or replace function public.configuracoes_proteger_piso_planilha()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if ((tg_op = 'INSERT' and new.piso_planilha <> 'liquido')
      or (tg_op = 'UPDATE' and new.piso_planilha is distinct from old.piso_planilha))
     and (coalesce(auth.role(), 'service_role') <> 'service_role' or current_user in ('authenticated', 'anon'))
     and not public.is_super_admin() then
    raise exception 'piso_planilha só é alterado pelo admin da plataforma' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.configuracoes_proteger_piso_planilha() from public, anon, authenticated;

drop trigger if exists configuracoes_proteger_piso_planilha on public.configuracoes;
create trigger configuracoes_proteger_piso_planilha
  before insert or update on public.configuracoes
  for each row execute function public.configuracoes_proteger_piso_planilha();
