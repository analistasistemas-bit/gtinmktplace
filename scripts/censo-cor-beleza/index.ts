/**
 * Censo T11 — emenda ADR-0044 (2026-12-02): cor de texto em categoria de Beleza sem atributo de
 * cor. SOMENTE LEITURA no banco (SELECT via `supabase db query --linked`). Segredos vêm de
 * .env.local para o processo e nunca são impressos nem gravados.
 *
 * Etapa A (sem IA): famílias com categoria de todas as orgs, JSON cru de /categories/{id}/attributes
 *   e /categories/{id}, cache Redis (attrs:v2 / catraiz) × API. A regra de recorte é escrita AQUI
 *   (não importa decidirCorBeleza nem parseAtributosSchema) para o censo ser independente do código
 *   medido: raiz MLB1246, sem COLOR/MAIN_COLOR/HAIR_TONE.
 * Etapa B (só afetadas): 1 chamada de IA por família (prompt de produção, fetch direto como em
 *   scripts/censo-descartes — copywriter.ts/client.ts não rodam em Node), slots em slots.json
 *   (reaproveitado); diagnosticarTitulo REAL sem e com coresVetadas.
 *
 * Uso: npx --no-install tsx scripts/censo-cor-beleza/index.ts
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { systemPara, montarUserPrompt, validarTipoProdutoBusca, tamanhosDaGradeCopy, type InputCopy } from '../../supabase/functions/_shared/ai/copywriter-prompt.ts';
import { MODELO_COPY } from '../../supabase/functions/_shared/ai/modelos.ts';
import { diagnosticarTitulo } from '../../supabase/functions/_shared/ai/titulo-pos.ts';
import { TituloInviavelError } from '../../supabase/functions/_shared/ai/titulo-montar.ts';
import { ORDEM_LEITURA, SLOTS_VAZIOS, type SlotTitulo, type TituloSlots } from '../../supabase/functions/_shared/ai/titulo-slots.ts';
import { ehCorIndefinida } from '../../supabase/functions/_shared/cor/indefinida.ts';
import { extrairCorDeVariacao, extrairCorECodigo } from '../../supabase/functions/_shared/cor/extrair.ts';
import { ehFamiliaDeKit } from '../../supabase/functions/_shared/kit-variacao/familia-kit.ts';

const DIR = dirname(fileURLToPath(import.meta.url));
const RAIZ_PROJETO = join(DIR, '..', '..');
const SLOTS_JSON = join(DIR, 'slots.json');
const RESULTADO_MD = join(DIR, 'resultado.md');
const MODELO = process.env.MODELO ?? MODELO_COPY;
const LIMITE_AFETADAS = 80;
const RAIZ_BELEZA = 'MLB1246';
const IDS_COR = ['COLOR', 'MAIN_COLOR', 'HAIR_TONE'];

// Segredos: só as 3 chaves, só para o processo.
for (const linha of readFileSync(join(RAIZ_PROJETO, '.env.local'), 'utf8').split('\n')) {
  const m = /^\s*(OPENROUTER_API_KEY|UPSTASH_REDIS_REST_URL|UPSTASH_REDIS_REST_TOKEN)\s*=\s*(.*)\s*$/.exec(linha);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

type Var = {
  id: string; codigo: string; nome: string | null; cor: string | null; cor_origem: string | null;
  tamanho: string | null; excluida_da_publicacao: boolean | null; preco: number | string;
};
type Fam = {
  org: string; id: string; codigo_pai: string; nome_pai: string; descricao_pai: string | null;
  unidade: string | null; fornecedor: string | null; genero: string | null; operacao: string | null;
  categoria_ml_id: string; ml_item_id: string | null; titulo_ml: string | null;
  kit_multiplicador: number | null; kit_variacao_pedido: string | null; total_variacoes: number;
  variacoes: Var[];
};

function sql<T = Record<string, unknown>>(consulta: string): T[] {
  const arq = join(tmpdir(), `censo-cor-beleza-${process.pid}.sql`);
  writeFileSync(arq, consulta);
  const out = execFileSync('supabase', ['db', 'query', '--linked', '-f', arq], {
    cwd: RAIZ_PROJETO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  });
  return JSON.parse(out).rows;
}

async function getJson<T = unknown>(url: string, tentativas = 3): Promise<T | null> {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (r.ok) return (await r.json()) as T;
      if (r.status === 404) return null;
    } catch { /* tenta de novo */ }
    await new Promise((res) => setTimeout(res, 500 * (i + 1)));
  }
  return null;
}

