-- ADR-0231. Rodar: python3 scripts/teste-sql-desfeito.py supabase/tests/frete_devolucao_fatura.sql <migration>  (sempre desfeito)
do $$
declare
  v_org uuid; v_outra uuid; v_outras uuid[]; v_user uuid; v_n int; v_card int; v_t timestamptz; v_ids bigint[];
begin
  select org_id, user_id into v_org, v_user from public.ml_vendas where org_id is not null limit 1;
  select org_id into v_outra from public.ml_vendas where org_id is not null and org_id <> v_org limit 1;
  select array_agg(distinct org_id) into v_outras from public.ml_vendas where org_id <> v_org;
  insert into public.ml_vendas (user_id, org_id, order_id, pack_id, shipping_id, status, tem_devolucao, date_created, atualizado_em, total_amount, canal)
  values (v_user, v_org, 991, 9900, 99000, 'cancelled', true,  now() + interval '1 day', '2020-01-01', 10, 'mercado_livre'),
         (v_user, v_org, 992, 9900, 99000, 'paid',      false, now() + interval '1 day', '2020-01-01', 10, 'mercado_livre'),
         (v_user, v_org, 993, null, null,  'cancelled', true,  now() + interval '1 day', '2020-01-01', 10, 'mercado_livre'),
         (v_user, v_org, 994, null, 99004, 'paid',      false, now() + interval '1 day', '2020-01-01', 10, 'mercado_livre');

  -- fila: envio inteiro (com o irmão pago), venda sem envio, nada sem devolução, uma org por chamada
  select order_ids into v_ids from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99000;
  if v_ids is distinct from array[991, 992]::bigint[] then raise exception 'envio incompleto: %', v_ids; end if;
  if not exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio = 993) then raise exception 'venda sem envio fora da fila'; end if;
  if exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99004) then raise exception 'venda sem devolução entrou na fila'; end if;
  select count(distinct org_id) into v_n from public.frete_fatura_pendentes('{}', 5000);
  if v_n <> 1 then raise exception '% orgs em uma chamada', v_n; end if;
  if exists (select 1 from public.frete_fatura_pendentes(array[v_org], 5000) where org_id = v_org) then raise exception 'org excluída voltou'; end if;

  -- isolamento: gravar em outra org não aparece aqui
  if v_outra is not null then
    perform public.frete_fatura_gravar(v_outra, '[{"envio":99000,"order_ids":[991,992],"cobrado":1,"cancelado":0,"devolucao":0}]', false);
    if (select public.frete_fatura(v) from public.ml_vendas v where org_id = v_org and order_id = 991) is not null then raise exception 'vazou de outra org'; end if;
  end if;

  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991,992],"cobrado":41.41,"cancelado":41.41,"devolucao":0},{"envio":993,"order_ids":[993],"cobrado":null,"cancelado":null,"devolucao":null}]', false);
  select count(*) into v_n from public.ml_vendas v where org_id = v_org and order_id in (991, 992) and atualizado_em > '2020-01-02'
    and public.frete_fatura(v) = '{"cobrado":41.41,"cancelado":41.41,"devolucao":0,"com_venda":true}'::jsonb;
  if v_n <> 2 then raise exception 'os dois pedidos deveriam ver a fatura (%)', v_n; end if;
  if (select public.frete_fatura(v) is not null or atualizado_em > '2020-01-02' from public.ml_vendas v where org_id = v_org and order_id = 993)
    then raise exception 'incompleta virou valor'; end if;

  -- mesma leitura ou leitura vazia: valores e atualizado_em ficam
  update public.ml_vendas set atualizado_em = '2020-01-01' where org_id = v_org and order_id in (991, 992);
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991,992],"cobrado":41.41,"cancelado":41.41,"devolucao":0}]', false);
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991,992],"cobrado":null,"cancelado":null,"devolucao":null}]', true);
  if exists (select 1 from public.ml_vendas v where org_id = v_org and order_id in (991, 992) and (atualizado_em <> '2020-01-01' or public.frete_fatura(v) is null))
    then raise exception 'mexeu sem mudança'; end if;

  -- prazos: falha 6 h, incompleta 7 dias, completa 24 h
  select round(extract(epoch from proxima_em - tentada_em) / 3600) into v_n from public.ml_envio_fatura where org_id = v_org and envio = 99000;
  if v_n <> 6 then raise exception 'falha volta em % h', v_n; end if;
  select round(extract(epoch from proxima_em - tentada_em) / 3600) into v_n from public.ml_envio_fatura where org_id = v_org and envio = 993;
  if v_n <> 168 then raise exception 'incompleta volta em % h', v_n; end if;
  if exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio in (99000, 993)) then raise exception 'voltou antes do prazo'; end if;
  update public.ml_envio_fatura set proxima_em = now() where org_id = v_org and envio in (99000, 993);
  select count(*) into v_n from public.frete_fatura_pendentes(v_outras, 5000) where envio in (99000, 993);
  if v_n <> 2 then raise exception 'pendente vencida não voltou (%)', v_n; end if;
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991,992],"cobrado":41.41,"cancelado":41.41,"devolucao":0}]', false);
  select round(extract(epoch from proxima_em - tentada_em) / 3600) into v_n from public.ml_envio_fatura where org_id = v_org and envio = 99000;
  if v_n <> 24 then raise exception 'completa volta em % h', v_n; end if;

  -- completa e vencida: só volta com devolução recente
  update public.ml_envio_fatura set proxima_em = now() where org_id = v_org and envio = 99000;
  if exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99000) then raise exception 'relê sem devolução recente'; end if;
  insert into public.ml_devolucoes (user_id, org_id, claim_id, order_id, aberto_em, fechado_em) values (v_user, v_org, 99100, 991, now() - interval '60 days', now() - interval '10 days');
  if not exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99000) then raise exception 'devolução recente não voltou'; end if;
  update public.ml_devolucoes set fechado_em = now() - interval '50 days' where claim_id = 99100;
  if exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99000) then raise exception 'devolução antiga continuou'; end if;

  -- irmão pago cancelado: ao vivo na hora, e a revisão avisa os dois pedidos uma única vez
  update public.ml_vendas set status = 'cancelled' where org_id = v_org and order_id = 992;
  update public.ml_vendas set atualizado_em = '2020-01-01' where org_id = v_org and order_id in (991, 992);
  if (select public.frete_fatura(v) ->> 'com_venda' from public.ml_vendas v where org_id = v_org and order_id = 991) <> 'false' then raise exception 'com_venda velho'; end if;
  perform public.frete_fatura_revisar();
  if exists (select 1 from public.ml_vendas where org_id = v_org and order_id in (991, 992) and atualizado_em = '2020-01-01') then raise exception 'revisão não avisou'; end if;
  update public.ml_vendas set atualizado_em = '2020-01-01' where org_id = v_org and order_id in (991, 992);
  perform public.frete_fatura_revisar();
  if exists (select 1 from public.ml_vendas where org_id = v_org and order_id in (991, 992) and atualizado_em <> '2020-01-01') then raise exception 'revisão repetiu'; end if;

  -- pedido troca de envio: não leva a fatura do antigo; o antigo (sem devolução agora) volta à fila com a composição nova
  update public.ml_vendas set shipping_id = 99001 where org_id = v_org and order_id = 991;
  if (select public.frete_fatura(v) from public.ml_vendas v where org_id = v_org and order_id = 991) is not null then raise exception 'levou a fatura do envio antigo'; end if;
  select order_ids into v_ids from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99000;
  if v_ids is distinct from array[992]::bigint[] then raise exception 'envio antigo fora da fila: %', v_ids; end if;

  -- resposta pedida quando 991 ainda era do envio: a composição mudou, descarta tudo
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[991,992],"cobrado":41.41,"cancelado":0,"devolucao":25}]', false);
  if (select public.frete_fatura(v) ->> 'devolucao' from public.ml_vendas v where org_id = v_org and order_id = 992) <> '0' then raise exception 'gravou resposta de outra composição'; end if;
  -- troca que preserva a quantidade de pedidos também volta à fila
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[992],"cobrado":41.41,"cancelado":41.41,"devolucao":0}]', false);
  update public.ml_envio_fatura set proxima_em = now() where org_id = v_org and envio = 99000;
  if exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99000) then raise exception 'composição igual não deveria voltar'; end if;
  update public.ml_vendas set shipping_id = 99001 where org_id = v_org and order_id = 992;
  update public.ml_vendas set shipping_id = 99000 where org_id = v_org and order_id = 994;
  update public.ml_envio_fatura set proxima_em = now() + interval '7 days' where org_id = v_org and envio = 99000;  -- sem esperar o prazo
  if not exists (select 1 from public.frete_fatura_pendentes(v_outras, 5000) where envio = 99000) then raise exception 'troca 1 por 1 não voltou'; end if;
  -- leitura incompleta não engole o aviso de que a última venda saiu
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[994],"cobrado":41.41,"cancelado":41.41,"devolucao":0}]', false);
  update public.ml_vendas set status = 'cancelled' where org_id = v_org and order_id = 994;
  update public.ml_vendas set atualizado_em = '2020-01-01' where org_id = v_org and order_id = 994;
  perform public.frete_fatura_gravar(v_org, '[{"envio":99000,"order_ids":[994],"cobrado":null,"cancelado":null,"devolucao":null}]', false);
  if (select atualizado_em from public.ml_vendas where org_id = v_org and order_id = 994) = '2020-01-01' then raise exception 'aviso perdido na leitura incompleta'; end if;

  -- rodízio: org recém-tentada vai para o fim
  if (select org_id from public.frete_fatura_pendentes('{}', 1)) = v_org and cardinality(v_outras) > 1 then raise exception 'org tentada agora furou a fila'; end if;

  -- 20 pedidos devolvidos no mesmo envio: uma linha, sem repetição
  insert into public.ml_vendas (user_id, org_id, order_id, shipping_id, status, tem_devolucao, date_created, total_amount, canal)
  select v_user, v_org, 8800 + g, 88000, 'cancelled', true, now(), 10, 'mercado_livre' from generate_series(1, 20) g;
  select count(*), max(cardinality(order_ids)) into v_n, v_card from public.frete_fatura_pendentes(v_outras, 5000) where envio = 88000;
  if v_n <> 1 or v_card <> 20 then raise exception 'envio de 20 veio % vez(es) com % pedidos', v_n, v_card; end if;

  -- volume real, com todos os envios devolvidos já lidos
  v_t := clock_timestamp();
  perform * from public.frete_fatura_pendentes('{}', 20);
  if clock_timestamp() - v_t > interval '2 seconds' then raise exception 'fila lenta: %', clock_timestamp() - v_t; end if;
  insert into public.ml_envio_fatura (org_id, envio, cobrado, cancelado, devolucao, com_venda, order_ids, pendente, proxima_em)
  select distinct on (org_id, coalesce(shipping_id, pack_id, order_id)) org_id, coalesce(shipping_id, pack_id, order_id), 1, 0, 0, true, array[order_id], false, now() from public.ml_vendas where tem_devolucao and org_id is not null
  on conflict do nothing;
  v_t := clock_timestamp();
  select count(public.frete_fatura(v)), count(*) into v_n, v_card from public.ml_vendas v;
  if clock_timestamp() - v_t > interval '3 seconds' then raise exception 'campo lento: % para % de % vendas', clock_timestamp() - v_t, v_n, v_card; end if;

  v_t := clock_timestamp();
  perform public.frete_fatura_revisar();
  if clock_timestamp() - v_t > interval '1 second' then raise exception 'revisão lenta: %', clock_timestamp() - v_t; end if;

  -- grants e RLS: usuário só lê, e só a própria org
  if has_function_privilege('authenticated', 'public.frete_fatura_gravar(uuid, jsonb, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.frete_fatura_revisar()', 'execute')
     or has_function_privilege('anon', 'public.frete_fatura_pendentes(uuid[], integer)', 'execute')
     or has_table_privilege('authenticated', 'public.ml_envio_fatura', 'update') then raise exception 'grant aberto'; end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  select count(*) into v_n from public.ml_envio_fatura;
  reset role;
  if v_n <> 0 then raise exception 'RLS aberta: % linhas', v_n; end if;
end $$;
