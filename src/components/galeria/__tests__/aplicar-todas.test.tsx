// ADR-0201, emenda (p): diálogo "Aplicar todas" (prévia única de várias cores e um envio só).
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AplicarTodas } from '../aplicar-todas';
import type { AplicacaoPreparada, Res } from '@/lib/galeria/api';

const api = vi.hoisted(() => ({ prepararAplicacao: vi.fn(), confirmarLote: vi.fn() }));
vi.mock('@/lib/galeria/api', async (orig) => ({ ...(await orig<typeof import('@/lib/galeria/api')>()), ...api }));
const carregarImagem = vi.hoisted(() => vi.fn());
vi.mock('@/lib/galeria/carregar-imagem', () => ({ carregarImagem }));

const ok = <T,>(dados: T): Res<T> => ({ ok: true, dados });
const falha = (status: number, erro: string, corpo: Record<string, unknown> = {}): Res<never> => ({ ok: false, status, erro, corpo });
/** Prévia da cor: em cada MLB sai a foto atual e entra a capa nova; `fica` continua. */
const prep = (cor: string, itens = [`MLB-${cor}`], urlNova: string | null = `nova-${cor}`, urlSai: string | null = `sai-${cor}`): AplicacaoPreparada => ({
  aplicacao_id: `APL-${cor}`, status: 'preparada', itens, manifesto: [{ imagem_id: 'g1', missao: 1, final_sha256: 's' }],
  previa: itens.map((item_id) => ({ item_id, antes: [{ id: 'a', url: urlSai, sai: true }, { id: 'f', url: `fica-${cor}`, sai: false }],
    depois: [{ id: 'novo-1', url: urlNova, nova: true, missao: 1 }, { id: 'f', url: `fica-${cor}`, nova: false }] })),
});
const mlbs = (p: string, n: number) => Array.from({ length: n }, (_, k) => `MLB${p}${k}`);
const enviadas = (...cores: string[]) => ok({ resultados: cores.map((c) => ({ aplicacao_id: `APL-${c}`, status: 'em_andamento' })) });

function montar(cores = ['Rosa', 'Azul']) {
  const p = { aoFechar: vi.fn(), aoEnviar: vi.fn(), aoFamiliaMudou: vi.fn() };
  render(<StrictMode><AplicarTodas mlItemId="MLB1" cores={cores} nomes={{ 1: 'Capa' }} {...p} /></StrictMode>);
  return p;
}
const secao = (cor: string) => screen.findByRole('region', { name: cor });
const botaoEnviar = () => screen.findByRole('button', { name: /^Aplicar n/ });
const srcs = (el: HTMLElement) => [...el.querySelectorAll('img')].map((i) => i.getAttribute('src'));
/** jsdom não carrega imagem: o teste diz se as miniaturas do diálogo já carregaram. */
const completa = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get');
const largura = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get');
let respostas: Record<string, Res<AplicacaoPreparada>>;

beforeEach(() => {
  vi.clearAllMocks();
  respostas = {};
  carregarImagem.mockResolvedValue(true);
  completa.mockReturnValue(true);
  largura.mockReturnValue(100);
  api.prepararAplicacao.mockImplementation(async (_ml: string, cor: string) => respostas[cor] ?? ok(prep(cor)));
  api.confirmarLote.mockResolvedValue(enviadas('Rosa', 'Azul'));
});

