// Contexto do anúncio para a sugestão de resposta (ADR-0037): ficha técnica e descrição AO VIVO no
// ML, que são o que o comprador está vendo. Só leitura.

const API = 'https://api.mercadolibre.com';
const TIMEOUT_MS = 8_000;
const MAX_DESCRICAO = 8_000;
/** Teto de anúncios por sugestão = maior página de perguntas, onde o grupo é formado. */
const MAX_ANUNCIOS = 50;

/** Dados internos que não respondem ao comprador. A medida da EMBALAGEM confundiria com a do produto. */
const ATRIBUTO_INTERNO = /^(SELLER_PACKAGE_|PACKAGE_|SELLER_SKU$|GTIN$|EMPTY_GTIN_REASON$)/;

interface AtributoItem { id?: string; name?: string; value_name?: string | null }
interface VariacaoItem { attribute_combinations?: AtributoItem[]; available_quantity?: number }

export interface ContextoAnuncios {
  texto: string;
  /** false = alguma leitura falhou; ausência de um dado em `texto` não prova que o anúncio não o traz. */
  completo: boolean;
}

async function lerJson(token: string, caminho: string): Promise<{ status: number; json: Record<string, unknown> | null }> {
  try {
    const resp = await fetch(`${API}${caminho}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: resp.status, json: resp.ok ? await resp.json() : null };
  } catch { return { status: 0, json: null }; }
}

async function lerAnuncio(token: string, itemId: string): Promise<ContextoAnuncios> {
  const [item, desc] = await Promise.all([
    lerJson(token, `/items/${itemId}?attributes=title,attributes,variations`),
    lerJson(token, `/items/${itemId}/description`),
  ]);
  const ficha = ((item.json?.attributes ?? []) as AtributoItem[])
    .filter((a) => a.name && a.value_name && !ATRIBUTO_INTERNO.test(a.id ?? ''))
    .map((a) => `- ${a.name}: ${a.value_name}`);
  // Cor e tamanho de anúncio com variações não estão na ficha, só aqui.
  const opcoes = ((item.json?.variations ?? []) as VariacaoItem[])
    .map((v) => {
      const nome = (v.attribute_combinations ?? []).filter((a) => a.value_name).map((a) => `${a.name}: ${a.value_name}`).join(', ');
      return nome && `- ${nome}${v.available_quantity === 0 ? ' (esgotada)' : ''}`;
    })
    .filter(Boolean);
  const descricao = String(desc.json?.plain_text ?? '').trim();
  const texto = [
    item.json?.title ? `Título: ${item.json.title}` : '',
    ficha.length ? `Ficha técnica:\n${ficha.join('\n')}` : '',
    opcoes.length ? `Opções do anúncio:\n${opcoes.join('\n')}` : '',
    descricao ? `Descrição:\n${descricao.slice(0, MAX_DESCRICAO)}` : '',
  ].filter(Boolean).join('\n');
  // 404 na descrição = anúncio sem descrição, não falha.
  const completo = !!item.json && (!!desc.json || desc.status === 404) && descricao.length <= MAX_DESCRICAO;
  return { texto, completo };
}

/** Nunca lança: falha de leitura vira `completo: false` e a sugestão segue com o que houver. */
export async function buscarContextoAnuncios(token: string, itemIds: unknown[]): Promise<ContextoAnuncios> {
  const validos = itemIds
    .filter((id): id is string => typeof id === 'string' && /^MLB\d+$/.test(id))
    .slice(0, MAX_ANUNCIOS);
  const lidos = await Promise.all(validos.map((id) => lerAnuncio(token, id)));
  return {
    texto: lidos.map((l) => l.texto).filter(Boolean).join('\n\n---\n\n'),
    completo: validos.length > 0 && validos.length === itemIds.length && lidos.every((l) => l.completo),
  };
}
