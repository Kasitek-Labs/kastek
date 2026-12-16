import { Link, useLocation } from "react-router";

import { cn } from "@kasitek-labs/ui/utils";

const items = [
  { value: "overview", label: "Quick start" },
  { value: "api-keys", label: "API keys" },
  { value: "api", label: "API" },
  { value: "cli", label: "CLI" },
  { value: "mcp", label: "MCP" },
  { value: "resources", label: "Resources" },
];

export function DevelopersNav() {
  const { pathname } = useLocation();
  return (
    <nav className="lab-content-nav" aria-label="Developer resources">
      {items.map((item) => {
        const href =
          item.value === "overview"
            ? "/growth/developers"
            : `/growth/developers/${item.value}`;
        const active =
          item.value === "overview"
            ? pathname === "/growth/developers"
            : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={item.value}
            to={href}
            aria-current={active ? "page" : undefined}
            className={cn(active && "is-active")}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
