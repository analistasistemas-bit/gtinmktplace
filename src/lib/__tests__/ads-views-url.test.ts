// ADR-0219 F8: estado das duas tabelas do Ads na URL (prefixos `f` e `c`), recortes e views.
import { describe, expect, it } from 'vitest';
import type { FamiliaPainel } from '@/lib/ads-painel';
import {
  chaveConfigFamilias, configDoEstadoFamilias, escreverEstadoFamilias, faixaDe, lerEstadoFamilias, normalizarConfigFamilias,
  recorteFamilias, urlVerAcima, urlVerDesempenho, PARAMS_DE_ESTADO_FAMILIAS, REGISTRO_FAMILIAS,
} from '@/lib/ads-familias-url';
import {
  chaveConfigCampanhas, configDoEstadoCampanhas, escreverEstadoCampanhas, lerEstadoCampanhas, normalizarConfigCampanhas,
  opcoesStatus, recorteCampanhas, PARAMS_DE_ESTADO_CAMPANHAS,
} from '@/lib/ads-campanhas-url';

const sp = (q: string) => new URLSearchParams(q);
const fam = (codigoPai: string, semaforo: FamiliaPainel['semaforo'], nome = codigoPai) =>
  ({ codigoPai, nome, semaforo } as FamiliaPainel);
const FAMS = [fam('A', 'acima', 'Gel'), fam('S', 'sem_espaco', 'Solar'), fam('D', 'dentro', 'Gel Dentro'), fam('N', null, 'Nada')];
const ids = (fs: FamiliaPainel[]) => fs.map((f) => f.codigoPai);

describe('ads-familias-url', () => {
  it('lê e escreve só os parâmetros com prefixo f: aba, período e campanhas ficam', () => {
    const atual = sp('aba=desempenho&periodo=30&cstatus=active&fq=gel&ffaixa=dentro&fnao=faixa&fview=v1');
    expect(lerEstadoFamilias(atual)).toEqual({ faixa: { valores: ['dentro'], negar: true } });
    expect(escreverEstadoFamilias(atual, { faixa: { valores: ['acima'] } }).toString())
      .toBe('aba=desempenho&periodo=30&cstatus=active&fq=gel&fview=v1&ffaixa=acima');
    expect(lerEstadoFamilias(sp('ffaixa=lixo&nao=faixa'))).toEqual({ faixa: null });
    expect([...PARAMS_DE_ESTADO_FAMILIAS].sort()).toEqual(['ffaixa', 'fnao', 'fview']);
  });

  it('faixa: acima inclui sem espaço; semáforo desligado = tudo sem referência', () => {
    expect(FAMS.map((f) => faixaDe(f, true))).toEqual(['acima', 'acima', 'dentro', 'sem_referencia']);
    expect(FAMS.map((f) => faixaDe(f, false))).toEqual(['sem_referencia', 'sem_referencia', 'sem_referencia', 'sem_referencia']);
  });

  it('recorte: faceta (é / não é) e busca; contagem com a busca, sem a própria faceta', () => {
    expect(ids(recorteFamilias(FAMS, { faixa: { valores: ['acima'] } }, '', true).familias)).toEqual(['A', 'S']);
    expect(ids(recorteFamilias(FAMS, { faixa: { valores: ['acima'], negar: true } }, '', true).familias)).toEqual(['D', 'N']);
    const r = recorteFamilias(FAMS, { faixa: { valores: ['dentro'] } }, 'gel', true);
    expect(ids(r.familias)).toEqual(['D']);
    expect(Object.fromEntries(r.contagens)).toEqual({ acima: 1, dentro: 1 });
  });

  it('"Ver famílias acima": uma escrita — aba, Faixa só acima positiva, sem busca nem "não é"; view e período ficam', () => {
    const n = urlVerAcima(sp('aba=campanhas&periodo=7&fq=xyz&ffaixa=dentro&fnao=faixa&fview=v1&cq=a'));
    expect(n.toString()).toBe('aba=desempenho&periodo=7&fview=v1&cq=a&ffaixa=acima');
  });

  it('"Ver desempenho": limpa faixa e busca do ranking e vai para Desempenho; campanhas ficam', () => {
    const n = urlVerDesempenho(sp('aba=campanhas&fq=x&ffaixa=acima&fnao=faixa&cstatus=paused&fview=v1'));
    expect(n.toString()).toBe('aba=desempenho&cstatus=paused&fview=v1');
  });

  it('views: config canônica, normalizar lixo, chave com ocultas como conjunto', () => {
    const exib = REGISTRO_FAMILIAS.padrao;
    expect(configDoEstadoFamilias(lerEstadoFamilias(sp('fq=x&ffaixa=acima&aba=desempenho')), exib))
      .toEqual({ v: 1, q: 'ffaixa=acima', exibicao: exib });
    expect(normalizarConfigFamilias({ q: 'ffaixa=lixo&ffaixa=dentro&cstatus=active', exibicao: 1 }))
      .toEqual({ v: 1, q: 'ffaixa=dentro', exibicao: exib });
    const c = (ocultas: string[]) => chaveConfigFamilias({ v: 1, q: '', exibicao: { ...exib, ocultas: ocultas as never } });
    expect(c(['resultado', 'equilibrio'])).toBe(c(['equilibrio', 'resultado']));
    expect(REGISTRO_FAMILIAS.padrao.ordem).toEqual(['investimento', 'acos_direto', 'equilibrio', 'resultado']);
  });
});

