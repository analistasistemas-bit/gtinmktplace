import { Boxes, Receipt, LifeBuoy, MessageCircleQuestion, MapPin, PackageOpen, RotateCcw, Truck } from 'lucide-react';
import { useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { CanalTabs } from '@/components/canal-tabs';
import { useCanalAtivo } from '@/hooks/useCanalAtivo';
import { useUrlViva } from '@/hooks/useUrlViva';
import { infoCanal } from '@/lib/canais';
import { AbaVendas } from '@/components/faturamento/aba-vendas';
import { AbaVendasSku } from '@/components/faturamento/aba-vendas-sku';
import { AbaPerguntas } from '@/components/faturamento/aba-perguntas';
import { AbaPosvenda, SUB_ABAS, type SubAba } from '@/components/faturamento/posvenda/aba-posvenda';
import { AbaAnaliseDevolucoes } from '@/components/faturamento/devolucoes/aba-analise-devolucoes';
import { AbaGeografia } from '@/components/faturamento/aba-geografia';
import { usePerguntasNaoRespondidas } from '@/hooks/usePerguntas';
import { usePosvendaBadge } from '@/hooks/usePosvenda';
import { AbaEnvios } from '@/components/faturamento/envios/aba-envios';
import { useEnviosBadge } from '@/hooks/useEnvios';

const ABAS = ['vendas', 'sku', 'analise-devolucoes', 'posvenda', 'envios', 'perguntas', 'geografia'] as const;
type Aba = (typeof ABAS)[number];

/** Links antigos (?aba=devolucoes / ?aba=mensagens: Dashboard, cockpit, sino) caem no Pós-venda. Por isso a aba de
 *  análise se chama `analise-devolucoes` na URL (ADR-0232). */
const legadoDe = (sp: URLSearchParams) => {
  const a = sp.get('aba');
  return a === 'devolucoes' || a === 'mensagens' ? a : null;
};
/** Aba ativa de uma URL (a renderizada ou a viva): única regra da página. */
const abaDe = (sp: URLSearchParams): Aba => {
  const a = sp.get('aba') ?? '';
  return legadoDe(sp) ? 'posvenda' : (ABAS as readonly string[]).includes(a) ? (a as Aba) : 'vendas';
};

export default function Faturamento() {
  const { count: naoRespondidas } = usePerguntasNaoRespondidas();
  const badgePosvenda = usePosvendaBadge();
  const punicoes = useEnviosBadge();
  // Aba ativa vive na URL (?aba=devolucoes) para permitir deep-link direto (ex.: a partir do
  // "Precisa de atenção" do Dashboard ou do sino de notificações), em vez de sempre cair em Vendas.
  const [searchParams, setSearchParams] = useSearchParams();
  // Escritor único da página (ADR-0219): aba, sub-aba, canal e a aba Vendas SKU partem da mesma URL viva.
  const url = useUrlViva(searchParams, setSearchParams);
  const { atualizarUrl } = url;
  const { canal: canalAtivo, setCanal, habilitados } = useCanalAtivo(atualizarUrl);
  // Pós-venda/Perguntas/Geografia são dados do ML; outro canal → vazio acionável.
  const canalSemDados = canalAtivo !== 'todos' && canalAtivo !== 'mercado_livre';
  // Views da aba SKU: a favorita decide uma vez por entrada na página (o Radix desmonta a aba inativa), e não
  // abre na volta do dossiê (marca capturada aqui, na montagem: uma escrita da URL depois perde o `state`).
  const skuMontagemDecidida = useRef(false);
  const vendasMontagemDecidida = useRef(false);
  const devolucoesMontagemDecidida = useRef(false);
  const location = useLocation();
  const voltouDoDossie = useRef((location.state as { voltou?: unknown } | null)?.voltou === true);
  const legado = legadoDe(searchParams);
  const aba = abaDe(searchParams);
  const subParam = legado ?? searchParams.get('sub');
  const sub: SubAba = (SUB_ABAS as readonly string[]).includes(subParam ?? '') ? (subParam as SubAba) : 'reclamacoes';
  const setAba = (v: string) => atualizarUrl((p) => {
    p.delete('sub');
    if (v === 'vendas') p.delete('aba'); else p.set('aba', v);
    return p;
  });
  const setSub = (v: SubAba) => atualizarUrl((p) => {
    p.set('aba', 'posvenda'); p.set('sub', v);
    return p;
  });

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Faturamento"
        subtitle="Vendas pedido a pedido, devoluções, pós-venda, perguntas — num lugar só."
      />
      <CanalTabs canal={canalAtivo} onCanal={setCanal} habilitados={habilitados} className="mb-4" />
      {canalSemDados ? (
        <EmptyState
          icon={PackageOpen}
          title={`Ainda sem vendas no ${infoCanal(canalAtivo)?.nome ?? canalAtivo}`}
          description="Assim que este canal tiver pedidos, eles aparecem aqui."
          action={<Button asChild variant="outline"><Link to="/configuracoes/canais">Ver canais</Link></Button>}
        />
      ) : (
        <Tabs value={aba} onValueChange={setAba}>
          <TabsList>
            <TabsTrigger value="vendas"><Receipt className="h-4 w-4" />Vendas</TabsTrigger>
            <TabsTrigger value="sku"><Boxes className="h-4 w-4" />Vendas SKU</TabsTrigger>
            <TabsTrigger value="analise-devolucoes"><RotateCcw className="h-4 w-4" />Devoluções</TabsTrigger>
            <TabsTrigger value="posvenda">
              <LifeBuoy className="h-4 w-4" />Pós-venda
              {badgePosvenda > 0 && (
                <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                  {badgePosvenda}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="envios">
              <Truck className="h-4 w-4" />Envios
              {punicoes > 0 && (
                <span className="relative ml-1 flex">
                  <span aria-hidden className="absolute inset-0 rounded-full bg-destructive opacity-60 motion-safe:animate-ping" />
                  <span aria-hidden className="relative inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                    {punicoes}
                  </span>
                  <span className="sr-only">{punicoes === 1 ? '1 venda com atraso que pode afetar a reputação, não vista' : `${punicoes} vendas com atraso que pode afetar a reputação, não vistas`}</span>
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="perguntas">
              <MessageCircleQuestion className="h-4 w-4" />Perguntas
              {naoRespondidas > 0 && (
                <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                  {naoRespondidas}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="geografia"><MapPin className="h-4 w-4" />Geografia</TabsTrigger>
          </TabsList>
          <TabsContent value="vendas" className="mt-4">
            <AbaVendas url={{ ...url, searchParams }} montagemDecidida={vendasMontagemDecidida}
              podeEscrever={() => abaDe(url.urlViva.current) === 'vendas'} />
          </TabsContent>
          <TabsContent value="sku" className="mt-4">
            <AbaVendasSku url={{ ...url, searchParams }} montagemDecidida={skuMontagemDecidida}
              bloqueiaFavorita={() => voltouDoDossie.current} onIrParaVendas={() => setAba('vendas')} />
          </TabsContent>
          <TabsContent value="analise-devolucoes" className="mt-4">
            <AbaAnaliseDevolucoes url={{ ...url, searchParams }} montagemDecidida={devolucoesMontagemDecidida}
              podeEscrever={() => abaDe(url.urlViva.current) === 'analise-devolucoes'} />
          </TabsContent>
          <TabsContent value="posvenda" className="mt-4"><AbaPosvenda sub={sub} onSub={setSub} /></TabsContent>
          <TabsContent value="envios" className="mt-4"><AbaEnvios /></TabsContent>
          <TabsContent value="perguntas" className="mt-4"><AbaPerguntas /></TabsContent>
          <TabsContent value="geografia" className="mt-4"><AbaGeografia /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}
