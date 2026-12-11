import {
  extrairContagem, extrairLargura, extrairMetragem, NUM, RE_CONTAGEM_TOKEN, RE_METRAGEM_TOKEN,
} from './titulo.ts';
import { LOJA_NUNCA_MARCA, marcaDoFornecedor } from './titulo-marcas.ts';
import { ORDEM_LEITURA, ORDEM_LEITURA_GRADE, TODOS_SLOTS, type SlotTitulo, type TituloSlots } from './titulo-slots.ts';
import { COR_NAO_IDENTIFICADA, COR_VISION_INDEFINIDA, ehCorIndefinida } from '../cor/indefinida.ts';
import { codigoAposRef, extrairCorDoTexto, extrairCorECodigo } from '../cor/extrair.ts';

export interface DadosFonteTitulo {
  nomePai: string;
  descricaoPai: string;
  /** tipo_produto_busca já validado por validarTipoProdutoBusca (ADR-0054). */
  tipoProdutoBusca: string;
  /** Cores REAIS da família (sem 'Outra' nem placeholder de cor não identificada). */
  cores: string[];
  fornecedor: string | null;
  /** ADR-0184: família grade (toda variação incluída com tamanho) → título de roupa. */
  grade?: boolean;
  /** `familias.genero` (ADR-0182). Só usado na grade, para o slot `publico`. */
  genero?: string | null;
  /**
   * Emenda ADR-0044 (2026-12-02): cores que NÃO podem ser cravadas no título (Beleza sem atributo
   * de cor). Ausente ou vazio = pipeline de sempre. Prevalece sobre a injeção de `cores`.
   */
  coresVetadas?: string[];
  /** NOME de cada variação (planilha). Só para tirar o código REF da cor no título (ADR-0099, 11/12). */
  nomesVariacoes?: string[];
}

function normalizar(s: string): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

// T4 — o comprador não busca por abreviação de estoque.
const ABREVIACOES: Array<[RegExp, string]> = [
  [/\bC\/(?=[A-ZÁ-Ú])/gi, 'COM '],
  [/\bS\/(?=[A-ZÁ-Ú])/gi, 'SEM '],
  [/\bP\/(?=[A-ZÁ-Ú])/gi, 'PARA '],
  [/\bNIQ\b/gi, 'NIQUELADO'],
  [/\bAG\b/gi, 'AGULHA'],
  [/\bHEXAG\b/gi, 'HEXAGONAL'],
  [/\bESP\./gi, 'ESPECIAL '],
  [/\bBCO\b/gi, 'BRANCO'],
  [/\bDESL\b/gi, 'DESLIZE'],
];

// T4/T5 — ruído de planilha e código interno, descartados inteiros (não traduzidos).
const RUIDO = [
  /^TAM\s*(UND|VR|VAR)?$/i,   // "TAM UND", "TAM VR", "TAM"
  /^C\s*VAR$/i,
  /^CORES?$/i,                 // "CORES" indicando só que há variação
  /^[A-Z]{1,4}-\d{2,3}(-[A-Z]{1,3})?$/i, // T-007, BAR-03-VR
  /^REF\.?\s*\d+$/i,           // REF.275
  /^GRD\s*\d+$/i,              // GRD 7
];

// Dimensão composta: 10X15CM, 10 x 12, 3,00 X 1,80, 12X3.1X5CM. Unidade opcional no fim.
// Flag `i` porque a planilha grava a unidade em CAIXA ALTA ("10X15CM"); sem ela a unidade
// ficava de fora e a dimensão saía mutilada ("10X15").
// O `\b` depois da unidade impede que o "M" de "3,00 X 1,80 Metros" seja lido como unidade e
// vire um "M" solto pendurado no fim da medida.
const RE_DIMENSAO_COMPOSTA = /\d+(?:[.,]\d+)?\s*[xX]\s*\d+(?:[.,]\d+)?(?:\s*[xX]\s*\d+(?:[.,]\d+)?)*(?:\s*(?:mm|cm|m)\b)?/i;

// Medida simples (mm/cm/m, não composta) que a IA escreveu. Usada só pra achar candidatos a
// "ancorados" no texto-fonte — extrairLargura/extrairMetragem não são a única forma de a fonte
// garantir um dado (bug real: "FITAS VELUDO 25MM CORES C/1MT" não tem a palavra LARGURA perto do
// 25MM, então extrairLargura devolve null e o 25mm que a IA extraiu corretamente era descartado
// — 13 famílias de fitas/bordado/pompom colapsavam em 4 títulos por perder o discriminador).
const RE_MEDIDA_SIMPLES = new RegExp(`${NUM}\\s*(?:mm|cm|m)\\b`, 'gi');

// Versão global de RE_DIMENSAO_COMPOSTA só pra mascarar "10X15CM" durante a canonicalização de
// unidade abaixo — a dimensão composta é tratada em outro guard (aplicarGuardsTitulo) e não pode
// sair daqui alterada (nem "10x15cm" nem "10X15cm").
const RE_DIMENSAO_COMPOSTA_G = new RegExp(RE_DIMENSAO_COMPOSTA.source, 'gi');

