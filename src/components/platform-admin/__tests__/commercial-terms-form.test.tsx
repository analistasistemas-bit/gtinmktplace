import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommercialTermsForm } from '../commercial-terms-form';
import type { CommercialTerms } from '@/lib/platform-admin';
import { escolherNoSelect as escolher } from '@/test/select';

const ROTULOS_OPCAO = {
  '1': 'Modalidade 1 · Gestão Completa Daludi',
  '2': 'Modalidade 2 · Gestão Completa + Inteligência',
  '2026-09-01': 'Este mês (2026-09-01)',
  '2026-10-01': 'Próximo mês (2026-10-01)',
  '10': 'Dia 10 do mês seguinte',
};
const escolherNoSelect = (user: ReturnType<typeof userEvent.setup>, rotulo: string, valor: string) =>
  escolher(user, rotulo, valor, ROTULOS_OPCAO);

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  useTerms: vi.fn(),
}));

vi.mock('@/hooks/usePlatformAdmin', () => ({
  usePlatformTerms: mocks.useTerms,
  useSavePlatformTerms: () => ({ mutateAsync: mocks.save, isPending: false }),
  useSavePlatformUnitPrices: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const current: CommercialTerms = {
  id: 'terms-current',
  org_id: 'org-a',
  starts_on: '2026-09-01',
  modality: 1,
  monthly_fee_cents: 0,
  revenue_bps_t1: 0,
  revenue_bps_t2: 0,
  revenue_bps_t3: 0,
  revenue_bps_t4: 0,
  sonar_unit_cents: 0,
  setup_fee_cents: 0,
  setup_due_month: null,
  reason: 'condição atual',
  due_day: 12,
  version: 1,
  timezone: 'America/Fortaleza',
  created_at: '2026-09-01T03:00:00Z',
  created_by: 'admin',
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-09-06T15:00:00Z'));
  mocks.save.mockReset().mockResolvedValue(current);
  mocks.useTerms.mockReturnValue({ data: { rows: [] }, isLoading: false });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CommercialTermsForm', () => {
  it('vencimento: padrão dia 05 no primeiro contrato e escolhido pelo Select', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);
    await user.type(screen.getByLabelText('Motivo'), 'novo contrato');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));
    expect(mocks.save).toHaveBeenLastCalledWith(expect.objectContaining({ due_day: 5 }));

    await escolherNoSelect(user, 'Vencimento (dia)', '10');
    await user.type(screen.getByLabelText('Motivo'), 'novo contrato');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));
    expect(mocks.save).toHaveBeenLastCalledWith(expect.objectContaining({ due_day: 10 }));
  });

  // O banco grava "Contrato inicial" depois do lock: só ele sabe se a org ainda não tem termos
  // (uma aba desatualizada não pode rotular uma renegociação como contrato inicial).
  it('empresa nova: motivo opcional, vazio vai ao banco que grava "Contrato inicial"', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));
    expect(screen.queryByText('Informe o motivo da alteração.')).toBeNull();
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ reason: '' }));
  });

  it('renegociação: motivo continua obrigatório', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-zero" current={current} onSaved={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));
    expect(screen.getByText('Informe o motivo da alteração.')).toBeInTheDocument();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('vencimento: renegociação parte do dia da condição atual', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-zero" current={current} onSaved={vi.fn()} />);
    await user.type(screen.getByLabelText('Motivo'), 'renegociação');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ due_day: 12 }));
  });

  it('salva primeiro contrato iniciando no mês corrente por padrão com setup_due_month correspondente', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    await escolherNoSelect(user, 'Modalidade', '2');
    await user.clear(screen.getByLabelText('Sonar por consulta'));
    await user.type(screen.getByLabelText('Sonar por consulta'), '600,00');
    await user.type(screen.getByLabelText('Motivo'), 'novo contrato');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      org_id: 'org-a',
      modality: 2,
      monthly_fee_cents: 0,
      sonar_unit_cents: 60_000,
      starts_on: '2026-09-01',
      setup_due_month: '2026-09',
    }));
  });

  it('ao selecionar próximo mês, ajusta setup_due_month para não anteceder a vigência', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    await escolherNoSelect(user, 'Início da vigência', '2026-10-01');
    await user.type(screen.getByLabelText('Motivo'), 'início futuro');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      org_id: 'org-a',
      starts_on: '2026-10-01',
      setup_due_month: '2026-10',
    }));
  });

  it('sanitiza setup_due_month no submit para nunca anteceder starts_on mesmo se o input for alterado manualmente', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    // Seleciona vigencia para o proximo mes (2026-10-01)
    await escolherNoSelect(user, 'Início da vigência', '2026-10-01');

    // Simula alteracao manual no campo Mes da implantacao de volta para 2026-09
    const setupInput = screen.getByLabelText('Mês da implantação');
    await user.clear(setupInput);
    await user.type(setupInput, '2026-09');

    await user.type(screen.getByLabelText('Motivo'), 'teste sanitizacao');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    // Comprova que o payload final submetido aplicou o clamping para 2026-10
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      org_id: 'org-a',
      starts_on: '2026-10-01',
      setup_due_month: '2026-10',
    }));
  });

  it('atualiza vigência, ajusta setup_due_month e alerta ao focar na janela se a virada do mês em Fortaleza ocorrer com formulário aberto', async () => {
    // 2026-10-01T02:59:00Z corresponde a 2026-09-30 23:59:00 em America/Fortaleza
    vi.setSystemTime(new Date('2026-10-01T02:59:00Z'));
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: 'Início da vigência' })).toHaveTextContent('2026-09-01');
    expect(screen.getByLabelText('Mês da implantação')).toHaveValue('2026-09');

    // 2026-10-01T03:01:00Z corresponde a 2026-10-01 00:01:00 em America/Fortaleza (virou o mês!)
    vi.setSystemTime(new Date('2026-10-01T03:01:00Z'));

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(screen.getByRole('combobox', { name: 'Início da vigência' })).toHaveTextContent('2026-10-01');
    expect(screen.getByLabelText('Mês da implantação')).toHaveValue('2026-10');
    expect(screen.getByText(/A competência do mês virou/)).toBeInTheDocument();
  });

  it('rejeita vigência obsoleta, atualiza estado para novo mês e alerta se a virada do mês em Fortaleza ocorrer antes do submit', async () => {
    vi.setSystemTime(new Date('2026-10-01T02:59:00Z'));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: 'Início da vigência' })).toHaveTextContent('2026-09-01');
    expect(screen.getByLabelText('Mês da implantação')).toHaveValue('2026-09');

    // Simula passagem do tempo para o mês seguinte em Fortaleza
    vi.setSystemTime(new Date('2026-10-01T03:01:00Z'));

    await user.type(screen.getByLabelText('Motivo'), 'contrato no limite do mes');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    // Salvar não deve ter sido executado com dados passados
    expect(mocks.save).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Início da vigência' })).toHaveTextContent('2026-10-01');
    expect(screen.getByLabelText('Mês da implantação')).toHaveValue('2026-10');
    expect(screen.getByText(/A competência do mês virou/)).toBeInTheDocument();
  });

  it('permite primeiro contrato iniciando no mês corrente', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    await escolherNoSelect(user, 'Início da vigência', '2026-09-01');
    await user.type(screen.getByLabelText('Motivo'), 'início imediato');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      org_id: 'org-a',
      starts_on: '2026-09-01',
    }));
  });

  it('renegociação envia apenas o próximo mês, sem opção de mês corrente', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-zero" current={current} onSaved={vi.fn()} />);

    await user.click(screen.getByText('Renegociar'));
    expect(screen.queryByLabelText('Início da vigência')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Motivo'), 'ajuste futuro');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      org_id: 'org-zero',
      starts_on: '2026-10-01',
    }));
  });

  it('contrato futuro prefila o formulario e o resumo diz "a partir de"', () => {
    const futuro = { ...current, starts_on: '2026-10-01', revenue_bps_t1: 500, revenue_bps_t4: 300, setup_fee_cents: 300_000, setup_due_month: '2026-10-01' };
    render(<CommercialTermsForm orgId="org-zero" current={futuro} onSaved={vi.fn()} />);

    expect(screen.getByText('Modalidade 1 · 5,00% a 3,00% sobre receita · a partir de 2026-10-01')).toBeInTheDocument();
    expect(screen.getByLabelText('Implantação')).toHaveValue('3000,00');
    expect(screen.getByLabelText('Implantação')).toBeDisabled();
  });

  it('renegociacao nao reenvia a taxa de implantacao', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const comSetup = { ...current, setup_fee_cents: 300_000, setup_due_month: '2026-10-01' };
    render(<CommercialTermsForm orgId="org-zero" current={comSetup} onSaved={vi.fn()} />);

    await user.click(screen.getByText('Renegociar'));
    expect(screen.getByLabelText('Implantação')).toBeDisabled();
    await user.type(screen.getByLabelText('Motivo'), 'ajuste de percentual');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      setup_fee_cents: 0,
      setup_due_month: null,
    }));
  });

  it('preserva zeros e os valores digitados ao trocar modalidade', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-zero" current={current} onSaved={vi.fn()} />);

    await user.click(screen.getByText('Renegociar'));
    const monthly = screen.getByLabelText('Infraestrutura mensal');
    await user.clear(monthly);
    await user.type(monthly, '0');
    await escolherNoSelect(user, 'Modalidade', '2');
    expect(monthly).toHaveValue('0,00');
    await user.type(screen.getByLabelText('Motivo'), 'manter gratuidade');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      org_id: 'org-zero',
      modality: 2,
      monthly_fee_cents: 0,
      revenue_bps_t1: 0,
      revenue_bps_t2: 0,
      revenue_bps_t3: 0,
      revenue_bps_t4: 0,
      sonar_unit_cents: 0,
      setup_fee_cents: 0,
    }));
  });

  it('aplica o padrão de 7% da modalidade 2 sem sobrescrever percentual digitado', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    await escolherNoSelect(user, 'Modalidade', '2');
    expect(screen.getByLabelText('Percentual até R$100 mil')).toHaveValue('7,00');
    await user.clear(screen.getByLabelText('Percentual até R$100 mil'));
    await user.type(screen.getByLabelText('Percentual até R$100 mil'), '4,25');
    await escolherNoSelect(user, 'Modalidade', '1');

    expect(screen.getByLabelText('Percentual até R$100 mil')).toHaveValue('4,25');
  });

  it.each(['-1', '1,001'])('rejeita valor monetário inválido: %s', async (invalid) => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    await user.clear(screen.getByLabelText('Infraestrutura mensal'));
    await user.type(screen.getByLabelText('Infraestrutura mensal'), invalid);
    await user.type(screen.getByLabelText('Motivo'), 'teste inválido');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('no máximo duas casas decimais');
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('com condição vigente, o card abre recolhido com o resumo e "Renegociar"', () => {
    render(<CommercialTermsForm orgId="org-zero" current={current} onSaved={vi.fn()} />);

    expect(screen.getByText('Renegociar')).toBeInTheDocument();
    expect(screen.getByText('Modalidade 1 · 0,00% a 0,00% sobre receita · desde 2026-09-01')).toBeInTheDocument();
  });

  it('sem condição vigente (primeiro contrato), o card abre aberto', () => {
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    expect(screen.queryByText('Renegociar')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toBeVisible();
  });

  it('mostra histórico vigente, futuro e anterior', () => {
    mocks.useTerms.mockReturnValue({
      data: {
        rows: [
          { ...current, id: 'future', starts_on: '2026-10-01', version: 3 },
          { ...current, id: 'active', starts_on: '2026-09-01', version: 2 },
          { ...current, id: 'old', starts_on: '2026-08-01', version: 1 },
        ],
      },
      isLoading: false,
    });
    render(<CommercialTermsForm orgId="org-a" current={current} onSaved={vi.fn()} />);

    expect(screen.getByText(/Futura/)).toBeInTheDocument();
    expect(screen.getByText(/Vigente/)).toBeInTheDocument();
    expect(screen.getByText(/Anterior/)).toBeInTheDocument();
  });

  it('imagem IA: envia o preço por imagem em qualquer modalidade e renegociação parte do valor atual', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);
    expect(screen.getByLabelText('Imagem IA por unidade')).toHaveValue('0,00');
    await user.clear(screen.getByLabelText('Imagem IA por unidade'));
    await user.type(screen.getByLabelText('Imagem IA por unidade'), '0,50');
    await user.type(screen.getByLabelText('Motivo'), 'preço da imagem');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ modality: 1, image_unit_cents: 50 }));
    cleanup();

    render(<CommercialTermsForm orgId="org-a" current={{ ...current, image_unit_cents: 75 }} onSaved={vi.fn()} />);
    expect(screen.getByLabelText('Imagem IA por unidade')).toHaveValue('0,75');
  });

  it('trava Sonar em 0,00 na modalidade 1 e Infraestrutura em 0,00 na modalidade 2', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    expect(screen.getByLabelText('Sonar por consulta')).toBeDisabled();
    expect(screen.getByLabelText('Sonar por consulta')).toHaveValue('0,00');

    await escolherNoSelect(user, 'Modalidade', '2');
    expect(screen.getByLabelText('Sonar por consulta')).not.toBeDisabled();
    expect(screen.getByLabelText('Infraestrutura mensal')).toBeDisabled();
    expect(screen.getByLabelText('Infraestrutura mensal')).toHaveValue('0,00');
  });

  it('envia monthly_fee_cents zerado mesmo se o usuário digitou algo antes de trocar para modalidade 2', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    await user.clear(screen.getByLabelText('Infraestrutura mensal'));
    await user.type(screen.getByLabelText('Infraestrutura mensal'), '999,00');
    await escolherNoSelect(user, 'Modalidade', '2');
    await user.type(screen.getByLabelText('Motivo'), 'trava no envio');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ monthly_fee_cents: 0 }));
  });

  it('envia sonar_unit_cents zerado mesmo se o usuário digitou algo antes de trocar para modalidade 1', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    await escolherNoSelect(user, 'Modalidade', '2');
    await user.clear(screen.getByLabelText('Sonar por consulta'));
    await user.type(screen.getByLabelText('Sonar por consulta'), '888,00');
    await escolherNoSelect(user, 'Modalidade', '1');
    await user.type(screen.getByLabelText('Motivo'), 'trava no envio');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ sonar_unit_cents: 0 }));
  });

  it('desabilita Mês da implantação e envia setup_due_month como null quando implantação é 0', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    const setupInput = screen.getByLabelText('Implantação');
    const setupMonthInput = screen.getByLabelText('Mês da implantação');

    expect(setupMonthInput).not.toBeDisabled();
    expect(setupMonthInput).toHaveValue('2026-09');

    await user.clear(setupInput);
    await user.type(setupInput, '0');

    expect(setupMonthInput).toBeDisabled();
    expect(setupMonthInput).toHaveValue('');

    await user.type(screen.getByLabelText('Motivo'), 'cliente novo sem taxa de implantação');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      setup_fee_cents: 0,
      setup_due_month: null,
    }));
  });

  it('exige mês da implantação quando implantação é maior que zero e o mês for apagado', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<CommercialTermsForm orgId="org-a" current={null} onSaved={vi.fn()} />);

    const setupMonthInput = screen.getByLabelText('Mês da implantação');
    await user.clear(setupMonthInput);
    await user.type(screen.getByLabelText('Motivo'), 'teste obrigatoriedade mês');
    await user.click(screen.getByRole('button', { name: 'Salvar condições' }));

    expect(screen.getByText('Informe o mês da implantação.')).toBeInTheDocument();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});


