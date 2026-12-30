// Leituras locais com os tetos reais do PostgREST: 1000 linhas por consulta e URL limitada (400).
import { describe, expect, it } from 'vitest';
import { buscarCatalogoLocal, listarItemIdsLocais, listarItemIdsPorCodigo } from '../leitura-local.ts';

type Linha = Record<string, unknown>;
const TETO_LINHAS = 1000;
const TETO_IN = 200;

/** Banco em memória que aplica os filtros e os dois tetos que derrubaram a leitura da Avil. */
function bancoFake(tabelas: Record<string, Linha[]>) {
  const from = (tabela: string) => {
    let linhas = [...(tabelas[tabela] ?? [])];
    let erro: { message: string } | null = null;
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { linhas = linhas.filter((l) => l[c] === v); return q; },
      not: (c: string) => { linhas = linhas.filter((l) => c.split('.').reduce<unknown>((o, k) => (o as Linha)?.[k], l) != null); return q; },
      in: (c: string, vs: unknown[]) => {
        if (vs.length > TETO_IN) erro = { message: 'Bad Request' };
        linhas = linhas.filter((l) => vs.includes(l[c]));
        return q;
      },
      ilike: (c: string, p: string) => {
        linhas = linhas.filter((l) => String(l[c]).includes(p.replaceAll('%', '')));
        return q;
      },
      order: (c: string, o?: { ascending?: boolean }) => {
        linhas.sort((a, b) => String(a[c]).localeCompare(String(b[c])) * (o?.ascending === false ? -1 : 1));
        return q;
      },
      range: (de: number, ate: number) => { linhas = linhas.slice(de, ate + 1); return q; },
      then: (ok: (r: unknown) => unknown) =>
        Promise.resolve(erro ? { data: null, error: erro } : { data: linhas.slice(0, TETO_LINHAS), error: null }).then(ok),
    };
    return q;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { from } as any;
}

const ORG = 'org-1';
const n = (i: number) => String(i).padStart(4, '0');

describe('listarItemIdsLocais', () => {
  it('anúncio cuja família ficou além das 1000 linhas ainda entra', async () => {
    const familias = Array.from({ length: 1001 }, (_, i) => ({
      org_id: ORG, id: n(i), ml_item_id: i === 1000 ? 'MLB-ULTIMO' : 'MLB-REPETIDO',
    }));
    const ids = await listarItemIdsLocais(bancoFake({
      familias, anuncios_externos_itens: [],
    }), ORG);
    expect(ids).toContain('MLB-ULTIMO');
  });
});

describe('buscarCatalogoLocal', () => {
  it('org com milhares de re-ingests: todo item sai com código e custo do cadastro mais recente', async () => {
    const familias: Linha[] = [];
    const variacoes: Linha[] = [];
    for (let i = 0; i < 300; i++) {
      for (let r = 0; r < 7; r++) {
        const id = `f${n(i)}-${r}`;
        familias.push({
          org_id: ORG, id, codigo_pai: n(i), origem: 'nacional', kit_multiplicador: null,
          ml_item_id: `MLB${n(i)}`, criado_em: `2026-0${r + 1}-01`,
        });
        variacoes.push({ org_id: ORG, familia_id: id, codigo: n(i), custo: r + 1 });
      }
    }
    const ids = Array.from({ length: 300 }, (_, i) => `MLB${n(i)}`);
    const catalogo = await buscarCatalogoLocal(bancoFake({ familias, variacoes }), ORG, ids);
    expect(catalogo).toHaveLength(300);
    expect(catalogo.filter((c) => c.codigo === null || c.custo !== 7)).toEqual([]);
  });
});

describe('listarItemIdsPorCodigo', () => {
  const banco = () => bancoFake({
    anuncios_externos: [
      { org_id: ORG, id: 'a1', codigo_pai: '02844303', item_externo_id: 'MLB1', status: 'publicado' },
      { org_id: ORG, id: 'a2', codigo_pai: '05550000', item_externo_id: null, status: 'publicado' },
      { org_id: 'outra', id: 'a3', codigo_pai: '02844303', item_externo_id: 'MLB-OUTRA-ORG', status: 'publicado' },
    ],
    anuncios_externos_itens: [
      { org_id: ORG, anuncio_externo_id: 'a2', sku: '07770001', item_externo_id: 'MLB2', retirado: false },
      { org_id: ORG, anuncio_externo_id: 'a2', sku: '07770002', item_externo_id: 'MLB3', retirado: false },
      { org_id: ORG, anuncio_externo_id: 'a2', sku: '07770003', item_externo_id: 'MLB4', retirado: true },
    ],
    variacoes: [{ org_id: ORG, codigo: '09990001', familias: { ml_item_id: 'MLB5' } }],
  });

  it('acha pelo código do pai, com ou sem zeros à esquerda, só da própria org', async () => {
    expect(await listarItemIdsPorCodigo(banco(), ORG, '02844303')).toEqual(['MLB1']);
    expect(await listarItemIdsPorCodigo(banco(), ORG, '2844303')).toEqual(['MLB1']);
  });

  it('código do pai traz todos os filhos no ar; código do filho traz só ele; retirado nunca', async () => {
    expect(await listarItemIdsPorCodigo(banco(), ORG, '05550000')).toEqual(['MLB2', 'MLB3']);
    expect(await listarItemIdsPorCodigo(banco(), ORG, '07770002')).toEqual(['MLB3']);
    expect(await listarItemIdsPorCodigo(banco(), ORG, '07770003')).toEqual([]);
  });

  it('acha pela variação quando o código não é o do pai', async () => {
    expect(await listarItemIdsPorCodigo(banco(), ORG, '09990001')).toEqual(['MLB5']);
  });
});
