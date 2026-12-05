// ADR-0214 §5 — "Pedidos de agentes (N)" em Publicados: o administrador abre o pedido (a edge recalcula tudo e grava o
// rascunho), vê antes → depois com a margem do pedido, o semáforo do Reajustar e o aviso do cupom, e aprova ou recusa.
import { useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Textarea } from '@/components/ui/textarea';
import { SEMAFORO_UI } from '@/components/promocoes/contagem-semaforo';
import { DetalheRecebe } from '@/components/promocoes/detalhe-recebe';
import { useProfile } from '@/hooks/useProfile';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import { ErroOperacao } from '@/hooks/useOperacoes';
import {
  ErroPedido, useAprovarPedido, usePedidosAgente, usePreviewPedido, useRecusarPedido,
  type PedidoAgenteLinha, type PontoPedido, type RespostaPreviewPedido,
} from '@/hooks/usePedidosAgente';
import { fmtBRL } from '@/lib/formato';
import { formatarNomeProduto } from '@/lib/texto';
import { useSupportStore } from '@/stores/support-store';

const pct = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`);
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const ESTADO: Record<string, string> = {
  aprovado: 'Aprovado', recusado: 'Recusado', expirado: 'Vencido', cancelado: 'Cancelado', desatualizado: 'Desatualizado', substituido: 'Substituído',
};

function Ponto({ rotulo, p }: { rotulo: string; p: PontoPedido }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{rotulo}</span>
      <span className="text-lg font-semibold tabular-nums">{fmtBRL(p.preco_brl)}</span>
      <span className="text-xs text-muted-foreground">Margem do pedido</span>
      <span className="font-medium tabular-nums">{pct(p.margem_pct)}</span>
      {p.roas_minimo != null && <span className="text-xs text-muted-foreground tabular-nums">ROAS mínimo {p.roas_minimo.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}</span>}
    </div>
  );
}

/** Mesma conta do servidor (`detalhe`) no formato do card de Promoções; comissão em % efetivo (já inclui a fixa). */
function Recebe({ rotulo, p }: { rotulo: string; p: PontoPedido }) {
  const d = p.detalhe;
  if (!d) return null;
  const r = {
    comissao: d.comissao, comissaoPct: (d.comissao / p.preco_brl) * 100, comissaoFixa: 0, imposto: d.imposto, aliquotaPct: d.aliquota_pct,
    frete: d.frete, recebe: d.recebe, lucro: d.lucro, custo: d.custo, markup: d.custo > 0 ? d.lucro / d.custo : 0,
    margem: d.lucro / p.preco_brl, cor: null,
  };
  return (
    <div className="flex-1">
      <p className="mb-1 text-xs text-muted-foreground">{rotulo}</p>
      <DetalheRecebe r={r} preco={p.preco_brl} original={null} variasCores={false} rotuloPreco="preço" margemPctExata={p.margem_pct} />
    </div>
  );
}

function DetalhePedido({ linha, resp, carregando, erro, onFechar, onAprovado }: {
  linha: PedidoAgenteLinha; resp: RespostaPreviewPedido | null; carregando: boolean; erro: Error | null;
  onFechar: () => void; onAprovado: (operacaoId: string) => void;
}) {
  const aprovar = useAprovarPedido();
  const recusar = useRecusarPedido();
  const [motivo, setMotivo] = useState('');
  const [confVermelho, setConfVermelho] = useState(false);
  const [confSemDado, setConfSemDado] = useState(false);
  const [erroDecisao, setErroDecisao] = useState<ErroOperacao | null>(null);

  const item = resp?.itens[0];
  const a = item?.avaliacao;
  const temVermelho = !!a?.tem_vermelho;
  const temSemDado = !!a?.tem_sem_dado;
  const tons = a ? (temVermelho || temSemDado ? [...(temVermelho ? ['vermelho' as const] : []), ...(temSemDado ? ['indisponivel' as const] : [])] : [a.pior]) : [];
  const ocupado = aprovar.isPending || recusar.isPending;
  const podeAprovar = !!resp && !ocupado && (!temVermelho || confVermelho) && (!temSemDado || confSemDado);

  const emCurso = useRef(false); // duplo clique rápido: o estado `isPending` só chega no render seguinte
  async function decidir<T>(f: () => Promise<T>, depois: (r: T) => void, fallback: string) {
    if (emCurso.current) return;
    emCurso.current = true;
    setErroDecisao(null);
    try {
      depois(await f());
    } catch (e) {
      const err = e instanceof ErroOperacao ? e : new ErroOperacao(fallback);
      setErroDecisao(err);
      toast.error(err.message);
    } finally {
      emCurso.current = false;
    }
  }
  const aprovarPedido = () => decidir(
    () => aprovar.mutateAsync({
      pedido_id: linha.id, operacao_id: resp!.operacao_id,
      confirmacoes: [{ ml_item_id: resp!.pedido.mlb, incluir: true, risco: temVermelho && confVermelho, sem_dado: temSemDado && confSemDado }],
    }),
    (r) => { toast.success('Pedido aprovado: alteração de preço iniciada'); onAprovado(r.operacao_id); },
    'Não foi possível aprovar o pedido.',
  );
  const recusarPedido = () => decidir(
    () => recusar.mutateAsync({ pedido_id: linha.id, motivo: motivo || undefined }),
    () => { toast.success('Pedido recusado'); onFechar(); },
    'Não foi possível recusar o pedido.',
  );

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4">
        <div>
          <p className="font-medium">{item ? formatarNomeProduto(item.titulo) || linha.ml_item_id : linha.ml_item_id}</p>
          <p className="text-xs text-muted-foreground">{linha.ml_item_id}{linha.conexao_nome ? ` · pedido por ${linha.conexao_nome}` : ''}</p>
        </div>

        {carregando && [0, 1].map((k) => <Skeleton key={k} className="h-16 rounded-lg" />)}

        {erro && (
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm" role="alert">
            <p className="font-medium text-danger">{erro.message}</p>
            {erro instanceof ErroPedido && erro.estado && (
              <p className="text-muted-foreground">O agente precisa pedir de novo. Nada foi alterado no Mercado Livre.</p>
            )}
          </div>
        )}

        {resp && (
          <>
            <div className="flex flex-wrap items-center gap-4 rounded-lg border p-3">
              <Ponto rotulo="Antes" p={resp.pedido.antes} />
              <span aria-hidden className="text-muted-foreground">→</span>
              <Ponto rotulo="Depois" p={resp.pedido.depois} />
            </div>
            {(resp.pedido.antes.detalhe || resp.pedido.depois.detalhe) && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Recebe rotulo="Antes" p={resp.pedido.antes} />
                <Recebe rotulo="Depois" p={resp.pedido.depois} />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Semáforo do Reajustar</span>
              {tons.map((s) => {
                const ui = SEMAFORO_UI[s];
                return <StatusPill key={s} tone={ui.tone} title={ui.label}><ui.Icon className="size-3.5" aria-hidden />{ui.label}</StatusPill>;
              })}
            </div>
            {temSemDado && (
              <p className="text-sm text-muted-foreground">Sem piso da planilha: o semáforo não tem como medir. A margem do pedido é positiva e decide.</p>
            )}
            <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm">{resp.pedido.aviso_cupom}</p>
          </>
        )}

        {erroDecisao && (
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm" role="alert">
            <p className="font-medium text-danger">{erroDecisao.message}</p>
            {erroDecisao.itens?.map((r) => <p key={r.ml_item_id}>{r.ml_item_id}: {r.motivo}</p>)}
          </div>
        )}

        {resp && (
          <div className="flex flex-col gap-1 text-sm">
            <label htmlFor="pedido-motivo">Motivo da recusa (opcional)</label>
            <Textarea id="pedido-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} disabled={ocupado} />
          </div>
        )}
      </div>

      <SheetFooter>
        {resp && temVermelho && (
          <label htmlFor="pedido-conf-vermelho" className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm">
            <Checkbox id="pedido-conf-vermelho" checked={confVermelho} onCheckedChange={(v) => setConfVermelho(v === true)} disabled={ocupado} />
            Assumo o prejuízo no item 🔴
          </label>
        )}
        {resp && temSemDado && (
          <label htmlFor="pedido-conf-sem-dado" className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
            <Checkbox id="pedido-conf-sem-dado" checked={confSemDado} onCheckedChange={(v) => setConfSemDado(v === true)} disabled={ocupado} />
            Assumo os itens ⚪ sem cálculo incluídos
          </label>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onFechar} disabled={ocupado}>Voltar</Button>
          {resp && <Button variant="outline" onClick={recusarPedido} disabled={ocupado}>Recusar</Button>}
          {resp && <Button onClick={aprovarPedido} disabled={!podeAprovar}>Aprovar</Button>}
        </div>
      </SheetFooter>
    </>
  );
}

export function BotaoPedidosAgentes({ onAprovado }: { onAprovado: (operacaoId: string) => void }) {
  const { isAdmin } = useProfile();
  const emSuporte = useSupportStore((s) => !!s.context);
  const { data: modulos } = useModulosHabilitados();
  // A edge recusa suporte (mesmo `full`): a entrada nem aparece. Sem o módulo `agentes` não há pedido: nem chama a edge.
  const pode = isAdmin && !emSuporte && !!modulos?.includes('agentes');
  const { data } = usePedidosAgente(pode);
  const preview = usePreviewPedido();
  const [aberto, setAberto] = useState(false);
  const [atual, setAtual] = useState<{ linha: PedidoAgenteLinha; resp: RespostaPreviewPedido | null; erro: Error | null } | null>(null);

  const pendentes = (data ?? []).filter((p) => p.estado === 'pendente');
  const decididos = (data ?? []).filter((p) => p.estado !== 'pendente');
  // O botão depende dos pendentes; o Sheet não: pedido fechado pelo servidor (409) some da lista mas o motivo fica na tela.
  if (!pode || (!pendentes.length && !aberto && !atual)) return null;

  async function abrir(linha: PedidoAgenteLinha) {
    setAtual({ linha, resp: null, erro: null });
    try {
      setAtual({ linha, resp: await preview.mutateAsync(linha.id), erro: null });
    } catch (e) {
      const erro = e instanceof Error ? e : new Error('Não foi possível abrir o pedido.');
      toast.error(erro.message);
      setAtual({ linha, resp: null, erro });
    }
  }
  const fechar = () => { setAtual(null); setAberto(false); };

  return (
    <>
      {pendentes.length > 0 && (
        <Button variant="outline" size="sm" className="pedidos-agente-pulsando" onClick={() => setAberto(true)}>
          <Bot className="mr-1.5 h-4 w-4" />
          Pedidos de agentes ({pendentes.length})
        </Button>
      )}
      <Sheet open={aberto} onOpenChange={(o) => { if (!o) fechar(); }}>
        <SheetContent className="flex w-full flex-col sm:max-w-xl">
          <SheetHeader>
            <SheetTitle className="pr-8">Pedidos de agentes</SheetTitle>
            <SheetDescription>Mudança de preço pedida por um agente. Nada vai ao Mercado Livre sem a sua aprovação.</SheetDescription>
          </SheetHeader>
          {atual ? (
            <DetalhePedido
              key={atual.linha.id} linha={atual.linha} resp={atual.resp} carregando={preview.isPending && !atual.resp && !atual.erro}
              erro={atual.erro} onFechar={() => setAtual(null)} onAprovado={(id) => { fechar(); onAprovado(id); }}
            />
          ) : (
            <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4">
              <ul className="flex flex-col divide-y divide-border rounded-lg border" aria-label="Pedidos pendentes">
                {pendentes.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <p className="font-medium">{p.ml_item_id} · {fmtBRL(p.preco_pedido)}</p>
                      <p className="text-xs text-muted-foreground">{p.conexao_nome ?? 'Agente'} · {quando(p.criado_em)} · vence {quando(p.expira_em)}</p>
                    </div>
                    <Button size="sm" onClick={() => void abrir(p)}>Abrir</Button>
                  </li>
                ))}
              </ul>
              {decididos.length > 0 && (
                <section aria-label="Decididos">
                  <h3 className="text-sm font-medium">Últimos 7 dias</h3>
                  <ul className="mt-1 flex flex-col gap-1 text-sm text-muted-foreground">
                    {decididos.map((p) => (
                      <li key={p.id}>{p.ml_item_id} · {fmtBRL(p.preco_pedido)} · {ESTADO[p.estado] ?? p.estado}{p.motivo ? `: ${p.motivo}` : ''}</li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
