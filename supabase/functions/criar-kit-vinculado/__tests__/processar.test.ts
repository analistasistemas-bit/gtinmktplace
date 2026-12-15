// ADR-0151: cria kit(s) vinculado(s) a partir de uma família-base. Vitest (não Deno test) —
// é o runner que o CI e o vitest.config.ts realmente executam.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  criarKitsVinculados, montarFamiliaKit, mensagemFaltantes, parseKit, corpoSucesso,
  type CriarKitDeps, type CriarKitInput, type KitSolicitado,
} from '../processar.ts';
import { aplicarKitNosAtributos } from '../../_shared/categoria/atributos.ts';
import { MSG_FULL_OPERADOR } from '../../_shared/ml/full.ts';

// ATENÇÃO ao shape: `AtributoSchema` usa `valores: {id, nome}[]` (schema.ts:16), NÃO
// `values: {id, name}[]` — `parseAtributosSchema` já traduz o JSON da API do ML. Escrever
// o fixture com `values`/`name` faria o teste passar contra um código igualmente errado.
const SCHEMA_COM_KIT = [
  {
    id: 'SALE_FORMAT', nome: 'Formato de venda', valueType: 'list',
    valores: [{ id: 'V-UN', nome: 'Unidade' }, { id: 'V-KIT', nome: 'Kit' }],
  },
  { id: 'UNITS_PER_PACK', nome: 'Unidades por kit', valueType: 'number', valores: [] },
];
const SCHEMA_SEM_KIT = [{ id: 'BRAND', nome: 'Marca', valueType: 'string', valores: [] }];

// Schemas de categoria de override usados nos testes de categoriaOverride. **Atenção de forma**
// (achado da revisão do Fable + verificação própria): `AtributoSchema` real
// (`_shared/categoria/schema.ts:10-19`) tem `required`, `conditionalRequired`, `allowedUnits`,
// `tags` além de `id`/`nome`/`valueType`/`valores` — os `SCHEMA_COM_KIT`/`SCHEMA_SEM_KIT` acima
// NÃO têm esses campos porque só eram usados direto com `aplicarKitNosAtributos`, que não olha
// `tags`/`required`. Os schemas abaixo declaram TODOS os campos, em todo item — não reaproveitar
// SCHEMA_SEM_KIT/SCHEMA_COM_KIT (que ficam intocados) em nenhum teste novo, porque são usados
// também por `resolverAtributosGenericos` → `atributosFaltantesGenerico`, que acessa
// `a.tags.some(...)` (TypeError sem os campos completos, engolido pelo try/catch e mascarando
// o teste).
const CAMPOS_SCHEMA_PADRAO = { required: false, conditionalRequired: false, allowedUnits: [], tags: [] };

const SCHEMA_OVERRIDE_COM_KIT = [
  {
    ...CAMPOS_SCHEMA_PADRAO, id: 'SALE_FORMAT', nome: 'Formato de venda', valueType: 'list',
    valores: [{ id: 'V-UN', nome: 'Unidade' }, { id: 'V-KIT', nome: 'Kit' }],
  },
  { ...CAMPOS_SCHEMA_PADRAO, id: 'UNITS_PER_PACK', nome: 'Unidades por kit', valueType: 'number', valores: [] },
  { ...CAMPOS_SCHEMA_PADRAO, id: 'BRAND', nome: 'Marca', valueType: 'string', valores: [] },
];
// Mesmo schema, mas também declara NET_WEIGHT — usado no teste de herança/escala do atributo.
const SCHEMA_OVERRIDE_COM_KIT_E_NET_WEIGHT = [
  ...SCHEMA_OVERRIDE_COM_KIT,
  { ...CAMPOS_SCHEMA_PADRAO, id: 'NET_WEIGHT', nome: 'Peso líquido', valueType: 'number_unit', valores: [] },
];
// Categoria genérica sem "Kit" no schema — usada só nos testes novos (não reaproveita
// SCHEMA_SEM_KIT do topo do arquivo, que os testes pré-existentes de aplicarKitNosAtributos usam).
const SCHEMA_OVERRIDE_SEM_KIT = [
  { ...CAMPOS_SCHEMA_PADRAO, id: 'BRAND', nome: 'Marca', valueType: 'string', valores: [] },
];
// Categoria genérica com "Kit" MAIS um atributo obrigatório que a resolução por IA (mockada pra
// devolver {} nos testes) nunca preenche — dispara o gate de atributos_faltantes.
const SCHEMA_OVERRIDE_COM_KIT_E_OBRIGATORIO_NAO_RESOLVIDO = [
  ...SCHEMA_OVERRIDE_COM_KIT,
  {
    ...CAMPOS_SCHEMA_PADRAO, id: 'MODEL_OBRIGATORIO', nome: 'Modelo obrigatório', valueType: 'list',
    required: true, valores: [{ id: 'V1', nome: 'Opção 1' }],
  },
];
// SALE_FORMAT marcado como `required` na categoria nova (achado da revisão final: uma categoria
// como "Leite Infantil" plausivelmente amarra SALE_FORMAT a UNITS_PER_PACK como
// conditionalRequired/required). Isto NUNCA deveria bloquear a criação do kit — o gate de
// faltantes roda ANTES de aplicarKitNosAtributos forçar SALE_FORMAT="Kit" um passo depois.
const SCHEMA_OVERRIDE_SALE_FORMAT_OBRIGATORIO = [
  {
    ...CAMPOS_SCHEMA_PADRAO, id: 'SALE_FORMAT', nome: 'Formato de venda', valueType: 'list',
    required: true, valores: [{ id: 'V-UN', nome: 'Unidade' }, { id: 'V-KIT', nome: 'Kit' }],
  },
  { ...CAMPOS_SCHEMA_PADRAO, id: 'UNITS_PER_PACK', nome: 'Unidades por kit', valueType: 'number', valores: [] },
  { ...CAMPOS_SCHEMA_PADRAO, id: 'BRAND', nome: 'Marca', valueType: 'string', valores: [] },
];

describe('aplicarKitNosAtributos', () => {
  it('sobrescreve SALE_FORMAT e UNITS_PER_PACK pelo N', () => {
    const r = aplicarKitNosAtributos(
      SCHEMA_COM_KIT as never,
      [{ id: 'SALE_FORMAT', value_id: 'V-UN' }, { id: 'BRAND', value_name: 'ACME' }],
      3,
    );
    expect(r.find((a) => a.id === 'SALE_FORMAT')?.value_id).toEqual('V-KIT');
    expect(r.find((a) => a.id === 'UNITS_PER_PACK')?.value_name).toEqual('3');
    expect(r.find((a) => a.id === 'BRAND')?.value_name).toEqual('ACME');
  });

  it('falha LOUD quando a categoria não expõe SALE_FORMAT=Kit', () => {
    let status: number | undefined;
    try {
      aplicarKitNosAtributos([{ id: 'BRAND' }] as never, [], 3);
    } catch (e) {
      status = (e as Error & { status?: number }).status;
    }
    expect(status).toEqual(400);
  });

  // Bug real (MLB7585283770, achado por Diego 2026-09-08): NET_WEIGHT ("Peso líquido" na
  // ficha "Formato de venda" do ML) é herdado sem multiplicar pelo N — kit de 2 unidades de
  // um produto de 700g publicava com "Peso líquido: 700 g" em vez de 1400 g, igual a um único
  // sachê. `SELLER_PACKAGE_WEIGHT` (frete) já dobrava certo; NET_WEIGHT ficava para trás porque
  // é um atributo de categoria diferente, que `aplicarKitNosAtributos` não tocava.
  it('multiplica NET_WEIGHT pelo N quando presente e o peso-base é passado (bug MLB7585283770)', () => {
    const r = aplicarKitNosAtributos(
      SCHEMA_COM_KIT as never,
      [{ id: 'SALE_FORMAT', value_id: 'V-UN' }, { id: 'NET_WEIGHT', value_name: '700 g' }],
      2,
      700,
    );
    expect(r.find((a) => a.id === 'NET_WEIGHT')?.value_name).toEqual('1400 g');
  });

  it('não inventa NET_WEIGHT quando a base não tinha o atributo', () => {
    const r = aplicarKitNosAtributos(
      SCHEMA_COM_KIT as never,
      [{ id: 'SALE_FORMAT', value_id: 'V-UN' }],
      2,
      700,
    );
    expect(r.find((a) => a.id === 'NET_WEIGHT')).toBeUndefined();
  });

  it('sem pesoBaseGramas, deixa NET_WEIGHT como veio da base (compat com chamadas antigas)', () => {
    const r = aplicarKitNosAtributos(
      SCHEMA_COM_KIT as never,
      [{ id: 'SALE_FORMAT', value_id: 'V-UN' }, { id: 'NET_WEIGHT', value_name: '700 g' }],
      2,
    );
    expect(r.find((a) => a.id === 'NET_WEIGHT')?.value_name).toEqual('700 g');
  });
});

