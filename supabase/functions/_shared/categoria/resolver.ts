import { detectarTipoAviamento, type TipoAviamento } from './detectar.ts';
import { categoriaParaTipo, rotuloParaTipo, tipoParaCategoria } from './atributos.ts';
import type { CategoriaCandidata } from '../ml/domain-discovery.ts';
import { DOMINIOS_SUPORTADOS, dominioAceitaGrade, domainIdSemPrefixo } from '../ml/size-chart.ts';
import type { GradeTamanho } from '../produto/tipos-produto-valores.ts';

// Resolução de categoria em camadas (ADR-0026 / E3). Primeira que vencer manda:
// override → preditor (domain_discovery) → desempate LLM (ambíguo) → manual.
// 'generico' (ADR-0058): só candidato genérico ("Outros") disponível — aplicado como
// fallback visível (badge de aviso no front + busca sempre disponível pra trocar), não
// mais um bloqueio. Distinto de 'manual' (verdadeiro impasse, nenhum candidato serve).
export type OrigemCategoria = 'regex' | 'preditor' | 'ia' | 'manual' | 'generico';

export interface InputCategoria {
  nome: string;
  descricao?: string;
  /** Substantivo do tipo de produto, grounded pelo copywriter (ADR-0054). Alimenta uma 2ª
   * busca ao preditor quando o nome bruto é ruído de SKU (ex.: "EUROROMA 4/6 CORES 600G"). */
  tipoProdutoBusca?: string;
  /** familias.genero (ADR-0166/0182). Só informa o público ao desempate LLM (ADR-0026 emenda
   * 2026-10-17); nunca veta candidato. */
  genero?: string | null;
  /** familias.grade_tamanho (ADR-0182). Família em grade só aceita candidato cujo domínio a
   * publicação da grade aceita — o resto falha alto em `garantirChart`. */
  grade?: GradeTamanho | null;
}

export interface ResultadoCategoria {
  categoriaId: string | null;   // null → 'outro' (operador escolhe na Revisão)
  categoriaNome: string | null; // rótulo humano p/ a Revisão
  tipo: TipoAviamento;
  origem: OrigemCategoria;
}

export interface DepsResolver {
  preditor: (nome: string) => Promise<CategoriaCandidata[]>;
  /**
   * 3 estados (ADR-0054): string = category_id escolhido; null = abstenção DELIBERADA
   * ("nenhum candidato serve" — resolver trava em manual); undefined = falha TÉCNICA
   * (resolver cai no topo específico, comportamento resiliente de sempre).
   */
  llm?: (input: InputCategoria, candidatos: CategoriaCandidata[]) => Promise<string | null | undefined>;
}

// Nomes de categoria genéricos/catch-all que o Mercado Livre usa como bucket residual (ex.:
// "Outros" — validado via API real: MLB1371, MLB190440, MLB270264 são literalmente "Outros"
// em domínios distintos). Nunca vencem um candidato específico (ADR-0054, lote #50); sem
// nenhum específico, viram fallback visível em vez de bloqueio (ADR-0058).
const TERMOS_GENERICOS = ['outro', 'outros', 'outra', 'outras', 'diverso', 'diversos', 'diversa', 'diversas', 'geral', 'general', 'otro', 'otros'];

export function ehCategoriaGenerica(nomeCategoria: string): boolean {
  const n = normalizarTexto(nomeCategoria);
  return TERMOS_GENERICOS.some((t) => n.includes(t));
}

/** Une candidatos de 2 buscas (bruta + limpa), dedup por categoriaId, bruta-primeiro (preserva
 * os casos que já classificam corretamente com o nome cru — regressão dos lotes 42-49). */
function mesclarCandidatos(a: CategoriaCandidata[], b: CategoriaCandidata[]): CategoriaCandidata[] {
  const vistos = new Set<string>();
  const out: CategoriaCandidata[] = [];
  for (const c of [...a, ...b]) {
    if (vistos.has(c.categoriaId)) continue;
    vistos.add(c.categoriaId);
    out.push(c);
  }
  return out;
}

// Pistas fortes de vertical: termos inequívocos no título (ferramenta elétrica)
// que o preditor do ML às vezes rankeia mal. Conservador: só corrige quando há
// um candidato compatível na lista do preditor — nunca injeta categoria fixa.
const PISTAS_FORTES: Array<{ termos: RegExp; candidato: RegExp }> = [
  {
    termos: /\b(furadeira|furadeiras|parafusadeira|parafusadeiras|martelete|marteletes)\b/,
    candidato: /\b(furadeira|furadeiras|parafusadeira|parafusadeiras|martelete|marteletes|drill|drills)\b/,
  },
];

