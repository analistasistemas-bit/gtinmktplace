// E6 (ADR-0061 / D-E6.5): conector fake para provar o worker genérico ponta a ponta
// sem canal real. Instalável no registry SÓ em teste (registrarConectorParaTeste); como
// não é importado fora de __tests__, some do bundle de produção.
import type {
  ChannelConnector, ContextoCanal, AnuncioCanonico, AtualizacaoCanonica,
  ResultadoCanal, RefAnuncio, ResultadoAtualizacao, StatusCanal, MetricasVendasCanal,
  ErroCanalCodigo, FaixaAtacado, EstoquePorSku,
} from './contrato.ts';

interface FalhaArmada {
  codigo: ErroCanalCodigo;
  retentavel: boolean;
  /** ADR-0104: payload observado no GET ao vivo, só em MIGRADO_PARA_UP. */
  up?: { familyId: string | null; familyName: string | null; sellerId: string | null };
}

class FakeConnector implements ChannelConnector {
  // `id` do contrato é CanalId ('mercado_livre'); o fake usa 'fake' via cast só em teste.
  readonly id = 'fake' as ChannelConnector['id'];
  readonly capabilities = {
    variacoes: true, descricaoSeparada: false, catalogo: false,
    atacado: false, dimensoesPacote: true,
    atualizarEstoque: true,
  };

  chamadas: Array<{ metodo: string; args: unknown }> = [];
  /** Status que `lerStatus` devolve para qualquer id. Ajustável pelo teste (ADR-0111). */
  statusVivo: StatusCanal['status'] = 'ativo';
  /** ADR-0223: itens que o push trata como Mercado Envios Full (ok/full, sem escrita). */
  itensFull = new Set<string>();
  /** ADR-0223: `opts` de cada atualizarStatus, em paralelo a `chamadas` (que não os grava). */
  statusOpts: Array<{ itemExternoId: string; opts?: { automatico?: boolean } }> = [];
  private falha: FalhaArmada | null = null;
  private seq = 0;

  /** Reseta o estado entre testes. */
  reset(): void { this.chamadas = []; this.falha = null; this.seq = 0; this.statusVivo = 'ativo'; this.itensFull.clear(); this.statusOpts = []; }
  /** Arma uma falha para o próximo criar/atualizar. */
  falharProximo(codigo: ErroCanalCodigo, retentavel: boolean, up?: FalhaArmada['up']): void {
    this.falha = { codigo, retentavel, up };
  }

  private registrar(metodo: string, args: unknown) { this.chamadas.push({ metodo, args }); }
  private consumirFalha(): FalhaArmada | null { const f = this.falha; this.falha = null; return f; }

  subirFoto(_ctx: ContextoCanal, sourceUrl: string): Promise<string> {
    this.registrar('subirFoto', { sourceUrl });
    return Promise.resolve(`FAKE-FOTO-${this.seq++}`);
  }

  // E6b (ADR-0094): grava a chamada para o teste inspecionar os valores absolutos.
  atualizarEstoque(
    _ctx: ContextoCanal,
    itemExternoId: string,
    estoques: EstoquePorSku[],
  ): Promise<ResultadoCanal<{ capados?: number; full?: boolean }>> {
    this.registrar('atualizarEstoque', { itemExternoId, estoques });
    if (this.itensFull.has(itemExternoId)) return Promise.resolve({ ok: true, valor: { full: true } });
    const f = this.consumirFalha();
    if (f) {
      return Promise.resolve({
        ok: false,
        erro: { codigo: f.codigo, mensagemOperador: `fake:${f.codigo}`, retentavel: f.retentavel },
      });
    }
    return Promise.resolve({ ok: true });
  }

  criarAnuncio(_ctx: ContextoCanal, anuncio: AnuncioCanonico): Promise<ResultadoCanal<RefAnuncio>> {
    this.registrar('criarAnuncio', anuncio);
    const f = this.consumirFalha();
    if (f) return Promise.resolve({ ok: false, erro: { codigo: f.codigo, mensagemOperador: `fake:${f.codigo}`, retentavel: f.retentavel } });
    const sku0 = anuncio.variacoes[0]?.sku ?? 'item';
    return Promise.resolve({
      ok: true,
      valor: {
        itemExternoId: `FAKE-${sku0}`,
        variacoesExternas: Object.fromEntries(anuncio.variacoes.map((v) => [v.sku, `FAKE-VAR-${v.sku}`])),
      },
    });
  }

  garantirDescricao(_ctx: ContextoCanal, itemExternoId: string, descricao: string): Promise<void> {
    this.registrar('garantirDescricao', { itemExternoId, descricao });
    return Promise.resolve();
  }

  aplicarAtacado(_ctx: ContextoCanal, itemExternoId: string, precoBase: number, faixas: FaixaAtacado[]): Promise<void> {
    this.registrar('aplicarAtacado', { itemExternoId, precoBase, faixas });
    return Promise.resolve();
  }

  atualizarAnuncio(_ctx: ContextoCanal, a: AtualizacaoCanonica): Promise<ResultadoCanal<ResultadoAtualizacao>> {
    this.registrar('atualizarAnuncio', a);
    const f = this.consumirFalha();
    if (f) {
      return Promise.resolve({
        ok: false,
        erro: { codigo: f.codigo, mensagemOperador: `fake:${f.codigo}`, retentavel: f.retentavel, up: f.up },
      });
    }
    return Promise.resolve({
      ok: true,
      valor: { variacoesExternas: Object.fromEntries(a.novas.map((v) => [v.sku, `FAKE-VAR-${v.sku}`])), precoVivo: null },
    });
  }

  sincronizarDescricao(_ctx: ContextoCanal, itemExternoId: string, _atual: string, _cores: string[]): Promise<string | null> {
    this.registrar('sincronizarDescricao', { itemExternoId });
    return Promise.resolve(null);
  }

  lerStatus(_ctx: ContextoCanal, itemExternoIds: string[]): Promise<Record<string, StatusCanal>> {
    this.registrar('lerStatus', { itemExternoIds });
    const out: Record<string, StatusCanal> = {};
    for (const id of itemExternoIds) out[id] = { status: this.statusVivo, motivo: null, estoque: 10, preco: 9.9, listingType: 'classico', catalogForewarning: false };
    return Promise.resolve(out);
  }

  atualizarStatus(_ctx: ContextoCanal, itemExternoId: string, status: 'ativo' | 'pausado', opts?: { automatico?: boolean }): Promise<ResultadoCanal<{ full?: true } | void>> {
    this.registrar('atualizarStatus', { itemExternoId, status });
    this.statusOpts.push({ itemExternoId, opts });
    if (opts?.automatico && this.itensFull.has(itemExternoId)) return Promise.resolve({ ok: true, valor: { full: true } });
    return Promise.resolve({ ok: true });
  }

  lerMetricasVendas(): Promise<MetricasVendasCanal> {
    this.registrar('lerMetricasVendas', {});
    return Promise.resolve({ porItem: {}, totais: { faturamento: 0, unidades: 0, pedidos: 0 } });
  }
}

export const fakeConnector = new FakeConnector();
