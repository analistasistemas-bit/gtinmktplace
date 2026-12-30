import { describe, expect, it, vi } from 'vitest';
import type { CorProjetada, PaiDoItem, Participacao, Promocao } from '@/lib/promocoes';
import { SEM_FILTRO, buscarProdutos, contagensProduto, convitesInativos, escreverFiltroProduto, indexarCampanhas, lerFiltroProduto, urlCampanha, urlDetalhe, type BlocoCampanha } from '../promocoes-por-produto';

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
const linhasDe = (cs: BlocoCampanha[]) => cs.flatMap((c) => c.linhas);
const comLucro = (sku: string, liquido: number, semaforo: string) => ({
  sku, cor: sku, custo: 10, piso: 15, liquido, semaforo, motivo: null, comissao_pct: 12, comissao_fixa: 0, frete: 0, aliquota_pct: 8,
}) as CorProjetada;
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
    expect(linhasDe(r[0].participando).map((l) => l.item.ml_item_id)).toEqual(['MLB2']);
    expect(linhasDe(r[0].convidado).map((l) => l.item.ml_item_id)).toEqual(['MLB1']);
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
    expect(r[0].participando[0].linhas[0].outroHorario).toBe(false);
    expect(r[0].convidado[0].linhas[0].outroHorario).toBe(true);
    expect(rodar([item({ status: 'started', convite_aberto: true, preco_max: 18 })], 'lantejoula', p)[0].convidado).toEqual([]);
  });

  it('anúncio inativo no ML: convite some e é contado; participação fica marcada, para poder sair', () => {
    const linhas = indexarCampanhas({
      itens: [item({}), item({ ml_item_id: 'MLB2', status: 'started' })], promocoes: [promo({})], pais: PAIS, agoraMs: AGORA, noAr: new Map([['MLB1', false], ['MLB2', false]]),
    });
    const [p] = buscarProdutos(linhas, 'lantejoula');
    expect(p.convidado).toEqual([]);
    expect(p.participando[0].linhas[0].inativo).toBe(true);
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
    expect(rodar(itens, '##')).toEqual([]);
    expect(rodar(itens, 'glitter')).toEqual([]);
  });

  it('sem vínculo, cada anúncio é um bloco; o par de catálogo usa o MLB do normal', () => {
    const r = rodar([item({ ml_item_id: 'MLB8' }), item({ ml_item_id: 'MLB9', anuncio_normal_id: 'MLB8', promocao_id: 'E' }), item({ ml_item_id: 'MLB10' })],
      'lantejoula', [promo({}), promo({ promocao_id: 'E' })]);
    expect(r.map((p) => p.chave).sort()).toEqual(['MLB10', 'MLB8']);
  });

  const tres = () => indexarCampanhas({
    itens: [
      item({ status: 'started', projecao: [comLucro('a', 18, 'verde')] }),
      item({ ml_item_id: 'MLB2', status: 'started', projecao: [comLucro('b', 7, 'vermelho')], pior_semaforo: 'vermelho' }),
      item({ promocao_id: 'E', projecao: [comLucro('a', 12, 'amarelo')], pior_semaforo: 'amarelo' }),
    ],
    promocoes: [promo({}), promo({ promocao_id: 'E' })], pais: PAIS, agoraMs: AGORA, noAr: new Map(),
  });

  it('a campanha aparece uma vez, com as variações dentro; participando traz o pior resultado primeiro', () => {
    const [p] = buscarProdutos(tres(), 'lantejoula');
    expect(p.participando).toHaveLength(1);
    expect(p.participando[0].linhas.map((l) => [l.item.ml_item_id, l.lucro])).toEqual([['MLB2', -3], ['MLB1', 8]]);
    expect(p.convidado.map((c) => c.promocao.promocao_id)).toEqual(['E']);
  });

  it('MLB com várias cores mostra e ordena pelo pior lucro entre as cores da pior situação', () => {
    // Custo alto dá o maior prejuízo mesmo com líquido maior: 40 − 60 = −20; a de menor líquido perde só 1.
    const cara = { ...comLucro('b', 40, 'vermelho'), custo: 60 };
    const linhas = indexarCampanhas({
      itens: [
        item({ status: 'started', projecao: [comLucro('c', 0, 'vermelho')], pior_semaforo: 'vermelho' }),
        item({ ml_item_id: 'MLB2', status: 'started', projecao: [comLucro('a', 9, 'vermelho'), cara, comLucro('d', 18, 'verde')], pior_semaforo: 'vermelho' }),
      ],
      promocoes: [promo({})], pais: PAIS, agoraMs: AGORA, noAr: new Map(),
    });
    const [p] = buscarProdutos(linhas, 'lantejoula');
    expect(p.participando[0].linhas.map((l) => [l.item.ml_item_id, l.lucro])).toEqual([['MLB2', -20], ['MLB1', -10]]);
  });

  it('convites trazem o melhor resultado primeiro, entre campanhas e dentro delas; sem cálculo por último', () => {
    const linhas = indexarCampanhas({
      itens: [
        item({ projecao: [], pior_semaforo: 'indisponivel' }),
        item({ ml_item_id: 'MLB2', projecao: [comLucro('b', 16, 'verde')] }),
        item({ promocao_id: 'E', projecao: [comLucro('a', 20, 'verde')] }),
      ],
      promocoes: [promo({}), promo({ promocao_id: 'E' })], pais: PAIS, agoraMs: AGORA, noAr: new Map(),
    });
    const [p] = buscarProdutos(linhas, 'lantejoula');
    expect(p.convidado.map((c) => c.promocao.promocao_id)).toEqual(['E', 'D']);
    expect(p.convidado[1].linhas.map((l) => l.item.ml_item_id)).toEqual(['MLB2', 'MLB1']);
  });

  it('filtro dispensa a busca e mostra a loja toda; sem busca e sem filtro não lista nada', () => {
    const f = { resultado: { valores: ['vermelho' as const] }, situacao: { valores: ['participando' as const] } };
    const [p] = buscarProdutos(tres(), '', f);
    expect(linhasDe(p.participando).map((l) => l.item.ml_item_id)).toEqual(['MLB2']);
    expect(p.convidado).toEqual([]);
    expect(buscarProdutos(tres(), '', SEM_FILTRO)).toEqual([]);
    expect(buscarProdutos(tres(), 'glitter', f)).toEqual([]);
  });

  it('cada contagem respeita a busca e o outro filtro, nunca o próprio; convite inativo não conta', () => {
    const c = contagensProduto(tres(), 'lantejoula', { resultado: { valores: ['vermelho'] }, situacao: { valores: ['participando'] } });
    expect(Object.fromEntries(c.resultado)).toEqual({ verde: 1, vermelho: 1 });
    expect(Object.fromEntries(c.situacao)).toEqual({ participando: 1 });
    const inativo = indexarCampanhas({ itens: [item({})], promocoes: [promo({})], pais: PAIS, agoraMs: AGORA, noAr: new Map([['MLB1', false]]) });
    expect(contagensProduto(inativo, '', SEM_FILTRO).resultado.size).toBe(0);
    expect(convitesInativos(inativo, '', { resultado: { valores: ['verde'] }, situacao: null })).toBe(1);
    expect(convitesInativos(inativo, '', { resultado: { valores: ['vermelho'] }, situacao: null })).toBe(0);
  });

  it('convite de outro horário conta como sem cálculo: o semáforo gravado é o da oferta atual', () => {
    const [p] = rodar([item({ status: 'started', convite_aberto: true, preco_max: 28, projecao: [comLucro('a', 18, 'verde')] })], 'lantejoula', [promo({ tipo: 'LIGHTNING' })]);
    expect([p.participando[0].linhas[0].resultado, p.convidado[0].linhas[0].resultado]).toEqual(['verde', 'indisponivel']);
    expect(p.convidado[0].linhas[0].lucro).toBeNull();
  });

  it('filtros vão e voltam pela URL sem mexer nos outros parâmetros; valor inválido some', () => {
    const f = { resultado: { valores: ['vermelho' as const, 'amarelo' as const], negar: true }, situacao: { valores: ['convidado' as const] } };
    const sp = escreverFiltroProduto(new URLSearchParams('aba=produto&q=x'), f);
    expect(sp.get('aba')).toBe('produto');
    expect(sp.get('q')).toBe('x');
    expect(lerFiltroProduto(sp)).toEqual(f);
    expect(escreverFiltroProduto(sp, SEM_FILTRO).toString()).toBe('aba=produto&q=x');
    expect(lerFiltroProduto(new URLSearchParams('resultado=zzz'))).toEqual(SEM_FILTRO);
  });

  it('nome da campanha abre o detalhe com todas as variações do produto; sem produto, pelo MLB', () => {
    const [p] = rodar([item({})], 'lantejoula');
    expect(urlCampanha(p.convidado[0].linhas[0])).toBe('/promocoes/D?visao=convidados&pai=900');
    const [s] = rodar([item({ ml_item_id: 'MLB8' })], 'lantejoula');
    expect(urlCampanha(s.convidado[0].linhas[0])).toBe('/promocoes/D?visao=convidados&q=MLB8');
  });

  it('link abre a visão certa do detalhe, filtrada pelo MLB da operação', () => {
    const [p] = rodar([item({ promocao_id: 'P-1/2' }), item({ promocao_id: 'P-1/2', ml_item_id: 'MLB2', status: 'pending' })], 'lantejoula', [promo({ promocao_id: 'P-1/2' })]);
    expect(urlDetalhe(p.convidado[0].linhas[0])).toBe('/promocoes/P-1%2F2?visao=convidados&q=MLB1');
    expect(urlDetalhe(p.participando[0].linhas[0])).toBe('/promocoes/P-1%2F2?visao=participando&q=MLB2');
  });
});
