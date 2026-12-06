import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown } from 'lucide-react';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { KpiCard, KpiInfoButton } from '@/components/ui/kpi-card';
import { Section } from '@/components/ui/section';
import { StatusPill } from '@/components/ui/status-pill';
import { fmtBRL, fmtBRLSinal } from '@/lib/formato';
import { cn } from '@/lib/utils';
import type { ContaPainel, FamiliaPainel, PainelAds, Semaforo } from '@/lib/ads-painel';
import {
  NADA, pct, textoMotivo, contarFamiliasAds, ordenarFamiliasAds, type ColunaFamiliasAds, type DirecaoAds,
} from '@/lib/ads-apresentacao';
import { largurasFamilias, REGISTRO_FAMILIAS, type ColunaFamilias, type FaixaAds } from '@/lib/ads-familias-url';
import { DetalheFamilia } from '@/components/ads/detalhe-familia';
import { OrdenarCartoes } from '@/components/ads/ordenar-cartoes';
import { dataBRT } from '@/components/sku-dossie/formato-dossie';
import { primeiroDiaCoberto } from '@/lib/sku-ads';

const SEMAFORO: Record<Semaforo, { tom: 'success' | 'danger'; txt: string }> = {
  dentro: { tom: 'success', txt: 'Dentro do equilíbrio' },
  acima: { tom: 'danger', txt: 'Acima do equilíbrio' },
  sem_espaco: { tom: 'danger', txt: 'Sem espaço para Ads' },
};
const LINK = 'font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm';
const CELULA = 'px-3 py-3 align-top whitespace-normal';
const NUM = `${CELULA} text-right tabular-nums`;

interface PropsFamilia {
  f: FamiliaPainel;
  liberado: boolean;
  conta: ContaPainel | null;
  historicoDesde: string | null;
  /** Família que chegou pelo "Ver desempenho" da aba Campanhas: nasce aberta e rola até a tela. */
  foco?: boolean;
}

/** Rola até o elemento uma vez, quando a família é o foco (`scrollIntoView` ausente no jsdom). */
function useRolarAoFoco<T extends HTMLElement>(foco?: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => { if (foco) ref.current?.scrollIntoView?.({ block: 'center' }); }, [foco]);
  return ref;
}

/** Nome + selo do semáforo: o selo fica na coluna fixa (ADR-0219 F8), não some ao ocultar o ACOS direto. */
function NomeFamilia({ f, liberado }: { f: FamiliaPainel; liberado: boolean }) {
  const sem = liberado && f.semaforo ? SEMAFORO[f.semaforo] : null;
  return (
    <>
      {/* inline-flex + min-h: o alvo do link chega a 44 px em toque sem mexer no line-clamp do texto. */}
      <Link to={`/faturamento/sku/familia/${encodeURIComponent(f.codigoPai)}`}
        className={cn(LINK, 'inline-flex max-w-full items-center max-sm:min-h-11 pointer-coarse:min-h-11')}
        title={f.nome ?? f.codigoPai}>
        <span className="line-clamp-2 break-words">{f.nome ?? f.codigoPai}</span>
      </Link>
      {f.nome && <span className="block text-xs text-muted-foreground tabular-nums">{f.codigoPai}</span>}
      {sem && <span className="mt-1 block"><StatusPill tone={sem.tom}>{sem.txt}</StatusPill></span>}
    </>
  );
}

/** Rótulo de coluna com (i); a descrição vive em `kpi-descriptions` sob `<rótulo>::Ads`. */
function Cabecalho({ rotulo }: { rotulo: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 max-sm:[&_button]:-m-[15px] max-sm:[&_button]:p-[15px]">
      {rotulo}<KpiInfoButton infoKey={`${rotulo}::Ads`} />
    </span>
  );
}

/** ACOS direto da família (gasto ÷ vendas diretas). A barra compara com o equilíbrio e só existe com semáforo do
 *  domínio (cor e selo nunca fabricados aqui); a largura é só a proporção, travada em 100%. */
