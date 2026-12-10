// Sugestão de resposta a pergunta de comprador (ADR-0037). Revisão humana antes de enviar.
import { openrouterClient } from './client.ts';
import { MODELO_COPY } from './modelos.ts';

export interface InputSugestao {
  pergunta: string;
  itemTitulo: string | null;
  /** Ficha técnica e descrição do(s) anúncio(s) — ver contexto-anuncio.ts. */
  contexto?: string | null;
  /** false/ausente = o anúncio não foi lido por inteiro; a IA não pode dizer que ele não informa algo. */
  contextoCompleto?: boolean;
  /** A mesma resposta vai para todos os anúncios do grupo (aba Perguntas). */
  totalAnuncios?: number;
}

const SYSTEM = [
  'Você é um vendedor profissional no Mercado Livre respondendo perguntas de compradores.',
  'Responda em português do Brasil, de forma cordial, objetiva e curta (1-3 frases).',
  'Use só informações do anúncio fornecido; se não souber, diga que vai verificar e peça um detalhe.',
  'Não invente prazos, preços, estoque ou características que não estejam no contexto.',
  'Não use saudações longas nem assinatura. Vá direto ao ponto.',
].join(' ');

/** Gera uma sugestão de resposta (texto puro). Lança em erro/timeout. */
export async function sugerirResposta(input: InputSugestao, modelo: string = MODELO_COPY): Promise<string> {
  const varios = (input.totalAnuncios ?? 1) > 1;
  const user = [
    // Com vários anúncios lidos, destacar o título de um só puxaria a resposta para ele.
    varios && input.contexto ? '' : `Anúncio: ${input.itemTitulo ?? '(sem título)'}`,
    input.contexto ? `Conteúdo do anúncio:\n${input.contexto}` : '',
    input.contextoCompleto ? '' : 'Atenção: o anúncio não pôde ser lido por completo. Se a resposta não estiver acima, diga que vai verificar; nunca afirme que o anúncio não informa.',
    varios ? `A mesma resposta será enviada em ${input.totalAnuncios} anúncios: se o dado pedido variar entre eles, informe o valor de cada produto pelo nome, mesmo passando de 3 frases.` : '',
    `Pergunta do comprador: "${input.pergunta}"`,
    'Escreva apenas a resposta a enviar.',
  ].filter(Boolean).join('\n');

  const client = openrouterClient();
  const resp = await client.chat.completions.create(
    {
      model: modelo,
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
      temperature: 0.5,
    },
    { signal: AbortSignal.timeout(30_000) },
  );
  const txt = resp.choices[0]?.message?.content?.trim();
  if (!txt) throw new Error('resposta vazia da IA');
  return txt;
}
