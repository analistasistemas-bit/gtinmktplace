import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  useDescontoConcorrenciaPct, useSalvarDescontoConcorrenciaPct,
  useReancoraLiderAtiva, useSalvarReancoraLiderAtiva, usePisoPlanilha, useSalvarPisoPlanilha,
} from '@/hooks/useConfiguracoes';
import { useProfile } from '@/hooks/useProfile';
import type { PisoPlanilha } from '@/lib/semaforo';
import { usePermissoesConfig } from './permissoes';
import { AvisoLeitura, EstadoSalvo, SettingsGroup, SettingsRow, estadoDeMutation } from './settings-row';

/** Percentual inteiro de 0 a 99. Fora disso não grava — vazio nunca vira 0. */
function pctValido(raw: string): number | null {
  const t = raw.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n < 100 ? n : null;
}

export function SecaoPrecos() {
  const { podeEditarConfig } = usePermissoesConfig();

  const { data: descontoConcorrenciaPct } = useDescontoConcorrenciaPct();
  const salvarDescontoConcorrencia = useSalvarDescontoConcorrenciaPct();
  const [concInput, setConcInput] = useState('5');
  useEffect(() => {
    if (descontoConcorrenciaPct != null) setConcInput(String(descontoConcorrenciaPct));
  }, [descontoConcorrenciaPct]);

  const { data: reancoraLiderAtiva } = useReancoraLiderAtiva();
  const salvarReancora = useSalvarReancoraLiderAtiva();

  // Régua do preço mínimo: só o admin da plataforma vê e troca (o banco recusa os demais por trigger).
  const { profile } = useProfile();
  const { data: pisoPlanilha } = usePisoPlanilha();
  const salvarPiso = useSalvarPisoPlanilha();

  return (
    <SettingsGroup
      titulo="Preços"
      descricao="Como o PubliAI chega ao preço sugerido de venda."
      aviso={!podeEditarConfig && <AvisoLeitura>Só um administrador altera estas opções.</AvisoLeitura>}
    >
      <SettingsRow
        titulo="Desconto sobre concorrência"
        descricao="Havendo concorrente, o preço sugerido fica esse percentual abaixo do menor preço encontrado (ADR-0059). Padrão 5%."
        htmlFor="desconto-concorrencia"
        estado={<EstadoSalvo estado={estadoDeMutation(salvarDescontoConcorrencia)} />}
      >
        <div className="flex items-center gap-1.5">
          <Input
            id="desconto-concorrencia"
            type="number" min={0} max={99} step={1}
            className="h-8 w-20 text-sm"
            value={concInput}
            disabled={!podeEditarConfig}
            onChange={(e) => setConcInput(e.target.value)}
            onBlur={() => {
              const n = pctValido(concInput);
              if (n === null) { setConcInput(String(descontoConcorrenciaPct ?? 5)); return; }
              if (n !== descontoConcorrenciaPct) salvarDescontoConcorrencia.mutate(n);
            }}
          />
          <span className="pt-1.5 text-sm">%</span>
        </div>
      </SettingsRow>

      <SettingsRow
        titulo="Ancorar no piso dos MercadoLíderes quando der prejuízo"
        descricao="Quando um produto dá prejuízo no import, usa o menor preço entre os concorrentes MercadoLíder em vez do menor preço global (ADR-0065)."
        estado={<EstadoSalvo estado={estadoDeMutation(salvarReancora)} />}
      >
        <Switch
          checked={reancoraLiderAtiva ?? false}
          disabled={!podeEditarConfig}
          onCheckedChange={(v) => salvarReancora.mutate(v)}
          aria-label="Ancorar preço no piso dos MercadoLíderes quando der prejuízo"
        />
      </SettingsRow>

      {profile?.is_super_admin && (
        <SettingsRow
          titulo="Preço mínimo de venda"
          descricao="Como a coluna PRECO da planilha é lida: líquido mínimo por venda (padrão) ou preço mínimo que o comprador paga no Mercado Livre. Só o admin da plataforma troca."
          estado={<EstadoSalvo estado={estadoDeMutation(salvarPiso)} />}
        >
          <Select
            value={pisoPlanilha ?? 'liquido'}
            onValueChange={(v) => salvarPiso.mutate(v as PisoPlanilha)}
            disabled={!podeEditarConfig}
          >
            <SelectTrigger aria-label="Preço mínimo de venda" className="h-8 w-[300px] max-w-full text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="liquido">Líquido mínimo (padrão)</SelectItem>
              <SelectItem value="preco_venda">Preço mínimo de venda</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}
