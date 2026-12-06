import type { ComponentProps, ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AbasViews } from '@/components/abas-views';

/** Barra das duas tabelas do Ads (ADR-0219 F8): views, busca, faceta, Limpar e o controle de colunas à direita. */
export function BarraTabelaAds({ views, textoBusca, onBusca, rotuloBusca, faceta, filtrando, onLimpar, direita }: {
  views?: ComponentProps<typeof AbasViews>;
  textoBusca: string;
  onBusca: (q: string) => void;
  rotuloBusca: string;
  faceta: ReactNode;
  filtrando: boolean;
  onLimpar: () => void;
  direita?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      {views && <AbasViews {...views} />}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative sm:w-72">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={textoBusca} onChange={e => onBusca(e.target.value)} placeholder="Buscar nome ou código"
            aria-label={rotuloBusca} className="h-8 pl-8 text-sm max-sm:h-11 max-sm:text-base pointer-coarse:h-11" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {faceta}
          {filtrando && (
            <Button type="button" variant="ghost" size="sm" className="h-8 max-sm:h-11 pointer-coarse:h-11" onClick={onLimpar}>
              <X aria-hidden className="mr-1.5 h-3.5 w-3.5" />
              Limpar filtros
            </Button>
          )}
        </div>
        {direita && <div className="sm:ml-auto">{direita}</div>}
      </div>
    </div>
  );
}
