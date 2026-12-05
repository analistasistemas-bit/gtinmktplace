// ADR-0214 §5 — pedido de preço por agente no app: portões, recálculo ao abrir, forma do preview e aprovação.
// Núcleo puro: todo IO chega pelas deps, sempre filtrado pela org (service role). A Task 6 (executor) reusa
// `portoesDoPedido` e `recalcularPedido`. A conta de margem é a do agente (`criarDepsPedido`, Ruling R3), sem cota.
import { AVISO_CUPOM, type FotoPedido } from '../../agentes/pedido-preco.ts';
import type { DepsPedidoML } from '../../agentes/pedido-preco-deps.ts';
import { type LinhaConexao, permissoesDaLinha, situacaoDaConexao } from '../../agentes/credencial.ts';
import { centavos } from './alvo.ts';
import { type Confirmacao, MSG_EXPIRADO, respostaConfirmar } from './pedido.ts';
import type { EntradaAtacado, ItemPreview } from './preview.ts';

export const MSG_SO_ADMIN_PEDIDO = 'Só administradores aprovam pedidos de agentes.';
const NAO_ENCONTRADO = 'Pedido não encontrado.';
const VENCIDO = 'Pedido vencido (24 h)';

export type PedidoAgente = {
  id: string; conexao_id: string; ml_item_id: string; preco_pedido: number; foto: FotoPedido; estado: string;
  motivo: string | null; expira_em: string; operacao_id: string | null;
};

export interface DepsPortoes {
  agora(): Date;
  lerPedido(orgId: string, id: string): Promise<PedidoAgente | null>;
  lerConexao(orgId: string, conexaoId: string): Promise<LinhaConexao | null>;
  criadorAdminAtivo(orgId: string, criadaPor: string | null): Promise<boolean>;
  orgAtivaComModulo(orgId: string): Promise<boolean>;
  /** Leituras no ML da conexão do pedido (conta da org), sem cota do agente. */
  ml(conexaoId: string): DepsPedidoML;
}

/** Portões do pedido (ADR §5): `null` = ok; texto = motivo pt-BR. Não escreve nem olha o estado: o executor chama com
 *  pedido `aprovado`; quem chama decide fechar (`cancelado`, só se ainda `pendente`). */
export async function portoesDoPedido(pedidoId: string, orgId: string, d: DepsPortoes): Promise<string | null> {
  const p = await d.lerPedido(orgId, pedidoId);
  if (!p) return NAO_ENCONTRADO;
  const c = await d.lerConexao(orgId, p.conexao_id);
  if (!c || c.org_id !== orgId || situacaoDaConexao(c, d.agora()) !== 'ok') return 'Conexão do agente revogada ou vencida';
  if (!permissoesDaLinha(c.permissoes).includes('pedir_preco')) return 'A chave do agente não tem mais a permissão de pedir preço';
  if (!(await d.criadorAdminAtivo(orgId, c.criada_por))) return 'Quem criou a chave do agente não é mais administrador da loja';
  if (!(await d.orgAtivaComModulo(orgId))) return 'O acesso de agentes está desligado nesta loja';
  if (!(await d.ml(p.conexao_id).doVendedor(p.ml_item_id))) return 'O anúncio não é mais da conta conectada ao PubliAI';
  return null;
}

const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const mudou = (nome: string, de: string, para: string) => `${nome} mudou de ${de} para ${para}`;

/** O que mudou entre a foto do agente e a leitura fresca (centavos, por cor), ou null. `lido_em` e `status` não contam
 *  (ativo e pausado valem). */
type Precos = Pick<FotoPedido, 'preco_comprador' | 'preco_base'>;
function diferencaDePrecos(antes: Precos, agora: Precos): string | null {
  if (centavos(antes.preco_comprador) !== centavos(agora.preco_comprador)) {
    return mudou('Preço que o comprador paga', brl(antes.preco_comprador), brl(agora.preco_comprador));
  }
  if (centavos(antes.preco_base) !== centavos(agora.preco_base)) return mudou('Preço do anúncio', brl(antes.preco_base), brl(agora.preco_base));
  return null;
}

