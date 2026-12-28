import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartColumn, ListFilter, Package } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtBRL, fmtInt } from '@/lib/formato';
import { formatarNomeProduto } from '@/lib/texto';
import type { Passo } from '@/lib/calendario-brt';
import { EIXO, TOOLTIP, kCompacto, marcaParcial } from '@/components/sku-dossie/serie-pontos';
import { LinkDossie } from '@/components/faturamento/ranking-sku';
import { ThumbAmpliavel } from '@/components/faturamento/pilha-thumbs';
import {
  GRUPOS, ROTULO_GRUPO, resumir, type GrupoDevolucao, type ItemRanking, type LinhaAnalise, type PontoDevolucao,
} from '@/lib/analise-devolucoes';

/** Cor fixa por grupo: segue o grupo, nunca a posição (filtrar não repinta os que ficam). */
export const COR_GRUPO: Record<GrupoDevolucao, string> = {
  devolucao: 'var(--chart-1)', mediacao: 'var(--chart-3)', sem_devolucao: 'var(--chart-4)',
};
const FOCO = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
export const nPedidos = (n: number) => `${fmtInt(n)} ${n === 1 ? 'pedido' : 'pedidos'}`;

export function Painel({ icone: Icone, titulo, detalhe, className, children }: {
  icone: typeof Package; titulo: string; detalhe?: string; className?: string; children: ReactNode;
}) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-lg border bg-card px-3 py-2.5 shadow-sm', className)}>
      <header className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <h3 className="flex items-center gap-1.5 font-medium">
          <Icone className="h-3.5 w-3.5 shrink-0" aria-hidden />{titulo}
        </h3>
        {detalhe && <span>{detalhe}</span>}
      </header>
      {children}
    </section>
  );
}

const Vazio = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;

