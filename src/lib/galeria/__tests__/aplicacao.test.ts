import { describe, expect, it } from 'vitest';
import { fraseDaFalha, mlbsRepetidos, previaUtilizavel, situacaoDaCor } from '../aplicacao';
import type { AplicacaoPreparada, EstadoAplicacao, ItemAplicacao } from '../api';

const item = (item_id: string, status: string, erro: string | null = null): ItemAplicacao => ({ item_id, status, erro });
const apl = (status: string, imagens: string[], itens: ItemAplicacao[] = [], cor = 'Rosa'): EstadoAplicacao => ({
  id: `${cor}-${status}`, cor, modo: 'substituir', status, itens,
  manifesto: imagens.map((imagem_id, k) => ({ imagem_id, missao: k + 1, final_sha256: 's' })),
});

describe('situacaoDaCor', () => {
  it('em andamento vence tudo', () => {
    expect(situacaoDaCor('Rosa', ['g1'], [apl('abortando', ['g1']), apl('aplicada', ['g1'])])).toMatchObject({ estado: 'andando', andando: 'abortando' });
  });
  it('manifesto aplicado cobre todos os ids → aplicada; aplicação de outra cor não conta', () => {
    expect(situacaoDaCor('Rosa', ['g1', 'g2'], [apl('aplicada', ['g1', 'g2'])])).toEqual({ estado: 'aplicada', faltam: 0 });
    expect(situacaoDaCor('Rosa', ['g1'], [apl('aplicada', ['g1'], [], 'Azul')])).toEqual({ estado: 'falta', faltam: 1 });
  });
  it('aprovada nova depois da aplicação → falta 1', () => {
    expect(situacaoDaCor('Rosa', ['g1', 'g2'], [apl('aplicada', ['g1'])])).toEqual({ estado: 'falta', faltam: 1 });
  });
  it('revertida pelo operador (itens compensado) → falta, sem motivo', () => {
    expect(situacaoDaCor('Rosa', ['g1'], [apl('revertida', ['g1'], [item('MLB1', 'compensado')])])).toEqual({ estado: 'falta', faltam: 1 });
  });
  it('o motivo é o do MLB que falhou, mesmo com o irmão abortado vindo primeiro', () => {
    const s = situacaoDaCor('Rosa', ['g1'], [apl('falhou', ['g1'], [item('MLB1', 'pulado', 'abortada'), item('MLB2', 'falhou', 'put_recusado_429')])]);
    expect(s.motivo).toMatch(/^MLB2: O Mercado Livre limitou/);
  });
  it('anúncio em revisão no ML → diz que está em revisão, não "recusou a troca"', () => {
    const s = situacaoDaCor('Rosa', ['g1'], [apl('falhou', ['g1'], [item('MLB2', 'falhou', 'em_revisao:MLB2')])]);
    expect(s.motivo).toMatch(/^MLB2: O anúncio está em revisão no Mercado Livre/);
  });
  it('anúncio no Full (ADR-0223) → o PubliAI recusou, não "o Mercado Livre não aceitou"', () => {
    const s = situacaoDaCor('Rosa', ['g1'], [apl('falhou', ['g1'], [item('MLB2', 'falhou', 'item_full')])]);
    expect(s.motivo).toMatch(/^MLB2: .*Mercado Envios Full/);
    expect(s.motivo).not.toMatch(/não aceitou/);
  });
  it('pulado com erro próprio vence pulado por abortada', () => {
    const s = situacaoDaCor('Rosa', ['g1'], [apl('falhou', ['g1'], [item('MLB1', 'pulado', 'abortada'), item('MLB2', 'pulado', 'prazo_vencido')])]);
    expect(s.motivo).toMatch(/^MLB2: /);
  });
  it('reversão incompleta vem primeiro e aparece mesmo com a cor já coberta por aplicação anterior', () => {
    const s = situacaoDaCor('Rosa', ['g1'], [
      apl('reversao_incompleta', ['g1'], [item('MLB1', 'falhou', 'x'), item('MLB2', 'reversao_incompleta')]), apl('aplicada', ['g1'])]);
    expect(s).toEqual({ estado: 'aplicada', faltam: 0, motivo: 'MLB2: Confira as fotos da cor no Mercado Livre.', conferir: true });
  });
  it('falha antiga seguida de aplicação que deu certo: sem motivo', () => {
    expect(situacaoDaCor('Rosa', ['g1'], [apl('aplicada', ['g1']), apl('falhou', ['g1'], [item('MLB1', 'falhou', 'x')])])).toEqual({ estado: 'aplicada', faltam: 0 });
  });
});

it('mlbsRepetidos: disjuntos → []; MLB em duas cores → esse MLB, uma vez', () => {
  expect(mlbsRepetidos([['MLB1', 'MLB2'], ['MLB3']])).toEqual([]);
  expect(mlbsRepetidos([['MLB1', 'MLB2'], ['MLB2'], ['MLB2']])).toEqual(['MLB2']);
});

it('previaUtilizavel: exige prévia de todos os MLBs, foto nova em cada um e url em toda foto nova', () => {
  const nova = (url: string | null) => ({ id: 'novo-1', url, nova: true, missao: 1 });
  const prep = (extra: Partial<AplicacaoPreparada>): AplicacaoPreparada => ({ aplicacao_id: 'A', status: 'preparada', itens: ['MLB1'], manifesto: [], ...extra });
  const previa = (url: string | null) => [{ item_id: 'MLB1', antes: [{ id: 'x', url: null, sai: true }], depois: [nova(url)] }];
  expect(previaUtilizavel(prep({ previa: previa('u') }))).toBe(true);
  expect(previaUtilizavel(prep({}))).toBe(false);
  expect(previaUtilizavel(prep({ previa: previa('u'), itens: ['MLB1', 'MLB2'] }))).toBe(false);
  expect(previaUtilizavel(prep({ previa: previa(null) }))).toBe(false);
  expect(previaUtilizavel(prep({ previa: [{ item_id: 'MLB1', antes: [], depois: [] }] }))).toBe(false);
});

it('fraseDaFalha: frase do código, com o MLB quando a edge o devolve', () => {
  const f = (corpo: Record<string, unknown>) => fraseDaFalha({ ok: false, status: 409, erro: 'item_ocupado', corpo });
  expect(f({ item_id: 'MLB7' })).toMatch(/^Outra operação.*\(MLB7\)$/);
  expect(f({ item_id: 'x;y' })).not.toContain('x;y');
});
