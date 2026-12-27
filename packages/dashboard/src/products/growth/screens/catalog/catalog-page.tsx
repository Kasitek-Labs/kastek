import * as React from "react";
import {
  Check,
  ChevronDown,
  MoreHorizontal,
  Plus,
  Sparkles,
  Trash2,
} from "@/shared/icons";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@kasitek-labs/ui/avatar";
import { Badge } from "@kasitek-labs/ui/badge";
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
  DialogTrigger,
} from "@kasitek-labs/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kasitek-labs/ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@kasitek-labs/ui/empty";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Progress } from "@kasitek-labs/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Separator } from "@kasitek-labs/ui/separator";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { Switch } from "@kasitek-labs/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@kasitek-labs/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@kasitek-labs/ui/table";
import { Textarea } from "@kasitek-labs/ui/textarea";

import { LabPage } from "@/shared/components/lab-page";
import { CampaignStatusBadge } from "@/shared/components/campaign-status-badge";
import type { CampaignStatus } from "@/shared/data/types";
import type { ProductConfig } from "@/shared/products";
import {
  AnalyticsIcon,
  BookingsIcon,
  CallsIcon,
  CampaignsIcon,
  ConnectionsIcon,
  ContactsIcon,
  DevelopersIcon,
  InboxIcon,
  OverviewIcon,
  PostsIcon,
  TemplatesIcon,
} from "@/shared/icons";

function CatalogSection({
  title,
  description,
  wide = false,
  children,
}: {
  title: string;
  description?: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={`lab-glass-card lab-catalog-section${wide ? " col-span-full" : ""}`}>
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {children}
    </section>
  );
}

const swatches = [
  ["canvas", "var(--kt-bg)"],
  ["surface", "var(--kt-surface)"],
  ["surface-2", "var(--kt-hover)"],
  ["line", "var(--kt-line)"],
  ["ink-1", "var(--kt-ink)"],
  ["ink-2", "var(--kt-muted)"],
  ["ink-3", "color-mix(in srgb, var(--kt-muted) 78%, transparent)"],
  ["brand", "var(--kt-accent)"],
  ["success", "var(--kt-green)"],
  ["warning", "var(--kt-warning)"],
  ["danger", "var(--kt-red)"],
  ["info", "var(--kt-info)"],
] as const;

const statuses: CampaignStatus[] = [
  "DRAFT",
  "SCHEDULED",
  "SENDING",
  "PAUSED",
  "COMPLETED",
  "FAILED",
];

const catalogIcons = [
  { label: "Overview", Icon: OverviewIcon },
  { label: "Inbox", Icon: InboxIcon },
  { label: "Calls", Icon: CallsIcon },
  { label: "Contacts", Icon: ContactsIcon },
  { label: "Bookings", Icon: BookingsIcon },
  { label: "Posts", Icon: PostsIcon },
  { label: "Analytics", Icon: AnalyticsIcon },
  { label: "Campaigns", Icon: CampaignsIcon },
  { label: "Templates", Icon: TemplatesIcon },
  { label: "Developers", Icon: DevelopersIcon },
  { label: "Connections", Icon: ConnectionsIcon },
];

