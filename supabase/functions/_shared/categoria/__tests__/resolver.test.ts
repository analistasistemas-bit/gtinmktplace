import { describe, it, expect } from 'vitest';
import { resolverCategoria, escolherEntreCandidatos, type DepsResolver } from '../resolver';
import type { CategoriaCandidata } from '../../ml/domain-discovery';

const furadeira: CategoriaCandidata[] = [
  { domainId: 'MLB-ELECTRIC_DRILLS', domainName: 'Furadeiras elétricas', categoriaId: 'MLB189007', categoriaNome: 'De Mão' },
  { domainId: 'MLB-HAMMER_DRILLS', domainName: 'Furadeiras', categoriaId: 'MLB430376', categoriaNome: 'Marteletes' },
];
const caderno: CategoriaCandidata[] = [
  { domainId: 'MLB-NOTEBOOKS_AND_WRITING_PADS', domainName: 'Cadernos', categoriaId: 'MLB105305', categoriaNome: 'Cadernos' },
];
const furadeiraComTopoRuim: CategoriaCandidata[] = [
  { domainId: 'MLB-NETWORK_GATEWAYS', domainName: 'Adaptadores e Gateways', categoriaId: 'MLB11400', categoriaNome: 'Adaptadores e Gateways' },
  { domainId: 'MLB-ELECTRIC_DRILLS', domainName: 'Furadeiras elétricas', categoriaId: 'MLB189007', categoriaNome: 'De Mão' },
];
const furadeiraSemCandidatoCompativel: CategoriaCandidata[] = [
  { domainId: 'MLB-NETWORK_GATEWAYS', domainName: 'Adaptadores e Gateways', categoriaId: 'MLB11400', categoriaNome: 'Adaptadores e Gateways' },
];

const deps = (candidatos: CategoriaCandidata[], llm?: DepsResolver['llm']): DepsResolver => ({
  preditor: async () => candidatos,
  llm,
});

