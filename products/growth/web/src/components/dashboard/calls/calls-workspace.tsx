import { Link, useBlocker, useRevalidator } from "react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  PhoneCall,
  Phone,
  MessageCircle,
} from "@/components/ui/interface-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiUrl } from "@/lib/server-api";
import { getPlatformBrandIcon } from "@/lib/platform-icons";
import { cn } from "@/lib/utils";
import { useBrowserCall } from "./use-browser-call";
import { CallsScreen, formatCallDuration } from "@kasitek-labs/ui/screens/calls";
import "@kasitek-labs/ui/page.css";

const WhatsAppIcon = getPlatformBrandIcon("WHATSAPP") ?? MessageCircle;
export type CallRecord = {
  id: string;
  provider: string;
  connectionId: string;
  conversationId: string | null;
  direction: string;
  status: string;
  fromPhone: string;
  toPhone: string;
  agentLabel: string | null;
  connectionLabel: string | null;
  conversationCustomerName: string | null;
  startedAt: string | null;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CallProviderStatus = {
  providers: Array<{
    provider: string;
    configured: boolean;
    browserConfigured?: boolean;
    requiredEnvironment: string[];
  }>;
};

export type VoiceConnection = {
  id: string;
  provider: string;
  displayName: string;
  externalAccountId: string | null;
};

export type CallSummary = {
  days: number;
  summary: {
    totalCalls: number;
    inboundCalls: number;
    outboundCalls: number;
    ringingCalls: number;
    activeCalls: number;
    completedCalls: number;
    missedCalls: number;
    failedCalls: number;
    rejectedCalls: number;
    recentCalls: number;
  };
  trend: Array<{
    day: string;
    total: number;
    inbound: number;
    missed: number;
    completed: number;
  }>;
};

type LoadErrors = Partial<
  Record<"calls" | "summary" | "providers" | "connections", string>
>;
const contact = (call: CallRecord) =>
  call.conversationCustomerName ||
  (call.direction === "INBOUND" ? call.fromPhone : call.toPhone);
const label = (value: string) => value.toLowerCase().replace(/_/g, " ");
const providerLabel = (value: string) =>
  value === "TWILIO"
    ? "Business phone"
    : value === "WHATSAPP"
      ? "WhatsApp"
      : label(value);

/**
 * Production Calls adapter (Plan 03 C4): the shared CallsScreen chrome
 * (same component the Lab renders) backed by real provider data and the
 * Twilio browser-call session. Registration/readiness dialogs, the
 * active-call banner, and navigation blocking stay here as slots.
 */
export function CallsWorkspace({
  initialCalls: loadedCalls,
  summary,
  providers,
  voiceConnections,
  errors = {},
}: {
  initialCalls: CallRecord[];
  summary: CallSummary | null;
  providers: CallProviderStatus | null;
  voiceConnections: VoiceConnection[];
  errors?: LoadErrors;
}) {
  const [previousCalls, setPreviousCalls] = useState(loadedCalls);
  useEffect(() => {
    if (!errors.calls) setPreviousCalls(loadedCalls);
  }, [loadedCalls, errors.calls]);
  const initialCalls = errors.calls ? previousCalls : loadedCalls;
  const revalidator = useRevalidator();
  const browserCall = useBrowserCall(() => {
    void revalidator.revalidate();
  });
  const blocker = useBlocker(browserCall.busy);
  const [dialog, setDialog] = useState<"options" | "register" | "dial" | null>(
    null,
  );
  const [voiceNumber, setVoiceNumber] = useState("");
  const [voiceLabel, setVoiceLabel] = useState("");
  const [setupPending, setSetupPending] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [dialConnection, setDialConnection] = useState(
    voiceConnections[0]?.id || "",
  );
  const [destination, setDestination] = useState("");
  const [dialError, setDialError] = useState("");
  const [localConnection, setLocalConnection] =
    useState<VoiceConnection | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const pendingRegistration = useRef(false);
  const connections = useMemo(
    () =>
      localConnection &&
      !voiceConnections.some((item) => item.id === localConnection.id)
        ? [...voiceConnections, localConnection]
        : voiceConnections,
    [voiceConnections, localConnection],
  );
  const twilio = providers?.providers.find(
    (item) => item.provider === "TWILIO",
  );
  const ready = Boolean(
    twilio?.browserConfigured &&
    connections.length &&
    !errors.connections &&
    !errors.providers,
  );
  const readiness =
    errors.providers || errors.connections
      ? "Status unavailable"
      : ready
        ? "Connected"
        : connections.length
          ? "Browser setup needed"
          : "Not connected";
  useEffect(() => {
    if (!connections.some((item) => item.id === dialConnection))
      setDialConnection(connections[0]?.id || "");
  }, [connections, dialConnection]);

  function open(value: "options" | "register" | "dial", element?: HTMLElement) {
    if (element) opener.current = element;
    setDialog(value);
  }
  async function register() {
    if (pendingRegistration.current) return;
    setSetupError("");
    if (!/^\+[1-9]\d{7,14}$/.test(voiceNumber.trim())) {
      setSetupError("Enter an international number, for example +27115550123.");
      return;
    }
    pendingRegistration.current = true;
    setSetupPending(true);
    try {
      const response = await fetch(
        apiUrl("/api/calls/providers/twilio/connections"),
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phoneNumber: voiceNumber.trim(),
            displayName: voiceLabel.trim() || undefined,
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.error || "Could not register number");
      const connection = payload.connection ?? payload;
      if (connection.id) {
        setLocalConnection({
          id: connection.id,
          provider: "TWILIO",
          displayName: connection.displayName || voiceLabel || voiceNumber,
          externalAccountId: connection.phoneNumber || voiceNumber,
        });
        setDialConnection(connection.id);
      }
      toast.success("Number registered");
      setVoiceNumber("");
      setVoiceLabel("");
      setDialog("options");
      void revalidator.revalidate();
    } catch (error) {
      setSetupError(
        error instanceof Error ? error.message : "Could not register number",
      );
    } finally {
      pendingRegistration.current = false;
      setSetupPending(false);
    }
  }
  function start() {
    setDialError("");
    if (!ready) {
      setDialError("Browser calling is unavailable.");
      return;
    }
    if (!dialConnection) {
      setDialError("Select a business number.");
      return;
    }
    if (!/^\+[1-9]\d{7,14}$/.test(destination.trim())) {
      setDialError("Enter an international number, for example +27115550123.");
      return;
    }
    void browserCall.start(dialConnection, destination.trim());
  }
  const callStateLabel = {
    idle: "Ready",
    microphone: "Requesting microphone",
    connecting: "Connecting",
    active: "Active call",
    ended: "Call ended",
    failed: "Call failed",
  }[browserCall.state];
  const retry = (
    <Button
      size="sm"
      variant="outline"
      disabled={revalidator.state !== "idle"}
      onClick={() => {
        void revalidator.revalidate();
      }}
    >
      {revalidator.state !== "idle" ? "Retrying…" : "Retry"}
    </Button>
  );

  const sharedCalls = initialCalls.map((item) => ({
    id: item.id,
    customerName: contact(item),
    phone: item.direction === "INBOUND" ? item.fromPhone : item.toPhone,
    direction: (item.direction === "INBOUND" ? "INBOUND" : "OUTBOUND") as
      | "INBOUND"
      | "OUTBOUND",
    status: item.status,
    agent: item.agentLabel ?? "",
    connection: item.connectionLabel || providerLabel(item.provider),
    connectionId: item.connectionId || undefined,
    startedAt: item.startedAt || item.createdAt,
    durationSeconds: item.durationSeconds,
    provider: providerLabel(item.provider),
    fromPhone: item.fromPhone,
    toPhone: item.toPhone,
    answeredAt: item.answeredAt,
    endedAt: item.endedAt,
    errorMessage: [item.errorCode, item.errorMessage].filter(Boolean).join(" · ") || null,
    conversationId: item.conversationId,
  }));

  const banner = (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-muted-foreground">
        <Link
          to="/inbox"
          className="flex min-h-8 items-center gap-2 hover:text-foreground"
        >
          <WhatsAppIcon className="size-4 text-emerald-600" />
          WhatsApp · Inbox calling
        </Link>
        <button
          className="flex min-h-8 items-center gap-2 hover:text-foreground"
          onClick={(event) => open("options", event.currentTarget)}
        >
          <Phone className="size-4 text-primary" />
          Business phone · {readiness}
          <span
            className={cn(
              "size-1.5 rounded-full",
              ready ? "bg-status-success" : "bg-muted-foreground",
            )}
          />
        </button>
      </div>
      {browserCall.busy && (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-secondary/50 p-3"
          role="status"
        >
          <span className="flex items-center gap-2 text-sm">
            <PhoneCall className="size-4 text-primary" />
            {callStateLabel} · {destination}
            {browserCall.state === "active" && (
              <span className="tabular-nums">
                {formatCallDuration(browserCall.seconds)}
              </span>
            )}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDialog("dial")}
            >
              Show call
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() =>
                browserCall.state === "active"
                  ? setConfirmEnd(true)
                  : browserCall.end()
              }
            >
              {browserCall.state === "active" ? "End call" : "Cancel call"}
            </Button>
          </div>
        </div>
      )}
      {Object.entries(errors)
        .filter(([, value]) => value)
        .map(([key, value]) => (
          <div
            key={key}
            role="alert"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
          >
            <span>
              {key === "calls"
                ? "Call history"
                : key === "summary"
                  ? "Call summary"
                  : key === "providers"
                    ? "Calling status"
                    : "Business numbers"}
              : {value}
            </span>
            {retry}
          </div>
        ))}
    </>
  );

  const dialogs = (
    <>
      <Dialog
        open={dialog !== null}
        onOpenChange={(value) => {
          if (!value && !setupPending) setDialog(null);
        }}
      >
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
        >
          <DialogTitle>
            {dialog === "register"
              ? "Connect business number"
              : dialog === "dial"
                ? "Business phone call"
                : "New call"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Choose a calling method or register a business number.
          </DialogDescription>
          {dialog === "options" && (
            <div className="space-y-3">
              <button
                className="flex w-full items-center gap-3 rounded-md border border-border p-3 text-left"
                disabled={!ready}
                onClick={() => setDialog("dial")}
              >
                <Phone className="size-5 text-primary" />
                <span className="flex-1 text-sm font-medium">
                  Business phone
                </span>
                <span className="text-xs text-muted-foreground">
                  {readiness}
                </span>
              </button>
              <Button variant="outline" className="w-full" asChild>
                <Link to="/inbox">
                  <WhatsAppIcon className="size-4 text-emerald-600" />
                  WhatsApp calls in Inbox
                </Link>
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => setDialog("register")}
              >
                Connect business number
              </Button>
              {!ready && (
                <p className="text-xs text-muted-foreground">
                  {connections.length
                    ? "The number is registered. Browser calling needs provider configuration."
                    : "Register a Twilio number to use business calling."}{" "}
                  <Link className="underline" to="/connections">
                    Manage connections
                  </Link>
                </p>
              )}
            </div>
          )}
          {dialog === "register" && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void register();
              }}
            >
              <label className="block space-y-2 text-sm">
                <span>Business number</span>
                <Input
                  value={voiceNumber}
                  onChange={(event) => setVoiceNumber(event.target.value)}
                  placeholder="+27115550123"
                  type="tel"
                  autoComplete="tel"
                  disabled={setupPending}
                  aria-invalid={Boolean(setupError)}
                />
              </label>
              <label className="block space-y-2 text-sm">
                <span>Label (optional)</span>
                <Input
                  value={voiceLabel}
                  onChange={(event) => setVoiceLabel(event.target.value)}
                  disabled={setupPending}
                />
              </label>
              {setupError && (
                <p role="alert" className="text-sm text-destructive">
                  {setupError}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={setupPending}
                  onClick={() => setDialog("options")}
                >
                  Back
                </Button>
                <Button disabled={setupPending}>
                  {setupPending ? "Registering…" : "Register number"}
                </Button>
              </div>
            </form>
          )}
          {dialog === "dial" && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                start();
              }}
            >
              <div className="space-y-2">
                <label htmlFor="call-account" className="text-sm">
                  Business number
                </label>
                <Select
                  value={dialConnection}
                  onValueChange={setDialConnection}
                  disabled={browserCall.busy}
                >
                  <SelectTrigger id="call-account" className="w-full">
                    <SelectValue placeholder="Select number" />
                  </SelectTrigger>
                  <SelectContent>
                    {connections.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.displayName}
                        {item.externalAccountId
                          ? ` (${item.externalAccountId})`
                          : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label className="block space-y-2 text-sm">
                <span>Phone number</span>
                <Input
                  type="tel"
                  autoComplete="tel"
                  placeholder="+27115550123"
                  value={destination}
                  onChange={(event) => setDestination(event.target.value)}
                  disabled={browserCall.busy}
                />
              </label>
              <p role="status" className="text-sm text-muted-foreground">
                {callStateLabel}
                {browserCall.state === "active"
                  ? ` · ${formatCallDuration(browserCall.seconds)}`
                  : ""}
              </p>
              {(dialError || browserCall.error) && (
                <p role="alert" className="text-sm text-destructive">
                  {dialError || browserCall.error}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialog(null)}
                >
                  {browserCall.busy ? "Minimize" : "Cancel"}
                </Button>
                {browserCall.busy ? (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() =>
                      browserCall.state === "active"
                        ? setConfirmEnd(true)
                        : browserCall.end()
                    }
                  >
                    {browserCall.state === "active" ? "End call" : "Cancel call"}
                  </Button>
                ) : (
                  <Button type="button" disabled={!ready} onClick={start}>
                    <Phone className="size-4" />
                    Call
                  </Button>
                )}
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={confirmEnd || blocker.state === "blocked"}
        onOpenChange={(value) => {
          if (!value) {
            setConfirmEnd(false);
            if (blocker.state === "blocked") blocker.reset();
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            {blocker.state === "blocked" ? "Leave this call?" : "End call?"}
          </DialogTitle>
          <DialogDescription>
            The current call will be disconnected.
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setConfirmEnd(false);
                if (blocker.state === "blocked") blocker.reset();
              }}
            >
              Keep call
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                browserCall.end();
                setConfirmEnd(false);
                if (blocker.state === "blocked") blocker.proceed();
              }}
            >
              End call
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );

  return (
    <CallsScreen
      calls={sharedCalls}
      onNewCallRequest={(initial) => {
        if (initial?.phone) setDestination(initial.phone);
        open(browserCall.busy ? "dial" : "options");
      }}
      onEndCall={
        browserCall.busy
          ? () =>
              browserCall.state === "active"
                ? setConfirmEnd(true)
                : browserCall.end()
          : undefined
      }
      banner={banner}
      footerNote={
        summary
          ? `${summary.summary.totalCalls} calls in the last ${summary.days} days · History shown: ${initialCalls.length}`
          : undefined
      }
      slots={{ extraDialogs: dialogs }}
    />
  );
}
