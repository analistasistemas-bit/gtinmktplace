// ADR-0151: cria as famílias de kit vinculado a partir de uma família-base.
//
// NÃO roda `process-familia` (D-3): a família nasce copiando categoria/atributos/descrição
// da base, já em `status='pronto'`. Se rodasse depois, título/preço/atributos poderiam
// divergir do preview que o operador confirmou, furando a revisão humana (D-4).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  aplicarKitNosAtributos, unidadesPorPack, tipoParaCategoria, montarAtributosML, atributosFaltantesGenerico,
  FALTANTE_ATRIBUTOS_NAO_VALIDADOS, type AtributoML,
} from '../_shared/categoria/atributos.ts';
import { resolverAtributosGenericos } from '../_shared/categoria/resolver-atributos-genericos.ts';
import type { InputAtributos, AtributoAlvo } from '../_shared/ai/atributos-llm-core.ts';
import { completarObrigatorios } from '../_shared/categoria/completar-obrigatorios.ts';
import { faltantesEditaveis, validarValorAtributo, type CampoFaltante } from '../_shared/categoria/faltantes-editaveis.ts';
import type { AtributoSchema } from '../_shared/categoria/schema.ts';
import { derivarCodigos, codigosJaUsados } from '../_shared/produto/codigos.ts';
import { gtinOuNull } from '../_shared/produto/gtin.ts';
import { listarKitsVivos } from '../_shared/estoque/kit.ts';
import { EMBED_MODULOS, kitLigado, skusParticipantes } from '../_shared/kit-variacao/politica.ts';
import { mensagemNcm, ncmsInvalidos } from '../_shared/fiscal/ncm-oficial.ts';
import { forcarMarcaDoProduto, marcaParaCriacao } from '../_shared/categoria/marca-org.ts';
import { itemIdDaBase, propostaGaleriaBase } from '../_shared/kit-variacao/galeria-base.ts';
import type { FotoPeca } from '../_shared/kit-variacao/galeria-pecas.ts';
// Ciclo de import com criar-kit-variacao (STRIP_*) é seguro: os dois lados só usam o outro dentro de funções.
import { ehPreviaReprovada, fotoDaOrg } from '../criar-kit-variacao/processar.ts';
import { baseTemFullML } from '../_shared/ml/base-full.ts';
import { MSG_FULL_OPERADOR } from '../_shared/ml/full.ts';

export interface KitSolicitado {
  multiplicador: number;
  chaveCadastro: string;
  titulo: string;
  descricao: string;
  preco: number;
  gtin: string | null;
  imagemPath: string | null;
  alturaCm: number;
  larguraCm: number;
  comprimentoCm: number;
  atacado: unknown[] | null;
  /** ADR-0204: ids da proposta (fotos 2 a 7 da base) que o operador manteve. Ausente/[] → sem galeria. */
  galeria?: string[];
}

// ponytail: teto anti-abuso do corpo; a proposta tem no máximo MAX_FOTOS_BASE_KIT (6) ids.
const MAX_IDS_GALERIA_PEDIDO = 20;

/** Corpo HTTP → KitSolicitado (index.ts). `galeria` fora do formato vira ausente: nunca bloqueia a criação. */
export function parseKit(raw: unknown): KitSolicitado | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.multiplicador !== 'number' || typeof r.chave_cadastro !== 'string' || !r.chave_cadastro
    || typeof r.titulo !== 'string' || typeof r.descricao !== 'string' || typeof r.preco !== 'number'
  ) {
    return null;
  }
  return {
    multiplicador: r.multiplicador,
    chaveCadastro: r.chave_cadastro,
    titulo: r.titulo,
    descricao: r.descricao,
    preco: r.preco,
    gtin: typeof r.gtin === 'string' ? r.gtin : null,
    imagemPath: typeof r.imagem_path === 'string' ? r.imagem_path : null,
    alturaCm: typeof r.altura_cm === 'number' ? r.altura_cm : 0,
    larguraCm: typeof r.largura_cm === 'number' ? r.largura_cm : 0,
    comprimentoCm: typeof r.comprimento_cm === 'number' ? r.comprimento_cm : 0,
    atacado: Array.isArray(r.atacado) ? r.atacado : null,
    galeria: Array.isArray(r.galeria)
      ? r.galeria.filter((i): i is string => typeof i === 'string' && i !== '').slice(0, MAX_IDS_GALERIA_PEDIDO)
      : undefined,
  };
}

/** Corpo da resposta de sucesso do index.ts. */
export function corpoSucesso(r: ResultadoCriarKits) {
  return { ok: true, kits: r.kits, publicacaoOk: r.publicacaoOk, loteId: r.loteId, avisos: r.avisos ?? [] };
}

export interface CriarKitInput {
  familiaBaseId: string;
  kits: KitSolicitado[];
  /** Categoria do ML diferente da base, escolhida pelo operador. null/ausente → herda da base. */
  categoriaOverride?: { categoriaMlId: string; categoriaNome: string } | null;
  /** Obrigatórios que o operador escolheu no diálogo (id → valor), quando a IA não resolveu. */
  atributosInformados?: Record<string, string>;
}

export interface KitCriado {
  familiaId: string;
  codigoPai: string;
  codigo: string;
  multiplicador: number;
}

export interface ResultadoCriarKits {
  ok: boolean;
  motivo?: string;
  mensagem?: string;
  /** Só com motivo `atributos_faltantes`: os campos que o operador preenche no diálogo. */
  campos?: CampoFaltante[];
  kits?: KitCriado[];
  /**
   * Resultado do encadeamento de publicação (quando a base já está publicada). `resp.ok`
   * sozinho é falso positivo — ver `deps.encadearPublicacao`/`adicionar-variacoes-familia/
   * index.ts:32-35` — então este bool viaja explícito até a resposta HTTP em vez de o
   * `{ok:true}` externo esconder uma falha de enfileiramento do operador.
   */
  publicacaoOk?: boolean;
  /** Id do lote técnico desta chamada — leva o operador ao relatório (`/relatorio/:loteId`)
   *  pra acompanhar a publicação. Ausente quando todos os kits pedidos já existiam
   *  (kitsFaltando vazio: nenhum lote novo nasce). */
  loteId?: string;
  /** ADR-0204: galeria da base não lida (o kit nasce só com a capa). Nunca impede a criação. */
  avisos?: string[];
}

