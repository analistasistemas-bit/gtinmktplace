// Leitura de estoque para agentes (ADR-0210, Emenda 9): saldos por SKU, última venda e unidades em 30 dias.
// Só leitura. A edge roda com service role (RLS não protege): toda consulta filtra `org_id` explicitamente.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { lerTodasPaginas } from '../ads/campanhas.ts';
import { diaBrt, janela30Dias } from '../notificacoes/gerencial/janelas.ts';
import { lerVendasJanela, type MetricsDb } from '../platform-admin/metrics-repository.ts';
import { ehFaturavel, STATUS_FATURAVEL } from '../platform-admin/sales-summary.ts';

/** Prazo único da chamada, contado da entrada (mesmo estilo de `PRAZO_ADS_MS`). */
export const PRAZO_ESTOQUE_MS = 45_000;

export type LinhaSaldo = {
  codigo: string; codigoPai: string; nome: string | null; cor: string | null; tamanho: string | null;
  /** `null` no kit vinculado: não tem saldo próprio (a conta floor(base / multiplicador) é da camada acima). */
  saldo: number | null; custo: number | null;
  tipo: 'simples' | 'kit_vinculado' | 'kit_variacao';
  /** Kit vinculado: SKU único da família base (`null` se a base não tem exatamente 1 SKU). */
  base: string | null; multiplicador: number | null;
  mlbs: string[];
};

type Res<T> = { data: T[] | null; error: { message: string } | null };
const ler = <T>(rotulo: string, build: (de: number, ate: number) => PromiseLike<unknown>) =>
  lerTodasPaginas<T>(async (de, ate) => {
    const r = await build(de, ate) as Res<T>;
    if (r.error) throw new Error(`estoque.${rotulo}`);
    return r.data ?? [];
  });
const um = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
const num = (x: unknown): number | null => (x == null ? null : Number(x));

type Familia = { id: string; codigo_pai: string; nome_pai: string | null; kit_base_codigo_pai: string | null; kit_multiplicador: number | null };
type Variacao = { familia_id: string; codigo: string; nome: string | null; cor: string | null; tamanho: string | null; estoque: number | null; custo: number | string | null };

/** Saldo por SKU da org. Família canônica por `codigo_pai` = a mais nova (`criado_em desc`), como
 *  `produtos_estoque_resumo` e `resolverOrigemEstoque`. O mesmo SKU em dois `codigo_pai` volta em duas linhas. */
export async function lerSaldos(admin: SupabaseClient, orgId: string): Promise<LinhaSaldo[]> {
  const [familias, variacoes, kitSkus, filhos, pais] = await Promise.all([
    ler<Familia>('familias', (de, ate) => admin.from('familias')
      .select('id, codigo_pai, nome_pai, kit_base_codigo_pai, kit_multiplicador').eq('org_id', orgId)
      .order('criado_em', { ascending: false }).order('id', { ascending: false }).range(de, ate)),
    ler<Variacao>('variacoes', (de, ate) => admin.from('variacoes')
      .select('familia_id, codigo, nome, cor, tamanho, estoque, custo').eq('org_id', orgId).order('id').range(de, ate)),
    ler<{ codigo: string }>('kit_variacao_skus', (de, ate) => admin.from('kit_variacao_skus')
      .select('codigo').eq('org_id', orgId).order('id').range(de, ate)),
    ler<{ sku: string; item_externo_id: string }>('anuncios_externos_itens', (de, ate) => admin.from('anuncios_externos_itens')
      .select('sku, item_externo_id, anuncios_externos!inner(canal, status, org_id)').eq('org_id', orgId)
      .eq('retirado', false).not('item_externo_id', 'is', null)
      .eq('anuncios_externos.org_id', orgId)
      .eq('anuncios_externos.canal', 'mercado_livre').eq('anuncios_externos.status', 'publicado')
      .order('id').range(de, ate)),
    ler<{ item_externo_id: string; codigo_pai: string; variacoes_externas: Record<string, unknown> | null }>('anuncios_externos', (de, ate) =>
      admin.from('anuncios_externos').select('item_externo_id, codigo_pai, variacoes_externas').eq('org_id', orgId)
        .eq('canal', 'mercado_livre').eq('status', 'publicado').not('item_externo_id', 'is', null).order('id').range(de, ate)),
  ]);

  // Ordem já é `criado_em desc`: a primeira de cada `codigo_pai` é a canônica.
  const canonica = new Map<string, Familia>();
  for (const f of familias) if (!canonica.has(f.codigo_pai)) canonica.set(f.codigo_pai, f);
  const porFamilia = new Map<string, Variacao[]>();
  for (const v of variacoes) porFamilia.set(v.familia_id, [...(porFamilia.get(v.familia_id) ?? []), v]);
  const ehKitVariacao = new Set(kitSkus.map((k) => k.codigo));

  const mlbs = new Map<string, Set<string>>();
  const addMlb = (sku: string, mlb: string) => mlbs.set(sku, (mlbs.get(sku) ?? new Set()).add(mlb));
  for (const f of filhos) addMlb(f.sku, f.item_externo_id);
  // Legado: o MLB mora no pai e `variacoes_externas` é o mapa sku -> variação. Produto único: SKU = `codigo_pai` (ADR-0191).
  for (const p of pais) {
    addMlb(p.codigo_pai, p.item_externo_id);
    for (const sku of Object.keys(p.variacoes_externas ?? {})) addMlb(sku, p.item_externo_id);
  }

  const baseDe = (f: Familia): string | null => {
    const skus = f.kit_base_codigo_pai ? porFamilia.get(canonica.get(f.kit_base_codigo_pai)?.id ?? '') ?? [] : [];
    return skus.length === 1 ? skus[0].codigo : null;
  };

  const linhas: LinhaSaldo[] = [];
  for (const f of canonica.values()) {
    const kitVinculado = f.kit_multiplicador != null;
    const base = kitVinculado ? baseDe(f) : null;
    for (const v of porFamilia.get(f.id) ?? []) {
      const tipo = ehKitVariacao.has(v.codigo) ? 'kit_variacao' : kitVinculado ? 'kit_vinculado' : 'simples';
      linhas.push({
        codigo: v.codigo, codigoPai: f.codigo_pai, nome: v.nome ?? f.nome_pai, cor: v.cor, tamanho: v.tamanho,
        saldo: tipo === 'kit_vinculado' ? null : num(v.estoque), custo: num(v.custo), tipo,
        base: tipo === 'kit_vinculado' ? base : null, multiplicador: tipo === 'kit_vinculado' ? Number(f.kit_multiplicador) : null,
        mlbs: [...(mlbs.get(v.codigo) ?? [])].sort(),
      });
    }
  }
  return linhas;
}

