import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRef } from 'react';
import { FotoCombinacao, type ControleFoto } from '../foto-combinacao';

vi.mock('@/lib/kit-variacao-edge', () => ({
  buscarKitVariacaoIgual: vi.fn(async () => null), gerarFotoKitEdge: vi.fn() }));
import { gerarFotoKitEdge } from '@/lib/kit-variacao-edge';
vi.mock('@/lib/galeria/final', () => ({ montarArquivoFinal: vi.fn(async () => new Blob(['jpg'], { type: 'image/jpeg' })) }));
import { montarArquivoFinal } from '@/lib/galeria/final';

const itensOk = [
  { campo: 'comprimento', rotulo: 'Comprimento', ok: true, nota: 'igual à original' },
  { campo: 'cor', rotulo: 'Cor', ok: true, nota: 'igual à original' },
];
const originais = [
  { cor: 'Bege Cru', urls: ['https://x/bege-frente.jpg', 'https://x/bege-costas.jpg'] },
  { cor: 'Cinza Escuro', urls: ['https://x/cinza.jpg'] },
];
const aprovada = (id: string, tentativa = 1) => ({
  ok: true as const, request_id: id, tentativa, aprovado: true, proxima: false, path: `ORG/kit-variacao-ia/${id}.png`,
  url: `https://x/${id}.png`, verificacao: { aprovado: true, itens: itensOk, motivos: [] }, originais,
});
const reprovada = (id: string, tentativa: number) => ({
  ok: true as const, request_id: id, tentativa, aprovado: false, proxima: tentativa < 3,
  verificacao: {
    aprovado: false,
    itens: [{ campo: 'comprimento', rotulo: 'Comprimento', ok: false, nota: 'Bege Cru: termina no joelho; a original termina no meio da coxa' }],
    motivos: ['Comprimento: Bege Cru: termina no joelho; a original termina no meio da coxa'],
  },
  motivos: ['Comprimento: Bege Cru: termina no joelho; a original termina no meio da coxa'],
  previa_url: `https://x/${id}-t${tentativa}.png`, originais,
});

function abrir(onChange = vi.fn(), controle?: React.Ref<ControleFoto>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FotoCombinacao rotulo="Bege Cru e Cinza Escuro" cores={['Bege Cru', 'Cinza Escuro']} familiaBaseId="FAM" temImagemIA valor={undefined} onChange={onChange} controle={controle} />
    </QueryClientProvider>,
  );
  return onChange;
}
const ids = () => vi.mocked(gerarFotoKitEdge).mock.calls.map((c) => c[0].requestId);

