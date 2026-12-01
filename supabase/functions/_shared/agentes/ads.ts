// Ads para agentes (ADR-0210, Emenda 8): `publiai_ads_periodo`, `publiai_ads_abaixo_do_minimo` e `publiai_ads_anuncio`,
// somente leitura. Gasto e retorno vêm da coleta no banco (deps já fechadas na org da conexão); o ROAS mínimo de agora,
// das contas de `margens.ts`. A varredura tem cache de 10 min (chave ligada à coleta) e uma execução por vez por loja.
import { atribuicaoFinal, diaCoberto, diasEntre, janelaAgente } from '../ads/periodo-ads.ts';
import { type DepsAlvo, resolverAlvo } from './alvo.ts';
import type { Candidato } from './busca.ts';
import type { DiaConta, DiaGrupo, GrupoAds, SyncAds } from './deps-banco.ts';
import { type DepsMargens, type Falha, margemDeUmMlb, margensDeGrupos, type Referencia } from './margens.ts';

/** Prazo único da chamada, contado da entrada (espera da trava e banco inclusos). */
export const PRAZO_ADS_MS = 45_000;
export const TETO_MLBS_ADS = 250;
export const TETO_TARIFAS_ADS = 500;
/** Tamanho da página medida na M1: um `calcular` por lote. */
export const LOTE_MLBS_ADS = 50;
const ESPERA_MS = 500;

export interface DepsAds {
  agora: Date;
  /** Instante da entrada + `PRAZO_ADS_MS`. */
  prazoAte: number;
  lerSync(): Promise<SyncAds | null>;
  lerConta(desde: string, ate: string): Promise<DiaConta[]>;
  lerGrupos(desde: string, ate: string): Promise<GrupoAds[]>;
  mlbsDoCadastro(mlbs: string[]): Promise<Set<string>>;
  nomes(familias: string[]): Promise<Map<string, string>>;
  resolver: DepsAlvo;
  margens: DepsMargens;
  /** `chave` completa (`agt:ads:v1:<org>:abaixo:...`). A trava é uma por loja (`agt:ads:v1:<org>:trava`, 60 s);
   *  `gravar` só grava se ela ainda for deste token (`GRAVAR` de vendas.ts, trava em `KEYS[2]`). */
  cache: {
    ler(chave: string): Promise<string | null>;
    gravar(chave: string, valor: string, token: string): Promise<void>;
    travar(token: string): Promise<boolean>;
    liberar(token: string): Promise<void>;
  };
  esperar?(ms: number): Promise<void>;
}

type Periodo = { desde: string; ate: string };
type Base = {
  estado: 'ok'; periodo: Periodo; fonte: 'coleta';
  coletado_em_min: string | null; coletado_em_max: string | null; atribuicao_aberta_desde: string | null;
};
type Recusa =
  | { estado: 'periodo_invalido' | 'aguardando_mes' | 'sem_gasto_no_periodo' | 'nao_encontrado' | 'indisponivel' }
  | { estado: 'cobertura_incompleta'; dias_faltantes: string[] }
  | Falha;
export type RespostaAdsPeriodo = (Base & {
  investimento_brl: number; receita_total_brl: number; receita_direta_brl: number;
  roas_total: number | null; roas_direto: number | null; acos_pct: number | null; cliques: number; impressoes: number;
}) | Recusa;

const CLASSES = ['abaixo', 'dentro', 'sem_espaco_para_ads', 'sem_numero', 'nao_avaliado'] as const;
type Classe = typeof CLASSES[number];
export type GrupoAbaixo = {
  familia_ml: string | null; nome: string | null; status: string | null; anuncios: number;
  gasto_grupo_brl: number; receita_total_brl: number; receita_direta_brl: number;
  roas_total_grupo: number | null; roas_direto_grupo: number | null; roas_minimo_atual: number | null; pior_mlb: string | null;
  classe: Classe; motivo: string | null;
};
export type RespostaAdsAbaixo = (Base & {
  grupos: GrupoAbaixo[]; contagens: Record<Classe, number>; gasto_por_classe_brl: Record<Classe, number>;
  gasto_classificado_pct: number | null; gasto_conta_brl: number | null; gasto_fora_do_publiai_brl: number;
  gasto_sem_grupo_brl: number | null; motivo_sem_grupo: 'conta_incompleta' | 'divergente' | null;
  margem_lida_em: string; membros_atuais: true;
}) | Recusa;
export type RespostaAdsAnuncio = (Base & {
  mlb: string; margem_pct: number | null; roas_minimo_atual: number | null; motivo: string | null;
  grupos: {
    familia_ml: string | null; anuncios: number; gasto_grupo_brl: number; receita_total_brl: number;
    roas_total_grupo: number | null; roas_direto_grupo: number | null;
  }[];
}) | Recusa
  | { estado: 'candidatos'; candidatos: Candidato[]; lista_cortada: boolean }
  | { estado: 'varios_anuncios'; mlbs: string[] };

