// ADR-0215: correção opcional do operador ao gerar de novo uma imagem por IA (≤ 300 caracteres).
import { useId } from 'react';
import { Textarea } from '@/components/ui/textarea';

const MAX = 300;

export function CampoCorrecaoIA({ valor, onChange, disabled }: {
  valor: string; onChange: (v: string) => void; disabled?: boolean;
}) {
  const id = useId();
  const idContador = `${id}-contador`;
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium">O que corrigir? (opcional)</label>
      <Textarea
        id={id} value={valor} maxLength={MAX} aria-describedby={idContador} disabled={disabled} rows={2} className="min-h-0 text-xs md:text-xs"
        placeholder="Ex.: a tampa é branca; faltou uma unidade."
        onChange={(e) => onChange(e.target.value.slice(0, MAX))}
      />
      <span id={idContador} className="justify-self-end text-xs text-muted-foreground">{valor.length}/{MAX}</span>
    </div>
  );
}

export function GeradaComCorrecao({ correcao }: { correcao: string | null | undefined }) {
  if (!correcao) return null;
  return <p className="text-xs text-muted-foreground">Gerada com a correção: {correcao}</p>;
}
