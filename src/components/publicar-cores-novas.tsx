// ADR-0129 adendo 17/12: família UPDATE já publicada com cores novas da planilha que vieram sem foto.
// Depois de subir as fotos aqui na Revisão, este botão manda as cores prontas ao ML num lote manual
// (edge `publicar-cores-pendentes`), sem subir a planilha de novo. Admin-only (D-7).
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Copy, Send } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { BorderTrail } from '@/components/ui/border-trail';
import { supabase } from '@/lib/supabase';
import { corpoDoErroDaEdge } from '@/lib/edge-erro';
import { coresNovasParaPublicar, textoSemFotoParaCopiar } from '@/lib/cores-novas';
import { QK } from '@/lib/queries';
import { usePodeExecutarOperacao } from '@/hooks/useOperacoes';
import type { Familia } from '@/lib/tipos-dominio';

export function PublicarCoresNovas({ familia }: { familia: Familia }) {
  const qc = useQueryClient();
  const podeExecutar = usePodeExecutarOperacao();
  const chave = useRef<string>(crypto.randomUUID());
  const { prontas, semFoto: listaSemFoto, pendentes } = coresNovasParaPublicar(familia);
  const [verSemFoto, setVerSemFoto] = useState(false);
  // Lote criado: a publicação no ML segue em segundo plano. A aura fica até a família ser superada (o
  // componente some) ou a tela recarregar. ponytail: sem poll do lote; o link leva ao progresso real.
  const [loteEnviado, setLoteEnviado] = useState<string | null>(null);

  const publicar = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('publicar-cores-pendentes', {
        body: { familia_id: familia.id, chave: chave.current, codigos: prontas.map((v) => v.codigo) },
      });
      if (error) {
        const detalhe = await corpoDoErroDaEdge(error);
        throw new Error(String(detalhe?.corpo.error ?? (error as Error).message));
      }
      return data as { loteId: string; publicacaoOk: boolean; codigos: string[] };
    },
    onSuccess: (r) => {
      chave.current = crypto.randomUUID();
      if (r.publicacaoOk) setLoteEnviado(r.loteId);
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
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

  // Família superada por lote mais novo chega com pendentes = 0 (familia.superada, fetchFamilias).
  if (pendentes === 0) return null;
  const semFoto = listaSemFoto.length;
  const textoSemFoto = textoSemFotoParaCopiar(listaSemFoto);
  const copiar = (texto: string, rotulo: string) => navigator.clipboard.writeText(texto).then(
    () => toast.success(`${semFoto} ${rotulo} copiado(s)`),
    () => toast.error('Não consegui copiar. Selecione a lista e copie manualmente.'),
  );
  const motivo = !podeExecutar
    ? 'Só administradores publicam cores novas'
    : prontas.length === 0
        ? 'Suba a foto das cores novas primeiro'
        : undefined;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
      <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
      <span className="flex-1">
        {`${pendentes} cor(es) nova(s) ainda fora do anúncio.`}
        {semFoto > 0 && (
          <>
            {' '}
            <button
              type="button"
              onClick={() => setVerSemFoto((v) => !v)}
              aria-expanded={verSemFoto}
              className="font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {semFoto} sem foto
            </button>{' '}
            fica(m) de fora deste envio.
          </>
        )}
      </span>
      <BorderTrail active={publicar.isPending || !!loteEnviado} radius="var(--radius)">
        <Button
          size="sm"
          disabled={!!motivo || publicar.isPending || !!loteEnviado}
          title={motivo}
          aria-busy={publicar.isPending || !!loteEnviado}
          onClick={() => publicar.mutate()}
        >
          <Send className="mr-2 h-4 w-4" />
          {publicar.isPending ? 'Enviando…' : loteEnviado ? 'Publicando no Mercado Livre…' : `Publicar ${prontas.length} cor(es) nova(s)`}
        </Button>
      </BorderTrail>
      {loteEnviado && (
        <Link to={`/progresso/${loteEnviado}`} className="font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Acompanhar
        </Link>
      )}
      {verSemFoto && semFoto > 0 && (
        <div className="flex w-full flex-col gap-2">
          <Textarea
            readOnly
            value={textoSemFoto}
            rows={Math.min(semFoto, 10)}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="SKUs sem foto"
            className="resize-none font-mono text-xs text-foreground"
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => copiar(textoSemFoto, 'SKU(s)')}>
              <Copy className="mr-2 h-4 w-4" />
              Copiar lista
            </Button>
            <Button size="sm" variant="outline" onClick={() => copiar(listaSemFoto.map((v) => v.codigo).join('\n'), 'código(s)')}>
              <Copy className="mr-2 h-4 w-4" />
              Copiar códigos
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
