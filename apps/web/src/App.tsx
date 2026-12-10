import { Suspense, lazy, useLayoutEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { PublicOnlyRoute, ProtectedRoute } from "./components/ProtectedRoute";
import { useAuth } from "./hooks/useAuth";
import { usePermissions } from "./hooks/usePermissions";
import { useUiLanguage } from "./i18n";
import { applyAppZoom } from "./lib/appZoom";

const AppShell = lazy(async () => ({ default: (await import("./components/AppShell")).AppShell }));
const DashboardPage = lazy(async () => ({ default: (await import("./pages/DashboardPage")).DashboardPage }));
const DecisionCenterPage = lazy(async () => ({ default: (await import("./pages/DecisionCenterPage")).DecisionCenterPage }));
const ExecutiveSalesDashboardPage = lazy(async () => ({
  default: (await import("./pages/ExecutiveSalesDashboardPage")).ExecutiveSalesDashboardPage,
}));
const AttendantsPage = lazy(async () => ({ default: (await import("./pages/AttendantsPage")).AttendantsPage }));
const TarefasPage = lazy(() => import("./pages/TarefasPage"));
const ReturnInvitesPage = lazy(async()=>({default:(await import("./pages/ReturnShipments")).ReturnInvitesPage}));
const ReturnDeclaration = lazy(async () => ({default:(await import("./pages/ReturnDeclaration")).ReturnDeclaration}));
const ReturnsPage = lazy(async () => ({ default: (await import("./pages/ReturnsPage")).ReturnsPage }));
const CatalogSeparation = lazy(async () => ({ default: (await import("./pages/CatalogSeparation")).CatalogSeparation }));
const CatalogCustomersPage = lazy(async () => ({ default: (await import("./pages/CatalogCustomersPage")).CatalogCustomersPage }));
const CustomersPage = lazy(async () => ({ default: (await import("./pages/CustomersPage")).CustomersPage }));
const CustomerFinancialPage = lazy(async () => ({
  default: (await import("./pages/CustomerFinancialPage")).CustomerFinancialPage,
}));
const CustomerFinancialDetailPage = lazy(async () => ({
  default: (await import("./pages/CustomerFinancialDetailPage")).CustomerFinancialDetailPage,
}));
const AmbassadorsPage = lazy(async () => ({ default: (await import("./pages/AmbassadorsPage")).AmbassadorsPage }));
const InventoryPage = lazy(async () => ({ default: (await import("./pages/InventoryPage")).InventoryPage }));
const InventoryModelAnalysisPage = lazy(async () => ({
  default: (await import("./pages/InventoryModelAnalysisPage")).InventoryModelAnalysisPage,
}));
const PriceComparisonPage = lazy(async () => ({ default: (await import("./pages/PriceComparisonPage")).PriceComparisonPage }));
const CustomerDetailPage = lazy(async () => ({
  default: (await import("./pages/CustomerDetailPage")).CustomerDetailPage,
}));
const CustomerPurchasesPage = lazy(async () => ({
  default: (await import("./pages/CustomerPurchasesPage")).CustomerPurchasesPage,
}));
const CustomerAnalyticsPage = lazy(async () => ({
  default: (await import("./pages/CustomerAnalyticsPage")).CustomerAnalyticsPage,
}));
const AutomationsPage = lazy(async () => ({ default: (await import("./pages/AutomationsPage")).AutomationsPage }));
const SegmentsPage = lazy(async () => ({ default: (await import("./pages/SegmentsPage")).SegmentsPage }));
const AgendaPage = lazy(async () => ({ default: (await import("./pages/AgendaPage")).AgendaPage }));
const NewCustomersPage = lazy(async () => ({ default: (await import("./pages/NewCustomersPage")).NewCustomersPage }));
const CustomerGrowthPage = lazy(async () => ({ default: (await import("./pages/CustomerGrowthPage")).CustomerGrowthPage }));
const ReactivationPage = lazy(async () => ({ default: (await import("./pages/ReactivationPage")).ReactivationPage }));
const IdeaBoardPage = lazy(async () => ({ default: (await import("./pages/IdeaBoardPage")).IdeaBoardPage }));
const MessagesPage = lazy(async () => ({ default: (await import("./pages/MessagesPage")).MessagesPage }));
const WhatsappActivityPage = lazy(async () => ({ default: (await import("./pages/WhatsappActivityPage")).WhatsappActivityPage }));
const MovementsPage = lazy(async () => ({ default: (await import("./pages/MovementsPage")).MovementsPage }));
const LabelsPage = lazy(async () => ({ default: (await import("./pages/LabelsPage")).LabelsPage }));
const ProspectingPage = lazy(async () => ({ default: (await import("./pages/ProspectingPage")).ProspectingPage }));
const DisparadorPage = lazy(async () => ({ default: (await import("./pages/DisparadorPage")).DisparadorPage }));
const TemplatesPage = lazy(async () => ({ default: (await import("./pages/TemplatesPage")).TemplatesPage }));
const OffboardingPage = lazy(async () => ({ default: (await import("./pages/OffboardingPage")).OffboardingPage }));
const LifecyclePage = lazy(async () => ({ default: (await import("./pages/LifecyclePage")).LifecyclePage }));
const MetasPage = lazy(async () => ({ default: (await import("./pages/MetasPage")).MetasPage }));
const PipelinePage = lazy(async () => ({ default: (await import("./pages/PipelinePage")).PipelinePage }));
const WhatsappConfigPage = lazy(async () => ({ default: (await import("./pages/WhatsappConfigPage")).WhatsappConfigPage }));
const EventsPage = lazy(async () => ({ default: (await import("./pages/EventsPage")).EventsPage }));
const ProductComplaintsPage = lazy(async () => ({ default: (await import("./pages/ProductComplaintsPage")).ProductComplaintsPage }));
const LoginPage = lazy(async () => ({ default: (await import("./pages/LoginPage")).LoginPage }));
const AccessDeniedPage = lazy(async () => ({ default: (await import("./pages/AccessDeniedPage")).AccessDeniedPage }));
const AdminUsersPage = lazy(async () => ({ default: (await import("./pages/AdminUsersPage")).AdminUsersPage }));
const NovidadesPage = lazy(async () => ({ default: (await import("./pages/NovidadesPage")).NovidadesPage }));
const StrategiesPage = lazy(async () => ({ default: (await import("./pages/StrategiesPage")).StrategiesPage }));

function RouteLoadingFallback() {
  const { tx } = useUiLanguage();

  return <div className="page-loading fullscreen">{tx("Carregando tela...", "正在加载页面...")}</div>;
}

function PermissionElement({ permission, children }: { permission: string; children: React.ReactNode }) {
  const { user } = useAuth();
  const { canAccess } = usePermissions();
  const isTaskRole = permission === "tasks.view" && user?.appRole === "tarefas";
  if (!canAccess(permission) && !isTaskRole) {
    return <Navigate to="/acesso-negado" replace />;
  }
  return <>{children}</>;
}

const landingRoutes = [
  { path: "/", permission: "dashboard.view" },
  { path: "/relatorio-executivo", permission: "reports.executive.view" },
  { path: "/tarefas", permission: "tasks.view" },
  { path: "/trocas", permission: "returns.view" },
  { path: "/links-de-troca", permission: "returns.invite" },
  { path: "/pipeline", permission: "commercial.pipeline.view" },
  { path: "/atendentes", permission: "reports.attendants.view" },
  { path: "/clientes", permission: "commercial.customers.view" },
  { path: "/metas", permission: "finance.goals.view" },
  { path: "/mensagens", permission: "messages.inbox.view" },
] as const;

export function defaultAccessiblePath(canAccess: (permission: string) => boolean) {
  // Dashboard is the preferred landing page, but task-focused users should
  // land on the task board instead of being sent to the access-denied screen.
  if (canAccess("dashboard.view")) return "/";
  if (canAccess("tasks.view")) return "/tarefas";

  return landingRoutes.find(route => route.path !== "/" && route.path !== "/tarefas" && canAccess(route.permission))?.path ?? "/acesso-negado";
}

function DefaultLandingRoute() {
  const { user } = useAuth();
  const { canAccess } = usePermissions();
  const defaultPath = defaultAccessiblePath(canAccess);

  if (user?.appRole === "tarefas") {
    return <Navigate to="/tarefas" replace />;
  }

  // The dashboard already lives at "/". Redirecting there from this same
  // route leaves the outlet empty because React Router never mounts the page.
  if (defaultPath === "/") {
    return <DashboardPage />;
  }

  return <Navigate to={defaultPath} replace />;
}

function ExecutiveSalesRoute() {
  const { user } = useAuth();
  const { canAccess } = usePermissions();
  const canOpenTasks = user?.appRole === "tarefas" || canAccess("tasks.view");

  if (canAccess("reports.executive.view")) {
    return <ExecutiveSalesDashboardPage />;
  }

  // This report is often left open on shared TVs. When a task-only user
  // restores that URL, send them to their actual workspace instead.
  if (canOpenTasks) {
    return <Navigate to="/tarefas" replace />;
  }

  return <Navigate to="/acesso-negado" replace />;
}

export default function App() {
  const { tx } = useUiLanguage();
  const { pathname,hash } = useLocation();

  useLayoutEffect(() => {
    applyAppZoom(pathname);
    const handleResize = () => applyAppZoom(pathname);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [pathname]);

  return (
    <Suspense fallback={<div className="page-loading fullscreen">{tx("Carregando tela...", "正在加载页面...")}</div>}>
      <Routes>
        <Route path="/declarar-troca" element={<ReturnDeclaration key={hash}/>}/>
        <Route path="/login" element={<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>} />
        <Route element={<ProtectedRoute />}>
          <Route path="/relatorio-executivo" element={<ExecutiveSalesRoute />} />
          <Route path="/tarefas/tela" element={<PermissionElement permission="tasks.view"><TarefasPage /></PermissionElement>} />
          <Route element={<AppShell />}>
            <Route path="/acesso-negado" element={<AccessDeniedPage />} />
            <Route path="/tarefas" element={<PermissionElement permission="tasks.view"><TarefasPage /></PermissionElement>} />
            <Route path="/links-de-troca" element={<PermissionElement permission="returns.invite"><ReturnInvitesPage/></PermissionElement>}/>
            <Route path="/trocas" element={<PermissionElement permission="returns.view"><ReturnsPage /></PermissionElement>} />
            <Route path="/" element={<DefaultLandingRoute />} />
            <Route path="/central-decisao" element={<PermissionElement permission="reports.executive.view"><DecisionCenterPage /></PermissionElement>} />
            <Route path="/pipeline" element={<PermissionElement permission="commercial.pipeline.view"><PipelinePage /></PermissionElement>} />
            <Route path="/atendentes" element={<PermissionElement permission="reports.attendants.view"><AttendantsPage /></PermissionElement>} />
            <Route path="/kanban-separacao" element={<PermissionElement permission="commercial.customers.view"><CatalogSeparation /></PermissionElement>} />
            <Route path="/clientes/orcamento-facil" element={<PermissionElement permission="commercial.customers.view"><CatalogCustomersPage /></PermissionElement>} />
            <Route path="/clientes" element={<PermissionElement permission="commercial.customers.view"><CustomersPage /></PermissionElement>} />
            <Route path="/clientes/crescimento" element={<PermissionElement permission="commercial.customers.view"><CustomerGrowthPage /></PermissionElement>} />
            <Route path="/clientes/financeiro" element={<PermissionElement permission="finance.customers.view"><CustomerFinancialPage /></PermissionElement>} />
            <Route path="/clientes/financeiro/:id" element={<PermissionElement permission="finance.customers.view"><CustomerFinancialDetailPage /></PermissionElement>} />
            <Route path="/estoque" element={<PermissionElement permission="reports.inventory.view"><InventoryPage /></PermissionElement>} />
            <Route path="/estoque/modelos/:modelKey" element={<PermissionElement permission="reports.inventory.view"><InventoryModelAnalysisPage /></PermissionElement>} />
            <Route path="/comparacao-precos" element={<PermissionElement permission="reports.inventory.view"><PriceComparisonPage /></PermissionElement>} />
            <Route path="/embaixadores" element={<PermissionElement permission="commercial.ambassadors.view"><AmbassadorsPage /></PermissionElement>} />
            <Route path="/clientes/:id" element={<PermissionElement permission="commercial.customers.view"><CustomerDetailPage /></PermissionElement>} />
            <Route path="/clientes/:id/compras" element={<PermissionElement permission="commercial.customers.view"><CustomerPurchasesPage /></PermissionElement>} />
            <Route path="/clientes/:id/analises" element={<PermissionElement permission="commercial.customers.view"><CustomerAnalyticsPage /></PermissionElement>} />
            <Route path="/automacoes" element={<PermissionElement permission="automations.view"><AutomationsPage /></PermissionElement>} />
            <Route path="/segmentos" element={<PermissionElement permission="reports.segments.view"><SegmentsPage /></PermissionElement>} />
            <Route path="/agenda" element={<PermissionElement permission="commercial.agenda.view"><AgendaPage /></PermissionElement>} />
            <Route path="/clientes-novos" element={<PermissionElement permission="commercial.new_customers.view"><NewCustomersPage /></PermissionElement>} />
            <Route path="/reativacao" element={<PermissionElement permission="commercial.reactivation.view"><ReactivationPage /></PermissionElement>} />
            <Route path="/ideias-votacao" element={<PermissionElement permission="commercial.ideas.view"><IdeaBoardPage /></PermissionElement>} />
            <Route path="/mensagens" element={<PermissionElement permission="messages.inbox.view"><MessagesPage /></PermissionElement>} />
            <Route path="/atividade-whatsapp" element={<PermissionElement permission="reports.whatsapp.view"><WhatsappActivityPage /></PermissionElement>} />
            <Route path="/movimentacao" element={<PermissionElement permission="reports.movement.view"><MovementsPage /></PermissionElement>} />
            <Route path="/disparador" element={<PermissionElement permission="messages.broadcast.view"><DisparadorPage /></PermissionElement>} />
            <Route path="/templates" element={<PermissionElement permission="messages.templates.view"><TemplatesPage /></PermissionElement>} />
            <Route path="/saida-base" element={<PermissionElement permission="messages.offboarding.view"><OffboardingPage /></PermissionElement>} />
            <Route path="/automacao-carteira" element={<PermissionElement permission="messages.lifecycle.view"><LifecyclePage /></PermissionElement>} />
            <Route path="/rotulos" element={<PermissionElement permission="commercial.labels.view"><LabelsPage /></PermissionElement>} />
            <Route path="/prospeccao" element={<PermissionElement permission="commercial.prospecting.view"><ProspectingPage /></PermissionElement>} />
            <Route path="/metas" element={<PermissionElement permission="finance.goals.view"><MetasPage /></PermissionElement>} />
            <Route path="/eventos" element={<PermissionElement permission="messages.events.view"><EventsPage /></PermissionElement>} />
            <Route path="/reclamacoes-produto" element={<PermissionElement permission="messages.complaints.view"><ProductComplaintsPage /></PermissionElement>} />
            <Route path="/usuarios" element={<PermissionElement permission="integrations.whatsapp.view"><WhatsappConfigPage /></PermissionElement>} />
            <Route path="/admin/usuarios" element={<PermissionElement permission="admin.users.manage"><AdminUsersPage /></PermissionElement>} />
            <Route path="/config/whatsapp" element={<PermissionElement permission="integrations.whatsapp.view"><WhatsappConfigPage /></PermissionElement>} />
            <Route path="/novidades" element={<PermissionElement permission="changelog.view"><NovidadesPage /></PermissionElement>} />
            <Route path="/estrategias" element={<PermissionElement permission="reports.strategies.view"><StrategiesPage /></PermissionElement>} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Suspense>
  );
}
