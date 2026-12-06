"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  getWorkspaceChannelsQueryKey,
  useDisconnectWorkspaceChannel,
  useListWorkspaceChannels,
  useSelectWorkspaceChannelLinkedinPage,
  useStartWorkspaceChannelOAuth,
  type AgencyChannelAppProvider,
  type WorkspaceChannelConnection,
} from "@workspace/api-client-react";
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
} from "@kasitek-labs/ui/alert-dialog";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button, buttonVariants } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { toast } from "@/hooks/use-toast";

const CONNECT_BUTTONS: Array<{
  key: string;
  label: string;
  provider: AgencyChannelAppProvider;
  target?: "facebook" | "instagram";
}> = [
  { key: "facebook", label: "Facebook", provider: "meta", target: "facebook" },
  { key: "instagram", label: "Instagram", provider: "instagram" },
  { key: "threads", label: "Threads", provider: "threads" },
  { key: "linkedin", label: "LinkedIn", provider: "linkedin" },
  { key: "tiktok", label: "TikTok", provider: "tiktok" },
  { key: "x", label: "X", provider: "x" },
];

export function WorkspaceChannelsCard() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, isLoading } = useListWorkspaceChannels();
  const startOAuth = useStartWorkspaceChannelOAuth();
  const disconnect = useDisconnectWorkspaceChannel();
  const selectLinkedinPage = useSelectWorkspaceChannelLinkedinPage();

  const [blueskyHandle, setBlueskyHandle] = useState("");
  const [linkedinOrgByConn, setLinkedinOrgByConn] = useState<Record<string, string>>({});
  const [connectError, setConnectError] = useState("");

  useEffect(() => {
    const connected = searchParams.get("channelConnected");
    const err = searchParams.get("channelError");
    const provider = searchParams.get("provider");
    if (!connected && !err) return;
    if (connected) {
      toast({ title: `Connected ${provider || "channel"}` });
      void queryClient.invalidateQueries({ queryKey: getWorkspaceChannelsQueryKey() });
    } else if (err) {
      toast({ title: "Channel connection failed", description: err });
    }
    const next = new URLSearchParams(searchParams);
    next.delete("channelConnected");
    next.delete("channelError");
    next.delete("provider");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, queryClient]);

  async function beginConnect(
    provider: AgencyChannelAppProvider,
    options?: { target?: "facebook" | "instagram"; handle?: string },
  ) {
    setConnectError("");
    try {
      const returnUrl =
        typeof window !== "undefined" ? window.location.pathname : "/settings";
      const res = await startOAuth.mutateAsync({
        provider,
        target: options?.target,
        handle: options?.handle,
        returnUrl,
      });
      if (typeof window !== "undefined") {
        window.location.assign(res.authorizeUrl);
      }
    } catch (reason) {
      setConnectError(
        reason instanceof Error ? reason.message : "Could not start connection flow.",
      );
    }
  }

  async function handleConnectBluesky(event: FormEvent) {
    event.preventDefault();
    if (!blueskyHandle.trim()) return;
    await beginConnect("bluesky", { handle: blueskyHandle.trim() });
  }

  async function handleDisconnect(conn: WorkspaceChannelConnection) {
    try {
      await disconnect.mutateAsync(conn.id);
      await queryClient.invalidateQueries({ queryKey: getWorkspaceChannelsQueryKey() });
      toast({ title: `Disconnected ${conn.displayName}` });
    } catch (reason) {
      toast({
        title: "Could not disconnect channel",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  async function handleSaveLinkedinPage(conn: WorkspaceChannelConnection) {
    const value = (linkedinOrgByConn[conn.id] ?? "").trim();
    try {
      await selectLinkedinPage.mutateAsync({
        id: conn.id,
        organizationId: value || null,
      });
      await queryClient.invalidateQueries({ queryKey: getWorkspaceChannelsQueryKey() });
      toast({ title: value ? "LinkedIn Page updated" : "Switched to personal profile" });
    } catch (reason) {
      toast({
        title: "Could not update LinkedIn Page",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  const configured = data?.configured !== false;
  const connections = data?.connections ?? [];

  return (
    <section
      aria-labelledby="workspace-channels-title"
      className="mt-6 overflow-hidden rounded-lg border border-border bg-card"
    >
      <div className="border-b border-border px-5 py-4 sm:px-6">
        <h2 id="workspace-channels-title" className="text-sm font-semibold">
          Social channels
        </h2>
      </div>

      <div className="space-y-5 px-5 py-5 sm:px-6">
        {!configured ? (
          <p className="text-sm text-muted-foreground">
            Social channel connections are unavailable until Channels service is configured.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {CONNECT_BUTTONS.map((btn) => (
                <Button
                  key={btn.key}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={startOAuth.isPending}
                  onClick={() => void beginConnect(btn.provider, { target: btn.target })}
                >
                  Connect {btn.label}
                </Button>
              ))}
            </div>

            <form onSubmit={handleConnectBluesky} className="flex flex-wrap items-center gap-2">
              <Input
                value={blueskyHandle}
                onChange={(event) => setBlueskyHandle(event.target.value)}
                placeholder="brand.bsky.social"
                aria-label="Bluesky handle"
                className="h-9 max-w-xs"
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={!blueskyHandle.trim() || startOAuth.isPending}
              >
                Connect Bluesky
              </Button>
            </form>

            {connectError ? (
              <p role="alert" className="text-sm text-destructive">
                {connectError}
              </p>
            ) : null}

            {isLoading ? (
              <p role="status" className="text-sm text-muted-foreground">
                Loading channels…
              </p>
            ) : connections.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No social channels connected yet.
              </p>
            ) : (
              <ul className="divide-y divide-border border-t border-border">
                {connections.map((conn) => (
                  <li key={conn.id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{conn.displayName}</span>
                          <Badge variant="outline" className="capitalize">
                            {conn.platform}
                          </Badge>
                          <Badge
                            variant={
                              conn.status === "connected"
                                ? "default"
                                : conn.status === "needs_reauth"
                                  ? "secondary"
                                  : "outline"
                            }
                          >
                            {conn.status === "needs_reauth"
                              ? "Reconnect required"
                              : conn.status}
                          </Badge>
                        </div>
                        {conn.handle ? (
                          <p className="text-xs text-muted-foreground">{conn.handle}</p>
                        ) : null}
                      </div>

                      {conn.status !== "disconnected" ? (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive"
                            >
                              Disconnect
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                Disconnect {conn.displayName}?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                Scheduled posts for this account cannot publish until reconnected.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                className={buttonVariants({ variant: "destructive" })}
                                onClick={() => void handleDisconnect(conn)}
                              >
                                Disconnect
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      ) : null}
                    </div>

                    {conn.platform === "linkedin" && conn.status === "connected" ? (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Input
                          value={
                            linkedinOrgByConn[conn.id] ??
                            (typeof conn.metadata?.organizationId === "string"
                              ? conn.metadata.organizationId
                              : "")
                          }
                          onChange={(event) =>
                            setLinkedinOrgByConn((prev) => ({
                              ...prev,
                              [conn.id]: event.target.value,
                            }))
                          }
                          placeholder="LinkedIn Organization ID (blank = profile)"
                          aria-label="LinkedIn Organization ID"
                          className="h-8 max-w-xs text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={selectLinkedinPage.isPending}
                          onClick={() => void handleSaveLinkedinPage(conn)}
                        >
                          Save Page
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
