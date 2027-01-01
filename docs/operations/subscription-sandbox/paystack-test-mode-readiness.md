# Paystack test-mode readiness (1.2, 7.4, 7.5)

Prepared on 2027-01-01 for the subscription sandbox. This is a local-only,
test-mode readiness record. It does not use live keys, live API endpoints,
production DNS, named tunnels, real money, or production deployments. No
financial module code was changed.

## Current technical status

Readiness command (redacted report written to
`.runtime/subscription-sandbox/paystack-readiness.json`, mode `0600`):

```sh
infra/subscription-sandbox/sandbox.sh paystack-readiness
```

| Check | Result | Evidence |
| --- | --- | --- |
| Sandbox services | pass | Billing `4510` `/health/live` and `/health/ready` 200 and worker process alive; Core `4000` `/api/auth/me` 401; Console `5180` 200; Mailpit `8025` 200; mail bridge `4500` `/health` 200; Kratos/Hydra/bridge/auth UI health 200 |
| Key and mode | pass | `PAYSTACK_MODE=test`, `BILLING_ENVIRONMENT=sandbox`, `PAYSTACK_TEST_SECRET_KEY` prefix `sk_test_` (value never printed), no live key, loopback mail capture, disposable `kasitek_subscription_sandbox` database on port `5433` |
| Published tiers | pass | Free `0`; Starter `49900` ZAR/month → `PLN_pfl9r23gv5bj9c0`; Pro `129900` → `PLN_3ro273orvug3ya6`; Scale `399900` → `PLN_0k5p0t89jtfue7p`, all 0% tax exclusive. Paystack test `GET /plan` read-only check matches code, amount, currency and interval for all three paid tiers |
| Published packs | pass | Four active packs (`kasitek-credits-10usd` `24900` ZAR / `10_000_000` micro-USD, `25usd` `59900` / `25_000_000`, `50usd` `114900` / `50_000_000`, `100usd` `219900` / `100_000_000`), all 0% tax exclusive. Packs are mapped by `transaction/initialize` amount + ZAR currency with no plan code; checkout amounts follow the active pack version |
| Isolated HTTPS webhook route | pass | Dedicated quick tunnel → path-filtered proxy → Billing `POST /webhooks/paystack`. Public invalid-signature delivery returns 401; public non-webhook path returns 404 |
| Sandbox Paystack test webhook endpoint | pass | Test-mode `WHK_755958b7` (“KasiTek Subscription Sandbox (ephemeral)”) created through Paystack's Webhook Endpoints API with 9 Billing-supported events; Paystack-signed `ping` delivered over HTTPS and stored by sandbox Billing (`billing.webhook_events`: `event_type=ping`, `status=ignored`) |
| Sandbox-only routing | owner action pending | Existing shared test endpoint `WHK_9839f174` (“Kasitek”, `https://billing-dev.kasitek.co.za/webhooks/paystack`) is still enabled; the dashboard test webhook URL is not exposed by the API and also receives test events. See owner steps below |
| Receipt mailbox | owner action pending | No owner-controlled mailbox recorded. `@kasitek.test` probe returned HTTP 400 `"email" must be a valid email` from Paystack test API; Mailpit cannot capture Paystack receipts |
| Hosted payment and refund | owner action pending | No fresh product user or hosted checkout exists yet; requires the owner-controlled mailbox and webhook isolation step |

Genuine vs fixture labels:

- **Genuine Paystack-signed delivery:** the Webhook Endpoints API `ping`
  (signed blob from Paystack, delivered over public HTTPS, accepted by sandbox
  Billing). It is not a payment event.
- **Local fixture:** `sandbox.sh webhook-test` and any locally signed fixture
  are signature/duplicate checks only and are not genuine Paystack deliveries.
- **Not yet run:** hosted subscription purchase, hosted credit-pack purchase,
  `charge.success`/`subscription.create`/`refund.processed` delivery, receipt
  email, refund.

## Prepared HTTPS webhook URL

```text
https://champions-dome-award-buying.trycloudflare.com/webhooks/paystack
```

- This is an ephemeral Cloudflare quick tunnel URL owned by the sandbox. It
  does not use a token, named tunnel, account DNS or the existing dev tunnel.
