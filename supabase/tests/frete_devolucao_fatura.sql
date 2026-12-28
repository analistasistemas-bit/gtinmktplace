-- ADR-0231. Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/frete_devolucao_fatura.sql <migration>  (sempre desfeito)
do $$
declare
  v_org uuid; v_outra uuid; v_user uuid; v_antes timestamptz; v_n int; v_ids bigint[]; r record;
begin
  select org_id, user_id into v_org, v_user from public.ml_vendas where org_id is not null limit 1;
  select org_id into v_outra from public.ml_vendas where org_id is not null and org_id <> v_org limit 1;
  insert into public.ml_vendas (user_id, org_id, order_id, pack_id, shipping_id, status, tem_devolucao, date_created, atualizado_em, total_amount, canal)
  values (v_user, v_org, 991, 9900, 99000, 'cancelled', true,  now() + interval '1 day', '2020-01-01', 10, 'mercado_livre'),
         (v_user, v_org, 992, 9900, 99000, 'paid',      false, now() + interval '1 day', '2020-01-01', 10, 'mercado_livre'),
         (v_user, v_org, 993, null, null,  'cancelled', true,  now() + interval '1 day', '2020-01-01', 10, 'mercado_livre'),
         (v_user, v_org, 994, null, 99004, 'paid',      false, now() + interval '1 day', '2020-01-01', 10, 'mercado_livre');

  -- fila: envio inteiro (com o irmão pago), venda sem envio, e nada sem devolução
  select order_ids into v_ids from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 991 = any (order_ids);
  if v_ids is distinct from array[991, 992]::bigint[] then raise exception 'envio incompleto: %', v_ids; end if;
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 993 = any (order_ids);
  if v_n <> 1 then raise exception 'venda sem envio fora da fila (%)', v_n; end if;
  select count(*) into v_n from public.frete_fatura_pendentes('{}', 5000) where 994 = any (order_ids);
  if v_n <> 0 then raise exception 'venda sem devolução entrou na fila'; end if;
  select count(distinct org_id) into v_n from public.frete_fatura_pendentes('{}', 5000);
  if v_n > 1 then raise exception 'mais de uma org por chamada'; end if;
  select count(*) into v_n from public.frete_fatura_pendentes(array[v_org], 5000) where org_id = v_org;
  if v_n <> 0 then raise exception 'org excluída voltou'; end if;

  -- outra org não grava aqui
  if v_outra is not null then
    perform public.frete_fatura_gravar(v_outra, '[{"order_ids":[991,992],"cobrado":1,"cancelado":0,"devolucao":0}]');
    select count(*) into v_n from public.ml_vendas where org_id = v_org and order_id in (991, 992) and frete_fatura_lida_em is not null;
    if v_n <> 0 then raise exception 'gravou em outra org'; end if;
  end if;

  perform public.frete_fatura_gravar(v_org, '[{"order_ids":[991,992],"cobrado":41.41,"cancelado":41.41,"devolucao":0},{"order_ids":[993],"cobrado":null,"cancelado":null,"devolucao":null}]');
  select count(*) into v_n from public.ml_vendas where org_id = v_org and order_id in (991, 992)
    and frete_fatura_cobrado = 41.41 and frete_fatura_cancelado = 41.41 and frete_devolucao = 0 and atualizado_em > '2020-01-02';
  if v_n <> 2 then raise exception 'não gravou nos dois pedidos (%)', v_n; end if;
  select * into r from public.ml_vendas where org_id = v_org and order_id = 993;
  if r.frete_fatura_lida_em is null or r.frete_fatura_cobrado is not null or r.atualizado_em > '2020-01-02' then raise exception 'tentativa sem valor gravada errado'; end if;

  -- mesma leitura ou leitura vazia: valores e atualizado_em ficam
  update public.ml_vendas set atualizado_em = '2020-01-01' where org_id = v_org and order_id = 991;
  perform public.frete_fatura_gravar(v_org, '[{"order_ids":[991],"cobrado":41.41,"cancelado":41.41,"devolucao":0}]');
  perform public.frete_fatura_gravar(v_org, '[{"order_ids":[991],"cobrado":null,"cancelado":null,"devolucao":null}]');
  select atualizado_em into v_antes from public.ml_vendas where org_id = v_org and order_id = 991 and frete_fatura_cobrado = 41.41;
  if v_antes is distinct from '2020-01-01'::timestamptz then raise exception 'mexeu sem mudança: %', v_antes; end if;

  -- lida agora: sai da fila; lida ontem só volta com devolução recente
  select count(*) into v_n from public.frete_fatura_pendentes('{}', 5000) where 991 = any (order_ids);
  if v_n <> 0 then raise exception 'lida agora continuou na fila'; end if;
  update public.ml_vendas set frete_fatura_lida_em = now() - interval '2 days' where org_id = v_org and tem_devolucao;
  update public.ml_vendas set frete_fatura_lida_em = now() - interval '2 days' where org_id = v_org and order_id = 992;
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 991 = any (order_ids);
  if v_n <> 0 then raise exception 'sem claim recente não relê'; end if;
  insert into public.ml_devolucoes (user_id, org_id, claim_id, order_id, aberto_em, fechado_em) values (v_user, v_org, 99100, 991, now() - interval '60 days', now() - interval '10 days');
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 991 = any (order_ids);
  if v_n <> 1 then raise exception 'devolução recente não voltou'; end if;
  update public.ml_devolucoes set fechado_em = now() - interval '50 days' where claim_id = 99100;
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 991 = any (order_ids);
  if v_n <> 0 then raise exception 'devolução antiga continuou na fila'; end if;

  if has_function_privilege('authenticated', 'public.frete_fatura_gravar(uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.frete_fatura_pendentes(uuid[], integer)', 'execute') then raise exception 'grant aberto'; end if;
end $$;
