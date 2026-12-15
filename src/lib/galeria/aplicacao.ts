// Aplicação das fotos no ML: o que a tela por cor (`passo-aplicar`) e o "Aplicar todas" (ADR-0201, emenda (p)) dividem.
import {
  APLICACAO_EM_ANDAMENTO, mensagemErro, type AplicacaoPreparada, type EstadoAplicacao, type ItemAplicacao, type Res,
} from './api';

/** MLBs por lote; a edge `galeria-aplicar` recusa acima do mesmo número. */
export const TETO_MLB = 12;
// Itens que pedem atenção do operador: vermelho, com o MLB.
export const PROBLEMA = new Set(['reversao_incompleta', 'pulado', 'falhou']);
// Mensagens próprias da aplicação (as de `api.ts` falam da aprovação de imagem).
const MENSAGENS: Record<string, string> = {
  desatualizada: 'Os textos ou os dados mudaram desde a prévia. Veja a prévia de novo.',
  mudou: 'As fotos do anúncio mudaram no Mercado Livre desde a prévia. Veja a prévia de novo.',
  nao_encontrada: 'Aplicação não encontrada neste anúncio.',
  sem_conexao_ml: 'Conecte a conta do Mercado Livre antes de aplicar as fotos.',
};

/** Motivo de um MLB que não foi aplicado (código da saga → frase). O código cru fica no `title`. */
export function motivoItem(i: ItemAplicacao): string | null {
  const e = i.erro ?? '';
  if (i.status === 'reversao_incompleta') return 'Confira as fotos da cor no Mercado Livre.';
  if (!PROBLEMA.has(i.status)) return null;
  if (e === 'upload_incerto') return 'O envio da foto ficou sem resposta. As fotos da cor não mudaram.';
  if (e === 'put_incerto_sem_efeito') return 'O Mercado Livre não confirmou a troca. As fotos da cor não mudaram.';
  if (e === 'final_indisponivel' || e === 'sha_divergente') return 'O arquivo aprovado não confere. Aprove a imagem de novo.';
  if (e.startsWith('mudou')) return 'As fotos do anúncio mudaram no Mercado Livre. Veja a prévia de novo.';
  if (e.startsWith('em_revisao')) return 'O anúncio está em revisão no Mercado Livre e não aceita troca de fotos agora. As imagens aprovadas continuam salvas: aplique quando ele sair da revisão.';
  // ADR-0223: recusa do PubliAI antes do PUT, não do ML.
  if (e === 'item_full') return 'O anúncio está no Mercado Envios Full e tem variações: o PubliAI não troca fotos nele. As fotos da cor não mudaram. Faça a troca no painel do Mercado Livre.';
  if (e.startsWith('limite')) return 'Passaria do limite de fotos da cor. Use Substituir.';
  if (e === 'put_recusado_429' || e === 'upload_429') return 'O Mercado Livre limitou as requisições. As fotos da cor não mudaram e as imagens aprovadas continuam salvas. Tente de novo em alguns minutos.';
  if (/^(put|upload)_recusado/.test(e)) return 'O Mercado Livre recusou a troca. As fotos da cor não mudaram.';
  return i.status === 'pulado' ? 'A aplicação parou antes deste anúncio. As fotos da cor não mudaram.'
    : 'O Mercado Livre não aceitou a troca. As fotos da cor não mudaram.';
}

export type Falha = Extract<Res<unknown>, { ok: false }>;
export const fraseDoCodigo = (erro: string): string => MENSAGENS[erro] ?? mensagemErro(erro);
/** Frase de uma chamada recusada. Só o MLB do anúncio ajuda o operador; o detalhe da edge é técnico (fica fora da tela). */
export function fraseDaFalha(f: Falha): string {
  const base = fraseDoCodigo(f.erro);
  const onde = typeof f.corpo.item_id === 'string' && /^ML[A-Z][0-9A-Z]+$/.test(f.corpo.item_id) ? f.corpo.item_id : '';
  return onde ? `${base} (${onde})` : base;
}

export interface SituacaoCor {
  estado: 'andando' | 'falta' | 'aplicada';
  /** Status da aplicação em andamento. */
  andando?: string;
  faltam: number;
  /** "MLB…: frase" da última aplicação da cor, quando ela não deu certo. */
  motivo?: string;
  /** Desfazer incompleto: o anúncio pode ter ficado com fotos trocadas. */
  conferir?: true;
}
/** Causa antes da consequência: `abortada` é o irmão que só parou porque outro MLB da cor falhou. */
const peso = (i: ItemAplicacao) => (i.status === 'reversao_incompleta' ? 0 : i.status === 'falhou' ? 1 : i.erro !== 'abortada' ? 2 : 3);

/** `ids` = aprovadas da cor; `aplicacoes` vem do `estado` (mais nova primeiro, sem `preparada`). */
export function situacaoDaCor(cor: string, ids: string[], aplicacoes: EstadoAplicacao[]): SituacaoCor {
  const daCor = aplicacoes.filter((a) => a.cor === cor);
  const noAnuncio = new Set(daCor.filter((a) => a.status === 'aplicada').flatMap((a) => a.manifesto.map((m) => m.imagem_id)));
  const faltam = ids.filter((id) => !noAnuncio.has(id)).length;
  const andando = daCor.find((a) => APLICACAO_EM_ANDAMENTO.has(a.status));
  if (andando) return { estado: 'andando', andando: andando.status, faltam };
  const pior = (daCor[0]?.itens ?? []).filter((i) => PROBLEMA.has(i.status)).sort((x, y) => peso(x) - peso(y))[0];
  const conferir = pior?.status === 'reversao_incompleta';
  return {
    estado: faltam > 0 ? 'falta' : 'aplicada', faltam,
    ...(pior && (conferir || faltam > 0) ? { motivo: `${pior.item_id}: ${motivoItem(pior)}` } : {}),
    ...(conferir ? { conferir } : {}),
  };
}

/** MLBs que aparecem em mais de uma cor (`itens` de cada prévia). */
export function mlbsRepetidos(itensPorCor: string[][]): string[] {
  const todos = itensPorCor.flat();
  return [...new Set(todos.filter((m, k) => todos.indexOf(m) !== k))];
}

/** A prévia cobre todos os MLBs e toda foto nova tem url (sem isso o operador confirmaria sem ver). */
export function previaUtilizavel(p: AplicacaoPreparada): boolean {
  return p.itens.every((id) => {
    const novas = p.previa?.find((x) => x.item_id === id)?.depois.filter((f) => f.nova) ?? [];
    return novas.length > 0 && novas.every((f) => !!f.url);
  });
}
