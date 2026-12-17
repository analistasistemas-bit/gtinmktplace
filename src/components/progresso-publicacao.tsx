import { Loader2 } from 'lucide-react';
import { Progress } from '@/components/ui/progress';

/**
 * Contador do envio ao Mercado Livre (publicar ou atualizar estoque), pelo status real das famílias.
 * Usado no Relatório e na tela do lote: lá ele aparece mesmo se a resposta do "Atualizar estoque"
 * falhar com as mensagens já na fila (incidente de 17/12/2026, tela parada em "Atualizando…").
 */
export function ProgressoPublicacao({ familias, loteStatus }: {
  familias: { status: string }[];
  loteStatus?: string;
}) {
  const concluidas = familias.filter((f) => f.status === 'publicado').length;
  const naFila = familias.filter((f) => f.status === 'publicando').length;
  const comErro = familias.filter((f) => f.status === 'erro').length;
  // ponytail: 'erro' de antes do envio (ex.: IA) conta como concluída; separar exige saber quem entrou neste envio.
  if (naFila === 0 && loteStatus !== 'publicando') return null;

  const total = concluidas + naFila + comErro;
  const feitas = concluidas + comErro;
  const pct = total > 0 ? Math.round((feitas / total) * 100) : 0;
  return (
    <div className="mb-6 space-y-2 rounded-lg border border-info/30 bg-info/5 px-4 py-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 font-medium text-info">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          Enviando ao Mercado Livre…
        </span>
        <span className="tabular-nums text-muted-foreground">{feitas} de {total} concluídas ({pct}%)</span>
      </div>
      <Progress value={pct} className="h-2" />
      <p className="text-xs text-muted-foreground tabular-nums">
        {naFila} na fila · {comErro} com erro · pode sair desta tela, o envio continua sozinho.
      </p>
    </div>
  );
}
