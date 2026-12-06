// ADR-0181: nota que trouxe produto novo termina oferecendo a Revisão (publicar) ou ficar no Estoque.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const m = vi.hoisted(() => ({
  importar: vi.fn(), lotes: vi.fn(), modulos: ['estoque'] as string[], pedidos: [] as unknown[], enabled: [] as boolean[],
}));
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/lib/notas-compra', () => ({
  buscarVinculos: async () => [], entradasPreviasDaNota: async () => [], importarNotaCompra: m.importar,
  produtosPorGtin: async () => ({}), statusDaNota: async () => null,
  produtosCadastradosDaNota: async () => [{ nItem: 1, codigosPai: ['00000043'], sugestao: { fator: 1, linhas: [{ codigo: 'S1', quantidade: 32 }] } }],
  primeiraEntradaComprovada: async () => false, lotesParaPublicarDaNota: m.lotes,
}));
vi.mock('@/lib/produtos-saldo', async (orig) => ({
  ...(await orig<object>()), fetchProdutosEstoqueResumo: async () => ({ produtos: [] }), fetchVariacoesProduto: async () => [{ codigo: 'S1' }],
}));
vi.mock('@/hooks/useConfiguracoes', () => ({ useEmpresaFiscal: () => ({ data: { cnpj: '11444777000161' } }) }));
vi.mock('@/hooks/useTiposProdutoHabilitados', () => ({ useTiposProdutoHabilitados: () => ({ data: [], isLoading: false }) }));
vi.mock('@/hooks/useModulosHabilitados', () => ({ useModulosHabilitados: () => ({ data: m.modulos }) }));
vi.mock('@/hooks/useReposicao', () => ({
  useReposicao: (o: { enabled?: boolean }) => {
    m.enabled.push(!!o.enabled);
    return { data: o.enabled ? { pedidos: m.pedidos } : undefined, refetch: async () => ({ data: { pedidos: m.pedidos } }), encerrarSaldo: vi.fn() };
  },
}));
vi.mock('@/components/estoque/dialog-cadastro-produto', () => ({ DialogCadastroProduto: () => null }));
vi.mock('@/components/estoque/dialog-cadastro-grade', () => ({ DialogCadastroGrade: () => null }));
vi.mock('../../../../../supabase/functions/_shared/nfe/ler-nfe.ts', () => ({
  lerNfe: () => ({ ok: true, nota: {
    chave: '3'.repeat(44), numero: 1, serie: 1, modelo: 55, tipoNf: 1, emitidaEm: '2026-10-13T00:00:00-03:00',
    emitenteCnpj: '11222333000181', emitenteNome: 'F', emitenteUf: null, destinatarioCnpj: '11444777000161', assinada: false, cStat: 100,
    totais: { vProd: 320, vFrete: 0, vSeg: 0, vDesc: 0, vOutro: 0, vIPI: 0, vST: 0, vII: 0, vIPIDevol: 0, vFCPST: 0, vNF: 320 },
    itens: [{ nItem: 1, cProd: 'R', xProd: 'Short', ncm: null, cfop: '5102', gtin: null, uCom: 'PC', qCom: 32,
      vProd: 320, vFrete: 0, vSeg: 0, vDesc: 0, vOutro: 0, vIPI: 0, vST: 0, vFCPST: 0, orig: 0, icmsGrupo: null, csosn: null, cstIcms: null, cest: null, nFci: null }],
  } }),
}));

import { DialogImportarNota } from '../dialog-importar-nota';

const onFechar = vi.fn();
const onIrParaRevisao = vi.fn();

async function confirmarImportacao() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}>
    <DialogImportarNota aberto onFechar={onFechar} onIrParaRevisao={onIrParaRevisao} />
  </QueryClientProvider>);
  const user = userEvent.setup();
  await user.upload(screen.getByTestId('nfe-input'), new File(['x'], 'n.xml', { type: 'text/xml' }));
  for (let i = 0; i < 3; i++) {
    const avancar = screen.getByRole('button', { name: 'Avançar' });
    await vi.waitFor(() => expect(avancar).toBeEnabled());
    await user.click(avancar);
  }
  await user.click(await screen.findByRole('button', { name: 'Confirmar' }));
  await vi.waitFor(() => expect(m.importar).toHaveBeenCalledTimes(1));
  return user;
}

afterEach(() => { cleanup(); m.importar.mockReset(); m.lotes.mockReset(); onFechar.mockReset(); onIrParaRevisao.mockReset(); });

describe('DialogImportarNota — produto novo vai para a Revisão', () => {
  it('produto novo pendente: oferece a Revisão e leva os lotes dele', async () => {
    m.importar.mockResolvedValue({ notaId: 'n', duplicada: false, pushOk: true });
    m.lotes.mockResolvedValue(['L1']);
    const user = await confirmarImportacao();
    const alerta = await screen.findByRole('alertdialog');
    expect(m.lotes).toHaveBeenCalledWith('3'.repeat(44), ['00000043']);
    await user.click(within(alerta).getByRole('button', { name: 'Ir para a Revisão' }));
    expect(onIrParaRevisao).toHaveBeenCalledWith(['L1']);
  });

  it('"Ficar no Estoque" só fecha', async () => {
    m.importar.mockResolvedValue({ notaId: 'n', duplicada: false, pushOk: true });
    m.lotes.mockResolvedValue(['L1']);
    const user = await confirmarImportacao();
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Ficar no Estoque' }));
    expect(onFechar).toHaveBeenCalled();
    expect(onIrParaRevisao).not.toHaveBeenCalled();
  });

  it('sem produto a publicar: fecha direto, sem perguntar', async () => {
    m.importar.mockResolvedValue({ notaId: 'n', duplicada: false, pushOk: true });
    m.lotes.mockResolvedValue([]);
    await confirmarImportacao();
    await vi.waitFor(() => expect(onFechar).toHaveBeenCalled());
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('consulta dos lotes falhou: a importação vale e fecha como antes', async () => {
    m.importar.mockResolvedValue({ notaId: 'n', duplicada: false, pushOk: true });
    m.lotes.mockRejectedValue(new Error('rede'));
    await confirmarImportacao();
    await vi.waitFor(() => expect(onFechar).toHaveBeenCalled());
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('nota duplicada: não pergunta', async () => {
    m.importar.mockResolvedValue({ notaId: 'n', duplicada: true, pushOk: true });
    m.lotes.mockResolvedValue(['L1']);
    await confirmarImportacao();
    await vi.waitFor(() => expect(onFechar).toHaveBeenCalled());
    expect(m.lotes).not.toHaveBeenCalled();
  });
});
