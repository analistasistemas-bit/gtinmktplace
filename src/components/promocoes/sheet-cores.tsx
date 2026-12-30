import { Wallet } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { StatusPill } from '@/components/ui/status-pill';
import { fmtBRL } from '@/lib/formato';
import { formatarNomeProduto } from '@/lib/texto';
import { cn } from '@/lib/utils';
import { MOTIVO_COR as MOTIVO, rotuloMlb, type CorProjetada, type ItemPromocao } from '@/lib/promocoes';
import { detalheLiquido, parteDoMl } from '@/lib/promocao-simulacao';
import { SEMAFORO_UI } from './contagem-semaforo';

const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** O que muda no resultado da cor se o ML pagar a parte dele. Na régua do preço de venda o mínimo não depende do líquido. */
function avisoComMl(c: CorProjetada, banca: number): string | null {
  if (c.liquido == null || c.custo == null) return null;
  const com = c.liquido + banca;
  const minimo = c.modo_piso !== 'preco_venda' && c.piso != null && c.liquido < c.piso && com >= c.piso;
  if (c.semaforo === 'vermelho') return com >= c.custo ? `Só deixa de dar prejuízo${minimo ? ' e atinge o mínimo' : ''} com a parte do ML.` : null;
  return c.semaforo === 'amarelo' && minimo ? 'Só atinge o mínimo com a parte do ML.' : null;
}

export function SheetCores({ item, simulado = false, onClose }: { item: ItemPromocao | null; simulado?: boolean; onClose: () => void }) {
  const banca = item ? parteDoMl(item) : null;
  return (
    <Sheet open={item != null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {item && (
          <>
            <SheetHeader>
              <SheetTitle className="pr-8">{formatarNomeProduto(item.titulo) || item.ml_item_id}</SheetTitle>
              <SheetDescription>
                {rotuloMlb(item)} · {simulado ? 'preço simulado' : 'preço da promoção'} {item.preco_avaliado != null ? fmtBRL(item.preco_avaliado) : '—'}
              </SheetDescription>
            </SheetHeader>
            <ul className="flex flex-col divide-y divide-border px-4">
              {item.projecao.map((c, i) => {
                const ui = SEMAFORO_UI[c.semaforo];
                // Mesmo "Você recebe por venda" de Publicados (card-voce-recebe), com a tarifa do preço exato.
                const d = detalheLiquido(c, item.preco_avaliado);
                return (
                  <li key={c.variation_id ?? i} className="flex flex-col gap-2 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 truncate font-medium">{c.cor ?? 'Única'}</p>
                      {d && <StatusPill tone={ui.tone} title={ui.label}><ui.Icon className="size-3.5" aria-hidden />{ui.label}</StatusPill>}
                    </div>
                    {d ? (
                      <div className="rounded-md border bg-card p-2 shadow-sm">
                        <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                          <Wallet className="size-3.5" aria-hidden /> Você recebe por venda
                        </div>
                        <p className="mb-1 text-xs text-muted-foreground">
                          preço <span className="font-medium text-foreground">{fmtBRL(item.preco_avaliado!)}</span>
                          {' · '}custo do produto <span className="font-medium text-foreground">{fmtBRL(c.custo!)}</span>
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-foreground">{fmtBRL(d.recebe)}</p>
                        <div className="text-[11px] tabular-nums text-muted-foreground">
                          <p>comissão −{fmtBRL(d.comissao)} ({pct(d.comissaoPct)}{c.comissao_fixa ? ` + ${fmtBRL(c.comissao_fixa)}` : ''})</p>
                          {d.imposto > 0 && <p>imposto −{fmtBRL(d.imposto)} ({pct(d.aliquotaPct)})</p>}
                          <p>{d.frete > 0 ? <>frete grátis ao comprador por sua conta −{fmtBRL(d.frete)}</> : 'sem frete por sua conta'}</p>
                        </div>
                        <p className={cn('mt-0.5 text-[11px]', d.lucro < 0 ? 'text-destructive' : 'text-success')}>
                          {d.lucro < 0 ? 'prejuízo ' : 'lucro '}
                          <span className="font-semibold">{fmtBRL(d.lucro)}</span>
                          {' · margem '}
                          <span className="font-semibold">{d.margem != null ? `${Math.round(d.margem * 100)}%` : '—'}</span>
                          {' · markup '}
                          <span className="font-semibold">{Math.round(d.markup * 100)}%</span>
                        </p>
                        {banca != null && (
                          <div className="mt-1.5 border-t pt-1.5 text-[11px] text-muted-foreground">
                            <p>com a parte do ML, {d.lucro + banca < 0 ? 'prejuízo' : 'lucro'} estimado <span className="font-semibold text-foreground">{fmtBRL(d.lucro + banca)}</span></p>
                            <p>O ML banca {pct(item.ml_pct!)} de {fmtBRL(item.preco_original!)} = {fmtBRL(banca)}, como desconto na comissão. Ele pode mudar o percentual durante a campanha.</p>
                            {avisoComMl(c, banca) && <p className="font-medium text-warning">{avisoComMl(c, banca)}</p>}
                          </div>
                        )}
                        {c.piso != null && <p className="mt-0.5 text-[11px] text-muted-foreground">{c.modo_piso === 'preco_venda' ? 'preço mín. venda' : 'mín. líquido'} {fmtBRL(c.piso)}</p>}
                        {c.motivo === 'sem_preco_minimo' && <p className="mt-0.5 text-[11px] text-muted-foreground">{MOTIVO.sem_preco_minimo}</p>}
                      </div>
                    ) : (
                      <span className="text-sm text-muted-foreground">{MOTIVO[c.motivo ?? ''] ?? 'Sem custo no PubliAI'}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
