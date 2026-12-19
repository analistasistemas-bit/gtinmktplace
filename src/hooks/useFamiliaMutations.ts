import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  updateVariacaoPreco,
  voltarPrecoAutomatico,
  updateVariacaoCor,
  updateVariacaoGtin,
  updateFamiliaTitulo,
  updateFamiliaDescricao,
  updateVariacaoPrincipal,
  updateFamiliaAtacado,
  setAtacadoLote,
  setAtacadoGrupo,
  salvarAtributoFamilia,
  salvarModeloFamilia,
  sugerirModeloFamilia,
  QK,
} from '@/lib/queries';
import type { FaixaAtacado } from '@/lib/atacado';
import { regenerarCopyFamilia } from '@/lib/ai-copy';
import { reprocessarFamilia } from '@/lib/reprocessar';
import { definirCategoriaLivre } from '@/lib/categoria';

// Em massa ("aplicar às demais"): uma recarga da lista no fim, não uma por variação. Em 18/12/2026,
// 101 invalidações de `familias + variacoes(*)` (~5 s no lote) empilharam no Postgres e a API deu 504.
export function useUpdateVariacaoPreco(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, preco }: { ids: string[]; preco: number }) =>
      Promise.allSettled(ids.map((id) => updateVariacaoPreco(id, preco))),
    onSettled: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

/** D15: remove a marca de preço fixado; a cor volta a ser calculada no próximo lote. */
export function useVoltarPrecoAutomatico(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => voltarPrecoAutomatico(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useUpdateVariacaoGtin(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, gtin }: { id: string; gtin: string | null }) =>
      updateVariacaoGtin(id, gtin),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useUpdateVariacaoCor(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, codigo, cor }: { id: string; codigo: string; cor: string }) =>
      updateVariacaoCor(id, codigo, cor),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useUpdateFamiliaTitulo(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, titulo }: { id: string; titulo: string }) =>
      updateFamiliaTitulo(id, titulo),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useUpdateFamiliaDescricao(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, descricao }: { id: string; descricao: string }) =>
      updateFamiliaDescricao(id, descricao),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

// Camada 2B: salva um atributo faltante completado pelo operador (fallback).
export function useSalvarAtributo(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ familiaId, atributoId, valor }: { familiaId: string; atributoId: string; valor: string }) =>
      salvarAtributoFamilia(familiaId, atributoId, valor),
    onSuccess: (_data, { familiaId }) => {
      qc.invalidateQueries({ queryKey: QK.familias(loteId) });
      // Rebusca a lista do editor (queryKey própria) p/ o campo salvo sumir na hora.
      qc.invalidateQueries({ queryKey: ['faltantes-atributos', familiaId] });
    },
  });
}

/** ADR-0216: salvar (valor do operador) e sugerir de novo (IA) o Modelo como termos de busca. */
export function useSalvarModelo(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ familiaId, valor }: { familiaId: string; valor: string }) => salvarModeloFamilia(familiaId, valor),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useSugerirModelo(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (familiaId: string) => sugerirModeloFamilia(familiaId),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

// Ação que muda o status da família: recarrega também lote + status (leves). Sem o status, se o evento
// do lote se perder, o polling de `useStatusFamilias` nunca começa e a tela fica parada (ADR-0227).
function invalidarAndamento(qc: QueryClient, loteId: string) {
  for (const queryKey of [QK.familias(loteId), QK.statusFamilias(loteId), QK.lote(loteId)]) {
    qc.invalidateQueries({ queryKey });
  }
}

export function useRegenerarCopy(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (familiaId: string) => regenerarCopyFamilia(familiaId),
    onSuccess: () => invalidarAndamento(qc, loteId),
  });
}

/** Reenvia famílias em erro (ADR-0030): uma (familiaId) ou todas as do lote (loteId). */
export function useReprocessar(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (alvo: { familiaId: string } | { loteId: string }) =>
      reprocessarFamilia(alvo),
    onSuccess: () => invalidarAndamento(qc, loteId),
  });
}

export function useUpdateVariacaoPrincipal(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ familiaId, codigo }: { familiaId: string; codigo: string }) =>
      updateVariacaoPrincipal(familiaId, codigo),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useDefinirCategoriaLivre(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ familiaId, categoriaMlId, categoriaNome }: { familiaId: string; categoriaMlId: string; categoriaNome: string }) =>
      definirCategoriaLivre(familiaId, categoriaMlId, categoriaNome),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useUpdateFamiliaAtacado(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ familiaId, faixas }: { familiaId: string; faixas: FaixaAtacado[] }) =>
      updateFamiliaAtacado(familiaId, faixas),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useSetAtacadoLote(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (faixas: FaixaAtacado[]) => setAtacadoLote(loteId, faixas),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}

export function useSetAtacadoGrupo(loteId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ variacaoIds, faixas }: { variacaoIds: string[]; faixas: FaixaAtacado[] }) =>
      setAtacadoGrupo(variacaoIds, faixas),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.familias(loteId) }),
  });
}