function diferencaDaFoto(antes: FotoPedido, agora: FotoPedido): string | null {
  const precos = diferencaDePrecos(antes, agora);
  if (precos) return precos;
  if (antes.cores.length !== agora.cores.length) return 'As cores do anúncio mudaram';
  for (let i = 0; i < antes.cores.length; i++) {
    const a = antes.cores[i], b = agora.cores[i];
    if (a.variacao_id !== b.variacao_id) return 'As cores do anúncio mudaram';
    if (centavos(a.custo) !== centavos(b.custo)) return mudou('Custo', brl(a.custo), brl(b.custo));
    if (a.origem !== b.origem) return mudou('Origem', a.origem, b.origem);
    if (centavos(a.aliquota_pct) !== centavos(b.aliquota_pct)) return mudou('Alíquota', pct(a.aliquota_pct), pct(b.aliquota_pct));
    if (centavos(a.comissao) !== centavos(b.comissao)) return mudou('Comissão', brl(a.comissao), brl(b.comissao));
    if (centavos(a.frete) !== centavos(b.frete)) return mudou('Frete', brl(a.frete), brl(b.frete));
  }
  return null;
}

/** Qualquer oferta `started`/`pending`, ou leitura inconclusiva, recusa (mesmo com o preço acima dela). */
function motivoOfertas(ofertas: { status: string }[] | null): string | null {
  if (ofertas == null) return 'Não foi possível conferir promoções';
  return ofertas.some((o) => o.status === 'started' || o.status === 'pending') ? 'Entrou em promoção' : null;
}
const margemNaoPositiva = (m: number) => `A margem do pedido ficou em ${pct(m)}`;

export type Recalculo = { ok: true; foto: FotoPedido; margem_pct: number; roas_minimo: number | null } | { ok: false; motivo: string };

/** Leitura adiantada: erro só sobe para quem a esperar (sem rejeição solta). */
const emVoo = <T>(p: Promise<T>) => { p.catch(() => {}); return p; };

/** Recálculo (ADR §5, passos 2–4), depois dos portões: ofertas ao vivo, escopo, margem do pedido com tarifa fresca e
 *  comparação com a foto. Qualquer `ok: false` = pedido `desatualizado`. Só a abertura chama: as três leituras saem
 *  juntas (só leitura; o executor refaz a regra inteira antes do PUT) e a decisão segue a ordem de sempre. */
export async function recalcularPedido(pedido: PedidoAgente, d: Pick<DepsPortoes, 'ml'>): Promise<Recalculo> {
  const ml = d.ml(pedido.conexao_id);
  const mlb = pedido.ml_item_id;
  const ofertas = ml.ofertasAoVivo(mlb);
  const foraP = emVoo(ml.elegibilidade(mlb));
  const margem = emVoo(ml.margemNoPreco(mlb, pedido.preco_pedido, { fresca: true }));
  const emPromocao = motivoOfertas(await ofertas);
  if (emPromocao) return { ok: false, motivo: emPromocao };
  const fora = await foraP;
  if (fora != null) return { ok: false, motivo: fora };
  const m = await margem;
  if ('motivo' in m) return { ok: false, motivo: m.motivo };
  if (!(m.margem_pct > 0)) return { ok: false, motivo: margemNaoPositiva(m.margem_pct) };
  const diferenca = diferencaDaFoto(pedido.foto, m.foto);
  if (diferenca) return { ok: false, motivo: diferenca };
  return { ok: true, foto: m.foto, margem_pct: m.margem_pct, roas_minimo: m.roas_minimo };
}

const RELEITURA_FALHOU = 'Não foi possível reler o preço do anúncio';
export const MSG_PEDIDO_NAO_APROVADO = 'O pedido do agente não está aprovado para este anúncio';

/** Executor, antes do PUT de operação com `pedido_id` (ADR §5): portões; escopo (inclui faixas vivas de atacado);
 *  margem do pedido com tarifa fresca e foto igual à aprovada; por último, numa instância nova de `deps` (sem memo),
 *  preço base e do comprador relidos, ofertas (última leitura no ML) e os portões de novo. null = pode escrever; texto pt-BR = item `mudou`.
 *  Os portões finais reusam o ML já lido só para `doVendedor`. */
