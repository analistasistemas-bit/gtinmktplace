// Task 6 (capa IA do kit virtual): botão, candidata, reprovada, mudança de composição e teto diário.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GerarCapaKitVirtual, useCapaKitVirtual } from '../gerar-capa-kit-virtual';

vi.mock('@/lib/capa-kit-virtual-edge', () => ({ gerarCapaKitVirtualEdge: vi.fn() }));
import { gerarCapaKitVirtualEdge } from '@/lib/capa-kit-virtual-edge';

let modulos: string[] | undefined = ['imagem_ia'];
vi.mock('@/hooks/useModulosHabilitados', () => ({ useModulosHabilitados: () => ({ data: modulos }) }));

const edge = vi.mocked(gerarCapaKitVirtualEdge);
const aprovada = { ok: true as const, tentativa: 1, aprovado: true, proxima: false, path: 'ORG/capa.png', url: 'https://x/capa.png' };
const reprovada = {
  ok: true as const, tentativa: 3, aprovado: false, proxima: false,
  motivos: ['Faltou a máscara'], previa_url: 'https://x/rep.png',
};
const comp = (qtd: number) => [
  { userProductId: 'UP1', itemId: 'MLB1', quantidade: qtd, rotulo: 'Shampoo' },
  { userProductId: 'UP2', itemId: 'MLB2', quantidade: 1, rotulo: 'Máscara' },
];

function Harness({ qtd = 2, habilitado = true, onUsar = vi.fn() }: { qtd?: number; habilitado?: boolean; onUsar?: (p: string) => void }) {
  const capa = useCapaKitVirtual(comp(qtd), true);
  return (
    <GerarCapaKitVirtual
      estado={capa.estado} itens={comp(qtd).map(({ rotulo, quantidade }) => ({ rotulo, quantidade }))}
      onGerar={capa.gerar} onUsar={onUsar} onDescartar={capa.descartar} habilitado={habilitado}
    />
  );
}
const botao = () => screen.queryByRole('button', { name: 'Gerar capa do kit' });