// Unidade de medida canônica (achado do experimento A/B, 2026-08-02): a IA às vezes escreve a
// unidade por extenso ou abreviada com espaço ("500 Metros", "13,71 MT"), e isso atravessa o
// pipeline intocado quando a fonte não tem NENHUMA medida extraível — o bloco de dimensão em
// aplicarGuardsTitulo só roda quando extrairMetragem/extrairLargura acham algo (fonte real:
// "L.LIZA GROSSA CORES", sem medida nenhuma no nome). Por isso a canonicalização mora aqui, no
// passo de higienização que roda pra TODOS os slots independente da fonte.
// Cada entrada exige um NÚMERO imediatamente antes (\s* opcional) e \b no fim — o boundary evita
// que uma alternativa curta case sozinha dentro de uma palavra maior (ex.: "M" dentro de
// "METROS") mesmo que seja tentada primeiro pelo motor de regex; ainda assim a mais longa vem
// primeiro em cada grupo. SEM abreviação de uma letra só (M/G/L): "G" e "L" colidem com tamanho
// de roupa (P/M/G/GG) e com a convenção de fornecedor "L.CLEA" deste catálogo — fora do que o
// plano pediu, e um "3 G" ou "5 L.CLEA" virando "3g"/"5l.CLEA" seria pior que o bug original.
const CONVERSOES_UNIDADE: Array<[RegExp, string]> = [
  [new RegExp(String.raw`(${NUM})\s*(?:MILIMETROS|MILÍMETROS|MM)\b`, 'gi'), 'mm'],
  [new RegExp(String.raw`(${NUM})\s*(?:CENTIMETROS|CENTÍMETROS|CM)\b`, 'gi'), 'cm'],
  [new RegExp(String.raw`(${NUM})\s*(?:MILILITROS|ML)\b`, 'gi'), 'ml'],
  [new RegExp(String.raw`(${NUM})\s*(?:METROS|METRO|MTS|MT)\b`, 'gi'), 'm'],
  [new RegExp(String.raw`(${NUM})\s*(?:GRAMAS|GRAMA|GR)\b`, 'gi'), 'g'],
  [new RegExp(String.raw`(${NUM})\s*(?:QUILOS|QUILO|KG)\b`, 'gi'), 'kg'],
  [new RegExp(String.raw`(${NUM})\s*(?:LITROS|LITRO|LT)\b`, 'gi'), 'l'],
  [new RegExp(String.raw`(${NUM})\s*(?:UNIDADES|UNIDADE|UNDS|UNID|UND|UN)\b`, 'gi'), 'un'],
  [new RegExp(String.raw`(${NUM})\s*(?:PEÇAS|PECAS|PEÇA|PECA|PÇS|PCS|PC)\b`, 'gi'), 'pc'],
];

// Mesmos alvos de comprimento de CONVERSOES_UNIDADE, mas sem exigir dígito antes — usada só pra
// absorver uma unidade por EXTENSO logo depois de uma dimensão composta ("10 X 15 Centimetros"),
// onde o dígito que ancoraria a conversão normal já foi consumido pela dimensão em si. Restrita
// a comprimento (mm/cm/m) porque RE_DIMENSAO_COMPOSTA só faz sentido como medida de comprimento
// — o próprio sufixo opcional dela já é só mm|cm|m.
const SUFIXO_COMPRIMENTO_POS_COMPOSTA: Array<[RegExp, string]> = [
  [/^\s*(?:MILIMETROS|MILÍMETROS|MM)\b/i, 'mm'],
  [/^\s*(?:CENTIMETROS|CENTÍMETROS|CM)\b/i, 'cm'],
  [/^\s*(?:METROS|METRO|MTS|MT)\b/i, 'm'],
];

function converterUnidadesSegmento(segmento: string): string {
  let out = segmento;
  for (const [re, canon] of CONVERSOES_UNIDADE) {
    out = out.replace(re, (_, num: string) => `${num}${canon}`);
  }
  return out;
}

// Divide em segmentos ao redor da dimensão composta em vez de mascarar com um marcador —
// mais simples e sem risco de um marcador colidir com o próprio texto. Só os segmentos FORA
// da dimensão composta passam pela conversão; ela atravessa intocada. Quando uma unidade por
// extenso vem colada logo depois da composta ("10 X 15 Centimetros"), gruda no fim dela — sem
// isso o dígito já consumido pela composta deixaria essa unidade sem número pra ancorar e ela
// atravessaria intocada, o mesmo bug que este guard existe pra fechar.
function canonicalizarUnidades(v: string): string {
  const partes: string[] = [];
  let cursor = 0;
  for (const m of v.matchAll(RE_DIMENSAO_COMPOSTA_G)) {
    const inicio = m.index ?? 0;
    partes.push(converterUnidadesSegmento(v.slice(cursor, inicio)));
    let composta = m[0];
    let fim = inicio + m[0].length;
    const resto = v.slice(fim);
    for (const [re, canon] of SUFIXO_COMPRIMENTO_POS_COMPOSTA) {
      const suf = resto.match(re);
      if (suf) {
        composta += canon;
        fim += suf[0].length;
        break;
      }
    }
    partes.push(composta);
    cursor = fim;
  }
  partes.push(converterUnidadesSegmento(v.slice(cursor)));
  return partes.join('');
}

/** Passo 2 do pipeline: higieniza e canonicaliza o que a IA devolveu. */
export function normalizarSlots(slots: TituloSlots): TituloSlots {
  const out = { ...slots };
  for (const slot of TODOS_SLOTS) {
    let v = (out[slot] ?? '').trim().replace(/\s{2,}/g, ' ');
    // T2: separador e caractere decorativo nunca chegam ao título. A instrução no prompt não
    // basta — o formato antigo "proibia" adjetivo vazio e ele saía em 35% dos anúncios.
    v = v.replace(/[|★•·]/g, ' ').replace(/\s{2,}/g, ' ').trim();
    for (const [re, sub] of ABREVIACOES) v = v.replace(re, sub);
    v = v.replace(/\s{2,}/g, ' ').trim();
    if (RUIDO.some((re) => re.test(v))) v = '';
    v = canonicalizarUnidades(v);
    out[slot] = v;
  }
  return out;
}

function jaContem(valor: string, agulha: string): boolean {
  return new RegExp(`\\b${agulha.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(valor);
}

// Mesmo espírito de jaContem, mas para comparar um NÚMERO cru (sem letra de unidade) contra um
// texto que pode ter a unidade colada logo depois ("1,80m"). \b falha nessa fronteira porque
// dígito e letra são ambos \w — jaContem('3,00 X 1,80m', '1,80') dava falso-negativo, e a medida
// da fonte era cravada de novo (CRITICAL-1: "Tecido Helanca 3,00 X 1,80m 1,80m"). Aqui a fronteira
// é "não dígito/vírgula", que tolera uma letra de unidade emendada de qualquer lado.
//
// N1 (achado do revisor pós-CRITICAL-1): o número cru é CEGO à unidade — "25" em "25mm" batia
// como "já ancorado" contra a metragem "25m" só por coincidência numérica, apagando uma metragem
// REAL ("FRANJA 5MM ... 5MT": largura 5mm e metragem 5m são medidas DIFERENTES do mesmo produto,
// e a metragem sumia). O `(?!\s*(?:mm|cm))` recusa esse falso-positivo: só nega o match quando o
// número é seguido de uma unidade de COMPRIMENTO CURTO diferente de metro — "1,80m" (unidade
// própria do CRITICAL-1) continua batendo porque "m" sozinho não é "mm" nem "cm".
function numeroAncorado(base: string, numero: string): boolean {
  const escapado = numero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\d,])${escapado}(?!\\s*(?:mm|cm))(?![\\d,])`, 'i').test(base);
}

