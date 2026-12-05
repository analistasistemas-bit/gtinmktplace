// Acesso de agentes (ADR-0210, fatia 1): leituras e escritas no banco da edge `agentes`. A edge roda com service
// role (RLS não protege): toda consulta de domínio leva o `orgId` da conexão autenticada. Erro de leitura LANÇA.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { lerTodasPaginas } from '../ads/campanhas.ts';
import type { DepsAlvo, Vinculo } from './alvo.ts';
import { type Busca, filtrosVariacoes, montarCandidatos, palavras, type VariacaoBusca, variacoesQueCasam } from './busca.ts';
import type { LinhaConexao } from './credencial.ts';

type Filtro = Parameters<DepsAlvo['vinculos']>[0];
type Res<T> = { data: T | null; error: { message: string } | null };

const LIMITE = 200;
/** Busca por texto: página do PostgREST (teto de 1000 linhas), páginas por leitura e leituras por busca. */
const PAGINA = 1000;
const MAX_PAGINAS = 5;
const MAX_LEITURAS = 40;
const MAX_IN = 100;
/** Fatias de até 100 valores para `.in()`; lista vazia → nenhuma fatia (nunca `.in()` vazio). */
const blocos = <T>(xs: T[]): T[][] => Array.from({ length: Math.ceil(xs.length / MAX_IN) }, (_, i) => xs.slice(i * MAX_IN, (i + 1) * MAX_IN));

function dado<T>(onde: string, r: Res<T>): T | null {
  if (r.error) throw new Error(`agentes.${onde}`);
  return r.data;
}
// Embed many-to-one pode vir como objeto ou array conforme o tipo inferido.
const um = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

/** Filhos ativos (cor não retirada) de anúncio ML publicado da org. Modelo user products: o pai tem MLB nulo e
 *  cada filho tem o seu; por isso nada aqui exige MLB no pai. */
const filhosPublicados = (admin: SupabaseClient, orgId: string, colunas: string) =>
  admin.from('anuncios_externos_itens').select(`${colunas}, anuncios_externos!inner(codigo_pai, canal, status)`)
    .eq('org_id', orgId).eq('retirado', false).not('item_externo_id', 'is', null)
    .eq('anuncios_externos.canal', 'mercado_livre').eq('anuncios_externos.status', 'publicado');
/** Anúncios ML publicados da org (pai). No legado o MLB mora aqui; em user products é nulo. */
const paisPublicados = (admin: SupabaseClient, orgId: string, colunas: string) =>
  admin.from('anuncios_externos').select(colunas).eq('org_id', orgId).eq('canal', 'mercado_livre').eq('status', 'publicado');

type LinhaFilho = {
  item_externo_id: string; user_product_id: string | null; family_id: string | null; sku: string;
  anuncios_externos: { codigo_pai: string } | { codigo_pai: string }[] | null;
};
type LinhaVariacao = { codigo: string; familias: { ml_item_id: string; codigo_pai: string } | { ml_item_id: string; codigo_pai: string }[] | null };

const porMlb = (vs: Vinculo[]) => vs.filter((v, i) => vs.findIndex((x) => x.mlb === v.mlb) === i);

/** Vínculos por MLB, MLBU, família do ML ou SKU (sempre igualdade exata), deduplicados por MLB (fica o primeiro).
 *  Pai legado (MLB próprio, sem filhos): o SKU dele é o `codigo_pai` (produto único, ADR-0191). SKU também casa a
 *  variação legada (`variacoes.codigo`), mas só pelo MLB da família que esteja publicado na org. */