function AcosDireto({ f, liberado }: { f: FamiliaPainel; liberado: boolean }) {
  const sem = liberado && f.semaforo ? SEMAFORO[f.semaforo] : null;
  const ads = f.vendasDiretas === 0 ? null : f.acosDireto;
  const eq = f.acosEquilibrio;
  const largura = sem && ads != null && eq != null && eq > 0 ? Math.min(ads / eq, 1) : null;
  return (
    <div className="space-y-1.5">
      <span className={cn('block font-medium tabular-nums', ads == null && 'text-sm font-normal text-muted-foreground')}>
        {ads == null ? 'sem venda direta' : pct(ads)}
      </span>
      {largura != null && (
        <div aria-hidden className="ml-auto h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-muted">
          <div data-testid="barra-uso-margem" style={{ width: `${largura * 100}%` }}
            className={cn('h-full rounded-full motion-safe:transition-[width]',
              sem?.tom === 'danger' ? 'bg-danger' : 'bg-success')} />
        </div>
      )}
    </div>
  );
}

/** Equilíbrio observado: lucro antes de Ads sobre as vendas da família no período (texto, nunca zero presumido). */
function Equilibrio({ f }: { f: FamiliaPainel }) {
  const eq = f.acosEquilibrio;
  return eq != null && eq > 0
    ? <span className="block font-medium tabular-nums">{pct(eq)}</span>
    : <span className="block text-sm text-muted-foreground">{eq == null ? 'sem referência' : 'sem margem para Ads'}</span>;
}

/** Resultado após Ads com tudo o que o condiciona: travessão + motivo, marca de custo e divergência da conta. */
function Resultado({ f, conta, historicoDesde }: Omit<PropsFamilia, 'liberado'>) {
  // O texto longo só vale quando o motivo é custo_parcial; com outro motivo, a fonte vira marca curta.
  const marca =
    f.motivo === 'custo_parcial'
      ? textoMotivo('custo_parcial', null)
      : f.fonteCusto === 'parcial' || f.fonteCusto === 'estimado'
        ? `custo ${f.fonteCusto}`
        : null;
  return (
    <div role="group" aria-label="Resultado após Ads" className="space-y-1">
      <span className={cn('block font-medium tabular-nums', f.resultado != null && f.resultado < 0 && 'text-danger')}>
        {f.resultado == null ? NADA : fmtBRLSinal(f.resultado)}
      </span>
      {f.motivo && f.motivo !== 'custo_parcial' && (
        <span className="block text-xs text-muted-foreground">{textoMotivo(f.motivo, historicoDesde)}</span>
      )}
      {marca && <StatusPill tone="neutral">{marca}</StatusPill>}
      {conta?.divergente && <span className="block text-xs text-warning">Composição da conta divergente</span>}
    </div>
  );
}

/** Cabeçalho ordenável: o botão de ordenar e o (i) são irmãos (botão dentro de botão é inválido); aria-sort no <th>. */
function CabecalhoOrdenavel({ rotulo, coluna, ordem, onOrdenar, className, direita, largura }: {
  rotulo: string; coluna: ColunaFamiliasAds; ordem: { coluna: ColunaFamiliasAds; direcao: DirecaoAds };
  onOrdenar: (c: ColunaFamiliasAds) => void; className?: string; direita?: boolean;
  /** Largura calculada (métricas visíveis variam): vai por style, Tailwind não gera classe dinâmica. */
  largura?: string;
}) {
  const ativa = ordem.coluna === coluna;
  const Icone = !ativa ? ChevronsUpDown : ordem.direcao === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead scope="col" className={cn('px-3 align-bottom whitespace-normal', direita && 'text-right', className)}
      style={largura ? { width: largura } : undefined} aria-sort={ativa ? (ordem.direcao === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <span className={cn('inline-flex items-center gap-1.5', direita && 'justify-end')}>
        <button type="button" onClick={() => onOrdenar(coluna)}
          className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            ativa && 'text-foreground')}>
          {rotulo}
          <Icone aria-hidden className={cn('h-3 w-3 shrink-0', ativa ? 'opacity-100' : 'opacity-50')} />
        </button>
        <KpiInfoButton infoKey={`${rotulo}::Ads`} />
      </span>
    </TableHead>
  );
}