// Termo cujas palavras já estão em outro slot não é recravado — duplicaria o dado no título
// ("Lapis de Escrever Resina 7 Verde ... Verde 7", lote #33). Não exige ordem nem adjacência:
// "Verde 7" está coberta por "RESINA 7 VERDE".
function todasPalavrasCobertas(texto: string, termo: string): boolean {
  const alvo = normalizar(texto);
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  return palavras.length > 0 && palavras.every((w) => jaContem(alvo, w));
}

// Fallback para termo composto que a IA devolve colado ("pompom") enquanto o nome já usa a
// forma espaçada ("POM POM") — a checagem por palavra inteira não bate porque o espaço quebra
// a contiguidade. Só entra em jogo quando a checagem por palavra falha (lote #33).
function termoColado(texto: string, termo: string): boolean {
  const semEspacoTexto = normalizar(texto).replace(/\s+/g, '');
  const semEspacoTermo = normalizar(termo).replace(/\s+/g, '');
  return semEspacoTermo.length > 0 && semEspacoTexto.includes(semEspacoTermo);
}

// Sinônimos concorrentes para "tipo de fio" que a descrição usa para o MESMO produto. Não usa
// tipo_aviamento (categoria ML) como sinal: o bucket "Fios e Cadarços" mistura barbante/fio/linha
// legítimos (ADR-0054).
const SINONIMOS_TIPO_FIO = ['LINHA', 'FIO', 'BARBANTE'];

// A planilha às vezes já declara qual sinônimo é o certo: por extenso ("FIO NAUTICO") ou pela
// abreviação "L." (convenção do catálogo: L.CLEA = "Linha Cléa").
function tipoFioDeclaradoNoNome(nomePai: string): string | null {
  if (/^L\./i.test(nomePai.trim())) return 'LINHA';
  const m = nomePai.match(/\b(LINHA|FIO|BARBANTE)\b/i);
  return m ? m[1].toUpperCase() : null;
}

/**
 * ADR-0070: corrige a 1ª palavra de `produto` quando ela é um sinônimo de tipo de fio DIFERENTE
 * do que nome_pai declara (bug lote #63: "FIO CLÉA 1000" quando a planilha diz "L.CLEA").
 * Sem sinal em nome_pai não mexe — conservador por construção, nunca inventa a partir de
 * sinônimo só grounded na descrição.
 */
function corrigirTipoFio(produto: string, nomePai: string): string {
  const declarado = tipoFioDeclaradoNoNome(nomePai);
  if (!declarado) return produto;
  const palavras = produto.split(/\s+/);
  const primeira = normalizar(palavras[0] ?? '');
  if (primeira === declarado || !SINONIMOS_TIPO_FIO.includes(primeira)) return produto;
  palavras[0] = declarado;
  return palavras.join(' ');
}

// Só contagem canônica (10un, 12pc) com número > 1 sobrevive no slot `quantidade`.
// Devolve null para qualquer outra coisa — inclusive para o que a IA escreveu no slot errado.
function contagemValida(valor: string | null): string | null {
  const m = valor?.trim().match(/^(\d+)\s*(un|pc)$/i);
  if (!m) return null;
  return Number(m[1]) > 1 ? `${m[1]}${m[2].toLowerCase()}` : null;
}

/**
 * Temas comemorativos (ADR-0115). Lista FECHADA, no mesmo espírito de ADJETIVOS_VAZIOS: o tema
 * só entra no título se a fonte o contiver, e só se estiver aqui. Um extrator genérico
 * ("a palavra depois de ESTAMPAS DE") arrastaria qualquer substantivo para dentro do `produto`,
 * que é o slot incortável — errar ali é caro.
 *
 * A grafia da direita é a que vai para o título; a comparação usa a forma normalizada da chave.
 */
const TEMAS: Array<[string, string]> = [
  ['natal', 'Natal'],
  ['natalino', 'Natal'],
  ['natalina', 'Natal'],
  ['pascoa', 'Páscoa'],
  ['halloween', 'Halloween'],
  ['carnaval', 'Carnaval'],
  ['festa junina', 'Festa Junina'],
  ['sao joao', 'Festa Junina'],
  ['dia das maes', 'Dia das Mães'],
  ['dia dos pais', 'Dia dos Pais'],
  ['dia dos namorados', 'Dia dos Namorados'],
  ['ano novo', 'Ano Novo'],
  ['reveillon', 'Réveillon'],
];

// Injetar no `produto` (incortável) é o que garante que o tema sobreviva ao corte de 60 chars —
// mas por isso mesmo pode tornar inviável um título que cabia. O teto protege o caso extremo:
// `produto` e `medida` são os dois slots que nunca saem, então deixar 20 chars para `medida`
// mantém o par dentro do limite. Estourando, o tema é abandonado — título sem tema é pior que
// título nenhum, que é o que TituloInviavelError produziria.
const MAX_PRODUTO_COM_TEMA = 40;

/**
 * Crava o tema comemorativo no slot `produto` quando a fonte o declara e a IA o descartou.
 *
 * Medido em 12/08/2026 com a instrução já no prompt: a fonte "Tecido Oxford Liso de 10m Estampas
 * Exclusivas de Natal Premium" produziu `produto = "Tecido Oxford Liso"` e um título de 37 chars
 * — sobrava espaço e o tema saiu mesmo assim. É a mesma lição do ADR-0099 (prompt não garante),
 * agora medida para tema.
 */
