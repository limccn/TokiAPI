// Public top navigation bar (/ and /docs) — aligned with h-11 workbench chrome.
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { Link, NavLink } from "react-router";
import { buttonVariants } from "@/components/ui/button";
import { GithubMark } from "@/components/ui/github-mark";
import { GITHUB_URL } from "@/lib/site-links";
import { cn } from "@/lib/utils";
import type { MarketingChromeProps } from "./types";

function headerNavLinkClass({ isActive }: { isActive: boolean }): string {
  return cn(
    "rounded-md px-2 py-1 text-sm font-medium transition-colors",
    isActive ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
  );
}

export function SiteHeader({ sessionReady, signedIn }: MarketingChromeProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-11 w-full max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <Link to="/" className="mr-1 flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="text-sm font-semibold tracking-tight">TokiAPI</span>
          </Link>
          <NavLink to="/docs" className={headerNavLinkClass}>
            Docs
          </NavLink>
          <NavLink to="/tokimeki" className={headerNavLinkClass}>
            Tokimeki
          </NavLink>
        </div>

        <nav aria-label="Site" className="flex items-center gap-1.5">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="TokiAPI on GitHub (opens in a new tab)"
            title="GitHub"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <GithubMark className="size-3.5" />
            <span className="hidden sm:inline">GitHub</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>

          {sessionReady ? (
            signedIn ? (
              <Link to="/dashboard" className={buttonVariants({ size: "sm" })}>
                Dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  Sign in
                </Link>
                <Link to="/register" className={buttonVariants({ size: "sm" })}>
                  Register
                </Link>
              </>
            )
          ) : (
            <span aria-hidden="true" className="invisible flex items-center gap-1.5">
              <span className={buttonVariants({ variant: "ghost", size: "sm" })}>Sign in</span>
              <span className={buttonVariants({ size: "sm" })}>Register</span>
            </span>
          )}
        </nav>
      </div>
    </header>
  );
}
