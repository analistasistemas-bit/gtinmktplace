/**
 * Censo da Task 4 (ADR-0213): título de cosmético pelo nome da planilha × título atual do pipeline.
 * SOMENTE LEITURA (SELECT via `supabase db query --linked`; ML só GET público). Segredos vêm de
 * .env.local para o processo e nunca são impressos nem gravados.
 *
 * Ramo = categoria Beleza sem COLOR/MAIN_COLOR (ehRamoBeleza de produção), família não-kit e sem grade.
 * IA (prompt de produção) só para famílias do ramo, teto 400, cache em slots.json. "Atual" = o que o
 * worker faz hoje (diagnosticarTitulo com coresVetadas de decidirCorBeleza); "novo" = tituloBeleza ou,
 * se null, o atual.
 *
 * Uso: npx --no-install tsx scripts/censo-titulo-beleza/index.ts
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { systemPara, montarUserPrompt, validarTipoProdutoBusca, tamanhosDaGradeCopy, type InputCopy } from '../../supabase/functions/_shared/ai/copywriter-prompt.ts';
import { MODELO_COPY } from '../../supabase/functions/_shared/ai/modelos.ts';
import { diagnosticarTitulo } from '../../supabase/functions/_shared/ai/titulo-pos.ts';
import { tituloBeleza } from '../../supabase/functions/_shared/ai/titulo-beleza.ts';
import { TituloInviavelError } from '../../supabase/functions/_shared/ai/titulo-montar.ts';
import { ORDEM_LEITURA, SLOTS_VAZIOS, type SlotTitulo, type TituloSlots } from '../../supabase/functions/_shared/ai/titulo-slots.ts';
import { parseAtributosSchema } from '../../supabase/functions/_shared/categoria/schema.ts';
import { coresCandidatas, decidirCorBeleza, ehRamoBeleza } from '../../supabase/functions/_shared/cor/decisao-beleza.ts';
import { ehCorIndefinida } from '../../supabase/functions/_shared/cor/indefinida.ts';
import { ehFamiliaDeKit } from '../../supabase/functions/_shared/kit-variacao/familia-kit.ts';

const DIR = dirname(fileURLToPath(import.meta.url));
const RAIZ_PROJETO = join(DIR, '..', '..');
const SLOTS_JSON = join(DIR, 'slots.json');
const RESULTADO_MD = join(DIR, 'resultado.md');
const MODELO = process.env.MODELO ?? MODELO_COPY;
const TETO_IA = 400;

// Segredos: só a chave da IA, só para o processo.
for (const linha of readFileSync(join(RAIZ_PROJETO, '.env.local'), 'utf8').split('\n')) {
  const m = /^\s*(OPENROUTER_API_KEY)\s*=\s*(.*)\s*$/.exec(linha);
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
  const arq = join(tmpdir(), `censo-titulo-beleza-${process.pid}.sql`);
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

const efetiva = (c: string | null) => !ehCorIndefinida(c);

type Cat = { raiz: string | null; schema: ReturnType<typeof parseAtributosSchema> | null };
async function lerCategoria(id: string): Promise<Cat> {
  const [attrs, cat] = await Promise.all([
    getJson<unknown>(`https://api.mercadolibre.com/categories/${id}/attributes`),
    getJson<{ path_from_root?: Array<{ id?: string }> }>(`https://api.mercadolibre.com/categories/${id}`),
  ]);
  return { raiz: cat?.path_from_root?.[0]?.id ?? null, schema: Array.isArray(attrs) ? parseAtributosSchema(attrs) : null };
}

function coresEfetivas(f: Fam): string[] {
  return [...new Set(f.variacoes.map((v) => v.cor).filter((c): c is string => !!c && efetiva(c)))];
}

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

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Título de hoje com a cor vetada como o worker (decidirCorBeleza), mesmos args do process-familia. */
function tituloAtual(f: Fam, s: Slots, c: Cat): { titulo: string | null; erro?: string } {
  const schema = c.schema ?? [];
  const cores = coresEfetivas(f);
  const candidatas = coresCandidatas(cores, f.variacoes, f.nome_pai);
  const decisao = candidatas.length ? decidirCorBeleza({ schema, raizId: c.raiz, operacao: f.operacao, candidatas, variacoes: f.variacoes }) : { coresVetadas: [] as string[] };
  try {
    return { titulo: diagnosticarTitulo(s.tituloSlots, {
      nomePai: f.nome_pai, descricaoPai: f.descricao_pai ?? '', tipoProdutoBusca: s.tipoProdutoBusca,
      cores, coresVetadas: decisao.coresVetadas, fornecedor: f.fornecedor, genero: f.genero, grade: false,
    }).titulo };
  } catch (e) {
    if (e instanceof TituloInviavelError) return { titulo: null, erro: `inviável: ${e.message}` };
    throw e;
  }
}