function cravarTema(produto: string, textoFonte: string): string {
  if (!produto.trim()) return produto;
  const fonte = normalizar(textoFonte);
  const achado = TEMAS.find(([chave]) => jaContem(fonte, chave));
  if (!achado) return produto;

  const [, grafia] = achado;
  // Já coberto pela IA (ex.: produto = "Tecido Oxford Natal") → não duplica.
  if (todasPalavrasCobertas(produto, grafia)) return produto;

  // "Estampa Natal" quando a fonte fala de estampa; só "Natal" quando é o produto que é temático
  // (ex.: "Bola de Natal"). Prefixar "Estampa" sem respaldo inventaria um atributo.
  // `normalizar` devolve MAIÚSCULAS sem acento — o teste precisa casar nessa forma.
  const sufixo = /\bESTAMP/.test(fonte) ? `Estampa ${grafia}` : grafia;
  const novo = `${produto} ${sufixo}`;
  return novo.length <= MAX_PRODUTO_COM_TEMA ? novo : produto;
}

/** ADR-0198: sem número, cor que o nome não declara veio de embalagem ou ingrediente. */
function corNaoDeclarada(variacao: string, nomePai: string): boolean {
  return !/\d/.test(variacao) && !!extrairCorDoTexto([variacao]) && !jaContem(normalizar(nomePai), normalizar(variacao));
}

// Só letras e dígitos, sem acento/caixa: "Outra.", "OUTRA" e "(sem cor identificada)" comparam iguais.
const semPontuacao = (s: string) => normalizar(s).replace(/[^A-Z0-9]/g, '');
const SENTINELAS = new Set([COR_VISION_INDEFINIDA, COR_NAO_IDENTIFICADA].map(semPontuacao));
const letras = (s: string) => normalizar(s).match(/\p{L}+/gu) ?? [];

/**
 * Emenda ADR-0044 (2026-12-02): `variacao` sob veto, a partir do que a IA escreveu. A cor vetada
 * nunca tem dígito (decidirCorBeleza não veta cor com código — o título fica o de hoje).
 * - Sentinela ('Outra', placeholder), em qualquer caixa/pontuação, nunca entra.
 * - Se toda palavra é de cor vetada, ficam só os números: "Rosa 12", "Rosa,12" → "12". "Rosa
 *   Mosqueta" e "Tratamento Intensivo Diário 2" ficam. "Café" com vetada "Marrom Café" sai — com
 *   cor única o guard já o trocava pela cor, e mantê-lo duplicaria o "Café" de `modelo`.
 * - Cor PURA do dicionário que o nome não declara sai, como na ADR-0198 ("Preto", "Rosa Claro");
 *   ingrediente que só contém cor ("Rosa Mosqueta") fica.
 */
function variacaoSobVeto(v: string, vetadas: string[], nomePai: string): string {
  if (SENTINELAS.has(semPontuacao(v)) || !semPontuacao(v)) return '';
  const vetadasPalavras = new Set(vetadas.flatMap(letras));
  if (letras(v).every((p) => vetadasPalavras.has(p))) return (v.match(/\d+(?:[.,]\d+)*/g) ?? []).join(' ');
  const extraida = extrairCorDoTexto([v]);
  return extraida && normalizar(v) === normalizar(extraida) && corNaoDeclarada(v, nomePai) ? '' : v;
}

/**
 * Passo 3: crava os dados que a fonte garante e a IA costuma descartar sob o teto de 60 chars.
 * Opera sobre SLOTS, nunca sobre a string final — é o que impede injeção e corte de disputarem
 * a mesma ponta do texto.
 */
