\set ON_ERROR_STOP on
-- ADR-0200 (emenda 14/12): marca de SKU que saiu de todo kit fica velha (o push comum não a avança). Na criação, peça
-- não participante refaz a marca com local == ML; peça participante (kit ativo, política ou pausa) mantém a da saga.
-- Fixtures só dentro da transação desfeita (scripts/teste-sql-desfeito.py), em org própria.
begin;

insert into public.organizations (id, nome, slug, modulos_habilitados, is_test) values
  ('97400000-0000-0000-0000-000000000001', 'Kit marca velha', 'kit-marca-velha-teste', array['kit_variacao'], true);
insert into auth.users (id, email, raw_user_meta_data) values
  ('97400000-0000-0000-0000-000000000101', 'kit-marca-velha@teste.local',
   '{"org_id":"97400000-0000-0000-0000-000000000001"}'::jsonb);
insert into public.profiles (id, org_id, is_active) values
  ('97400000-0000-0000-0000-000000000101', '97400000-0000-0000-0000-000000000001', true)
on conflict (id) do update set org_id = excluded.org_id, is_active = true;
insert into public.lotes (id, user_id, org_id, status, origem) values
  ('97400000-0000-0000-0000-000000000201', '97400000-0000-0000-0000-000000000101',
   '97400000-0000-0000-0000-000000000001', 'processando', 'manual');
insert into public.familias (id, lote_id, user_id, org_id, codigo_pai, nome_pai, operacao, origem, chave_cadastro) values
  ('97400000-0000-0000-0000-000000000301', '97400000-0000-0000-0000-000000000201',
   '97400000-0000-0000-0000-000000000101', '97400000-0000-0000-0000-000000000001',
   '09930000', 'Blusa marca', 'CREATE', 'nacional', gen_random_uuid()),
  ('97400000-0000-0000-0000-000000000302', '97400000-0000-0000-0000-000000000201',
   '97400000-0000-0000-0000-000000000101', '97400000-0000-0000-0000-000000000001',
   '09940000', 'Kit blusa marca', 'CREATE', 'nacional', gen_random_uuid());
insert into public.variacoes (familia_id, user_id, org_id, codigo, nome, cor, tamanho, preco, estoque)
select f, '97400000-0000-0000-0000-000000000101', '97400000-0000-0000-0000-000000000001', c, c, c, 'M', 50, 0
from (values
  ('97400000-0000-0000-0000-000000000301'::uuid, '09930001'),   -- P: saiu de kit encerrado, marca velha
  ('97400000-0000-0000-0000-000000000301'::uuid, '09930002'),   -- Q: participante só pela política, marca viva
  ('97400000-0000-0000-0000-000000000301'::uuid, '09930003'),   -- R: fora de kit, marca velha (adição)
  ('97400000-0000-0000-0000-000000000301'::uuid, '09930004'),   -- S: participante só pela pausa automática (adição)
  ('97400000-0000-0000-0000-000000000302'::uuid, '09940001')    -- kit
) x(f, c);

create temp table ctx on commit drop as
select '97400000-0000-0000-0000-000000000001'::uuid as org,
       '97400000-0000-0000-0000-000000000101'::uuid as usuario,
       gen_random_uuid() as chave;
grant select on ctx to service_role;

