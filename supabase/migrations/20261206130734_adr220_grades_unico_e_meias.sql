-- ADR-0220: grades Tamanho unico e meias (meia adulto, meia infantil por idade, meia infantil por
-- numeracao). So amplia os CHECKs de grade_tamanho: nenhuma linha existente muda, sem backfill.
-- Constraints recriados com o MESMO nome (prova por pg_constraint). NOT VALID + VALIDATE: o ADD
-- nao varre a tabela sob lock forte; o VALIDATE varre com lock que nao bloqueia escritas.

alter table public.familias drop constraint familias_grade_tamanho_valida;
alter table public.familias add constraint familias_grade_tamanho_valida
  check (grade_tamanho is null or grade_tamanho in (
    'letras', 'infantil', 'calca', 'calcado', 'unico', 'meia_adulto', 'meia_idade', 'meia_numeracao'
  )) not valid;
alter table public.familias validate constraint familias_grade_tamanho_valida;

alter table public.ml_size_charts drop constraint ml_size_charts_grade_tamanho_check;
alter table public.ml_size_charts add constraint ml_size_charts_grade_tamanho_check
  check (grade_tamanho in (
    'letras', 'infantil', 'calca', 'calcado', 'unico', 'meia_adulto', 'meia_idade', 'meia_numeracao'
  )) not valid;
alter table public.ml_size_charts validate constraint ml_size_charts_grade_tamanho_check;

comment on column public.familias.grade_tamanho is
  'ADR-0182/ADR-0220: grade de tamanho da familia (letras/infantil/calca/calcado/unico/meia_adulto/meia_idade/meia_numeracao). NULL = inferencia legada (so Letras/Calcado), estado de toda familia anterior ao ADR-0182 e de org sem tipo de produto habilitado.';
