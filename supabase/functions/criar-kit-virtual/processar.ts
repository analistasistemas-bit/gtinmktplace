// ADR-0154: publica um Kit Virtual no Mercado Livre (`POST /items/kits`) e registra o resultado
// em `kits_virtuais` + `kits_virtuais_componentes`.
//
// ORDEM DAS ESCRITAS (imposta pelo trigger `kits_virtuais_validar_componentes`, ver a migration
// 20260906140450): a validação de 2..6 componentes roda no `before insert or update` de
// `kits_virtuais` e só morde quando `status='publicado'`. Como a FK composta exige a linha do kit
// ANTES dos componentes, a única sequência que satisfaz as duas coisas é:
//
//   1. `kits_virtuais` nasce em `status='publicando'`  (trigger passa: status <> 'publicado')
//   2. `kits_virtuais_componentes` (2..6 linhas)        (FK satisfeita)
//   3. `POST /items/kits`
//   4. `kits_virtuais` -> `status='publicado'`          (trigger conta 2..6 e aprova)
//
// Inverter 2 e 4 faria o UPDATE do passo 4 estourar 23514 com o anúncio JÁ criado no ML.
//
// O conector nunca lança (ADR-0087): recusa do ML vira `status='erro'` + `erro_mensagem`
// humanizada e uma união discriminada `{ok:false}` — nunca uma exceção que suba pro HTTP.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { PayloadKitVirtual, RespostaKitML } from '../_shared/ml/kit-virtual.ts';
import { moduloHabilitadoStrict } from '../_shared/produto/modulo.ts';
import { LIMITE_TITULO_KIT } from '../_shared/ai/titulo-kit-virtual.ts';
import { exigirFiscalCompletoSePreciso, type FamiliaFiscalRow } from '../_shared/fiscal/gate.ts';
import { EMBED_MODULOS, kitLigado, skusParticipantes } from '../_shared/kit-variacao/politica.ts';
import { ehPreviaReprovada, fotoDaOrg } from '../criar-kit-variacao/processar.ts';

export interface ComponenteKitVirtual {
  userProductId: string;
  quantidade: number;
  /**
   * D-3: fração 0-1 (0.30 = 30%). Vem POR COMPONENTE porque é assim que o nó `bundle` do ML é
   * formado — e é exatamente por isso que a validação abaixo exige que todos sejam iguais antes
   * de qualquer chamada de rede. NÃO é a escala de `configuracoes.desconto_pct` (0-100).
   */
  descontoPct: number;
  /** Enriquecimento best-effort do catálogo local (D-12); nulos não impedem publicar. */
  itemExternoId: string | null;
  codigo: string | null;
  codigoPai: string | null;
}

export interface CriarKitVirtualInput {
  /** Idempotência (ADR-0096): gerada pelo front ao abrir o diálogo, uma por submissão. */
  chaveCadastro: string;
  titulo: string;
  descricao: string | null;
  fotoStoragePath: string | null;
  fotoMlPictureId: string | null;
  componentes: ComponenteKitVirtual[];
}

export interface CriarKitVirtualDeps {
  admin: SupabaseClient;
  orgId: string;
  userId: string;
  /**
   * Ids dos usuários da org (pasta legada do upload manual) — consultado quando vem `fotoStoragePath` ou quando
   * a foto ainda precisa subir a partir do path (gravado ou do input); no máximo uma leitura por chamada.
   */
  usuariosDaOrg(): Promise<string[]>;
  /** URL assinada da foto no storage; `null` quando o path não resolve. */
  urlAssinadaFoto: (path: string) => Promise<string | null>;
  subirFoto: (sourceUrl: string) => Promise<string>;
  /** `GET /pictures/{id}` → `secure_url` (bug real 2026-09-06, ver `_shared/ml/fotos.ts`). */
  buscarSecureUrlFoto: (pictureId: string) => Promise<string>;
  /** `item_id → listing_type_id`, multiget do ML (bug real 2026-09-06, ver `_shared/ml/kit-virtual.ts`). */
  buscarListingTypeComponentes: (itemIds: string[]) => Promise<Map<string, string>>;
  criarKitML: (payload: PayloadKitVirtual) => Promise<RespostaKitML>;
  garantirDescricao: (itemId: string, texto: string) => Promise<void>;
  /** Capa IA (`/kit-virtual-ia/`) com entrega faturada (`kit_variacao_imagens.status='gerada'`) na org. Lança em falha de leitura. */
  capaIaGerada: (path: string) => Promise<boolean>;
  /** Kits `publicado` da org que contêm `userProductId`, com a composição inteira. Lança em falha de leitura. */
  kitsVivos: (userProductId: string) => Promise<KitVivo[]>;
}

export interface KitVivo {
  chaveCadastro: string;
  mlItemId: string;
  componentes: { userProductId: string; quantidade: number }[];
}

