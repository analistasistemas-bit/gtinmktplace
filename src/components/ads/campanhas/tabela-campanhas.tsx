import { useMemo, useState, type ComponentProps } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown } from 'lucide-react';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { KpiInfoButton } from '@/components/ui/kpi-card';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { cn } from '@/lib/utils';
import {
  celulaAds, celulaCurtaAds, indicadoresAds,
  type SentidoAds, type UnidadeAds,
} from '@/lib/ads-metricas';
import { CelulaMetricaAds, LegendaCurtaAds } from '@/components/ads/delta-ads';
import { OrdenarCartoes } from '@/components/ads/ordenar-cartoes';
import { BarraTabelaAds } from '@/components/ads/barra-tabela-ads';
import { FiltroFacetado } from '@/components/filtro-facetado';
import type { AbasViews } from '@/components/abas-views';
import { opcoesStatus, recorteCampanhas, type EstadoCampanhas, type VisaoCampanhas } from '@/lib/ads-campanhas-url';
import {
  SEM_VALOR_ADS as SEM_VALOR, inteiroAds as inteiro, moedaAds as moeda, pctAds as pct, razaoAds as razao,
} from '@/lib/ads-metricas';
import type { CampanhaPeriodoAds, RespostaAdsMetricas, ValorAds } from '../../../../supabase/functions/_shared/ads/metricas';

// Tabela de campanhas por período (plano ads-redesign §3.4/4.4/4.5). Mostra só as linhas recebidas: filtro, busca
// e ordem NUNCA recalculam nem exibem totais da conta (o resumo da conta vem da faixa de KPIs, sobre a conta toda).

type Visao = VisaoCampanhas;
type Direcao = 'asc' | 'desc';
type Coluna = 'nome' | string;

interface Def {
  chave: string;
  rotulo: string;
  unidade: UnidadeAds;
  sentido: SentidoAds;
  formato: (n: number) => string;
}

const INVESTIMENTO: Def = { chave: 'investimento', rotulo: 'Investimento', unidade: 'moeda', sentido: 'neutro', formato: moeda };
const COLUNAS: Record<Visao, Def[]> = {
  resultado: [
    INVESTIMENTO,
    { chave: 'vendas', rotulo: 'Vendas atribuídas', unidade: 'quantidade', sentido: 'neutro', formato: inteiro },
    { chave: 'receita', rotulo: 'Receita Ads', unidade: 'moeda', sentido: 'neutro', formato: moeda },
    { chave: 'roas', rotulo: 'ROAS', unidade: 'razao', sentido: 'maior_melhor', formato: razao },
    { chave: 'acos', rotulo: 'ACOS', unidade: 'percentual', sentido: 'menor_melhor', formato: pct },
  ],
  eficiencia: [
    { chave: 'impressoes', rotulo: 'Impressões', unidade: 'quantidade', sentido: 'neutro', formato: inteiro },
    { chave: 'cliques', rotulo: 'Cliques', unidade: 'quantidade', sentido: 'neutro', formato: inteiro },
    { chave: 'ctr', rotulo: 'CTR', unidade: 'percentual', sentido: 'maior_melhor', formato: pct },
    { chave: 'cpc', rotulo: 'CPC', unidade: 'moeda', sentido: 'neutro', formato: moeda },
    { chave: 'conversao', rotulo: 'Conversão', unidade: 'percentual', sentido: 'maior_melhor', formato: pct },
  ],
};
const VISOES: { chave: Visao; rotulo: string }[] = [
  { chave: 'resultado', rotulo: 'Resultado' },
  { chave: 'eficiencia', rotulo: 'Eficiência' },
];


const STATUS: Record<string, { txt: string; tom: StatusTone }> = {
  active: { txt: 'Ativa', tom: 'success' },
  paused: { txt: 'Pausada', tom: 'warning' },
  deleted: { txt: 'Removida', tom: 'neutral' },
  error: { txt: 'Com erro', tom: 'danger' },
};
const statusDe = (s: string) => STATUS[s] ?? { txt: s, tom: 'neutral' as StatusTone };

const CELULA = 'px-3 py-3 align-top whitespace-normal';
const NUM = `${CELULA} text-right tabular-nums`;

type Indicadores = Record<string, ValorAds>;
interface Linha { c: CampanhaPeriodoAds; atual: Indicadores; anterior: Indicadores | null }

/** Valor da métrica + variação vs período comparado; indisponível mostra travessão curto e o motivo acessível
 *  (nunca zero). Polimento 2026-10-31: o texto inteiro do motivo não ocupa mais a célula. */
const celula = (def: Def, linha: Linha, comparar: boolean, provisoria: boolean) => celulaAds(
  linha.atual[def.chave] ?? SEM_VALOR, comparar && linha.anterior ? linha.anterior[def.chave] ?? SEM_VALOR : null, def, provisoria);

function Nome({ c }: { c: CampanhaPeriodoAds }) {
  const s = statusDe(c.statusAtual);
  return (
    <div className="min-w-0 space-y-1">
      <span className="line-clamp-2 break-words font-medium" title={c.nome}>{c.nome}</span>
      <StatusPill tone={s.tom}>{s.txt}</StatusPill>
    </div>
  );
}

