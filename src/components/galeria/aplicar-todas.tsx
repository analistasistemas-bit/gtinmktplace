// ADR-0201, emenda (p): "Aplicar todas". Prepara cor a cor em sequência (cada preparo lê o ML e nunca escreve nele), mostra
// uma prévia única e envia um pedido só com as prévias exibidas; daí em diante quem trabalha é o servidor. Sempre Substituir.
// O pai monta o diálogo a cada abertura.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { confirmarLote, mensagemErro, prepararAplicacao, rotuloCor, type AplicacaoPreparada, type Res } from '@/lib/galeria/api';
import { fraseDaFalha, fraseDoCodigo, mlbsRepetidos, previaUtilizavel, TETO_MLB } from '@/lib/galeria/aplicacao';
import { carregarImagem } from '@/lib/galeria/carregar-imagem';
import { Comparacao } from './passo-aplicar';

/** `prep` = entra no envio; `erro` = fora, com o motivo; nenhum dos dois = não coube no teto desta rodada. */
interface Linha { cor: string; prep?: AplicacaoPreparada; erro?: string; repetir?: boolean }
type Fase = 'preparando' | 'previa' | 'enviando' | 'sem_resposta';

/** Status que a edge devolve e contam como aplicação em curso ou feita; os demais já terminaram mal (a lista mostra o motivo). */
const INICIADA = new Set(['em_andamento', 'aplicada']);
/** Terminaram mal e o servidor está voltando as fotos que já tinha trocado. */
const DESFAZENDO = new Set(['abortando', 'revertendo']);
const SEM_PREVIA = 'Não foi possível carregar a prévia desta cor.';
const semPrevia = (cor: string): Linha => ({ cor, erro: SEM_PREVIA, repetir: true });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const totalMlbs = (linhas: Linha[]) => linhas.reduce((n, l) => n + (l.prep?.itens.length ?? 0), 0);

/** Resposta do preparo → linha da prévia. A cor só vale com as fotos novas e as que saem carregadas no navegador. */
async function avaliar(cor: string, r: Res<AplicacaoPreparada>): Promise<Linha> {
  if (!r.ok) return { cor, erro: fraseDaFalha(r), repetir: true };
  const d = r.dados;
  if (d.itens.length > TETO_MLB) {
    return { cor, erro: `Esta cor tem ${d.itens.length} anúncios e o lote aceita até ${TETO_MLB}. Aplique pelo botão Ver e aplicar.` };
  }
  if (!previaUtilizavel(d)) return semPrevia(cor);
  // Foto que sai sem url não bloqueia: o ML pode não devolvê-la, e tentar de novo não resolveria.
  const urls = new Set(d.previa!.flatMap((p) => [...p.depois.filter((f) => f.nova), ...p.antes.filter((f) => f.sai)]).flatMap((f) => f.url ?? []));
  const carregadas = await Promise.all([...urls].map((u) => carregarImagem(u)));
  return carregadas.every(Boolean) ? { cor, prep: d } : semPrevia(cor);
}
/** Teto da rodada: a cor que não cabe com as outras fica para a próxima. */
const encaixar = (outras: Linha[], l: Linha): Linha => (totalMlbs(outras) + totalMlbs([l]) > TETO_MLB ? { cor: l.cor } : l);

