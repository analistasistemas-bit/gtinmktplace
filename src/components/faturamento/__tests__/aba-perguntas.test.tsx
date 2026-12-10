import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AbaPerguntas } from '../aba-perguntas';
import type { Pergunta, PaginaPerguntas } from '@/lib/perguntas';

const fetchMock = vi.fn();
const exportarMock = vi.fn();
const montarReportSpy = vi.fn();
const responderMock = vi.fn();
const dispensarMock = vi.fn();
const sugerirMock = vi.fn();

vi.mock('@/lib/perguntas', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/perguntas')>();
  return {
    ...actual,
    fetchPerguntasPagina: (...args: Parameters<typeof actual.fetchPerguntasPagina>) => fetchMock(...args),
    buscarPerguntas: () => exportarMock(),
    responderPergunta: (...args: Parameters<typeof actual.responderPergunta>) => responderMock(...args),
    dispensarPerguntas: (...args: Parameters<typeof actual.dispensarPerguntas>) => dispensarMock(...args),
    sugerirResposta: (...args: Parameters<typeof actual.sugerirResposta>) => sugerirMock(...args),
  };
});

vi.mock('@/components/export/botao-exportar', () => ({
  BotaoExportar: (props: { montarReport: () => Promise<unknown> }) => {
    montarReportSpy(props.montarReport);
    return null;
  },
}));

const base = {
  item_id: 'MLB123', item_titulo: 'Produto X', texto: 'Tem estoque?', status: 'ANSWERED',
  resposta: 'Temos.', respondida_em: null, criada_em: '2026-07-10T10:00:00Z',
};

const PERGUNTAS: Pergunta[] = [
  { id: 'q-1', question_id: 1, comprador_id: 10, comprador_nick: 'MARIA_01', comprador_nome: null, ...base },
  { id: 'q-2', question_id: 2, comprador_id: 20, comprador_nick: 'OLCA4176283', comprador_nome: 'CARLA FABIANA DE OLIVEIRA PINTO', ...base },
];

function pagina(itens: Pergunta[], total: number): PaginaPerguntas {
  return { itens, total };
}

function renderAba() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><AbaPerguntas /></QueryClientProvider>);
  return qc;
}