describe('resolverCategoria', () => {
  it('ADR-0220: família em grade nunca cai no override de aviamento ("fio" numa meia)', async () => {
    const meia: CategoriaCandidata[] = [
      { domainId: 'MLB-SOCKS', domainName: 'Meias', categoriaId: 'MLB108791', categoriaNome: 'Meias' },
    ];
    const r = await resolverCategoria({ nome: 'Meia Infantil Fio de Algodão', grade: 'meia_idade' }, deps(meia));
    expect(r.origem).not.toBe('regex');
    expect(r.categoriaId).toBe('MLB108791');
  });

  it('(a) override confirmado pelo preditor → categoria do override, origem preditor', async () => {
    const r = await resolverCategoria({ nome: 'FITA CETIM PROGRESSO N.3 10MT' }, {
      preditor: async () => [{ domainId: 'MLB-X', domainName: 'X', categoriaId: 'MLB255054', categoriaNome: 'Fitas de Cetim' }],
    });
    expect(r).toMatchObject({ origem: 'preditor', categoriaId: 'MLB255054', tipo: 'fita' });
  });

  it('(a2) preditor sem resposta → override (resiliência)', async () => {
    const r = await resolverCategoria({ nome: 'FITA CETIM PROGRESSO N.3 10MT' }, { preditor: async () => [] });
    expect(r).toMatchObject({ origem: 'regex', categoriaId: 'MLB255054' });
  });

  it('(a3) override que o preditor não sugere perde: "FITA ADESIVA" não vai para Fitas de Cetim', async () => {
    const r = await resolverCategoria({ nome: 'FITA ADESIVA 4,50CMX40MTS UND POLIPROP' }, {
      preditor: async () => [{ domainId: 'MLB-X', domainName: 'X', categoriaId: 'MLB405117', categoriaNome: 'Fitas para Embalagem' }],
    });
    expect(r).toMatchObject({ origem: 'preditor', categoriaId: 'MLB405117' });
  });

  it('(a4) override confirmado só pela busca limpa também vale', async () => {
    const r = await resolverCategoria({ nome: 'FITA CETIM PROGRESSO N.3 10MT', tipoProdutoBusca: 'fita de cetim' }, {
      preditor: async (q) => q === 'fita de cetim' ? [{ domainId: 'MLB-X', domainName: 'X', categoriaId: 'MLB255054', categoriaNome: 'Fitas de Cetim' }] : [],
    });
    expect(r).toMatchObject({ origem: 'preditor', categoriaId: 'MLB255054' });
  });

  it('(b) sem override, preditor 1 domain → preditor (topo)', async () => {
    const r = await resolverCategoria({ nome: 'Caderno universitário 10 matérias' }, deps(caderno));
    expect(r.origem).toBe('preditor');
    expect(r.categoriaId).toBe('MLB105305');
    expect(r.categoriaNome).toBe('Cadernos');
    expect(r.tipo).toBe('outro');
  });

  it('(c) sem override, ≥2 domains + llm escolhe candidato ≠ topo → ia', async () => {
    const r = await resolverCategoria({ nome: 'Martelete demolidor' }, deps(furadeira, async () => 'MLB430376'));
    expect(r.origem).toBe('ia');
    expect(r.categoriaId).toBe('MLB430376');
  });

  it('(d) llm devolve id fora da lista → topo (preditor)', async () => {
    const r = await resolverCategoria({ nome: 'Furadeira' }, deps(furadeira, async () => 'MLB999999'));
    expect(r.origem).toBe('preditor');
    expect(r.categoriaId).toBe('MLB189007');
  });

  it('(e) preditor [] → manual/outro', async () => {
    const r = await resolverCategoria({ nome: 'Produto inexistente xyz' }, deps([]));
    expect(r.origem).toBe('manual');
    expect(r.categoriaId).toBeNull();
    expect(r.tipo).toBe('outro');
  });

  it('(f) ambíguo mas sem deps.llm → topo (preditor)', async () => {
    const r = await resolverCategoria({ nome: 'Furadeira' }, deps(furadeira));
    expect(r.origem).toBe('preditor');
    expect(r.categoriaId).toBe('MLB189007');
  });

  it('(g) llm escolhe o próprio topo → permanece preditor', async () => {
    const r = await resolverCategoria({ nome: 'Furadeira' }, deps(furadeira, async () => 'MLB189007'));
    expect(r.origem).toBe('preditor');
  });

  it('(h) preditor lança → manual (resiliente)', async () => {
    const r = await resolverCategoria({ nome: 'Algo' }, { preditor: async () => { throw new Error('rede'); } });
    expect(r.origem).toBe('manual');
  });

  it('(i) pista forte no título corrige topo semanticamente incompatível', async () => {
    const r = await resolverCategoria(
      { nome: 'AUDITORIA E1E4 FURADEIRA 650W BIVOLT' },
      deps(furadeiraComTopoRuim),
    );
    expect(r.categoriaId).toBe('MLB189007');
    expect(r.categoriaNome).toBe('De Mão');
  });

  it('(j) pista forte sem candidato compatível → manual (não inventa categoria, operador decide)', async () => {
    const r = await resolverCategoria(
      { nome: 'AUDITORIA REVALIDACAO FURADEIRA 650W BIVOLT' },
      deps(furadeiraSemCandidatoCompativel),
    );
    expect(r.origem).toBe('manual');
    expect(r.categoriaId).toBeNull();
    expect(r.tipo).toBe('outro');
  });

  it('(k) preditor devolve categoria de aviamento conhecida → deriva o tipo (não fica "outro")', async () => {
    // Nome que a regex NÃO cobre, mas o preditor do ML manda p/ Fios e Cadarços (MLB270273).
    // Sem derivar o tipo, ficaria 'outro' e os obrigatórios BRAND/MODEL nunca seriam montados.
    const fiosCat: CategoriaCandidata[] = [
      { domainId: 'MLB-YARNS', domainName: 'Fios e Cadarços', categoriaId: 'MLB270273', categoriaNome: 'Fios e Cadarços de Armarinho' },
    ];
    const r = await resolverCategoria({ nome: 'NOVELO CRU ALGODAO 100G' }, deps(fiosCat));
    expect(r.origem).toBe('preditor');
    expect(r.categoriaId).toBe('MLB270273');
    expect(r.tipo).toBe('linha');
  });
});

