// Leitura de estoque para agentes (ADR-0210, Emenda 9): núcleo puro das ferramentas. Só banco, nada do Mercado Livre.
// Tudo que chega já é da organização da conexão (`lerSaldos` fecha no `org_id`). Texto nunca escolhe produto sozinho: devolve candidatos, mesmo com um só (SKU, MLB, MLBU e família do ML resolvem direto).
import { casador, palavras } from './busca.ts';
import { classificarIdentificador, type DepsAlvo } from './alvo.ts';
import { janela30DiasAte, type LinhaSaldo } from './estoque-io.ts';
import type { DadosReposicao } from '../reposicao/dados.ts';
import type { ResultadoReposicao } from '../reposicao/calculo.ts';
import type { PedidoDTO } from '../reposicao/tipos.ts';
import { montarVisao, ORDEM_URGENCIA } from '../reposicao/visao.ts';

export type LinhaProduto = {
  codigo: string; codigo_pai: string; nome: string | null; produto: string | null; cor: string | null; tamanho: string | null;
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

const chaveSaldo = (codigo: string, pai: string | null) => `${codigo}\u0000${pai ?? ''}`;
const MAX_IDENTIFICADOR = 200;
const MIN_TEXTO = 3;
const MAX_CANDIDATOS = 10;
const MAX_SKUS = 20;
// ponytail: cobre a maior família real (265 variações em 16/12); acima disso lista_cortada avisa.
const MAX_LINHAS = 300;
const MAX_MLBS = 60;
const NADA: RespostaProduto = { estado: 'nao_encontrado' };

/** Saldo mostrado: simples e kit com variação, o do SKU; kit vinculado, floor(base / multiplicador), nunca abaixo de 0. */
function saldoDe(l: LinhaSaldo, porCodigo: Map<string, LinhaSaldo>): number | null {
  if (l.tipo !== 'kit_vinculado') return l.saldo;
  const base = l.base ? porCodigo.get(chaveSaldo(l.base, l.baseCodigoPai))?.saldo : null;
  if (base == null || !l.multiplicador) return null;
  return Math.max(0, Math.floor(base / l.multiplicador));
}

function linhaProduto(l: LinhaSaldo, porCodigo: Map<string, LinhaSaldo>): LinhaProduto {
  const saldo = saldoDe(l, porCodigo);
  return {
    codigo: l.codigo, codigo_pai: l.codigoPai, nome: l.nome, produto: l.produto, cor: l.cor, tamanho: l.tamanho, tipo: l.tipo, saldo,
    mlbs: l.mlbs.slice(0, MAX_MLBS),
    ...(saldo != null && saldo < 0 ? { anomalia: 'saldo_negativo' as const } : {}),
    ...(l.tipo === 'kit_vinculado' && l.base ? { compartilhado_com: l.base } : {}),
  };
}

/** Achados de um ou mais produtos: um só `codigo_pai` → saldos; mais de um → candidatos (nunca escolhe).
 *  `sempreCandidatos` (texto livre): devolve candidatos mesmo com um só produto. */
function responder(achadas: LinhaSaldo[], todas: LinhaSaldo[], sempreCandidatos = false): RespostaProduto {
  if (!achadas.length) return NADA;
  const pais = new Map<string, LinhaSaldo[]>();
  for (const l of achadas) pais.set(l.codigoPai, [...(pais.get(l.codigoPai) ?? []), l]);
  if (pais.size > 1 || sempreCandidatos) {
    const lista = [...pais];
    return {
      estado: 'candidatos',
      candidatos: lista.slice(0, MAX_CANDIDATOS).map(([codigo_pai, ls]) => ({
        codigo_pai, nome: ls[0].produto ?? ls[0].nome, skus: ls.slice(0, MAX_SKUS).map((l) => l.codigo),
      })),
      lista_cortada: lista.length > MAX_CANDIDATOS || lista.some(([, ls]) => ls.length > MAX_SKUS),
    };
  }
  const porCodigo = new Map<string, LinhaSaldo>();
  for (const l of todas) if (!porCodigo.has(chaveSaldo(l.codigo, l.codigoPai))) porCodigo.set(chaveSaldo(l.codigo, l.codigoPai), l);
  return {
    estado: 'ok', saldo_origem: 'casa', lista_cortada: achadas.length > MAX_LINHAS,
    linhas: achadas.slice(0, MAX_LINHAS).map((l) => linhaProduto(l, porCodigo)),
  };
}

/** SKU, código do produto (`codigo_pai`, o que os candidatos devolvem), MLB, MLBU, família do ML ou palavras do nome, cor ou tamanho. MLBU e família saem dos vínculos do banco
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
  // Código do produto escolhido nos candidatos: o produto inteiro numa chamada só (aceite 16/12: o agente consultava SKU a SKU).
  const porPai = linhas.filter((l) => l.codigoPai === s);
  if (porPai.length) return responder(porPai, linhas);
  if (tipo === 'familia_ml') return await dosVinculos({ familia_ml: s.replace(/^#/, '') });
  if (s.length < MIN_TEXTO) return NADA;
  const ps = palavras(s);
  if (!ps.length) return NADA;
  return responder(linhas.filter((l) => {
    const casa = casador([l.produto, l.nome, l.cor, l.tamanho]);
    return ps.every(casa);
  }), linhas, true);
}

// ---- Estoque acabando ----
// Mesmos números da tela Vendas por SKU (src/lib/vendas-sku.ts: LIMITES.coberturaMinDias e janelaTendenciaDias);
// o teste de paridade trava a deriva. Divergência deliberada: saldo <= 0 com venda vale 0 dia (a tela não calcula).
const COBERTURA_MIN_DIAS = 15;
const JANELA_DIAS = 30;
const POR_PAGINA = 50;

export type ItemAcabando = { codigo: string; nome: string | null; produto: string | null; saldo: number; unidades_30d: number; dias_restantes: number };
export type RespostaAcabando =
  | {
    estado: 'ok'; saldo_origem: 'casa'; itens: ItemAcabando[]; proximo_cursor: string | null;
    excluidos: { kit_compartilhado: number; sku_ambiguo: number; sem_giro: number; sem_saldo: number };
    janela: { inicio: string; fim: string };
  }
  | { estado: 'cursor_invalido' };

// Cursor opaco, não secreto (mesmo desenho de margens.ts): `o` amarra a página à organização; (d, c) = último item.
// UTF-8 antes do base64: `btoa` direto lança com caractere fora de Latin-1 (SKU como "AÇÃO-ç✓").
const b64url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64url = (c: string) => new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(c.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0)));
const cursorDe = (orgId: string, i: ItemAcabando) => b64url(JSON.stringify({ o: orgId, d: i.dias_restantes, c: i.codigo }));
function lerCursor(c: unknown, orgId: string): { d: number; c: string } | null {
  if (typeof c !== 'string' || !/^[A-Za-z0-9_-]+$/.test(c)) return null;
  try {
    const v: unknown = JSON.parse(deB64url(c));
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
  const excluidos = { kit_compartilhado: 0, sku_ambiguo: 0, sem_giro: 0, sem_saldo: 0 };
  const itens: ItemAcabando[] = [];
  const vistos = new Set<string>();
  for (const l of linhas) {
    if (vistos.has(l.codigo)) continue; // linhas repetidas do mesmo SKU/pai (uma por anúncio) contam uma vez
    vistos.add(l.codigo);
    if ((paisPorCodigo.get(l.codigo)?.size ?? 0) > 1) { excluidos.sku_ambiguo++; continue; }
    if (l.tipo === 'kit_vinculado') { excluidos.kit_compartilhado++; continue; }
    const u30 = unidades30.get(l.codigo) ?? 0;
    if (u30 <= 0) { excluidos.sem_giro++; continue; }
    if (l.saldo == null) { excluidos.sem_saldo++; continue; } // sem saldo conhecido: não há conta honesta a fazer
    const dias = l.saldo <= 0 ? 0 : Math.floor(l.saldo / (u30 / JANELA_DIAS));
    if (dias < COBERTURA_MIN_DIAS) itens.push({ codigo: l.codigo, nome: l.nome, produto: l.produto, saldo: l.saldo, unidades_30d: u30, dias_restantes: dias });
  }
  itens.sort((a, b) => a.dias_restantes - b.dias_restantes || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  const resto = depois ? itens.filter((i) => i.dias_restantes > depois.d || (i.dias_restantes === depois.d && i.codigo > depois.c)) : itens;
  const pagina = resto.slice(0, POR_PAGINA);
  return {
    estado: 'ok', saldo_origem: 'casa', itens: pagina,
    proximo_cursor: resto.length > POR_PAGINA ? cursorDe(ctx.orgId, pagina[pagina.length - 1]) : null,
    excluidos,
    janela: { inicio: janela30DiasAte(ctx.agora), fim: ctx.agora.toISOString() },
  };
}

// ---- Valor em estoque ----
const DIAS_PARADO = 30;
const MAX_PARADOS = 20;
const brl = (x: number) => Math.round(x * 100) / 100;

export type ItemParado = { codigo: string; nome: string | null; produto: string | null; saldo: number; custo_brl: number; valor_brl: number; ultima_venda: string };
export type RespostaValor = {
  estado: 'ok'; saldo_origem: 'casa';
  valor_total_brl: number; valor_parado_brl: number; parcial: boolean;
  nao_avaliado: { skus: number; unidades: number };
  sem_venda_registrada: { skus: number; valor_brl: number };
  parados: ItemParado[];
};

/** Mesma conta do KPI da tela Estoque (`produtos_estoque_resumo`): Σ custo × estoque com estoque > 0 e custo não nulo.
 *  Custo nulo nunca vale 0: o SKU vai para `nao_avaliado`. Kit vinculado não soma (a base já conta). SKU em mais de um
 *  `codigo_pai` conta uma vez, pela primeira linha (a da família mais nova, ordem de `lerSaldos`). Arredonda só no fim. */
export function estoqueValor(linhas: LinhaSaldo[], ultimaVenda: Map<string, string>, agora: Date): RespostaValor {
  const corte = agora.getTime() - DIAS_PARADO * 86_400_000;
  let total = 0, parado = 0, semVendaValor = 0;
  const nao_avaliado = { skus: 0, unidades: 0 };
  const sem_venda_registrada = { skus: 0, valor_brl: 0 };
  const parados: ItemParado[] = [];
  const vistos = new Set<string>();
  for (const l of linhas) {
    if (vistos.has(l.codigo)) continue;
    vistos.add(l.codigo);
    if (l.tipo === 'kit_vinculado' || l.saldo == null || l.saldo <= 0) continue;
    if (l.custo == null) { nao_avaliado.skus++; nao_avaliado.unidades += l.saldo; continue; }
    const valor = l.saldo * l.custo;
    total += valor;
    const venda = ultimaVenda.get(l.codigo);
    if (!venda) { sem_venda_registrada.skus++; semVendaValor += valor; continue; }
    if (new Date(venda).getTime() < corte) {
      parado += valor;
      parados.push({ codigo: l.codigo, nome: l.nome, produto: l.produto, saldo: l.saldo, custo_brl: brl(l.custo), valor_brl: brl(valor), ultima_venda: venda });
    }
  }
  parados.sort((a, b) => b.valor_brl - a.valor_brl || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  return {
    estado: 'ok', saldo_origem: 'casa',
    valor_total_brl: brl(total), valor_parado_brl: brl(parado), parcial: nao_avaliado.skus > 0, nao_avaliado,
    sem_venda_registrada: { skus: sem_venda_registrada.skus, valor_brl: brl(semVendaValor) },
    parados: parados.slice(0, MAX_PARADOS),
  };
}

// ---- Reposição: o que comprar e quanto ----
// Mesma conta e mesma ordem da tela Reposição (`montarVisao`). Lista em branco: nada de fornecedor, CNPJ, código do
// fornecedor ou autoria de pedido sai daqui (lista explícita de campos, nunca espalhar objeto).
const FAMILIAS_POR_PAGINA = 20;

export type SkuReposicao = {
  codigo: string; cor: string | null; tamanho: string | null; saldo: number; pedir: number; cobertura_alvo_dias: number;
  a_caminho: number; proxima_chegada: string | null; atrasado: boolean; pouco_historico: boolean;
};
export type RespostaReposicao =
  | { estado: 'ok'; saldo_origem: 'casa'; familias: { codigo_pai: string; nome: string; urgencia: string; skus: SkuReposicao[] }[]; proximo_cursor: string | null }
  | { estado: 'cursor_invalido' | 'argumento_invalido' | 'modulo_desligado' | 'sem_configuracao' };

const cursorRep = (orgId: string, urgencia: string | null, n: number) => b64url(JSON.stringify({ o: orgId, u: urgencia, n }));
function lerCursorRep(c: unknown, orgId: string, urgencia: string | null): number | null {
  if (typeof c !== 'string' || !/^[A-Za-z0-9_-]+$/.test(c)) return null;
  try {
    const v: unknown = JSON.parse(deB64url(c));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const { o, u, n } = v as Record<string, unknown>;
    if (o !== orgId || u !== urgencia || !Number.isInteger(n) || (n as number) < 1) return null;
    return n as number;
  } catch {
    return null;
  }
}

/** SKUs com pedido de compra atrasado: usa o `atrasado` do próprio pedido (a regra da aba Pedidos, calculada em
 *  `dados.ts`: enviado/parcial com data prevista vencida), restrito a item ainda aberto. */
const skusAtrasados = (pedidos: PedidoDTO[]): Set<string> => new Set(pedidos
  .filter((p) => p.atrasado)
  .flatMap((p) => p.itens.filter((i) => !i.encerrado && i.quantidade - i.recebida > 0).map((i) => i.codigo)));

export async function estoqueReposicao(
  cursor: string | null, urgencia: string | null,
  deps: { moduloLigado: () => Promise<boolean>; lerDados: () => Promise<DadosReposicao | { semConfig: true }>; calcular: (d: DadosReposicao) => ResultadoReposicao },
  ctx: { orgId: string; hoje: string },
): Promise<RespostaReposicao> {
  if (urgencia != null && !(ORDEM_URGENCIA as string[]).includes(urgencia)) return { estado: 'argumento_invalido' };
  const inicio = cursor == null ? 0 : lerCursorRep(cursor, ctx.orgId, urgencia);
  if (inicio == null) return { estado: 'cursor_invalido' };
  if (!(await deps.moduloLigado())) return { estado: 'modulo_desligado' };
  const d = await deps.lerDados();
  if ('semConfig' in d) return { estado: 'sem_configuracao' };
  const visao = montarVisao({
    config: d.config, resultado: deps.calcular(d), skus: d.skus, familias: d.familias, naoRepor: d.naoRepor, rascunhos: [], pedidos: d.pedidos,
  }, ctx.hoje);
  const atrasados = skusAtrasados(d.pedidos);
  const lista = visao.familias.filter((f) => (urgencia ? f.urgencia === urgencia : f.skus.some((s) => s.sug.pedir > 0)));
  const pagina = lista.slice(inicio, inicio + FAMILIAS_POR_PAGINA);
  return {
    estado: 'ok', saldo_origem: 'casa',
    familias: pagina.map((f) => ({
      codigo_pai: f.codigoPai, nome: f.nome, urgencia: f.urgencia,
      skus: f.skus.map((s) => ({
        codigo: s.tela.codigo, cor: s.tela.cor, tamanho: s.tela.tamanho, saldo: s.sug.estoqueHoje, pedir: s.sug.pedir,
        cobertura_alvo_dias: d.config.cobertura, a_caminho: s.sug.aCaminho, proxima_chegada: s.sug.chegaEm,
        atrasado: atrasados.has(s.tela.codigo), pouco_historico: s.sug.poucoHistorico,
      })),
    })),
    proximo_cursor: inicio + FAMILIAS_POR_PAGINA < lista.length ? cursorRep(ctx.orgId, urgencia, inicio + FAMILIAS_POR_PAGINA) : null,
  };
}
