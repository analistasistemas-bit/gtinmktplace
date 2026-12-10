// Galeria IA em "Todas as cores": a aplicação no ML é por cor, então aqui fica a lista das cores com imagem aprovada e o
// que falta aplicar em cada uma. O botão só abre a cor na seção "Colocar no anúncio" (prévia e confirmação são lá).
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { APLICACAO_EM_ANDAMENTO, estadoAplicacoes, rotuloCor, type EstadoAplicacao } from '@/lib/galeria/api';

/** Selo da cor; `aplicacoes` ausente (não admin ou leitura falhou) = só a contagem de aprovadas. */
function Selo({ cor, ids, aplicacoes }: { cor: string; ids: string[]; aplicacoes?: EstadoAplicacao[] }) {
  if (!aplicacoes) return <StatusPill tone="success">{`${ids.length} ${ids.length === 1 ? 'aprovada' : 'aprovadas'}`}</StatusPill>;
  const daCor = aplicacoes.filter((a) => a.cor === cor);
  const andando = daCor.find((a) => APLICACAO_EM_ANDAMENTO.has(a.status));
  if (andando) return <StatusPill tone="info">{andando.status === 'em_andamento' ? 'Aplicando…' : 'Desfazendo…'}</StatusPill>;
  const noAnuncio = new Set(daCor.filter((a) => a.status === 'aplicada').flatMap((a) => a.manifesto.map((m) => m.imagem_id)));
  const faltam = ids.filter((id) => !noAnuncio.has(id)).length;
  return faltam > 0 ? <StatusPill tone="warning">{`${faltam} para aplicar`}</StatusPill> : <StatusPill tone="success">Já no anúncio</StatusPill>;
}

export function CoresParaAplicar({ mlItemId, aprovadas, isAdmin, aoEscolher }: {
  mlItemId: string;
  /** Cores com imagem aprovada da versão vigente e os ids delas. */
  aprovadas: Array<{ cor: string; ids: string[] }>;
  isAdmin: boolean;
  aoEscolher: (cor: string) => void;
}) {
  const { data } = useQuery({
    queryKey: ['galeria-aplicacoes', mlItemId], enabled: isAdmin, retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const r = await estadoAplicacoes(mlItemId);
      if (!r.ok) throw new Error(r.erro);
      return r.dados.aplicacoes;
    },
    refetchInterval: (q) => (q.state.status === 'error' || q.state.data?.some((a) => APLICACAO_EM_ANDAMENTO.has(a.status)) ? 5000 : false),
  });
  return (
    <section aria-label="Colocar no anúncio, por cor" className="space-y-3 rounded-xl bg-card p-3 text-sm text-card-foreground shadow-sm ring-1 ring-foreground/5">
      <div>
        <p className="font-semibold">Colocar no anúncio</p>
        <p className="text-muted-foreground">
          {isAdmin ? 'As imagens aprovadas só vão para o Mercado Livre quando você aplica, uma cor por vez.' : 'Somente administradores aplicam as fotos no anúncio.'}
        </p>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {aprovadas.map(({ cor, ids }) => (
          <li key={cor} className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/40 py-1.5 pl-3 pr-1.5 ring-1 ring-foreground/5">
            <span className="min-w-0 flex-1 truncate font-medium" title={rotuloCor(cor)}>{rotuloCor(cor)}</span>
            <Selo cor={cor} ids={ids} aplicacoes={data} />
            <Button variant="outline" className="h-10 px-3" aria-label={`Ver e aplicar a cor ${rotuloCor(cor)}`} onClick={() => aoEscolher(cor)}>
              Ver e aplicar<ArrowRight aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
