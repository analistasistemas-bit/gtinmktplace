// Kit vinculado na adesão: logo abaixo do "Você recebe por venda", o preço de HOJE do anúncio avulso da base (cheio ou
// em promoção) e a comparação com o kit — o kit precisa sair mais barato que N avulsos. Não é kit → não aparece.
import { Package } from 'lucide-react';
import { fmtBRL } from '@/lib/formato';
import { useUnitarioKit } from '@/hooks/useOperacoes';

const cent = (n: number) => Math.round(n * 100);

export function UnitarioKit({ mlItemId, precoKit }: { mlItemId: string; precoKit: number }) {
  const { data: u, isLoading } = useUnitarioKit(mlItemId);
  // ponytail: resposta da edge antiga (sem preco_atual) durante o deploy → sem bloco.
  if (isLoading || !u || typeof u.preco_atual !== 'number') return null;
  const n = u.unidades;
  const avulsos = cent(u.preco_atual) * n / 100;
  const compensa = cent(precoKit) < cent(avulsos);
  const pct = Math.round((1 - precoKit / avulsos) * 100);
  return (
    <div className="mt-2 rounded-md border p-2 shadow-sm" data-testid="unitario-kit">
      <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Package className="size-3.5" aria-hidden /> Produto unitário
        <span className="font-normal">· {u.base_item_id}</span>
      </div>
      <p className="text-xs tabular-nums text-muted-foreground">
        hoje <span className="font-medium text-foreground">{fmtBRL(u.preco_atual)}</span>
        {u.preco_regular != null ? ` em promoção (de ${fmtBRL(u.preco_regular)})` : ' (sem promoção)'}
      </p>
      {compensa ? (
        <p className="mt-0.5 text-xs tabular-nums text-success">
          {n} avulsos = {fmtBRL(avulsos)} · kit {fmtBRL(precoKit)} = {fmtBRL(precoKit / n)}/un →{' '}
          <span className="font-semibold">{pct}% mais barato</span>
        </p>
      ) : (
        <p className="mt-0.5 text-xs tabular-nums text-destructive">
          kit não compensa: {n} avulsos saem por <span className="font-semibold">{fmtBRL(avulsos)}</span>
        </p>
      )}
    </div>
  );
}