const INDISPONIVEL = { estado: 'indisponivel' } as const;
const r2 = (x: number) => Math.round(x * 100) / 100;
/** Somas de dinheiro em centavos inteiros: soma de float daria `divergente` falso. */
const cent = (x: number) => Math.round(x * 100);
const soma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
/** Razão das somas do período; denominador zero → null. */
const razao = (a: number, b: number) => (b > 0 ? r2(a / b) : null);
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const porInstante = (a: string, b: string) => Date.parse(a) - Date.parse(b);

function base(periodo: Periodo, linhas: { dia: string; coletado_em: string }[]): Base {
  const coletas = linhas.map((l) => l.coletado_em).sort(porInstante);
  // Atribuição por linha: o dia só fecha quando a linha dele foi relida 15+ dias depois.
  const abertos = linhas.filter((l) => !atribuicaoFinal(l.dia, l.coletado_em)).map((l) => l.dia).sort();
  return {
    estado: 'ok', periodo, fonte: 'coleta', coletado_em_min: coletas[0] ?? null, coletado_em_max: coletas.at(-1) ?? null,
    atribuicao_aberta_desde: abertos[0] ?? null,
  };
}

async function janela(periodo: string, d: DepsAds): Promise<{ p: Periodo; sync: SyncAds | null } | Recusa> {
  const sync = await d.lerSync();
  const j = janelaAgente(periodo, d.agora, sync?.ultimo_ok_em ?? null);
  return j.estado === 'ok' ? { p: { desde: j.desde, ate: j.ate }, sync } : { estado: j.estado };
}

/** Grupos: dia fora da cobertura do sync = sem dado (dentro dela, dia sem linha é gasto zero). */
const faltamGrupos = (p: Periodo, sync: SyncAds | null) => diasEntre(p.desde, p.ate).filter((dia) => !sync || !diaCoberto(dia, sync));
/** Conta: dia sem linha = sem dado, nunca zero. */
const faltamConta = (p: Periodo, conta: DiaConta[]) => {
  const tem = new Set(conta.map((l) => l.dia));
  return diasEntre(p.desde, p.ate).filter((dia) => !tem.has(dia));
};

const totais = (dias: DiaGrupo[]) => ({
  centavos: soma(dias.map((l) => cent(l.cost))), direta: soma(dias.map((l) => l.direct_amount)), total: soma(dias.map((l) => l.total_amount)),
});
type Somado = { g: GrupoAds; t: ReturnType<typeof totais> };
/** Em ordem de gasto (maior primeiro); desempate pelo id, para o corte ser estável. */
const emOrdemDeGasto = (grupos: GrupoAds[]): Somado[] =>
  grupos.map((g) => ({ g, t: totais(g.dias) })).sort((a, b) => b.t.centavos - a.t.centavos || a.g.ad_group_id - b.g.ad_group_id);

export async function adsPeriodo(periodo: string, d: DepsAds): Promise<RespostaAdsPeriodo> {
  const w = await janela(periodo, d);
  if ('estado' in w) return w;
  const conta = await d.lerConta(w.p.desde, w.p.ate);
  const falta = faltamConta(w.p, conta);
  if (falta.length) return { estado: 'cobertura_incompleta', dias_faltantes: falta };
  const custo = soma(conta.map((l) => cent(l.cost))) / 100;
  const direta = soma(conta.map((l) => l.direct_amount));
  const total = soma(conta.map((l) => l.total_amount));
  return {
    ...base(w.p, conta),
    investimento_brl: custo, receita_total_brl: r2(total), receita_direta_brl: r2(direta),
    roas_total: razao(total, custo), roas_direto: razao(direta, custo), acos_pct: razao(custo * 100, total),
    cliques: soma(conta.map((l) => l.clicks)), impressoes: soma(conta.map((l) => l.prints)),
  };
}

export async function adsAbaixoDoMinimo(periodo: string, d: DepsAds): Promise<RespostaAdsAbaixo> {
  const w = await janela(periodo, d);
  if ('estado' in w) return w;
  const [grupos, conta] = await Promise.all([d.lerGrupos(w.p.desde, w.p.ate), d.lerConta(w.p.desde, w.p.ate)]);
  const falta = faltamGrupos(w.p, w.sync);
  if (falta.length) return { estado: 'cobertura_incompleta', dias_faltantes: falta };
  const b = base(w.p, [...grupos.flatMap((g) => g.dias), ...conta]);
  // Chave pela coleta mais nova dos GRUPOS e, à parte, da CONTA: avanço de qualquer uma muda a chave (o max combinado
  // esconderia a dos grupos; sem a da conta, `gasto_conta_brl` sairia velho do cache). Conta vazia → `-`.
  const coletaGrupos = base(w.p, grupos.flatMap((g) => g.dias)).coletado_em_max;
  const coletaConta = base(w.p, conta).coletado_em_max ?? '-';
  const chave = `agt:ads:v1:${d.margens.orgId}:abaixo:${periodo}:${w.p.ate}:${coletaGrupos}:${coletaConta}`;
  return comTrava(d, chave, () => classificar(b, grupos, conta, d));
}