export interface CriarKitDeps {
  admin: SupabaseClient;
  orgId: string;
  userId: string;
  /** Injetável em teste; produção resolve via resolverConexao + getValidAccessTokenConexao. */
  resolverToken: () => Promise<string>;
  /** Injetável em teste; produção usa lerSchemaAtributos real. */
  lerSchema: (token: string, categoriaId: string) => Promise<AtributoSchema[]>;
  /**
   * Encadeia publicar-familias (server-to-server, JWT do chamador) com os ids das famílias de
   * kit RECÉM-CRIADAS nesta chamada. Só é invocada quando a base já tem `ml_item_id` (caminho
   * Publicados) — ver Step 10 do brief: nunca chame `enfileirarPublicacoes` direto daqui.
   */
  encadearPublicacao: (familiaIds: string[]) => Promise<boolean>;
  /** Só usado quando categoriaOverride cai numa categoria genérica (tipoParaCategoria === 'outro'). */
  llm?: (input: InputAtributos, alvos: AtributoAlvo[]) => Promise<Record<string, string>>;
  /** Marca da org (ADR-0186): fallback de BRAND/MANUFACTURER e, com marca própria, a marca imposta. */
  /** Marca padrão da org (fallback da criação). ADR-0188: a marca do produto vem de `base.marca`. */
  marcaPadrao?: string;
  /** ADR-0223: a base tem item no Full? Ausente = leitura real pelo multiget (token de `resolverToken`). */
  baseTemFull?: (orgId: string, baseCodigoPai: string) => Promise<boolean | 'erro'>;
  /** ADR-0204: injetável em teste (sem rede); produção usa `propostaGaleriaBase`. */
  propostaGaleria?: (p: Parameters<typeof propostaGaleriaBase>[0]) => ReturnType<typeof propostaGaleriaBase>;
}

// O que NÃO se copia da base: identidade, lifecycle, rastros de execução e resultado.
export const STRIP_FAMILIA_KIT = [
  'id', 'criado_em', 'atualizado_em', 'lote_id', 'status', 'chave_cadastro',
  'qstash_message_id', 'erro_mensagem', 'editado_em', 'publicado_em', 'titulo_descartes',
  'mudanca_estrutural', 'ml_item_id', 'ml_permalink', 'codigo_pai',
  'titulo_ml', 'descricao_ml', 'atributos_ml',
  'capa_storage_path', 'capa_ml_picture_id', 'capa2_storage_path', 'capa2_ml_picture_id',
  'capa3_storage_path', 'capa3_ml_picture_id',
  'atacado', 'atacado_status', 'atacado_erro',
  'kit_base_codigo_pai', 'kit_multiplicador',
  // ADR-0200: embed do módulo na leitura da base, não é coluna.
  'organizations',
  // I-2: promoção visual não confirmada no preview do kit (default false / nullable).
  'exibir_com_desconto', 'desconto_pct',
  // M-3: rastros de resultado do anúncio-base, sem sentido pro kit recém-criado.
  'can_invoice', 'can_invoice_causa', 'can_invoice_em', 'fiscal_sincronizado_em',
  // M-4: aponta pra um SKU que não existe na família do kit.
  'variacao_principal_codigo',
  // M-5: análise de mercado é do produto-base; o kit nunca roda process-familia (que a
  // recalcularia), então herdar deixaria o dado permanentemente rotulado como do kit.
  'analise_mercado', 'concorrencia_categoria_id', 'concorrencia_classe', 'concorrencia_origem',
  'concorrencia_preco_min', 'concorrencia_vendedores', 'estrategia_preco', 'estrategia_motivo',
  'preco_reancorado_lider',
] as const;

export const STRIP_VARIACAO_KIT = [
  'id', 'criado_em', 'atualizado_em', 'familia_id', 'codigo',
  'gtin', 'estoque', 'estoque_anterior', 'ml_variation_id', 'ml_picture_id', 'imagem_path',
  'catalog_product_id', 'catalog_listing_id', 'catalog_status', 'catalog_erro',
  'preco_publicado_ml', 'custo', 'peso_gramas',
  'altura_cm', 'largura_cm', 'comprimento_cm', 'preco', 'preco_publicacao',
  'atacado', 'exibir_com_desconto', 'desconto_pct',
] as const;

function clonarSem(row: Record<string, unknown>, strip: readonly string[]): Record<string, unknown> {
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!strip.includes(k)) clone[k] = v;
  }
  return clone;
}

/** Clona a família-base (select('*')) removendo STRIP_FAMILIA_KIT e aplicando os campos do kit. */
export function montarFamiliaKit(
  base: Record<string, unknown>,
  kit: KitSolicitado,
  ctx: { loteId: string; codigoPai: string; atributos: AtributoML[] },
): Record<string, unknown> {
  const clone = clonarSem(base, STRIP_FAMILIA_KIT);
  return {
    ...clone,
    lote_id: ctx.loteId,
    codigo_pai: ctx.codigoPai,
    chave_cadastro: kit.chaveCadastro,
    status: 'pronto',
    operacao: 'CREATE',
    nome_pai: kit.titulo,
    titulo_ml: kit.titulo,
    // o operador confirmou no preview (D-4).
    titulo_editado_pelo_operador: true,
    descricao_pai: kit.descricao,
    descricao_ml: kit.descricao,
    descricao_editada_pelo_operador: true,
    atributos_ml: ctx.atributos,
    // pré-preenchida com a da base, trocável (D-4).
    capa_storage_path: kit.imagemPath,
    // foto nova → picture_id é resolvido no CREATE.
    capa_ml_picture_id: null,
    // vazio por padrão, NÃO herda a base (D-4).
    atacado: kit.atacado ?? null,
    atacado_status: null,
    atacado_erro: null,
    kit_base_codigo_pai: base.codigo_pai,
    kit_multiplicador: kit.multiplicador,
  };
}