const assinatura = (comps: { userProductId: string; quantidade: number }[]) =>
  comps.map((c) => `${c.userProductId}x${c.quantidade}`).sort().join(',');

/**
 * Kit vivo com a MESMA composição (produtos × quantidades, ordem não importa), de outra chave. Roda depois da
 * idempotência: o reenvio de um kit que já foi ao ML volta antes daqui. Desconto, título e foto não entram — o ML trata a composição como o kit.
 * ponytail: sem lock — duas criações simultâneas com chaves diferentes passam juntas; upgrade = coluna de
 * assinatura + unique parcial.
 */
export function kitDuplicado(input: CriarKitVirtualInput, vivos: KitVivo[]): KitVivo | null {
  const alvo = assinatura(input.componentes);
  return vivos.find((k) => k.chaveCadastro !== input.chaveCadastro && assinatura(k.componentes) === alvo) ?? null;
}

export type MotivoCriarKitVirtual =
  | 'chave_invalida'
  | 'titulo_invalido'
  | 'componentes_invalidos'
  | 'componente_duplicado'
  | 'kit_duplicado'
  | 'quantidade_invalida'
  | 'desconto_invalido'
  | 'desconto_divergente'
  | 'listing_type_divergente'
  | 'listing_type_indisponivel'
  | 'falha_listing_type'
  | 'foto_obrigatoria'
  | 'foto_invalida'
  | 'falha_leitura'
  | 'fiscal_componente'
  | 'componente_em_kit_variacao'
  | 'em_andamento'
  | 'falha_criar_kit'
  | 'falha_componentes'
  | 'falha_foto'
  | 'ml_recusou'
  | 'falha_publicar';

export type ResultadoCriarKitVirtual =
  | {
    ok: true;
    kitId: string;
    mlItemId: string;
    mlUserProductId: string | null;
    mlPermalink: string | null;
    /** `true` = reenvio da mesma `chave_cadastro`; NENHUM POST foi feito nesta chamada. */
    jaExistia: boolean;
  }
  | { ok: false; motivo: MotivoCriarKitVirtual; mensagem?: string; kitId?: string };

interface LinhaKit {
  id: string;
  status: string;
  ml_item_id: string | null;
  ml_user_product_id: string | null;
  ml_permalink: string | null;
  foto_storage_path: string | null;
  foto_ml_picture_id: string | null;
  listing_type_id: string;
  atualizado_em: string;
}

// ADR-0200: o módulo da org vem embutido na leitura do kit (org sem `kit_variacao` não consulta nada a mais).
const COLUNAS_KIT = `id, status, ml_item_id, ml_user_product_id, ml_permalink, foto_storage_path, foto_ml_picture_id, listing_type_id, atualizado_em, ${EMBED_MODULOS}`;

/**
 * Lease de `status='publicando'`: acima disso a linha é considerada abandonada (a Edge Function
 * não sobrevive a 3 minutos), abaixo disso presume-se que existe OUTRA chamada no meio do
 * `POST /items/kits` — reaproveitar a linha dela publicaria um segundo kit no ML.
 */
const LEASE_PUBLICANDO_MS = 3 * 60 * 1000;

function leaseVencido(atualizadoEm: string | null): boolean {
  const t = atualizadoEm ? Date.parse(atualizadoEm) : NaN;
  // Timestamp ilegível não pode virar uma trava permanente: sem lease legível, trata como vencido.
  if (Number.isNaN(t)) return true;
  return Date.now() - t > LEASE_PUBLICANDO_MS;
}

/**
 * I1: o path da capa IA é determinístico (`<org>/kit-virtual-ia/<request>.<ext>`) e o objeto pode existir com a
 * linha presa em `pendente_upload` (upload terminou depois do timeout, sem entrega faturada). Qualquer path
 * dessa pasta só vale com a linha `gerada` — uploads manuais (`kit-virtual-<chave>/`) não passam por aqui.
 */
export const ehCapaIaKitVirtual = (path: string) => path.includes('/kit-virtual-ia/');

/** Consulta real usada por `criar-kit-virtual` e `subir-foto-kit-virtual`. Erro de leitura lança (falha fechada). */
export async function capaIaGeradaNoBanco(admin: SupabaseClient, orgId: string, path: string): Promise<boolean> {
  const { data, error } = await admin.from('kit_variacao_imagens').select('request_id')
    .eq('org_id', orgId).eq('storage_path', path).eq('status', 'gerada').limit(1);
  if (error) throw new Error(`kit_variacao_imagens: ${error.message}`);
  return (data ?? []).length > 0;
}

const MSG_FOTO_INVALIDA = 'A foto do kit não pertence a esta organização. Envie a foto de novo.';

