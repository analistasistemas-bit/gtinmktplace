// ADR-0203: painel da tela única. Mostra as 7 imagens possíveis de cada cor (ou de uma faixa por cor, em "Todas as
// cores"), gera uma a uma ou todas, aprova e refaz. Toda geração passa pelo diálogo "N imagens · R$ X,XX".
// Cobrança = exibição: só a imagem cujo <img> carregou e passou em `imagemValida` (no cartão) entra na fila de
// confirmação do anúncio (`fila-exibicao.ts`), que confirma sozinha até ok, mesmo que a imagem saia do `listar` ou o
// painel desmonte. Polling do `listar` enquanto houver imagem aberta, conferência do texto pendente ou confirmação
// pendente; para ao desmontar. Pedido sem resposta sobrevive à recarga (`pendencias.ts`).
// "Todas as cores": pedidos de até 5 cores, um depois do outro; a primeira recusa para a fila (os anteriores seguem).
// Aprovar: recorta o arquivo final no navegador com URL fresca (sem compor texto), sobe pela URL assinada e aprova.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { BorderTrail } from '@/components/ui/border-trail';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CampoCorrecaoIA } from '@/components/kit/campo-correcao-ia';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { fmtBRL } from '@/lib/formato';
import {
  aprovarFinal, confirmarExibicao, enviarFinal, gerarImagens, listarImagens, mensagemErro, prepararUploadFinal, reportarInvalida, rotuloCor,
  type ImagemGaleria, type RespostaListar,
} from '@/lib/galeria/api';
import { montarArquivoFinal } from '@/lib/galeria/final';
import { emAndamento, irParaCartao } from '@/lib/galeria/exibicao';
import { apagarPedidoIncerto, apagarPedidosListados, guardarPedidoIncerto, lerPedidosIncertos } from '@/lib/galeria/pendencias';
import { adicionar, ouvir, pendentes, remover, retomarPausados } from '@/lib/galeria/fila-exibicao';
import { CartaoImagem } from './cartao-imagem';
import { baixarZip, nomeArquivo, nomeZip, slug } from '@/lib/galeria/baixar';

const POLLING_MS = 5000;
const POR_PEDIDO = 5;
/** Atalhos no aviso de pendentes (o resto vira "e mais N"). */
const MAX_ATALHOS = 8;
const ERRO_ARQUIVO: Record<string, string> = {
  formato: 'formato de arquivo inválido', dimensoes: 'tamanho fora do padrão', peso: 'arquivo pesado demais', branca: 'imagem em branco',
};
const FALHA_FINAL = 'Não foi possível preparar a imagem final. Tente aprovar de novo.';
/** Recusas em que outra tentativa com pedido novo pode dar certo (as demais travam o Confirmar). */
const REFAZ_PEDIDO = new Set(['plano_ia_falhou', 'plano_invalido', 'pedido_diferente']);
/** Recusas em que o diálogo oferece "Tentar de novo" com o mesmo pedido_id. */
const INCERTO = new Set(['ml_indisponivel', 'rede', 'falha_interna']);
/** 5xx que a galeria-gerar devolve ANTES de `galeria_reservar_pedido` (garantirPlano): não reservou. */
const ANTES_DA_RESERVA = new Set(['ml_indisponivel', 'categoria_indisponivel', 'plano_ia_falhou', 'plano_invalido']);
/** Numa repetição, só estas provam que o id não serve mais; as demais mantêm id, registro e texto. */
const ENCERRA_REPETICAO = new Set(['pedido_diferente', 'pedido_de_outro_anuncio']);
const AVISO_INCERTO = 'Um envio anterior deste pedido ficou sem resposta. Confirmar repete o mesmo pedido: nada é gerado nem cobrado duas vezes.';

/** `correcao` (ADR-0215): `de` = imagem de origem; `editavel` = o diálogo mostra o campo (Gerar outra). */
interface Pedido { cores: string[]; missoes: number[]; correcao?: { de: string; texto: string; editavel: boolean } }
interface Aviso { texto: string; detalhe?: string; tentar?: boolean; bloqueia: boolean }

const quantidade = (ps: Pedido[]) => ps.reduce((n, p) => n + p.cores.length * p.missoes.length, 0);
/** Algum par (cor, posição) em comum. */
const sobrepoe = (a: { cores: string[]; missoes: number[] }, b: { cores: string[]; missoes: number[] }) =>
  a.cores.some((c) => b.cores.includes(c)) && a.missoes.some((m) => b.missoes.includes(m));
const AJA_CHEGOU = 'O pedido anterior chegou ao servidor e já aparece na tela.';
const imagens = (n: number) => `${n} ${n === 1 ? 'imagem' : 'imagens'}`;

