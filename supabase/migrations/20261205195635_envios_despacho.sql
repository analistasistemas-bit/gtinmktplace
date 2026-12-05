-- ADR-0217 — Envios: prazo de despacho, punição por atraso e reputação.
-- Escrita só pela edge `envios-despacho` (service role); leitura por membro da org (RLS por current_org_id()).

-- 1. Um registro por envio (shipment) do ML ------------------------------------------------------------------------
create table if not exists public.envios_despacho (
  org_id        uuid not null references public.organizations(id) on delete cascade,
  shipping_id   bigint not null,
  logistica     text,
  prazo         timestamptz,          -- expected_date do /sla (provisório enquanto buffered)
  sla_status    text,                 -- on_time | delayed | … (sinal oficial do ML)
  entregue_em   timestamptz,          -- dropped_off/picked_up do /history
  punido_em     timestamptz,          -- quando o ML marcou o atraso (/delays)
  detectada_em  timestamptz,          -- quando o PubliAI viu o delayed pela 1ª vez
  historico     boolean not null default false, -- punição anterior à ativação: sem Telegram, sem badge
  notificado_em timestamptz,
  cancelado     boolean not null default false,
  final         boolean not null default false, -- sai da varredura
  verificado_em timestamptz not null default now(),
  primary key (org_id, shipping_id)
);
create index if not exists envios_despacho_punidas_idx
  on public.envios_despacho (org_id, detectada_em) where sla_status = 'delayed';

-- 2. Estado por org: agenda, reputação, ativação --------------------------------------------------------------------
create table if not exists public.envios_conta (
  org_id          uuid primary key references public.organizations(id) on delete cascade,
  agenda_tipo     text,
  agenda          jsonb,         -- última agenda lida (por dia da semana: work, cutoff, limite)
  agenda_semana   jsonb,         -- agenda avisada (segunda ou último alerta de mudança)
  reputacao       jsonb,         -- seller_reputation.metrics + level_id
  reputacao_nivel text,
  ativado_em      timestamptz not null default now(),
  sincronizado_em timestamptz,
  erro            text
);

-- 3. Última vez que cada usuário abriu a aba Envios (badge por usuário) ------------------------------------------
create table if not exists public.envios_visto (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  org_id   uuid not null references public.organizations(id) on delete cascade,
  visto_em timestamptz not null default now()
);

alter table public.envios_despacho enable row level security;
alter table public.envios_conta enable row level security;
alter table public.envios_visto enable row level security;
create policy "envios_despacho: select org" on public.envios_despacho
  for select to authenticated using (org_id = (select public.current_org_id()));
create policy "envios_conta: select org" on public.envios_conta
  for select to authenticated using (org_id = (select public.current_org_id()));
create policy "envios_visto: select próprio" on public.envios_visto
  for select to authenticated using (user_id = (select auth.uid()));

-- 4. Leitura da aba: 1 linha por venda (mesma contagem do painel do ML) --------------------------------------------
create or replace function public.envios_listar(p_desde timestamptz)
returns table (
  order_id bigint, pack_id bigint, date_created timestamptz, venda_status text,
  shipping_id bigint, shipping_status text, shipping_substatus text, logistica text,
  prazo timestamptz, sla_status text, entregue_em timestamptz, punido_em timestamptz,
  detectada_em timestamptz, historico boolean, cancelado boolean, titulo text
)
language sql stable security invoker set search_path = public as $$
  select v.order_id, v.pack_id, v.date_created, v.status,
         v.shipping_id, v.shipping_status, v.shipping_substatus, v.shipping_logistic,
         e.prazo, e.sla_status, e.entregue_em, e.punido_em,
         e.detectada_em, coalesce(e.historico, false), coalesce(e.cancelado, false),
         (select i.titulo from public.ml_vendas_itens i where i.venda_id = v.id order by i.id limit 1)
    from public.ml_vendas v
    left join public.envios_despacho e on e.org_id = v.org_id and e.shipping_id = v.shipping_id
   where v.org_id = (select public.current_org_id())
     and v.shipping_id is not null
     and v.shipping_logistic in ('xd_drop_off', 'drop_off')
     and v.date_created >= p_desde
   order by v.date_created desc
$$;

