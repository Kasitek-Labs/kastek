import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CoreContext } from "../context.js";
import { ApiError } from "../error.js";
import type { BillingClient } from "@kasitek-labs/server-support/billing-client";
import {
  captionBillingClient,
  captionBillingConfig,
  captionReference,
  newCaptionOperationKey,
  normalizeCaptionOperationKey,
  parseCaptionProviderUsage,
  pendingCaptionReceipt,
  preflightCaptionGeneration,
  releaseCaptionGeneration,
  reserveCaptionGeneration,
  resolveCaptionCharge,
  resolveCaptionModelPricing,
  settleCaptionGeneration,
  unresolvedCaptionReceipt,
  type CaptionBillingLog,
  type CaptionBillingReceipt,
  type CaptionProviderUsage,
} from "./caption-billing.js";
import {
  captionOperationCaptions,
  captionRequestHash,
  claimCaptionProvider,
  claimCaptionReservation,
  ensureCaptionOperation,
  loadCaptionOperation,
  markCaptionProviderAmbiguous,
  markCaptionProviderFailed,
  markCaptionSettled,
  markCaptionSettlementFailed,
  recordCaptionProviderCompleted,
  storedCaptionSettlementInput,
  type CaptionOperationRow,
} from "./caption-operations.js";
import { readContentMediaBytes } from "./social/media.js";

const run = promisify(execFile);
const MAX_ACCOUNTS = 12;
const MAX_MEDIA = 6;
const MAX_DIRECTION = 1000;
const MAX_CAPTION = 5000;

export type CaptionAssistAccount = {
  accountId?: string;
  handle: string;
  platform: string;
  format?: string;
  captionLimit?: number | null;
  hasCustomCaption?: boolean;
  media?: CaptionAssistMedia[];
  link?: string;
};

export type CaptionAssistMedia = {
  assetId: string;
  name?: string;
  kind?: string;
  altText?: string;
  duration?: string;
};

export type CaptionAssistRequest = {
  mode?: "base" | "tailor";
  baseCaption?: string;
  direction?: string;
  media?: CaptionAssistMedia[];
  accounts?: CaptionAssistAccount[];
  link?: string;
  campaign?: {
    name?: string;
    offer?: string;
    goal?: string;
    audience?: string;
  };
  targetAccountId?: string;
  attempt?: number;
};

export type CaptionAssistDraft = {
  accountId?: string;
  handle?: string;
  platform?: string;
  format?: string;
  caption: string;
  limit?: number | null;
};

export type CaptionAssistConfig = {
  url: string;
  apiKey: string;
  model: string;
};

export function captionAssistConfig(
  env: Record<string, string | undefined>,
): CaptionAssistConfig | null {
  const apiKey =
    env.CAPTION_ASSIST_API_KEY?.trim() ||
    env.OPENROUTER_API_KEY?.trim() ||
    "";
  if (!apiKey) return null;
  const url = (env.CAPTION_ASSIST_API_URL?.trim() || "https://openrouter.ai/api/v1").replace(
    /\/+$/,
    "",
  );
  return {
    url,
    apiKey,
    model: env.CAPTION_ASSIST_MODEL?.trim() || "openai/gpt-4o-mini",
  };
}

