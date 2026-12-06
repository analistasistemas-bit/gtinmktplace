import type { FacetaPublicados, FiltroAtacado, FiltroKit, FiltroPublicados, FiltroValores, OrdenacaoPublicados, StatusPublicado, ColunaOrdenavel } from '@/lib/publicados';

export const TAMANHO_PADRAO = 10;
const TAMANHOS_VALIDOS = [5, 10, 20, 50];

export interface EstadoPublicados {
  filtro: FiltroPublicados;
  ord: OrdenacaoPublicados | null;
  pagina: number;
  tamanho: number;
  /** View salva aberta (ADR-0218 F3); ausente = View padrão. */
  view?: string;
}

const STATUSES: StatusPublicado[] = ['ativo', 'pausado', 'encerrado', 'moderado', 'inativo', 'indisponivel'];
const KITS_VALIDOS: string[] = ['qualquer', 'vinculado', 'variacao', 'virtual', 'compoe_virtual', 'sem'];
const PARAM_FACETA: [FacetaPublicados, string][] = [
  ['fornecedor', 'fornecedor'], ['status', 'status'], ['tipo', 'tipo'], ['kit', 'comkit'], ['atacado', 'atacado'],
];
const COLUNAS: ColunaOrdenavel[] = [
  'titulo', 'fornecedor', 'tipo', 'precoPublicacao', 'estoque', 'precoAtual',
  'unidadesVendidas', 'valorVendido', 'status', 'publicadoEm',
];

/** Parâmetros que o estado da tela (e uma view salva) controla. `q` (busca), `aba` e `kit` (deep link) ficam de fora. */
export const PARAMS_DE_ESTADO = [
  'fornecedor', 'status', 'tipo', 'comkit', 'atacado', 'nao', 'encalhados', 'incompletos', 'semcatalogo',
  'ord', 'dir', 'pg', 'ts', 'view',
] as const;

/** Serializa o estado da Publicados em query params (omite os defaults). */
export function estadoParaParams(e: EstadoPublicados): URLSearchParams {
  const p = new URLSearchParams();
  if (e.filtro.busca?.trim()) p.set('q', e.filtro.busca);
  // Facetas (ADR-0218): valor repetido (`fornecedor=A&fornecedor=B`) e `nao=<faceta>` para "não é".
  for (const [faceta, param] of PARAM_FACETA) {
    const f = e.filtro[faceta];
    if (!f?.valores.length) continue;
    for (const v of f.valores) p.append(param, v);
    if (f.negar) p.append('nao', faceta);
  }
  if (e.filtro.somenteEncalhados) p.set('encalhados', '1');
  if (e.filtro.somenteIncompletos) p.set('incompletos', '1');
  if (e.filtro.somenteSemCatalogo) p.set('semcatalogo', '1');
  if (e.ord) {
    p.set('ord', e.ord.coluna);
    p.set('dir', e.ord.dir);
  }
  if (e.pagina > 1) p.set('pg', String(e.pagina));
  if (e.tamanho !== TAMANHO_PADRAO) p.set('ts', String(e.tamanho));
  if (e.view) p.set('view', e.view);
  return p;
}

/** Lê o estado da Publicados dos query params, validando o domínio (lixo vira null). */
export function paramsParaEstado(p: URLSearchParams): EstadoPublicados {
  const ordCol = p.get('ord');
  const negadas = new Set(p.getAll('nao'));
  // Links antigos: `status=problema` (cockpit) = moderado + inativo; `comkit=1` = kit com variação.
  const statusBrutos = p.getAll('status').flatMap((v) => (v === 'problema' ? ['moderado', 'inativo'] : [v]));
  const ps = new URLSearchParams(p);
  ps.delete('status');
  statusBrutos.forEach((v) => ps.append('status', v));
  const kitsBrutos = p.getAll('comkit').map((v) => (v === '1' ? 'variacao' : v));
  ps.delete('comkit');
  kitsBrutos.forEach((v) => ps.append('comkit', v));
  const ler = <T extends string>(f: FacetaPublicados, param: string, validos?: readonly string[]): FiltroValores<T> | null => {
    const valores = [...new Set(ps.getAll(param).filter((v) => v && (!validos || validos.includes(v))))] as T[];
    if (valores.length === 0) return null;
    return negadas.has(f) ? { valores, negar: true } : { valores };
  };

  const filtro: FiltroPublicados = {
    busca: p.get('q') ?? undefined,
    fornecedor: ler('fornecedor', 'fornecedor'),
    status: ler<StatusPublicado>('status', 'status', STATUSES),
    // Tipo é o rótulo exibido (categoria real do ML) — texto livre, como fornecedor.
    tipo: ler('tipo', 'tipo'),
  };
  // Só incluímos a chave quando ligada/preenchida (ausente = não filtra), p/ não poluir o estado default.
  if (p.get('encalhados') === '1') filtro.somenteEncalhados = true;
  if (p.get('incompletos') === '1') filtro.somenteIncompletos = true;
  if (p.get('semcatalogo') === '1') filtro.somenteSemCatalogo = true;
  // `kit` é o deep link de kit com variação (id); o filtro usa só `comkit`.
  const kit = ler<FiltroKit>('kit', 'comkit', KITS_VALIDOS);
  if (kit) filtro.kit = kit;
  const atacado = ler<FiltroAtacado>('atacado', 'atacado', ['com', 'sem']);
  if (atacado) filtro.atacado = atacado;

  const ord: OrdenacaoPublicados | null =
    ordCol && (COLUNAS as string[]).includes(ordCol)
      ? { coluna: ordCol as ColunaOrdenavel, dir: p.get('dir') === 'desc' ? 'desc' : 'asc' }
      : null;

  const pagina = Math.max(1, parseInt(p.get('pg') ?? '1', 10) || 1);
  const tsRaw = parseInt(p.get('ts') ?? '', 10);
  const tamanho = TAMANHOS_VALIDOS.includes(tsRaw) ? tsRaw : TAMANHO_PADRAO;

  const view = p.get('view');
  return view ? { filtro, ord, pagina, tamanho, view } : { filtro, ord, pagina, tamanho };
}
