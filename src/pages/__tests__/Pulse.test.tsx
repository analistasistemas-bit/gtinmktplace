import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { QK } from '@/lib/queries';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Pulse from '../Pulse';
import type { PulseProduto, PulseResumoOfertas } from '@/lib/pulse';
import { contarPulseAlertas, fetchPulseResumoOfertas } from '@/lib/pulse';
import type { ViewSalva } from '@/lib/views';
import { REGISTRO_RADAR } from '@/lib/pulse-radar-colunas';

const views = vi.hoisted(() => ({ lista: [] as ViewSalva[] }));
const mut = () => ({ mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() });
vi.mock('@/hooks/useViews', () => ({
  useViews: () => ({ data: views.lista, isSuccess: true }),
  useMutacoesViews: () => ({ criar: mut(), atualizar: mut(), apagar: mut(), favoritar: mut() }),
  erroView: (e: unknown) => e,
}));
// Sonar e Alertas têm testes próprios; aqui só importa a troca de aba e o atalho "Ver no Radar".
vi.mock('../PulseSonar', () => ({ default: () => <p>conteúdo do sonar</p> }));
vi.mock('@/components/pulse/aba-alertas', () => ({
  AbaAlertas: ({ onVerRadar }: { onVerRadar: () => void }) => <button type="button" onClick={onVerRadar}>Ver mais caros no Radar</button>,
}));

vi.mock('@/hooks/useModulosHabilitados', () => ({
  useModulosHabilitados: () => ({ data: ['pulse'], isLoading: false }),
}));

const produtos = vi.hoisted(() => ({ lista: [] as PulseProduto[] }));
const resumos = vi.hoisted(() => ({ mapa: new Map<string, PulseResumoOfertas>() }));

vi.mock('@/lib/pulse', async () => {
  const real = await vi.importActual<typeof import('@/lib/pulse')>('@/lib/pulse');
  return {
    ...real,
    fetchPulseProdutos: vi.fn(async () => produtos.lista),
    fetchPulseResumoOfertas: vi.fn(async () => resumos.mapa),
    contarPulseAlertas: vi.fn(async () => 0),
    // A coluna "Sobra hoje" lê o contexto de margem da página inteira: sem mock, o `...real` levaria
    // a query ao Supabase de verdade (os produtos do teste têm `codigo_pai`, então ela é habilitada).
    fetchContextoMargemEmLote: vi.fn(async () => new Map()),
    // Mesma razão: a coluna de tendência dispara uma query própria assim que o resumo chega.
    fetchPulseHistoricoOfertas: vi.fn(async () => new Map()),
  };
});

const produto = (over: Partial<PulseProduto> = {}): PulseProduto => ({
  id: 'produto-1', catalog_product_id: 'MLB123456', codigo_pai: 'APTAMIL-1800',
  titulo: 'Aptamil', gtin: null, origem: 'auto', status: 'ativo', catalogo_status: 'vinculado',
  ptw_status: null, ptw_preco_sugerido: null, ptw_aplicavel: null, ptw_custos: null,
  ultimo_snapshot_em: null, meu_preco: 100, meu_preco_em: null, anuncio_status: 'active',
  anuncio_sub_status: [], anuncio_status_em: null, comissao_pct: null, comissao_fixa: null,
  comissao_preco: null, comissao_em: null, ...over,
});

const resumo = (menorRelevante: number | null): PulseResumoOfertas => ({
  menorPreco: menorRelevante, menorObservado: menorRelevante, menorRelevante,
  maiorRelevante: menorRelevante, nOfertas: 1, nOfertasRelevantes: menorRelevante == null ? 0 : 1,
  precosRelevantes: menorRelevante == null ? [] : [menorRelevante], abaixoDaReferencia: null,
});

function Url() {
  return <output data-testid="url">{useLocation().search}</output>;
}
const url = () => new URLSearchParams(screen.getByTestId('url').textContent!.replace(/^\?/, ''));

export async function renderPulse(
  lista: PulseProduto[], mapa: Map<string, PulseResumoOfertas>, rota = '/pulse',
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  produtos.lista = lista;
  resumos.mapa = mapa;
  const r = render(
    <MemoryRouter initialEntries={[rota]}>
      <Url />
      <QueryClientProvider client={client}><Pulse /></QueryClientProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByText(rota.includes('tab=') && !rota.includes('tab=radar') && !rota.includes('tab=xyz') ? 'Radar' : 'No radar')).toBeInTheDocument());
  return r;
}