function clean(value: unknown, max = MAX_CAPTION): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function parseRequest(value: unknown): CaptionAssistRequest {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ApiError(400, "bad_request", "Invalid caption request");
  const raw = value as Record<string, unknown>;
  const accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
  const media = Array.isArray(raw.media) ? raw.media : [];
  if (accounts.length > MAX_ACCOUNTS)
    throw new ApiError(400, "bad_request", `Select at most ${MAX_ACCOUNTS} accounts`);
  if (media.length > MAX_MEDIA)
    throw new ApiError(400, "bad_request", `Use at most ${MAX_MEDIA} media items`);
  const direction = clean(raw.direction, MAX_DIRECTION);
  const baseCaption = clean(raw.baseCaption);
  const normalizedAccounts: CaptionAssistAccount[] = accounts.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const account = item as Record<string, unknown>;
    const handle = clean(account.handle, 200);
    const platform = clean(account.platform, 40).toUpperCase();
    if (!handle || !platform) return [];
    const accountMedia = Array.isArray(account.media)
      ? account.media.flatMap((entry) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
          const asset = entry as Record<string, unknown>;
          const assetId = clean(asset.assetId, 200);
          if (!assetId) return [];
          return [{
            assetId,
            name: clean(asset.name, 300) || undefined,
            kind: clean(asset.kind, 40) || undefined,
            altText: clean(asset.altText, 500) || undefined,
            duration: clean(asset.duration, 40) || undefined,
          }];
        })
      : undefined;
    return [{
      accountId: clean(account.accountId, 200) || undefined,
      handle,
      platform,
      format: clean(account.format, 80) || "Feed",
      captionLimit:
        typeof account.captionLimit === "number" && Number.isFinite(account.captionLimit)
          ? Math.max(1, Math.trunc(account.captionLimit))
          : undefined,
      hasCustomCaption: account.hasCustomCaption === true,
      media: accountMedia,
      link: clean(account.link, 2000) || undefined,
    }];
  });
  const normalizedMedia: CaptionAssistMedia[] = media.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const asset = item as Record<string, unknown>;
    const assetId = clean(asset.assetId, 200);
    if (!assetId) return [];
    return [{
      assetId,
      name: clean(asset.name, 300) || undefined,
      kind: clean(asset.kind, 40) || undefined,
      altText: clean(asset.altText, 500) || undefined,
      duration: clean(asset.duration, 40) || undefined,
    }];
  });
  return {
    mode: raw.mode === "tailor" ? "tailor" : "base",
    direction: direction || undefined,
    baseCaption: baseCaption || undefined,
    media: normalizedMedia,
    accounts: normalizedAccounts,
    link: clean(raw.link, 2000) || undefined,
    campaign:
      raw.campaign && typeof raw.campaign === "object" && !Array.isArray(raw.campaign)
        ? {
            name: clean((raw.campaign as Record<string, unknown>).name, 200) || undefined,
            offer: clean((raw.campaign as Record<string, unknown>).offer, 800) || undefined,
            goal: clean((raw.campaign as Record<string, unknown>).goal, 800) || undefined,
            audience:
              clean((raw.campaign as Record<string, unknown>).audience, 800) || undefined,
          }
        : undefined,
    targetAccountId: clean(raw.targetAccountId, 200) || undefined,
    attempt:
      typeof raw.attempt === "number" && Number.isFinite(raw.attempt)
        ? Math.max(0, Math.trunc(raw.attempt))
        : 0,
  };
}

function platformLabel(platform: string): string {
  return (
    {
      INSTAGRAM: "Instagram",
      FACEBOOK: "Facebook",
      LINKEDIN: "LinkedIn",
      X: "X",
      THREADS: "Threads",
      BLUESKY: "Bluesky",
      TIKTOK: "TikTok",
    } as Record<string, string>
  )[platform] ?? platform;
}

function sentence(value: string): string {
  const trimmed = value.trim();
  return trimmed ? trimmed[0]!.toUpperCase() + trimmed.slice(1) : "";
}

function hashtags(value: string): string {
  return [...new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 3)
      .filter(
        (word) =>
          !["with", "from", "this", "that", "your", "have", "will", "just", "make", "write", "caption"].includes(word),
      ),
  )]
    .slice(0, 3)
    .map((word) => `#${word}`)
    .join(" ");
}

function limitFor(platform: string, format?: string): number | null {
  if (platform === "TIKTOK" && /photo/i.test(format ?? "")) return 4000;
  return ({
    X: 280,
    THREADS: 500,
    BLUESKY: 300,
    LINKEDIN: 3000,
    TIKTOK: 2200,
    INSTAGRAM: 2200,
    FACEBOOK: 63206,
  } as Record<string, number>)[platform] ?? null;
}