// ── Colunas reais de `familias`/`variacoes`, lidas do snapshot de schema versionado
// (`src/lib/database.types.ts`). Ler o schema em vez de escrever a lista à mão é o ponto do
// teste de paridade abaixo: uma lista fixa envelhece junto com o builder que ela deveria vigiar
// (ADR-0129, correção 2026-08-21).
function parseColunas(types: string, tabela: string): { nome: string; nullable: boolean }[] {
  const re = new RegExp(`\\n      ${tabela}: \\{\\n        Row: \\{\\n([\\s\\S]*?)\\n        \\}\\n`);
  const bloco = re.exec(types);
  if (!bloco) throw new Error(`bloco Row de \`${tabela}\` não encontrado em database.types.ts`);
  const linhas = bloco[1].split('\n');
  const colunas: { nome: string; nullable: boolean }[] = [];
  let i = 0;
  while (i < linhas.length) {
    const m = /^ {10}([a-z0-9_]+)\??: ?(.*)$/.exec(linhas[i]);
    if (!m) { i++; continue; }
    const [, nome, resto] = m;
    let tipoTexto = resto;
    let j = i + 1;
    // Tipo em união multi-linha (ex.: `estrategia_preco:\n  | Enum\n  | null`): a linha da
    // propriedade fica vazia e as linhas seguintes (12 espaços + "|") carregam o tipo.
    if (resto.trim() === '') {
      const partes: string[] = [];
      while (j < linhas.length && /^ {12}\|/.test(linhas[j])) { partes.push(linhas[j].trim()); j++; }
      tipoTexto = partes.join(' ');
    }
    colunas.push({ nome, nullable: /\bnull\b/.test(tipoTexto) });
    i = j;
  }
  // Guard anti-"tabela de diagnóstico com 0 linhas": se o gerador mudar de formatação, o parse
  // devolveria poucas colunas e o teste passaria vazio, sem vigiar nada.
  if (colunas.length < 5) throw new Error(`parse de database.types.ts devolveu só ${colunas.length} colunas para ${tabela}`);
  return colunas;
}
function todasColunas(types: string, tabela: string): string[] {
  return parseColunas(types, tabela).map((c) => c.nome);
}
function extrairColunasNotNull(types: string, tabela: string): string[] {
  return parseColunas(types, tabela).filter((c) => !c.nullable).map((c) => c.nome);
}

const TYPES_RAW = readFileSync(resolve(process.cwd(), 'src/lib/database.types.ts'), 'utf8');
const COLS_FAMILIAS = todasColunas(TYPES_RAW, 'familias');
const COLS_VARIACOES = todasColunas(TYPES_RAW, 'variacoes');

/** Linha "cheia" com TODAS as colunas reais (como um `select('*')` real devolveria). */
function linhaFamiliaCheia(overrides: Record<string, unknown>): Record<string, unknown> {
  return { ...Object.fromEntries(COLS_FAMILIAS.map((c) => [c, `valor-${c}`])), ...overrides };
}
function linhaVariacaoCheia(overrides: Record<string, unknown>): Record<string, unknown> {
  return { ...Object.fromEntries(COLS_VARIACOES.map((c) => [c, `valor-${c}`])), ...overrides };
}

function kitPadrao(n: number): KitSolicitado {
  return {
    multiplicador: n,
    chaveCadastro: `uuid-k${n}`,
    titulo: `Kit com ${n} unidades`,
    descricao: 'Descrição do kit',
    preco: 99.9,
    gtin: null,
    imagemPath: 'user-1/kit.jpg',
    alturaCm: 10,
    larguraCm: 10,
    comprimentoCm: 10,
    atacado: null,
  };
}

const BASE_ID = 'f-base';

// ── Fake admin minimalista, feito para a sequência EXATA de queries de criarKitsVinculados
// (dispatch por tabela + shape dos filtros, não um query-builder genérico). ──────────────────
function chain(table: string, state: {
  baseFamilia: Record<string, unknown>;
  baseVariacoes: Record<string, unknown>[];
  existentesFamilias: Record<string, unknown>[];
  existentesVariacoes: Record<string, unknown>[];
  liveKits: { id: string; codigo_pai: string; kit_multiplicador: number }[];
  inserts: { familias: Record<string, unknown>[]; variacoes: Record<string, unknown>[] };
  participantes?: string[];
  lidasKit?: string[];
  perfis?: string[] | 'erro';
}) {
  type Filtro = { op: 'eq' | 'in' | 'not' | 'is'; val: unknown };
  const rec: { op?: string; filters: Record<string, Filtro>; payload?: unknown } = { filters: {} };
  const api: Record<string, unknown> = {
    select: () => { rec.op = rec.op ?? 'select'; return api; },
    eq: (col: string, val: unknown) => { rec.filters[col] = { op: 'eq', val }; return api; },
    in: (col: string, vals: unknown[]) => { rec.filters[col] = { op: 'in', val: vals }; return api; },
    not: (col: string) => { rec.filters[col] = { op: 'not', val: null }; return api; },
    order: () => api,
    limit: () => api,
    insert: (payload: unknown) => { rec.op = 'insert'; rec.payload = payload; return api; },
    update: (payload: unknown) => { rec.op = 'update'; rec.payload = payload; return api; },
    delete: () => { rec.op = 'delete'; return api; },
    single: async () => resolve(),
    maybeSingle: async () => resolve(),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(resolve()).then(res, rej),
  };
  function resolve(): { data: unknown; error: null } {
    const f = rec.filters;
    if (table === 'familias') {
      if (rec.op === 'insert') {
        const id = `fam-new-${state.inserts.familias.length + 1}`;
        state.inserts.familias.push(rec.payload as Record<string, unknown>);
        return { data: { id }, error: null };
      }
      if (rec.op === 'update' || rec.op === 'delete') return { data: null, error: null };
      if ('chave_cadastro' in f) {
        const chaves = f.chave_cadastro.val as string[];
        return { data: state.existentesFamilias.filter((x) => chaves.includes(x.chave_cadastro as string)), error: null };
      }
      if ('id' in f) {
        return { data: f.id.val === state.baseFamilia.id ? state.baseFamilia : null, error: null };
      }
      if ('kit_base_codigo_pai' in f) {
        return { data: state.liveKits, error: null };
      }
      if ('codigo_pai' in f) return { data: [], error: null }; // codigosJaUsados
      return { data: null, error: null };
    }
    if (table === 'variacoes') {
      if (rec.op === 'insert') {
        state.inserts.variacoes.push(rec.payload as Record<string, unknown>);
        return { data: null, error: null };
      }
      if (rec.op === 'delete') return { data: null, error: null };
      if ('familia_id' in f && f.familia_id.op === 'in') {
        const ids = f.familia_id.val as string[];
        return { data: state.existentesVariacoes.filter((v) => ids.includes(v.familia_id as string)), error: null };
      }
      if ('familia_id' in f && f.familia_id.op === 'eq') {
        return { data: f.familia_id.val === state.baseFamilia.id ? state.baseVariacoes : [], error: null };
      }
      if ('codigo' in f) return { data: [], error: null }; // codigosJaUsados
      return { data: [], error: null };
    }
    if (table === 'profiles') {
      if (state.perfis === 'erro') return { data: null, error: { message: 'profiles fora do ar' } } as never;
      return { data: (state.perfis ?? []).filter(() => f.org_id?.val === 'org-1').map((id) => ({ id })), error: null };
    }
    if (table === 'lotes') {
      if (rec.op === 'insert') { state.inserts.lotes.push(rec.payload as Record<string, unknown>); return { data: { id: 'lote-1' }, error: null }; }
      return { data: null, error: null };
    }
    return { data: null, error: null };
  }
  return api;
}

