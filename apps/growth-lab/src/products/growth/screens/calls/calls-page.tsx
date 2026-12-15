import * as React from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { CallsScreen, type CallDialValues, type SharedCall } from "@kasitek-labs/ui/screens/calls";

import { growthCalls, growthContacts, type GrowthCall } from "../../data/growth-data";

/**
 * Lab Calls adapter: seeded demo calls simulated against the shared
 * @kasitek-labs/ui CallsScreen (the same screen production Growth renders
 * through its provider/WebRTC adapter). Starting/ending calls mutate
 * local fixtures only, mirroring the previous Lab calls page.
 */
export function CallsPage() {
  const navigate = useNavigate();
  const [calls, setCalls] = React.useState<GrowthCall[]>(growthCalls);

  const sharedCalls: SharedCall[] = calls.map((call) => ({
    id: call.id,
    customerName: call.customerName,
    phone: call.phone,
    direction: call.direction,
    status: call.status,
    agent: call.agent,
    connection: call.connection,
    startedAt: call.startedAt,
    durationSeconds: call.durationSeconds,
    notes: call.notes,
  }));

  function startCall(values: CallDialValues) {
    const contact = growthContacts.find((item) => item.id === values.contactId) ??
      growthContacts.find((item) => item.name === values.contactName);
    const call: GrowthCall = {
      id: `call_${Date.now()}`,
      customerName: contact?.name ?? values.contactName ?? "Unknown contact",
      phone: values.phone || contact?.phone || "",
      direction: "OUTBOUND",
      status: "ACTIVE",
      agent: "You",
      connection: values.connectionLabel || "Business phone",
      startedAt: new Date().toISOString(),
      durationSeconds: 0,
      notes: "Call started from the lab.",
    };
    setCalls((current) => [call, ...current]);
    toast.success(`Calling ${call.customerName}…`);
  }

  function endCall(call: SharedCall) {
    setCalls((current) =>
      current.map((item) =>
        item.id === call.id ? { ...item, status: "COMPLETED" as const, durationSeconds: 64 } : item,
      ),
    );
    toast.success("Call ended.");
  }

  return (
    <CallsScreen
      calls={sharedCalls}
      contacts={growthContacts.map((contact) => ({
        id: contact.id,
        name: contact.name,
        phone: contact.phone,
      }))}
      connections={[
        { id: "Business phone", label: "Business phone" },
        { id: "WhatsApp", label: "WhatsApp" },
      ]}
      onStartCall={startCall}
      onEndCall={endCall}
      onOpenConversation={() => {
        navigate("/inbox");
        toast.info("Opening conversations.");
      }}
    />
  );
}
