// Galeria IA em "Todas as cores": a aplicação no ML é por cor, então aqui fica a lista das cores com imagem aprovada e o
// que falta aplicar em cada uma. "Ver e aplicar" abre a cor na seção "Colocar no anúncio"; "Aplicar todas" (User Products)
// abre a prévia única das cores que faltam (ADR-0201, emenda (p)).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Images, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { APLICACAO_EM_ANDAMENTO, estadoAplicacoes, rotuloCor, type EstadoAplicacao } from '@/lib/galeria/api';
import { situacaoDaCor, type SituacaoCor } from '@/lib/galeria/aplicacao';
import { AplicarTodas } from './aplicar-todas';

/** Selo da cor; `s` ausente (não admin ou leitura falhou) = só a contagem de aprovadas. */
function Selo({ total, s }: { total: number; s?: SituacaoCor }) {
  if (!s) return <StatusPill tone="success">{`${total} ${total === 1 ? 'aprovada' : 'aprovadas'}`}</StatusPill>;
  if (s.estado === 'andando') return <StatusPill tone="info">{s.andando === 'em_andamento' ? 'Aplicando…' : 'Desfazendo…'}</StatusPill>;
  return s.estado === 'falta' ? <StatusPill tone="warning">{`${s.faltam} para aplicar`}</StatusPill> : <StatusPill tone="success">Já no anúncio</StatusPill>;
}

export function CoresParaAplicar({ mlItemId, aprovadas, isAdmin, legacy, nomes, aoEscolher, aoFamiliaMudou }: {
  mlItemId: string;
  /** Cores com imagem aprovada da versão vigente e os ids delas. */
  aprovadas: Array<{ cor: string; ids: string[] }>;
  isAdmin: boolean;
  /** Anúncio sabidamente Legacy: as cores dividem o MLB, então só cor a cor (a edge confere de novo). */
  legacy: boolean;
  nomes: Record<number, string>;
  aoEscolher: (cor: string) => void;
  aoFamiliaMudou: (mensagem: string) => void;
}) {
  const { data, refetch } = useQuery({
    queryKey: ['galeria-aplicacoes', mlItemId], enabled: isAdmin, retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const r = await estadoAplicacoes(mlItemId);
      if (!r.ok) throw new Error(r.erro);
      return r.dados.aplicacoes;
    },
    refetchInterval: (q) => (q.state.status === 'error' || q.state.data?.some((a) => APLICACAO_EM_ANDAMENTO.has(a.status)) ? 5000 : false),
  });
  /** Cores do lote aberto, congeladas no clique. */
  const [lote, setLote] = useState<string[] | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [naoEnviadas, setNaoEnviadas] = useState<Record<string, string>>({});

  const faltando = (aplicacoes: EstadoAplicacao[]) => aprovadas.filter((x) => situacaoDaCor(x.cor, x.ids, aplicacoes).estado === 'falta').map((x) => x.cor);
  const paraAplicar = data ? faltando(data) : [];
  const andando = !!data?.some((a) => APLICACAO_EM_ANDAMENTO.has(a.status));

  const abrir = async () => {
    setAbrindo(true);
    // Relê antes de montar o lote: outra aba ou outro administrador pode ter aplicado.
    const r = await refetch();
    setAbrindo(false);
    if (r.isError || !r.data) { toast.error('Não foi possível ler as aplicações deste anúncio. Tente de novo.'); return; }
    const cores = faltando(r.data);
    if (cores.length === 0 || r.data.some((a) => APLICACAO_EM_ANDAMENTO.has(a.status))) return;   // a lista já mostra o novo estado
    setNaoEnviadas({});
    setLote(cores);
  };

  return (
    <section aria-label="Colocar no anúncio, por cor" className="space-y-3 rounded-xl bg-card p-3 text-sm text-card-foreground shadow-sm ring-1 ring-foreground/5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <p className="font-semibold">Colocar no anúncio</p>
          <p className="text-muted-foreground">
            {!isAdmin ? 'Somente administradores aplicam as fotos no anúncio.'
              : legacy ? 'As imagens aprovadas só vão para o Mercado Livre quando você aplica. Neste formato as cores dividem o mesmo anúncio: aplique uma cor por vez.'
              : 'As imagens aprovadas só vão para o Mercado Livre quando você aplica: uma cor por vez ou todas de uma vez.'}
          </p>
        </div>
        {isAdmin && !legacy && paraAplicar.length >= 2 && (
          <Button className="h-11 px-4 max-sm:w-full" disabled={andando || abrindo} title={andando ? 'Espere as aplicações em andamento terminarem.' : undefined}
            onClick={() => void abrir()}>
            {abrindo ? <Loader2 aria-hidden className="animate-spin" /> : <Images aria-hidden />}Aplicar todas ({paraAplicar.length} cores)
          </Button>
        )}
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {aprovadas.map(({ cor, ids }) => {
          const s = data && situacaoDaCor(cor, ids, data);
          // Recusa do último envio: some quando a cor anda ou entra. O aviso de desfazer incompleto nunca dá lugar a ela.
          const recusa = s?.estado === 'falta' ? naoEnviadas[cor] : undefined;
          const motivo = s?.conferir || !recusa ? s?.motivo : undefined;
          return (
            <li key={cor} className="min-w-0 rounded-lg bg-muted/40 py-1.5 pl-3 pr-1.5 ring-1 ring-foreground/5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium" title={rotuloCor(cor)}>{rotuloCor(cor)}</span>
                <Selo total={ids.length} s={s} />
                <Button variant="outline" className="h-10 px-3" aria-label={`Ver e aplicar a cor ${rotuloCor(cor)}`} onClick={() => aoEscolher(cor)}>
                  Ver e aplicar<ArrowRight aria-hidden />
                </Button>
              </div>
              {motivo && <p className="py-1 text-xs text-destructive">{s?.conferir ? motivo : `Não aplicada: ${motivo}`}</p>}
              {recusa && <p className="py-1 text-xs text-destructive">{`Não enviada: ${recusa}`}</p>}
            </li>
          );
        })}
      </ul>
      {lote && (
        <AplicarTodas mlItemId={mlItemId} cores={lote} nomes={nomes} aoFamiliaMudou={aoFamiliaMudou}
          aoFechar={() => { setLote(null); void refetch(); }}
          aoEnviar={(r) => {
            setLote(null); setNaoEnviadas(r.naoEnviadas); void refetch();
            if (r.enviadas > 0) toast.success(`Aplicação iniciada em ${r.enviadas} ${r.enviadas === 1 ? 'cor' : 'cores'}`);
            if (r.desfazendo > 0) toast.warning(`Desfazendo alterações em ${r.desfazendo} ${r.desfazendo === 1 ? 'cor' : 'cores'}. Acompanhe na lista.`);
            if (r.falharam > 0 && r.enviadas + r.desfazendo > 0) toast.warning(`${r.falharam} ${r.falharam === 1 ? 'cor não foi aplicada' : 'cores não foram aplicadas'}. Veja na lista.`);
            if (r.enviadas === 0 && r.desfazendo === 0) toast.error('Nenhuma cor foi aplicada. Veja a situação de cada cor na lista.');
          }} />
      )}
    </section>
  );
}
