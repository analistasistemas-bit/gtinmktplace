// ADR-0154 + ADR-0206: diálogo de criação de Kit Virtual — combina 2 a 6 produtos DISTINTOS já
// publicados num anúncio novo do Mercado Livre. Duas etapas (mesmo visual de dialog-criar-kit.tsx):
// "1. Composição" (busca + composição) e "2. Anúncio" (capa por IA ou upload, título/descrição
// gerados por IA, desconto/margem e "você recebe vendendo avulso") — é a revisão inteira, não
// existe card na tela Revisão.
//
// Admin-only por convenção do precedente: o gate fica em quem embute o diálogo (Publicados.tsx),
// não aqui — ver dialog-criar-kit.tsx, que também não checa isAdmin internamente.
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Sparkles } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CampoFoto } from '@/components/estoque/campo-foto';
import { EtapasKit } from '@/components/kit/etapas-kit';
import { supabase } from '@/lib/supabase';
import { normalizarParaBusca } from '@/lib/texto';
import { effectiveOrgId, useSupportStore } from '@/stores/support-store';
import { storageOwnerForUpload } from '@/hooks/useUploadLote';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import { uploadFile, buildStoragePath } from '@/lib/storage';
import { round2 } from '@/lib/formato';
import { QK } from '@/lib/queries';
import {
  buscarComponentesKitVirtual, previewKitVirtual, criarKitVirtualEdge, subirFotoKitVirtualEdge,
  pctParaFracaoDesconto, buscarKitIgualPublicado, somarBuscas, somarTermo,
  type PreviewKitVirtualResultado, type ResultadoBuscarComponentesKitVirtual,
  type ComponenteSelecionadoKitVirtual, type ComponenteCandidatoKitVirtual,
  type KitVirtualParaRefazer, TITULO_MAX_KIT_VIRTUAL,
} from '@/lib/kit-virtual';
import { corrigirRotuloQuantidade } from '../../../supabase/functions/_shared/ai/unidade.ts';
import { ListaComponentesKitVirtual } from '@/components/kit-virtual/lista-componentes-kit-virtual';
import { PreviewKitVirtual } from '@/components/kit-virtual/preview-kit-virtual';
import { GerarCapaKitVirtual, useCapaKitVirtual } from '@/components/kit-virtual/gerar-capa-kit-virtual';
import { RecebeAvulsoKitVirtual } from '@/components/kit-virtual/recebe-avulso-kit-virtual';

type Etapa = 'selecionar' | 'preview';
const ETAPAS = [{ id: 'selecionar', rotulo: 'Composição' }, { id: 'preview', rotulo: 'Anúncio' }] as const;

/** Produtos + quantidades sem ordem (mesmo critério do hook da capa): mudou → capa zerada. */
const assinaturaCapa = (s: ComponenteSelecionadoKitVirtual[]) =>
  s.map((c) => `${c.candidato.userProductId}:${c.quantidade}`).sort().join('|');
/** Produtos + quantidades NA ORDEM: o título da edge segue a `ordem` (principal primeiro). */
const assinaturaTextoDe = (s: ComponenteSelecionadoKitVirtual[]) =>
  s.map((c) => `${c.candidato.userProductId}:${c.quantidade}`).join('|');

type PedidoPreview = {
  gerarTexto: boolean; assinaturaTexto: string; assinaturaMargem: string;
  /** Último pedido de texto / de margem e abertura do diálogo no momento do pedido (I3). */
  seq: number; seqMargem: number; sessao: number;
};

