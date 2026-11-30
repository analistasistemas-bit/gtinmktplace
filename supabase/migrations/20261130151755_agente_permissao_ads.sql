-- ADR-0210, Emenda 8: permissão `ads` nas chaves de agente.
-- Check passa a aceitar `ads`. Default (`{margens,catalogo}`) intocado e nenhum `update`: nenhuma chave
-- existente ganha `ads`. Um único `alter table` (drop + add) troca o check, como na Emenda 7.
alter table public.agente_conexoes
  drop constraint if exists agente_conexoes_permissoes_check,
  add constraint agente_conexoes_permissoes_check
    check (permissoes <@ '{margens,catalogo,vendas,ads}'::text[] and cardinality(permissoes) >= 1);
