# Paystack test-mode readiness (1.2, 7.4, 7.5)

Prepared on 2027-01-01 for the subscription sandbox, then updated with the
hosted test-mode journey executed in the same sandbox on 2027-01-01. This is a
local-only, test-mode record. It does not use live keys, live API endpoints,
production DNS, named tunnels, real money, or production deployments. No
financial module code was changed; two sandbox configuration defects found
during the hosted run were fixed (see below).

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
| Published tiers | pass | Free `0`; Starter `49900` ZAR/month → `PLN_pfl9r23gv5bj9c0`; Pro `129900` → `PLN_3ro273orvug3ya6`; Scale `399900` → `PLN_0k5p0t89jtfue7p`, all 0% tax exclusive. Paystack test `GET /plan` read-only check matches code, amount, currency and interval for all three paid tiers; re-run after the hosted journey still matched |
| Published packs | pass | Four active packs (`kasitek-credits-10usd` `24900` ZAR / `10_000_000` micro-USD, `25usd` `59900` / `25_000_000`, `50usd` `114900` / `50_000_000`, `100usd` `219900` / `100_000_000`), all 0% tax exclusive. Packs are mapped by `transaction/initialize` amount + ZAR currency with no plan code; checkout amounts follow the active pack version |
| Isolated HTTPS webhook route | pass | Dedicated quick tunnel → path-filtered proxy → Billing `POST /webhooks/paystack`. Public invalid-signature delivery returns 401; public non-webhook path returns 404; public proxy log recorded the genuine `charge.success` and `subscription.not_renew` deliveries returning 200 |
| Sandbox Paystack test webhook endpoint | pass | Test-mode `WHK_755958b7` (“KasiTek Subscription Sandbox (ephemeral)”) with 9 Billing-supported events; genuine Paystack-signed `ping` delivered over HTTPS (`event_type=ping`, `status=ignored`); two genuine `charge.success` deliveries processed, one `subscription.create` ignored and one `subscription.not_renew` processed |
| Shared dev endpoint isolation | pass for API endpoints in test window | Existing shared test endpoint `WHK_9839f174` (“Kasitek”, `https://billing-dev.kasitek.co.za/webhooks/paystack`) was paused via the test-mode API (`enabled=false`) for the whole journey and restored to its original enabled state after the journey. The legacy dashboard Test Webhook URL was not changed or deleted, per owner instruction; Paystack's API does not expose that dashboard URL |
| Receipt mailbox | app mail pass; owner Gmail readback pending | Controlled mailbox `<owner-controlled-mailbox>` recorded in ignored `0600` runtime state and added to the local mail bridge allowlist; Ory verification/recovery mail and application receipts/cancellation mail were captured in Mailpit. Paystack-originated receipts go directly to the owner Gmail; the agent browser had no Gmail session and no Gmail API access, so owner readback of the provider receipt(s) is still requested after the real test payments |
| Hosted subscription purchase (7.4) | pass | Fresh Console organization `Enoch Hosted Sandbox 20270101` owned by the controlled mailbox; Billing payer link role `payer`; hosted Starter purchase `R499` ZAR; checkout `ks_5b9d…6789`; provider transaction `691…486`; paid invoice `KS-2027-000001`; one plan grant `10_000_000` micro-USD; wallet `$11.00` (pre-existing `$1.00` free/promo plus `$10.00` Starter); genuine signed HTTPS `charge.success` processed; receipt captured in Mailpit |
| Hosted credit-pack purchase (7.4) | pass, including closed-browser fulfillment | Hosted `$10` credit pack (`kasitek-credits-10usd`) `R249` ZAR; checkout `ks_15cc…ac9a`; provider transaction `691…767`; invoice `KS-2027-000002` initially paid `R249` (later refunded); one purchase grant `10_000_000` micro-USD; wallet `$21.00` (`$11.00` plan/promo + `$10.00` purchased) before refund; browser closed before the provider callback reached Console and the worker/webhook still fulfilled once; receipt captured in Mailpit |
| Duplicate delivery (7.4) | pass | Exact stored genuine `charge.success` event replayed over the public HTTPS route with a valid test-mode signature: HTTP 200 `{"received":true,"duplicate":true,"processed":true}`; no new webhook row, invoice, provider transaction, ledger grant or notification |
| Supported refund (7.4) | pass | `POST /refund` for pack transaction `ks_15cc…ac9a` returned HTTP 200 with refund ID `198…091`, `R249` ZAR; provider status moved `pending → processing → processed`; genuine signed HTTPS `refund.processed` arrived, invoice `KS-2027-000002` became `refunded`, credit note `CN-2027-000001` issued, purchase grant reversed `10_000_000` micro-USD, wallet returned to `$11.00` and refund email was captured |
| Payment method management and period-end cancellation (3.5/7.5) | pass | Console owner access opened the Paystack hosted management page (`Manage Subscription`, Active Starter, Visa ending `4081`, `Replace Card`, `Cancel subscription`); Console `Cancel plan` set `cancel_at_period_end=true` while keeping paid access active until `2027-02-01`; genuine `subscription.not_renew` webhook processed; cancellation notice captured in Mailpit. Provider-owned payment-method-update confirmation remains untriggered |

