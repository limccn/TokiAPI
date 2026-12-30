// 应用主布局（M6 6.2）：受保护路由 + 侧边导航（member/admin 视角菜单隔离）。
// 认证守卫：isMounted → isPending → 未登录重定向 /login；停用账号提示登出。
import { useState, type ReactNode } from "react";
import {
  BarChart3,
  KeyRound,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Server,
  Settings,
  ShieldCheck,
  Tag,
  Terminal,
  Users,
  Wallet,
} from "lucide-react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router";
import { useSession } from "@/hooks/use-session";
import { useApiConfig } from "@/hooks/use-api-config";
import { useProfile } from "@/modules/profile/hooks/use-profile";
import { authClient } from "@/lib/auth-client";
import { needsPhoneBinding } from "@/lib/phone-gate";
import { queryClient } from "@/lib/query-client";
import { GITHUB_URL } from "@/lib/site-links";
import { cn } from "@/lib/utils";
import { PageLoading } from "@/components/ui/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { GithubMark } from "@/components/ui/github-mark";
import { WelcomeDialog } from "@/components/onboarding/welcome-dialog";
import { UserButton } from "./user-button";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  adminOnly?: boolean;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: <LayoutDashboard />, end: true },
  { to: "/keys", label: "API Keys", icon: <KeyRound /> },
  { to: "/billing", label: "Billing", icon: <Wallet /> },
  { to: "/usage", label: "Usage", icon: <BarChart3 /> },
  { to: "/providers", label: "Providers", icon: <Server />, adminOnly: true },
  // Models 对 member 也可见（批次 P，D18）：member 只读价格表 —— 他们得知道自己按什么价计费
  { to: "/models", label: "Models", icon: <Tag /> },
  // Tokimeki 合并控制台（11-27-tokimeki-meki-share-ui）：入口是 /meki，概览与 sessions/tokens 二级页均在其下。
  { to: "/meki", label: "Tokimeki", icon: <Terminal /> },
  { to: "/users", label: "Users", icon: <Users />, adminOnly: true },
  { to: "/settings", label: "Settings", icon: <Settings />, adminOnly: true },
];

export function AppLayout() {
  const { isMounted, isPending, user } = useSession();
  const location = useLocation();
  const config = useApiConfig();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // 手机号硬门禁的前端拦截（11-06-sms-alicloud-auth，PRD R19 / AC30）。
  // 判据只取 GET /api/me/profile（不受门禁影响、allowlist 内）—— 不从 session 推导：
  // SessionUser 不含 phoneNumberVerified，硬塞一个前端类型字段会造成「两处各有一个答案」。
  // 开关关闭时该查询不发起，门禁整体不存在（AC38）。
  const smsAuthEnabled = config.data?.smsAuthEnabled === true;
  const profileQuery = useProfile({ enabled: user !== null && smsAuthEnabled });

  if (!isMounted || isPending) {
    return (
      <div className="min-h-screen">
        <PageLoading />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (user.status === "disabled") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
        <h1 className="text-lg font-semibold">Account disabled</h1>
        <p className="text-sm text-muted-foreground">
          Your account has been disabled by an administrator. Please contact support.
        </p>
        <Button
          variant="outline"
          onClick={async () => {
            await authClient.signOut();
            queryClient.clear();
          }}
        >
          Sign out
        </Button>
      </div>
    );
  }

  // 未验手机 → 独立绑定页（不套管理台布局）。查询在途时先等，避免先渲染出
  // 一堆注定 403 的页面；查询失败则放行 —— 服务端门禁仍是最终防线。
  // 判据走 app/lib/phone-gate.ts 的 needsPhoneBinding（11-08 R8）：ADMIN_EMAILS 后门账号
  // 由服务端在 profile.phoneGateBypassed 里告知，前端不解析名单。
  if (smsAuthEnabled) {
    if (
      profileQuery.data !== undefined &&
      needsPhoneBinding(profileQuery.data.profile)
    ) {
      return <Navigate to="/bind-phone" replace />;
    }
    if (profileQuery.isPending) {
      return (
        <div className="min-h-screen">
          <PageLoading />
        </div>
      );
    }
  }

  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === "admin");

  return (
    <div className="min-h-screen bg-background">
      <div className="flex">
        {/* Workbench-style sidebar rail: <lg icon rail (w-14), lg+ collapsible (w-56 / w-14) */}
        <aside
          className={cn(
            "sticky top-0 flex h-screen shrink-0 flex-col border-r border-border bg-[hsl(222_28%_6%)] transition-[width] duration-150",
            sidebarCollapsed ? "w-14" : "w-14 lg:w-56",
          )}
        >
          <div
            className={cn(
              "flex h-11 items-center border-b border-border px-2",
              sidebarCollapsed ? "justify-center" : "justify-center lg:justify-between lg:px-3",
            )}
          >
            <LinkBrand compact={sidebarCollapsed} />
            <div
              className={cn(
                "hidden items-center gap-0.5 lg:flex",
                sidebarCollapsed && "lg:hidden",
              )}
            >
              <a
                className={cn(
                  buttonVariants({ variant: "ghost", size: "icon" }),
                  "size-7 text-muted-foreground hover:text-foreground",
                )}
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="TokiAPI on GitHub (opens in a new tab)"
                title="GitHub"
              >
                <GithubMark className="size-3.5" />
              </a>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <PanelLeftClose className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Main navigation">
            {sidebarCollapsed ? (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="mb-1 hidden size-9 w-full items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex"
              >
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              </button>
            ) : null}
            {visibleItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  cn(
                    "flex items-center justify-center gap-2.5 rounded-md px-0 py-1.5 text-sm font-medium transition-colors",
                    !sidebarCollapsed && "lg:justify-start lg:px-2.5",
                    isActive
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )
                }
              >
                <span className="shrink-0 [&_svg]:size-4">{item.icon}</span>
                <span className={cn("hidden truncate", !sidebarCollapsed && "lg:inline")}>
                  {item.label}
                </span>
              </NavLink>
            ))}
          </nav>

          <div className="border-t border-border p-2">
            <div className={cn("flex justify-center", !sidebarCollapsed && "lg:hidden")}>
              <UserButton compact />
            </div>
            <div className={cn("hidden", !sidebarCollapsed && "lg:block")}>
              <UserButton />
            </div>
          </div>
        </aside>

        {/* Main workspace */}
        <main className="min-w-0 flex-1">
          <WelcomeDialog />
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function LinkBrand({ compact = false }: { compact?: boolean }) {
  return (
    <NavLink to="/dashboard" className="flex items-center gap-2" title="TokiAPI">
      <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span
        className={cn(
          "text-sm font-semibold tracking-tight",
          compact ? "hidden" : "hidden lg:inline",
        )}
      >
        TokiAPI
      </span>
    </NavLink>
  );
}
