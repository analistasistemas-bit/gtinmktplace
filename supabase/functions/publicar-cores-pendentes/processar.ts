// ADR-0129 adendo 2026-12-17 — miolo puro de `publicar-cores-pendentes`. As cores escolhidas já
// existem na família publicada (vieram da planilha, desmarcadas por falta de foto): nada é
// criado, só marcado no clone. I/O fica no index.ts.
import { normalizarCodigo8 } from '../adicionar-variacoes-familia/processar.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Recusa = { ok: false; status: number; error: string };

export function validarCorpo(
  body: { familia_id?: unknown; chave?: unknown; codigos?: unknown },
): { ok: true; familiaId: string; chave: string; codigos: string[] } | Recusa {
  if (!body || typeof body !== 'object') return { ok: false, status: 400, error: 'Corpo inválido.' };
  if (typeof body.familia_id !== 'string' || !body.familia_id) return { ok: false, status: 400, error: 'familia_id é obrigatório.' };
  if (typeof body.chave !== 'string' || !UUID.test(body.chave)) return { ok: false, status: 400, error: 'Chave de idempotência ausente ou inválida.' };
  if (!Array.isArray(body.codigos) || body.codigos.length === 0) return { ok: false, status: 400, error: 'Escolha ao menos uma cor.' };
  const codigos: string[] = [];
  for (const c of body.codigos) {
    const n = typeof c === 'string' ? normalizarCodigo8(c) : null;
    if (!n) return { ok: false, status: 400, error: `Código inválido: ${String(c)}.` };
    if (!codigos.includes(n)) codigos.push(n);
  }
  return { ok: true, familiaId: body.familia_id, chave: body.chave, codigos };
}

export interface VariacaoViva {
  codigo: string; cor: string | null; tamanho: string | null; estoque: number;
  imagem_path: string | null; ml_variation_id: string | null; excluida_da_publicacao: boolean;
}

export function decidirPendentes(p: {
  familiaIdRecebida: string;
  anteriorId: string;
  vivas: VariacaoViva[];
  codigos: string[];
  skusVivosNoCanal: Set<string>;
  estoqueCanonico: Map<string, number>;
}): { ok: true; codigos: string[] } | Recusa {
  if (p.familiaIdRecebida !== p.anteriorId) {
    return { ok: false, status: 409, error: 'Este produto já foi atualizado por um lote mais novo. Abra o lote mais recente dele.' };
  }
  // ponytail: grade (cor × tamanho) fica no lote da planilha — SIZE/linha de grade é do ADR-0166.
  if (p.vivas.some((v) => v.tamanho)) {
    return { ok: false, status: 409, error: 'Produto em grade (cor × tamanho): suba as cores novas por um novo lote da planilha.' };
  }
  const porCodigo = new Map(p.vivas.map((v) => [v.codigo, v]));
  for (const c of p.codigos) {
    const v = porCodigo.get(c);
    if (!v) return { ok: false, status: 400, error: `A cor ${c} não está neste produto.` };
    const rotulo = v.cor?.trim() || c;
    if (v.ml_variation_id || p.skusVivosNoCanal.has(c)) {
      return { ok: false, status: 409, error: `A cor ${rotulo} já está no anúncio. Recarregue a tela.` };
    }
    if (!v.imagem_path) return { ok: false, status: 400, error: `A cor ${rotulo} está sem foto.` };
    if (!v.cor?.trim()) return { ok: false, status: 400, error: `A cor ${c} está sem nome de cor.` };
    if ((p.estoqueCanonico.get(c) ?? v.estoque) <= 0) return { ok: false, status: 400, error: `A cor ${rotulo} está sem estoque.` };
  }
  // Codex r1 #1: em User Products a saga lê "SKU no ar fora do conjunto marcado" como retirada e
  // pausa o item. Origem de planilha pode ter omitido cor viva → recusa antes de criar o lote.
  const fora = [...p.skusVivosNoCanal].filter((s) => !porCodigo.get(s) || porCodigo.get(s)!.excluida_da_publicacao).sort();
  if (fora.length > 0) {
    return {
      ok: false, status: 409,
      error: `O anúncio tem ${fora.length} cor(es) no ar fora desta família (${fora.slice(0, 5).join(', ')}${fora.length > 5 ? '…' : ''}). `
        + 'Atualize pelo lote de uma planilha com todas as cores.',
    };
  }
  return { ok: true, codigos: p.codigos };
}

/** Marca as escolhidas no clone com o preço dado. Cor nova (fora do ar) não escolhida é desmarcada
 *  (Codex r2 #2): só vai ao ML o que o operador mandou. A que está no ar não muda (invariante
 *  do adendo 2026-11-12 (2)). Mesmas chaves do clone (insert homogêneo). */
export function marcarPendentes<T extends { codigo: unknown; excluida_da_publicacao: unknown; preco_publicacao: unknown }>(
  clones: T[], codigos: string[], preco: number, estaNoAr: (codigo: string) => boolean,
): T[] {
  const alvo = new Set(codigos);
  return clones.map((c) => {
    const codigo = c.codigo as string;
    // Fable r4 #1: a marca de preço editado herdada do clone desligaria o preço vivo da saga (UP sem vínculo local).
    if (alvo.has(codigo)) return { ...c, excluida_da_publicacao: false, preco_publicacao: preco,
      ...('preco_editado_pelo_operador' in c ? { preco_editado_pelo_operador: false } : {}) };
    if (!estaNoAr(codigo)) return { ...c, excluida_da_publicacao: true };
    return c;
  });
}
