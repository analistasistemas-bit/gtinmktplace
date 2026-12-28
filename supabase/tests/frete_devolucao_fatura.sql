-- ADR-0231. Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/frete_devolucao_fatura.sql <migration>  (sempre desfeito)
do $$
declare
  v_org uuid; v_outra uuid; v_user uuid; v_antes timestamptz; v_n int; v_card int; v_t timestamptz; v_ids bigint[]; r record;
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
    perform public.frete_fatura_gravar(v_outra, '[{"envio":99000,"order_ids":[991,992],"cobrado":1,"cancelado":0,"devolucao":0}]');
    select count(*) into v_n from public.ml_vendas where org_id = v_org and order_id in (991, 992) and frete_fatura_lida_em is not null;
    if v_n <> 0 then raise exception 'gravou em outra org'; end if;
  end if;

  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991,992],"cobrado":41.41,"cancelado":41.41,"devolucao":0},{"envio":993,"order_ids":[993],"cobrado":null,"cancelado":null,"devolucao":null}]');
  select count(*) into v_n from public.ml_vendas where org_id = v_org and order_id in (991, 992)
    and frete_fatura_cobrado = 41.41 and frete_fatura_cancelado = 41.41 and frete_devolucao = 0 and atualizado_em > '2020-01-02';
  if v_n <> 2 then raise exception 'não gravou nos dois pedidos (%)', v_n; end if;
  select * into r from public.ml_vendas where org_id = v_org and order_id = 993;
  if r.frete_fatura_tentada_em is null or r.frete_fatura_lida_em is not null or r.frete_fatura_cobrado is not null or r.atualizado_em > '2020-01-02' then raise exception 'tentativa sem valor gravada errado'; end if;

  -- mesma leitura ou leitura vazia: valores e atualizado_em ficam
  update public.ml_vendas set atualizado_em = '2020-01-01' where org_id = v_org and order_id = 991;
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991],"cobrado":41.41,"cancelado":41.41,"devolucao":0}]');
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991],"cobrado":null,"cancelado":null,"devolucao":null}]');
  select atualizado_em into v_antes from public.ml_vendas where org_id = v_org and order_id = 991 and frete_fatura_cobrado = 41.41;
  if v_antes is distinct from '2020-01-01'::timestamptz then raise exception 'mexeu sem mudança: %', v_antes; end if;

  -- lida agora: sai da fila; lida ontem só volta com devolução recente
  select count(*) into v_n from public.frete_fatura_pendentes('{}', 5000) where 991 = any (order_ids);
  if v_n <> 0 then raise exception 'lida agora continuou na fila'; end if;
  update public.ml_vendas set frete_fatura_lida_em = now() - interval '2 days', frete_fatura_tentada_em = now() - interval '2 days' where org_id = v_org and tem_devolucao;
  update public.ml_vendas set frete_fatura_lida_em = now() - interval '2 days', frete_fatura_tentada_em = now() - interval '2 days' where org_id = v_org and order_id = 992;
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 991 = any (order_ids);
  if v_n <> 0 then raise exception 'sem claim recente não relê'; end if;
  insert into public.ml_devolucoes (user_id, org_id, claim_id, order_id, aberto_em, fechado_em) values (v_user, v_org, 99100, 991, now() - interval '60 days', now() - interval '10 days');
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 991 = any (order_ids);
  if v_n <> 1 then raise exception 'devolução recente não voltou'; end if;
  update public.ml_devolucoes set fechado_em = now() - interval '50 days' where claim_id = 99100;
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 991 = any (order_ids);
  if v_n <> 0 then raise exception 'devolução antiga continuou na fila'; end if;

  -- leitura incompleta: não volta em 2 dias, volta depois de 7, mesmo sem reclamação recente
  update public.ml_vendas set frete_fatura_lida_em = null where org_id = v_org and order_id = 993;
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 993 = any (order_ids);
  if v_n <> 0 then raise exception 'incompleta voltou cedo demais'; end if;
  update public.ml_vendas set frete_fatura_tentada_em = now() - interval '8 days' where org_id = v_org and order_id = 993;
  select count(*) into v_n from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where 993 = any (order_ids);
  if v_n <> 1 then raise exception 'incompleta antiga não voltou'; end if;

  -- campo calculado: 991 cancelada tem irmã paga; cancelando a irmã, deixa de ter; não lida = nulo
  if (select public.envio_com_venda(v) from public.ml_vendas v where org_id = v_org and order_id = 991) is not true then raise exception 'irmã paga não vista'; end if;
  update public.ml_vendas set status = 'cancelled' where org_id = v_org and order_id = 992;
  if (select public.envio_com_venda(v) from public.ml_vendas v where org_id = v_org and order_id = 991) is not false then raise exception 'envio todo cancelado'; end if;
  if (select public.envio_com_venda(v) from public.ml_vendas v where org_id = v_org and order_id = 994) is not null then raise exception 'não lida deveria ser nula'; end if;

  -- troca de envio: zera a fatura; gravação atrasada do envio antigo não entra; mesmo envio mantém
  update public.ml_vendas set shipping_id = 99000 where org_id = v_org and order_id = 991;
  if (select frete_fatura_cobrado from public.ml_vendas where org_id = v_org and order_id = 991) is distinct from 41.41 then raise exception 'zerou sem trocar o envio'; end if;
  update public.ml_vendas set shipping_id = 99001 where org_id = v_org and order_id = 991;
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991],"cobrado":30,"cancelado":30,"devolucao":0}]');
  select * into r from public.ml_vendas where org_id = v_org and order_id = 991;
  if r.frete_fatura_cobrado is not null or r.frete_fatura_tentada_em is not null then raise exception 'fatura do envio antigo ficou'; end if;

  -- 20 pedidos devolvidos no mesmo envio: uma linha, sem repetição
  insert into public.ml_vendas (user_id, org_id, order_id, shipping_id, status, tem_devolucao, date_created, total_amount, canal)
  select v_user, v_org, 8800 + g, 88000, 'cancelled', true, now(), 10, 'mercado_livre' from generate_series(1, 20) g;
  select count(*), max(cardinality(order_ids)) into v_n, v_card from public.frete_fatura_pendentes((select array_agg(distinct org_id) from public.ml_vendas where org_id <> v_org), 5000) where envio = 88000;
  if v_n <> 1 or v_card <> 20 then raise exception 'envio de 20 veio % vez(es) com % pedidos', v_n, v_card; end if;

  -- volume real: a fila inteira e o campo calculado em todas as vendas (o prazo de 8 s é o da API)
  v_t := clock_timestamp();
  perform * from public.frete_fatura_pendentes('{}', 20);
  if clock_timestamp() - v_t > interval '2 seconds' then raise exception 'fila lenta: %', clock_timestamp() - v_t; end if;
  update public.ml_vendas set frete_fatura_cobrado = 1 where tem_devolucao;
  v_t := clock_timestamp();
  select count(public.envio_com_venda(v)) into v_n from public.ml_vendas v;
  if clock_timestamp() - v_t > interval '1 second' then raise exception 'campo lento: % para % vendas', clock_timestamp() - v_t, v_n; end if;

  if has_function_privilege('authenticated', 'public.frete_fatura_gravar(uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.frete_fatura_pendentes(uuid[], integer)', 'execute') then raise exception 'grant aberto'; end if;
end $$;