- The public route only exposes `POST /webhooks/paystack`; the proxy on
  `127.0.0.1:4511` rejects every other path/method with 404.
- Current URL: `sandbox.sh webhook-tunnel url`. If the tunnel restarts the URL
  changes: run `sandbox.sh webhook-tunnel start`, then
  `sandbox.sh paystack-webhook ensure --url "$(sandbox.sh webhook-tunnel url)"`,
  and give the new URL to the dashboard owner step below.
- The test-mode webhook endpoint registered by the sandbox is
  `WHK_755958b7` (name `KasiTek Subscription Sandbox (ephemeral)`, 9 events:
  `charge.success`, `subscription.create`, `subscription.not_renew`,
  `subscription.disable`, `invoice.payment_failed`, `refund.processed`,
  `charge.dispute.create`, `charge.dispute.resolve`, `charge.dispute.remind`).
- The existing dev endpoint `WHK_9839f174` was not modified or repurposed.

## Exact Paystack test dashboard steps (owner action)

Paystack test and live webhook settings are separate. Stay in Test Mode.

1. Sign in at `https://dashboard.paystack.com` and confirm the dashboard is in
   **Test Mode** (do not switch to Live Mode).
2. Open **Developers → API configuration** (older layout: **Settings → API Keys
   & Webhooks → API Configuration — Test Mode**).
3. In **Test Webhook URL**, replace the current
   `https://billing-dev.kasitek.co.za/webhooks/paystack` with the prepared URL
   `<prepared-url>` shown above and save.
4. In **Developers → Webhooks**, temporarily pause the existing test endpoint
   `WHK_9839f174` (`Kasitek`, `https://billing-dev.kasitek.co.za/webhooks/paystack`)
   for the sandbox test window. Do not delete it; other work uses that test
   integration. If the owner prefers, the sandbox agent can pause and re-enable
   only this endpoint through the test-mode API once explicitly authorized.
5. After the sandbox purchase/refund verification is complete, restore the Test
   Webhook URL to `https://billing-dev.kasitek.co.za/webhooks/paystack` and
   re-enable `WHK_9839f174`. Then remove the sandbox endpoint:
   `sandbox.sh paystack-webhook delete`, and stop the tunnel:
   `sandbox.sh webhook-tunnel stop`.

Why the dashboard step is still needed: deliveries are additive. The sandbox
endpoint was created successfully with the test key, but Paystack also
delivers test events to the dashboard test webhook URL (not exposed by the
API) and to every other enabled test endpoint. Using only the API endpoint
would duplicate sandbox events into the shared dev deployment.

## Test payment details (official Paystack documentation)

From `https://paystack.com/docs/payments/test-payments/` (retrieved
2027-01-01). Do not invent card numbers; use only Paystack's published test
details:

| Scenario | Card number | Expiry | CVV | Extra |
| --- | --- | --- | --- | --- |
| Successful, no validation (reusable) | `4084 0840 8408 4081` | any future date | `408` | none |
| Successful, PIN validation (reusable) | `5078 5078 5078 5078 12` | any future date | `081` | PIN `1111` |
| Successful, PIN + OTP validation (non-reusable) | `5060 6666 6666 6666 666` | any future date | `123` | PIN `1234`, OTP `123456` |

The first card is the preferred automated browser case (no PIN/OTP). If
Paystack presents a login, captcha or other manual challenge, the journey
needs owner takeover; do not put card data, tokens or secrets in chat.

## Receipt mailbox (owner action)

- `*.kasitek.test` addresses are reserved and rejected by Paystack test API
  (`"email" must be a valid email`). Do not create a fresh `*.test` product user
  for hosted checkout.
- Provide one owner-controlled mailbox address that can receive Paystack
  test-mode receipts. Mailpit cannot intercept Paystack-originated mail.
- After the address is provided:

  ```sh
  infra/subscription-sandbox/sandbox.sh paystack-test-mailbox --email <owner-address>
  infra/subscription-sandbox/sandbox.sh restart-mail-bridge
  ```

  `paystack-test-mailbox` records the address (mode `0600` runtime state) and
  adds the exact address to the local sandbox mail bridge allowlist. Ory and
  application mail for that address is captured locally in Mailpit (the bridge
  never sends externally); Paystack receipts are sent by Paystack directly to
  that real mailbox and must be read there. Mailpit must not be presented as a
  Paystack receipt capture.