/** Pedidos para "Gerar todas": cores com as mesmas imagens faltando ficam juntas, em lotes de até 5. */
function montarPedidos(cores: string[], disponiveis: number[], falta: (cor: string, posicao: number) => boolean): Pedido[] {
  const grupos = new Map<string, Pedido>();
  for (const cor of cores) {
    const missoes = disponiveis.filter((p) => falta(cor, p));
    if (missoes.length === 0) continue;
    const g = grupos.get(missoes.join()) ?? { cores: [], missoes };
    g.cores.push(cor);
    grupos.set(missoes.join(), g);
  }
  return [...grupos.values()].flatMap((g) =>
    Array.from({ length: Math.ceil(g.cores.length / POR_PEDIDO) }, (_, k) => ({ cores: g.cores.slice(k * POR_PEDIDO, (k + 1) * POR_PEDIDO), missoes: g.missoes })));
}

/** Imagem que já vale para a posição: aberta, aprovada ou pronta do plano vigente. */
const viva = (i: ImagemGaleria, planoId: string | null) => emAndamento(i) || i.status === 'aprovada' || (i.status === 'gerada' && i.roteiro_id === planoId);

/** Geração mais recente da cor e posição (as do plano vigente primeiro); descartada e desatualizada não contam. */
function maisRecente(gs: ImagemGaleria[], planoId: string | null): ImagemGaleria | undefined {
  return gs.filter((i) => i.status !== 'descartada' && i.status !== 'desatualizada')
    // Falha técnica não ocupa o número: no empate, a nova geração vence a que falhou (senão a nova nunca aparece nem é cobrada).
    .sort((a, b) => Number(b.roteiro_id === planoId) - Number(a.roteiro_id === planoId) || b.geracao - a.geracao
      || Number(a.status === 'falhou') - Number(b.status === 'falhou'))[0];
}

function motivoArquivo(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  if (m === 'corte') return 'Esta imagem não cabe no formato do anúncio. Gere de novo.';
  console.warn('[galeria] arquivo final falhou:', m);
  return FALHA_FINAL;
}

