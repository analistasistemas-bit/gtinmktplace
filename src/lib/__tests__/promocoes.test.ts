import { describe, expect, it } from 'vitest';
import {
  abaDa, acaoDaMarcacao, ateQuantoDaLinha, corDeReferencia, descontoPct, ehCupom, emLeitura, filtrarItens, marcacaoValida, marcar, prazoUrgente, seloPreco,
  avisoAtualizacao, rotuloSemLiquido, rotuloTipo, sincronizandoAgora, type CorProjetada, type ItemPromocao,
  agruparParticipacoes, rotuloMlb, type Participacao, type Promocao, aguardandoMl,
} from '../promocoes';

const agora = Date.parse('2026-10-06T12:00:00Z');
const dia = 86_400_000;
const cor = (o: Partial<CorProjetada>): CorProjetada => ({
  variation_id: null, cor: null, sku: null, custo: 10, piso: 20, origem: 'nacional',
  comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null, liquido: 25,
  ate_quanto: null, ate_quanto_motivo: null, semaforo: 'verde', motivo: null, ...o,
});
const item = (projecao: CorProjetada[], pior: ItemPromocao['pior_semaforo']) =>
  ({ projecao, pior_semaforo: pior }) as ItemPromocao;

describe('abas', () => {
  it('started → ativas, pending → futuras, finished nos últimos 30 dias → encerradas', () => {
    expect(abaDa({ status: 'started', fim: null }, agora)).toBe('ativas');
    expect(abaDa({ status: 'pending', fim: null }, agora)).toBe('futuras');
    expect(abaDa({ status: 'finished', fim: new Date(agora - 10 * dia).toISOString() }, agora)).toBe('encerradas');
    expect(abaDa({ status: 'finished', fim: new Date(agora - 31 * dia).toISOString() }, agora)).toBeNull();
  });
  it('fim já passou vira encerrada mesmo com status velho', () => {
    expect(abaDa({ status: 'started', fim: new Date(agora - dia).toISOString() }, agora)).toBe('encerradas');
  });
  it('leitura em curso só vale por 30 min (a reserva do worker)', () => {
    expect(emLeitura({ rodada_em_curso: new Date(agora - 60_000).toISOString() }, agora)).toBe(true);
    expect(emLeitura({ rodada_em_curso: new Date(agora - 31 * 60_000).toISOString() }, agora)).toBe(false);
    expect(emLeitura({ rodada_em_curso: null }, agora)).toBe(false);
  });
});

describe('rótulos e números', () => {
  it('cupom e tipos', () => {
    expect(ehCupom('SELLER_COUPON_CAMPAIGN')).toBe(true);
    expect(rotuloTipo('LIGHTNING')).toBe('Relâmpago');
    expect(rotuloTipo('XYZ')).toBe('XYZ');
  });
  it('desconto % arredondado', () => {
    expect(descontoPct(59.9, 49.9)).toBe(17);
    expect(descontoPct(null, 49.9)).toBeNull();
  });
  it('prazo urgente = adesão em até 48 h e ainda aberta', () => {
    expect(prazoUrgente(new Date(agora + 47 * 3_600_000).toISOString(), agora)).toBe(true);
    expect(prazoUrgente(new Date(agora + 49 * 3_600_000).toISOString(), agora)).toBe(false);
    expect(prazoUrgente(new Date(agora - 1000).toISOString(), agora)).toBe(false);
    expect(prazoUrgente(null, agora)).toBe(false);
  });
});

