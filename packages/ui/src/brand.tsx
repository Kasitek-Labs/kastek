"use client";

import * as React from "react";
import { SiWhatsapp, SiMessenger, SiInstagram, SiTelegram } from "react-icons/si";

const socialBrandIcons = {
  whatsapp: SiWhatsapp,
  messenger: SiMessenger,
  instagram: SiInstagram,
  telegram: SiTelegram,
};

export function SocialBrandIcon({
  brand, size = 24, ...props
}: React.SVGProps<SVGSVGElement> & {
  brand: keyof typeof socialBrandIcons;
  size?: number;
}) {
  const Logo = socialBrandIcons[brand];
  return <Logo size={size} aria-hidden="true" {...props} />;
}

import {
  ProductMark,
  productBrands,
  productMarkSvg,
} from "@kasitek/design/brand";
import type {
  ExportSurface,
  MarkSurface,
  Product,
  ProductBrand,
} from "@kasitek/design/brand";

import { cn } from "./utils.js";

/**
 * Shared product-brand adapters. Re-exports the canonical brand primitives from
 * `@kasitek/design/brand` and adds generic mark/lockup composition so products
 * never import the design package directly or keep local wordmark wrappers.
 */
export { ProductMark, productBrands, productMarkSvg };
export type { ExportSurface, MarkSurface, Product, ProductBrand };

export interface BrandMarkProps
  extends Omit<React.ComponentPropsWithoutRef<"span">, "children"> {
  product: Product;
  size?: number;
  surface?: MarkSurface;
  /** Hide the mark from assistive tech when adjacent text names the product. */
  decorative?: boolean;
}

/**
 * Shared product mark wrapper. Adds class/style hooks and decorative semantics
 * around the canonical `ProductMark` SVG while keeping the design geometry.
 */
export function BrandMark({
  product,
  size = 20,
  surface = "auto",
  decorative = false,
  className,
  style,
  "aria-hidden": ariaHidden,
  ...props
}: BrandMarkProps) {
  return (
    <span
      {...props}
      data-slot="brand-mark"
      data-product={product}
      className={cn("kt-brand-mark", className)}
      aria-hidden={decorative ? "true" : ariaHidden}
      style={{ display: "inline-flex", ...style }}
    >
      <ProductMark product={product} size={size} surface={surface} />
    </span>
  );
}

export interface BrandLockupProps
  extends Omit<React.ComponentPropsWithoutRef<"span">, "children"> {
  product: Product;
  /** Override the product wordmark; defaults to `productBrands` metadata. */
  name?: string;
  /** Optional secondary line shown after the wordmark, for example "by KasiTek". */
  byline?: string;
  size?: number;
  surface?: MarkSurface;
  markClassName?: string;
  nameClassName?: string;
  bylineClassName?: string;
  /** Hide the mark when the visible wordmark already names the product. */
  decorative?: boolean;
}

/**
 * Generic product mark + wordmark + optional byline lockup. Products pass their
 * own scoped class hooks for spacing/typography while the shared package owns
 * the canonical mark geometry and product-name metadata.
 */
export function BrandLockup({
  product,
  name,
  byline,
  size = 24,
  surface = "auto",
  markClassName,
  nameClassName,
  bylineClassName,
  decorative = true,
  className,
  ...props
}: BrandLockupProps) {
  const brand = productBrands.find((entry) => entry.id === product);
  const displayName = name ?? brand?.name ?? product;

  return (
    <span
      {...props}
      data-slot="brand-lockup"
      data-product={product}
      className={cn("kt-brand-lockup", className)}
    >
      <BrandMark
        product={product}
        size={size}
        surface={surface}
        decorative={decorative}
        className={cn("kt-brand-lockup-mark", markClassName)}
      />
      <span className={cn("kt-brand-lockup-name", nameClassName)}>
        {displayName}
      </span>
      {byline ? (
        <span className={cn("kt-brand-lockup-by", bylineClassName)}>
          {byline}
        </span>
      ) : null}
    </span>
  );
}