-- 5. Badge: punições (por venda) detectadas depois da última visita do usuário -----------------------------------
create or replace function public.envios_badge()
returns integer
language sql stable security invoker set search_path = public as $$
  select count(distinct v.order_id)::int
    from public.envios_despacho e
    join public.ml_vendas v on v.org_id = e.org_id and v.shipping_id = e.shipping_id
   where e.org_id = (select public.current_org_id())
     and e.sla_status = 'delayed' and not e.historico
     and e.detectada_em > coalesce(
       (select ev.visto_em from public.envios_visto ev where ev.user_id = (select auth.uid())), '-infinity'::timestamptz)
$$;

-- 6. Abrir a aba: devolve a visita anterior (para destacar as novas) e grava agora -------------------------------
create or replace function public.envios_marcar_visto()
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.current_org_id();
  v_antes timestamptz;
begin
  if v_uid is null or v_org is null then raise exception 'sem sessão'; end if;
  select visto_em into v_antes from public.envios_visto where user_id = v_uid;
  insert into public.envios_visto (user_id, org_id, visto_em) values (v_uid, v_org, now())
    on conflict (user_id) do update set org_id = excluded.org_id, visto_em = excluded.visto_em;
  return v_antes;
end $$;

-- 7. Candidatos da varredura (service role): sem linha ou ainda não finais, 60 dias --------------------------------
create or replace function public.envios_candidatos(p_org uuid, p_limite int)
returns table (
  shipping_id bigint, shipping_status text, shipping_substatus text, logistica text, tem_linha boolean,
  prazo timestamptz, sla_status text, entregue_em timestamptz, punido_em timestamptz, detectada_em timestamptz
)
language sql stable security definer set search_path = public as $$
  with s as (
    select distinct on (v.shipping_id) v.shipping_id, v.shipping_status, v.shipping_substatus,
           v.shipping_logistic, v.date_created
      from public.ml_vendas v
     where v.org_id = p_org and v.shipping_id is not null
       and v.shipping_logistic in ('xd_drop_off', 'drop_off')
       and v.date_created >= now() - interval '60 days'
     order by v.shipping_id, v.date_created desc
  )
  select s.shipping_id, s.shipping_status, s.shipping_substatus, s.shipping_logistic, e.shipping_id is not null,
         e.prazo, e.sla_status, e.entregue_em, e.punido_em, e.detectada_em
    from s
    left join public.envios_despacho e on e.org_id = p_org and e.shipping_id = s.shipping_id
   where e.shipping_id is null or not e.final
   -- Já acompanhados antes (relê o prazo e pega a punição tardia); depois os novos, do mais recente
   -- ao mais antigo (a carga histórica anda em lotes sem atrasar as vendas de hoje).
   order by (e.shipping_id is null), e.verificado_em nulls last, s.date_created desc
   limit p_limite
$$;

revoke execute on function public.envios_candidatos(uuid, int) from public, anon, authenticated;
revoke execute on function public.envios_marcar_visto() from public, anon;
grant execute on function public.envios_marcar_visto() to authenticated;
grant execute on function public.envios_listar(timestamptz) to authenticated;
grant execute on function public.envios_badge() to authenticated;

-- 8. Categoria 'envios' (não é só-admin; vale para grupo) + assinatura para todo profile ativo ------------------
-- Lista vigente (20261116231928_reposicao) + 'envios'. Sincronia manual com os dois categorias.ts.
alter table public.notificacoes drop constraint notificacoes_categoria_check;
alter table public.notificacoes add constraint notificacoes_categoria_check
  check (categoria in ('vendas','perguntas','pos_venda','financeiro','moderacao','mensagens','integracao','pulse','estoque','vendas_gerencial','resumo_diario','imagem_ia','reposicao','envios'));

alter table public.profiles drop constraint if exists profiles_telegram_categorias_validas;
alter table public.profiles add constraint profiles_telegram_categorias_validas
  check (telegram_categorias <@ array['vendas','perguntas','pos_venda','financeiro','moderacao','mensagens','integracao','pulse','estoque','vendas_gerencial','resumo_diario','fechamento_mensal','reposicao','envios']::text[]);

update public.profiles set telegram_categorias = array_append(coalesce(telegram_categorias, '{}'), 'envios')
 where is_active and not ('envios' = any(coalesce(telegram_categorias, '{}')));