function localDraft(
  request: CaptionAssistRequest,
  account: CaptionAssistAccount | undefined,
  attempt: number,
): CaptionAssistDraft {
  const platform = (account?.platform ?? request.accounts?.[0]?.platform ?? "INSTAGRAM").toUpperCase();
  const format = account?.format ?? "Feed";
  const limit = account?.captionLimit ?? limitFor(platform, format);
  const subject =
    clean(request.direction) ||
    clean(request.baseCaption) ||
    clean(request.campaign?.offer) ||
    clean(request.campaign?.name) ||
    clean(account?.media?.[0]?.altText) ||
    clean(account?.media?.[0]?.name) ||
    clean(request.media?.[0]?.altText) ||
    clean(request.media?.[0]?.name) ||
    "our latest update";
  const detail =
    clean(request.baseCaption) ||
    clean(request.campaign?.offer) ||
    clean(request.campaign?.goal) ||
    clean(account?.media?.[0]?.altText) ||
    clean(account?.media?.[0]?.name) ||
    clean(request.media?.[0]?.altText) ||
    subject;
  const tags = hashtags(`${subject} ${clean(request.campaign?.name)}`);
  const hook = sentence(
    ["", "Fresh from the studio: ", "A little something new: "][attempt % 3]! + subject,
  );
  const cta = ["Save this for later.", "Tell us what you think.", "Tap through to learn more."][attempt % 3]!;
  let caption: string;
  if (platform === "LINKEDIN") caption = `${hook}\n\n${sentence(detail)}\n\n${cta}`;
  else if (platform === "FACEBOOK") caption = `${hook} ${sentence(detail)} ${cta}`;
  else if (["X", "THREADS", "BLUESKY"].includes(platform))
    caption = `${hook} ${cta}${tags ? ` ${tags}` : ""}`;
  else if (platform === "TIKTOK") caption = `${hook} ${cta}${tags ? ` ${tags}` : ""} #fyp`;
  else if (/story|reel/i.test(format)) caption = `${hook} ${cta}`;
  else if (/carousel/i.test(format))
    caption = `${hook}\n\nSwipe for more.\n\n${cta}${tags ? `\n\n${tags}` : ""}`;
  else caption = `${hook}\n\n${sentence(detail)}\n\n${cta}${tags ? `\n\n${tags}` : ""}`;
  const direction = clean(request.direction);
  if (direction && !caption.toLowerCase().includes(direction.toLowerCase()))
    caption = `${caption}\n\n${sentence(direction)}`;
  if (request.link && request.link !== account?.link) caption = `${caption}\n\n${request.link}`;
  if (account?.link) caption = `${caption}\n\n${account.link}`;
  return {
    accountId: account?.accountId,
    handle: account?.handle,
    platform,
    format,
    caption: caption.trim(),
    limit,
  };
}

export function localCaptionDrafts(request: CaptionAssistRequest): CaptionAssistDraft[] {
  const accounts = request.targetAccountId
    ? (request.accounts ?? []).filter((account) => account.accountId === request.targetAccountId)
    : request.accounts ?? [];
  if (request.mode === "tailor") {
    return accounts.map((account) => localDraft(request, account, request.attempt ?? 0));
  }
  const shared = localDraft(request, request.accounts?.[0], request.attempt ?? 0);
  return [{ ...shared, accountId: undefined, handle: undefined }];
}

