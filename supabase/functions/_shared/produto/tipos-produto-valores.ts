// ADR-0166: FONTE ÚNICA dos valores canônicos de tipo de produto e de tamanho/numeração.
//
// ATENÇÃO: este arquivo só pode importar outros módulos FOLHA relativos (sem nenhum import
// próprio, como `../ml/medidas-valores.ts`) — nunca `jsr:`/`npm:`, nem `import type`. Ele é
// importado tanto pelo Deno (edges) quanto pelo Vite (`src/lib/tipos-produto.ts`,
// `src/lib/tamanhos.ts`), e o Vite não resolve especificador `jsr:`. Mesmo contrato de
// `_shared/platform-admin/sales-costs.ts`, que `src/lib/custos.ts` já importa.
//
// Antes desta consolidação a whitelist estava redigitada em três arquivos e as listas de
// tamanho só existiam no frontend — o que deixava a edge sem como validar o valor recebido.
import { COMPRIMENTO_PE_CM } from '../ml/medidas-valores.ts';

export type TipoProduto = 'roupa' | 'calcado';

/** Ordem canônica: toda saída saneada respeita esta ordem, não a do payload. */
export const TIPOS_PRODUTO_VALIDOS = ['roupa', 'calcado'] as const;

/** Conjunto fechado decidido no grilling de 2026-09-18. "Único" não mora aqui: virou grade
 *  própria (`unico`, ADR-0220) — o Spike 051 §14 mostrou que ele publica com FILTRABLE_SIZE
 *  multivalorado (P/M/G), o que o §12 não tinha testado. */
export const TAMANHOS_ROUPA = ['P', 'M', 'G', 'GG', 'GGG'] as const;

/** Numeração adulta brasileira + os pares de meio-número que o ML usa. A seção 10 do spike 051
 *  confirma a lista contra a categoria real; ajustar é editar UMA linha, aqui.
 *
 *  Achado real (§13, 2026-09-19): os pares ("33/34" etc.) e as numerações femininas 45/46 são
 *  válidos para CADASTRO (o operador pode escolher), mas não têm guia de tamanhos possível no ML
 *  hoje — `_shared/ml/size-chart.ts` (`COMPRIMENTO_PE_CM`) cobre só números isolados, 33-48
 *  masculino/unissex e 33-44 feminino (dado real do chart STANDARD do próprio ML). Uma família
 *  nesses valores cadastra normal e falha alto só na hora de publicar, com mensagem explicando o
 *  motivo real — não é bug, é limite confirmado do catálogo. */
export const NUMERACOES_CALCADO = [
  '33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46',
  '33/34', '35/36', '37/38', '39/40', '41/42', '43/44', '45/46',
] as const;

/** ADR-0182: grades de roupa além das Letras. Infantil = idade em anos; Calça = numeração
 *  de cintura/quadril brasileira. '34'-'46' colidem com `NUMERACOES_CALCADO` de propósito:
 *  quem decide é `grade_tamanho` da família (ver `gradeDaFamilia`), nunca o valor sozinho. */
export const TAMANHOS_INFANTIL = ['2', '4', '6', '8', '10', '12', '14', '16'] as const;
export const TAMANHOS_CALCA = ['34', '36', '38', '40', '42', '44', '46', '48'] as const;

/** ADR-0220: Tamanho único (equivale a P/M/G no guia do ML) e as faixas de meia. Meia não tem
 *  guia no ML (SOCKS fora dos domínios ativos): a faixa vai crua no SIZE, por isso a lista é
 *  fechada — "39 a 43" e "39-43" virariam dois tamanhos na Reposição. */
export const TAMANHO_UNICO = ['Único'] as const;
export const TAMANHOS_MEIA_ADULTO = ['34-38', '35-39', '39-43', '39-44', '40-46', '44-46'] as const;
export const TAMANHOS_MEIA_IDADE = ['2 a 4 anos', '4 a 6 anos', '6 a 8 anos', '8 a 10 anos', '10 a 12 anos'] as const;
export const TAMANHOS_MEIA_NUMERACAO = ['16-19', '20-23', '24-27', '28-31', '32-35'] as const;

export type GradeTamanho =
  | 'letras' | 'infantil' | 'calca' | 'calcado'
  | 'unico' | 'meia_adulto' | 'meia_idade' | 'meia_numeracao';
// Lida por categoria-familia, publicar-familia-up e cadastrar-produto: o TypeScript NÃO acusa
// grade faltando aqui — o teste de grades relê cada uma (revisão Codex do plano ADR-0220).
export const GRADES_VALIDAS: readonly GradeTamanho[] = [
  'letras', 'infantil', 'calca', 'calcado', 'unico', 'meia_adulto', 'meia_idade', 'meia_numeracao',
];
export const GRADES_MEIA: readonly GradeTamanho[] = ['meia_adulto', 'meia_idade', 'meia_numeracao'];

export const GRADES_DO_TIPO: Record<TipoProduto, readonly GradeTamanho[]> = {
  roupa: ['letras', 'infantil', 'calca', 'unico', 'meia_adulto', 'meia_idade', 'meia_numeracao'],
  calcado: ['calcado'],
};

