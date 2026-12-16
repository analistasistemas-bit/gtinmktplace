// ADR-0207 — visão pura da tela de Reposição (cards, lista por família, mapa da grade). Mora em `_shared`
// para a tela e a ferramenta `publiai_reposicao` (agentes) usarem a MESMA conta e a mesma ordem.
import { montarPedidosAbertos, type PedidoAberto, type SugestaoSku, type TendenciaFamilia, type Urgencia } from './calculo.ts';
import type { FamiliaTela, NaoReporDTO, RespostaReposicao, SkuTela } from './tipos.ts';

export interface SkuVisao {
  tela: SkuTela; sug: SugestaoSku; pedidos: PedidoAberto[];
  /** Urgência na TELA: SKU em Não repor sai das faixas (vira 'em_dia'); o mapa o mostra riscado. */
  urgencia: Urgencia;
  /** Escopo do Não repor que vale para o SKU (o mais específico, como em dados.ts). */
  naoReporEscopo: NaoReporDTO['escopo'] | null;
}
export interface FamiliaVisao {
  codigoPai: string; nome: string; fornecedor: FamiliaTela['fornecedor']; multiplo: number;
  urgencia: Urgencia; tendencia: TendenciaFamilia | null; pedir: number; pedirAntesMultiplo: number;
  /** R$ da sugestão pelo custo (SKU sem custo conta 0). */
  valor: number;
  /** Σ v × preço dos SKUs em ruptura. */
  vendaPerdidaDia: number;
  /** Menor dia em que a projeção zera entre os SKUs que vendem; null = não zera no horizonte. */
  diasDeEstoque: number | null;
  aCaminho: number; chegaEm: string | null;
  /** Tem cor e/ou tamanho: mostra o mapa da grade. */
  temGrade: boolean;
  skus: SkuVisao[];
  naoReporFamiliaId: string | null;
  /** Cores com marca de escopo `cor` (marca de tamanho só risca a célula). */
  coresMarcadas: string[];
}
export interface CardFaixa { skus: number; produtos: number }
export interface Visao {
  familias: FamiliaVisao[];
  cards: Record<'ruptura' | 'vai_faltar' | 'pedir_agora', CardFaixa> & {
    vendaPerdidaDia: number; sugerido: { valor: number; unidades: number; fornecedores: number };
  };
  /** Fração estimada pela família quando passa de 0,5 (aviso da loja); senão null. */
  avisoLoja: number | null;
  semVendas: boolean;
}

export const ORDEM_URGENCIA: Urgencia[] = ['ruptura', 'vai_faltar', 'pedir_agora', 'em_dia'];

export function montarVisao(data: RespostaReposicao, hoje: string): Visao {
  const r = data.resultado!;
  const telaPor = new Map(data.skus.map((s) => [s.codigo, s]));
  const famPor = new Map(data.familias.map((f) => [f.codigoPai, f]));
  const abertos = montarPedidosAbertos(data.pedidos, hoje);
  const escopoPor = new Map(data.naoRepor.map((n) => [n.id, n.escopo]));
  const skusPor = new Map<string, SkuVisao[]>();
  for (const sug of r.skus) {
    const t = telaPor.get(sug.codigo);
    if (!t) continue; // kit: não aparece na tela
    const lista = skusPor.get(sug.codigoPai) ?? [];
    lista.push({
      tela: t, sug, pedidos: abertos.filter((o) => o.codigo === sug.codigo), urgencia: t.naoReporId ? 'em_dia' : sug.urgencia,
      naoReporEscopo: t.naoReporId ? escopoPor.get(t.naoReporId) ?? null : null,
    });
    skusPor.set(sug.codigoPai, lista);
  }

  const familias: FamiliaVisao[] = r.familias.flatMap((rf) => {
    const f = famPor.get(rf.codigoPai);
    const skus = skusPor.get(rf.codigoPai) ?? [];
    if (!f || !skus.length) return [];
    const dias = skus.filter((s) => s.sug.v > 0 && s.sug.diasDeEstoque !== null).map((s) => s.sug.diasDeEstoque!);
    const ruptura = skus.filter((s) => s.urgencia === 'ruptura');
    // "chega dd/mm" acompanha a pill de Ruptura: só a chegada dos SKUs em ruptura.
    const chegadas = ruptura.map((s) => s.sug.chegaEm).filter((d): d is string => !!d).sort();
    return [{
      codigoPai: rf.codigoPai, nome: f.nome, fornecedor: f.fornecedor, multiplo: f.multiplo,
      urgencia: ORDEM_URGENCIA.find((u) => skus.some((s) => s.urgencia === u)) ?? 'em_dia', tendencia: rf.tendencia, pedir: rf.pedir, pedirAntesMultiplo: rf.pedirAntesMultiplo,
      valor: skus.reduce((a, s) => a + s.sug.pedir * (s.tela.custo ?? 0), 0),
      vendaPerdidaDia: ruptura.reduce((a, s) => a + s.sug.v * (s.tela.preco ?? 0), 0),
      diasDeEstoque: dias.length ? Math.min(...dias) : null,
      aCaminho: skus.reduce((a, s) => a + s.sug.aCaminho, 0),
      chegaEm: chegadas[0] ?? null,
      temGrade: skus.some((s) => s.tela.cor || s.tela.tamanho),
      skus,
      naoReporFamiliaId: data.naoRepor.find((n) => n.escopo === 'familia' && n.codigoPai === rf.codigoPai)?.id ?? null,
      coresMarcadas: data.naoRepor.filter((n) => n.escopo === 'cor' && n.codigoPai === rf.codigoPai && n.cor).map((n) => n.cor!),
    }];
  });
  familias.sort((a, b) => ORDEM_URGENCIA.indexOf(a.urgencia) - ORDEM_URGENCIA.indexOf(b.urgencia)
    || b.vendaPerdidaDia - a.vendaPerdidaDia || b.valor - a.valor || a.nome.localeCompare(b.nome, 'pt-BR'));

  const faixa = (u: Urgencia): CardFaixa => ({
    skus: familias.reduce((a, f) => a + f.skus.filter((s) => s.urgencia === u).length, 0),
    produtos: familias.filter((f) => f.skus.some((s) => s.urgencia === u)).length,
  });
  const comprar = familias.filter((f) => f.pedir > 0);
  return {
    familias,
    cards: {
      ruptura: faixa('ruptura'), vai_faltar: faixa('vai_faltar'), pedir_agora: faixa('pedir_agora'),
      vendaPerdidaDia: familias.reduce((a, f) => a + f.vendaPerdidaDia, 0),
      sugerido: {
        valor: comprar.reduce((a, f) => a + f.valor, 0),
        unidades: comprar.reduce((a, f) => a + f.pedir, 0),
        fornecedores: new Set(comprar.map((f) => f.fornecedor.nome.trim()).filter(Boolean)).size,
      },
    },
    avisoLoja: r.pctEstimadoPelaFamilia > 0.5 ? r.pctEstimadoPelaFamilia : null,
    semVendas: !r.skus.some((s) => s.unidades > 0),
  };
}
