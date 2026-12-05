-- ADR-0214 — pedido de preço por agente: preparar, confirmar genérico recusando, aprovar, recusar, permissão.
-- Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/agente_pedidos_preco.sql supabase/migrations/<agente_pedidos_preco>.sql
begin;

create function pg_temp.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(c, false) then raise exception 'FALHA: %', msg; end if;
end $$;

-- Fixture: org, usuário, lote, família publicada no MLBQ1, duas conexões ativas, uma revogada e uma de outra org.
insert into public.organizations (id, nome, slug) values
  ('98000000-0000-0000-0000-000000000001', 'Pedido preço', 'pedido-preco-test'),
  ('98000000-0000-0000-0000-000000000002', 'Outra pedido', 'outra-pedido-preco-test');
insert into auth.users (id, email, raw_user_meta_data) values
  ('98000000-0000-0000-0000-000000000101', 'pedido-preco@test.local', '{"org_id":"98000000-0000-0000-0000-000000000001"}'::jsonb),
  ('98000000-0000-0000-0000-000000000102', 'pedido-preco-membro@test.local', '{"org_id":"98000000-0000-0000-0000-000000000001"}'::jsonb);
-- 101 aprova (admin ativo); 102 é membro sem admin (F1: aprovador rebaixado).
insert into public.profiles (id, org_id, is_active, is_admin) values
  ('98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', true, true),
  ('98000000-0000-0000-0000-000000000102', '98000000-0000-0000-0000-000000000001', true, false)
