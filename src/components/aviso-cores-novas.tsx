import { useId, useState } from 'react';
import { AlertTriangle, ChevronDown, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { codigosCoresNovas, textoCoresNovasAgrupado, type FamiliaCorNova } from '@/lib/cores-novas';
import { cn } from '@/lib/utils';

interface AvisoCoresNovasProps {
  coresNovas: FamiliaCorNova[];
  totalCoresNovas: number;
  /** Filtra a Revisão nesta família (busca pelo código PAI). */
  onVerFamilia?: (codigoPai: string) => void;
}

export function AvisoCoresNovas({ coresNovas, totalCoresNovas, onVerFamilia }: AvisoCoresNovasProps) {
  const [expandido, setExpandido] = useState(false);
  const detalheId = useId();
  const qtdFamilias = coresNovas.length;

  const copiar = (texto: string, rotulo: string) => navigator.clipboard.writeText(texto).then(
    () => toast.success(`${totalCoresNovas} ${rotulo} copiado(s)`),
    () => toast.error('Não consegui copiar. Tente de novo.'),
  );

  return (
    <div className="border-b border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
        <p className="min-w-0 flex-1">
          <strong>{totalCoresNovas} cor(es) nova(s)</strong> vieram na planilha e precisam de foto
          para publicar.
          {!expandido && qtdFamilias > 0 && (
            <>
              {' '}
              Afetam {qtdFamilias} família{qtdFamilias !== 1 ? 's' : ''}.
            </>
          )}
        </p>
        <button
          type="button"
          onClick={() => setExpandido((v) => !v)}
          aria-expanded={expandido}
          aria-controls={detalheId}
          className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded-sm font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expandido ? 'Recolher aviso' : 'Ver famílias afetadas'}
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-(--motion-duration-micro)',
              expandido && 'rotate-180',
            )}
            aria-hidden
          />
        </button>
      </div>
      {expandido && (
        <div
          id={detalheId}
          className="mt-2 flex flex-col gap-2 motion-safe:animate-in fade-in-0 slide-in-from-top-1 duration-(--motion-duration-state) motion-reduce:animate-none"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">
              {qtdFamilias} família{qtdFamilias !== 1 ? 's' : ''}. Suba a foto de cada cor nova dentro da família.
            </span>
            <div className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => copiar(textoCoresNovasAgrupado(coresNovas), 'SKU(s)')}>
                <Copy className="mr-2 h-4 w-4" />
                Copiar lista
              </Button>
              <Button size="sm" variant="outline" onClick={() => copiar(codigosCoresNovas(coresNovas), 'código(s)')}>
                <Copy className="mr-2 h-4 w-4" />
                Copiar códigos
              </Button>
            </div>
          </div>
          <ul className="max-h-72 divide-y divide-warning/20 overflow-y-auto rounded-md border border-warning/30">
            {coresNovas.map((f) => (
              <li key={f.codigoPai} className="flex items-center gap-3 px-3 py-1.5">
                <span className="w-16 shrink-0 text-right font-mono tabular-nums">
                  {f.itens.length} {f.itens.length === 1 ? 'cor' : 'cores'}
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground" title={f.titulo}>
                  {f.titulo || f.codigoPai}
                </span>
                <span className="shrink-0 font-mono text-muted-foreground">{f.codigoPai}</span>
                {onVerFamilia && (
                  <button
                    type="button"
                    onClick={() => onVerFamilia(f.codigoPai)}
                    className="shrink-0 rounded-sm font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Ver
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