Genuine vs fixture labels:

- **Genuine Paystack-signed delivery:** the Webhook Endpoints API `ping` and
  the hosted purchase/cancellation events received from Paystack over public
  HTTPS and accepted by sandbox Billing. Only the two `charge.success` events
  are payment events.
- **Local fixture:** `sandbox.sh webhook-test` and any locally signed fixture
  are signature/duplicate checks only and are not genuine Paystack deliveries.
- **Duplicate replay:** the duplicate check re-sent the exact stored genuine
  `charge.success` payload through the public HTTPS route with a valid
  signature; it was not a locally fabricated payment event and not a dashboard
  resend action.

## Prepared HTTPS webhook URL (hosted window)

```text
https://champions-dome-award-buying.trycloudflare.com/webhooks/paystack
```

- This was the ephemeral Cloudflare quick tunnel URL owned by the sandbox
  during the hosted window. It did not use a token, named tunnel, account DNS
  or the existing dev tunnel. After the hosted journey the sandbox endpoint was
  deleted and the tunnel/proxy were stopped (`webhook-tunnel status`: stopped,
  url none).
- The public route only exposes `POST /webhooks/paystack`; the proxy on
  `127.0.0.1:4511` rejects every other path/method with 404.
- To repeat a hosted window, `sandbox.sh webhook-tunnel start` supplies a new
  ephemeral URL (the URL changes when restarted), then
  `sandbox.sh paystack-webhook ensure --url "$(sandbox.sh webhook-tunnel url)"`;
  give the new URL to the dashboard owner step below if using the default
  dashboard route.
- The test-mode webhook endpoint created for the hosted window was
  `WHK_755958b7` (name `KasiTek Subscription Sandbox (ephemeral)`, 9 events:
  `charge.success`, `subscription.create`, `subscription.not_renew`,
  `subscription.disable`, `invoice.payment_failed`, `refund.processed`,
  `charge.dispute.create`, `charge.dispute.resolve`, `charge.dispute.remind`).
  It was deleted after the journey; only `WHK_9839f174` remains in the test
  account.
- The existing dev endpoint `WHK_9839f174` is not repurposed or deleted. It was
  paused via the test-mode API for the hosted test window and restored to its
  original enabled state after the journey; the legacy dashboard Test Webhook
  URL remained unchanged per owner instruction.

## Exact Paystack test dashboard steps (procedure)

The owner explicitly directed the agent not to require another dashboard URL
change for the 2027-01-01 hosted run: the shared dev endpoint was paused via
the test-mode API, the legacy dashboard Test Webhook URL was left unchanged,
and the owner accepted the resulting duplicate-delivery risk. No duplicate
delivery from the legacy URL caused an observed problem during the journey.
The steps remain the clean isolation procedure for future runs.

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

## Receipt mailbox (configured)

- `*.kasitek.test` addresses are reserved and rejected by Paystack test API
  (`"email" must be a valid email`). Do not create a fresh `*.test` product user
  for hosted checkout.
- The owner-controlled mailbox `<owner-controlled-mailbox>` is recorded in
  ignored `0600` runtime state (`controlled-mailbox.json`) and allowlisted for
  local capture:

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
- The existing local sandbox Ory identity for `<owner-controlled-mailbox>` was
  reused non-destructively: its email was verified through the captured Ory
  code, a local sandbox password was set through the recovery flow, and Console
  sign-in created the linked Core user. No existing identity was duplicated or
  deleted.
- Captured app mail for the journey: Ory verification and recovery codes,
  receipt `KS-2027-000001` (Starter R499), receipt `KS-2027-000002` (`$10 AI
  credits` R249), and the subscription-canceled notice. The second receipt and
  cancellation links point at `http://127.0.0.1:5180/billing?...`; the first
  receipt was sent before the `BILLING_APP_URL` sandbox fix and retains
  `http://localhost:3000/billing?...` in its captured body.
- **Owner Gmail readback confirmed:** the owner-provided Gmail screenshot on
  2027-01-01 showed the Paystack test-mode receipts for `R499.00`
  (`ks_5b9d…6789`) and `R249.00` (`ks_15cc…ac9a`), the KasiTek Starter active
  subscription message and the later subscription-disabled message for
  `<owner-controlled-mailbox>`. No further mailbox readback is required.

