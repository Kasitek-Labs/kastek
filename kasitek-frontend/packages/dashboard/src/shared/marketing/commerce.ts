import type { LabState, Outcome } from "./lab-state";

export type CommerceProduct = {
  id: string;
  name: string;
  sku: string;
  description: string;
  priceMinor: number;
  stock: number;
  active: boolean;
  service?: boolean;
  offerTerms?: string;
  lowStockThreshold?: number;
};

export type PromoCode = {
  code: string;
  description: string;
  kind: "percent" | "fixed";
  value: number;
  active: boolean;
  expiresAt?: number;
  usageLimit?: number;
  used: number;
  minSpendMinor?: number;
};

export type CommerceOrder = {
  id: string;
  outcomeId: string;
  reference: string;
  contactId: string;
  productId?: string;
  promoCode?: string;
  amountMinor: number;
  status: "paid" | "refunded";
  deliverableId: string;
  campaignId?: string | null;
  createdAt: number;
  refundedAt?: number;
  refundReason?: string;
};

export function seedCommerceProducts(): CommerceProduct[] {
  return [
    {
      id: "prod_house_blend",
      name: "Fieldwork House Blend 250g",
      sku: "FW-HB-250",
      description: "Everyday espresso and filter roast.",
      priceMinor: 18500,
      stock: 24,
      active: true,
      lowStockThreshold: 6,
    },
    {
      id: "prod_holiday_bundle",
      name: "Holiday Roast Bundle",
      sku: "FW-HOL-BND",
      description: "Two seasonal roasts and a tasting card.",
      priceMinor: 54000,
      stock: 6,
      active: true,
      offerTerms: "Free delivery over R500 · Limit 2 per customer",
      lowStockThreshold: 8,
    },
    {
      id: "prod_workshop",
      name: "Barista Workshop Seat",
      sku: "FW-WKS-01",
      description: "Hands-on espresso and milk workshop.",
      priceMinor: 65000,
      stock: 4,
      active: true,
      service: true,
      offerTerms: "Bookings are transferable up to 48 hours before the session.",
      lowStockThreshold: 2,
    },
    {
      id: "prod_subscription",
      name: "Monthly Coffee Subscription",
      sku: "FW-SUB-M",
      description: "Two bags delivered every month, pause anytime.",
      priceMinor: 29900,
      stock: 999,
      active: true,
      offerTerms: "First month includes a free tasting flight card.",
    },
  ];
}

export function seedPromoCodes(now: number): PromoCode[] {
  return [
    {
      code: "WELCOME10",
      description: "10% off a first order",
      kind: "percent",
      value: 10,
      active: true,
      expiresAt: now + 30 * 86_400_000,
      usageLimit: 250,
      used: 14,
    },
    {
      code: "BF30",
      description: "30% off the Holiday Roast Bundle",
      kind: "percent",
      value: 30,
      active: true,
      expiresAt: now + 14 * 86_400_000,
      usageLimit: 100,
      used: 22,
      minSpendMinor: 20000,
    },
    {
      code: "SAVE50",
      description: "R50 off orders over R300",
      kind: "fixed",
      value: 5000,
      active: true,
      expiresAt: now + 21 * 86_400_000,
      usageLimit: 100,
      used: 8,
      minSpendMinor: 30000,
    },
    {
      code: "EXPIRED5",
      description: "Expired training code",
      kind: "fixed",
      value: 500,
      active: true,
      expiresAt: now - 86_400_000,
      used: 25,
    },
  ];
}

export function productById(state: LabState, productId?: string | null) {
  return state.products.find((product) => product.id === productId);
}

export function promoCodeByValue(state: LabState, code?: string | null) {
  const normalized = (code ?? "").trim().toUpperCase();
  if (!normalized) return undefined;
  return state.promoCodes.find((promo) => promo.code.toUpperCase() === normalized);
}