function depsFake(opts: {
  custo?: number | null;
  peso_gramas?: number | null;
  mlItemId?: string | null;
  qtdVariacoes?: number;
  chavesJaUsadas?: string[];
  categoriaSemKit?: boolean;
  statusPorChave?: Record<string, string>;
  schemaPorCategoria?: Record<string, unknown>;
  llm?: (input: unknown, alvos: unknown) => Promise<Record<string, string>>;
  marcaBase?: string | null;
  atributosMlBase?: { id: string; value_id?: string; value_name?: string }[];
  faltantesBase?: string[];
  // ncm_consultar (ADR-0187): default vigente.
  ncm?: 'vigente' | 'vencido' | 'inexistente' | 'erro';
  // ADR-0200: módulo kit_variacao embutido na leitura da base e SKUs em composição.
  kitModulo?: boolean;
  participantes?: string[];
  // ADR-0205 Task 5: perfis da org (dono do prefixo do storage) e a capa herdada da base.
  perfis?: string[] | 'erro';
  capaBase?: string | null;
  imagemVariacaoBase?: string | null;
  userId?: string;
  baseFull?: boolean | 'erro'; // ADR-0223
} = {}) {
  const {
    custo = 10, peso_gramas: pesoGramas = 100, mlItemId = null,
    qtdVariacoes = 1, chavesJaUsadas = [], categoriaSemKit = false,
    statusPorChave = {}, schemaPorCategoria = {},
    llm = async () => ({}),
    marcaBase = null,
    atributosMlBase = [{ id: 'SALE_FORMAT', value_id: 'V-UN' }, { id: 'NET_WEIGHT', value_name: '700 g' }],
  } = opts;

  const baseFamilia = linhaFamiliaCheia({
    id: BASE_ID, org_id: 'org-1', user_id: 'user-1', codigo_pai: '00000010',
    categoria_ml_id: 'MLB123',
    atributos_ml: atributosMlBase,
    kit_base_codigo_pai: null, kit_multiplicador: null, ml_item_id: mlItemId, marca: marcaBase,
    ...(opts.faltantesBase ? { atributos_faltantes: opts.faltantesBase } : {}),
    organizations: { modulos_habilitados: opts.kitModulo ? ['estoque', 'kit_variacao'] : ['estoque'] },
    ...('capaBase' in opts ? { capa_storage_path: opts.capaBase } : {}),
  });
  const baseVariacoes = Array.from({ length: qtdVariacoes }, (_, i) => linhaVariacaoCheia({
    id: `bv${i}`, familia_id: BASE_ID, org_id: 'org-1', user_id: 'user-1',
    codigo: `0000000${i + 1}`, custo, peso_gramas: pesoGramas,
    ...('imagemVariacaoBase' in opts ? { imagem_path: opts.imagemVariacaoBase } : {}),
  }));
  const existentesFamilias = chavesJaUsadas.map((chave) => {
    const n = Number(chave.replace('uuid-k', ''));
    return {
      id: `fam-exist-${n}`, codigo_pai: `9000000${n}`, kit_multiplicador: n, chave_cadastro: chave,
      // Default 'pronto': a família de kit idempotente que ainda não terminou de publicar
      // (mesmo default do reenvio parcial no ADR-0129/adicionar-variacoes-familia).
      status: statusPorChave[chave] ?? 'pronto',
    };
  });
  const existentesVariacoes = existentesFamilias.map((f) => ({
    familia_id: f.id, codigo: `8000000${f.kit_multiplicador}`,
  }));

  const inserts = { familias: [] as Record<string, unknown>[], variacoes: [] as Record<string, unknown>[], lotes: [] as Record<string, unknown>[] };
  const enfileirados = { processFamilia: 0, publicarFamilias: 0, publicarFamiliasIds: [] as string[][] };
  const state = {
    baseFamilia, baseVariacoes, existentesFamilias, existentesVariacoes,
    liveKits: [] as { id: string; codigo_pai: string; kit_multiplicador: number }[],
    inserts,
    participantes: opts.participantes ?? [],
    lidasKit: [] as string[],
    perfis: opts.perfis ?? ['user-1'],
  };
  let proximoCodigo = 20;

  const admin = {
    from: (table: string) => chain(table, state),
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'proximo_codigo_produto') {
        const qtd = args.p_qtd as number;
        const ultimo = proximoCodigo;
        proximoCodigo += qtd;
        return { data: ultimo, error: null };
      }
      if (name === 'proximo_numero_lote') return { data: 1, error: null };
      // ADR-0200: participantes de kit com variação (RPC agregada) — e quem leu.
      if (name === 'kit_skus_participantes') {
        state.lidasKit?.push(name);
        return { data: (state.participantes ?? []).filter((c) => (args.p_codigos as string[]).includes(c)), error: null };
      }
      if (name === 'ncm_consultar') {
        const modo = opts.ncm ?? 'vigente';
        if (modo === 'erro') return { data: null, error: { message: 'rpc fora do ar' } };
        if (modo === 'inexistente') return { data: [], error: null };
        return { data: (args.p_codigos as string[]).map((codigo) => ({ codigo, vigente: modo === 'vigente' })), error: null };
      }
      return { data: null, error: null };
    }),
  };

  const deps: CriarKitDeps = {
    admin: admin as never,
    orgId: 'org-1',
    userId: opts.userId ?? 'user-1',
    resolverToken: async () => 'fake-token',
    lerSchema: async (_token: string, categoriaId: string) =>
      (schemaPorCategoria[categoriaId]
        ?? (categoriaSemKit ? SCHEMA_SEM_KIT : SCHEMA_COM_KIT)) as never,
    encadearPublicacao: async (ids: string[]) => {
      enfileirados.publicarFamilias++;
      enfileirados.publicarFamiliasIds.push(ids);
      return true;
    },
    llm: llm as never,
    baseTemFull: async () => opts.baseFull ?? false,
  };

  return { deps, inserts, enfileirados, admin, state };
}