async function imageParts(
  context: CoreContext,
  orgId: string,
  request: CaptionAssistRequest,
): Promise<Array<{ type: "image_url"; image_url: { url: string } }>> {
  const parts: Array<{ type: "image_url"; image_url: { url: string } }> = [];
  let total = 0;
  for (const media of (request.media ?? []).slice(0, 4)) {
    const asset = await readContentMediaBytes(
      context.pool,
      context.config,
      orgId,
      media.assetId,
    ).catch(() => null);
    if (!asset || !/^image\//i.test(asset.mime_type)) continue;
    if (asset.bytes.length > 5 * 1024 * 1024 || total + asset.bytes.length > 12 * 1024 * 1024)
      continue;
    total += asset.bytes.length;
    parts.push({
      type: "image_url",
      image_url: {
        url: `data:${asset.mime_type};base64,${asset.bytes.toString("base64")}`,
      },
    });
  }
  return parts;
}

function systemPrompt(request: CaptionAssistRequest): string {
  const accounts = (request.accounts ?? [])
    .map(
      (account) =>
        `${account.handle} (${platformLabel(account.platform)}, ${account.format ?? "Feed"}, limit ${account.captionLimit ?? limitFor(account.platform, account.format) ?? "none"}${account.media?.length ? `, media: ${account.media.map((media) => media.altText || media.name || media.assetId).join(" / ")}` : ""}${account.link ? `, link: ${account.link}` : ""})`,
    )
    .join("; ");
  return [
    "You write concise, accurate social media captions for Ripple, a small-business marketing workspace.",
    "Do not invent product facts, prices, offers, dates or account capabilities.",
    "Never name the Ripple software platform in customer-facing copy.",
    "If the supplied context is thin, write a generic caption without naming a specific service, product or claim.",
    "Use the supplied media, caption, campaign context and direction. Keep the requested tone and fit the platform.",
    "Never include credentials or unrelated workspace data.",
    request.mode === "tailor"
      ? `Create one tailored caption per selected account. Return only JSON in the form {"captions":[{"accountId":"...","platform":"...","handle":"...","format":"...","caption":"..."}]}. Include every account exactly once. Accounts: ${accounts || "none"}.`
      : "Write one shared caption that works across the selected accounts. Return only the caption text, with no JSON or explanation.",
  ].join("\n");
}

type PreparedCaptionModelRequest = {
  systemPrompt: string;
  userText: string;
  images: Array<{ type: "image_url"; image_url: { url: string } }>;
  textBytes: number;
};

class CaptionProviderAmbiguousError extends ApiError {
  constructor() {
    super(
      503,
      "caption_provider_ambiguous",
      "Caption assistant provider outcome is ambiguous",
    );
    this.name = "CaptionProviderAmbiguousError";
  }
}

function modeMaxOutputTokens(mode: string): number {
  return mode === "tailor" ? 1800 : 700;
}

async function prepareCaptionModelRequest(
  context: CoreContext,
  orgId: string,
  request: CaptionAssistRequest,
): Promise<PreparedCaptionModelRequest> {
  const images = await imageParts(context, orgId, request);
  const user = [
    `Mode: ${request.mode ?? "base"}`,
    request.baseCaption ? `Current caption: ${request.baseCaption}` : "",
    request.direction ? `Direction: ${request.direction}` : "",
    request.link ? `Link: ${request.link}` : "",
    request.campaign
      ? `Campaign: ${[
          request.campaign.name,
          request.campaign.offer,
          request.campaign.goal,
          request.campaign.audience,
        ].filter(Boolean).join(" · ")}`
      : "",
    request.media?.length
      ? `Media: ${request.media.map((media) => [media.kind, media.name, media.altText].filter(Boolean).join(" / ")).join("; ")}`
      : "",
    request.accounts?.length
      ? `Accounts: ${request.accounts.map((account) => `${account.handle} · ${platformLabel(account.platform)} · ${account.format}`).join("; ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const prompt = systemPrompt(request);
  return {
    systemPrompt: prompt,
    userText: user,
    images,
    textBytes:
      Buffer.byteLength(prompt, "utf8") + Buffer.byteLength(user, "utf8"),
  };
}

async function callCaptionModel(
  context: CoreContext,
  prepared: PreparedCaptionModelRequest,
  config: CaptionAssistConfig,
  request: CaptionAssistRequest,
  model: string,
  maxOutputTokens: number,
): Promise<{ drafts: CaptionAssistDraft[]; usage: CaptionProviderUsage }> {
  const openRouter = (() => {
    try {
      return new URL(config.url).hostname.endsWith("openrouter.ai");
    } catch {
      return false;
    }
  })();
  let response: Response;
  try {
    response = await fetch(`${config.url}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
        "http-referer": context.config.frontendUrl,
        "x-title": "Ripple caption assistant",
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: maxOutputTokens,
        ...(openRouter ? { usage: { include: true } } : {}),
        messages: [
          { role: "system", content: prepared.systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: prepared.userText },
              ...prepared.images,
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new CaptionProviderAmbiguousError();
  }
  if (!response.ok) {
    throw new ApiError(
      response.status >= 500 ? 503 : 502,
      "caption_assist_unavailable",
      "Caption assistant is unavailable",
    );
  }
  const payload = (await response.json().catch(() => null)) as
    | {
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: unknown;
        model?: unknown;
      }
    | null;
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim())
    throw new ApiError(502, "caption_assist_invalid", "Caption assistant returned no caption");
  const usage = parseCaptionProviderUsage(payload);
  if (request.mode !== "tailor") {
    return {
      drafts: [{ caption: content.trim().slice(0, MAX_CAPTION) }],
      usage,
    };
  }
  try {
    const parsed = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, "")) as {
      captions?: Array<Record<string, unknown>>;
    };
    const drafts = (parsed.captions ?? []).flatMap((item, index) => {
      const caption = clean(item.caption);
      if (!caption) return [];
      const requested = request.accounts ?? [];
      const account =
        requested.find((entry) => entry.accountId === item.accountId) ??
        requested.find(
          (entry) =>
            entry.handle === item.handle ||
            entry.platform === String(item.platform ?? "").toUpperCase(),
        ) ??
        requested[index];
      return [{
        accountId: account?.accountId,
        handle: account?.handle,
        platform: account?.platform,
        format: account?.format,
        caption,
        limit: account?.captionLimit ?? limitFor(account?.platform ?? "", account?.format),
      }];
    });
    if (drafts.length) return { drafts, usage };
  } catch {
    // Fall through to the deterministic form below.
  }
  return { drafts: localCaptionDrafts(request), usage };
}