export function promoCodeCheck(
  state: LabState,
  productId: string | null | undefined,
  rawCode: string | null | undefined,
  quantity = 1,
): { valid: boolean; code?: string; reason?: string; subtotalMinor: number; discountMinor: number; totalMinor: number } {
  const product = productById(state, productId);
  const subtotalMinor = product ? product.priceMinor * Math.max(1, quantity) : 0;
  const normalized = (rawCode ?? "").trim().toUpperCase();
  if (!product) {
    return {
      valid: !normalized,
      reason: normalized ? "Choose a product before applying a code." : undefined,
      subtotalMinor,
      discountMinor: 0,
      totalMinor: subtotalMinor,
    };
  }
  if (!normalized) {
    return { valid: true, subtotalMinor, discountMinor: 0, totalMinor: subtotalMinor };
  }
  if (state.delivery.brokenCode) {
    return {
      valid: false,
      code: normalized,
      reason: "Promo code checks are unavailable right now.",
      subtotalMinor,
      discountMinor: 0,
      totalMinor: subtotalMinor,
    };
  }
  const promo = promoCodeByValue(state, normalized);
  if (!promo) {
    return {
      valid: false,
      code: normalized,
      reason: `Code ${normalized} is not recognised.`,
      subtotalMinor,
      discountMinor: 0,
      totalMinor: subtotalMinor,
    };
  }
  if (!promo.active) {
    return {
      valid: false,
      code: promo.code,
      reason: `${promo.code} is no longer active.`,
      subtotalMinor,
      discountMinor: 0,
      totalMinor: subtotalMinor,
    };
  }
  if (promo.expiresAt != null && promo.expiresAt < state.now) {
    return {
      valid: false,
      code: promo.code,
      reason: `${promo.code} has expired.`,
      subtotalMinor,
      discountMinor: 0,
      totalMinor: subtotalMinor,
    };
  }
  if (promo.usageLimit != null && promo.used >= promo.usageLimit) {
    return {
      valid: false,
      code: promo.code,
      reason: `${promo.code} has reached its usage limit.`,
      subtotalMinor,
      discountMinor: 0,
      totalMinor: subtotalMinor,
    };
  }
  if (promo.minSpendMinor != null && subtotalMinor < promo.minSpendMinor) {
    return {
      valid: false,
      code: promo.code,
      reason: `${promo.code} needs a minimum spend of R${(promo.minSpendMinor / 100).toFixed(2)}.`,
      subtotalMinor,
      discountMinor: 0,
      totalMinor: subtotalMinor,
    };
  }
  const rawDiscount = promo.kind === "percent" ? Math.round((subtotalMinor * promo.value) / 100) : promo.value;
  const discountMinor = Math.max(0, Math.min(subtotalMinor, rawDiscount));
  return {
    valid: true,
    code: promo.code,
    subtotalMinor,
    discountMinor,
    totalMinor: subtotalMinor - discountMinor,
  };
}

export function lowStockProducts(state: LabState) {
  return state.products.filter(
    (product) => product.active && product.stock <= (product.lowStockThreshold ?? 5),
  );
}

export function findOrder(state: LabState, outcomeId: string) {
  return state.orders.find((order) => order.outcomeId === outcomeId);
}

export function refundOrder(
  state: LabState,
  orderId: string,
  reason: string,
): CommerceOrder | null {
  const order = state.orders.find((item) => item.id === orderId);
  if (!order) return null;
  if (order.status === "refunded") return order;
  order.status = "refunded";
  order.refundedAt = state.now;
  order.refundReason = reason.trim() || "Refund recorded in demo";
  const outcome = state.outcomes.find((item) => item.id === order.outcomeId);
  if (outcome) outcome.refundedAt = state.now;
  for (const item of state.outcomes) {
    if (
      item.kind === outcome?.kind &&
      item.reference &&
      item.reference === outcome.reference &&
      !item.refundedAt
    )
      item.refundedAt = state.now;
  }
  const product = productById(state, order.productId);
  if (product) product.stock += 1;
  const promo = promoCodeByValue(state, order.promoCode);
  if (promo && promo.used > 0) promo.used -= 1;
  return order;
}

export function orderFromOutcome(state: LabState, outcome: Outcome): CommerceOrder {
  return {
    id: `order_${outcome.id}`,
    outcomeId: outcome.id,
    reference: outcome.reference ?? outcome.id,
    contactId: outcome.contactId,
    productId: outcome.productId,
    promoCode: outcome.promoCode?.trim().toUpperCase(),
    amountMinor: outcome.amountMinor,
    status: outcome.refundedAt ? "refunded" : "paid",
    deliverableId: outcome.deliverableId,
    campaignId:
      state.deliverables.find((item) => item.id === outcome.deliverableId)?.campaignId ?? null,
    createdAt: outcome.at,
    refundedAt: outcome.refundedAt,
  };
}
