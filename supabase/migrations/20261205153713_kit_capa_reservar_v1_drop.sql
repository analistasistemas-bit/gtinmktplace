-- ADR-0215 §12: as RPCs v1 saem depois do deploy das edges que usam as _v2
-- (gerar-capa-kit-virtual v9, gerar-capa-kit-unidades v14, 05/12).
drop function if exists public.kit_capa_virtual_reservar(uuid, uuid, smallint, text, jsonb, text, uuid);
drop function if exists public.kit_capa_unidades_reservar(uuid, uuid, smallint, uuid, smallint, text, uuid);