create function pg_temp.afirmar(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'FALHA: %', p_msg; end if;
end $$;

-- Marcas antigas e entradas depois delas (o push comum levou a entrada de P ao ML; a de Q é efeito pendente da saga).
do $$
declare c record; o bigint;
begin
  select * into c from ctx;
  perform public.registrar_entrada(c.org, '09930001', 5, null, null, null, c.usuario, 'kit-marca:p1');
  perform public.registrar_entrada(c.org, '09930002', 5, null, null, null, c.usuario, 'kit-marca:q1');
  perform public.registrar_entrada(c.org, '09930003', 5, null, null, null, c.usuario, 'kit-marca:r1');
  perform public.registrar_entrada(c.org, '09930004', 5, null, null, null, c.usuario, 'kit-marca:s1');
  insert into public.kit_marca_ml (org_id, codigo, ordem)
  select c.org, m.codigo, max(m.ordem) from public.estoque_movimentos m where m.org_id = c.org group by m.codigo;
  perform public.registrar_entrada(c.org, '09930001', 3, null, null, null, c.usuario, 'kit-marca:p2');
  perform public.registrar_entrada(c.org, '09930002', 2, null, null, null, c.usuario, 'kit-marca:q2');
  perform public.registrar_entrada(c.org, '09930003', 4, null, null, null, c.usuario, 'kit-marca:r2');
  perform public.registrar_entrada(c.org, '09930004', 1, null, null, null, c.usuario, 'kit-marca:s2');
  -- Q e S estavam num kit já encerrado; seguem participantes: Q pela política restrita, S pela pausa da automação.
  insert into public.kits_variacao (id, org_id, codigo_pai_base, codigo_pai_kit, pecas_por_kit, preco, status, chave_cadastro)
  values ('97400000-0000-0000-0000-000000000401', c.org, '09930000', '09950000', 2, 80, 'encerrado', gen_random_uuid());
  insert into public.kit_variacao_skus (id, org_id, kit_id, codigo, tamanho, cores, rotulo_cor)
  values ('97400000-0000-0000-0000-000000000402', c.org, '97400000-0000-0000-0000-000000000401', '09950001', 'M',
          array['Branco'], 'Branco');
  insert into public.kit_variacao_componentes (kit_sku_id, org_id, codigo, quantidade)
  values ('97400000-0000-0000-0000-000000000402', c.org, '09930002', 2),
         ('97400000-0000-0000-0000-000000000402', c.org, '09930004', 2);
  insert into public.sku_politica_kit (org_id, codigo, bloqueio_operador) values (c.org, '09930002', true);
end $$;

set local role service_role;
do $$
declare
  c record; r jsonb; oP bigint; oPvelha bigint; oQ bigint;
  kit jsonb := '{"codigo_pai_base":"09930000","codigo_pai_kit":"09940000","pecas_por_kit":2,"preco":99.9,"meta":0,"pedido_hash":"H1"}';
  skus jsonb := '[{"codigo":"09940001","tamanho":"M","cores":["Preto","Branco"],"rotulo_cor":"Preto e Branco",
                   "quantidade":2,"componentes":[{"codigo":"09930001","quantidade":1},{"codigo":"09930002","quantidade":1}]}]';
  alvos jsonb := '[{"codigo":"09930001","up_id":"UP-P","item_ids":["MLB-P"]},
                   {"codigo":"09930002","up_id":"UP-Q","item_ids":["MLB-Q"]}]';
begin
  select * into c from ctx;
  select ordem into oPvelha from public.kit_marca_ml where org_id = c.org and codigo = '09930001';
  select ordem into oQ from public.kit_marca_ml where org_id = c.org and codigo = '09930002';
  select max(ordem) into oP from public.estoque_movimentos where org_id = c.org and codigo = '09930001';

  -- P fora de kit: a marca velha não dispensa a conferência. ML 5 com local 8 recusa e não grava nada.
  r := public.kit_variacao_criar(c.org, c.chave, kit, skus, '[{"codigo":"09930001","ml":5},{"codigo":"09930002","ml":5}]', alvos);
  perform pg_temp.afirmar(r->>'motivo' = 'baseline_divergente' and r->>'codigo' like '09930001%', 'marca velha aceita: ' || r::text);
  perform pg_temp.afirmar((select ordem from public.kit_marca_ml where org_id = c.org and codigo = '09930001') = oPvelha,
    'recusa mexeu na marca');

  -- ML já com a entrada (8): cria e refaz a marca de P no último movimento. Q participante mantém a marca da saga
  -- (local 7, ML 5: os 2 são efeito pendente que a saga explica).
  r := public.kit_variacao_criar(c.org, c.chave, kit, skus, '[{"codigo":"09930001","ml":8},{"codigo":"09930002","ml":5}]', alvos);
  perform pg_temp.afirmar((r->>'ok')::boolean, 'criação falhou: ' || r::text);
  perform pg_temp.afirmar((select ordem from public.kit_marca_ml where org_id = c.org and codigo = '09930001') = oP,
    'marca de P não avançou');
  perform pg_temp.afirmar((select ordem from public.kit_marca_ml where org_id = c.org and codigo = '09930002') = oQ,
    'marca viva de Q mudou');
  perform pg_temp.afirmar((select ordem from public.kit_marca_ml where org_id = c.org and codigo = '09940001') = 0, 'marca do kit');
