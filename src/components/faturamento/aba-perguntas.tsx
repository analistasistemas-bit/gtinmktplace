import { useState } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Check, Sparkles, Send, MessageCircleQuestion, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { QK } from '@/lib/queries';
import {
  fetchPerguntasPagina, buscarPerguntas, pergCasaStatus, responderPergunta, dispensarPerguntas, sugerirResposta,
  agruparPerguntas, type GrupoPerguntas, type FiltroStatusPergunta,
} from '@/lib/perguntas';
import { fmtDataCurta, URL_PERGUNTAS_ML } from '@/lib/ml-status';
import { nomeCurtoComprador } from '@/lib/pedidos-faturamento';
import { formatarNomeProduto } from '@/lib/texto';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { StatusPill } from '@/components/ui/status-pill';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Pagination } from '@/components/ui/pagination';
import { BotaoExportar } from '@/components/export/botao-exportar';
import { buildPerguntasReport } from '@/lib/export/adapters';
import { toast } from 'sonner';
import { CarregandoMarca } from '@/components/ui/carregando-marca';

function CardPergunta({ grupo }: { grupo: GrupoPerguntas }) {
  const qc = useQueryClient();
  const p = grupo.principal;
  const repetidas = grupo.perguntas.length;
  // Perguntas ≠ anúncios: o mesmo comprador chega a perguntar duas vezes no mesmo item.
  const anuncios = [...new Map(grupo.perguntas.map((q) => [q.item_id ?? q.id, q])).values()];
  const respondida = p.status !== 'UNANSWERED';
  const dispensada = !respondida && !!p.dispensada_em;
  // O ML recusa resposta em anúncio não ativo (400 not_active_item). Só avisa: o status vem do
  // coletor de tráfego e pode estar defasado logo após reativar, então não bloqueia o envio.
  const inativas = respondida ? [] : grupo.perguntas.filter((q) => q.anuncio_status && q.anuncio_status !== 'active');
  const inativo = inativas.length > 0;
  // Grupo misto: dispensa só as de anúncio inativo; as outras ainda podem ser respondidas.
  const aDispensar = inativo ? inativas : grupo.perguntas;
  const rotuloInativo = grupo.perguntas.some((q) => q.anuncio_status === 'paused') ? 'Anúncio pausado'
    : grupo.perguntas.some((q) => q.anuncio_status === 'closed') ? 'Anúncio finalizado' : 'Anúncio inativo';
  const [texto, setTexto] = useState('');
  const [sugerindo, setSugerindo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [dispensando, setDispensando] = useState(false);

  async function sugerir() {
    setSugerindo(true);
    try {
      const r = await sugerirResposta(p.texto, p.item_titulo, anuncios.map((a) => a.item_id));
      setTexto(r.sugestao);
    } catch (e) {
      toast.error(`Falha ao sugerir: ${(e as Error).message}`);
    } finally { setSugerindo(false); }
  }

  // Uma resposta para o grupo inteiro: cada anúncio tem sua pergunta no ML e precisa da sua
  // chamada. Falha parcial não é silenciada — o operador precisa saber quais sobraram.
  async function responder() {
    const t = texto.trim();
    if (!t) return;
    setEnviando(true);
    try {
      const falhas: string[] = [];
      for (const q of grupo.perguntas) {
        try { await responderPergunta(q.question_id, t); }
        catch (e) { falhas.push((e as Error).message); }
      }
      const enviadas = repetidas - falhas.length;
      if (falhas.length === 0) toast.success(repetidas > 1 ? `Resposta enviada às ${repetidas} perguntas.` : 'Resposta enviada.');
      else if (enviadas > 0) toast.warning(`${enviadas} de ${repetidas} respondidas. Falha: ${falhas[0]}`);
      else toast.error(`Falha ao responder: ${falhas[0]}`);
      await qc.invalidateQueries({ queryKey: ['perguntas'] });
      await qc.invalidateQueries({ queryKey: ['perguntasNaoRespondidas'] });
    } catch (e) {
      toast.error(`Falha ao responder: ${(e as Error).message}`);
    } finally { setEnviando(false); }
  }

  async function dispensar() {
    setDispensando(true);
    try {
      const n = await dispensarPerguntas(aDispensar.map((q) => q.question_id));
      if (n === 0) toast.info('Nenhuma pergunta para dispensar.');
      else toast.success(n > 1 ? `${n} perguntas dispensadas.` : 'Pergunta dispensada.');
      await qc.invalidateQueries({ queryKey: ['perguntas'] });
      await qc.invalidateQueries({ queryKey: ['perguntasNaoRespondidas'] });
    } catch (e) {
      toast.error(`Falha ao dispensar: ${(e as Error).message}`);
    } finally { setDispensando(false); }
  }

  return (
    <div className={cn('rounded-lg border bg-card p-4', !respondida && !dispensada && 'border-warning/40')}>
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="truncate">
              {repetidas > 1
                ? `${repetidas} perguntas · ${anuncios.length} ${anuncios.length > 1 ? 'anúncios' : 'anúncio'}`
                : formatarNomeProduto(p.item_titulo) || p.item_id || '—'}
            </span>
            <a href={URL_PERGUNTAS_ML} target="_blank" rel="noreferrer" aria-label="Abrir perguntas no Mercado Livre" className="text-info hover:underline"><ExternalLink className="h-3 w-3" /></a>
            <span title={p.comprador_nome ?? p.comprador_nick ?? undefined}>
              · {nomeCurtoComprador(p.comprador_nome) ?? (p.comprador_nick?.trim() || 'Comprador')}
            </span>
            <span>· {fmtDataCurta(p.criada_em)}</span>
          </div>
          <p className="text-sm font-medium">{p.texto}</p>
          {repetidas > 1 && (
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {anuncios.map((q) => (
                <li key={q.id} className="truncate">· {formatarNomeProduto(q.item_titulo) || q.item_id || '—'}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          {inativo && <StatusPill tone="danger">{rotuloInativo}</StatusPill>}
          <StatusPill tone={respondida ? 'success' : dispensada ? 'neutral' : 'warning'}>
            {respondida ? 'Respondida' : dispensada ? 'Dispensada' : 'Pendente'}
          </StatusPill>
        </div>
      </div>
      {inativo && (
        <p className="mb-2 text-xs text-muted-foreground">
          O Mercado Livre só aceita a resposta com o anúncio ativo: reative o anúncio no Mercado Livre para responder{dispensada ? '.' : ' ou dispense a pergunta.'}
        </p>
      )}

      {respondida ? (
        <div className="rounded-md bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Sua resposta:</span> {p.resposta ?? '—'}
        </div>
      ) : (
        <div className="space-y-2">
          <Textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escreva a resposta ou use a sugestão da IA…"
            rows={3}
            maxLength={2000}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={sugerir} disabled={sugerindo}>
              <Sparkles className={cn('mr-1.5 h-4 w-4', sugerindo && 'animate-pulse')} />
              {sugerindo ? 'Gerando…' : 'Sugerir resposta (IA)'}
            </Button>
            <div className="flex items-center gap-2">
              {!dispensada && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={dispensar}
                  disabled={dispensando || enviando}
                  title="Tira a pergunta de Pendentes sem responder; ela continua em Todas."
                >
                  <Check className="mr-1.5 h-4 w-4" />
                  {dispensando ? 'Dispensando…' : aDispensar.length < repetidas ? `Dispensar ${aDispensar.length} de ${repetidas}`
                    : repetidas > 1 ? `Dispensar as ${repetidas}` : 'Dispensar'}
                </Button>
              )}
              <Button size="sm" onClick={responder} disabled={enviando || dispensando || !texto.trim()}>
                <Send className="mr-1.5 h-4 w-4" />
                {enviando ? 'Enviando…' : repetidas > 1 ? `Responder as ${repetidas}` : 'Responder'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const ABAS_STATUS: { valor: FiltroStatusPergunta; rotulo: string }[] = [
  { valor: 'pendentes', rotulo: 'Pendentes' },
  { valor: 'respondidas', rotulo: 'Respondidas' },
  { valor: 'todas', rotulo: 'Todas' },
];

export function AbaPerguntas() {
  const [pagina, setPagina] = useState(1);
  const [tamanho, setTamanho] = useState(20);
  const [statusFiltro, setStatusFiltro] = useState<FiltroStatusPergunta>('pendentes');

  const { data, isFetching, isError } = useQuery({
    queryKey: QK.perguntasPagina(pagina, tamanho, { status: statusFiltro }),
    queryFn: () => fetchPerguntasPagina(pagina, tamanho, { status: statusFiltro }),
    staleTime: 60_000,
    // Pergunta respondida direto no ML chega por webhook em segundos; sem polling a tela aberta
    // continuaria mostrando "Pendente" até o operador trocar de aba. Só roda com a aba em foco.
    refetchInterval: 60_000,
    // Mantém a página anterior enquanto a próxima carrega: sem isso a lista pisca em branco a
    // cada troca de aba/página.
    placeholderData: keepPreviousData,
  });

  const itens = data?.itens ?? [];
  const total = data?.total ?? 0;
  const totalPaginas = Math.max(1, Math.ceil(total / tamanho));
  // A última pendente da página some (respondida aqui ou detectada pelo polling) e a página
  // deixa de existir: sem isto a busca fica presa num range vazio e a tela mostra "nenhuma
  // pergunta" com a fila cheia. Clamp durante o render (não em efeito) — React reexecuta antes
  // de pintar, então a query já refaz para a última página válida sem piscar o estado vazio.
  if (data && pagina > totalPaginas) setPagina(totalPaginas);

  const inicio = total === 0 ? 0 : (pagina - 1) * tamanho + 1;
  // Deriva do total, não de itens.length: evita "41–20 de 40" durante o instante em que a
  // página acabou de ser clampada e a busca da nova página ainda está em voo.
  const fim = total === 0 ? 0 : Math.min(pagina * tamanho, total);

  function mudarAba(v: string) {
    setStatusFiltro(v as FiltroStatusPergunta);
    setPagina(1);
  }

  // Exportar sempre lê a lista inteira, filtrada pela aba ativa — não só a página visível
  // (a tela mostra 20 por vez, o relatório é "os dados desta aba", não "esta tela").
  async function montarReport() {
    const todas = await buscarPerguntas();
    return buildPerguntasReport(todas.filter((p) => pergCasaStatus(p, statusFiltro)));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={statusFiltro} onValueChange={mudarAba}>
          <TabsList>
            {ABAS_STATUS.map((a) => (
              <TabsTrigger key={a.valor} value={a.valor}>{a.rotulo}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {total > 0 && <BotaoExportar montarReport={montarReport} />}
      </div>

      {isFetching && itens.length === 0 ? (
        <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Lendo as perguntas…" />
      ) : isError ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border bg-card px-4 py-16 text-center text-sm text-muted-foreground">
          <MessageCircleQuestion className="h-6 w-6" />
          Não foi possível carregar as perguntas.
        </div>
      ) : itens.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border bg-card px-4 py-16 text-center text-sm text-muted-foreground">
          <MessageCircleQuestion className="h-6 w-6" />
          {statusFiltro === 'todas'
            ? 'Nenhuma pergunta. Use "Sincronizar" na aba Vendas para importar do Mercado Livre.'
            : statusFiltro === 'pendentes' ? 'Nenhuma pergunta pendente.' : 'Nenhuma pergunta respondida.'}
        </div>
      ) : (
        <div className="space-y-3">
          {agruparPerguntas(itens).map((g) => <CardPergunta key={g.chave} grupo={g} />)}
        </div>
      )}

      {total > 0 && (
        <Pagination
          paginaAtual={pagina}
          totalPaginas={totalPaginas}
          inicio={inicio}
          fim={fim}
          total={total}
          tamanho={tamanho}
          onIrPara={setPagina}
          onTamanho={(n) => { setTamanho(n); setPagina(1); }}
          rotuloItem="pergunta"
        />
      )}
    </div>
  );
}
