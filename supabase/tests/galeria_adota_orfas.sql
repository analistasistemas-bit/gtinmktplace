\set ON_ERROR_STOP on
-- ADR-0201, emenda (q): apagar o anúncio marca a origem da galeria; o anúncio recriado do mesmo produto
-- (mesma chave e partição) adota o conjunto pela RPC, uma vez. Usa um anúncio real com roteiro, numa transação
-- sempre desfeita. Rodar:
--   python3 scripts/teste-sql-desfeito.py supabase/tests/galeria_adota_orfas.sql \
--     supabase/migrations/20261211134059_galeria_adota_orfas_na_republicacao.sql
begin;
set local lock_timeout = '5s';
do $$
declare
  v_ae public.anuncios_externos%rowtype;
  v_fam uuid;
  v_rot uuid;
  v_img int;
  v_p1 uuid;
  v_sem_mlb uuid;
  v_novo uuid;
  v_n int;
begin
  if has_function_privilege('authenticated', 'public.galeria_adotar_orfas(uuid, uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.galeria_adotar_orfas(uuid, uuid, uuid)', 'execute') then
    raise exception 'anon/authenticated executam galeria_adotar_orfas';
  end if;
  if has_table_privilege('authenticated', 'public.galeria_orfas', 'select') then
    raise exception 'authenticated lê galeria_orfas';
  end if;
  select a.* into v_ae from public.anuncios_externos a
   where a.canal = 'mercado_livre' and a.particao = 0
     and exists (select 1 from public.galeria_roteiros r join public.familias f on f.id = r.familia_id
                  where r.anuncio_externo_id = a.id and f.org_id = a.org_id and f.codigo_pai = a.codigo_pai)
     and not exists (select 1 from public.galeria_aplicacoes x where x.anuncio_externo_id = a.id
                      and x.status in ('em_andamento', 'abortando', 'revertendo'))
   limit 1;
  if v_ae.id is null then raise exception 'sem anúncio com galeria para o teste'; end if;
  select r.id, r.familia_id into v_rot, v_fam from public.galeria_roteiros r
   where r.anuncio_externo_id = v_ae.id order by r.versao desc limit 1;
  select count(*) into v_img from public.galeria_imagens where anuncio_externo_id = v_ae.id and familia_id = v_fam;

  -- "Corrigir e republicar": o anúncio some, a família fica.
  delete from public.anuncios_externos where id = v_ae.id;
  if (select anuncio_origem_id from public.galeria_roteiros where id = v_rot) is distinct from v_ae.id
     or (select anuncio_externo_id from public.galeria_roteiros where id = v_rot) is not null then
    raise exception 'origem não marcada antes do SET NULL';
  end if;

  -- Partição 1 não adota; anúncio sem MLB não adota; outra família não adota.
  insert into public.anuncios_externos (org_id, user_id, canal, codigo_pai, particao, status, item_externo_id)
    values (v_ae.org_id, v_ae.user_id, 'mercado_livre', v_ae.codigo_pai, 1, 'publicado', 'MLB0TESTE1') returning id into v_p1;
  if public.galeria_adotar_orfas(v_ae.org_id, v_p1, v_fam) <> 0 then raise exception 'partição 1 adotou'; end if;
  delete from public.anuncios_externos where id = v_p1;
  insert into public.anuncios_externos (org_id, user_id, canal, codigo_pai, particao, status)
    values (v_ae.org_id, v_ae.user_id, 'mercado_livre', v_ae.codigo_pai, 0, 'pendente') returning id into v_sem_mlb;
  if public.galeria_adotar_orfas(v_ae.org_id, v_sem_mlb, v_fam) <> 0 then raise exception 'anúncio sem MLB adotou'; end if;
  update public.anuncios_externos set item_externo_id = 'MLB0TESTE2', status = 'publicado' where id = v_sem_mlb;
  v_novo := v_sem_mlb;
  if public.galeria_adotar_orfas(v_ae.org_id, v_novo, gen_random_uuid()) <> 0 then raise exception 'outra família adotou'; end if;
  if public.galeria_adotar_orfas(gen_random_uuid(), v_novo, v_fam) <> 0 then raise exception 'outra org adotou'; end if;

  if public.galeria_adotar_orfas(v_ae.org_id, v_novo, v_fam) < 1 then raise exception 'não adotou'; end if;
  if (select anuncio_externo_id from public.galeria_roteiros where id = v_rot) is distinct from v_novo then
    raise exception 'roteiro não foi para o anúncio novo';
  end if;
  select count(*) into v_n from public.galeria_imagens where anuncio_externo_id = v_novo;
  if v_n <> v_img then raise exception 'imagens adotadas: % de %', v_n, v_img; end if;
  if exists (select 1 from public.galeria_pedidos where roteiro_id = v_rot and anuncio_externo_id is null) then
    raise exception 'pedido do roteiro ficou órfão';
  end if;
  if public.galeria_adotar_orfas(v_ae.org_id, v_novo, v_fam) <> 0 then raise exception 'segunda chamada não é idempotente'; end if;
end $$;

-- "Remover": a família vigente do anúncio novo não é a da órfã (a antiga foi apagada) → nada é adotado.
do $$
declare
  v_ae public.anuncios_externos%rowtype;
  v_novo uuid;
begin
  select a.* into v_ae from public.anuncios_externos a
   where a.canal = 'mercado_livre' and a.particao = 0 and a.item_externo_id not like 'MLB0TESTE%'
     and exists (select 1 from public.galeria_roteiros r where r.anuncio_externo_id = a.id)
     and not exists (select 1 from public.galeria_aplicacoes x where x.anuncio_externo_id = a.id
                      and x.status in ('em_andamento', 'abortando', 'revertendo'))
   limit 1;
  if v_ae.id is null then return; end if;
  delete from public.anuncios_externos where id = v_ae.id;
  insert into public.anuncios_externos (org_id, user_id, canal, codigo_pai, particao, status, item_externo_id)
    values (v_ae.org_id, v_ae.user_id, 'mercado_livre', v_ae.codigo_pai, 0, 'publicado', 'MLB0TESTE3') returning id into v_novo;
  if public.galeria_adotar_orfas(v_ae.org_id, v_novo, gen_random_uuid()) <> 0 then raise exception 'adotou depois de Remover'; end if;
end $$;
rollback;