/** Recusas que não custam rede. Rodam ANTES de qualquer escrita ou chamada ao ML. */
export function validarKitVirtual(input: CriarKitVirtualInput): MotivoCriarKitVirtual | null {
  if (typeof input.chaveCadastro !== 'string' || !input.chaveCadastro.trim()) return 'chave_invalida';
  if (typeof input.titulo !== 'string' || !input.titulo.trim()) return 'titulo_invalido';
  if (input.titulo.trim().length > LIMITE_TITULO_KIT) return 'titulo_invalido';

  const comps = input.componentes;
  if (!Array.isArray(comps) || comps.length < 2 || comps.length > 6) return 'componentes_invalidos';
  if (comps.some((c) => typeof c.userProductId !== 'string' || !c.userProductId)) return 'componentes_invalidos';
  if (new Set(comps.map((c) => c.userProductId)).size !== comps.length) return 'componente_duplicado';
  if (comps.some((c) => !Number.isInteger(c.quantidade) || c.quantidade < 1 || c.quantidade > 10)) {
    return 'quantidade_invalida';
  }
  if (comps.some((c) => typeof c.descontoPct !== 'number' || !Number.isFinite(c.descontoPct)
    || c.descontoPct < 0 || c.descontoPct >= 1)) {
    return 'desconto_invalido';
  }
  // D-3: o ML exige desconto IDÊNTICO em todos os componentes. Recusar aqui (e não deixar o ML
  // recusar) mantém a divergência visível como erro de composição, não como "o ML não aceitou".
  if (new Set(comps.map((c) => c.descontoPct)).size !== 1) return 'desconto_divergente';

  return null;
}

export type ResolverListingTypeResultado =
  | { listingTypeId: string }
  | { erro: 'listing_type_divergente' | 'listing_type_indisponivel' };

/**
 * Deriva o `listing_type_id` do kit a partir dos componentes reais — bug real 2026-09-06: um
 * default fixo (`gold_pro`) não bate com o listing type publicado dos componentes e o ML recusa
 * o kit inteiro (`listing_type_mismatch`). SEMPRE derivado, nunca recebido pronto: o Refazer
 * (D-8) existe justamente para trocar componente, e reusar o listing type do kit antigo
 * reintroduziria o mesmo `listing_type_mismatch` assim que o componente novo divergisse.
 * `listingTypesPorItem` já veio resolvida (multiget
 * `_shared/ml/kit-virtual.ts:buscarListingTypeItensML`) para os componentes que têm
 * `itemExternoId` (D-12: enriquecimento local best-effort, pode faltar em alguns).
 */
export function resolverListingTypeKit(
  componentes: ComponenteKitVirtual[],
  listingTypesPorItem: Map<string, string>,
): ResolverListingTypeResultado {
  const encontrados = new Set<string>();
  for (const c of componentes) {
    if (!c.itemExternoId) continue;
    const lt = listingTypesPorItem.get(c.itemExternoId);
    if (lt) encontrados.add(lt);
  }
  if (encontrados.size > 1) return { erro: 'listing_type_divergente' };
  if (encontrados.size === 0) return { erro: 'listing_type_indisponivel' };
  return { listingTypeId: [...encontrados][0] };
}

export function montarPayloadKitVirtual(
  input: CriarKitVirtualInput,
  pictureId: string,
  secureUrl: string,
  listingTypeId: string,
): PayloadKitVirtual {
  return {
    family_name: input.titulo.trim(),
    channels: ['marketplace'],
    thumbnail: { id: pictureId, secure_url: secureUrl },
    currency_id: 'BRL',
    listing_type_id: listingTypeId,
    official_store_id: null,
    bundle: {
      type: 'kit',
      // O PRIMEIRO componente é o principal (categoria/domain_id do kit saem dele): a ordem do
      // input é preservada de propósito, nunca reordenada.
      components: input.componentes.map((c) => ({
        type: 'user_product' as const,
        user_product_id: c.userProductId,
        quantity: c.quantidade,
        // `price` deliberadamente AUSENTE do payload (D-3): com automatic_price o ML recusa os
        // dois juntos e o app nunca reprecifica um kit.
        automatic_price: { discount: c.descontoPct },
      })),
    },
  };
}

/**
 * Reivindica a linha do kit de forma ATÔMICA pela unique `(org_id, chave_cadastro)`.
 *
 * Insert-primeiro (e não select-primeiro): duas chamadas simultâneas com a mesma chave só
 * podem produzir UM insert; a perdedora cai no 23505 e relê a linha da vencedora. Um
 * `select` antes do `insert` deixaria a janela aberta e criaria dois kits no ML.
 *
 * Perder o 23505 NÃO autoriza reaproveitar a linha: a vencedora pode estar entre o insert e o
 * `POST /items/kits`, com `ml_item_id` ainda null. Só se reaproveita uma linha claramente
 * abandonada (`erro`, ou `publicando` com o lease vencido) — ver `LEASE_PUBLICANDO_MS`.
 */