function BotaoVer({ c, onAbrir, compacto }: { c: CampanhaPeriodoAds; onAbrir: (id: number) => void; compacto?: boolean }) {
  return (
    <Button type="button" variant={compacto ? 'ghost' : 'outline'} size="sm" className="h-8 max-sm:h-11 pointer-coarse:h-11"
      aria-label={`Ver campanha ${c.nome}`} onClick={() => onAbrir(c.id)}>
      {compacto ? null : 'Ver campanha'}
      <ChevronRight aria-hidden className="h-4 w-4" />
    </Button>
  );
}

function Cabecalho({ rotulo, coluna, ordem, onOrdenar, className, direita }: {
  rotulo: string; coluna: Coluna; ordem: { coluna: Coluna; direcao: Direcao };
  onOrdenar: (c: Coluna) => void; className?: string; direita?: boolean;
}) {
  const ativa = ordem.coluna === coluna;
  const Icone = !ativa ? ChevronsUpDown : ordem.direcao === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead scope="col" className={cn('px-3 align-bottom whitespace-normal', direita && 'text-right', className)}
      aria-sort={ativa ? (ordem.direcao === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onOrdenar(coluna)}
        className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          ativa && 'text-foreground')}>
        {rotulo}
        <Icone aria-hidden className={cn('h-3 w-3 shrink-0', ativa ? 'opacity-100' : 'opacity-50')} />
      </button>
      {/* Fora do botão de ordenar: dois controles, cada um com o seu nome. Sem descrição, não renderiza. */}
      <KpiInfoButton infoKey={`${rotulo}::Ads`} />
    </TableHead>
  );
}

type Ordem = { coluna: Coluna; direcao: Direcao };
/** Ordem que a tela mostra: métrica fora da Visão atual (link, view, Padrão) cai na primeira da Visão, desc. */
const ordemEfetiva = (o: Ordem, v: Visao): Ordem =>
  o.coluna === 'nome' || COLUNAS[v].some(d => d.chave === o.coluna) ? o : { coluna: COLUNAS[v][0].chave, direcao: 'desc' };

/** Filtros da tabela (ADR-0219 F8): na página vivem na URL (`cstatus`, `cnao`, `cvisao`, `cq`) com views; sem
 *  controle (testes da tabela isolada), estado local. */
export interface ControleCampanhas {
  estado: EstadoCampanhas;
  /** Busca aplicada (URL); `textoBusca` é o do campo. */
  busca: string;
  textoBusca: string;
  setBusca: (q: string) => void;
  mudar: (m: (e: EstadoCampanhas) => EstadoCampanhas) => void;
  limpar: () => void;
  views?: ComponentProps<typeof AbasViews>;
}

function useControleLocal(): ControleCampanhas {
  const [estado, setEstado] = useState<EstadoCampanhas>({ status: null, visao: 'resultado' });
  const [busca, setBusca] = useState('');
  return {
    estado, busca, textoBusca: busca, setBusca, mudar: setEstado,
    limpar: () => { setEstado(e => ({ ...e, status: null })); setBusca(''); },
  };
}

/** Ordenação estável; métrica indisponível (null) vai sempre para o fim, em qualquer direção. */
function ordenar(linhas: Linha[], coluna: Coluna, direcao: Direcao): Linha[] {
  const f = direcao === 'asc' ? 1 : -1;
  return [...linhas].sort((a, b) => {
    if (coluna === 'nome') return f * a.c.nome.localeCompare(b.c.nome, 'pt-BR');
    const va = a.atual[coluna]?.valor ?? null;
    const vb = b.atual[coluna]?.valor ?? null;
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return f * (va - vb);
  });
}

