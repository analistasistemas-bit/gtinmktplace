// Vendas para agentes (ADR-0210, Emenda 7): `publiai_meu_dia` e `publiai_vendas`, somente leitura, sem Mercado Livre.
// Nenhuma fórmula nova: os números vêm de `lerSecoesResumo`, `consultarHoje` e `consultarMes` (deps da edge, já fechadas
// na org autenticada). A saída é montada campo a campo (allowlist) e é o mesmo objeto que vai ao cache.
// Cache de 10 min, uma execução por vez por chave (trava com token) e teto diário de recálculos por loja.
import { VolumeAcimaDoLimite } from '../platform-admin/metrics-repository.ts';
import { diaBrt, janelaDia, type JanelaIso } from '../notificacoes/gerencial/janelas.ts';
import type { Kpis as KpisInternos } from '../notificacoes/gerencial/kpis.ts';
import type { LucroPeriodo } from '../notificacoes/gerencial/resultado.ts';
import type { SecoesResumo } from '../notificacoes/gerencial/resumo-io.ts';
import type { ConsultaHoje, ConsultaMes } from '../notificacoes/gerencial/consultas.ts';
import { redisEvalInteiro, redisGet, redisSetNX } from '../redis/client.ts';

const FUSO = 'America/Sao_Paulo';
const DIA_MS = 86_400_000;
const CACHE_S = 600;
const TRAVA_S = 60;
const ESPERA_MS = 500;
const ESPERAS = 30; // 30 × 500 ms = 15 s
const MAX_ITENS = 3;
const MAX_NOME = 80;

export type Kpis = { faturamento_brl: number; pedidos: number; ticket_brl: number };
export type Lucro = {
  lucro_brl: number | null;
  motivo: 'aliquota_nao_confirmada' | null;
  cobertura: {
    venda_sem_custo_brl: number; venda_sem_imposto_brl: number; venda_custo_estimado_brl: number;
    pedidos_frete_nao_lido: number; pct_venda_com_lucro: number; venda_frete_nao_lido_brl: number;
  };
};
export type Cartao = {
  secao: string;
  estado: 'ok' | 'vazio' | 'indisponivel';
  quantidade: number | null;
  valor_brl: number | null;
  itens: Item[];
};
type Item = { nome: string; sku?: string; valor_brl?: number };
type Base = { estado: 'ok'; periodo: JanelaIso; fuso: typeof FUSO; apurado_em: string };
export type RespostaMeuDia = Base & {
  dia: string; ontem: Kpis; mes: Kpis; anterior: Kpis; rotulo_mes: string; rotulo_anterior: string;
  lucro_ontem: Lucro; atencao: Cartao[];
};
export type RespostaVendas = Base & {
  tipo: 'hoje' | 'mes'; atual: Kpis; comparacao: { rotulo: string; kpis: Kpis }; lucro: Lucro;
};
type Recusa = { estado: 'volume_alto' | 'limite_vendas' | 'periodo_invalido' | 'indisponivel' };

/** Sufixo `<ferramenta>:<janela>`; o prefixo com a org é fechado em `cacheVendas`. */
export interface CacheVendas {
  ler(sufixo: string): Promise<string | null>;
  /** Grava só se a trava ainda for deste token: quem perdeu a posse não publica. */
  gravar(sufixo: string, valor: string, token: string): Promise<void>;
  travar(sufixo: string, token: string): Promise<boolean>;
  liberar(sufixo: string, token: string): Promise<void>;
}

export interface DepsVendas {
  /** Um só instante por chamada: consulta, chave do cache e auditoria. */
  agora: Date;
  cache: CacheVendas;
  reservar(): Promise<'ok' | 'limite' | 'falha'>;
  lerSecoes(dia: string): Promise<SecoesResumo>;
  consultarHoje(): Promise<ConsultaHoje>;
  consultarMes(): Promise<ConsultaMes>;
  esperar?(ms: number): Promise<void>;
}

// Apaga a trava só se ainda for deste token (a trava pode ter expirado e sido pega por outra chamada).
export const LIBERAR = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;
// Grava o cache (KEYS[1]) só se a trava (KEYS[2]) ainda for deste token. `return 1` explícito: o SET responde 'OK'.
export const GRAVAR = `if redis.call('GET', KEYS[2]) == ARGV[1] then redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) return 1 end return 0`;

