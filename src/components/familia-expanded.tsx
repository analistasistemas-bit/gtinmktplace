import { useEffect, useRef, useState } from 'react';
import { Camera, Sparkles, Trash2, AlertTriangle, CheckCircle2, ChevronDown, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { StatusPill } from '@/components/ui/status-pill';
import { useQueryClient } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { VariacaoCard } from '@/components/variacao-card';
import { PublicarCoresNovas } from '@/components/publicar-cores-novas';
import { StatusInline, type SaveStatus } from '@/components/status-inline';
import { FotoCapaFamilia } from '@/components/foto-capa-familia';
import { PainelAnalise } from '@/components/painel-analise';
import { CardCategoria } from '@/components/card-categoria';
import { CampoModelo } from '@/components/campo-modelo';
import {
  useUpdateVariacaoPreco,
  useUpdateVariacaoCor,
  useUpdateVariacaoGtin,
  useUpdateFamiliaTitulo,
  useUpdateFamiliaDescricao,
  useRegenerarCopy,
  useUpdateVariacaoPrincipal,
} from '@/hooks/useFamiliaMutations';
import { subirCapaFamilia, removerCapaFamilia, subirCapa2Familia, removerCapa2Familia, subirCapa3Familia, removerCapa3Familia } from '@/lib/upload-imagens';
import { setVariacaoExcluida } from '@/lib/publicar';
import { casadaNoMl, criticasVariacao, familiaExigeCor, familiaExigeFotoPorVariacao, familiaProdutoSimples } from '@/lib/publicavel';
import { metragemDivergente, palavrasForaDoTitulo } from '@/lib/conferencia-titulo';
import { variacoesParaRevisao, agruparRevisaoUpdate } from '@/lib/revisao-variacoes';
import { alvosAplicarPreco, exigeDivisaoUpdate, familiaEhUP } from '@/lib/grupos-preco';
import { cn } from '@/lib/utils';
import { fmtBRL } from '@/lib/formato';
import { useImageUrl, invalidarImagem } from '@/hooks/useImageUrl';
import { useAliquotas } from '@/hooks/useConfiguracoes';
import { usePodeCriarKit } from '@/hooks/useOperacoes';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import { useKitsVariacao } from '@/hooks/useKitsVariacao';
import { useKitsDoProduto } from '@/hooks/useKitsDoProduto';
import { DialogCriarKit } from '@/components/kit/dialog-criar-kit';
import { TITULO_MAX_KIT as TITULO_MAX_ML, type BaseParaKit } from '@/lib/kit';
import { QK } from '@/lib/queries';
import type { Familia } from '@/lib/tipos-dominio';

// ADR-0151 D-2/D-4: pré-preenchimento do preview a partir da família ainda em Revisão (sem
// ml_item_id). Kit vinculado só existe para produto de UMA variação (D-10) — mesmo padrão de
// `baseParaKit` em Publicados.tsx, mas o preço-base aqui É `precoPublicacao` (não há "preço
// publicado real" ainda: a família não foi ao ar).
function baseParaKit(f: Familia): BaseParaKit {
  const v = f.variacoes[0];
  return {
    codigoPai: f.codigoPai,
    titulo: f.titulo,
    descricao: f.descricao,
    preco: v?.precoPublicacao ?? v?.preco ?? 0,
    precoMinimo: v?.preco ?? null,
    custo: v?.custo ?? null,
    pesoGramas: v?.pesoGramas ?? null,
    alturaCm: v?.alturaCm ?? null,
    larguraCm: v?.larguraCm ?? null,
    comprimentoCm: v?.comprimentoCm ?? null,
    fotoPath: f.capaStoragePath ?? v?.fotoPath ?? null,
    estoque: v?.estoque ?? null,
    categoriaMlId: f.categoriaMlId,
    categoriaNome: f.categoriaNome,
    origem: f.origem ?? null,
  };
}

const FLASH_MS = 2000;

/** Decide se escolher "Não, só esta cor" no prompt de preço exigiria dividir um anúncio já
 *  publicado (ADR-0078 invariante #4) — simula o efeito de "Não" (só a `codigo` editada muda,
 *  as demais ficam como publicadas hoje) e delega a `exigeDivisaoUpdate`. Troca a copy do
 *  diálogo (F2b, achado do review). Exportada para teste sem precisar renderizar o componente. */
export function exigeDivisaoSeNaoAplicar(
  familia: Pick<Familia, 'operacao' | 'variacoes'>,
  codigo: string,
  novoPreco: number,
): boolean {
  return exigeDivisaoUpdate({
    operacao: familia.operacao,
    variacoes: familia.variacoes.map((x) =>
      x.codigo === codigo ? { ...x, precoPublicacao: novoPreco } : x,
    ),
  });
}

interface FamiliaExpandedProps {
  familia: Familia;
  focoCodigo?: string | null;
  onFocoConcluido?: () => void;
  ocultarSemEstoque?: boolean;
  /** Outra família nova do lote tem o mesmo título (ADR-0198). */
  tituloRepetido?: boolean;
  /** Lote do "Adicionar variação" (`lotes.origem='manual'`, ADR-0129): cor já publicada não pode ser desmarcada. */
  adicionarVariacao?: boolean;
}

export function FamiliaExpanded({ familia, focoCodigo, onFocoConcluido, ocultarSemEstoque = false, tituloRepetido = false, adicionarVariacao = false }: FamiliaExpandedProps) {
  const [titulo, setTitulo] = useState(familia.titulo);
  const [descricao, setDescricao] = useState(familia.descricao);
  const [variacoes, setVariacoes] = useState(familia.variacoes);

  // Lote manual #21 (22/08): o cadastro pela Viabilidade cai na Revisão ANTES de o
  // process-familia terminar. O estado local acima nasce do snapshot pré-IA e, sem resync,
  // a tela mostra título/descrição crus e "sem preço" para sempre — e o onBlur salvava o
  // snapshot velho por cima da copy da IA, marcando *_editado_pelo_operador. Só é edição
  // do operador o que ele DIGITOU (dirty via onChange); campo não-sujo segue o servidor.
  const tituloDirty = useRef(false);
  const descricaoDirty = useRef(false);
  const precosDirty = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!tituloDirty.current) setTitulo(familia.titulo);
  }, [familia.titulo]);
  useEffect(() => {
    if (!descricaoDirty.current) setDescricao(familia.descricao);
  }, [familia.descricao]);
  // Mesmo padrão de MERGE do corOrigemKey abaixo: só precoPublicacao, por código, e só em
  // linha que o operador não editou — preserva cor/GTIN/preço locais ainda não salvos.
  const precosKey = familia.variacoes.map((v) => `${v.codigo}:${v.precoPublicacao ?? ''}`).join('|');
  useEffect(() => {
    setVariacoes((vs) => vs.map((v) => {
      if (precosDirty.current.has(v.codigo)) return v;
      const servidor = familia.variacoes.find((x) => x.codigo === v.codigo);
      return servidor && servidor.precoPublicacao !== v.precoPublicacao
        ? { ...v, precoPublicacao: servidor.precoPublicacao } : v;
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [precosKey]);
  // D15: a marca "preço fixado" só muda no servidor (salvar preço / "Voltar ao automático" →
  // invalidate). Sem este merge o selo do VariacaoCard ficaria preso ao snapshot inicial.
  const fixadosKey = familia.variacoes.map((v) => `${v.codigo}:${v.editadoPeloOperador ? 1 : 0}`).join('|');
  useEffect(() => {
    setVariacoes((vs) => vs.map((v) => {
      const servidor = familia.variacoes.find((x) => x.codigo === v.codigo);
      return servidor && servidor.editadoPeloOperador !== v.editadoPeloOperador
        ? { ...v, editadoPeloOperador: servidor.editadoPeloOperador } : v;
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixadosKey]);

  // Re-sincroniza o estado local quando o servidor altera a FOTO de alguma variação
  // (upload pela câmera → invalidate → refetch). Sem isso, o estado local — inicializado
  // só uma vez — ignora a foto nova e a linha continua "sem foto". Chaveado apenas por
  // código+foto p/ não descartar edições locais de cor/preço/GTIN ainda não salvas.
  const fotosKey = familia.variacoes.map((v) => `${v.codigo}:${v.fotoPath ?? ''}`).join('|');
  useEffect(() => {
    setVariacoes(familia.variacoes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fotosKey]);

  // corOrigem muda como efeito colateral do PRÓPRIO operador digitando no input de cor
  // (salva com debounce de 600ms) — um replace total aqui (como o de fotosKey acima)
  // reverteria o texto que ele está digitando na mesma linha, e não é raro: qualquer
  // invalidate de QK.familias (realtime, process-familia gravando status) muda a chave.
  // Por isso é MERGE — só o campo corOrigem é atualizado por código, preservando cor/
  // preço/GTIN locais ainda não salvos em qualquer linha, inclusive a que mudou.
  const corOrigemKey = familia.variacoes.map((v) => `${v.codigo}:${v.corOrigem ?? ''}`).join('|');
  useEffect(() => {
    setVariacoes((vs) => vs.map((v) => {
      const servidor = familia.variacoes.find((x) => x.codigo === v.codigo);
      return servidor ? { ...v, corOrigem: servidor.corOrigem } : v;
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corOrigemKey]);

  const [tituloStatus, setTituloStatus] = useState<SaveStatus>(undefined);
  const [descricaoStatus, setDescricaoStatus] = useState<SaveStatus>(undefined);
  const [precoStatuses, setPrecoStatuses] = useState<Record<string, SaveStatus>>({});
  const [corStatuses, setCorStatuses] = useState<Record<string, SaveStatus>>({});
  const [gtinStatuses, setGtinStatuses] = useState<Record<string, SaveStatus>>({});
  // Abre/fecha cada seção da Revisão (Cores novas / Reposição). Ausente = aberta.
  const [secoesAbertas, setSecoesAbertas] = useState<Record<string, boolean>>({});
  // ADR-0078 F2: edição de preço pergunta "aplicar às demais?" em vez de replicar no automático.
  // exigeDivisaoSeNao: escolher "Não" faria essa família (UPDATE já publicado) exigir dividir
  // o anúncio no ar (ADR-0078 invariante #4) — troca a copy do diálogo (F2b, achado do review).
  const [promptPreco, setPromptPreco] = useState<{ codigo: string; preco: number; exigeDivisaoSeNao: boolean } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const [trocando, setTrocando] = useState(false);
  const qc = useQueryClient();
  const { data: capaUrl } = useImageUrl(familia.capaStoragePath ?? familia.fotoCapaPath);
  const { data: capa2Url } = useImageUrl(familia.capa2StoragePath);
  const inputCapa2Ref = useRef<HTMLInputElement>(null);
  const [trocandoCapa2, setTrocandoCapa2] = useState(false);
  const { data: capa3Url } = useImageUrl(familia.capa3StoragePath);
  const inputCapa3Ref = useRef<HTMLInputElement>(null);
  const [trocandoCapa3, setTrocandoCapa3] = useState(false);
  // Pendência de remoção de foto por slot — sem isso, clicar duas vezes no "Remover" disparava
  // duas remoções (nenhum estado travava o botão nem o AlertDialog fechava só depois da resposta).
  const [removendoFoto, setRemovendoFoto] = useState<'capa' | 'capa2' | 'capa3' | null>(null);
  const [removerCapaAberto, setRemoverCapaAberto] = useState(false);
  const [removerCapa2Aberto, setRemoverCapa2Aberto] = useState(false);
  const [removerCapa3Aberto, setRemoverCapa3Aberto] = useState(false);
  const updatePrincipal = useUpdateVariacaoPrincipal(familia.loteId);
  const exigeCor = familiaExigeCor(familia);
  // Só produto simples: em família de cores o nome do pai traz código e "CORES", e o aviso viraria ruído.
  const foraDoTitulo = familiaProdutoSimples(familia) ? palavrasForaDoTitulo(familia.nomePai, titulo) : [];
  const tituloExcedeLimite = titulo.length > TITULO_MAX_ML;
  const avisoMetragem = familia.operacao === 'CREATE' ? metragemDivergente(familia) : null;
  const exigeFoto = familiaExigeFotoPorVariacao(familia);
  // Imposto por origem (ADR-0055): mesma alíquota do card "Análise para publicação"
  // (painel-analise.tsx), para o semáforo por variação não divergir do badge do topo.
  const { data: aliquotas } = useAliquotas();
  const aliquotaPct = familia.origem === 'importado' ? (aliquotas?.importado ?? 16) : (aliquotas?.nacional ?? 8);

  // ADR-0151 D-2: gatilho "Criar kits" na Revisão (pré-publicação) — mesmo diálogo da Task 7
  // (Publicados). A edge resolve o sequenciamento sozinha: base sem ml_item_id → não encadeia
  // agora, publish-familia-ml reclama e enfileira os kits assim que o CREATE da base confirmar.
  const podeCriarKit = usePodeCriarKit();
  const { data: modulosHabilitados } = useModulosHabilitados();
  const temModuloEstoque = !!modulosHabilitados?.includes('estoque');
  // Badge "N kits aguardando" fica no card sempre visível (Revisao.tsx), não aqui — aqui
  // só precisamos da lista de tamanhos já criados p/ desabilitar o checkbox no diálogo.
  const { data: kitsVinculados } = useKitsDoProduto(familia.codigoPai, true);
  const [kitDialogAberto, setKitDialogAberto] = useState(false);
  // D-10: kit vinculado só existe pra produto de UMA cor — TODAS as linhas de `variacoes`
  // contam (sem filtrar excluída_da_publicação), mesmo sinal que a edge usa pra recusar
  // base_multivariacao (fix 60bebf91).
  const temVariacaoDeCor = familia.variacoes.length > 1;
  // D-10/D-4: este card É um kit (caminho de recuperação — kit falho vira card comum na
  // Revisão, ADR-0151 Decisão 4) — não pode virar base de um kit-de-kit.
  const ehKitVinculado = !!familia.kitBaseCodigoPai;
  // ADR-0200: a família de um kit com variação (mesmo de 1 SKU só) também não vira base de kit vinculado.
  const { data: kitsVariacao } = useKitsVariacao(!!modulosHabilitados?.includes('kit_variacao'));
  const ehKitVariacao = !!kitsVariacao?.some((k) => k.codigoPaiKit === familia.codigoPai);
  const motivoCriarKitDesabilitado = !podeCriarKit
    ? 'Sem permissão para criar kits. Peça a um administrador.'
    : !temModuloEstoque
      ? 'Kit vinculado exige o módulo Estoque habilitado.'
      : ehKitVinculado
        ? 'Este anúncio já é um kit vinculado.'
        : ehKitVariacao
          ? 'Este anúncio já é um kit com variação.'
        : temVariacaoDeCor
          ? 'Kit vinculado só existe para produto sem variação de cor.'
          : familia.status !== 'pronto'
            ? 'A família precisa estar pronta na Revisão antes de criar kits.'
            : undefined;
  const kitsExistentes = kitsVinculados ?? [];
  const corSaveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const timers = corSaveTimers.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const updateTitulo = useUpdateFamiliaTitulo(familia.loteId);
  const updateDescricao = useUpdateFamiliaDescricao(familia.loteId);
  const updatePreco = useUpdateVariacaoPreco(familia.loteId);
  const updateCor = useUpdateVariacaoCor(familia.loteId);
  const updateGtin = useUpdateVariacaoGtin(familia.loteId);
  const regenerar = useRegenerarCopy(familia.loteId);

  // Foco numa variação (vindo do selo de pendência do pai): rola até ela e a realça.
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [flashCodigo, setFlashCodigo] = useState<string | null>(null);
  useEffect(() => {
    if (!focoCodigo) return;
    const el = rowRefs.current[focoCodigo];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlashCodigo(focoCodigo);
    const t = setTimeout(() => setFlashCodigo(null), 2500);
    onFocoConcluido?.();
    return () => clearTimeout(t);
    // Depende só de focoCodigo de propósito: onFocoConcluido é arrow inline (muda
    // toda render) e incluí-la re-rolaria a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focoCodigo]);

  function mudarPreco(codigo: string, novoPreco: number) {
    precosDirty.current.add(codigo);
    // O campo edita o preço de publicação (o que vai ao ML), não o preço da planilha.
    setVariacoes((vs) =>
      vs.map((v) => (v.codigo === codigo ? { ...v, precoPublicacao: novoPreco } : v)),
    );
  }

  function mudarCor(codigo: string, novaCor: string) {
    setVariacoes((vs) => vs.map((v) => (v.codigo === codigo ? { ...v, cor: novaCor } : v)));
    if (corSaveTimers.current[codigo]) clearTimeout(corSaveTimers.current[codigo]);
    corSaveTimers.current[codigo] = setTimeout(() => {
      void salvarCorValor(codigo, novaCor);
    }, 600);
  }

  function flash(setter: (s: SaveStatus) => void) {
    setter('salvo');
    setTimeout(() => setter(undefined), FLASH_MS);
  }

  function flashPreco(codigo: string, status: SaveStatus) {
    setPrecoStatuses((s) => ({ ...s, [codigo]: status }));
    if (status === 'salvo') {
      setTimeout(() => {
        setPrecoStatuses((s) => {
          const copy = { ...s };
          delete copy[codigo];
          return copy;
        });
      }, FLASH_MS);
    }
  }

  async function salvarTitulo() {
    if (!tituloDirty.current || titulo === familia.titulo) return;
    setTituloStatus('salvando');
    try {
      await updateTitulo.mutateAsync({ id: familia.id, titulo });
      tituloDirty.current = false;
      flash(setTituloStatus);
    } catch {
      setTituloStatus('erro');
    }
  }

  async function salvarDescricao() {
    if (!descricaoDirty.current || descricao === familia.descricao) return;
    setDescricaoStatus('salvando');
    try {
      await updateDescricao.mutateAsync({ id: familia.id, descricao });
      descricaoDirty.current = false;
      flash(setDescricaoStatus);
    } catch {
      setDescricaoStatus('erro');
    }
  }

  async function salvarPreco(codigo: string) {
    const editada = variacoes.find((x) => x.codigo === codigo);
    const original = familia.variacoes.find((x) => x.codigo === codigo);
    if (!editada?.id || !original) return;
    const novoPreco = editada.precoPublicacao;
    if (novoPreco == null || novoPreco === original.precoPublicacao) return;
    if (variacoes.length === 1) {
      await aplicarPreco(codigo, novoPreco, false);
      return;
    }
    setPromptPreco({
      codigo,
      preco: novoPreco,
      exigeDivisaoSeNao: exigeDivisaoSeNaoAplicar(familia, codigo, novoPreco),
    }); // "aplicar às demais variações?"
  }

  async function aplicarPreco(codigo: string, novoPreco: number, aplicarATodas: boolean) {
    // "Sim" = replica + pina todas (comportamento clássico); "Não" = preço próprio + pina só a
    // editada (a divergência resultante roteia para o split — ADR-0078 F2).
    const alvos = alvosAplicarPreco(variacoes, codigo, aplicarATodas, novoPreco).filter((x) => x.id);
    if (aplicarATodas) {
      setVariacoes((vs) => vs.map((x) => ({ ...x, precoPublicacao: novoPreco })));
    }
    alvos.forEach((x) => flashPreco(x.codigo, 'salvando'));
    let resultados: PromiseSettledResult<void>[];
    try {
      resultados = await updatePreco.mutateAsync({ ids: alvos.map((x) => x.id!), preco: novoPreco });
    } catch {
      alvos.forEach((x) => flashPreco(x.codigo, 'erro'));
      return;
    }
    alvos.forEach((x, i) => {
      if (resultados[i].status === 'fulfilled') {
        precosDirty.current.delete(x.codigo);
        flashPreco(x.codigo, 'salvo');
      } else {
        flashPreco(x.codigo, 'erro');
      }
    });
  }

  function flashCor(codigo: string, status: SaveStatus) {
    setCorStatuses((s) => ({ ...s, [codigo]: status }));
    if (status === 'salvo') {
      setTimeout(() => {
        setCorStatuses((s) => {
          const copy = { ...s };
          delete copy[codigo];
          return copy;
        });
      }, FLASH_MS);
    }
  }

  async function salvarCorValor(codigo: string, novaCor: string | null | undefined) {
    const v = variacoes.find((x) => x.codigo === codigo) ?? familia.variacoes.find((x) => x.codigo === codigo);
    const original = familia.variacoes.find((x) => x.codigo === codigo);
    if (!v?.id || !original || novaCor === original.cor) return;
    flashCor(codigo, 'salvando');
    try {
      await updateCor.mutateAsync({ id: v.id, codigo: v.codigo, cor: novaCor ?? '' });
      flashCor(codigo, 'salvo');
    } catch {
      flashCor(codigo, 'erro');
    }
  }

  async function salvarGtin(codigo: string, gtin: string | null) {
    const v = variacoes.find((x) => x.codigo === codigo);
    const original = familia.variacoes.find((x) => x.codigo === codigo);
    if (!v?.id || !original || gtin === (original.gtin ?? null)) return;
    setGtinStatuses((s) => ({ ...s, [codigo]: 'salvando' }));
    try {
      await updateGtin.mutateAsync({ id: v.id, gtin });
      setVariacoes((vs) => vs.map((x) => (x.codigo === codigo ? { ...x, gtin } : x)));
      setGtinStatuses((s) => ({ ...s, [codigo]: 'salvo' }));
      setTimeout(() => {
        setGtinStatuses((s) => {
          const copy = { ...s };
          delete copy[codigo];
          return copy;
        });
      }, FLASH_MS);
    } catch {
      setGtinStatuses((s) => ({ ...s, [codigo]: 'erro' }));
    }
  }

  async function salvarCor(codigo: string) {
    if (corSaveTimers.current[codigo]) {
      clearTimeout(corSaveTimers.current[codigo]);
      delete corSaveTimers.current[codigo];
    }
    const v = variacoes.find((x) => x.codigo === codigo);
    await salvarCorValor(codigo, v?.cor);
  }

  async function lidarTrocaCapa(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setTrocando(true);
    try {
      await subirCapaFamilia(familia.loteId, familia.codigoPai, file);
      invalidarImagem(qc, familia.capaStoragePath ?? familia.fotoCapaPath);
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
      toast.success('Foto-capa atualizada');
    } catch (err) {
      toast.error('Erro ao trocar capa', { description: (err as Error).message });
    } finally {
      setTrocando(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function lidarRemoverCapa() {
    if (!familia.capaStoragePath) return;
    setRemovendoFoto('capa');
    try {
      await removerCapaFamilia(familia.id, familia.capaStoragePath);
      invalidarImagem(qc, familia.capaStoragePath);
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
      toast.success('Foto-capa removida');
    } catch (err) {
      toast.error('Erro ao remover capa', { description: (err as Error).message });
    } finally {
      // Só limpa o próprio slot: se o operador fechou este modal (Esc) e já iniciou outra
      // remoção antes desta promise resolver, o `null` incondicional apagaria o progresso
      // da remoção alheia e reabriria a janela do clique duplo que esta task fecha.
      setRemovendoFoto((s) => (s === 'capa' ? null : s));
    }
  }

  async function lidarTrocaCapa2(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setTrocandoCapa2(true);
    try {
      await subirCapa2Familia(familia.loteId, familia.codigoPai, file);
      invalidarImagem(qc, familia.capa2StoragePath);
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
      toast.success('2ª foto atualizada');
    } catch (err) {
      toast.error('Erro ao subir 2ª foto', { description: (err as Error).message });
    } finally {
      setTrocandoCapa2(false);
      if (inputCapa2Ref.current) inputCapa2Ref.current.value = '';
    }
  }

  async function lidarRemoverCapa2() {
    if (!familia.capa2StoragePath) return;
    setRemovendoFoto('capa2');
    try {
      await removerCapa2Familia(familia.id, familia.capa2StoragePath);
      invalidarImagem(qc, familia.capa2StoragePath);
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
      toast.success('2ª foto removida');
    } catch (err) {
      toast.error('Erro ao remover 2ª foto', { description: (err as Error).message });
    } finally {
      setRemovendoFoto((s) => (s === 'capa2' ? null : s));
    }
  }

  async function lidarTrocaCapa3(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setTrocandoCapa3(true);
    try {
      await subirCapa3Familia(familia.loteId, familia.codigoPai, file);
      invalidarImagem(qc, familia.capa3StoragePath);
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
      toast.success('3ª foto atualizada');
    } catch (err) {
      toast.error('Erro ao subir 3ª foto', { description: (err as Error).message });
    } finally {
      setTrocandoCapa3(false);
      if (inputCapa3Ref.current) inputCapa3Ref.current.value = '';
    }
  }

  async function lidarRemoverCapa3() {
    if (!familia.capa3StoragePath) return;
    setRemovendoFoto('capa3');
    try {
      await removerCapa3Familia(familia.id, familia.capa3StoragePath);
      invalidarImagem(qc, familia.capa3StoragePath);
      qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
      toast.success('3ª foto removida');
    } catch (err) {
      toast.error('Erro ao remover 3ª foto', { description: (err as Error).message });
    } finally {
      setRemovendoFoto((s) => (s === 'capa3' ? null : s));
    }
  }

  // Variações da Revisão: sempre alfabéticas por cor. Após publicar, só as que NÃO
  // foram ao anúncio (sem ml_variation_id) — o que "não conseguiu publicar".
  const publicado = familia.status === 'publicado';
  const variacoesExibidas = variacoesParaRevisao(variacoes, publicado, ocultarSemEstoque);
  // UPDATE em revisão: separa reposição (só estoque) de cores novas (precisam de foto)
  // em duas seções, para o operador saber de relance o que exige ação.
  const agruparSecoes = familia.operacao === 'UPDATE' && !publicado;
  const gruposUpdate = agruparRevisaoUpdate(variacoesExibidas);

  const renderVariacao = (v: (typeof variacoesExibidas)[number]) => {
    // Cor nova (UPDATE sem variação no ML) é opt-in mas precisa ser editável
    // para o operador prepará-la (cor/preço/foto) antes de incluir — não esmaece.
    const corNova = familia.operacao === 'UPDATE' && !casadaNoMl(v);
    // Cores com pendência (sem foto/cor/preço) ganham faixa âmbar p/ achar rápido.
    const criticas = criticasVariacao(v, familia.operacao, { exigeCor, exigeFoto });
    return (
      <div
        key={v.codigo}
        ref={(el) => { rowRefs.current[v.codigo] = el; }}
        className={cn(
          // Borda esquerda reservada (transparente) em TODAS as linhas → as
          // com crítica só trocam a cor, sem empurrar nem desalinhar as outras.
          'scroll-mt-4 rounded-md border-l-4 border-transparent pl-2 transition-shadow duration-(--motion-duration-state) ease-reversible',
          // Esmaece só a exclusão deliberada (cor com foto fora da publicação). A cor
          // desmarcada por FALTA de foto fica visível — é pendência, não algo escondido.
          v.excluidaDaPublicacao && !corNova && !!v.fotoPath && 'opacity-50',
          criticas.length > 0 && 'border-warning bg-warning/10 py-1',
          flashCodigo === v.codigo && 'ring-2 ring-warning ring-offset-2 ring-offset-background',
        )}
      >
        <div className="flex items-start gap-2">
          <Checkbox
            checked={!v.excluidaDaPublicacao}
            // Incidente 12/11/2026: no Adicionar variação a cor publicada segue no anúncio; desmarcá-la fazia a
            // saga pausá-la. Só trava a marcada: a que veio desmarcada precisa poder voltar.
            disabled={adicionarVariacao && familia.operacao === 'UPDATE' && casadaNoMl(v) && !v.excluidaDaPublicacao}
            aria-label={`Incluir cor ${v.cor || v.codigo} na publicação`}
            className="mt-2 shrink-0"
            onCheckedChange={async (marcado) => {
              if (!v.id) return;
              const excluida = marcado !== true;
              // Reflete o clique no estado local na hora: o refetch do
              // invalidate NÃO re-sincroniza este campo (fotosKey só cobre
              // código+foto, p/ não descartar edições não salvas de cor/preço).
              // Sem isto o checkbox fica preso e a cor nova "não marca".
              setVariacoes((vs) =>
                vs.map((x) => (x.codigo === v.codigo ? { ...x, excluidaDaPublicacao: excluida } : x)),
              );
              try {
                await setVariacaoExcluida(v.id, excluida);
                qc.invalidateQueries({ queryKey: QK.familias(familia.loteId) });
              } catch (e) {
                setVariacoes((vs) =>
                  vs.map((x) => (x.codigo === v.codigo ? { ...x, excluidaDaPublicacao: !excluida } : x)),
                );
                toast.error('Falha ao atualizar a cor', { description: (e as Error).message });
              }
            }}
          />
          {familia.operacao === 'UPDATE' && !casadaNoMl(v) && (
            <StatusPill tone="success" className="mt-2 shrink-0">
              nova
            </StatusPill>
          )}
          {familia.operacao === 'CREATE' && !v.excluidaDaPublicacao && (
            <label className="mt-2 flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
              <input
                type="radio"
                name={`principal-${familia.id}`}
                checked={familia.variacaoPrincipalCodigo === v.codigo}
                onChange={() => updatePrincipal.mutate({ familiaId: familia.id, codigo: v.codigo })}
              />
              {familia.variacaoPrincipalCodigo === v.codigo ? (
                <StatusPill tone="info">principal</StatusPill>
              ) : 'principal'}
            </label>
          )}
          <div className="flex-1">
            <VariacaoCard
              variacao={v}
              loteId={familia.loteId}
              statusPreco={precoStatuses[v.codigo]}
              statusCor={corStatuses[v.codigo]}
              statusGtin={gtinStatuses[v.codigo]}
              onMudarPreco={mudarPreco}
              onMudarCor={mudarCor}
              onSalvarPreco={salvarPreco}
              onSalvarCor={salvarCor}
              onSalvarGtin={salvarGtin}
              categoriaMlId={familia.categoriaMlId}
              aliquotaPct={aliquotaPct}
              criticas={criticas}
              exigeCor={exigeCor}
            />
          </div>
        </div>
        {criticas.length > 0 && (
          <div
            id={`criticas-${v.codigo}`}
            className="mt-1 flex items-center gap-1 pl-7 text-xs font-medium text-warning motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter"
          >
            <AlertTriangle className="h-3 w-3 shrink-0" />
            {criticas.join(' · ')}
          </div>
        )}
      </div>
    );
  };

  const renderSecao = (titulo: string, itens: typeof variacoesExibidas, vazio: string) => {
    const aberta = secoesAbertas[titulo] ?? true;
    return (
      <div>
        <button
          type="button"
          aria-expanded={aberta}
          onClick={() => setSecoesAbertas((s) => ({ ...s, [titulo]: !aberta }))}
          className="mb-1.5 flex w-full items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors duration-(--motion-duration-micro) ease-reversible hover:text-foreground"
        >
          <span className="h-px flex-1 bg-border" />
          <span className="flex items-center gap-1">
            <ChevronDown
              className={cn(
                'h-3 w-3 motion-safe:transition-transform duration-(--motion-duration-state) ease-reversible',
                aberta && 'rotate-180',
              )}
            />
            {titulo} ({itens.length})
          </span>
          <span className="h-px flex-1 bg-border" />
        </button>
        {aberta && (
          itens.length > 0 ? (
            <div className="flex flex-col gap-2 motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-reversible">{itens.map(renderVariacao)}</div>
          ) : (
            <div className="px-2 py-1 text-xs text-muted-foreground motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-reversible">{vazio}</div>
          )
        )}
      </div>
    );
  };

  return (
    <div className="border-b bg-muted/30 p-4 text-sm">
      {familia.status === 'publicado' && (
        <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-success/40 bg-success/10 px-3 py-2 text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="font-medium">
            {familia.operacao === 'UPDATE'
              ? 'Anúncio já atualizado no Mercado Livre.'
              : 'Família já publicada no Mercado Livre.'}
          </span>
          {familia.mlPermalink && (
            <a href={familia.mlPermalink} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              Abrir no ML ↗
            </a>
          )}
          <span className="text-muted-foreground">Edições aqui só vão ao ar num novo UPDATE.</span>
        </div>
      )}
      {familia.status === 'publicado' && familia.operacao === 'UPDATE' && (
        <PublicarCoresNovas familia={{ ...familia, variacoes }} />
      )}
      <div className="mb-4 flex flex-col gap-4 border-b pb-4">
        {/* Faixa fina de fotos: a Análise (abaixo) é o foco da tela, então as fotos
            ficam compactas em uma linha, sem comer a largura. */}
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <div className="flex items-center gap-3">
            <FotoCapaFamilia capaUrl={capaUrl ?? null} tamanho="medium" />
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">Foto-capa do anúncio</span>
              <div className="flex gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => inputRef.current?.click()}
                  disabled={trocando}
                >
                  <Camera className="mr-1.5 h-4 w-4" />
                  {familia.capaStoragePath ? 'Trocar foto' : 'Subir capa'}
                </Button>
                {familia.capaStoragePath && (
                  <AlertDialog open={removerCapaAberto} onOpenChange={setRemoverCapaAberto}>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <Trash2 className="mr-1.5 h-4 w-4" />
                        Remover
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent
                      processando={removendoFoto === 'capa'}
                      destrutivo
                      rotuloProcessando="Removendo foto-capa"
                    >
                      <AlertDialogHeader>
                        <AlertDialogTitle>Remover a foto-capa?</AlertDialogTitle>
                        <AlertDialogDescription>
                          A foto-capa desta família será removida. Você pode subir outra depois.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel disabled={removendoFoto === 'capa'}>Cancelar</AlertDialogCancel>
                        {/* preventDefault impede o Radix de fechar no clique: o modal precisa continuar
                            de pé mostrando o sinal até a remoção terminar. O `finally` garante o
                            fechamento mesmo se o handler rejeitar. */}
                        <AlertDialogAction
                          disabled={removendoFoto === 'capa'}
                          onClick={async (e) => {
                            e.preventDefault();
                            try {
                              await lidarRemoverCapa();
                            } finally {
                              setRemoverCapaAberto(false);
                            }
                          }}
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                          Remover
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
              <input
                ref={inputRef}
                type="file"
                accept="image/jpeg,image/png,image/jpg"
                className="hidden"
                onChange={lidarTrocaCapa}
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <FotoCapaFamilia capaUrl={capa2Url ?? null} tamanho="medium" />
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">2ª foto (todas as cores)</span>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" onClick={() => inputCapa2Ref.current?.click()} disabled={trocandoCapa2}>
                  <Camera className="mr-1.5 h-4 w-4" />
                  {familia.capa2StoragePath ? 'Trocar 2ª foto' : 'Subir 2ª foto'}
                </Button>
                {familia.capa2StoragePath && (
                  <AlertDialog open={removerCapa2Aberto} onOpenChange={setRemoverCapa2Aberto}>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <Trash2 className="mr-1.5 h-4 w-4" /> Remover
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent
                      processando={removendoFoto === 'capa2'}
                      destrutivo
                      rotuloProcessando="Removendo 2ª foto"
                    >
                      <AlertDialogHeader>
                        <AlertDialogTitle>Remover a 2ª foto?</AlertDialogTitle>
                        <AlertDialogDescription>
                          A 2ª foto (aplicada a todas as cores) será removida. Você pode subir outra depois.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel disabled={removendoFoto === 'capa2'}>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                          disabled={removendoFoto === 'capa2'}
                          onClick={async (e) => {
                            e.preventDefault();
                            try {
                              await lidarRemoverCapa2();
                            } finally {
                              setRemoverCapa2Aberto(false);
                            }
                          }}
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                          Remover
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
              <input ref={inputCapa2Ref} type="file" accept="image/jpeg,image/png,image/jpg" className="hidden" onChange={lidarTrocaCapa2} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <FotoCapaFamilia capaUrl={capa3Url ?? null} tamanho="medium" />
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">3ª foto (todas as cores)</span>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" onClick={() => inputCapa3Ref.current?.click()} disabled={trocandoCapa3}>
                  <Camera className="mr-1.5 h-4 w-4" />
                  {familia.capa3StoragePath ? 'Trocar 3ª foto' : 'Subir 3ª foto'}
                </Button>
                {familia.capa3StoragePath && (
                  <AlertDialog open={removerCapa3Aberto} onOpenChange={setRemoverCapa3Aberto}>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <Trash2 className="mr-1.5 h-4 w-4" /> Remover
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent
                      processando={removendoFoto === 'capa3'}
                      destrutivo
                      rotuloProcessando="Removendo 3ª foto"
                    >
                      <AlertDialogHeader>
                        <AlertDialogTitle>Remover a 3ª foto?</AlertDialogTitle>
                        <AlertDialogDescription>
                          A 3ª foto (aplicada a todas as cores) será removida. Você pode subir outra depois.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel disabled={removendoFoto === 'capa3'}>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                          disabled={removendoFoto === 'capa3'}
                          onClick={async (e) => {
                            e.preventDefault();
                            try {
                              await lidarRemoverCapa3();
                            } finally {
                              setRemoverCapa3Aberto(false);
                            }
                          }}
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                          Remover
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
              <input ref={inputCapa3Ref} type="file" accept="image/jpeg,image/png,image/jpg" className="hidden" onChange={lidarTrocaCapa3} />
            </div>
          </div>
          <div className="ml-auto">
            <CardCategoria familia={familia} />
          </div>
        </div>
        <PainelAnalise familia={familia} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor={`titulo-${familia.id}`} className="block text-xs font-semibold text-muted-foreground">TÍTULO</label>
            <div className="flex items-center gap-2">
              {/* role="status": anuncia salvando/salvo/erro a leitores de tela (contrato §12). */}
              <span role="status"><StatusInline status={tituloStatus} /></span>
              <span className={cn('text-xs tabular-nums', tituloExcedeLimite ? 'font-semibold text-danger' : 'text-muted-foreground')}>
                {titulo.length}/{TITULO_MAX_ML}
              </span>
            </div>
          </div>
          <Input
            id={`titulo-${familia.id}`}
            value={titulo}
            onChange={(e) => { tituloDirty.current = true; setTitulo(e.target.value); }}
            onBlur={salvarTitulo}
            aria-invalid={tituloExcedeLimite || undefined}
            aria-describedby={tituloExcedeLimite ? `titulo-${familia.id}-limite` : undefined}
          />
          {tituloExcedeLimite && (
            <p id={`titulo-${familia.id}-limite`} role="alert" className="mt-1 text-xs text-danger">
              Título com {titulo.length} caracteres: o Mercado Livre aceita no máximo {TITULO_MAX_ML}. Encurte {titulo.length - TITULO_MAX_ML}.
            </p>
          )}
          {foraDoTitulo.length > 0 && (
            <p className="mt-1 text-xs text-warning">Fora do título: {foraDoTitulo.join(', ')}</p>
          )}
          {tituloRepetido && (
            <p className="mt-1 text-xs text-warning">Outra família deste lote tem o mesmo título: o ML pode derrubar por duplicado.</p>
          )}
          {avisoMetragem && <p className="mt-1 text-xs text-warning">{avisoMetragem}</p>}

          {/* ADR-0216: só família com Modelo como termos de busca (CREATE pós-ADR, categoria com MODEL livre). */}
          {familia.modeloBusca && <CampoModelo familia={familia} titulo={titulo} />}

          <div className="mb-1 mt-3 flex items-center justify-between">
            <label htmlFor={`descricao-${familia.id}`} className="block text-xs font-semibold text-muted-foreground">DESCRIÇÃO</label>
            <span role="status"><StatusInline status={descricaoStatus} /></span>
          </div>
          <Textarea
            id={`descricao-${familia.id}`}
            value={descricao}
            onChange={(e) => { descricaoDirty.current = true; setDescricao(e.target.value); }}
            onBlur={salvarDescricao}
            rows={5}
          />

          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                regenerar.mutate(familia.id, {
                  onSuccess: (data) => {
                    tituloDirty.current = false;
                    descricaoDirty.current = false;
                    setTitulo(data.titulo);
                    setDescricao(data.descricao);
                  },
                })
              }
              disabled={regenerar.isPending}
            >
              <Sparkles className="mr-2 h-4 w-4" />
              {regenerar.isPending ? 'Gerando…' : 'Regenerar descrição'}
            </Button>
            {/* ADR-0151 D-2: gatilho de kit vinculado — desabilitado + tooltip por motivo
                (ADR-0060), nunca escondido. */}
            <Button
              variant="outline"
              size="sm"
              title={motivoCriarKitDesabilitado ?? 'Criar kit vinculado a partir deste produto'}
              disabled={!!motivoCriarKitDesabilitado}
              onClick={() => setKitDialogAberto(true)}
            >
              <PackagePlus className="mr-2 h-4 w-4" />
              Criar kits
            </Button>
          </div>

        </div>

        <div>
          <label className="mb-2 block text-xs font-semibold text-muted-foreground">
              {publicado ? 'VARIAÇÕES PENDENTES' : 'VARIAÇÕES'} ({variacoesExibidas.length})
          </label>
          {adicionarVariacao && familia.operacao === 'UPDATE' && !publicado && (
            <p className="mb-2 text-xs text-muted-foreground">Em Adicionar variação, todas as cores seguem.</p>
          )}
          {publicado && variacoesExibidas.length === 0 ? (
            <div className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-success">
              Todas as cores foram publicadas no anúncio. 🎉
            </div>
          ) : agruparSecoes ? (
            <div className="flex flex-col gap-4">
              {renderSecao('Cores novas · precisam de foto', gruposUpdate.novas, 'Nenhuma cor nova — nada para subir foto aqui.')}
              {renderSecao('Reposição de estoque', gruposUpdate.reposicao, 'Nenhuma cor de reposição nesta família.')}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {variacoesExibidas.map(renderVariacao)}
            </div>
          )}
        </div>
      </div>

      <AlertDialog open={promptPreco != null} onOpenChange={(aberto) => { if (!aberto) setPromptPreco(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Aplicar o novo preço às demais variações?</AlertDialogTitle>
            <AlertDialogDescription>
              {promptPreco && (
                promptPreco.exigeDivisaoSeNao ? (
                  <>Novo preço: <strong>{fmtBRL(promptPreco.preco)}</strong>. "Sim" iguala todas as
                  cores (um anúncio, preço único). "Não" vai EXIGIR dividir um anúncio já publicado —
                  a publicação desse produto vai <strong>falhar de propósito</strong> até resolver
                  (remover e republicar perde histórico, ou marque "somente estoque" pra adiar).</>
                ) : familiaEhUP(familia) ? (
                  // ADR-0160: família User Products — cada cor já é um anúncio próprio no ML, com
                  // preço próprio. Prometer "anúncios separados" aqui descreveria o modelo Legacy e
                  // assustaria o operador com uma divisão que não vai acontecer.
                  <>Novo preço: <strong>{fmtBRL(promptPreco.preco)}</strong>. "Sim" iguala todas as
                  cores. "Não" mantém preços diferentes — este produto usa preço por variação no
                  Mercado Livre, então cada cor pode ter o seu, sem dividir nada.</>
                ) : (
                  <>Novo preço: <strong>{fmtBRL(promptPreco.preco)}</strong>. "Sim" iguala todas as
                  cores (um anúncio, preço único). "Não" mantém preços diferentes — as faixas serão
                  publicadas como anúncios separados no Mercado Livre.</>
                )
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (promptPreco) void aplicarPreco(promptPreco.codigo, promptPreco.preco, false);
                setPromptPreco(null);
              }}
            >
              {promptPreco?.exigeDivisaoSeNao ? 'Não, dividir anúncio' : 'Não, só esta cor'}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (promptPreco) void aplicarPreco(promptPreco.codigo, promptPreco.preco, true);
                setPromptPreco(null);
              }}
            >
              Sim, aplicar a todas
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DialogCriarKit
        familiaBaseId={familia.id}
        base={baseParaKit(familia)}
        kitsExistentes={kitsExistentes}
        open={kitDialogAberto}
        baseNoMl={publicado}
        onOpenChange={setKitDialogAberto}
      />
    </div>
  );
}
