-- ADR-0200 (emenda 14/12): vínculo do filho de kit criado pela saga quando o ML reaproveita o user product.
-- Bug: kit 00000436 (Zaven) refeito igual ao 00000315 (encerrado 22/11). O CREATE do SKU 00000437 caiu no UP do item
-- fechado do 00000316; a linha retirada dele ainda guardava o UP e o upsert do filho bateu no índice único global.
-- Regra: na mesma transação, cede o UP só de filho retirado de kit com variação ENCERRADO da mesma org (o encerramento
-- só conclui com todos os itens do UP fechados e confirmados no ML) e grava o filho novo. Dono vivo, retirado de kit
-- não encerrado ou de outra org barra (`up_com_outro_dono`). A linha cedida guarda MLB e SKU: vendas e estornos tardios
-- acham o SKU pelo MLB.
create or replace function public.kit_vincular_filho(
  p_org uuid, p_raiz uuid, p_sku text, p_item text, p_up text, p_family text, p_permalink text
) returns jsonb language plpgsql set search_path = ''
as $$
begin
  perform 1 from public.anuncios_externos where id = p_raiz and org_id = p_org for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'raiz_de_outra_org');
  end if;

  -- Trava os donos atuais do UP antes de decidir (o índice único barra quem chegar depois).
  perform 1 from public.anuncios_externos_itens where user_product_id = p_up order by id for update;
  if exists (
    select 1 from public.anuncios_externos_itens i
    where i.user_product_id = p_up
      and not (i.anuncio_externo_id = p_raiz and i.sku = p_sku)
      and not (i.org_id = p_org and i.retirado and i.item_externo_id is distinct from p_item
               and exists (select 1 from public.kit_variacao_skus s join public.kits_variacao k on k.id = s.kit_id and k.org_id = s.org_id
                           where s.org_id = p_org and s.codigo = i.sku and k.status = 'encerrado'))
  ) then
    return jsonb_build_object('ok', false, 'motivo', 'up_com_outro_dono');
  end if;

  update public.anuncios_externos_itens set user_product_id = null, atualizado_em = now()
  where user_product_id = p_up and org_id = p_org and retirado
    and not (anuncio_externo_id = p_raiz and sku = p_sku);

  insert into public.anuncios_externos_itens
    (anuncio_externo_id, org_id, sku, item_externo_id, user_product_id, family_id, permalink, status)
  values (p_raiz, p_org, p_sku, p_item, p_up, p_family, p_permalink, 'ativo')
  on conflict (anuncio_externo_id, sku) do update
    set org_id = excluded.org_id, item_externo_id = excluded.item_externo_id, user_product_id = excluded.user_product_id,
        family_id = excluded.family_id, permalink = excluded.permalink, status = excluded.status, atualizado_em = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.kit_vincular_filho(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.kit_vincular_filho(uuid, uuid, text, text, text, text, text) to service_role;