export async function regraAntesDoPut(
  a: { pedidoId: string; orgId: string; operacaoId: string; mlb: string; alvo: number }, deps: () => DepsPortoes,
): Promise<string | null> {
  const { pedidoId, orgId, mlb } = a;
  const d = deps();
  const p = await d.lerPedido(orgId, pedidoId);
  // O preço escrito tem de ser o aprovado, nesta operação e neste anúncio.
  if (!p || p.estado !== 'aprovado' || p.ml_item_id !== mlb || p.operacao_id !== a.operacaoId
      || centavos(a.alvo) !== centavos(p.preco_pedido)) return MSG_PEDIDO_NAO_APROVADO;
  const portao = await portoesDoPedido(pedidoId, orgId, d);
  if (portao) return portao;
  const ml = d.ml(p.conexao_id);
  const fora = await ml.elegibilidade(mlb);
  if (fora != null) return fora;
  const m = await ml.margemNoPreco(mlb, p.preco_pedido, { fresca: true });
  if ('motivo' in m) return m.motivo;
  if (!(m.margem_pct > 0)) return margemNaoPositiva(m.margem_pct);
  // Margem positiva não basta: preço base, comprador, custo, frete, comissão ou alíquota diferentes do que foi aprovado
  // (mesma comparação do preview) → `mudou`.
  const diferenca = diferencaDaFoto(p.foto, m.foto);
  if (diferenca) return diferenca;
  // Leituras finais em instância nova (sem memo), depois das tarifas: preços relidos (edição feita durante a espera das
  // tarifas não passa com a foto lida antes delas) e, por último no ML, as ofertas; depois só os portões no banco.
  const final = deps();
  const mlFinal = final.ml(p.conexao_id);
  const precos = await mlFinal.precosAgora(mlb);
  if (!precos) return RELEITURA_FALHOU;
  const mudaram = diferencaDePrecos(p.foto, precos);
  if (mudaram) return mudaram;
  const emPromocao = motivoOfertas(await mlFinal.ofertasAoVivo(mlb));
  if (emPromocao) return emPromocao;
  return portoesDoPedido(pedidoId, orgId, { ...final, ml: d.ml });
}

const FORMA = 'O anúncio mudou enquanto o pedido era aberto';
const INSUMOS = 'Os custos lidos pelo Reajustar diferem dos do pedido';

/** Forma do preview (ADR §5, passo 5): um item elegível, sem par, só um passo `base` no preço do pedido, partindo do
 *  preço base da foto, e insumos da avaliação iguais aos da foto. null = ok; texto = `desatualizado`. */
export function formaDoPreviewOk(
  r: { itens: ItemPreview[]; atacado_familias: EntradaAtacado[] | unknown[] }, pedido: Pick<PedidoAgente, 'preco_pedido' | 'foto'>,
): string | null {
  const [it, ...resto] = r.itens;
  if (!it || resto.length || r.atacado_familias.length || it.situacao !== 'elegivel' || it.par_de || it.par_catalogo) return FORMA;
  const passos = it.passos ?? [];
  if (passos.length !== 1 || passos[0].tipo !== 'base' || centavos(passos[0].alvo) !== centavos(pedido.preco_pedido)) return FORMA;
  if (centavos(it.preco) !== centavos(pedido.preco_pedido)) return FORMA;
  if (centavos(it.preco_anterior) !== centavos(pedido.foto.preco_base)) {
    return mudou('Preço do anúncio', brl(pedido.foto.preco_base), brl(it.preco_anterior));
  }
  // Uma cor dos dois lados: `variation_id` da avaliação é o do ML, o da foto é o interno; comparação posicional.
  const cores = it.avaliacao?.cores ?? [];
  if (cores.length !== 1 || pedido.foto.cores.length !== 1) return INSUMOS;
  const [c] = cores, [f] = pedido.foto.cores;
  const iguais = (a: number | null, b: number) => a != null && Number.isFinite(a) && centavos(a) === centavos(b);
  if (!iguais(c.custo, f.custo) || c.origem !== f.origem) return INSUMOS;
  // Modo `liquido` sem PRECO na planilha: o Reajustar para antes da tarifa (`sem_custo` com custo presente e piso nulo)
  // e a cor fica ⚪ (exige `sem_dado`, não bloqueia — ADR §5). Tarifa e alíquota já foram conferidas frescas no recálculo
  // e o executor confere de novo a margem antes do PUT. Qualquer outro nulo continua diferente (fecha).
  if (c.motivo === 'sem_custo' && c.piso == null) return null;
  const comissao = c.comissao_pct == null || c.comissao_fixa == null ? null : (it.preco * c.comissao_pct) / 100 + c.comissao_fixa;
  if (!iguais(c.aliquota_pct, f.aliquota_pct) || !iguais(comissao, f.comissao) || !iguais(c.frete, f.frete)) return INSUMOS;
  return null;
}

type Preview = { ok: true; itens: ItemPreview[]; executaveis: number; atacado_familias: EntradaAtacado[] } | { ok: false; erro: string };
export type EstadoFechado = 'expirado' | 'cancelado' | 'desatualizado';

