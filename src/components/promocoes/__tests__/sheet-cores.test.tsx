import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SheetCores } from '../sheet-cores';
import type { ItemPromocao } from '@/lib/promocoes';

const tarifa = { comissao_pct: 14, comissao_fixa: 0, frete: 8.25, aliquota_pct: 4 };
const item = {
  ml_item_id: 'MLB1', titulo: 'Jogo de cama', status: 'candidate', preco_avaliado: 49.9, pior_semaforo: 'vermelho',
  projecao: [
    { variation_id: 1, cor: 'Azul', sku: null, custo: 18.5, piso: 28.5, origem: 'nacional', ...tarifa, liquido: 32.664, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'verde', motivo: null },
    { variation_id: 2, cor: 'Rosa', sku: null, custo: 40, piso: 45, origem: 'nacional', ...tarifa, liquido: 32.664, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'vermelho', motivo: null },
    { variation_id: 3, cor: 'Verde', sku: null, custo: null, piso: null, origem: null, comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null, liquido: null, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'indisponivel', motivo: 'sem_cadastro' },
  ],
} as unknown as ItemPromocao;

describe('SheetCores', () => {
  it('por cor, o mesmo "Você recebe por venda" de Publicados; motivo quando não há líquido', () => {
    render(<SheetCores item={item} onClose={() => {}} />);
    expect(screen.getByText('Azul')).toBeTruthy();
    expect(screen.getAllByText('Você recebe por venda')).toHaveLength(2);
    expect(screen.getAllByText(/comissão −R\$ 6,99 \(14%\)/)).toHaveLength(2);
    expect(screen.getAllByText(/imposto −R\$ 2,00 \(4%\)/)).toHaveLength(2);
    expect(screen.getAllByText(/por sua conta −R\$ 8,25/)).toHaveLength(2);
    expect(screen.getByText('R$ 14,16')).toBeTruthy(); // lucro Azul: 32,664 − 18,50
    expect(screen.getByText('77%')).toBeTruthy();
    expect(screen.getByText('28%')).toBeTruthy(); // margem Azul: 14,164 / 49,90
    expect(screen.getByText(/prejuízo/)).toBeTruthy(); // Rosa: 32,66 − 40
    expect(screen.getByText('Sem custo no PubliAI')).toBeTruthy();
  });

  it('cor com líquido mas sem PRECO (preco_venda) mostra "Sem preço mínimo cadastrado"', () => {
    const c = { ...item.projecao[0], piso: null, semaforo: 'indisponivel', motivo: 'sem_preco_minimo', modo_piso: 'preco_venda' };
    render(<SheetCores item={{ ...item, pior_semaforo: 'indisponivel', projecao: [c] } as ItemPromocao} onClose={() => {}} />);
    expect(screen.getByText('Sem preço mínimo cadastrado')).toBeTruthy();
  });

  describe('parte do desconto que o ML banca (ADR-0170, emenda 2026-12-30)', () => {
    // Cheio 56,45 × 2,4% = 1,35 (1,3548). Líquido 22,83, custo 13, mínimo 23: só com o ML passa do mínimo.
    const cor = { ...item.projecao[0], custo: 13, piso: 23, liquido: 22.8258, semaforo: 'amarelo' as const };
    const cop = (o = {}, c = {}) => ({ ...item, preco_original: 56.45, preco_avaliado: 36.19, ml_pct: 2.4, pior_semaforo: 'amarelo', projecao: [{ ...cor, ...c }], ...o }) as ItemPromocao;

    it('o lucro garantido segue em destaque e o estimado vem abaixo, com a conta', () => {
      render(<SheetCores item={cop()} onClose={() => {}} />);
      expect(screen.getByText('R$ 9,83')).toBeTruthy();
      expect(screen.getByText('R$ 11,18')).toBeTruthy();
      expect(screen.getByText(/2,4% de R\$ 56,45 = R\$ 1,35/)).toBeTruthy();
      expect(screen.getByText('Só atinge o mínimo com a parte do ML.')).toBeTruthy();
    });

    it('prejuízo que a parte do ML cobre avisa; se nem ela cobre, não promete nada', () => {
      const { unmount } = render(<SheetCores item={cop({}, { custo: 24, piso: 25, semaforo: 'vermelho' })} onClose={() => {}} />);
      expect(screen.getByText('Só deixa de dar prejuízo com a parte do ML.')).toBeTruthy();
      unmount();
      render(<SheetCores item={cop({}, { custo: 30, semaforo: 'vermelho' })} onClose={() => {}} />);
      expect(screen.queryByText(/^Só /)).toBeNull();
    });

    it('quando a parte do ML cobre o prejuízo e o mínimo, o aviso diz as duas coisas', () => {
      render(<SheetCores item={cop({}, { custo: 23, piso: 24, semaforo: 'vermelho' })} onClose={() => {}} />);
      expect(screen.getByText('Só deixa de dar prejuízo e atinge o mínimo com a parte do ML.')).toBeTruthy();
    });

    it('mínimo que o líquido já atingia não é atribuído à parte do ML', () => {
      render(<SheetCores item={cop({}, { custo: 24, piso: 21, semaforo: 'vermelho' })} onClose={() => {}} />);
      expect(screen.getByText('Só deixa de dar prejuízo com a parte do ML.')).toBeTruthy();
    });

    it('sem percentual, sem preço cheio ou com percentual zero, a linha não aparece', () => {
      for (const o of [{ ml_pct: null }, { ml_pct: 0 }, { preco_original: null }]) {
        const { unmount } = render(<SheetCores item={cop(o)} onClose={() => {}} />);
        expect(screen.queryByText(/parte do ML/i)).toBeNull();
        unmount();
      }
    });
  });

  it('simulado: o cabeçalho diz que o preço é o simulado', () => {
    render(<SheetCores item={item} simulado onClose={() => {}} />);
    expect(screen.getByText(/preço simulado R\$ 49,90/)).toBeTruthy();
  });
});
