import type { PayloadItem } from './publicar.ts';
import { ordenarCoresAlfabetica } from '../cor/ordenar.ts';
import { humanizarErroML, ehErroRetentavel, MSG_CRIACAO_NAO_CONFIRMADA } from './erro-ml.ts';
import { recusaDefinitiva } from '../canais/mapeamento.ts';

export interface ResultadoItem {
  id: string;
  permalink: string;
  variations: Array<{ id: string | number; seller_custom_field?: string }>;
}

/**
 * Rodada 4b (17/12): POST sem resposta definitiva (timeout, rede, 5xx, 408) pode ter criado o anúncio. O erro sai marcado
 * `postAmbiguo` com a mensagem pt-BR de `erro-ml.ts` (texto cru só no log): quem chama nunca repete o POST sozinho.
 * Só um 4xx respondido (fora 408; 429 incluso) prova que nada foi criado.
 */
function postAmbiguo(causa: string, status?: number): Error {
  console.error('POST /items sem resposta definitiva:', causa);
  return Object.assign(new Error(MSG_CRIACAO_NAO_CONFIRMADA), { postAmbiguo: true, retentavel: false, status });
}

export async function criarItemML(accessToken: string, payload: PayloadItem): Promise<ResultadoItem> {
  let resp: Response;
  try {
    resp = await fetch('https://api.mercadolibre.com/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      // Rodada 4 (17/12): sem prazo, o POST segurava a edge até 150 s. Timeout = POST sem resposta (pode ter criado).
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw postAmbiguo(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  }
  if (!resp.ok && !recusaDefinitiva(resp.status)) {
    throw postAmbiguo(`${resp.status} ${await resp.text().catch(() => '')}`, resp.status);
  }
  let json;
  try { json = await resp.json(); }
  catch (e) {
    // 2xx com corpo ilegível: criou, mas sem o id. Recusa (4xx) com corpo ilegível segue como recusa.
    if (resp.ok) throw postAmbiguo(`${resp.status} corpo ilegível: ${(e as Error).message}`, resp.status);
    json = {};
  }
  if (!resp.ok) {
    console.error('ML recusou POST /items:', JSON.stringify(json));
    const e = new Error(humanizarErroML(resp.status, json));
    (e as { status?: number }).status = resp.status;
    (e as { retentavel?: boolean }).retentavel = ehErroRetentavel(json);
    // ADR-0087: causas brutas anexadas (não `cause` — colide com `Error.cause` nativo,
    // ES2022, semântica diferente) para a detecção reativa de item plano.
    (e as { mlCauses?: unknown }).mlCauses = (json as { cause?: unknown })?.cause;
    throw e;
  }
  return { id: json.id, permalink: json.permalink, variations: json.variations ?? [] };
}

/**
 * O ML rejeita emojis na descrição (DESCRIPTION_PLAIN_TEXT_NOT_ALLOWED). O template
 * do copywriter (M3.1) usa emojis no preview; aqui removemos só para o envio ao ML.
 * Checkmarks viram "- " (mantêm a lista); bullet "•" e acentos são aceitos.
 *
 * ADR-0103 — `✅` é CABEÇALHO de seção no template (`✅ BENEFÍCIOS`), não bullet. Tratá-lo como
 * checkmark transformava o título da seção em item de lista ("- BENEFÍCIOS"), enquanto os outros
 * sete cabeçalhos saíam limpos. Medido antes de mudar: `✅` aparece em 295 descrições e SEMPRE
 * como `✅ BENEFÍCIOS` — nunca em posição de bullet. Os bullets do template são `✔ • - ▪`.
 *
 * 2026-08-06 — o emoji era o ÚNICO separador visual das seções: o gerador não emite linha em
 * branco entre elas, e é aqui que o marcador some. No anúncio publicado isso virava um bloco só
 * (medido no MLB7345071684: 31 quebras de linha, ZERO linhas em branco, títulos colados no
 * parágrafo anterior). Por isso a sanitização passou a processar linha a linha e reconstruir o
 * respiro em volta de cada cabeçalho, em vez de só apagar caracteres. Idempotente.
 */
const RE_BULLET_CHECK = /^[✔☑]️?[ \t]*/;
const RE_EMOJI = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{27BF}\u{2600}-\u{26FF}\u{2B00}-\u{2BFF}️]/gu;

export function sanitizarDescricaoML(texto: string): string {
  const linhas = texto.replace(/\r\n/g, '\n').split('\n');
  const saida: string[] = [];

  for (const bruta of linhas) {
    const linha = bruta.trim();
    const ehBullet = RE_BULLET_CHECK.test(linha);
    // Emoji no início da linha marca CABEÇALHO de seção no template (🧵 ✅ 📌 🎯 ❓ 🎨 📦 🚚);
    // os bullets ✔/☑ saem no ramo acima e não contam como título.
    const ehCabecalho = !ehBullet && RE_EMOJI.test(linha.slice(0, 3)) && linha.length > 0;
    RE_EMOJI.lastIndex = 0; // regex global: sem isso o teste seguinte começa do índice errado

    const conteudo = (ehBullet ? linha.replace(RE_BULLET_CHECK, '- ') : linha)
      .replace(RE_EMOJI, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();

    if (!conteudo) { saida.push(''); continue; }
    if (ehCabecalho && saida.length > 0 && saida[saida.length - 1] !== '') saida.push('');
    saida.push(conteudo);
    if (ehCabecalho) saida.push('');
  }

  return saida.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Reescreve só a lista da seção "🎨 CORES DISPONÍVEIS" da descrição, preservando
 * todo o resto do texto. Usado no UPDATE: quando entra uma cor nova, a descrição
 * herdada do anúncio (sem IA, ADR-0016) precisa refletir a cor adicionada.
 * Determinística (sem IA). Se a seção não existir e não há cor real, retorna o texto intacto;
 * se não existir mas há cor real, recria a seção ao final (simétrico à remoção abaixo).
 * A lista é sempre escrita em ordem alfabética (pedido do operador 2026-06-09).
 */
// O rótulo da seção de variação passou a depender do eixo da família (ADR-0115): pode ser
// CORES, ESTAMPAS ou VARIAÇÕES. Casar só "CORES" faria esta função não achar o cabeçalho de uma
// família estampada e RECRIAR uma segunda seção "🎨 CORES DISPONÍVEIS" no fim da descrição a
// cada reposição de variação — duas listas concorrentes no mesmo anúncio.
const RE_HEADER_VARIACAO = /(CORES|ESTAMPAS|VARIA[ÇC][ÕO]ES) DISPON[IÍ]VEIS/i;

export function atualizarSecaoCores(descricao: string, cores: string[]): string {
  const linhas = descricao.split('\n');
  const headerIdx = linhas.findIndex((l) => RE_HEADER_VARIACAO.test(l));
  if (headerIdx === -1) {
    if (cores.length === 0) return descricao;
    // Cabeçalho ausente (removido antes por lista vazia — ver ramo abaixo — ou nunca existiu)
    // mas agora há cor real: recria a seção ao final. Sem isto a função é assimétrica (sabe
    // remover, não sabia recriar) e uma cor nova nunca mais aparecia na descrição depois de
    // uma família passar por "sem cor real" (ex.: só cor indefinida/"Outra").
    const novaLista = ordenarCoresAlfabetica(cores).map((c) => `- ${c}`);
    const sep = descricao.trim().length > 0 ? '\n\n' : '';
    return `${descricao}${sep}🎨 CORES DISPONÍVEIS\n\n${novaLista.join('\n')}`;
  }

  let inicio = headerIdx + 1;
  while (inicio < linhas.length && linhas[inicio].trim() === '') inicio++;
  let fim = inicio;
  while (fim < linhas.length && /^\s*-\s+/.test(linhas[fim])) fim++;

  const depois = linhas.slice(fim);
  // Sem nenhuma cor real (o chamador já filtrou cor indefinida/'Outra', ADR-0044): remove a
  // seção inteira (cabeçalho incluso) em vez de deixar "🎨 CORES DISPONÍVEIS" pendurado sem
  // item — espelha o comportamento do CREATE (copywriter-prompt.ts) sem cor real.
  if (cores.length === 0) {
    if (depois.length > 0 && depois[0].trim() !== '') depois.unshift('');
    return [...linhas.slice(0, headerIdx), ...depois].join('\n');
  }

  const novaLista = ordenarCoresAlfabetica(cores).map((c) => `- ${c}`);
  if (depois.length > 0 && depois[0].trim() !== '') depois.unshift('');
  return [...linhas.slice(0, headerIdx + 1), '', ...novaLista, ...depois].join('\n');
}

/** Lê a descrição ao vivo do item (`plain_text`). Item sem descrição → ''. */
export async function buscarDescricaoML(accessToken: string, itemId: string): Promise<string> {
  const resp = await fetch(`https://api.mercadolibre.com/items/${itemId}/description`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (resp.status === 404) return '';
  if (!resp.ok) throw new Error(`Descrição GET (${resp.status}): ${await resp.text()}`);
  const json = await resp.json().catch(() => ({}));
  return (json?.plain_text as string) ?? '';
}

/**
 * Decide se a descrição precisa ser reenviada ao ML no UPDATE (ADR-0016 adendo 2026-06-07).
 * Compara a descrição DESEJADA (cores atualizadas + sanitizada como o ML guarda) contra a
 * que está AO VIVO no item. Cobre dois casos com o mesmo gatilho: cor nova (a seção de cores
 * muda) e descrição corrigida/regenerada pelo operador (o texto muda). Reposição pura de
 * estoque → desejada == live → não reenvia (sem custo). Sem IA, determinística.
 */
export function resolverDescricaoUpdate(
  descricaoDb: string | null,
  cores: string[],
  liveMl: string,
): { novaDescricao: string; precisaPush: boolean } | null {
  if (!descricaoDb) return null;
  const novaDescricao = atualizarSecaoCores(descricaoDb, cores);
  const desejada = sanitizarDescricaoML(novaDescricao).trim();
  return { novaDescricao, precisaPush: desejada !== (liveMl ?? '').trim() };
}

/**
 * Cria/atualiza a descrição do item. No ML a descrição é um recurso separado
 * (`/items/{id}/description`), não vai no POST /items. Idempotente: tenta POST
 * (criar) e cai para PUT (atualizar) se já existir — seguro em retries.
 */
export async function garantirDescricaoML(
  accessToken: string,
  itemId: string,
  texto: string,
): Promise<void> {
  const url = `https://api.mercadolibre.com/items/${itemId}/description`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const body = JSON.stringify({ plain_text: sanitizarDescricaoML(texto) });

  let resp = await fetch(url, { method: 'POST', headers, body });
  if (resp.status === 400 || resp.status === 409) {
    resp = await fetch(url, { method: 'PUT', headers, body });
  }
  if (!resp.ok) {
    throw new Error(`Descrição (${resp.status}): ${await resp.text()}`);
  }
}