async function reivindicarKit(
  deps: CriarKitVirtualDeps, input: CriarKitVirtualInput, listingTypeId: string,
): Promise<{ kit: LinhaKit } | { erro: MotivoCriarKitVirtual; mensagem?: string }> {
  const { admin, orgId, userId } = deps;
  const desconto = input.componentes[0].descontoPct;

  const { data: criado, error } = await admin.from('kits_virtuais').insert({
    org_id: orgId,
    chave_cadastro: input.chaveCadastro,
    titulo: input.titulo,
    descricao: input.descricao,
    desconto_pct: desconto,
    foto_storage_path: input.fotoStoragePath,
    foto_ml_picture_id: input.fotoMlPictureId,
    listing_type_id: listingTypeId,
    status: 'publicando',
    criado_por: userId,
  }).select(COLUNAS_KIT).single();

  if (!error && criado) return { kit: criado as LinhaKit };
  if (!error) return { erro: 'falha_criar_kit' };
  if ((error as { code?: string }).code !== '23505') {
    return { erro: 'falha_criar_kit', mensagem: error.message };
  }

  const { data: existente, error: erroLeitura } = await admin.from('kits_virtuais')
    .select(COLUNAS_KIT)
    .eq('org_id', orgId).eq('chave_cadastro', input.chaveCadastro).maybeSingle();
  if (erroLeitura) return { erro: 'falha_leitura', mensagem: erroLeitura.message };
  if (!existente) return { erro: 'falha_criar_kit', mensagem: 'chave em uso, mas o kit não foi encontrado' };

  const kit = existente as LinhaKit;
  // Já foi ao ML (publicado/encerrado, ou `publicando` que não conseguiu gravar o status):
  // devolvido como está, sem tocar em ML nem em componentes.
  if (kit.ml_item_id) return { kit };

  // Encerrado é terminal (ADR-0222, achado Codex): um kit encerrado sem nunca ter ido ao ML não é
  // "tentativa abandonada" — reaproveitá-lo republicaria o que o admin encerrou.
  // ponytail: checagem na leitura; corrida com o encerrar no mesmo instante fica sem trava.
  if (kit.status === 'encerrado') {
    return { erro: 'kit_duplicado', mensagem: 'Este kit foi encerrado. Abra "Criar kit virtual" de novo para montar outro.' };
  }

  // Concorrência real: a vencedora do 23505 ainda está no meio do CREATE. Reaproveitar a linha
  // dela faria um SEGUNDO `POST /items/kits` (kit órfão no ML) e o delete-then-insert de
  // componentes abaixo apagaria os dela, derrubando o passo 6 no trigger de 2..6.
  if (kit.status === 'publicando' && !leaseVencido(kit.atualizado_em)) {
    return {
      erro: 'em_andamento',
      mensagem: 'Esse kit já está sendo publicado — aguarde alguns segundos e confira em Publicados.',
    };
  }

  // Linha abandonada (`erro` de um CREATE recusado, ou `publicando` com o lease vencido):
  // reaproveitada. Os campos do diálogo são reescritos — este payload é a intenção mais recente
  // do operador. Foto TROCADA na tela (path do input ≠ gravado, já validado no início): path e
  // picture_id vêm JUNTOS do input (null = sobe de novo), senão publicaria a foto antiga (I2).
  // Mesma foto (ou input sem foto): o picture_id já propagado no ML (D-5/ADR-0033) é o ativo
  // mais caro da linha e nunca é sobrescrito por um payload que veio sem ele.
  const fotoTrocada = input.fotoStoragePath !== null && input.fotoStoragePath !== kit.foto_storage_path;
  const { data: atualizado, error: erroUpdate } = await admin.from('kits_virtuais').update({
    titulo: input.titulo,
    descricao: input.descricao,
    desconto_pct: desconto,
    foto_storage_path: fotoTrocada ? input.fotoStoragePath : kit.foto_storage_path ?? input.fotoStoragePath,
    foto_ml_picture_id: fotoTrocada ? input.fotoMlPictureId : kit.foto_ml_picture_id ?? input.fotoMlPictureId,
    listing_type_id: listingTypeId,
    status: 'publicando',
    erro_mensagem: null,
    // Renova o lease explicitamente: o `moddatetime` do Postgres já faria isso, mas o lease é
    // mecanismo deste código e não pode depender de um trigger que alguém possa remover.
    atualizado_em: new Date().toISOString(),
  // ADR-0222 (Codex r2): revalida na gravação — encerrar concorrente não é desfeito.
  }).eq('id', kit.id).eq('org_id', orgId).neq('status', 'encerrado').select(COLUNAS_KIT).single();
  if (erroUpdate || !atualizado) return { erro: 'falha_criar_kit', mensagem: erroUpdate?.message };
  return { kit: atualizado as LinhaKit };
}