export async function vinculos(admin: SupabaseClient, orgId: string, f: Filtro): Promise<Vinculo[]> {
  const coluna = f.mlb != null ? 'item_externo_id' : f.mlbu != null ? 'user_product_id'
    : f.familia_ml != null ? 'family_id' : f.sku != null ? 'sku' : null;
  const valor = f.mlb ?? f.mlbu ?? f.familia_ml ?? f.sku;
  if (!coluna || valor == null) return [];
  const filhosQ = filhosPublicados(admin, orgId, 'item_externo_id, user_product_id, family_id, sku').eq(coluna, valor).limit(LIMITE);
  // Pai legado: por MLB (o próprio) ou por SKU (= código pai).
  const colunaPai = f.mlb != null ? 'item_externo_id' : f.sku != null ? 'codigo_pai' : null;
  const paisQ = colunaPai
    ? paisPublicados(admin, orgId, 'item_externo_id, codigo_pai').not('item_externo_id', 'is', null).eq(colunaPai, valor).limit(LIMITE)
    : null;
  const varsQ = f.sku != null
    ? admin.from('variacoes').select('codigo, familias!inner(ml_item_id, codigo_pai)')
      .eq('org_id', orgId).eq('codigo', f.sku).not('familias.ml_item_id', 'is', null).limit(LIMITE)
    : null;
  const [filhos, pais, vars] = await Promise.all([
    filhosQ.then((r) => dado('vinculos.filhos', r as Res<LinhaFilho[]>) ?? []),
    paisQ ? paisQ.then((r) => dado('vinculos.pais', r as Res<{ item_externo_id: string; codigo_pai: string }[]>) ?? []) : [],
    varsQ ? varsQ.then((r) => dado('vinculos.variacoes', r as Res<LinhaVariacao[]>) ?? []) : [],
  ]);

  const out: Vinculo[] = [];
  for (const l of filhos) {
    const pai = um(l.anuncios_externos);
    if (pai) out.push({ mlb: l.item_externo_id, mlbu: l.user_product_id, familia_ml: l.family_id, sku: l.sku, codigo_pai: pai.codigo_pai });
  }
  for (const p of pais) out.push({ mlb: p.item_externo_id, mlbu: null, familia_ml: null, sku: p.codigo_pai, codigo_pai: p.codigo_pai });

  const daVariacao = vars.flatMap((v) => { const fam = um(v.familias); return fam?.ml_item_id ? [{ ...fam, codigo: v.codigo }] : []; });
  if (daVariacao.length) {
    // `familias.ml_item_id` sozinho não prova publicação: só fica o MLB publicado da org.
    const mlbs = [...new Set(daVariacao.map((v) => v.ml_item_id))];
    const pub = dado('vinculos.publicados', await paisPublicados(admin, orgId, 'item_externo_id')
      .in('item_externo_id', mlbs).limit(LIMITE) as Res<{ item_externo_id: string }[]>) ?? [];
    const publicados = new Set(pub.map((p) => p.item_externo_id));
    for (const v of daVariacao) {
      if (publicados.has(v.ml_item_id)) out.push({ mlb: v.ml_item_id, mlbu: null, familia_ml: null, sku: v.codigo, codigo_pai: v.codigo_pai });
    }
  }
  return porMlb(out).slice(0, LIMITE);
}

/** Todas as linhas de uma leitura, em páginas; `cortou` = parou num teto (páginas ou `saldo`) e pode haver mais. */
async function paginar<T>(
  onde: string, saldo: { leituras: number }, pagina: (de: number, ate: number) => PromiseLike<unknown>,
): Promise<{ linhas: T[]; cortou: boolean }> {
  const linhas: T[] = [];
  for (let i = 0; i < MAX_PAGINAS && saldo.leituras > 0; i++) {
    saldo.leituras--;
    const r = dado(onde, await pagina(i * PAGINA, (i + 1) * PAGINA - 1) as Res<T[]>) ?? [];
    linhas.push(...r);
    if (r.length < PAGINA) return { linhas, cortou: false };
  }
  return { linhas, cortou: true };
}

