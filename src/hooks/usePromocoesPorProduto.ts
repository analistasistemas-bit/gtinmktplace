// ADR-0170, emenda 2026-12-29 (2) — dados da aba "Por produto". Só lê o que o sync gravou, nenhuma chamada ao ML.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePaisPorItem, usePromocoes } from '@/hooks/usePromocoes';
import { fetchAnunciosNoAr, fetchConvites, fetchParticipacoes } from '@/lib/promocoes';
import { campanhasVivas, indexarCampanhas } from '@/lib/promocoes-por-produto';

/** `ativo` falso (sem busca nem filtro): nada é lido dos anúncios. */
export function usePromocoesPorProduto(ativo: boolean) {
  const promocoes = usePromocoes();
  const pais = usePaisPorItem(ativo);
  const vivas = useMemo(() => campanhasVivas(promocoes.data ?? [], Date.now()), [promocoes.data]);
  const ids = useMemo(() => vivas.map((p) => p.promocao_id).sort(), [vivas]);
  // Uma marca por campanha na chave: a rodada grava a mesma data em todas, então a maior data não muda quando a
  // segunda campanha termina.
  const marcas = vivas.map((p) => `${p.promocao_id}@${p.itens_sincronizados_em ?? ''}`).sort();
  const itens = useQuery({
    queryKey: ['promocoes', 'por-produto', marcas], staleTime: 60_000, enabled: ativo && !!promocoes.data,
    placeholderData: (anterior) => anterior,
    queryFn: async () => {
      const [participacoes, convites, noAr] = await Promise.all([fetchParticipacoes(), fetchConvites(ids), fetchAnunciosNoAr()]);
      return { itens: [...participacoes, ...convites], noAr };
    },
  });
  // Sem o mapa de produtos a tela ainda responde: cada anúncio vira um bloco, com aviso.
  const semMapa = pais.isError && !pais.data;
  const linhas = useMemo(() => (promocoes.data && itens.data && (pais.data || semMapa)
    ? indexarCampanhas({ ...itens.data, promocoes: promocoes.data, pais: pais.data ?? new Map(), agoraMs: Date.now() })
    : undefined), [promocoes.data, itens.data, pais.data, semMapa]);

  return {
    linhas,
    isLoading: promocoes.isLoading || itens.isLoading || pais.isLoading,
    isError: itens.isError || (promocoes.isError && !promocoes.data),
    semMapa,
    /** Campanhas vivas com a última leitura em falha ou ainda não feita: pode faltar resultado. */
    leiturasIncompletas: vivas.filter((p) => p.erro != null || p.itens_sincronizados_em == null).length,
    refetch: () => { void promocoes.refetch(); void itens.refetch(); },
  };
}