export function PainelImagens({ mlItemId, cor, aoLista, aoFalha }: {
  mlItemId: string;
  /** Cor mostrada; null = todas as cores do anúncio. */
  cor: string | null;
  /** Cada `listar`: a página lê título, cores e aprovadas. */
  aoLista?: (l: RespostaListar) => void;
  /** `listar` recusado (4xx) ou com falha: a página decide se o anúncio nem existe. */
  aoFalha?: (erro: string) => void;
}) {
  const [lista, setLista] = useState<RespostaListar | null>(null);
  const [unit, setUnit] = useState<number | null>(null);
  const [confirmando, setConfirmando] = useState<{ pedidos: Pedido[] } | null>(null);
  const [troca, setTroca] = useState<number | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [baixandoTodas, setBaixandoTodas] = useState(false);
  const [rodada, setRodada] = useState(0);
  // "Aprovar todas": confirmação aberta, andamento da fila e falhas (a fila nunca para numa falha).
  const [confirmaTodas, setConfirmaTodas] = useState<{ itens: ImagemGaleria[]; comAviso: number } | null>(null);
  const [progresso, setProgresso] = useState<{ n: number; total: number } | null>(null);
  const [falhas, setFalhas] = useState<Array<{ cor: string; nome: string; motivo: string }>>([]);
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  // Um pedido_id por pedido da fila: a repetição (ml_indisponivel) reusa; nova confirmação gera outros.
  const ids = useRef<string[]>([]);
  const trocaConfirmada = useRef(false);
  // `ids.current[0]` é repetição de um envio incerto (registro guardado ou resposta perdida). Se o `listar` já trouxe
  // esse pedido_id (`pedidosVistos`), a reserva entrou: reenviar seria repetir o id depois do resultado (ADR-0215 r. 10).
  const idRepetido = useRef(false);
  const pedidosVistos = useRef(new Set<string>());
  // Texto do campo de correção e o que foi congelado junto com o pedido_id (a repetição manda o mesmo texto).
  const [textoCorrecao, setTextoCorrecao] = useState('');
  const textoCongelado = useRef<{ texto: string | null } | null>(null);
  // URL assinada muda a cada listar: a primeira fica (senão o <img> recarrega a cada poll); carga falha a descarta.
  const urls = useRef(new Map<string, string>());
  // Passaram em `imagemValida`: o poll repete a confirmação até o servidor dizer `exibida` (RPC idempotente).
  const validadas = useRef(new Set<string>());
  // Confirmadas ok nesta aba: um `listar` que saiu antes do ok e chega depois não desfaz o `exibida` local.
  const confirmadasOk = useRef(new Set<string>());
  // A confirmação é da fila do anúncio (`fila-exibicao.ts`), monte ou desmonte o painel; ele só ouve o ok. Abrir a
  // galeria retoma o que ficou pausado (4xx) ou guardado (recarga).
  useEffect(() => {
    const sair = ouvir(mlItemId, (id) => {
      confirmadasOk.current.add(id);
      setLista((l) => l && { ...l, imagens: l.imagens.map((i) => (i.id === id ? { ...i, exibida: true } : i)) });
    });
    retomarPausados(mlItemId);
    return sair;
  }, [mlItemId]);
  const reportadas = useRef(new Set<string>());

  // Nova rodada do `listar` daqui a 5 s (nunca em laço imediato: com CORS ausente toda carga falha).
  const proxima = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(proxima.current), []);
  const agendarRodada = useCallback(() => {
    if (proxima.current !== undefined) return;
    proxima.current = setTimeout(() => { proxima.current = undefined; setRodada((n) => n + 1); }, POLLING_MS);
  }, []);

  /** Guarda a primeira URL de cada imagem e publica a lista. */
  const receber = useCallback((dados: RespostaListar): ImagemGaleria[] => {
    const todas = dados.imagens.map((i) => {
      if (i.url && !urls.current.has(i.id)) urls.current.set(i.id, i.url);
      pedidosVistos.current.add(i.pedido_id);
      return { ...i, url: urls.current.get(i.id) ?? i.url, exibida: i.exibida || confirmadasOk.current.has(i.id) };
    });
    setLista({ ...dados, imagens: todas });
    aoLista?.({ ...dados, imagens: todas });
    setUnit(dados.unit_cents);
    // Reserva confirmada: o pedido deixa de ser incerto (depois de falha confirmada, "Tentar de novo" usa id novo).
    apagarPedidosListados(mlItemId, todas.map((i) => i.pedido_id));
    return todas;
  }, [aoLista, mlItemId]);

  useEffect(() => {
    let vivo = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const rodar = async () => {
      const r = await listarImagens(mlItemId);
      if (!vivo) return;
      if (!r.ok) {
        setErroLista(mensagemErro(r.erro));
        aoFalha?.(r.erro);
        // Falha passageira (status 0/5xx) reagenda; recusa (4xx) para. A fila confirma por conta própria.
        if (r.status === 0 || r.status >= 500) timer = setTimeout(rodar, POLLING_MS);
        return;
      }
      setErroLista(null);
      const todas = receber(r.dados);
      todas.filter((i) => i.exibida).forEach((i) => remover(mlItemId, i.id));
      if (todas.some(emAndamento) || pendentes(mlItemId) > 0) timer = setTimeout(rodar, POLLING_MS);
    };
    void rodar();
    return () => { vivo = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `aoLista`/`aoFalha` só informam a página; não reiniciam o polling
  }, [mlItemId, rodada]);

  // Re-render ao validar: o "Baixar todas" conta a imagem validada na tela antes de o servidor confirmar a cobrança.
  const [, setNValidadas] = useState(0);
  const exibida = useCallback((id: string) => { validadas.current.add(id); adicionar(mlItemId, id); setNValidadas((n) => n + 1); }, [mlItemId]);
  /** URL assinada vigente no clique: a da tela vence em 10 min (fica congelada para o <img> não piscar). */
  const urlsVigentes = useCallback(async (ids: string[]) => {
    const l = await listarImagens(mlItemId);
    if (!l.ok) throw new Error(l.erro);
    return new Map(l.dados.imagens.filter((i) => ids.includes(i.id) && i.url).map((i) => [i.id, i.url as string]));
  }, [mlItemId]);
  const urlVigente = useCallback(async (id: string) => (await urlsVigentes([id])).get(id) ?? null, [urlsVigentes]);

  const invalida = useCallback((id: string) => {
    if (reportadas.current.has(id)) return;
    reportadas.current.add(id);
    void reportarInvalida(mlItemId, id).then(() => setRodada((n) => n + 1));
  }, [mlItemId]);

  const falhaCarga = useCallback((id: string) => {
    // O próximo listar traz URL assinada nova; cada nova falha agenda outra tentativa.
    urls.current.delete(id);
    agendarRodada();
  }, [agendarRodada]);

  const aprovar = useCallback(async (img: ImagemGaleria): Promise<string | null> => {
    // URLs assinadas vencem (10 min): o listar dá a URL vigente no momento do clique.
    const l = await listarImagens(mlItemId);
    if (!l.ok) return mensagemErro(l.erro);
    const i = l.dados.imagens.find((x) => x.id === img.id);
    if (!i || !i.url || !l.dados.plano_id || i.roteiro_id !== l.dados.plano_id) return mensagemErro('nao_aprovavel');
    let arquivo: Blob;
    try { arquivo = await montarArquivoFinal(i.url, i.missao === 1); } catch (e) { return motivoArquivo(e); }
    const p = await prepararUploadFinal(mlItemId, i.id);
    if (!p.ok) return mensagemErro(p.erro);
    const falhaEnvio = await enviarFinal(p.dados.path, p.dados.token, arquivo);
    if (falhaEnvio) { console.warn('[galeria] envio do arquivo final:', falhaEnvio); return FALHA_FINAL; }
    let a = await aprovarFinal(mlItemId, i.id);
    // Só aprova imagem já cobrada: confirma a exibição (idempotente) e repete UMA vez o aprovar: o arquivo final já
    // está no `final_upload_path`, sem recortar nem subir de novo.
    // A confirmação COBRA: só para imagem que o <img> desta sessão mostrou e validou (`imagemValida`).
    if (!a.ok && a.erro === 'exibicao_pendente') {
      if (!validadas.current.has(i.id)) return 'A imagem ainda não terminou de carregar. Aguarde ela aparecer e aprove de novo.';
      const c = await confirmarExibicao(mlItemId, [i.id]);
      if (c.ok) { remover(mlItemId, i.id); a = await aprovarFinal(mlItemId, i.id); }
    }
    if (!a.ok) {
      return a.erro === 'arquivo_invalido'
        ? `A imagem final foi recusada (${((a.corpo.erros as string[] | undefined) ?? []).map((x) => ERRO_ARQUIVO[x] ?? 'arquivo inválido').join(', ')}). Gere de novo.`
        : mensagemErro(a.erro);
    }
    setRodada((n) => n + 1);
    return null;
  }, [mlItemId]);

  const nomeDe = (p: number) => lista?.posicoes.find((x) => x.posicao === p)?.nome ?? `Imagem ${p}`;

  /** Aprova em sequência, uma por vez, pela mesma `aprovar` do cartão; falha numa imagem não para a fila. */
  async function aprovarTodas() {
    if (!confirmaTodas) return;
    const { itens } = confirmaTodas;
    setConfirmaTodas(null); setFalhas([]); setProgresso({ n: 1, total: itens.length });
    const erros: Array<{ cor: string; nome: string; motivo: string }> = [];
    let feitas = 0;
    for (const [k, img] of itens.entries()) {
      if (!montado.current) return;
      setProgresso({ n: k + 1, total: itens.length });
      let motivo: string | null;
      try { motivo = await aprovar(img); } catch { motivo = FALHA_FINAL; }
      if (motivo === null) feitas += 1; else erros.push({ cor: img.cor, nome: nomeDe(img.missao), motivo });
    }
    if (!montado.current) return;
    setProgresso(null); setFalhas(erros);
    if (feitas > 0) toast.success(`${feitas} ${feitas === 1 ? 'imagem aprovada' : 'imagens aprovadas'}`);
    setRodada((n) => n + 1);
  }

  function fechar() {
    ids.current = []; idRepetido.current = false; trocaConfirmada.current = false; textoCongelado.current = null;
    setConfirmando(null); setTroca(null); setAviso(null);
  }
  function abrir(pedidos: Pedido[]) {
    if (pedidos.length === 0) return;
    ids.current = []; idRepetido.current = false; trocaConfirmada.current = false; textoCongelado.current = null;
    // Envio anterior sem resposta (mesmo após recarga) que toca alguma (cor, posição) do que se quer gerar: abre SÓ ele,
    // como foi enviado, com o MESMO pedido_id e texto congelado; o operador confirma de novo (nunca reenvia sozinho).
    // A edge devolve o que já reservou, sem cobrar. O resto fica para depois (o listar mostra o pedido e recalcula).
    let avisoInicial: Aviso | null = null;
    const reg = lerPedidosIncertos(mlItemId).find((r) => pedidos.some((p) => sobrepoe(r, p)));
    if (reg) {
      pedidos = [{ cores: reg.cores, missoes: reg.missoes, ...(reg.correcao ? { correcao: { de: reg.correcao_de ?? '', texto: reg.correcao, editavel: false } } : {}) }];
      ids.current[0] = reg.pedido_id; idRepetido.current = true;
      textoCongelado.current = { texto: reg.correcao };
      avisoInicial = { texto: AVISO_INCERTO, tentar: true, bloqueia: false };
    }
    setTextoCorrecao(pedidos[0].correcao?.editavel ? pedidos[0].correcao.texto : '');
    setBanner(null); setAviso(avisoInicial); setTroca(null); setConfirmando({ pedidos });
  }

  /** Detalhe da recusa do galeria-gerar (cores, imagens ou (cor, imagem) bloqueadas). */
  function detalheRecusa(c: Record<string, unknown>): string | undefined {
    if (Array.isArray(c.bloqueadas)) return (c.bloqueadas as Array<{ cor: string; missao: number }>).map((b) => `${nomeDe(b.missao)} · ${rotuloCor(b.cor)}`).join(', ');
    if (Array.isArray(c.cores)) return (c.cores as string[]).map(rotuloCor).join(', ');
    if (Array.isArray(c.missoes)) return (c.missoes as number[]).map(nomeDe).join(', ');
    if (typeof c.cor === 'string') return rotuloCor(c.cor);
    return undefined;
  }

  /** Envia os pedidos que faltam, um depois do outro; a primeira recusa para a fila. */
  async function enviar() {
    if (!confirmando || unit === null) return;
    let restantes = confirmando.pedidos;
    setOcupado(true); setAviso(null);
    while (restantes.length > 0) {
      const [ped] = restantes;
      if (idRepetido.current && pedidosVistos.current.has(ids.current[0])) {
        setOcupado(false); fechar(); setBanner(AJA_CHEGOU); setRodada((n) => n + 1);
        return;
      }
      if (!ids.current[0]) {
        ids.current[0] = crypto.randomUUID();
        const bruto = ped.correcao ? (ped.correcao.editavel ? textoCorrecao : ped.correcao.texto) : '';
        textoCongelado.current = { texto: bruto.trim() || null };
      }
      const correcao = textoCongelado.current?.texto ?? null;
      const pedidoId = ids.current[0];
      const repeticao = idRepetido.current;
      // Guardado antes do envio: se a resposta se perder (rede, recarga), reabrir o cartão repete este id e este texto.
      guardarPedidoIncerto(mlItemId, {
        pedido_id: pedidoId, cores: ped.cores, missoes: ped.missoes, correcao, correcao_de: correcao ? ped.correcao?.de ?? null : null, em: Date.now(),
      });
      const r = await gerarImagens(mlItemId, {
        pedidoId, cores: ped.cores, missoes: ped.missoes, unitCentsExibido: unit, confirmarTroca: trocaConfirmada.current,
        ...(correcao ? { correcao, correcaoDe: ped.correcao?.de } : {}),
      });
      // Resposta definitiva encerra o registro (recusa de pedido novo prova que não reservou; o próximo envio guarda de novo).
      const novo = r.ok ? undefined : r.corpo.unit_cents;
      const precoNovo = !r.ok && r.erro === 'preco_mudou' && Number.isInteger(novo);
      // Incerto = status 0/5xx (decide o status) fora dos 5xx anteriores à reserva: pode ter reservado. Numa repetição,
      // qualquer recusa (preço, plano, vaga...) só diz que ESTE envio não reservou; o anterior ainda pode: mantém.
      const incerto = !r.ok && (r.status === 0 || r.status >= 500) && !ANTES_DA_RESERVA.has(r.erro);
      idRepetido.current = !r.ok && (incerto || (repeticao && !ENCERRA_REPETICAO.has(r.erro)));
      if (!idRepetido.current) apagarPedidoIncerto(mlItemId, pedidoId);
      if (r.ok) { restantes = restantes.slice(1); ids.current.shift(); textoCongelado.current = null; continue; }

      setOcupado(false);
      setConfirmando({ pedidos: restantes });
      const enviados = confirmando.pedidos.length - restantes.length;
      const antes = enviados > 0 ? `${enviados === 1 ? 'O 1º pedido já foi enviado e segue gerando' : `Os ${enviados} primeiros pedidos já foram enviados e seguem gerando`}. ` : '';
      // Resultado incerto (500 pode ter reservado): repete o mesmo pedido_id e o texto congelado (idempotente na edge e na RPC).
      if (INCERTO.has(r.erro)) {
        setAviso({ texto: antes + mensagemErro(r.erro === 'falha_interna' ? r.erro : 'ml_indisponivel'), tentar: true, bloqueia: false });
        return;
      }
      if (r.erro === 'plano_desatualizado') { setTroca(Number(r.corpo.imagens) || 0); return; }
      if (precoNovo) {
        if (!idRepetido.current) { ids.current = []; textoCongelado.current = null; }
        setUnit(novo as number);
        setAviso({ texto: `${antes}O preço mudou para ${fmtBRL((novo as number) / 100)} por imagem. Confira o novo total e confirme de novo.`, bloqueia: false, tentar: idRepetido.current });
        return;
      }
      if (!idRepetido.current) { ids.current = []; textoCongelado.current = null; }
      if (r.erro === 'posicao_indisponivel') { await relistarSemIndisponiveis(restantes, r.corpo.missoes, antes); return; }
      setAviso({ texto: antes + mensagemErro(r.erro), detalhe: detalheRecusa(r.corpo), bloqueia: !REFAZ_PEDIDO.has(r.erro), tentar: idRepetido.current });
      return;
    }
    setOcupado(false);
    toast.success('Geração pedida');
    fechar();
    setRodada((n) => n + 1);
  }

  /** `posicao_indisponivel`: relê a lista, tira as imagens sem dados do pedido e reabre o diálogo com o novo total. */
  async function relistarSemIndisponiveis(restantes: Pedido[], recusadas: unknown, antes: string) {
    const l = await listarImagens(mlItemId);
    const fora = new Set<number>(Array.isArray(recusadas) ? (recusadas as number[]) : []);
    if (l.ok) {
      receber(l.dados);
      l.dados.posicoes.filter((p) => p.indisponivel).forEach((p) => fora.add(p.posicao));
    }
    const novos = restantes.map((p) => ({ ...p, missoes: p.missoes.filter((m) => !fora.has(m)) })).filter((p) => p.missoes.length > 0);
    if (novos.length === 0) {
      fechar();
      setBanner('Faltam dados do produto para estas imagens. Elas não podem ser geradas.');
      return;
    }
    setConfirmando({ pedidos: novos });
    setAviso({ texto: `${antes}Faltam dados do produto para algumas imagens e elas ficaram de fora. Confira o novo total e confirme.`, bloqueia: false });
  }

  if (!lista) {
    return (
      <div className="space-y-3">
        {erroLista && <p role="alert" className="text-sm text-destructive">{erroLista}</p>}
        {!erroLista && (
          <CarregandoMarca rotulo="Carregando as imagens" mensagem="Abrindo a galeria…" atrasoMs={0} />
        )}
      </div>
    );
  }

  const preco = unit ?? lista.unit_cents;
  const precoTxt = fmtBRL(preco / 100);
  const coresEscopo = cor === null ? lista.cores : lista.cores.filter((c) => c === cor);
  const disponiveis = lista.posicoes.filter((p) => !p.indisponivel).map((p) => p.posicao);
  const faltaGerar = (c: string, p: number) => !lista.imagens.some((i) => i.cor === c && i.missao === p && viva(i, lista.plano_id));
  const todas = montarPedidos(coresEscopo, disponiveis, faltaGerar);
  const nTodas = quantidade(todas);
  const nConfirmar = confirmando ? quantidade(confirmando.pedidos) : 0;
  // ADR-0215: "Gerar outra" leva correção editável (pré-preenchida); "Tentar de novo" repete a gravada; "Gerar" não leva.
  const gerarUma = (c: string, p: number, origem?: ImagemGaleria) => {
    const correcao: Pedido['correcao'] = !origem ? undefined
      : origem.status === 'falhou' ? (origem.correcao ? { de: origem.id, texto: origem.correcao, editavel: false } : undefined)
        : { de: origem.id, texto: origem.correcao ?? '', editavel: true };
    abrir([{ cores: [c], missoes: [p], ...(correcao ? { correcao } : {}) }]);
  };

  // Aprovar em massa: só a imagem à mostra, pronta, sem nenhum aviso, já exibida (cobrada) e da versão vigente.
  const prontas = coresEscopo.flatMap((c) => lista.posicoes.flatMap((p) => {
    const atual = maisRecente(lista.imagens.filter((i) => i.cor === c && i.missao === p.posicao), lista.plano_id);
    return atual && atual.status === 'gerada' && !!lista.plano_id && atual.roteiro_id === lista.plano_id ? [atual] : [];
  }));
  const aprovaveis = prontas.filter((i) => i.alertas !== null && i.alertas.length === 0 && i.exibida);
  const nComAviso = prontas.filter((i) => (i.alertas?.length ?? 0) > 0).length;
  // Tudo que só espera o operador, com ou sem aviso de texto (o "Aprovar todas" pula as com aviso).
  const aguardando = prontas.filter((i) => i.alertas !== null);
  const trabalhando = ocupado || progresso !== null;
  // Baixar todas: a imagem à mostra de cada cartão, pronta ou aprovada, já exibida (cobrada ou validada nesta tela).
  const paraBaixar = coresEscopo.flatMap((c) => lista.posicoes.flatMap((p) => {
    const atual = maisRecente(lista.imagens.filter((i) => i.cor === c && i.missao === p.posicao), lista.plano_id);
    return atual?.url && (atual.exibida || validadas.current.has(atual.id)) && (atual.status === 'aprovada' || (atual.status === 'gerada' && atual.alertas !== null))
      ? [{ id: atual.id, nome: nomeArquivo(lista.titulo, c, p.nome), ...(cor === null ? { pasta: slug(c) || 'cor' } : {}) }] : [];
  }));
  const baixarTodas = async () => {
    setBaixandoTodas(true);
    try {
      const vigentes = await urlsVigentes(paraBaixar.map((x) => x.id));
      const itens = paraBaixar.flatMap((x) => (vigentes.has(x.id) ? [{ url: vigentes.get(x.id)!, nome: x.nome, ...(x.pasta ? { pasta: x.pasta } : {}) }] : []));
      const r = await baixarZip(itens, nomeZip(lista.titulo, cor));
      r.falharam += paraBaixar.length - itens.length;
      if (r.falharam > 0) toast.error(`${r.falharam} ${r.falharam === 1 ? 'imagem não baixou' : 'imagens não baixaram'}. As outras ${r.salvas} estão no arquivo.`);
    } catch { toast.error('Não foi possível baixar as imagens. Tente de novo.'); } finally { setBaixandoTodas(false); }
  };

  return (
    <div className="space-y-4">
      <section aria-label="Gerar todas" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-3 text-sm text-card-foreground shadow-sm ring-1 ring-foreground/5">
        <p className="min-w-0 flex-1 text-muted-foreground">
          {imagens(1)} custa <span className="font-medium tabular-nums text-foreground">{precoTxt}</span>. Cerca de 30 s por imagem. Cobrada quando aparece na tela.
        </p>
        <div className="flex flex-col gap-2 max-sm:w-full sm:flex-row">
          {(aprovaveis.length > 0 || progresso) && (
            // `grid`: o botão continua esticando no celular (flex-col) dentro do contorno.
            <BorderTrail active={!!progresso} radius="var(--radius)" className="grid">
              <Button variant="outline" className="h-10 px-4" disabled={trabalhando}
                onClick={() => setConfirmaTodas({ itens: aprovaveis, comAviso: nComAviso })}>
                {progresso ? <><Loader2 aria-hidden className="motion-safe:animate-spin" />{`Aprovando ${progresso.n} de ${progresso.total}…`}</> : `Aprovar todas (${aprovaveis.length})`}
              </Button>
            </BorderTrail>
          )}
          {paraBaixar.length > 0 && (
            <Button variant="outline" className="h-10 px-4" disabled={baixandoTodas} onClick={() => void baixarTodas()}>
              {baixandoTodas ? <><Loader2 aria-hidden className="motion-safe:animate-spin" />Baixando…</> : <><Download aria-hidden />{`Baixar todas (${paraBaixar.length})`}</>}
            </Button>
          )}
          <Button className="h-10 px-4" disabled={trabalhando || nTodas === 0} onClick={() => abrir(todas)}>
            {nTodas === 0 ? 'Gerar todas' : `Gerar todas (${imagens(nTodas)} · ${fmtBRL((nTodas * preco) / 100)})`}
          </Button>
        </div>
      </section>

      {aguardando.length > 0 && (
        <section aria-label="Aguardando aprovação" className="space-y-2 rounded-lg bg-warning/10 p-3 text-sm ring-1 ring-warning/25">
          <p>
            <span className="font-semibold">{`${imagens(aguardando.length)} ${aguardando.length === 1 ? 'aguarda' : 'aguardam'} sua aprovação.`}</span>
            {' '}Só as aprovadas vão para o anúncio.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {aguardando.slice(0, MAX_ATALHOS).map((i) => (
              <Button key={i.id} variant="outline" size="sm" onClick={() => irParaCartao(i.id)}>{`${nomeDe(i.missao)} · ${rotuloCor(i.cor)}`}</Button>
            ))}
            {aguardando.length > MAX_ATALHOS && <span className="text-muted-foreground">{`e mais ${aguardando.length - MAX_ATALHOS}`}</span>}
          </div>
        </section>
      )}
      {banner && <p role="alert" className="rounded-lg bg-warning/10 p-3 text-sm ring-1 ring-warning/25">{banner}</p>}
      {falhas.length > 0 && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-lg bg-destructive/10 p-3 text-sm ring-1 ring-destructive/25">
          <ul className="min-w-0 space-y-1">
            {falhas.map((f, k) => <li key={k}>Não foi possível aprovar: {f.nome} ({rotuloCor(f.cor)}): {f.motivo}</li>)}
          </ul>
          <Button variant="outline" size="sm" onClick={() => setFalhas([])}>Fechar</Button>
        </div>
      )}
      {erroLista && <p role="alert" className="text-sm text-destructive">{erroLista}</p>}

      {coresEscopo.map((c) => (
        <section key={c} aria-label={cor === null ? `Imagens da cor ${rotuloCor(c)}` : 'Imagens'} className="space-y-2">
          {cor === null && <h2 className="text-sm font-semibold">{rotuloCor(c)}</h2>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
            {lista.posicoes.map((p) => {
              const gs = lista.imagens.filter((i) => i.cor === c && i.missao === p.posicao);
              const atual = maisRecente(gs, lista.plano_id);
              return (
                <CartaoImagem key={p.posicao} nome={p.nome} cor={c} preco={precoTxt} imagem={atual} indisponivel={p.indisponivel}
                  antiga={!!atual && atual.roteiro_id !== lista.plano_id}
                  temAprovada={!!atual && gs.some((i) => i.status === 'aprovada' && i.id !== atual.id)}
                  travado={trabalhando} onGerar={p.indisponivel && !atual ? undefined : (origem) => gerarUma(c, p.posicao, origem)}
                  arquivo={nomeArquivo(lista.titulo, c, p.nome)} urlVigente={urlVigente} onAprovar={aprovar} onExibida={exibida} onInvalida={invalida} onFalhaCarga={falhaCarga} />
              );
            })}
          </div>
        </section>
      ))}

      <Dialog open={!!confirmaTodas} onOpenChange={(o) => { if (!o) setConfirmaTodas(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Aprovar {confirmaTodas ? imagens(confirmaTodas.itens.length) : ''}?</DialogTitle>
            <DialogDescription>Cada imagem é preparada e enviada uma por vez.</DialogDescription>
          </DialogHeader>
          {!!confirmaTodas?.comAviso && (
            <p className="text-sm">{confirmaTodas.comAviso} com aviso de texto ficam para você conferir uma a uma.</p>
          )}
          <DialogFooter>
            <Button variant="outline" className="h-10 px-4" onClick={() => setConfirmaTodas(null)}>Cancelar</Button>
            <Button className="h-10 px-4" onClick={() => void aprovarTodas()}>Aprovar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!confirmando && troca === null} onOpenChange={(o) => { if (!o && !ocupado) fechar(); }}>
        <DialogContent processando={ocupado} rotuloProcessando="Enviando o pedido">
          <DialogHeader>
            <DialogTitle>Gerar imagens</DialogTitle>
            <DialogDescription>Confira a quantidade e o valor antes de gerar.</DialogDescription>
          </DialogHeader>
          <p className="text-base font-semibold tabular-nums">{imagens(nConfirmar)} · {fmtBRL((nConfirmar * preco) / 100)}</p>
          {(confirmando?.pedidos.length ?? 0) > 1 && (
            <p className="text-xs text-muted-foreground">Enviado em {confirmando!.pedidos.length} pedidos, um depois do outro.</p>
          )}
          <p className="text-xs text-muted-foreground">Cerca de 30 s por imagem. Cobrada quando aparece na tela.</p>
          {confirmando?.pedidos[0].correcao?.editavel ? (
            <CampoCorrecaoIA valor={textoCorrecao} onChange={setTextoCorrecao} disabled={ocupado || !!aviso?.tentar} />
          ) : confirmando?.pedidos[0].correcao?.texto ? (
            // ADR-0215 (adendo 05/12): falha causada pelo próprio texto não pode travar a posição. "Tentar de novo" repete
            // o texto congelado; o operador pode só tirá-lo (pedido novo, sem correção). Nunca durante a repetição do mesmo id.
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Pedida com a correção: {confirmando.pedidos[0].correcao.texto}</p>
              {!ocupado && !aviso?.tentar && (
                <Button variant="link" size="sm" className="h-auto p-0 text-xs"
                  onClick={() => setConfirmando({ pedidos: confirmando.pedidos.map((p, k) => (k === 0 ? { ...p, correcao: undefined } : p)) })}>
                  Gerar sem a correção
                </Button>
              )}
            </div>
          ) : null}
          {aviso && (
            <div role="alert" className="space-y-1 rounded-lg bg-destructive/10 p-2.5 text-xs ring-1 ring-destructive/25">
              <p>{aviso.texto}</p>
              {aviso.detalhe && <p>{aviso.detalhe}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className="h-10 px-4" disabled={ocupado} onClick={fechar}>Cancelar</Button>
            <Button className="h-10 px-4" disabled={ocupado || !!aviso?.bloqueia} onClick={() => void enviar()}>
              {ocupado && <Loader2 aria-hidden className="mr-2 size-4 motion-safe:animate-spin" />}{aviso?.tentar ? 'Tentar de novo' : 'Confirmar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={troca !== null} onOpenChange={(o) => { if (!o && !ocupado) fechar(); }}>
        <DialogContent processando={ocupado} rotuloProcessando="Enviando o pedido">
          <DialogHeader>
            <DialogTitle>Dados do anúncio mudaram</DialogTitle>
            <DialogDescription>
              {`${troca ?? 0} ${troca === 1 ? 'imagem pronta deixa' : 'imagens prontas deixam'} de valer. Gerar mesmo assim?`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="h-10 px-4" disabled={ocupado} onClick={fechar}>Cancelar</Button>
            <Button className="h-10 px-4" disabled={ocupado} onClick={() => { trocaConfirmada.current = true; setTroca(null); void enviar(); }}>
              {ocupado && <Loader2 aria-hidden className="mr-2 size-4 motion-safe:animate-spin" />}Gerar mesmo assim
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