// "Você é o menor preço: 0" em verde lê como parabéns por nada. Zero aqui não é bom nem ruim.
describe('Pulse — tom dos KPIs do Radar', () => {
  it('zero em "Você é o menor preço" não é verde', async () => {
    await renderPulse([produto({ meu_preco: 200 })], new Map([['produto-1', resumo(100)]]));
    expect(screen.getByText('Você é o menor preço')).toHaveClass('text-info');
    expect(screen.getByText('Você é o menor preço')).not.toHaveClass('text-success');
  });

  it('com pelo menos um produto no menor preço o card fica verde', async () => {
    await renderPulse([produto({ meu_preco: 50 })], new Map([['produto-1', resumo(100)]]));
    // waitFor: `resumoOfertas` é uma query dependente que só habilita depois de `produtos`
    // resolver — "No radar" já aparece antes dela carregar, então a asserção precisa esperar
    // o próprio recorte, não só a lista.
    await waitFor(() => expect(screen.getByText('Você é o menor preço')).toHaveClass('text-success'));
  });
});

describe('Pulse — texto explicativo da aba Radar', () => {
  it('explica o que o Radar faz e cita o Sonar como par', async () => {
    await renderPulse([produto()], new Map([['produto-1', resumo(100)]]));
    expect(screen.getByText(/o par do Sonar, que prospecta antes de/)).toBeInTheDocument();
  });
});

describe('Pulse — contador de alertas pulsa só quando há pendência', () => {
  it('sem alertas de ação: sem badge nenhum', async () => {
    vi.mocked(contarPulseAlertas).mockResolvedValueOnce(0);
    await renderPulse([produto()], new Map([['produto-1', resumo(100)]]));
    expect(screen.getByRole('tab', { name: 'Alertas' }).querySelector('span')).not.toBeInTheDocument();
  });

  it('com alertas de ação: badge aparece e pulsa', async () => {
    vi.mocked(contarPulseAlertas).mockResolvedValueOnce(3);
    await renderPulse([produto()], new Map([['produto-1', resumo(100)]]));
    const badge = await waitFor(() => {
      const el = screen.getByRole('tab', { name: /Alertas/ }).querySelector('span');
      expect(el).toBeInTheDocument();
      return el as HTMLElement;
    });
    expect(badge).toHaveTextContent('3');
    expect(badge).toHaveClass('animate-pulse');
    expect(badge).toHaveClass('motion-reduce:animate-none');
  });
});