## Executed hosted journey results (7.4/7.5, 2027-01-01)

Evidence is read-only verified by:

```sh
infra/subscription-sandbox/sandbox.sh hosted-journey-check
```

Output is written to ignored `.runtime/subscription-sandbox/hosted-journey-evidence.json`
(mode `0600`); identifiers below are redacted.

1. **Owner identity and organization.** Reused the existing local Ory identity
   `dbeb…a3b8` for `<owner-controlled-mailbox>` (verified, password/webauthn
   credentials retained) and linked Core user `f3js…qj83`. Created fresh
   Console organization `Enoch Hosted Sandbox 20270101` (`a993…1axr`) with
   `OWNER` role; Billing account `acct…fde` has `payer_organization_id` matching
   that organization and an active `growth` link with role `payer`.
2. **Hosted subscription purchase.** Console opened Paystack hosted checkout for
   Starter (`R499` ZAR) using the published no-validation test card. Checkout
   `ks_5b9d…6789` completed with provider transaction `691…486`; genuine signed
   HTTPS `charge.success` was processed; `subscription.create` was ignored;
   invoice `KS-2027-000001` is paid for `R499` with `paymentReference`
   `ks_5b9d…6789`; subscription `sub_8db…7a0e` is active Starter with provider
   subscription/customer IDs; exactly one plan grant of `10_000_000` micro-USD
   was added. The wallet showed `$11.00` (`$1.00` free starter plus `$10.00`
   Starter), and the widget rendered `$11.00 balance − $0.00 reserved − $0.00
   frozen = $11.00 available`.
3. **Hosted credit-pack purchase with closed browser.** Console's `Buy credits`
   flow created checkout `ks_15cc…ac9a` for `$10 AI credits`
   (`R249` ZAR), which was paid on the hosted page. The browser context was
   closed when the provider attempted the application callback, before any
   redirect could complete; the worker/webhook still fulfilled from the
   genuine signed HTTPS `charge.success` (provider transaction `691…767`).
   Invoice `KS-2027-000002` is paid for `R249`, exactly one purchase grant of
   `10_000_000` micro-USD was added, and the wallet shows `$21.00` (`$11.00`
   plan/promo + `$10.00` purchased, available `$21.00`).
4. **Duplicate delivery.** Replayed the exact stored genuine `charge.success`
   payload over the public HTTPS route with a valid test-mode signature; HTTP
   200 returned `duplicate:true, processed:true`, and the webhook event,
   invoice, provider transaction, credit ledger/grant and notification counts
   did not change. No duplicate fulfillment occurred.
5. **Refund.** Called the normal Paystack test refund API for pack transaction
   `ks_15cc…ac9a` with no `amount` override: HTTP 200, refund ID `198…091`,
   `R249` ZAR, linked to real transaction `691…767`. Provider status moved from
   `pending` to `processing` and then `processed`; the genuine signed HTTPS
   `refund.processed` event was received and processed (event key
   `refund.processed:"198…091"`), invoice `KS-2027-000002` became `refunded`,
   credit note `CN-2027-000001` was issued for `R249` with reason `Refund
   processed` and provider reference `198…091`, provider refund transaction
   `paystack-refund-198…091` succeeded, the `PURCHASE` grant was reversed
   (`10_000_000` reversed, `0` remaining), the wallet returned to `$11.00`
   (`$11.00` plan/promo), and Mailpit captured `Refund processed for invoice
   KS-2027-000002` with the correct `127.0.0.1:5180` invoice link.
6. **Payment method and cancellation.** With the owned Console session, managed
   the subscription opened Paystack's hosted `Manage Subscription` page for
   `SUB_upso…w3oe` showing Active Starter, Visa ending `4081`, `Replace Card`
   and `Cancel subscription`. Console `Cancel plan` set
   `cancel_at_period_end=true` while keeping paid access active until
   `2027-02-01`; Paystack delivered genuine signed `subscription.not_renew`
   (processed); the cancellation notice was queued and captured in Mailpit.
   Payment-method-update confirmation remains provider-owned and untriggered.
7. **Browser fallback note.** T3 preview automation was used for Console
   organization creation, Console billing/invoice/usage views, the hosted
   subscription checkout, the provider management link and cancellation. T3
   preview navigation/snapshot/evaluate on the self-signed local Ory UI
   `https://localhost:4456` timed out (`Preview automation open timed out after
   15000ms`; `Preview automation snapshot timed out after 10000ms` waiting for
   metrics), and the OpenCode browser namespace was unavailable
   (`[browser.not_attached] No browser is attached to this session`). Ory
   verification/recovery/login and the closed-before-redirect credit-pack
   callback interception used the existing Playwright/Google Chrome harness
   against the real local services and real Paystack hosted page.

