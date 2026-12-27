import type { DashboardProduct } from "@/app";

declare const __KASITEK_DEMO_LAB__: boolean | undefined;

const demoLabBuild =
  typeof __KASITEK_DEMO_LAB__ !== "undefined" && __KASITEK_DEMO_LAB__ === true;

export function isDemoLabMode(product: DashboardProduct): boolean {
  return product === "demo" && demoLabBuild;
}
