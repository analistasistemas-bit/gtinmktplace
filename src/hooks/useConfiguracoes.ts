import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchDescontoConcorrenciaPct, upsertDescontoConcorrenciaPct,
  fetchAliquotas, upsertAliquotas,
  fetchReancoraLiderAtiva, upsertReancoraLiderAtiva,
  fetchMonitorFreteAtivo, upsertMonitorFreteAtivo,
  fetchAlertasPromocoesAtivo, upsertAlertasPromocoesAtivo,
  fetchMostrarLucroDashboard, upsertMostrarLucroDashboard,
  fetchTelegramConfig, salvarTelegramConfig, enviarTesteTelegram, verificarModeradosAgora,
  fetchModeloTexto, upsertModeloTexto,
  fetchModeloImagem, upsertModeloImagem,
  fetchModeloGaleria, upsertModeloGaleria, fetchPisoPlanilha, upsertPisoPlanilha,
  fetchEmpresaFiscal, upsertEmpresaFiscal, type EmpresaFiscalRow,
} from '@/lib/queries';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import type { PisoPlanilha } from '@/lib/semaforo';

export function useDescontoConcorrenciaPct() {
  return useQuery({ queryKey: ['configuracoes', 'desconto_concorrencia_pct'], queryFn: fetchDescontoConcorrenciaPct });
}
export function useSalvarDescontoConcorrenciaPct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pct: number) => upsertDescontoConcorrenciaPct(pct),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'desconto_concorrencia_pct'] }),
  });
}

export function useAliquotas() {
  // Org no fim da chave: a invalidação de useSalvarAliquotas (['configuracoes', 'aliquotas']) casa pelo prefixo.
  const orgId = useOrgEfetivaId();
  return useQuery({ queryKey: ['configuracoes', 'aliquotas', orgId], queryFn: fetchAliquotas, enabled: orgId != null });
}
export function useSalvarAliquotas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { nacional: number; importado: number; ufEmpresa?: string | null; internaPct?: number | null }) => upsertAliquotas(a),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'aliquotas'] }),
  });
}

export function useReancoraLiderAtiva() {
  return useQuery({ queryKey: ['configuracoes', 'reancora_lider_ativa'], queryFn: fetchReancoraLiderAtiva });
}
export function useSalvarReancoraLiderAtiva() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ativa: boolean) => upsertReancoraLiderAtiva(ativa),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'reancora_lider_ativa'] }),
  });
}

export function useMonitorFreteAtivo() {
  return useQuery({ queryKey: ['configuracoes', 'monitor_frete_ativo'], queryFn: fetchMonitorFreteAtivo });
}
export function useSalvarMonitorFreteAtivo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ativo: boolean) => upsertMonitorFreteAtivo(ativo),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'monitor_frete_ativo'] }),
  });
}

export function useAlertasPromocoesAtivo() {
  return useQuery({ queryKey: ['configuracoes', 'alertas_promocoes_ativo'], queryFn: fetchAlertasPromocoesAtivo });
}
export function useSalvarAlertasPromocoesAtivo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ativo: boolean) => upsertAlertasPromocoesAtivo(ativo),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'alertas_promocoes_ativo'] }),
  });
}

export function useMostrarLucroDashboard() {
  return useQuery({ queryKey: ['configuracoes', 'mostrar_lucro_dashboard'], queryFn: fetchMostrarLucroDashboard });
}
export function useSalvarMostrarLucroDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ativo: boolean) => upsertMostrarLucroDashboard(ativo),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'mostrar_lucro_dashboard'] }),
  });
}

export function useTelegramConfig() {
  return useQuery({ queryKey: ['configuracoes', 'telegram'], queryFn: fetchTelegramConfig });
}
export function useSalvarTelegramConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { chatId: string; ativo: boolean; botToken?: string }) => salvarTelegramConfig(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'telegram'] }),
  });
}
export function useEnviarTesteTelegram() {
  return useMutation({ mutationFn: enviarTesteTelegram });
}
export function useVerificarModeradosAgora() {
  return useMutation({ mutationFn: verificarModeradosAgora });
}

export function useModeloTexto() {
  return useQuery({ queryKey: ['configuracoes', 'ai_model_texto'], queryFn: fetchModeloTexto });
}
export function useSalvarModeloTexto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => upsertModeloTexto(slug),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'ai_model_texto'] }),
  });
}

export function useEmpresaFiscal() {
  return useQuery({ queryKey: ['configuracoes', 'empresa-fiscal'], queryFn: fetchEmpresaFiscal });
}
export function useSalvarEmpresaFiscal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<EmpresaFiscalRow>) => upsertEmpresaFiscal(patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'empresa-fiscal'] }),
  });
}

export function useModeloImagem() {
  return useQuery({ queryKey: ['configuracoes', 'ai_model_imagem'], queryFn: fetchModeloImagem });
}
export function useSalvarModeloImagem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => upsertModeloImagem(slug),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'ai_model_imagem'] }),
  });
}

export function useModeloGaleria(superAdmin: boolean) {
  // Org na chave: o super-admin troca de org pela sessão de suporte. Só ele vê a seção, então só ele consulta.
  const orgId = useOrgEfetivaId();
  return useQuery({ queryKey: ['configuracoes', 'ai_model_galeria', orgId], queryFn: fetchModeloGaleria, enabled: superAdmin && orgId != null });
}
export function useSalvarModeloGaleria() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => upsertModeloGaleria(slug),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracoes', 'ai_model_galeria'] }),
  });
}

/** Régua do piso da planilha: todo usuário lê (os rótulos dependem dela). */
export function usePisoPlanilha() {
  const orgId = useOrgEfetivaId();
  return useQuery({ queryKey: ['configuracoes', 'piso_planilha', orgId], queryFn: fetchPisoPlanilha, enabled: orgId != null });
}
export const MSG_RESYNC_429 = 'As promoções serão recalculadas na próxima atualização (aguarde 2 min e clique em Atualizar)';
const MSG_RESYNC_ERRO = 'O modo foi salvo, mas não foi possível recalcular as promoções agora. Clique em Atualizar na tela de Promoções.';

/** Pede a ressincronização das promoções; falha não desfaz a troca do modo, mas nunca fica em silêncio. */
async function ressincronizarPromocoes(qc: ReturnType<typeof useQueryClient>): Promise<void> {
  try {
    const { data, error } = await supabase.functions.invoke('sincronizar-promocoes', { body: {} });
    // A edge também responde 200 com `estado: 'erro'` (a lista de promoções falhou): não é sucesso.
    if (!error && (data as { estado?: string } | null)?.estado !== 'erro') return;
    if ((error as { context?: { status?: number } } | null)?.context?.status === 429) toast.warning(MSG_RESYNC_429);
    else toast.error(MSG_RESYNC_ERRO);
  } catch {
    toast.error(MSG_RESYNC_ERRO);
  } finally {
    void qc.invalidateQueries({ queryKey: ['promocoes'] });
  }
}

/** Troca a régua e ressincroniza as promoções (a projeção é gravada no modo vigente). */
export function useSalvarPisoPlanilha() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (modo: PisoPlanilha) => upsertPisoPlanilha(modo),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['configuracoes', 'piso_planilha'] });
      // Sem await: o salvar termina ao gravar a chave; o resultado do resync chega como aviso.
      void ressincronizarPromocoes(qc);
    },
  });
}