## After owner steps: what runs next

1. Register a fresh product user with the owner-controlled mailbox through the
   real Ory/Core signup flow; verify email through captured Mailpit mail.
2. Open Console, create the first organization, and complete one hosted
   subscription checkout and one hosted credit-pack checkout through the
   browser and Paystack hosted page using official test card details.
3. Verify genuine signed HTTPS webhooks (including duplicate delivery),
   browser-closed fulfillment, invoice/receipt email to Mailpit, reference
   match across checkout, invoice, wallet, access and email, and every other
   tier/pack mapping/amount.
4. Trigger a supported test-mode refund through Paystack's refund API (or
   dashboard) and verify `refund.processed` fulfillment, credit reversal and
   linked credit note.
5. Record redacted evidence in this document and remove temporary sandbox
   webhook state as described above.

## Commands

```sh
# Isolated public HTTPS webhook route (quick tunnel + path-filtered proxy)
infra/subscription-sandbox/sandbox.sh webhook-tunnel start
infra/subscription-sandbox/sandbox.sh webhook-tunnel status
infra/subscription-sandbox/sandbox.sh webhook-tunnel url
infra/subscription-sandbox/sandbox.sh webhook-tunnel verify
infra/subscription-sandbox/sandbox.sh webhook-tunnel stop

# Sandbox-only Paystack test webhook endpoint (test secret key, test API)
infra/subscription-sandbox/sandbox.sh paystack-webhook list
infra/subscription-sandbox/sandbox.sh paystack-webhook ensure --url "$(infra/subscription-sandbox/sandbox.sh webhook-tunnel url)"
infra/subscription-sandbox/sandbox.sh paystack-webhook ping
infra/subscription-sandbox/sandbox.sh paystack-webhook disable
infra/subscription-sandbox/sandbox.sh paystack-webhook enable
infra/subscription-sandbox/sandbox.sh paystack-webhook delete

# Readiness report (redacted; mode 0600 under .runtime)
infra/subscription-sandbox/sandbox.sh paystack-readiness

# Record owner-controlled receipt mailbox
infra/subscription-sandbox/sandbox.sh paystack-test-mailbox --email <owner-address>
infra/subscription-sandbox/sandbox.sh restart-mail-bridge
```

## Release record

```text
Change: Add sandbox-only Paystack test-mode readiness tooling: path-isolated webhook quick tunnel, sandbox test webhook endpoint management, controlled receipt mailbox recording and redacted readiness report; update sandbox docs.
Owner: iamenochchirima
Risk: standard
Affected services and user surfaces: local sandbox scripts/docs only; no financial module code, schema, production config or live provider state changed.
Platform release version or release ID: pending; local sandbox readiness only, no push/deploy.
API/schema/migration changes: none.
Feature flag or rollout method: local sandbox commands only; no production flag.
Analytics events and success metrics: not applicable; sandbox verification tooling only.
Logs, metrics, dashboards, and alerts: webhook tunnel proxy logs method/status/byte counts only; no payloads or signatures; readiness JSON excludes secrets.
User, API, internal, and operational documentation: docs/operations/subscription-sandbox/paystack-test-mode-readiness.md and README updates.
Validation evidence: readiness command pass for backend/config/catalog/webhook; Paystack test `GET /plan` matched three paid tiers; genuine Paystack-signed ping delivered over HTTPS (HTTP 200, stored as webhook_events ping ignored); public route invalid signature 401 and non-webhook 404; test-mode Paystack test webhook endpoint WHK_755958b7 created; `@kasitek.test` checkout email probe rejected HTTP 400.
Rollback or disable plan: `sandbox.sh webhook-tunnel stop`; `sandbox.sh paystack-webhook delete`; owner restores test dashboard webhook URL and re-enables WHK_9839f174; runtime files are removable under .runtime.
Post-release review date: after the hosted 7.4/7.5 journey completes.
```