describe('AplicarTodas: prévia', () => {
  it('prepara as cores em sequência, nunca em paralelo, sempre em substituir', async () => {
    let soltar!: (r: Res<AplicacaoPreparada>) => void;
    api.prepararAplicacao.mockImplementationOnce(() => new Promise((r) => { soltar = r; }));
    montar();
    expect(await screen.findByText(/cor 1 de 2/)).toBeInTheDocument();
    expect(api.prepararAplicacao).toHaveBeenCalledTimes(1);
    soltar(ok(prep('Rosa')));
    await botaoEnviar();
    expect(api.prepararAplicacao.mock.calls).toEqual([['MLB1', 'Rosa', 'substituir'], ['MLB1', 'Azul', 'substituir']]);
  });

  it('uma seção por cor com a foto que sai e a foto nova', async () => {
    montar();
    for (const cor of ['Rosa', 'Azul']) {
      expect(srcs(await secao(cor))).toEqual([`sai-${cor}`, `fica-${cor}`, `nova-${cor}`, `fica-${cor}`]);
    }
    expect(screen.getByText(/Só as imagens aprovadas entram/)).toBeInTheDocument();
  });

  it('só fica confirmável depois de carregar as fotos novas e as que saem', async () => {
    montar(['Rosa']);
    await botaoEnviar();
    expect(carregarImagem.mock.calls.map((c) => c[0]).sort()).toEqual(['nova-Rosa', 'sai-Rosa']);
  });

  it.each([
    ['recusada no preparar', () => { respostas.Azul = falha(409, 'item_ocupado', { item_id: 'MLB2' }); }, /Outra operação.*MLB2/],
    ['com foto nova sem url', () => { respostas.Azul = ok(prep('Azul', ['MLB2'], null)); }, /carregar a prévia/],
    ['com foto que não carrega', () => { carregarImagem.mockImplementation(async (u: string) => u !== 'nova-Azul'); }, /carregar a prévia/],
  ])('cor %s: mostra o motivo, fica fora do envio e as outras seguem', async (_n, armar, frase) => {
    armar();
    montar();
    const azul = await secao('Azul');
    expect(within(azul).getByRole('alert')).toHaveTextContent(frase);
    expect(await screen.findByText(/^Ficou de fora: Azul\./)).toBeInTheDocument();   // junto do botão, mesmo com a cor fora da vista
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote.mock.calls).toEqual([['MLB1', ['APL-Rosa']]]);
  });

  it('foto que sai sem url não bloqueia a cor', async () => {
    respostas.Rosa = ok(prep('Rosa', ['MLB1'], 'nova-Rosa', null));
    montar(['Rosa']);
    expect(await botaoEnviar()).toBeEnabled();
  });

  it('miniatura que falha já na prévia tira a cor do envio', async () => {
    montar();
    fireEvent.error((await secao('Azul')).querySelector('img[src="nova-Azul"]')!);
    expect(within(await secao('Azul')).getByRole('alert')).toHaveTextContent(/carregar a prévia/);
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote.mock.calls).toEqual([['MLB1', ['APL-Rosa']]]);
  });

  it('miniatura que falha com outra cor ainda em preparo continua fora do envio', async () => {
    let soltar!: (r: Res<AplicacaoPreparada>) => void;
    api.prepararAplicacao.mockImplementation((_ml: string, cor: string) => (cor === 'Azul' ? new Promise((r) => { soltar = r; }) : Promise.resolve(ok(prep(cor)))));
    montar();
    const img = await waitFor(() => { const i = document.querySelector('img[src="nova-Rosa"]'); expect(i).not.toBeNull(); return i!; });
    fireEvent.error(img);
    soltar(ok(prep('Azul')));
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote.mock.calls).toEqual([['MLB1', ['APL-Azul']]]);
  });

  it('miniaturas do diálogo carregam de imediato e o envio espera todas', async () => {
    completa.mockReturnValue(false);
    montar();
    const botao = await botaoEnviar();
    expect([...(await secao('Azul')).querySelectorAll('img')].every((i) => i.getAttribute('loading') === 'eager')).toBe(true);
    await userEvent.click(botao);
    expect(await screen.findByText(/fotos da prévia ainda estão carregando/)).toBeInTheDocument();
    expect(api.confirmarLote).not.toHaveBeenCalled();
    completa.mockReturnValue(true);
    await userEvent.click(botao);
    expect(api.confirmarLote).toHaveBeenCalledTimes(1);
  });

  it('miniatura quebrada que ainda não virou erro na tela: o clique tira a cor e não envia nada', async () => {
    montar();
    const botao = await botaoEnviar();
    const quebrada = (await secao('Azul')).querySelector('img[src="nova-Azul"]')!;
    largura.mockImplementation(function (this: HTMLImageElement) { return this === quebrada ? 0 : 100; });
    await userEvent.click(botao);
    expect(api.confirmarLote).not.toHaveBeenCalled();
    expect(within(await secao('Azul')).getByRole('alert')).toHaveTextContent(/carregar a prévia/);
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote.mock.calls).toEqual([['MLB1', ['APL-Rosa']]]);
  });

  it('Tentar de novo prepara só a cor recusada', async () => {
    respostas.Azul = falha(503, 'ml_indisponivel');
    montar();
    const azul = await secao('Azul');
    respostas.Azul = ok(prep('Azul'));
    await userEvent.click(within(azul).getByRole('button', { name: /Tentar de novo/ }));
    await waitFor(() => expect(within(azul).queryByRole('alert')).toBeNull());
    expect(api.prepararAplicacao.mock.calls.map((c) => c[1])).toEqual(['Rosa', 'Azul', 'Azul']);
    expect(await botaoEnviar()).toHaveTextContent('2 cores');
  });

  it('família mudou: para o laço e avisa a página', async () => {
    respostas.Rosa = falha(409, 'familia_nao_vigente');
    const p = montar();
    await waitFor(() => expect(p.aoFamiliaMudou).toHaveBeenCalledTimes(1));
    expect(api.prepararAplicacao).toHaveBeenCalledTimes(1);
  });

  it('MLB em duas cores: explica e não oferece o envio', async () => {
    respostas.Rosa = ok(prep('Rosa', ['MLB9']));
    respostas.Azul = ok(prep('Azul', ['MLB9']));
    montar();
    expect(await screen.findByText(/uma cor por vez.*MLB9/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Aplicar n/ })).toBeNull();
  });
});

