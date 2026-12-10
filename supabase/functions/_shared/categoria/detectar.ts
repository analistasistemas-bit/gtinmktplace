export type TipoAviamento = 'linha' | 'botao' | 'fita' | 'cola' | 'cursor' | 'outro';
export type TipoOrigem = 'regex' | 'ia' | 'manual';

// Palavras-chave por tipo (texto já normalizado: minúsculo, sem acento).
// Ordem importa: 'fita' antes de 'linha' para que "fita ... costura" caia em fita.
const REGRAS: { tipo: TipoAviamento; termos: string[] }[] = [
  { tipo: 'fita', termos: ['fita', 'fitas', 'cetim', 'gorgorao', 'gorgurao', 'vies', 'renda', 'veludo', 'fitilho'] },
  { tipo: 'botao', termos: ['botao', 'botoes', 'pressao'] },
  { tipo: 'cola', termos: ['cola', 'colas'] },
  { tipo: 'linha', termos: ['linha', 'linhas', 'linhao', 'costura', 'cost', 'bobina', 'cone', 'fio', 'fios', 'barbante', 'barbantes'] },
  { tipo: 'cursor', termos: ['cursor', 'cursores'] }, // deslizador de zíper (ADR-0083)
];

// Kit de costura (tesoura, agulhas, linhas…) não é linha nem fita: fora do override, o preditor do ML
// decide. O override mandava para Fios e Cadarços e o ML finalizou o anúncio (lote #78, 2026-12-10).
const KIT_COSTURA = /(?<![a-z0-9])(?<!(?<![a-z0-9])(?:para|p)[^a-z0-9]+)kits?[^a-z0-9]+(?:(?:de|para|p)[^a-z0-9]+)?costura(?![a-z0-9])/;

function normalizar(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function temTermo(texto: string, termo: string): boolean {
  return new RegExp(`(?<![a-z0-9])${termo}(?![a-z0-9])`, 'i').test(texto);
}

/** Detecta o tipo de aviamento pelo nome (camada regex do ADR-0009). */
export function detectarTipoAviamento(nome: string): { tipo: TipoAviamento; origem: TipoOrigem } {
  const texto = normalizar(nome ?? '');
  if (KIT_COSTURA.test(texto)) return { tipo: 'outro', origem: 'regex' };
  for (const regra of REGRAS) {
    if (regra.termos.some((t) => temTermo(texto, t))) {
      return { tipo: regra.tipo, origem: 'regex' };
    }
  }
  return { tipo: 'outro', origem: 'regex' };
}
