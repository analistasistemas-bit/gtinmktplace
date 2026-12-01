import { Fragment, type ReactElement, type ReactNode } from 'react';
import { AlertTriangle, Boxes, ChevronRight, Clock, Layers, Loader2, Package } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { EstadoKit, MarcaKit, TipoKit } from '@/lib/publicados';

// Classes escolhidas para contraste >= 4,5:1 nos dois temas (não trocar por chart-* no texto).
const CLASSES: Record<TipoKit, { tem: string; e?: string }> = {
  vinculado: {
    tem: 'border-teal-600/30 bg-teal-500/10 text-teal-800 dark:text-teal-300',
    e: 'border-transparent bg-teal-700 text-white',
  },
  variacao: {
    tem: 'border-violet-600/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
    e: 'border-transparent bg-violet-600 text-white',
  },
  // Papel "e" não existe: a LinhaKitVirtual já tem a pill.
  virtual: { tem: 'border-info/20 bg-info/10 text-info' },
};

// Falha vence a cor do tipo: o operador vê o erro na lista sem expandir a linha (Diego, 15/11).
const FALHA = 'border-destructive/40 bg-destructive/10 text-destructive';

const ICONE_NORMAL = { vinculado: Package, variacao: Layers, virtual: Boxes } as const;

function Icone({ tipo, estado }: { tipo: TipoKit; estado: EstadoKit }) {
  const cls = 'h-3 w-3';
  if (estado === 'falha') return <AlertTriangle aria-hidden className={cls} />;
  if (estado === 'montando') return <Loader2 aria-hidden className={cn(cls, 'motion-safe:animate-spin')} />;
  if (estado === 'aguardando') return <Clock aria-hidden className={cls} />;
  const Normal = ICONE_NORMAL[tipo];
  return <Normal aria-hidden className={cls} />;
}

export function BadgesKit({ marcas, className, popover }: {
  marcas: MarcaKit[];
  className?: string;
  /** Marca clicável: devolve quem embrulha o botão-gatilho num popover (no lugar do tooltip); null = tooltip. */
  popover?: (m: MarcaKit) => ((gatilho: ReactElement) => ReactNode) | null;
}) {
  const visiveis = marcas.filter((m) => CLASSES[m.tipo][m.papel]);
  if (visiveis.length === 0) return null;

  return (
    <TooltipProvider>
      <div className={cn('flex flex-wrap items-center gap-1', className)}>
        {visiveis.map((m, i) => {
          const embrulhar = popover?.(m) ?? null;
          const comPopover = !!embrulhar;
          const botao = (
            <button
              type="button"
              data-tipo={m.tipo}
              data-papel={m.papel}
              data-estado={m.estado}
              onClick={(e) => e.stopPropagation()}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-left text-xs font-medium outline-none sm:whitespace-nowrap focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
                m.estado === 'falha' ? FALHA : CLASSES[m.tipo][m.papel],
                comPopover && 'cursor-pointer hover:opacity-80',
              )}
            >
              <Icone tipo={m.tipo} estado={m.estado} />
              {m.rotulo}
              {comPopover && <ChevronRight aria-hidden className="-mr-0.5 h-3 w-3" />}
            </button>
          );
          const chave = `${m.tipo}-${m.papel}-${i}`;
          if (embrulhar) return <Fragment key={chave}>{embrulhar(botao)}</Fragment>;
          return (
            <Tooltip key={chave}>
              <TooltipTrigger asChild>{botao}</TooltipTrigger>
              <TooltipContent>{m.detalhe}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
}
