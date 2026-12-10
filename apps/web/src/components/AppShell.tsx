import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useState, useEffect } from "react";
import {
  BarChart3,
  Boxes,
  ChevronDown,
  ClipboardList,
  Crosshair,
  Gauge,
  Kanban,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  MessageSquareText,
  MonitorUp,
  Activity,
  RadioTower,
  Search,
  SearchCheck,
  Star,
  Tags,
  TrendingUp,
  ShieldAlert,
  Trophy,
  UserCog,
  UserPlus,
  Users,
  Hexagon,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { usePermissions } from "../hooks/usePermissions";
import { useUiLanguage } from "../i18n";
import { permissionForPath } from "../lib/navigationPermissions";

/* ── link structure for external tests ── */
export const appShellLinks = [
  { to: "/", icon: LayoutDashboard, labelPt: "Dashboard" },
  { to: "/central-decisao", icon: Gauge, labelPt: "Central de Decisão" },
  { to: "/relatorio-executivo", icon: MonitorUp, labelPt: "Relatório Executivo" },
  { to: "/tarefas", icon: ClipboardList, labelPt: "Tarefas" },
  { to: "/trocas", icon: Boxes, labelPt: "Trocas" },
  { to: "/links-de-troca", icon: Boxes, labelPt: "Links de troca" },
  { to: "/kanban-separacao", icon: Kanban, labelPt: "Kanban de separação" },
  // Pipeline escondido do menu a pedido (rota /pipeline continua existindo)
  // { to: "/pipeline", icon: Kanban, labelPt: "Pipeline" },
  { to: "/metas", icon: Trophy, labelPt: "Metas" },
  { to: "/atendentes", icon: TrendingUp, labelPt: "Atendentes" },
  { to: "/clientes", icon: Users, labelPt: "Clientes" },
  { to: "/clientes/financeiro", icon: Users, labelPt: "Crédito e dívidas" },
  { to: "/estoque", icon: Boxes, labelPt: "Estoque" },
  { to: "/comparacao-precos", icon: Search, labelPt: "Comparação de Preço" },
  { to: "/embaixadores", icon: Star, labelPt: "Embaixadores" },
  { to: "/automacoes", icon: Hexagon, labelPt: "Automacoes", adminOnly: true },
  { to: "/segmentos", icon: BarChart3, labelPt: "Segmentos" },
  { to: "/agenda", icon: ClipboardList, labelPt: "Agenda" },
  { to: "/clientes-novos", icon: UserPlus, labelPt: "Clientes novos" },
  { to: "/reativacao", icon: Trophy, labelPt: "Reativacao" },
  { to: "/ideias-votacao", icon: Lightbulb, labelPt: "Ideias/Votacao" },
  { to: "/mensagens", icon: MessageSquareText, labelPt: "Mensagens" },
  { to: "/atividade-whatsapp", icon: Activity, labelPt: "Atividade WhatsApp" },
  { to: "/disparador", icon: RadioTower, labelPt: "Disparador" },
  { to: "/prospeccao", icon: SearchCheck, labelPt: "Prospeccao" },
  { to: "/rotulos", icon: Tags, labelPt: "Rotulos" },
  { to: "/novidades", icon: Sparkles, labelPt: "Changelog" },
  { to: "/estrategias", icon: Crosshair, labelPt: "Estratégias" },
  { to: "/usuarios", icon: UserCog, labelPt: "Usuarios WhatsApp" },
  { to: "/admin/usuarios", icon: ShieldAlert, labelPt: "Acessos", adminOnly: true },
];

/* ── Types ── */
interface SidebarItem {
  to: string;
  labelPt: string;
  icon?: React.ComponentType<{ size?: number }>;
  adminOnly?: boolean;
  external?: boolean;
}

interface SidebarGroup {
  labelPt: string;
  icon: React.ComponentType<{ size?: number }>;
  children: SidebarItem[];
  adminOnly?: boolean;
}

type SidebarEntry = SidebarItem | SidebarGroup;

function isGroup(entry: SidebarEntry): entry is SidebarGroup {
  return "children" in entry;
}

/* ── Sidebar menu structure ── */
const sidebarMenu: SidebarEntry[] = [
  { to: "/", icon: LayoutDashboard, labelPt: "Dashboard" },
  { to: "/central-decisao", icon: Gauge, labelPt: "Central de Decisão" },
  { to: "/relatorio-executivo", icon: MonitorUp, labelPt: "Relatório Executivo" },
  { to: "/tarefas", icon: ClipboardList, labelPt: "Tarefas" },
  { to: "/trocas", icon: Boxes, labelPt: "Trocas" },
  { to: "/links-de-troca", icon: Boxes, labelPt: "Links de troca" },
  { to: "/kanban-separacao", icon: Kanban, labelPt: "Kanban de separação" },
  // Pipeline escondido do menu a pedido (rota /pipeline continua existindo)
  // { to: "/pipeline", icon: Kanban, labelPt: "Pipeline" },
  { to: "/metas", icon: Trophy, labelPt: "Metas" },
  { to: "/atendentes", icon: TrendingUp, labelPt: "Atendentes" },
  {
    labelPt: "Clientes",
    icon: Users,
    children: [
      { to: "/clientes", labelPt: "Todos os Clientes" },
      { to: "/clientes/orcamento-facil", labelPt: "Orçamento Fácil" },
      { to: "/clientes/crescimento", labelPt: "Crescimento" },
      { to: "/clientes/financeiro", labelPt: "Crédito e dívidas" },
      { to: "/clientes-novos", labelPt: "Clientes Novos" },
      { to: "/reativacao", labelPt: "Reativação" },
      { to: "/embaixadores", labelPt: "Embaixadores" },
    ],
  },
  {
    labelPt: "Comunicação",
    icon: MessageSquareText,
    children: [
      { to: "/mensagens", labelPt: "Mensagens" },
      { to: "/eventos", labelPt: "Inteligencia / Eventos" },
      { to: "/reclamacoes-produto", labelPt: "Reclamações" },
      { to: "/templates", labelPt: "Templates" },
      { to: "/saida-base", labelPt: "Offboarding" },
      { to: "/automacao-carteira", labelPt: "Automação de Carteira" },
      { to: "/automacoes", labelPt: "Automacoes", adminOnly: true },
      { to: "/disparador", labelPt: "Disparador" },
    ],
  },
  {
    labelPt: "Relatórios",
    icon: BarChart3,
    children: [
      { to: "/atividade-whatsapp", labelPt: "Relatorios WhatsApp" },
      { to: "/movimentacao", labelPt: "Movimentação da Base" },
      { to: "/estoque", labelPt: "Estoque" },
      { to: "/comparacao-precos", labelPt: "Comparação de Preço" },
      { to: "/segmentos", labelPt: "Segmentos" },
      { to: "/rotulos", labelPt: "Rótulos" },
    ],
  },
  {
    labelPt: "Estratégias",
    icon: Crosshair,
    children: [
      { to: "/estrategias", labelPt: "Cruzamento de Dados" },
    ],
  },
  {
    labelPt: "Mais",
    icon: ClipboardList,
    children: [
      { to: "/agenda", labelPt: "Agenda" },
      { to: "/ideias-votacao", labelPt: "Ideias / Votação" },
      { to: "/prospeccao", labelPt: "Prospecção" },
      { to: "/novidades", labelPt: "Changelog" },
    ],
  },
  {
    labelPt: "Admin",
    icon: ShieldAlert,
    children: [
      { to: "/usuarios", labelPt: "Usuários WhatsApp" },
      { to: "/admin/usuarios", labelPt: "Acessos do CRM", adminOnly: true },
    ],
  },
];

/* ── Collapsible group component ── */
function SidebarGroupItem({
  group,
  tx,
  canAccess,
  collapsed,
}: {
  group: SidebarGroup;
  tx: (pt: string, fallback: string) => string;
  canAccess: (permissionKey: string) => boolean;
  collapsed: boolean;
}) {
  const location = useLocation();
  const visibleChildren = group.children.filter((child) => {
    const permission = permissionForPath(child.to);
    return !permission || canAccess(permission);
  });
  const childPaths = visibleChildren.map((c) => c.to);
  const isChildActive = childPaths.some(
    (p) => location.pathname === p || location.pathname.startsWith(p + "/")
  );
  const [open, setOpen] = useState(isChildActive);

  // Auto-open when a child route becomes active
  useEffect(() => {
    if (isChildActive && !open) setOpen(true);
  }, [isChildActive]);

  const Icon = group.icon;

  return (
    <li className="cw-group">
      <button
        type="button"
        className={`cw-group-toggle ${isChildActive ? "is-active" : ""}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={collapsed ? tx(group.labelPt, group.labelPt) : undefined}
      >
        <Icon size={16} />
        {!collapsed && <span className="cw-label">{tx(group.labelPt, group.labelPt)}</span>}
        {!collapsed && <ChevronDown size={14} className={`cw-chevron ${open ? "open" : ""}`} />}
      </button>
      {!collapsed && open && (
        <ul className="cw-group-children">
          {visibleChildren.map((child) => (
            <li key={child.to} className="cw-child-item">
              <NavLink
                to={child.to}
                end={child.to === "/" || child.to === "/clientes"}
                className={({ isActive }) =>
                  `cw-child-link ${isActive ? "active" : ""}`
                }
              >
                {tx(child.labelPt, child.labelPt)}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/* ── Main AppShell ── */
export function AppShell() {
  const { user, logout } = useAuth();
  const { canAccess } = usePermissions();
  const { language, setLanguage, tx } = useUiLanguage();
  const location = useLocation();
  const isLifecycleCockpit = location.pathname === "/automacao-carteira";
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return globalThis.window?.localStorage.getItem("xpcrm-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try {
      window.localStorage.setItem("xpcrm-sidebar-collapsed", String(next));
    } catch {
      // A preferência continua válida nesta página quando o navegador bloqueia o armazenamento.
    }
  };
  const userInitials = user?.name
    ?.split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <div className={`app-shell ${isLifecycleCockpit ? "is-lifecycle-cockpit" : ""} ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}>
      <aside className="cw-sidebar">
        {/* ── Header ── */}
        <section className="cw-header">
          <div className="cw-brand-row">
          <Link to={user?.appRole === "tarefas" ? "/tarefas" : "/"} className="cw-premium-brand">
            <img src="/xp-factory-logo.png" alt="XP CRM" className="cw-logo-image" />
          </Link>
          <button
            type="button"
            className="cw-sidebar-collapse-button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? tx("Expandir menu", "Expandir menu") : tx("Recolher menu", "Recolher menu")}
            title={sidebarCollapsed ? tx("Expandir menu", "Expandir menu") : tx("Recolher menu", "Recolher menu")}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
          </div>

          {!sidebarCollapsed && <div className="sidebar-language-card">
            <span className="sidebar-language-label">Idioma</span>
            <div
              className="language-switch"
              role="radiogroup"
              aria-label={tx("Selecionar idioma da interface", "Selecionar idioma da interface")}
            >
              <button
                type="button"
                className={`language-switch-button ${language === "pt-BR" ? "active" : ""}`}
                onClick={() => setLanguage("pt-BR")}
                aria-pressed={language === "pt-BR"}
                aria-label={tx("Exibir em portugues do Brasil", "Exibir em portugues do Brasil")}
              >
                PT
              </button>
              <button
                type="button"
                className={`language-switch-button ${language === "zh-CN" ? "active" : ""}`}
                onClick={() => setLanguage("zh-CN")}
                aria-pressed={language === "zh-CN"}
                aria-label={tx("Exibir em chines mandarim", "Exibir em chines mandarim")}
              >
                中文
              </button>
            </div>
          </div>}
        </section>

        {/* ── Navigation ── */}
        <nav className="cw-nav">
          <ul className="cw-menu">
            {sidebarMenu
              .filter((entry) => {
                if (isGroup(entry)) {
                  const visibleChildren = entry.children.filter((child) => {
                    const permission = permissionForPath(child.to);
                    return !permission || canAccess(permission);
                  });
                  return visibleChildren.length > 0;
                }
                const permission = permissionForPath(entry.to);
                return !permission || canAccess(permission);
              })
              .map((entry) => {
                if (isGroup(entry)) {
                  return (
            <SidebarGroupItem
              key={entry.labelPt}
              group={entry}
              tx={tx}
              canAccess={canAccess}
              collapsed={sidebarCollapsed}
            />
          );
        }
                const Icon = entry.icon!;
                if (entry.external) {
                  return (
                    <li key={entry.to} className="cw-item">
                      <a className="cw-link" href={entry.to}>
                        <Icon size={16} />
                        <span className="cw-label">
                          {tx(entry.labelPt, entry.labelPt)}
                        </span>
                      </a>
                    </li>
                  );
                }
                return (
                  <li key={entry.to} className="cw-item">
                    <NavLink
                      to={entry.to}
                      end={entry.to === "/"}
                      title={sidebarCollapsed ? tx(entry.labelPt, entry.labelPt) : undefined}
                      className={({ isActive }) =>
                        `cw-link ${isActive ? "active" : ""}`
                      }
                    >
                      <Icon size={16} />
                      {!sidebarCollapsed && <span className="cw-label">
                        {tx(entry.labelPt, entry.labelPt)}
                      </span>}
                    </NavLink>
                  </li>
                );
              })}
          </ul>
        </nav>

        {/* ── Footer / User ── */}
        <section className="cw-footer">
          <div className="cw-user-card" title={sidebarCollapsed ? user?.name : undefined}>
            <span className="cw-user-avatar">
              {user?.profileAvatarUrl ? <img src={user.profileAvatarUrl} alt="" /> : userInitials || "XP"}
            </span>
            {!sidebarCollapsed && <div className="cw-user-info">
              <strong>{user?.name || tx("Usuario interno", "Usuario interno")}</strong>
              <span>{user?.email || tx("Sem email", "Sem email")}</span>
            </div>}
            <button
              type="button"
              className="cw-logout-btn"
              onClick={logout}
              aria-label={tx("Encerrar sessao", "Encerrar sessao")}
              title={tx("Sair", "Sair")}
            >
              <LogOut size={14} />
            </button>
          </div>
        </section>
      </aside>

      <main className="main-content">
        <div className="main-scroll-content">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