describe('linha da tabela', () => {
  it('cor de referência = a pior cor com líquido (menor líquido no empate)', () => {
    const it0 = item([cor({ cor: 'Azul', liquido: 30 }), cor({ cor: 'Rosa', liquido: 5, semaforo: 'vermelho' }), cor({ cor: 'Verde', liquido: null, semaforo: 'indisponivel' })], 'vermelho');
    expect(corDeReferencia(it0)?.cor).toBe('Rosa');
    expect(corDeReferencia(item([cor({ liquido: null, semaforo: 'indisponivel' })], 'indisponivel'))).toBeNull();
  });
  it('até quanto do anúncio = o maior entre as cores (tem que servir a todas)', () => {
    expect(ateQuantoDaLinha(item([cor({ ate_quanto: 40 }), cor({ ate_quanto: 44 })], 'verde'))).toEqual({ valor: 44, motivo: null });
    expect(ateQuantoDaLinha(item([cor({ ate_quanto: 40 }), cor({ ate_quanto_motivo: 'nenhum' })], 'verde'))).toEqual({ valor: null, motivo: 'nenhum' });
    expect(ateQuantoDaLinha(item([cor({ ate_quanto_motivo: 'qualquer' }), cor({ ate_quanto_motivo: 'qualquer' })], 'verde'))).toEqual({ valor: null, motivo: 'qualquer' });
    expect(ateQuantoDaLinha(item([cor({ ate_quanto_motivo: 'qualquer' }), cor({ ate_quanto: 41 })], 'verde'))).toEqual({ valor: 41, motivo: null });
    expect(ateQuantoDaLinha(item([cor({})], 'verde'))).toEqual({ valor: null, motivo: null });
  });
  it('uma cor com kit a conferir: sem "até quanto", sem cor de referência e rótulo de kit na linha toda', () => {
    const misto = item([cor({ ate_quanto: 59 }), cor({ liquido: null, motivo: 'kit_divergente' })], 'indisponivel');
    expect(ateQuantoDaLinha(misto)).toEqual({ valor: null, motivo: null });
    expect(corDeReferencia(misto)).toBeNull();
    expect(rotuloSemLiquido(misto)).toBe('Kit a conferir');
  });
  // Rodada 2 (R2): 🔴 primeiro; só sem prejuízo a cor sem PRECO deixa a linha ⚪.
  it('cor sem preço mínimo cadastrado: linha ⚪ sem cor de referência; linha 🔴 mostra a cor no prejuízo', () => {
    const branca = item([cor({ modo_piso: 'preco_venda' }), cor({ motivo: 'sem_preco_minimo', semaforo: 'indisponivel', modo_piso: 'preco_venda' })], 'indisponivel');
    expect(corDeReferencia(branca)).toBeNull();
    expect(rotuloSemLiquido(branca)).toBe('Sem preço mínimo cadastrado');
    const vermelha = item([cor({ cor: 'Azul' }), cor({ cor: 'Rosa', liquido: 5, semaforo: 'vermelho', motivo: 'sem_preco_minimo', modo_piso: 'preco_venda' })], 'vermelho');
    expect(corDeReferencia(vermelha)?.cor).toBe('Rosa');
  });
  it('rótulo sem líquido: "Sem custo" só quando falta cadastro/custo em todas as cores', () => {
    expect(rotuloSemLiquido(item([cor({ liquido: null, motivo: 'sem_cadastro' })], 'indisponivel'))).toBe('Sem custo no PubliAI');
    expect(rotuloSemLiquido(item([cor({ liquido: null, motivo: 'erro_tarifa' })], 'indisponivel'))).toBe('Sem líquido');
    expect(rotuloSemLiquido(item([cor({ liquido: null, motivo: 'sem_preco_minimo' })], 'indisponivel'))).toBe('Sem preço mínimo cadastrado');
    expect(rotuloSemLiquido(item([cor({ liquido: null, motivo: 'kit_divergente' })], 'indisponivel'))).toBe('Kit a conferir');
  });
});

describe('filtrarItens', () => {
  const it2 = (id: string, status: string, pior: ItemPromocao['pior_semaforo']) =>
    ({ ml_item_id: id, status, pior_semaforo: pior, projecao: [] }) as unknown as ItemPromocao;
  const itens = [it2('A', 'candidate', 'verde'), it2('B', 'started', 'vermelho'), it2('C', 'candidate', 'vermelho'), it2('D', 'pending', 'verde')];
  it('convidados × participando × todos e semáforo', () => {
    expect(filtrarItens(itens, { semaforo: null, visao: 'convidados' }).map((i) => i.ml_item_id)).toEqual(['A', 'C']);
    expect(filtrarItens(itens, { semaforo: null, visao: 'participando' }).map((i) => i.ml_item_id)).toEqual(['B', 'D']);
    expect(filtrarItens(itens, { semaforo: 'vermelho', visao: 'convidados' }).map((i) => i.ml_item_id)).toEqual(['C']);
    expect(filtrarItens(itens, { semaforo: null, visao: 'todos' }).map((i) => i.ml_item_id)).toEqual(['A', 'B', 'C', 'D']);
    expect(filtrarItens(itens, { semaforo: 'vermelho', visao: 'todos' }).map((i) => i.ml_item_id)).toEqual(['B', 'C']);
  });
  it('todos: Relâmpago com convite de outro horário aparece uma vez; status fora da campanha fica de fora', () => {
    const convite = { ...it2('E', 'pending', 'verde'), convite_aberto: true } as ItemPromocao;
    const fora = it2('F', 'finished', 'verde');
    expect(filtrarItens([convite, fora], { semaforo: null, visao: 'todos' }).map((i) => i.ml_item_id)).toEqual(['E']);
  });
});

