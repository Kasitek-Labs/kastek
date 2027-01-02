---
title: Ripple caption assistant release record
owner: engineering
last_reviewed: 2026-12-22
---

# Ripple caption assistant release record

Change: inline AI caption generation and per-platform tailoring in the Ripple
Content Studio composer. Implements GitHub issues
[#132](https://github.com/Kasitek-Labs/kasitek/issues/132) and
[#134](https://github.com/Kasitek-Labs/kasitek/issues/134).

Owner: Ripple engineering. Risk: standard because the feature adds server-side
model and optional transcription integrations, but no schema, migration,
publishing or external effect.

Affected services and user surfaces: `kasitek-frontend` Content Studio composer,
Growth API `POST /api/caption-assist/generate` and
`POST /api/caption-assist/transcribe`, and the optional local `faster-whisper`
helper script. Account overrides, Content Studio previews, review and publishing
paths are reused without new write contracts.

Platform release version or release ID: local implementation only. No production
release, deployment, migration or rollout was performed.

API/schema/migration changes: two new authenticated JSON/multipart routes. No
database schema change and no migration. Generation returns caption drafts only;
it does not create posts, publish jobs, schedules or provider effects.

Feature flag or rollout method: no new product flag. Model generation is enabled
when `CAPTION_ASSIST_API_KEY` or `OPENROUTER_API_KEY` is configured. Recorded
direction is enabled by a remote transcription endpoint or the optional local
`CAPTION_ASSIST_WHISPER_MODEL` path. Local non-production environments fall back
to deterministic copy when the model is unavailable.

Analytics events and success metrics: no new Analytics registry event in this
local change. Existing AI usage and model cost accounting remain owned by the
existing model path. A successful generation is an editable draft response, not
a save or publication. Follow-up should decide whether this surface needs a
dedicated product event.

Logs, metrics, dashboards, and alerts: structured `caption_assist.generated` logs
record mode, provider and caption count; `caption_assist.transcribed` records
audio byte count and MIME type. Neither log includes caption text, direction,
transcript, media bytes or credentials. No new dashboard or alert is introduced;
hosted signal validation remains outstanding.

User, API, internal, and operational documentation: the Growth feature map and
Phase 5 marketing API map describe the composer behavior and configuration. This
record captures release decisions.

Validation evidence:

- `pnpm --filter @kasitek/growth typecheck` passed.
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
records remain intact. No migration rollback is required.

Post-release review date: after the first hosted review of model usage, latency,
cost, error rates and transcription availability.