/**
 * Passo 6 isolado porque roda em DOIS caminhos: o CREATE normal e a RECUPERAÇÃO de uma linha que
 * já tem `ml_item_id` mas não chegou a `publicado` (o UPDATE anterior falhou). Sem a recuperação
 * o anúncio fica vivo no ML e invisível na tela Publicados — que só lista `publicado` —, sem
 * Encerrar nem Refazer alcançáveis e com os componentes travados pelos guards.
 */
async function transicionarParaPublicado(
  deps: CriarKitVirtualDeps, kitId: string,
  ml: { id: string; userProductId: string | null; permalink: string | null },
): Promise<string | null> {
  const { error } = await deps.admin.from('kits_virtuais').update({
    status: 'publicado',
    ml_item_id: ml.id,
    ml_user_product_id: ml.userProductId,
    ml_permalink: ml.permalink,
    publicado_em: new Date().toISOString(),
    erro_mensagem: null,
  }).eq('id', kitId).eq('org_id', deps.orgId);
  return error?.message ?? null;
}

async function marcarErro(
  deps: CriarKitVirtualDeps, kitId: string, mensagem: string,
): Promise<void> {
  const { error } = await deps.admin.from('kits_virtuais')
    .update({ status: 'erro', erro_mensagem: mensagem })
    .eq('id', kitId).eq('org_id', deps.orgId);
  if (error) console.error('criar_kit_virtual_marcar_erro_falhou', { kitId, erro: error.message });
}

/**
 * A8 (auditoria fiscal 19/10): num kit virtual cada componente fatura com o PRÓPRIO fiscal `single`,
 * então org com módulo fiscal só publica kit cujos componentes estão prontos para nota. Devolve a
 * mensagem de recusa (`fiscal_componente`), `null` (liberado) ou `erro` de leitura (`falha_leitura`).
 * Componente fora do catálogo (sem `codigoPai`) não tem como provar o fiscal → recusa.
 */