interface ManagedCaptionContext {
  context: CoreContext;
  orgId: string;
  request: CaptionAssistRequest;
  requestHash: string;
  billingClient: BillingClient;
  providerConfig: CaptionAssistConfig | null;
  log?: CaptionBillingLog;
  prepared?: PreparedCaptionModelRequest;
}

type CaptionGenerationResult = {
  captions: CaptionAssistDraft[];
  provider: "model" | "local";
  billing?: CaptionBillingReceipt;
};

function captionsFromOperation(row: CaptionOperationRow): CaptionAssistDraft[] {
  const captions = captionOperationCaptions(row);
  if (!captions) {
    throw new ApiError(
      500,
      "internal_error",
      "Caption generation result is unavailable",
    );
  }
  return captions as CaptionAssistDraft[];
}

function resultFromOperation(
  row: CaptionOperationRow,
  billing?: CaptionBillingReceipt,
): CaptionGenerationResult {
  const receipt = billing ?? row.receipt ?? undefined;
  return {
    captions: captionsFromOperation(row),
    provider: "model",
    ...(receipt ? { billing: receipt } : {}),
  };
}

function pendingReceiptForRow(
  row: CaptionOperationRow,
): CaptionBillingReceipt {
  if (
    !row.reservationId ||
    !row.reservedMicroUsd ||
    !row.providerUsage ||
    row.providerCostMicroUsd === null ||
    row.billedMicroUsd === null ||
    (row.costSource !== "provider_reported_cost" &&
      row.costSource !== "configured_token_rates")
  ) {
    throw new ApiError(
      500,
      "internal_error",
      "Caption settlement state is incomplete",
    );
  }
  return pendingCaptionReceipt({
    reference: row.reference,
    reservationId: row.reservationId,
    reservedMicroUsd: row.reservedMicroUsd,
    pricingBasis: row.pricingBasis,
    usage: row.providerUsage,
    baseMicroUsd: BigInt(row.providerCostMicroUsd),
    billedMicroUsd: BigInt(row.billedMicroUsd),
    costSource: row.costSource,
  });
}

async function attemptCaptionSettlement(
  row: CaptionOperationRow,
  ctx: ManagedCaptionContext,
  throwOnFailure: boolean,
): Promise<CaptionGenerationResult> {
  try {
    const settled = await settleCaptionGeneration({
      ...storedCaptionSettlementInput(row, ctx.billingClient),
      log: ctx.log,
    });
    await markCaptionSettled(
      ctx.context.pool,
      row.id,
      settled.receipt,
      settled.settlementMethod,
    );
    return resultFromOperation(row, settled.receipt);
  } catch (error) {
    const message = error instanceof Error ? error.message : "settlement failed";
    await markCaptionSettlementFailed(ctx.context.pool, row.id, message);
    if (throwOnFailure) throw error;
    return resultFromOperation(row, pendingReceiptForRow(row));
  }
}

async function releaseBestEffort(
  row: CaptionOperationRow,
  ctx: ManagedCaptionContext,
  reason: string,
): Promise<void> {
  if (!row.reservationId) return;
  try {
    await releaseCaptionGeneration(
      {
        client: ctx.billingClient,
        orgId: row.orgId,
        operationKey: row.operationKey,
        reference: row.reference,
        reservationId: row.reservationId,
      },
      reason,
      ctx.log,
    );
  } catch {
    // The durable operation records the provider outcome; an unreleased hold
    // still expires under Billing's reservation TTL.
  }
}

async function preparedForContext(
  ctx: ManagedCaptionContext,
): Promise<PreparedCaptionModelRequest> {
  if (!ctx.prepared) {
    ctx.prepared = await prepareCaptionModelRequest(
      ctx.context,
      ctx.orgId,
      ctx.request,
    );
  }
  return ctx.prepared;
}