describe('FotoCombinacao: verificação e prévia ampliada', () => {
  // Chaves: um beforeEach que devolve o mock o executaria como cleanup, sem argumentos.
  beforeEach(() => { vi.mocked(gerarFotoKitEdge).mockReset(); });

  it('reprovada com nova tentativa: repete sozinho o mesmo request_id até aprovar', async () => {
    vi.mocked(gerarFotoKitEdge)
      .mockImplementationOnce(async (p) => reprovada(p.requestId, 1))
      .mockImplementationOnce(async (p) => aprovada(p.requestId, 2));
    const user = userEvent.setup();
    abrir();
    await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
    await screen.findByRole('button', { name: 'Usar foto gerada Bege Cru e Cinza Escuro' });
    expect(ids()).toHaveLength(2);
    expect(ids()[0]).toBe(ids()[1]);
  });

  it('3 reprovações: mostra "A IA não conseguiu uma foto fiel" com os motivos e nunca oferece "Usar esta foto"', async () => {
    vi.mocked(gerarFotoKitEdge)
      .mockImplementationOnce(async (p) => reprovada(p.requestId, 1))
      .mockImplementationOnce(async (p) => reprovada(p.requestId, 2))
      .mockImplementationOnce(async (p) => reprovada(p.requestId, 3));
    const user = userEvent.setup();
    abrir();
    await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
    expect(await screen.findByText('A IA não conseguiu uma foto fiel')).toBeInTheDocument();
    expect(screen.getAllByText(/termina no joelho/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Envie uma foto própria/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Usar foto gerada/ })).toBeNull();
    // Nem na prévia ampliada.
    await user.click(screen.getByRole('button', { name: 'Ampliar Bege Cru e Cinza Escuro' }));
    const d = await screen.findByRole('dialog');
    expect(within(d).queryByRole('button', { name: /Usar/ })).toBeNull();
    expect(within(d).getByText('Reprovada')).toBeInTheDocument();
    expect(ids()).toHaveLength(3);
    expect(new Set(ids()).size).toBe(1);
  });

  it('"Ampliar" abre a gerada em tamanho real com as originais de cada cor e os itens conferidos; aprova dali', async () => {
    vi.mocked(gerarFotoKitEdge).mockImplementationOnce(async (p) => aprovada(p.requestId));
    const user = userEvent.setup();
    const onChange = abrir();
    await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
    fireEvent.load(await screen.findByAltText('Foto gerada Bege Cru e Cinza Escuro'));
    await user.click(screen.getByRole('button', { name: 'Ampliar Bege Cru e Cinza Escuro' }));
    const d = await screen.findByRole('dialog');
    expect(within(d).getByAltText('Foto gerada Bege Cru e Cinza Escuro, ampliada')).toBeInTheDocument();
    expect(within(d).getByRole('img', { name: 'Original Bege Cru 1' })).toHaveAttribute('src', 'https://x/bege-frente.jpg');
    expect(within(d).getByRole('img', { name: 'Original Bege Cru 2' })).toBeInTheDocument();
    expect(within(d).getByRole('img', { name: 'Original Cinza Escuro 1' })).toBeInTheDocument();
    expect(within(d).getByText('Comprimento')).toBeInTheDocument();
    await user.click(within(d).getByRole('button', { name: 'Aproximar' }));
    expect(within(d).getByRole('button', { name: 'Afastar' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.load(within(d).getByAltText('Foto gerada Bege Cru e Cinza Escuro, ampliada'));
    await user.click(within(d).getByRole('button', { name: 'Usar esta foto' }));
    expect(onChange).toHaveBeenCalledWith({ path: `ORG/kit-variacao-ia/${ids()[0]}.png`, url: `https://x/${ids()[0]}.png` });
  });

  // Emenda 18/11: capa vestida vem 4:5 (vertical) e vira o arquivo final 1200×1540 (ADR-0203) ao usar.
  it('capa vestida (marcada pela edge): "Usar esta foto" entrega o arquivo recortado; sem a marca segue pelo caminho', async () => {
    vi.mocked(gerarFotoKitEdge).mockImplementationOnce(async (p) => ({ ...aprovada(p.requestId), vestida: true }));
    const user = userEvent.setup();
    const onChange = abrir();
    await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
    fireEvent.load(await screen.findByAltText('Foto gerada Bege Cru e Cinza Escuro'));
    await user.click(screen.getByRole('button', { name: 'Usar foto gerada Bege Cru e Cinza Escuro' }));
    expect(montarArquivoFinal).toHaveBeenCalledWith(`https://x/${ids()[0]}.png`, true);
    const arq = onChange.mock.calls[0][0] as File;
    expect(arq).toBeInstanceOf(File);
    expect(arq.type).toBe('image/jpeg');
  });

  it('"Gerar de novo" na prévia ampliada pede uma geração nova (outro request_id)', async () => {
    vi.mocked(gerarFotoKitEdge)
      .mockImplementationOnce(async (p) => aprovada(p.requestId))
      .mockImplementationOnce(async (p) => aprovada(p.requestId));
    const user = userEvent.setup();
    abrir();
    await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
    await user.click(await screen.findByRole('button', { name: 'Ampliar Bege Cru e Cinza Escuro' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Gerar de novo' }));
    await vi.waitFor(() => expect(ids()).toHaveLength(2));
    expect(ids()[0]).not.toBe(ids()[1]);
  });

  describe('correção do operador (ADR-0215)', () => {
    const CAMPO = 'O que corrigir? (opcional)';
    const gerarEOutra = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
      await screen.findByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' });
      carregar();
    };
    /** O campo só aparece depois que a prévia exibida carrega (onLoad). */
    const carregar = () => {
      const img = screen.queryByAltText('Foto gerada Bege Cru e Cinza Escuro') ?? screen.queryByAltText('Foto reprovada Bege Cru e Cinza Escuro');
      if (img) fireEvent.load(img);
    };

    it('não fiel sem prévia: sem campo; "Gerar de novo" usa request_id novo e não manda correção', async () => {
      vi.mocked(gerarFotoKitEdge)
        .mockImplementationOnce(async (p) => aprovada(p.requestId))
        .mockImplementationOnce(async (p) => ({ ...reprovada(p.requestId, 3), previa_url: null, correcao: 'texto um' }))
        .mockImplementation(async (p) => aprovada(p.requestId));
      const user = userEvent.setup();
      abrir();
      await gerarEOutra(user);
      await user.type(screen.getByLabelText(CAMPO), 'texto um');
      await user.click(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' }));
      await screen.findByText('A IA não conseguiu uma foto fiel');
      expect(screen.queryByLabelText(CAMPO)).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Gerar de novo Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(3));
      const calls = vi.mocked(gerarFotoKitEdge).mock.calls.map((c) => c[0]);
      expect(calls[2].requestId).not.toBe(calls[1].requestId);
      expect(calls[2].correcao).toBeUndefined();
      expect(calls[2].correcaoDe).toBeUndefined();
    });

    it('candidata: campo só depois do onLoad; some no erro da imagem e "Gerar outra" vai sem correção', async () => {
      vi.mocked(gerarFotoKitEdge).mockImplementation(async (p) => ({ ...aprovada(p.requestId), correcao: 'texto um' }));
      const user = userEvent.setup();
      abrir();
      await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
      const img = await screen.findByAltText('Foto gerada Bege Cru e Cinza Escuro');
      expect(screen.queryByLabelText(CAMPO)).toBeNull();
      fireEvent.load(img);
      expect(screen.queryByLabelText(CAMPO)).not.toBeNull();
      fireEvent.error(img);
      expect(screen.queryByLabelText(CAMPO)).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(2));
      const p2 = vi.mocked(gerarFotoKitEdge).mock.calls[1][0];
      expect(p2.correcao).toBeUndefined();
      expect(p2.correcaoDe).toBeUndefined();
    });

    it('não fiel com prévia: campo só depois do onLoad da miniatura; some no erro e "Gerar de novo" vai sem correção', async () => {
      vi.mocked(gerarFotoKitEdge)
        .mockImplementationOnce(async (p) => ({ ...reprovada(p.requestId, 3), correcao: 'texto um' }))
        .mockImplementation(async (p) => aprovada(p.requestId));
      const user = userEvent.setup();
      abrir();
      await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
      const img = await screen.findByAltText('Foto reprovada Bege Cru e Cinza Escuro');
      expect(screen.queryByLabelText(CAMPO)).toBeNull();
      fireEvent.load(img);
      expect(screen.queryByLabelText(CAMPO)).not.toBeNull();
      fireEvent.error(img);
      expect(screen.queryByLabelText(CAMPO)).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Gerar de novo Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(2));
      const p2 = vi.mocked(gerarFotoKitEdge).mock.calls[1][0];
      expect(p2.correcao).toBeUndefined();
      expect(p2.correcaoDe).toBeUndefined();
    });

    for (const [nome, resposta, alt] of [
      ['candidata', aprovada, 'Foto gerada Bege Cru e Cinza Escuro'],
      ['não fiel', (id: string) => reprovada(id, 3), 'Foto reprovada Bege Cru e Cinza Escuro'],
    ] as const) {
      it(`${nome}: miniatura falha, mas a ampliada carrega → campo aparece (card e diálogo) e vale como origem`, async () => {
        vi.mocked(gerarFotoKitEdge)
          .mockImplementationOnce(async (p) => resposta(p.requestId))
          .mockImplementation(async (p) => aprovada(p.requestId));
        const user = userEvent.setup();
        abrir();
        await user.click(screen.getByRole('button', { name: 'Gerar foto Bege Cru e Cinza Escuro' }));
        fireEvent.error(await screen.findByAltText(alt));
        expect(screen.queryByLabelText(CAMPO)).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Ampliar Bege Cru e Cinza Escuro' }));
        const d = await screen.findByRole('dialog');
        expect(within(d).queryByLabelText(CAMPO)).toBeNull();
        fireEvent.load(within(d).getByAltText('Foto gerada Bege Cru e Cinza Escuro, ampliada'));
        await user.type(within(d).getByLabelText(CAMPO), 'mais luz');
        await user.keyboard('{Escape}');
        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(screen.getByLabelText(CAMPO)).toHaveValue('mais luz');
        await user.click(screen.getByRole('button', { name: nome === 'candidata' ? 'Gerar outra Bege Cru e Cinza Escuro' : 'Gerar de novo Bege Cru e Cinza Escuro' }));
        await vi.waitFor(() => expect(ids()).toHaveLength(2));
        expect(vi.mocked(gerarFotoKitEdge).mock.calls[1][0]).toMatchObject({ correcao: 'mais luz', correcaoDe: ids()[0] });
      });
    }

    it('primeira geração (sem prévia) não mostra o campo', () => {
      abrir();
      expect(screen.queryByLabelText(CAMPO)).toBeNull();
    });

    it('"Gerar outra" com texto manda correcao e correcaoDe = request_id da candidata', async () => {
      vi.mocked(gerarFotoKitEdge).mockImplementation(async (p) => aprovada(p.requestId));
      const user = userEvent.setup();
      abrir();
      await gerarEOutra(user);
      const primeiro = ids()[0];
      await user.type(screen.getByLabelText(CAMPO), '  a tampa é branca ');
      await user.click(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(2));
      const p2 = vi.mocked(gerarFotoKitEdge).mock.calls[1][0];
      expect(p2.requestId).not.toBe(primeiro);
      expect(p2.correcao).toBe('a tampa é branca');
      expect(p2.correcaoDe).toBe(primeiro);
    });

    it('resposta com correcao pré-preenche o campo e mostra "Gerada com a correção"', async () => {
      vi.mocked(gerarFotoKitEdge).mockImplementation(async (p) => { return ({ ...aprovada(p.requestId), correcao: 'faltou uma unidade' }); });
      const user = userEvent.setup();
      abrir();
      await gerarEOutra(user);
      expect(screen.getByLabelText(CAMPO)).toHaveValue('faltou uma unidade');
      expect(screen.getByText('Gerada com a correção: faltou uma unidade')).toBeInTheDocument();
    });

    it('falha incerta e repetição: o 2º envio leva o texto do 1º mesmo após editar o campo', async () => {
      vi.mocked(gerarFotoKitEdge)
        .mockImplementationOnce(async (p) => aprovada(p.requestId))
        .mockImplementationOnce(async () => ({ ok: false as const, motivo: 'rede', mensagem: 'sem rede' }))
        .mockImplementation(async (p) => aprovada(p.requestId));
      const user = userEvent.setup();
      abrir();
      await gerarEOutra(user);
      await user.type(screen.getByLabelText(CAMPO), 'A');
      await user.click(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(2));
      await user.clear(screen.getByLabelText(CAMPO));
      await user.type(screen.getByLabelText(CAMPO), 'B');
      await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' })).toBeEnabled());
      await user.click(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(3));
      const calls = vi.mocked(gerarFotoKitEdge).mock.calls.map((c) => c[0]);
      expect(calls[2].requestId).toBe(calls[1].requestId);
      expect(calls[2].correcao).toBe('A');
      expect(calls[2].correcaoDe).toBe(calls[0].requestId);
    });

    it('"Recarregar prévia" manda o texto congelado, não o do campo, e não apaga o rascunho do operador', async () => {
      vi.mocked(gerarFotoKitEdge)
        .mockImplementationOnce(async (p) => aprovada(p.requestId))
        .mockImplementation(async (p) => ({ ...aprovada(p.requestId), correcao: 'A' }));
      const user = userEvent.setup();
      abrir();
      await gerarEOutra(user);
      await user.type(screen.getByLabelText(CAMPO), 'A');
      await user.click(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(2));
      fireEvent.load(await screen.findByAltText('Foto gerada Bege Cru e Cinza Escuro'));
      expect(screen.getByLabelText(CAMPO)).toHaveValue('A');
      await user.clear(screen.getByLabelText(CAMPO));
      await user.type(screen.getByLabelText(CAMPO), 'B');
      // A imagem falha: some o campo e aparece "Recarregar prévia" (mesmo pedido, texto congelado).
      fireEvent.error(screen.getByAltText('Foto gerada Bege Cru e Cinza Escuro'));
      expect(screen.queryByLabelText(CAMPO)).toBeNull();
      await user.click(await screen.findByRole('button', { name: 'Recarregar prévia Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(3));
      const calls = vi.mocked(gerarFotoKitEdge).mock.calls.map((c) => c[0]);
      expect(calls[2].requestId).toBe(calls[1].requestId);
      expect(calls[2].correcao).toBe('A');
      expect(calls[2].correcaoDe).toBe(calls[0].requestId);
      // A resposta traz correcao 'A': o rascunho 'B' do operador não pode ser sobrescrito.
      fireEvent.load(await screen.findByAltText('Foto gerada Bege Cru e Cinza Escuro'));
      expect(screen.getByLabelText(CAMPO)).toHaveValue('B');
    });

    it('a repetição automática (proxima) leva a mesma correcao/correcaoDe', async () => {
      vi.mocked(gerarFotoKitEdge)
        .mockImplementationOnce(async (p) => aprovada(p.requestId))
        .mockImplementationOnce(async (p) => reprovada(p.requestId, 1))
        .mockImplementation(async (p) => aprovada(p.requestId, 2));
      const user = userEvent.setup();
      abrir();
      await gerarEOutra(user);
      await user.type(screen.getByLabelText(CAMPO), 'A');
      await user.click(screen.getByRole('button', { name: 'Gerar outra Bege Cru e Cinza Escuro' }));
      await vi.waitFor(() => expect(ids()).toHaveLength(3));
      const calls = vi.mocked(gerarFotoKitEdge).mock.calls.map((c) => c[0]);
      expect(calls[2].requestId).toBe(calls[1].requestId);
      expect(calls[1].correcao).toBe('A');
      expect(calls[2].correcao).toBe('A');
      expect(calls[2].correcaoDe).toBe(calls[0].requestId);
    });

    it('o lote (controle.gerar) nunca manda correção, mesmo com texto no campo', async () => {
      vi.mocked(gerarFotoKitEdge).mockImplementation(async (p) => aprovada(p.requestId));
      const ref = createRef<ControleFoto>();
      const user = userEvent.setup();
      abrir(vi.fn(), ref);
      await gerarEOutra(user);
      await user.type(screen.getByLabelText(CAMPO), 'texto');
      await act(async () => { await ref.current!.gerar(); });
      const p2 = vi.mocked(gerarFotoKitEdge).mock.calls[1][0];
      expect(p2.correcao).toBeUndefined();
      expect(p2.correcaoDe).toBeUndefined();
    });
  });
});