/** `cachear` só quando todo `nao_avaliado` veio do teto: corte por prazo ou cota é transitório e não vai ao cache. */
async function classificar(
  b: Base, grupos: GrupoAds[], conta: DiaConta[], d: DepsAds,
): Promise<{ r: RespostaAdsAbaixo; cachear: boolean }> {
  const ordem = emOrdemDeGasto(grupos);
  const cadastro = await d.mlbsDoCadastro([...new Set(ordem.flatMap((x) => x.g.membros))]);
  // Grupo sem membro, ou com algum fora do cadastro da org, não gasta reserva: `sem_numero` / `fora_do_publiai`.
  const fora = (g: GrupoAds) => !g.membros.length || g.membros.some((m) => !cadastro.has(m));
  const avaliar = ordem.filter((x) => !fora(x.g));
  const m = await margensDeGrupos(
    avaliar.map((x) => x.g.membros), d.margens, { mlbs: TETO_MLBS_ADS, tarifas: TETO_TARIFAS_ADS, lote: LOTE_MLBS_ADS }, d.prazoAte,
  );
  if ('estado' in m) return { r: m, cachear: false };
  const refDe = new Map<Somado, Referencia | 'nao_avaliado'>(avaliar.map((x, i) => [x, m.porGrupo[i]]));

  const classificados = ordem.map((x) => {
    const ref = refDe.get(x);
    const c = (classe: Classe, motivo: string | null) => ({ ...x, ref: typeof ref === 'object' ? ref : null, classe, motivo });
    if (ref === undefined) return c('sem_numero', 'fora_do_publiai');
    // ponytail: teto e prazo não se distinguem por grupo (`porGrupo` só diz 'nao_avaliado') → motivo null.
    if (ref === 'nao_avaliado') return c('nao_avaliado', null);
    if (ref.margem_pct == null) return c('sem_numero', ref.motivo);
    if (ref.margem_pct <= 0) return c('sem_espaco_para_ads', ref.motivo);
    // Valores crus: arredondar antes de comparar mudaria a classe na borda.
    return c(x.t.direta / (x.t.centavos / 100) < ref.roas_minimo! ? 'abaixo' : 'dentro', ref.motivo);
  });

  // Todos menos `dentro`, na ordem de gasto: o agente cita cada grupo pela classe (sem_numero com motivo, nao_avaliado).
  const listados = classificados.filter((x) => x.classe !== 'dentro');
  const familias = [...new Set(listados.map((x) => x.g.familia_ml).filter((f): f is string => f != null))];
  const nomes = familias.length ? await d.nomes(familias) : new Map<string, string>();

  const contagens = Object.fromEntries(CLASSES.map((c) => [c, 0])) as Record<Classe, number>;
  const centavos = Object.fromEntries(CLASSES.map((c) => [c, 0])) as Record<Classe, number>;
  for (const x of classificados) { contagens[x.classe]++; centavos[x.classe] += x.t.centavos; }
  const grupoC = soma(Object.values(centavos));
  const classificadoC = centavos.abaixo + centavos.dentro + centavos.sem_espaco_para_ads;
  const foraC = soma(classificados.filter((x) => x.motivo === 'fora_do_publiai').map((x) => x.t.centavos));
  const contaC = soma(conta.map((l) => cent(l.cost)));
  const contaIncompleta = faltamConta(b.periodo, conta).length > 0;
  const motivo_sem_grupo = contaIncompleta ? 'conta_incompleta' : grupoC > contaC ? 'divergente' : null;

  const r: RespostaAdsAbaixo = {
    ...b,
    grupos: listados.map((x): GrupoAbaixo => {
      const gasto = x.t.centavos / 100;
      return {
        familia_ml: x.g.familia_ml, nome: x.g.familia_ml == null ? null : nomes.get(x.g.familia_ml) ?? null, status: x.g.status,
        anuncios: x.g.membros.length, gasto_grupo_brl: gasto, receita_total_brl: r2(x.t.total), receita_direta_brl: r2(x.t.direta),
        roas_total_grupo: razao(x.t.total, gasto), roas_direto_grupo: razao(x.t.direta, gasto),
        roas_minimo_atual: x.ref?.roas_minimo == null ? null : r2(x.ref.roas_minimo), pior_mlb: x.ref?.mlb ?? null,
        classe: x.classe, motivo: x.motivo,
      };
    }),
    contagens,
    gasto_por_classe_brl: Object.fromEntries(CLASSES.map((c) => [c, centavos[c] / 100])) as Record<Classe, number>,
    gasto_classificado_pct: grupoC > 0 ? r2(classificadoC * 100 / grupoC) : null,
    gasto_conta_brl: contaIncompleta ? null : contaC / 100,
    gasto_fora_do_publiai_brl: foraC / 100,
    gasto_sem_grupo_brl: motivo_sem_grupo ? null : (contaC - grupoC) / 100,
    motivo_sem_grupo,
    margem_lida_em: m.margemLidaEm,
    membros_atuais: true,
  };
  return { r, cachear: !m.interrompido };
}