describe('resolverCategoria — tipo_produto_busca + candidatos genéricos + abstenção (ADR-0054)', () => {
  const generico: CategoriaCandidata = { domainId: 'MLB-ARTS_AND_CRAFTS', domainName: 'Artes e artesanatos', categoriaId: 'MLB1371', categoriaNome: 'Outros' };
  const fiosCat: CategoriaCandidata = { domainId: 'MLB-SEWING_AND_CRAFT_THREADS', domainName: 'Fios para costura', categoriaId: 'MLB270273', categoriaNome: 'Fios e Cadarços de Armarinho' };

  it('(l) só candidato genérico ("Outros") → aplica como fallback visível (ADR-0058), não trava mais', async () => {
    const r = await resolverCategoria(
      { nome: 'BAINHA INSTANTÂNEA 4MT UND' },
      { preditor: async () => [generico] },
    );
    expect(r.origem).toBe('generico');
    expect(r.categoriaId).toBe('MLB1371');
    expect(r.categoriaNome).toBe('Outros');
    expect(r.tipo).toBe('outro');
  });

  it('(m) busca bruta falha, tipoProdutoBusca acha candidato específico bom → resolve', async () => {
    const r = await resolverCategoria(
      { nome: 'EUROROMA 4/6 CORES 600G 610MT', tipoProdutoBusca: 'barbante de crochê' },
      {
        preditor: async (q) => (q === 'barbante de crochê' ? [fiosCat] : []),
      },
    );
    expect(r.categoriaId).toBe('MLB270273');
    expect(r.tipo).toBe('linha');
  });

  it('(n) LLM abstém deliberadamente (null) mesmo com 1 candidato específico → manual, não aceita o falso-amigo', async () => {
    const especifico: CategoriaCandidata = { domainId: 'MLB-BICYCLE_TIRE_REPAIR_KITS', domainName: 'Kit de remendos de bicicletas', categoriaId: 'MLB67966', categoriaNome: 'Remendos' };
    const r = await resolverCategoria(
      { nome: 'REMENDO MAGICO 1MT UND' },
      { preditor: async () => [especifico], llm: async () => null },
    );
    expect(r.origem).toBe('manual');
    expect(r.categoriaId).toBeNull();
  });

  it('(n2) LLM abstém do específico (falso-amigo) MAS há genérico do segmento na lista → cai no genérico, não em manual (ADR-0058, caso real "BAINHA" lote 51)', async () => {
    // Reprodução exata do caso real: domain_discovery pra "bainha" devolve o genérico correto
    // do segmento (Artes e artesanatos → Outros, MLB1371) JUNTO com um específico falso-amigo
    // (Bainhas para Facas). O LLM corretamente recusa o específico; antes disso virava 'manual'
    // e descartava o genérico correto que já estava na lista. Agora resgata o genérico.
    const especificoFalsoAmigo: CategoriaCandidata = { domainId: 'MLB-KNIFE_SHEATHS', domainName: 'Bainhas para facas', categoriaId: 'MLB433161', categoriaNome: 'Bainhas para Facas' };
    const r = await resolverCategoria(
      { nome: 'BAINHA INSTANTÂNEA 4MT UND' },
      { preditor: async () => [generico, especificoFalsoAmigo], llm: async () => null },
    );
    expect(r.origem).toBe('generico');
    expect(r.categoriaId).toBe('MLB1371');
    expect(r.categoriaNome).toBe('Outros');
  });

  it('(n3) pista forte sem candidato compatível MAS há genérico na lista → cai no genérico, não em manual', async () => {
    const furadeiraSemCandidatoMasComGenerico: CategoriaCandidata[] = [
      { domainId: 'MLB-NETWORK_GATEWAYS', domainName: 'Adaptadores e Gateways', categoriaId: 'MLB11400', categoriaNome: 'Adaptadores e Gateways' },
      { domainId: 'MLB-TOOLS_MISC', domainName: 'Ferramentas diversas', categoriaId: 'MLB999001', categoriaNome: 'Outros' },
    ];
    const r = await resolverCategoria(
      { nome: 'AUDITORIA REVALIDACAO FURADEIRA 650W BIVOLT' },
      { preditor: async () => furadeiraSemCandidatoMasComGenerico },
    );
    expect(r.origem).toBe('generico');
    expect(r.categoriaId).toBe('MLB999001');
  });

  it('(o) LLM falha tecnicamente (undefined) → cai no topo específico (resiliente, como hoje)', async () => {
    const especifico: CategoriaCandidata = { domainId: 'MLB-X', domainName: 'X', categoriaId: 'MLB1', categoriaNome: 'Categoria Específica' };
    const r = await resolverCategoria(
      { nome: 'Produto qualquer' },
      { preditor: async () => [especifico], llm: async () => undefined },
    );
    expect(r.origem).toBe('preditor');
    expect(r.categoriaId).toBe('MLB1');
  });

  it('(p) mistura genérico + específico: LLM só vê o específico e escolhe', async () => {
    const r = await resolverCategoria(
      { nome: 'X' },
      { preditor: async () => [generico, fiosCat], llm: async (_i, cands) => {
          expect(cands.some((c) => c.categoriaNome === 'Outros')).toBe(false);
          return 'MLB270273';
        } },
    );
    expect(r.categoriaId).toBe('MLB270273');
  });

  it('(q) tipoProdutoBusca vazio → só 1 chamada ao preditor (sem 2ª busca desnecessária)', async () => {
    let chamadas = 0;
    await resolverCategoria(
      { nome: 'Caderno', tipoProdutoBusca: '' },
      { preditor: async () => { chamadas++; return []; } },
    );
    expect(chamadas).toBe(1);
  });

  it('(r) dedup: mesmo category_id nas duas buscas não duplica candidato', async () => {
    const r = await resolverCategoria(
      { nome: 'EUROROMA', tipoProdutoBusca: 'linha euroroma' },
      { preditor: async () => [fiosCat] },
    );
    expect(r.categoriaId).toBe('MLB270273');
    expect(r.origem).toBe('preditor');
  });

  it('(s) gênero do input chega ao desempate LLM', async () => {
    let generoRecebido: string | null | undefined;
    await resolverCategoria({ nome: 'Short', genero: 'masculino' }, deps(furadeira, async (i) => { generoRecebido = i.genero; return undefined; }));
    expect(generoRecebido).toBe('masculino');
  });
});

