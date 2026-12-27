import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import "@design-proof-console.css";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmationProvider,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Input,
  Label,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
  Progress,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  Switch,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Toaster,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useConfirmationDialog,
} from "@kasitek-labs/ui";

type Mode = "dark" | "light" | "system";
type Density = "comfortable" | "compact";
type Contrast = "system" | "normal" | "high";
type Motion = "system" | "reduce";

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function positiveNumber(value: string | null, fallback: number): number {
  const parsed = value === null ? Number.NaN : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const params = new URLSearchParams(window.location.search);
const mode = oneOf<Mode>(params.get("mode"), ["dark", "light", "system"], "dark");
const density = oneOf<Density>(params.get("density"), ["comfortable", "compact"], "comfortable");
const contrast = oneOf<Contrast>(params.get("contrast"), ["system", "normal", "high"], "normal");
const motion = oneOf<Motion>(params.get("motion"), ["system", "reduce"], "system");
const uiSize = positiveNumber(params.get("uiSize"), 14);
const contentSize = positiveNumber(params.get("contentSize"), 15);
const codeSize = positiveNumber(params.get("codeSize"), 13);

// The shared provider API is owned by packages/ui. Keep the fixture props in
// one object so the proof exercises the intended additive appearance contract
// without duplicating implementation details.
const providerProps = {
  accent: "spectra",
  theme: mode,
  density,
  uiSize,
  contentSize,
  codeSize,
  contrast,
  reduceMotion: motion === "reduce",
} as Record<string, unknown>;

function ConfirmationProbe() {
  const { confirm } = useConfirmationDialog();
  return (
    <Button
      variant="outline"
      onClick={() => {
        void confirm({
          title: "Confirm design proof?",
          description: "Shared confirmation provider is mounted.",
          confirmLabel: "Confirm proof",
        });
      }}
    >
      Open confirmation
    </Button>
  );
}

function ProofFixture() {
  const [checked, setChecked] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [radio, setRadio] = useState("basic");
  const [standalone, setStandalone] = useState("alpha");
  const [dialogSelect, setDialogSelect] = useState("alpha");
  const [nestedSelect, setNestedSelect] = useState("alpha");

  return (
    <div data-fixture="spectra-design-proof" style={{ display: "grid", gap: "1.25rem", padding: "1.5rem", maxWidth: "1100px" }}>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Design proof fixture</PageHeaderTitle>
          <PageHeaderDescription>Shared controls rendered through the Spectra console stylesheet pipeline.</PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button>Primary action</Button>
          <Button variant="outline">Outline action</Button>
          <Button variant="secondary">Secondary action</Button>
          <Button variant="ghost">Ghost action</Button>
          <Button variant="destructive">Destructive action</Button>
          <Button disabled>Disabled action</Button>
          <Button loading loadingLabel="Working…">
            Saving
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <div data-fixture="accent-swatch" style={{ color: "var(--kt-accent)", backgroundColor: "var(--kt-surface)", border: "1px solid var(--kt-line)", borderRadius: "var(--kt-radius)", padding: "0.5rem 0.75rem", width: "fit-content" }}>
        Spectra accent token
      </div>
      <div className="kt-content" data-fixture="content-sample">
        Content size proof text
      </div>
      <div className="kt-code" data-fixture="code-sample">
        const proof = "code-size";
      </div>

      <section aria-label="Form controls" style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <div style={{ display: "grid", gap: "0.35rem" }}>
          <Label htmlFor="proof-name">Name</Label>
          <Input id="proof-name" placeholder="Ada" />
        </div>
        <div style={{ display: "grid", gap: "0.35rem" }}>
          <Label htmlFor="proof-notes">Notes</Label>
          <Textarea id="proof-notes" placeholder="Notes" />
        </div>
        <div style={{ display: "grid", gap: "0.5rem" }}>
          <Label htmlFor="standalone-select">Standalone select</Label>
          <Select value={standalone} onValueChange={setStandalone}>
            <SelectTrigger id="standalone-select" aria-label="Standalone select">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent data-fixture="standalone-select-content">
              <SelectItem value="alpha">Alpha</SelectItem>
              <SelectItem value="beta">Beta</SelectItem>
              <SelectItem value="gamma">Gamma</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div style={{ display: "grid", gap: "0.5rem", alignContent: "start" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Checkbox
              id="proof-checkbox"
              aria-label="Accept terms"
              checked={checked}
              onCheckedChange={(value) => setChecked(value === true)}
            />
            <Label htmlFor="proof-checkbox">Accept terms</Label>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Switch aria-label="Enable notifications" checked={enabled} onCheckedChange={setEnabled} />
            <span>Enable notifications</span>
          </div>
          <RadioGroup aria-label="Proof mode" value={radio} onValueChange={setRadio}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <RadioGroupItem value="basic" id="proof-radio-basic" aria-label="Basic" />
              <Label htmlFor="proof-radio-basic">Basic</Label>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <RadioGroupItem value="detailed" id="proof-radio-detailed" aria-label="Detailed" />
              <Label htmlFor="proof-radio-detailed">Detailed</Label>
            </div>
          </RadioGroup>
        </div>
      </section>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
        <Dialog>
          <DialogTrigger asChild>
            <Button>Open dialog</Button>
          </DialogTrigger>
          <DialogContent data-fixture="dialog-content">
            <DialogHeader>
              <DialogTitle>Design proof dialog</DialogTitle>
              <DialogDescription>Nested Radix dialog, select and portal token proof.</DialogDescription>
            </DialogHeader>
            <div style={{ display: "grid", gap: "0.4rem" }}>
              <Label htmlFor="dialog-select">Dialog select</Label>
              <Select value={dialogSelect} onValueChange={setDialogSelect}>
                <SelectTrigger id="dialog-select" aria-label="Dialog select">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent data-fixture="dialog-select-content">
                  <SelectItem value="alpha">Alpha</SelectItem>
                  <SelectItem value="beta">Beta</SelectItem>
                  <SelectItem value="gamma">Gamma</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">Close dialog</Button>
              </DialogClose>
              <Dialog>
                <DialogTrigger asChild>
                  <Button>Open nested dialog</Button>
                </DialogTrigger>
                <DialogContent data-fixture="nested-dialog-content">
                  <DialogHeader>
                    <DialogTitle>Nested dialog</DialogTitle>
                    <DialogDescription>Topmost overlay behavior proof.</DialogDescription>
                  </DialogHeader>
                  <div style={{ display: "grid", gap: "0.4rem" }}>
                    <Label htmlFor="nested-select">Nested select</Label>
                    <Select value={nestedSelect} onValueChange={setNestedSelect}>
                      <SelectTrigger id="nested-select" aria-label="Nested select">
                        <SelectValue placeholder="Choose" />
                      </SelectTrigger>
                      <SelectContent data-fixture="nested-select-content">
                        <SelectItem value="alpha">Alpha</SelectItem>
                        <SelectItem value="beta">Beta</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <DialogFooter>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive">Open nested alert</Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent data-fixture="nested-alert-content">
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete nested proof</AlertDialogTitle>
                          <AlertDialogDescription>Nested destructive confirmation.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction>Delete proof</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                    <DialogClose asChild>
                      <Button variant="outline">Close nested dialog</Button>
                    </DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive">Open alert</Button>
          </AlertDialogTrigger>
          <AlertDialogContent data-fixture="alert-content">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete proof item</AlertDialogTitle>
              <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction>Delete proof</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline">Open sheet</Button>
          </SheetTrigger>
          <SheetContent side="right" data-fixture="sheet-content">
            <SheetHeader>
              <SheetTitle>Design proof sheet</SheetTitle>
              <SheetDescription>Sheet portal token proof.</SheetDescription>
            </SheetHeader>
            <p>Sheet body content</p>
          </SheetContent>
        </Sheet>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">Open menu</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent data-fixture="menu-content">
            <DropdownMenuItem onSelect={(event) => event.preventDefault()}>Menu item</DropdownMenuItem>
            <DropdownMenuItem>Second item</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="outline">Tooltip trigger</Button>
          </TooltipTrigger>
          <TooltipContent data-fixture="tooltip-content">Design proof tooltip</TooltipContent>
        </Tooltip>

        <Button onClick={() => toast.success("Design proof toast", { duration: 1_000_000 })}>Show toast</Button>
        <ConfirmationProbe />
      </div>

      <Tabs defaultValue="overview">
        <TabsList aria-label="Design proof tabs">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <p>Tab overview panel</p>
        </TabsContent>
        <TabsContent value="details">
          <p>Tab details panel</p>
        </TabsContent>
      </Tabs>

      <div style={{ display: "grid", gap: "1rem", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        <Card>
          <CardHeader>
            <CardTitle>Design proof card</CardTitle>
            <CardDescription>Card surface and spacing tokens.</CardDescription>
          </CardHeader>
          <CardContent>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <Badge>Shared control</Badge>
              <Badge variant="secondary">Secondary</Badge>
              <Badge variant="destructive">Danger</Badge>
              <Badge variant="outline">Outline</Badge>
            </div>
            <Progress aria-label="Proof progress" value={62} style={{ marginTop: "0.75rem" }} />
            <Skeleton aria-hidden="true" style={{ height: "14px", marginTop: "0.75rem" }} />
          </CardContent>
          <CardFooter>
            <span>Card footer</span>
          </CardFooter>
        </Card>

        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon" />
            <EmptyTitle>No proofs yet</EmptyTitle>
            <EmptyDescription>Shared empty state copy.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline">Create proof</Button>
          </EmptyContent>
        </Empty>
      </div>

      <Separator />

      <Table>
        <TableCaption>Design proof scores</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Case</TableHead>
            <TableHead>Score</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>sample-case</TableCell>
            <TableCell>0.92</TableCell>
          </TableRow>
          <TableRow data-state="selected">
            <TableCell>selected-case</TableCell>
            <TableCell>0.88</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("Design proof root element is missing");

createRoot(container).render(
  <StrictMode>
    <SharedDesignProvider {...providerProps}>
      <ConfirmationProvider>
        <ProofFixture />
        <Toaster />
      </ConfirmationProvider>
    </SharedDesignProvider>
  </StrictMode>,
);
