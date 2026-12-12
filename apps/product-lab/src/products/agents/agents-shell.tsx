import { Bot } from "@/shared/icons";

import { AppShell } from "@/shared/shell/app-shell";
import { OrgMenu } from "@/shared/shell/org-menu";
import { agentsProduct } from "@/shared/products";

export function AgentsShell() {
  return (
    <AppShell
      product={agentsProduct}
      brand={
        <OrgMenu
          product={agentsProduct}
          mark={
            <span className="lab-product-mark lab-product-mark-agents">
              <Bot className="size-4" />
            </span>
          }
        />
      }
    />
  );
}