/** Clona a variação-base (select('*')) removendo STRIP_VARIACAO_KIT e aplicando os campos do kit. */
export function montarVariacaoKit(
  baseVar: Record<string, unknown>,
  kit: KitSolicitado,
  ctx: { familiaId: string; codigo: string; galeria?: FotoPeca[] },
): Record<string, unknown> {
  const clone = clonarSem(baseVar, STRIP_VARIACAO_KIT);
  return {
    ...clone,
    familia_id: ctx.familiaId,
    codigo: ctx.codigo,
    // null por padrão, NUNCA o da base (D-5).
    gtin: gtinOuNull(kit.gtin),
    // trigger força; explícito por clareza (D-8).
    estoque: 0,
    estoque_anterior: 0,
    custo: Number((Number(baseVar.custo) * kit.multiplicador).toFixed(2)),
    peso_gramas: Number(baseVar.peso_gramas) * kit.multiplicador,
    altura_cm: kit.alturaCm,
    largura_cm: kit.larguraCm,
    comprimento_cm: kit.comprimentoCm,
    preco: kit.preco,
    preco_publicacao: kit.preco,
    // o operador confirmou no preview.
    preco_editado_pelo_operador: true,
    preco_publicado_ml: null,
    // NUNCA a mesma imagem da capa (bug MLB7585283770): capa e variação subiam o mesmo
    // arquivo em uploads separados, o ML devolvia dois picture_id distintos pro mesmo
    // arquivo e a galeria saía com a foto duplicada. Kit tem variação única sem cor
    // (ADR-0151 D-10) — `ordenarFotosVariacao` (_shared/ml/publicar.ts) já resolve
    // `lider = capa ?? propria`, então null aqui faz a variação herdar a capa sem duplicar.
    imagem_path: null,
    ml_picture_id: null,
    ml_variation_id: null,
    catalog_product_id: null,
    catalog_listing_id: null,
    catalog_status: 'pendente',
    catalog_erro: null,
    cor: null,
    cor_hex: null,
    cor_origem: null,
    cor_editada_pelo_operador: false,
    excluida_da_publicacao: false,
    atacado: null,
    // ADR-0204: explícita, NUNCA herdada da base. Array (jsonb), nunca string.
    galeria_ml_fotos: ctx.galeria ?? [],
  };
}

/** ADR-0204: proposta ∩ pedido, na ordem da proposta (o servidor é a autoridade; o cliente só remove). */
function galeriaDoKit(proposta: FotoPeca[], pedido: string[] | undefined): FotoPeca[] {
  if (!pedido?.length) return [];
  const manter = new Set(pedido);
  return proposta.filter((f) => manter.has(f.id)).map(({ id, item }) => ({ id, item }));
}

/**
 * Reserva `qtdKits * 2` números (1 PAI + 1 SKU por kit) e devolve N pares. `derivarCodigos`
 * só devolve UM codigoPai + o resto em `codigos` — aqui a faixa reservada é repartida em pares
 * sequenciais, um por kit, na mesma ordem de `kits`.
 */
function paresDeCodigos(ultimo: number, qtdKits: number): { codigoPai: string; codigo: string }[] {
  const { codigoPai, codigos } = derivarCodigos(ultimo, qtdKits * 2);
  const pares = [{ codigoPai, codigo: codigos[0] }];
  for (let i = 1; i < qtdKits; i++) {
    pares.push({ codigoPai: codigos[2 * i - 1], codigo: codigos[2 * i] });
  }
  return pares;
}

async function reservarCodigos(
  admin: SupabaseClient, orgId: string, qtdKits: number,
): Promise<{ pares: { codigoPai: string; codigo: string }[] } | { erro: string }> {
  const qtd = qtdKits * 2;
  const primeiraReserva = await admin.rpc('proximo_codigo_produto', { p_org: orgId, p_qtd: qtd });
  if (primeiraReserva.error || primeiraReserva.data == null) {
    return { erro: primeiraReserva.error?.message ?? 'sequência indisponível' };
  }
  let pares: { codigoPai: string; codigo: string }[];
  try {
    pares = paresDeCodigos(Number(primeiraReserva.data), qtdKits);
  } catch (e) {
    return { erro: e instanceof Error ? e.message : 'Faixa de códigos inválida.' };
  }
  let usados = await codigosJaUsados(admin, orgId, pares.flatMap((p) => [p.codigoPai, p.codigo]));
  if (usados.length > 0) {
    // Colisão sobre código gerado (D-4.1/D-10): ressincroniza e tenta UMA vez.
    console.warn('criar_kit_vinculado_resync_sequencia', { orgId, usados });
    const reReserva = await admin.rpc('proximo_codigo_produto', { p_org: orgId, p_qtd: qtd, p_resync: true });
    if (reReserva.error || reReserva.data == null) {
      return { erro: reReserva.error?.message ?? 'sequência indisponível' };
    }
    try {
      pares = paresDeCodigos(Number(reReserva.data), qtdKits);
    } catch (e) {
      return { erro: e instanceof Error ? e.message : 'Faixa de códigos inválida.' };
    }
    usados = await codigosJaUsados(admin, orgId, pares.flatMap((p) => [p.codigoPai, p.codigo]));
    if (usados.length > 0) {
      console.error('criar_kit_vinculado_colisao_pos_resync', { orgId, usados });
      return { erro: 'Falha na numeração automática. Tente novamente.' };
    }
  }
  return { pares };
}

