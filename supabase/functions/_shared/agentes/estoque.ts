// Leitura de estoque para agentes (ADR-0210, Emenda 9): núcleo puro das ferramentas. Só banco, nada do Mercado Livre.
// Tudo que chega já é da organização da conexão (`lerSaldos` fecha no `org_id`). Texto nunca escolhe produto sozinho.
import { casador, palavras } from './busca.ts';
import { classificarIdentificador, type DepsAlvo } from './alvo.ts';
import type { LinhaSaldo } from './estoque-io.ts';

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