### Sandbox configuration defects fixed during the run

- **Email links pointed at the wrong Console origin.** Billing defaults
  `BILLING_APP_URL` to the first `BILLING_RETURN_ORIGINS` entry, which was
  `http://localhost:3000`; the first captured receipt linked to
  `http://localhost:3000/billing?...` even though Console is
  `http://127.0.0.1:5180`. `env.example` now sets
  `BILLING_APP_URL=http://127.0.0.1:5180`; later receipt/cancellation mails use
  the correct link.
- **Checkout response timeout shorter than Paystack initialization.** Core's
  default Billing request timeout (`3000` ms) returned `503 Billing service is
  unavailable` to Console for the first checkout while Billing completed
  Paystack initialization and stored the authorization URL. The sandbox
  template and `sandbox.sh start-core` now pass
  `BILLING_SERVICE_TIMEOUT_MS=15000`; the subsequent pack checkout returned
  HTTP 200 from the Console request and redirected normally.

### Restoration and cleanup

- Shared dev endpoint `WHK_9839f174` was re-enabled through the Paystack
  test-mode API after the hosted journey; its name/URL are unchanged
  (`Kasitek`, `https://billing-dev.kasitek.co.za/webhooks/paystack`,
  `enabled=true`) and the ignored restore record was marked restored.
- Sandbox endpoint `WHK_755958b7` was deleted and the sandbox quick tunnel/proxy
  was stopped. Paystack endpoint list now contains only `WHK_9839f174`; the
  legacy dashboard Test Webhook URL was never changed or deleted.
- No sandbox server/process was reset; the sandbox databases and captured mail
  were preserved for evidence. No SQL financial writes or reset of other data
  were performed.

### Remaining owner follow-up

- Paystack test receipt readback was confirmed by the owner-provided Gmail
  screenshot on 2027-01-01 (Starter `R499`, pack `R249`, subscription active
  and disabled messages). No mailbox readback remains.
- No hosted-payment code or provider blocker remains for the tested sandbox
  path; the ordinary test-mode refund completed and was reconciled by Billing.
- Provider-owned payment-method-update confirmation remains untriggered because
  Paystack exposes no verified event; no fake event was added.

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

# Verify the completed hosted journey state (read-only; redacted evidence)
infra/subscription-sandbox/sandbox.sh hosted-journey-check

# Record owner-controlled receipt mailbox
infra/subscription-sandbox/sandbox.sh paystack-test-mailbox --email <owner-address>
infra/subscription-sandbox/sandbox.sh restart-mail-bridge
```

## Release record

```text
Change: Execute hosted Paystack test-mode 7.4/7.5 journey in the subscription sandbox; add read-only hosted-journey verification tooling; fix sandbox BILLING_APP_URL and Core Billing service timeout configuration.
Owner: iamenochchirima
Risk: standard
Affected services and user surfaces: local sandbox configuration/scripts/docs and ignored .runtime state only; no financial module code, schema, production config, live provider state, push or deploy changed, and no legacy dashboard webhook endpoint was edited or deleted.
Platform release version or release ID: pending; local sandbox test-mode verification only, no push/deploy.
API/schema/migration changes: none.
Feature flag or rollout method: local sandbox commands only; no production flag.
Analytics events and success metrics: not applicable; sandbox verification only.
Logs, metrics, dashboards, and alerts: existing Paystack webhook/tunnel/Billing/worker logs used for evidence; proxy logs method/status/byte counts only, no payloads or signatures; readiness/evidence JSON excludes secrets.
User, API, internal, and operational documentation: docs/operations/subscription-sandbox/paystack-test-mode-readiness.md and README updates.
Validation evidence: re-run readiness pass for backend/config/catalog/all tier and pack mappings/webhook routing; fresh Console organization via reused verified owner identity; hosted Starter R499 and `$10` pack R249 paid with official test card; genuine signed HTTPS `charge.success` x2 processed, `subscription.create` ignored, `subscription.not_renew` processed; invoices KS-2027-000001/2 paid; one plan grant and one purchase grant; wallet $11 then $21; closed-browser pack fulfillment; duplicate replay HTTP 200 unchanged counts; refund API refund 198…091 R249 accepted; Paystack management link and period-end cancellation verified; Mailpit captured receipts/cancellation; `hosted-journey-check` ok.
Rollback or disable plan: `sandbox.sh webhook-tunnel stop`; `sandbox.sh paystack-webhook delete` (sandbox WHK_755958b7 only); shared dev WHK_9839f174 restored enabled and legacy dashboard URL untouched; runtime files remain removable under .runtime.
Post-release review date: after owner Gmail receipt readback and any provider test-refund final status check.
```