export function aplicarGuardsTitulo(slots: TituloSlots, fonte: DadosFonteTitulo): TituloSlots {
  const out = { ...slots };
  semCodigosRef(out, fonte);
  const textoFonte = `${fonte.nomePai}\n${fonte.descricaoPai}`;

  // Tipo de produto (ADR-0054): nome só de marca+especificação não diz o que o produto É.
  // "Já presente?" tem de olhar os slots preenchidos, não só `produto` (IMPORTANT-1): fonte com
  // tipoProdutoBusca='barbante' e a IA já tendo posto 'Barbante' em `sinonimo` só checando
  // `produto` prefixava de novo → "Barbante Euroroma 4/6 Barbante".
  //
  // N3 (achado do revisor): nem toda cobertura é DURÁVEL. Este guard roda ANTES do corte de 60
  // chars (titulo-montar.ts) — se a única cobertura estiver num slot cortável que o corte
  // remove, a decisão de não prefixar era otimista demais e o tipo some do título inteiro sem
  // este guard nunca saber. `produto`/`medida` são sempre duráveis (nunca cortados). Um slot
  // cortável só conta quando é MENOR que o prefixo que seria injetado — sinonimo='Barbante' (8
  // chars) cobrindo tipo='barbante' (prefixo 'BARBANTE ', 9 chars) é mais barato de menter do
  // que reprefixar, e curto o bastante pra estar entre os últimos a cair no corte; já
  // aplicacao='Barbante para Croche' (21 chars) é a aposta oposta — o corte deita esse slot
  // antes de qualquer coisa perto de `produto`, e contar com ele como cobertura é a falsa
  // segurança que este achado corrigiu. Limitação conhecida, documentada e aceita: `variacao`
  // discriminadora (ADR-0099) também é incortável na montagem final, mas sua condição depende
  // de `fonte.cores` de um jeito que este guard — rodando antes do bloco de cor mais abaixo —
  // não replica; tratada aqui como slot cortável comum. Nenhum caso real conhecido depende
  // disso; documentar como follow-up se aparecer.
  const tipo = fonte.tipoProdutoBusca?.trim();
  if (tipo) {
    const palavras = normalizar(tipo).split(/\s+/).filter((w) => w.length >= 3);
    const prefixo = `${tipo.toUpperCase()} `;
    // ADR-0184: na grade só conta o que a grade RENDERIZA — `medida`/`modelo` são descartados lá.
    // Emenda ADR-0184 (2026-10-18): na grade o sinônimo é o 1º a ser cortado, nunca cobre o tipo.
    const duravel = (slot: SlotTitulo) =>
      slot === 'produto' || (!fonte.grade && slot === 'medida')
      || (!(fonte.grade && slot === 'sinonimo') && out[slot].length < prefixo.length);
    const textoDuravel = (fonte.grade ? ORDEM_LEITURA_GRADE : ORDEM_LEITURA).filter((s) => out[s] && duravel(s)).map((s) => out[s]).join(' ');
    const presente = palavras.some((w) => jaContem(normalizar(textoDuravel), w))
      || termoColado(textoDuravel, tipo);
    if (palavras.length > 0 && !presente) out.produto = `${prefixo}${out.produto}`.trim();
  }

  // Tipo de fio (ADR-0070): roda DEPOIS do bloco acima de propósito — o bloco de tipo de
  // produto pode ter acabado de prefixar um sinônimo (ex.: "FIO DE CROCHÊ"), e é esse prefixo
  // que precisa ser corrigido também, não só o que a IA escreveu originalmente.
  // ADR-0099 (emenda 11/12): roda depois do prefixo de tipo, que pode ter posto o termo alternativo.
  aplicarTipoPreferido(out, fonte);

  out.produto = corrigirTipoFio(out.produto, fonte.nomePai);

  // Tema comemorativo (ADR-0115). Roda depois dos dois blocos acima porque opera sobre o
  // `produto` já definitivo — prefixar antes faria corrigirTipoFio reescrever o tema junto.
  out.produto = cravarTema(out.produto, textoFonte);

  // Dimensão composta (10X15CM, 3,00 X 1,80) não é capturada por extrairMetragem nem por
  // extrairLargura, e às vezes é o ÚNICO dado que distingue famílias irmãs — as quatro
  // SACO DE ORGANZA e o Tecido Helanca 3,00 X 1,80 do catálogo real. Ela SEMPRE entra na
  // frente. A versão anterior a condicionava a "a fonte ainda não cobriu", que a apagava
  // exatamente quando a IA acertava e trazia dimensão e metragem juntas.
  const metragem = extrairMetragem(fonte.nomePai);
  const largura = extrairLargura(textoFonte);
  if (metragem || largura) {
    const composta = out.medida.match(RE_DIMENSAO_COMPOSTA)?.[0]?.trim();
    // Medida simples que a IA escreveu FORA da composta (não recontar "15CM" de dentro de
    // "10X15CM") e que aparece LITERALMENTE na fonte (nome ou descrição) — só o texto ancora,
    // não o regex de largura/metragem, que não cobre todo formato real ("25MM" sem a palavra
    // LARGURA por perto). jaContem é por palavra inteira: não confunde "1m" ancorado com o "1M"
    // de dentro de "13,71MT".
    const foraDaComposta = composta ? out.medida.replace(composta, '') : out.medida;
    const tokensAncorados = [...foraDaComposta.matchAll(RE_MEDIDA_SIMPLES)]
      .map((m) => m[0].trim())
      .filter((tok) => jaContem(textoFonte, tok));
    // Não repetir o que a dimensão composta ou uma medida já ancorada da IA já expressam: em
    // "3,00 X 1,80 Metros" a fonte extrai "1,80m", que a composta já contém. Compara sem a
    // unidade, com fronteira tolerante a ela colada (numeroAncorado, CRITICAL-1).
    const baseAncorada = [composta, ...tokensAncorados].filter(Boolean).join(' ');

    // metragem: só compara contra o que JÁ ESTÁ em `medida` (baseAncorada), nunca contra os
    // outros slots. Dois motivos pra não ampliar: (1) número cru colide entre unidades
    // diferentes — "FITA 10MT C/10UND" tem metragem "10m" e quantidade "10un", ambos "10"; um
    // match por número em qualquer slot apagaria a metragem achando-a "já coberta" pela
    // quantidade. (2) o guard de limpeza cross-slot logo abaixo (medidaCravadaDaFonte) só
    // remove RE_METRAGEM_TOKEN de outros slots quando `medida` foi de fato cravada — se este
    // bloco decidir não cravar por achar o número em outro slot, aquele guard ainda assim tira
    // a menção de lá, e a metragem some do título inteiro (achado do revisor).
    const metragemJaAncorada = metragem != null && numeroAncorado(baseAncorada, metragem.replace(/[a-z]+$/i, ''));

    // largura: compara contra `produto` além de `baseAncorada` (IMPORTANT-1) — o guard de tipo
    // de produto acima pode já ter prefixado a mesma largura em `produto` ("FITA VELUDO 25MM" +
    // fonte "LARGURA: 25MM" duplicava pra "Fita Veludo 25mm 25mm"). Usa o TOKEN completo
    // ("25mm"), não o número cru: RE_METRAGEM_TOKEN (guard de limpeza abaixo) nunca intersecta
    // mm/cm, então uma largura remanescente em `produto` nunca é limpa de lá por aquele guard.
    //
    // N2 (achado do revisor): RESTRITO a `produto` de propósito — não ao título inteiro. `produto`
    // é incortável e nunca zerado por nenhum guard seguinte; `variacao`/`marca`/`sinonimo` e
    // qualquer slot cortável NÃO são: `variacao` pode ser zerada duas dezenas de linhas abaixo
    // (multi-cor), `marca`/`sinonimo` podem ser zerados por validarSlotsAncorados, e um slot
    // cortável pode ser derrubado no corte de 60 chars — em qualquer um desses casos, "já
    // coberta" era falso: o cobridor sumia e a largura, nunca cravada, sumia junto (o próprio
    // argumento de `corJaCoberta`, mais abaixo, contra suprimir por cobertura não-durável).
    const textoLarguraAncorada = [baseAncorada, out.produto].filter(Boolean).join(' ');
    const larguraJaAncorada = largura != null && jaContem(textoLarguraAncorada, largura);

    const restantes = [
      metragem != null && !metragemJaAncorada ? metragem : null,
      largura != null && !larguraJaAncorada ? largura : null,
    ].filter((v): v is string => v != null);
    out.medida = [composta, ...tokensAncorados, ...restantes].filter(Boolean).join(' ').trim();
  }

  // Quantidade: costuma vir só na descrição ("pacote com 10 unidades"). A fonte vence a IA,
  // que erra o slot com frequência — observado em execução real: com a fonte
  // "FRANJA 5MM 100%FIBRA DE POLI 5MT" a IA pôs quantidade="5m" (metragem, não contagem) e o
  // título saiu com "5m" duas vezes.
  //
  // Contagem 1 NÃO entra, venha da fonte ou da IA: "CONTÉM: 1 UNIDADE" é boilerplate da
  // planilha (49 das 91 famílias com contagem extraível, medido em produção) e "1 unidade" é
  // a suposição padrão do comprador — ocuparia caractere do título sem informar nada.
  const contagemDaFonte = contagemValida(extrairContagem(textoFonte));
  out.quantidade = contagemDaFonte ?? contagemValida(out.quantidade) ?? '';

  // A fonte é a autoridade sobre metragem e contagem, e ela já foi cravada em `medida`/
  // `quantidade` acima. Menção sobrevivente em QUALQUER outro slot é duplicata — quase sempre a
  // versão arredondada que a IA inventou (lote #65: "13,71MT" real e "13,7MT" inventada no mesmo
  // título; lote #40: "C/100UND" em `produto` duplicando a `quantidade` "100un"). O guard antigo
  // (garantirMetragemTitulo) limpava a string inteira com RE_METRAGEM_TOKEN; aqui limpamos slot a
  // slot. Só roda quando a fonte de fato cravou o dado — sem isso, apagaria uma metragem/
  // contagem legítima que a IA trouxe e a fonte não tem.
  const medidaCravadaDaFonte = Boolean(metragem || largura);
  for (const slot of ORDEM_LEITURA) {
    if (slot === 'medida' || slot === 'quantidade' || !out[slot]) continue;
    let v = out[slot];
    if (medidaCravadaDaFonte) v = v.replace(RE_METRAGEM_TOKEN, ' ');
    if (contagemDaFonte) v = v.replace(RE_CONTAGEM_TOKEN, ' ');
    out[slot] = v.replace(/\s{2,}/g, ' ').trim();
  }

  // Emenda ADR-0044 (2026-12-02): o veto parte do que a IA escreveu, já higienizado, e não do
  // que o bloco de cor abaixo injeta — o bloco fica intacto e o veto decide depois dele.
  const variacaoAntesDaCor = out.variacao;

  // Cor única → discriminador da família (anti-duplicado do ML, ADR-0044). Multi-cor não entra:
  // o comprador escolhe na variação, e afirmar uma cor induziria a erro.
  // 'Outra' (veredito do Vision quando não classifica a foto) e o placeholder de cor não
  // identificada NUNCA entram — incidente do lote #31, "OUTRA" publicado no título de um pote
  // de lápis. O guard antigo (garantirCorTitulo) tinha essa trava; ela precisa sobreviver aqui.
  const corUnica = fonte.cores.length === 1 ? fonte.cores[0] : null;
  // Cor cujas palavras já estão em `produto` ou `medida` (ex.: tipo_produto_busca prefixou
  // "Resina 7 Verde" em `produto`) não é recravada em `variacao` — duplicaria o dado no título
  // (lote #33). RESTRITO a produto/medida de propósito: são os únicos slots INCORTÁVEIS
  // (titulo-montar.ts, slotsIncortaveis) — cobertura num slot cortável (ex.: `modelo`) não pode
  // suprimir a cor, senão o corte de 60 chars derruba o slot cobridor E a cor some do título
  // inteiro, gerando duas famílias-irmãs com título idêntico (o oposto do ADR-0044). Duplicação
  // eventual é bem menos grave que perder o discriminador.
  // ADR-0099 (emenda 11/12): o código REF fica na variação ("Ouro JC-004"), nunca no título —
  // não é termo de busca e gasta caractere. No título vai só a cor ("Ouro").
  const corTitulo = corUnica != null ? corSemCodigoRef(corUnica, fonte.nomesVariacoes) : null;
  const corJaCoberta = corTitulo != null && todasPalavrasCobertas(`${out.produto} ${out.medida}`, corTitulo);
  if (corTitulo && !ehCorIndefinida(corTitulo) && !corJaCoberta) {
    out.variacao = corTitulo;
  } else if (fonte.cores.length > 0) {
    // Zera só quando HÁ cor a considerar (1 indefinida/coberta, ou >1 — comprador escolhe).
    // cores.length === 0 fica de fora de propósito (CRITICAL-2): sem variação de cor, o que a
    // IA pôs em `variacao` (tamanho, espessura) é o discriminador da família e não pode ser
    // apagado só porque não existe exatamente uma cor — o garantirCorTitulo antigo nunca
    // deletava, só substituía; devolver '' aqui funde famílias-irmãs sem cor que só diferem por
    // tamanho no mesmo título, e o ML derruba a segunda por duplicado.
    out.variacao = '';
  } else if (corNaoDeclarada(out.variacao, fonte.nomePai)) {
    // ADR-0198: sem cor real, cor que o nome não declara veio de embalagem ou ingrediente.
    // Com número o slot leva calibre ou tamanho (CRITICAL-2) e fica.
    out.variacao = '';
  }
  if (fonte.coresVetadas?.length) out.variacao = variacaoSobVeto(variacaoAntesDaCor, fonte.coresVetadas, fonte.nomePai);

  // Marca: o mapa só corrige a GRAFIA — nunca troca a ENTIDADE (ADR-0101).
  //
  // O mapa é chaveado no FORNECEDOR, que muitas vezes é o fabricante e não a marca do produto:
  // ECOFIBRA fabrica o EUROROMA, DETALLIA distribui a PROGRESSO. Sobrescrever incondicionalmente
  // trocava uma marca que a IA extraiu ANCORADA na fonte por uma razão social ausente dela, e
  // validarSlotsAncorados derrubava a substituta logo depois — o título terminava sem marca
  // nenhuma. Medido em 52 das 304 famílias (`scripts/censo-descartes/`).
  //
  // Por isso o mapa só vence em dois casos: quando não há marca da IA para preservar, ou quando
  // a própria forma do mapa está ancorada na fonte — que é exatamente o caso "a fonte escreveu
  // CIRCULO, o mapa devolve Círculo" para o qual ele foi criado. Quem decide se a marca
  // sobrevive continua sendo validarSlotsAncorados; este guard só escolhe QUAL grafia submeter.
  const doMapa = marcaDoFornecedor(fonte.fornecedor);
  if (doMapa && (!out.marca.trim() || jaContem(normalizar(textoFonte), normalizar(doMapa)))) {
    out.marca = doMapa;
  }

  return out;
}