function normalizarTexto(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ' ');
}

type VeredictoPista =
  | { tipo: 'escolhido'; candidato: CategoriaCandidata }
  | { tipo: 'sem-candidato' }
  | null;

// Avalia pistas fortes no título:
// - sem pista → null (segue fluxo normal do preditor/LLM);
// - pista + candidato compatível → 'escolhido' (corrige top-1 incompatível);
// - pista + nenhum candidato compatível → 'sem-candidato' (não confiar no topo).
function avaliarPistaForte(input: InputCategoria, candidatos: CategoriaCandidata[]): VeredictoPista {
  const texto = normalizarTexto(`${input.nome} ${input.descricao ?? ''}`);
  for (const pista of PISTAS_FORTES) {
    if (!pista.termos.test(texto)) continue;
    const escolhido = candidatos.find((c) =>
      pista.candidato.test(normalizarTexto(`${c.domainId} ${c.domainName} ${c.categoriaNome}`))
    );
    return escolhido ? { tipo: 'escolhido', candidato: escolhido } : { tipo: 'sem-candidato' };
  }
  return null;
}

/** Função pura (deps injetadas). Resiliente: preditor que lança vira [] → fallback manual. */
export async function resolverCategoria(input: InputCategoria, deps: DepsResolver): Promise<ResultadoCategoria> {
  // 1. Override determinístico por vertical (zero regressão nos aviamentos). Família em grade
  // nunca é aviamento (ADR-0220: "meia de fio de algodão" caía em Fios e Cadarços).
  // Emenda 2026-12-11: o override só vale se o preditor também sugerir a categoria dele, ou se o preditor não
  // responder (resiliência de sempre). Termo genérico ("costura", "fita") mandava "kit de costura" para Fios e
  // Cadarços e "fita adesiva" para Fitas de Cetim, e o ML finaliza anúncio em categoria errada.
  const { tipo } = detectarTipoAviamento(input.nome);
  const catOverride = input.grade ? null : categoriaParaTipo(tipo);
  const override: ResultadoCategoria | null = catOverride
    ? { categoriaId: catOverride, categoriaNome: rotuloParaTipo(tipo), tipo, origem: 'regex' }
    : null;

  // 2. Preditor nativo do ML — busca pelo nome bruto SEMPRE; busca pela query limpa
  // (tipo_produto_busca, ADR-0054) só quando ela existe, em paralelo. Nomes tipo SKU
  // (marca+especificação, ex.: "EUROROMA 4/6 CORES 600G 610MT") são ruído pra busca
  // textual do ML — a query limpa resolve sem descartar o que já funciona hoje (a
  // busca bruta continua rodando e entra primeiro no merge, preservando os lotes 42-49).
  const buscaLimpa = input.tipoProdutoBusca?.trim();
  const [brutos, limpos] = await Promise.all([
    deps.preditor(input.nome).catch(() => [] as CategoriaCandidata[]),
    buscaLimpa ? deps.preditor(buscaLimpa).catch(() => [] as CategoriaCandidata[]) : Promise.resolve([] as CategoriaCandidata[]),
  ]);
  const candidatos = mesclarCandidatos(brutos, limpos);
  // Confirmado pelo preditor → origem 'preditor' (a trava de categoria só confere o que não teve esse aval).
  if (override && candidatos.some((c) => c.categoriaId === override.categoriaId)) return { ...override, origem: 'preditor' };
  if (override && candidatos.length === 0) return override;
  return escolherEntreCandidatos(input, candidatos, deps.llm);
}

/**
 * Passos 3–4 do resolver sobre candidatos JÁ buscados (pista forte → genéricos → desempate LLM →
 * topo específico). Exportado p/ o fallback por catálogo do concorrente (process-familia) passar
 * pelo MESMO desempate, em vez de aplicar o 1º específico às cegas.
 */