async function runCaptionProvider(
  row: CaptionOperationRow,
  ctx: ManagedCaptionContext,
): Promise<CaptionGenerationResult> {
  const providerConfig = ctx.providerConfig;
  if (!providerConfig) {
    throw new ApiError(
      503,
      "caption_assist_unavailable",
      "Caption assistant is unavailable",
    );
  }
  const prepared = await preparedForContext(ctx);
  const configuredMaxOutput = Number(row.pricingBasis.requestMaxOutputTokens);
  const maxOutputTokens =
    Number.isSafeInteger(configuredMaxOutput) && configuredMaxOutput > 0
      ? configuredMaxOutput
      : modeMaxOutputTokens(row.mode);
  let outcome: { drafts: CaptionAssistDraft[]; usage: CaptionProviderUsage };
  try {
    outcome = await callCaptionModel(
      ctx.context,
      prepared,
      providerConfig,
      ctx.request,
      row.model,
      maxOutputTokens,
    );
  } catch (error) {
    if (error instanceof CaptionProviderAmbiguousError) {
      await markCaptionProviderAmbiguous(
        ctx.context.pool,
        row.id,
        error.message,
      );
      ctx.log?.error?.(
        {
          event: "caption_assist.provider_ambiguous",
          orgId: row.orgId,
          reference: row.reference,
          reservationId: row.reservationId,
        },
        "Caption provider outcome is ambiguous",
      );
      throw new ApiError(
        503,
        "caption_provider_ambiguous",
        "Caption assistant provider outcome is ambiguous and requires reconciliation. Start a new request with a new Idempotency-Key.",
      );
    }
    const failureCode =
      error instanceof ApiError ? error.code : "provider_failed";
    await markCaptionProviderFailed(ctx.context.pool, row.id, failureCode);
    await releaseBestEffort(row, ctx, failureCode);
    if (ctx.context.config.environment === "production") throw error;
    return { captions: localCaptionDrafts(ctx.request), provider: "local" };
  }
  const providerResult = { captions: outcome.drafts };
  const charge = resolveCaptionCharge(outcome.usage, row.pricingBasis);
  if (!charge.resolved) {
    const receipt = unresolvedCaptionReceipt({
      reference: row.reference,
      reservationId: row.reservationId,
      reservedMicroUsd: row.reservedMicroUsd ?? row.reserveMicroUsd,
      pricingBasis: row.pricingBasis,
      usage: outcome.usage,
    });
    const updated = await recordCaptionProviderCompleted(
      ctx.context.pool,
      row.id,
      {
        providerResult,
        providerUsage: outcome.usage,
        providerCostMicroUsd: null,
        billedMicroUsd: null,
        costSource: "unresolved_usage",
        resolved: false,
        receipt,
      },
    );
    if (!updated) {
      throw new ApiError(
        500,
        "internal_error",
        "Caption operation state changed while recording provider usage",
      );
    }
    await releaseBestEffort(updated, ctx, "unresolved_usage");
    ctx.log?.error?.(
      {
        event: "caption_assist.billing_cost_unresolved",
        orgId: row.orgId,
        reference: row.reference,
        reservationId: row.reservationId,
        reconciliationRequired: true,
        costSource: "unresolved_usage",
      },
      "Caption generation completed without measurable provider usage; reconciliation required",
    );
    return resultFromOperation(updated, receipt);
  }
  const updated = await recordCaptionProviderCompleted(
    ctx.context.pool,
    row.id,
    {
      providerResult,
      providerUsage: outcome.usage,
      providerCostMicroUsd: charge.baseMicroUsd.toString(),
      billedMicroUsd: charge.billedMicroUsd.toString(),
      costSource: charge.costSource,
      resolved: true,
      receipt: null,
    },
  );
  if (!updated) {
    throw new ApiError(
      500,
      "internal_error",
      "Caption operation state changed while recording provider usage",
    );
  }
  return attemptCaptionSettlement(updated, ctx, true);
}

