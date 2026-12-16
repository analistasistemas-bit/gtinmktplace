-- ADR-0210 Emenda 9 — permissão `estoque_leitura` nas chaves de agentes.
-- Default intocado e nenhum `update`: nenhuma chave existente ganha a permissão. Re-executável.
alter table public.agente_conexoes
  drop constraint if exists agente_conexoes_permissoes_check,
  add constraint agente_conexoes_permissoes_check
    check (permissoes <@ '{margens,catalogo,vendas,ads,pedir_preco,estoque_leitura}'::text[] and cardinality(permissoes) >= 1);
