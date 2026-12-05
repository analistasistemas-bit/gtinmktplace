import { openrouterClient } from './client.ts';
import { MODELO_COPY } from './modelos.ts';
import { custoCentavos } from './tokens.ts';
import type { LlmModelo } from '../categoria/modelo-busca.ts';

/** Porta de IA do Modelo como termos de busca (ADR-0216). Erros sobem para a cascata tratar. */
export function modeloBuscaLLM(modelo: string = MODELO_COPY, onCusto?: (centavos: number) => void): LlmModelo {
  return async (prompt) => {
    const resp = await openrouterClient().chat.completions.create({
      model: modelo,
      messages: [
        { role: 'system', content: 'Você escreve termos de busca de marketplace. Nunca inventa característica do produto nem usa marca.' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
    });
    if (onCusto && resp.usage) onCusto(custoCentavos(modelo, resp.usage));
    return resp.choices[0]?.message?.content ?? null;
  };
}
