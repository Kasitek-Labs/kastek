import type { Plan } from "./catalog";

export type Cadence = "monthly" | "annual";

export function planPriceMinor(plan: Plan, cadence: Cadence): number {
  return cadence === "annual" ? plan.annual : plan.monthly;
}

export function hasBillingCadence(plan: Plan): boolean {
  return plan.monthly > 0 || plan.annual > 0;
}

// Display amounts are whole rand unless the minor amount has cents.
export function formatZar(minor: number): string {
  const rounded = Math.round(minor);
  const negative = rounded < 0;
  const absolute = Math.abs(rounded);
  const whole = Math.floor(absolute / 100).toLocaleString("en-US");
  const cents = absolute % 100;
  return `${negative ? "-" : ""}R${whole}${
    cents === 0 ? "" : `.${String(cents).padStart(2, "0")}`
  }`;
}

// Invoice and receipt amounts always show two decimal places.
export function formatZarExact(minor: number): string {
  const rounded = Math.round(minor);
  const negative = rounded < 0;
  const absolute = Math.abs(rounded);
  const whole = Math.floor(absolute / 100).toLocaleString("en-US");
  const cents = String(absolute % 100).padStart(2, "0");
  return `${negative ? "-" : ""}R${whole}.${cents}`;
}

// Equivalent monthly display rounds the annual minor amount to the nearest cent.
export function equivalentMonthlyMinor(plan: Plan): number {
  return Math.round(plan.annual / 12);
}

export function annualSavingMinor(plan: Plan): number {
  return plan.monthly * 12 - plan.annual;
}

export function signupHref(product: Plan["product"], plan: Plan, cadence: Cadence): string {
  const params = new URLSearchParams();
  params.set("plan", plan.id);
  if (hasBillingCadence(plan)) params.set("cadence", cadence);
  return `/${product}/signup?${params.toString()}`;
}