/**
 * T3 — adjetivo sem dado. Lista fechada dos reincidentes medidos em produção (35% dos títulos
 * terminavam num deles). Proibidos em termos ABSOLUTOS, mesmo vindo da fonte: o sistema não
 * rastreia origem por campo — a fonte é um blob de texto —, então não há como distinguir um
 * atributo técnico declarado pelo fabricante de uma invenção do modelo.
 */
const ADJETIVOS_VAZIOS = [
  'elegante', 'versatil', 'resistente', 'super resistente', 'alta resistencia',
  'alta durabilidade', 'qualidade premium', 'alta qualidade', 'qualidade superior',
  'toque macio', 'macio', 'conforto e controle', 'secagem limpa', 'adesao firme',
  'alta aderencia', 'uso profissional', 'alta performance', 'excelente qualidade',
  'paleta vibrante', 'rolo economico', 'fixacao firme', 'premium', 'melhor',
  'imperdivel', 'promocao', 'oferta', 'pronta entrega', 'envio rapido', 'compre agora',
];

// Adjetivos de marketing que a IA inventa mesmo com a regra no prompt — o prompt não GARANTE
// (bug real do lote #28: "NOVO NOVELO ANNE 500MT", com "NOVO" ausente da planilha). Diferente
// de ADJETIVOS_VAZIOS, que é proibição absoluta do slot inteiro, aqui a remoção é por TOKEN e
// condicional: o termo FICA quando genuinamente consta na fonte.
const MARKETING_TERMOS = new Set([
  'novo', 'nova', 'novos', 'novas', 'lancamento', 'inedito', 'exclusivo', 'exclusiva',
  'original', 'originais', 'premium', 'importado', 'importada', 'imperdivel',
]);