/** undefined = Redis indisponível (sem credencial ou erro); null = chave ausente. */
async function redisGet(chave: string): Promise<string | null | undefined> {
  const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: tok } = process.env;
  if (!url || !tok) return undefined;
  try {
    const r = await fetch(`${url}/get/${encodeURIComponent(chave)}`, { headers: { Authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return undefined;
    return ((await r.json()) as { result: string | null }).result;
  } catch { return undefined; }
}

const efetiva = (c: string | null) => !ehCorIndefinida(c);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

type Cat = {
  raiz: string | null; idsCor: string[] | null;
  cacheRaiz: string | null | 'sem-redis'; cacheIdsCor: string[] | null | 'sem-redis';
  divergencia: string[];
};

async function lerCategoria(id: string): Promise<Cat> {
  const [attrs, cat] = await Promise.all([
    getJson<Array<{ id?: string }>>(`https://api.mercadolibre.com/categories/${id}/attributes`),
    getJson<{ path_from_root?: Array<{ id?: string }> }>(`https://api.mercadolibre.com/categories/${id}`),
  ]);
  const idsCor = Array.isArray(attrs) ? IDS_COR.filter((x) => attrs.some((a) => a?.id === x)) : null;
  const raiz: string | null = cat?.path_from_root?.[0]?.id ?? null;
  const cA = await redisGet(`attrs:v2:${id}`);
  const cR = await redisGet(`catraiz:${id}`);
  let cacheIdsCor: Cat['cacheIdsCor'] = 'sem-redis';
  if (cA !== undefined) {
    try { cacheIdsCor = cA === null ? null : IDS_COR.filter((x) => (JSON.parse(cA) as Array<{ id: string }>).some((a) => a.id === x)); }
    catch { cacheIdsCor = null; }
  }
  const cacheRaiz: Cat['cacheRaiz'] = cR === undefined ? 'sem-redis' : cR;
  const divergencia: string[] = [];
  if (Array.isArray(cacheIdsCor) && idsCor && cacheIdsCor.join() !== idsCor.join()) divergencia.push(`attrs:v2 cache=[${cacheIdsCor}] API=[${idsCor}]`);
  if (cA && cacheIdsCor === null) divergencia.push('attrs:v2 cache ilegível');
  if (cR && cacheRaiz !== 'sem-redis' && raiz && cacheRaiz !== raiz) divergencia.push(`catraiz cache=${cacheRaiz} API=${raiz}`);
  return { raiz, idsCor, cacheRaiz, cacheIdsCor, divergencia };
}

const recorte = (c: Cat) => c.raiz === RAIZ_BELEZA && c.idsCor !== null && c.idsCor.length === 0;

function coresEfetivas(f: Fam): string[] {
  return [...new Set(f.variacoes.map((v) => v.cor).filter((c): c is string => !!c && efetiva(c)))];
}
/** Mesma ordem do worker (process-familia, passo 3): extrairCorECodigo → extrairCorDeVariacao. */
function candidatas(f: Fam): string[] {
  const ef = coresEfetivas(f);
  if (ef.length === 1) return ef;
  if (ef.length > 1) return [];
  const ex = new Set(f.variacoes.filter((v) => !efetiva(v.cor)).map((v) => {
    const cc = extrairCorECodigo(v.nome ?? '');
    return cc ? `${cc.cor} ${cc.codigo}` : extrairCorDeVariacao(v.nome, f.nome_pai);
  }).filter((c): c is string => !!c));
  return ex.size === 1 ? [...ex] : [];
}
/** Decisão A (2026-12-02): cor com código ("Rosa 12") não é vetada — igual a decidirCorBeleza. */
const candidataVetavel = (f: Fam) => { const c = candidatas(f); return c.length === 1 && !/\d/.test(c[0]); };
const mudaCampo = (f: Fam) => f.operacao === 'CREATE' && f.variacoes.length === 1
  && f.variacoes[0].cor_origem === 'descricao' && efetiva(f.variacoes[0].cor);

const SCHEMA_COPY = {
  name: 'copy_anuncio',
  schema: {
    type: 'object',
    properties: {
      titulo_slots: { type: 'object', properties: Object.fromEntries(ORDEM_LEITURA.map((s) => [s, { type: 'string' }])), required: [...ORDEM_LEITURA], additionalProperties: false },
      descricao: { type: 'string' }, tipo_produto_busca: { type: 'string' }, termos_com_risco: { type: 'array', items: { type: 'string' } },
    },
    required: ['titulo_slots', 'descricao', 'tipo_produto_busca', 'termos_com_risco'], additionalProperties: false,
  },
  strict: true,
} as const;

const inputCopy = (f: Fam): InputCopy => ({
  nome: f.nome_pai, descricao_detalhado: f.descricao_pai ?? '', unidade: f.unidade, genero: f.genero,
  variacoes: f.variacoes.map((v) => ({ codigo: v.codigo, cor: v.cor, preco: Number(v.preco), nome: v.nome, tamanho: v.tamanho, excluida_da_publicacao: !!v.excluida_da_publicacao })),
});

type Slots = { tituloSlots: TituloSlots; tipoProdutoBusca: string };
async function gerar(f: Fam): Promise<Slots> {
  const input = inputCopy(f);
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODELO, temperature: 0.4, messages: [{ role: 'system', content: systemPara(input) }, { role: 'user', content: montarUserPrompt(input) }], response_format: { type: 'json_schema', json_schema: SCHEMA_COPY } }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!r.ok) throw new Error(`OpenRouter ${r.status}`);
  const conteudo = (await r.json()).choices?.[0]?.message?.content;
  if (!conteudo) throw new Error('resposta vazia');
  const p = JSON.parse(conteudo) as { titulo_slots: Partial<Record<SlotTitulo, unknown>>; tipo_produto_busca: string };
  const tituloSlots = { ...SLOTS_VAZIOS };
  for (const s of ORDEM_LEITURA) tituloSlots[s] = p.titulo_slots?.[s] == null ? '' : String(p.titulo_slots[s]);
  return { tituloSlots, tipoProdutoBusca: validarTipoProdutoBusca(p.tipo_produto_busca, input.nome, input.descricao_detalhado) };
}

