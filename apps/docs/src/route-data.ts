import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { productForId } from './lib/products';

type SidebarEntry = {
  type?: string;
  label?: string;
  href?: string;
  entries?: SidebarEntry[];
  items?: SidebarEntry[];
};

function linkHrefs(entry: SidebarEntry): string[] {
  if (entry.type === 'link' && entry.href) return [entry.href];
  const children = entry.entries ?? entry.items ?? [];
  return children.flatMap(linkHrefs);
}

function flattenLinks(entries: SidebarEntry[]): Array<{ href: string; label?: string }> {
  const result: Array<{ href: string; label?: string }> = [];
  for (const entry of entries) {
    if (entry.type === 'link' && entry.href) {
      result.push({ href: entry.href, label: entry.label });
    } else {
      result.push(...flattenLinks(entry.entries ?? entry.items ?? []));
    }
  }
  return result;
}

function normalizePath(path: string): string {
  if (!path.startsWith('/')) return `/${path}`;
  return path.endsWith('/') ? path : `${path}/`;
}

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const product = productForId(route.id);

  route.head.push({
    tag: 'script',
    attrs: {},
    content: `document.documentElement.dataset.product = ${JSON.stringify(product.key)};`,
  });
  route.head.push({
    tag: 'meta',
    attrs: { name: 'product', content: product.name, 'data-pagefind-meta': 'product' },
  });

  if (product.key === 'hub') {
    route.hasSidebar = false;
    route.sidebar = [];
    route.pagination = { prev: undefined, next: undefined };
    return;
  }

  const prefix = product.href;
  const sidebar = route.sidebar.filter((entry) =>
    linkHrefs(entry as SidebarEntry).some((href) => href.startsWith(prefix)),
  );
  route.sidebar = sidebar;

  const links = flattenLinks(sidebar as SidebarEntry[]);
  const current = normalizePath(context.url.pathname);
  const index = links.findIndex((link) => normalizePath(link.href) === current);
  route.pagination = {
    prev: index > 0 ? (links[index - 1] as never) : undefined,
    next: index >= 0 && index < links.length - 1 ? (links[index + 1] as never) : undefined,
  };
});