/** Cache + trava por loja. Quem perde a trava espera em passos de 500 ms até `prazoAte`, relendo o cache e tentando
 *  a trava de novo: a outra chamada pode ser de outro período, cuja chave nunca serve a esta. Só `ok` completo vai ao cache. */
async function comTrava(
  d: DepsAds, chave: string, calcular: () => Promise<{ r: RespostaAdsAbaixo; cachear: boolean }>,
): Promise<RespostaAdsAbaixo> {
  const ler = async () => { const v = await d.cache.ler(chave); return v == null ? null : JSON.parse(v) as RespostaAdsAbaixo; };
  const token = crypto.randomUUID();
  try {
    const hit = await ler();
    if (hit) return hit;
    let venceu = await d.cache.travar(token);
    while (!venceu && Date.now() < d.prazoAte) {
      await (d.esperar ?? dormir)(ESPERA_MS);
      const v = await ler();
      if (v) return v;
      venceu = await d.cache.travar(token);
    }
    if (!venceu) return INDISPONIVEL;
  } catch {
    console.warn('[agentes] ads: cache_indisponivel');
    return INDISPONIVEL;
  }
  // A trava (60 s) dura mais que o prazo do cálculo (45 s): não expira com trabalho rodando.
  try {
    let r: RespostaAdsAbaixo;
    let cachear: boolean;
    try {
      const hit = await ler();
      if (hit) return hit;
      ({ r, cachear } = await calcular());
    } catch {
      console.error('[agentes] ads: calculo_falhou');
      return INDISPONIVEL;
    }
    // Cálculo que terminou depois do prazo é transitório: o prazo só é checado antes de cada lote.
    if (r.estado === 'ok' && cachear && Date.now() < d.prazoAte) {
      await d.cache.gravar(chave, JSON.stringify(r), token).catch(() => console.warn('[agentes] ads: cache_gravacao_falhou'));
    }
    return r;
  } finally {
    await d.cache.liberar(token).catch(() => console.warn('[agentes] ads: trava_nao_liberada'));
  }
}

export async function adsAnuncio(identificador: string, periodo: string, d: DepsAds): Promise<RespostaAdsAnuncio> {
  const w = await janela(periodo, d);
  if ('estado' in w) return w;
  const alvo = await resolverAlvo(identificador, d.resolver);
  if (alvo.tipo === 'candidatos') return { estado: 'candidatos', candidatos: alvo.candidatos, lista_cortada: alvo.lista_cortada };
  if (alvo.tipo === 'nao_encontrado') return { estado: 'nao_encontrado' };
  // Nunca escolhe sozinho entre vários anúncios.
  if (alvo.mlbs.length > 1) return { estado: 'varios_anuncios', mlbs: alvo.mlbs };
  const mlb = alvo.mlbs[0];
  // Recusas baratas antes da margem: cobertura e gasto não gastam cota do ML.
  const falta = faltamGrupos(w.p, w.sync);
  if (falta.length) return { estado: 'cobertura_incompleta', dias_faltantes: falta };
  const grupos = emOrdemDeGasto((await d.lerGrupos(w.p.desde, w.p.ate)).filter((g) => g.membros.includes(mlb)));
  if (!grupos.length) return { estado: 'sem_gasto_no_periodo' };
  const m = await margemDeUmMlb(mlb, d.margens);
  if ('estado' in m) return m;
  return {
    ...base(w.p, grupos.flatMap((x) => x.g.dias)),
    mlb, margem_pct: m.margem_pct, roas_minimo_atual: m.roas_minimo == null ? null : r2(m.roas_minimo), motivo: m.motivo,
    grupos: grupos.map(({ g, t }) => {
      const gasto = t.centavos / 100;
      return {
        familia_ml: g.familia_ml, anuncios: g.membros.length, gasto_grupo_brl: gasto, receita_total_brl: r2(t.total),
        roas_total_grupo: razao(t.total, gasto), roas_direto_grupo: razao(t.direta, gasto),
      };
    }),
  };
}