type Pai = { id: string; codigo_pai: string; item_externo_id: string | null };
type FamiliaTexto = { codigo_pai: string; nome_pai: string; titulo_ml: string | null; criado_em: string };
type FilhoTexto = { anuncio_externo_id: string; sku: string; item_externo_id: string };
type VariacaoTexto = {
  codigo: string; nome: string | null; cor: string | null; tamanho: string | null;
  familias: { codigo_pai: string; ml_item_id: string | null } | { codigo_pai: string; ml_item_id: string | null }[] | null;
};

/** Texto livre → candidatos, só entre anúncios publicados da org, nos dois modelos. As palavras casam no nome ou no
 *  título de qualquer lote do código pai; o que faltar, numa variação do anúncio (nome, cor ou tamanho): em user
 *  products pelo SKU do filho ativo, no legado pelo lote cujo MLB é o publicado. Vale a variação do lote mais recente
 *  do SKU. Regra em `busca.ts`.
 *  ponytail: lê o cadastro publicado da org a cada busca (sem índice de texto). Acima de ~1.500 códigos publicados o
 *  teto de leituras esgota antes das variações (a maior loja tem 170): aí vira RPC. */
export async function buscarPorTitulo(admin: SupabaseClient, orgId: string, trecho: string): Promise<Busca> {
  const ps = palavras(trecho);
  if (!ps.length) return { candidatos: [], lista_cortada: false };
  let cortou = false;
  const saldo = { leituras: MAX_LEITURAS };
  const ler = async <T>(onde: string, pagina: (de: number, ate: number) => PromiseLike<unknown>): Promise<T[]> => {
    const r = await paginar<T>(onde, saldo, pagina);
    cortou ||= r.cortou;
    return r.linhas;
  };

  const pais = await ler<Pai>('titulo.pais', (de, ate) =>
    paisPublicados(admin, orgId, 'id, codigo_pai, item_externo_id').order('id').range(de, ate));
  if (!pais.length) return { candidatos: [], lista_cortada: false };
  const paisDe = new Map<string, Pai[]>();
  for (const p of pais) paisDe.set(p.codigo_pai, [...(paisDe.get(p.codigo_pai) ?? []), p]);
  const codigos = [...paisDe.keys()];

  const fams: FamiliaTexto[] = [];
  for (const bloco of blocos(codigos)) {
    fams.push(...await ler<FamiliaTexto>('titulo.familias', (de, ate) =>
      admin.from('familias').select('codigo_pai, nome_pai, titulo_ml, criado_em').eq('org_id', orgId)
        .in('codigo_pai', bloco).order('criado_em', { ascending: false }).order('id').range(de, ate)));
  }
  const filhosDe = new Map<string, FilhoTexto[]>();
  for (const bloco of blocos(pais.map((p) => p.id))) {
    const filhos = await ler<FilhoTexto>('titulo.filhos', (de, ate) =>
      admin.from('anuncios_externos_itens').select('anuncio_externo_id, sku, item_externo_id').eq('org_id', orgId)
        .eq('retirado', false).not('item_externo_id', 'is', null).in('anuncio_externo_id', bloco)
        .order('item_externo_id').order('id').range(de, ate));
    for (const f of filhos) filhosDe.set(f.anuncio_externo_id, [...(filhosDe.get(f.anuncio_externo_id) ?? []), f]);
  }

  // Do código mais recente ao mais antigo; o título exibido é o nome mais recente.
  const textos = new Map<string, FamiliaTexto[]>();
  for (const f of fams.sort((x, y) => (x.criado_em < y.criado_em ? 1 : x.criado_em > y.criado_em ? -1 : 0))) {
    textos.set(f.codigo_pai, [...(textos.get(f.codigo_pai) ?? []), f]);
  }
  const anuncios = [...textos].map(([codigo_pai, fs]) => ({
    codigo_pai, titulo: fs[0].nome_pai, textos: [...new Set(fs.flatMap((f) => [f.nome_pai, ...(f.titulo_ml ? [f.titulo_ml] : [])]))],
    mlbs: (paisDe.get(codigo_pai) ?? []).flatMap((p) =>
      [...(p.item_externo_id ? [p.item_externo_id] : []), ...(filhosDe.get(p.id) ?? []).map((f) => f.item_externo_id)]),
  }));

  const COLUNAS = 'codigo, nome, cor, tamanho, familias!inner(codigo_pai, ml_item_id)';
  /** Variação do anúncio publicado, por MLB e SKU; lotes repetem o SKU e as linhas chegam da mais recente à mais antiga. */
  const doPublicado = (linhas: VariacaoTexto[]): VariacaoBusca[] => {
    const m = new Map<string, VariacaoBusca>();
    for (const l of linhas) {
      const f = um(l.familias);
      if (!f) continue;
      for (const p of paisDe.get(f.codigo_pai) ?? []) {
        const filho = (filhosDe.get(p.id) ?? []).find((x) => x.sku === l.codigo)?.item_externo_id;
        const legado = p.item_externo_id === f.ml_item_id ? p.item_externo_id : null;
        for (const mlb of [filho, legado]) {
          if (!mlb || m.has(`${mlb}|${l.codigo}`)) continue;
          m.set(`${mlb}|${l.codigo}`, { codigo_pai: f.codigo_pai, sku: l.codigo, mlb, nome: l.nome, cor: l.cor, tamanho: l.tamanho });
        }
      }
    }
    return [...m.values()];
  };
  const peloTexto: VariacaoTexto[] = [];
  for (const { bloco, filtro } of filtrosVariacoes(ps, anuncios).flatMap((g) => blocos(g.codigos).map((bloco) => ({ bloco, filtro: g.filtro })))) {
    peloTexto.push(...await ler<VariacaoTexto>('titulo.variacoes', (de, ate) =>
      admin.from('variacoes').select(COLUNAS).eq('org_id', orgId).eq('familias.org_id', orgId)
        .in('familias.codigo_pai', bloco).or(filtro)
        .order('criado_em', { ascending: false }).order('id').range(de, ate)));
  }
  // O filtro de texto pode ter trazido só um lote velho do SKU: relê os SKUs achados e confere na variação vigente.
  const skus = [...new Set(variacoesQueCasam(ps, anuncios, doPublicado(peloTexto)).map((v) => v.sku))];
  const vigentes: VariacaoTexto[] = [];
  for (const bloco of blocos(skus)) {
    vigentes.push(...await ler<VariacaoTexto>('titulo.vigentes', (de, ate) =>
      admin.from('variacoes').select(COLUNAS).eq('org_id', orgId).eq('familias.org_id', orgId).in('codigo', bloco)
        .order('criado_em', { ascending: false }).order('id').range(de, ate)));
  }
  const r = montarCandidatos(ps, anuncios, doPublicado(vigentes));
  return { candidatos: r.candidatos, lista_cortada: r.lista_cortada || cortou };
}