export function TabelaCampanhas({ campanhas, comparacao, onAbrir, completa = true, controle }: {
  campanhas: CampanhaPeriodoAds[];
  comparacao: RespostaAdsMetricas['comparacao'];
  /** false = leitura parcial: lista vazia não é "nenhuma campanha" (o aviso de incompleta fica com quem chama). */
  completa?: boolean;
  onAbrir: (campanhaId: number) => void;
  controle?: ControleCampanhas;
}) {
  const local = useControleLocal();
  const { estado, busca, textoBusca, setBusca, mudar, limpar, views } = controle ?? local;
  const visao = estado.visao;
  const [ordemSalva, setOrdem] = useState<Ordem>({ coluna: 'investimento', direcao: 'desc' });
  const ordem = ordemEfetiva(ordemSalva, visao);

  const provisoria = comparacao.estado === 'provisoria';
  const comparar = comparacao.estado === 'disponivel' || provisoria;
  const colunas = COLUNAS[visao];

  const linhas = useMemo<Linha[]>(() => campanhas.map(c => ({
    c,
    atual: indicadoresAds(c.atual.resumo, null),
    anterior: c.anterior ? indicadoresAds(c.anterior.resumo, null) : null,
  })), [campanhas]);
  const recorte = recorteCampanhas(linhas.map(l => ({ ...l, id: l.c.id, nome: l.c.nome, statusAtual: l.c.statusAtual })), estado, busca);
  const visiveis = ordenar(recorte.linhas, ordem.coluna, ordem.direcao);
  const opcoes = opcoesStatus(campanhas, estado).map(v => ({ valor: v, rotulo: statusDe(v).txt }));
  const filtrando = !!estado.status || !!busca.trim();

  const trocarVisao = (v: Visao) => {
    mudar(e => ({ ...e, visao: v }));
    // A ordem que não existe na nova visão volta ao primeiro indicador dela.
    setOrdem(o => ordemEfetiva(o, v));
  };
  // A partir da ordem mostrada: o primeiro clique inverte o que se vê.
  const ordenarPor = (coluna: Coluna) => setOrdem(ordem.coluna === coluna
    ? { coluna, direcao: ordem.direcao === 'asc' ? 'desc' : 'asc' }
    : { coluna, direcao: coluna === 'nome' ? 'asc' : 'desc' });

  const botoesVisao = (
    <div role="group" aria-label="Visão" className="inline-flex rounded-md border border-border p-0.5">
      {VISOES.map(v => (
        <button key={v.chave} type="button" aria-pressed={visao === v.chave} onClick={() => trocarVisao(v.chave)}
          className={cn('h-7 flex-1 rounded px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11 pointer-coarse:h-11 sm:flex-none',
            visao === v.chave ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {v.rotulo}
        </button>
      ))}
    </div>
  );
  const controles = (
    <BarraTabelaAds views={views} textoBusca={textoBusca} onBusca={setBusca} rotuloBusca="Buscar campanha por nome ou código"
      filtrando={filtrando} onLimpar={limpar} direita={botoesVisao}
      faceta={<FiltroFacetado titulo="Status" opcoes={opcoes} filtro={estado.status} contagens={recorte.contagens}
        onChange={v => mudar(e => ({ ...e, status: v }))} />} />
  );

  const corpo = campanhas.length === 0 ? (
    completa ? <p className="text-sm text-muted-foreground">Nenhuma campanha com dados de Ads no período.</p> : null
  ) : visiveis.length === 0 ? (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
      <p>Nenhuma campanha encontrada com esta busca e status.</p>
      <Button type="button" variant="outline" size="sm" className="h-8 max-sm:h-11 pointer-coarse:h-11" onClick={limpar}>Ver todas</Button>
    </div>
  ) : (
    <>
      <div className="hidden rounded-lg border border-border xl:block">
        <Table aria-label="Campanhas no período" className="table-fixed">
          <TableHeader>
            <TableRow>
              <Cabecalho rotulo="Campanha" coluna="nome" ordem={ordem} onOrdenar={ordenarPor} className="w-[29%]" />
              {colunas.map(d => (
                <Cabecalho key={d.chave} rotulo={d.rotulo} coluna={d.chave} ordem={ordem} onOrdenar={ordenarPor} className="w-[13%]" direita />
              ))}
              <TableHead scope="col" className="w-[6%] px-3 text-right align-bottom"><span className="sr-only">Abrir</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visiveis.map(l => (
              <TableRow key={l.c.id}>
                <TableCell className={CELULA}><Nome c={l.c} /></TableCell>
                {colunas.map(d => (
                  <TableCell key={d.chave} className={NUM}>
                    <CelulaMetricaAds celula={celula(d, l, comparar, provisoria)} provisoria={provisoria} />
                  </TableCell>
                ))}
                <TableCell className={`${CELULA} text-right`}><BotaoVer c={l.c} onAbrir={onAbrir} compacto /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <OrdenarCartoes rotulo="Ordenar campanhas por" className="xl:hidden" ordem={ordem} onOrdem={setOrdem} colunaAsc="nome"
        opcoes={[{ valor: 'nome', rotulo: 'Campanha' }, ...colunas.map(d => ({ valor: d.chave, rotulo: d.rotulo }))]} />
      <ul aria-label="Campanhas no período em cartões" className="grid gap-3 md:grid-cols-2 xl:hidden">
        {visiveis.map(l => (
          <li key={l.c.id} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-3">
            <Nome c={l.c} />
            <dl className="space-y-2 text-sm">
              {colunas.map(d => (
                <div key={d.chave} className="flex items-start justify-between gap-3">
                  <dt className="text-muted-foreground">{d.rotulo}</dt>
                  <dd className="text-right tabular-nums"><CelulaMetricaAds celula={celula(d, l, comparar, provisoria)} provisoria={provisoria} /></dd>
                </div>
              ))}
            </dl>
            <BotaoVer c={l.c} onAbrir={onAbrir} />
          </li>
        ))}
      </ul>
      {visiveis.some(l => colunas.some(d => celulaCurtaAds(celula(d, l, comparar, provisoria)))) && <LegendaCurtaAds />}
    </>
  );

  return (
    <div role="region" aria-label="Campanhas" className="space-y-3">
      {controles}
      {comparacao.estado === 'indisponivel' && (
        <p className="text-sm text-muted-foreground">Comparação indisponível{comparacao.motivo ? `: ${comparacao.motivo}` : '.'}</p>
      )}
      {corpo}
    </div>
  );
}
