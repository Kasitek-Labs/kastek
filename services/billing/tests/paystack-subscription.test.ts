import { createServer, type Server } from "node:http";
import assert from "node:assert/strict";
import test from "node:test";
import {
  parseVerifiedTransaction,
  PaystackProvider,
} from "../src/paystack.js";
import { createSubscriptionManageLink } from "../src/subscriptions.js";

test("verified transactions keep the numeric customer id without inventing a subscription code", () => {
  const verified = parseVerifiedTransaction({
    status: "success",
    reference: "ks_test",
    amount: 35000,
    currency: "ZAR",
    id: 123456,
    customer: { customer_code: "CUS_TEST", id: 987654 },
    authorization: { authorization_code: "AUTH_TEST" },
  });
  assert.equal(verified.customerId, "CUS_TEST");
  assert.equal(verified.providerCustomerId, "987654");
  assert.equal(verified.subscriptionId, null);
});

test("subscription manage links use the official Paystack hosted endpoint", async () => {
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    response.writeHead(200, { "content-type": "application/json" });
    if (url.pathname === "/subscription/SUB_TEST/manage/link" && request.method === "GET") {
      response.end(
        JSON.stringify({
          status: true,
          data: {
            link: "https://paystack.com/manage/subscriptions/SUB_TEST?subscription_token=fixture",
          },
        }),
      );
      return;
    }
    if (url.pathname === "/subscription/SUB_BAD/manage/link") {
      response.end(
        JSON.stringify({
          status: true,
          data: { link: "https://evil.test/manage/subscriptions/SUB_BAD" },
        }),
      );
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture failed to listen");
  try {
    const provider = new PaystackProvider(
      "sk_test_fixture",
      `http://127.0.0.1:${address.port}`,
    );
    assert.deepEqual(await provider.subscriptionManageLink("SUB_TEST"), {
      link: "https://paystack.com/manage/subscriptions/SUB_TEST?subscription_token=fixture",
    });
    await assert.rejects(provider.subscriptionManageLink("SUB_BAD"), /Invalid Paystack manage link/);

    const pool = {
      query: async () => ({
        rows: [
          {
            id: "sub_a",
            billing_account_id: "acct_a",
            plan_version_id: "pv_a",
            scheduled_plan_version_id: null,
            product_key: "kasitek",
            status: "active",
            provider: "paystack",
            provider_customer_id: "CUS_a",
            provider_subscription_id: "SUB_TEST",
            current_period_start: null,
            current_period_end: null,
            trial_ends_at: null,
            grace_ends_at: null,
            cancel_at_period_end: false,
            canceled_at: null,
            created_at: new Date(),
            updated_at: new Date(),
          },
        ],
      }),
    };
    const link = await createSubscriptionManageLink(pool as never, provider, "acct_a", "sub_a");
    assert.equal(link.provider, "paystack");
    assert.match(link.link, /^https:\/\/paystack\.com\/manage\/subscriptions\//);

    const chargeOnlyPool = {
      query: async () => ({
        rows: [
          {
            id: "sub_b",
            billing_account_id: "acct_a",
            plan_version_id: "pv_a",
            scheduled_plan_version_id: null,
            product_key: "kasitek",
            status: "active",
            provider: "paystack",
            provider_customer_id: "CUS_a",
            provider_subscription_id: "paystack-charge:ref_1",
            current_period_start: null,
            current_period_end: null,
            trial_ends_at: null,
            grace_ends_at: null,
            cancel_at_period_end: false,
            canceled_at: null,
            created_at: new Date(),
            updated_at: new Date(),
          },
        ],
      }),
    };
    await assert.rejects(
      createSubscriptionManageLink(chargeOnlyPool as never, provider, "acct_a", "sub_b"),
      /start a new checkout/,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("subscription resolution finds the active code for the checkout plan", async () => {
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    response.writeHead(200, { "content-type": "application/json" });
    if (url.pathname === "/subscription") {
      assert.equal(url.searchParams.get("customer"), "987654");
      response.end(
        JSON.stringify({
          status: true,
          data: [
            {
              subscription_code: "SUB_OLD",
              status: "non-renewing",
              plan: { plan_code: "PLN_TEST" },
            },
            {
              subscription_code: "SUB_ACTIVE",
              status: "active",
              plan: { plan_code: "PLN_TEST" },
            },
            {
              subscription_code: "SUB_OTHER_PLAN",
              status: "active",
              plan: { plan_code: "PLN_OTHER" },
            },
          ],
        }),
      );
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture failed to listen");
  try {
    const provider = new PaystackProvider(
      "sk_test_fixture",
      `http://127.0.0.1:${address.port}`,
    );
    assert.equal(
      await provider.resolveSubscriptionId({
        providerCustomerId: "987654",
        planCode: "PLN_TEST",
      }),
      "SUB_ACTIVE",
    );
    assert.equal(
      await provider.resolveSubscriptionId({
        providerCustomerId: "987654",
        planCode: "PLN_MISSING",
      }),
      null,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
