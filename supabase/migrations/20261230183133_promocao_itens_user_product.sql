-- ADR-0170, emenda 2026-12-30 (2): código MLBU (User Product) do anúncio, para a busca das promoções. Lista porque
-- anúncio com variações tem um por variação. Preenchida pela sincronização; `{}` = ainda não lido ou o ML não informa.
alter table public.ml_promocao_itens add column if not exists user_product_ids text[] not null default '{}';
