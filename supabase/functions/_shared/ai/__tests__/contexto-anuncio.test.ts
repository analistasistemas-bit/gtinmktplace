import { afterEach, describe, expect, it, vi } from 'vitest';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../client.ts', () => ({ openrouterClient: () => ({ chat: { completions: { create } } }) }));
import { buscarContextoAnuncios } from '../contexto-anuncio';
import { sugerirResposta } from '../resposta-pergunta';

const ITEM = {
  title: 'Tecido Oxford Liso 5m',
  attributes: [
    { id: 'WIDTH', name: 'Largura', value_name: '1,5 m' },
    { id: 'SELLER_PACKAGE_WIDTH', name: 'Largura da embalagem do vendedor', value_name: '30 cm' },
    { id: 'SELLER_SKU', name: 'SKU', value_name: '001234' },
    { id: 'BRAND', name: 'Marca', value_name: null },
  ],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function simularML(rotas: Record<string, () => Response>) {
  const f = vi.fn((url: string) => {
    const caminho = new URL(url).pathname;
    return rotas[caminho] ? Promise.resolve(rotas[caminho]()) : Promise.reject(new Error(`rota ${caminho}`));
  });
  vi.stubGlobal('fetch', f);
  return f;
}

afterEach(() => { vi.unstubAllGlobals(); create.mockReset(); });

describe('buscarContextoAnuncios', () => {
  it('traz ficha e descrição, sem medida da embalagem, SKU nem atributo vazio', async () => {
    simularML({
      '/items/MLB1': () => json(ITEM),
      '/items/MLB1/description': () => json({ plain_text: 'Gramatura: 145g/m²' }),
    });
    const r = await buscarContextoAnuncios('tok', ['MLB1']);
    expect(r.completo).toBe(true);
    expect(r.texto).toContain('Largura: 1,5 m');
    expect(r.texto).toContain('Gramatura: 145g/m²');
    expect(r.texto).not.toMatch(/embalagem|001234|Marca/);
  });

  it('anúncio sem descrição (404) é leitura completa', async () => {
    simularML({ '/items/MLB1': () => json(ITEM), '/items/MLB1/description': () => json({}, 404) });
    expect((await buscarContextoAnuncios('tok', ['MLB1'])).completo).toBe(true);
  });

  it('falha numa leitura mantém a outra e marca incompleto', async () => {
    simularML({ '/items/MLB1': () => json(ITEM), '/items/MLB1/description': () => json({}, 500) });
    const r = await buscarContextoAnuncios('tok', ['MLB1']);
    expect(r.completo).toBe(false);
    expect(r.texto).toContain('Largura: 1,5 m');
  });

  it('id fora do padrão MLB não vira chamada ao ML', async () => {
    const f = simularML({});
    const r = await buscarContextoAnuncios('tok', ['../users/me']);
    expect(f).not.toHaveBeenCalled();
    expect(r).toEqual({ texto: '', completo: false });
  });

  it('traz cor e tamanho das variações e marca a esgotada', async () => {
    const cor = (value_name: string, available_quantity: number) => ({
      available_quantity, attribute_combinations: [{ id: 'COLOR', name: 'Cor', value_name }],
    });
    simularML({
      '/items/MLB1': () => json({ ...ITEM, variations: [cor('Náutico', 3), cor('Azul', 0)] }),
      '/items/MLB1/description': () => json({}, 404),
    });
    const { texto } = await buscarContextoAnuncios('tok', ['MLB1']);
    expect(texto).toMatch(/- Cor: Náutico\n/);
    expect(texto).toContain('- Cor: Azul (esgotada)');
  });

  it('lê todos os anúncios do grupo', async () => {
    simularML({
      '/items/MLB1': () => json(ITEM),
      '/items/MLB1/description': () => json({}, 404),
      '/items/MLB2': () => json({ title: 'Outro', attributes: [{ id: 'WIDTH', name: 'Largura', value_name: '3 m' }] }),
      '/items/MLB2/description': () => json({}, 404),
    });
    const r = await buscarContextoAnuncios('tok', ['MLB1', 'MLB2']);
    expect(r.texto).toContain('Largura: 1,5 m');
    expect(r.texto).toContain('Largura: 3 m');
  });
});

describe('sugerirResposta', () => {
  const prompt = () => create.mock.calls[0][0].messages[1].content as string;
  const base = { pergunta: 'Qual é a largura', itemTitulo: 'Tecido' };

  it('contexto completo vai no prompt, sem aviso de leitura incompleta', async () => {
    create.mockResolvedValue({ choices: [{ message: { content: 'A largura é 1,5 m.' } }] });
    await sugerirResposta({ ...base, contexto: 'Largura: 1,5 m', contextoCompleto: true });
    expect(prompt()).toContain('Largura: 1,5 m');
    expect(prompt()).not.toContain('não pôde ser lido por completo');
  });

  it('sem contexto completo, proíbe dizer que o anúncio não informa', async () => {
    create.mockResolvedValue({ choices: [{ message: { content: 'ok' } }] });
    await sugerirResposta(base);
    expect(prompt()).toContain('não pôde ser lido por completo');
  });

  it('vários anúncios: avisa que a resposta vale para todos', async () => {
    create.mockResolvedValue({ choices: [{ message: { content: 'ok' } }] });
    await sugerirResposta({ ...base, contexto: 'x', contextoCompleto: true, totalAnuncios: 2 });
    expect(prompt()).toContain('2 anúncios');
    expect(prompt()).not.toContain('Anúncio: Tecido');
  });
});
