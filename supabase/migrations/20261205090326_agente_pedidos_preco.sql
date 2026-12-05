-- ADR-0214 — Pedido de preço preparado por agente, aprovado por administrador no app (Task 1: banco).
-- `db push` não roda em transação: cada bloco é re-executável.

-- 1. Permissão `pedir_preco` nas chaves. Default intocado e nenhum `update`: nenhuma chave existente ganha a permissão.
alter table public.agente_conexoes
  drop constraint if exists agente_conexoes_permissoes_check,
  add constraint agente_conexoes_permissoes_check
    check (permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco}'::text[] and cardinality(permissoes) >= 1);

-- 2. O pedido ------------------------------------------------------------------------------------------------------
create table if not exists public.agente_pedidos_preco (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  conexao_id    uuid not null,
  ml_item_id    text not null,
  preco_pedido  numeric(12,2) not null check (preco_pedido > 0),
  foto          jsonb not null,                 -- o que o agente viu (nunca devolvida pelo MCP)
  estado        text not null default 'pendente'
                check (estado in ('pendente','substituido','expirado','cancelado','recusado','desatualizado','aprovado')),
  motivo        text,                           -- pt-BR, mostrado no app
  criado_em     timestamptz not null default now(),
  expira_em     timestamptz not null,
  decidido_por  uuid references auth.users(id) on delete set null,
  decidido_em   timestamptz,
  operacao_id   uuid references public.operacoes_massa(id) on delete set null,
  -- FK composta: o pedido nunca aponta conexão de outra org.
  foreign key (org_id, conexao_id) references public.agente_conexoes (org_id, id) on delete cascade
);
-- Reenvio não duplica, por conexão. Também serve à lista de pendentes da loja (org_id na frente).
create unique index if not exists agente_pedidos_preco_pendente_unico
  on public.agente_pedidos_preco (org_id, conexao_id, ml_item_id) where estado = 'pendente';

-- Membros leem (mesma regra de operacoes_massa); ninguém grava pelo cliente, só as edges (service_role).
alter table public.agente_pedidos_preco enable row level security;
drop policy if exists "agente_pedidos_preco: select org" on public.agente_pedidos_preco;
create policy "agente_pedidos_preco: select org" on public.agente_pedidos_preco
  for select to authenticated using (org_id = (select public.current_org_id()));
-- Default privileges do Supabase dão ALL (inclui TRUNCATE, que RLS não cobre).
revoke all on public.agente_pedidos_preco from anon, authenticated;
grant select on public.agente_pedidos_preco to authenticated;

-- 3. Rascunho do Reajustar ligado ao pedido. Sem `on delete set null`: apagar o pedido não pode devolver o rascunho
-- ao `confirmar` genérico.
alter table public.operacoes_massa
  add column if not exists pedido_id uuid references public.agente_pedidos_preco(id);
create index if not exists operacoes_massa_pedido on public.operacoes_massa (pedido_id) where pedido_id is not null;

-- 4. Núcleo do confirmar: corpo de `reajuste_confirmar` (20261201025748) sem mudança. Só as RPCs definer o chamam.
CREATE OR REPLACE FUNCTION public._reajuste_confirmar_nucleo(p_org uuid, p_operacao uuid, p_confirmacoes jsonb)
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


