// Leitura de estoque para agentes (ADR-0210, Emenda 9): núcleo puro das ferramentas. Só banco, nada do Mercado Livre.
// Tudo que chega já é da organização da conexão (`lerSaldos` fecha no `org_id`). Texto nunca escolhe produto sozinho.
import { casador, palavras } from './busca.ts';
import { classificarIdentificador, type DepsAlvo } from './alvo.ts';
import type { LinhaSaldo } from './estoque-io.ts';
import { diaBrt, janela30Dias } from '../notificacoes/gerencial/janelas.ts';

export type LinhaProduto = {
  codigo: string; codigo_pai: string; nome: string | null; cor: string | null; tamanho: string | null;
  tipo: LinhaSaldo['tipo']; saldo: number | null; mlbs: string[];
  anomalia?: 'saldo_negativo';
  /** Kit vinculado: o saldo vem da base (SKU) e é compartilhado com ela. */
  compartilhado_com?: string;
};
export type CandidatoEstoque = { codigo_pai: string; nome: string | null; skus: string[] };
export type RespostaProduto =
  | { estado: 'ok'; saldo_origem: 'casa'; linhas: LinhaProduto[]; lista_cortada: boolean }
  | { estado: 'candidatos'; candidatos: CandidatoEstoque[]; lista_cortada: boolean }
  | { estado: 'nao_encontrado' };

const MAX_IDENTIFICADOR = 200;
const MIN_TEXTO = 3;
const MAX_CANDIDATOS = 10;
const MAX_SKUS = 20;
const MAX_LINHAS = 60;
const NADA: RespostaProduto = { estado: 'nao_encontrado' };

/** Saldo mostrado: simples e kit com variação, o do SKU; kit vinculado, floor(base / multiplicador), nunca abaixo de 0. */
function saldoDe(l: LinhaSaldo, porCodigo: Map<string, LinhaSaldo>): number | null {
  if (l.tipo !== 'kit_vinculado') return l.saldo;
  const base = l.base ? porCodigo.get(l.base)?.saldo : null;
  if (base == null || !l.multiplicador) return null;
  return Math.max(0, Math.floor(base / l.multiplicador));
}

function linhaProduto(l: LinhaSaldo, porCodigo: Map<string, LinhaSaldo>): LinhaProduto {
  const saldo = saldoDe(l, porCodigo);
  return {
    codigo: l.codigo, codigo_pai: l.codigoPai, nome: l.nome, cor: l.cor, tamanho: l.tamanho, tipo: l.tipo, saldo,
    mlbs: l.mlbs.slice(0, MAX_LINHAS),
    ...(saldo != null && saldo < 0 ? { anomalia: 'saldo_negativo' as const } : {}),
    ...(l.tipo === 'kit_vinculado' && l.base ? { compartilhado_com: l.base } : {}),
  };
}

/** Achados de um ou mais produtos: um só `codigo_pai` → saldos; mais de um → candidatos (nunca escolhe). */
function responder(achadas: LinhaSaldo[], todas: LinhaSaldo[]): RespostaProduto {
  if (!achadas.length) return NADA;
  const pais = new Map<string, LinhaSaldo[]>();
  for (const l of achadas) pais.set(l.codigoPai, [...(pais.get(l.codigoPai) ?? []), l]);
  if (pais.size > 1) {
    const lista = [...pais];
    return {
      estado: 'candidatos',
      candidatos: lista.slice(0, MAX_CANDIDATOS).map(([codigo_pai, ls]) => ({
        codigo_pai, nome: ls[0].nome, skus: ls.slice(0, MAX_SKUS).map((l) => l.codigo),
      })),
      lista_cortada: lista.length > MAX_CANDIDATOS || lista.some(([, ls]) => ls.length > MAX_SKUS),
    };
  }
  const porCodigo = new Map<string, LinhaSaldo>();
  for (const l of todas) if (!porCodigo.has(l.codigo)) porCodigo.set(l.codigo, l);
  return {
    estado: 'ok', saldo_origem: 'casa', lista_cortada: achadas.length > MAX_LINHAS,
    linhas: achadas.slice(0, MAX_LINHAS).map((l) => linhaProduto(l, porCodigo)),
  };
}

/** SKU, MLB, MLBU, família do ML ou palavras do nome, cor ou tamanho. MLBU e família saem dos vínculos do banco
 *  (`resolver.vinculos`, já fechado na organização); nada vai ao Mercado Livre. */