async function handleCaptionOperation(
  row: CaptionOperationRow,
  ctx: ManagedCaptionContext,
): Promise<CaptionGenerationResult> {
  if (row.requestHash !== ctx.requestHash) {
    throw new ApiError(
      409,
      "caption_request_conflict",
      "This Idempotency-Key was already used with a different caption request",
    );
  }
  switch (row.status) {
    case "SETTLED":
    case "UNRESOLVED_COST":
      return resultFromOperation(row, row.receipt ?? undefined);
    case "SETTLEMENT_PENDING":
      return attemptCaptionSettlement(row, ctx, false);
    case "PROVIDER_AMBIGUOUS":
      throw new ApiError(
        409,
        "caption_provider_ambiguous",
        "This caption request has an ambiguous provider outcome and requires reconciliation. Start a new request with a new Idempotency-Key.",
      );
    case "RELEASED":
      throw new ApiError(
        409,
        "caption_request_replayed",
        "This caption request has already been processed. Start a new request with a new Idempotency-Key.",
      );
    case "PROVIDER_IN_FLIGHT": {
      const started =
        row.providerStartedAt?.getTime() ?? row.updatedAt.getTime();
      if (Date.now() - started > 60_000) {
        await markCaptionProviderAmbiguous(
          ctx.context.pool,
          row.id,
          "provider_outcome_ambiguous",
        );
        throw new ApiError(
          409,
          "caption_provider_ambiguous",
          "This caption request has an ambiguous provider outcome and requires reconciliation. Start a new request with a new Idempotency-Key.",
        );
      }
      throw new ApiError(
        409,
        "caption_request_in_progress",
        "This caption request is already in progress.",
      );
    }
    case "RESERVED": {
      if (!ctx.providerConfig) {
        throw new ApiError(
          503,
          "caption_assist_unavailable",
          "Caption assistant is unavailable",
        );
      }
      const claimed = await claimCaptionProvider(ctx.context.pool, row.id);
      if (!claimed) {
        const latest = await loadCaptionOperation(
          ctx.context.pool,
          row.orgId,
          row.operationKey,
        );
        if (!latest) {
          throw new ApiError(
            500,
            "internal_error",
            "Caption operation disappeared",
          );
        }
        return handleCaptionOperation(latest, ctx);
      }
      return runCaptionProvider(claimed, ctx);
    }
    case "CREATED": {
      if (!ctx.providerConfig) {
        throw new ApiError(
          503,
          "caption_assist_unavailable",
          "Caption assistant is unavailable",
        );
      }
      const reservation = await reserveCaptionGeneration({
        client: ctx.billingClient,
        orgId: row.orgId,
        operationKey: row.operationKey,
        reference: row.reference,
        amountMicroUsd: BigInt(row.reserveMicroUsd),
        pricingBasis: row.pricingBasis,
        mode: row.mode,
        model: row.model,
        log: ctx.log,
      });
      const claimed = await claimCaptionReservation(
        ctx.context.pool,
        row.id,
        reservation.reservationId,
        reservation.reservedMicroUsd,
      );
      if (!claimed) {
        const latest = await loadCaptionOperation(
          ctx.context.pool,
          row.orgId,
          row.operationKey,
        );
        if (!latest) {
          throw new ApiError(
            500,
            "internal_error",
            "Caption operation disappeared",
          );
        }
        return handleCaptionOperation(latest, ctx);
      }
      return handleCaptionOperation(claimed, ctx);
    }
    default:
      throw new ApiError(
        500,
        "internal_error",
        "Caption operation state is invalid",
      );
  }
}