revoke execute on function public._reajuste_confirmar_nucleo(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

-- `confirmar` genérico: mesma assinatura e comportamento, mas rascunho de pedido só se confirma pela aprovação
-- (o suporte `full` confirma Reajustar comum). Recusa em qualquer status, com 'pedido:<id>'.
create or replace function public.reajuste_confirmar(p_org uuid, p_operacao uuid, p_confirmacoes jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido uuid;
begin
  select o.pedido_id into v_pedido from public.operacoes_massa o where o.org_id = p_org and o.id = p_operacao;
  if v_pedido is not null then return 'pedido:' || v_pedido; end if;
  return public._reajuste_confirmar_nucleo(p_org, p_operacao, p_confirmacoes);
end;
$$;

-- 5. Preparar (edge `agentes`) ------------------------------------------------------------------------------------
create or replace function public.agente_pedido_preparar(
  p_org uuid, p_conexao uuid, p_mlb text, p_preco numeric, p_foto jsonb, p_validade interval)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_preco numeric(12,2) := p_preco;
  v_atual public.agente_pedidos_preco%rowtype;
  v_id uuid;
  v_expira timestamptz;
  v_estado text := 'criado';
begin
  -- Fecha: a edge nunca chama com conexão revogada, vencida ou de outra org.
  if not exists (select 1 from public.agente_conexoes c
                 where c.id = p_conexao and c.org_id = p_org and c.revogada_em is null and (c.expira_em is null or c.expira_em > now())) then
    raise exception 'conexao_invalida';
  end if;

  -- Trava pela chave: cobre o primeiro envio, quando ainda não há linha para `for update`.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || ':' || p_conexao::text || ':' || p_mlb, 0));

  -- Depois da trava (a espera pode ser longa): a chave ainda vale e ainda tem `pedir_preco` e `margens`. `for share`
  -- segura revogação e troca de permissões até o commit. `clock_timestamp()`, não `now()` (início da transação).
  perform 1 from public.agente_conexoes c
  where c.id = p_conexao and c.org_id = p_org and c.revogada_em is null
    and (c.expira_em is null or c.expira_em > clock_timestamp())
    and c.permissoes @> '{pedir_preco,margens}'::text[]
  for share;
  if not found then return jsonb_build_object('estado', 'sem_permissao'); end if;

  -- ponytail: a conexão que chama foi validada acima; "cancelar pendentes de conexão revogada" desta chave não ocorre aqui.

  -- Invariante: pedido decidido (aprovado/recusado/cancelado) nunca é sobrescrito. A trava consultiva só serializa
  -- preparar com preparar; aprovar/recusar travam a linha. `for update` espera a decisão e reavalia o WHERE na versão
  -- nova: se já não é pendente, a linha some e o preparo segue para 'criado'. (Não coberto por teste de sessão única.)
  select * into v_atual from public.agente_pedidos_preco p
  where p.org_id = p_org and p.conexao_id = p_conexao and p.ml_item_id = p_mlb and p.estado = 'pendente'
  for update;
  -- Última espera da função: a chave pode ter vencido enquanto o `for update` esperava. Revogação e permissões estão
  -- seguras pelo `for share` acima; o prazo, não. Daqui até o commit não há escrita que espere.
  if not exists (select 1 from public.agente_conexoes c
                 where c.id = p_conexao and c.org_id = p_org and (c.expira_em is null or c.expira_em > clock_timestamp())) then
    return jsonb_build_object('estado', 'sem_permissao');
  end if;
  -- Pendente vencido (inclusive durante a espera do `for update`) vira `expirado` e não é devolvido como `existente`:
  -- o preparo segue para 'criado'. Conferido depois da trava, com `clock_timestamp()`.
  if v_atual.id is not null and v_atual.expira_em <= clock_timestamp() then
    update public.agente_pedidos_preco p set estado = 'expirado', motivo = 'Pedido vencido (24 h)'
    where p.org_id = p_org and p.id = v_atual.id and p.estado = 'pendente';
    v_atual := null;
  end if;
  if v_atual.id is not null then
    if v_atual.preco_pedido = v_preco then
      return jsonb_build_object('pedido_id', v_atual.id, 'estado', 'existente', 'expira_em', v_atual.expira_em);
    end if;
    update public.agente_pedidos_preco p set estado = 'substituido', motivo = 'Substituído por um pedido novo do agente'
    where p.org_id = p_org and p.id = v_atual.id and p.estado = 'pendente';
    v_estado := 'substituiu';
  end if;

  insert into public.agente_pedidos_preco (org_id, conexao_id, ml_item_id, preco_pedido, foto, expira_em)
  values (p_org, p_conexao, p_mlb, v_preco, p_foto, now() + p_validade)
  returning id, expira_em into v_id, v_expira;
  return jsonb_build_object('pedido_id', v_id, 'estado', v_estado, 'expira_em', v_expira);
end;
$$;

