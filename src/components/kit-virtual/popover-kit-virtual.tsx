// Popover do Kit Virtual em Publicados (plano 2026-11-30): a partir da badge "Compõe kit virtual" lista os
// kits do produto; a partir da pill "Kit Virtual", os produtos do kit. Só apresentação — quem monta as
// linhas é Publicados (identidade do componente e status ao vivo por MLB em lib/publicados).
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ExternalLink, LocateFixed } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface LinhaPopoverKit {
  chave: string;
  /** Exibida como "2×" quando maior que 1. */
  quantidade?: number;
  titulo: string;
  /** Segmentos da linha de apoio (MLB, Clássico/Premium, preço, estoque), unidos por " · ". */
  detalhe: string[];
  /** Pill de status — só quando foge do normal (ativo fica quieto). */
  status?: ReactNode;
  linkMl?: string | null;
  /** MLB da linha da tabela que "Ver na lista" destaca. */
  mlItemIdDestino?: string | null;
  /** Componente sem anúncio no PubliAI: linha apagada (sem "Ver na lista"; o ML segue se houver link). */
  semAnuncio?: boolean;
}

export function PopoverKitVirtual({ titulo, linhas, onVerNaLista, children }: {
  titulo: string;
  linhas: LinhaPopoverKit[];
  onVerNaLista: (mlItemId: string) => void;
  /** Gatilho: um único botão (a badge ou a pill). */
  children: ReactElement;
}) {
  const [aberto, setAberto] = useState(false);
  // "Ver na lista" leva o foco para a linha destino: o Radix não pode devolvê-lo ao gatilho depois.
  const indoParaLinha = useRef(false);

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>{children}</PopoverTrigger>
      <PopoverContent
        aria-label={titulo}
        align="start"
        className="w-80 p-0"
        onClick={(e) => e.stopPropagation()}
        onCloseAutoFocus={(e) => {
          if (indoParaLinha.current) { e.preventDefault(); indoParaLinha.current = false; }
        }}
      >
        <p className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">
          {titulo} · {linhas.length}
        </p>
        <ul className="max-h-80 divide-y overflow-y-auto">
          {linhas.map((l) => (
            <li key={l.chave} className={cn('space-y-1 px-3 py-2', l.semAnuncio && 'text-muted-foreground')}>
              <div className="flex items-start gap-2">
                {l.quantidade != null && l.quantidade > 1 && (
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-info">{l.quantidade}×</span>
                )}
                <p className={cn('min-w-0 flex-1 text-sm break-words line-clamp-2', !l.semAnuncio && 'font-medium')}>{l.titulo}</p>
                {l.status && <span className="shrink-0">{l.status}</span>}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {l.detalhe.map((s, i) => (
                  <span key={s}>{i > 0 && ' · '}<span className="whitespace-nowrap">{s}</span></span>
                ))}
              </p>
              {(l.linkMl || l.mlItemIdDestino) && (
                <div className="-ml-2 flex gap-1">
                  {l.linkMl && (
                    <Button asChild variant="ghost" size="xs">
                      <a href={l.linkMl} target="_blank" rel="noopener noreferrer" aria-label={`Abrir no Mercado Livre: ${l.titulo}`}>
                        <ExternalLink aria-hidden />ML
                      </a>
                    </Button>
                  )}
                  {l.mlItemIdDestino && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={`Ver na lista: ${l.titulo}`}
                      onClick={() => {
                        indoParaLinha.current = true;
                        setAberto(false);
                        onVerNaLista(l.mlItemIdDestino as string);
                      }}
                    >
                      <LocateFixed aria-hidden />Ver na lista
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