export function cacheVendas(orgId: string): CacheVendas {
  const chave = (s: string) => `agt:vd:v1:${orgId}:${s}`;
  return {
    ler: (s) => redisGet(chave(s)),
    gravar: async (s, v, token) => { await redisEvalInteiro(GRAVAR, [chave(s), `${chave(s)}:trava`], [token, v, CACHE_S]); },
    travar: (s, token) => redisSetNX(`${chave(s)}:trava`, token, TRAVA_S),
    liberar: async (s, token) => { await redisEvalInteiro(LIBERAR, [`${chave(s)}:trava`], [token]); },
  };
}

export const diaDeOntem = (agora: Date) => diaBrt(new Date(agora.getTime() - DIA_MS));

const INDISPONIVEL: Recusa = { estado: 'indisponivel' };
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function comCache<T>(d: DepsVendas, sufixo: string, calcular: () => Promise<T>): Promise<T | Recusa> {
  const ler = async (): Promise<T | Recusa | null> => {
    const v = await d.cache.ler(sufixo);
    return v == null ? null : JSON.parse(v) as T | Recusa;
  };
  let token: string;
  try {
    const hit = await ler();
    if (hit) return hit;
    token = crypto.randomUUID();
    if (!(await d.cache.travar(sufixo, token))) {
      // Perdeu a trava: espera o resultado de quem está calculando (`volume_alto` também vem do cache). Trava
      // solta sem cache (o vencedor caiu em limite/falha) → tenta virar o vencedor, em vez de esperar os 15 s à toa.
      let venceu = false;
      for (let i = 0; i < ESPERAS && !venceu; i++) {
        await (d.esperar ?? dormir)(ESPERA_MS);
        const v = await ler();
        if (v) return v;
        venceu = await d.cache.travar(sufixo, token);
      }
      if (!venceu) return INDISPONIVEL;
    }
  } catch {
    console.warn('[agentes] vendas: cache_indisponivel');
    return INDISPONIVEL;
  }
  try {
    try {
      const hit = await ler();
      if (hit) return hit;
    } catch {
      console.warn('[agentes] vendas: cache_indisponivel');
      return INDISPONIVEL;
    }
    const r = await d.reservar();
    if (r === 'limite') return { estado: 'limite_vendas' };
    if (r !== 'ok') return INDISPONIVEL;
    let resposta: T | Recusa;
    try {
      resposta = await calcular();
    } catch (e) {
      if (!(e instanceof VolumeAcimaDoLimite)) {
        console.error('[agentes] vendas: calculo_falhou');
        return INDISPONIVEL; // limite_vendas e indisponivel não vão ao cache
      }
      resposta = { estado: 'volume_alto' }; // vai ao cache: quem espera recebe volume_alto, e não se debita de novo
    }
    try {
      await d.cache.gravar(sufixo, JSON.stringify(resposta), token);
    } catch {
      // Cálculo e débito já aconteceram: a resposta sai (único caso de falha que não fecha).
      console.warn('[agentes] vendas: cache_gravacao_falhou');
    }
    return resposta;
  } finally {
    await d.cache.liberar(sufixo, token).catch(() => console.warn('[agentes] vendas: trava_nao_liberada'));
  }
}

const kpis = (k: KpisInternos): Kpis => ({ faturamento_brl: k.faturamento, pedidos: k.pedidos, ticket_brl: k.ticket });
const lucro = (l: LucroPeriodo): Lucro => ({
  lucro_brl: l.lucro,
  motivo: l.motivo,
  cobertura: {
    venda_sem_custo_brl: l.vendaSemCusto, venda_sem_imposto_brl: l.vendaSemImposto,
    venda_custo_estimado_brl: l.vendaCustoEstimado, pedidos_frete_nao_lido: l.pedidosFreteNaoLido,
    pct_venda_com_lucro: l.pctVendaComLucro, venda_frete_nao_lido_brl: l.vendaFreteNaoLido,
  },
});
const base = (periodo: JanelaIso, agora: Date, ate = periodo.ate): Base =>
  ({ estado: 'ok', periodo: { desde: periodo.desde, ate }, fuso: FUSO, apurado_em: agora.toISOString() });