on conflict (id) do update set org_id = excluded.org_id, is_active = true, is_admin = excluded.is_admin;
insert into public.lotes (id, user_id, org_id, status, origem) values
  ('98000000-0000-0000-0000-000000000201', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', 'processando', 'manual');
insert into public.familias (lote_id, user_id, org_id, codigo_pai, nome_pai, operacao, status, origem, chave_cadastro, ml_item_id, publicado_em)
values ('98000000-0000-0000-0000-000000000201', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001',
        '09800001', 'Produto Q1', 'CREATE', 'publicado', 'nacional', gen_random_uuid(), 'MLBQ1', now() - interval '1 day');
insert into public.agente_conexoes (id, org_id, nome, prefixo, hash, criada_por, expira_em, revogada_em, permissoes) values
  ('98000000-0000-0000-0000-000000000301', '98000000-0000-0000-0000-000000000001', 'A', 'pai_a', 'hash-pp-a',
   '98000000-0000-0000-0000-000000000101', now() + interval '30 days', null, '{margens,pedir_preco}'),
  ('98000000-0000-0000-0000-000000000302', '98000000-0000-0000-0000-000000000001', 'B', 'pai_b', 'hash-pp-b',
   '98000000-0000-0000-0000-000000000101', now() + interval '30 days', null, '{margens,pedir_preco}'),
  ('98000000-0000-0000-0000-000000000303', '98000000-0000-0000-0000-000000000001', 'Revogada', 'pai_r', 'hash-pp-r',
   '98000000-0000-0000-0000-000000000101', now() + interval '30 days', now() - interval '1 hour', '{margens,pedir_preco}'),
  ('98000000-0000-0000-0000-000000000304', '98000000-0000-0000-0000-000000000002', 'Outra', 'pai_o', 'hash-pp-o',
   '98000000-0000-0000-0000-000000000101', now() + interval '30 days', null, '{margens,pedir_preco}'),
  -- Sem validade (ADR-0210, Emenda 1): vale até ser revogada.
  ('98000000-0000-0000-0000-000000000305', '98000000-0000-0000-0000-000000000001', 'Sem validade', 'pai_n', 'hash-pp-n',
   '98000000-0000-0000-0000-000000000101', null, null, '{margens,pedir_preco}'),
  -- F2: `pedir_preco` sem `margens` não prepara.
  ('98000000-0000-0000-0000-000000000306', '98000000-0000-0000-0000-000000000001', 'Sem margens', 'pai_s', 'hash-pp-s',
   '98000000-0000-0000-0000-000000000101', now() + interval '30 days', null, '{pedir_preco}');
-- Pedido de outra org: o membro da primeira não pode lê-lo.
insert into public.agente_pedidos_preco (org_id, conexao_id, ml_item_id, preco_pedido, foto, expira_em) values
  ('98000000-0000-0000-0000-000000000002', '98000000-0000-0000-0000-000000000304', 'MLBQ1', 50, '{}', now() + interval '1 day');

-- Rascunho do Reajustar que confirma em 'ok' (mesma forma de reajuste_passos.sql).
create function pg_temp.rascunho(p_id uuid, p_pedido uuid) returns void language sql as $$
  insert into public.operacoes_massa (id, org_id, acao, status, expira_em, pedido_id)
  values (p_id, '98000000-0000-0000-0000-000000000001', 'reajustar', 'rascunho', now() + interval '30 minutes', p_pedido);
  insert into public.operacoes_massa_itens (operacao_id, org_id, ml_item_id, status, codigo_pai, avaliacao, incluido, passos)
  values (p_id, '98000000-0000-0000-0000-000000000001', 'MLBQ1', 'rascunho', '09800001', '{}', true, '[]');
$$;

-- F3 (rodada 2): espera dentro do núcleo, ligada só onde o teste pede (`teste.lento`). Some no rollback.
-- Cada entrada no núcleo avança uma sequência temporária: `nextval` não volta com o rollback do savepoint da aprovação,
-- então o assert prova que o núcleo rodou (ambiente lento não passa o teste sem entrar nele).
create temp sequence teste_nucleo_entradas;
create function public._teste_pedido_lento() returns trigger language plpgsql security definer as $$
begin
  if current_setting('teste.lento', true) = 'on' then
    perform nextval('pg_temp.teste_nucleo_entradas');
    perform pg_sleep(0.3);
  end if;
  return new;
end $$;
create function public._teste_entradas_nucleo() returns bigint language sql security definer as $$
  select case when is_called then last_value else 0 end from pg_temp.teste_nucleo_entradas;
$$;
create trigger _teste_pedido_lento before update on public.operacoes_massa_itens
  for each row execute function public._teste_pedido_lento();

-- Escrita como service_role (o papel real das edges).
set local role service_role;
do $$
declare
  v_org uuid := '98000000-0000-0000-0000-000000000001';
  v_a uuid := '98000000-0000-0000-0000-000000000301';
  v_b uuid := '98000000-0000-0000-0000-000000000302';
  v_user uuid := '98000000-0000-0000-0000-000000000101';
  v_op1 uuid := '98000000-0000-0000-0000-000000000501';
  v_op2 uuid := '98000000-0000-0000-0000-000000000502';
  v_op3 uuid := '98000000-0000-0000-0000-000000000503';
  v_op4 uuid := '98000000-0000-0000-0000-000000000505';
  v_n uuid := '98000000-0000-0000-0000-000000000305';
  v_rn jsonb;
  v_comum uuid := '98000000-0000-0000-0000-000000000504';
  v_op5 uuid := '98000000-0000-0000-0000-000000000506';
  v_op6 uuid := '98000000-0000-0000-0000-000000000507';
  v_op7 uuid := '98000000-0000-0000-0000-000000000508';
  v_entradas bigint;
  v_membro uuid := '98000000-0000-0000-0000-000000000102';
  v_sem_margens uuid := '98000000-0000-0000-0000-000000000306';
  v_r1 jsonb; v_r2 jsonb; v_r3 jsonb; v_rb jsonb; v_venc uuid; v_erro boolean;
begin
  -- Dois preparar iguais → uma linha, 'existente'.
  v_r1 := public.agente_pedido_preparar(v_org, v_a, 'MLBQ1', 100, '{"preco":90}', '24 hours');
  v_r2 := public.agente_pedido_preparar(v_org, v_a, 'MLBQ1', 100.001, '{"preco":90}', '24 hours');
  perform pg_temp.ok(v_r1->>'estado' = 'criado' and v_r2->>'estado' = 'existente'
                     and v_r1->>'pedido_id' = v_r2->>'pedido_id', 'mesmo preço → existente');
  perform pg_temp.ok((select count(*) = 1 from public.agente_pedidos_preco where org_id = v_org), 'uma linha só');

  -- Preço diferente → antigo substituido + novo pendente.
  v_r3 := public.agente_pedido_preparar(v_org, v_a, 'MLBQ1', 110, '{"preco":90}', '24 hours');
  perform pg_temp.ok(v_r3->>'estado' = 'substituiu' and v_r3->>'pedido_id' <> v_r1->>'pedido_id', 'preço novo → substituiu');
  perform pg_temp.ok((select estado = 'substituido' from public.agente_pedidos_preco where id = (v_r1->>'pedido_id')::uuid), 'antigo substituido');
  perform pg_temp.ok((select estado = 'pendente' and preco_pedido = 110 and expira_em > now()
                      from public.agente_pedidos_preco where id = (v_r3->>'pedido_id')::uuid), 'novo pendente');

  -- Outra conexão, mesmo MLB → duas pendentes.
  v_rb := public.agente_pedido_preparar(v_org, v_b, 'MLBQ1', 105, '{"preco":90}', '24 hours');
  perform pg_temp.ok(v_rb->>'estado' = 'criado', 'outra conexão → criado');
  perform pg_temp.ok((select count(*) = 2 from public.agente_pedidos_preco
                      where org_id = v_org and ml_item_id = 'MLBQ1' and estado = 'pendente'), 'duas pendentes');

  -- Conexão revogada ou de outra org → erro.
  foreach v_venc in array array['98000000-0000-0000-0000-000000000303', '98000000-0000-0000-0000-000000000304']::uuid[] loop
    v_erro := false;
    begin
      perform public.agente_pedido_preparar(v_org, v_venc, 'MLBQ1', 100, '{}', '24 hours');
    exception when others then v_erro := sqlerrm = 'conexao_invalida';
    end;
    perform pg_temp.ok(v_erro, 'preparar com conexão inválida lança');
  end loop;

  -- F2: chave sem `margens` (permissão removida) → sem_permissao, nada gravado.
  perform pg_temp.ok(public.agente_pedido_preparar(v_org, v_sem_margens, 'MLBQ1', 100, '{}', '24 hours') = '{"estado":"sem_permissao"}'::jsonb,
                     'sem margens → sem_permissao');
  perform pg_temp.ok(not exists (select 1 from public.agente_pedidos_preco where conexao_id = v_sem_margens), 'sem margens → nada gravado');

  -- Pendente vencido é marcado expirado ao preparar de novo.
  update public.agente_pedidos_preco set expira_em = now() - interval '1 minute' where id = (v_rb->>'pedido_id')::uuid;
  v_r2 := public.agente_pedido_preparar(v_org, v_b, 'MLBQ1', 105, '{}', '24 hours');
  perform pg_temp.ok(v_r2->>'estado' = 'criado' and v_r2->>'pedido_id' <> v_rb->>'pedido_id', 'vencido não é devolvido');
  perform pg_temp.ok((select estado = 'expirado' from public.agente_pedidos_preco where id = (v_rb->>'pedido_id')::uuid), 'vencido → expirado');
  -- Rodada 3: vencido depois do início da transação (now() < expira_em <= clock_timestamp()), mesmo preço → novo, não existente.
  update public.agente_pedidos_preco set expira_em = now() + (clock_timestamp() - now()) / 2 where id = (v_r2->>'pedido_id')::uuid;
  perform pg_temp.ok((select expira_em > now() from public.agente_pedidos_preco where id = (v_r2->>'pedido_id')::uuid), 'rodada 3: guarda');
  v_rb := public.agente_pedido_preparar(v_org, v_b, 'MLBQ1', 105, '{}', '24 hours');
  perform pg_temp.ok(v_rb->>'estado' = 'criado' and v_rb->>'pedido_id' <> v_r2->>'pedido_id', 'vence após a trava → criado, nunca existente');
  perform pg_temp.ok((select estado = 'expirado' from public.agente_pedidos_preco where id = (v_r2->>'pedido_id')::uuid),
                     'vence após a trava → antigo expirado');
  v_r2 := v_rb;

  -- confirmar genérico recusa rascunho ligado a pedido; rascunho comum continua confirmando.
  perform pg_temp.rascunho(v_op1, (v_r3->>'pedido_id')::uuid);
  perform pg_temp.ok(public.reajuste_confirmar(v_org, v_op1, '[]') = 'pedido:' || (v_r3->>'pedido_id'), 'confirmar → pedido:');
  perform pg_temp.ok((select status = 'rascunho' from public.operacoes_massa where id = v_op1), 'continua rascunho');
  perform pg_temp.rascunho(v_comum, null);
  perform pg_temp.ok(public.reajuste_confirmar(v_org, v_comum, '[]') = 'ok', 'rascunho comum confirma');
  update public.operacoes_massa_itens set status = 'aplicado' where operacao_id = v_comum;   -- libera a reserva do MLB

  -- Operação que não é do pedido → operacao_invalida.
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_r3->>'pedido_id')::uuid, v_comum, v_user, '[]') = 'operacao_invalida',
                     'operação de outro pedido');
  -- Aprovar 2× → ok, depois ja_aprovado; mesma operação (também com um segundo rascunho).
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_r3->>'pedido_id')::uuid, v_op1, v_user, '[]') = 'ok', 'aprovar ok');
  perform pg_temp.ok((select estado = 'aprovado' and operacao_id = v_op1 and decidido_por = v_user and decidido_em is not null
                      from public.agente_pedidos_preco where id = (v_r3->>'pedido_id')::uuid), 'aprovado gravado');
  perform pg_temp.ok((select status = 'executando' from public.operacoes_massa where id = v_op1), 'operação executando');
  perform pg_temp.ok((select criado_por = v_user from public.operacoes_massa where id = v_op1), 'F8: criado_por = quem aprovou');
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_r3->>'pedido_id')::uuid, v_op1, v_user, '[]') = 'ja_aprovado', 'aprovar de novo');
  perform pg_temp.rascunho(v_op2, (v_r3->>'pedido_id')::uuid);
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_r3->>'pedido_id')::uuid, v_op2, v_user, '[]') = 'ja_aprovado', 'outro rascunho');
  perform pg_temp.ok((select operacao_id = v_op1 from public.agente_pedidos_preco where id = (v_r3->>'pedido_id')::uuid), 'mesma operação');
  perform pg_temp.ok((select status = 'rascunho' from public.operacoes_massa where id = v_op2), 'segundo rascunho sem uso');
  perform pg_temp.ok(public.reajuste_confirmar(v_org, v_op1, '[]') like 'pedido:%', 'confirmar recusa mesmo executando');

  -- Aprovar vencido → expirado.
  update public.operacoes_massa_itens set status = 'aplicado' where operacao_id = v_op1;
  v_r1 := public.agente_pedido_preparar(v_org, v_a, 'MLBQ1', 120, '{}', '24 hours');
  update public.agente_pedidos_preco set expira_em = now() - interval '1 minute' where id = (v_r1->>'pedido_id')::uuid;
  perform pg_temp.rascunho(v_op3, (v_r1->>'pedido_id')::uuid);
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_r1->>'pedido_id')::uuid, v_op3, v_user, '[]') = 'expirado', 'vencido → expirado');
  perform pg_temp.ok((select estado = 'expirado' from public.agente_pedidos_preco where id = (v_r1->>'pedido_id')::uuid), 'gravado expirado');
  perform pg_temp.ok((select status = 'rascunho' from public.operacoes_massa where id = v_op3), 'nada confirmado');

  -- Conexão revogada depois do preparo → cancelado.
  v_r1 := public.agente_pedido_preparar(v_org, v_a, 'MLBQ1', 130, '{}', '24 hours');
  update public.agente_conexoes set revogada_em = now() where id = v_a;
  update public.operacoes_massa set pedido_id = (v_r1->>'pedido_id')::uuid where id = v_op3;
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_r1->>'pedido_id')::uuid, v_op3, v_user, '[]') = 'cancelado', 'revogada → cancelado');
  perform pg_temp.ok((select estado = 'cancelado' and motivo = 'Conexão do agente revogada ou vencida'
                      from public.agente_pedidos_preco where id = (v_r1->>'pedido_id')::uuid), 'gravado cancelado');

  -- Conexão sem validade (expira_em nulo) prepara e aprova.
  v_rn := public.agente_pedido_preparar(v_org, v_n, 'MLBQ1', 140, '{}', '24 hours');
  perform pg_temp.ok(v_rn->>'estado' = 'criado', 'sem validade → criado');
  perform pg_temp.rascunho(v_op4, (v_rn->>'pedido_id')::uuid);
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_rn->>'pedido_id')::uuid, v_op4, v_user, '[]') = 'ok', 'sem validade → aprova');
  update public.operacoes_massa_itens set status = 'aplicado' where operacao_id = v_op4;

  -- F1: aprovador que não é admin ativo da loja → sem_permissao, nada gravado.
  v_rn := public.agente_pedido_preparar(v_org, v_n, 'MLBQ1', 150, '{}', '24 hours');
  perform pg_temp.rascunho(v_op5, (v_rn->>'pedido_id')::uuid);
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_rn->>'pedido_id')::uuid, v_op5, v_membro, '[]') = 'sem_permissao',
                     'membro → sem_permissao');
  perform pg_temp.ok(public.reajuste_aprovar_pedido('98000000-0000-0000-0000-000000000002', (v_rn->>'pedido_id')::uuid, v_op5, v_user, '[]')
                     = 'nao_encontrado', 'aprovar de outra org');
  perform pg_temp.ok((select estado = 'pendente' and decidido_por is null from public.agente_pedidos_preco
                      where id = (v_rn->>'pedido_id')::uuid), 'membro → pedido continua pendente');
  perform pg_temp.ok((select status = 'rascunho' from public.operacoes_massa where id = v_op5), 'membro → rascunho intocado');

  -- F3: vencido depois do início da transação (now() < expira_em <= clock_timestamp()) → expirado.
  update public.agente_pedidos_preco set expira_em = now() + (clock_timestamp() - now()) / 2 where id = (v_rn->>'pedido_id')::uuid;
  perform pg_temp.ok((select expira_em > now() from public.agente_pedidos_preco where id = (v_rn->>'pedido_id')::uuid), 'F3: guarda');
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_rn->>'pedido_id')::uuid, v_op5, v_user, '[]') = 'expirado',
                     'vencido durante a transação → expirado (clock_timestamp)');

  -- F3 (rodada 2): pedido vence enquanto o núcleo espera (0,3 s no update do item) → expirado e nada do núcleo fica.
  perform set_config('teste.lento', 'on', true);
  v_rn := public.agente_pedido_preparar(v_org, v_n, 'MLBQ1', 160, '{}', '24 hours');
  perform pg_temp.rascunho(v_op6, (v_rn->>'pedido_id')::uuid);
  v_entradas := public._teste_entradas_nucleo();
  update public.agente_pedidos_preco set expira_em = clock_timestamp() + interval '150 milliseconds' where id = (v_rn->>'pedido_id')::uuid;
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_rn->>'pedido_id')::uuid, v_op6, v_user, '[]') = 'expirado',
                     'vence na espera do núcleo → expirado');
  perform pg_temp.ok(public._teste_entradas_nucleo() > v_entradas, 'vence na espera → o núcleo rodou');
  perform pg_temp.ok((select estado = 'expirado' and operacao_id is null from public.agente_pedidos_preco
                      where id = (v_rn->>'pedido_id')::uuid), 'vence na espera → gravado expirado');
  perform pg_temp.ok((select o.status = 'rascunho' and bool_and(i.status = 'rascunho') from public.operacoes_massa o
                      join public.operacoes_massa_itens i on i.operacao_id = o.id where o.id = v_op6 group by o.status),
                     'vence na espera → núcleo desfeito');
  -- Chave vence na mesma espera → cancelado, núcleo desfeito.
  v_rn := public.agente_pedido_preparar(v_org, v_n, 'MLBQ1', 170, '{}', '24 hours');
  perform pg_temp.rascunho(v_op7, (v_rn->>'pedido_id')::uuid);
  v_entradas := public._teste_entradas_nucleo();
  update public.agente_conexoes set expira_em = clock_timestamp() + interval '150 milliseconds' where id = v_n;
  perform pg_temp.ok(public.reajuste_aprovar_pedido(v_org, (v_rn->>'pedido_id')::uuid, v_op7, v_user, '[]') = 'cancelado',
                     'chave vence na espera do núcleo → cancelado');
  perform pg_temp.ok(public._teste_entradas_nucleo() > v_entradas, 'chave vence → o núcleo rodou');
  perform pg_temp.ok((select status = 'rascunho' from public.operacoes_massa where id = v_op7), 'chave vence → núcleo desfeito');
  update public.agente_conexoes set expira_em = null where id = v_n;
  perform set_config('teste.lento', 'off', true);

  -- Recusar. F1 também aqui: membro (não admin ativo) → sem_permissao, pedido continua pendente.
  perform pg_temp.ok(public.reajuste_recusar_pedido(v_org, (v_r2->>'pedido_id')::uuid, v_membro, 'caro') = 'sem_permissao',
                     'membro não recusa → sem_permissao');
  perform pg_temp.ok((select estado = 'pendente' and decidido_por is null from public.agente_pedidos_preco
                      where id = (v_r2->>'pedido_id')::uuid), 'membro não recusa → pedido continua pendente');
  perform pg_temp.ok(public.reajuste_recusar_pedido(v_org, (v_r2->>'pedido_id')::uuid, v_user, ' caro ') = 'ok', 'recusar ok');
  perform pg_temp.ok((select estado = 'recusado' and motivo = 'caro' and decidido_por = v_user
                      from public.agente_pedidos_preco where id = (v_r2->>'pedido_id')::uuid), 'recusado gravado');
  perform pg_temp.ok(public.reajuste_recusar_pedido(v_org, (v_r2->>'pedido_id')::uuid, v_user, null) = 'ja_recusado', 'recusar de novo');
  perform pg_temp.ok(public.reajuste_recusar_pedido('98000000-0000-0000-0000-000000000002', (v_r2->>'pedido_id')::uuid, v_user, null)
                     = 'nao_encontrado', 'recusar de outra org');

  -- Permissão: check aceita {pedir_preco} e recusa {pedir_preco,xyz}.
  update public.agente_conexoes set permissoes = '{pedir_preco}' where id = v_b;
  v_erro := false;
  begin
    update public.agente_conexoes set permissoes = '{pedir_preco,xyz}' where id = v_b;
  exception when check_violation then v_erro := true;
  end;
  perform pg_temp.ok(v_erro, 'check recusa permissão desconhecida');

  -- Pedido com org de uma loja e conexão de outra: FK composta recusa.
  v_erro := false;
  begin
    insert into public.agente_pedidos_preco (org_id, conexao_id, ml_item_id, preco_pedido, foto, expira_em)
    values ('98000000-0000-0000-0000-000000000002', v_b, 'MLBQ1', 10, '{}', now() + interval '1 day');
  exception when foreign_key_violation then v_erro := true;
  end;
  perform pg_temp.ok(v_erro, 'FK composta recusa org cruzada');
