import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ListaPorProduto } from '../lista-por-produto';
import { usePromocoesPorProduto } from '@/hooks/usePromocoesPorProduto';
import { usePodeExecutarOperacao } from '@/hooks/useOperacoes';
import type { LinhaCampanha } from '@/lib/promocoes-por-produto';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/hooks/usePromocoesPorProduto', () => ({ usePromocoesPorProduto: vi.fn() }));
vi.mock('@/hooks/useOperacoes', () => ({ usePodeExecutarOperacao: vi.fn() }));
vi.mock('@/hooks/useConfiguracoes', () => ({ usePisoPlanilha: () => ({ data: 'liquido' }) }));

const cor = { cor: 'Dourada', sku: '00123', custo: 10, liquido: 18, semaforo: 'verde', motivo: null, comissao_pct: 12, comissao_fixa: 0, frete: 0, aliquota_pct: 8 };
const linha = (o: { grupo?: LinhaCampanha['grupo']; tipo?: string; id?: string; mlb?: string; outroHorario?: boolean; inativo?: boolean; pai?: string; resultado?: LinhaCampanha['resultado']; item?: object } = {}): LinhaCampanha => ({
  grupo: o.grupo ?? 'convidado', outroHorario: o.outroHorario ?? false, inativo: o.inativo ?? false, resultado: o.outroHorario ? 'indisponivel' : o.resultado ?? 'verde', lucro: o.outroHorario ? null : 8,
  promocao: { promocao_id: o.id ?? 'D', tipo: o.tipo ?? 'DEAL', nome: `Campanha ${o.id ?? 'D'}`, status: 'started', inicio: null, fim: '2027-01-10T15:00:00Z',
    prazo_adesao: null, beneficios: null, contagem: null, erro: null, itens_sincronizados_em: '2026-12-29T12:00:00Z', rodada_em_curso: null },
  item: { ml_item_id: o.mlb ?? 'MLB1', status: 'candidate', preco_original: 40, preco_promo: null, preco_min: null, preco_max: null, preco_sugerido: 30,
    preco_avaliado: 30, ml_pct: null, estoque_min: null, titulo: 'Lantejoula', thumbnail: null, permalink: null, projecao: [cor], pior_semaforo: o.resultado ?? 'verde', ...o.item } as never,
  chave: o.pai ?? '900', codigoPai: o.pai ?? '900', nome: 'Lantejoula', texto: 'lantejoula',
});
const dados = (linhas: LinhaCampanha[], extra = {}) =>
  vi.mocked(usePromocoesPorProduto).mockReturnValue({ linhas, isLoading: false, isError: false, refetch: vi.fn(), semMapa: false, leiturasIncompletas: 0, ...extra } as never);
const abrir = (q = 'lantejoula', extra = '') => render(<MemoryRouter initialEntries={[`/promocoes?aba=produto${q ? `&q=${q}` : ''}${extra}`]}><ListaPorProduto /></MemoryRouter>);

