// ADR-0203: cartão de UMA imagem possível (cor × posição) da tela única. Estados: vazio, indisponível, gerando
// (aberta ou esperando a conferência do texto), pronta, aprovada, falhou. Mostra sempre a geração mais recente.
// Cobrança = exibição: só depois que o <img> carregou e `imagemValida` disse sim é que `onExibida` sai; branca/vazia →
// `onInvalida`; exceção (canvas contaminado) → nada. Falha de carga nunca é terminal: o próximo listar traz URL nova.
// Alertas da conferência do texto só avisam: nunca bloqueiam o Aprovar.
import { useState } from 'react';
import { Check, Download, ImageOff, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { BorderTrail } from '@/components/ui/border-trail';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GeradaComCorrecao } from '@/components/kit/campo-correcao-ia';
import { StatusPill } from '@/components/ui/status-pill';
import { baixarImagem } from '@/lib/galeria/baixar';
import { emAndamento, idCartao, imagemValida } from '@/lib/galeria/exibicao';
import { mensagemErro, rotuloCor, type AlertaImagem, type ImagemGaleria } from '@/lib/galeria/api';

type EstadoCartao = 'vazio' | 'indisponivel' | 'gerando' | 'pronta' | 'aprovada' | 'falhou';
function estadoDoCartao(i: ImagemGaleria | undefined, indisponivel?: string): EstadoCartao {
  if (!i) return indisponivel ? 'indisponivel' : 'vazio';
  if (emAndamento(i)) return 'gerando';
  if (i.status === 'aprovada') return 'aprovada';
  if (i.status === 'falhou') return 'falhou';
  return 'pronta';
}

function textoAlerta(a: AlertaImagem): string {
  if (a.tipo === 'texto_extra') return `Texto a mais na imagem: ${a.nota}`;
  if (a.tipo === 'texto_faltando') return `Faltou ou saiu errado o texto: ${a.nota}`;
  if (a.tipo === 'verificacao_indisponivel') return 'Não foi possível conferir o texto. Confira antes de aprovar.';
  return a.nota;
}

/** Limite de gerações atingido: nenhum pedido novo para esta (cor, imagem) vale. */
const semVaga = (i?: ImagemGaleria) => !!i && (i.erro === 'teto' || (i.pode_gerar_de_novo === false && i.geracao >= 3));

function Alertas({ alertas }: { alertas: AlertaImagem[] }) {
  if (alertas.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-lg bg-warning/10 p-2 text-xs ring-1 ring-warning/25">
      {alertas.map((a, k) => <li key={k}>{textoAlerta(a)}</li>)}
    </ul>
  );
}

const MOLDURA = 'aspect-[1200/1540] w-full rounded-lg bg-muted';