describe('AplicarTodas: teto de 12 MLBs', () => {
  it('cor sozinha com 13 fica fora com a explicação e a seguinte entra', async () => {
    respostas.Rosa = ok(prep('Rosa', mlbs('R', 13)));
    montar();
    const rosa = await secao('Rosa');
    expect(within(rosa).getByRole('alert')).toHaveTextContent(/13 anúncios.*até 12.*Ver e aplicar/);
    expect(within(rosa).queryByRole('button', { name: /Tentar de novo/ })).toBeNull();
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote).toHaveBeenCalledWith('MLB1', ['APL-Azul']);
  });

  it('a cor que não cabe na soma e as seguintes ficam para a próxima rodada, sem preparar as seguintes', async () => {
    respostas.Rosa = ok(prep('Rosa', mlbs('R', 8)));
    respostas.Azul = ok(prep('Azul', mlbs('A', 6)));
    montar(['Rosa', 'Azul', 'Verde']);
    expect(await secao('Azul')).toHaveTextContent('Fica para a próxima rodada');
    expect(await secao('Verde')).toHaveTextContent('Fica para a próxima rodada');
    expect(api.prepararAplicacao).toHaveBeenCalledTimes(2);
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote).toHaveBeenCalledWith('MLB1', ['APL-Rosa']);
  });

  it('cor que perdeu a prévia durante o preparo libera a vaga para a seguinte', async () => {
    let soltar!: (r: Res<AplicacaoPreparada>) => void;
    api.prepararAplicacao.mockImplementation((_ml: string, cor: string) => (cor === 'Azul' ? new Promise((r) => { soltar = r; }) : Promise.resolve(ok(prep('Rosa', mlbs('R', 8))))));
    montar();
    const img = await waitFor(() => { const i = document.querySelector('img[src="nova-Rosa"]'); expect(i).not.toBeNull(); return i!; });
    fireEvent.error(img);
    soltar(ok(prep('Azul', mlbs('A', 6))));
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote).toHaveBeenCalledWith('MLB1', ['APL-Azul']);
  });

  it('cor que ficou para a próxima rodada pode ser preparada quando abre vaga', async () => {
    respostas.Rosa = ok(prep('Rosa', mlbs('R', 8)));
    respostas.Azul = ok(prep('Azul', mlbs('A', 6)));
    montar();
    const azul = await secao('Azul');
    await within(azul).findByText('Fica para a próxima rodada');
    fireEvent.error((await secao('Rosa')).querySelector('img[src="nova-Rosa"]')!);
    await userEvent.click(within(azul).getByRole('button', { name: /Preparar a cor Azul/ }));
    await userEvent.click(await botaoEnviar());
    expect(api.confirmarLote).toHaveBeenCalledWith('MLB1', ['APL-Azul']);
  });

  it('Tentar de novo respeita o teto', async () => {
    respostas.Rosa = falha(503, 'ml_indisponivel');
    respostas.Azul = ok(prep('Azul', mlbs('A', 8)));
    montar();
    const rosa = await secao('Rosa');
    respostas.Rosa = ok(prep('Rosa', mlbs('R', 6)));
    await userEvent.click(within(rosa).getByRole('button', { name: /Tentar de novo/ }));
    expect(await within(rosa).findByText('Fica para a próxima rodada')).toBeInTheDocument();
  });
});

