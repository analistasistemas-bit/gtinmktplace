-- ADR-0226: desde quando a família está em 'publicando'. Base da varredura de famílias presas
-- (edge varrer-familias-presas). Trigger cobre todo fluxo que põe a família em 'publicando' sem mexer nos workers.

-- Falha rápido em vez de enfileirar atrás de (e bloquear) as escritas em familias.
set local lock_timeout = '5s';

alter table public.familias add column if not exists publicando_desde timestamptz;

create or replace function public.familias_marca_publicando_desde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'publicando' and (tg_op = 'INSERT' or old.status is distinct from 'publicando') then
    new.publicando_desde := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_familias_publicando_desde on public.familias;
create trigger trg_familias_publicando_desde
  before insert or update of status on public.familias
  for each row execute function public.familias_marca_publicando_desde();

-- As que já estão em 'publicando' começam a contar agora (só serão avaliadas daqui a 30 min).
update public.familias set publicando_desde = now() where status = 'publicando' and publicando_desde is null;
-- ponytail: sem índice; a varredura filtra ~1,2 mil linhas a cada 10 min. Índice parcial em status='publicando' se a tabela crescer muito.