export function AplicarTodas({ mlItemId, cores, nomes, aoFechar, aoEnviar, aoFamiliaMudou }: {
  mlItemId: string;
  /** Cores com imagem para aplicar, na ordem da lista. */
  cores: string[];
  nomes: Record<number, string>;
  aoFechar: () => void;
  /** O servidor respondeu: quantas cores estão andando ou aplicadas e a frase de cada uma não enviada. */
  aoEnviar: (r: { enviadas: number; desfazendo: number; falharam: number; naoEnviadas: Record<string, string> }) => void;
  aoFamiliaMudou: (mensagem: string) => void;
}) {
  const [fase, setFase] = useState<Fase>('preparando');
  const [linhas, setLinhas] = useState<Linha[]>([]);
  // Mesma lista para a tela, o teto e o envio: o laço lê daqui o que uma miniatura quebrada já tirou.
  const atuais = useRef<Linha[]>([]);
  const mudar = useCallback((f: (ls: Linha[]) => Linha[]) => { atuais.current = f(atuais.current); setLinhas(atuais.current); }, []);
  const secoes = useRef<HTMLDivElement>(null);
  const [refazendo, setRefazendo] = useState<string | null>(null);
  const [erroEnvio, setErroEnvio] = useState<string | null>(null);
  const iniciado = useRef(false);
  const vivo = useRef(true);
  const emVoo = useRef(false);
  /** Conjunto do envio: "Tentar de novo" sem resposta repete exatamente este. */
  const envio = useRef<Array<{ cor: string; id: string; itens: string[] }>>([]);

  const familiaMudou = useCallback((r: Res<unknown>) => {
    if (r.ok || r.erro !== 'familia_nao_vigente') return false;
    aoFamiliaMudou(mensagemErro('familia_nao_vigente'));
    return true;
  }, [aoFamiliaMudou]);

  useEffect(() => {
    vivo.current = true;
    const rodar = async () => {
      for (const [k, cor] of cores.entries()) {
        const r = await prepararAplicacao(mlItemId, cor, 'substituir');
        if (!vivo.current || familiaMudou(r)) return;
        const avaliada = await avaliar(cor, r);
        if (!vivo.current) return;
        const linha = encaixar(atuais.current, avaliada);
        mudar((ls) => [...ls, linha]);
        const semPermissao = !r.ok && r.status === 403;
        if (semPermissao || (!linha.prep && !linha.erro)) {
          // Sem permissão vale para todas; teto cheio deixa as seguintes para a próxima rodada, sem ler o ML à toa.
          mudar((ls) => [...ls, ...cores.slice(k + 1).map((c) => ({ cor: c, erro: linha.erro }))]);
          break;
        }
      }
      setFase('previa');
    };
    // O preparo grava no banco e lê o ML: o efeito repetido do StrictMode não começa outro.
    if (!iniciado.current) { iniciado.current = true; void rodar(); }
    return () => { vivo.current = false; };
  }, [mlItemId, cores, familiaMudou, mudar]);

  const refazer = async (cor: string) => {
    setRefazendo(cor); setErroEnvio(null);
    const r = await prepararAplicacao(mlItemId, cor, 'substituir');
    if (!vivo.current || familiaMudou(r)) return;
    const nova = await avaliar(cor, r);
    if (!vivo.current) return;
    mudar((ls) => ls.map((l) => (l.cor === cor ? encaixar(ls.filter((x) => x.cor !== cor), nova) : l)));
    setRefazendo(null);
  };

  const prontas = linhas.flatMap((l) => (l.prep ? [{ cor: l.cor, prep: l.prep }] : []));
  const repetidos = mlbsRepetidos(prontas.map((l) => l.prep.itens));
  const recusadas = linhas.filter((l) => l.erro).map((l) => rotuloCor(l.cor));
  const semVaga = linhas.some((l) => !l.prep && !l.erro);

  const enviar = async () => {
    if (emVoo.current) return;
    if (fase === 'previa') {
      // No clique, cada miniatura precisa ter carregado de fato (quebrada também é `complete`; a largura é 0).
      const imgs = [...(secoes.current?.querySelectorAll<HTMLImageElement>('section[data-cor] img') ?? [])];
      if (imgs.some((i) => !i.complete)) { setErroEnvio('As fotos da prévia ainda estão carregando. Tente em alguns segundos.'); return; }
      const quebradas = new Set(imgs.filter((i) => i.naturalWidth === 0).map((i) => i.closest('section')!.dataset.cor!));
      if (quebradas.size > 0) { mudar((ls) => ls.map((l) => (quebradas.has(l.cor) ? semPrevia(l.cor) : l))); return; }
      // O pedido sai da lista atual (o que uma miniatura acabou de tirar já não entra).
      const vao = atuais.current.flatMap((l) => (l.prep ? [{ cor: l.cor, id: l.prep.aplicacao_id, itens: l.prep.itens }] : []));
      if (vao.length === 0 || mlbsRepetidos(vao.map((l) => l.itens)).length > 0) return;
      envio.current = vao;
    }
    emVoo.current = true;
    setFase('enviando'); setErroEnvio(null);
    const r = await confirmarLote(mlItemId, envio.current.map((e) => e.id));
    emVoo.current = false;
    if (!vivo.current) return;
    if (r.ok) {
      const naoEnviadas: Record<string, string> = {};
      let enviadas = 0;
      let desfazendo = 0;
      let falharam = 0;
      for (const x of r.dados.resultados) {
        const cor = envio.current.find((e) => e.id === x.aplicacao_id)?.cor;
        if (cor && 'erro' in x) naoEnviadas[cor] = fraseDoCodigo(x.erro);
        if ('status' in x && INICIADA.has(x.status)) enviadas += 1;
        if ('status' in x && DESFAZENDO.has(x.status)) desfazendo += 1;
        else if ('status' in x && !INICIADA.has(x.status)) falharam += 1;   // já terminou sem aplicar (ex.: reenvio)
      }
      aoEnviar({ enviadas, desfazendo, falharam, naoEnviadas });
    } else if (r.status === 0 || r.status >= 500) {
      setFase('sem_resposta');   // pode ter sido enviado: nunca dizer "não enviada"
    } else {
      setErroEnvio(fraseDaFalha(r)); setFase('previa');
    }
  };

  const enviando = fase === 'enviando';
  return (
    <Dialog open onOpenChange={(aberto) => { if (!aberto && !enviando) aoFechar(); }}>
      <DialogContent showCloseButton={false} processando={enviando} rotuloProcessando="Enviando as cores"
        className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Aplicar todas as cores</DialogTitle>
          <DialogDescription>
            Substitui as fotos de cada cor pelas imagens aprovadas. Só as imagens aprovadas entram. As que ainda esperam aprovação ficam de fora.
          </DialogDescription>
        </DialogHeader>

        {fase === 'preparando' && (
          <div role="status" className="space-y-2">
            <p>Lendo o anúncio no Mercado Livre: <span className="tabular-nums">cor {Math.min(linhas.length + 1, cores.length)} de {cores.length}</span>…</p>
            <Progress aria-label="Preparo das cores" value={(linhas.length / cores.length) * 100} />
          </div>
        )}

        <div ref={secoes} className="-mx-4 min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-1">
          {linhas.map((l) => (
            <section key={l.cor} aria-label={rotuloCor(l.cor)} data-cor={l.cor} className="space-y-3 rounded-lg bg-muted/40 p-3 ring-1 ring-foreground/5"
              onErrorCapture={() => {
                // Miniatura que falhou depois do preparo (ex.: link vencido): sem ver a foto, a cor não vai.
                if (l.prep && (fase === 'previa' || fase === 'preparando')) mudar((ls) => ls.map((x) => (x.cor === l.cor ? semPrevia(l.cor) : x)));
              }}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="font-semibold">{rotuloCor(l.cor)}</p>
                {l.prep && (
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {plural(l.prep.manifesto.length, 'imagem nova', 'imagens novas')} em {plural(l.prep.itens.length, 'anúncio', 'anúncios')}
                  </p>
                )}
              </div>
              {l.prep?.previa?.map((p) => (
                <div key={p.item_id} className="space-y-2">
                  <p className="text-xs tabular-nums text-muted-foreground">{p.item_id}</p>
                  <Comparacao p={p} nomes={nomes} imediata />
                </div>
              ))}
              {l.erro && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="alert" className="min-w-0 flex-1 basis-56 text-destructive">{l.erro}</p>
                  {l.repetir && (
                    <Button variant="outline" className="h-11 px-4" aria-label={`Tentar de novo a cor ${rotuloCor(l.cor)}`}
                      disabled={fase !== 'previa' || refazendo !== null} onClick={() => void refazer(l.cor)}>
                      {refazendo === l.cor && <Loader2 aria-hidden className="animate-spin" />}Tentar de novo
                    </Button>
                  )}
                </div>
              )}
              {!l.prep && !l.erro && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-muted-foreground">Fica para a próxima rodada</p>
                  {/* Se uma cor sair (ex.: prévia que não carregou), a vaga volta: o teto confere de novo. */}
                  <Button variant="outline" className="h-11 px-4" aria-label={`Preparar a cor ${rotuloCor(l.cor)}`}
                    disabled={fase !== 'previa' || refazendo !== null} onClick={() => void refazer(l.cor)}>
                    {refazendo === l.cor && <Loader2 aria-hidden className="animate-spin" />}Preparar esta cor
                  </Button>
                </div>
              )}
            </section>
          ))}
        </div>

        {fase !== 'preparando' && (
          <div className="space-y-1">
            {repetidos.length > 0 && <p role="alert" className="text-destructive">{mensagemErro('mlb_repetido')} ({repetidos.join(', ')})</p>}
            {erroEnvio && <p role="alert" className="text-destructive">{erroEnvio}</p>}
            {fase === 'sem_resposta' && (
              <p role="alert" className="text-destructive">Sem resposta do servidor. O que já foi enviado continua. Tente de novo para confirmar o restante.</p>
            )}
            {recusadas.length > 0 && <p className="font-medium text-destructive">{recusadas.length === 1 ? 'Ficou de fora' : 'Ficaram de fora'}: {recusadas.join(', ')}. O motivo está na lista acima.</p>}
            {semVaga && <p>Limite de {TETO_MLB} anúncios por vez. Clique em Aplicar todas de novo quando esta rodada terminar.</p>}
            {repetidos.length === 0 && prontas.length > 0 && (
              <p className="text-muted-foreground">
                Vai trocar as fotos de {plural(prontas.length, 'cor', 'cores')} em {plural(totalMlbs(linhas), 'anúncio', 'anúncios')}. Isso é visível para compradores imediatamente. Você pode desfazer depois, cor a cor.
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="h-11 px-4" disabled={enviando} onClick={aoFechar}>{fase === 'sem_resposta' ? 'Fechar' : 'Cancelar'}</Button>
          {fase === 'sem_resposta' && <Button className="h-11 px-4" onClick={() => void enviar()}>Tentar de novo</Button>}
          {(fase === 'previa' || enviando) && repetidos.length === 0 && (
            <Button className="h-11 px-4" disabled={enviando || refazendo !== null || prontas.length === 0} onClick={() => void enviar()}>
              {enviando ? <><Loader2 aria-hidden className="animate-spin" />Enviando…</> : prontas.length === 1 ? 'Aplicar na cor pronta' : `Aplicar nas ${prontas.length} cores`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
