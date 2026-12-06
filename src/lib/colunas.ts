// ADR-0218/0219: registro de colunas configuráveis de uma tela (Exibição). Colunas estruturais (seleção,
// título, ações) ficam fora do registro: sempre visíveis, sempre no lugar.

export interface DefColuna<Id extends string = string> {
  id: Id;
  rotulo: string;
}

export interface Exibicao<Id extends string = string> {
  ordem: Id[];
  ocultas: Id[];
}

export interface RegistroColunas<Id extends string, D extends DefColuna<Id> = DefColuna<Id>> {
  colunas: readonly D[];
  padrao: Exibicao<Id>;
  def: (id: Id) => D;
  /** Leitura tolerante (sessão, view salva): id desconhecido sai; coluna que faltar entra oculta no fim. */
  normalizar: (raw: unknown) => Exibicao<Id>;
  /** Colunas a desenhar, na ordem do usuário, só as visíveis e disponíveis. */
  visiveis: (e: Exibicao<Id>, disponivel: (id: Id) => boolean) => Id[];
  ehPadrao: (e: Exibicao<Id>) => boolean;
}

/** Ordem padrão = ordem de `colunas`; `ocultasPadrao` começam ocultas. */
export function criarRegistroColunas<Id extends string, D extends DefColuna<Id>>(
  colunas: readonly D[],
  ocultasPadrao: readonly Id[],
): RegistroColunas<Id, D> {
  const ids = colunas.map((c) => c.id);
  const padrao: Exibicao<Id> = { ordem: [...ids], ocultas: [...ocultasPadrao] };
  const normalizar = (raw: unknown): Exibicao<Id> => {
    const r = (raw ?? {}) as Partial<Record<keyof Exibicao, unknown>>;
    const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Id => ids.includes(x)) : null);
    const ordem = lista(r.ordem);
    const ocultas = lista(r.ocultas);
    if (!ordem || !ocultas) return { ordem: [...padrao.ordem], ocultas: [...padrao.ocultas] };
    const unicas = [...new Set(ordem)];
    const faltando = ids.filter((id) => !unicas.includes(id));
    return { ordem: [...unicas, ...faltando], ocultas: [...new Set([...ocultas, ...faltando])] };
  };
  return {
    colunas,
    padrao,
    def: (id) => colunas.find((c) => c.id === id)!,
    normalizar,
    visiveis: (e, disponivel) => e.ordem.filter((id) => !e.ocultas.includes(id) && disponivel(id)),
    ehPadrao: (e) => {
      const n = normalizar(e);
      return n.ordem.join() === padrao.ordem.join()
        && [...n.ocultas].sort().join() === [...padrao.ocultas].sort().join();
    },
  };
}