/**
 * Erro do gate de faltantes com o que o operador precisa para agir: além do nome do atributo, os
 * valores que a categoria aceita (quando são poucos e conhecidos) e a saída — desde 15/11 o diálogo do
 * kit mostra os campos (`campos` na resposta, emenda do ADR-0151) e a mensagem aponta para eles.
 * Casa o nome vindo de `atributosFaltantesGenerico` (que devolve `a.nome`, não o id) com o schema;
 * ponytail: em empate de nome pega o primeiro — só afeta quais exemplos são exibidos.
 */
export function mensagemFaltantes(faltantes: string[], schema: AtributoSchema[]): string {
  const MAX_EXEMPLOS = 6;
  const porNome = new Map<string, AtributoSchema>();
  for (const s of schema) if (!porNome.has(s.nome)) porNome.set(s.nome, s);

  const detalhe = faltantes.map((nome) => {
    const valores = porNome.get(nome)?.valores ?? [];
    if (valores.length === 0) return nome;
    const exemplos = valores.slice(0, MAX_EXEMPLOS).map((v) => v.nome).join(', ');
    return `${nome} (${exemplos}${valores.length > MAX_EXEMPLOS ? ', …' : ''})`;
  }).join('; ');

  return `A categoria exige atributos que o título e a descrição do produto-base não informam: ${detalhe}. `
    + 'Escolha o valor nos campos "Complete para criar o kit" e confirme de novo.';
}

// SALE_FORMAT/UNITS_PER_PACK fora: o kit sempre os grava pelo N (aplicarKitNosAtributos).
const semCamposDoKit = (schema: AtributoSchema[]) => schema.filter((s) => s.id !== 'SALE_FORMAT' && s.id !== 'UNITS_PER_PACK');

/** Obrigatórios vazios que travam o kit, na forma editável (mesmo critério do gate: sem SIZE/GENDER). */
function camposFaltantes(schema: AtributoSchema[], atributos: AtributoML[]): CampoFaltante[] {
  const s = semCamposDoKit(schema);
  const nomes = atributosFaltantesGenerico(atributos, s);
  return faltantesEditaveis(s, atributos).filter((c) => nomes.includes(c.nome));
}

/**
 * 15/11 (PRODUCT_CONSERVATION, MLB455708): a IA só preenche o que o título/descrição informam, e
 * conservação não consta em texto nenhum — só o operador sabe. Aqui entra o valor que ele escolheu
 * no diálogo: só obrigatório AINDA vazio (nunca sobrescreve a ficha) e validado contra o schema.
 */
export function aplicarInformados(
  schema: AtributoSchema[], atributos: AtributoML[], informados: Record<string, string> | undefined,
): AtributoML[] {
  const novos = camposFaltantes(schema, atributos).flatMap((c) => {
    const bruto = informados?.[c.id];
    const a = typeof bruto === 'string' ? validarValorAtributo(schema, c.id, bruto) : null;
    return a ? [a] : [];
  });
  return novos.length > 0 ? [...atributos.filter((a) => !novos.some((n) => n.id === a.id)), ...novos] : atributos;
}