describe('ListaPorProduto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePodeExecutarOperacao).mockReturnValue(true);
    dados([linha(), linha({ grupo: 'participando', id: 'E' })]);
  });

  it('sem busca pede para digitar e não consulta nada', () => {
    abrir('');
    expect(screen.getByText('Busque um produto ou escolha um filtro')).toBeTruthy();
    expect(usePromocoesPorProduto).toHaveBeenLastCalledWith(false);
  });

  it('digitar mostra o produto com os dois grupos, o lucro e os links do detalhe', async () => {
    abrir('');
    await userEvent.type(screen.getByRole('textbox', { name: 'Buscar promoções de um produto' }), 'lantejoula');
    const bloco = await screen.findByRole('region', { name: 'Lantejoula' });
    expect(within(bloco).getByRole('heading', { name: /Participando/ })).toBeTruthy();
    expect(within(bloco).getByRole('heading', { name: /Convidado/ })).toBeTruthy();
    expect(within(bloco).getAllByText(/lucro estimado R\$\s8,00/)).toHaveLength(2);
    expect(within(bloco).getByRole('link', { name: 'Aderir a Campanha D com MLB1' })).toHaveAttribute('href', '/promocoes/D?visao=convidados&q=MLB1');
    expect(within(bloco).getByRole('link', { name: 'Sair de Campanha E com MLB1' })).toHaveAttribute('href', '/promocoes/E?visao=participando&q=MLB1');
  });

  it('sem permissão não mostra Aderir nem Sair, mas a campanha segue com link', () => {
    vi.mocked(usePodeExecutarOperacao).mockReturnValue(false);
    abrir();
    expect(screen.queryByRole('link', { name: /Aderir|Sair/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Campanha D' })).toBeTruthy();
  });

  it('tipo que o PubliAI não opera manda para o Mercado Livre', () => {
    dados([linha({ tipo: 'MARKETPLACE_CAMPAIGN' })]);
    abrir();
    expect(screen.queryByRole('link', { name: /Aderir/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Gerenciar no Mercado Livre/ })).toBeTruthy();
  });

  it('convite de outro horário não mostra preço nem lucro da oferta atual', () => {
    dados([linha({ tipo: 'LIGHTNING', outroHorario: true })]);
    abrir();
    expect(screen.getByText('Convite para outro horário')).toBeTruthy();
    expect(screen.queryByText(/lucro estimado/)).toBeNull();
    expect(screen.queryByText(/30,00/)).toBeNull();
  });

  it('clicar no preço ou no ícone abre o cálculo do que vai ser descontado', async () => {
    dados([linha()]);
    abrir();
    await userEvent.click(screen.getByRole('button', { name: /30,00.*Ver cálculo de Campanha D com MLB1/ }));
    const painel = screen.getByRole('dialog');
    expect(within(painel).getByText(/comissão −R\$\s3,60/)).toBeTruthy();
    expect(within(painel).getByText(/imposto −R\$\s2,40/)).toBeTruthy();
    expect(within(painel).getByText(/custo do produto/)).toBeTruthy();
  });

  it('convite de outro horário não tem cálculo para abrir', () => {
    dados([linha({ tipo: 'LIGHTNING', outroHorario: true })]);
    abrir();
    expect(screen.queryByRole('button', { name: /Ver cálculo/ })).toBeNull();
  });

  it('produto inativo no ML: convite não aparece e a tela diz por quê; participação fica com selo', () => {
    dados([linha({ inativo: true })]);
    const { unmount } = abrir();
    expect(screen.queryByRole('link', { name: /Aderir/ })).toBeNull();
    expect(screen.getByText(/1 convite oculto/)).toBeTruthy();
    unmount();
    dados([linha({ inativo: true, grupo: 'participando' })]);
    abrir();
    expect(screen.getByText('Anúncio inativo')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Sair de/ })).toBeTruthy();
  });

  it('a campanha aparece uma vez e cada variação tem foto ampliável, SKU e atalho do anúncio', async () => {
    const foto = { thumbnail: 'http://http2.mlstatic.com/D_1-I.jpg', permalink: 'https://produto.mercadolivre.com.br/MLB-1' };
    dados([linha({ grupo: 'participando', item: foto }), linha({ grupo: 'participando', mlb: 'MLB2', item: { ...foto, permalink: 'https://produto.mercadolivre.com.br/MLB-2' } })]);
    abrir();
    expect(screen.getAllByRole('link', { name: 'Campanha D' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Campanha D' })).toHaveAttribute('href', '/promocoes/D?visao=participando&pai=900');
    const ml = screen.getByRole('link', { name: 'Abrir MLB2 no Mercado Livre' });
    expect(ml).toHaveAttribute('href', 'https://produto.mercadolivre.com.br/MLB-2');
    expect(ml).toHaveAttribute('target', '_blank');
    await userEvent.click(screen.getByRole('button', { name: 'Ampliar foto de Dourada 00123, MLB2' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('sem cálculo, a linha diz o motivo em vez de só um ícone', async () => {
    dados([{ ...linha({ resultado: 'indisponivel', item: { projecao: [{ ...cor, liquido: null, semaforo: 'indisponivel', motivo: 'kit_divergente' }] } }), lucro: null }]);
    abrir();
    expect(screen.getByText('sem cálculo: kit a conferir')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Ver cálculo/ }));
    expect(screen.getByText('Kit: unidades do anúncio diferentes do cadastro')).toBeTruthy();
  });

  it('tarifa indisponível aparece como o motivo, não como "sem líquido"', () => {
    dados([{ ...linha({ resultado: 'indisponivel', item: { projecao: [{ ...cor, liquido: null, semaforo: 'indisponivel', motivo: 'erro_tarifa' }] } }), lucro: null }]);
    abrir();
    expect(screen.getByText('sem cálculo: tarifa do Mercado Livre indisponível')).toBeTruthy();
  });

  it('cores sem cálculo por motivos diferentes mostram todos', () => {
    const sem = (motivo: string) => ({ ...cor, liquido: null, semaforo: 'indisponivel', motivo });
    dados([{ ...linha({ resultado: 'indisponivel', item: { projecao: [sem('sem_cadastro'), sem('erro_tarifa'), sem('erro_tarifa')] } }), lucro: null }]);
    abrir();
    expect(screen.getByText('sem cálculo: sem custo no PubliAI; tarifa do Mercado Livre indisponível')).toBeTruthy();
  });

  it('MLB com várias cores abre a lista de cores e SKUs', async () => {
    dados([linha({ item: { projecao: [cor, { ...cor, cor: 'Prata', sku: '00124' }] } })]);
    abrir();
    expect(screen.getByText('Prata 00124')).not.toBeVisible();
    await userEvent.click(screen.getByText('Dourada 00123 e mais 1'));
    expect(screen.getByText('Prata 00124')).toBeVisible();
  });

  it('parte do ML aparece como estimativa ao lado do lucro garantido', () => {
    dados([linha({ item: { ml_pct: 5 } })]);
    abrir();
    expect(screen.getByText(/lucro estimado R\$\s8,00/)).toBeTruthy();
    expect(screen.getByText(/ML banca \+R\$\s2,00/)).toBeTruthy();
  });

  it('filtro sem busca lista a loja toda; limpar volta ao começo', async () => {
    dados([linha({ grupo: 'participando', resultado: 'vermelho' }), { ...linha({ pai: '901', mlb: 'MLB9' }), nome: 'Glitter' }]);
    abrir('');
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar por resultado' }));
    await userEvent.click(screen.getByRole('option', { name: /Prejuízo/ }));
    expect(usePromocoesPorProduto).toHaveBeenLastCalledWith(true);
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('region', { name: 'Lantejoula' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Glitter' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Limpar filtros/ }));
    expect(screen.getByText('Busque um produto ou escolha um filtro')).toBeTruthy();
  });

  it('link com filtros abre já filtrado e vazio explica que foi o filtro', () => {
    abrir('', '&resultado=vermelho&situacao=participando');
    expect(screen.getByRole('button', { name: 'Resultado: Prejuízo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Situação: Participando' })).toBeTruthy();
    expect(screen.getByText('Nenhuma campanha com esses filtros')).toBeTruthy();
  });

  it('erro não vira lista vazia', () => {
    dados([], { linhas: undefined, isError: true });
    abrir();
    expect(screen.getByText('Não foi possível carregar as promoções dos produtos.')).toBeTruthy();
    expect(screen.queryByText(/Nenhuma campanha/)).toBeNull();
  });

  it('vazio com leitura incompleta e sem mapa de produtos avisa', () => {
    dados([], { leiturasIncompletas: 2, semMapa: true });
    abrir();
    expect(screen.getByText(/Nenhuma campanha para essa busca/)).toBeTruthy();
    expect(screen.getByText(/2 campanhas/)).toBeTruthy();
    expect(screen.getByText(/separados por anúncio/)).toBeTruthy();
  });

  it('busca nova volta para a primeira página', async () => {
    dados(Array.from({ length: 25 }, (_, i) => ({ ...linha({ mlb: `MLB${i}`, pai: String(i) }), nome: `Lantejoula ${String(i).padStart(2, '0')}` })));
    abrir('lante');
    await userEvent.click(screen.getByRole('button', { name: /próxima/i }));
    expect(screen.queryByRole('region', { name: 'Lantejoula 00' })).toBeNull();
    await userEvent.type(screen.getByRole('textbox', { name: 'Buscar promoções de um produto' }), 'joula');
    expect(await screen.findByRole('region', { name: 'Lantejoula 00' })).toBeTruthy();
  });
});
