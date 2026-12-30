// Flush sub-header navigation for the Tokimeki console (/meki/*).
import { KeyRound, LayoutGrid, Link2 } from "lucide-react";
import { NavLink } from "react-router";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/meki", label: "Overview", icon: LayoutGrid, end: true },
  { to: "/meki/sessions", label: "Sessions", icon: Link2, end: false },
  { to: "/meki/tokens", label: "Tokens", icon: KeyRound, end: false },
] as const;

export function ConsoleTabs() {
  return (
    <div className="border-b border-border bg-card/40 px-4 md:px-6">
      <nav
        aria-label="Tokimeki console"
        className="mx-auto flex w-full max-w-6xl items-center gap-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                cn(
                  "-mb-px inline-flex items-center gap-1.5 border-b px-3 py-2.5 text-xs font-medium transition-colors",
                  isActive
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )
              }
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {tab.label}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
