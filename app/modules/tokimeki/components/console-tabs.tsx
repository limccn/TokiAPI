// Secondary navigation for the merged Tokimeki console.
import { NavLink } from "react-router";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/meki", label: "Overview", end: true },
  { to: "/meki/sessions", label: "Sessions", end: false },
  { to: "/meki/tokens", label: "Tokens", end: false },
] as const;

export function ConsoleTabs() {
  return (
    <nav aria-label="Tokimeki console" className="mb-5 flex gap-1 border-b">
      {TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            cn(
              "-mb-px border-b-2 px-3 py-2 text-sm transition-colors",
              isActive
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
