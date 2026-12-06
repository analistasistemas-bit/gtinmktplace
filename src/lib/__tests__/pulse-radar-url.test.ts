// ADR-0219 F7: estado do Pulse › Radar na URL, abas e views (tela 'pulse-radar').
import { describe, expect, it } from 'vitest';
import {
  abaDoPulse, chaveConfigRadar, configDoEstadoRadar, escreverEstadoRadar, irParaRadarMaisCaro, lerEstadoRadar,
  normalizarConfigRadar, PARAMS_DE_ESTADO_RADAR,
} from '@/lib/pulse-radar-url';
import { REGISTRO_RADAR } from '@/lib/pulse-radar-colunas';

const sp = (q: string) => new URLSearchParams(q);

describe('pulse-radar-url: estado', () => {
  it('lê situação e foco como facetas; valor inválido some', () => {
    expect(lerEstadoRadar(sp('situacao=ativo&situacao=lixo&foco=mais_caro&foco=sem_vinculo&nao=foco'))).toEqual({
      situacao: { valores: ['ativo'] }, foco: { valores: ['mais_caro', 'sem_vinculo'], negar: true },
    });
    expect(lerEstadoRadar(sp('foco=lixo&nao=foco'))).toEqual({ situacao: null, foco: null });
  });

  it('escrever troca só o estado: tab, q e view ficam', () => {
    const n = escreverEstadoRadar(sp('tab=alertas&q=gel&view=v1&situacao=pausado&nao=situacao'), { situacao: null, foco: { valores: ['menor_preco'] } });
    expect(n.toString()).toBe('tab=alertas&q=gel&view=v1&foco=menor_preco');
  });

  it('view controla facetas, nao e view; busca e aba ficam de fora', () => {
    expect([...PARAMS_DE_ESTADO_RADAR].sort()).toEqual(['foco', 'nao', 'situacao', 'view']);
  });
});

describe('pulse-radar-url: abas', () => {
  it('sonar e alertas valem; o resto (radar, vazio, lixo) é o Radar', () => {
    expect(['sonar', 'alertas', 'radar', 'xyz', null].map((t) => abaDoPulse(sp(t ? `tab=${t}` : '')))).toEqual(
      ['sonar', 'alertas', 'radar', 'radar', 'radar'],
    );
  });

  it('"Ver no Radar": uma escrita, tira a aba e põe Foco = só Mais caro (positivo); situação e busca ficam', () => {
    const n = irParaRadarMaisCaro(sp('tab=alertas&q=gel&situacao=ativo&foco=sem_vinculo&nao=foco&nao=situacao&view=v1'));
    expect(n.has('tab')).toBe(false);
    expect(lerEstadoRadar(n)).toEqual({ situacao: { valores: ['ativo'], negar: true }, foco: { valores: ['mais_caro'] } });
    expect([n.get('q'), n.get('view')]).toEqual(['gel', 'v1']);
  });
});

describe('pulse-radar-url: views', () => {
  const exib = REGISTRO_RADAR.padrao;

  it('config guarda o estado canônico (sem tab, q nem view)', () => {
    const c = configDoEstadoRadar(lerEstadoRadar(sp('tab=sonar&q=x&view=v&foco=mais_caro')), exib);
    expect(c).toEqual({ v: 1, q: 'foco=mais_caro', exibicao: exib });
  });

  it('normalizar: lixo vira Padrão; parâmetro fora do estado some', () => {
    expect(normalizarConfigRadar(null)).toEqual({ v: 1, q: '', exibicao: exib });
    expect(normalizarConfigRadar({ q: 'tab=alertas&situacao=lixo&situacao=pausado&q=oi', exibicao: { ordem: 'x' } }))
      .toEqual({ v: 1, q: 'situacao=pausado', exibicao: exib });
  });

  it('chave: ordem dos valores não conta; exibição conta', () => {
    const a = { v: 1 as const, q: 'foco=mais_caro&foco=sem_vinculo', exibicao: exib };
    const b = { v: 1 as const, q: 'foco=sem_vinculo&foco=mais_caro', exibicao: exib };
    expect(chaveConfigRadar(a)).toBe(chaveConfigRadar(b));
    expect(chaveConfigRadar(a)).not.toBe(chaveConfigRadar({ ...a, exibicao: { ...exib, ocultas: ['ofertas'] } }));
    expect(chaveConfigRadar({ ...a, exibicao: { ...exib, ocultas: ['ofertas', 'meu'] } }))
      .toBe(chaveConfigRadar({ ...a, exibicao: { ...exib, ocultas: ['meu', 'ofertas'] } }));
  });

  it('registro: 7 colunas configuráveis na ordem de hoje, todas visíveis', () => {
    expect(REGISTRO_RADAR.padrao).toEqual({ ordem: ['meu', 'menor', 'tendencia', 'posicao', 'sobra', 'ofertas', 'disputa'], ocultas: [] });
  });
});