// Normaliza para comparação por token: sem acento, minúsculo, só letras (ignora pontuação e
// número grudados). Comparação é sempre por TOKEN inteiro, nunca substring — não pode confundir
// "NOVO" com "NOVELO".
function normalizarToken(w: string): string {
  return w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
}

// Conectivos/preposições que, sozinhos no fim do valor de um slot, denunciam frase cortada
// pela remoção de um token de marketing (ex.: "PARA ARTESANATO E NOVO" → remove "NOVO" →
// "PARA ARTESANATO E" pendurado). Mesma lista do antigo removerCaudaConectiva.
const CAUDA_CONECTIVA = new Set([
  'E', 'OU', 'DE', 'DA', 'DO', 'DAS', 'DOS', 'COM', 'SEM', 'PARA', 'POR',
  'EM', 'NO', 'NA', 'A', 'O', 'AO', '&',
]);

function removerMarketingNaoAncorado(valor: string, tokensFonte: Set<string>): string {
  const palavras = valor
    .split(/\s+/)
    .filter(Boolean)
    .filter((p) => {
      const n = normalizarToken(p);
      return !MARKETING_TERMOS.has(n) || tokensFonte.has(n);
    });
  // Poda o(s) conectivo(s) que sobraram soltos no fim depois da remoção acima.
  while (palavras.length > 0 && CAUDA_CONECTIVA.has(palavras[palavras.length - 1].toUpperCase())) {
    palavras.pop();
  }
  return palavras.join(' ').trim();
}

/** Passo 4: tudo que sobrevive precisa de respaldo na fonte. */
export function validarSlotsAncorados(slots: TituloSlots, fonte: DadosFonteTitulo): TituloSlots {
  const out = { ...slots };
  const alvoFonte = normalizar(`${fonte.nomePai} ${fonte.descricaoPai}`);

  // T-lote#28: marketing não-ancorado sai por TOKEN de qualquer slot (produto incluso — nada
  // ancorava o slot produto antes disso). Roda ANTES do T3 abaixo de propósito: um termo de
  // marketing pode ser o único sobrevivente de um slot depois de perder as outras palavras
  // ("Novo Premium" → "Premium"), e precisa ainda estar sujeito à proibição absoluta seguinte.
  const tokensFonte = new Set(
    `${fonte.nomePai} ${fonte.descricaoPai}`.split(/\s+/).filter(Boolean).map(normalizarToken),
  );
  // TODOS_SLOTS: os slots da grade (ADR-0184) também passam pelo marketing e pelo T3; fora da
  // grade já chegam vazios, então o não-grade não muda.
  for (const slot of TODOS_SLOTS) {
    if (out[slot]) out[slot] = removerMarketingNaoAncorado(out[slot], tokensFonte);
  }

  // T3: adjetivo vazio sai de QUALQUER slot.
  for (const slot of TODOS_SLOTS) {
    const v = normalizar(out[slot]).toLowerCase();
    if (v && ADJETIVOS_VAZIOS.includes(v)) out[slot] = '';
  }

  // Marca: o mapa deu a grafia, a fonte dá a permissão. Sem menção na fonte, a marca sai —
  // afirmá-la a partir do campo de fornecedor é o que o padrão do ML proíbe.
  if (out.marca) {
    const ehLoja = LOJA_NUNCA_MARCA.includes(normalizar(out.marca));
    // Fronteira de PALAVRA, não substring (IMPORTANT-4): fornecedor='LINHAS SETTA LTDA' dá
    // marca 'Setta', e 'Setta' É substring de 'ROSETTA' — `includes` afirmava a marca a partir
    // de "LINHA ROSETTA 100M", marca falsa que a moderação do ML pune.
    const ancorada = jaContem(alvoFonte, normalizar(out.marca));
    if (ehLoja || !ancorada) out.marca = '';
  }

  // T7: sinônimo só quando presente na fonte. O modelo não pode inventar — "barbante" → "cordão"
  // e "linha" → "fio" trocam a identidade técnica do produto.
  if (out.sinonimo && !alvoFonte.includes(normalizar(out.sinonimo))) out.sinonimo = '';

  return out;
}

// Incortáveis (titulo-montar.ts) ficam de fora: se o slot que os cobre for cortado nos 60 chars,
// o dado sumiria do título.
const NUNCA_REDUNDANTE = new Set<SlotTitulo>(['produto', 'medida', 'variacao']);