end $$;
reset role;

-- Privilégios: authenticated só lê a tabela; RPCs só para service_role; núcleo para ninguém além do dono.
do $$
declare priv text;
begin
  foreach priv in array array['INSERT','UPDATE','DELETE','TRUNCATE'] loop
    perform pg_temp.ok(not has_table_privilege('authenticated', 'public.agente_pedidos_preco', priv), 'authenticated sem ' || priv);
    perform pg_temp.ok(not has_table_privilege('anon', 'public.agente_pedidos_preco', priv), 'anon sem ' || priv);
  end loop;
  perform pg_temp.ok(has_table_privilege('authenticated', 'public.agente_pedidos_preco', 'SELECT'), 'authenticated lê');
  perform pg_temp.ok(not has_table_privilege('anon', 'public.agente_pedidos_preco', 'SELECT'), 'anon não lê');
  perform pg_temp.ok((select bool_and(not has_function_privilege(r, f, 'execute') and has_function_privilege('service_role', f, 'execute'))
    from unnest(array['anon', 'authenticated', 'public']) r,
         unnest(array['public.agente_pedido_preparar(uuid,uuid,text,numeric,jsonb,interval)',
                      'public.reajuste_aprovar_pedido(uuid,uuid,uuid,uuid,jsonb)',
                      'public.reajuste_recusar_pedido(uuid,uuid,uuid,text)',
                      'public.reajuste_confirmar(uuid,uuid,jsonb)']) f), 'execute só para service_role');
  perform pg_temp.ok((select bool_and(not has_function_privilege(r, 'public._reajuste_confirmar_nucleo(uuid,uuid,jsonb)', 'execute'))
    from unnest(array['anon', 'authenticated', 'public', 'service_role']) r), 'núcleo sem execute');
  perform pg_temp.ok((select bool_and(p.prosecdef and p.proconfig = array['search_path=""'])
    from pg_proc p where p.oid in ('public.agente_pedido_preparar(uuid,uuid,text,numeric,jsonb,interval)'::regprocedure,
      'public.reajuste_aprovar_pedido(uuid,uuid,uuid,uuid,jsonb)'::regprocedure,
      'public.reajuste_recusar_pedido(uuid,uuid,uuid,text)'::regprocedure,
      'public.reajuste_confirmar(uuid,uuid,jsonb)'::regprocedure,
      'public._reajuste_confirmar_nucleo(uuid,uuid,jsonb)'::regprocedure)), 'definer com search_path vazio');
  -- F7: todo UPDATE de agente_pedidos_preco nas RPCs filtra org_id = p_org.
  perform pg_temp.ok((select bool_and(
      (select count(*) from regexp_matches(p.prosrc, 'update public\.agente_pedidos_preco', 'g'))
      = (select count(*) from regexp_matches(p.prosrc, 'update public\.agente_pedidos_preco[^;]*where p\.org_id = p_org', 'g')))
    from pg_proc p where p.oid in ('public.agente_pedido_preparar(uuid,uuid,text,numeric,jsonb,interval)'::regprocedure,
      'public.reajuste_aprovar_pedido(uuid,uuid,uuid,uuid,jsonb)'::regprocedure,
      'public.reajuste_recusar_pedido(uuid,uuid,uuid,text)'::regprocedure)), 'F7: updates filtram org_id');
  -- Prazo do recusar com `clock_timestamp()` (a trava pode ter esperado), como no aprovar.
  perform pg_temp.ok((select p.prosrc like '%expira_em <= clock_timestamp()%' and p.prosrc not like '%<= now()%'
    from pg_proc p where p.oid = 'public.reajuste_recusar_pedido(uuid,uuid,uuid,text)'::regprocedure), 'recusar usa clock_timestamp()');
end $$;

-- RLS: membro da org lê o pedido; de outra org, não.
set local role authenticated;
set local request.jwt.claims = '{"sub":"98000000-0000-0000-0000-000000000101","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok((select count(*) > 0 from public.agente_pedidos_preco), 'membro lê os pedidos da org');
  perform pg_temp.ok((select count(*) = 0 from public.agente_pedidos_preco where org_id <> '98000000-0000-0000-0000-000000000001'),
                     'não lê de outra org');
end $$;
reset role;
rollback;