/** Até `limite` MLBs distintos de uma fonte acima de `depois`. A fonte repete MLB (legado: uma linha por cor),
 *  então pagina com `gt` no último visto até juntar `limite` distintos ou acabar. */
async function distintosAcima(
  pagina: (depois: string | null) => PromiseLike<Res<{ item_externo_id: string }[]>>, depois: string | null, limite: number,
): Promise<Set<string>> {
  const vistos = new Set<string>();
  let cursor = depois;
  while (vistos.size < limite) {
    const linhas = dado('listarMlbs', await pagina(cursor)) ?? [];
    for (const l of linhas) vistos.add(l.item_externo_id);
    if (linhas.length < limite) break;
    cursor = linhas[linhas.length - 1].item_externo_id;
  }
  return vistos;
}

/** MLBs distintos publicados da org, crescentes (comparação de texto, igual no banco e aqui), maiores que `depois`. */
export async function listarMlbs(admin: SupabaseClient, orgId: string, depois: string | null, limite: number): Promise<string[]> {
  const [pais, filhos] = await Promise.all([
    distintosAcima((d) => {
      const q = paisPublicados(admin, orgId, 'item_externo_id').not('item_externo_id', 'is', null);
      return (d == null ? q : q.gt('item_externo_id', d)).order('item_externo_id').limit(limite) as never;
    }, depois, limite),
    distintosAcima((d) => {
      const q = filhosPublicados(admin, orgId, 'item_externo_id');
      return (d == null ? q : q.gt('item_externo_id', d)).order('item_externo_id').limit(limite) as never;
    }, depois, limite),
  ]);
  return [...new Set([...pais, ...filhos])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, limite);
}