// ADR-0219 F7: facetas Situação e Foco na URL, cards como atalho, abas, Exibição e views.
describe('Pulse › Radar: filtros e views (ADR-0219 F7)', () => {
  // CARO +30%, BARATO -10%, PAUSADO sem comparação (pausado no ML), DIV sem vínculo.
  const lista = [
    produto({ id: 'barato', titulo: 'Gel Barato', codigo_pai: 'P1', meu_preco: 90 }),
    produto({ id: 'caro', titulo: 'Gel Caro', codigo_pai: 'P2', meu_preco: 130 }),
    produto({ id: 'pausado', titulo: 'Solar Pausado', codigo_pai: 'P3', anuncio_status: 'paused', meu_preco: null }),
    produto({ id: 'div', titulo: 'Creme Divergente', codigo_pai: 'P4', catalogo_status: 'ficha_divergente', meu_preco: null }),
  ];
  const mapa = new Map(lista.map((p) => [p.id, resumo(100)]));
  const nomes = ['Gel Barato', 'Gel Caro', 'Solar Pausado', 'Creme Divergente'];
  const visiveis = () => nomes.filter((n) => screen.queryByText(n));
  const view = (id: string, q: string, extra: Partial<ViewSalva> = {}): ViewSalva => ({
    id, nome: id, favorita: false, config: { v: 1, q, exibicao: REGISTRO_RADAR.padrao }, ...extra,
  });
  beforeEach(() => { views.lista = []; sessionStorage.clear(); });

  it('filtros e busca vêm da URL (recarregar mantém o recorte)', async () => {
    await renderPulse(lista, mapa, '/pulse?situacao=pausado&nao=situacao&q=gel');
    await waitFor(() => expect(visiveis()).toEqual(['Gel Barato', 'Gel Caro']));
    expect(screen.getByRole('textbox', { name: 'Buscar produto no radar' })).toHaveValue('gel');
    expect(screen.getByRole('button', { name: 'Situação: não é Pausado' })).toBeInTheDocument();
  });

  it('card de foco liga só aquele valor e desliga no 2º clique; situação fica', async () => {
    await renderPulse(lista, mapa, '/pulse?situacao=ativo');
    await userEvent.click(await screen.findByRole('button', { name: 'Filtrar por Mais caro que o mercado' }));
    await waitFor(() => expect(visiveis()).toEqual(['Gel Caro']));
    expect([url().getAll('foco'), url().getAll('situacao')]).toEqual([['mais_caro'], ['ativo']]);
    await userEvent.click(screen.getByRole('button', { name: 'Remover filtro Mais caro que o mercado' }));
    expect([url().has('foco'), url().getAll('situacao')]).toEqual([false, ['ativo']]);
  });

  it('faceta Foco com 2 valores não acende card; "No radar" limpa facetas e busca, view fica', async () => {
    views.lista = [view('v1', '')];
    await renderPulse(lista, mapa, '/pulse?foco=mais_caro&foco=sem_vinculo&q=e&view=v1');
    await waitFor(() => expect(visiveis()).toEqual(['Gel Caro', 'Creme Divergente']));
    expect(screen.getByRole('button', { name: 'Filtrar por Mais caro que o mercado' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar por No radar' }));
    expect(['foco', 'q', 'view'].map((k) => url().has(k))).toEqual([false, false, true]);
  });

  it('trocar para Sonar e voltar mantém filtros, busca e view; controles só no Radar', async () => {
    views.lista = [view('v1', '')];
    await renderPulse(lista, mapa, '/pulse?situacao=ativo&nao=situacao&q=solar&view=v1');
    await userEvent.click(screen.getByRole('tab', { name: 'Sonar' }));
    expect([url().get('tab'), url().get('situacao'), url().get('nao'), url().get('q'), url().get('view')])
      .toEqual(['sonar', 'ativo', 'situacao', 'solar', 'v1']);
    expect(screen.queryByRole('button', { name: /Situação/ })).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: 'Radar' }));
    expect([url().has('tab'), url().get('situacao'), url().get('nao'), url().get('q'), url().get('view')])
      .toEqual([false, 'ativo', 'situacao', 'solar', 'v1']);
    await waitFor(() => expect(visiveis()).toEqual(['Solar Pausado']));
  });

  it('?tab=xyz e ?tab=radar: só a aba sai da URL e a favorita abre', async () => {
    for (const t of ['xyz', 'radar']) {
      views.lista = [view('v1', 'situacao=pausado', { favorita: true })];
      const r = await renderPulse(lista, mapa, `/pulse?tab=${t}&q=s`);
      await waitFor(() => expect([url().has('tab'), url().get('view'), url().get('situacao'), url().get('q')]).toEqual([false, 'v1', 'pausado', 's']));
      r.unmount();
    }
  });

  it('entrar por Alertas não abre a favorita; ao ir para o Radar ela abre', async () => {
    views.lista = [view('v1', 'situacao=pausado', { favorita: true })];
    await renderPulse(lista, mapa, '/pulse?tab=alertas');
    expect(url().has('view')).toBe(false);
    await userEvent.click(screen.getByRole('tab', { name: 'Radar' }));
    await waitFor(() => expect([url().get('view'), url().get('situacao')]).toEqual(['v1', 'pausado']));
  });

  it('abrir view aplica o filtro; Padrão limpa; busca fica', async () => {
    views.lista = [view('v1', 'foco=sem_vinculo')];
    await renderPulse(lista, mapa, '/pulse?q=e');
    await userEvent.click(screen.getByRole('tab', { name: 'v1' }));
    expect([url().get('view'), url().getAll('foco'), url().get('q')]).toEqual(['v1', ['sem_vinculo'], 'e']);
    await waitFor(() => expect(visiveis()).toEqual(['Creme Divergente']));
    await userEvent.click(screen.getByRole('tab', { name: /^Padrão/ }));
    expect([url().has('view'), url().has('foco'), url().get('q')]).toEqual([false, false, 'e']);
  });

  it('view apagada na URL: fora do Radar fica; ao voltar ao Radar só o id sai', async () => {
    await renderPulse(lista, mapa, '/pulse?tab=alertas&view=apagada&situacao=ativo');
    expect(url().get('view')).toBe('apagada');
    await userEvent.click(screen.getByRole('tab', { name: 'Radar' }));
    await waitFor(() => expect([url().has('view'), url().get('situacao')]).toEqual([false, 'ativo']));
  });

  it('"Ver no Radar" partindo de Foco negado: Foco = só Mais caro (positivo), situação e busca ficam', async () => {
    await renderPulse(lista, mapa, '/pulse?tab=alertas&foco=sem_vinculo&nao=foco&situacao=ativo&q=gel');
    await userEvent.click(screen.getByRole('button', { name: 'Ver mais caros no Radar' }));
    expect([url().has('tab'), url().getAll('foco'), url().getAll('nao'), url().get('situacao'), url().get('q')])
      .toEqual([false, ['mais_caro'], [], 'ativo', 'gel']);
    await waitFor(() => expect(visiveis()).toEqual(['Gel Caro']));
  });

  it('Foco de posição na URL com ofertas carregando: nem vazio nem lista inteira', async () => {
    for (const q of ['foco=mais_caro', 'foco=mais_caro&nao=foco']) {
      vi.mocked(fetchPulseResumoOfertas).mockImplementationOnce(() => new Promise(() => {}));
      const r = await renderPulse(lista, mapa, `/pulse?${q}`);
      await waitFor(() => expect(screen.getByText('Comparando com o mercado…')).toBeInTheDocument());
      expect(screen.queryByText('Nenhum produto neste filtro.')).toBeNull();
      expect(visiveis()).toEqual([]);
      // Contagem de Foco sem ofertas seria 0 inventado: o menu mostra os valores sem número.
      await userEvent.click(screen.getByRole('button', { name: /^Foco:/ }));
      expect(screen.getByRole('option', { name: /Você é o menor preço/ })).not.toHaveTextContent(/\d/);
      await userEvent.keyboard('{Escape}');
      r.unmount();
    }
  });

  it('offline com produtos em cache (ofertas pausadas, não "carregando"): segue esperando; erro terminal libera', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(QK.pulseProdutos, lista);
    onlineManager.setOnline(false);
    try {
      const r = await renderPulse(lista, mapa, '/pulse?foco=mais_caro&nao=foco', client);
      await waitFor(() => expect(screen.getByText('Comparando com o mercado…')).toBeInTheDocument());
      expect(visiveis()).toEqual([]);
      r.unmount();
    } finally {
      onlineManager.setOnline(true);
    }
    vi.mocked(fetchPulseResumoOfertas).mockRejectedValueOnce(new Error('falhou'));
    await renderPulse(lista, mapa, '/pulse?foco=mais_caro&nao=foco');
    // Erro terminal: regra de hoje (sem comparação não casa posição) — "não é Mais caro" mostra todos.
    await waitFor(() => expect(visiveis()).toEqual(nomes));
    expect(screen.queryByText('Comparando com o mercado…')).toBeNull();
  });

  it('Exibição: ocultar Sobra hoje tira o Reprecificar; ocultar Sua posição mantém a fila (mais caro primeiro)', async () => {
    await renderPulse(lista, mapa);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Reprecificar/ }).length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole('button', { name: /Exibição/ }));
    await userEvent.click(screen.getByRole('switch', { name: 'Mostrar coluna Sobra hoje' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Mostrar coluna Sua posição' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: /^Reprecificar/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Sua posição/ })).toBeNull();
    const ordem = screen.getAllByRole('row').map((r) => nomes.find((n) => within(r).queryByText(n))).filter(Boolean);
    expect(ordem.slice(0, 2)).toEqual(['Gel Caro', 'Gel Barato']);
  });

  it('lista curta com filtro vindo de link: a barra de filtros aparece', async () => {
    await renderPulse(lista.slice(0, 2), mapa, '/pulse?foco=mais_caro');
    expect(screen.getByRole('button', { name: 'Foco: Mais caro que o mercado' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Buscar produto no radar' })).toBeInTheDocument();
  });
});