async function main() {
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
  const orgIds = sql<{ id: string; nome: string }>('select id, nome from organizations');
  const protegidas = orgIds.filter((o) => /avil|zaven/i.test(o.nome));
  console.log(`Famílias com categoria: ${linhas.length}; orgs protegidas (Avil/Zaven): ${protegidas.map((o) => `${o.id}`).join(', ') || 'nenhuma'}`);

  const catIds = [...new Set(linhas.map((f) => f.categoria_ml_id))];
  const cats = new Map<string, Cat>();
  for (let i = 0; i < catIds.length; i += 8) await Promise.all(catIds.slice(i, i + 8).map(async (id) => cats.set(id, await lerCategoria(id))));
  const ilegiveis = catIds.filter((id) => cats.get(id)!.raiz === null || cats.get(id)!.schema === null);
  console.log(`Categorias: ${catIds.length}; ilegíveis: ${ilegiveis.length}`);

  const grade = (f: Fam) => tamanhosDaGradeCopy(inputCopy(f).variacoes) !== null;
  const noRamo = linhas.filter((f) => { const c = cats.get(f.categoria_ml_id)!; return ehRamoBeleza(c.schema ?? [], c.raiz) && !ehFamiliaDeKit(f) && !grade(f); });
  console.log(`No ramo: ${noRamo.length}`);
  if (noRamo.length > TETO_IA) { console.log(`PARADO: ${noRamo.length} > ${TETO_IA}. Nenhuma chamada de IA.`); return; }

  const slots: Record<string, Slots> = existsSync(SLOTS_JSON) ? JSON.parse(readFileSync(SLOTS_JSON, 'utf8')) : {};
  const falhas: string[] = [];
  const faltam = noRamo.filter((f) => !slots[f.id]);
  console.log(`Chamadas de IA: ${faltam.length} (modelo ${MODELO})`);
  for (let i = 0; i < faltam.length; i += 5) {
    await Promise.all(faltam.slice(i, i + 5).map(async (f) => {
      try { slots[f.id] = await gerar(f); } catch (e) { falhas.push(`${f.org} ${f.codigo_pai}: ${(e as Error).message}`); }
    }));
    writeFileSync(SLOTS_JSON, JSON.stringify(slots, null, 1));
  }

  const tabela = noRamo.filter((f) => slots[f.id]).map((f) => {
    const s = slots[f.id];
    const atual = tituloAtual(f, s, cats.get(f.categoria_ml_id)!);
    const novo = tituloBeleza(f.nome_pai, { descricaoPai: f.descricao_pai ?? '', produto: s.tituloSlots.produto, medida: s.tituloSlots.medida });
    return { f, atual, novo, final: novo ?? atual.titulo };
  });
  const muda = (l: (typeof tabela)[number]) => l.novo !== null && l.novo !== l.atual.titulo;

  const bloq: string[] = [];
  for (const id of ilegiveis) bloq.push(`Categoria ilegível na API (recorte indeterminado): ${id}`);
  for (const l of tabela) if (protegidas.some((o) => o.nome === l.f.org)) bloq.push(`Família de ${l.f.org} no ramo: ${l.f.codigo_pai}${muda(l) ? ' (e o título MUDA)' : ''}`);
  for (const x of falhas) bloq.push(`Falha de IA: ${x}`);
  // Colisão em que o título novo é o atual nos dois lados já existe hoje: informativa, não bloqueia.
  const mesmo = (l: (typeof tabela)[number]) => l.novo !== null && l.atual.titulo !== null && norm(l.novo) === norm(l.atual.titulo);
  const pre: string[] = [];
  const registra = (chave: string, preExistente: boolean, texto: string) => {
    const lista = preExistente ? pre : bloq;
    if (!lista.includes(`${texto}`) && !colisoes.has(chave)) { colisoes.add(chave); lista.push(texto); }
  };
  const colisoes = new Set<string>();
  for (const l of tabela) {
    if (l.novo === null) continue;
    for (const o of linhas) {
      if (o.id === l.f.id || o.org !== l.f.org) continue;
      const lo = tabela.find((x) => x.f.id === o.id);
      const chave = [l.f.id, o.id].sort().join('|');
      if (lo && lo.novo !== null && norm(lo.novo) === norm(l.novo)) {
        registra(`n${chave}`, mesmo(l) && mesmo(lo), `Colisão entre títulos novos (${l.f.org}): ${l.f.codigo_pai} × ${o.codigo_pai}`);
      } else if (o.titulo_ml && norm(o.titulo_ml) === norm(l.novo)) {
        registra(`t${chave}`, lo ? mesmo(l) && mesmo(lo) : mesmo(l), `Colisão com titulo_ml existente (${l.f.org}): ${l.f.codigo_pai} × ${o.codigo_pai}`);
      }
    }
  }

  const marcaRemovida = (l: (typeof tabela)[number]) => /hair\s?fl(?:y|ay)/i.test(l.atual.titulo ?? '') && !/hair\s?fl(?:y|ay)/i.test(l.novo ?? '');
  const esc = (s: string | null | undefined) => (s ?? '').replace(/\|/g, '\\|');
  const orgs = [...new Set(linhas.map((f) => f.org))];
  const md: string[] = ['# Censo do título de cosmético (ADR-0213)', '', `Gerado em ${new Date().toISOString().slice(0, 10)}. Modelo de IA: ${MODELO}. Somente leitura.`,
    `Orgs protegidas (id): ${protegidas.map((o) => `${o.nome} = ${o.id}`).join('; ') || 'nenhuma'}`, ''];
  for (const org of orgs) {
    const t = tabela.filter((l) => l.f.org === org);
    const ch = t.filter(muda);
    md.push(`## ${org}`, '', `- Famílias com categoria: ${linhas.filter((f) => f.org === org).length}`, `- No ramo: ${t.length}`, `- Título muda: ${ch.length}`, `- tituloBeleza null (cai no atual): ${t.filter((l) => l.novo === null).length}`);
    if (/hairfl/i.test(org)) md.push(`- marca removida do título: ${ch.filter(marcaRemovida).length}`);
    md.push('');
    if (ch.length) {
      md.push('| Família | Categoria | Publicado? | Atual | Novo |', '|---|---|---|---|---|');
      for (const l of ch) md.push(`| ${esc(l.f.codigo_pai)} ${esc(l.f.nome_pai)} | ${l.f.categoria_ml_id} | ${l.f.ml_item_id ? 'sim' : 'não'} | ${esc(l.atual.titulo ?? l.atual.erro)} | ${esc(l.novo)} |`);
      md.push('');
    }
    const nulos = t.filter((l) => l.novo === null);
    if (nulos.length) md.push('Caíram em null:', '', ...nulos.map((l) => `- ${l.f.codigo_pai} ${l.f.nome_pai} -> atual: ${l.atual.titulo ?? l.atual.erro}`), '');
  }
  md.push('## Colisões pré-existentes (título novo = atual nos dois lados)', '', pre.length ? pre.map((b) => `- ${b}`).join('\n') : 'Nenhuma.', '');
  md.push('## BLOQUEIO', '', bloq.length ? bloq.map((b) => `- ${b}`).join('\n') : 'Nenhum (Avil e Zaven com 0 famílias no ramo).', '');
  writeFileSync(RESULTADO_MD, md.join('\n'));
  console.log(`\nresultado.md escrito. Bloqueios: ${bloq.length}`);
  for (const b of bloq) console.log(`BLOQUEIO: ${b}`);
  for (const org of orgs) { const t = tabela.filter((l) => l.f.org === org); console.log(`${org}: categoria=${linhas.filter((f) => f.org === org).length} ramo=${t.length} muda=${t.filter(muda).length} null=${t.filter((l) => l.novo === null).length} marcaRemovida=${t.filter(muda).filter(marcaRemovida).length}`); }
  console.log(`IA chamadas feitas: ${faltam.length - falhas.length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
