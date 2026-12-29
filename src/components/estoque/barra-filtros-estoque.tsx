// Toolbar da tela Estoque (ADR-0219 F2): views salvas, busca, Situação e Fornecedor facetados, ordenação e
// Exibição das colunas. Estado vem da URL (a página decide); aqui só desenho.
import type { ComponentProps } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AbasViews } from '@/components/abas-views';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { FiltroFacetado } from '@/components/filtro-facetado';
import type { Exibicao } from '@/lib/colunas';
import { REGISTRO_ESTOQUE, type ColunaEstoque } from '@/lib/estoque-colunas';
import { campoDaOrdem, type CampoOrdemEstoque, type OrdemEstoque } from '@/lib/estoque-url';

const ORDENS: Array<{ valor: OrdemEstoque; rotulo: string }> = [
  { valor: 'nome', rotulo: 'Nome (A-Z)' },
  { valor: 'saldo', rotulo: 'Menor saldo' },
  { valor: 'recente', rotulo: 'Mais recente' },
];

const ROTULO_CAMPO: Record<CampoOrdemEstoque, string> = { nome: 'Nome', skus: 'SKUs', saldo: 'Saldo', canais: 'Canais' };
/** Ordem vinda do clique no cabeçalho que não está na lista entra nela, para o seletor não ficar em branco. */
function opcoesOrdem(ordem: OrdemEstoque) {
  if (ORDENS.some((o) => o.valor === ordem)) return ORDENS;
  const c = campoDaOrdem(ordem)!;
  return [...ORDENS, { valor: ordem, rotulo: `${ROTULO_CAMPO[c.campo]} ${c.desc ? '↓' : '↑'}` }];
}

type Faceta = Pick<ComponentProps<typeof FiltroFacetado>, 'opcoes' | 'filtro' | 'contagens' | 'onChange'>;

export function BarraFiltrosEstoque({
  views, termo, onTermo, situacao, fornecedor, ordem, onOrdem, filtrosAtivos, onLimpar, exibicao, onExibicao, canaisErro, divergenciasErro,
}: {
  views: ComponentProps<typeof AbasViews>;
  termo: string;
  onTermo: (v: string) => void;
  situacao: Faceta;
  fornecedor: Faceta;
  ordem: OrdemEstoque;
  onOrdem: (v: OrdemEstoque) => void;
  filtrosAtivos: boolean;
  onLimpar: () => void;
  exibicao: Exibicao<ColunaEstoque>;
  onExibicao: (e: Exibicao<ColunaEstoque>) => void;
  /** Erro real dos canais: "Não publicado" fica suspenso e a barra explica. */
  canaisErro: boolean;
  /** "Diferente do ML" escolhido e a leitura falhou: o filtro fica suspenso e a barra explica. */
  divergenciasErro: boolean;
}) {
  return (
    <div className="mb-3 flex flex-col gap-2">
      <AbasViews {...views} />
      <div className="flex flex-wrap items-center gap-2">
        {/* No mobile a busca ocupa a linha inteira. */}
        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-sm">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          {/* Placeholder curto; a lista completa de campos buscáveis fica no rótulo acessível. */}
          <Input
            className="h-8 pl-8"
            placeholder="Buscar por nome, código, SKU…"
            aria-label="Buscar por nome, código, SKU, GTIN, cor ou fornecedor"
            value={termo}
            onChange={(e) => onTermo(e.target.value)}
          />
        </div>
        <FiltroFacetado titulo="Situação" {...situacao} />
        <FiltroFacetado titulo="Fornecedor" {...fornecedor} />
        {filtrosAtivos && (
          <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={onLimpar}>
            Limpar <X className="size-3.5" />
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <span id="rotulo-ordem" className="text-xs text-muted-foreground">Ordenar por</span>
          <Select value={ordem} onValueChange={(v) => onOrdem(v as OrdemEstoque)}>
            <SelectTrigger aria-labelledby="rotulo-ordem" className="h-8 w-[9.5rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {opcoesOrdem(ordem).map((o) => (
                <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ExibicaoColunas registro={REGISTRO_ESTOQUE} fixasInicio={['Produto']} fixasFim={['Ações']} exibicao={exibicao}
            disponivel={() => true} onChange={onExibicao} />
        </div>
      </div>
      {canaisErro && (
        <p className="text-xs text-muted-foreground">
          Não foi possível carregar os canais — o filtro “Não publicado” está suspenso até recarregar.
        </p>
      )}
      {divergenciasErro && (
        <p className="text-xs text-muted-foreground">
          Não foi possível carregar a conferência com o Mercado Livre — o filtro “Diferente do ML” está suspenso até recarregar.
        </p>
      )}
    </div>
  );
}