describe('criarKitsVinculados', () => {
  // Emenda 2 ADR-0071 (revisão Codex): base "Kit sem quantidade" tem o faltante; o kit tem N.
  it('kit não herda "quantidade faltando" da base (o N preenche)', async () => {
    const { deps, inserts } = depsFake({
      atributosMlBase: [{ id: 'SALE_FORMAT', value_id: 'V-KIT' }],
      faltantesBase: ['Unidades por kit', 'Outro obrigatório'],
    });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r.ok).toEqual(true);
    expect(inserts.familias[0].atributos_faltantes).toEqual(['Outro obrigatório']);
  });

  it('kit deriva custo e peso multiplicados por N', async () => {
    const { deps, inserts } = depsFake({ custo: 12.5, peso_gramas: 200 });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base',
      kits: [kitPadrao(3)],
    });
    expect(r.ok).toEqual(true);
    const variacao = inserts.variacoes[0];
    expect(variacao.custo).toEqual(37.5);
    expect(variacao.peso_gramas).toEqual(600);
    expect(variacao.estoque).toEqual(0);
    expect(variacao.gtin).toEqual(null);
    // Leva o operador ao relatório (`/relatorio/:loteId`) pra acompanhar a publicação.
    expect(r.loteId).toEqual('lote-1');
  });

  // Bug MLB7585283770: capa e variação subiam o mesmo arquivo em uploads separados, o ML
  // devolvia dois picture_id distintos pro mesmo arquivo e a galeria saía com a foto duplicada.
  // A variação do kit NUNCA recebe imagem própria — `ordenarFotosVariacao` (_shared/ml/
  // publicar.ts) resolve `lider = capa ?? propria`, então a variação herda a capa sem duplicar.
  it('variação do kit nasce SEM imagem própria (evita foto duplicada, bug MLB7585283770)', async () => {
    const { deps, inserts } = depsFake({ custo: 10, peso_gramas: 100 });
    await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(inserts.variacoes[0].imagem_path).toEqual(null);
    // A família (capa do anúncio) É a que recebe a imagem escolhida no diálogo.
    expect(inserts.familias[0].capa_storage_path).toEqual('user-1/kit.jpg');
  });

  it('kit nasce vinculado à base e pronto, sem passar por process-familia', async () => {
    const { deps, inserts, enfileirados } = depsFake({ custo: 10, peso_gramas: 100 });
    await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    const familia = inserts.familias[0];
    expect(familia.kit_base_codigo_pai).toEqual('00000010');
    expect(familia.kit_multiplicador).toEqual(2);
    expect(familia.status).toEqual('pronto');
    expect(familia.operacao).toEqual('CREATE');
    expect(familia.chave_cadastro).toEqual('uuid-k2');
    // Decisão 3: nada de process-familia.
    expect(enfileirados.processFamilia).toEqual(0);
  });

  it('base já publicada encadeia publicar-familias na hora', async () => {
    const { deps, enfileirados } = depsFake({ custo: 10, peso_gramas: 100, mlItemId: 'MLB1' });
    await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(enfileirados.publicarFamilias).toEqual(1);
  });

  it('base ainda não publicada NÃO encadeia — quem publica é o worker do CREATE da base', async () => {
    const { deps, enfileirados } = depsFake({ custo: 10, peso_gramas: 100, mlItemId: null });
    await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(enfileirados.publicarFamilias).toEqual(0);
  });

  // ADR-0200: peça de kit com variação não pode ganhar outra oferta fora da transferência.
  it('base em kit com variação é recusada antes de lote, família ou código', async () => {
    const { deps, inserts, admin } = depsFake({ kitModulo: true, participantes: ['00000001'] });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r).toMatchObject({ ok: false, motivo: 'base_em_kit_variacao' });
    expect(inserts.lotes).toEqual([]);
    expect(inserts.familias).toEqual([]);
    expect(admin.rpc).not.toHaveBeenCalledWith('proximo_codigo_produto', expect.anything());
  });

  // Fix 1 da Task 7: reenvio da chave antiga (kit em `erro`) também recusa — a retomada não pode furar o guard.
  it('reenvio de chave existente com base em kit com variação: recusa sem re-encadear', async () => {
    const { deps, enfileirados } = depsFake({
      kitModulo: true, participantes: ['00000001'], mlItemId: 'MLB1',
      chavesJaUsadas: ['uuid-k2'], statusPorChave: { 'uuid-k2': 'erro' },
    });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r).toMatchObject({ ok: false, motivo: 'base_em_kit_variacao' });
    expect(enfileirados.publicarFamilias).toEqual(0);
  });

  it('kit com módulo e base fora de kit segue; família do kit não leva o embed do módulo', async () => {
    const { deps, inserts, state } = depsFake({ kitModulo: true, participantes: ['99999999'] });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r.ok).toEqual(true);
    expect(state.lidasKit).toEqual(['kit_skus_participantes']);
    expect(inserts.familias[0]).not.toHaveProperty('organizations');
  });

  it('org sem o módulo: nenhuma leitura de tabela de kit', async () => {
    const { deps, state } = depsFake({ participantes: ['00000001'] });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r.ok).toEqual(true);
    expect(state.lidasKit).toEqual([]);
  });

  // ADR-0223
  it('criar kit vinculado sobre base Full: recusa', async () => {
    const { deps, inserts, admin } = depsFake({ baseFull: true });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r).toMatchObject({ ok: false, motivo: 'base_full', mensagem: MSG_FULL_OPERADOR });
    expect(inserts.lotes).toEqual([]);
    expect(inserts.familias).toEqual([]);
    expect(admin.rpc).not.toHaveBeenCalledWith('proximo_codigo_produto', expect.anything());
  });

  it('criar kit vinculado: leitura do Full falha → recusa retentável (503), nada criado', async () => {
    const { deps, inserts } = depsFake({ baseFull: 'erro' });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r).toMatchObject({ ok: false, motivo: 'base_full_indisponivel' });
    expect(inserts.familias).toEqual([]);
  });

  it('base com mais de uma variação é recusada (escopo v1)', async () => {
    const { deps } = depsFake({ custo: 10, peso_gramas: 100, qtdVariacoes: 2 });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('base_multivariacao');
  });

  // ADR-0187: a base clonada precisa ter NCM existente e vigente na tabela oficial.
  it('base com NCM inexistente → ncm_invalido, sem lote, sem família, sem reservar códigos', async () => {
    const { deps, inserts, admin } = depsFake({ ncm: 'inexistente' });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('ncm_invalido');
    expect(r.mensagem).toEqual('NCM valor-ncm não existe na tabela oficial — corrija no botão Fiscal antes.');
    expect(inserts.lotes).toEqual([]);
    expect(inserts.familias).toEqual([]);
    expect(inserts.variacoes).toEqual([]);
    expect(admin.rpc).not.toHaveBeenCalledWith('proximo_codigo_produto', expect.anything());
  });

  it('base com NCM vencido → ncm_invalido "não está mais vigente"', async () => {
    const { deps, inserts } = depsFake({ ncm: 'vencido' });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r.motivo).toEqual('ncm_invalido');
    expect(r.mensagem).toContain('não está mais vigente');
    expect(inserts.lotes).toEqual([]);
  });

  it('erro lendo a tabela de NCM → falha_leitura (fail-closed), sem lote', async () => {
    const { deps, inserts } = depsFake({ ncm: 'erro' });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('falha_leitura');
    expect(inserts.lotes).toEqual([]);
    expect(inserts.familias).toEqual([]);
  });

  it('reenvio TOTAL (kits já existem) com NCM hoje inválido continua devolvendo o resultado normal', async () => {
    const { deps, inserts } = depsFake({ ncm: 'inexistente', chavesJaUsadas: ['uuid-k2'] });
    const r = await criarKitsVinculados(deps, { familiaBaseId: 'f-base', kits: [kitPadrao(2)] });
    expect(r.ok).toEqual(true);
    expect(inserts.lotes).toEqual([]);
  });

  it('base sem custo é recusada LOUD (custo alimenta markup, ADR-0055)', async () => {
    const { deps } = depsFake({ custo: null, peso_gramas: 100 });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('base_sem_custo');
  });

  it('base sem peso é recusada LOUD (peso alimenta frete, ADR-0018)', async () => {
    const { deps } = depsFake({ custo: 10, peso_gramas: null });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('base_sem_peso');
  });

  it('categoria sem suporte a Kit falha LOUD', async () => {
    const { deps } = depsFake({ custo: 10, peso_gramas: 100, categoriaSemKit: true });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('categoria_sem_kit');
    expect(r.mensagem).toMatch(/Kit/);
  });

  it('DOIS tamanhos num clique criam duas famílias com chaves distintas', async () => {
    // Com uma `chave_cadastro` só para a submissão, o 2º insert colidiria no unique parcial
    // (23505) e o rollback cancelaria tudo — só kit único funcionaria.
    const { deps, inserts } = depsFake({ custo: 10, peso_gramas: 100 });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2), kitPadrao(3)],
    });
    expect(r.ok).toEqual(true);
    expect(inserts.familias.length).toEqual(2);
    const chaves = inserts.familias.map((f) => f.chave_cadastro);
    expect(new Set(chaves).size).toEqual(2);
    expect(inserts.familias.map((f) => f.kit_multiplicador).sort()).toEqual([2, 3]);
  });

  it('reenvio das mesmas chaves devolve os kits originais sem criar outros', async () => {
    const { deps, inserts } = depsFake({
      custo: 10, peso_gramas: 100, chavesJaUsadas: ['uuid-k2', 'uuid-k3'],
    });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2), kitPadrao(3)],
    });
    expect(r.ok).toEqual(true);
    expect(inserts.familias.length).toEqual(0);
    expect(r.kits?.length).toEqual(2);
    // Reenvio puro: nenhum lote novo nasce, então não há pra onde levar no relatório.
    expect(r.loteId).toBeUndefined();
  });

  it('reenvio PARCIAL (1 das 2 chaves já usada) não duplica a que já existe', async () => {
    const { deps, inserts } = depsFake({ custo: 10, peso_gramas: 100, chavesJaUsadas: ['uuid-k2'] });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2), kitPadrao(3)],
    });
    expect(r.ok).toEqual(true);
    expect(inserts.familias.length).toEqual(1);
    expect(inserts.familias[0].kit_multiplicador).toEqual(3);
  });

  // I2 (revisão Opus): reenvio de uma chave que já existe, mas ainda 'pronto' (nunca chegou a
  // publicar — sem isso o kit ficava preso pra sempre, já que o botão "Reenviar" só pega
  // família em 'erro'). Mesmo padrão de `adicionar-variacoes-familia/index.ts:84-105`.
  it('reenvio TOTAL com base publicada re-encadeia kit existente ainda em "pronto"', async () => {
    const { deps, inserts, enfileirados } = depsFake({
      custo: 10, peso_gramas: 100, mlItemId: 'MLB1', chavesJaUsadas: ['uuid-k2'],
    });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(r.ok).toEqual(true);
    expect(inserts.familias.length).toEqual(0); // nada novo criado
    expect(enfileirados.publicarFamilias).toEqual(1);
    expect(enfileirados.publicarFamiliasIds[0]).toEqual(['fam-exist-2']);
    expect(r.publicacaoOk).toEqual(true);
  });

  it('reenvio PARCIAL com base publicada encadeia o novo E o existente ainda pendente juntos', async () => {
    const { deps, inserts, enfileirados } = depsFake({
      custo: 10, peso_gramas: 100, mlItemId: 'MLB1', chavesJaUsadas: ['uuid-k2'],
    });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2), kitPadrao(3)],
    });
    expect(r.ok).toEqual(true);
    expect(inserts.familias.length).toEqual(1);
    const idNovo = inserts.familias[0] && r.kits?.find((k) => k.multiplicador === 3)?.familiaId;
    expect(enfileirados.publicarFamilias).toEqual(1);
    expect(enfileirados.publicarFamiliasIds[0]).toEqual(expect.arrayContaining(['fam-exist-2', idNovo]));
  });

  it('kit existente já "publicado"/"publicando" NÃO é re-encadeado (só pronto/erro)', async () => {
    const { deps, enfileirados } = depsFake({
      custo: 10, peso_gramas: 100, mlItemId: 'MLB1', chavesJaUsadas: ['uuid-k2'],
      statusPorChave: { 'uuid-k2': 'publicado' },
    });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(r.ok).toEqual(true);
    expect(enfileirados.publicarFamilias).toEqual(0);
  });

  it('publicacaoOk reflete falha do encadeamento (não fica escondida atrás de ok:true)', async () => {
    const { deps } = depsFake({ custo: 10, peso_gramas: 100, mlItemId: 'MLB1' });
    deps.encadearPublicacao = async () => false;
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    expect(r.ok).toEqual(true);
    expect(r.publicacaoOk).toEqual(false);
  });

  it('multiplicador fora de 2..6 é recusado', async () => {
    const { deps } = depsFake({ custo: 10, peso_gramas: 100 });
    for (const n of [1, 7, 0, -2]) {
      const r = await criarKitsVinculados(deps, {
        familiaBaseId: 'f-base', kits: [kitPadrao(n)],
      });
      expect(r.ok).toEqual(false);
      expect(r.motivo).toEqual('multiplicador_invalido');
    }
  });

  it('título acima de 60 caracteres é recusado', async () => {
    const { deps } = depsFake({ custo: 10, peso_gramas: 100 });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base',
      kits: [{ ...kitPadrao(2), titulo: 'x'.repeat(61) }],
    });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('titulo_longo');
  });

  it('multiplicador repetido na mesma submissão é recusado', async () => {
    const { deps } = depsFake({ custo: 10, peso_gramas: 100 });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2), { ...kitPadrao(2), chaveCadastro: 'uuid-outra' }],
    });
    expect(r.ok).toEqual(false);
    expect(r.motivo).toEqual('kit_duplicado');
  });

  // M-5: o kit nunca roda process-familia (D-3), então herdar a análise de mercado da base
  // deixaria o dado permanentemente rotulado como do kit — enganoso em Viabilidade/Pulse.
  it('kit nasce sem o contexto de análise de mercado/concorrência da base (M-5)', () => {
    const base = linhaFamiliaCheia({
      id: BASE_ID, codigo_pai: '00000010',
      analise_mercado: { menorPreco: 19.9 },
      concorrencia_categoria_id: 'MLB999',
      concorrencia_classe: 'competitivo',
      concorrencia_origem: 'sonar',
      concorrencia_preco_min: 19.9,
      concorrencia_vendedores: 5,
      estrategia_preco: 'competitivo',
      estrategia_motivo: 'menor preço do mercado',
      preco_reancorado_lider: true,
    });
    const resultado = montarFamiliaKit(base, kitPadrao(2), {
      loteId: 'lote-1', codigoPai: '00000020', atributos: [],
    });
    for (const col of [
      'analise_mercado', 'concorrencia_categoria_id', 'concorrencia_classe', 'concorrencia_origem',
      'concorrencia_preco_min', 'concorrencia_vendedores', 'estrategia_preco', 'estrategia_motivo',
      'preco_reancorado_lider',
    ]) {
      expect(col in resultado).toEqual(false);
    }
  });

  /**
   * ADR-0129 (correção 2026-08-21): o PostgREST une as chaves das linhas de um insert
   * multi-linha e grava NULL EXPLÍCITO nas que faltam, atropelando o DEFAULT da coluna.
   * A lista de colunas vem do snapshot de schema versionado, nunca escrita à mão — lista
   * fixa envelheceria junto com o builder que deveria vigiar.
   *
   * Aqui o insert é sempre uma linha por chamada (nunca um array misto), então o bug de
   * UNIÃO de chaves não se aplica — mas a garantia equivalente continua valendo: nenhuma
   * coluna NOT NULL pode ficar de fora do objeto montado (clone da base + overrides).
   */
  it('builders cobrem toda coluna NOT NULL sem default de familias e variacoes', async () => {
    // `id`/`criado_em`/`atualizado_em` são as únicas NOT NULL que este insert deixa de fora
    // DE PROPÓSITO — nascem do DEFAULT da coluna (gen_random_uuid()/now()), mesmo padrão de
    // cadastrar-produto e adicionar-variacoes-familia. Presentes = NULL explícito atropelando
    // o DEFAULT (o bug do ADR-0129); ausentes = DEFAULT intacto. É por isso que o insert é
    // sempre uma linha por chamada — omitir a chave inteira só é seguro fora de um union.
    const SEM_DEFAULT_NA_LINHA = new Set(['id', 'criado_em', 'atualizado_em']);
    // `familias.exibir_com_desconto` é o mesmo caso, só que só em `familias`: é NOT NULL mas
    // tem `default false`, então omitir no INSERT familia deixa o DEFAULT decidir (a feature
    // de desconto visual foi removida por completo, ADR-0162 — a coluna fica órfã no banco).
    // `variacoes.exibir_com_desconto` é nullable e também não entra mais no INSERT (nem
    // omitida do STRIP nem re-adicionada pelo builder), então não entra nesta exceção.
    // M-5: 4 das 9 colunas de análise de mercado removidas do STRIP_FAMILIA_KIT são NOT NULL
    // COM default (concorrencia_vendedores=0, concorrencia_origem='nenhuma',
    // concorrencia_classe='sem', preco_reancorado_lider=false — migrations
    // 20260601110042_add_concorrencia_familias.sql e 20260708144126_reancora_lider.sql).
    // Omitir é seguro (Postgres aplica o default); as outras 5 (analise_mercado,
    // concorrencia_categoria_id, concorrencia_preco_min, estrategia_preco, estrategia_motivo)
    // já são nullable e não entram aqui.
    const SEM_DEFAULT_NA_LINHA_FAMILIAS = new Set([
      ...SEM_DEFAULT_NA_LINHA, 'exibir_com_desconto',
      'concorrencia_vendedores', 'concorrencia_origem', 'concorrencia_classe', 'preco_reancorado_lider',
    ]);
    const colunasNotNull = (tabela: string, excecoes: Set<string>) =>
      extrairColunasNotNull(TYPES_RAW, tabela).filter((c) => !excecoes.has(c));
    const { deps, inserts } = depsFake({ custo: 10, peso_gramas: 100 });
    await criarKitsVinculados(deps, {
      familiaBaseId: 'f-base', kits: [kitPadrao(2)],
    });
    for (const col of colunasNotNull('familias', SEM_DEFAULT_NA_LINHA_FAMILIAS)) {
      expect(col in inserts.familias[0]).toEqual(true);
    }
    for (const col of colunasNotNull('variacoes', SEM_DEFAULT_NA_LINHA)) {
      expect(col in inserts.variacoes[0]).toEqual(true);
    }
    // Os três (+ exibir_com_desconto só em familias) ficam mesmo de fora — confirma que a
    // exclusão acima é intencional, não um esquecimento do builder.
    for (const col of SEM_DEFAULT_NA_LINHA) {
      expect(col in inserts.familias[0]).toEqual(false);
      expect(col in inserts.variacoes[0]).toEqual(false);
    }
    expect('exibir_com_desconto' in inserts.familias[0]).toEqual(false);
  });

  it('com categoriaOverride: resolve schema/atributos da categoria NOVA, não da base (categoria genérica)', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_COM_KIT },
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Categoria Override' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(true);
    expect(inserts.familias[0].categoria_ml_id).toBe('MLB-OVERRIDE');
    expect(inserts.familias[0].categoria_nome).toBe('Categoria Override');
    const atributos = inserts.familias[0].atributos_ml as { id: string; value_id?: string }[];
    expect(atributos.find((a) => a.id === 'SALE_FORMAT')?.value_id).toBe('V-KIT');
  });

  it('com categoriaOverride numa categoria curada (aviamento conhecido): usa montarAtributosML, não IA', async () => {
    const llmMock = vi.fn(async () => ({}));
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB270272': SCHEMA_OVERRIDE_COM_KIT },
      llm: llmMock,
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB270272', categoriaNome: 'Botões' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(true);
    expect(llmMock).not.toHaveBeenCalled();
    const atributos = inserts.familias[0].atributos_ml as { id: string }[];
    expect(atributos.some((a) => a.id === 'BRAND')).toBe(true);
  });

  // Bug 15/11 (kit 4 de 00000182, MLB455708): a base publicou em 12/10 sem PRODUCT_CONSERVATION;
  // o ML passou a exigir depois. O kit copiava a ficha da base e só descobria no publish assíncrono.
  const SCHEMA_COM_OBRIGATORIO_NOVO = [
    ...SCHEMA_OVERRIDE_COM_KIT,
    {
      ...CAMPOS_SCHEMA_PADRAO, id: 'PRODUCT_CONSERVATION', nome: 'Conservação do produto', valueType: 'list',
      required: true, valores: [{ id: 'V-AMB', nome: 'Temperatura ambiente' }, { id: 'V-REF', nome: 'Refrigerado' }],
    },
  ];

  it('sem categoriaOverride: obrigatório novo da categoria ausente na base → IA preenche só ele', async () => {
    const llm = vi.fn(async () => ({ PRODUCT_CONSERVATION: 'V-AMB' }));
    const { deps, inserts } = depsFake({ schemaPorCategoria: { 'MLB123': SCHEMA_COM_OBRIGATORIO_NOVO }, llm });
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] });
    expect(r.ok).toBe(true);
    const atributos = inserts.familias[0].atributos_ml as { id: string; value_id?: string; value_name?: string }[];
    expect(atributos.find((a) => a.id === 'PRODUCT_CONSERVATION')?.value_id).toBe('V-AMB');
    expect(atributos.find((a) => a.id === 'NET_WEIGHT')).toBeDefined(); // ficha da base intocada
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it('sem categoriaOverride: obrigatório preenchido pela IA sai dos faltantes herdados da base (revisão Codex)', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_COM_OBRIGATORIO_NOVO },
      llm: async () => ({ PRODUCT_CONSERVATION: 'V-AMB' }),
      faltantesBase: ['Conservação do produto', 'Outro faltante'],
    });
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] });
    expect(r.ok).toBe(true);
    expect(inserts.familias[0].atributos_faltantes).toEqual(['Outro faltante']);
  });

  it('sem categoriaOverride: base já completa → não chama a IA', async () => {
    const llm = vi.fn(async () => ({}));
    const { deps } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_COM_OBRIGATORIO_NOVO }, llm,
      atributosMlBase: [{ id: 'SALE_FORMAT', value_id: 'V-UN' }, { id: 'PRODUCT_CONSERVATION', value_id: 'V-REF' }],
    });
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] });
    expect(r.ok).toBe(true);
    expect(llm).not.toHaveBeenCalled();
  });

  it('sem categoriaOverride: obrigatório novo que a IA não resolve → recusa no dialog, sem criar nada', async () => {
    const { deps, inserts } = depsFake({ schemaPorCategoria: { 'MLB123': SCHEMA_COM_OBRIGATORIO_NOVO } });
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] });
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('atributos_faltantes');
    expect(r.mensagem).toContain('Conservação do produto');
    expect(inserts.familias).toHaveLength(0);
    // 15/11: a IA nunca resolve o que o texto não informa — o diálogo recebe o campo para o operador escolher.
    expect(r.campos).toEqual([expect.objectContaining({ id: 'PRODUCT_CONSERVATION', tipo: 'closed' })]);
    expect(r.campos?.[0].valores.map((v) => v.id)).toEqual(['V-AMB', 'V-REF']);
  });

  it('sem categoriaOverride: valor escolhido pelo operador entra na ficha e o kit é criado, sem depender da IA', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_COM_OBRIGATORIO_NOVO }, faltantesBase: ['Conservação do produto'],
    });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)], atributosInformados: { PRODUCT_CONSERVATION: 'V-REF' },
    });
    expect(r.ok).toBe(true);
    const attrs = inserts.familias[0].atributos_ml as { id: string; value_id?: string }[];
    expect(attrs.find((a) => a.id === 'PRODUCT_CONSERVATION')?.value_id).toBe('V-REF');
    expect(inserts.familias[0].atributos_faltantes).toEqual([]);
  });

  it('valor informado fora da lista da categoria é descartado (nunca grava dado inválido) e o campo volta a ser pedido', async () => {
    const { deps, inserts } = depsFake({ schemaPorCategoria: { 'MLB123': SCHEMA_COM_OBRIGATORIO_NOVO } });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)], atributosInformados: { PRODUCT_CONSERVATION: 'Congelado' },
    });
    expect(r.motivo).toBe('atributos_faltantes');
    expect(r.campos?.map((c) => c.id)).toEqual(['PRODUCT_CONSERVATION']);
    expect(inserts.familias).toHaveLength(0);
  });

  it('valor informado não sobrescreve atributo que a base já tem', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_COM_OBRIGATORIO_NOVO },
      atributosMlBase: [{ id: 'SALE_FORMAT', value_id: 'V-UN' }, { id: 'PRODUCT_CONSERVATION', value_id: 'V-REF' }],
    });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)], atributosInformados: { PRODUCT_CONSERVATION: 'V-AMB' },
    });
    expect(r.ok).toBe(true);
    const attrs = inserts.familias[0].atributos_ml as { id: string; value_id?: string }[];
    expect(attrs.find((a) => a.id === 'PRODUCT_CONSERVATION')?.value_id).toBe('V-REF');
  });

  it('sem categoriaOverride: continua usando a categoria e os atributos da base (comportamento intocado)', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_COM_KIT },
    });
    const input: CriarKitInput = { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(true);
    expect(inserts.familias[0].categoria_ml_id).toBe('MLB123');
  });

  it('categoriaOverride numa categoria sem "Kit" → recusa alto (categoria_sem_kit), igual ao caminho sem override', async () => {
    const { deps } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_COM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_SEM_KIT },
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Sem Kit' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('categoria_sem_kit');
  });

  it('categoriaOverride numa categoria que também declara NET_WEIGHT: herda da base e escala por N (Fable, bug MLB7585283770 de novo)', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_COM_KIT_E_NET_WEIGHT },
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Categoria com peso líquido' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(true);
    const atributos = inserts.familias[0].atributos_ml as { id: string; value_name?: string }[];
    // base tinha NET_WEIGHT '700 g' (peso de 1 unidade); kit de multiplicador 2 escala pra 1400 g —
    // mesma fórmula pesoBase × N já usada e testada pro caminho sem override.
    expect(atributos.find((a) => a.id === 'NET_WEIGHT')?.value_name).toBe('200 g');
  });

  it('categoriaOverride: BRAND já confirmado na base vence o default genérico derivado do fornecedor (Fable, 2ª ressalva da revisão final)', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_COM_KIT },
      atributosMlBase: [
        { id: 'SALE_FORMAT', value_id: 'V-UN' },
        { id: 'BRAND', value_name: 'Nestlé' }, // confirmado manualmente, diferente do fornecedor genérico
      ],
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Categoria com BRAND' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(true);
    const atributos = inserts.familias[0].atributos_ml as { id: string; value_name?: string }[];
    // Sem a correção, resolverAtributosGenericos preencheria BRAND com o fornecedor genérico
    // ('valor-fornecedor', default do fixture) por cima do que a base já tinha confirmado.
    expect(atributos.find((a) => a.id === 'BRAND')?.value_name).toBe('Nestlé');
  });

  it('categoriaOverride numa categoria SEM NET_WEIGHT no schema: não inventa o atributo (guard existente continua valendo)', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_COM_KIT },
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Categoria sem peso líquido' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(true);
    const atributos = inserts.familias[0].atributos_ml as { id: string }[];
    expect(atributos.some((a) => a.id === 'NET_WEIGHT')).toBe(false);
  });

  it('categoriaOverride com atributo obrigatório não resolvido: recusa alto ANTES de criar qualquer linha (gate Fable — kit não tem Revisão pra pegar isso depois)', async () => {
    const llmMock = vi.fn(async () => ({}));
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_COM_KIT_E_OBRIGATORIO_NAO_RESOLVIDO },
      llm: llmMock,
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Categoria com obrigatório' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('atributos_faltantes');
    expect(inserts.familias).toHaveLength(0);
    // A mensagem é a ÚNICA orientação que o operador recebe: o diálogo do kit não tem o editor
    // "Complete para publicar" da Revisão (ADR-0151 D-3/D-4). Precisa dizer qual atributo, quais
    // valores a categoria aceita e o que fazer — sem isso o operador só sabe que "falhou".
    expect(r.mensagem).toContain('Modelo obrigatório');
    expect(r.mensagem).toContain('Opção 1');
    expect(r.mensagem).toContain('Complete para criar o kit');
    expect(r.campos?.map((c) => c.id)).toEqual(['MODEL_OBRIGATORIO']);

    const ok = await criarKitsVinculados(deps, { ...input, atributosInformados: { MODEL_OBRIGATORIO: 'V1' } });
    expect(ok.ok).toBe(true);
    const attrs = inserts.familias[0].atributos_ml as { id: string; value_id?: string }[];
    expect(attrs.find((a) => a.id === 'MODEL_OBRIGATORIO')?.value_id).toBe('V1');
  });

  it('falha ao validar (schema/IA indisponível) não vira "falta o atributo X" — a mensagem manda tentar de novo', async () => {
    // Sentinela FALTANTE_ATRIBUTOS_NAO_VALIDADOS: schema vazio faz resolverAtributosGenericos
    // engolir o erro e devolver o marcador. Dizer "exige atributos que o título não informa" aqui
    // mandaria o operador editar o produto por um problema de rede — o produto não tem culpa.
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': [] },
      llm: vi.fn(async () => ({})),
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Categoria sem schema' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('atributos_faltantes');
    expect(r.mensagem).toContain('Tente criar o kit de novo');
    expect(r.mensagem).not.toContain('não informam');
    expect(r.campos).toBeUndefined();
    expect(inserts.familias).toHaveLength(0);
  });

  it('categoriaOverride com SALE_FORMAT required no schema novo: não é falso-faltante (aplicarKitNosAtributos força o valor um passo depois)', async () => {
    const llmMock = vi.fn(async () => ({}));
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_SALE_FORMAT_OBRIGATORIO },
      llm: llmMock,
    });
    const input: CriarKitInput = {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Leite Infantil' },
    };
    const r = await criarKitsVinculados(deps, input);
    expect(r.ok).toBe(true);
    const atributos = inserts.familias[0].atributos_ml as { id: string; value_id?: string }[];
    expect(atributos.find((a) => a.id === 'SALE_FORMAT')?.value_id).toBe('V-KIT');
  });
});

