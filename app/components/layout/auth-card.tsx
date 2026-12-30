// 认证页共用外壳（登录/注册）。
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

export interface AuthCardProps {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthCard({ title, description, children, footer }: AuthCardProps) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-6">
      <div className="w-full max-w-md">
        <div className="mb-5 flex items-center justify-center">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
            <span className="text-base font-semibold tracking-tight">TokiAPI</span>
          </Link>
        </div>
        <Card className="overflow-hidden">
          <CardHeader className="border-b border-border/60 px-5 py-3.5">
            <h1 className="text-sm font-semibold leading-snug tracking-tight">{title}</h1>
            {description ? <CardDescription>{description}</CardDescription> : null}
          </CardHeader>
          <CardContent className="p-5">{children}</CardContent>
        </Card>
        {footer ? (
          <div className="mt-3 text-center text-sm text-muted-foreground">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}