describe('AplicarTodas: envio', () => {
  it('dois cliques seguidos: um pedido só, com os ids exibidos', async () => {
    const p = montar();
    await userEvent.dblClick(await botaoEnviar());
    await waitFor(() => expect(p.aoEnviar).toHaveBeenCalledWith({ enviadas: 2, desfazendo: 0, falharam: 0, naoEnviadas: {} }));
    expect(api.confirmarLote.mock.calls).toEqual([['MLB1', ['APL-Rosa', 'APL-Azul']]]);
  });

  it('resultado com erro num id volta como não enviada daquela cor', async () => {
    api.confirmarLote.mockResolvedValue(ok({ resultados: [
      { aplicacao_id: 'APL-Rosa', erro: 'formato_sem_lote' }, { aplicacao_id: 'APL-Azul', status: 'em_andamento' }] }));
    const p = montar();
    await userEvent.click(await botaoEnviar());
    await waitFor(() => expect(p.aoEnviar).toHaveBeenCalledWith({ enviadas: 1, desfazendo: 0, falharam: 0, naoEnviadas: { Rosa: expect.stringMatching(/não entra no lote/) } }));
  });

  it('resposta com aplicação que já terminou em falha não conta como iniciada', async () => {
    api.confirmarLote.mockResolvedValue(ok({ resultados: [
      { aplicacao_id: 'APL-Rosa', status: 'reversao_incompleta' }, { aplicacao_id: 'APL-Azul', status: 'aplicada' }] }));
    const p = montar();
    await userEvent.click(await botaoEnviar());
    await waitFor(() => expect(p.aoEnviar).toHaveBeenCalledWith({ enviadas: 1, desfazendo: 0, falharam: 1, naoEnviadas: {} }));
  });

  it('aplicação abortando volta como desfazendo, não como falha', async () => {
    api.confirmarLote.mockResolvedValue(ok({ resultados: [{ aplicacao_id: 'APL-Rosa', status: 'abortando' }, { aplicacao_id: 'APL-Azul', status: 'revertendo' }] }));
    const p = montar();
    await userEvent.click(await botaoEnviar());
    await waitFor(() => expect(p.aoEnviar).toHaveBeenCalledWith({ enviadas: 0, desfazendo: 2, falharam: 0, naoEnviadas: {} }));
  });

  it.each([[0, 'rede'], [500, 'falha_interna']])('sem resposta (%s): fica aberto e Tentar de novo repete os mesmos ids', async (status, erro) => {
    api.confirmarLote.mockResolvedValueOnce(falha(status, erro));
    const p = montar();
    await userEvent.click(await botaoEnviar());
    expect(await screen.findByText(/Sem resposta do servidor/)).toBeInTheDocument();
    expect(p.aoEnviar).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(p.aoEnviar).toHaveBeenCalledWith({ enviadas: 2, desfazendo: 0, falharam: 0, naoEnviadas: {} }));
    expect(api.confirmarLote.mock.calls[1]).toEqual(api.confirmarLote.mock.calls[0]);
  });

  it('recusa do lote inteiro volta à prévia com a explicação', async () => {
    api.confirmarLote.mockResolvedValue(falha(409, 'mlb_repetido', { item_id: 'MLB9' }));
    const p = montar();
    await userEvent.click(await botaoEnviar());
    expect(await screen.findByText(/uma cor por vez.*MLB9/)).toBeInTheDocument();
    expect(p.aoEnviar).not.toHaveBeenCalled();
    expect(await botaoEnviar()).toBeEnabled();
  });

  it('enviando: Esc e Cancelar não fecham', async () => {
    api.confirmarLote.mockImplementation(() => new Promise(() => {}));
    const p = montar();
    await userEvent.click(await botaoEnviar());
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(p.aoFechar).not.toHaveBeenCalled();
  });
});