export interface DepsAbrir extends DepsPortoes {
  /** Grava estado e motivo só se o pedido ainda está `pendente` (filtro por org, id e estado). */
  fechar(orgId: string, id: string, estado: EstadoFechado, motivo: string): Promise<void>;
  /** `montarPreview` com `definir` no preço e `ml_item_ids [mlb]`, como o Reajustar (leituras da conexão do pedido). */
  montarPreview(mlb: string, preco: number, conexaoId: string): Promise<Preview>;
  /** Insere o rascunho com `pedido_id` (mesmo código do preview do Reajustar). */
  gravarRascunho(r: Extract<Preview, { ok: true }>, pedidoId: string): Promise<{ operacao_id: string; expira_em: string }>;
}

/** "Você recebe por venda" no preço do ponto (R$). Mesma conta de `detalheEquilibrioDoMlb`: comissão já inclui a fixa,
 *  imposto = preço × alíquota, recebe = preço − comissão − imposto − frete, lucro = recebe − custo (margem = lucro ÷ preço). */
export type DetalhePonto = { custo: number; comissao: number; imposto: number; aliquota_pct: number; frete: number; recebe: number; lucro: number };
type Ponto = { preco_brl: number; margem_pct: number | null; roas_minimo: number | null; detalhe: DetalhePonto | null };

/** Uma cor só (elegibilidade); foto sem cor ou com campo não finito → null (nunca zero). */
export function detalheDaFoto(foto: FotoPedido, preco: number): DetalhePonto | null {
  const c = foto.cores[0];
  if (!c || ![c.custo, c.comissao, c.frete, c.aliquota_pct].every(Number.isFinite)) return null;
  const imposto = (preco * c.aliquota_pct) / 100;
  // `liquido` exato da conta da margem: o sinal do lucro nunca diverge de `margem_pct` por ordem de soma.
  const recebe = c.liquido != null && Number.isFinite(c.liquido) ? c.liquido : preco - c.comissao - imposto - c.frete;
  return { custo: c.custo, comissao: c.comissao, imposto, aliquota_pct: c.aliquota_pct, frete: c.frete, recebe, lucro: recebe - c.custo };
}
export type Abertura =
  | { tipo: 'nao_encontrado' }
  | { tipo: 'fechado'; estado: string; motivo: string | null }
  | {
    tipo: 'ok'; operacao_id: string; expira_em: string; itens: ItemPreview[];
    pedido: { id: string; mlb: string; preco_pedido: number; antes: Ponto; depois: Ponto; aviso_cupom: string };
  };

/** `preview_pedido`: nada é gravado em `operacoes_massa` antes de tudo passar. Com o MLB confirmado (cadastro e vendedor),
 *  portões, recálculo e preview leem em paralelo (só leitura); a decisão segue a ordem de sempre: o primeiro motivo vence
 *  e fecha o pedido como antes. */