/** Legenda do gráfico que também é o filtro por grupo: valor e pedidos de cada um, sempre os três. */
export function LegendaGrupos({ linhas, marcados, onGrupo }: {
  /** Recorte sem a faceta Grupo: o grupo não marcado continua mostrando o próprio número. */
  linhas: LinhaAnalise[]; marcados: string[]; onGrupo: (g: GrupoDevolucao) => void;
}) {
  return (
    <ul className="grid gap-2 sm:grid-cols-3" aria-label="Filtrar por grupo">
      {GRUPOS.map((g) => {
        const r = resumir(linhas.filter((l) => l.grupo === g));
        const ativo = marcados.includes(g);
        return (
          <li key={g}>
            <button type="button" aria-pressed={ativo} onClick={() => onGrupo(g)}
              className={cn('flex min-h-11 w-full items-start gap-2 rounded-md border px-3 py-2 text-left transition-colors hover:bg-muted/50', FOCO,
                ativo && 'border-primary bg-primary/5')}>
              <span className="mt-1 size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: COR_GRUPO[g] }} aria-hidden />
              <span className="min-w-0">
                <span className="block text-xs text-muted-foreground">{ROTULO_GRUPO[g]}</span>
                <span className="block text-sm font-semibold tabular-nums">{fmtBRL(r.valor)}</span>
                <span className="block text-xs tabular-nums text-muted-foreground">{nPedidos(r.pedidos)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function EvolucaoDevolucoes({ serie, passo, children }: { serie: PontoDevolucao[]; passo: Passo; children: ReactNode }) {
  const dados = serie.map((p) => ({ ...p, rotulo: p.intervalo.rotulo, parcial: p.intervalo.incompleto, marca: marcaParcial(p.intervalo) }));
  const unidade = passo === 'semana' ? 'semana' : 'mês';
  const parcial = dados.some((d) => d.parcial) ? `, barra esmaecida = ${passo === 'semana' ? 'semana incompleta' : 'mês incompleto'}` : '';
  return (
    <Painel icone={ChartColumn} titulo="Valor estornado no tempo" detalhe={`por ${unidade}${parcial}. Clique num grupo para filtrar`}>
      {children}
      <div className="mt-4 h-56" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart accessibilityLayer={false} data={dados} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="rotulo" tick={EIXO} stroke="var(--border)" tickLine={false} minTickGap={12} />
            <YAxis width={44} tick={EIXO} stroke="var(--border)" tickLine={false} tickFormatter={(v) => kCompacto(Number(v))} />
            <Tooltip {...TOOLTIP}
              labelFormatter={(_, payload) => {
                const d = payload?.[0]?.payload as (typeof dados)[number] | undefined;
                return d ? `${passo === 'semana' ? 'Semana de ' : ''}${d.rotulo}${d.marca ? ` ${d.marca}` : ''}: ${fmtBRL(d.total)} em ${nPedidos(d.pedidos)}` : '';
              }}
              formatter={(v, nome) => [fmtBRL(Number(v)), nome]} />
            {GRUPOS.map((g) => (
              <Bar key={g} dataKey={g} name={ROTULO_GRUPO[g]} stackId="v" fill={COR_GRUPO[g]} stroke="var(--card)" strokeWidth={1}
                maxBarSize={36} isAnimationActive={false}>
                {dados.map((d) => <Cell key={d.intervalo.inicio} fillOpacity={d.parcial ? 0.5 : 1} />)}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Valor estornado por {unidade}</caption>
        <thead><tr><th>Início</th>{GRUPOS.map((g) => <th key={g}>{ROTULO_GRUPO[g]}</th>)}<th>Pedidos</th></tr></thead>
        <tbody>
          {dados.map((p) => (
            <tr key={p.intervalo.inicio}>
              <th>{p.rotulo}{p.marca && ` ${p.marca}`}</th>{GRUPOS.map((g) => <td key={g}>{fmtBRL(p[g])}</td>)}<td>{p.pedidos}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Painel>
  );
}

/** Barra de um tom só, proporcional ao primeiro do ranking. */
const Barra = ({ parte }: { parte: number }) => (
  <span className="block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
    <span className="block h-full rounded-full bg-primary/70" style={{ width: `${Math.max(3, parte * 100)}%` }} />
  </span>
);

export function MotivosDevolucao({ itens, marcados, onMotivo }: { itens: ItemRanking[]; marcados: string[]; onMotivo: (m: string) => void }) {
  const total = itens.reduce((s, i) => s + i.pedidos, 0);
  return (
    <Painel icone={ListFilter} titulo="Motivos" detalhe="clique para filtrar">
      {itens.length === 0 ? <Vazio>Nenhum motivo neste recorte.</Vazio> : (
        <ul className="-mx-2 max-h-80 space-y-0.5 overflow-y-auto">
          {itens.map((i) => (
            <li key={i.chave}>
              <button type="button" aria-pressed={marcados.includes(i.chave)} onClick={() => onMotivo(i.chave)}
                className={cn('block min-h-11 w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/50', FOCO, 'focus-visible:ring-inset', marcados.includes(i.chave) && 'bg-primary/10 ring-1 ring-inset ring-primary')}>
                <span className="mb-1 flex items-baseline gap-3 text-sm">
                  <span className="min-w-0 flex-1">{i.chave}</span>
                  <span className="shrink-0 tabular-nums">
                    {nPedidos(i.pedidos)} <span className="text-muted-foreground">({Math.round((i.pedidos / total) * 100)}%)</span>
                  </span>
                </span>
                <Barra parte={i.pedidos / itens[0].pedidos} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Painel>
  );
}

/** Nome da linha: título do anúncio e a cor vendida. */
export const nomeDaLinha = (l: Pick<LinhaAnalise, 'titulo' | 'cor' | 'codigo'>) =>
  [formatarNomeProduto(l.titulo), l.cor].filter(Boolean).join(' · ') || l.codigo || 'Produto não identificado';

export function ProdutosDevolvidos({ itens, semProduto }: { itens: ItemRanking[]; semProduto: number }) {
  const visiveis = itens.slice(0, 8);
  const detalhe = [itens.length > 8 && `8 de ${fmtInt(itens.length)} SKUs`, semProduto > 0 && `${nPedidos(semProduto)} sem SKU`].filter(Boolean).join(', ');
  return (
    <Painel icone={Package} titulo="O que mais volta" detalhe={detalhe}>
      {itens.length === 0 ? <Vazio>Nenhum produto identificado neste recorte.</Vazio> : (
        <ol className="space-y-3">
          {visiveis.map((i) => (
            <li key={i.chave} className="flex items-center gap-3 text-sm">
              <ThumbAmpliavel path={i.exemplo.imagemPath} titulo={nomeDaLinha(i.exemplo)} size={36} />
              <div className="min-w-0 flex-1">
                <LinkDossie to={`/faturamento/sku/${encodeURIComponent(i.chave)}`} className="line-clamp-2 leading-snug">
                  <span title={nomeDaLinha(i.exemplo)}>{nomeDaLinha({ ...i.exemplo, cor: null })}</span>
                </LinkDossie>
                <p className="truncate text-xs text-muted-foreground" title={i.motivoPrincipal}>{[i.chave, i.exemplo.cor, i.motivoPrincipal].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <div className="font-medium">{nPedidos(i.pedidos)}</div>
                <div className="text-xs text-muted-foreground">{fmtBRL(i.valor)}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Painel>
  );
}