function BotaoDetalhes({ f, aberto, controla, onClick, compacto }: {
  f: FamiliaPainel; aberto: boolean; controla: string; onClick: () => void; compacto?: boolean;
}) {
  return (
    <Button
      type="button"
      variant={compacto ? 'ghost' : 'outline'}
      size="sm"
      className={compacto ? 'h-8 w-8 px-0 max-sm:h-11 max-sm:w-11 pointer-coarse:h-11 pointer-coarse:w-11' : 'h-8 max-sm:h-11 pointer-coarse:h-11'}
      aria-label={`Ver detalhes de ${f.nome ?? f.codigoPai}`}
      aria-expanded={aberto}
      aria-controls={controla}
      onClick={onClick}
    >
      {!compacto && 'Detalhes'}
      <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform', aberto && 'rotate-180')} />
    </Button>
  );
}

type PropsLinha = PropsFamilia & { colunas: readonly ColunaFamilias[] };

/** Célula de cada métrica configurável (a Exibição escolhe quais e em que ordem). */
const CELULAS: Record<ColunaFamilias, (p: PropsFamilia) => ReactNode> = {
  investimento: ({ f }) => fmtBRL(f.custo),
  acos_direto: ({ f, liberado }) => <AcosDireto f={f} liberado={liberado} />,
  equilibrio: ({ f }) => <Equilibrio f={f} />,
  resultado: ({ f, conta, historicoDesde }) => <Resultado f={f} conta={conta} historicoDesde={historicoDesde} />,
};

