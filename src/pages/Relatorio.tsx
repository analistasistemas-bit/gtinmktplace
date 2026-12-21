import { useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useLote } from '@/hooks/useLotes';
import { useFamilias, useFamiliasResumo } from '@/hooks/useFamilias';
import { useLoteRealtime } from '@/hooks/useLoteRealtime';
import { useStatusFamilias } from '@/hooks/useStatusFamilias';
import { QK } from '@/lib/queries';
import { calcularZerados } from '@/lib/estoque-rapido';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { JornadaLote } from '@/components/jornada-lote';
import { ProgressoPublicacao } from '@/components/progresso-publicacao';
import { AvisoPrecoPendente } from '@/components/lotes/aviso-preco-pendente';
import { ResumoConfirmacaoMl } from '@/components/lotes/resumo-confirmacao-ml';
import { resultadoPublicacao } from '@/lib/jornada';
import { CarregandoMarca } from '@/components/ui/carregando-marca';

export default function Relatorio() {
  const { loteId } = useParams<{ loteId: string }>();
  const nav = useNavigate();
  useLoteRealtime(loteId);

  // Lote polla em 'publicando' (leve): se o evento de fim se perder, o trânsito acaba pela leitura.
  const { data: lote } = useLote(loteId, {
    refetchInterval: (q) => (q.state.data?.status === 'publicando' ? 4000 : false),
  });
  const { data: familias = [] } = useFamiliasResumo(loteId);
  // Famílias completas (com variações + estoqueAnterior), só pra calcular o relatório
  // de zerados (ADR-0089) — o useFamiliasResumo acima não carrega variacoes.
  const { data: familiasCompletas = [] } = useFamilias(loteId);
  const completaPorId = useMemo(() => new Map(familiasCompletas.map((f) => [f.id, f])), [familiasCompletas]);
  const zerados = useMemo(() => calcularZerados(familiasCompletas), [familiasCompletas]);

  // Poll (leve, só o status) enquanto houver família não-terminal. Guiar pelo status das famílias
  // (não pelo do lote) evita a tela congelar em "publicando": o lote vira "concluido" ~0,8s antes
  // da última família, e se o evento se perde o polling já teria parado. Aqui o próprio polling
  // captura a transição final e só então para. A lista (resumo) recarrega no máx. a cada 15 s; os zerados
  // (completa) só fazem sentido no fim e recarregam só então, uma vez (ADR-0227). Contador, cartões e
  // stepper usam o status vivo.
  const { data: statusFamilias = [] } = useStatusFamilias(loteId, {
    emTransito: (s) => lote?.status === 'publicando'
      || s.some((f) => f.status === 'pendente' || f.status === 'processando' || f.status === 'publicando'),
    intervaloMs: 2500,
    idadeMinMs: 15_000,
    pesadas: [QK.familiasResumo(loteId ?? '')],
    soNoFim: [QK.familias(loteId ?? '')],
  });

  const publicadas = statusFamilias.filter((f) => f.status === 'publicado').length;
  const emPublicacao = statusFamilias.filter((f) => f.status === 'publicando').length;
  const comErro = statusFamilias.filter((f) => f.status === 'erro').length;

  if (!lote) return <div className="p-4 sm:p-6"><CarregandoMarca rotulo="Carregando" mensagem="Lendo o relatório do lote…" /></div>;


  return (
    <div className="p-4 sm:p-6">
      <Breadcrumbs items={[{ label: 'Dashboard', to: '/' }, { label: `Lote #${lote.numero}` }]} />
      <PageHeader title={`Relatório · Lote #${lote.numero}`} />
      {loteId && <ResumoConfirmacaoMl loteId={loteId} />}
      <div className="mb-6">
        {/* Contadores das famílias (não os do lote): é a mesma fonte dos cartões logo abaixo,
            então o stepper nunca diz "Publicado" ao lado de "0 publicada(s) · 1 com erro". */}
        <JornadaLote status={lote.status} resultado={resultadoPublicacao(statusFamilias)} />
      </div>
      {(zerados.variacoes.length > 0 || zerados.familias.length > 0) && (
        <div className="mb-6 space-y-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
          <p className="flex items-center gap-2 font-medium text-warning">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Estoque zerado nesta atualização
          </p>
          {zerados.variacoes.length > 0 && (
            <div>
              <p className="text-muted-foreground">
                {zerados.variacoes.length} variação(ões) zeraram:
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {zerados.variacoes.map((v) => (
                  <li key={`${v.familiaId}-${v.codigo}`}>
                    {v.codigoPai} — {v.titulo} · {v.cor} ({v.codigo})
                  </li>
                ))}
              </ul>
            </div>
          )}
          {zerados.familias.length > 0 && (
            <div>
              <p className="text-muted-foreground">
                {zerados.familias.length} anúncio(s) sem nada vendável (todas as variações zeradas):
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {zerados.familias.map((f) => (
                  <li key={f.familiaId}>{f.codigoPai} — {f.titulo}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <ProgressoPublicacao familias={statusFamilias} loteStatus={lote.status} />
      <div className="mb-6 grid grid-cols-3 gap-3 text-sm">
        <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span><span className="font-semibold tabular-nums">{publicadas}</span> publicada(s)</span>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-info/30 bg-info/10 px-3 py-2 text-info">
          <Loader2 className="h-4 w-4 shrink-0" />
          <span><span className="font-semibold tabular-nums">{emPublicacao}</span> publicando</span>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive">
          <XCircle className="h-4 w-4 shrink-0" />
          <span><span className="font-semibold tabular-nums">{comErro}</span> com erro</span>
        </div>
      </div>
      <ul className="space-y-1 text-sm">
        {familias.map((f) => (
          <li key={f.id} className="border-b py-2">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate">{f.codigoPai} — {f.titulo}</span>
              <span className="flex items-center gap-2 text-xs">
                {f.status === 'publicado' && (
                  f.anuncios.length > 1 ? (
                    // Split (ADR-0048): produto em N anúncios → um link por partição.
                    f.anuncios.map((a, i) => a.permalink && (
                      <a key={a.particao} href={a.permalink} target="_blank" rel="noreferrer"
                         title={a.titulo ?? ''} className="text-primary underline">ver anúncio {i + 1} ↗</a>
                    ))
                  ) : f.mlPermalink ? (
                    <a href={f.mlPermalink} target="_blank" rel="noreferrer" className="text-primary underline">ver anúncio ↗</a>
                  ) : null
                )}
                {/* ADR-0200: publicada com aviso (SKU de kit com variação mantido no anúncio). */}
                {f.status === 'publicado' && f.erroMensagem && (
                  <span className="max-w-md break-words text-warning">{f.erroMensagem}</span>
                )}
                {f.status === 'publicando' && (
                  <span className="flex items-center gap-1.5 text-info">
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" />publicando…
                  </span>
                )}
                {f.status === 'erro' && (
                  <>
                    <span className="max-w-md break-words text-destructive">{f.erroMensagem ?? 'erro'}</span>
                    <Button size="sm" variant="outline" onClick={() => nav(`/revisao/${loteId}`)}>Editar e tentar de novo</Button>
                  </>
                )}
                {f.status === 'pronto' && (
                  <span className="text-muted-foreground">não publicada (não selecionada)</span>
                )}
                {(f.status === 'pendente' || f.status === 'processando') && (
                  <span className="text-muted-foreground">processando…</span>
                )}
              </span>
            </div>
            <AvisoPrecoPendente familia={completaPorId.get(f.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
