import * as React from "react";
import {
  Bot,
  Building2,
  EyeOff,
  FlaskConical,
  Grid3X3,
  Inbox,
  LayoutDashboard,
  Moon,
  RotateCcw,
  Sun,
} from "@/shared/icons";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@kasitek-labs/ui/sheet";

import { SectionAppearance } from "@/shared/components/section-appearance";
import { AccentPicker } from "@/shared/components/accent-picker";
import { growthProduct, labProducts } from "@/shared/products";
import { useDemoStore } from "@/shared/store/demo-store";
import { useTheme } from "@/shared/theme";

const HIDDEN_KEY = "kasitek-lab-hide-controls";

export function LabPanel({ floating = true }: { floating?: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const currentProduct =
    labProducts.find(
      (product) => pathname === product.basePath || pathname.startsWith(`${product.basePath}/`),
    ) ?? growthProduct;
  const { reset } = useDemoStore();
  const { theme, setTheme } = useTheme();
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
              <div>
                <p className="lab-lab-label">Theme</p>
                <p className="lab-lab-hint">Switch the shared product theme.</p>
              </div>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant={theme === "light" ? "secondary" : "ghost"}
                  onClick={() => setTheme("light")}
                >
                  <Sun className="size-4" />
                  Light
                </Button>
                <Button
                  size="sm"
                  variant={theme === "dark" ? "secondary" : "ghost"}
                  onClick={() => setTheme("dark")}
                >
                  <Moon className="size-4" />
                  Dark
                </Button>
              </div>
            </div>

            <div className="lab-lab-row flex-wrap">
              <div>
                <p className="lab-lab-label">Accent</p>
                <p className="lab-lab-hint">Used across the selected product.</p>
              </div>
              <AccentPicker />
            </div>

            <details className="border-b py-3">
              <summary className="lab-lab-label cursor-pointer">Glass and layout</summary>
              <SectionAppearance group="glass" />
              <SectionAppearance group="layout" />
            </details>

            <div className="lab-lab-row flex-wrap">
              <div>
                <p className="lab-lab-label">Demo data</p>
                <p className="lab-lab-hint">Restore campaigns and conversations.</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  reset();
                  toast.success("Demo data reset.");
                }}
              >
                <RotateCcw className="size-4" />
                Reset
              </Button>
            </div>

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
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setOpen(false);
                  navigate("/agents/agents");
                }}
              >
                <Bot className="size-4" />
                Agents
              </Button>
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
