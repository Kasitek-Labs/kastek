import { Link, useLocation } from "react-router";

import { cn } from "@kasitek-labs/ui/utils";

const items = [
  { label: "Posts", href: "/growth/content" },
  { label: "Calendar", href: "/growth/content/calendar" },
  { label: "Media", href: "/growth/content/media" },
  { label: "History", href: "/growth/content/history" },
  { label: "Templates", href: "/growth/content/templates" },
];

export function ContentNav() {
  const { pathname } = useLocation();
  return (
    <nav className="lab-content-nav" aria-label="Content views">
      {items.map((item) => {
        const active =
          item.href === "/growth/content"
            ? pathname === "/growth/content"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            to={item.href}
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