describe('GerarCapaKitVirtual', () => {
  beforeEach(() => { edge.mockReset(); modulos = ['imagem_ia']; });
  afterEach(cleanup);

  it('botão some sem o módulo imagem_ia e com componente sem itemId', () => {
    const { rerender } = render(<Harness />);
    expect(botao()).toBeInTheDocument();
    rerender(<Harness habilitado={false} />);
    expect(botao()).toBeNull();
    modulos = [];
    rerender(<Harness />);
    expect(botao()).toBeNull();
  });

  it('candidata: legenda com quantidades e "Usar esta foto" entrega o path só com a prévia carregada', async () => {
    edge.mockResolvedValue(aprovada);
    const onUsar = vi.fn();
    render(<Harness onUsar={onUsar} />);
    await userEvent.click(botao()!);
    await screen.findByText('2× Shampoo · 1× Máscara');
    const usar = screen.getByRole('button', { name: 'Usar capa gerada do kit' });
    expect(usar).toBeDisabled();
    fireEvent.load(screen.getByRole('img'));
    await userEvent.click(usar);
    expect(onUsar).toHaveBeenCalledWith('ORG/capa.png');
    expect(edge.mock.calls[0][0].componentes).toHaveLength(2);
  });

  it('mais de 6 unidades: legenda do modo uma de cada', () => {
    render(<Harness qtd={6} />);
    expect(screen.getByText('Mais de 6 unidades: uma de cada produto')).toBeInTheDocument();
  });

  it('reprovada: mostra os motivos e nunca oferece "Usar esta foto"', async () => {
    edge.mockResolvedValue(reprovada);
    const onUsar = vi.fn();
    render(<Harness onUsar={onUsar} />);
    await userEvent.click(botao()!);
    expect(await screen.findByText('Faltou a máscara')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Usar capa gerada do kit' })).toBeNull();
    expect(onUsar).not.toHaveBeenCalled();
  });

  it('geração em voo de composição anterior é descartada ao mudar a quantidade', async () => {
    let resolver!: (r: typeof aprovada) => void;
    edge.mockReturnValueOnce(new Promise((res) => { resolver = res; }));
    const { rerender } = render(<Harness qtd={2} />);
    await userEvent.click(botao()!);
    await waitFor(() => expect(edge).toHaveBeenCalledTimes(1));
    rerender(<Harness qtd={3} />);
    await act(async () => { resolver(aprovada); });
    expect(botao()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Usar capa gerada do kit' })).toBeNull();
    expect(edge).toHaveBeenCalledTimes(1);
  });

  it('laço de "proxima": composição mudada durante a 1ª tentativa não chama a edge de novo', async () => {
    let resolver!: (r: typeof reprovada) => void;
    edge.mockReturnValueOnce(new Promise((res) => { resolver = res; }));
    const { rerender } = render(<Harness qtd={2} />);
    await userEvent.click(botao()!);
    await waitFor(() => expect(edge).toHaveBeenCalledTimes(1));
    rerender(<Harness qtd={3} />);
    await act(async () => { resolver({ ...reprovada, tentativa: 1, proxima: true }); });
    expect(edge).toHaveBeenCalledTimes(1);
    expect(botao()).toBeInTheDocument();
  });

  it('mudar a quantidade com geração pendente: novo clique usa request_id diferente do primeiro', async () => {
    let resolver!: (r: typeof aprovada) => void;
    edge.mockReturnValueOnce(new Promise((res) => { resolver = res; }));
    edge.mockResolvedValueOnce(aprovada);
    const { rerender } = render(<Harness qtd={2} />);
    await userEvent.click(botao()!);
    await waitFor(() => expect(edge).toHaveBeenCalledTimes(1));
    rerender(<Harness qtd={3} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Gerar capa do kit' }));
    await waitFor(() => expect(edge).toHaveBeenCalledTimes(2));
    expect(edge.mock.calls[1][0].requestId).not.toBe(edge.mock.calls[0][0].requestId);
    await act(async () => { resolver(aprovada); });
  });

  it('429 teto_diario: mensagem de teto', async () => {
    edge.mockResolvedValue({ ok: false, motivo: 'teto_diario', mensagem: 'x' });
    render(<Harness />);
    await userEvent.click(botao()!);
    expect(await screen.findByText('Limite diário de gerações atingido: envie a foto manualmente.')).toBeInTheDocument();
  });

  describe('correção do operador (ADR-0215)', () => {
    const campo = () => screen.queryByLabelText('O que corrigir? (opcional)');
    /** O campo só aparece depois que a prévia carrega (onLoad). */
    const campoVisivel = async () => { fireEvent.load(await screen.findByRole('img')); return screen.getByLabelText('O que corrigir? (opcional)'); };
    const comCorrecao = { ...aprovada, correcao: 'a tampa é branca' };

    it('botão inicial não mostra o campo; "Gerar de novo" com texto manda correcao e correcaoDe da prévia', async () => {
      edge.mockResolvedValueOnce(aprovada).mockResolvedValueOnce(comCorrecao);
      render(<Harness />);
      expect(campo()).toBeNull();
      await userEvent.click(botao()!);
      await screen.findByRole('button', { name: 'Gerar de novo a capa do kit' });
      expect(edge.mock.calls[0][0].correcao).toBeUndefined();
      await userEvent.type(await campoVisivel(), 'a tampa é branca');
      await userEvent.click(screen.getByRole('button', { name: 'Gerar de novo a capa do kit' }));
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(2));
      expect(edge.mock.calls[1][0]).toMatchObject({ correcao: 'a tampa é branca', correcaoDe: edge.mock.calls[0][0].requestId });
      expect(edge.mock.calls[1][0].requestId).not.toBe(edge.mock.calls[0][0].requestId);
    });

    it('resposta com correcao pré-preenche o campo e mostra "Gerada com a correção"', async () => {
      edge.mockResolvedValue(comCorrecao);
      render(<Harness />);
      await userEvent.click(botao()!);
      expect(await screen.findByText('Gerada com a correção: a tampa é branca')).toBeInTheDocument();
      expect(await campoVisivel()).toHaveValue('a tampa é branca');
    });

    it('repetição após erro incerto manda o texto congelado', async () => {
      edge.mockResolvedValueOnce(aprovada)
        .mockResolvedValueOnce({ ok: false, motivo: 'indisponivel', mensagem: 'fora' })
        .mockResolvedValueOnce(aprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      await userEvent.type(await campoVisivel(), 'texto um');
      await userEvent.click(screen.getByRole('button', { name: 'Gerar de novo a capa do kit' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Gerar capa do kit' }));
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(3));
      expect(edge.mock.calls[2][0]).toMatchObject({
        requestId: edge.mock.calls[1][0].requestId, correcao: 'texto um', correcaoDe: edge.mock.calls[0][0].requestId,
      });
    });

    const tecnica = (x: Record<string, unknown> = {}) => ({
      ok: true as const, tentativa: 1, aprovado: false, proxima: false, falha_tecnica: true,
      motivos: ['Falha técnica na geração da foto (sem cobrança).'], previa_url: null, ...x,
    });
    const gerarDeNovo = () => screen.getByRole('button', { name: 'Gerar de novo a capa do kit' });

    it('falha técnica com correção: sem campo; repetir usa request_id novo com o mesmo texto e a mesma origem', async () => {
      edge.mockResolvedValueOnce(aprovada).mockResolvedValueOnce(tecnica({ correcao: 'texto um' })).mockResolvedValueOnce(aprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      await userEvent.type(await campoVisivel(), 'texto um');
      await userEvent.click(gerarDeNovo());
      expect(await screen.findByText(/Falha técnica na geração, tente de novo/)).toBeInTheDocument();
      expect(campo()).toBeNull();
      await userEvent.click(gerarDeNovo());
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(3));
      const [c0, c1, c2] = edge.mock.calls.map((c) => c[0]);
      expect(c2).toMatchObject({ correcao: 'texto um', correcaoDe: c0.requestId });
      expect(c2.requestId).not.toBe(c1.requestId);
      expect(c2.requestId).not.toBe(c0.requestId);
    });

    it('falha técnica sem correção: sem campo; repetir usa request_id novo e não manda correção', async () => {
      edge.mockResolvedValueOnce(tecnica()).mockResolvedValueOnce(aprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      expect(await screen.findByText(/Falha técnica na geração, tente de novo/)).toBeInTheDocument();
      expect(campo()).toBeNull();
      await userEvent.click(gerarDeNovo());
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(2));
      const [c0, c1] = edge.mock.calls.map((c) => c[0]);
      expect(c1.requestId).not.toBe(c0.requestId);
      expect(c1.correcao).toBeUndefined();
      expect(c1.correcaoDe).toBeUndefined();
    });

    it('reprovada com prévia (não técnica) mantém o campo editável com origem no próprio request_id', async () => {
      edge.mockResolvedValueOnce(reprovada).mockResolvedValueOnce(aprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      await userEvent.type(await campoVisivel(), 'mais luz');
      await userEvent.click(gerarDeNovo());
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(2));
      expect(edge.mock.calls[1][0]).toMatchObject({ correcao: 'mais luz', correcaoDe: edge.mock.calls[0][0].requestId });
    });

    it('reprovada sem prévia (não técnica): sem campo; repetir usa request_id novo e não manda correção', async () => {
      edge.mockResolvedValueOnce(aprovada).mockResolvedValueOnce({ ...reprovada, previa_url: null, correcao: 'texto um' })
        .mockResolvedValueOnce(aprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      await userEvent.type(await campoVisivel(), 'texto um');
      await userEvent.click(gerarDeNovo());
      expect(await screen.findByText(/A IA não conseguiu uma capa fiel/)).toBeInTheDocument();
      expect(campo()).toBeNull();
      await userEvent.click(gerarDeNovo());
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(3));
      const [, c1, c2] = edge.mock.calls.map((c) => c[0]);
      expect(c2.requestId).not.toBe(c1.requestId);
      expect(c2.correcao).toBeUndefined();
      expect(c2.correcaoDe).toBeUndefined();
    });

    it('erro definitivo (falha_storage) após "Gerar de novo" corrigido: próximo clique usa request_id novo com o mesmo par', async () => {
      edge.mockResolvedValueOnce(aprovada).mockResolvedValueOnce({ ok: false, motivo: 'falha_storage', mensagem: 'Gere outra.' })
        .mockResolvedValueOnce(aprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      await userEvent.type(await campoVisivel(), 'texto um');
      await userEvent.click(gerarDeNovo());
      await userEvent.click(await screen.findByRole('button', { name: 'Gerar capa do kit' }));
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(3));
      const [c0, c1, c2] = edge.mock.calls.map((c) => c[0]);
      expect(c2.requestId).not.toBe(c1.requestId);
      expect(c2).toMatchObject({ correcao: 'texto um', correcaoDe: c0.requestId });
    });

    it('campo só depois que a prévia carrega (onLoad); some no erro da imagem e "Gerar de novo" vai sem correção', async () => {
      edge.mockResolvedValueOnce({ ...aprovada, correcao: 'texto um' }).mockResolvedValueOnce(aprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      await screen.findByRole('button', { name: 'Gerar de novo a capa do kit' });
      expect(campo()).toBeNull();
      fireEvent.load(screen.getByRole('img'));
      expect(campo()).not.toBeNull();
      fireEvent.error(screen.getByRole('img'));
      expect(campo()).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Gerar de novo a capa do kit' }));
      await waitFor(() => expect(edge).toHaveBeenCalledTimes(2));
      expect(edge.mock.calls[1][0].correcao).toBeUndefined();
      expect(edge.mock.calls[1][0].correcaoDe).toBeUndefined();
    });

    it('reprovada com prévia: campo só depois do onLoad', async () => {
      edge.mockResolvedValueOnce(reprovada);
      render(<Harness />);
      await userEvent.click(botao()!);
      await screen.findByRole('button', { name: 'Gerar de novo a capa do kit' });
      expect(campo()).toBeNull();
      fireEvent.load(screen.getByRole('img'));
      expect(campo()).not.toBeNull();
    });
  });
});