export async function estoqueProduto(
  identificador: string, linhas: LinhaSaldo[], resolver: Pick<DepsAlvo, 'vinculos'>,
): Promise<RespostaProduto> {
  if (typeof identificador !== 'string' || identificador.length > 2 * MAX_IDENTIFICADOR) return NADA;
  // Controle e separadores de linha/parágrafo (mesma regra de `resolverAlvo`).
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(identificador)) return NADA;
  const s = identificador.trim();
  if (s.length < 1 || s.length > MAX_IDENTIFICADOR) return NADA;
  const tipo = classificarIdentificador(s);
  if (tipo === 'mlb') {
    const mlb = s.toUpperCase();
    return responder(linhas.filter((l) => l.mlbs.includes(mlb)), linhas);
  }
  const dosVinculos = async (filtro: Parameters<DepsAlvo['vinculos']>[0]) => {
    const vs = await resolver.vinculos(filtro);
    return responder(linhas.filter((l) => vs.some((v) => v.sku === l.codigo && v.codigo_pai === l.codigoPai)), linhas);
  };
  if (tipo === 'mlbu') return await dosVinculos({ mlbu: s.toUpperCase() });
  const porSku = linhas.filter((l) => l.codigo === s);
  if (porSku.length) return responder(porSku, linhas);
  if (tipo === 'familia_ml') return await dosVinculos({ familia_ml: s.replace(/^#/, '') });
  if (s.length < MIN_TEXTO) return NADA;
  const ps = palavras(s);
  if (!ps.length) return NADA;
  return responder(linhas.filter((l) => {
    const casa = casador([l.nome, l.cor, l.tamanho]);
    return ps.every(casa);
  }), linhas);
}

// ---- Estoque acabando ----
// Mesmos números da tela Vendas por SKU (src/lib/vendas-sku.ts: LIMITES.coberturaMinDias e janelaTendenciaDias);
// o teste de paridade trava a deriva. Divergência deliberada: saldo <= 0 com venda vale 0 dia (a tela não calcula).
const COBERTURA_MIN_DIAS = 15;
const JANELA_DIAS = 30;
const POR_PAGINA = 50;

export type ItemAcabando = { codigo: string; nome: string | null; saldo: number; unidades_30d: number; dias_restantes: number };
export type RespostaAcabando =
  | {
    estado: 'ok'; itens: ItemAcabando[]; proximo_cursor: string | null;
    excluidos: { kit_compartilhado: number; sku_ambiguo: number; sem_giro: number };
    janela: { inicio: string; fim: string };
  }
  | { estado: 'cursor_invalido' };

// Cursor opaco, não secreto (mesmo desenho de margens.ts): `o` amarra a página à organização; (d, c) = último item.
const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cursorDe = (orgId: string, i: ItemAcabando) => b64url(JSON.stringify({ o: orgId, d: i.dias_restantes, c: i.codigo }));
function lerCursor(c: unknown, orgId: string): { d: number; c: string } | null {
  if (typeof c !== 'string' || !/^[A-Za-z0-9_-]+$/.test(c)) return null;
  try {
    const v: unknown = JSON.parse(atob(c.replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const { o, d, c: cod } = v as Record<string, unknown>;
    if (o !== orgId || !Number.isInteger(d) || (d as number) < 0 || (d as number) >= COBERTURA_MIN_DIAS) return null;
    if (typeof cod !== 'string' || !cod || cod.length > MAX_IDENTIFICADOR) return null;
    return { d: d as number, c: cod };
  } catch {
    return null;
  }
}

/** Produtos com menos de 15 dias de estoque no ritmo dos últimos 30 dias, ordem crescente de dias (depois SKU). */
export function estoqueAcabando(
  linhas: LinhaSaldo[], unidades30: Map<string, number>, cursor: string | null, ctx: { orgId: string; agora: Date },
): RespostaAcabando {
  const depois = cursor == null ? null : lerCursor(cursor, ctx.orgId);
  if (cursor != null && !depois) return { estado: 'cursor_invalido' };
  const paisPorCodigo = new Map<string, Set<string>>();
  for (const l of linhas) paisPorCodigo.set(l.codigo, (paisPorCodigo.get(l.codigo) ?? new Set()).add(l.codigoPai));
  const excluidos = { kit_compartilhado: 0, sku_ambiguo: 0, sem_giro: 0 };
  const itens: ItemAcabando[] = [];
  const vistos = new Set<string>();
  for (const l of linhas) {
    if (vistos.has(l.codigo)) continue; // linhas repetidas do mesmo SKU/pai (uma por anúncio) contam uma vez
    vistos.add(l.codigo);
    if ((paisPorCodigo.get(l.codigo)?.size ?? 0) > 1) { excluidos.sku_ambiguo++; continue; }
    if (l.tipo === 'kit_vinculado') { excluidos.kit_compartilhado++; continue; }
    const u30 = unidades30.get(l.codigo) ?? 0;
    if (u30 <= 0) { excluidos.sem_giro++; continue; }
    if (l.saldo == null) continue; // sem saldo conhecido: não há conta honesta a fazer
    const dias = l.saldo <= 0 ? 0 : Math.floor(l.saldo / (u30 / JANELA_DIAS));
    if (dias < COBERTURA_MIN_DIAS) itens.push({ codigo: l.codigo, nome: l.nome, saldo: l.saldo, unidades_30d: u30, dias_restantes: dias });
  }
  itens.sort((a, b) => a.dias_restantes - b.dias_restantes || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  const resto = depois ? itens.filter((i) => i.dias_restantes > depois.d || (i.dias_restantes === depois.d && i.codigo > depois.c)) : itens;
  const pagina = resto.slice(0, POR_PAGINA);
  return {
    estado: 'ok', itens: pagina,
    proximo_cursor: resto.length > POR_PAGINA ? cursorDe(ctx.orgId, pagina[pagina.length - 1]) : null,
    excluidos,
    janela: { inicio: new Date(janela30Dias(diaBrt(ctx.agora)).desde).toISOString(), fim: ctx.agora.toISOString() },
  };
}
