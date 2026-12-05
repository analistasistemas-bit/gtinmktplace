-- ADR-0216: origem do Modelo como termos de busca (degrau da cascata ou edição do operador) e as
-- buscas reais da categoria que viram chips na Revisão. O valor em si fica no MODEL de atributos_ml.
-- null = família de antes do ADR (ou categoria sem Modelo de texto livre): nada muda nela.
alter table public.familias
  add column if not exists modelo_busca jsonb
  check (
    -- coalesce: chave ausente dá NULL, e NULL passaria no CHECK (revisão Codex).
    modelo_busca is null or coalesce(
      jsonb_typeof(modelo_busca) = 'object'
      and modelo_busca->>'origem' in ('buscas_ia', 'ia', 'titulo', 'operador')
      and jsonb_typeof(modelo_busca->'buscas') = 'array'
      and (modelo_busca->'max' is null or jsonb_typeof(modelo_busca->'max') = 'number'),
      false
    )
  );

comment on column public.familias.modelo_busca is
  'ADR-0216: {origem: buscas_ia|ia|titulo|operador, buscas: text[], max?: number} do Modelo (MODEL) como termos de busca.';