export function CartaoImagem({ nome, cor, preco, imagem, indisponivel, antiga = false, temAprovada = false, travado = false,
  arquivo, urlVigente, onGerar, onAprovar, onExibida, onInvalida, onFalhaCarga }: {
  /** Nome da imagem para o operador ("Capa", "Ficha técnica"). */
  nome: string;
  cor: string;
  /** Preço por imagem já formatado ("R$ 0,50"). */
  preco: string;
  /** Geração mais recente desta cor e posição (ausente = ainda não gerada). */
  imagem?: ImagemGaleria;
  /** Motivo de a posição não poder ser gerada (sem botão). */
  indisponivel?: string;
  /** Imagem de um plano anterior: aparece sem Aprovar. */
  antiga?: boolean;
  /** Existe outra geração aprovada desta posição (a que está à mostra é mais nova). */
  temAprovada?: boolean;
  /** Nome do arquivo ao baixar (sem extensão); ausente = sem botão Baixar. */
  arquivo?: string;
  /** URL assinada vigente no clique (a da tela vence em 10 min e fica congelada para o <img> não piscar). */
  urlVigente?: (id: string) => Promise<string | null>;
  /** Um pedido está em voo: nenhum botão de gerar vale. */
  travado?: boolean;
  /** "Gerar" (sem argumento), "Gerar outra" e "Tentar de novo" (com a imagem de origem, ADR-0215). */
  onGerar?: (origem?: ImagemGaleria) => void;
  /** Compõe o arquivo final e aprova; devolve o motivo da recusa (null = aprovada). */
  onAprovar?: (imagem: ImagemGaleria) => Promise<string | null>;
  onExibida?: (id: string) => void;
  onInvalida?: (id: string) => void;
  /** Não carregou: o pai descarta a URL guardada para o próximo listar trazer outra. */
  onFalhaCarga?: (id: string) => void;
}) {
  const [urlQuebrada, setUrlQuebrada] = useState<string | null>(null);
  // URL cuja prévia carregou nesta sessão: só ela vale como origem do "Gerar outra" (abre o campo de correção).
  const [urlCarregada, setUrlCarregada] = useState<string | null>(null);
  const [aprovando, setAprovando] = useState(false);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [ampliada, setAmpliada] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const estado = estadoDoCartao(imagem, indisponivel);
  const quebrou = !!imagem?.url && urlQuebrada === imagem.url;
  const alertas = estado === 'pronta' || estado === 'aprovada' ? imagem?.alertas ?? [] : [];

  async function aprovar() {
    setAprovando(true); setMotivo(null);
    try { setMotivo(await onAprovar!(imagem!)); } finally { setAprovando(false); }
  }

  function carregou(img: HTMLImageElement) {
    if (!imagem) return;
    // ADR-0215: só prévia que o operador viu de verdade (já exibida ou válida agora) vira origem de correção.
    if (imagem.exibida) { if (imagem.url) setUrlCarregada(imagem.url); return; }
    let valida: boolean;
    try { valida = imagemValida(img); } catch { return; }
    if (valida && imagem.url) setUrlCarregada(imagem.url);
    if (valida) onExibida?.(imagem.id); else onInvalida?.(imagem.id);
  }

  // Só imagem já exibida (cobrada) pode ser baixada: baixar não pode virar jeito de ver sem pagar.
  const podeBaixar = !!arquivo && (estado === 'pronta' || estado === 'aprovada') && !!imagem?.url && !quebrou
    && (imagem.exibida || urlCarregada === imagem.url);
  async function baixar() {
    setBaixando(true);
    try {
      const url = urlVigente ? await urlVigente(imagem!.id) : imagem!.url;
      if (!url) throw new Error('sem url');
      await baixarImagem(url, arquivo!);
    } catch { toast.error('Não foi possível baixar a imagem. Tente de novo.'); } finally { setBaixando(false); }
  }

  // Imagem de plano anterior sempre pode ser refeita (é o único jeito de ela valer de novo).
  const teto = semVaga(imagem);
  const podeRefazer = !!onGerar && !teto && (antiga || !!imagem?.pode_gerar_de_novo);
  const gerarOutra = podeRefazer;
  return (
    <div id={imagem && idCartao(imagem.id)} tabIndex={-1} data-estado={estado} data-posicao={imagem?.missao}
      className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-xl bg-card p-2.5 text-sm text-card-foreground shadow-sm ring-1 ring-foreground/5 outline-none focus:ring-2 focus:ring-primary">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span className="truncate font-semibold" title={nome}>{nome}</span>
        {estado === 'aprovada' && <StatusPill tone="success"><Check aria-hidden className="size-3" />Aprovada</StatusPill>}
      </div>

      {estado === 'gerando' ? (
        <BorderTrail active radius="var(--radius)">
          <div role="status" className={`${MOLDURA} flex flex-col items-center justify-center gap-1.5 text-muted-foreground`}>
            <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
            <span>Gerando…</span>
          </div>
        </BorderTrail>
      ) : (estado === 'pronta' || estado === 'aprovada') && imagem?.url && !quebrou ? (
        <div className="relative">
          <button type="button" aria-label={`Ampliar ${nome}`} className="block w-full cursor-zoom-in rounded-lg" onClick={() => setAmpliada(true)}>
            <img src={imagem.url} alt={`${nome} · ${rotuloCor(cor)}`} crossOrigin="anonymous" className={`${MOLDURA} object-cover`}
              onLoad={(e) => carregou(e.currentTarget)} onError={() => { setUrlQuebrada(imagem.url); onFalhaCarga?.(imagem.id); }} />
          </button>
          {/* Sobre a imagem: no celular o cabeçalho não tem espaço para mais um botão ao lado do nome. */}
          {podeBaixar && (
            <Button variant="secondary" size="icon" className="absolute top-2 right-2 size-9 bg-background/85 shadow-sm backdrop-blur-sm"
              aria-label={`Baixar ${nome} · ${rotuloCor(cor)}`} title="Baixar no computador" disabled={baixando} onClick={() => void baixar()}>
              {baixando ? <Loader2 aria-hidden className="motion-safe:animate-spin" /> : <Download aria-hidden />}
            </Button>
          )}
        </div>
      ) : estado === 'pronta' || estado === 'aprovada' ? (
        <div className={`${MOLDURA} flex flex-col items-center justify-center gap-1.5 p-2 text-center text-xs text-muted-foreground`}>
          <ImageOff aria-hidden className="size-4" />
          {quebrou ? 'Não foi possível exibir a imagem. Tentando de novo…' : 'Sem imagem.'}
        </div>
      ) : (
        <div className={`${MOLDURA} flex items-center justify-center border border-dashed p-2 text-center text-xs text-muted-foreground`}>
          {estado === 'indisponivel' ? indisponivel
            : estado === 'falhou' ? (teto ? mensagemErro('teto') : imagem?.erro ? mensagemErro(imagem.erro) : 'Não foi possível gerar esta imagem.')
              : 'Ainda não gerada'}
        </div>
      )}

      {antiga && estado === 'pronta' && <p className="text-xs text-warning">Imagem de uma versão anterior. Gere de novo.</p>}
      {temAprovada && estado !== 'aprovada' && <p className="text-xs text-muted-foreground">Existe uma versão aprovada desta imagem.</p>}
      <Alertas alertas={alertas} />
      {(estado === 'pronta' || estado === 'aprovada') && <GeradaComCorrecao correcao={imagem?.correcao} />}
      {estado === 'falhou' && imagem?.correcao && <p className="text-xs text-muted-foreground">Pedida com a correção: {imagem.correcao}</p>}

      <div className="mt-auto flex flex-col gap-2">
        {estado === 'vazio' && onGerar && (
          <Button className="h-10 w-full px-3" disabled={travado} onClick={() => onGerar()}>Gerar · {preco}</Button>
        )}
        {estado === 'falhou' && podeRefazer && (
          <Button variant="outline" className="h-10 w-full px-3" disabled={travado} onClick={() => onGerar(imagem)}>
            <RefreshCw aria-hidden />Tentar de novo
          </Button>
        )}
        {estado === 'pronta' && !antiga && !!imagem?.url && !quebrou && onAprovar && (
          <Button className="h-10 w-full px-3" disabled={aprovando || travado} onClick={() => void aprovar()}>
            {aprovando ? <><Loader2 aria-hidden className="motion-safe:animate-spin" />Aprovando…</> : <><Check aria-hidden />Aprovar</>}
          </Button>
        )}
        {(estado === 'pronta' || estado === 'aprovada') && gerarOutra && (
          <Button variant="outline" className="h-10 w-full px-3" disabled={travado} onClick={() => onGerar(imagem?.url && urlCarregada === imagem.url && !quebrou ? imagem : undefined)}>
            <RefreshCw aria-hidden />Gerar outra
          </Button>
        )}
      </div>
      {motivo && <p role="alert" className="text-xs text-destructive">{motivo}</p>}

      {/* Cópia só para ver: sem onLoad, para a exibição e a cobrança seguirem só no <img> do cartão. */}
      <Dialog open={ampliada} onOpenChange={setAmpliada}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{nome} · {rotuloCor(cor)}</DialogTitle>
            <DialogDescription className="sr-only">Imagem ampliada</DialogDescription>
          </DialogHeader>
          {imagem?.url && <img src={imagem.url} alt={`${nome} · ${rotuloCor(cor)} (ampliada)`} className="mx-auto max-h-[90vh] w-auto max-w-full object-contain" />}
          <Alertas alertas={alertas} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