-- 6. Aprovar (etapa `aprovar_pedido`, só administrador) -------------------------------------------------------------
-- Retornos: o do núcleo ('ok', 'ja_confirmada', 'confirmacao_faltando:<mlb>', 'ocupado:<mlb>', 'familia_parcial:<id>',
-- 'nenhum'; 'expirado' do núcleo vira 'rascunho_expirado'), 'ja_aprovado' (a operação é a gravada no pedido),
-- 'nao_encontrado', 'sem_permissao' (quem aprova não é admin ativo da loja), 'operacao_invalida', 'expirado', 'cancelado'
-- ou o estado terminal do pedido.
-- P0001 'sem_produto:'/'ocupado:' do núcleo desfazem tudo (pedido continua pendente).
create or replace function public.reajuste_aprovar_pedido(
  p_org uuid, p_pedido uuid, p_operacao uuid, p_user uuid, p_confirmacoes jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.agente_pedidos_preco%rowtype;
  v_r text;
begin
  select * into v_p from public.agente_pedidos_preco p where p.org_id = p_org and p.id = p_pedido for update;
  if not found then return 'nao_encontrado'; end if;
  -- Aprovador rebaixado ou desativado durante a aprovação: confere na mesma transação, antes de qualquer escrita.
  -- `for share` segura a troca de is_admin/is_active até o commit.
  perform 1 from public.profiles u where u.id = p_user and u.org_id = p_org and u.is_active and u.is_admin for share;
  if not found then return 'sem_permissao'; end if;
  -- Repetição (duas abas, clique duplo, fila falhando depois do commit): a mesma operação, lida em operacao_id.
  if v_p.estado = 'aprovado' then return 'ja_aprovado'; end if;
  if v_p.estado <> 'pendente' then return v_p.estado; end if;

  if not exists (select 1 from public.agente_conexoes c
                 where c.org_id = p_org and c.id = v_p.conexao_id and c.revogada_em is null
                   and (c.expira_em is null or c.expira_em > clock_timestamp())) then
    update public.agente_pedidos_preco p set estado = 'cancelado', motivo = 'Conexão do agente revogada ou vencida',
      decidido_em = now()
    where p.org_id = p_org and p.id = p_pedido;
    return 'cancelado';
  end if;
  if v_p.expira_em <= clock_timestamp() then
    update public.agente_pedidos_preco p set estado = 'expirado', motivo = 'Pedido vencido (24 h)'
    where p.org_id = p_org and p.id = p_pedido;
    return 'expirado';
  end if;

  if not exists (select 1 from public.operacoes_massa o
                 where o.org_id = p_org and o.id = p_operacao and o.pedido_id = p_pedido) then
    return 'operacao_invalida';
  end if;

  -- O núcleo espera a trava do produto: pedido e chave podem vencer nessa espera. Prazos conferidos de novo no fim; falhando,
  -- a exceção desfaz tudo o que o núcleo escreveu (bloco = savepoint) e só então o pedido fecha, com os códigos de cima.
  begin
    v_r := public._reajuste_confirmar_nucleo(p_org, p_operacao, p_confirmacoes);
    if v_r in ('ok', 'ja_confirmada') then
      if not exists (select 1 from public.agente_conexoes c
                     where c.org_id = p_org and c.id = v_p.conexao_id and c.revogada_em is null
                       and (c.expira_em is null or c.expira_em > clock_timestamp())) then
        raise exception using errcode = 'P0001', message = '_pedido_cancelar';
      end if;
      if v_p.expira_em <= clock_timestamp() then
        raise exception using errcode = 'P0001', message = '_pedido_expirar';
      end if;
      update public.agente_pedidos_preco p
      set estado = 'aprovado', decidido_por = p_user, decidido_em = now(), operacao_id = p_operacao, motivo = null
      where p.org_id = p_org and p.id = p_pedido;
      -- `criado_por` = quem aprovou (ADR-0214, auditoria), não quem abriu o preview.
      update public.operacoes_massa o set criado_por = p_user where o.org_id = p_org and o.id = p_operacao;
    end if;
  exception when sqlstate 'P0001' then
    if sqlerrm = '_pedido_cancelar' then
      update public.agente_pedidos_preco p set estado = 'cancelado', motivo = 'Conexão do agente revogada ou vencida',
        decidido_em = now()
      where p.org_id = p_org and p.id = p_pedido;
      return 'cancelado';
    elsif sqlerrm = '_pedido_expirar' then
      update public.agente_pedidos_preco p set estado = 'expirado', motivo = 'Pedido vencido (24 h)'
      where p.org_id = p_org and p.id = p_pedido;
      return 'expirado';
    end if;
    raise;  -- 'ocupado:'/'sem_produto:' do núcleo seguem para a edge, como antes.
  end;
  if v_r = 'expirado' then return 'rascunho_expirado'; end if;
  return v_r;
end;
$$;

-- 7. Recusar (etapa `recusar_pedido`, só administrador) -------------------------------------------------------------
-- Retornos: 'ok', 'ja_recusado', 'nao_encontrado', 'sem_permissao' (quem recusa não é admin ativo da loja), 'expirado'
-- ou o estado terminal do pedido.
create or replace function public.reajuste_recusar_pedido(p_org uuid, p_pedido uuid, p_user uuid, p_motivo text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.agente_pedidos_preco%rowtype;
begin
  select * into v_p from public.agente_pedidos_preco p where p.org_id = p_org and p.id = p_pedido for update;
  if not found then return 'nao_encontrado'; end if;
  -- Mesma checagem do aprovar (F1): recusador rebaixado ou desativado não decide; `for share` segura a troca até o commit.
  perform 1 from public.profiles u where u.id = p_user and u.org_id = p_org and u.is_active and u.is_admin for share;
  if not found then return 'sem_permissao'; end if;
  if v_p.estado = 'recusado' then return 'ja_recusado'; end if;
  if v_p.estado <> 'pendente' then return v_p.estado; end if;
  -- `clock_timestamp()`, não `now()`: a trava do pedido pode ter esperado (mesma regra do aprovar).
  if v_p.expira_em <= clock_timestamp() then
    update public.agente_pedidos_preco p set estado = 'expirado', motivo = 'Pedido vencido (24 h)'
    where p.org_id = p_org and p.id = p_pedido;
    return 'expirado';
  end if;
  update public.agente_pedidos_preco p
  set estado = 'recusado', decidido_por = p_user, decidido_em = now(), motivo = nullif(btrim(p_motivo), '')
  where p.org_id = p_org and p.id = p_pedido;
  return 'ok';
end;
$$;

-- Só as edges (service_role). Default privileges do Supabase dão execute a anon e authenticated.
revoke execute on function public.agente_pedido_preparar(uuid, uuid, text, numeric, jsonb, interval) from public, anon, authenticated;
revoke execute on function public.reajuste_aprovar_pedido(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.reajuste_recusar_pedido(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.agente_pedido_preparar(uuid, uuid, text, numeric, jsonb, interval) to service_role;
grant execute on function public.reajuste_aprovar_pedido(uuid, uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.reajuste_recusar_pedido(uuid, uuid, uuid, text) to service_role;
