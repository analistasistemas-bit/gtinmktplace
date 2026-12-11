-- ADR-0201, emenda (q): o anúncio novo do mesmo produto adota a galeria que ficou órfã.
--
-- "Corrigir e republicar" (preparar_republicacao) e "Remover" apagam anuncios_externos; a FK `on delete set null`
-- deixa a galeria com anúncio nulo (só histórico). Duas partes:
-- 1. Ao apagar (no BEFORE DELETE que já existe, antes do SET NULL): as linhas da galeria do anúncio ganham
--    anuncio_origem_id = id apagado, e galeria_orfas guarda a chave dele (org, canal, codigo_pai, partição).
--    Não depende de família: "Remover" apaga as famílias antes.
-- 2. galeria_adotar_orfas(org, anúncio, família vigente): só service_role, idempotente, chamada pelas edges da
--    galeria ao carregar o anúncio (fora da publicação). Escopo: "Corrigir e republicar", que recria o anúncio da
--    MESMA família. Só adota em anúncio já publicado (com MLB) e ainda sem roteiro, da origem mais recente com a
--    mesma chave e partição; move só linhas da família vigente: roteiros, imagens, pedidos e, sem sobrescrever o
--    que o destino já tiver, referências, fatos e leituras de etiqueta. Depois de "Remover" (família apagada) nada é
--    adotado: o roteiro de uma família que não existe nunca vale. Aplicações e vínculos imagem↔MLB ficam como
--    histórico (apontam MLBs que não existem mais): no anúncio novo as imagens aprovadas aparecem "para aplicar".

begin;
set local lock_timeout = '5s';   -- DDL nas tabelas da galeria em produção: falha rápido em vez de esperar (deploy repete)
-- Mesma ordem dos caminhos de produção (reserva/reenvio leem pedidos antes de imagens e roteiros): sem deadlock.
lock table public.galeria_pedidos, public.galeria_imagens, public.galeria_roteiros, public.galeria_referencias,
  public.galeria_fatos, public.galeria_leituras_etiqueta in access exclusive mode;

create table public.galeria_orfas (
  anuncio_antigo uuid primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  canal public.canal_externo not null,
  codigo_pai text not null,
  particao integer not null,
  apagado_em timestamptz not null default now(),
  adotado_por uuid,
  adotado_em timestamptz
);
create index galeria_orfas_chave_idx on public.galeria_orfas (org_id, canal, codigo_pai, particao, apagado_em desc)
  where adotado_em is null;
alter table public.galeria_orfas enable row level security;   -- sem policy: só service_role
revoke all on table public.galeria_orfas from public, anon, authenticated;

alter table public.galeria_roteiros add column anuncio_origem_id uuid;
alter table public.galeria_imagens add column anuncio_origem_id uuid;
alter table public.galeria_pedidos add column anuncio_origem_id uuid;
alter table public.galeria_referencias add column anuncio_origem_id uuid;
alter table public.galeria_fatos add column anuncio_origem_id uuid;
alter table public.galeria_leituras_etiqueta add column anuncio_origem_id uuid;

create or replace function public.galeria_bloquear_delete_anuncio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.galeria_aplicacoes a
              where a.anuncio_externo_id = old.id and a.status in ('em_andamento', 'abortando', 'revertendo')) then
    raise exception 'galeria_em_execucao' using errcode = '55006',
      detail = 'anúncio ' || old.id || ' tem aplicação da galeria em execução; aguarde o fim ou a reversão';
  end if;
  -- Emenda (q): marca a origem antes do SET NULL da FK. Só quando há roteiro (sem roteiro não há galeria útil).
  if exists (select 1 from public.galeria_roteiros r where r.anuncio_externo_id = old.id) then
    insert into public.galeria_orfas (anuncio_antigo, org_id, canal, codigo_pai, particao)
      values (old.id, old.org_id, old.canal, old.codigo_pai, old.particao)
      on conflict (anuncio_antigo) do nothing;
    update public.galeria_roteiros set anuncio_origem_id = old.id where anuncio_externo_id = old.id;
    update public.galeria_imagens set anuncio_origem_id = old.id where anuncio_externo_id = old.id;
    update public.galeria_pedidos set anuncio_origem_id = old.id where anuncio_externo_id = old.id;
    update public.galeria_referencias set anuncio_origem_id = old.id where anuncio_externo_id = old.id;
    update public.galeria_fatos set anuncio_origem_id = old.id where anuncio_externo_id = old.id;
    update public.galeria_leituras_etiqueta set anuncio_origem_id = old.id where anuncio_externo_id = old.id;
  end if;
  return old;
end;
$$;