export async function abrirPedido(pedidoId: string, orgId: string, d: DepsAbrir): Promise<Abertura> {
  const p = await d.lerPedido(orgId, pedidoId);
  if (!p) return { tipo: 'nao_encontrado' };
  if (p.estado !== 'pendente') return { tipo: 'fechado', estado: p.estado, motivo: p.motivo };
  const fechar = async (estado: EstadoFechado, motivo: string): Promise<Abertura> => {
    await d.fechar(orgId, p.id, estado, motivo);
    return { tipo: 'fechado', estado, motivo };
  };
  if (Date.parse(p.expira_em) <= d.agora().getTime()) return fechar('expirado', VENCIDO);
  // Os portões releriam o pedido só pela conexão e pelo MLB, que não mudam: reusam a linha lida acima.
  const portaoP = emVoo(portoesDoPedido(p.id, orgId, { ...d, lerPedido: () => Promise.resolve(p) }));
  // Nenhuma outra leitura no ML antes do vínculo no cadastro e do vendedor confirmados; falhou → o motivo é o dos portões.
  if (!(await d.ml(p.conexao_id).doVendedor(p.ml_item_id).catch(() => false))) {
    const portao = await portaoP;
    if (portao) return fechar('cancelado', portao);
  }
  const rcP = emVoo(recalcularPedido(p, d));
  const pvP = emVoo(d.montarPreview(p.ml_item_id, p.preco_pedido, p.conexao_id));
  const portao = await portaoP;
  if (portao) return fechar('cancelado', portao);
  const rc = await rcP;
  if (!rc.ok) return fechar('desatualizado', rc.motivo);
  // "Antes" é só exibição (tarifa do cache), como na preparação; sem número não barra.
  const atualP = emVoo(d.ml(p.conexao_id).margemNoPreco(p.ml_item_id, rc.foto.preco_comprador, { fresca: false }));
  const r = await pvP;
  if (!r.ok) return fechar('desatualizado', r.erro);
  const forma = formaDoPreviewOk(r, p);
  if (forma) return fechar('desatualizado', forma);
  const atual = await atualP;
  const g = await d.gravarRascunho(r, p.id);
  return {
    tipo: 'ok', operacao_id: g.operacao_id, expira_em: g.expira_em, itens: r.itens,
    pedido: {
      id: p.id, mlb: p.ml_item_id, preco_pedido: p.preco_pedido,
      antes: {
        preco_brl: rc.foto.preco_comprador,
        margem_pct: 'motivo' in atual ? null : atual.margem_pct, roas_minimo: 'motivo' in atual ? null : atual.roas_minimo,
        detalhe: 'motivo' in atual ? null : detalheDaFoto(atual.foto, rc.foto.preco_comprador),
      },
      depois: { preco_brl: p.preco_pedido, margem_pct: rc.margem_pct, roas_minimo: rc.roas_minimo, detalhe: detalheDaFoto(rc.foto, p.preco_pedido) },
      aviso_cupom: AVISO_CUPOM,
    },
  };
}

export interface DepsAprovar extends DepsPortoes {
  fechar: DepsAbrir['fechar'];
  /** `reajuste_aprovar_pedido`, ou a mensagem do P0001 (`ocupado:`/`sem_produto:`) que ela levanta. */
  aprovar(orgId: string, pedidoId: string, operacaoId: string, userId: string, confirmacoes: Confirmacao[]): Promise<string>;
}

type Erro = { status: 400 | 403 | 404 | 409; corpo: { erro: string; itens?: { ml_item_id: string; motivo: string }[]; familia_id?: string } };
const TERMINAL: Record<string, string> = {
  expirado: 'O pedido venceu (24 h) sem decisão.',
  cancelado: 'O pedido foi cancelado.',
  recusado: 'O pedido já foi recusado.',
  desatualizado: 'O anúncio mudou desde o pedido; o agente precisa pedir de novo.',
  substituido: 'Um pedido mais novo do agente substituiu este.',
};

/** `aprovar_pedido`: portões (pedido pendente) e a RPC. Repetir devolve a operação gravada no pedido (mesmo dedup). */
export async function aprovarPedido(
  a: { pedidoId: string; operacaoId: string; userId: string; confirmacoes: Confirmacao[] }, orgId: string, d: DepsAprovar,
): Promise<{ publicar: string } | Erro> {
  const p = await d.lerPedido(orgId, a.pedidoId);
  if (!p) return { status: 404, corpo: { erro: NAO_ENCONTRADO } };
  if (p.estado === 'pendente') {
    const portao = await portoesDoPedido(p.id, orgId, d);
    if (portao) {
      await d.fechar(orgId, p.id, 'cancelado', portao);
      return { status: 409, corpo: { erro: portao } };
    }
  }
  const r = await d.aprovar(orgId, p.id, a.operacaoId, a.userId, a.confirmacoes);
  if (r === 'ja_aprovado') {
    const op = (await d.lerPedido(orgId, p.id))?.operacao_id;
    return op ? { publicar: op } : { status: 409, corpo: { erro: 'Pedido aprovado sem operação.' } };
  }
  if (r === 'ok' || r === 'ja_confirmada') return { publicar: a.operacaoId };
  if (r === 'nao_encontrado') return { status: 404, corpo: { erro: NAO_ENCONTRADO } };
  if (r === 'sem_permissao') return { status: 403, corpo: { erro: MSG_SO_ADMIN_PEDIDO } };
  if (r === 'rascunho_expirado') return { status: 400, corpo: { erro: MSG_EXPIRADO } };
  if (r === 'operacao_invalida') return { status: 400, corpo: { erro: 'Este preview não é o do pedido — abra o pedido de novo.' } };
  if (TERMINAL[r]) return { status: 409, corpo: { erro: TERMINAL[r] } };
  const c = respostaConfirmar(r);
  return c.publicar ? { publicar: a.operacaoId } : { status: c.status, corpo: c.corpo };
}
