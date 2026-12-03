import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { LISTA_CANAIS } from '@/lib/canais';
import { MODULOS } from '@/lib/modulos';
import { TIPOS_PRODUTO } from '@/lib/tipos-produto';
import { supabase } from '@/lib/supabase';

type OrgRow = {
  id: string;
  nome: string;
  slug: string;
  canais_habilitados: string[];
  modulos_habilitados: string[];
  tipos_produto_habilitados: string[];
  tipo_pessoa: 'pf' | 'pj' | null;
  marca_propria?: boolean;
  marca_padrao?: string | null;
  /** null = a leitura falhou na edge: não dá para saber o modo gravado. */
  piso_planilha?: 'liquido' | 'preco_venda' | null;
};

async function callUsuarios(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('usuarios', { body });
  if (error) {
    let message = error.message;
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const payload = await context.json();
        if (typeof payload?.error === 'string') message = payload.error;
      } catch {
        // Mantém a mensagem original quando o corpo não é JSON.
      }
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

// Sucesso e erro nunca dividem o mesmo slot: cada card guarda o próprio estado, "✓ Salvo" some
// sozinho em 3s, erro fica preso no card que falhou até a próxima tentativa.
export function OrgSettings({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const [channels, setChannels] = useState<Set<string>>(new Set(['mercado_livre']));
  const [modules, setModules] = useState<Set<string>>(new Set());
  const [productTypes, setProductTypes] = useState<Set<string>>(new Set());
  const [personType, setPersonType] = useState<'pf' | 'pj'>('pf');
  const [marcaPropria, setMarcaPropria] = useState(false);
  const [marcaPadrao, setMarcaPadrao] = useState('');
  const [pisoPlanilha, setPisoPlanilha] = useState<'liquido' | 'preco_venda'>('liquido');
  const [saving, setSaving] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const organizations = useQuery({
    queryKey: ['organizacoes'],
    queryFn: async (): Promise<OrgRow[]> => {
      const data = await callUsuarios({ action: 'list_orgs' });
      return (data?.orgs ?? []) as OrgRow[];
    },
  });
  const org = organizations.data?.find((item) => item.id === orgId) ?? null;

  useEffect(() => {
    if (!org) return;
    setChannels(new Set(org.canais_habilitados ?? ['mercado_livre']));
    setModules(new Set(org.modulos_habilitados ?? []));
    setProductTypes(new Set(org.tipos_produto_habilitados ?? []));
    setPersonType(org.tipo_pessoa ?? 'pf');
    setMarcaPropria(!!org.marca_propria);
    setMarcaPadrao(org.marca_padrao ?? '');
    if (org.piso_planilha) setPisoPlanilha(org.piso_planilha);
  }, [org]);

  useEffect(() => () => { if (savedTimer.current) clearTimeout(savedTimer.current); }, []);

  async function run(key: string, action: () => Promise<unknown>, successMessage: string) {
    setSaving(key);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ['organizacoes'] });
      toast.success(`✓ ${successMessage}`);
      setSavedKey(key);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSavedKey(null), 3000);
    } catch (caught) {
      setError({ key, message: caught instanceof Error ? caught.message : 'Não foi possível salvar a configuração.' });
    } finally {
      setSaving(null);
    }
  }

  function cardFooter(key: string) {
    return (
      <div className="flex items-center gap-3">
        {savedKey === key && <span role="status" className="text-xs text-success">✓ Salvo</span>}
      </div>
    );
  }

  if (organizations.isLoading) {
    return (
      <div className="grid gap-4 lg:grid-cols-2" aria-busy="true">
        <span className="sr-only" role="status">Carregando as configurações…</span>
        <Skeleton className="h-48 rounded-lg" />
        <Skeleton className="h-48 rounded-lg" />
        <Skeleton className="h-48 rounded-lg" />
        <Skeleton className="h-48 rounded-lg" />
        <Skeleton className="h-36 rounded-lg lg:col-span-2" />
      </div>
    );
  }
  if (organizations.isError) {
    return (
      <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">
        Não foi possível carregar as configurações.{' '}
        <Button variant="outline" size="sm" onClick={() => organizations.refetch()}>Tentar novamente</Button>
      </div>
    );
  }
  if (!org) {
    return <p className="text-sm text-destructive" role="alert">Organização não encontrada.</p>;
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card size="sm">
        <CardHeader><CardTitle>Cadastro</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1 text-sm">
            <span id="org-person-type-label" className="font-medium">Tipo de pessoa</span>
            <Select value={personType} onValueChange={(value) => setPersonType(value as 'pf' | 'pj')}>
              <SelectTrigger aria-labelledby="org-person-type-label" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pf">Pessoa física</SelectItem>
                <SelectItem value="pj">Pessoa jurídica</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {error?.key === 'person' && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error.message}</p>
          )}
        </CardContent>
        <CardFooter className="gap-3">
            <Button
              onClick={() => run(
                'person',
                () => callUsuarios({ action: 'set_tipo_pessoa_org', org_id: orgId, tipo_pessoa: personType }),
                'Tipo de pessoa atualizado.',
              )}
              disabled={saving === 'person'}
            >
              Salvar cadastro
            </Button>
            {cardFooter('person')}
        </CardFooter>
      </Card>

      <Card size="sm">
        <CardHeader><CardTitle>Canais</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            {LISTA_CANAIS.map((channel) => (
              <label key={channel.id} className="-mx-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-muted/50">
                <Checkbox
                  checked={channels.has(channel.id)}
                  disabled={channel.id === 'mercado_livre'}
                  onCheckedChange={(checked) => setChannels((previous) => {
                    const next = new Set(previous);
                    if (checked === true) next.add(channel.id); else next.delete(channel.id);
                    return next;
                  })}
                />
                {channel.nome}
              </label>
            ))}
          </div>
          {error?.key === 'channels' && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error.message}</p>
          )}
        </CardContent>
        <CardFooter className="gap-3">
            <Button
              onClick={() => run(
                'channels',
                () => callUsuarios({ action: 'set_canais_org', org_id: orgId, canais: [...channels] }),
                'Canais atualizados.',
              )}
              disabled={saving === 'channels'}
            >
              Salvar canais
            </Button>
            {cardFooter('channels')}
        </CardFooter>
      </Card>

      <Card size="sm">
        <CardHeader><CardTitle>Módulos</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            {MODULOS.map((module) => (
              <label key={module.id} className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted/50">
                <Checkbox
                  checked={modules.has(module.id)}
                  onCheckedChange={(checked) => setModules((previous) => {
                    const next = new Set(previous);
                    if (checked === true) next.add(module.id); else next.delete(module.id);
                    return next;
                  })}
                />
                <span>{module.nome}<span className="block text-xs text-muted-foreground">{module.descricao}</span></span>
              </label>
            ))}
          </div>
          {error?.key === 'modules' && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error.message}</p>
          )}
        </CardContent>
        <CardFooter className="gap-3">
            <Button
              onClick={() => run(
                'modules',
                () => callUsuarios({ action: 'set_modulos_org', org_id: orgId, modulos: [...modules] }),
                'Módulos atualizados.',
              )}
              disabled={saving === 'modules'}
            >
              Salvar módulos
            </Button>
            {cardFooter('modules')}
        </CardFooter>
      </Card>

      <Card size="sm">
        <CardHeader><CardTitle>Tipo de produto</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Não é módulo pago — muda a estrutura do cadastro (adiciona um segundo eixo além da cor).
          </p>
          <div className="space-y-2">
            {TIPOS_PRODUTO.map((tipo) => (
              <label key={tipo.id} className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted/50">
                <Checkbox
                  checked={productTypes.has(tipo.id)}
                  onCheckedChange={(checked) => setProductTypes((previous) => {
                    const next = new Set(previous);
                    if (checked === true) next.add(tipo.id); else next.delete(tipo.id);
                    return next;
                  })}
                />
                <span>{tipo.nome}<span className="block text-xs text-muted-foreground">{tipo.descricao}</span></span>
              </label>
            ))}
          </div>
          {error?.key === 'productTypes' && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error.message}</p>
          )}
        </CardContent>
        <CardFooter className="gap-3">
            <Button
              onClick={() => run(
                'productTypes',
                () => callUsuarios({
                  action: 'set_tipos_produto_org',
                  org_id: orgId,
                  tipos: TIPOS_PRODUTO.filter((tipo) => productTypes.has(tipo.id)).map((tipo) => tipo.id),
                }),
                'Tipo de produto atualizado.',
              )}
              disabled={saving === 'productTypes'}
            >
              Salvar tipo de produto
            </Button>
            {cardFooter('productTypes')}
        </CardFooter>
      </Card>

      <Card size="sm">
        <CardHeader><CardTitle>Preço mínimo de venda</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Como a coluna PRECO da planilha é lida nas promoções, no reajuste e nos alertas do Telegram (ADR-0212).
            Revisão e publicação seguem no líquido.
          </p>
          <div className="space-y-1 text-sm">
            <span id="org-piso-planilha-label" className="font-medium">Coluna PRECO</span>
            <Select value={pisoPlanilha} onValueChange={(value) => setPisoPlanilha(value as 'liquido' | 'preco_venda')}>
              <SelectTrigger aria-labelledby="org-piso-planilha-label" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="liquido">Líquido mínimo (padrão)</SelectItem>
                <SelectItem value="preco_venda">Preço mínimo de venda</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {org.piso_planilha === null && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">
              Não foi possível ler o modo gravado. Recarregue a página antes de salvar.
            </p>
          )}
          {error?.key === 'piso' && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error.message}</p>
          )}
        </CardContent>
        <CardFooter className="gap-3">
            <Button
              onClick={() => run(
                'piso',
                async () => {
                  const data = await callUsuarios({ action: 'set_piso_planilha_org', org_id: orgId, piso_planilha: pisoPlanilha });
                  if (data?.ressincronizacao === false) {
                    toast.warning('O recálculo das promoções não foi enfileirado. Clique em Salvar preço mínimo de novo.');
                  }
                },
                'Preço mínimo atualizado.',
              )}
              disabled={saving === 'piso' || org.piso_planilha === null}
            >
              Salvar preço mínimo
            </Button>
            {cardFooter('piso')}
        </CardFooter>
      </Card>

      <Card size="sm" className="lg:col-span-2">
        <CardHeader><CardTitle>Marca própria</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Produtos cadastrados pelo Estoque saem com esta marca. Planilha usa a coluna FORNECEDOR.
          </p>
          <div className="flex items-center gap-2 text-sm">
            <Switch id="org-marca-propria" checked={marcaPropria} onCheckedChange={setMarcaPropria} />
            <label htmlFor="org-marca-propria">Usar marca própria</label>
          </div>
          <div className="space-y-1 text-sm">
            <label htmlFor="org-marca-padrao" className="font-medium">Nome da marca no Mercado Livre</label>
            <Input
              id="org-marca-padrao"
              value={marcaPadrao}
              disabled={!marcaPropria}
              onChange={(e) => setMarcaPadrao(e.target.value)}
            />
          </div>
          {error?.key === 'marca' && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error.message}</p>
          )}
        </CardContent>
        <CardFooter className="gap-3">
            <Button
              onClick={() => {
                if (marcaPropria && !marcaPadrao.trim()) {
                  setError({ key: 'marca', message: 'Informe o nome da marca.' });
                  return;
                }
                void run(
                  'marca',
                  () => callUsuarios({
                    action: 'set_marca_org', org_id: orgId, marca_propria: marcaPropria, marca_padrao: marcaPadrao.trim(),
                  }),
                  'Marca atualizada.',
                );
              }}
              disabled={saving === 'marca'}
            >
              Salvar marca
            </Button>
            {cardFooter('marca')}
        </CardFooter>
      </Card>
    </div>
  );
}
