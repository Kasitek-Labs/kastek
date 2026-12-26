import * as React from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import { Textarea } from "@kasitek-labs/ui/textarea";
import {
  LabDetailSheet,
  LabEmptyState,
  LabPage,
  LabPageLayout,
  LabPill,
  LabSearch,
  LabStatGrid,
  LabStatCard,
  LabTableSurface,
} from "@/shared/components/lab-page";
import { Plus, SearchX } from "@/shared/icons";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import {
  lowStockProducts,
  promoCodeCheck,
  refundOrder,
  type CommerceProduct,
} from "@/shared/marketing/commerce";

type SalesTab = "orders" | "products" | "promo-codes";

function formatRand(minor: number) {
  return `R${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function promoStatus(state: Parameters<typeof promoCodeCheck>[0], promo: { code: string; active: boolean; expiresAt?: number; usageLimit?: number; used: number }) {
  if (!promo.active) return "Paused";
  if (state.delivery.brokenCode) return "Unavailable";
  if (promo.expiresAt != null && promo.expiresAt < state.now) return "Expired";
  if (promo.usageLimit != null && promo.used >= promo.usageLimit) return "Limit reached";
  return "Active";
}

export function SalesPage() {
  const { state, mutate } = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = React.useState<SalesTab>("orders");
  const [query, setQuery] = React.useState("");
  const [orderFilter, setOrderFilter] = React.useState<"all" | "paid" | "refunded">("all");
  const [editingProduct, setEditingProduct] = React.useState<CommerceProduct | null>(null);
  const [productDraft, setProductDraft] = React.useState({
    name: "",
    price: "",
    stock: "",
    offerTerms: "",
    active: true,
  });

  const selectedOrderId = params.get("order");
  const selectedOrder = state.orders.find((order) => order.id === selectedOrderId) ?? null;
  const selectedOutcome = selectedOrder
    ? state.outcomes.find((outcome) => outcome.id === selectedOrder.outcomeId)
    : undefined;
  const selectedProduct = selectedOrder
    ? state.products.find((product) => product.id === selectedOrder.productId)
    : undefined;
  const selectedContact = selectedOrder
    ? state.delivery.contacts.find((contact) => contact.id === selectedOrder.contactId)
    : undefined;
  const selectedDeliverable = selectedOrder
    ? state.deliverables.find((item) => item.id === selectedOrder.deliverableId)
    : undefined;

  const paidOrders = state.orders.filter((order) => order.status === "paid");
  const refundedOrders = state.orders.filter((order) => order.status === "refunded");
  const revenueMinor = paidOrders.reduce((sum, order) => sum + order.amountMinor, 0);
  const refundedMinor = refundedOrders.reduce((sum, order) => sum + order.amountMinor, 0);
  const lowStock = lowStockProducts(state);

  const filteredOrders = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return state.orders.filter((order) => {
      if (orderFilter !== "all" && order.status !== orderFilter) return false;
      if (!needle) return true;
      const product = state.products.find((item) => item.id === order.productId);
      const contact = state.delivery.contacts.find((item) => item.id === order.contactId);
      return [order.reference, product?.name, contact?.name, order.promoCode]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [orderFilter, query, state.delivery.contacts, state.orders, state.products]);

  function openEditProduct(product: CommerceProduct) {
    setEditingProduct(product);
    setProductDraft({
      name: product.name,
      price: (product.priceMinor / 100).toFixed(2),
      stock: String(product.stock),
      offerTerms: product.offerTerms ?? "",
      active: product.active,
    });
  }

  function saveProduct() {
    if (!editingProduct) return;
    const price = Math.round(Number(productDraft.price) * 100);
    const stock = Number(productDraft.stock);
    if (!productDraft.name.trim()) {
      toast.error("Enter a product name.");
      return;
    }
    if (!Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) {
      toast.error("Enter a valid price and stock count.");
      return;
    }
    if (
      mutate("Updated product · " + productDraft.name.trim(), (d) => {
        const product = d.products.find((item) => item.id === editingProduct.id);
        if (!product) throw Error("Product no longer available.");
        Object.assign(product, {
          name: productDraft.name.trim(),
          priceMinor: price,
          stock,
          offerTerms: productDraft.offerTerms.trim() || undefined,
          active: productDraft.active,
        });
      })
    ) {
      toast.success("Product updated.");
      setEditingProduct(null);
    }
  }

  async function refund(orderId: string) {
    const order = state.orders.find((item) => item.id === orderId);
    if (!order) return;
    const confirmed = await confirm({
      title: "Refund order?",
      description: `${order.reference} · ${formatRand(order.amountMinor)}. The order remains linked and stock is restored.`,
      confirmLabel: "Refund",
      variant: "destructive",
    });
    if (!confirmed) return;
    if (
      mutate("Refunded order · " + order.reference, (d) => {
        refundOrder(d, order.id, "Refunded in Demo");
      })
    )
      toast.success("Refund recorded.");
  }

  function changeStock(productId: string, delta: number) {
    if (
      mutate("Adjusted stock · " + productId, (d) => {
        const product = d.products.find((item) => item.id === productId);
        if (product) product.stock = Math.max(0, product.stock + delta);
      })
    )
      toast.success("Stock updated.");
  }

  function closeOrder() {
    const next = new URLSearchParams(params);
    next.delete("order");
    setParams(next, { replace: true });
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Sales"
        description="Products, orders, promo codes and refunds."
        actions={
          <Button variant="outline" asChild>
            <Link to="/growth/contacts">Contacts</Link>
          </Button>
        }
        toolbar={
          <nav className="lab-content-nav" aria-label="Sales views">
            {(
              [
                ["orders", "Orders"],
                ["products", "Products"],
                ["promo-codes", "Promo codes"],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                type="button"
                variant="ghost"
                className={`h-auto justify-start rounded-none font-normal hover:bg-transparent${tab === value ? " is-active" : ""}`}
                aria-pressed={tab === value}
                onClick={() => setTab(value)}
              >
                {label}
              </Button>
            ))}
          </nav>
        }
        summary={
          <LabStatGrid>
            <LabStatCard label="Paid orders" value={paidOrders.length} hint={`${formatRand(revenueMinor)} revenue`} />
            <LabStatCard label="Refunds" value={refundedOrders.length} hint={`${formatRand(refundedMinor)} refunded`} />
            <LabStatCard label="Products" value={state.products.length} hint={`${state.products.filter((product) => product.active).length} active`} />
            <LabStatCard label="Low stock" value={lowStock.length} hint={lowStock.length ? lowStock.map((product) => product.name).join(", ") : "Stock healthy"} />
          </LabStatGrid>
        }
      >
        {tab === "orders" && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <LabSearch
                value={query}
                onChange={setQuery}
                placeholder="Search orders…"
                ariaLabel="Search orders"
              />
              <Select
                value={orderFilter}
                onValueChange={(value) => setOrderFilter(value as typeof orderFilter)}
              >
                <SelectTrigger
                  aria-label="Order status"
                  className="h-9 rounded-md border bg-background px-2 text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All orders</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="refunded">Refunded</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <LabTableSurface
              footer={`${filteredOrders.length} ${filteredOrders.length === 1 ? "order" : "orders"}`}
            >
              {filteredOrders.length ? (
                <div className="lab-data-table-wrap">
                  <Table className="lab-data-table">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Order</TableHead>
                        <TableHead>Product</TableHead>
                        <TableHead>Contact</TableHead>
                        <TableHead>Promo</TableHead>
                        <TableHead>Amount</TableHead>
                        <TableHead>Source</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredOrders.map((order) => {
                        const product = state.products.find((item) => item.id === order.productId);
                        const contact = state.delivery.contacts.find((item) => item.id === order.contactId);
                        const deliverable = state.deliverables.find((item) => item.id === order.deliverableId);
                        const campaign = state.campaigns.find((item) => item.id === order.campaignId);
                        return (
                          <TableRow
                            key={order.id}
                            className="is-clickable"
                            onClick={() => {
                              const next = new URLSearchParams(params);
                              next.set("order", order.id);
                              setParams(next, { replace: true });
                            }}
                          >
                            <TableCell>
                              <Button
                                type="button"
                                variant="ghost"
                                className="lab-cell-title h-auto justify-start rounded-none bg-transparent p-0 text-[13px] leading-[20px] font-medium hover:bg-transparent"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  const next = new URLSearchParams(params);
                                  next.set("order", order.id);
                                  setParams(next, { replace: true });
                                }}
                              >
                                {order.reference}
                              </Button>
                              <div className="lab-secondary">{new Date(order.createdAt).toLocaleDateString()}</div>
                            </TableCell>
                            <TableCell>{product?.name ?? "Unassigned product"}</TableCell>
                            <TableCell>{contact?.name ?? "Removed contact"}</TableCell>
                            <TableCell>{order.promoCode || "—"}</TableCell>
                            <TableCell className="lab-cell-num">{formatRand(order.amountMinor)}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {campaign?.name ?? deliverable?.title ?? "Direct"}
                            </TableCell>
                            <TableCell>
                              <LabPill tone={order.status === "refunded" ? "warning" : "success"}>
                                {order.status === "refunded" ? "Refunded" : "Paid"}
                              </LabPill>
                            </TableCell>
                            <TableCell className="lab-cell-actions">
                              {order.status === "paid" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void refund(order.id);
                                  }}
                                >
                                  Refund
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <LabEmptyState
                  icon={SearchX}
                  title="No orders yet"
                  description="Record a purchase outcome to see it here."
                />
              )}
            </LabTableSurface>
          </>
        )}

        {tab === "products" && (
          <div className="grid gap-3 md:grid-cols-2">
            {state.products.map((product) => {
              const low = product.stock <= (product.lowStockThreshold ?? 5);
              return (
                <article key={product.id} className="lab-glass-card space-y-3" data-product={product.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">{product.name}</h2>
                      <p className="text-xs text-muted-foreground">
                        {product.sku} · {product.description}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <LabPill tone={product.active ? "success" : "neutral"}>
                        {product.active ? "Active" : "Inactive"}
                      </LabPill>
                      <LabPill tone={low ? "warning" : "neutral"}>
                        {product.stock > 900 ? "Unlimited" : `${product.stock} in stock`}
                      </LabPill>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <strong>{formatRand(product.priceMinor)}</strong>
                    <span className="text-xs text-muted-foreground">
                      {product.service ? "Service" : "Product"} · {product.offerTerms ?? "No special terms"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 border-t pt-3">
                    <Button size="sm" variant="outline" onClick={() => changeStock(product.id, 5)}>
                      <Plus className="size-3.5" />
                      Restock 5
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openEditProduct(product)}>
                      Edit product
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => changeStock(product.id, -1)}
                      disabled={product.stock === 0}
                    >
                      Remove 1
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {tab === "promo-codes" && (
          <LabTableSurface>
            {state.delivery.brokenCode && (
              <div className="m-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
                Promo code checks are unavailable during the current simulation condition.
              </div>
            )}
            <div className="lab-data-table-wrap">
              <Table className="lab-data-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Offer</TableHead>
                    <TableHead>Minimum</TableHead>
                    <TableHead>Usage</TableHead>
                    <TableHead>Expires</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {state.promoCodes.map((promo) => {
                    const status = promoStatus(state, promo);
                    return (
                      <TableRow key={promo.code}>
                        <TableCell>
                          <strong>{promo.code}</strong>
                        </TableCell>
                        <TableCell>
                          {promo.description} ·{" "}
                          {promo.kind === "percent"
                            ? `${promo.value}% off`
                            : `${formatRand(promo.value)} off`}
                        </TableCell>
                        <TableCell>{promo.minSpendMinor ? formatRand(promo.minSpendMinor) : "None"}</TableCell>
                        <TableCell>
                          {promo.used}
                          {promo.usageLimit != null ? ` / ${promo.usageLimit}` : " used"}
                        </TableCell>
                        <TableCell>
                          {promo.expiresAt
                            ? new Date(promo.expiresAt).toLocaleDateString()
                            : "No expiry"}
                        </TableCell>
                        <TableCell>
                          <LabPill tone={status === "Active" ? "success" : "warning"}>
                            {status}
                          </LabPill>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </LabTableSurface>
        )}
      </LabPage>

      <Dialog
        open={Boolean(editingProduct)}
        onOpenChange={(open) => !open && setEditingProduct(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit product</DialogTitle>
            <DialogDescription>
              Update price, stock, availability and offer terms for this demo workspace.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <label className="grid gap-1">
              Name
              <Input
                value={productDraft.name}
                onChange={(event) =>
                  setProductDraft({ ...productDraft, name: event.target.value })
                }
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1">
                Price (ZAR)
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={productDraft.price}
                  onChange={(event) =>
                    setProductDraft({ ...productDraft, price: event.target.value })
                  }
                />
              </label>
              <label className="grid gap-1">
                Stock
                <Input
                  type="number"
                  min="0"
                  step="1"
                  value={productDraft.stock}
                  onChange={(event) =>
                    setProductDraft({ ...productDraft, stock: event.target.value })
                  }
                />
              </label>
            </div>
            <label className="grid gap-1">
              Offer terms
              <Textarea
                value={productDraft.offerTerms}
                onChange={(event) =>
                  setProductDraft({ ...productDraft, offerTerms: event.target.value })
                }
              />
            </label>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={productDraft.active}
                onCheckedChange={(checked) =>
                  setProductDraft({ ...productDraft, active: checked === true })
                }
              />
              Active in catalog
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingProduct(null)}>
              Cancel
            </Button>
            <Button onClick={saveProduct}>Save product</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LabDetailSheet
        open={Boolean(selectedOrder)}
        onOpenChange={(open) => !open && closeOrder()}
        title={selectedOrder ? `Order ${selectedOrder.reference}` : "Order"}
        description={
          selectedOrder
            ? `${selectedOrder.status === "refunded" ? "Refunded" : "Paid"} · ${formatRand(selectedOrder.amountMinor)}`
            : undefined
        }
        footer={
          selectedOrder ? (
            <div className="flex flex-wrap justify-between gap-2">
              {selectedOrder.status === "paid" ? (
                <Button variant="outline" onClick={() => void refund(selectedOrder.id)}>
                  Refund order
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Refunded {selectedOrder.refundedAt ? new Date(selectedOrder.refundedAt).toLocaleString() : ""}
                </span>
              )}
              <Button variant="outline" asChild>
                <Link to={`/growth/contacts?contact=${encodeURIComponent(selectedOrder.contactId)}`}>
                  Open contact
                </Link>
              </Button>
            </div>
          ) : null
        }
      >
        {selectedOrder && (
          <div className="space-y-4 text-sm">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground">Product</dt>
                <dd className="mt-1">{selectedProduct?.name ?? "Unassigned product"}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground">Contact</dt>
                <dd className="mt-1">{selectedContact?.name ?? "Removed contact"}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground">Promo code</dt>
                <dd className="mt-1">{selectedOrder.promoCode || "None"}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.04em] text-muted-foreground">Source content</dt>
                <dd className="mt-1">{selectedDeliverable?.title ?? "Direct"}</dd>
              </div>
            </dl>
            {selectedDeliverable && (
              <div className="rounded-lg border p-3 text-xs">
                <p className="font-medium">Linked campaign activity</p>
                <p className="mt-1 text-muted-foreground">
                  {selectedOrder.campaignId
                    ? state.campaigns.find((campaign) => campaign.id === selectedOrder.campaignId)?.name
                    : "Standalone content"}{" "}
                  · {selectedDeliverable.channelLabel}
                </p>
                <Button size="sm" variant="outline" className="mt-2" asChild>
                  <Link
                    to={
                      selectedOrder.campaignId
                        ? `/growth/campaigns/${selectedOrder.campaignId}?stage=Results`
                        : `/growth/content?edit=${encodeURIComponent(selectedDeliverable.id)}`
                    }
                  >
                    Open source
                  </Link>
                </Button>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Recorded {new Date(selectedOrder.createdAt).toLocaleString()}
              {selectedOutcome?.note ? ` · ${selectedOutcome.note}` : ""}
            </p>
          </div>
        )}
      </LabDetailSheet>
    </LabPageLayout>
  );
}