export async function criarKitsVinculados(
  deps: CriarKitDeps, input: CriarKitInput,
): Promise<ResultadoCriarKits> {
  const { admin, orgId } = deps;

  // ── Validação de payload por kit (não toca banco) ──────────────────────────────────────
  for (const kit of input.kits) {
    if (!Number.isInteger(kit.multiplicador) || kit.multiplicador < 2 || kit.multiplicador > 6) {
      return { ok: false, motivo: 'multiplicador_invalido' };
    }
  }
  for (const kit of input.kits) {
    if (typeof kit.titulo !== 'string' || kit.titulo.length === 0 || kit.titulo.length > 60) {
      return { ok: false, motivo: 'titulo_longo' };
    }
  }
  for (const kit of input.kits) {
    if (typeof kit.preco !== 'number' || !(kit.preco > 0)) {
      return { ok: false, motivo: 'preco_invalido' };
    }
  }
  const multsDaSubmissao = new Set<number>();
  for (const kit of input.kits) {
    if (multsDaSubmissao.has(kit.multiplicador)) return { ok: false, motivo: 'kit_duplicado' };
    multsDaSubmissao.add(kit.multiplicador);
  }

  // ── Idempotência, por kit (ADR-0096 D-9) ───────────────────────────────────────────────
  // `chave_cadastro` é UMA POR KIT — reenviar a mesma lista de uuids devolve as famílias
  // existentes sem criar nada; um subconjunto novo cria só o que falta.
  const chaves = input.kits.map((k) => k.chaveCadastro);
  const { data: existentesFamilias, error: erroExistentes } = await admin.from('familias')
    .select('id, codigo_pai, kit_multiplicador, chave_cadastro, status')
    .eq('org_id', orgId).in('chave_cadastro', chaves);
  if (erroExistentes) return { ok: false, motivo: 'falha_leitura', mensagem: erroExistentes.message };

  const idsExistentes = (existentesFamilias ?? []).map((f) => f.id as string);
  const { data: variacoesExistentes } = idsExistentes.length > 0
    ? await admin.from('variacoes').select('familia_id, codigo').in('familia_id', idsExistentes)
    : { data: [] as { familia_id: string; codigo: string }[] };
  const codigoPorFamilia = new Map(
    (variacoesExistentes ?? []).map((v) => [v.familia_id as string, v.codigo as string]),
  );

  const kitsExistentes: KitCriado[] = (existentesFamilias ?? []).map((f) => ({
    familiaId: f.id as string,
    codigoPai: f.codigo_pai as string,
    codigo: codigoPorFamilia.get(f.id as string) ?? '',
    multiplicador: Number(f.kit_multiplicador),
  }));
  const chavesExistentes = new Set((existentesFamilias ?? []).map((f) => f.chave_cadastro as string));
  const kitsFaltando = input.kits.filter((k) => !chavesExistentes.has(k.chaveCadastro));

  // ── Ler a base ──────────────────────────────────────────────────────────────────────────
  // Carregada mesmo quando TODOS os kits já existem (kitsFaltando vazio): é o `ml_item_id`
  // dela que decide o encadeamento abaixo, inclusive no reenvio puro (kit existente ainda
  // 'pronto'/'erro' — mesmo padrão de `adicionar-variacoes-familia/index.ts:84-105`, que
  // RE-ENCADEIA em vez de devolver sucesso fabricado quando a família idempotente não
  // terminou de publicar).
  const { data: base } = await admin.from('familias').select(`*, ${EMBED_MODULOS}`)
    .eq('id', input.familiaBaseId).eq('org_id', orgId).maybeSingle();
  if (!base) return { ok: false, motivo: 'base_nao_encontrada' };

  // ADR-0200: peça de kit com variação só muda de oferta pela transferência; um kit vinculado daria a ela
  // outra oferta fora desse controle. Antes de criar E de retomar (reenvio de chave antiga re-encadeia kit em
  // `erro`). Org sem o módulo não consulta nada.
  if (kitLigado(base)) {
    try {
      const { data: vs, error: vsErr } = await admin.from('variacoes').select('codigo').eq('familia_id', base.id as string);
      if (vsErr) throw new Error(`variacoes: ${vsErr.message}`);
      const codigos = (vs ?? []).map((v) => v.codigo as string);
      if ((await skusParticipantes(admin, orgId, codigos, true)).size > 0) {
        return {
          ok: false, motivo: 'base_em_kit_variacao',
          mensagem: 'Este produto faz parte de um kit com variação. Kit vinculado não pode usar a mesma peça.',
        };
      }
    } catch (e) {
      return { ok: false, motivo: 'falha_leitura', mensagem: e instanceof Error ? e.message : String(e) };
    }
  }

  // ADR-0223: base no Full → nenhum kit nasce (nem retoma). Leitura que falha não presume "fora do Full".
  const baseFull = await (deps.baseTemFull ?? ((o, b) => baseTemFullML(admin, o, b, deps.resolverToken)))(
    orgId, base.codigo_pai as string,
  );
  if (baseFull === 'erro') {
    return {
      ok: false, motivo: 'base_full_indisponivel',
      mensagem: 'Não foi possível confirmar se a base está no Full. Tente de novo em instantes.',
    };
  }
  if (baseFull) return { ok: false, motivo: 'base_full', mensagem: MSG_FULL_OPERADOR };

  const kitsCriados: KitCriado[] = [];
  // Só existe quando kitsFaltando não é vazio (lote novo nasce dentro do bloco abaixo);
  // reenvio puro (todos os kits pedidos já existiam) não cria lote e devolve undefined.
  let loteId: string | undefined;
  const avisos: string[] = [];

  if (kitsFaltando.length > 0) {
    const { data: variacoesBase } = await admin.from('variacoes')
      .select('*').eq('familia_id', base.id as string);
    if (!variacoesBase || variacoesBase.length === 0) return { ok: false, motivo: 'base_sem_variacao' };
    // Decisão 10 (escopo v1): kit só a partir de produto sem cor.
    if (variacoesBase.length > 1) return { ok: false, motivo: 'base_multivariacao' };
    const baseVar = variacoesBase[0];

    // ADR-0205: `imagem_path` vem do cliente e é gravado com service role — só foto da própria org (mesma regra
    // da policy do bucket). A capa herdada da base (`fotoPath` do preview) não passa pela checagem: foto de
    // quem já saiu da org nunca impede o kit. Vazio/nulo segue como antes.
    const herdadas = new Set([base.capa_storage_path, baseVar.imagem_path].filter((p): p is string => typeof p === 'string'));
    const aConferir = kitsFaltando.map((k) => k.imagemPath).filter((p): p is string => !!p && !herdadas.has(p));
    // Prévia de tentativa reprovada pela verificação (não cobrada) nunca vira capa.
    const previa = aConferir.find(ehPreviaReprovada);
    if (previa) return { ok: false, motivo: 'foto_nao_autorizada', mensagem: 'A foto reprovada na conferência não pode ser usada no kit.' };
    if (aConferir.length > 0) {
      const { data: perfis, error: perfisErr } = await admin.from('profiles').select('id').eq('org_id', orgId);
      if (perfisErr) return { ok: false, motivo: 'falha_leitura', mensagem: `usuários da org: ${perfisErr.message}` };
      const usuarios = new Set((perfis ?? []).map((p) => p.id as string));
      const alheia = aConferir.find((p) => !fotoDaOrg(p, orgId, usuarios));
      if (alheia) {
        return { ok: false, motivo: 'foto_nao_autorizada', mensagem: `A foto ${alheia} não pertence a esta empresa.` };
      }
    }

    // Kit de kit não existe.
    if (base.kit_multiplicador != null) return { ok: false, motivo: 'base_e_kit' };

    // Custo alimenta markup (ADR-0055): nunca pode nascer 0 nem null.
    const custoBase = baseVar.custo == null ? null : Number(baseVar.custo);
    if (custoBase == null || custoBase <= 0) return { ok: false, motivo: 'base_sem_custo' };

    // Peso alimenta frete (ADR-0018).
    const pesoBase = baseVar.peso_gramas == null ? null : Number(baseVar.peso_gramas);
    if (pesoBase == null || pesoBase <= 0) return { ok: false, motivo: 'base_sem_peso' };

    if (!base.categoria_ml_id) return { ok: false, motivo: 'base_sem_categoria' };

    // Tamanhos não repetidos entre os kits desta submissão E os já vivos da base.
    const kitsVivos = await listarKitsVivos(admin, orgId, base.codigo_pai as string);
    const multsVivos = new Set(kitsVivos.map((k) => k.kit_multiplicador));
    if (kitsFaltando.some((k) => multsVivos.has(k.multiplicador))) {
      return { ok: false, motivo: 'kit_duplicado' };
    }

    // ADR-0187: o kit clona o NCM da base — não propaga código fora da tabela oficial. Depois do
    // curto-circuito de idempotência (kitsFaltando vazio nunca chega aqui) e antes de reservar
    // códigos/criar lote. Erro de leitura é falha (fail-closed), nunca "válido".
    try {
      const [invalido] = await ncmsInvalidos(admin, [base.ncm as string | null]);
      if (invalido) {
        return { ok: false, motivo: 'ncm_invalido', mensagem: `${mensagemNcm(invalido)} — corrija no botão Fiscal antes.` };
      }
    } catch (e) {
      return { ok: false, motivo: 'falha_leitura', mensagem: e instanceof Error ? e.message : String(e) };
    }

    // ── Atributos (força SALE_FORMAT=Kit por categoria, uma vez — schema é o mesmo p/ todos) ─
    // Com categoriaOverride: schema e atributos-base são resolvidos pela categoria NOVA, não pela
    // da base — mesma lógica de definir-categoria-familia (curada p/ tipo de aviamento conhecido,
    // genérica+IA p/ categoria "outro"), aplicada aqui ANTES de aplicarKitNosAtributos.
    const categoriaAlvo = input.categoriaOverride?.categoriaMlId ?? (base.categoria_ml_id as string);
    let schema: AtributoSchema[];
    let token: string;
    try {
      token = await deps.resolverToken();
      schema = await deps.lerSchema(token, categoriaAlvo);
    } catch (e) {
      return { ok: false, motivo: 'sem_conexao_ml', mensagem: e instanceof Error ? e.message : String(e) };
    }
    let atributosBase: AtributoML[];
    // tipoAviamentoKit/faltantesKit só existem — e só são LIDOS (mais abaixo, ao montar
    // familiaObj) — no ramo COM override. Declarados aqui fora só pra ficarem visíveis depois do
    // if/else; o gate de faltantes mora DENTRO do else (Fable, 2ª revisão: gate fora do if/else
    // rodaria também no caminho padrão — QUALQUER família fake dos testes pré-existentes tem
    // `atributos_faltantes` preenchido pela string genérica que `linhaFamiliaCheia` usa pra toda
    // coluna sem override explícito, e essa string não tem `.join` — `TypeError` em todo teste
    // que não passa `categoriaOverride`, e regressão real: hoje uma base com
    // `atributos_faltantes` não vazio ainda cria o kit, só trava depois no publish).
    let tipoAviamentoKit: string | undefined;
    let faltantesKit: string[] | undefined;
    // Obrigatórios que a IA acabou de preencher no caminho sem override: saem dos faltantes herdados.
    const nomesResolvidos = new Set<string>();
    if (!input.categoriaOverride) {
      // Caminho intocado: mesma categoria/atributos da base, como hoje. tipo_aviamento/
      // atributos_faltantes da base seguem herdados por montarFamiliaKit (clone), sem tocar aqui.
      atributosBase = forcarMarcaDoProduto((base.atributos_ml as AtributoML[] | null) ?? [], base.marca as string | null);
      // Obrigatório novo da categoria (ex.: PRODUCT_CONSERVATION, 15/11): ver completar-obrigatorios.ts.
      const pedidos = camposFaltantes(schema, atributosBase);
      atributosBase = aplicarInformados(schema, atributosBase, input.atributosInformados);
      for (const c of pedidos) if (atributosBase.some((a) => a.id === c.id)) nomesResolvidos.add(c.nome);
      const c = await completarObrigatorios(
        schema, atributosBase,
        { nome: base.nome_pai as string, descricao: (base.descricao_pai as string | null) ?? undefined },
        deps.llm ?? (() => Promise.resolve({} as Record<string, string>)),
      );
      atributosBase = c.atributos;
      for (const n of c.resolvidos) nomesResolvidos.add(n);
      if (c.faltam.length > 0) {
        return {
          ok: false, motivo: 'atributos_faltantes', mensagem: mensagemFaltantes(c.faltam, schema),
          campos: camposFaltantes(schema, c.atributos),
        };
      }
    } else {
      const tipo = tipoParaCategoria(categoriaAlvo);
      tipoAviamentoKit = tipo;
      // Sentinela de falha do LLM (Fable, 3ª revisão): resolverAtributosGenericos engole erro
      // interno (rede/parse) e devolve `{atributosMl:[], faltantes:[FALTANTE_ATRIBUTOS_NAO_VALIDADOS]}`
      // — sem preservar esse sinal, o recálculo de faltantes abaixo (que ignora
      // resolvido.faltantes de propósito, ver comentário mais adiante) apagaria a única prova de
      // que a IA nem chegou a rodar, e um schema sem obrigatórios além do que a portabilidade
      // cobre publicaria com ficha vazia e nenhum erro.
      let faltantesSentinela: string[] | null = null;
      if (tipo !== 'outro') {
        atributosBase = montarAtributosML(
          tipo, base.nome_pai as string, marcaParaCriacao(base as { marca?: string | null; fornecedor?: string | null }),
          (base.descricao_pai as string | null) ?? undefined, deps.marcaPadrao,
        );
      } else {
        const llm = deps.llm ?? (() => Promise.resolve({} as Record<string, string>));
        // `lerSchema` devolve o schema JÁ lido acima (evita 2º fetch de rede pra mesma
        // categoria — achado da revisão do Fable: um 2º fetch falho/vazio faria
        // resolverAtributosGenericos travar em "schema vazio" mesmo com o 1º fetch ok).
        const resolvido = await resolverAtributosGenericos(
          categoriaAlvo,
          {
            nome: base.nome_pai as string,
            descricao: (base.descricao_pai as string | null) ?? undefined,
            fornecedor: marcaParaCriacao(base as { marca?: string | null; fornecedor?: string | null }),
          },
          { lerSchema: () => Promise.resolve(schema), llm },
          deps.marcaPadrao,
        );
        atributosBase = resolvido.atributosMl;
        if (resolvido.faltantes.includes(FALTANTE_ATRIBUTOS_NAO_VALIDADOS)) {
          faltantesSentinela = resolvido.faltantes;
        }
      }
      // Portabilidade de atributos textuais (Fable, revisão do plano): NET_WEIGHT e outros
      // atributos `value_name` (nunca `value_id` — valores de lista não são portáveis entre
      // categorias) do produto-base valem na categoria nova também, se ela os declarar. Nem
      // montarAtributosML nem resolverAtributosGenericos preenchem number/number_unit (exceto
      // THICKNESS) — sem isto NET_WEIGHT nunca chegaria a aplicarKitNosAtributos pra ser escalado
      // por N. Exclui `list`/`boolean` no schema NOVO (sugestão da revisão Fable): o mesmo id pode
      // ser texto livre numa categoria e lista fechada na outra — herdar o texto cru pra um
      // `value_id` esperado publicaria errado sem nenhum erro visível.
      //
      // Precedência (2ª sugestão da revisão Fable): o valor da base VENCE o recém-derivado pra
      // atributos elegíveis, mesmo quando já resolvido — BRAND/MANUFACTURER/MODEL/NAME que
      // `montarAtributosBase`/`montarAtributosML` preenchem são um default genérico a partir de
      // fornecedor/nome; o que já está em `base.atributos_ml` reflete o que foi de fato confirmado
      // (inclusive edição manual do operador na Revisão da base), então é a fonte mais confiável
      // pra portar quando o id é o mesmo na categoria nova.
      const schemaPorId = new Map(schema.map((s) => [s.id, s]));
      const portaveis = ((base.atributos_ml as AtributoML[] | null) ?? [])
        .filter((a) => {
          const alvo = schemaPorId.get(a.id);
          return a.value_name != null && !a.value_id && alvo != null
            && alvo.valueType !== 'list' && alvo.valueType !== 'boolean';
        });
      const idsPortaveis = new Set(portaveis.map((a) => a.id));
      // ADR-0186: o BRAND portado da base não pode trazer o fornecedor de volta.
      atributosBase = forcarMarcaDoProduto(
        [...atributosBase.filter((a) => !idsPortaveis.has(a.id)), ...portaveis], base.marca as string | null,
      );
      // Recalcula faltantes DEPOIS da portabilidade (não usa resolvido.faltantes direto — ele foi
      // calculado ANTES dos atributos portáveis entrarem, listaria falso-faltante em atributo que
      // a portabilidade acabou de preencher) — EXCETO quando é a sentinela de falha da IA, que
      // preserva-se sempre (ver comentário acima). Recálculo só se aplica à categoria genérica:
      // curada (tipo !== 'outro') nunca teve checagem de faltantes, mesma limitação pré-existente
      // do caminho de definir-categoria-familia — não é regressão introduzida aqui.
      // Exclui SALE_FORMAT do schema usado aqui (Fable, revisão final): mesmo que a categoria
      // marque SALE_FORMAT como required/conditionalRequired, aplicarKitNosAtributos (abaixo,
      // dentro do loop por kit) sempre o força para "Kit" — correto por construção, com seu
      // próprio erro dedicado (categoria_sem_kit) se a categoria não oferecer o valor. Sem esta
      // exclusão, uma categoria como "Leite Infantil" (SALE_FORMAT ligado a UNITS_PER_PACK)
      // bloquearia a criação do kit por um faltante que o passo seguinte já resolveria.
      // UNITS_PER_PACK pelo mesmo motivo: aplicarKitNosAtributos grava o N real; a emenda do ADR-0071
      // (2026-10-27) deixa a quantidade faltando quando a base é "Kit" sem contagem no texto.
      const schemaParaFaltantes = semCamposDoKit(schema);
      if (!faltantesSentinela && tipo === 'outro') atributosBase = aplicarInformados(schema, atributosBase, input.atributosInformados);
      faltantesKit = faltantesSentinela
        ?? (tipo !== 'outro' ? [] : atributosFaltantesGenerico(atributosBase, schemaParaFaltantes));
      // Gate LOUD antes de criar qualquer linha (Fable): kit não passa por Revisão (D-3/D-4,
      // ADR-0151) — se a categoria nova exige atributo que não foi resolvido, falha aqui ou nunca
      // mais. Mesma regra de ouro do ADR-0051 (não publica às cegas). SÓ roda aqui dentro do
      // ramo com override — no caminho padrão nada disso é calculado nem checado.
      if (faltantesKit.length > 0) {
        return {
          ok: false, motivo: 'atributos_faltantes',
          mensagem: faltantesSentinela
            ? 'Não foi possível validar os atributos desta categoria agora — a consulta ao Mercado Livre ou à IA falhou. Tente criar o kit de novo em instantes.'
            : mensagemFaltantes(faltantesKit, schema),
          ...(faltantesSentinela ? {} : { campos: camposFaltantes(schema, atributosBase) }),
        };
      }
    }
    const atributosPorMultiplicador = new Map<number, AtributoML[]>();
    for (const kit of kitsFaltando) {
      try {
        atributosPorMultiplicador.set(
          kit.multiplicador,
          aplicarKitNosAtributos(schema, atributosBase, kit.multiplicador, pesoBase, unidadesPorPack(atributosBase)),
        );
      } catch (e) {
        const status = (e as Error & { status?: number }).status;
        if (status === 400) {
          return { ok: false, motivo: 'categoria_sem_kit', mensagem: (e as Error).message };
        }
        throw e;
      }
    }

    // ── Galeria da base (ADR-0204): só lê o ML se algum kit pediu e a base está publicada. Uma
    //    leitura para todos (mesma base, mesma categoria efetiva). Falha nunca impede a criação. ─
    let proposta: FotoPeca[] = [];
    const itemIdBase = itemIdDaBase(base as { ml_item_id?: string | null });
    if (itemIdBase && kitsFaltando.some((k) => (k.galeria?.length ?? 0) > 0)) {
      try {
        const g = await (deps.propostaGaleria ?? propostaGaleriaBase)({ token, itemIdBase, categoriaKitId: categoriaAlvo });
        proposta = g.fotos;
        avisos.push(...g.avisos);
      } catch (e) {
        avisos.push(`Fotos da base não lidas (${e instanceof Error ? e.message : String(e)}); kit só com a capa.`);
      }
    }

    // ── Códigos (1 PAI + 1 SKU por kit) ──────────────────────────────────────────────────
    const reserva = await reservarCodigos(admin, orgId, kitsFaltando.length);
    if ('erro' in reserva) return { ok: false, motivo: 'falha_numeracao', mensagem: reserva.erro };
    const { pares } = reserva;

    // ── Lote técnico dedicado, nascido em 'publicando' (nunca card de Revisão) ───────────
    const { data: loteNovo, error: loteErr } = await admin.from('lotes')
      .insert({ user_id: deps.userId, org_id: orgId, status: 'publicando', origem: 'manual' })
      .select('id').single();
    if (loteErr || !loteNovo) return { ok: false, motivo: 'falha_lote' };
    loteId = loteNovo.id as string;
    const { data: numeroOrg } = await admin.rpc('proximo_numero_lote', { p_org: orgId });
    if (numeroOrg != null) await admin.from('lotes').update({ numero_org: numeroOrg }).eq('id', loteId);

    // ── Insere UMA família por kit, cada uma em sua própria chamada de .insert() (nunca um
    //    array misto — é isso que impede o bug de união de chaves do PostgREST, ADR-0129). ──
    let algumKitCriado = false;
    for (const [i, kit] of kitsFaltando.entries()) {
      const par = pares[i];
      const familiaObj = montarFamiliaKit(base as Record<string, unknown>, kit, {
        loteId, codigoPai: par.codigoPai, atributos: atributosPorMultiplicador.get(kit.multiplicador)!,
      });
      if (input.categoriaOverride) {
        familiaObj.categoria_ml_id = input.categoriaOverride.categoriaMlId;
        familiaObj.categoria_nome = input.categoriaOverride.categoriaNome;
        familiaObj.tipo_origem = 'manual'; // escolha do operador: confirma a categoria na trava (ADR-0026, 2026-12-11)
        // Gate de publicação (publish-familia-ml/processar.ts:147-151) lê estes dois campos pra
        // decidir se pode publicar — sem sobrescrever aqui, o kit herdaria os da BASE (categoria
        // antiga, atributos_faltantes=[] porque a base já publicou) e o gate passaria assim mesmo,
        // mesmo com a categoria nova exigindo algo não resolvido (bloqueante da revisão Fable).
        familiaObj.tipo_aviamento = tipoAviamentoKit;
        familiaObj.atributos_faltantes = faltantesKit;
      } else {
        // Sem troca de categoria o kit herda os faltantes da base; "quantidade" (Kit sem contagem,
        // emenda 2 ADR-0071) não vale aqui — o N do kit acabou de preenchê-la (revisão Codex).
        const nomeUnits = schema.find((s) => s.id === 'UNITS_PER_PACK')?.nome;
        const herdados = familiaObj.atributos_faltantes;
        if (Array.isArray(herdados)) familiaObj.atributos_faltantes = herdados.filter((f) => f !== nomeUnits && !nomesResolvidos.has(f));
      }
      const { data: familiaCriada, error: famErr } = await admin.from('familias')
        .insert(familiaObj).select('id').single();
      if (famErr || !familiaCriada) {
        if (!algumKitCriado) await admin.from('lotes').delete().eq('id', loteId);
        return { ok: false, motivo: 'falha_criar_familia', mensagem: famErr?.message };
      }
      const familiaId = familiaCriada.id as string;

      const variacaoObj = montarVariacaoKit(baseVar as Record<string, unknown>, kit, {
        familiaId, codigo: par.codigo, galeria: galeriaDoKit(proposta, kit.galeria),
      });
      const { error: varErr } = await admin.from('variacoes').insert(variacaoObj);
      if (varErr) {
        await admin.from('familias').delete().eq('id', familiaId);
        if (!algumKitCriado) await admin.from('lotes').delete().eq('id', loteId);
        return { ok: false, motivo: 'falha_criar_variacao', mensagem: varErr.message };
      }

      algumKitCriado = true;
      kitsCriados.push({
        familiaId, codigoPai: par.codigoPai, codigo: par.codigo, multiplicador: kit.multiplicador,
      });
    }
  }

  // ── Encadeamento (D-2) ──────────────────────────────────────────────────────────────────
  // Base já publicada (ml_item_id != null, caminho Publicados): encadeia agora — kits recém-
  // criados NESTA chamada e, no reenvio (total ou parcial), kits já existentes que ainda não
  // terminaram de publicar ('pronto'/'erro' — 'publicando'/'publicado' ficam de fora, já em
  // voo ou prontos). Base ainda em Revisão (ml_item_id null): NÃO encadeia — é o CREATE da
  // base que reclama estes kits depois (publish-familia-ml/processar.ts). Nunca chame
  // enfileirarPublicacoes direto: publicar-familias faz o claim atômico status →
  // 'publicando' antes de enfileirar.
  let publicacaoOk = true;
  if (base.ml_item_id != null) {
    const idsPendentesExistentes = (existentesFamilias ?? [])
      .filter((f) => f.status === 'pronto' || f.status === 'erro')
      .map((f) => f.id as string);
    const idsParaEncadear = [...kitsCriados.map((k) => k.familiaId), ...idsPendentesExistentes];
    if (idsParaEncadear.length > 0) {
      publicacaoOk = await deps.encadearPublicacao(idsParaEncadear);
    }
  }

  return { ok: true, kits: [...kitsExistentes, ...kitsCriados], publicacaoOk, loteId, avisos };
}