// Por code point: não parte emoji ao meio.
const nome = (s: string) => Array.from(s).slice(0, MAX_NOME).join('');
const itens = (xs: Item[]) => xs.slice(0, MAX_ITENS).map((x): Item => ({
  nome: nome(x.nome), ...(x.sku === undefined ? {} : { sku: x.sku }), ...(x.valor_brl === undefined ? {} : { valor_brl: x.valor_brl }),
}));
// Valor por item = o `valor` que o resumo já tem (lucro do item; o Telegram mostra o do prejuízo). Nenhuma conta nova.
const comValor = (xs: { nome: string; valor: number }[]): Item[] => xs.map((x) => ({ nome: x.nome, valor_brl: x.valor }));
const cartao = (secao: string, lido: boolean, quantidade: number, lista: Item[] = []): Cartao =>
  !lido ? { secao, estado: 'indisponivel', quantidade: null, valor_brl: null, itens: [] }
    : { secao, estado: quantidade > 0 ? 'ok' : 'vazio', quantidade, valor_brl: null, itens: itens(lista) };

/** Os 9 cartões, sempre na ordem da Emenda 7. ponytail: `valor_brl` do cartão sempre null (o resumo não tem valor
 *  único por seção; somar seria fórmula nova); prejuízo e abaixo do mínimo levam o valor em cada item. */
function atencao(s: SecoesResumo): Cartao[] {
  const ok = (secao: keyof SecoesResumo['secoes']) => s.secoes[secao] === 'ok';
  const promoLida = s.secoes.promocoes !== 'indisponivel'; // módulo desligado = nada a apurar (vazio)
  return [
    cartao('devolucao_vencida', ok('devolucoes'), s.devolucoes.vencidas),
    cartao('devolucao_48h', ok('devolucoes'), s.devolucoes.proximas48h),
    cartao('estoque_acabando', ok('estoque') && s.estoque != null, s.estoque?.length ?? 0,
      (s.estoque ?? []).map((e) => ({ nome: e.nome, sku: e.codigo }))),
    cartao('venda_prejuizo', true, s.atencao.prejuizo, comValor(s.atencao.prejuizos)),
    cartao('promocao_prejuizo', promoLida, s.promocoes?.prejuizo ?? 0),
    cartao('promocao_prazo', promoLida, s.promocoes?.prazo ?? 0),
    cartao('abaixo_minimo', ok('pisos'), s.atencao.abaixoMinimo, comValor(s.atencao.abaixos)),
    cartao('frete_subiu', ok('frete'), s.frete.pedidos, s.frete.titulos.map((t) => ({ nome: t }))),
    cartao('sem_custo', true, s.atencao.semCusto),
  ];
}

export function meuDia(d: DepsVendas): Promise<RespostaMeuDia | Recusa> {
  const dia = diaDeOntem(d.agora);
  return comCache(d, `meu_dia:${dia}`, async (): Promise<RespostaMeuDia> => {
    const s = await d.lerSecoes(dia);
    return {
      ...base(janelaDia(dia), d.agora), dia,
      ontem: kpis(s.ontem), mes: kpis(s.mes), anterior: kpis(s.anterior),
      rotulo_mes: s.rotuloMes, rotulo_anterior: s.rotuloAnterior,
      lucro_ontem: lucro(s.lucroOntem), atencao: atencao(s),
    };
  });
}

export function vendas(periodo: unknown, d: DepsVendas): Promise<RespostaVendas | Recusa> {
  if (periodo !== 'hoje' && periodo !== 'mes') return Promise.resolve({ estado: 'periodo_invalido' });
  // `mes` leva o dia: a comparação com o mês anterior vira à meia-noite.
  return comCache(d, `${periodo}:${diaBrt(d.agora)}`, async (): Promise<RespostaVendas> => {
    if (periodo === 'hoje') {
      const r = await d.consultarHoje();
      return {
        // A consulta lê o dia inteiro (paridade com o /hoje do Telegram); o contrato publica até o instante da chamada.
        ...base(r.periodo, d.agora, d.agora.toISOString()), tipo: 'hoje', atual: kpis(r.k.hoje),
        // ponytail: `ontem` sempre vem de kpisHoje; o tipo do bot o deixa opcional
        comparacao: { rotulo: r.k.ontem!.rotulo, kpis: kpis(r.k.ontem!.kpis) }, lucro: lucro(r.l),
      };
    }
    const r = await d.consultarMes();
    return {
      ...base(r.periodo, d.agora), tipo: 'mes', atual: kpis(r.k.mes),
      comparacao: { rotulo: r.k.rotuloAnterior, kpis: kpis(r.k.anterior) }, lucro: lucro(r.l),
    };
  });
}