/** Última venda faturável por SKU (`max(date_closed)`), regra de `vendas_sku_catalogo`.
 *  ponytail: lê todos os itens faturáveis da org (paginado); se a base crescer demais, vira RPC agregada. */
export async function lerUltimaVenda(admin: SupabaseClient, orgId: string): Promise<Map<string, string>> {
  type Linha = { codigo: string; ml_vendas: { date_closed: string | null } | { date_closed: string | null }[] | null };
  const linhas = await ler<Linha>('ml_vendas_itens', (de, ate) => admin.from('ml_vendas_itens')
    .select('codigo, ml_vendas!inner(date_closed, status, org_id)').eq('org_id', orgId).eq('ml_vendas.org_id', orgId)
    .in('ml_vendas.status', [...STATUS_FATURAVEL]).not('ml_vendas.date_closed', 'is', null)
    .not('codigo', 'is', null).neq('codigo', '').order('id').range(de, ate));
  const out = new Map<string, string>();
  for (const l of linhas) {
    const d = um(l.ml_vendas)?.date_closed;
    if (d && (out.get(l.codigo) ?? '') < d) out.set(l.codigo, d);
  }
  return out;
}

/** Unidades vendidas por SKU nos 30 dias BRT até AGORA (não até ontem); só vendas faturáveis, como `unidadesPorCodigo`. */
export async function lerUnidades30(admin: SupabaseClient, orgId: string, agora: Date): Promise<Map<string, number>> {
  const desde = janela30Dias(diaBrt(agora)).desde;
  const vendas = await lerVendasJanela(admin as unknown as MetricsDb, orgId, { desde, ate: agora.toISOString() });
  const out = new Map<string, number>();
  for (const v of vendas) {
    if (!ehFaturavel(v.status)) continue;
    for (const it of v.itens ?? []) {
      const c = it.codigo?.trim();
      if (c) out.set(c, (out.get(c) ?? 0) + it.quantity);
    }
  }
  return out;
}

/** Corrida contra o prazo absoluto (`ateMs`, epoch ms). Estourou → `{ estado: 'indisponivel' }`; a promessa original segue sem dono. */
export function comPrazo<T>(p: Promise<T>, ateMs: number): Promise<T | { estado: 'indisponivel' }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<{ estado: 'indisponivel' }>((r) => {
    timer = setTimeout(() => r({ estado: 'indisponivel' }), Math.max(0, ateMs - Date.now()));
  });
  return Promise.race([p, limite]).finally(() => clearTimeout(timer));
}