describe('AbaPerguntas', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    exportarMock.mockReset();
    montarReportSpy.mockReset();
    responderMock.mockReset();
    responderMock.mockResolvedValue({ ok: true });
    dispensarMock.mockReset();
    dispensarMock.mockResolvedValue(1);
    fetchMock.mockResolvedValue(pagina(PERGUNTAS, 2));
  });

  it('pendente em anúncio pausado: avisa que o ML só aceita resposta com o anúncio ativo', async () => {
    fetchMock.mockResolvedValue(pagina([{ ...PERGUNTAS[0], status: 'UNANSWERED', resposta: null, anuncio_status: 'paused' }], 1));
    renderAba();
    expect(await screen.findByText('Anúncio pausado')).toBeInTheDocument();
    expect(screen.getByText(/reative o anúncio no Mercado Livre para responder/i)).toBeInTheDocument();
  });

  it('pendente em anúncio ativo: sem aviso', async () => {
    fetchMock.mockResolvedValue(pagina([{ ...PERGUNTAS[0], status: 'UNANSWERED', resposta: null, anuncio_status: 'active' }], 1));
    renderAba();
    await screen.findByText('Tem estoque?');
    expect(screen.queryByText(/Anúncio (pausado|finalizado|inativo)/)).not.toBeInTheDocument();
  });

  it('pendente em anúncio pausado: Dispensar tira da fila e refaz lista e badge', async () => {
    fetchMock.mockResolvedValueOnce(pagina([{ ...PERGUNTAS[0], status: 'UNANSWERED', resposta: null, anuncio_status: 'paused' }], 1));
    fetchMock.mockResolvedValue(pagina([], 0));
    const qc = renderAba();
    const invalidar = vi.spyOn(qc, 'invalidateQueries');
    await userEvent.click(await screen.findByRole('button', { name: 'Dispensar' }));
    expect(dispensarMock).toHaveBeenCalledWith([1]);
    expect(await screen.findByText('Nenhuma pergunta pendente.')).toBeInTheDocument();
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['perguntasNaoRespondidas'] });
    expect(responderMock).not.toHaveBeenCalled();
  });

  it('grupo misto (um pausado, um ativo): dispensa só a do anúncio pausado', async () => {
    const r = { ...PERGUNTAS[0], status: 'UNANSWERED', resposta: null };
    fetchMock.mockResolvedValue(pagina([
      { ...r, id: 'g-1', question_id: 201, item_id: 'MLB1', anuncio_status: 'paused' },
      { ...r, id: 'g-2', question_id: 202, item_id: 'MLB2', anuncio_status: 'active' },
    ], 2));
    renderAba();
    await userEvent.click(await screen.findByRole('button', { name: 'Dispensar 1 de 2' }));
    expect(dispensarMock).toHaveBeenCalledWith([201]);
  });

  it('dispensada (aba Todas): marca Dispensada, sem botão Dispensar, ainda dá para responder', async () => {
    fetchMock.mockResolvedValue(pagina([{ ...PERGUNTAS[0], status: 'UNANSWERED', resposta: null, dispensada_em: '2026-11-24T12:00:00Z' }], 1));
    renderAba();
    expect(await screen.findByText('Dispensada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dispensar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Responder' })).toBeInTheDocument();
  });

  it('pergunta respondida não oferece Dispensar', async () => {
    renderAba();
    await screen.findByText('· Carla Fabiana');
    expect(screen.queryByRole('button', { name: /Dispensar/ })).not.toBeInTheDocument();
  });

  it('abre na aba Pendentes, página 1', async () => {
    renderAba();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [pag, tam, filtro] = fetchMock.mock.calls[0];
    expect(pag).toBe(1);
    expect(tam).toBe(20);
    expect(filtro).toEqual({ status: 'pendentes' });
  });

  it('aponta o atalho para as perguntas no ML, não para o anúncio', async () => {
    renderAba();
    expect((await screen.findAllByRole('link', { name: 'Abrir perguntas no Mercado Livre' }))[0])
      .toHaveAttribute('href', 'https://www.mercadolivre.com.br/perguntas/vendedor');
  });

  it('prefere o nome civil ao apelido do ML, como na aba Vendas', async () => {
    renderAba();
    expect(await screen.findByText('· Carla Fabiana')).toBeInTheDocument();
    expect(screen.queryByText('· OLCA4176283')).not.toBeInTheDocument();
  });

  it('cai no apelido quando o comprador nunca comprou', async () => {
    renderAba();
    expect(await screen.findByText('· MARIA_01')).toBeInTheDocument();
  });

  it('navegar de página e trocar de aba refazem a busca e voltam para a página 1', async () => {
    fetchMock.mockResolvedValue(pagina(Array.from({ length: 20 }, (_, i) => PERGUNTAS[i % 2]), 47));
    renderAba();
    await screen.findByText(/de 47 perguntas/i);

    await userEvent.click(screen.getByRole('button', { name: 'Página 3' }));
    await waitFor(() => expect(fetchMock.mock.calls.at(-1)![0]).toBe(3));

    await userEvent.click(screen.getByRole('tab', { name: 'Respondidas' }));
    await waitFor(() => {
      const [pag, , filtro] = fetchMock.mock.calls.at(-1)!;
      expect(pag).toBe(1);
      expect(filtro).toEqual({ status: 'respondidas' });
    });
  });

  it('mostra o total no rodapé de paginação', async () => {
    fetchMock.mockResolvedValue(pagina(PERGUNTAS, 47));
    renderAba();
    expect(await screen.findByText(/de 47 perguntas/i)).toBeInTheDocument();
  });

  it('aba sem resultado mostra o vazio específico da aba, não o genérico', async () => {
    fetchMock.mockResolvedValue(pagina([], 0));
    renderAba();
    expect(await screen.findByText('Nenhuma pergunta pendente.')).toBeInTheDocument();
  });

  it('página deixa de existir (total encolheu) e a busca refaz para a última página válida', async () => {
    fetchMock.mockResolvedValue(pagina(Array.from({ length: 20 }, (_, i) => PERGUNTAS[i % 2]), 47));
    const qc = renderAba();
    await screen.findByText(/de 47 perguntas/i);

    await userEvent.click(screen.getByRole('button', { name: 'Página 3' }));
    await waitFor(() => expect(fetchMock.mock.calls.at(-1)![0]).toBe(3));

    // As 7 últimas pendentes da página 3 somem (respondidas aqui ou no ML) — total cai para 40,
    // que só tem 2 páginas: a 3 volta vazia, a 2 continua com itens de verdade.
    // invalidateQueries simula o refetch (polling/resposta) que a página 3 vazia dispararia em
    // produção.
    fetchMock.mockImplementation((pag: number) => Promise.resolve(
      pag === 3 ? pagina([], 40) : pagina(Array.from({ length: 20 }, (_, i) => PERGUNTAS[i % 2]), 40),
    ));
    await qc.invalidateQueries({ queryKey: ['perguntas'] });
    await waitFor(() => expect(fetchMock.mock.calls.at(-1)![0]).toBe(2));
    expect(screen.queryByText('Nenhuma pergunta pendente.')).not.toBeInTheDocument();
  });

  it('falha na busca mostra erro específico, não "nenhuma pergunta pendente"', async () => {
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new Error('rls'));
    renderAba();
    expect(await screen.findByText('Não foi possível carregar as perguntas.')).toBeInTheDocument();
    expect(screen.queryByText('Nenhuma pergunta pendente.')).not.toBeInTheDocument();
  });

  // Caso real (13/08): mesmo comprador, mesmo texto, 5 anúncios — a fila mostrava 5 cards iguais.
  it('junta a mesma pergunta repetida em vários anúncios num card só e responde todas de uma vez', async () => {
    const repetida = {
      ...base, status: 'UNANSWERED', resposta: null, texto: 'Possui a cor 2931 Nautico?',
      comprador_id: 55, comprador_nick: 'COMPRADOR_55', comprador_nome: null,
    };
    fetchMock.mockResolvedValue(pagina([
      { ...repetida, id: 'r-1', question_id: 101, item_id: 'MLB1', item_titulo: 'Fio Porcelana' },
      { ...repetida, id: 'r-2', question_id: 102, item_id: 'MLB2', item_titulo: 'Fio Camafeu' },
      { ...repetida, id: 'r-3', question_id: 103, item_id: 'MLB3', item_titulo: 'Fio Branco' },
    ] as Pergunta[], 3));
    renderAba();

    expect(await screen.findAllByText('Possui a cor 2931 Nautico?')).toHaveLength(1);
    expect(screen.getByText('3 perguntas · 3 anúncios')).toBeInTheDocument();
    expect(screen.getByText('· Fio Camafeu')).toBeInTheDocument();

    // A IA precisa ler os 3 anúncios: a sugestão é enviada em todos.
    sugerirMock.mockResolvedValue({ ok: true, sugestao: '' });
    await userEvent.click(screen.getByRole('button', { name: /Sugerir resposta/ }));
    expect(sugerirMock).toHaveBeenCalledWith('Possui a cor 2931 Nautico?', 'Fio Porcelana', ['MLB1', 'MLB2', 'MLB3']);

    await userEvent.type(screen.getByRole('textbox'), 'Temos sim.');
    await userEvent.click(screen.getByRole('button', { name: /Responder as 3/ }));

    await waitFor(() => expect(responderMock).toHaveBeenCalledTimes(3));
    expect(responderMock.mock.calls.map((c) => c[0])).toEqual([101, 102, 103]);
    expect(responderMock.mock.calls.every((c) => c[1] === 'Temos sim.')).toBe(true);
  });

  // No caso real duas das cinco perguntas caíram no MESMO anúncio: o card conta perguntas e
  // anúncios separado, e não repete o título na lista.
  it('perguntas repetidas no mesmo anúncio contam uma vez na lista de anúncios', async () => {
    const repetida = {
      ...base, status: 'UNANSWERED', resposta: null, texto: 'Possui a cor 2931 Nautico?',
      comprador_id: 55, comprador_nick: 'COMPRADOR_55', comprador_nome: null,
    };
    fetchMock.mockResolvedValue(pagina([
      { ...repetida, id: 'r-1', question_id: 101, item_id: 'MLB1', item_titulo: 'Fio Porcelana' },
      { ...repetida, id: 'r-2', question_id: 102, item_id: 'MLB1', item_titulo: 'Fio Porcelana' },
      { ...repetida, id: 'r-3', question_id: 103, item_id: 'MLB2', item_titulo: 'Fio Camafeu' },
    ] as Pergunta[], 3));
    renderAba();

    expect(await screen.findByText('3 perguntas · 2 anúncios')).toBeInTheDocument();
    expect(screen.getAllByText('· Fio Porcelana')).toHaveLength(1);

    // A resposta continua indo para as 3 perguntas — cada question_id precisa da sua no ML.
    await userEvent.type(screen.getByRole('textbox'), 'Temos sim.');
    await userEvent.click(screen.getByRole('button', { name: /Responder as 3/ }));
    await waitFor(() => expect(responderMock).toHaveBeenCalledTimes(3));
  });

  it('exportar puxa a lista inteira filtrada pela aba ativa, não só a página visível', async () => {
    exportarMock.mockResolvedValue(PERGUNTAS); // as duas são ANSWERED
    renderAba();
    await waitFor(() => expect(montarReportSpy).toHaveBeenCalled());

    const montarReport = montarReportSpy.mock.calls.at(-1)![0];
    const report = (await montarReport()) as { linhas: unknown[] };
    // Aba padrão é Pendentes; as duas perguntas mockadas são ANSWERED → relatório vem vazio.
    expect(report.linhas).toHaveLength(0);
  });
});
