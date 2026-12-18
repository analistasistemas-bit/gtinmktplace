import { useState } from 'react';
import { CirclePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { parseNumeroPtBr } from '@/lib/formato';

export interface Faixa { min: number | null; max: number | null }

interface Props {
  titulo: string;
  /** Sufixo do valor no botão e nos campos (ex.: "%"). */
  unidade?: string;
  faixa: Faixa | null;
  onChange: (f: Faixa | null) => void;
}

// `%` digitado junto é aceito; outro texto inválido não aplica (não vira "sem limite" em silêncio).
const paraNum = (t: string) => parseNumeroPtBr(t.replace('%', ''));
const paraTexto = (n: number | null | undefined) => (n == null ? '' : String(n));

/** Filtro de intervalo numérico (mín/máx inclusivos), no mesmo visual do FiltroFacetado. */
export function FiltroFaixa({ titulo, unidade = '', faixa, onChange }: Props) {
  const [aberto, setAberto] = useState(false);
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [erro, setErro] = useState(false);
  const ativo = faixa != null;
  const resumo = !faixa ? '' : faixa.min != null && faixa.max != null ? `${faixa.min}${unidade} a ${faixa.max}${unidade}`
    : faixa.min != null ? `≥ ${faixa.min}${unidade}` : `≤ ${faixa.max}${unidade}`;

  const abrir = (v: boolean) => {
    if (v) { setMin(paraTexto(faixa?.min)); setMax(paraTexto(faixa?.max)); setErro(false); }
    setAberto(v);
  };
  const aplicar = () => {
    const a = paraNum(min);
    const b = paraNum(max);
    if (Number.isNaN(a) || Number.isNaN(b)) { setErro(true); return; }
    onChange(a == null && b == null ? null : { min: a, max: b });
    setAberto(false);
  };

  return (
    <Popover open={aberto} onOpenChange={abrir}>
      <PopoverTrigger asChild>
        <Button
          variant="outline" size="sm"
          className={cn('h-8 justify-start border-dashed text-sm font-normal', ativo && 'border-solid border-primary/40 bg-primary/5')}
          aria-label={ativo ? `${titulo}: ${resumo}` : `Filtrar por ${titulo.toLowerCase()}`}
        >
          <CirclePlus className={cn('size-3.5', ativo && 'rotate-45 text-primary transition-transform')} />
          {titulo}
          {ativo && (
            <>
              <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
              <span className="font-medium text-foreground">{resumo}</span>
            </>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="start">
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); aplicar(); }}>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Mínimo{unidade && ` (${unidade})`}
              <Input inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} placeholder="Sem mínimo" aria-label={`${titulo} mínimo`} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Máximo{unidade && ` (${unidade})`}
              <Input inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} placeholder="Sem máximo" aria-label={`${titulo} máximo`} />
            </label>
          </div>
          {erro && <p className="text-xs text-danger" role="alert">Use só números (ex.: 150 ou -10).</p>}
          <div className="flex justify-end gap-2">
            {ativo && (
              <Button type="button" variant="ghost" size="sm" onClick={() => { onChange(null); setAberto(false); }}>Limpar</Button>
            )}
            <Button type="submit" size="sm">Aplicar</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