// ── Ads (Emenda 8): leitura das tabelas do sync, sempre pela org da conexão (as RPCs usam `current_org_id()`). ──

export type SyncAds = { cobertura_desde: string | null; conta_cobertura_desde: string | null; ultimo_ok_em: string | null };
export type DiaConta = {
  dia: string; cost: number; direct_amount: number; total_amount: number; clicks: number; prints: number; coletado_em: string;
};
export type DiaGrupo = { dia: string; cost: number; direct_amount: number; total_amount: number; coletado_em: string };
export type GrupoAds = {
  ad_group_id: number; tipo: 'ITEM' | 'FAMILY' | 'CATALOG' | null; status: string | null; familia_ml: string | null;
  dias: DiaGrupo[]; membros: string[];
};
type Num = number | string | null;

/** Todas as páginas de uma leitura (range de 1000), erro lança. */
const todas = <T>(onde: string, pagina: (de: number, ate: number) => PromiseLike<unknown>) =>
  lerTodasPaginas(async (de, ate) => dado(onde, await pagina(de, ate) as Res<T[]>) ?? []);

export async function lerSyncAds(admin: SupabaseClient, orgId: string): Promise<SyncAds | null> {
  const s = dado('ads.sync', await admin.from('ml_ads_sync').select('cobertura_desde, conta_cobertura_desde, ultimo_ok_em')
    .eq('org_id', orgId).maybeSingle() as Res<SyncAds>);
  return s && { cobertura_desde: s.cobertura_desde, conta_cobertura_desde: s.conta_cobertura_desde, ultimo_ok_em: s.ultimo_ok_em };
}

/** Dias da conta entre `desde` e `ate` (inclusivos). `numeric` pode chegar como string. */
export async function lerContaAds(admin: SupabaseClient, orgId: string, desde: string, ate: string): Promise<DiaConta[]> {
  type L = { dia: string; cost: Num; direct_amount: Num; total_amount: Num; clicks: Num; prints: Num; coletado_em: string };
  const linhas = await todas<L>('ads.conta_dia', (de, a) =>
    admin.from('ml_ads_conta_dia').select('dia, cost, direct_amount, total_amount, clicks, prints, coletado_em')
      .eq('org_id', orgId).gte('dia', desde).lte('dia', ate).order('dia').range(de, a));
  return linhas.map((l) => ({
    dia: l.dia, cost: Number(l.cost), direct_amount: Number(l.direct_amount), total_amount: Number(l.total_amount),
    clicks: Number(l.clicks), prints: Number(l.prints), coletado_em: l.coletado_em,
  }));
}

/** Grupos com gasto no período (soma > 0), com todas as linhas do período (inclusive cost 0, com `coletado_em` de
 *  cada uma) e os MLBs membros. Grupo sem linha em `ml_ads_grupo` vem com tipo/status null. */