type Saida = { titulo: string | null; erro?: string; descartes: string[] };
function rodar(f: Fam, s: Slots, vetadas: string[]): Saida {
  try {
    const d = diagnosticarTitulo(s.tituloSlots, {
      nomePai: f.nome_pai, descricaoPai: f.descricao_pai ?? '', tipoProdutoBusca: s.tipoProdutoBusca,
      cores: coresEfetivas(f), fornecedor: f.fornecedor, genero: f.genero,
      grade: tamanhosDaGradeCopy(inputCopy(f).variacoes) !== null,
      ...(vetadas.length ? { coresVetadas: vetadas } : {}),
    });
    return { titulo: d.titulo, descartes: d.descartes.map((x) => `${x.slot}: "${x.de}" -> "${x.para}" (${x.etapa})`) };
  } catch (e) {
    if (e instanceof TituloInviavelError) return { titulo: null, erro: `TituloInviavelError: ${(e as Error).message}`, descartes: [] };
    throw e;
  }
}

async function main() {
  // ── Etapa A ──
  const linhas = sql<Fam>(`
    select o.nome as org, f.id, f.codigo_pai, f.nome_pai, f.descricao_pai, f.unidade, f.fornecedor, f.genero,
           f.operacao, f.categoria_ml_id, f.ml_item_id, f.titulo_ml, f.kit_multiplicador, f.kit_variacao_pedido,
           (select count(*) from variacoes v where v.familia_id = f.id)::int as total_variacoes,
           coalesce((select json_agg(json_build_object('id', v.id, 'codigo', v.codigo, 'nome', v.nome, 'cor', v.cor,
             'cor_origem', v.cor_origem, 'tamanho', v.tamanho, 'excluida_da_publicacao', v.excluida_da_publicacao, 'preco', v.preco) order by v.codigo)
             from variacoes v where v.familia_id = f.id), '[]'::json) as variacoes
    from familias f join organizations o on o.id = f.org_id
    where f.categoria_ml_id is not null
    order by o.nome, f.codigo_pai`);
  console.log(`Famílias com categoria: ${linhas.length}`);

  const catIds = [...new Set(linhas.map((f) => f.categoria_ml_id))];
  const cats = new Map<string, Cat>();
  for (let i = 0; i < catIds.length; i += 8) {
    await Promise.all(catIds.slice(i, i + 8).map(async (id) => cats.set(id, await lerCategoria(id))));
  }
  const semRedis = [...cats.values()].some((c) => c.cacheRaiz === 'sem-redis');
  const catIlegiveis = catIds.filter((id) => cats.get(id)!.raiz === null || cats.get(id)!.idsCor === null);
  console.log(`Categorias distintas: ${catIds.length}; ilegíveis na API: ${catIlegiveis.length}${semRedis ? '; Redis indisponível' : ''}`);

  const cat = (f: Fam) => cats.get(f.categoria_ml_id)!;
  const afetadas = linhas.filter((f) => recorte(cat(f)) && candidataVetavel(f));
  const controle = linhas.filter((f) => recorte(cat(f)) && f.variacoes.some((v) => v.cor === 'Outra' && v.cor_origem === 'vision'));
  // Cor única candidata que ficou fora do recorte: só interessa se a raiz é Beleza (COLOR/HAIR_TONE) ou a categoria é ilegível.
  const foraDoRecorte = linhas.filter((f) => !recorte(cat(f)) && candidatas(f).length === 1 && (cat(f).raiz === RAIZ_BELEZA || cat(f).raiz === null || cat(f).idsCor === null));
  console.log(`Com cor: ${linhas.filter((f) => coresEfetivas(f).length > 0).length} | afetadas: ${afetadas.length} | controle: ${controle.length}`);
  if (afetadas.length > LIMITE_AFETADAS) {
    console.log(`PARADO: ${afetadas.length} afetadas > ${LIMITE_AFETADAS}. Nenhuma chamada de IA feita.`);
    for (const f of afetadas) console.log(`  ${f.org} ${f.codigo_pai} ${f.categoria_ml_id}`);
    return;
  }

  // ── Etapa B ──
  const slots: Record<string, Slots> = existsSync(SLOTS_JSON) ? JSON.parse(readFileSync(SLOTS_JSON, 'utf8')) : {};
  const falhas: string[] = [];
  const faltam = afetadas.filter((f) => !slots[f.id]);
  console.log(`Chamadas de IA: ${faltam.length} (modelo ${MODELO})`);
  for (let i = 0; i < faltam.length; i += 5) {
    await Promise.all(faltam.slice(i, i + 5).map(async (f) => {
      try { slots[f.id] = await gerar(f); } catch (e) { falhas.push(`${f.org} ${f.codigo_pai}: ${(e as Error).message}`); }
    }));
    writeFileSync(SLOTS_JSON, JSON.stringify(slots, null, 1));
  }
  writeFileSync(SLOTS_JSON, JSON.stringify(slots, null, 1));

  const tabela = afetadas.map((f) => {
    const s = slots[f.id];
    const cand = candidatas(f);
    return { f, cand: cand[0], antes: s ? rodar(f, s, []) : null, depois: s ? rodar(f, s, cand) : null, muda: mudaCampo(f) };
  });

  // ── Bloqueios ──
  const bloq: string[] = [];
  const nome = (f: Fam) => `${f.org} / ${f.codigo_pai}`;
  for (const id of catIlegiveis) bloq.push(`Categoria ilegível na API (recorte indeterminado): ${id}`);
  // foraDoRecorte (Beleza com COLOR/HAIR_TONE etc.) NÃO é afetada: a regra não os toca. Vai só para
  // a seção informativa; categoria ilegível (raiz/atributos desconhecidos) já é bloqueio acima.
  for (const { f, muda } of tabela) {
    if (muda && (f.variacoes.length > 1 || f.operacao !== 'CREATE' || f.variacoes[0].cor_origem === 'manual')) bloq.push(`Campo mudando fora da regra: ${nome(f)}`);
    if (ehFamiliaDeKit(f)) bloq.push(`Kit afetado: ${nome(f)}`);
    if (cat(f).divergencia.length) bloq.push(`Divergência cache × API em ${f.categoria_ml_id} (${nome(f)}): ${cat(f).divergencia.join('; ')}`);
  }
  for (const f of controle) if (mudaCampo(f)) bloq.push(`Controle (Outra/vision) com campo mudando: ${nome(f)}`);
  for (const f of falhas) bloq.push(`Falha de IA: ${f}`);
  for (const l of tabela) if (l.depois && l.depois.titulo == null) bloq.push(`Título depois inviável: ${nome(l.f)} — ${l.depois.erro}`);
  const orgs = [...new Set(linhas.map((f) => f.org))];
  for (const org of orgs) {
    const todas = linhas.filter((f) => f.org === org);
    const novos = tabela.filter((l) => l.f.org === org && l.depois?.titulo);
    for (const l of novos) {
      const t = norm(l.depois!.titulo!);
      const igual = todas.find((o) => o.id !== l.f.id && o.titulo_ml && norm(o.titulo_ml) === t);
      if (igual) bloq.push(`Colisão com titulo_ml existente (${org}): ${l.f.codigo_pai} × ${igual.codigo_pai} — "${l.depois!.titulo}"`);
      const outro = novos.find((o) => o.f.id > l.f.id && norm(o.depois!.titulo!) === t);
      if (outro) bloq.push(`Colisão entre títulos novos (${org}): ${l.f.codigo_pai} × ${outro.f.codigo_pai} — "${l.depois!.titulo}"`);
    }
  }
  const obs = tabela.filter(({ f, muda }) => !muda && f.variacoes.some((v) => v.cor_origem === 'descricao' && efetiva(v.cor)))
    .map(({ f }) => `${nome(f)}: operação ${f.operacao}, ${f.variacoes.length} variação(ões) — título muda, campo permanece`);

  // ── Saída ──
  const esc = (s: string | null | undefined) => (s ?? '').replace(/\|/g, '\\|');
  const md: string[] = [
    '# Censo T11 — cor de texto em Beleza sem atributo de cor',
    '',
    `Gerado em ${new Date().toISOString().slice(0, 10)}. Modelo de IA: ${MODELO}. Somente leitura. Recorte: raiz ${RAIZ_BELEZA} sem ${IDS_COR.join('/')}.`,
    `Famílias com categoria: ${linhas.length}; categorias distintas: ${catIds.length}.${semRedis ? ' Redis indisponível: sem comparação de cache.' : ' Cache Redis comparado com a API.'}`,
    '',
  ];
  for (const org of orgs) {
    const fs = linhas.filter((f) => f.org === org);
    const af = tabela.filter((l) => l.f.org === org);
    md.push(`## ${org}`, '', `- Famílias com categoria: ${fs.length}`, `- Famílias com cor: ${fs.filter((f) => coresEfetivas(f).length > 0).length}`, `- Afetadas: ${af.length}`, '');
    if (!af.length) continue;
    md.push('| Família | Categoria | Publicado? | Cor / origem | Campo muda? | Título atual (titulo_ml) | Título antes | Título depois |', '|---|---|---|---|---|---|---|---|');
    for (const { f, cand, antes, depois, muda } of af) {
      const origem = [...new Set(f.variacoes.filter((v) => efetiva(v.cor)).map((v) => v.cor_origem ?? '—'))].join(',') || 'nome (reextraída)';
      md.push(`| ${esc(f.codigo_pai)} ${esc(f.nome_pai)} | ${f.categoria_ml_id} | ${f.ml_item_id ? 'sim' : 'não'} | ${esc(cand)} / ${origem} | ${muda ? 'sim' : 'não'} | ${esc(f.titulo_ml) || '—'} | ${esc(antes?.titulo ?? antes?.erro ?? 'sem IA')} | ${esc(depois?.titulo ?? depois?.erro ?? 'sem IA')} |`);
    }
    md.push('');
  }
  md.push('## Controle (variação Outra/vision em categoria sem cor — campo não muda)', '');
  md.push(controle.length ? controle.map((f) => `- ${nome(f)} ${f.nome_pai}: campo muda = ${mudaCampo(f) ? 'SIM (bloqueio)' : 'não'}`).join('\n') : 'Nenhuma família no recorte com Outra/vision.', '');
  md.push('## Descartes do pipeline (com veto)', '');
  for (const { f, depois } of tabela) if (depois?.descartes.length) md.push(`- ${nome(f)}: ${depois.descartes.join(' | ')}`);
  md.push('', '## Observações (campo não muda, título muda)', '', obs.length ? obs.map((o) => `- ${o}`).join('\n') : 'Nenhuma.', '');
  const fora = new Map<string, number>();
  for (const f of foraDoRecorte) fora.set(`${f.org} ${f.categoria_ml_id} (raiz ${cat(f).raiz}, atributos de cor [${cat(f).idsCor}])`, (fora.get(`${f.org} ${f.categoria_ml_id} (raiz ${cat(f).raiz}, atributos de cor [${cat(f).idsCor}])`) ?? 0) + 1);
  md.push('## Cor única fora do recorte (não afetadas: regra não se aplica)', '', fora.size ? [...fora].map(([k, n]) => `- ${k}: ${n} família(s)`).join('\n') : 'Nenhuma.', '');
  md.push('## Bloqueios', '', bloq.length ? bloq.map((b) => `- ${b}`).join('\n') : 'Nenhum.', '');
  writeFileSync(RESULTADO_MD, md.join('\n'));
  console.log(`\nresultado.md escrito. Bloqueios: ${bloq.length}`);
  for (const b of bloq) console.log(`BLOQUEIO: ${b}`);
  for (const org of orgs) console.log(`${org}: categoria=${linhas.filter((f) => f.org === org).length} com cor=${linhas.filter((f) => f.org === org && coresEfetivas(f).length > 0).length} afetadas=${tabela.filter((l) => l.f.org === org).length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
