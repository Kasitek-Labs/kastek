import { Link, useLocation } from "react-router";

import { cn } from "@kasitek-labs/ui/utils";

const items = [
  { label: "Posts", href: "/content" },
  { label: "Calendar", href: "/content/calendar" },
  { label: "Media", href: "/content/media" },
  { label: "History", href: "/content/history" },
  { label: "Templates", href: "/content/templates" },
];

export function ContentNav() {
  const { pathname } = useLocation();
  return (
    <nav className="lab-content-nav" aria-label="Content views">
      {items.map((item) => {
        const active =
          item.href === "/content"
            ? pathname === "/content"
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