export async function lerGruposAds(admin: SupabaseClient, orgId: string, desde: string, ate: string): Promise<GrupoAds[]> {
  type L = { ad_group_id: Num; dia: string; cost: Num; direct_amount: Num; total_amount: Num; coletado_em: string };
  const linhas = await todas<L>('ads.grupo_dia', (de, a) =>
    admin.from('ml_ads_grupo_dia').select('ad_group_id, dia, cost, direct_amount, total_amount, coletado_em')
      .eq('org_id', orgId).gte('dia', desde).lte('dia', ate).order('ad_group_id').order('dia').range(de, a));
  const dias = new Map<number, DiaGrupo[]>();
  for (const l of linhas) {
    const id = Number(l.ad_group_id);
    dias.set(id, [...(dias.get(id) ?? []), {
      dia: l.dia, cost: Number(l.cost), direct_amount: Number(l.direct_amount), total_amount: Number(l.total_amount), coletado_em: l.coletado_em,
    }]);
  }
  const ids = [...dias].filter(([, ds]) => ds.reduce((s, d) => s + d.cost, 0) > 0).map(([id]) => id);

  type G = { ad_group_id: Num; tipo: GrupoAds['tipo']; external_id: string | null; status: string | null };
  const grupos = new Map<number, G>();
  const membros = new Map<number, Set<string>>();
  for (const bloco of blocos(ids)) {
    for (const g of await todas<G>('ads.grupo', (de, a) =>
      admin.from('ml_ads_grupo').select('ad_group_id, tipo, external_id, status')
        .eq('org_id', orgId).in('ad_group_id', bloco).order('ad_group_id').range(de, a))) grupos.set(Number(g.ad_group_id), g);
    for (const m of await todas<{ ad_group_id: Num; ml_item_id: string }>('ads.grupo_item', (de, a) =>
      admin.from('ml_ads_grupo_item').select('ad_group_id, ml_item_id')
        .eq('org_id', orgId).in('ad_group_id', bloco).order('ad_group_id').order('ml_item_id').range(de, a))) {
      const id = Number(m.ad_group_id);
      membros.set(id, (membros.get(id) ?? new Set()).add(m.ml_item_id));
    }
  }
  return ids.map((id) => {
    const g = grupos.get(id);
    return {
      ad_group_id: id, tipo: g?.tipo ?? null, status: g?.status ?? null,
      familia_ml: g?.tipo === 'FAMILY' ? g.external_id : null,
      dias: dias.get(id)!, membros: [...membros.get(id) ?? []],
    };
  });
}

/** Quais destes MLBs estão publicados na org (mesma origem de `listarMlbs`: pai legado e filho não retirado). */
export async function mlbsDoCadastro(admin: SupabaseClient, orgId: string, mlbs: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const bloco of blocos([...new Set(mlbs)])) {
    const [pais, filhos] = await Promise.all([
      todas<{ item_externo_id: string }>('ads.cadastro.pais', (de, a) =>
        paisPublicados(admin, orgId, 'item_externo_id').in('item_externo_id', bloco).order('item_externo_id').range(de, a)),
      todas<{ item_externo_id: string }>('ads.cadastro.filhos', (de, a) =>
        filhosPublicados(admin, orgId, 'item_externo_id').in('item_externo_id', bloco).order('item_externo_id').range(de, a)),
    ]);
    for (const l of [...pais, ...filhos]) out.add(l.item_externo_id);
  }
  return out;
}

/** Família do ML → título do anúncio no PubliAI (nome mais recente do código pai, como em `buscarPorTitulo`), só de
 *  filhos publicados da org. */
export async function nomesDasFamilias(admin: SupabaseClient, orgId: string, familias: string[]): Promise<Map<string, string>> {
  const codigoDe = new Map<string, string>();
  for (const bloco of blocos([...new Set(familias)])) {
    for (const f of await todas<{ family_id: string; anuncios_externos: { codigo_pai: string } | { codigo_pai: string }[] | null }>(
      'ads.familias.filhos', (de, a) =>
        filhosPublicados(admin, orgId, 'family_id').in('family_id', bloco).order('family_id').order('id').range(de, a))) {
      const pai = um(f.anuncios_externos);
      if (pai && !codigoDe.has(f.family_id)) codigoDe.set(f.family_id, pai.codigo_pai);
    }
  }
  const nomeDe = new Map<string, string>();
  for (const bloco of blocos([...new Set(codigoDe.values())])) {
    for (const f of await todas<{ codigo_pai: string; nome_pai: string }>('ads.familias.nomes', (de, a) =>
      admin.from('familias').select('codigo_pai, nome_pai').eq('org_id', orgId).in('codigo_pai', bloco)
        .order('criado_em', { ascending: false }).order('id').range(de, a))) {
      if (!nomeDe.has(f.codigo_pai)) nomeDe.set(f.codigo_pai, f.nome_pai);
    }
  }
  const out = new Map<string, string>();
  for (const [familia, codigo] of codigoDe) { const nome = nomeDe.get(codigo); if (nome) out.set(familia, nome); }
  return out;
}