async function recusaFiscalComponentes(
  deps: CriarKitVirtualDeps, componentes: ComponenteKitVirtual[],
): Promise<{ motivo: 'fiscal_componente' | 'falha_leitura'; mensagem: string } | null> {
  const { admin, orgId } = deps;
  try {
    if (!(await moduloHabilitadoStrict(admin, orgId, 'fiscal'))) return null;
    for (const c of componentes) {
      if (!c.codigoPai) {
        return {
          motivo: 'fiscal_componente',
          mensagem: `Componente ${c.userProductId} não tem cadastro no PubliAI — não dá para garantir a nota fiscal dele.`,
        };
      }
      const { data: familia, error } = await admin.from('familias').select('*')
        .eq('org_id', orgId).eq('codigo_pai', c.codigoPai).eq('status', 'publicado')
        .order('publicado_em', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      if (error) return { motivo: 'falha_leitura', mensagem: error.message };
      if (!familia) {
        return {
          motivo: 'fiscal_componente',
          mensagem: `Componente ${c.codigoPai} não tem família publicada no PubliAI — não dá para garantir a nota fiscal dele.`,
        };
      }
      try {
        await exigirFiscalCompletoSePreciso(admin, familia as FamiliaFiscalRow);
      } catch (e) {
        if ((e as { status?: number }).status === 400) {
          return { motivo: 'fiscal_componente', mensagem: e instanceof Error ? e.message : String(e) };
        }
        throw e;
      }
      const f = familia as { can_invoice: boolean | null; can_invoice_causa: string | null };
      if (f.can_invoice === false) {
        return {
          motivo: 'fiscal_componente',
          mensagem: `Componente ${c.codigoPai} não está pronto para nota fiscal: ${f.can_invoice_causa ?? 'motivo não informado'}`,
        };
      }
    }
    return null;
  } catch (e) {
    return { motivo: 'falha_leitura', mensagem: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * ADR-0200: peça de kit com variação só muda de oferta pela transferência; o Kit Virtual daria a ela outra
 * oferta fora desse controle. `codigo` do componente é best-effort (D-12), então o SKU também sai do user
 * product do anúncio local. Falha de leitura recusa (`falha_leitura`).
 */
async function recusaKitVariacao(
  deps: CriarKitVirtualDeps, componentes: ComponenteKitVirtual[], ligado: boolean,
): Promise<{ motivo: 'componente_em_kit_variacao' | 'falha_leitura'; mensagem: string } | null> {
  if (!ligado) return null;
  try {
    const { data, error } = await deps.admin.from('anuncios_externos_itens').select('sku')
      .eq('org_id', deps.orgId).in('user_product_id', componentes.map((c) => c.userProductId));
    if (error) throw new Error(`anuncios_externos_itens: ${error.message}`);
    const codigos = [...new Set([
      ...componentes.map((c) => c.codigo).filter((c): c is string => !!c),
      ...(data ?? []).map((r) => r.sku as string),
    ])];
    const emKit = [...await skusParticipantes(deps.admin, deps.orgId, codigos, true)].sort();
    if (emKit.length === 0) return null;
    return {
      motivo: 'componente_em_kit_variacao',
      mensagem: `${emKit.join(', ')} faz(em) parte de kit com variação: o Kit Virtual não pode usar a mesma peça.`,
    };
  } catch (e) {
    return { motivo: 'falha_leitura', mensagem: e instanceof Error ? e.message : String(e) };
  }
}

export async function criarKitVirtual(
  deps: CriarKitVirtualDeps, input: CriarKitVirtualInput,
): Promise<ResultadoCriarKitVirtual> {
  const invalido = validarKitVirtual(input);
  if (invalido) return { ok: false, motivo: invalido };

  const { admin, orgId } = deps;

  // A foto é assinada com a service role: path de outra org (vindo do cliente) vazaria a foto dela
  // para o ML. Recusa ANTES de gravar o path na linha, assinar URL, subir foto ou chamar o ML.
  let usuarios: Promise<Set<string>> | null = null;
  const usuariosDaOrg = () => usuarios ??= deps.usuariosDaOrg().then((ids) => new Set(ids));
  // Prévia reprovada da capa IA (`-tN`) nunca vira foto do kit; a aprovada só com a entrega faturada (I1).
  const fotoAceita = async (path: string) => fotoDaOrg(path, orgId, await usuariosDaOrg()) && !ehPreviaReprovada(path)
    && (!ehCapaIaKitVirtual(path) || await deps.capaIaGerada(path));
  if (input.fotoStoragePath !== null) {
    try {
      if (!await fotoAceita(input.fotoStoragePath)) {
        return { ok: false, motivo: 'foto_invalida', mensagem: MSG_FOTO_INVALIDA };
      }
    } catch (e) { return { ok: false, motivo: 'falha_leitura', mensagem: e instanceof Error ? e.message : String(e) }; }
  }

  // ── 0. listing_type_id ANTES de qualquer escrita — a linha do kit já nasce com ele ────
  // (reivindicarKit) e um default cego (`gold_pro`) é exatamente o bug real 2026-09-06. SEMPRE
  // derivado dos componentes desta submissão, inclusive no Refazer: reusar o listing type do kit
  // antigo reintroduz o `listing_type_mismatch` assim que o componente trocado divergir. Roda
  // mesmo num reenvio idempotente que vai bater em `kit.ml_item_id` daqui a pouco (custo: 1
  // multiget extra num resend — aceitável; NÃO mover pra depois, é o que garante que a linha já
  // nasça com o listing_type_id certo).
  const itemIds = [...new Set(
    input.componentes.map((c) => c.itemExternoId).filter((id): id is string => !!id),
  )];
  let listingTypesPorItem: Map<string, string>;
  try {
    listingTypesPorItem = itemIds.length
      ? await deps.buscarListingTypeComponentes(itemIds)
      : new Map<string, string>();
  } catch (e) {
    // Falha de LEITURA (rede/timeout/5xx do ML) é diferente de "nenhum componente resolveu":
    // não pode virar `listing_type_indisponivel` (400, "os dados não bateram") — é transiente,
    // 502, igual `falha_foto`.
    const msg = `Falha ao consultar o listing type dos componentes no Mercado Livre: ${e instanceof Error ? e.message : String(e)}`;
    return { ok: false, motivo: 'falha_listing_type', mensagem: msg };
  }
  const resolvido = resolverListingTypeKit(input.componentes, listingTypesPorItem);
  if ('erro' in resolvido) {
    const mensagem = resolvido.erro === 'listing_type_divergente'
      ? 'Os componentes têm listing type (Clássico/Premium) diferentes entre si — o Mercado Livre não aceita um kit misto.'
      : 'Não foi possível determinar o listing type (Clássico/Premium) dos componentes.';
    return { ok: false, motivo: resolvido.erro, mensagem };
  }
  const listingTypeId = resolvido.listingTypeId;

  // ── 1. Linha do kit (idempotência atômica) ────────────────────────────────────────────
  const reivindicado = await reivindicarKit(deps, input, listingTypeId);
  if ('erro' in reivindicado) return { ok: false, motivo: reivindicado.erro, mensagem: reivindicado.mensagem };
  const kit = reivindicado.kit;

  // Reenvio da mesma chave num kit que já foi ao ML: devolve a MESMA linha, sem segundo POST.
  if (kit.ml_item_id) {
    // ...mas `publicando`/`erro` COM `ml_item_id` é um anúncio vivo no ML que o passo 6 não
    // conseguiu marcar como publicado — sem refazer a transição aqui ele nunca aparece em
    // Publicados. `encerrado` fica de fora de propósito: ressuscitar um kit fechado de
    // propósito seria pior que o defeito. Falhar de novo devolve `ok:false`, nunca um sucesso
    // que esconde um anúncio invisível.
    if (kit.status === 'publicando' || kit.status === 'erro') {
      const erro = await transicionarParaPublicado(deps, kit.id, {
        id: kit.ml_item_id, userProductId: kit.ml_user_product_id, permalink: kit.ml_permalink,
      });
      if (erro) {
        console.error('criar_kit_virtual_recuperar_publicado_falhou', { kitId: kit.id, itemId: kit.ml_item_id, erro });
        return { ok: false, motivo: 'falha_publicar', mensagem: erro, kitId: kit.id };
      }
    }
    return {
      ok: true,
      kitId: kit.id,
      mlItemId: kit.ml_item_id,
      mlUserProductId: kit.ml_user_product_id,
      mlPermalink: kit.ml_permalink,
      jaExistia: true,
    };
  }

  // ── 1a'. Kit duplicado (2026-11-29): depois da idempotência — reenvio de kit já no ML voltou acima ────────
  let recusaDup: { motivo: MotivoCriarKitVirtual; mensagem: string } | null = null;
  try {
    const dup = kitDuplicado(input, await deps.kitsVivos(input.componentes[0].userProductId));
    if (dup) recusaDup = { motivo: 'kit_duplicado', mensagem: `Já existe um kit igual a este (${dup.mlItemId}). Encerre o atual antes de criar outro.` };
  } catch (e) { recusaDup = { motivo: 'falha_leitura', mensagem: e instanceof Error ? e.message : String(e) }; }
  if (recusaDup) {
    await marcarErro(deps, kit.id, recusaDup.mensagem);
    return { ok: false, ...recusaDup, kitId: kit.id };
  }

  // ── 1a. Kit com variação (ADR-0200): mesmo ponto e mesma liberação de lease do fiscal ────────
  const recusaKit = await recusaKitVariacao(deps, input.componentes, kitLigado(kit));
  if (recusaKit) {
    await marcarErro(deps, kit.id, recusaKit.mensagem);
    return { ok: false, motivo: recusaKit.motivo, mensagem: recusaKit.mensagem, kitId: kit.id };
  }

  // ── 1b. Fiscal dos componentes (A8): DEPOIS do replay (kit já no ML não cria nada) e ANTES de
  // qualquer escrita de componentes ou chamada de criação no ML. Libera o lease ao recusar.
  const recusaFiscal = await recusaFiscalComponentes(deps, input.componentes);
  if (recusaFiscal) {
    await marcarErro(deps, kit.id, recusaFiscal.mensagem);
    return { ok: false, motivo: recusaFiscal.motivo, mensagem: recusaFiscal.mensagem, kitId: kit.id };
  }

  // ── 2. Componentes ANTES do status='publicado' (ver cabeçalho) ────────────────────────
  // Delete-then-insert: no caminho novo é no-op; no reaproveitamento de linha órfã é o que
  // impede o 23505 da unique (kit_id, user_product_id). Seguro porque o kit não está publicado.
  const { error: erroDelete } = await admin.from('kits_virtuais_componentes')
    .delete().eq('kit_id', kit.id).eq('org_id', orgId);
  if (erroDelete) {
    // `marcarErro` aqui não é cosmético: sem ele a linha ficaria em `publicando` e o lease de
    // `reivindicarKit` recusaria a próxima tentativa do operador com 409 por até 3 minutos.
    await marcarErro(deps, kit.id, erroDelete.message);
    return { ok: false, motivo: 'falha_componentes', mensagem: erroDelete.message, kitId: kit.id };
  }

  // Todos os objetos com o MESMO conjunto de chaves — o INSERT em lote do PostgREST une as
  // chaves das linhas e ignora o DEFAULT das colunas ausentes em alguma delas (ADR-0129).
  const { error: erroComp } = await admin.from('kits_virtuais_componentes').insert(
    input.componentes.map((c, i) => ({
      kit_id: kit.id,
      org_id: orgId,
      ordem: i,
      user_product_id: c.userProductId,
      item_externo_id: c.itemExternoId,
      quantidade: c.quantidade,
      codigo: c.codigo,
      codigo_pai: c.codigoPai,
    })),
  );
  if (erroComp) {
    await marcarErro(deps, kit.id, erroComp.message);
    return { ok: false, motivo: 'falha_componentes', mensagem: erroComp.message, kitId: kit.id };
  }

  // ── 3. Foto (D-5): o caminho normal é o picture_id JÁ existir ─────────────────────────
  // Subir aqui é o último recurso — a propagação da foto no ML é assíncrona (ADR-0033) e um
  // picture_id recém-criado costuma ser recusado no POST por alguns minutos.
  let pictureId = kit.foto_ml_picture_id;
  const path = kit.foto_storage_path ?? input.fotoStoragePath;
  // O path pode ser de uma linha gravada antes da checagem de org: confere de novo antes de assinar.
  // Capa IA confere SEMPRE, mesmo com picture_id salvo: sem entrega faturada não publica (I1).
  if (path && (!pictureId || ehCapaIaKitVirtual(path))) {
    let daOrg: boolean;
    try { daOrg = await fotoAceita(path); } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await marcarErro(deps, kit.id, msg);
      return { ok: false, motivo: 'falha_leitura', mensagem: msg, kitId: kit.id };
    }
    if (!daOrg) {
      await marcarErro(deps, kit.id, MSG_FOTO_INVALIDA);
      return { ok: false, motivo: 'foto_invalida', mensagem: MSG_FOTO_INVALIDA, kitId: kit.id };
    }
  }
  if (!pictureId) {
    if (!path) {
      await marcarErro(deps, kit.id, 'O kit precisa de uma foto própria antes de publicar.');
      return { ok: false, motivo: 'foto_obrigatoria', kitId: kit.id };
    }
    try {
      const url = await deps.urlAssinadaFoto(path);
      if (!url) throw new Error('não foi possível gerar a URL da foto');
      pictureId = await deps.subirFoto(url);
    } catch (e) {
      const msg = `Falha ao enviar a foto do kit ao Mercado Livre: ${e instanceof Error ? e.message : String(e)}`;
      await marcarErro(deps, kit.id, msg);
      return { ok: false, motivo: 'falha_foto', mensagem: msg, kitId: kit.id };
    }
    await admin.from('kits_virtuais').update({ foto_ml_picture_id: pictureId })
      .eq('id', kit.id).eq('org_id', orgId);
  }

  // `thumbnail.secure_url` (bug real 2026-09-06): buscado SEMPRE aqui, nunca reaproveitado do
  // retorno do upload — o caminho normal (D-5) é o picture_id já ter sido salvo minutos antes,
  // sem nenhum upload nesta chamada.
  let secureUrl: string;
  try {
    // ADR-0222 (Codex r2): o id vai cru em `GET /pictures/{id}` com o token do vendedor; vale também
    // para o gravado antes da validação da edge.
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(pictureId)) throw new Error('id da foto fora do formato do ML');
    secureUrl = await deps.buscarSecureUrlFoto(pictureId);
  } catch (e) {
    const msg = `Falha ao obter a URL da foto no Mercado Livre: ${e instanceof Error ? e.message : String(e)}`;
    await marcarErro(deps, kit.id, msg);
    return { ok: false, motivo: 'falha_foto', mensagem: msg, kitId: kit.id };
  }

  // ── 4. CREATE no ML ───────────────────────────────────────────────────────────────────
  let resposta: RespostaKitML;
  try {
    resposta = await deps.criarKitML(montarPayloadKitVirtual(input, pictureId, secureUrl, listingTypeId));
  } catch (e) {
    // `criarKitVirtualML` já humaniza a recusa do ML (`humanizarErroML`).
    const msg = e instanceof Error ? e.message : String(e);
    await marcarErro(deps, kit.id, msg);
    return { ok: false, motivo: 'ml_recusou', mensagem: msg, kitId: kit.id };
  }

  // ── 5. Descrição (recurso separado no ML, nunca vai no POST) ──────────────────────────
  // Best-effort DEPOIS do CREATE: o anúncio já existe, e derrubar a publicação por causa da
  // descrição deixaria um kit vivo no ML com a linha local em `erro`. Fica logado.
  if (input.descricao) {
    try {
      await deps.garantirDescricao(resposta.id, input.descricao);
    } catch (e) {
      console.error('criar_kit_virtual_descricao_falhou', { kitId: kit.id, itemId: resposta.id, erro: String(e) });
    }
  }

  // ── 6. status='publicado' POR ÚLTIMO (o trigger conta os componentes aqui) ────────────
  const erroPublicar = await transicionarParaPublicado(deps, kit.id, resposta);
  if (erroPublicar) {
    // O kit EXISTE no ML: não some com os ids, senão vira anúncio órfão sem rastro local — e
    // `ml_user_product_id` entra junto porque é dele que `status-publicados` lê o estoque do
    // kit. A linha fica em `publicando` COM `ml_item_id`, que é exatamente o estado que o
    // reenvio (bloco de recuperação acima) sabe consertar.
    console.error('criar_kit_virtual_publicar_falhou', { kitId: kit.id, itemId: resposta.id, erro: erroPublicar });
    await admin.from('kits_virtuais')
      .update({
        ml_item_id: resposta.id,
        ml_user_product_id: resposta.userProductId,
        ml_permalink: resposta.permalink,
        erro_mensagem: erroPublicar,
      })
      .eq('id', kit.id).eq('org_id', orgId);
    return { ok: false, motivo: 'falha_publicar', mensagem: erroPublicar, kitId: kit.id };
  }

  return {
    ok: true,
    kitId: kit.id,
    mlItemId: resposta.id,
    mlUserProductId: resposta.userProductId,
    mlPermalink: resposta.permalink,
    jaExistia: false,
  };
}
