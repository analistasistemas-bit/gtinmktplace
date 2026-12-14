\set ON_ERROR_STOP on
-- ADR-0200 (emenda 14/12): o ML reaproveita o user product de kit encerrado ao criar um kit igual. O vínculo do filho novo
-- cede o UP só do filho retirado de kit encerrado (mesma org), na mesma transação; dono vivo ou de outra org barra.
-- Fixtures só dentro da transação desfeita (scripts/teste-sql-desfeito.py), em orgs próprias.
begin;

insert into public.organizations (id, nome, slug, modulos_habilitados, is_test) values
  ('97500000-0000-0000-0000-000000000001', 'Vínculo A', 'kit-vinculo-a-teste', array['kit_variacao'], true),
  ('97500000-0000-0000-0000-000000000002', 'Vínculo B', 'kit-vinculo-b-teste', array['kit_variacao'], true);
insert into auth.users (id, email, raw_user_meta_data) values
  ('97500000-0000-0000-0000-000000000101', 'kit-vinculo-a@teste.local', '{"org_id":"97500000-0000-0000-0000-000000000001"}'::jsonb),
  ('97500000-0000-0000-0000-000000000102', 'kit-vinculo-b@teste.local', '{"org_id":"97500000-0000-0000-0000-000000000002"}'::jsonb);

create temp table ctx on commit drop as
select '97500000-0000-0000-0000-000000000001'::uuid a, '97500000-0000-0000-0000-000000000002'::uuid b,
       '97500000-0000-0000-0000-000000000101'::uuid ua, '97500000-0000-0000-0000-000000000102'::uuid ub;
grant select on ctx to service_role;

