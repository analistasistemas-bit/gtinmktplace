import type { Familia, Variacao } from './tipos-dominio';
import { coresNovasComEstoque } from './revisao-variacoes';

export interface FamiliaCorNova {
  codigoPai: string;
  titulo: string;
  codigos: string[];
  /** Mesmos SKUs de `codigos`, com a cor — base da lista copiável do aviso. */
  itens: { codigo: string; cor: string }[];
}

// Cor nova de um anúncio já publicado (UPDATE) que ainda não tem foto. A cor nova
// entra desmarcada e fica silenciosa até ser incluída; este aviso a expõe assim que
// chega na planilha. CREATE não conta (não é reposição de um anúncio existente).
// Estoque 0 não conta: fica fora da publicação (dorme até repor) e não pede foto —
// só pede foto quando ganhar estoque numa próxima planilha.
export function coresNovasSemFoto(familias: Familia[]): FamiliaCorNova[] {
  const out: FamiliaCorNova[] = [];
  for (const f of familias) {
    const itens = coresNovasComEstoque(f)
      .filter((v) => !v.fotoPath)
      .map((v) => ({ codigo: v.codigo, cor: (v.cor ?? '').trim() }));
    if (itens.length > 0) {
      out.push({ codigoPai: f.codigoPai, titulo: f.titulo, codigos: itens.map((i) => i.codigo), itens });
    }
  }
  // Mais cores pendentes primeiro: é por onde vale começar a buscar foto.
  return out.sort((a, b) => b.itens.length - a.itens.length);
}

const linhaCor = (i: { codigo: string; cor: string }) => (i.cor ? `${i.codigo} - ${i.cor}` : i.codigo);

/** "TÍTULO (PAI x)" seguido de "código - cor", famílias separadas por linha em branco. */
export function textoCoresNovasAgrupado(fams: FamiliaCorNova[]): string {
  return fams.map((f) => [`${f.titulo || f.codigoPai} (PAI ${f.codigoPai})`, ...f.itens.map(linhaCor)].join('\n')).join('\n\n');
}

/** Só os códigos, um por linha. */
export function codigosCoresNovas(fams: FamiliaCorNova[]): string {
  return fams.flatMap((f) => f.codigos).join('\n');
}

export function totalCoresNovasSemFoto(familias: Familia[]): number {
  return coresNovasSemFoto(familias).reduce((acc, f) => acc + f.codigos.length, 0);
}

// ADR-0129 adendo 17/12: na família UPDATE já publicada, as cores novas com estoque que podem ir
// ao ar agora (foto + nome de cor) e quantas seguem pendentes. Mesma base do selo "cor(es) nova(s)".
/** Cor nova pronta para ir ao ar: tem foto e nome de cor. Mesma regra do botão e do filtro da Revisão. */
export const corNovaPronta = (v: Variacao) => !!v.fotoPath && !!v.cor?.trim();

export function coresNovasParaPublicar(familia: Familia): { prontas: Variacao[]; semFoto: Variacao[]; pendentes: number } {
  if (familia.status !== 'publicado') return { prontas: [], semFoto: [], pendentes: 0 };
  const novas = coresNovasComEstoque(familia);
  return { prontas: novas.filter(corNovaPronta), semFoto: novas.filter((v) => !corNovaPronta(v)), pendentes: novas.length };
}

// Lista copiável das cores novas que faltam foto: "código - cor", uma por linha (para buscar as imagens).
export function textoSemFotoParaCopiar(semFoto: Variacao[]): string {
  return semFoto.map((v) => (v.cor?.trim() ? `${v.codigo} - ${v.cor.trim()}` : v.codigo)).join('\n');
}

/** Preço editado na Revisão que o ML ainda não tem (Publicar cores novas e "somente estoque" não mexem no preço,
 *  ADR-0129). Vale só com um valor único entre as cores incluídas: é o alvo do "Definir R$" do Alterar preço.
 *  ponytail: cores com preços diferentes ficam de fora; o operador usa o Alterar preço da tela Publicados. */
export function precoPendenteNoMl(f: Familia): { alvo: number; noMl: number } | null {
  // Família superada: o servidor expande pelo codigo_pai e aplicaria o preço velho no anúncio vivo.
  if (f.status !== 'publicado' || f.superada) return null;
  const vivas = f.variacoes.filter((v) => !v.excluidaDaPublicacao);
  if (!vivas.some((v) => v.editadoPeloOperador)) return null;
  const alvos = new Set(vivas.map((v) => v.precoPublicacao));
  const alvo = alvos.size === 1 ? [...alvos][0] : null;
  if (alvo == null || alvo <= 0) return null;
  const diferente = vivas.find((v) => v.precoPublicadoMl != null && Math.abs(v.precoPublicadoMl - alvo) >= 0.005);
  return diferente ? { alvo, noMl: diferente.precoPublicadoMl! } : null;
}
