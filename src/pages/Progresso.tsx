import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useLote } from '@/hooks/useLotes';
import { useFamilias, useFamiliasResumo } from '@/hooks/useFamilias';
import { useLoteRealtime } from '@/hooks/useLoteRealtime';
import { useStatusFamilias } from '@/hooks/useStatusFamilias';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { JornadaLote } from '@/components/jornada-lote';
import { ProgressoPublicacao } from '@/components/progresso-publicacao';
import { AvisoDescartes } from '@/components/lotes/aviso-descartes';
import { ResumoConfirmacaoMl } from '@/components/lotes/resumo-confirmacao-ml';
import { resultadoPublicacao } from '@/lib/jornada';
import { totalAnomalias } from '@/lib/tipos-dominio';
import { familiasElegiveisEstoqueRapido, deveExibirGateEstoqueRapido } from '@/lib/estoque-rapido';
import { publicarFamilias, familiasEnviadas } from '@/lib/publicar';
import { QK } from '@/lib/queries';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { PreviewReajuste } from '@/components/operacoes/preview-reajuste';
import { precoPendenteNoMl } from '@/lib/cores-novas';
import type { PedidoPreviewReajuste } from '@/hooks/useOperacoes';
import type { Familia } from '@/lib/tipos-dominio';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function Progresso() {
  const { loteId } = useParams<{ loteId: string }>();
  const nav = useNavigate();
  useLoteRealtime(loteId);

  // Lote também polla em trânsito (leve): se o evento de fim se perder, o trânsito acaba pela leitura e
  // dispara a recarga final da completa (que não recarrega durante o trânsito).
  const { data: lote } = useLote(loteId, {
    refetchInterval: (q) => (q.state.data?.status === 'processando' || q.state.data?.status === 'importando' ? 4000 : false),
  });
  const { data: familias = [] } = useFamiliasResumo(loteId);
  // Famílias completas (com variações), só pra calcular elegibilidade do atalho de
  // 1-clique (ADR-0089) — o useFamiliasResumo acima não carrega variacoes. `useFamilias`
  // é bem mais pesada (select * + variacoes(*) + 3 sub-queries, ver fetchFamilias em queries.ts).
  const { data: familiasCompletas = [], isSuccess: familiasCompletasCarregadas } = useFamilias(loteId);
  const elegiveis = useMemo(
    () => familiasElegiveisEstoqueRapido(familiasCompletas),
    [familiasCompletas],
  );
  const [confirmando, setConfirmando] = useState(false);
  // Preço editado na Revisão que o ML não recebeu (cores novas e somente estoque preservam o preço, ADR-0129):
  // o botão abre o preview do Alterar preço já preenchido. A completa só carrega com o trânsito encerrado.
  const completaPorId = useMemo(() => new Map<string, Familia>(familiasCompletas.map((f) => [f.id, f])), [familiasCompletas]);
  const [reajuste, setReajuste] = useState<{ pedido: PedidoPreviewReajuste; codigoPai: string; familiaId: string } | null>(null);
  // ponytail: reajuste criado some o aviso aqui; o preço confirmado só chega ao recarregar a página.
  const [aplicados, setAplicados] = useState<Set<string>>(new Set());
  // Polling leve (só o status das famílias), fallback do realtime: lote em trânsito (o realtime tem
  // corrida se process-familia terminar antes da subscription estabilizar), família na IA ou na fila, ou
  // durante o clique de "Atualizar estoque" — o contador anda pelo banco mesmo se a resposta do clique
  // falhar com tudo já enfileirado (17/12/2026, tela parada em "Atualizando…"). O resumo (lista) recarrega
  // no máx. a cada 20 s; a completa só serve com o trânsito encerrado (gate e redirect) e recarrega só
  // uma vez no fim (ADR-0227). Barra e contagem vêm do status vivo.
  const loteEmTransito = lote?.status === 'processando' || lote?.status === 'importando';
  const { data: statusEnvio = [] } = useStatusFamilias(loteId, {
    emTransito: (s) => confirmando || loteEmTransito
      || s.some((f) => f.status === 'pendente' || f.status === 'processando' || f.status === 'publicando'),
    intervaloMs: 3000,
    idadeMinMs: 20_000,
    pesadas: [QK.familiasResumo(loteId ?? '')],
    soNoFim: [QK.familias(loteId ?? '')],
  });
  const qc = useQueryClient();

  useEffect(() => {
    if (lote?.status !== 'revisao' && lote?.status !== 'processando') return;
    if (!familiasCompletasCarregadas) return; // espera carregar antes de decidir
    // Status e elegíveis da MESMA carga (a completa): o resumo pode chegar antes dela no fim do
    // trânsito, e decidir com elegíveis velhos mandaria para a Revisão um lote com atalho de estoque.
    const prontas = familiasCompletas.filter((f) => f.status === 'pronto').length;
    if (prontas > 0 && prontas === familiasCompletas.length && elegiveis.length === 0) {
      nav(`/revisao/${loteId}`);
    }
  }, [lote, familiasCompletas, elegiveis, familiasCompletasCarregadas, loteId, nav]);

  if (!lote) {
    return (
      <div className="p-4 sm:p-6"><CarregandoMarca rotulo="Carregando" mensagem="Lendo o progresso do lote…" /></div>
    );
  }

  const total = lote.totalFamilias;
  const prontas = statusEnvio.filter(
    (f) => f.status === 'pronto' || f.status === 'publicado'
  ).length;
  const erradas = statusEnvio.filter((f) => f.status === 'erro').length;
  const pct = total > 0 ? Math.round((prontas / total) * 100) : 0;

  // Status vivo (polling leve), não o resumo: com envio na fila o gate some na hora.
  const mostrarGateEstoqueRapido = deveExibirGateEstoqueRapido({
    loteStatus: lote.status,
    familias: statusEnvio,
    elegiveis,
  });

  async function confirmarEstoqueRapido() {
    if (!loteId) return;
    setConfirmando(true);
    try {
      const resultado = await publicarFamilias(
        elegiveis.map((f) => f.id),
        'gold_special',
        ['mercado_livre'],
        { somenteEstoqueGlobal: true },
      );
      qc.invalidateQueries({ queryKey: QK.familias(loteId) });
      qc.invalidateQueries({ queryKey: QK.lote(loteId) });
      qc.invalidateQueries({ queryKey: QK.statusFamilias(loteId) });
      toast.success(`${familiasEnviadas(elegiveis.length, resultado)} família(s) enfileirada(s) para atualização de estoque`, {
        description: 'Acompanhe o andamento no relatório.',
      });
      nav(`/relatorio/${loteId}`);
    } catch (e) {
      // Antes de desligar o `confirmando`: se a falha veio com tudo já enfileirado, a leitura vê
      // 'publicando' e o polling do contador segue sozinho.
      await qc.invalidateQueries({ queryKey: QK.statusFamilias(loteId) });
      toast.error('Falha ao enfileirar a atualização de estoque', {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setConfirmando(false);
    }
  }

  const anomalias = lote.anomalias;
  const temAnomalias = totalAnomalias(anomalias) > 0;

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={`Processando lote #${lote.numero}`}
        subtitle={`Status: ${lote.status} · ${prontas} de ${total} prontas${erradas > 0 ? ` · ${erradas} com erro` : ''}`}
        actions={
          // Saída manual para a Revisão. Um lote com família travada em 'pendente' (job de
          // IA perdido) fica em 'processando' para sempre: o auto-redirect da linha 51 só
          // dispara com TODAS prontas, e o botão do atalho de estoque só aparece quando há
          // elegíveis. Sem isto o operador fica preso nesta tela com famílias publicáveis.
          prontas > 0
            ? <Button variant="outline" onClick={() => nav(`/revisao/${loteId}`)}>Ir para a Revisão</Button>
            : undefined
        }
      />
      <div className="mb-6">
        <JornadaLote status={lote.status} resultado={resultadoPublicacao(statusEnvio)} />
      </div>
      {mostrarGateEstoqueRapido && (
        <div className="mb-4 space-y-3 rounded-lg border border-info/30 bg-info/5 px-4 py-3">
          <p className="text-sm font-medium">
            {elegiveis.length} família(s) prontas para atualizar estoque no Mercado
            Livre — sem alterar preço, foto ou criar cor nova.
          </p>
          <div className="flex gap-2">
            <Button onClick={confirmarEstoqueRapido} disabled={confirmando}>
              {confirmando ? 'Atualizando…' : `Atualizar estoque (${elegiveis.length})`}
            </Button>
            <Button variant="outline" onClick={() => nav(`/revisao/${loteId}`)} disabled={confirmando}>
              Revisar manualmente
            </Button>
          </div>
        </div>
      )}
      {temAnomalias && <AvisoDescartes anomalias={anomalias} />}
      {loteId && <ResumoConfirmacaoMl loteId={loteId} />}
      <ProgressoPublicacao familias={statusEnvio} />
      <Progress value={pct} className="h-2" />
      <ul className="mt-6 space-y-1 text-sm">
        {familias.map((f) => (
          <li key={f.id} className="border-b py-1">
            <div className="flex justify-between">
              {/* Lote manual (cores novas) termina aqui, não na Revisão: o atalho do anúncio também. */}
              {f.status === 'publicado' && f.mlPermalink ? (
                <a href={f.mlPermalink} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline"
                  aria-label={`Abrir anúncio ${f.codigoPai} no Mercado Livre`}>
                  {f.codigoPai} — {f.titulo} ↗
                </a>
              ) : (
                <span>
                  {f.codigoPai} — {f.titulo}
                </span>
              )}
              <span className="text-xs text-muted-foreground">{f.status}</span>
            </div>
            {f.status === 'erro' && f.erroMensagem && (
              <p className="mt-0.5 text-xs text-destructive">{f.erroMensagem}</p>
            )}
            {(() => {
              const completa = completaPorId.get(f.id);
              const pendente = completa && !aplicados.has(f.id) ? precoPendenteNoMl(completa) : null;
              if (!pendente) return null;
              return (
                <div className="mt-1 flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs">
                  <span>Preço da Revisão {brl(pendente.alvo)} ainda não foi ao Mercado Livre (lá está {brl(pendente.noMl)}).</span>
                  <Button size="sm" variant="outline" className="h-7"
                    onClick={() => setReajuste({
                      pedido: { familias: [f.id], ml_item_ids: [], ajuste: { tipo: 'definir', sentido: '+', valor: pendente.alvo } },
                      codigoPai: f.codigoPai, familiaId: f.id,
                    })}>
                    Aplicar {brl(pendente.alvo)} em todas as cores
                  </Button>
                </div>
              );
            })()}
          </li>
        ))}
      </ul>
      {reajuste && (
        <PreviewReajuste
          pedido={reajuste.pedido}
          familiaPorPai={{ [reajuste.codigoPai]: reajuste.familiaId }}
          onFechar={() => setReajuste(null)}
          onCriada={() => {
            setAplicados((s) => new Set(s).add(reajuste.familiaId));
            setReajuste(null);
            toast.success('Alteração de preço iniciada', { action: { label: 'Ver em Operações', onClick: () => nav('/publicados?aba=operacoes') } });
          }}
        />
      )}
    </div>
  );
}