create function pg_temp.afirmar(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'FALHA: %', p_msg; end if;
end $$;

-- Kits: E (encerrado) e P (publicado) em A; EB (encerrado) em B. Raízes: velha (kit E), nova (kit novo), da P e de B.
do $$
declare c record;
begin
  select * into c from ctx;
  insert into public.kits_variacao (id, org_id, codigo_pai_base, codigo_pai_kit, pecas_por_kit, preco, status, chave_cadastro) values
    ('97500000-0000-0000-0000-000000000401', c.a, '09960000', '09961000', 2, 80, 'encerrado', gen_random_uuid()),
    ('97500000-0000-0000-0000-000000000402', c.a, '09960000', '09962000', 2, 80, 'publicado', gen_random_uuid()),
    ('97500000-0000-0000-0000-000000000403', c.b, '09960000', '09961000', 2, 80, 'encerrado', gen_random_uuid());
  insert into public.kit_variacao_skus (org_id, kit_id, codigo, tamanho, cores, rotulo_cor) values
    (c.a, '97500000-0000-0000-0000-000000000401', '09961001', 'M', array['Azul'], 'Azul'),
    (c.a, '97500000-0000-0000-0000-000000000402', '09962001', 'M', array['Azul'], 'Azul'),
    (c.a, '97500000-0000-0000-0000-000000000402', '09962002', 'M', array['Verde'], 'Verde'),
    (c.b, '97500000-0000-0000-0000-000000000403', '09961001', 'M', array['Azul'], 'Azul');
  insert into public.anuncios_externos (id, user_id, org_id, canal, codigo_pai) values
    ('97500000-0000-0000-0000-000000000501', c.ua, c.a, 'mercado_livre', '09961000'),
    ('97500000-0000-0000-0000-000000000502', c.ua, c.a, 'mercado_livre', '09963000'),
    ('97500000-0000-0000-0000-000000000503', c.ua, c.a, 'mercado_livre', '09962000'),
    ('97500000-0000-0000-0000-000000000504', c.ub, c.b, 'mercado_livre', '09961000');
  insert into public.anuncios_externos_itens (anuncio_externo_id, org_id, sku, item_externo_id, user_product_id, status, retirado) values
    ('97500000-0000-0000-0000-000000000501', c.a, '09961001', 'MLB-VELHO', 'UP-1', 'pausado', true),   -- encerrado: cede
    ('97500000-0000-0000-0000-000000000503', c.a, '09962001', 'MLB-VIVO', 'UP-2', 'ativo', false),     -- vivo: barra
    ('97500000-0000-0000-0000-000000000503', c.a, '09962002', 'MLB-RET', 'UP-3', 'pausado', true),     -- retirado de kit vivo
    ('97500000-0000-0000-0000-000000000504', c.b, '09961001', 'MLB-B', 'UP-4', 'pausado', true);       -- outra org
end $$;

do $$
declare f text := 'public.kit_vincular_filho(uuid, uuid, text, text, text, text, text)';
begin
  perform pg_temp.afirmar(not has_function_privilege('anon', f, 'execute'), f || ' exposta a anon');
  perform pg_temp.afirmar(not has_function_privilege('authenticated', f, 'execute'), f || ' exposta a authenticated');
  perform pg_temp.afirmar(not has_function_privilege('public', f, 'execute'), f || ' exposta a public');
  perform pg_temp.afirmar(has_function_privilege('service_role', f, 'execute'), f || ' sem service_role');
end $$;

set local role service_role;
do $$
declare c record; r jsonb; nova constant uuid := '97500000-0000-0000-0000-000000000502';
begin
  select * into c from ctx;

  -- UP de filho retirado de kit encerrado: cede e grava o novo. A linha velha guarda MLB e SKU (vendas e estornos tardios).
  r := public.kit_vincular_filho(c.a, nova, '09963001', 'MLB-NOVO', 'UP-1', 'FAM-1', 'https://p/novo');
  perform pg_temp.afirmar((r->>'ok')::boolean, 'cessão falhou: ' || r::text);
  perform pg_temp.afirmar((select user_product_id is null and item_externo_id = 'MLB-VELHO' and sku = '09961001' and retirado
                           from public.anuncios_externos_itens where item_externo_id = 'MLB-VELHO'), 'linha velha não preservada');
  perform pg_temp.afirmar((select item_externo_id = 'MLB-NOVO' and family_id = 'FAM-1' and status = 'ativo' and not retirado
                                  and permalink = 'https://p/novo'
                           from public.anuncios_externos_itens where user_product_id = 'UP-1'), 'filho novo');

  -- Repetição (retomada da saga): idempotente.
  r := public.kit_vincular_filho(c.a, nova, '09963001', 'MLB-NOVO', 'UP-1', 'FAM-1', 'https://p/novo');
  perform pg_temp.afirmar((r->>'ok')::boolean, 'repetição: ' || r::text);
  perform pg_temp.afirmar((select count(*) from public.anuncios_externos_itens where anuncio_externo_id = nova) = 1, 'duplicou o filho');

  -- Dono vivo: barra sem gravar.
  r := public.kit_vincular_filho(c.a, nova, '09963002', 'MLB-X', 'UP-2', 'FAM-1', null);
  perform pg_temp.afirmar(r->>'motivo' = 'up_com_outro_dono', 'dono vivo cedeu: ' || r::text);
  perform pg_temp.afirmar((select user_product_id = 'UP-2' from public.anuncios_externos_itens where item_externo_id = 'MLB-VIVO'), 'UP do vivo mexido');
  perform pg_temp.afirmar(not exists (select 1 from public.anuncios_externos_itens where sku = '09963002'), 'gravou com dono vivo');

  -- Retirado de kit não encerrado: barra.
  r := public.kit_vincular_filho(c.a, nova, '09963002', 'MLB-X', 'UP-3', 'FAM-1', null);
  perform pg_temp.afirmar(r->>'motivo' = 'up_com_outro_dono', 'retirado de kit vivo cedeu: ' || r::text);

  -- Dono em outra org: nunca cede.
  r := public.kit_vincular_filho(c.a, nova, '09963002', 'MLB-X', 'UP-4', 'FAM-1', null);
  perform pg_temp.afirmar(r->>'motivo' = 'up_com_outro_dono', 'outra org cedeu: ' || r::text);
  perform pg_temp.afirmar((select user_product_id = 'UP-4' from public.anuncios_externos_itens where item_externo_id = 'MLB-B'), 'UP de B mexido');

  -- Raiz de outra org: recusa.
  r := public.kit_vincular_filho(c.a, '97500000-0000-0000-0000-000000000504', '09963003', 'MLB-Y', 'UP-9', 'FAM-1', null);
  perform pg_temp.afirmar(r->>'motivo' = 'raiz_de_outra_org', 'raiz de outra org: ' || r::text);
end $$;

rollback;
