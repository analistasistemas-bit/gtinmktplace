-- ADR-0219 F0, passo 2 de 2: PORTÃO que retira publicados_views (substituída por telas_views em 20261206082936).
-- Nada é sincronizado. Com as duas tabelas travadas (nenhuma escrita antiga ou nova entre comparar e apagar),
-- compara as views do Publicados nos dois sentidos; qualquer diferença aborta o push e resolve-se à mão
-- (diferença do lado antigo = aba/PWA antiga gravou depois da cópia). Igual → apaga a tabela e a RPC antigas.
-- Se abortar por divergência: reverter este commit na hora (senão o `db push` de todos os agentes quebra nele).
-- Se abortar por trava ocupada (55P03): nada foi aplicado; basta repetir o push.

do $$
declare
  v_dif int;
begin
  -- Snapshot tirado depois das travas só vale em READ COMMITTED (em REPEATABLE READ ele pode anteceder a trava).
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'portão exige READ COMMITTED (atual: %)', current_setting('transaction_isolation');
  end if;
  -- Trava dentro do bloco (LOCK TABLE exige transação) e sem espera: um pedido ACCESS EXCLUSIVE na fila bloquearia
  -- as views de todas as telas. O DROP também trava auth.users e organizations (gatilhos das FKs): pega antes, sem
  -- esperar. Qualquer trava ocupada (55P03) = nada aplicado, repetir o push.
  -- Travas implícitas do DROP (ex.: TOAST durante VACUUM) também não esperam mais que 1 s.
  perform set_config('lock_timeout', '1s', true);
  lock table public.publicados_views, public.telas_views in access exclusive mode nowait;
  select count(*) into v_dif from (
    (select id, user_id, org_id, nome, config, favorita from public.publicados_views
     except
     select id, user_id, org_id, nome, config, favorita from public.telas_views where tela = 'publicados')
    union all
    (select id, user_id, org_id, nome, config, favorita from public.telas_views where tela = 'publicados'
     except
     select id, user_id, org_id, nome, config, favorita from public.publicados_views)
  ) d;
  if v_dif > 0 then
    raise exception 'publicados_views e telas_views divergem (% linha(s)): resolver à mão antes de apagar', v_dif
      using errcode = 'P0001';
  end if;
  lock table auth.users, public.organizations in access exclusive mode nowait;
  drop function public.publicados_view_favoritar(uuid, uuid);
  drop table public.publicados_views;
end $$;
