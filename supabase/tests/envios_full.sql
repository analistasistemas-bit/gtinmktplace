\set ON_ERROR_STOP on
-- ADR-0235: plano de envio ao Full. Rodar com scripts/teste-sql-desfeito.py <este arquivo>.
-- Transação sempre desfeita; fixtures em orgs próprias.
begin;
create function pg_temp.afirmar(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin if p_cond is not true then raise exception 'FALHA: %', p_msg; end if; end $$;
create function pg_temp.recusa(p_sql text, p_trecho text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like '%' || p_trecho || '%' then return; end if;
    raise exception 'FALHA: esperava "%", veio "%"', p_trecho, sqlerrm;
  end;
  raise exception 'FALHA: aceitou, esperava recusa "%"', p_trecho;
end $$;

insert into public.organizations (id, nome, slug, modulos_habilitados, is_test) values
  ('98000000-0000-0000-0000-000000000001', 'Envio Full teste A', 'envio-full-teste-a', array['estoque','reposicao'], true),
  ('98000000-0000-0000-0000-000000000002', 'Envio Full teste B', 'envio-full-teste-b', array['estoque','reposicao'], true);
insert into auth.users (id, email, raw_user_meta_data) values
  ('98000000-0000-0000-0000-000000000101', 'envio-full-a@teste.local', '{"org_id":"98000000-0000-0000-0000-000000000001"}'::jsonb),
  ('98000000-0000-0000-0000-000000000102', 'envio-full-b@teste.local', '{"org_id":"98000000-0000-0000-0000-000000000002"}'::jsonb);
insert into public.profiles (id, org_id, is_active) values
  ('98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', true),
  ('98000000-0000-0000-0000-000000000102', '98000000-0000-0000-0000-000000000002', true)
on conflict (id) do update set org_id = excluded.org_id, is_active = true;
insert into public.lotes (id, user_id, org_id, status, origem) values
  ('98000000-0000-0000-0000-000000000201', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', 'processando', 'planilha'),
  ('98000000-0000-0000-0000-000000000202', '98000000-0000-0000-0000-000000000102', '98000000-0000-0000-0000-000000000002', 'processando', 'planilha');
insert into public.familias (id, lote_id, user_id, org_id, codigo_pai, nome_pai, operacao, origem, chave_cadastro) values
  ('98000000-0000-0000-0000-000000000301', '98000000-0000-0000-0000-000000000201', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', '09810000', 'Blusa teste', 'CREATE', 'nacional', gen_random_uuid()),
  ('98000000-0000-0000-0000-000000000302', '98000000-0000-0000-0000-000000000201', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', '09820000', 'Calça teste', 'CREATE', 'nacional', gen_random_uuid()),
  ('98000000-0000-0000-0000-000000000303', '98000000-0000-0000-0000-000000000202', '98000000-0000-0000-0000-000000000102', '98000000-0000-0000-0000-000000000002', '09830000', 'Outra org', 'CREATE', 'nacional', gen_random_uuid());
insert into public.variacoes (familia_id, user_id, org_id, codigo, nome, cor, tamanho, preco, estoque) values
  ('98000000-0000-0000-0000-000000000301', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', '09810001', 'a', 'Preto', 'P', 50, 10),
  ('98000000-0000-0000-0000-000000000301', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', '09810002', 'b', 'Preto', 'M', 50, 3),
  ('98000000-0000-0000-0000-000000000301', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', '09810003', 'c', 'Preto', 'G', 50, 5),
  ('98000000-0000-0000-0000-000000000302', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', '09820001', 'd', 'Azul', '38', 50, 5),
  ('98000000-0000-0000-0000-000000000303', '98000000-0000-0000-0000-000000000102', '98000000-0000-0000-0000-000000000002', '09830001', 'e', 'Azul', 'U', 50, 5);
insert into public.anuncios_externos (id, user_id, org_id, canal, codigo_pai, item_externo_id, variacoes_externas) values
  ('98000000-0000-0000-0000-000000000401', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', 'mercado_livre', '09810000', 'MLB9801', '{}'),
  ('98000000-0000-0000-0000-000000000402', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', 'mercado_livre', '09820000', 'MLB9809', '{"09820001":{"variation_id":"1"}}');
insert into public.anuncios_externos_itens (anuncio_externo_id, org_id, sku, status, item_externo_id) values
  ('98000000-0000-0000-0000-000000000401', '98000000-0000-0000-0000-000000000001', '09810001', 'ativo', 'MLB9801'),
  ('98000000-0000-0000-0000-000000000401', '98000000-0000-0000-0000-000000000001', '09810002', 'ativo', 'MLB9802');
-- Simula venda ou contagem: UPDATE direto de estoque é bloqueado por trigger.
create function pg_temp.ajustar(p_estoque int) returns void language sql as $$
  delete from public.variacoes where org_id = '98000000-0000-0000-0000-000000000001' and codigo = '09810001';
  insert into public.variacoes (familia_id, user_id, org_id, codigo, nome, cor, tamanho, preco, estoque) values
    ('98000000-0000-0000-0000-000000000301', '98000000-0000-0000-0000-000000000101', '98000000-0000-0000-0000-000000000001', '09810001', 'a', 'Preto', 'P', 50, p_estoque) $$;

-- Fila do estoque (ADR-0236): o que falta mandar, e "tudo mandado".
create function pg_temp.fila() returns text language sql as $$
  select coalesce(string_agg(codigo, ',' order by codigo), '') from public.envios_full_push where org_id = '98000000-0000-0000-0000-000000000001' and enfileirado_em is null $$;
create function pg_temp.fila_feita() returns void language sql as $$ update public.envios_full_push set enfileirado_em = now(), aplicado_em = now() where org_id = '98000000-0000-0000-0000-000000000001' $$;

create function pg_temp.salvar(p_itens jsonb) returns jsonb language sql as $$
  select public.envio_full_salvar('98000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-000000000101',
    (select id from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001' and status = 'rascunho'), p_itens) $$;
-- O que a tela mostraria agora.
create function pg_temp.visto() returns jsonb language sql as $$
  select jsonb_build_object('status', status, 'versao', versao, 'remessa', remessa_ml) from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001' order by numero desc limit 1 $$;
create function pg_temp.despachar(p_valor boolean, p_troca jsonb default '{}') returns jsonb language sql as $$
  select public.envio_full_despachar('98000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-000000000101',
    (select id from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001' order by numero desc limit 1), p_valor, pg_temp.visto() || p_troca) $$;
create function pg_temp.acao(p_acao text, p_dados jsonb) returns jsonb language sql as $$
  select public.envio_full_acao('98000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-000000000101',
    (select id from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001' order by numero desc limit 1), p_acao, p_dados) $$;

-- salvar: cria, é idempotente, recusa duplicado, excesso, kit, SKU sem anúncio e de outra org
select pg_temp.afirmar((pg_temp.salvar('[{"codigo":"09810001","quantidade":5}]')->>'numero')::int = 1, 'primeiro plano é o nº 1');
select pg_temp.salvar('[{"codigo":"09810001","quantidade":5}]');
select pg_temp.afirmar((select count(*) = 1 and max(item_externo_id) = 'MLB9801' from public.envios_full_itens where codigo = '09810001'), 'repetir não duplica e grava o número do anúncio');
select pg_temp.recusa($q$select pg_temp.salvar('[{"codigo":"09810001","quantidade":4}]')$q$, 'já está no plano nº 1');
select pg_temp.recusa($q$select pg_temp.salvar('[{"codigo":"09810002","quantidade":4}]')$q$, 'tem 3 em casa');
select pg_temp.recusa($q$select pg_temp.salvar('[{"codigo":"09810003","quantidade":1}]')$q$, 'número de anúncio único');
select pg_temp.recusa($q$select pg_temp.salvar('[{"codigo":"09830001","quantidade":1}]')$q$, 'não encontrado');
-- anúncio com as variações dentro do mesmo número
select pg_temp.salvar('[{"codigo":"09810002","quantidade":3},{"codigo":"09820001","quantidade":2}]');
select pg_temp.afirmar((select item_externo_id = 'MLB9809' from public.envios_full_itens where codigo = '09820001'), 'anúncio com variações internas');

-- quem olhava outro rascunho não grava neste
select pg_temp.recusa($q$select public.envio_full_salvar('98000000-0000-0000-0000-000000000001', '98000000-0000-0000-0000-000000000101', null, '[{"codigo":"09810002","quantidade":1}]')$q$, 'O rascunho mudou');

-- rascunho não separa; reservar exige a versão vista e estoque
select pg_temp.recusa($q$select pg_temp.acao('separar', '{"itens":[{"codigo":"09810001","quantidade":5}],"valor":true}')$q$, 'Reserve o plano antes');
select pg_temp.recusa($q$select pg_temp.acao('reservar', '{"versao":1}')$q$, 'mudou enquanto');
select pg_temp.ajustar(2);
select pg_temp.recusa($q$select pg_temp.acao('reservar', jsonb_build_object('versao', (select max(versao) from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001')))$q$, 'Falta estoque em casa');
select pg_temp.ajustar(10);
-- anúncio republicado com outro número: a lista salva não vale mais
update public.anuncios_externos_itens set item_externo_id = 'MLB9899' where org_id = '98000000-0000-0000-0000-000000000001' and sku = '09810001';
select pg_temp.recusa($q$select pg_temp.acao('reservar', jsonb_build_object('versao', (select max(versao) from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001')))$q$, 'O número do anúncio mudou');
select pg_temp.acao('anuncios', pg_temp.visto());
select pg_temp.afirmar((select item_externo_id = 'MLB9899' from public.envios_full_itens where codigo = '09810001'), 'número atualizado no plano');
update public.anuncios_externos_itens set item_externo_id = 'MLB9801' where org_id = '98000000-0000-0000-0000-000000000001' and sku = '09810001';
select pg_temp.acao('anuncios', pg_temp.visto());
select pg_temp.acao('reservar', jsonb_build_object('versao', (select max(versao) from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001')));

-- ADR-0236: reservar põe os SKUs na fila do estoque; rascunho não punha
select pg_temp.afirmar(pg_temp.fila() = '09810001,09810002,09820001', 'reservar marca os SKUs do plano');
select pg_temp.fila_feita();
-- já reservado: repetir com a versão vista é inofensivo, com outra é recusa
select pg_temp.acao('reservar', jsonb_build_object('versao', (select max(versao) from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001')));
select pg_temp.recusa($q$select pg_temp.acao('reservar', '{"versao":1}')$q$, 'mudou enquanto');

-- reservado: outro plano não leva a mesma peça; só diminui; quantidade vista é a atual
select pg_temp.recusa($q$select pg_temp.salvar('[{"codigo":"09810001","quantidade":1}]')$q$, 'já está no plano nº 1');
select pg_temp.recusa($q$select pg_temp.acao('quantidade', pg_temp.visto() || '{"codigo":"09810001","para":6}')$q$, 'só diminui');
select pg_temp.recusa($q$select pg_temp.acao('quantidade', pg_temp.visto() || '{"codigo":"09810001","para":4,"status":"rascunho"}')$q$, 'enquanto você digitava');
select pg_temp.recusa($q$select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":5,"anuncio":"MLB9801"}],"valor":true}')$q$, 'número do envio');
select pg_temp.recusa($q$select pg_temp.acao('remessa', '{"numero":"12a"}')$q$, 'só números');
select pg_temp.acao('remessa', '{"numero":"123"}');
select pg_temp.recusa($q$select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":5,"anuncio":"MLB9801"}],"valor":true,"remessa":"123"}')$q$, 'antes de conferir');
create temp table visto_antes as select pg_temp.visto() as v;
select pg_temp.acao('separar', '{"itens":[{"codigo":"09810001","quantidade":5}],"valor":true}');
-- cancelar ou mudar quantidade com a tela de antes da separação é recusa
select pg_temp.recusa($q$select pg_temp.acao('cancelar', (select v from visto_antes))$q$, 'mudou enquanto');
select pg_temp.recusa($q$select pg_temp.acao('quantidade', (select v from visto_antes) || '{"codigo":"09810001","para":4}')$q$, 'enquanto você digitava');
select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":5,"anuncio":"MLB9801"}],"valor":true,"remessa":"123"}');
select pg_temp.afirmar((select conferido_em is not null and conferido_por = '98000000-0000-0000-0000-000000000101' from public.envios_full_itens where codigo = '09810001' and aberto), 'conferido');
-- anúncio atualizado por outra pessoa: tela velha não confere
select pg_temp.recusa($q$select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":5,"anuncio":"MLB9899"}],"valor":true,"remessa":"123"}')$q$, 'foi atualizado');
-- tirar um item muda o envio no ML: o resto é conferido de novo
select pg_temp.acao('quantidade', pg_temp.visto() || '{"codigo":"09820001","para":0}');
select pg_temp.afirmar((select conferido_em is null and separado_em is not null from public.envios_full_itens where codigo = '09810001' and aberto), 'tirar item desfaz a conferência do resto');
select pg_temp.afirmar(pg_temp.fila() = '09820001', 'item tirado volta para a venda');
select pg_temp.fila_feita();
select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":5,"anuncio":"MLB9801"}],"valor":true,"remessa":"123"}');
-- venda no meio: separar de novo recusa
select pg_temp.ajustar(4);
select pg_temp.recusa($q$select pg_temp.acao('separar', '{"itens":[{"codigo":"09810001","quantidade":5}],"valor":true}')$q$, 'em casa e o plano pede');
-- diminuir desfaz a conta e a conferência só da linha
select pg_temp.acao('quantidade', pg_temp.visto() || '{"codigo":"09810001","para":4}');
select pg_temp.afirmar((select separado_em is null and conferido_em is null and quantidade = 4 from public.envios_full_itens where codigo = '09810001' and aberto), 'quantidade nova exige contar de novo');
select pg_temp.afirmar(pg_temp.fila() = '09810001', 'quantidade nova vai para a fila');
select pg_temp.fila_feita();
-- trocar o número do envio desfaz a conferência
select pg_temp.acao('separar', '{"itens":[{"codigo":"09810001","quantidade":4}],"valor":true}');
select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":4,"anuncio":"MLB9801"}],"valor":true,"remessa":"123"}');
select pg_temp.recusa($q$select pg_temp.acao('remessa', '{"numero":"124"}')$q$, 'Outra pessoa pôs o envio 123');
select pg_temp.acao('remessa', '{"numero":"124","remessa":"123"}');
-- tela velha não confere contra o envio trocado
select pg_temp.recusa($q$select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":4,"anuncio":"MLB9801"}],"valor":true,"remessa":"123"}')$q$, 'número do envio mudou para 124');
select pg_temp.afirmar((select conferido_em is null and separado_em is not null from public.envios_full_itens where codigo = '09810001' and aberto), 'número novo exige conferir de novo');
-- outra org não alcança o plano
select pg_temp.recusa($q$select public.envio_full_acao('98000000-0000-0000-0000-000000000002', '98000000-0000-0000-0000-000000000102',
  (select id from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001'), 'cancelar', '{}')$q$, 'Plano não encontrado');

-- cancelar solta as peças; próximo plano é o nº 2 e o número do envio pode ser reusado
select pg_temp.recusa($q$select pg_temp.acao('cancelar', '{"status":"rascunho","versao":3,"remessa":null}')$q$, 'mudou enquanto');
select pg_temp.acao('cancelar', (select jsonb_build_object('status', status, 'versao', versao, 'remessa', remessa_ml) from public.envios_full
  where org_id = '98000000-0000-0000-0000-000000000001'));
select pg_temp.afirmar(pg_temp.fila() = '09810001,09810002', 'cancelar devolve à venda');
select pg_temp.fila_feita();
select pg_temp.afirmar((pg_temp.salvar('[{"codigo":"09810001","quantidade":1}]')->>'numero')::int = 2, 'peça solta entra no plano nº 2');
-- diferença de estoque avisada e aberta: o reenvio escreveria por cima do ML
insert into public.estoque_divergencias (org_id, codigo_pai, codigo, item_externo_id, saldo_local, saldo_ml, primeira_rodada, ultima_rodada, avisada_em)
values ('98000000-0000-0000-0000-000000000001', '09810000', '09810001', 'MLB9801', 4, 2, now(), now(), now());
select pg_temp.recusa($q$select pg_temp.acao('reservar', '{"versao":2}')$q$, 'diferente do Mercado Livre: Blusa teste Preto P');
update public.estoque_divergencias set resolvida_em = now(), resolucao = 'igualou' where org_id = '98000000-0000-0000-0000-000000000001';
select pg_temp.acao('reservar', '{"versao":2}');
select pg_temp.acao('remessa', '{"numero":"124"}');
select pg_temp.afirmar((select remessa_ml = '124' from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001' and numero = 2), 'número de plano cancelado pode ser reusado');
-- despachar: conferido, sem falta, fila vazia e a tela em dia
select pg_temp.recusa($q$select pg_temp.despachar(true)$q$, 'Confira todos os itens');
select pg_temp.acao('separar', '{"itens":[{"codigo":"09810001","quantidade":1}],"valor":true}');
select pg_temp.acao('conferir', '{"itens":[{"codigo":"09810001","quantidade":1,"anuncio":"MLB9801"}],"valor":true,"remessa":"124"}');
select pg_temp.recusa($q$select pg_temp.despachar(true)$q$, 'ainda estão saindo da venda');
-- na fila não basta: precisa da confirmação do envio
update public.envios_full_push set enfileirado_em = now() where org_id = '98000000-0000-0000-0000-000000000001';
select pg_temp.recusa($q$select pg_temp.despachar(true)$q$, 'ainda estão saindo da venda');
select pg_temp.fila_feita();
select pg_temp.recusa($q$select pg_temp.despachar(true, '{"versao":1}')$q$, 'mudou enquanto');
select pg_temp.recusa($q$select pg_temp.despachar(false)$q$, 'não está despachado');
select pg_temp.ajustar(0);
select pg_temp.recusa($q$select pg_temp.despachar(true)$q$, 'Falta estoque em casa');
select pg_temp.ajustar(4);
select pg_temp.despachar(true);
select pg_temp.afirmar((select status = 'despachado' and despachado_por is not null and despachado_em is not null from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001' and numero = 2), 'despachado');
select pg_temp.afirmar(pg_temp.fila() = '', 'despachar não muda a venda');
-- despachado não muda por caminho nenhum
select pg_temp.recusa($q$select pg_temp.acao('cancelar', pg_temp.visto())$q$, 'já foi despachado');
select pg_temp.recusa($q$select pg_temp.acao('reservar', pg_temp.visto())$q$, 'já foi despachado');
select pg_temp.recusa($q$select pg_temp.acao('quantidade', pg_temp.visto() || '{"codigo":"09810001","para":3}')$q$, 'já foi despachado');
select pg_temp.recusa($q$select pg_temp.acao('separar', '{"itens":[{"codigo":"09810001","quantidade":1}],"valor":false}')$q$, 'Reserve o plano antes');
select pg_temp.recusa($q$delete from public.envios_full_itens where codigo = '09810001' and aberto$q$, 'já foi despachado');
select pg_temp.recusa($q$select pg_temp.salvar('[{"codigo":"09810001","quantidade":1}]')$q$, 'já está no plano nº 2');
-- kit com variação não nasce sobre peça reservada ou despachada
select pg_temp.afirmar(public.kit_variacao_base_em_kit('98000000-0000-0000-0000-000000000001', array['09810001']) like 'SKU reservado%', 'base reservada');
select pg_temp.afirmar(public.kit_variacao_base_em_kit('98000000-0000-0000-0000-000000000001', array['09820001']) is null, 'base livre');
select pg_temp.despachar(false);
select pg_temp.afirmar(pg_temp.visto()->>'status' = 'reservado' and pg_temp.fila() = '', 'desfazer volta para reservado sem mexer na venda');
select pg_temp.despachar(true);
-- a trava vale no banco, sem depender da função
insert into public.envios_full (org_id, numero, status, criado_em) values ('98000000-0000-0000-0000-000000000001', 0, 'reservado', now());
select pg_temp.recusa($q$insert into public.envios_full_itens (envio_id, org_id, codigo, codigo_pai, produto, item_externo_id, quantidade)
  select id, org_id, '09810001', '09810000', 'x', 'MLB1', 1 from public.envios_full where org_id = '98000000-0000-0000-0000-000000000001' and numero = 0$q$, 'envios_full_itens_um_plano');

-- acesso
do $$
declare f text;
begin
  foreach f in array array['public.envio_full_salvar(uuid, uuid, uuid, jsonb)', 'public.envio_full_acao(uuid, uuid, uuid, text, jsonb)', 'public.envio_full_despachar(uuid, uuid, uuid, boolean, jsonb)'] loop
    perform pg_temp.afirmar(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
      and not has_function_privilege('anon', f, 'execute'), f || ': execute só service_role');
  end loop;
  perform pg_temp.afirmar(not has_function_privilege('service_role', 'public.envio_full_saldo(uuid, text)', 'execute'), 'saldo é peça interna');
  perform pg_temp.afirmar(not has_function_privilege('service_role', 'public.envio_full_anuncio(uuid, text, text)', 'execute')
    and has_function_privilege('authenticated', 'public.envio_full_situacao_atual()', 'execute')
    and not has_function_privilege('anon', 'public.envio_full_situacao_atual()', 'execute'), 'acesso das leituras');
  perform pg_temp.afirmar(not has_table_privilege('authenticated', 'public.envios_full', 'insert,update,delete,truncate')
    and not has_table_privilege('authenticated', 'public.envios_full_itens', 'insert,update,delete,truncate'), 'tabelas só leitura');
  perform pg_temp.afirmar(not has_table_privilege('authenticated', 'public.envios_full_push', 'select,insert,update,delete,truncate')
    and not has_table_privilege('anon', 'public.envios_full_push', 'select,insert,update,delete,truncate')
    and has_function_privilege('authenticated', 'public.envio_full_reservas()', 'execute')
    and not has_function_privilege('anon', 'public.envio_full_reservas()', 'execute'), 'fila fechada e reserva só para quem entrou');
end $$;
-- diferença aberta compara com o vendável: casa 4, 1 no caminhão
insert into public.estoque_divergencias (org_id, codigo_pai, codigo, item_externo_id, saldo_local, saldo_ml, primeira_rodada, ultima_rodada, avisada_em)
values ('98000000-0000-0000-0000-000000000001', '09810000', '09810001', 'MLB9801', 3, 3, now(), now(), now()),
       ('98000000-0000-0000-0000-000000000001', '09810000', '09810001', 'MLB9802', 3, 4, now(), now(), now());
select set_config('request.jwt.claims', '{"sub":"98000000-0000-0000-0000-000000000102","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.envios_full) <> 0 or (select count(*) from public.envios_full_itens) <> 0 then raise exception 'FALHA: org B lê plano da org A'; end if;
  if public.envio_full_situacao_atual() <> '{}'::jsonb then raise exception 'FALHA: org B lê estoque da org A'; end if;
  if (select count(*) from public.envio_full_reservas()) <> 0 then raise exception 'FALHA: org B lê reserva da org A'; end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"98000000-0000-0000-0000-000000000101","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.envios_full) <> 3 then raise exception 'FALHA: org A não lê os próprios planos'; end if;
  if public.envio_full_situacao_atual() <> '{"09810001": {"estoque": 4, "anuncio": "MLB9801"}}'::jsonb then raise exception 'FALHA: estoque atual %', public.envio_full_situacao_atual(); end if;
  if (select string_agg(codigo || ':' || quantidade, ',') from public.envio_full_reservas()) is distinct from '09810001:1' then raise exception 'FALHA: reservas da org A'; end if;
  if (select string_agg(item_externo_id || ':' || saldo_local, ',') from public.estoque_divergencias_abertas()) is distinct from 'MLB9802:3' then raise exception 'FALHA: divergência não usa o vendável'; end if;
end $$;
reset role;
-- módulo desligado: nem os próprios planos
update public.organizations set modulos_habilitados = array['estoque'] where id = '98000000-0000-0000-0000-000000000001';
set local role authenticated;
do $$ begin
  if (select count(*) from public.envios_full) <> 0 or (select count(*) from public.envios_full_itens) <> 0 or public.envio_full_situacao_atual() <> '{}'::jsonb
    then raise exception 'FALHA: leitura com o módulo desligado'; end if;
end $$;
reset role;
rollback;