describe('mensagemFaltantes', () => {
  const attr = (id: string, nome: string, valores: { id: string; nome: string }[] = []) => ({
    id, nome, valueType: 'string', valores, allowedUnits: [], tags: [],
    required: true, conditionalRequired: false,
  });

  it('anexa os valores aceitos quando a categoria os declara', () => {
    const m = mensagemFaltantes(['Formato da fórmula infantil'], [
      attr('BABY_FORMULA_FORMAT', 'Formato da fórmula infantil', [
        { id: '1358247', nome: 'Em pó' }, { id: '1358248', nome: 'Líquida' },
      ]),
    ]);
    expect(m).toContain('Formato da fórmula infantil (Em pó, Líquida)');
  });

  it('atributo sem lista de valores aparece só pelo nome, sem parênteses vazio', () => {
    const m = mensagemFaltantes(['Peso líquido'], [attr('NET_WEIGHT', 'Peso líquido')]);
    expect(m).toContain('Peso líquido.');
    expect(m).not.toContain('()');
  });

  it('lista longa é cortada — a mensagem cabe num toast, não é o catálogo da categoria', () => {
    const valores = Array.from({ length: 20 }, (_, i) => ({ id: String(i), nome: `Opção ${i}` }));
    const m = mensagemFaltantes(['Sabor'], [attr('FLAVOR', 'Sabor', valores)]);
    expect(m).toContain('Opção 5');
    expect(m).not.toContain('Opção 6');
    expect(m).toContain('…');
  });
});