describe('acaoDaMarcacao', () => {
  const st = (status: string, convite_aberto = false) => ({ status, convite_aberto }) as unknown as ItemPromocao;
  it('a aba decide; no Todos o status decide e o convite de outro horário conta como participando', () => {
    expect(acaoDaMarcacao(st('pending', true), 'convidados')).toBe('aderir');
    expect(acaoDaMarcacao(st('pending', true), 'participando')).toBe('sair');
    expect(acaoDaMarcacao(st('pending', true), 'todos')).toBe('sair');
    expect(acaoDaMarcacao(st('candidate'), 'todos')).toBe('aderir');
    expect(acaoDaMarcacao(st('started'), 'todos')).toBe('sair');
  });
  it('marcação vale enquanto o status do clique e a ação valerem', () => {
    expect(marcacaoValida(st('candidate'), { acao: 'aderir', status: 'candidate' })).toBe(true);
    expect(marcacaoValida(st('pending', true), { acao: 'aderir', status: 'pending' })).toBe(true);
    expect(marcacaoValida(st('pending'), { acao: 'aderir', status: 'pending' })).toBe(false);
    expect(marcacaoValida(st('started'), { acao: 'sair', status: 'started' })).toBe(true);
    expect(marcacaoValida(st('candidate'), { acao: 'sair', status: 'started' })).toBe(false);
    // revisão Grok: candidate marcado para aderir que vira participante com convite de outro horário cai
    expect(marcacaoValida(st('pending', true), { acao: 'aderir', status: 'candidate' })).toBe(false);
    expect(marcar(st('pending', true), 'todos')).toEqual({ acao: 'sair', status: 'pending' });
  });
});

describe('seloPreco', () => {
  it('mapa explícito: só os tipos operáveis levam selo', () => {
    expect(seloPreco('DEAL')).toBe('Preço livre na adesão');
    expect(seloPreco('LIGHTNING')).toBe('Preço livre na adesão');
    for (const t of ['SMART', 'SMART_LIGHTNING', 'PRICE_MATCHING']) expect(seloPreco(t)).toBe('Preço do ML');
    for (const t of ['MARKETPLACE_CAMPAIGN', 'PRICE_DISCOUNT', 'VOLUME', 'SELLER_COUPON_CAMPAIGN', 'NOVO']) expect(seloPreco(t)).toBeNull();
  });
});

describe('sincronizandoAgora', () => {
  const e = (estado: 'sincronizando' | 'ok', iniciado_em: string | null) =>
    ({ estado, iniciado_em, ultimo_ok_em: null, ultimo_erro_em: null, erro: null });
  it('só vale se começou há < 5 min', () => {
    expect(sincronizandoAgora(e('sincronizando', new Date(agora - 4 * 60_000).toISOString()), agora)).toBe(true);
    expect(sincronizandoAgora(e('sincronizando', new Date(agora - 6 * 60_000).toISOString()), agora)).toBe(false);
    expect(sincronizandoAgora(e('sincronizando', null), agora)).toBe(false);
    expect(sincronizandoAgora(e('ok', new Date(agora).toISOString()), agora)).toBe(false);
    expect(sincronizandoAgora(null, agora)).toBe(false);
  });
});

// Follow-up do I1: a edge responde 200 com o estado da etapa de lista; toast verde em 'erro' mentia.
describe('avisoAtualizacao', () => {
  it('ok e sem promoções: sucesso', () => {
    expect(avisoAtualizacao({ estado: 'ok' }).tipo).toBe('sucesso');
    expect(avisoAtualizacao({ estado: 'sem_promocoes' }).tipo).toBe('sucesso');
  });
  it('erro e sem acesso: erro', () => {
    expect(avisoAtualizacao({ estado: 'erro' }).tipo).toBe('erro');
    expect(avisoAtualizacao({ estado: 'sem_acesso' }).tipo).toBe('erro');
  });
  it('já sincronizando: informativo', () => {
    expect(avisoAtualizacao({ estado: 'sincronizando' }).tipo).toBe('info');
  });
  it('resposta sem estado conhecido: não afirma sucesso', () => {
    expect(avisoAtualizacao(null).tipo).toBe('info');
  });
});

