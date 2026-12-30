// 404 — Unmatched route (routes.ts path="*").
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { buttonVariants } from "@/components/ui/button";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm overflow-hidden rounded-lg border border-border bg-card text-center">
        <div className="border-b border-border/60 px-6 py-5">
          <div className="mx-auto mb-3 flex size-9 items-center justify-center rounded-md border border-border bg-background text-primary">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </div>
          <p className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            404
          </p>
          <h1 className="mt-1 text-sm font-medium text-muted-foreground">Page not found</h1>
        </div>
        <div className="flex items-center justify-center gap-2 bg-muted/20 px-6 py-3.5">
          <Link to="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Home
          </Link>
          <Link to="/dashboard" className={buttonVariants({ size: "sm" })}>
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