/**
 * Passo 5: slot cujas palavras já estão todas em slots anteriores (ordem de leitura) sai — a IA
 * repete o mesmo termo em dois slots (lote #5 Hairfly: modelo "Trat Pós Química" + aplicacao
 * "Pós Química" → "... Pós Química 1000g Pós Química"). Nenhum dado sai do título.
 */
export function removerSlotsRedundantes(slots: TituloSlots): TituloSlots {
  const out = { ...slots };
  let anteriores = '';
  for (const slot of ORDEM_LEITURA) {
    const v = out[slot]?.trim();
    if (!v) continue;
    if (!NUNCA_REDUNDANTE.has(slot) && todasPalavrasCobertas(anteriores, v)) out[slot] = '';
    else anteriores += ` ${v}`;
  }
  return out;
}

// ADR-0099 (emenda 11/12): dicionário FECHADO. Nome e descrição do fornecedor usam tipos
// diferentes para o mesmo produto e a IA alterna entre eles família a família. A 1ª palavra da
// descrição não serve de regra geral ("Oportunidade", "Bastão"…), por isso só pares cadastrados.
const TIPOS_PREFERIDOS = [
  { nome: 'RENDA', descricao: 'PASSAMANARIA', preferido: 'Passamanaria', alternativo: 'Renda' },
];

function aplicarTipoPreferido(out: TituloSlots, fonte: DadosFonteTitulo): void {
  if (fonte.grade) return; // roupa: o tipo é a peça (Vestido de Renda), nunca o aviamento
  const primeira = normalizar(fonte.nomePai).trim().split(/[\s,;]+/)[0];
  const descricao = normalizar(fonte.descricaoPai).trim();
  // A descrição tem de ABRIR dizendo o que a peça é ("A PASSAMANARIA BÚFALO…"); citação de
  // passagem ("use com passamanaria") não troca o tipo.
  const par = TIPOS_PREFERIDOS.find((t) => t.nome === primeira && new RegExp(`^(?:(?:O|A|OS|AS)\\s+)?${t.descricao}S?(?![A-Z])`).test(descricao));
  if (!par) return;
  const termos = new Set([normalizar(par.preferido), normalizar(par.alternativo)]);
  // Barra só separa palavras ('Renda/Passamanaria'); '1/2' fica inteiro.
  const sem = (s: string) => s.split(/[\s,;]+|(?<=\p{L})\/(?=\p{L})/u).filter((w) => w && !termos.has(normalizar(w)));
  out.produto = [par.preferido, ...sem(out.produto)].join(' ');
  // Sinônimo que a IA já pôs ("Galão") fica sozinho: colar "Renda" nele quebra a ancoragem do slot.
  const sinonimo = sem(out.sinonimo);
  out.sinonimo = sinonimo.length ? sinonimo.join(' ') : par.alternativo;
}

const juntar = (s: string) => normalizar(s).replace(/\s+/g, ' ').trim();

/**
 * Cor do título sem o código REF (decisão do Diego, 11/12): "Ouro JC-004" → "Ouro". Só tira quando
 * a MESMA linha da planilha dá essa cor com esse código — número de cor legítimo ("Verde Bandeira
 * 19") fica, mesmo que outra linha tenha "REF.19".
 */
function corSemCodigoRef(cor: string, nomesVariacoes: string[] | undefined): string {
  for (const nome of nomesVariacoes ?? []) {
    const r = extrairCorECodigo(nome);
    const ref = codigoAposRef(nome);
    // O código da cor tem de ser o capturado logo após REF, não outro número da linha.
    if (r?.codigo && ref && juntar(r.codigo) === juntar(ref) && juntar(`${r.cor} ${r.codigo}`) === juntar(cor)) return r.cor;
  }
  // Cor editada pelo operador ("Dourado JC-004"): tira o sufixo se for código FORTE de alguma linha.
  for (const nome of nomesVariacoes ?? []) {
    const ref = codigoAposRef(nome);
    if (ref && /^\p{L}{1,4}[- ]?\d|^\d{3,}-\d/u.test(ref) && juntar(cor).endsWith(` ${juntar(ref)}`)) {
      return cor.trim().split(/\s+/).slice(0, -ref.split(/\s+/).length).join(' ') || cor;
    }
  }
  return cor;
}

/**
 * Tira dos slots os códigos REF (variações e pai) e o marcador "Ref": código não é termo de busca.
 * Só TOKEN INTEIRO ("10,5mm" e "N.10" nunca casam "10"); código só de dígitos exige o marcador REF
 * antes, senão é número legítimo (calibre, tamanho, cor "Verde Bandeira 19").
 */
function semCodigosRef(out: TituloSlots, fonte: DadosFonteTitulo): void {
  const codigos = [...new Set([fonte.nomePai, ...(fonte.nomesVariacoes ?? [])].map(codigoAposRef).filter((c): c is string => !!c))]
    .sort((x, y) => y.length - x.length);
  if (!codigos.length) return;
  const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const alt = (lista: string[]) => lista.map(esc).join('|');
  // Código forte (JC-004, JC 008, AS004, 0384-1555B) sai até sem marcador; numeração (10, N.10,
  // 4/6, 2.5, 10X15) só com REF antes — sem ele é medida/modelo legítimo do produto.
  const forte = (c: string) => /^\p{L}{1,4}[- ]?\d|^\d{3,}-\d/u.test(c);
  const soDigitos = codigos.filter((c) => !forte(c));
  const outros = codigos.filter(forte);
  const ref = String.raw`REF[.:]?\s*`;
  const partes = [
    ...(outros.length ? [`(?:${ref})?(?:${alt(outros)})`] : []),
    ...(soDigitos.length ? [`${ref}(?:${alt(soDigitos)})`] : []),
  ];
  const re = new RegExp(`(?<=^|\\s)(?:${partes.join('|')})[,;]?(?=\\s|$)`, 'giu');
  for (const slot of Object.keys(out) as (keyof TituloSlots)[]) {
    out[slot] = (out[slot] ?? '').replace(re, ' ').replace(/\s+/g, ' ').trim();
  }
}
