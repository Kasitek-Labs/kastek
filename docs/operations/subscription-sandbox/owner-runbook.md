# Subscription sandbox owner runbook (8.1, 8.2)

Recorded 2027-01-01. This is the concise walkthrough and production setup
record for the subscription rollout. It does not replace the canonical
billing production rollout runbook
(`products/growth/docs/internal/runbooks/billing-production-rollout.md`) or the
Paystack test-mode readiness record
(`docs/operations/subscription-sandbox/paystack-test-mode-readiness.md`).
No secrets belong in this file or in git.

Current build heads at this record:

- `kastek`: `2c19bfb4f` (`VERSION` `0.9.11`), subscription sandbox/implementation head including catalog migrations 016/020, Growth enforcement and channel-capacity admission, hosted Paystack test-mode journey, Agency test alignment, Core identity organisation bridge registration and route-contract fixture
- `agents`: `3407172d4eb5` (unavailable Nexus catalog documentation and migration 020 handoff)
- `runtime`: `915290a930e06bc312b5948bc39a204069cc4f70`

The last executed hosted test-mode journey evidence is read-only verified by
`infra/subscription-sandbox/sandbox.sh hosted-journey-check` and recorded in
[`paystack-test-mode-readiness.md`](paystack-test-mode-readiness.md).

Local runtime secrets live only in ignored
`kastek/.runtime/subscription-sandbox/env` (mode `0600`); Ory clients are in
ignored `.runtime/subscription-sandbox/identity-clients-report.json`. Never
copy runtime credentials into documentation.

## 8.1 Local walkthrough

### Start and health

Use Node 24 explicitly (`/home/enoch/.nvm/versions/node/v24.22.3/bin` is
prepended by the selector):

```sh
cd /home/enoch/aworkspace/kasitek-labs/kastek
source products/growth/scripts/node24.sh
kasitek_use_node24
infra/subscription-sandbox/sandbox.sh migrate-billing
infra/subscription-sandbox/sandbox.sh seed-billing
infra/subscription-sandbox/sandbox.sh apply-billing-plans   # local test plan codes only
infra/subscription-sandbox/sandbox.sh start
infra/subscription-sandbox/sandbox.sh start-identity
infra/subscription-sandbox/sandbox.sh register-identity-clients
infra/subscription-sandbox/sandbox.sh migrate-growth
infra/subscription-sandbox/sandbox.sh migrate-agency
infra/subscription-sandbox/sandbox.sh fixtures
infra/subscription-sandbox/sandbox.sh start-core
infra/subscription-sandbox/sandbox.sh start-console
infra/subscription-sandbox/sandbox.sh health
infra/subscription-sandbox/sandbox.sh health-identity
```