/** Única consulta sem org: a org ainda é desconhecida e sai daqui. */
export async function buscarConexaoPorHash(admin: SupabaseClient, hash: string): Promise<LinhaConexao | null> {
  return dado('conexao', await admin.from('agente_conexoes').select('id, org_id, expira_em, revogada_em, permissoes, criada_por')
    .eq('hash', hash).maybeSingle() as Res<LinhaConexao>);
}

/** Emenda 7: quem criou a chave continua admin ativo desta loja. Mesmo critério de `requireUserOrg` para a loja,
 *  sem sessão de suporte (`is_super_admin` não substitui `is_admin`). Criador nulo, perfil ausente ou erro → `false`
 *  (fecha: a ferramenta de vendas recusa). */
export async function criadorAdminAtivo(admin: SupabaseClient, orgId: string, criadaPor: string | null): Promise<boolean> {
  if (!criadaPor) return false;
  const { data, error } = await admin.from('profiles').select('org_id, is_active, is_admin')
    .eq('id', criadaPor).eq('org_id', orgId).maybeSingle() as Res<{ org_id: string | null; is_active: boolean | null; is_admin: boolean | null }>;
  if (error) console.warn('[agentes] criador: verificacao_falhou');
  return !error && !!data && data.org_id === orgId && data.is_active === true && data.is_admin === true;
}

/** Org existe, não está arquivada e tem o módulo `agentes`. Erro de leitura lança (a autenticação responde 503). */
export async function orgAtivaComModulo(admin: SupabaseClient, orgId: string): Promise<boolean> {
  const org = dado('org', await admin.from('organizations').select('modulos_habilitados, arquivada_em')
    .eq('id', orgId).maybeSingle() as Res<{ modulos_habilitados: string[] | null; arquivada_em: string | null }>);
  return !!org && org.arquivada_em == null && (org.modulos_habilitados ?? []).includes('agentes');
}

export async function marcarUso(admin: SupabaseClient, orgId: string, conexaoId: string, agora: Date): Promise<void> {
  dado('marcarUso', await admin.from('agente_conexoes').update({ ultimo_uso_em: agora.toISOString() })
    .eq('org_id', orgId).eq('id', conexaoId) as Res<unknown>);
}

export async function gravarChamada(admin: SupabaseClient, c: {
  orgId: string; conexaoId: string; ferramenta: string; alvo: string | null; resultado: string;
}): Promise<void> {
  dado('gravarChamada', await admin.from('agente_chamadas').insert({
    org_id: c.orgId, conexao_id: c.conexaoId, ferramenta: c.ferramenta, alvo: c.alvo, resultado: c.resultado,
  }) as Res<unknown>);
}

// ── Pedido de preço (ADR-0214): sempre pela org E pela conexão autenticadas. ──

type Preparado =
  | { pedido_id: string; estado: 'criado' | 'existente' | 'substituiu'; expira_em: string }
  | { estado: 'sem_permissao' }; // a RPC viu, depois da trava, a chave revogada, vencida ou sem a permissão
const reais = (x: number) => x.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Grava (ou devolve/substitui) o pedido pela RPC, com validade de 24 h. Pedido novo avisa no sino cada admin ativo da
 *  loja (categoria `integracao`); `existente` não avisa de novo. Aviso que falha só loga: o pedido já está gravado. */
