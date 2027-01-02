#!/usr/bin/env node
import { createHmac, randomUUID } from "node:crypto";

const baseUrl = (
  process.env.BILLING_PUBLIC_URL ??
  `http://127.0.0.1:${process.env.BILLING_PORT ?? "4510"}`
).replace(/\/+$/, "");
const secret = process.env.PAYSTACK_TEST_SECRET_KEY?.trim();
if (!secret) {
  console.error("PAYSTACK_TEST_SECRET_KEY is required for the signed webhook check");
  process.exit(2);
}
if (!secret.startsWith("sk_test_")) {
  console.error("Refusing webhook check with a non-test Paystack key");
  process.exit(2);
}

const eventId = randomUUID();
const payload = {
  event: "sandbox.webhook_verification",
  data: { id: eventId, reference: `sandbox-verify-${eventId}` },
};
const raw = Buffer.from(JSON.stringify(payload));
const sign = (value, key = secret) =>
  createHmac("sha512", key).update(value).digest("hex");

async function deliver(signature, body = raw) {
  const response = await fetch(`${baseUrl}/webhooks/paystack`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-paystack-signature": signature,
    },
    body,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // keep text for failure report
  }
  return { status: response.status, json, text };
}

const invalid = await deliver("0".repeat(128));
if (invalid.status !== 401) {
  console.error(`Invalid signature was not rejected: HTTP ${invalid.status}`);
  process.exit(1);
}

const valid = await deliver(sign(raw));
if (valid.status !== 200 || valid.json?.received !== true || valid.json?.duplicate !== false) {
  console.error(`Signed webhook delivery failed: HTTP ${valid.status}`);
  process.exit(1);
}

const duplicate = await deliver(sign(raw));
if (duplicate.status !== 200 || duplicate.json?.duplicate !== true) {
  console.error(`Duplicate webhook delivery was not deduplicated: HTTP ${duplicate.status}`);
  process.exit(1);
}

console.log(JSON.stringify({
  eventId,
  invalidSignatureStatus: invalid.status,
  validDeliveryStatus: valid.status,
  duplicateStatus: duplicate.status,
  duplicate: duplicate.json.duplicate,
}));