Only start the product APIs needed for the test; use the sandbox database and
billing overrides documented in
[README.md](README.md#product-commands-and-sandbox-isolation). The sandbox
uses disposable `kasitek_subscription_*` databases on PostgreSQL `5433` and
must never reset interactive databases. Never use `sandbox.sh reset` on a
shared environment.

### Local URLs and accounts

| Surface | URL |
| --- | --- |
| Console | `http://127.0.0.1:5180` |
| Growth Core API | `http://127.0.0.1:4000` (`/api/auth/me` returns 401 without a session) |
| Billing API | `http://127.0.0.1:4510` (`/health/live`, `/health/ready`) |
| Mailpit inbox/API | `http://127.0.0.1:8025` |
| Mail capture bridge / Ory courier target | `http://127.0.0.1:4500` |
| Ory auth UI / Kratos / Hydra | `https://localhost:4456`, `https://localhost:4433`, `http://localhost:4444` |
| Nexus Cloud API | `http://127.0.0.1:4160/health` |
| Spectra API | `http://127.0.0.1:4180/health` |
| Vessel/Agency API | `http://127.0.0.1:8090/health` |
| Agent Server API | `http://127.0.0.1:3100/health` by default; use the port in that checkout's runtime env if overridden |
| Paystack test-mode hosted journey | executed 2027-01-01; evidence and repeat procedure in [`paystack-test-mode-readiness.md`](paystack-test-mode-readiness.md) (ephemeral `WHK_755958b7` deleted, shared `WHK_9839f174` restored enabled) |

Fixture accounts are local only: `owner-a@kasitek.test`,
`billing-admin-a@kasitek.test`, `member-a@kasitek.test`,
`owner-b@kasitek.test`, `member-b@kasitek.test`, `partner@kasitek.test` and
`client@kasitek.test`. Use the local password recorded in
`SANDBOX_FIXTURE_PASSWORD` in the ignored runtime env (or the local-only script
default) — do not reuse it anywhere else. The primary acceptance customer
must be created through normal Ory signup, not fixtures.

### Manual customer journey

1. Open `https://localhost:4456/registration`, create a fresh
   `*.kasitek.test` user, confirm the captured verification code in Mailpit
   (`http://127.0.0.1:8025`), verify, and sign in to Console at
   `http://127.0.0.1:5180`.
2. Create the first organization. Invite a `*.kasitek.test` member and read the
   captured invitation mail; the link opens the local app and the invitation
   can be accepted. Check Console shows the owner/member roles and
   cross-organization access is denied.
3. Use the existing trial policy (`kasitek-pro`, 14 days, no new offer) from
   Console or `GET`/`POST /api/billing/trial` with the owner session. A new
   account reports `eligible: true`, starts `trialing`, and a second start
   returns 409. Verify `GET /api/billing/trial` then reports `trial_active`.
4. Use the Paystack test checkout from Console. Paystack test email validation
   rejects `*.kasitek.test`; a hosted-checkout user needs the owner-controlled
   receipt mailbox recorded with
   `sandbox.sh paystack-test-mailbox --email <owner-address>` followed by
   `sandbox.sh restart-mail-bridge`. Ory/application mail for that exact
   address is still captured in Mailpit; Paystack receipts are read directly in
   that real mailbox.
5. Paystack official test card details (published at
   `https://paystack.com/docs/payments/test-payments/`): successful no
   validation `4084 0840 8408 4081` CVV `408`; PIN validation
   `5078 5078 5078 5078 12` CVV `081` PIN `1111`; PIN + OTP
   `5060 6666 6666 6666 666` CVV `123` PIN `1234` OTP `123456`. Use any
   future expiry. Do not paste card data or tokens into chat or docs.
6. Complete one hosted subscription purchase and one hosted credit pack
   purchase. Verify one invoice, one wallet grant/debit effect, correct plan
   access in all four products, email/receipt delivery, duplicate webhook
   idempotency, and a closed-browser completion after a genuine signed HTTPS
   webhook.
7. Exercise plan change/downgrade undo, cancellation at period end,
   reactivation/resubscription, payment-method management link, refund and
   dispute test cases, low/exhausted balance notices, and trial expiry using
   existing worker/test controls. Never edit a balance, counter or subscription
   date to manufacture acceptance.
8. Confirm operator visibility in Admin → Workspace billing (reconciliation
   issues, notices and retry, audit), Billing `/admin/metrics`, and structured
   logs (`billing worker` `queue.item.failed`/`queue.item.completed`,
   `webhook.failed`, `request.failed`, Cloud settlement events, Spectra
   `reconciliation_required`).

Reset only disposable sandbox data when needed:

```sh
infra/subscription-sandbox/sandbox.sh reset
# Re-run migrate-billing, seed-billing, optional apply-billing-plans,
# migrate-growth, migrate-agency and fixtures afterwards.
# reset stops sandbox Core/Console/Billing/mail and clears disposable DBs;
# Ory containers/volumes are retained and must be stopped separately.
```

### Real, simulated and blocked in sandbox

- **Real local stack:** Ory signup/verification/recovery/invitation capture,
  Console OIDC sign-in and provider logout, Billing/Core/Console HTTP and
  browser flows, local Mailpit capture, signed test webhook handling, and
  genuine Paystack-signed HTTPS `ping`/`charge.success`/`subscription.not_renew`/
  `refund.processed` delivery to the isolated sandbox endpoint.
- **Simulated/provider fixtures:** deterministic Paystack, managed model,
  search, caption, grader and publish responses in package tests; locally
  signed `sandbox.sh webhook-test` deliveries are signature/duplicate checks
  only, not genuine Paystack deliveries.
- **Completed real provider checks:** local OpenRouter key-backed managed model
  call, managed Spectra grader, BYOK call with unchanged wallet, and Nexus
  Agent Server target in Spectra (see `remaining-acceptance.md`). Managed search
  external verification is **pending owner provider credential**: the earlier
  keyless adapter was fixture-only, and `sandbox.sh search-readiness` currently
  fails closed (`search-provider-readiness.md`). Owner Gmail screenshot
  confirmed Paystack receipts. Paystack payment-method-update confirmation
  remains a provider-owned limitation (no verified event; no fake event added).
- **Hosted test-mode journey (7.4/7.5, executed 2027-01-01):** the
  owner-controlled receipt mailbox is recorded in ignored `0600` runtime state
  and the mail bridge was restarted. With explicit owner authorization the
  shared dev test endpoint `WHK_9839f174` was paused via the Paystack test API
  for the hosted window, the legacy dashboard Test Webhook URL was left
  unchanged, and a sandbox-only `WHK_755958b7` endpoint plus ephemeral
  quick tunnel received the genuine HTTPS events. Hosted Starter and credit-pack
  purchases, closed-browser fulfillment, duplicate replay, refund (including
  `refund.processed`), Paystack management link and period-end cancellation were
  verified. `WHK_9839f174` was restored enabled and the sandbox endpoint/tunnel
  were removed; see
  [paystack-test-mode-readiness.md](paystack-test-mode-readiness.md) for the
  evidence and run `sandbox.sh hosted-journey-check`. Owner Gmail readback of
  the Paystack receipts remains the only manual follow-up; the legacy dashboard
  endpoint was not changed or deleted.

## 8.2 Production setup and rollback

Production live rollout is an owner-approved gate; no live key, production
deployment or production payment is authorized by sandbox work. Canonical
steps remain in
[`billing-production-rollout.md`](../../../products/growth/docs/internal/runbooks/billing-production-rollout.md).
The concise owner checklist is:

### Production URLs

| Surface | URL |
| --- | --- |
| Console | `https://console.kasitek.co.za` |
| Ripple/Growth web + API | `https://app.kasitek.co.za`, `https://api.kasitek.co.za` |
| Nexus web + Cloud API | `https://nexus.kasitek.co.za`, `https://cloud-api.kasitek.co.za` |
| Spectra web + API | `https://spectra.kasitek.co.za`, `https://spectra-api.kasitek.co.za` |
| Vessel web + Agency API | `https://vessel.kasitek.co.za`, `https://api-tenants.kasitek.co.za` |
| Admin | `https://admin.kasitek.co.za` |
| Ory | `https://auth.kasitek.co.za` |
| Central Billing + live webhook | `https://billing.kasitek.co.za`, `https://billing.kasitek.co.za/webhooks/paystack` |

### Owner setup steps

1. **Provision and secrets.** Create the production Billing database,
   `BILLING_DATABASE_URL`, `BILLING_INTERNAL_SECRET`,
   `BILLING_SNAPSHOT_SECRET`, `KASITEK_ADMIN_SERVICE_SECRET` (32+ bytes each),
   `PAYSTACK_MODE=live`, `PAYSTACK_LIVE_SECRET_KEY` (owner secret store only),
   `BILLING_PUBLIC_URL=https://billing.kasitek.co.za`,
   `BILLING_FREE_PLAN_KEY=kasitek-free`,
   `BILLING_TRIAL_PLAN_KEY=kasitek-pro`, `BILLING_TRIAL_DAYS=14`, and
   `BILLING_RETURN_ORIGINS` covering `https://console.kasitek.co.za`,
   `https://app.kasitek.co.za`, `https://nexus.kasitek.co.za` and
   `https://spectra.kasitek.co.za`. Configure Resend production key/from
   address. Never mix test and live Paystack keys or plan codes.
2. **Build and migrate.** Build/run `node dist/migrate-main.js` once, then
   `seed-main.js` and `apply-plans.js` with the live plan-code JSON; start the
   Billing API and worker; confirm `/health/ready`. Migration 010 has a
   fail-closed legacy-data preflight — if the target has legacy records, use a
   preserving migration and rehearsal instead of resetting it.
3. **Live catalog and Paystack.** Create/confirm live ZAR monthly Starter
   (R499), Pro (R1,299) and Scale (R3,999) plans; set each live plan code on the
   draft plan version through Admin, publish, and verify one active published
   version per plan/currency. The four credit packs map by amount/currency
   (`R249` $10, `R599` $25, `R1,149` $50, `R2,199` $100 micro-USD packs). Keep
   current offers at 0% tax. Existing subscribers remain pinned.
4. **Webhook and returns.** Set the Paystack live webhook to
   `https://billing.kasitek.co.za/webhooks/paystack`, remove/repoint the legacy
   `https://dev-client.kasitek.co.za/api/webhooks/paystack` entry, keep the
   signing secret equal to the live secret key, and verify invalid signatures
   return 401 with no state change. Confirm product/Console return URLs use the
   production origins above.
5. **Ory production CORS.** Before enabling production Console sign-in, add
   `https://console.kasitek.co.za` to allowed origins in the production Hydra
   template/Caddy configuration (the local Hydra file already allows the
   Console loopback origins; the production template currently does not).
6. **Products and managed provider inputs.** Set Billing URL/secrets on Growth,
   Cloud, Spectra and Agency, plus their Ory/Core production clients. Managed
   model/search provider keys are owner-provided, never invented or silently
   unbilled: `CLOUD_OPENROUTER_API_KEY` (and paid/free-credit allowlists),
   `CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY`,
   `CLOUD_SEARCH_PROVIDER` + `CLOUD_SEARCH_API_KEY` (supported Tavily/Brave/Exa
   only; run `sandbox.sh search-readiness` and follow
   `search-provider-readiness.md`; never use a keyless adapter or fetch
   interceptor),
   `SPECTRA_MANAGED_GRADER_API_URL`/`_API_KEY`/`_MODEL`/rates, and Ripple
   provider keys. Missing keys leave the managed path disabled; explicit
   `*_ALLOW_UNBILLED=true` is only for intentional local/self-hosted unbilled
   operation. Vessel bulk templates/agent commands and Nexus human handoff,
   inbox assignment, inbox analytics and crawl-page allowances stay unavailable
   per owner decision (Billing migrations 016 and 020 hide their capability rows
   and roll active offers forward while preserving historical plan versions and
   invoices).
7. **Account approvals and first live checks.** Confirm Paystack live account
   approval and any provider account approvals. Buy Starter with a real card:
   verify one billing account/customer, one paid invoice, active subscription,
   $10.00 AI usage, signed live webhook delivery, duplicate idempotency and
   invalid signature rejection, product entitlement snapshots, then one renewal,
   one refund, one failed payment/grace/recovery and one managed model call.
   Reconcile any issue in Admin and record the live release/commit/plan codes
   in the release record.
8. **Payment-method limitation.** Console/Growth supports opening Paystack's
   hosted subscription management link; no custom card form exists and no
   verified Paystack payment-method-update event is available in this release.
   Confirmation is provider-owned, so `payment_method_updated` remains
   untriggered; do not fabricate a webhook or claim in-app confirmation.

### Rollback

- **Plan/catalog error:** retire the bad plan version and republish the
  previous version in Admin; keep historical invoices/subscriptions pinned.
- **Live checkout stop:** disable/retire active plan versions before changing
  webhook or keys; restore the previous Paystack webhook configuration only
  after checkout is stopped.
- **Deployment error:** restore the prior known-good image/frontend deployment
  and product billing environment; do not restore removed local Growth billing
  implementation or manually edit balances/counters/subscription dates.
- **Data error:** restore the pre-release Billing database backup; use the
  recorded reconciliation/audit evidence for provider-side reconciliation.
- **Sandbox rollback:** `sandbox.sh stop` plus `sandbox.sh stop-identity` and
  `sandbox.sh reset` only on disposable databases; runtime credentials remain
  in ignored `.runtime/subscription-sandbox/`.