const camp = (id: number, nome: string, statusAtual: string) => ({ id, nome, statusAtual });
const CAMPS = [camp(1, 'Verão', 'active'), camp(2, 'Inverno', 'paused'), camp(3, 'Verão Kids', 'paused')];

describe('ads-campanhas-url', () => {
  it('lê e escreve só os parâmetros com prefixo c; status inválido some; Resultado é o padrão omitido', () => {
    const atual = sp('aba=campanhas&ffaixa=acima&cq=ver&cstatus=paused&cstatus=Lixo!&cnao=status&cvisao=eficiencia&cview=v2');
    expect(lerEstadoCampanhas(atual)).toEqual({ status: { valores: ['paused'], negar: true }, visao: 'eficiencia' });
    expect(escreverEstadoCampanhas(atual, { status: null, visao: 'resultado' }).toString())
      .toBe('aba=campanhas&ffaixa=acima&cq=ver&cview=v2');
    expect([...PARAMS_DE_ESTADO_CAMPANHAS].sort()).toEqual(['cnao', 'cstatus', 'cview', 'cvisao']);
  });

  it('recorte por status (multi, não é) e busca por nome ou código; contagem com a busca, sem o próprio status', () => {
    const r = recorteCampanhas(CAMPS, { status: { valores: ['active'] }, visao: 'resultado' }, 'verão');
    expect(r.linhas.map((c) => c.id)).toEqual([1]);
    expect(Object.fromEntries(r.contagens)).toEqual({ active: 1, paused: 1 });
    expect(recorteCampanhas(CAMPS, { status: { valores: ['active'], negar: true }, visao: 'resultado' }, '2').linhas.map((c) => c.id)).toEqual([2]);
  });

  it('opções: presentes ∪ URL (status que sumiu continua removível)', () => {
    expect(opcoesStatus(CAMPS, { status: { valores: ['error'] }, visao: 'resultado' })).toEqual(['active', 'paused', 'error']);
    // Status fora do formato aceito na URL não vira opção (clicar não filtraria nada).
    expect(opcoesStatus([...CAMPS, camp(4, 'X', 'in-review')], { status: null, visao: 'resultado' })).toEqual(['active', 'paused']);
  });

  it('views: q canônica com visão; normalizar lixo; chave ignora ordem dos valores', () => {
    const e = lerEstadoCampanhas(sp('cstatus=paused&cstatus=active&cvisao=eficiencia&cq=x'));
    expect(configDoEstadoCampanhas(e).q).toBe('cstatus=paused&cstatus=active&cvisao=eficiencia');
    expect(normalizarConfigCampanhas({ q: 'cvisao=x&ffaixa=acima' }).q).toBe('');
    expect(chaveConfigCampanhas({ v: 1, q: 'cstatus=active&cstatus=paused', exibicao: { ordem: [], ocultas: [] } }))
      .toBe(chaveConfigCampanhas({ v: 1, q: 'cstatus=paused&cstatus=active', exibicao: { ordem: [], ocultas: [] } }));
  });
});
