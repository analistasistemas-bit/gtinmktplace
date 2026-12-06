import { HashRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { Suspense, lazy } from 'react';
import { AppShell } from '@/components/app-shell';
import { AdminShell } from '@/components/admin-shell';
import { ProtectedRoute } from '@/components/protected-route';
import { SuperAdminRoute } from '@/components/super-admin-route';
import { MenuGuard } from '@/components/menu-guard';
import { SupportRoute } from '@/components/support-route';
import { InstallPromptBanner } from '@/components/install-prompt-banner';
import { CarregandoMarca } from '@/components/ui/carregando-marca';

// Páginas carregadas sob demanda (code-splitting): tira recharts/jspdf/xlsx do bundle inicial.
const Login = lazy(() => import('@/pages/Login'));
const DefinirSenha = lazy(() => import('@/pages/DefinirSenha'));
const ResetSenha = lazy(() => import('@/pages/ResetSenha'));
const Organizacoes = lazy(() => import('@/pages/Organizacoes'));
const OrganizacaoDetalhe = lazy(() => import('@/pages/OrganizacaoDetalhe'));
const SupportRequests = lazy(() => import('@/pages/SupportRequests'));
const SemAcesso = lazy(() => import('@/pages/SemAcesso'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Lotes = lazy(() => import('@/pages/Lotes'));
const Progresso = lazy(() => import('@/pages/Progresso'));
const Revisao = lazy(() => import('@/pages/Revisao'));
const RevisaoIndex = lazy(() => import('@/pages/RevisaoIndex'));
const Relatorio = lazy(() => import('@/pages/Relatorio'));
const Configuracoes = lazy(() => import('@/pages/Configuracoes'));
const Publicados = lazy(() => import('@/pages/Publicados'));
const Promocoes = lazy(() => import('@/pages/Promocoes'));
const PromocaoDetalhe = lazy(() => import('@/pages/PromocaoDetalhe'));
// ADR-0219 F4: outra campanha = outra montagem (seleção, preview, simulação e decisão da favorita por campanha).
function PromocaoDetalheRota() {
  const { promocaoId = '' } = useParams();
  return <PromocaoDetalhe key={promocaoId} />;
}
// ADR-0219 F9: outro lote = outra montagem (seleção e confirmação de publicar nunca atravessam lotes).
export function RevisaoRota() {
  const { loteId = '' } = useParams();
  return <Revisao key={loteId} />;
}
const SkuDossie = lazy(() => import('@/pages/SkuDossie'));
const Estoque = lazy(() => import('@/pages/Estoque'));
const Reposicao = lazy(() => import('@/pages/Reposicao'));
const Pulse = lazy(() => import('@/pages/Pulse'));
const Vitrine = lazy(() => import('@/pages/Vitrine'));
const Ads = lazy(() => import('@/pages/Ads'));
const DetalheVendas = lazy(() => import('@/pages/DetalheVendas'));
const GaleriaIA = lazy(() => import('@/pages/GaleriaIA'));
// Só em `vite dev`: harness da Galeria IA com edges falsas para prints sem login (o build troca DEV por false e
// descarta o import).
const GaleriaHarness = import.meta.env.DEV ? lazy(() => import('@/pages/dev/GaleriaHarness')) : null;
const Faturamento = lazy(() => import('@/pages/Faturamento'));
const Financeiro = lazy(() => import('@/pages/Financeiro'));
const DetalheFinanceiro = lazy(() => import('@/pages/DetalheFinanceiro'));
const Viabilidade = lazy(() => import('@/pages/Viabilidade'));
const StyleGuide = lazy(() => import('@/pages/StyleGuide'));
const NotFound = lazy(() => import('@/pages/NotFound'));

export function AppRoutes() {
  return (
    <Suspense fallback={<CarregandoMarca variante="tela" rotulo="Carregando" mensagem="Abrindo a tela…" />}>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/definir-senha" element={<DefinirSenha />} />
      <Route path="/reset-senha" element={<ResetSenha />} />
      {GaleriaHarness && <Route path="/dev/galeria/:mlItemId/galeria" element={<GaleriaHarness />} />}

      <Route element={<ProtectedRoute />}>
        <Route path="/sem-acesso" element={<SemAcesso />} />
        <Route element={<SupportRoute />}>
          <Route element={<AppShell />}>
            <Route element={<MenuGuard />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/lotes" element={<Lotes />} />
            <Route path="/novo-lote" element={<Lotes />} />
            <Route path="/progresso/:loteId" element={<Progresso />} />
            <Route path="/revisao" element={<RevisaoIndex />} />
            <Route path="/revisao/:loteId" element={<RevisaoRota />} />
            <Route path="/relatorio/:loteId" element={<Relatorio />} />
            <Route path="/configuracoes/*" element={<Configuracoes />} />
            <Route path="/canais" element={<Navigate to="/configuracoes/canais" replace />} />
            <Route path="/publicados" element={<Publicados />} />
            <Route path="/publicados/vendas" element={<DetalheVendas />} />
            <Route path="/publicados/:mlItemId/galeria" element={<GaleriaIA />} />
            <Route path="/promocoes" element={<Promocoes />} />
            <Route path="/promocoes/:promocaoId" element={<PromocaoDetalheRota />} />
            <Route path="/operacoes" element={<Navigate to="/publicados?aba=operacoes" replace />} />
            <Route path="/faturamento/sku/:codigo" element={<SkuDossie />} />
            <Route path="/faturamento/sku/familia/:codigoPai" element={<SkuDossie />} />
            <Route path="/estoque" element={<Estoque />} />
            <Route path="/reposicao" element={<Reposicao />} />
            <Route path="/pulse" element={<Pulse />} />
            <Route path="/vitrine" element={<Vitrine />} />
            <Route path="/ads" element={<Ads />} />
            <Route path="/faturamento" element={<Faturamento />} />
            <Route path="/financeiro" element={<Financeiro />} />
            <Route path="/financeiro/detalhe" element={<DetalheFinanceiro />} />
            <Route path="/viabilidade" element={<Viabilidade />} />
            {/* Usuários virou a seção "Membros e acessos". O MenuGuard barra antes quem não tem a chave `usuarios`, então o redirect só é alcançado por admin — igual a antes. */}
            <Route path="/usuarios" element={<Navigate to="/configuracoes/membros" replace />} />
            <Route path="/suporte" element={<SupportRequests />} />
            <Route path="/admin/suporte" element={<SupportRequests />} />
            <Route path="/style-guide" element={<StyleGuide />} />
            </Route>
          </Route>
        </Route>

        {/* Painel de plataforma (super-admin, D-E7.8): layout próprio, fora da operação de empresa. */}
        <Route element={<SuperAdminRoute />}>
          <Route element={<AdminShell />}>
            <Route path="/admin" element={<Organizacoes />} />
            <Route path="/admin/organizacoes/:orgId" element={<OrganizacaoDetalhe />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
  );
}

function App() {
  return (
    <HashRouter>
      <AppRoutes />
      <InstallPromptBanner />
    </HashRouter>
  );
}

export default App;
