import { supabase } from './supabase';

export interface Pergunta {
  id: string;
  question_id: number;
  item_id: string | null;
  item_titulo: string | null;
  comprador_id: number | null;
  comprador_nick: string | null;
  /** Nome civil, quando o comprador já comprou (vem de `ml_vendas`, não da API de perguntas). */
  comprador_nome: string | null;
  texto: string;
  status: string;
  resposta: string | null;
  respondida_em: string | null;
  criada_em: string | null;
  /** Dispensada pela org: sai de Pendentes e do badge, continua em Todas. Local, não é estado do ML. */
  dispensada_em?: string | null;
  /** Status do anúncio no ML (`ml_trafego_item`, coletor de tráfego); null = desconhecido. O ML
   *  recusa resposta em anúncio não ativo (400 `not_active_item`). */
  anuncio_status?: string | null;
}

/**
 * Nome de quem perguntou. A API de perguntas do ML só devolve o apelido (`OLCA4176283`) — o nome
 * civil só existe em pedido, então sai de `ml_vendas` quando esse comprador já comprou.
 */
async function nomesPorComprador(ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabase
    .from('ml_vendas')
    .select('comprador_id, comprador_nome')
    .in('comprador_id', ids)
    .not('comprador_nome', 'is', null);
  const mapa = new Map<number, string>();
  for (const v of data ?? []) {
    if (v.comprador_id != null && v.comprador_nome) mapa.set(Number(v.comprador_id), v.comprador_nome);
  }
  return mapa;
}

/** Lê as perguntas (não respondidas primeiro). RLS por user. */
export async function buscarPerguntas(): Promise<Pergunta[]> {
  const { data, error } = await supabase
    .from('ml_perguntas')
    .select('id, question_id, item_id, item_titulo, comprador_id, comprador_nick, texto, status, resposta, respondida_em, criada_em, dispensada_em')
    .order('criada_em', { ascending: false });
  if (error) throw new Error(error.message);
  const lista = (data ?? []) as Pergunta[];
  const nomes = await nomesPorComprador([...new Set(lista.map((p) => p.comprador_id).filter((i): i is number => i != null))]);
  // Não respondidas no topo.
  return lista
    .map((p) => ({ ...p, comprador_nome: (p.comprador_id != null ? nomes.get(p.comprador_id) : null) ?? null }))
    .sort((a, b) => Number(b.status === 'UNANSWERED') - Number(a.status === 'UNANSWERED'));
}

export interface GrupoPerguntas {
  chave: string;
  /** A primeira da lista — dita texto, comprador e data mostrados no card. */
  principal: Pergunta;
  perguntas: Pergunta[];
}

const normalizarTexto = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * O mesmo comprador dispara a mesma pergunta em vários anúncios (13/08: 5 question_id reais do ML,
 * texto idêntico, dois deles no mesmo item) — o ML colapsa isso numa linha só e a nossa fila
 * mostrava 5 cards iguais. Agrupa por comprador + texto, só entre pendentes: em respondida a
 * resposta é parte do card e pode diferir entre elas.
 *
 * ponytail: agrupa dentro da página carregada (20). Perguntas repetidas chegam em sequência e a
 * ordem é por data, então caem juntas; grupo partido entre páginas é aceitável.
 */
export function agruparPerguntas(itens: Pergunta[]): GrupoPerguntas[] {
  const grupos: GrupoPerguntas[] = [];
  const indice = new Map<string, GrupoPerguntas>();
  for (const [i, p] of itens.entries()) {
    const texto = normalizarTexto(p.texto);
    const agrupavel = p.status === 'UNANSWERED' && p.comprador_id != null && texto !== '';
    // Não-agrupável usa a posição, não o id: chave por id junta linhas repetidas na lista.
    const chave = agrupavel ? `${p.comprador_id}|${!!p.dispensada_em}|${texto}` : `solo:${i}:${p.id}`;
    const existente = indice.get(chave);
    if (existente) { existente.perguntas.push(p); continue; }
    const grupo: GrupoPerguntas = { chave, principal: p, perguntas: [p] };
    indice.set(chave, grupo);
    grupos.push(grupo);
  }
  return grupos;
}

