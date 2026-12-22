import { openrouterClient } from './client.ts';
import { MODELO_VISION } from './modelos.ts';
import { custoCentavos } from './tokens.ts';
import { COR_SORTIDO } from '../cor/sortido.ts';

// Mantida em sincronia com DICIONARIO_CORES para as famílias água/petróleo — sem isso o
// modelo não tem bucket certo pra tons água-esverdeados e força pro vizinho mais próximo
// (ex.: "verde água" e "azul piscina" colidindo em "Azul Claro") — bug do lote #33.
const CORES_VALIDAS = new Set([
  'Preto', 'Branco', 'Vermelho', 'Azul Royal', 'Azul Marinho', 'Azul Claro',
  'Verde Bandeira', 'Verde Musgo', 'Verde Claro', 'Turquesa', 'Petróleo', 'Azul Petróleo',
  'Amarelo', 'Laranja', 'Rosa', 'Pink', 'Roxo', 'Marrom', 'Bege', 'Cru', 'Cinza', 'Prata',
  'Dourado', 'Rosa Neon', 'Verde Neon', 'Outra',
]);

const PROMPT = `Você é um identificador de cor de produto. Recebe a foto de um produto têxtil (linha de costura, botão, fita ou similar).

Responda APENAS com o nome da cor predominante, em português, escolhendo entre estas opções canônicas:
[Preto, Branco, Vermelho, Azul Royal, Azul Marinho, Azul Claro, Verde Bandeira, Verde Musgo, Verde Claro, Turquesa, Petróleo, Azul Petróleo, Amarelo, Laranja, Rosa, Pink, Roxo, Marrom, Bege, Cru, Cinza, Prata, Dourado, Rosa Neon, Verde Neon, Outra]

REGRAS:
1. Avalie a cor do PRODUTO em si (linha, botão, fita), ignorando fundo, papel da etiqueta, embalagem ou reflexos.
2. Se a cor for muito escura (próxima de preto), responda "Preto" — não confunda com Azul Marinho a menos que tenha um azul visível claramente.
3. Se houver QUALQUER dúvida entre duas cores, ou se a iluminação distorce a cor, responda "Outra" — o operador valida manualmente.
4. Não explique, não adicione contexto, devolva apenas o nome da cor.`;

// Só entra quando a planilha declara "cores sortidas" (ADR-0004, adendo 2026-12-21). Oferecer a opção
// sempre foi medido e reprovado: pompom pink e chaton prata viravam "Sortido".
const PROMPT_COM_SORTIDO = PROMPT
  .replace('Verde Neon, Outra]', `Verde Neon, ${COR_SORTIDO}, Outra]`)
  .replace('4. Não explique', `4. Se a foto mostra um pacote ou kit com VÁRIAS peças de cores diferentes entre si, responda "${COR_SORTIDO}", mesmo que uma das peças apareça em destaque, aberta ou fora do pacote. Várias peças da MESMA cor → responda essa cor. Cores do texto ou dos desenhos da etiqueta não contam.
5. Não explique`);

export function promptVision(podeSerSortido: boolean): string {
  return podeSerSortido ? PROMPT_COM_SORTIDO : PROMPT;
}

/** Resposta fora da lista vira 'Outra'; 'Sortido' só vale quando foi oferecido. */
export function interpretarCorVision(bruto: string, podeSerSortido: boolean): string {
  const cor = bruto.trim();
  if (podeSerSortido && cor === COR_SORTIDO) return cor;
  return CORES_VALIDAS.has(cor) ? cor : 'Outra';
}

export interface ResultadoVision {
  cor: string;
  custo_centavos: number;
  tokens_input: number;
  tokens_output: number;
}

export async function extrairCorPorVision(imagemUrl: string, podeSerSortido = false): Promise<ResultadoVision> {
  const client = openrouterClient();
  const resp = await client.chat.completions.create(
    {
      model: MODELO_VISION,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: promptVision(podeSerSortido) },
            { type: 'image_url', image_url: { url: imagemUrl, detail: 'low' } },
          ],
        },
      ],
      max_tokens: 10,
      temperature: 0,
    },
    { signal: AbortSignal.timeout(30_000) },
  );
  const cor = interpretarCorVision(resp.choices[0]?.message?.content ?? '', podeSerSortido);
  const usage = resp.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
  return {
    cor,
    tokens_input: usage.prompt_tokens,
    tokens_output: usage.completion_tokens,
    custo_centavos: custoCentavos(MODELO_VISION, usage),
  };
}