export async function generateCaptionDrafts(
  context: CoreContext,
  orgId: string,
  input: unknown,
  options: { operationKey?: string; log?: CaptionBillingLog } = {},
): Promise<CaptionGenerationResult> {
  const request = parseRequest(input);
  const operationKey =
    options.operationKey === undefined
      ? undefined
      : normalizeCaptionOperationKey(options.operationKey);
  const billingClient = captionBillingClient(context.config.env);
  if (billingClient) {
    const requestHash = captionRequestHash(request);
    if (operationKey) {
      const existing = await loadCaptionOperation(
        context.pool,
        orgId,
        operationKey,
      );
      if (existing) {
        return handleCaptionOperation(existing, {
          context,
          orgId,
          request,
          requestHash,
          billingClient,
          providerConfig: captionAssistConfig(context.config.env),
          log: options.log,
        });
      }
    }
    const providerConfig = captionAssistConfig(context.config.env);
    if (!providerConfig) {
      return { captions: localCaptionDrafts(request), provider: "local" };
    }
    const billingConfig = captionBillingConfig(context.config.env);
    const pricing = resolveCaptionModelPricing(
      billingConfig,
      providerConfig.model,
    );
    const prepared = await prepareCaptionModelRequest(context, orgId, request);
    const preflight = preflightCaptionGeneration({
      pricing,
      markupBps: billingConfig.markupBps,
      mode: request.mode ?? "base",
      textBytes: prepared.textBytes,
      imageCount: prepared.images.length,
    });
    const finalOperationKey = operationKey ?? newCaptionOperationKey();
    const reference = captionReference(orgId, finalOperationKey);
    const ensured = await ensureCaptionOperation(context.pool, {
      orgId,
      operationKey: finalOperationKey,
      reference,
      requestHash,
      mode: request.mode ?? "base",
      model: providerConfig.model,
      pricingBasis: preflight.pricingBasis,
      reserveMicroUsd: preflight.reservedMicroUsd.toString(),
    });
    return handleCaptionOperation(ensured.operation, {
      context,
      orgId,
      request,
      requestHash,
      billingClient,
      providerConfig,
      log: options.log,
      prepared,
    });
  }
  const config = captionAssistConfig(context.config.env);
  if (!config) return { captions: localCaptionDrafts(request), provider: "local" };
  try {
    const prepared = await prepareCaptionModelRequest(context, orgId, request);
    const outcome = await callCaptionModel(
      context,
      prepared,
      config,
      request,
      config.model,
      modeMaxOutputTokens(request.mode ?? "base"),
    );
    return { captions: outcome.drafts, provider: "model" };
  } catch (error) {
    if (context.config.environment === "production") throw error;
    return { captions: localCaptionDrafts(request), provider: "local" };
  }
}

export async function transcribeCaptionDirection(
  context: CoreContext,
  bytes: Buffer,
  mimeType: string,
): Promise<string> {
  // Transcription funding is unresolved: existing policy documents the old
  // audio path as retired and leaves credit treatment open. Keep remote and
  // local transcription separate and unmetered until the owner decides.
  if (!bytes.length) throw new ApiError(400, "bad_request", "Record a direction first");
  const remoteUrl = context.config.env.CAPTION_ASSIST_TRANSCRIBE_URL?.trim();
  const apiKey = context.config.env.CAPTION_ASSIST_TRANSCRIBE_API_KEY?.trim();
  if (remoteUrl && apiKey) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mimeType || "audio/webm" }), "direction.webm");
    form.append(
      "model",
      context.config.env.CAPTION_ASSIST_TRANSCRIBE_MODEL?.trim() || "whisper-1",
    );
    const response = await fetch(remoteUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null);
    if (!response?.ok)
      throw new ApiError(503, "caption_transcription_unavailable", "Voice direction is unavailable");
    const result = (await response.json().catch(() => null)) as { text?: unknown } | null;
    const transcript = typeof result?.text === "string" ? result.text.trim() : "";
    if (!transcript) throw new ApiError(422, "caption_transcription_empty", "No speech was detected");
    return transcript;
  }
  const whisperModel = context.config.env.CAPTION_ASSIST_WHISPER_MODEL?.trim();
  if (!whisperModel)
    throw new ApiError(503, "caption_transcription_unavailable", "Voice direction is not configured");
  const dir = await mkdtemp(join(tmpdir(), "ripple-caption-"));
  const extension = mimeType.includes("wav")
    ? ".wav"
    : mimeType.includes("mpeg")
      ? ".mp3"
      : mimeType.includes("ogg")
        ? ".ogg"
        : ".webm";
  const file = join(dir, `direction${extension}`);
  try {
    await writeFile(file, bytes);
    const script = fileURLToPath(new URL("../../scripts/transcribe-direction.py", import.meta.url));
    const { stdout } = await run(
      context.config.env.CAPTION_ASSIST_PYTHON?.trim() || "python3",
      [script, whisperModel, file],
      { timeout: 90_000, maxBuffer: 256 * 1024 },
    );
    const result = JSON.parse(stdout) as { text?: unknown };
    const transcript = typeof result.text === "string" ? result.text.trim() : "";
    if (!transcript) throw new ApiError(422, "caption_transcription_empty", "No speech was detected");
    return transcript;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, "caption_transcription_unavailable", "Voice direction is unavailable");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
