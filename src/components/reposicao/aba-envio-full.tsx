// ADR-0233: quanto mandar ao Full de cada cor e tamanho, pelo giro. Só análise: não escreve no ML nem move estoque.
import { useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsUpDown, Copy, PackageCheck, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { FiltroFacetado } from '@/components/filtro-facetado';
import { useExibicao } from '@/hooks/useExibicao';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import { useBuscaMl } from '@/hooks/useBuscaMl';
import { usePlanosFull } from '@/hooks/usePlanosFull';
import { useSituacaoFull, type FamiliaVisao, type ItemRascunho } from '@/hooks/useReposicao';
import { chaveGrade } from '@/lib/cadastro-grade';
import { casaFaceta, type FiltroValores } from '@/lib/faceta';
import { fmtInt } from '@/lib/formato';
import { cn } from '@/lib/utils';
import {
  CHAVE_EXIBICAO_ENVIO, GIROS, GIRO_MAX, GIRO_PADRAO, LIMITE_MAX, REGISTRO_ENVIO, gravarGiro, gravarLimite, lerGiro, lerInteiro, lerLimite,
  montarProdutosEnvio, ordenarEnvio, quantidadeDe, textoListaEnvio, totalDe, type BuscaMl, type CampoOrdemEnvio, type ColunaEnvio, type OrdemEnvio, type ProdutoEnvio, type SituacaoEnvio,
} from '@/lib/envio-full';
import { totalPlano } from '@/lib/planos-full';
import type { PedidoDTO } from '../../../supabase/functions/_shared/reposicao/tipos';
import { normalizarNome } from '../../../supabase/functions/_shared/reposicao/calculo';
import { eixosDaGrade } from './mapa-grade';
import { Foto, rascunhoDaFamilia } from './lista-familias';
import { PlanosFull } from './planos-full';

/** Fica na página: trocar de aba não perde a lista que o operador está montando. */
export interface EstadoEnvio { marcados: string[]; ajustes: Record<string, number> }

const ROTULO_SITUACAO: Record<SituacaoEnvio, string> = {
  fora: 'Pode enviar', plano: 'Já tem plano', full: 'Já está no Full', kit: 'Faz parte de kit', nao_lida: 'Não lido no Mercado Livre',
};
const MOTIVO: Record<Exclude<SituacaoEnvio, 'fora'>, string> = {
  plano: 'Está num plano de envio aberto. Para mudar a quantidade, abra o plano.',
  full: 'O PubliAI ainda não conhece o saldo que está no Full, então não sugere novo envio.',
  kit: 'Peça no Full trava o kit, então o PubliAI não sugere o envio.',
  nao_lida: 'O Mercado Livre não respondeu se este produto já está no Full. Tente de novo.',
};
const SITUACOES = Object.keys(ROTULO_SITUACAO) as SituacaoEnvio[];
const SEM_FORNECEDOR = 'Sem fornecedor';
const fornecedorDe = (p: ProdutoEnvio) => p.familia.fornecedor.nome.trim() || SEM_FORNECEDOR;
const un = (n: number) => `${fmtInt(n)} un.`;
const copiarTexto = async (texto: string, ok: string) => {
  try { await navigator.clipboard.writeText(texto); toast.success(ok); } catch {
    toast.error('Não foi possível copiar. Confira a permissão do navegador e tente de novo.');
  }
};
const copiarBusca = (texto: string) => void copiarTexto(texto, `Copiado: ${texto}. Cole na busca do Mercado Livre.`);

function SeletorGiro({ giro, onGiro }: { giro: number; onGiro: (n: number) => void }) {
  const id = useId();
  const [aberto, setAberto] = useState(!GIROS.some((g) => g === giro));
  const [texto, setTexto] = useState(String(giro));
  const valido = lerInteiro(texto, GIRO_MAX) !== null;
  const cls = 'h-11 md:h-9';
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-r`} className="text-sm font-medium">Dias de estoque no Full</span>
      <div role="group" aria-labelledby={`${id}-r`} className="flex flex-wrap items-center gap-2">
        {GIROS.map((g) => (
          <Button key={g} variant={!aberto && giro === g ? 'default' : 'outline'} aria-pressed={!aberto && giro === g} className={cls}
            onClick={() => { setAberto(false); onGiro(g); }}>
            {g} dias{g === GIRO_PADRAO && <span className="text-xs font-normal opacity-80">recomendado</span>}
          </Button>
        ))}
        <Button variant={aberto ? 'default' : 'outline'} aria-pressed={aberto} className={cls}
          onClick={() => { setTexto(String(giro)); setAberto(true); }}>Personalizado</Button>
        {aberto && (
          <span className="flex items-center gap-2 text-sm">
            <Input type="number" inputMode="numeric" min={1} max={GIRO_MAX} value={texto} aria-label="Dias personalizados"
              aria-invalid={!valido} aria-describedby={valido ? undefined : `${id}-e`} className="h-11 w-20 tabular-nums md:h-9"
              onChange={(e) => {
                setTexto(e.target.value);
                const n = lerInteiro(e.target.value, GIRO_MAX);
                if (n !== null) onGiro(n);
              }} />
            dias
          </span>
        )}
      </div>
      {aberto && !valido && <p id={`${id}-e`} role="alert" className="text-xs text-danger">Digite de 1 a {GIRO_MAX} dias. A conta continua com {giro}.</p>}
    </div>
  );
}

function CampoLimite({ limite, total, onLimite }: { limite: number | null; total: number; onLimite: (n: number | null) => void }) {
  const id = useId();
  const [texto, setTexto] = useState(limite === null ? '' : String(limite));
  const invalido = texto.trim() !== '' && lerInteiro(texto, LIMITE_MAX) === null;
  const passou = limite !== null && total > limite;
  return (
    <div className="flex flex-col gap-1.5 md:w-72">
      <label htmlFor={id} className="text-sm font-medium">Limite do envio</label>
      <div className="flex items-center gap-2 text-sm">
        <Input id={id} type="number" inputMode="numeric" min={1} value={texto} placeholder="Ex.: 1000" aria-invalid={invalido} aria-describedby={`${id}-d`}
          className="h-11 w-28 tabular-nums md:h-9"
          onChange={(e) => {
            setTexto(e.target.value);
            const n = lerInteiro(e.target.value, LIMITE_MAX);
            // `badInput`: o campo numérico lê "1e" como vazio, e isso não é apagar o limite.
            if (n !== null || (e.target.value === '' && !e.target.validity.badInput)) onLimite(n);
          }} />
        un.
      </div>
      {limite !== null && (
        <Progress value={Math.min(100, (total / limite) * 100)} aria-label="Uso do limite do envio"
          className={cn('h-1.5', passou && '[&>[data-slot=progress-indicator]]:bg-danger')} />
      )}
      <p id={`${id}-d`} className={cn('text-xs', passou || invalido ? 'text-danger' : 'text-muted-foreground')}>
        {invalido ? `Digite um número inteiro de unidades.${limite === null ? '' : ` Continua valendo ${fmtInt(limite)}.`}`
          : limite === null ? 'Copie do painel do Mercado Livre: "Você pode enviar até".'
            : passou ? `Passou do limite: corte ${un(total - limite)}` : `${fmtInt(total)} de ${un(limite)} · sobram ${fmtInt(limite - total)}`}
      </p>
    </div>
  );
}

/** Título que ordena: 1º clique, maior primeiro (texto: A a Z); clicar de novo inverte. */
function Titulo({ rotulo, campo, ordem, onOrdem, className }: {
  rotulo: string; campo: CampoOrdemEnvio; ordem: OrdemEnvio | null; onOrdem: (o: OrdemEnvio) => void; className?: string;
}) {
  const ativa = ordem?.campo === campo;
  const Icone = !ativa ? ChevronsUpDown : ordem.desc ? ArrowDown : ArrowUp;
  const texto = campo === 'produto' || campo === 'fornecedor';
  return (
    <TableHead scope="col" className={cn(!texto && 'text-right', className)} aria-sort={!ativa ? 'none' : ordem.desc ? 'descending' : 'ascending'}>
      <button type="button" onClick={() => onOrdem({ campo, desc: ativa ? !ordem.desc : !texto })}
        className="-mx-1 inline-flex min-h-11 items-center gap-1 rounded px-1 outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring md:min-h-8">
        {rotulo}
        <Icone aria-hidden className={cn('h-3 w-3 shrink-0', !ativa && 'opacity-50')} />
      </button>
    </TableHead>
  );
}

function CampoQtd({ rotulo, valor, sugerida, casa, onMudar }: {
  rotulo: string; valor: number; sugerida: number; casa: number; onMudar: (n: number | null) => void;
}) {
  // Texto próprio só durante a digitação: campo vazio não vira 0 no meio da edição.
  const [texto, setTexto] = useState<string | null>(null);
  return (
    <span className="flex items-center justify-center gap-1.5">
      <Input type="number" inputMode="numeric" min={0} max={casa} disabled={casa === 0} value={texto ?? String(valor)} aria-label={`Enviar ${rotulo}`}
        className={cn('h-11 w-16 text-center tabular-nums md:h-8', valor !== sugerida && 'border-primary font-semibold')}
        onChange={(e) => {
          setTexto(e.target.value);
          if (!/^\d+$/.test(e.target.value)) return;
          const n = Math.min(Number(e.target.value), casa);
          onMudar(n === sugerida ? null : n);
        }}
        onBlur={() => setTexto(null)} />
      <span className="whitespace-nowrap text-caption">de {fmtInt(casa)}</span>
    </span>
  );
}

function Detalhe({ p, busca, compra, ajustes, onAjuste, onDesfazer }: {
  p: ProdutoEnvio; busca?: BuscaMl; compra: boolean; ajustes: Record<string, number>; onAjuste: (codigo: string, n: number | null) => void; onDesfazer: () => void;
}) {
  // Sem a parte de compra, cor sem nada em casa só atrapalha: some da grade e vira uma linha de aviso.
  const temCasa = (s: FamiliaVisao['skus'][number]) => s.sug.estoqueHoje > 0;
  const comEstoque = new Set(p.familia.skus.filter(temCasa).map((s) => s.tela.cor));
  const skus = compra ? p.familia.skus : p.familia.skus.filter((s) => comEstoque.has(s.tela.cor));
  const escondidas = new Set(p.familia.skus.map((s) => s.tela.cor)).size - new Set(skus.map((s) => s.tela.cor)).size;
  const { cores, tamanhos, celulas } = eixosDaGrade(skus);
  const campo = (s: FamiliaVisao['skus'][number]) => {
    const l = p.linhaPor.get(s.tela.codigo)!;
    if (!compra && !temCasa(s)) return <span className="text-caption">sem estoque</span>;
    const rotulo = [s.tela.cor, s.tela.tamanho].filter(Boolean).join(' ') || p.familia.nome;
    const numero = busca?.numeroPor[s.tela.codigo];
    return (
      <span className="flex flex-col items-center gap-0.5">
        <CampoQtd rotulo={rotulo} valor={quantidadeDe(p, s.tela.codigo, ajustes)} sugerida={l.enviar}
          casa={Math.max(0, s.sug.estoqueHoje)} onMudar={(n) => onAjuste(s.tela.codigo, n)} />
        {numero && (
          <button type="button" aria-label={`Copiar o número do anúncio de ${rotulo}`} title="Copiar para buscar no Mercado Livre" onClick={() => copiarBusca(numero)}
            className="inline-flex min-h-11 items-center gap-1 rounded px-1 text-caption tabular-nums outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:min-h-6">
            #{numero}<Copy className="size-3" aria-hidden />
          </button>
        )}
        {compra && l.falta > 0 && <span className="text-caption text-warning">faltam {fmtInt(l.falta)}</span>}
      </span>
    );
  };
  // Dois SKUs na mesma cor e tamanho não cabem na grade: vira lista por SKU, sem esconder nenhum.
  const emGrade = celulas.size === skus.length;
  const ajustado = p.familia.skus.some((s) => ajustes[s.tela.codigo] !== undefined);
  return (
    <div className="flex flex-col gap-3 bg-muted/20 p-3 md:pl-12">
      <div className="w-fit max-w-full overflow-x-auto rounded-lg border border-border bg-card">
        <table className="text-sm" aria-label={`Quantidade a enviar de ${p.familia.nome}`}>
          {emGrade ? (
            <>
              <thead><tr className="bg-muted text-xs text-muted-foreground">
                <th scope="col" className="sticky left-0 bg-muted px-3 py-2 text-left font-medium">Cor</th>
                {tamanhos.map((t) => <th key={t} scope="col" className="px-3 py-2 font-semibold">{t || 'Único'}</th>)}
              </tr></thead>
              <tbody>{cores.map((c) => (
                <tr key={c} className="border-t border-border">
                  <th scope="row" className="sticky left-0 bg-card px-3 py-2 text-left font-medium">{c || 'Sem cor'}</th>
                  {tamanhos.map((t) => {
                    const s = celulas.get(chaveGrade(c, t));
                    return <td key={t} className="px-3 py-2 text-center">{s && campo(s)}</td>;
                  })}
                </tr>
              ))}</tbody>
            </>
          ) : (
            <tbody>{skus.map((s) => (
              <tr key={s.tela.codigo} className="border-t border-border first:border-t-0">
                <th scope="row" className="px-3 py-2 text-left font-medium">{[s.tela.codigo, s.tela.cor, s.tela.tamanho].filter(Boolean).join(' · ')}</th>
                <td className="px-3 py-2">{campo(s)}</td>
              </tr>
            ))}</tbody>
          )}
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-caption">
        <span>Quantidade a enviar de cada variação, limitada ao que há em casa.</span>
        {escondidas > 0 && <span>{escondidas === 1 ? '1 cor sem estoque em casa não aparece.' : `${escondidas} cores sem estoque em casa não aparecem.`}</span>}
        {p.estimado && <span>Poucas vendas: parte da conta é estimada pelas outras cores e tamanhos.</span>}
        {ajustado && <Button variant="outline" size="sm" className="h-11 md:h-7" onClick={onDesfazer}>Voltar à sugestão</Button>}
      </div>
    </div>
  );
}

export function AbaEnvioFull({ familias, rascunhos, estado, onEstado, onRascunho, pendente }: {
  familias: FamiliaVisao[]; rascunhos: PedidoDTO[]; pendente: boolean;
  estado: EstadoEnvio; onEstado: (f: (e: EstadoEnvio) => EstadoEnvio) => void;
  onRascunho: (f: FamiliaVisao, itens: ItemRascunho[]) => void;
}) {
  const org = useOrgEfetivaId();
  const situacao = useSituacaoFull();
  const { data: buscaMl } = useBuscaMl();
  const planosFull = usePlanosFull();
  const [planoAberto, setPlanoAberto] = useState<string | null>(null);
  const [giro, setGiro] = useState(() => lerGiro(org));
  const [limite, setLimite] = useState(() => lerLimite(org));
  const [busca, setBusca] = useState('');
  const [fSituacao, setFSituacao] = useState<FiltroValores | null>(null);
  const [fFornecedor, setFFornecedor] = useState<FiltroValores | null>(null);
  // Desligado: só o que enviar. Ligado: também o que falta comprar.
  const [compra, setCompra] = useState(false);
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  const { exibicao, editarPeloOperador } = useExibicao<ColunaEnvio>(CHAVE_EXIBICAO_ENVIO, REGISTRO_ENVIO.normalizar);
  const disponivel = (c: ColunaEnvio) => compra || (c !== 'ideal' && c !== 'falta');
  const colunas = REGISTRO_ENVIO.visiveis(exibicao, disponivel);

  const [ordemEscolhida, setOrdem] = useState<OrdemEnvio | null>(null);
  // Coluna escondida não ordena: a lista ficaria numa ordem que a tela não explica.
  const campo = ordemEscolhida?.campo;
  const ordem = !campo || campo === 'produto' || campo === 'enviar' || colunas.includes(campo) ? ordemEscolhida : null;

  const planoDe = useMemo(() => new Map((planosFull.planos ?? []).flatMap((p) => p.itens.map((i) => [i.codigo_pai, p] as const))), [planosFull.planos]);
  // Dentro do plano dá para pôr a cor ou o tamanho que ficou de fora; na lista, o produto inteiro segue "No plano".
  const foraDoPlano = useMemo(() => {
    const noPlano = new Set((planosFull.planos ?? []).flatMap((p) => p.itens.map((i) => i.codigo)));
    return new Map(familias.filter((f) => planoDe.has(f.codigoPai)).map((f) => [f.codigoPai, f.skus
      .filter((s) => !noPlano.has(s.tela.codigo) && s.sug.estoqueHoje > 0)
      .map((s) => ({ codigo: s.tela.codigo, cor: s.tela.cor, tamanho: s.tela.tamanho, casa: s.sug.estoqueHoje }))] as const));
  }, [familias, planosFull.planos, planoDe]);
  const rascunhoPlano = planosFull.planos?.find((p) => p.status === 'rascunho');
  const porGiro = useMemo(() => montarProdutosEnvio(familias, situacao.data ?? {}, giro, new Set(planoDe.keys())), [familias, situacao.data, giro, planoDe]);
  const produtos = useMemo(() => ordenarEnvio(porGiro, ordem), [porGiro, ordem]);
  const { ajustes } = estado;
  const termo = normalizarNome(busca);
  const visiveis = compra ? produtos : produtos.filter((p) => !p.envio || p.envio.enviar > 0 || totalDe(p, ajustes) > 0);
  const buscados = visiveis.filter((p) => !termo || normalizarNome(p.familia.nome).includes(termo)
    || p.familia.skus.some((s) => s.tela.codigo.toLowerCase().includes(termo)));
  const casaSit = (p: ProdutoEnvio) => casaFaceta(fSituacao, (v) => p.situacao === v);
  const casaForn = (p: ProdutoEnvio) => casaFaceta(fFornecedor, (v) => fornecedorDe(p) === v);
  const lista = buscados.filter((p) => casaSit(p) && casaForn(p));
  const contar = (ps: ProdutoEnvio[], valor: (p: ProdutoEnvio) => string) => {
    const m = new Map<string, number>();
    for (const p of ps) m.set(valor(p), (m.get(valor(p)) ?? 0) + 1);
    return m;
  };

  // Produto que perdeu a sugestão (entrou no Full num refetch) sai da conta e da cópia, mesmo marcado.
  const marcados = produtos.filter((p) => p.envio && estado.marcados.includes(p.familia.codigoPai) && totalDe(p, ajustes) > 0);
  const total = marcados.reduce((a, p) => a + totalDe(p, ajustes), 0);
  const marcaveis = lista.filter((p) => p.envio && totalDe(p, ajustes) > 0).map((p) => p.familia.codigoPai);
  const todos = marcaveis.length > 0 && marcaveis.every((c) => estado.marcados.includes(c));
  const marcar = (codigos: string[], sim: boolean) => onEstado((e) => ({
    ...e, marcados: sim ? [...new Set([...e.marcados, ...codigos])] : e.marcados.filter((c) => !codigos.includes(c)),
  }));
  const ajustar = (codigos: string[], n: number | null) => onEstado((e) => {
    const novo = { ...e.ajustes };
    for (const c of codigos) { if (n === null) delete novo[c]; else novo[c] = n; }
    return { ...e, ajustes: novo };
  });

  const copiar = () => copiarTexto(textoListaEnvio(marcados, ajustes, buscaMl), `Lista copiada: ${un(total)} Cole numa planilha.`);
  const salvarPlano = async () => {
    const itens = marcados.flatMap((p) => p.familia.skus.map((s) => ({ codigo: s.tela.codigo, quantidade: quantidadeDe(p, s.tela.codigo, ajustes) }))).filter((i) => i.quantidade > 0);
    try {
      const r = await planosFull.salvar(itens, rascunhoPlano?.id ?? null);
      onEstado(() => ({ marcados: [], ajustes: {} }));
      setPlanoAberto(r.id ?? null);
      toast.success(`Salvo no plano nº ${r.numero}.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar o plano agora.'); }
  };
  const porNoRascunho = (p: ProdutoEnvio) => {
    const jaTem = new Map(rascunhoDaFamilia(p.familia, rascunhos)?.itens.map((i) => [i.codigo, i.quantidade]));
    // Fica a maior quantidade: a falta do Full nunca reduz o que outra pessoa já pôs no rascunho.
    onRascunho(p.familia, p.envio!.linhas.filter((l) => l.falta > (jaTem.get(l.codigo) ?? 0))
      .map((l) => ({ codigo: l.codigo, codigoPai: p.familia.codigoPai, quantidade: l.falta, sugerida: l.falta })));
  };

  if (situacao.isLoading || planosFull.carregando) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Consultando o Mercado Livre">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}
      </div>
    );
  }
  // Releitura que falhou também para aqui: a situação antiga pode dizer "pode enviar" para o que já foi ao Full.
  if (!situacao.data || situacao.isError) {
    return (
      <EmptyState title="Não foi possível ver quais produtos já estão no Full."
        description="Sem isso a sugestão poderia mandar estoque em dobro."
        action={<Button variant="outline" onClick={() => void situacao.refetch()}>Tentar de novo</Button>} />
    );
  }

  if (!planosFull.planos || !planosFull.estoque || !planosFull.anuncio) {
    return (
      <EmptyState title="Não foi possível ver os planos de envio." description="Sem isso a mesma peça poderia ir em dois envios."
        action={<Button variant="outline" onClick={() => void planosFull.refetch()}>Tentar de novo</Button>} />
    );
  }

  const celula: Record<ColunaEnvio, (p: ProdutoEnvio) => React.ReactNode> = {
    fornecedor: fornecedorDe,
    vendeu: (p) => fmtInt(p.vendeu),
    ideal: (p) => (p.envio ? fmtInt(p.envio.ideal) : '·'),
    casa: (p) => fmtInt(p.casa),
    falta: (p) => {
      if (!p.envio?.falta) return '·';
      const jaTem = new Map(rascunhoDaFamilia(p.familia, rascunhos)?.itens.map((i) => [i.codigo, i.quantidade]));
      const noRascunho = p.envio.linhas.every((l) => l.falta <= (jaTem.get(l.codigo) ?? 0));
      return (
        <span className="flex flex-col items-end gap-1">
          {fmtInt(p.envio.falta)}
          {noRascunho ? <span className="text-caption">Já no rascunho</span> : p.familia.fornecedor.nome.trim() ? (
            <Button variant="outline" size="xs" className="h-11 md:h-6" disabled={pendente} aria-label={`Pôr a falta de ${p.familia.nome} no rascunho de compra`}
              onClick={() => porNoRascunho(p)}>Pôr no rascunho</Button>
          ) : <span className="text-caption">Sem fornecedor</span>}
        </span>
      );
    },
  };

  return (
    <div className="flex flex-col gap-4">
      <PlanosFull planos={planosFull.planos} busca={buscaMl} fora={foraDoPlano}
        onAdicionar={(codigo, quantidade) => planosFull.salvar([{ codigo, quantidade }], rascunhoPlano?.id ?? null)} aberto={planoAberto} onAbrir={setPlanoAberto} estoque={planosFull.estoque} anuncio={planosFull.anuncio} situacoes={situacao.data}
        acao={planosFull.acao} pendente={planosFull.pendente} falhou={planosFull.falhou} />
      {planosFull.falhou && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
          Não foi possível atualizar os planos de envio. O que aparece aqui pode estar velho.
          <Button variant="outline" size="sm" className="h-11 md:h-7" onClick={() => void planosFull.refetch()}>Tentar de novo</Button>
        </p>
      )}
      <div className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-sm ring-1 ring-foreground/5 md:flex-row md:items-start md:justify-between">
        <SeletorGiro giro={giro} onGiro={(n) => { setGiro(n); gravarGiro(org, n); }} />
        <CampoLimite limite={limite} total={total + (rascunhoPlano ? totalPlano(rascunhoPlano) : 0)} onLimite={(n) => { setLimite(n); gravarLimite(org, n); }} />
        <div className="flex flex-col gap-1.5 md:items-end">
          <span className="text-sm font-medium tabular-nums" aria-live="polite">
            {fmtInt(marcados.length)} {marcados.length === 1 ? 'produto' : 'produtos'} · {un(total)}
          </span>
          {rascunhoPlano && <span className="text-caption tabular-nums">mais {un(totalPlano(rascunhoPlano))} no plano nº {rascunhoPlano.numero}</span>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-11 md:h-9" disabled={total === 0 || planosFull.falhou} onClick={() => void copiar()}><Copy aria-hidden /> Copiar lista</Button>
            <Button className="h-11 md:h-9" disabled={total === 0 || planosFull.pendente || planosFull.falhou} onClick={() => void salvarPlano()}>
              {rascunhoPlano ? `Pôr no plano nº ${rascunhoPlano.numero}` : 'Salvar plano'}
            </Button>
          </div>
        </div>
      </div>
      <p className="text-caption">
        A coluna Enviar diz quanto mandar ao Full para {giro} dias de venda, com mínimo de 15 por produto e limite no que há em casa. O envio é criado no painel do Mercado Livre: aqui nada sai do estoque.
        {compra && ' Falta em casa é o que você precisaria comprar para completar o ideal. O giro só conta os dias em que havia estoque, então o ideal pode passar do que vendeu.'}
      </p>

      <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
        <div className="relative md:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto ou SKU…" aria-label="Buscar produto ou SKU" className="h-11 pl-8 md:h-9" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FiltroFacetado titulo="Situação" opcoes={SITUACOES.map((v) => ({ valor: v, rotulo: ROTULO_SITUACAO[v] }))} filtro={fSituacao}
            contagens={contar(buscados.filter(casaForn), (p) => p.situacao)} onChange={setFSituacao} />
          <FiltroFacetado titulo="Fornecedor" opcoes={[...new Set(produtos.map(fornecedorDe))].sort((a, b) => a.localeCompare(b, 'pt-BR')).map((v) => ({ valor: v, rotulo: v }))}
            filtro={fFornecedor} contagens={contar(buscados.filter(casaSit), fornecedorDe)} onChange={setFFornecedor} />
          <Button variant="outline" size="sm" className="h-11 md:h-8" disabled={situacao.isFetching} onClick={() => void situacao.refetch()}>Ler o Mercado Livre de novo</Button>
        </div>
        <div className="flex min-h-11 items-center gap-2 text-sm md:min-h-9">
          <Switch id="mostrar-falta" checked={compra} onCheckedChange={setCompra} />
          <label htmlFor="mostrar-falta">Mostrar o que falta comprar</label>
        </div>
        <div className="flex items-center gap-2 md:ml-auto">
          {ordem ? <Button variant="ghost" size="sm" className="h-11 md:h-8" onClick={() => setOrdem(null)}>Ordenar por giro</Button>
            : <span className="text-caption">Ordenado por giro</span>}
          <ExibicaoColunas registro={REGISTRO_ENVIO} fixasInicio={['Produto']} fixasFim={['Enviar']} exibicao={exibicao} disponivel={disponivel} onChange={editarPeloOperador} />
        </div>
      </div>

      {!lista.length ? (
        <EmptyState icon={PackageCheck} title={visiveis.length ? 'Nenhum produto com esse filtro.' : produtos.length ? 'Nenhum produto com estoque em casa para enviar.' : 'Nenhum produto publicado com estoque ou venda para enviar.'} />
      ) : (
        // Títulos sempre à vista: em tela larga acompanham a rolagem da página (`clip` não cria outra área de rolagem);
        // abaixo de xl a tabela pode não caber na largura, então rola dentro da própria caixa.
        <div className="overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-foreground/5 xl:overflow-clip">
          <Table containerClassName="max-h-[75dvh] overflow-auto xl:max-h-none xl:overflow-visible" containerProps={{ role: 'region', tabIndex: 0, 'aria-label': 'Produtos para enviar ao Full' }}>
            <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]"><TableRow className="hover:bg-transparent">
              <TableHead className="w-10 pl-4">
                <Checkbox className="after:-inset-3.5" aria-label="Marcar todos os produtos da lista" disabled={!marcaveis.length} checked={todos} onCheckedChange={(v) => marcar(marcaveis, v === true)} />
              </TableHead>
              <Titulo rotulo="Produto" campo="produto" ordem={ordem} onOrdem={setOrdem} />
              {colunas.map((c) => <Titulo key={c} rotulo={REGISTRO_ENVIO.def(c).rotulo} campo={c} ordem={ordem} onOrdem={setOrdem} />)}
              <Titulo rotulo="Enviar" campo="enviar" ordem={ordem} onOrdem={setOrdem} className="pr-4" />
            </TableRow></TableHeader>
            <TableBody>
              {lista.flatMap((p) => {
                const pai = p.familia.codigoPai;
                const aberto = !!p.envio && abertos.has(pai);
                const Seta = aberto ? ChevronDown : ChevronRight;
                const enviar = totalDe(p, ajustes);
                const titulo = buscaMl?.[pai]?.titulo;
                const nome = (
                  <span className="flex min-w-40 max-w-md flex-col whitespace-normal font-medium">
                    <span>{p.familia.nome}</span>
                    {/* No celular a coluna Enviar fica fora da vista. */}
                    <span className="text-caption font-normal md:hidden" aria-hidden>{p.envio ? `Enviar ${fmtInt(enviar)} de ${fmtInt(p.casa)}` : ROTULO_SITUACAO[p.situacao]}</span>
                  </span>
                );
                const linha = (
                  <TableRow key={pai}>
                    <TableCell className="pl-4">
                      {p.envio && <Checkbox className="after:-inset-3.5" aria-label={`Marcar ${p.familia.nome}`} disabled={enviar === 0} checked={enviar > 0 && estado.marcados.includes(pai)}
                        onCheckedChange={(v) => marcar([pai], v === true)} />}
                    </TableCell>
                    <TableCell>
                      {p.envio ? (<div className="flex items-center gap-2">
                        <button type="button" aria-expanded={aberto} className="flex min-h-11 items-center gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => setAbertos((s) => { const n = new Set(s); if (!n.delete(pai)) n.add(pai); return n; })}>
                          <Seta className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                          <Foto codigo={p.familia.skus[0].tela.codigo} />{nome}
                        </button>
                        {titulo && (
                          <Button variant="outline" size="sm" className="h-11 md:h-7" aria-label={`Copiar busca de ${p.familia.nome}`} title={`Copiar "${titulo}" para buscar no Mercado Livre`}
                            onClick={() => copiarBusca(titulo)}><Copy aria-hidden />Copiar busca</Button>
                        )}
                      </div>) : <span className="flex min-h-11 items-center gap-2 pl-6"><Foto codigo={p.familia.skus[0].tela.codigo} />{nome}</span>}
                    </TableCell>
                    {colunas.map((c) => <TableCell key={c} className={cn('tabular-nums', c !== 'fornecedor' && 'text-right')}>{celula[c](p)}</TableCell>)}
                    <TableCell className="pr-4 text-right tabular-nums">
                      {p.envio ? <span className="font-semibold">{fmtInt(enviar)}</span>
                        : planoDe.has(pai) ? (
                          <Button variant="outline" size="sm" className="h-11 md:h-7" aria-label={`Abrir o plano nº ${planoDe.get(pai)!.numero}, com ${p.familia.nome}`}
                            onClick={() => setPlanoAberto(planoDe.get(pai)!.id)}>No plano nº {planoDe.get(pai)!.numero}</Button>
                        ) : <StatusPill tone={p.situacao === 'nao_lida' ? 'warning' : 'neutral'} title={MOTIVO[p.situacao as Exclude<SituacaoEnvio, 'fora'>]}>{ROTULO_SITUACAO[p.situacao]}</StatusPill>}
                    </TableCell>
                  </TableRow>
                );
                return aberto ? [linha, (
                  <TableRow key={`${pai}-d`} className="hover:bg-transparent">
                    <TableCell colSpan={colunas.length + 3} className="p-0">
                      <Detalhe p={p} busca={buscaMl?.[pai]} compra={compra} ajustes={ajustes} onAjuste={(c, n) => ajustar([c], n)} onDesfazer={() => ajustar(p.familia.skus.map((s) => s.tela.codigo), null)} />
                    </TableCell>
                  </TableRow>
                )] : [linha];
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {(['plano', 'full', 'kit', 'nao_lida'] as const).filter((s) => lista.some((p) => p.situacao === s)).map((s) => (
        <p key={s} className="text-caption"><span className="font-medium text-foreground">{ROTULO_SITUACAO[s]}:</span> {MOTIVO[s]}</p>
      ))}
    </div>
  );
}
