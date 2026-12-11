// 应用主布局（M6 6.2）：受保护路由 + 侧边导航（member/admin 视角菜单隔离）。
// 认证守卫：isMounted → isPending → 未登录重定向 /login；停用账号提示登出。
import type { ReactNode } from "react";
import {
  BarChart3,
  KeyRound,
  LayoutDashboard,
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
    <div className="min-h-screen">
      <div className="flex">
        {/* 侧边栏（全宽度可见：<lg 为 w-16 图标栏，lg 起全宽；图标 title 提示） */}
        <aside className="sticky top-0 flex h-screen w-16 shrink-0 flex-col border-r lg:w-60">
          <div className="flex h-14 items-center justify-center border-b px-0 lg:justify-start lg:px-5">
            <LinkBrand compact />
            {/* GitHub 入口只在 lg+ 全宽侧栏显示；<lg 的 64px 图标栏放不下，也不占位。 */}
            <a
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "ml-auto hidden lg:inline-flex",
              )}
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="TokiAPI on GitHub (opens in a new tab)"
              title="TokiAPI on GitHub"
            >
              <GithubMark />
            </a>
          </div>
          <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Main navigation">
            {visibleItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  cn(
                    "flex items-center justify-center gap-3 rounded-md px-0 py-2 text-sm font-medium transition-colors lg:justify-start lg:px-3",
                    isActive
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )
                }
              >
                <span className="[&_svg]:size-4">{item.icon}</span>
                <span className="hidden lg:inline">{item.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="border-t p-3">
            <div className="flex justify-center lg:hidden">
              <UserButton compact />
            </div>
            <div className="hidden lg:block">
              <UserButton />
            </div>
          </div>
        </aside>

        {/* 主内容 */}
        <main className="min-w-0 flex-1">
          {/* 首登赠金引导弹窗（09-16-first-login-welcome）：挂在已认证分支内，
              未登录/停用账号已在上方 return，不会挂载（避免无谓的 401 查询）。
              组件自身处理 isPending/isError/无赠金 → 不渲染，不阻塞页面。 */}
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
      <ShieldCheck className="size-5 shrink-0 text-primary" aria-hidden="true" />
      <span
        className={cn(
          "text-sm font-semibold tracking-tight",
          compact ? "hidden lg:inline" : "inline",
        )}
      >
        TokiAPI
      </span>
    </NavLink>
  );
}