describe('escolherEntreCandidatos (candidatos já buscados — fallback por catálogo)', () => {
  it('sem LLM → 1º específico, origem preditor', async () => {
    const r = await escolherEntreCandidatos({ nome: 'X' }, furadeira);
    expect(r).toMatchObject({ categoriaId: 'MLB189007', origem: 'preditor' });
  });
  it('LLM escolhe outro → ia', async () => {
    const r = await escolherEntreCandidatos({ nome: 'X' }, furadeira, async () => 'MLB430376');
    expect(r).toMatchObject({ categoriaId: 'MLB430376', origem: 'ia' });
  });
  it('abstenção sem genérico → manual (categoriaId null)', async () => {
    const r = await escolherEntreCandidatos({ nome: 'X' }, furadeira, async () => null);
    expect(r).toMatchObject({ categoriaId: null, origem: 'manual' });
  });
  it('lista vazia → manual', async () => {
    expect((await escolherEntreCandidatos({ nome: 'X' }, [])).origem).toBe('manual');
  });
});

// Bug 2026-10-18 (PAI 00000064, conjunto infantil UV): domain_discovery real devolveu
// [BABY_SWIMWEAR, CLOTHING_LOTS, SWIMWEAR] e o topo ficou — mas a publicação da grade recusa
// BABY_SWIMWEAR (garantirChart: domínio não confirmado). Família em grade só aceita candidato
// cujo domínio a publicação da grade aceita (ADR-0182 D8.1); não é veto por "mesmo domínio".
describe('escolherEntreCandidatos — família em grade', () => {
  const praia: CategoriaCandidata[] = [
    { domainId: 'MLB-BABY_SWIMWEAR', domainName: 'Moda praia para bebês', categoriaId: 'MLB39961', categoriaNome: 'Moda Praia' },
    { domainId: 'MLB-CLOTHING_LOTS', domainName: 'Lotes de roupas', categoriaId: 'MLB271219', categoriaNome: 'Kits de Conjuntos de Roupa' },
    { domainId: 'MLB-SWIMWEAR', domainName: 'Moda praia', categoriaId: 'MLB430391', categoriaNome: 'Moda Praia' },
  ];
  const input = { nome: 'Conjunto Infantil Proteção Solar UV Sereia', genero: 'meninas', grade: 'infantil' as const };

  it('o desempate só vê os domínios que a grade publica', async () => {
    let vistos: string[] = [];
    const r = await escolherEntreCandidatos(input, praia, async (_i, c) => { vistos = c.map((x) => x.categoriaId); return 'MLB430391'; });
    expect(vistos).toEqual(['MLB271219', 'MLB430391']);
    expect(r).toMatchObject({ categoriaId: 'MLB430391', origem: 'ia' });
  });
  it('LLM devolve o domínio recusado → não aceita, cai no topo compatível', async () => {
    const r = await escolherEntreCandidatos(input, praia, async () => 'MLB39961');
    expect(r.categoriaId).toBe('MLB271219');
  });
  it('nenhum candidato compatível → manual (operador escolhe), nunca o que a publicação recusa', async () => {
    const r = await escolherEntreCandidatos(input, [praia[0]], async () => undefined);
    expect(r).toMatchObject({ categoriaId: null, origem: 'manual' });
  });
  it('domínio desconhecido (vazio) não é descartado — a publicação confere pelo id', async () => {
    const semDominio = { ...praia[2], domainId: '' };
    const r = await escolherEntreCandidatos(input, [praia[0], semDominio]);
    expect(r.categoriaId).toBe('MLB430391');
  });
  it('sem grade: comportamento intocado (topo BABY_SWIMWEAR)', async () => {
    const r = await escolherEntreCandidatos({ nome: input.nome }, praia);
    expect(r.categoriaId).toBe('MLB39961');
  });

  // Bug 2026-10-18 (PAI 00000069, camisa masculina Zaven): domain_discovery real devolveu só
  // T_SHIRTS/SHIRTS, fora da lista da grade → "Categoria indefinida". Spike 051 §7 (emenda
  // 2026-10-18): os dois exigem as mesmas colunas de SPORT_T_SHIRTS.
  it('camisa em grade Letras: T_SHIRTS e SHIRTS são publicáveis', async () => {
    const camisa: CategoriaCandidata[] = [
      { domainId: 'MLB-T_SHIRTS', domainName: 'Camisetas', categoriaId: 'MLB31447', categoriaNome: 'Camisetas e Regatas' },
      { domainId: 'MLB-SHIRTS', domainName: 'Camisas', categoriaId: 'MLB107292', categoriaNome: 'Camisas' },
      { domainId: 'MLB-FOOTBALL_SHIRTS', domainName: 'Camisas de futebol', categoriaId: 'MLB183804', categoriaNome: 'Camisas de Futebol' },
    ];
    let vistos: string[] = [];
    const r = await escolherEntreCandidatos(
      { nome: 'Camisa Masculina Algodão Egípcio 90% 10% Elastano', genero: 'masculino', grade: 'letras' },
      camisa,
      async (_i, c) => { vistos = c.map((x) => x.categoriaId); return undefined; },
    );
    expect(vistos).toEqual(['MLB31447', 'MLB107292']);
    expect(r).toMatchObject({ categoriaId: 'MLB31447', origem: 'preditor' });
  });
});
