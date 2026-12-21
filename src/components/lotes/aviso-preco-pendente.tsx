import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PreviewReajuste } from '@/components/operacoes/preview-reajuste';
import { precoPendenteNoMl } from '@/lib/cores-novas';
import type { Familia } from '@/lib/tipos-dominio';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Preço editado na Revisão que o ML não recebeu (cores novas e somente estoque preservam o preço, ADR-0129):
 *  o botão abre o preview do Alterar preço já preenchido. Progresso e Relatório. */
export function AvisoPrecoPendente({ familia }: { familia: Familia | undefined }) {
  const nav = useNavigate();
  const [aberto, setAberto] = useState(false);
  // ponytail: reajuste criado some o aviso aqui; o preço confirmado só chega ao recarregar a página.
  const [aplicado, setAplicado] = useState(false);
  const pendente = familia && !aplicado ? precoPendenteNoMl(familia) : null;
  if (!familia || !pendente) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs">
      <span>Preço da Revisão {brl(pendente.alvo)} ainda não foi ao Mercado Livre (lá está {brl(pendente.noMl)}).</span>
      <Button size="sm" variant="outline" className="h-7" onClick={() => setAberto(true)}>
        Aplicar {brl(pendente.alvo)} em todas as cores
      </Button>
      {aberto && (
        <PreviewReajuste
          pedido={{ familias: [familia.id], ml_item_ids: [], ajuste: { tipo: 'definir', sentido: '+', valor: pendente.alvo } }}
          familiaPorPai={{ [familia.codigoPai]: familia.id }}
          onFechar={() => setAberto(false)}
          onCriada={() => {
            setAberto(false);
            setAplicado(true);
            toast.success('Alteração de preço iniciada', { action: { label: 'Ver em Operações', onClick: () => nav('/publicados?aba=operacoes') } });
          }}
        />
      )}
    </div>
  );
}
