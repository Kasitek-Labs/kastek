import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CoreContext } from "../context.js";
import { ApiError } from "../error.js";
import { extractUser, resolveActiveOrgId } from "../identity/session.js";
import { requireMember } from "../services/orgs.js";
import { billingEnforcementEnabled, requireCapability } from "../services/billing.js";
import {
  generateCaptionDrafts,
  transcribeCaptionDirection,
} from "../services/caption-assist.js";

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

async function scope(request: FastifyRequest, context: CoreContext) {
  const user = await extractUser(request, context);
  const orgId = await resolveActiveOrgId(request, context, user.id);
  await requireMember(context.pool, orgId, user.id);
  if (billingEnforcementEnabled())
    await requireCapability(context.pool, orgId, "feature.content.manage");
  return { user, orgId };
}

function body(request: FastifyRequest): Record<string, unknown> {
  const value = request.body;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ApiError(400, "bad_request", "Invalid caption request");
  return value as Record<string, unknown>;
}

function idempotencyKey(request: FastifyRequest): string | undefined {
  const value = request.headers["idempotency-key"];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

export function registerCaptionAssistRoutes(
  app: FastifyInstance,
  context: CoreContext,
): void {
  app.post("/api/caption-assist/generate", async request => {
    const { orgId } = await scope(request, context);
    const input = body(request);
    const result = await generateCaptionDrafts(context, orgId, input, {
      operationKey: idempotencyKey(request),
      log: request.log,
    });
    request.log.info(
      {
        event: "caption_assist.generated",
        orgId,
        mode: input.mode === "tailor" ? "tailor" : "base",
        provider: result.provider,
        captions: result.captions.length,
        billing: result.billing
          ? {
              status: result.billing.status,
              reference: result.billing.reference,
              reservationId: result.billing.reservationId,
              providerCostMicroUsd: result.billing.providerCostMicroUsd,
              billedMicroUsd: result.billing.billedMicroUsd,
              chargedMicroUsd: result.billing.chargedMicroUsd,
              shortfallMicroUsd: result.billing.shortfallMicroUsd,
              markupBps: result.billing.markupBps,
              costSource: result.billing.costSource,
              settlementMethod: result.billing.settlementMethod,
              reconciliationRequired: result.billing.reconciliationRequired,
            }
          : null,
      },
      "Caption assistant generated captions",
    );
    return { captions: result.captions, provider: result.provider };
  });

  app.post("/api/caption-assist/transcribe", async request => {
    const { orgId } = await scope(request, context);
    if (!request.isMultipart())
      throw new ApiError(400, "bad_request", "Send an audio recording");
    const file = await request.file({ limits: { fileSize: MAX_AUDIO_BYTES, files: 1 } });
    if (!file) throw new ApiError(400, "bad_request", "Record a direction first");
    if (!/^audio\//i.test(file.mimetype))
      throw new ApiError(400, "bad_request", "Unsupported audio recording");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of file.file) {
      const buffer = Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX_AUDIO_BYTES)
        throw new ApiError(400, "bad_request", "The recording is too long");
      chunks.push(buffer);
    }
    const transcript = await transcribeCaptionDirection(
      context,
      Buffer.concat(chunks),
      file.mimetype,
    );
    request.log.info(
      { event: "caption_assist.transcribed", orgId, bytes: size, mimeType: file.mimetype },
      "Caption direction transcribed",
    );
    return { transcript };
  });
}