export async function chamarPreparar(
  admin: SupabaseClient, orgId: string, conexaoId: string, mlb: string, preco: number, foto: unknown,
): Promise<Preparado> {
  const p = dado('pedido.preparar', await admin.rpc('agente_pedido_preparar', {
    p_org: orgId, p_conexao: conexaoId, p_mlb: mlb, p_preco: preco, p_foto: foto, p_validade: '24 hours',
  }) as Res<Preparado>);
  if (!p) throw new Error('agentes.pedido.preparar');
  if (p.estado === 'criado' || p.estado === 'substituiu') {
    try {
      const admins = dado('pedido.admins', await admin.from('profiles').select('id')
        .eq('org_id', orgId).eq('is_active', true).eq('is_admin', true) as Res<{ id: string }[]>) ?? [];
      const texto = `Pedido de preço de um agente: ${mlb} → R$ ${reais(preco)}. Aprove ou recuse em Publicados.`;
      if (admins.length) {
        dado('pedido.notificar', await admin.from('notificacoes').insert(
          admins.map((a) => ({ user_id: a.id, org_id: orgId, categoria: 'integracao', texto })),
        ) as Res<unknown>);
      }
    } catch {
      console.warn('[agentes] pedido: aviso aos administradores falhou');
    }
  }
  return p;
}

type LinhaPedido = {
  id: string; ml_item_id: string; preco_pedido: number; estado: string; criado_em: string; expira_em: string;
  decidido_em: string | null; motivo: string | null; operacao_id: string | null;
};

/** Pedidos da conexão, mais novos primeiro, até 10 (com `id`, só ele). Nunca `foto` nem `decidido_por`. */
export async function lerPedidos(admin: SupabaseClient, orgId: string, conexaoId: string, id: string | null): Promise<LinhaPedido[]> {
  let q = admin.from('agente_pedidos_preco')
    .select('id, ml_item_id, preco_pedido, estado, criado_em, expira_em, decidido_em, motivo, operacao_id')
    .eq('org_id', orgId).eq('conexao_id', conexaoId);
  if (id != null) q = q.eq('id', id);
  const linhas = dado('pedido.ler', await q.order('criado_em', { ascending: false }).limit(10) as Res<LinhaPedido[]>) ?? [];
  return linhas.map((l) => ({ ...l, preco_pedido: Number(l.preco_pedido) }));
}

/** Item do Reajustar gerado na aprovação: o desfecho no ML mora aqui, não no pedido. */
export async function itemDaOperacao(
  admin: SupabaseClient, orgId: string, operacaoId: string, mlb: string,
): Promise<{ status: string; mensagem: string | null } | null> {
  const r = dado('pedido.item', await admin.from('operacoes_massa_itens').select('status, mensagem')
    .eq('org_id', orgId).eq('operacao_id', operacaoId).eq('ml_item_id', mlb).maybeSingle() as Res<{ status: string; mensagem: string | null }>);
  return r ? { status: r.status, mensagem: r.mensagem } : null;
}

/** Nome da org, apelido (`conta_label`) e id da conta ML (id do vendedor, público no ML). O apelido nunca é trocado
 *  pelo id; sem conexão, ambos null. */
export async function lerLoja(admin: SupabaseClient, orgId: string): Promise<{ organizacao: string | null; conta_ml: string | null; conta_ml_id: string | null }> {
  const [org, cx] = await Promise.all([
    admin.from('organizations').select('nome').eq('id', orgId).maybeSingle(),
    admin.from('marketplace_connections').select('conta_label, conta_externa_id')
      .eq('org_id', orgId).eq('canal', 'mercado_livre').maybeSingle(),
  ]);
  const o = dado('loja.org', org as Res<{ nome: string }>);
  const c = dado('loja.conexao', cx as Res<{ conta_label: string | null; conta_externa_id: string | null }>);
  return { organizacao: o?.nome ?? null, conta_ml: c?.conta_label ?? null, conta_ml_id: c?.conta_externa_id ?? null };
}
