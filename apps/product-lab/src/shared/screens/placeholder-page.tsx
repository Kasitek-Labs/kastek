import { ArrowRight, Grid3X3, Sparkles } from "@/shared/icons";
import { Link, useLocation } from "react-router";

import { LabPage } from "@/shared/components/lab-page";
import { Button } from "@kasitek-labs/ui/button";

import { getSectionLabel, type ProductConfig } from "@/shared/products";

export function PlaceholderPage({ product }: { product: ProductConfig }) {
  const { pathname } = useLocation();
  const title = getSectionLabel(product, pathname);

  return (
    <LabPage title={title}>
      <div className="lab-section lab-empty-state">
        <Sparkles className="size-8 text-muted-foreground" />
        <h2>This screen is next</h2>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {pathname !== product.homeHref ? (
            <Button asChild>
              <Link to={product.homeHref}>
                Go to {product.homeLabel}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          ) : null}
          <Button variant="outline" asChild>
            <Link to={product.catalogHref}>
              <Grid3X3 className="size-4" />
              Open catalog
            </Link>
          </Button>
        </div>
      </div>
    </LabPage>
  );
}