create function public.galeria_adotar_orfas(p_org uuid, p_anuncio uuid, p_familia uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_a record;
  v_origem uuid;
  v_n integer;
begin
  -- Checagem barata sem lock (toda carga da galeria passa aqui).
  select a.id, a.canal, a.codigo_pai, a.particao into v_a
    from public.anuncios_externos a where a.id = p_anuncio and a.org_id = p_org;
  if not found then return 0; end if;
  if not exists (select 1 from public.galeria_orfas o
                  where o.org_id = p_org and o.canal = v_a.canal and o.codigo_pai = v_a.codigo_pai
                    and o.particao = v_a.particao and o.adotado_em is null
                    and exists (select 1 from public.galeria_roteiros r where r.anuncio_origem_id = o.anuncio_antigo
                                 and r.anuncio_externo_id is null and r.familia_id = p_familia)) then
    return 0;
  end if;

  -- Há candidata: trava o destino e relê a chave sob o lock.
  select a.id, a.canal, a.codigo_pai, a.particao into v_a
    from public.anuncios_externos a where a.id = p_anuncio and a.org_id = p_org for update;
  if not found then return 0; end if;
  -- Destino publicado pelo backend (MLB na raiz ou num filho) e família vigente dele.
  if not exists (select 1 from public.anuncios_externos a where a.id = p_anuncio and a.item_externo_id is not null)
     and not exists (select 1 from public.anuncios_externos_itens i
                      where i.anuncio_externo_id = p_anuncio and i.item_externo_id is not null) then
    return 0;
  end if;
  if not exists (select 1 from public.familias f
                  where f.id = p_familia and f.org_id = p_org and f.codigo_pai = v_a.codigo_pai) then
    return 0;
  end if;
  if exists (select 1 from public.galeria_roteiros where anuncio_externo_id = p_anuncio) then
    return 0;
  end if;
  select o.anuncio_antigo into v_origem from public.galeria_orfas o
   where o.org_id = p_org and o.canal = v_a.canal and o.codigo_pai = v_a.codigo_pai and o.particao = v_a.particao
     and o.adotado_em is null
     and exists (select 1 from public.galeria_roteiros r where r.anuncio_origem_id = o.anuncio_antigo
                  and r.anuncio_externo_id is null and r.familia_id = p_familia)
   order by o.apagado_em desc limit 1
   for update;
  if v_origem is null then return 0; end if;

  update public.galeria_roteiros set anuncio_externo_id = p_anuncio
   where org_id = p_org and anuncio_externo_id is null and anuncio_origem_id = v_origem and familia_id = p_familia;
  get diagnostics v_n = row_count;
  update public.galeria_imagens set anuncio_externo_id = p_anuncio
   where org_id = p_org and anuncio_externo_id is null and anuncio_origem_id = v_origem and familia_id = p_familia;
  update public.galeria_pedidos set anuncio_externo_id = p_anuncio
   where org_id = p_org and anuncio_externo_id is null and anuncio_origem_id = v_origem and familia_id = p_familia;
  -- O destino pode já ter gravado referência, fato ou leitura (carga anterior): a dele fica, a órfã igual não entra.
  update public.galeria_referencias g set anuncio_externo_id = p_anuncio
   where g.org_id = p_org and g.anuncio_externo_id is null and g.anuncio_origem_id = v_origem and g.familia_id = p_familia
     and not exists (select 1 from public.galeria_referencias d where d.org_id = p_org and d.anuncio_externo_id = p_anuncio
                      and d.familia_id = g.familia_id and d.cor = g.cor and d.vista = g.vista and d.sha256 = g.sha256);
  update public.galeria_fatos g set anuncio_externo_id = p_anuncio
   where g.org_id = p_org and g.anuncio_externo_id is null and g.anuncio_origem_id = v_origem and g.familia_id = p_familia
     and not exists (select 1 from public.galeria_fatos d where d.org_id = p_org and d.anuncio_externo_id = p_anuncio
                      and d.familia_id = g.familia_id and d.campo = g.campo);
  update public.galeria_leituras_etiqueta g set anuncio_externo_id = p_anuncio
   where g.org_id = p_org and g.anuncio_externo_id is null and g.anuncio_origem_id = v_origem and g.familia_id = p_familia
     and not exists (select 1 from public.galeria_leituras_etiqueta d where d.org_id = p_org and d.anuncio_externo_id = p_anuncio
                      and d.familia_id = g.familia_id);
  update public.galeria_orfas set adotado_por = p_anuncio, adotado_em = now() where anuncio_antigo = v_origem;
  return v_n;
end;
$$;
revoke all on function public.galeria_adotar_orfas(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.galeria_adotar_orfas(uuid, uuid, uuid) to service_role;

commit;