export async function escolherEntreCandidatos(
  input: InputCategoria,
  candidatos: CategoriaCandidata[],
  llm?: DepsResolver['llm'],
): Promise<ResultadoCategoria> {
  // Bug PAI 00000064 (2026-10-18): o topo BABY_SWIMWEAR venceu o SWIMWEAR que estava na lista, e
  // a publicação da grade recusa BABY_SWIMWEAR. Sem candidato publicável → manual (operador escolhe).
  // Domínio desconhecido (vazio) não é descartado: garantirChart lê o domínio pelo id na publicação.
  const grade = input.grade;
  if (grade) {
    candidatos = candidatos.filter((c) => {
      const d = domainIdSemPrefixo(c.domainId);
      return !d || (DOMINIOS_SUPORTADOS.has(d) && dominioAceitaGrade(d, grade));
    });
  }
  if (candidatos.length === 0) {
    return { categoriaId: null, categoriaNome: null, tipo: 'outro', origem: 'manual' };
  }
  const topo = candidatos[0];
  // Genéricos da lista COMPLETA (não só quando "só sobrou genérico"): usado como rede de
  // segurança sempre que o fluxo abaixo desistiria de um específico. Ex. real (ADR-0058,
  // lote 51): "BAINHA INSTANTÂNEA" traz ["Outros"/genérico, "Bainhas para Facas"/específico
  // errado] — o específico é rejeitado (falso-amigo), mas o genérico do SEGMENTO certo
  // (Artes e artesanatos) estava disponível o tempo todo; travar em manual jogava fora essa
  // informação. Nunca escolhe um específico errado — só resgata um genérico já candidato.
  const genericos = candidatos.filter((c) => ehCategoriaGenerica(c.categoriaNome));
  const genericoOuManual = (): ResultadoCategoria => {
    if (genericos.length === 0) return { categoriaId: null, categoriaNome: null, tipo: 'outro', origem: 'manual' };
    const g = genericos[0];
    return { categoriaId: g.categoriaId, categoriaNome: g.categoriaNome, tipo: tipoParaCategoria(g.categoriaId), origem: 'generico' };
  };

  // Pista forte de vertical: corrige top-1 incompatível quando há candidato
  // compatível; se a pista existe mas nenhum candidato bate, não auto-atribui
  // categoria errada — cai no genérico do segmento se houver, senão manual.
  const pista = avaliarPistaForte(input, candidatos);
  if (pista?.tipo === 'escolhido' && pista.candidato.categoriaId !== topo.categoriaId) {
    return { categoriaId: pista.candidato.categoriaId, categoriaNome: pista.candidato.categoriaNome, tipo: tipoParaCategoria(pista.candidato.categoriaId), origem: 'ia' };
  }
  if (pista?.tipo === 'sem-candidato') {
    return genericoOuManual();
  }

  // 3. Candidatos genéricos ("Outros" etc.) nunca vencem um específico (ADR-0054, lote #50)
  // — separados ANTES de qualquer decisão. Zero candidato específico → aplica o genérico
  // (topo, que aqui é necessariamente um deles) como fallback visível em vez de travar a
  // família (ADR-0058): o operador vê o selo de aviso na Revisão e busca/troca quando quiser.
  const especificos = candidatos.filter((c) => !ehCategoriaGenerica(c.categoriaNome));
  if (especificos.length === 0) {
    return genericoOuManual();
  }
  const topoEspecifico = especificos[0];

  // 4. Desempate LLM — roda sempre que houver ≥1 candidato específico (não só em
  // ambiguidade). Abstenção deliberada (null): nunca aceita o falso-amigo que sobrou —
  // cai no genérico do segmento se a busca também trouxe um (ADR-0058), senão manual.
  // Falha técnica (undefined) → cai no topo específico (resiliente, comportamento de sempre).
  if (llm) {
    const resultado = await llm(input, especificos).catch(() => undefined as string | null | undefined);
    if (resultado === null) {
      return genericoOuManual();
    }
    if (typeof resultado === 'string') {
      const escolhido = especificos.find((c) => c.categoriaId === resultado);
      if (escolhido && escolhido.categoriaId !== topoEspecifico.categoriaId) {
        return { categoriaId: escolhido.categoriaId, categoriaNome: escolhido.categoriaNome, tipo: tipoParaCategoria(escolhido.categoriaId), origem: 'ia' };
      }
    }
    // resultado undefined (falha técnica) ou string fora do closed-set: cai no fallback abaixo.
  }

  return { categoriaId: topoEspecifico.categoriaId, categoriaNome: topoEspecifico.categoriaNome, tipo: tipoParaCategoria(topoEspecifico.categoriaId), origem: 'preditor' };
}