export function CatalogPage({ product }: { product: ProductConfig }) {
  const navigate = useNavigate();
  const { confirm } = useConfirmationDialog();
  const [selectValue, setSelectValue] = React.useState("whatsapp");
  const [checked, setChecked] = React.useState(true);
  const [switchOn, setSwitchOn] = React.useState(true);
  const [dialogOpen, setDialogOpen] = React.useState(false);

  return (
    <LabPage
      title="Catalog"
      description="Shared components and states for Growth and Agency."
      actions={
        <Button variant="outline" onClick={() => navigate(product.homeHref)}>
          Open {product.homeLabel}
        </Button>
      }
    >
      <div className="lab-section-grid md:grid-cols-2">
        <CatalogSection title="Colour tokens" description="Theme values used across every product surface." wide>
          <div className="lab-catalog-swatches">
            {swatches.map(([name, value]) => (
              <div key={name} className="lab-catalog-swatch">
                <div className="lab-catalog-swatch-color" style={{ background: value }} />
                <div className="lab-catalog-swatch-label">{name}</div>
              </div>
            ))}
          </div>
        </CatalogSection>

        <CatalogSection title="Typography" description="Geist variable, with a compact UI scale.">
          <div className="lab-catalog-type-row">
            <span style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.035em" }}>Campaigns</span>
            <span>26 / 600</span>
          </div>
          <div className="lab-catalog-type-row">
            <span style={{ fontSize: 18, fontWeight: 600 }}>Section title</span>
            <span>18 / 600</span>
          </div>
          <div className="lab-catalog-type-row">
            <span style={{ fontSize: 14 }}>Body text for product surfaces.</span>
            <span>14 / 400</span>
          </div>
          <div className="lab-catalog-type-row">
            <span style={{ fontSize: 12, color: "var(--kt-muted)" }}>Secondary and metadata.</span>
            <span>12 / 400</span>
          </div>
          <div className="lab-catalog-type-row">
            <span style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.04em", color: "color-mix(in srgb, var(--kt-muted) 78%, transparent)" }}>Label</span>
            <span>11 / 500</span>
          </div>
        </CatalogSection>

        <CatalogSection title="Icons" description="Workspace navigation and product actions.">
          <div className="lab-catalog-icons">
            {catalogIcons.map(({ label, Icon }) => (
              <div key={label} className="lab-catalog-icon">
                <Icon className="size-4 shrink-0" />
                <span>{label}</span>
              </div>
            ))}
          </div>
        </CatalogSection>

        <CatalogSection title="Buttons" description="Primary, outline, ghost, destructive, sizes and states." wide>
          <div className="lab-catalog-stack">
            <div className="lab-catalog-row">
              <Button>New campaign</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Delete</Button>
              <Button variant="link">Link</Button>
            </div>
            <div className="lab-catalog-row">
              <Button size="sm">
                <Plus className="size-3.5" />
                Small
              </Button>
              <Button size="sm" variant="outline" disabled>
                Disabled
              </Button>
              <Button size="sm" loading loadingLabel="Saving…">
                Save
              </Button>
              <Button size="icon" variant="outline" aria-label="Add">
                <Plus className="size-4" />
              </Button>
            </div>
          </div>
        </CatalogSection>

        <CatalogSection title="Inputs" description="Text, multiline, select, checkbox and switch." wide>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="catalog-name">Campaign name</Label>
              <Input id="catalog-name" defaultValue="Spring renewal" />
            </div>
            <div className="space-y-1.5">
              <Label>Channel</Label>
              <Select value={selectValue} onValueChange={setSelectValue}>
                <SelectTrigger className="w-full" aria-label="Channel">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                  <SelectItem value="sms">SMS</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="catalog-note">Note</Label>
              <Textarea id="catalog-note" defaultValue="A short internal note for this campaign." />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="catalog-check"
                checked={checked}
                onCheckedChange={(value) => setChecked(value === true)}
              />
              <Label htmlFor="catalog-check">Send a test message first</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={switchOn} onCheckedChange={setSwitchOn} aria-label="Campaign enabled" />
              <span className="text-sm">Campaign enabled</span>
            </div>
          </div>
        </CatalogSection>

        <CatalogSection title="Badges" description="Neutral, status and metadata." wide>
          <div className="lab-catalog-stack">
            <div className="lab-catalog-row">
              <Badge>Default</Badge>
              <Badge variant="secondary">Secondary</Badge>
              <Badge variant="outline">Outline</Badge>
              <Badge variant="destructive">Destructive</Badge>
            </div>
            <div className="lab-catalog-row">
              {statuses.map((status) => (
                <CampaignStatusBadge key={status} status={status} />
              ))}
            </div>
          </div>
        </CatalogSection>

        <CatalogSection title="Tabs" description="Default segmented tabs from the shared UI.">
          <Tabs defaultValue="overview">
            <TabsList className="w-full">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
              <TabsTrigger value="settings">Settings</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="pt-3 text-xs text-muted-foreground">
              Overview panel content.
            </TabsContent>
            <TabsContent value="activity" className="pt-3 text-xs text-muted-foreground">
              Activity panel content.
            </TabsContent>
            <TabsContent value="settings" className="pt-3 text-xs text-muted-foreground">
              Settings panel content.
            </TabsContent>
          </Tabs>
        </CatalogSection>

        <CatalogSection title="Avatars and progress" description="Identity and completion states.">
          <div className="lab-catalog-row mb-5">
            <Avatar>
              <AvatarImage src="/org-avatar.jpg" alt="" />
              <AvatarFallback>LO</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>EC</AvatarFallback>
            </Avatar>
            <Avatar className="size-10">
              <AvatarFallback>TM</AvatarFallback>
            </Avatar>
          </div>
          <div className="space-y-3">
            <Progress value={24} />
            <Progress value={62} />
            <Progress value={100} />
          </div>
        </CatalogSection>

        <CatalogSection title="Loading" description="Skeleton placeholders for page and list loads.">
          <div className="space-y-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
            <Separator />
            <div className="flex items-center gap-3">
              <Skeleton className="size-9 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            </div>
          </div>
        </CatalogSection>

        <CatalogSection title="Empty state" description="A short title, one line of context, one action." wide>
          <Empty className="border">
            <EmptyMedia variant="icon">
              <Sparkles />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>No campaigns yet</EmptyTitle>
              <EmptyDescription>Create the first campaign for this workspace.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => toast.success("Empty state action.")}>
                <Plus className="size-3.5" />
                New campaign
              </Button>
            </EmptyContent>
          </Empty>
        </CatalogSection>

        <CatalogSection title="Dialogs and confirmations" description="Application dialogs, never browser-native alerts." wide>
          <div className="lab-catalog-row">
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="outline">Open dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Rename campaign</DialogTitle>
                  <DialogDescription>Give the campaign a clearer name.</DialogDescription>
                </DialogHeader>
                <div className="space-y-2">
                  <Label htmlFor="dialog-name">Name</Label>
                  <Input id="dialog-name" defaultValue="Spring renewal" />
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      setDialogOpen(false);
                      toast.success("Campaign renamed — demo only.");
                    }}
                  >
                    Save
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Button
              variant="outline"
              onClick={async () => {
                const confirmed = await confirm({
                  title: "Delete campaign?",
                  description: "This action cannot be undone.",
                  confirmLabel: "Delete",
                  variant: "destructive",
                });
                if (confirmed) toast.success("Confirmed — demo only.");
              }}
            >
              <Trash2 className="size-4" />
              Destructive confirmation
            </Button>
          </div>
        </CatalogSection>

        <CatalogSection title="Toasts" description="Transient feedback for background actions.">
          <div className="lab-catalog-row">
            <Button variant="outline" size="sm" onClick={() => toast.success("Settings saved.")}>
              Success
            </Button>
            <Button variant="outline" size="sm" onClick={() => toast.info("Demo mode is active.")}>
              Info
            </Button>
            <Button variant="outline" size="sm" onClick={() => toast.warning("Connection needs attention.")}>
              Warning
            </Button>
            <Button variant="outline" size="sm" onClick={() => toast.error("Message could not be sent.")}>
              Error
            </Button>
          </div>
        </CatalogSection>

        <CatalogSection title="Dropdown menu" description="Contextual actions in a portal.">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <MoreHorizontal className="size-4" />
                Actions
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => toast.success("Marked complete.")}>
                <Check className="size-4" />
                Mark complete
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => toast.info("Duplicated.")}>
                <Plus className="size-4" />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => toast.error("Delete is demo only.")}>
                <Trash2 className="size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CatalogSection>

        <CatalogSection title="Table" description="Shared table primitives with compact rows." wide>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campaign</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Recipients</TableHead>
                <TableHead>Delivered</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                ["Spring renewal", "COMPLETED", "1,248", "1,196"],
                ["Workshop follow-up", "SENDING", "316", "204"],
                ["April content digest", "DRAFT", "2,410", "0"],
              ].map(([name, status, recipients, delivered]) => (
                <TableRow key={name}>
                  <TableCell className="font-medium">{name}</TableCell>
                  <TableCell>
                    <CampaignStatusBadge status={status as CampaignStatus} />
                  </TableCell>
                  <TableCell className="tabular-nums">{recipients}</TableCell>
                  <TableCell className="tabular-nums">{delivered}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CatalogSection>

        <CatalogSection title="Navigation shortcut" description="The command palette is available everywhere." wide>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))}>
              Open command palette
            </Button>
            <span className="text-xs text-muted-foreground">
              Or press <kbd className="lab-kbd">⌘K</kbd> / <kbd className="lab-kbd">Ctrl K</kbd>
            </span>
          </div>
        </CatalogSection>
      </div>
    </LabPage>
  );
}