export function DialogCriarKitVirtual({ open, onOpenChange, refazerDe }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** ADR-0154 D-8: presente só no fluxo de "Refazer kit" (Publicados.tsx) — o diálogo abre já
   *  com a composição/título/descrição/desconto/foto do kit encerrado, em vez de em branco (a
   *  alternativa que o Decisão 8 registra como rejeitada). Ausente = comportamento de sempre,
   *  sem mudança nenhuma. O listing type NÃO é pré-preenchido: a edge o deriva dos componentes
   *  a cada CREATE, senão trocar um componente no Refazer volta a dar `listing_type_mismatch`. */
  refazerDe?: KitVirtualParaRefazer;
}) {
  const qc = useQueryClient();
  const [etapa, setEtapa] = useState<Etapa>('selecionar');
  const [chaveCadastro, setChaveCadastro] = useState('');

  const [searchText, setSearchText] = useState('');
  const [selecionados, setSelecionados] = useState<ComponenteSelecionadoKitVirtual[]>([]);

  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoStoragePath, setFotoStoragePath] = useState<string | null>(null);
  const [fotoMlPictureId, setFotoMlPictureId] = useState<string | null>(null);
  /** Prévia da capa por IA escolhida (upload manual mostra a miniatura do próprio arquivo). */
  const [fotoUrlIA, setFotoUrlIA] = useState<string | null>(null);
  const [uploadingFoto, setUploadingFoto] = useState(false);

  const [descontoPct, setDescontoPct] = useState(0);
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  /** Último texto entregue pela IA (ou herdado no Refazer): diferente dele = editado à mão. */
  const [textoBase, setTextoBase] = useState({ titulo: '', descricao: '' });
  const [tituloPadrao, setTituloPadrao] = useState(false);
  const [gerandoTexto, setGerandoTexto] = useState(false);
  /** Resultado do preview + assinatura financeira do pedido que o gerou (I4). */
  const [previewResultado, setPreviewResultado] = useState<{ r: PreviewKitVirtualResultado; assinaturaMargem: string } | null>(null);
  /** O último recálculo falhou: o resultado guardado foi descartado e só um sucesso novo o repõe (I4). */
  const [margemFalhou, setMargemFalhou] = useState(false);

  // Assinaturas: a do texto pedido decide geração automática; a da capa (sem ordem) decide o
  // reset da foto; a da margem (ordem + preços + desconto) decide recálculo. As "atuais" filtram
  // respostas que chegam tarde.
  const assinaturaTexto = assinaturaTextoDe(selecionados);
  const assinaturaMargem = `${selecionados.map((s) => `${s.candidato.userProductId}:${s.quantidade}:${s.precoAtualML}`).join('|')}#${descontoPct}`;
  const textoPedidoRef = useRef<string | null>(null);
  /** Composição da foto atual — nunca limpa em erro de texto (senão a reentrada perderia a capa). */
  const capaComposicaoRef = useRef<string | null>(null);
  const margemPedidaRef = useRef<string | null>(null);
  const assinaturaTextoAtual = useRef(assinaturaTexto);
  const assinaturaMargemAtual = useRef(assinaturaMargem);
  assinaturaTextoAtual.current = assinaturaTexto;
  assinaturaMargemAtual.current = assinaturaMargem;
  const textoSeq = useRef(0);
  const margemSeq = useRef(0);
  /** Cada abertura incrementa: resposta de uma sessão anterior do diálogo nunca é aplicada. */
  const sessaoRef = useRef(0);
  const [checandoDuplicado, setChecandoDuplicado] = useState(false);
  /** Cada troca de foto incrementa: upload ao Storage que termina depois de outra troca é ignorado. */
  const fotoSeq = useRef(0);

  // Reset ao abrir — mesmo padrão de dialog-criar-kit.tsx: chave nova por sessão de diálogo.
  // `refazerDe` (ADR-0154 D-8) troca o branco de sempre pela composição/título/descrição/
  // desconto/foto do kit que acabou de ser encerrado — e conta como texto já gerado para essa
  // composição (sem geração automática ao entrar na etapa 2).
  useEffect(() => {
    if (!open) return;
    sessaoRef.current++;
    setChecandoDuplicado(false);
    setEtapa('selecionar');
    setChaveCadastro(crypto.randomUUID());
    setSearchText('');
    setUploadingFoto(false);
    setFotoFile(null);
    setFotoUrlIA(null);
    setPreviewResultado(null);
    setMargemFalhou(false);
    setTituloPadrao(false);
    setGerandoTexto(false);
    fotoSeq.current++;
    margemPedidaRef.current = null;

    if (refazerDe) {
      const desc = corrigirRotuloQuantidade(refazerDe.descricao ?? '');
      setSelecionados(refazerDe.componentes);
      setFotoStoragePath(refazerDe.fotoStoragePath);
      setFotoMlPictureId(refazerDe.fotoMlPictureId);
      setDescontoPct(refazerDe.descontoPct);
      setTitulo(refazerDe.titulo);
      setDescricao(desc);
      setTextoBase({ titulo: refazerDe.titulo, descricao: desc });
      textoPedidoRef.current = assinaturaTextoDe(refazerDe.componentes);
      capaComposicaoRef.current = assinaturaCapa(refazerDe.componentes);
    } else {
      setSelecionados([]);
      setFotoStoragePath(null);
      setFotoMlPictureId(null);
      setDescontoPct(0);
      setTitulo('');
      setDescricao('');
      setTextoBase({ titulo: '', descricao: '' });
      textoPedidoRef.current = null;
      capaComposicaoRef.current = null;
    }
    // refazerDe só é lido nesta abertura (chave nova de diálogo); incluí-lo nas deps re-rodaria
    // o reset a cada render do pai que passe um objeto inline novo, apagando edição em curso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const chaveBusca = ['kit-virtual-busca-componentes', effectiveOrgId()];
  const buscaQuery = useQuery({
    queryKey: chaveBusca,
    queryFn: async () => {
      const novo = await buscarComponentesKitVirtual();
      const anterior = qc.getQueryData<ResultadoBuscarComponentesKitVirtual>(chaveBusca);
      // Atualização parcial não pode sumir com produto que a lista anterior já mostrava.
      return novo.listaIncompleta && anterior ? somarBuscas(anterior, novo) : novo;
    },
    enabled: open,
    // Reabrir o diálogo em seguida não refaz a varredura inteira no ML; preço segue editável.
    staleTime: 2 * 60_000,
    // A varredura completa custa ~5 s por página de 50 no ML: manter a lista em memória entre
    // aberturas para a reabertura mostrar na hora (o refetch roda por trás, sem skeleton).
    gcTime: 30 * 60_000,
  });

  // O ML corta a lista geral de conta grande sem avisar; o termo digitado é consultado lá quando
  // a digitação para, e o achado soma à lista. O filtro local segue respondendo na hora.
  const termo = searchText.trim();
  const [termoML, setTermoML] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTermoML(termo.length >= 3 ? termo : ''), termo ? 500 : 0);
    return () => clearTimeout(t);
  }, [termo]);
  const termoQuery = useQuery({
    queryKey: [...chaveBusca, termoML],
    queryFn: () => buscarComponentesKitVirtual(termoML),
    enabled: open && termoML !== '',
    staleTime: 2 * 60_000,
  });
  const buscandoTermo = termo.length >= 3 && (termo !== termoML || termoQuery.isFetching);
  const lista = somarTermo(buscaQuery.data, termoML ? termoQuery.data : undefined);

  // O que o ML achou para ESTE termo entra sem passar pelo filtro (o cadastro local pode faltar).
  const achadosDoTermo = new Set(termo === termoML && termoQuery.data
    ? [...termoQuery.data.elegiveis, ...termoQuery.data.inelegiveis].map((c) => c.userProductId) : []);
  const filtroLocal = normalizarParaBusca(searchText).split(/\s+/).filter(Boolean);
  const casaFiltro = (c: ComponenteCandidatoKitVirtual) => {
    if (filtroLocal.length === 0 || achadosDoTermo.has(c.userProductId)) return true;
    const alvo = normalizarParaBusca(`${c.title} ${c.codigo ?? ''} ${c.codigoPai ?? ''} ${c.itemId ?? ''}`);
    return filtroLocal.every((p) => alvo.includes(p));
  };
  const elegiveisVisiveis = (lista?.elegiveis ?? []).filter(casaFiltro);
  const inelegiveisVisiveis = (lista?.inelegiveis ?? []).filter(casaFiltro);

  // Busca sem filtro (a que roda ao abrir) sem nenhum elegível e tudo recusado por categoria
  // (DISABLED_DOMAIN do ML — roupa/moda): a conta não tem o que pôr em Kit Virtual, avisa já.
  const erroBusca = buscaQuery.error ?? (termoML ? termoQuery.error : null);
  const inelegiveisBusca = buscaQuery.data?.inelegiveis ?? [];
  const listaIncompleta = buscaQuery.data?.listaIncompleta === true;
  const categoriaBloqueada = !listaIncompleta && buscaQuery.data?.elegiveis.length === 0
    && inelegiveisBusca.length > 0
    && inelegiveisBusca.every((c) => c.reasons.some((r) => r.id.startsWith('DISABLED_DOMAIN')));

  // ── Composição ────────────────────────────────────────────────────────────────────────
  function adicionar(c: ComponenteCandidatoKitVirtual) {
    setSelecionados((prev) => {
      if (prev.length >= 6 || prev.some((s) => s.candidato.userProductId === c.userProductId)) return prev;
      // Preço vem da própria edge (lido do ML, service_role/org-scoped); sem ele o campo nasce
      // zerado e editável — nunca um default silencioso (o operador confirma antes de avançar).
      return [...prev, { candidato: c, quantidade: 1, precoAtualML: c.precoAtualML ?? 0 }];
    });
  }
  function remover(userProductId: string) {
    setSelecionados((prev) => prev.filter((s) => s.candidato.userProductId !== userProductId));
  }
  function alterarQuantidade(userProductId: string, quantidade: number) {
    const q = Math.min(10, Math.max(1, Math.round(quantidade) || 1));
    setSelecionados((prev) => prev.map((s) => (s.candidato.userProductId === userProductId ? { ...s, quantidade: q } : s)));
  }
  function alterarPreco(userProductId: string, preco: number) {
    const p = Number.isFinite(preco) && preco >= 0 ? preco : 0;
    setSelecionados((prev) => prev.map((s) => (s.candidato.userProductId === userProductId ? { ...s, precoAtualML: p } : s)));
  }
  function tornarPrincipal(userProductId: string) {
    setSelecionados((prev) => {
      const idx = prev.findIndex((s) => s.candidato.userProductId === userProductId);
      if (idx <= 0) return prev;
      const novo = [...prev];
      const [item] = novo.splice(idx, 1);
      novo.unshift(item);
      return novo;
    });
  }

  // ── Capa ──────────────────────────────────────────────────────────────────────────────
  // O hook fica aqui (não na etapa 2): voltar à etapa 1 não pode perder a candidata nem o request_id.
  const componentesCapa = selecionados.map((s) => ({
    userProductId: s.candidato.userProductId, itemId: s.candidato.itemId ?? '', quantidade: s.quantidade, rotulo: s.candidato.title,
  }));
  const capa = useCapaKitVirtual(componentesCapa, open);
  const capaHabilitada = selecionados.length > 0 && selecionados.every((s) => !!s.candidato.itemId);
  const { data: modulos } = useModulosHabilitados();
  const capaIADisponivel = capaHabilitada && !!modulos?.includes('imagem_ia');

  /** Toda troca de capa zera arquivo, path e picture id JUNTOS — picture id velho nunca viaja com foto nova. */
  function trocarFoto(path: string | null, file: File | null, urlIA: string | null = null) {
    fotoSeq.current++;
    setFotoFile(file);
    setFotoStoragePath(path);
    setFotoMlPictureId(null);
    setFotoUrlIA(urlIA);
    setUploadingFoto(false);
  }

  async function handleEscolherFoto(file: File | null) {
    trocarFoto(null, file);
    if (!file) return;
    capa.descartar(); // arquivo manual vence a candidata da IA
    const seq = fotoSeq.current;
    setUploadingFoto(true);
    try {
      const { data: ud } = await supabase.auth.getUser();
      const userId = ud.user?.id;
      const orgId = effectiveOrgId();
      if (!userId || !orgId) throw new Error('Sem sessão');
      const storageOwner = storageOwnerForUpload(userId, orgId, useSupportStore.getState().context?.scope ?? null);
      const path = buildStoragePath(storageOwner, `kit-virtual-${chaveCadastro}`, file.name);
      await uploadFile('imagens', path, file);
      if (seq !== fotoSeq.current) return;
      setFotoStoragePath(path);
    } catch (e) {
      if (seq !== fotoSeq.current) return;
      toast.error('Falha ao enviar a foto do kit', { description: e instanceof Error ? e.message : String(e) });
      setFotoFile(null);
    } finally {
      if (seq === fotoSeq.current) setUploadingFoto(false);
    }
  }

  function usarCapaIA(path: string) {
    trocarFoto(path, null, capa.estado.fase === 'candidata' ? capa.estado.url : null);
  }

  // ADR-0154 D-5/ADR-0033: sobe a foto ao ML assim que ela assenta no Storage, não no publicar —
  // a propagação é assíncrona. Best-effort: falha aqui NÃO trava o diálogo, `criar-kit-virtual`
  // reusa o `foto_storage_path` e faz o upload no publicar (rede de segurança).
  //
  // `fotoMlPictureId` truthy já bloqueia: cobre o Refazer (ADR-0154 regra 3) — o path reusado
  // chega junto com o picture id antigo e reenviar a mesma imagem só atrasaria a propagação.
  // Toda troca de foto zera o picture id (`trocarFoto`), e o cleanup descarta a resposta da
  // subida da foto anterior.
  useEffect(() => {
    if (!fotoStoragePath || fotoMlPictureId) return;
    let cancelado = false;
    subirFotoKitVirtualEdge(fotoStoragePath).then((r) => {
      if (cancelado) return;
      if (r.ok) setFotoMlPictureId(r.pictureId);
      else console.warn('kit_virtual_subir_foto_ml_falhou', r.mensagem);
    });
    return () => { cancelado = true; };
  }, [fotoStoragePath, fotoMlPictureId]);

  const principal = selecionados[0] ?? null;
  // categoria_ml_id vem direto do candidato (a própria edge já leu do ML) — sem ele, o produto
  // não pode liderar a composição, porque preview-kit-virtual exige categoria_ml_id do principal.
  const categoriaMlIdPrincipal = principal?.candidato.categoriaMlId ?? null;
  const avisoKitVinculado = selecionados.some((s) => s.candidato.kitMultiplicador != null);

  const quantidadesValidas = selecionados.every((s) => s.quantidade >= 1 && s.quantidade <= 10);
  const precosValidos = selecionados.every((s) => s.precoAtualML > 0);
  const composicaoValida = selecionados.length >= 2 && selecionados.length <= 6 && quantidadesValidas;
  const fotoValida = !!fotoStoragePath && !uploadingFoto;
  // A foto NÃO trava o avanço (ela é escolhida na etapa 2); Decisão 5 exige foto só pra PUBLICAR.
  const podeAvancar = composicaoValida && precosValidos && !!categoriaMlIdPrincipal;

  // Kit duplicado barrado já aqui (a edge recusa de novo ao publicar): sem preencher a etapa 2 à toa.
  // Resposta de uma abertura anterior do diálogo (fechou/reabriu durante a consulta) é descartada.
  async function avancar() {
    const sessao = sessaoRef.current;
    setChecandoDuplicado(true);
    try {
      const igual = await buscarKitIgualPublicado(
        selecionados.map((s) => ({ userProductId: s.candidato.userProductId, quantidade: s.quantidade })),
      );
      if (sessao !== sessaoRef.current) return;
      if (igual) {
        toast.error('Já existe um kit igual a este', {
          description: `${igual} tem os mesmos produtos e quantidades. Encerre o atual em Publicados antes de criar outro.`,
        });
        return;
      }
      setEtapa('preview');
    } finally {
      if (sessao === sessaoRef.current) setChecandoDuplicado(false);
    }
  }

  // ── Preview (texto IA + margem) ───────────────────────────────────────────────────────
  const previewMutation = useMutation({
    mutationFn: (p: PedidoPreview & { input: Parameters<typeof previewKitVirtual>[0] }) => previewKitVirtual(p.input),
    // Roda para TODA execução (TanStack v5): cada resposta só vale se for o último pedido do seu tipo, na
    // mesma abertura e com a assinatura atual — A → B → A deixaria a 1ª resposta de A passar pela assinatura (I3).
    onSuccess: (r, p) => {
      if (p.sessao !== sessaoRef.current) return;
      if (p.seqMargem === margemSeq.current && p.assinaturaMargem === assinaturaMargemAtual.current) {
        setPreviewResultado({ r, assinaturaMargem: p.assinaturaMargem });
        setMargemFalhou(false);
      }
      // Só um pedido de texto mexe em título/descrição; recálculo de desconto nunca sobrescreve.
      if (p.gerarTexto && p.seq === textoSeq.current && p.assinaturaTexto === assinaturaTextoAtual.current) {
        const desc = r.descricao ?? '';
        setTitulo(r.titulo);
        setDescricao(desc);
        setTextoBase({ titulo: r.titulo, descricao: desc });
        setTituloPadrao(!r.tituloGeradoPorIA);
      }
    },
    onError: (err, p) => {
      if (p.sessao !== sessaoRef.current) return;
      // Falha do último recálculo invalida o resultado guardado: voltar à assinatura dele não pode
      // ressuscitar o líquido antigo (0% ok → 5% falha → 0% falha mostraria o 0% de novo).
      if (p.seqMargem === margemSeq.current) {
        setPreviewResultado(null);
        setMargemFalhou(true);
      }
      // Texto que falhou NÃO volta a ser gerado sozinho (sobrescreveria o que o operador escreveu):
      // o retry é o "Regerar", que confirma se houver edição. A margem tenta de novo no próximo ajuste.
      if (margemPedidaRef.current === p.assinaturaMargem) margemPedidaRef.current = null;
      toast.error('Falha ao calcular o preview do kit', { description: err instanceof Error ? err.message : String(err) });
    },
    onSettled: (_r, _e, p) => {
      if (p.sessao === sessaoRef.current && p.gerarTexto && p.seq === textoSeq.current) setGerandoTexto(false);
    },
  });

  function pedirPreview(gerarTexto: boolean) {
    margemPedidaRef.current = assinaturaMargem;
    if (gerarTexto) {
      textoPedidoRef.current = assinaturaTexto; // vale também para o Regerar
      setGerandoTexto(true);
    }
    previewMutation.mutate({
      gerarTexto, assinaturaTexto, assinaturaMargem, seq: gerarTexto ? ++textoSeq.current : textoSeq.current,
      seqMargem: ++margemSeq.current, sessao: sessaoRef.current,
      input: {
        componentes: selecionados.map((s, i) => ({
          ordem: i,
          userProductId: s.candidato.userProductId,
          quantidade: s.quantidade,
          precoAtualML: s.precoAtualML,
          custo: s.candidato.custo,
          origem: s.candidato.origem,
          titulo: s.candidato.title,
          kitMultiplicador: s.candidato.kitMultiplicador,
        })),
        descontoPct: pctParaFracaoDesconto(descontoPct),
        categoriaMlIdPrincipal: categoriaMlIdPrincipal!,
        gerarDescricao: gerarTexto,
      },
    });
  }

  // Entrar na etapa 2: produtos/qtd mudaram → capa zerada; composição ou ordem mudou → texto IA
  // (título + descrição, já com a margem); só preço mudou → só a margem; nada → nenhuma chamada.
  useEffect(() => {
    if (etapa !== 'preview') return;
    const capaAtual = assinaturaCapa(selecionados);
    if (capaAtual !== capaComposicaoRef.current) {
      capaComposicaoRef.current = capaAtual;
      trocarFoto(null, null);
    }
    if (assinaturaTexto !== textoPedidoRef.current) {
      // Texto da composição anterior não pode sobreviver a uma falha da IA (publicaria título errado).
      setTitulo('');
      setDescricao('');
      setTextoBase({ titulo: '', descricao: '' });
      setTituloPadrao(false);
      setPreviewResultado(null);
      pedirPreview(true);
    } else if (assinaturaMargem !== margemPedidaRef.current) {
      setPreviewResultado(null);
      pedirPreview(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etapa]);

  // Ajuste de desconto na etapa 2: só margem, debounced.
  useEffect(() => {
    if (etapa !== 'preview' || assinaturaMargem === margemPedidaRef.current) return;
    const t = setTimeout(() => pedirPreview(false), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [descontoPct]);

  const criarMutation = useMutation({
    mutationFn: () => criarKitVirtualEdge({
      chaveCadastro,
      titulo,
      descricao: descricao.trim() || null,
      fotoStoragePath,
      fotoMlPictureId,
      componentes: selecionados.map((s) => ({
        userProductId: s.candidato.userProductId,
        quantidade: s.quantidade,
        descontoPct: pctParaFracaoDesconto(descontoPct),
        itemExternoId: s.candidato.itemId,
        codigo: s.candidato.codigo,
        codigoPai: s.candidato.codigoPai,
      })),
    }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error('Falha ao criar kit', { description: r.mensagem ?? r.motivo ?? 'Motivo não informado.' });
        return;
      }
      toast.success(r.jaExistia ? 'Kit já publicado — reenvio sem alterações' : 'Kit criado e publicado no Mercado Livre');
      qc.invalidateQueries({ queryKey: QK.publicados });
      onOpenChange(false);
    },
    onError: (err) => {
      toast.error('Falha ao criar kit', { description: err instanceof Error ? err.message : String(err) });
    },
  });

  // I4: só vale o resultado da composição + preços + quantidades + desconto ATUAIS — durante o recálculo ou
  // depois de ele falhar, margem e "No kit" somem em vez de mostrar o líquido do desconto anterior.
  const previewAtual = previewResultado?.assinaturaMargem === assinaturaMargem ? previewResultado.r : null;

  const somaComponentes = selecionados.reduce((t, s) => t + s.precoAtualML * s.quantidade, 0);
  const precoEstimado = round2(somaComponentes * (1 - descontoPct / 100));
  const podePublicar = composicaoValida && precosValidos && fotoValida && !!categoriaMlIdPrincipal
    && titulo.trim().length > 0 && titulo.trim().length <= TITULO_MAX_KIT_VIRTUAL && !gerandoTexto && !criarMutation.isPending;

  const secaoCapa = (
    <div className="flex flex-col gap-3">
      <GerarCapaKitVirtual
        estado={capa.estado}
        itens={componentesCapa.map(({ rotulo, quantidade }) => ({ rotulo, quantidade }))}
        onGerar={capa.gerar} onUsar={usarCapaIA} onDescartar={capa.descartar}
        habilitado={capaHabilitada}
      />
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">
          {capaIADisponivel ? 'Ou envie uma foto' : 'Foto do kit'}<span className="text-destructive"> *</span>
        </span>
        {fotoUrlIA && fotoStoragePath ? (
          <div className="flex h-20 items-center gap-2 rounded-md border border-primary/20 bg-primary/5 p-2">
            <img src={fotoUrlIA} alt="Capa do kit escolhida" className="size-14 shrink-0 rounded-md bg-background object-contain ring-1 ring-border" />
            <span className="flex flex-1 items-center gap-1 text-xs text-success">
              <Sparkles aria-hidden className="size-3" /> capa gerada por IA em uso
            </span>
            <Button type="button" variant="ghost" size="sm" className="h-6 shrink-0 px-1.5 text-xs" onClick={() => trocarFoto(null, null)}>
              Trocar
            </Button>
          </div>
        ) : (
          <CampoFoto
            id="kv-foto"
            ariaLabel="Foto do kit"
            arquivo={fotoFile}
            enviada={!!fotoStoragePath}
            opcional={false}
            onEscolher={handleEscolherFoto}
            onTrocar={() => trocarFoto(null, null)}
          />
        )}
        {uploadingFoto && <span className="text-xs text-muted-foreground">Enviando foto…</span>}
        {!fotoStoragePath && !uploadingFoto && (
          <span className="text-xs text-muted-foreground">
            Obrigatória (ADR-0154 D-5) — o kit não publica com a foto de um componente.
          </span>
        )}
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(v) => !criarMutation.isPending && onOpenChange(v)}>
      <DialogContent
        processando={criarMutation.isPending}
        rotuloProcessando="Publicando kit virtual"
        className="flex max-h-[85vh] w-full max-w-[calc(100vw-2rem)] flex-col p-0 sm:max-w-4xl"
      >
        {/* Rolagem num filho: no próprio Content o raio da borda (processando) rolaria junto. */}
        <div className="grid min-h-0 gap-4 overflow-y-auto p-4">
        <DialogHeader>
          <DialogTitle>Criar Kit Virtual</DialogTitle>
          <DialogDescription>
            {etapa === 'selecionar'
              ? 'Escolha de 2 a 6 produtos distintos e defina as quantidades.'
              : 'Confira e ajuste o kit antes de publicar — é a revisão inteira, não passa por outra tela.'}
          </DialogDescription>
        </DialogHeader>

        <EtapasKit atual={etapa} etapas={ETAPAS} />

        {etapa === 'selecionar' && categoriaBloqueada ? (
          <div role="alert" className="flex flex-col gap-1 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
            <p className="font-medium">O Mercado Livre não aceita Kit Virtual na categoria dos seus produtos.</p>
            <p className="text-xs">
              Roupas e moda não podem ser vendidas em Kit Virtual. Para montar kit de roupa com todos os
              tamanhos, use <strong>Criar kit</strong> na linha do anúncio (kit com variação).
            </p>
          </div>
        ) : etapa === 'selecionar' ? (
          <div className="flex flex-col gap-4">
            {lista?.listaIncompleta && (
              <div role="status" className="flex items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning/10 p-2 text-xs text-warning">
                <span>Lista incompleta: o Mercado Livre parou de devolver produtos antes do fim.</span>
                <Button
                  type="button" variant="outline" size="sm" className="h-7 shrink-0 px-2"
                  disabled={buscaQuery.isFetching || termoQuery.isFetching}
                  onClick={() => { void buscaQuery.refetch(); if (termoML) void termoQuery.refetch(); }}
                >
                  {buscaQuery.isFetching ? 'Buscando…' : 'Tentar de novo'}
                </Button>
              </div>
            )}
            <ListaComponentesKitVirtual
              searchText={searchText}
              onSearchTextChange={setSearchText}
              carregando={buscaQuery.isLoading && elegiveisVisiveis.length + inelegiveisVisiveis.length === 0}
              buscandoTermo={buscandoTermo}
              erro={erroBusca instanceof Error ? erroBusca.message : null}
              elegiveis={elegiveisVisiveis}
              inelegiveis={inelegiveisVisiveis}
              selecionados={selecionados}
              onAdicionar={adicionar}
              onRemover={remover}
              onAlterarQuantidade={alterarQuantidade}
              onAlterarPreco={alterarPreco}
              onTornarPrincipal={tornarPrincipal}
            />

            {avisoKitVinculado && (
              <div role="status" className="rounded-md border border-warning/30 bg-warning/10 p-2 text-xs text-warning">
                Um dos componentes é um kit vinculado (ADR-0151) — a cadeia de estoque tem três
                níveis (produto-base → kit vinculado → este kit virtual).
              </div>
            )}

            {principal && !categoriaMlIdPrincipal && (
              <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
                &quot;{principal.candidato.title}&quot; não pode ser o principal — o Mercado Livre não
                devolveu a categoria dele. Torne outro item principal ou remova este.
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <PreviewKitVirtual
              capa={secaoCapa}
              componentes={selecionados}
              titulo={titulo}
              onTituloChange={setTitulo}
              descricao={descricao}
              onDescricaoChange={setDescricao}
              onRegerar={() => pedirPreview(true)}
              regerando={gerandoTexto}
              textoEditado={titulo !== textoBase.titulo || descricao !== textoBase.descricao}
              tituloPadrao={tituloPadrao}
              descontoPct={descontoPct}
              onDescontoPctChange={setDescontoPct}
              precoEstimado={precoEstimado}
              resultado={previewAtual}
              carregando={previewMutation.isPending && !previewAtual}
              margemIndisponivel={margemFalhou}
              avisoKitVinculado={avisoKitVinculado}
            />
            <RecebeAvulsoKitVirtual
              componentes={selecionados}
              liquidoKit={previewAtual?.margem.ok ? previewAtual.margem.liquido : null}
            />
            <p className="text-xs text-muted-foreground">O kit vai direto para o Mercado Livre — esta tela é a revisão.</p>
          </div>
        )}

        <DialogFooter>
          {etapa === 'selecionar' ? (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button disabled={!podeAvancar || checandoDuplicado} onClick={avancar}>
                {checandoDuplicado ? 'Verificando…' : 'Avançar'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setEtapa('selecionar')} disabled={criarMutation.isPending}>
                Voltar
              </Button>
              <Button disabled={!podePublicar} onClick={() => criarMutation.mutate()}>
                {criarMutation.isPending ? 'Publicando…' : 'Publicar kit'}
              </Button>
            </>
          )}
        </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
