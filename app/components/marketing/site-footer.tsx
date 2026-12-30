// Public footer (/ and /docs).
import { ShieldCheck } from "lucide-react";
import { Link } from "react-router";
import { GITHUB_URL } from "@/lib/site-links";
import type { MarketingChromeProps } from "./types";

export function SiteFooter({ signedIn }: MarketingChromeProps) {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between md:px-6">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
          <span className="font-medium text-foreground">TokiAPI</span>
          <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-xs">
            MIT
          </span>
        </div>
        <nav aria-label="Footer" className="flex items-center gap-4 text-xs">
          <Link to="/docs" className="text-muted-foreground transition-colors hover:text-foreground">
            Docs
          </Link>
          <Link
            to="/tokimeki"
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            Tokimeki
          </Link>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            GitHub
          </a>
          {signedIn ? (
            <Link
              to="/dashboard"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              Dashboard
            </Link>
          ) : (
            <Link
              to="/login"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </footer>
  );
}