export function tamanhosDaGrade(g: GradeTamanho): readonly string[] {
  switch (g) {
    case 'letras': return TAMANHOS_ROUPA;
    case 'infantil': return TAMANHOS_INFANTIL;
    case 'calca': return TAMANHOS_CALCA;
    case 'calcado': return NUMERACOES_CALCADO;
    case 'unico': return TAMANHO_UNICO;
    case 'meia_adulto': return TAMANHOS_MEIA_ADULTO;
    case 'meia_idade': return TAMANHOS_MEIA_IDADE;
    case 'meia_numeracao': return TAMANHOS_MEIA_NUMERACAO;
  }
}

export function tipoDaGradeTamanho(g: GradeTamanho): TipoProduto {
  return g === 'calcado' ? 'calcado' : 'roupa';
}

export type Genero = 'masculino' | 'feminino' | 'unissex' | 'meninos' | 'meninas' | 'sem_genero_infantil';
export const GENEROS_ADULTO = ['masculino', 'feminino', 'unissex'] as const;
export const GENEROS_INFANTIL = ['meninos', 'meninas', 'sem_genero_infantil'] as const;
export const GENEROS_VALIDOS: readonly Genero[] = [...GENEROS_ADULTO, ...GENEROS_INFANTIL];

export function generosDaGrade(g: GradeTamanho): readonly Genero[] {
  return g === 'infantil' || g === 'meia_idade' || g === 'meia_numeracao' ? GENEROS_INFANTIL : GENEROS_ADULTO;
}

/** Grade de uma família: a gravada (válida) vence. Sem ela (família legada) só Letras e Calçado
 *  são inferíveis — Calça '34'-'46' é indistinguível de calçado pelo valor, então fica `null`
 *  só quando misturada; sozinha cai em `'calcado'` (comportamento legado, intocado). */
export function gradeDaFamilia(gravada: string | null, tamanhos: readonly string[]): GradeTamanho | null {
  if (gravada && (GRADES_VALIDAS as readonly string[]).includes(gravada)) return gravada as GradeTamanho;
  if (tamanhos.length === 0) return null;
  if (tamanhos.every((t) => (TAMANHOS_ROUPA as readonly string[]).includes(t))) return 'letras';
  if (tamanhos.every((t) => (NUMERACOES_CALCADO as readonly string[]).includes(t))) return 'calcado';
  return null;
}

/** Todos os valores de tamanho aceitáveis para uma org, dados os tipos habilitados.
 *  Org sem tipo → lista vazia → nenhum tamanho é aceitável (INV-1). */
export function tamanhosValidosParaTipos(tipos: readonly string[]): string[] {
  const valores: string[] = [];
  if (tipos.includes('roupa')) {
    for (const g of GRADES_DO_TIPO.roupa) valores.push(...tamanhosDaGrade(g));
  }
  if (tipos.includes('calcado')) valores.push(...NUMERACOES_CALCADO);
  return valores;
}

export function tamanhosDoTipo(tipo: TipoProduto): readonly string[] {
  return tipo === 'roupa' ? TAMANHOS_ROUPA : NUMERACOES_CALCADO;
}

/** Tipo de uma grade JÁ PUBLICADA, inferido dos tamanhos dela (as listas são disjuntas).
 *  `null` se vazio, misto ou com valor desconhecido — quem chama recusa, nunca adivinha. */
export function tipoDaGrade(tamanhos: readonly string[]): TipoProduto | null {
  if (tamanhos.length === 0) return null;
  for (const tipo of TIPOS_PRODUTO_VALIDOS) {
    const lista = tamanhosDoTipo(tipo);
    if (tamanhos.every((t) => lista.includes(t))) return tipo;
  }
  return null;
}

/** FONTE ÚNICA da regra "é grade" (Codex r4 #1): só as variações INCLUÍDAS contam — uma excluída
 *  não publica e não pode decidir o que o anúncio é. Todas sem tamanho → `simples`; todas com →
 *  `grade`; mistura → `mista` (estado que nenhum fluxo deveria produzir; quem chama recusa). */
export function classificarFamilia(
  vivas: Array<{ tamanho: string | null; excluida_da_publicacao: boolean }>,
): 'simples' | 'grade' | 'mista' {
  const incluidas = vivas.filter((v) => !v.excluida_da_publicacao);
  const comTamanho = incluidas.filter((v) => v.tamanho?.trim()).length;
  if (comTamanho === 0) return 'simples';
  return comTamanho === incluidas.length ? 'grade' : 'mista';
}

/** `false` = a numeração cadastra normal, mas hoje NÃO tem guia de tamanhos possível no ML para
 *  esse gênero (pares de meio-número; 45/46 no feminino). Valor fora de `NUMERACOES_CALCADO`
 *  (tamanho de roupa) não é assunto desta função e devolve `true`.
 *
 *  Unissex reaproveita a tabela masculina (Spike 051 §13 — o ML não publica STANDARD "Sem
 *  gênero"), exatamente como `tabelaComprimentoPe` faz em `_shared/ml/size-chart.ts`.
 *  O front (`src/lib/tamanhos.ts`) delega para cá e acrescenta só o caso "gênero ainda vazio". */
export function numeracaoPublicavel(
  numeracao: string,
  genero: Genero,
): boolean {
  if (!(NUMERACOES_CALCADO as readonly string[]).includes(numeracao)) return true;
  const tabela = genero === 'feminino' ? COMPRIMENTO_PE_CM.feminino : COMPRIMENTO_PE_CM.masculino;
  return numeracao in tabela;
}
