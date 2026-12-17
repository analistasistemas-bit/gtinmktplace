// ADR-0129 adendo 17/12: família UPDATE já publicada com cores novas da planilha que vieram sem foto.
// Depois de subir as fotos aqui na Revisão, este botão manda as cores prontas ao ML num lote manual
// (edge `publicar-cores-pendentes`), sem subir a planilha de novo. Admin-only (D-7).
import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { corpoDoErroDaEdge } from '@/lib/edge-erro';
import { coresNovasParaPublicar } from '@/lib/cores-novas';
import { QK } from '@/lib/queries';
import { usePodeExecutarOperacao } from '@/hooks/useOperacoes';
import type { Familia } from '@/lib/tipos-dominio';

export function PublicarCoresNovas({ familia }: { familia: Familia }) {
  const qc = useQueryClient();
  const podeExecutar = usePodeExecutarOperacao();
  const chave = useRef<string>(crypto.randomUUID());
  const { prontas, pendentes } = coresNovasParaPublicar(familia);

  // A edge só aceita a publicada mais recente do produto; lote antigo superado mostra o motivo.
  const { data: maisRecenteId } = useQuery({
    queryKey: ['familia-publicada-mais-recente', familia.codigoPai],
    queryFn: async () => {
      const { data, error } = await supabase.from('familias').select('id')
        .eq('codigo_pai', familia.codigoPai).not('ml_item_id', 'is', null)
        .order('publicado_em', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      if (error) throw error;
      return (data?.id as string | undefined) ?? null;
    },
    enabled: pendentes > 0,
    staleTime: 30_000,
  });

  const publicar = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('publicar-cores-pendentes', {
        body: { familia_id: familia.id, chave: chave.current, codigos: prontas.map((v) => v.codigo) },
      });
      if (error) {
        const detalhe = await corpoDoErroDaEdge(error);
        throw new Error(String(detalhe?.corpo.error ?? (error as Error).message));
      }
      return data as { publicacaoOk: boolean; codigos: string[] };
    },
    onSuccess: (r) => {
      chave.current = crypto.randomUUID();
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
      qc.invalidateQueries({ queryKey: ['familia-publicada-mais-recente', familia.codigoPai] });
      if (r.publicacaoOk) {
        toast.success(`${r.codigos.length} cor(es) enviada(s) ao Mercado Livre`, {
          description: 'Acompanhe pelo novo lote na tela Lotes.',
        });
      } else {
        toast.warning('Lote criado, mas a publicação não confirmou', {
          description: 'Confira o status e reenvie, se preciso, pelo novo lote na tela Lotes.',
        });
      }
    },
    onError: (e) => toast.error('Não foi possível publicar as cores novas', { description: (e as Error).message }),
  });

  if (pendentes === 0) return null;
  const superada = maisRecenteId != null && maisRecenteId !== familia.id;
  const semFoto = pendentes - prontas.length;
  const motivo = !podeExecutar
    ? 'Só administradores publicam cores novas'
    : superada
      ? 'Este produto já foi atualizado por um lote mais novo'
      : prontas.length === 0
        ? 'Suba a foto das cores novas primeiro'
        : undefined;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
      <span className="flex-1">
        {superada
          ? 'As cores novas deste produto seguem pelo lote mais recente dele.'
          : `${pendentes} cor(es) nova(s) ainda fora do anúncio.`}
        {!superada && semFoto > 0 && ` ${semFoto} sem foto fica(m) de fora deste envio.`}
      </span>
      {!superada && (
        <Button
          size="sm"
          disabled={!!motivo || publicar.isPending}
          title={motivo}
          onClick={() => publicar.mutate()}
        >
          <Send className="mr-2 h-4 w-4" />
          {publicar.isPending ? 'Enviando…' : `Publicar ${prontas.length} cor(es) nova(s)`}
        </Button>
      )}
    </div>
  );
}