end $$;

-- Adição ao kit: montagem concluída; S ganha pausa da automação (participa só por ela).
reset role;
update public.kit_transferencias set estado = 'concluida' where org_id = (select org from ctx);
delete from public.kit_exclusoes where org_id = (select org from ctx);
update public.kits_variacao set status = 'publicado' where org_id = (select org from ctx) and status = 'publicando';
insert into public.kit_pausas_automaticas (org_id, codigo, item_id, transferencia_id)
select org, '09930004', 'MLB-S', (select id from public.kit_transferencias where org_id = ctx.org limit 1) from ctx;

set local role service_role;
do $$
declare
  c record; r jsonb; k uuid; v integer; mR bigint; mRvelha bigint; mS bigint;
  FK constant uuid := '97400000-0000-0000-0000-000000000302';
  novos jsonb := '[{"codigo":"09940002","tamanho":"M","cores":["Azul","Verde"],"rotulo_cor":"Azul e Verde","quantidade":1,
                    "componentes":[{"codigo":"09930003","quantidade":1},{"codigo":"09930004","quantidade":1}],
                    "variacao":{"user_id":"97400000-0000-0000-0000-000000000101","nome":"Azul e Verde","cor":"Azul e Verde",
                                "tamanho":"M","preco":99.9,"custo":40,"imagem_path":"ORG/av.jpg","ml_picture_id":"PIC-AV"}}]';
  alvos jsonb := '[{"codigo":"09930003","up_id":"UP-R","item_ids":["MLB-R"]},{"codigo":"09930004","up_id":"UP-S","item_ids":["MLB-S"]}]';
begin
  select * into c from ctx;
  select id, versao into k, v from public.kits_variacao where org_id = c.org and codigo_pai_kit = '09940000';
  select ordem into mRvelha from public.kit_marca_ml where org_id = c.org and codigo = '09930003';
  select ordem into mS from public.kit_marca_ml where org_id = c.org and codigo = '09930004';
  select max(ordem) into mR from public.estoque_movimentos where org_id = c.org and codigo = '09930003';

  -- R com marca velha: a marca não dispensa o baseline.
  r := public.kit_variacao_adicionar(c.org, k, v, FK, gen_random_uuid(), 'H1', novos, '[]', '[]', alvos);
  perform pg_temp.afirmar(r->>'motivo' = 'baseline_incompleto', 'adição sem baseline de R: ' || r::text);
  -- ML de R sem a entrada (5, local 9): recusa sem mexer na marca.
  r := public.kit_variacao_adicionar(c.org, k, v, FK, gen_random_uuid(), 'H1', novos, '[]',
    '[{"codigo":"09930003","ml":5}]', alvos);
  perform pg_temp.afirmar(r->>'motivo' = 'baseline_divergente' and r->>'codigo' like '09930003%', 'adição com marca velha: ' || r::text);
  perform pg_temp.afirmar((select ordem from public.kit_marca_ml where org_id = c.org and codigo = '09930003') = mRvelha,
    'recusa da adição mexeu na marca');
  -- ML de R igual ao local: adiciona e refaz a marca de R. S (pausa) mantém a marca com efeito pendente (local 6, ML 5).
  r := public.kit_variacao_adicionar(c.org, k, v, FK, gen_random_uuid(), 'H1', novos, '[]',
    '[{"codigo":"09930003","ml":9},{"codigo":"09930004","ml":5}]', alvos);
  perform pg_temp.afirmar((r->>'ok')::boolean, 'adição falhou: ' || r::text);
  perform pg_temp.afirmar((select ordem from public.kit_marca_ml where org_id = c.org and codigo = '09930003') = mR,
    'marca de R não avançou');
  perform pg_temp.afirmar((select ordem from public.kit_marca_ml where org_id = c.org and codigo = '09930004') = mS,
    'marca viva de S mudou');
end $$;

rollback;
