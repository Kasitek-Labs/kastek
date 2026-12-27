"use client";

/**
 * Shared product-mark adapter. Re-exports the canonical brand primitives from
 * `@kasitek/design/brand` so products never import the design package directly.
 */
export {
  ProductMark,
  productBrands,
  productMarkSvg,
} from "@kasitek/design/brand";
export type {
  ExportSurface,
  MarkSurface,
  Product,
  ProductBrand,
} from "@kasitek/design/brand";