describe('marca do produto no kit vinculado (ADR-0188)', () => {
  const baseComFornecedor = [{ id: 'SALE_FORMAT', value_id: 'V-UN' }, { id: 'BRAND', value_name: 'FEIRA' }];

  it('sem categoriaOverride: BRAND copiado da base vira a marca do produto', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_COM_KIT }, atributosMlBase: baseComFornecedor, marcaBase: 'Zaven',
    });
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] });
    expect(r.ok).toBe(true);
    const atributos = inserts.familias[0].atributos_ml as { id: string; value_name?: string }[];
    expect(atributos.find((a) => a.id === 'BRAND')?.value_name).toBe('Zaven');
  });

  it('com categoriaOverride: BRAND portado da base também vira a marca do produto', async () => {
    const { deps, inserts } = depsFake({
      schemaPorCategoria: { 'MLB123': SCHEMA_SEM_KIT, 'MLB-OVERRIDE': SCHEMA_OVERRIDE_COM_KIT },
      atributosMlBase: baseComFornecedor, marcaBase: 'Zaven',
    });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [kitPadrao(2)],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Categoria com BRAND' },
    });
    expect(r.ok).toBe(true);
    const atributos = inserts.familias[0].atributos_ml as { id: string; value_name?: string }[];
    expect(atributos.find((a) => a.id === 'BRAND')?.value_name).toBe('Zaven');
  });
});

