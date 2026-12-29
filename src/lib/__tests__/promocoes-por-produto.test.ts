import { describe, expect, it, vi } from 'vitest';
import type { CorProjetada, PaiDoItem, Participacao, Promocao } from '@/lib/promocoes';
import { buscarProdutos, convitesInativos, indexarCampanhas, urlDetalhe } from '../promocoes-por-produto';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

const AGORA = Date.parse('2026-12-29T12:00:00Z');
const promo = (o: Partial<Promocao>): Promocao => ({
  promocao_id: 'D', tipo: 'DEAL', nome: 'Campanha', status: 'started', inicio: null, fim: '2027-01-10T00:00:00Z', prazo_adesao: null,
  beneficios: null, contagem: null, erro: null, itens_sincronizados_em: null, rodada_em_curso: null, ...o,
});
const item = (o: Partial<Participacao>): Participacao => ({
  promocao_id: 'D', ml_item_id: 'MLB1', status: 'candidate', preco_original: 40, preco_promo: null, preco_min: null, preco_max: null,
  preco_sugerido: 30, preco_avaliado: 30, ml_pct: null, estoque_min: null, titulo: 'Lantejoula Dourada', thumbnail: null, permalink: null,
  projecao: [], pior_semaforo: 'verde', anuncio_normal_id: null, ...o,
});
const cor = (sku: string) => ({ sku, cor: null }) as CorProjetada;
const PAIS = new Map<string, PaiDoItem>([
  ['MLB1', { codigo_pai: '900', nome: 'Lantejoula' }], ['MLB2', { codigo_pai: '900', nome: 'Lantejoula' }],
]);
const rodar = (itens: Participacao[], termo: string, promocoes = [promo({})], pais = PAIS) =>
  buscarProdutos(indexarCampanhas({ itens, promocoes, pais, agoraMs: AGORA, noAr: new Map() }), termo);

describe('promoções por produto', () => {
  it('cores com MLB próprio ficam no mesmo produto, separadas em participando e convidado', () => {
    const r = rodar([item({}), item({ ml_item_id: 'MLB2', status: 'started', titulo: 'Lantejoula Prata' })], 'lantejoula');
    expect(r).toHaveLength(1);
    expect(r[0].nome).toBe('Lantejoula');
    expect(r[0].participando.map((l) => l.item.ml_item_id)).toEqual(['MLB2']);
    expect(r[0].convidado.map((l) => l.item.ml_item_id)).toEqual(['MLB1']);
  });

  it('campanha encerrada, vencida, desconhecida e cupom ficam fora', () => {
    const promocoes = [
      promo({ promocao_id: 'F', status: 'finished' }), promo({ promocao_id: 'V', fim: '2026-12-28T00:00:00Z' }),
      promo({ promocao_id: 'C', tipo: 'SELLER_COUPON_CAMPAIGN' }),
    ];
    expect(rodar(['F', 'V', 'C', 'X'].map((promocao_id) => item({ promocao_id })), 'lantejoula', promocoes)).toEqual([]);
  });

  it('convite abaixo de R$ 19 some; participante abaixo de R$ 19 fica', () => {
    const r = rodar([item({ preco_avaliado: 18.99 }), item({ ml_item_id: 'MLB2', status: 'started', preco_avaliado: 18.99 })], 'lantejoula');
    expect(r[0].convidado).toEqual([]);
    expect(r[0].participando).toHaveLength(1);
  });

  it('Relâmpago com convite de outro horário aparece nos dois grupos; o convite é marcado e respeita o teto de R$ 19', () => {
    const p = [promo({ tipo: 'LIGHTNING' })];
    const r = rodar([item({ status: 'started', convite_aberto: true, preco_max: 28 })], 'lantejoula', p);
    expect(r[0].participando[0].outroHorario).toBe(false);
    expect(r[0].convidado[0].outroHorario).toBe(true);
    expect(rodar([item({ status: 'started', convite_aberto: true, preco_max: 18 })], 'lantejoula', p)[0].convidado).toEqual([]);
  });

  it('anúncio inativo no ML: convite some e é contado; participação fica marcada, para poder sair', () => {
    const linhas = indexarCampanhas({
      itens: [item({}), item({ ml_item_id: 'MLB2', status: 'started' })], promocoes: [promo({})], pais: PAIS, agoraMs: AGORA, noAr: new Map([['MLB1', false], ['MLB2', false]]),
    });
    const [p] = buscarProdutos(linhas, 'lantejoula');
    expect(p.convidado).toEqual([]);
    expect(p.participando[0].inativo).toBe(true);
    expect(convitesInativos(linhas, 'lantejoula')).toBe(1);
    expect(convitesInativos(linhas, 'glitter')).toBe(0);
  });

  it('par de catálogo: vale o status do catálogo; sem ele, o do anúncio normal', () => {
    const inativo = (noAr: Map<string, boolean>) => indexarCampanhas({
      itens: [item({ anuncio_normal_id: 'MLB77' })], promocoes: [promo({})], pais: PAIS, agoraMs: AGORA, noAr,
    })[0].inativo;
    expect(inativo(new Map([['MLB77', false]]))).toBe(true);
    expect(inativo(new Map([['MLB1', true], ['MLB77', false]]))).toBe(false);
    expect(inativo(new Map())).toBe(false);
  });

  it('acha por SKU, MLB normal do par e código do produto; sem acento e com menos de 2 letras não busca', () => {
    const itens = [item({ titulo: 'Máscara', projecao: [cor('00123')], anuncio_normal_id: 'MLB77' })];
    for (const t of ['mascara', '00123', 'mlb77', '900']) expect(rodar(itens, t)).toHaveLength(1);
    expect(rodar(itens, ' m ')).toEqual([]);
    expect(rodar(itens, 'glitter')).toEqual([]);
  });

  it('sem vínculo, cada anúncio é um bloco; o par de catálogo usa o MLB do normal', () => {
    const r = rodar([item({ ml_item_id: 'MLB8' }), item({ ml_item_id: 'MLB9', anuncio_normal_id: 'MLB8', promocao_id: 'E' }), item({ ml_item_id: 'MLB10' })],
      'lantejoula', [promo({}), promo({ promocao_id: 'E' })]);
    expect(r.map((p) => p.chave).sort()).toEqual(['MLB10', 'MLB8']);
  });

  it('link abre a visão certa do detalhe, filtrada pelo MLB da operação', () => {
    const [p] = rodar([item({ promocao_id: 'P-1/2' }), item({ promocao_id: 'P-1/2', ml_item_id: 'MLB2', status: 'pending' })], 'lantejoula', [promo({ promocao_id: 'P-1/2' })]);
    expect(urlDetalhe(p.convidado[0])).toBe('/promocoes/P-1%2F2?visao=convidados&q=MLB1');
    expect(urlDetalhe(p.participando[0])).toBe('/promocoes/P-1%2F2?visao=participando&q=MLB2');
  });
});