describe('par normal/catálogo (ADR-0174, emenda 2026-10-05)', () => {
  it('rotuloMlb: o normal, avisando o catálogo, quando a linha é do catálogo; senão o próprio', () => {
    expect(rotuloMlb({ ml_item_id: 'MLB7', anuncio_normal_id: 'MLB5' })).toBe('MLB5 · promoção via catálogo MLB7');
    expect(rotuloMlb({ ml_item_id: 'MLB7', anuncio_normal_id: null })).toBe('MLB7');
    expect(rotuloMlb({ ml_item_id: 'MLB7' })).toBe('MLB7');
  });
});

describe('agruparParticipacoes', () => {
  const promo = (o: Partial<Promocao>): Promocao => ({
    promocao_id: 'P', tipo: 'DEAL', nome: 'Campanha', status: 'started', inicio: null, fim: null, prazo_adesao: null,
    beneficios: null, contagem: null, erro: null, itens_sincronizados_em: null, rodada_em_curso: null, ...o,
  });
  const part = (promocao_id: string, ml_item_id: string) => ({ promocao_id, ml_item_id }) as Participacao;

  it('agrupa por campanha, ordena pelo fim e marca DEAL/SMART como operáveis', () => {
    const promos = [
      promo({ promocao_id: 'A', tipo: 'MARKETPLACE_CAMPAIGN', fim: new Date(agora + 5 * dia).toISOString() }),
      promo({ promocao_id: 'B', tipo: 'SMART', fim: new Date(agora + 2 * dia).toISOString() }),
    ];
    const g = agruparParticipacoes([part('A', 'MLB1'), part('B', 'MLB2'), part('B', 'MLB3')], promos, agora);
    expect(g.map((x) => [x.promocao.promocao_id, x.operavel, x.itens.map((i) => i.ml_item_id)])).toEqual([
      ['B', true, ['MLB2', 'MLB3']], ['A', false, ['MLB1']],
    ]);
  });

  it('itens de cada campanha em ordem de descrição (pt-BR, sem caixa/acento, números naturais); sem título vai pelo MLB', () => {
    const promos = [promo({ promocao_id: 'A' })];
    const t = (ml_item_id: string, titulo: string | null) => ({ promocao_id: 'A', ml_item_id, titulo }) as Participacao;
    const g = agruparParticipacoes([
      t('MLB5', 'jaqueta 10'), t('MLB4', 'Jaqueta 9'), t('MLB3', 'Água'), t('MLB2', null), t('MLB9', 'bermuda'), t('MLB1', 'Bermuda'),
    ], promos, agora);
    expect(g[0].itens.map((i) => i.ml_item_id)).toEqual(['MLB3', 'MLB1', 'MLB9', 'MLB4', 'MLB5', 'MLB2']);
  });

  it('fora: campanha encerrada (status ou fim vencido), cupom, campanha desconhecida', () => {
    const promos = [
      promo({ promocao_id: 'F', status: 'finished' }),
      promo({ promocao_id: 'V', fim: new Date(agora - dia).toISOString() }),
      promo({ promocao_id: 'C', tipo: 'SELLER_COUPON_CAMPAIGN' }),
      promo({ promocao_id: 'OK', status: 'pending' }),
    ];
    const g = agruparParticipacoes([part('F', 'a'), part('V', 'b'), part('C', 'c'), part('X', 'd'), part('OK', 'e')], promos, agora);
    expect(g.map((x) => x.promocao.promocao_id)).toEqual(['OK']);
  });
});

// Black Friday 12/11: adesão com a campanha já ativa fica `pending` até o ML ativar (horas) — não é "começa depois".
describe('aguardandoMl', () => {
  it('item pending em campanha ativa → aguardando o ML', () => {
    expect(aguardandoMl({ status: 'pending' }, { status: 'started', tipo: 'DEAL' })).toBe(true);
  });
  it('item pending em campanha futura → não (começa depois)', () => {
    expect(aguardandoMl({ status: 'pending' }, { status: 'pending', tipo: 'DEAL' })).toBe(false);
  });
  it('Relâmpago pending em campanha ativa → não (horário agendado)', () => {
    expect(aguardandoMl({ status: 'pending' }, { status: 'started', tipo: 'SMART_LIGHTNING' })).toBe(false);
    expect(aguardandoMl({ status: 'pending' }, { status: 'started', tipo: 'LIGHTNING' })).toBe(false);
  });
  it('item started → não', () => {
    expect(aguardandoMl({ status: 'started' }, { status: 'started', tipo: 'DEAL' })).toBe(false);
  });
});