export type FiltroStatusPergunta = 'pendentes' | 'respondidas' | 'todas';

export interface FiltroPerguntas {
  status?: FiltroStatusPergunta;
}

export interface PaginaPerguntas {
  itens: Pergunta[];
  total: number;
}

/** Mesmo recorte do filtro server-side, mas em memória — usado por Exportar, que sempre lê a
 *  lista inteira via buscarPerguntas(), independente da página/aba aberta na tela. */
export function pergCasaStatus(p: Pick<Pergunta, 'status' | 'dispensada_em'>, filtro: FiltroStatusPergunta): boolean {
  if (filtro === 'pendentes') return p.status === 'UNANSWERED' && !p.dispensada_em;
  if (filtro === 'respondidas') return p.status !== 'UNANSWERED';
  return true;
}

const COLUNAS_PERGUNTA =
  'id, question_id, item_id, item_titulo, comprador_id, comprador_nick, texto, status, resposta, respondida_em, criada_em, dispensada_em';

/** Status no ML dos anúncios da página (RLS por org). Falha na leitura = desconhecido: o aviso no
 *  card some, mas a resposta segue possível e o erro da edge orienta. */
async function statusPorAnuncio(ids: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  if (!ids.length) return m;
  const { data } = await supabase.from('ml_trafego_item').select('ml_item_id, status').in('ml_item_id', ids);
  for (const r of (data ?? []) as Array<{ ml_item_id: string; status: string | null }>) {
    if (r.status) m.set(r.ml_item_id, r.status);
  }
  return m;
}

/** Uma página de perguntas. A separação por status virou aba (ver AbaPerguntas) — aqui a ordem é
 *  sempre por data, mais recente primeiro. RLS por user. */
export async function fetchPerguntasPagina(
  pagina = 1,
  tamanho = 20,
  filtro: FiltroPerguntas = {},
): Promise<PaginaPerguntas> {
  const de = (Math.max(1, Math.floor(pagina) || 1) - 1) * tamanho;
  let q = supabase.from('ml_perguntas').select(COLUNAS_PERGUNTA, { count: 'exact' });
  if (filtro.status === 'pendentes') q = q.eq('status', 'UNANSWERED').is('dispensada_em', null);
  else if (filtro.status === 'respondidas') q = q.neq('status', 'UNANSWERED');

  const { data, error, count } = await q
    .order('criada_em', { ascending: false })
    .range(de, de + tamanho - 1);
  if (error) throw new Error(error.message);

  const lista = (data ?? []) as Pergunta[];
  const nomes = await nomesPorComprador(
    [...new Set(lista.map((p) => p.comprador_id).filter((i): i is number => i != null))],
  );
  const status = await statusPorAnuncio([...new Set(lista.map((p) => p.item_id).filter((i): i is string => !!i))]);
  const itens = lista.map((p) => ({
    ...p,
    comprador_nome: (p.comprador_id != null ? nomes.get(p.comprador_id) : null) ?? null,
    anuncio_status: (p.item_id ? status.get(p.item_id) : null) ?? null,
  }));
  return { itens, total: count ?? 0 };
}

async function postEdge<T>(fn: string, body: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sem sessão');
  const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok || json?.ok === false) throw new Error(json?.erro ?? `Falha (${resp.status})`);
  if (json == null) throw new Error('Resposta inválida do servidor');
  return json as T;
}

export function responderPergunta(question_id: number, text: string): Promise<{ ok: true }> {
  return postEdge('responder-pergunta', { question_id, text });
}

/** Tira as perguntas de Pendentes e do badge (nada muda no ML). Retorna quantas foram dispensadas. */
export async function dispensarPerguntas(question_ids: number[]): Promise<number> {
  const { data, error } = await supabase.rpc('dispensar_perguntas', { p_question_ids: question_ids });
  if (error) throw new Error(error.message);
  return data ?? 0;
}

/** `item_ids`: todos os anúncios que vão receber a resposta; a edge lê ficha e descrição de cada um. */
export function sugerirResposta(
  pergunta: string, item_titulo: string | null, item_ids: Array<string | null>,
): Promise<{ ok: true; sugestao: string }> {
  return postEdge('sugerir-resposta-pergunta', { pergunta, item_titulo, item_ids });
}
