---
title: Ripple caption assistant release record
owner: engineering
last_reviewed: 2027-01-01
---

# Ripple caption assistant release record

Change: inline AI caption generation and per-platform tailoring in the Ripple
Content Studio composer, plus managed wallet-funded caption billing, durable
caption operation/settlement recovery, and the approved included voice-direction
transcription policy. Implements GitHub issues
[#132](https://github.com/Kasitek-Labs/kasitek/issues/132) and
[#134](https://github.com/Kasitek-Labs/kasitek/issues/134) and the Ripple review
follow-up.

Owner: Ripple engineering. Risk: standard because the feature adds server-side
model and optional transcription integrations plus a new Growth persistence and
worker recovery path, but no publishing or other external side effect beyond the
existing model/transcription providers.

Affected services and user surfaces: `kasitek-frontend` Content Studio composer,
Growth API `POST /api/caption-assist/generate` and
`POST /api/caption-assist/transcribe`, the Growth `billing-usage-forwarder`
worker, and the optional local `faster-whisper` helper script. Account
overrides, Content Studio previews, review and publishing paths are reused
without new write contracts.

Platform release version or release ID: local implementation only. No production
release, deployment, migration or rollout was performed.

API/schema/migration changes: two new authenticated JSON/multipart routes. The
review follow-up adds Growth migration `20270101120000_caption_generation_operations`
and the `CaptionGenerationOperation` table/Prisma model. Generation still returns
caption drafts only; it does not create posts, publish jobs, schedules or provider
effects. `CaptionGenerationOperation` persists the operation key/reference, normalized
request hash, model pricing basis, reservation identity, provider result/usage,
cost basis, pending settlement, receipts and recovery state.

Feature flag or rollout method: no new product flag. Model generation is enabled
when `CAPTION_ASSIST_API_KEY` or `OPENROUTER_API_KEY` is configured. Managed
caption charging is enabled when central Billing configuration is present and
requires an exact model entry in `CAPTION_ASSIST_MODEL_PRICING_JSON`; missing
model pricing, image pricing or an oversized request rejects before provider I/O.
Unconfigured local/self-hosted operation remains unmetered. Recorded direction is
enabled by a remote transcription endpoint or the optional local
`CAPTION_ASSIST_WHISPER_MODEL` path. Local non-production environments fall back
to deterministic copy when the model is unavailable. Wallet-funded managed AI
uses 15% markup (`1500` bps default; `CAPTION_ASSIST_MARKUP_BPS` is an isolated
override).

Configuration:

```text
CAPTION_ASSIST_MODEL_PRICING_JSON={"openai/gpt-4o-mini":{"inputMicroUsdPerMillion":150000,"outputMicroUsdPerMillion":600000,"imageInputTokens":2000,"maxInputTokens":12000,"maxOutputTokens":1800}}
CAPTION_ASSIST_MARKUP_BPS=1500
```

Each pricing entry is model-specific and validates input/output rates, maximum
input/output tokens and optional conservative per-image input tokens. Preflight
reserves the bounded upper cost derived from the request text bytes, configured
image tokens and capped output budget. Settlement charges measured provider cost
or recorded input/output tokens at the configured model rates. Missing measured
usage remains `unresolved_cost` for reconciliation and is never replaced with an
arbitrary hold-sized debit.

Failure semantics: same-key same-payload retry returns the completed result when
available without repeating provider work; same-key changed payload is rejected.
Settlement failures remain durably `SETTLEMENT_PENDING` and are retried by the
`billing-usage-forwarder` worker (and on same-key retry). Expired Billing
reservations settle natively once under the original reservation identity so
delivered usage is not lost; Billing preserves the expired hold history,
records any charged shortfall without consuming other active holds and rejects
explicitly released holds. Provider timeout/network ambiguity is marked
`PROVIDER_AMBIGUOUS` with reconciliation required and does not repeat provider
work or release the hold automatically. Definitive provider rejection releases
the hold and marks `RELEASED`.

Transcription policy: remote and local voice-direction transcription are included
in the subscription. Neither path debits or reserves wallet credit, and no new
speech price or quota is created. Member/capability checks, multipart/audio
validation, upload size limits and temporary-file cleanup remain in place, and
the transcription operational log includes `orgId` for attribution. Customer BYOK
paths remain exempt from wallet charging.

Analytics events and success metrics: no new Analytics registry event in this
change. Existing AI usage and model cost accounting remain owned by the wallet
ledger and `growth_ai_cost` meter; successful generation is an editable draft
response, not a save or publication. Follow-up should decide whether this surface
needs a dedicated product event.

Logs, metrics, dashboards, and alerts: structured `caption_assist.generated` logs
record mode, provider, caption count and settled/pending/unresolved billing
status with references and bounded cost fields; `caption_assist.transcribed`
records `orgId`, audio byte count and MIME type. Neither log includes caption
text, direction, transcript, media bytes or credentials. Billing recovery logs
structured settlement failures, expired-reservation settlement, unresolved cost
and stale ambiguous operations. No new dashboard or alert is introduced; hosted
signal validation remains outstanding.

User, API, internal, and operational documentation: the Growth feature map,
Phase 5 marketing API map, `.env.example` and this record describe the composer
behavior, configuration, failure semantics and approved transcription/markup
decisions.

Validation evidence:

- `pnpm --filter @kasitek/growth-core typecheck` and build passed on Node 24.
- Migration `20270101120000_caption_generation_operations` applied cleanly to a
  disposable local PostgreSQL database.
- Growth API targeted caption tests passed on Node 24 with that disposable
  database: `19/19` covering pricing validation, preflight bounds and
  image/input rejection, measured/token-rate settlement with exact 15% markup,
  unresolved usage, idempotent replay/conflict, durable settlement retry and
  worker recovery, reservation-expiry native settlement without a usage
  fallback, ambiguous provider timeout, definitive provider failure, stale
  in-flight reconciliation, unmanaged/BYOK exemption and included remote
  transcription.
- `node scripts/verify-internal-docs.mjs` passed after rebuilding the internal
  docs site; `node scripts/check-boundaries.mjs` passed.
- Dashboard `tsc --noEmit` passed.
- Frontend caption-assistant/content unit tests passed (`4` caption tests and
  `14` content tests).
- Growth API caption-assistant tests passed (`5` tests).
- Playwright Content Studio journeys passed for generation, tailoring,
  existing-caption protection, mobile layout and microphone denial (`4` tests).
- Local live API check returned `provider: "model"` with three tailored captions
  aligned to the selected accounts.
- Local recorded direction using ffmpeg-generated speech transcribed to
  `friendly launch post mentioned free delivery.` through `faster-whisper`.
- No publish, schedule or external provider effect occurs during generation.

Rollback or disable plan: remove the web/API artifacts or unset the caption
assistant model and transcription configuration. The composer controls then show
the generation error path; manual captions, existing overrides and all content
records remain intact. The additive caption-operation table can remain in place
without affecting disabled caption generation; removing the worker call stops
recovery. No destructive migration rollback is required.

Post-release review date: after the first hosted review of model usage, latency,
cost, error rates, transcription availability and caption settlement recovery.