// ADR-0204: fotos 2 a 7 do anúncio da base gravadas na variação do kit (proposta ∩ pedido).
describe('galeria da base no kit vinculado (ADR-0204)', () => {
  const PROPOSTA = [
    { id: 'p1', item: 'MLB1', url: 'u1' }, { id: 'p2', item: 'MLB1', url: 'u2' }, { id: 'p3', item: 'MLB1', url: 'u3' },
  ];
  function comProposta(opts: Parameters<typeof depsFake>[0] = {}, proposta: () => Promise<unknown> = async () => ({
    fotos: PROPOSTA, avisos: [], indisponivel: false, limite: 10,
  })) {
    const fake = depsFake({ mlItemId: 'MLB1', ...opts });
    const spy = vi.fn(proposta);
    fake.deps.propostaGaleria = spy as never;
    return { ...fake, spy };
  }

  it('sem galeria no pedido: grava [] e não lê o ML; só a coluna da galeria difere do pedido com galeria', async () => {
    const sem = comProposta();
    expect((await criarKitsVinculados(sem.deps, { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] })).ok).toBe(true);
    expect(sem.inserts.variacoes[0].galeria_ml_fotos).toEqual([]);
    expect(sem.spy).not.toHaveBeenCalled();

    const com = comProposta();
    await criarKitsVinculados(com.deps, { familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: ['p1'] }] });
    const { galeria_ml_fotos: g1, ...restoSem } = sem.inserts.variacoes[0];
    const { galeria_ml_fotos: g2, ...restoCom } = com.inserts.variacoes[0];
    expect(g1).toEqual([]);
    expect(g2).toEqual([{ id: 'p1', item: 'MLB1' }]);
    expect(restoCom).toEqual(restoSem);
    expect(com.inserts.familias[0]).toEqual(sem.inserts.familias[0]);
  });

  it('grava proposta ∩ pedido na ordem da proposta; ids fora da proposta são ignorados', async () => {
    const { deps, inserts, spy } = comProposta();
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: ['p3', 'intruso', 'p1'] }],
    });
    expect(r.ok).toBe(true);
    expect(inserts.variacoes[0].galeria_ml_fotos).toEqual([{ id: 'p1', item: 'MLB1' }, { id: 'p3', item: 'MLB1' }]);
    expect(spy).toHaveBeenCalledWith({ token: 'fake-token', itemIdBase: 'MLB1', categoriaKitId: 'MLB123' });
  });

  it('pedido [] → [] sem ler o ML', async () => {
    const { deps, inserts, spy } = comProposta();
    await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: [] }] });
    expect(inserts.variacoes[0].galeria_ml_fotos).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('base sem ml_item_id → [] sem erro e sem ler o ML', async () => {
    const { deps, inserts, spy } = comProposta({ mlItemId: null });
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: ['p1'] }] });
    expect(r.ok).toBe(true);
    expect(inserts.variacoes[0].galeria_ml_fotos).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('kit não herda galeria_ml_fotos da variação da base', async () => {
    const { deps, inserts, state } = comProposta();
    state.baseVariacoes[0].galeria_ml_fotos = [{ id: 'velha', item: 'MLB9' }];
    await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [kitPadrao(2)] });
    expect(inserts.variacoes[0].galeria_ml_fotos).toEqual([]);
  });

  it('falha de leitura do ML → [], a criação segue e o aviso volta em avisos', async () => {
    const { deps, inserts } = comProposta({}, async () => { throw new Error('ML fora'); });
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: ['p1'] }] });
    expect(r.ok).toBe(true);
    expect(inserts.variacoes[0].galeria_ml_fotos).toEqual([]);
    expect(r.avisos?.[0]).toContain('ML fora');
  });

  it('leitura indisponível (avisos da proposta) → [] e avisos repassados', async () => {
    const { deps, inserts } = comProposta({}, async () => ({
      fotos: [], avisos: ['Fotos das peças indisponíveis (ML /items/bulk 500).'], indisponivel: true, limite: 10,
    }));
    const r = await criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: ['p1'] }] });
    expect(r.ok).toBe(true);
    expect(inserts.variacoes[0].galeria_ml_fotos).toEqual([]);
    expect(r.avisos).toEqual(['Fotos das peças indisponíveis (ML /items/bulk 500).']);
  });

  it('categoria efetiva do kit (override) define o limite da proposta', async () => {
    const { deps, spy } = comProposta({ schemaPorCategoria: { 'MLB-OVERRIDE': SCHEMA_OVERRIDE_COM_KIT } });
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: ['p1'] }],
      categoriaOverride: { categoriaMlId: 'MLB-OVERRIDE', categoriaNome: 'Outra' },
    });
    expect(r.ok).toBe(true);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ categoriaKitId: 'MLB-OVERRIDE' }));
  });

  it('dois kits, um pede galeria: uma leitura só; o outro grava []', async () => {
    const { deps, inserts, spy } = comProposta();
    await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [{ ...kitPadrao(2), galeria: ['p2'] }, kitPadrao(3)],
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(inserts.variacoes[0].galeria_ml_fotos).toEqual([{ id: 'p2', item: 'MLB1' }]);
    expect(inserts.variacoes[1].galeria_ml_fotos).toEqual([]);
  });
});