function LinhaFamilia({ colunas, ...p }: PropsLinha) {
  const { f, liberado, conta, foco } = p;
  const [aberto, setAberto] = useState(!!foco);
  const id = useId();
  const ref = useRolarAoFoco<HTMLDivElement>(foco);
  return (
    <>
      <TableRow>
        <TableCell className={CELULA}><div ref={ref}><NomeFamilia f={f} liberado={liberado} /></div></TableCell>
        {colunas.map(c => <TableCell key={c} className={NUM}>{CELULAS[c](p)}</TableCell>)}
        <TableCell className={`${CELULA} text-right`}>
          <BotaoDetalhes f={f} aberto={aberto} controla={id} onClick={() => setAberto(v => !v)} compacto />
        </TableCell>
      </TableRow>
      {aberto && (
        <TableRow className="bg-muted/30 hover:bg-muted/30">
          <TableCell id={id} colSpan={colunas.length + 2} className="px-3 py-3 whitespace-normal">
            <DetalheFamilia familia={f} conta={conta} />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function CartaoFamilia({ colunas, ...p }: PropsLinha) {
  const { f, liberado, conta, foco } = p;
  const [aberto, setAberto] = useState(!!foco);
  const id = useId();
  const ref = useRolarAoFoco<HTMLLIElement>(foco);
  return (
    <li ref={ref} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-3">
      <div className="min-w-0"><NomeFamilia f={f} liberado={liberado} /></div>
      {colunas.length > 0 && (
        <dl className="space-y-2 text-sm">
          {colunas.map(c => (
            <div key={c} className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground"><Cabecalho rotulo={REGISTRO_FAMILIAS.def(c).rotulo} /></dt>
              <dd className="text-right tabular-nums">{CELULAS[c](p)}</dd>
            </div>
          ))}
        </dl>
      )}
      <BotaoDetalhes f={f} aberto={aberto} controla={id} onClick={() => setAberto(v => !v)} />
      {aberto && (
        <div id={id} className="border-t border-border pt-3">
          <DetalheFamilia familia={f} conta={conta} />
        </div>
      )}
    </li>
  );
}

// O (i) do KpiCard tem 38 px; no mobile o alvo de toque sobe para 44 px (14 + 2×15) sem mexer no layout
// (margem negativa igual ao padding). Fica aqui, não no KpiCard, para não alterar as outras telas.
const CARD_FILTRO = 'sm:min-w-36 max-sm:[&_button]:p-[15px] max-sm:[&_button]:-m-[15px]';

type Ordem = { coluna: ColunaFamiliasAds; direcao: DirecaoAds };

/** Ordem que a tela mostra: coluna oculta cai na primeira métrica visível (nenhuma → Família). */
function ordemEfetivaFamilias(ordem: Ordem, colunas: readonly ColunaFamilias[]): Ordem {
  if (ordem.coluna === 'nome' || colunas.includes(ordem.coluna)) return ordem;
  return colunas.length > 0 ? { coluna: colunas[0], direcao: 'desc' } : { coluna: 'nome', direcao: 'asc' };
}

/** Filtros do ranking vivem na URL (ADR-0219 F8) e chegam da página; aqui ficam só a ordem e as expansões, que a
 *  página reinicia pela `key` quando a seleção, a janela, o foco ou o atalho mudam. */
export interface ControleFamilias {
  /** Recorte de faixa + busca da URL. */
  lista: FamiliaPainel[];
  /** Card de faixa aceso (Faixa é exatamente aquele valor, "é"). */
  faixaDoCard: FaixaAds | null;
  /** Sem faixa e sem busca: "Todas" acesa. */
  semFiltro: boolean;
  buscando: boolean;
  alternarCard: (f: FaixaAds) => void;
  limpar: () => void;
  colunas: readonly ColunaFamilias[];
  /** Busca, Faixa, Exibição, views e Limpar (montados pela página). */
  barra: ReactNode;
  /** Mostrar a barra mesmo sem famílias no período (filtro ou view ativa). */
  barraSemLista: boolean;
}

export function RankingFamilias({ painel, historicoDesde, focoCodigoPai, controle }: {
  painel: PainelAds; historicoDesde: string | null; focoCodigoPai?: string | null; controle: ControleFamilias;
}) {
  const { lista, faixaDoCard, semFiltro, buscando, alternarCard, limpar, colunas, barra, barraSemLista } = controle;
  const [ordem, setOrdem] = useState<Ordem>({ coluna: 'investimento', direcao: 'desc' });
  const efetiva = ordemEfetivaFamilias(ordem, colunas);
  const { conta, familias, semaforoLiberado: liberado } = painel;
  const contagem = contarFamiliasAds(familias, liberado);
  const acima = contagem.acima + contagem.semEspaco;   // mesma regra da faixa `acima`
  const visiveis = ordenarFamiliasAds(lista, efetiva.coluna, efetiva.direcao);
  // A partir da ordem mostrada: com a coluna salva oculta, o primeiro clique inverte o que se vê.
  const ordenarPor = (coluna: ColunaFamiliasAds) => setOrdem(efetiva.coluna === coluna
    ? { coluna, direcao: efetiva.direcao === 'asc' ? 'desc' : 'asc' }
    : { coluna, direcao: coluna === 'nome' ? 'asc' : 'desc' });
  const larguras = largurasFamilias(colunas);

  // Semáforo desligado: a única mensagem é a de validação, na página.
  const fraseAtencao = !liberado || acima > 0
    ? null
    : contagem.semReferencia > 0
      ? historicoDesde && familias.some(f => f.motivo === 'historico')
        ? `Sem referência: histórico de vendas só desde ${dataBRT(historicoDesde)}. Escolha um período a partir de ${primeiroDiaCoberto(historicoDesde).split('-').reverse().join('/')}.`
        : 'Nenhuma família avaliável acima do equilíbrio. Há famílias sem referência.'
      : 'Nenhuma família acima do equilíbrio neste período.';

  // Cards = atalhos da faceta Faixa; contagem do período inteiro. Card aceso nunca fica preso (zero e aceso clica).
  const filtros = (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
        <KpiCard size="compact" label="Todas" infoKey="Todas::Ads" value={contagem.total}
          ativo={semFiltro} onClick={limpar} className={CARD_FILTRO} />
        {(acima > 0 || faixaDoCard === 'acima') && (
          <KpiCard size="compact" label="Acima do equilíbrio" infoKey="Acima do equilíbrio::Ads" value={acima} tom="danger"
            ativo={faixaDoCard === 'acima'} onClick={() => alternarCard('acima')} className={CARD_FILTRO} />
        )}
        <KpiCard size="compact" label="Dentro do equilíbrio" infoKey="Dentro do equilíbrio::Ads" value={contagem.dentro}
          tom={liberado ? 'success' : undefined} ativo={faixaDoCard === 'dentro'} onClick={() => alternarCard('dentro')}
          desabilitado={contagem.dentro === 0 && faixaDoCard !== 'dentro'} className={CARD_FILTRO} />
        <KpiCard size="compact" label="Sem referência" infoKey="Sem referência::Ads" value={contagem.semReferencia}
          ativo={faixaDoCard === 'sem_referencia'} onClick={() => alternarCard('sem_referencia')}
          desabilitado={contagem.semReferencia === 0 && faixaDoCard !== 'sem_referencia'} className={CARD_FILTRO} />
      </div>
      {fraseAtencao && <p className="text-sm text-muted-foreground">{fraseAtencao}</p>}
      {barra}
    </div>
  );

  const props = (f: FamiliaPainel) => ({ f, liberado, conta, historicoDesde, colunas, foco: f.codigoPai === focoCodigoPai });
  const conteudoRanking = visiveis.length === 0 ? (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
      <p>{buscando ? 'Nenhuma família encontrada com esta busca e filtro.' : 'Nenhuma família neste filtro no período.'}</p>
      <Button type="button" variant="outline" size="sm" className="h-8 max-sm:h-11 pointer-coarse:h-11" onClick={limpar}>Ver todas</Button>
    </div>
  ) : (
    <>
      <div className="hidden rounded-lg border border-border xl:block">
        <Table aria-label="Famílias por gasto" className="table-fixed">
          <TableHeader>
            <TableRow>
              <CabecalhoOrdenavel rotulo="Família" coluna="nome" ordem={efetiva} onOrdenar={ordenarPor}
                className={colunas.length > 0 ? 'w-[28%]' : 'w-[94%]'} />
              {colunas.map(c => (
                <CabecalhoOrdenavel key={c} rotulo={REGISTRO_FAMILIAS.def(c).rotulo} coluna={c} ordem={efetiva}
                  onOrdenar={ordenarPor} largura={larguras[c]} direita />
              ))}
              <TableHead scope="col" className="w-[6%] px-3 text-right align-bottom whitespace-normal"><span className="sr-only">Detalhes</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visiveis.map(f => <LinhaFamilia key={f.codigoPai} {...props(f)} />)}
          </TableBody>
        </Table>
      </div>
      <OrdenarCartoes rotulo="Ordenar famílias por" className="xl:hidden" ordem={efetiva} onOrdem={setOrdem} colunaAsc="nome"
        opcoes={[{ valor: 'nome', rotulo: 'Família' }, ...colunas.map(c => ({ valor: c, rotulo: REGISTRO_FAMILIAS.def(c).rotulo }))]} />
      <ul aria-label="Famílias por gasto em cartões" className="grid gap-3 md:grid-cols-2 xl:hidden">
        {visiveis.map(f => <CartaoFamilia key={f.codigoPai} {...props(f)} />)}
      </ul>
    </>
  );

  return (
    <div role="region" aria-label="Ranking de famílias">
      <Section title="Famílias por gasto" description="ACOS direto de cada família contra o equilíbrio observado no período.">
        {familias.length === 0 ? (
          <>
            <p className="text-sm text-muted-foreground">Nenhum gasto de Ads por família no período.</p>
            {/* Filtro vindo de link ou view continua removível. */}
            {barraSemLista && barra}
          </>
        ) : <>{filtros}{conteudoRanking}</>}
      </Section>
    </div>
  );
}
