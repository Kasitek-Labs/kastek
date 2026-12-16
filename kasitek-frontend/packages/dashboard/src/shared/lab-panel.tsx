import * as React from "react";
import {
  Building2,
  CalendarDays,
  EyeOff,
  FlaskConical,
  Grid3X3,
  Inbox,
  LayoutDashboard,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "@/shared/icons";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { Button } from "@kasitek-labs/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@kasitek-labs/ui/sheet";

import { useCalendarStore } from "@/shared/calendar/calendar-store";
import { SectionAppearance } from "@/shared/components/section-appearance";
import { AccentPicker } from "@/shared/components/accent-picker";
import { growthProduct, labProducts } from "@/shared/products";
import { useDemoStore } from "@/shared/store/demo-store";
import { useTheme } from "@/shared/theme";

const HIDDEN_KEY = "kasitek-lab-hide-controls";

export function LabPanel({ floating = true, product = "demo" }: { floating?: boolean; product?: import("@/app").DashboardProduct }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const currentProduct =
    labProducts.find(
      (product) => pathname === product.basePath || pathname.startsWith(`${product.basePath}/`),
    ) ?? growthProduct;
  const { reset, activeOrg, session, signOut } = useDemoStore();
  const { confirm } = useConfirmationDialog();
  const {
    failNextSync,
    simulateExternalMove,
    simulateExternalDelete,
    simulateAccountIssue,
    reconnectAccount,
    toggleNextSyncFailure,
    reset: resetCalendar,
  } = useCalendarStore();
  const { themePreference, setTheme } = useTheme();
  const [open, setOpen] = React.useState(false);
  const [hidden, setHidden] = React.useState(() => {
    try {
      return localStorage.getItem(HIDDEN_KEY) === "1";
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    document.documentElement.dataset.labControls = hidden ? "hidden" : "visible";
  }, [hidden]);

  React.useEffect(() => {
    const openLab = () => {
      setHidden(false);
      setOpen(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "l") {
        event.preventDefault();
        openLab();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("kasitek:open-lab", openLab);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("kasitek:open-lab", openLab);
    };
  }, []);

  function hideControls() {
    setHidden(true);
    setOpen(false);
    try {
      localStorage.setItem(HIDDEN_KEY, "1");
    } catch {
      // Ignore storage failures.
    }
    toast.info("Lab controls hidden. Press Ctrl+Shift+L to reopen.");
  }

  function showControls() {
    setHidden(false);
    try {
      localStorage.removeItem(HIDDEN_KEY);
    } catch {
      // Ignore storage failures.
    }
  }

  return (
    <>
      {floating && !hidden ? (
        <button type="button" onClick={() => setOpen(true)} className="lab-panel-trigger">
          <FlaskConical className="size-3.5" />
          Lab
        </button>
      ) : null}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="w-[min(420px,94vw)] gap-0 overflow-y-auto p-6 sm:max-w-[420px]"
        >
          <SheetHeader className="p-0">
            <SheetTitle>Lab controls</SheetTitle>
            <SheetDescription>
              Demo-only tools. Nothing here changes production data.
            </SheetDescription>
          </SheetHeader>

          <div className="mt-6">
            <div className="lab-lab-row flex-wrap">
              <p className="lab-lab-label">Theme</p>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Theme">
                {(["system", "light", "dark"] as const).map((choice) => (
                  <Button
                    key={choice}
                    size="sm"
                    className="capitalize"
                    variant={themePreference === choice ? "secondary" : "ghost"}
                    aria-pressed={themePreference === choice}
                    onClick={() => setTheme(choice)}
                  >
                    {choice}
                  </Button>
                ))}
              </div>
            </div>

            <div className="lab-lab-row flex-wrap">
              <div>
                <p className="lab-lab-label">Accent</p>
                <p className="lab-lab-hint">Used across the selected product.</p>
              </div>
              <AccentPicker />
            </div>

            <div className="lab-lab-row flex-wrap">
              <div>
                <p className="lab-lab-label">Visitor</p>
                <p className="lab-lab-hint">Return to the public entry as a fresh visitor.</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={session.status !== "signed-in"}
                onClick={() => {
                  signOut();
                  setOpen(false);
                  navigate("/");
                  toast.success("Fresh demo visitor.");
                }}
              >
                Fresh visitor
              </Button>
            </div>

            <details className="border-b py-3">
              <summary className="lab-lab-label cursor-pointer">Glass and layout</summary>
              <SectionAppearance group="glass" />
              <SectionAppearance group="layout" />
            </details>

            <div className="lab-lab-row flex-wrap">
              <div>
                <p className="lab-lab-label">Calendar sync</p>
                <p className="lab-lab-hint">Simulate provider changes and failures.</p>
              </div>
              <Button
                size="sm"
                variant={failNextSync ? "default" : "outline"}
                onClick={() => {
                  const next = toggleNextSyncFailure();
                  toast.info(next ? "Next booking write will fail." : "Calendar writes restored.");
                }}
              >
                <RefreshCw className="size-3.5" />
                {failNextSync ? "Fail next sync: on" : "Fail next sync"}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => {
                  const name = simulateExternalMove();
                  toast.info(
                    name ? `${name}'s event moved in Google Calendar.` : "No synced booking.",
                  );
                }}
              >
                <CalendarDays className="size-3.5" />
                Move event
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => {
                  const name = simulateExternalDelete();
                  toast.info(name ? `${name}'s event deleted externally.` : "No synced booking.");
                }}
              >
                <Trash2 className="size-3.5" />
                Delete event
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => {
                  simulateAccountIssue("microsoft");
                  toast.warning("Microsoft 365 token expired.");
                }}
              >
                <RefreshCw className="size-3.5" />
                Expire Outlook
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => {
                  reconnectAccount("cal_microsoft");
                  toast.success("Microsoft 365 reconnected.");
                }}
              >
                <RefreshCw className="size-3.5" />
                Reconnect
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="col-span-2 justify-start"
                onClick={() => {
                  resetCalendar();
                  toast.success("Calendar demo reset.");
                }}
              >
                <RotateCcw className="size-3.5" />
                Reset calendar demo
              </Button>
            </div>

            {currentProduct.id === "growth" && (
              <div className="lab-lab-row flex-wrap">
                <div>
                  <p className="lab-lab-label">Demo data</p>
                  <p className="lab-lab-hint">Restore campaigns and conversations.</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    if (!await confirm({
                      title: "Reset demo data?",
                      description: `Restore the original inbox and campaign records for ${activeOrg.name}.`,
                      confirmLabel: "Reset",
                      variant: "destructive",
                    })) return;
                    reset();
                    toast.success("Demo data reset.");
                  }}
                >
                  <RotateCcw className="size-4" />
                  Reset
                </Button>
              </div>
            )}

            <div className="lab-lab-row">
              <div>
                <p className="lab-lab-label">Jump to</p>
                <p className="lab-lab-hint">Useful when recording a flow.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  navigate(currentProduct.homeHref);
                }}
              >
                <LayoutDashboard className="size-4" />
                {currentProduct.name} home
              </Button>
              {product !== "agency" && (<>
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  navigate("/growth/workspace");
                }}
              >
                <LayoutDashboard className="size-4" />
                Growth overview
              </Button>
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  navigate("/growth/campaigns");
                }}
              >
                <Grid3X3 className="size-4" />
                Growth campaigns
              </Button>
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  navigate("/growth/inbox");
                }}
              >
                <Inbox className="size-4" />
                Growth inbox
              </Button>
              </>)}
              {product !== "growth" && (
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  navigate("/agency/clients");
                }}
              >
                <Building2 className="size-4" />
                Agency clients
              </Button>
              )}
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  navigate(currentProduct.catalogHref);
                }}
              >
                <Grid3X3 className="size-4" />
                Component catalog
              </Button>
            </div>

            <div className="mt-6 border-t pt-4">
              <Button variant="ghost" className="w-full justify-start" onClick={hideControls}>
                <EyeOff className="size-4" />
                Hide controls for demo
              </Button>
              <p className="mt-2 px-3 text-[11px] text-muted-foreground">
                Reopen with Ctrl+Shift+L.{" "}
                {hidden ? (
                  <button type="button" className="text-primary underline" onClick={showControls}>
                    Show controls now
                  </button>
                ) : null}
              </p>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