describe('parseKit / corpoSucesso (index.ts)', () => {
  const RAW = { multiplicador: 2, chave_cadastro: 'uuid-k2', titulo: 'Kit', descricao: 'd', preco: 10 };

  it('preserva galeria (só ids texto não vazios)', () => {
    expect(parseKit({ ...RAW, galeria: ['p1', 7, '', 'p2'] })?.galeria).toEqual(['p1', 'p2']);
  });

  it('sem galeria ou galeria fora do formato → undefined', () => {
    expect(parseKit(RAW)?.galeria).toBeUndefined();
    expect(parseKit({ ...RAW, galeria: 'p1' })?.galeria).toBeUndefined();
  });

  it('galeria é limitada em tamanho', () => {
    const muitos = Array.from({ length: 500 }, (_, i) => `p${i}`);
    expect(parseKit({ ...RAW, galeria: muitos })!.galeria!.length).toBeLessThanOrEqual(20);
  });

  it('resposta de sucesso inclui avisos', () => {
    expect(corpoSucesso({ ok: true, kits: [], publicacaoOk: true, loteId: 'l', avisos: ['a'] }))
      .toEqual({ ok: true, kits: [], publicacaoOk: true, loteId: 'l', avisos: ['a'] });
    expect(corpoSucesso({ ok: true, kits: [], publicacaoOk: true }).avisos).toEqual([]);
  });
});

// ADR-0205 Task 5: `imagem_path` vem do cliente e a edge grava com service role — só foto da própria org
// (mesma regra de `fotoDaOrg`/policy do bucket), exceto a capa herdada da base (nunca bloqueia o kit).
describe('criarKitsVinculados — imagemPath do cliente (ADR-0205)', () => {
  const kitCom = (imagemPath: string | null) => ({ ...kitPadrao(2), imagemPath });
  const criar = (deps: CriarKitDeps, imagemPath: string | null) =>
    criarKitsVinculados(deps, { familiaBaseId: BASE_ID, kits: [kitCom(imagemPath)] });

  it.each([
    ['prefixo da org (layout novo)', 'org-1/kit-uuid-k2/foto.jpg'],
    ['capa gerada por IA', 'org-1/kit-variacao-ia/x.png'],
    ['upload do operador (usuário da org)', 'user-1/kit-uuid-k2/foto.jpg'],
  ])('%s passa', async (_nome, path) => {
    const { deps, inserts } = depsFake();
    const r = await criar(deps, path);
    expect(r.ok).toEqual(true);
    expect(inserts.familias[0].capa_storage_path).toEqual(path);
  });

  it('upload de outro membro da org passa', async () => {
    const { deps, inserts } = depsFake({ perfis: ['user-1', 'user-2'] });
    const r = await criar(deps, 'user-2/kit-uuid-k2/foto.jpg');
    expect(r.ok).toEqual(true);
    expect(inserts.familias[0].capa_storage_path).toEqual('user-2/kit-uuid-k2/foto.jpg');
  });

  it('suporte full (prefixo = org, usuário fora da org) passa', async () => {
    const { deps, inserts } = depsFake({ userId: 'suporte-9' });
    const r = await criar(deps, 'org-1/kit-uuid-k2/foto.jpg');
    expect(r.ok).toEqual(true);
    expect(inserts.familias[0].capa_storage_path).toEqual('org-1/kit-uuid-k2/foto.jpg');
  });

  it('capa herdada da base de ex-membro (igual à capa da família) passa', async () => {
    const { deps, inserts } = depsFake({ capaBase: 'ex-user/lote-1/CAPA_001.jpg' });
    const r = await criar(deps, 'ex-user/lote-1/CAPA_001.jpg');
    expect(r.ok).toEqual(true);
    expect(inserts.familias[0].capa_storage_path).toEqual('ex-user/lote-1/CAPA_001.jpg');
  });

  it('capa herdada da foto da variação-base (sem capa na família) passa', async () => {
    const { deps, inserts } = depsFake({ capaBase: null, imagemVariacaoBase: 'ex-user/lote-1/001.jpg' });
    const r = await criar(deps, 'ex-user/lote-1/001.jpg');
    expect(r.ok).toEqual(true);
    expect(inserts.familias[0].capa_storage_path).toEqual('ex-user/lote-1/001.jpg');
  });

  it.each([
    ['de outra org', 'org-2/kit/x.jpg'],
    ['de usuário fora da org', 'user-x/kit/x.jpg'],
    ['com ..', 'user-1/../org-2/x.jpg'],
    ['absoluto', '/user-1/kit/x.jpg'],
    ['URL', 'https://evil.example/x.jpg'],
    ['com segmento vazio', 'user-1//x.jpg'],
    ['sem pasta', 'x.jpg'],
  ])('path %s → recusado (foto_nao_autorizada), nada criado', async (_nome, path) => {
    const { deps, inserts, admin } = depsFake();
    const r = await criar(deps, path);
    expect(r).toMatchObject({ ok: false, motivo: 'foto_nao_autorizada' });
    expect(r.mensagem).toMatch(/não pertence a esta empresa/);
    expect(inserts.familias).toHaveLength(0);
    expect(inserts.lotes).toHaveLength(0);
    expect(admin.rpc).not.toHaveBeenCalledWith('proximo_codigo_produto', expect.anything());
  });

  it.each([
    ['travessia codificada', 'user-1/%2e%2e/org-2/x.jpg'],
    ['barra invertida', 'user-1/..\\org-2\\x.jpg'],
  ])('path %s → recusado (foto_nao_autorizada)', async (_nome, path) => {
    const { deps, inserts } = depsFake();
    expect(await criar(deps, path)).toMatchObject({ ok: false, motivo: 'foto_nao_autorizada' });
    expect(inserts.familias).toHaveLength(0);
  });

  it('prévia de tentativa reprovada (kit-variacao-ia/…-tN) não vira capa, nada criado', async () => {
    const { deps, inserts } = depsFake();
    const r = await criar(deps, 'org-1/kit-variacao-ia/11111111-1111-4111-8111-111111111111-t2.png');
    expect(r).toMatchObject({ ok: false, motivo: 'foto_nao_autorizada' });
    expect(r.mensagem).toMatch(/reprovada/);
    expect(inserts.familias).toHaveLength(0);
  });

  it('falha ao ler os usuários da org → falha_leitura (fail-closed), nada criado', async () => {
    const { deps, inserts } = depsFake({ perfis: 'erro' });
    const r = await criar(deps, 'user-1/kit/x.jpg');
    expect(r).toMatchObject({ ok: false, motivo: 'falha_leitura' });
    expect(inserts.familias).toHaveLength(0);
  });

  it.each([[null], ['']])('imagemPath %j segue como antes (sem checagem)', async (path) => {
    const { deps, inserts } = depsFake({ perfis: 'erro' });
    const r = await criar(deps, path);
    expect(r.ok).toEqual(true);
    expect(inserts.familias[0].capa_storage_path).toEqual(path);
  });

  it('um kit com foto alheia recusa a submissão inteira', async () => {
    const { deps, inserts } = depsFake();
    const r = await criarKitsVinculados(deps, {
      familiaBaseId: BASE_ID, kits: [kitCom('user-1/k/a.jpg'), { ...kitPadrao(3), imagemPath: 'org-2/k/b.jpg' }],
    });
    expect(r).toMatchObject({ ok: false, motivo: 'foto_nao_autorizada' });
    expect(inserts.familias).toHaveLength(0);
  });
});
