import { useState } from "react";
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
  Button,
  Checkbox,
  ConfirmationProvider,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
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
  Toaster,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useConfirmationDialog,
} from "@kasitek-labs/ui";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";

export type SpectraProofAccent = "ripple" | "vessel" | "teal" | "nexus" | "spectra";

export interface SpectraCssProofProps {
  theme?: "light" | "dark";
  accent?: SpectraProofAccent;
  openPortals?: boolean;
}

function ConfirmationProofButtons() {
  const confirmation = useConfirmationDialog();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          void confirmation.confirm({
            title: "Confirm proof action",
            description: "Checks the shared confirmation provider overlay.",
            confirmLabel: "Confirm",
          });
        }}
      >
        Confirm
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          void confirmation.prompt({
            title: "Prompt proof action",
            label: "Name",
            placeholder: "Proof",
            confirmLabel: "Save",
          });
        }}
      >
        Prompt
      </Button>
    </div>
  );
}

export function SpectraCssProof({
  theme = "dark",
  accent = "spectra",
  openPortals = false,
}: SpectraCssProofProps) {
  const [dialogOpen, setDialogOpen] = useState(openPortals);
  const [alertOpen, setAlertOpen] = useState(openPortals);
  const [sheetOpen, setSheetOpen] = useState(openPortals);
  const [selectOpen, setSelectOpen] = useState(openPortals);
  const [menuOpen, setMenuOpen] = useState(openPortals);
  const [tooltipOpen, setTooltipOpen] = useState(openPortals);

  return (
    <SharedDesignProvider
      accent={accent}
      theme={theme}
      className={`spectra-console-root spectra-console-surface${theme === "dark" ? " dark" : ""}`}
    >
      <ConfirmationProvider>
        <main className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">Spectra CSS proof</h1>
              <p className="text-muted-foreground text-sm">Theme: {theme} · Accent: {accent}</p>
            </div>
            <Button type="button">Primary action</Button>
          </header>

          <section className="grid gap-4 rounded-lg border p-4 md:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="proof-input">Input</Label>
              <Input id="proof-input" placeholder="Proof value" defaultValue="Hello" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="proof-select">Select</Label>
              <Select
                open={selectOpen}
                onOpenChange={setSelectOpen}
                defaultValue="one"
              >
                <SelectTrigger id="proof-select">
                  <SelectValue placeholder="Choose" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="one">One</SelectItem>
                  <SelectItem value="two">Two</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="proof-check" defaultChecked />
              <Label htmlFor="proof-check">Checked option</Label>
            </div>
            <div className="flex flex-wrap gap-2">
              <Tooltip open={tooltipOpen} onOpenChange={setTooltipOpen}>
                <TooltipTrigger asChild>
                  <Button type="button" variant="outline">Tooltip trigger</Button>
                </TooltipTrigger>
                <TooltipContent>Shared tooltip content</TooltipContent>
              </Tooltip>
              <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline">Menu trigger</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>Actions</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem>First action</DropdownMenuItem>
                  <DropdownMenuItem>Second action</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </section>

          <section className="flex flex-wrap gap-2">
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button type="button" variant="outline">Open dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Shared dialog</DialogTitle>
                  <DialogDescription>Portal token inheritance proof.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Close</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <AlertDialog open={alertOpen} onOpenChange={setAlertOpen}>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="outline">Open alert</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Shared alert dialog</AlertDialogTitle>
                  <AlertDialogDescription>Destructive confirmation proof.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction>Confirm</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
              <SheetTrigger asChild>
                <Button type="button" variant="outline">Open sheet</Button>
              </SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>Shared sheet</SheetTitle>
                  <SheetDescription>Side panel portal proof.</SheetDescription>
                </SheetHeader>
                <SheetFooter>
                  <Button type="button" variant="outline" onClick={() => setSheetOpen(false)}>Close</Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          </section>

          <section className="grid gap-3 rounded-lg border p-4">
            <Tabs defaultValue="cases">
              <TabsList>
                <TabsTrigger value="cases">Cases</TabsTrigger>
                <TabsTrigger value="evidence">Evidence</TabsTrigger>
              </TabsList>
              <TabsContent value="cases">
                <Table>
                  <TableCaption>Shared table proof</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Case</TableHead>
                      <TableHead>Outcome</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell>Proof case</TableCell>
                      <TableCell>Passed</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </TabsContent>
              <TabsContent value="evidence">
                <p className="text-sm">Evidence panel</p>
              </TabsContent>
            </Tabs>
          </section>

          <section className="rounded-lg border p-4">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">∅</EmptyMedia>
                <EmptyTitle>No proof items</EmptyTitle>
                <EmptyDescription>Shared empty state proof.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline">Add item</Button>
              </EmptyContent>
            </Empty>
          </section>

          <section className="flex flex-wrap gap-2">
            <ConfirmationProofButtons />
          </section>
        </main>
        <Toaster />
      </ConfirmationProvider>
    </SharedDesignProvider>
  );
}
