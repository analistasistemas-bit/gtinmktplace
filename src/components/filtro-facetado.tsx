import { useState } from 'react';
import { Check, CirclePlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from '@/components/ui/command';
import { cn } from '@/lib/utils';
import type { FiltroValores } from '@/lib/publicados';

export interface OpcaoFaceta {
  valor: string;
  rotulo: string;
  /** Contagem indisponível só desta opção (ex.: canais carregando): sem número. */
  semContagem?: boolean;
  /** Não pode ser marcada agora (dado indisponível); se já marcada, pode ser desmarcada. */
  bloqueada?: boolean;
}

interface Props {
  titulo: string;
  opcoes: OpcaoFaceta[];
  filtro: FiltroValores | null | undefined;
  /** undefined = contagem indisponível (ex.: kits carregando): a coluna de número some. */
  contagens?: ReadonlyMap<string, number>;
  /** Atalhos que marcam um grupo de valores de uma vez (ex.: "Com problema"). */
  atalhos?: { rotulo: string; valores: string[] }[];
  onChange: (f: FiltroValores | null) => void;
}

/** Filtro facetado (ADR-0218): várias opções em OU, operador é/não é e contagem por opção. */
export function FiltroFacetado({ titulo, opcoes, filtro, contagens, atalhos, onChange }: Props) {
  const marcados = new Set(filtro?.valores ?? []);
  // Operador escolhido com a faceta vazia vale para a 1ª seleção (senão "não é" se perderia).
  const [negarPendente, setNegarPendente] = useState(false);
  const negar = filtro ? !!filtro.negar : negarPendente;
  const rotulo = (v: string) => opcoes.find((o) => o.valor === v)?.rotulo ?? v;

  const aplicar = (valores: string[], neg = negar) => {
    setNegarPendente(neg);
    onChange(valores.length > 0 ? (neg ? { valores, negar: true } : { valores }) : null);
  };
  const alternar = (v: string) => {
    const s = new Set(marcados);
    if (s.has(v)) s.delete(v); else s.add(v);
    aplicar(opcoes.map((o) => o.valor).filter((x) => s.has(x)));
  };
  const valoresOrdenados = opcoes.map((o) => o.valor).filter((v) => marcados.has(v));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            'h-8 justify-start border-dashed text-sm font-normal',
            marcados.size > 0 && 'border-solid border-primary/40 bg-primary/5',
          )}
          aria-label={marcados.size > 0 ? `${titulo}: ${negar ? 'não é ' : ''}${valoresOrdenados.map(rotulo).join(', ')}` : `Filtrar por ${titulo.toLowerCase()}`}
        >
          <CirclePlus className={cn('size-3.5', marcados.size > 0 && 'rotate-45 text-primary transition-transform')} />
          {titulo}
          {marcados.size > 0 && (
            <>
              <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
              {negar && <span className="font-medium text-destructive" aria-hidden>≠</span>}
              <span className="max-w-[140px] truncate font-medium text-foreground">{rotulo(valoresOrdenados[0])}</span>
              {marcados.size > 1 && (
                <span className="rounded-full bg-primary/15 px-1.5 text-[11px] font-semibold tabular-nums text-primary">
                  +{marcados.size - 1}
                </span>
              )}
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(18rem,calc(100vw-2rem))] p-0" align="start">
        <div className="flex items-center gap-1 border-b p-1.5" role="group" aria-label="Operador">
          {[false, true].map((n) => (
            <button
              key={String(n)}
              type="button"
              aria-pressed={negar === n}
              onClick={() => aplicar(valoresOrdenados, n)}
              className={cn(
                'flex-1 rounded-sm px-2 py-1 text-xs font-medium transition-colors',
                negar === n
                  ? n ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {n ? 'não é' : 'é'}
            </button>
          ))}
        </div>
        <Command>
          {/* Sempre presente: recebe o foco e leva as setas à lista (teclado e leitor de tela). */}
          <CommandInput placeholder={`Buscar ${titulo.toLowerCase()}…`} />
          <CommandList>
            <CommandEmpty>Nada encontrado.</CommandEmpty>
            {atalhos && atalhos.length > 0 && (
              <>
                <CommandGroup heading="Atalhos">
                  {atalhos.map((a) => {
                    // Atalho é sempre "é": "não é Moderado, Inativo" excluiria justamente os com problema.
                    const ativo = !negar && a.valores.length === marcados.size && a.valores.every((v) => marcados.has(v));
                    return (
                      <CommandItem key={a.rotulo} value={`atalho ${a.rotulo}`} aria-checked={ativo}
                        onSelect={() => aplicar(ativo ? [] : a.valores, false)}>
                        <Caixa marcada={ativo} />
                        <span className="flex-1">{a.rotulo}</span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
                <CommandSeparator />
              </>
            )}
            <CommandGroup>
              {opcoes.map((o) => {
                const n = contagens?.get(o.valor) ?? 0;
                const comNumero = contagens && !o.semContagem;
                return (
                  <CommandItem key={o.valor} value={`${o.rotulo} ${o.valor}`} aria-checked={marcados.has(o.valor)}
                    disabled={o.bloqueada && !marcados.has(o.valor)} onSelect={() => alternar(o.valor)}>
                    <Caixa marcada={marcados.has(o.valor)} />
                    <span className={cn('flex-1 truncate', comNumero && n === 0 && !marcados.has(o.valor) && 'text-muted-foreground')}>
                      {o.rotulo}
                    </span>
                    {comNumero && <span className="ml-2 font-mono text-xs tabular-nums text-muted-foreground">{n}</span>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            {marcados.size > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem value="__limpar" onSelect={() => onChange(null)} className="justify-center text-muted-foreground">
                    <X className="size-3.5" /> Limpar filtro
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function Caixa({ marcada }: { marcada: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-4 items-center justify-center rounded-[4px] border transition-colors',
        marcada ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
      )}
    >
      {marcada && <Check className="size-3" />}
    </span>
  );
}
