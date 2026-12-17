import { useState } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import type { AnomaliasPlanilha } from '@/lib/tipos-dominio';

/** Linhas da planilha que não entraram no lote; o clique mostra os códigos e o motivo de cada grupo. */
export function AvisoDescartes({ anomalias }: { anomalias: AnomaliasPlanilha }) {
  const [verDescartes, setVerDescartes] = useState(false);
  return (
      <div className="mb-4 rounded-md border border-warning/30 bg-warning/10 text-sm text-warning motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
        <button
          type="button"
          onClick={() => setVerDescartes((v) => !v)}
          aria-expanded={verDescartes}
          className="flex w-full items-start gap-2 px-3 py-2 text-left"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">
            Linhas descartadas da planilha:
            {anomalias.codigos_duplicados.length > 0 && (
              <> {anomalias.codigos_duplicados.length} código(s) duplicado(s)</>
            )}
            {anomalias.filhos_orfaos.length > 0 && (
              <> · {anomalias.filhos_orfaos.length} variação(ões) órfã(s)</>
            )}
            {anomalias.familias_sem_filho.length > 0 && (
              <> · {anomalias.familias_sem_filho.length} família(s) sem variação</>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs underline-offset-2 hover:underline">
            {verDescartes ? 'Ocultar' : 'Ver quais'}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${verDescartes ? 'rotate-180' : ''}`} />
          </span>
        </button>
        {verDescartes && (
          <div className="space-y-2 border-t border-warning/30 px-3 py-2 pl-9 text-foreground">
            {[
              { titulo: 'Código duplicado', motivo: 'o mesmo CODIGO aparece em mais de uma linha', codigos: anomalias.codigos_duplicados },
              { titulo: 'Variação órfã', motivo: 'o PAI informado não é uma linha-pai (PAI = 0) da planilha', codigos: anomalias.filhos_orfaos },
              { titulo: 'Família sem variação', motivo: 'linha PAI = 0 sem nenhuma variação embaixo', codigos: anomalias.familias_sem_filho },
            ].filter((g) => g.codigos.length > 0).map((g) => (
              <div key={g.titulo}>
                <p className="font-medium">{g.titulo} <span className="font-normal text-muted-foreground">({g.motivo})</span></p>
                <p className="font-mono text-xs tabular-nums">{g.codigos.join(', ')}</p>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Essas linhas não entraram no lote. Corrija na planilha e envie de novo se precisar delas.</p>
          </div>
        )}
      </div>
  );
}
